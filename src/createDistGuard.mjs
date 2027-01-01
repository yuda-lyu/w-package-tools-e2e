import fs from 'fs'
import path from 'path'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsGetFileHash from 'wsemi/src/fsGetFileHash.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import createDirLock from './createDirLock.mjs'
import pidExists from './pidExists.mjs'
import sleepSync from './sleepSync.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'


const MANIFEST = 'manifest.json'
const SNAP_ENTRIES = ['files', MANIFEST, `${MANIFEST}.tmp`] //snapDir 內只會有本工具所建之項目
const LOCK_SUFFIX = '.lock' //互斥鎖之資料夾: snapDir 同層加此後綴(不放 snapDir 內: 該處隨備份刪除與重建)
const LOCK_STALE_MS = 2147483647 //以心跳判殘留之時長取上限: 持有者常以同步指令建置而停住心跳, 只以持有者行程是否存在判定
const LOCK_NO_OWNER_MS = 150000 //鎖資料夾內沒有可讀之持有者資訊(建鎖途中被結束)者, 逾此時長才視為殘留(同 createDirLock 之預設)
const LOCK_TRIES = 20 //接手殘留鎖、或鎖正被釋放時之重試次數, 每次間隔 LOCK_WAIT_MS
const LOCK_WAIT_MS = 50


//檔案之 sha256(十六進位小寫); 檔案不存在或無法讀取即拋錯
let sha256 = (fp) => fsGetFileHash(fp, { type: 'sha256', useSync: true })


//遞迴列出 dir 下之檔案與目錄(相對路徑、正斜線、已排序); 遇連結(symlink、junction)或非一般檔案即拋錯(不跟進、不處理)
function listTree(dir, who) {
    let files = []
    let dirs = []
    let walk = (rel) => {
        for (let d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
            let r = rel === '' ? d.name : `${rel}/${d.name}`
            if (d.isSymbolicLink()) {
                throw new Error(`createDistGuard: ${who} 內之 ${r} 為目錄連結或符號連結, 不處理(須先拆除連結)`)
            }
            if (d.isDirectory()) {
                dirs.push(r)
                walk(r)
            }
            else if (d.isFile()) {
                files.push(r)
            }
            else {
                throw new Error(`createDistGuard: ${who} 內之 ${r} 非一般檔案或目錄, 不處理`)
            }
        }
    }
    walk('')
    return { files: files.sort(), dirs: dirs.sort() }
}


//a 是否為 b 本身或其祖先(Windows 不分大小寫); 「之內」以 wsemi isPathInside 判定(路徑分段: '..foo' 之類名稱仍在內; 只判字串, 不解析連結)
function isSameOrAncestor(a, b) {
    return isPathInside(a, b, { includeSelf: true })
}


//fp 是否為實體資料夾本身(非連結; 含 lstat 回報為資料夾之掛載點型目錄連結亦非; 以 wsemi fsGetEntryKind 判定); fp 不存在或判不出(權限等)時拋錯, 不當成「不是資料夾」而放行
function isRealDir(fp) {
    let kind = chkFsResult(fsGetEntryKind(fp), 'createDistGuard: failed to get entry kind')
    if (kind === 'none') {
        throw Object.assign(new Error('createDistGuard: path not found'), { code: 'ENOENT' })
    }
    return kind === 'folder'
}


/**
 * dist/ 之暫時覆蓋與原位元組還原：測前備份 dist/(逐檔原位元組＋sha256)，測試期間可由建置或 useBuild 覆蓋，
 * 測後 restore 清空 dist/ 並寫回、逐檔 sha256 回驗、確認無多餘檔與目錄；崩潰(被強制結束)後下次 start 自動先還原(自癒)
 *
 * why(使用端之回饋，2026-11-24)：以後端 serve 已建置之 dist/ 開頁之 e2e，要驗現行 src/ 時須以新建置暫時覆蓋入版控之 dist/，
 * 測後須回到原位元組(否則 git status 多出刪改與未追蹤之雜湊檔，每次連動跟跑都要人工還原)。各使用端原各自手寫(備份＋還原＋回驗)，
 * 收斂為本函數(參考使用端之 distGuard 與 swap-dist 兩種作法)。
 * 崩潰安全：備份之 manifest 最後才寫(先寫暫存名再改名)，存在即代表備份完整；備份於 restore 回驗通過後才刪除。
 * 故：備份途中被結束(無 manifest)時 dist/ 尚未被動，下次 start 丟棄不完整之備份重做；備份完成後任一時點(含建置、useBuild、restore 途中)被結束，
 * 下次 start 先以 manifest 還原 dist/ 再重新備份——dist/ 最終回到「第一次備份時」之位元組(期間若刻意改過 dist/，亦會被還原，start 會印出)。
 * 一律同步 fs(restore 可於 exit／signal 備援內呼叫，非同步不會被等待)。dist/ 內有目錄連結即拋錯不處理(避免遞迴刪除穿過連結)。
 * dist、snapDir、buildDir 本身須為實體資料夾：為連結者(含lstat回報為資料夾之掛載點型目錄連結)同樣拋錯不處理。
 * 路徑守門(兩者皆為遞迴刪除之對象)：distDir、snapDir 皆須在 projRoot 之內且不得為 projRoot(distDir 亦不得為磁碟根或 projRoot 之祖先)，
 * 兩者不得相同或互為祖孫；刪除 snapDir 前確認其內只有本工具所建之項目(files、manifest.json)，誤指到既有目錄者拋錯不刪。
 * 「之內」「祖孫」以路徑分段判定(wsemi isPathInside；名稱以'..'起首者如'..dist'仍在之內；Windows不分大小寫；只判路徑字串，不解析符號連結、junction)。
 * 同一 snapDir 同時只能由一個行程使用：start 一開始即以 createDirLock 取互斥鎖(資料夾「<snapDir>.lock」，與 snapDir 同層；兩行程同時 start 者只有一個成功)，
 * 至 restore 完成後釋放；start 自身失敗者當場釋放。他行程持有而仍存活者 start 拋錯(不自癒、不動 dist；PID 重用之誤判只會使其拒絕)；
 * 持有者已結束(被強制結束而未 restore)者由下次 start 接手鎖並自癒。只以持有者行程是否存在判定，不看其心跳：建置多以同步指令執行，期間心跳停住。
 * 同一行程內另建之物件不受前一物件之鎖阻擋(視為前次未還原)。manifest 內另記持有者 PID，持有者仍存活者同樣拒絕。
 * 「<snapDir>.lock」內有非本工具所建之項目者不接手、不刪除而拋錯。
 * start 因此被拒者，同一物件之 restore 不動作(回傳 restored:false)、useBuild 拋錯：備份與 dist 屬持有者，cleanup 內照常呼叫 restore 亦不影響持有者。確定持有者非本工具(PID 重用)而要強制還原者，另建物件後直接呼叫 restore(還原後其鎖一併清除)；沒有備份可還原而仍被鎖擋下者，人工刪除該鎖資料夾。
 * 路徑類 opt(projRoot、distDir、snapDir)與 useBuild 之 buildDir、mode 給了而無效即拋錯(fail-closed)：皆為遞迴刪除之對象或是否清空之決定，
 * 比照輸入參數檢測規格之「安全相關 opt 為 K3 之例外」，不改用預設；log、onStep 非函數者視為未給。
 * manifest 無法解析時拋錯並保留備份(不當成無備份)。只還原檔案之位元組與修改時間(兩者皆回驗)；目錄之修改時間不還原(git 不追蹤)。
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}，只讀其自有屬性；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件即拋錯invalid opt: must be a readable object，先於任何備份與刪除)，預設{}
 * @param {String} [opt.projRoot=process.cwd()] 輸入專案根目錄字串，預設process.cwd()
 * @param {String} [opt.distDir='dist'] 輸入建置輸出目錄字串(相對projRoot或絕對)，預設'dist'
 * @param {String} [opt.snapDir='test/_tmp/dist-guard'] 輸入備份目錄字串(相對projRoot或絕對；測試中介資料之落點，應已被gitignore)，預設'test/_tmp/dist-guard'
 * @param {Function} [opt.log=console.log] 輸入訊息輸出函數，預設console.log；傳null不印
 * @param {Function} [opt.onStep] 輸入步驟回呼(供測試模擬中途結束：於回呼內拋錯即如同該時點被結束)，傳入{phase,rel}，phase為'backup'、'restore'、'useBuild'，預設無
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效；本函數projRoot、distDir、snapDir無效時直接拋錯，log、onStep無效時視為未給，目前無會輸出警告之鍵，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{start,restore,useBuild,status,distDir,snapDir}；start()回傳{staleRestored,existed,nFiles}；restore()回傳{restored,nFiles}(無備份時restored:false)；useBuild(buildDir,{mode})回傳{nFiles}，mode為'replace'(dist/改為與buildDir完全相同，預設)或'overlay'(buildDir之檔覆蓋進dist/，其餘保留)，須先start；status()回傳{backedUp,same,extra,missing,changed,extraDirs,missingDirs}
 * @example
 *
 * import createDistGuard from 'w-package-tools-e2e/src/createDistGuard.mjs'
 *
 * let guard = createDistGuard({ projRoot }) //dist 與 test/_tmp/dist-guard
 * guard.start() //建置前: 備份(前次未還原者先自癒)
 * execSync('npm run build', { cwd: projRoot, windowsHide: true }) //或 guard.useBuild(fdBuild, { mode: 'overlay' })
 * //...起後端、跑 e2e...
 * guard.restore() //cleanup 內(後端已停): 原位元組還原、逐檔 sha256 回驗、確認無多餘檔
 *
 */
function createDistGuard(opt = {}) {
    //opt 須為一般物件(undefined、null 為未給)且只讀自有屬性
    //  projRoot、distDir、snapDir 為遞迴刪除之對象(K3 之例外): 給了而無效(非字串、空字串、null 等)或 opt 非一般物件(V4)即拒絕(先於任何備份、刪除與寫入); log、onStep 非函數者視為未給
    //  含 NUL 之字串維持改版前之處置(字串型別檢測通過, 隨後於路徑內判定以固定訊息拒絕, 見 unit-distTools DG-18), 故不用 rd.strictPath(其 NUL 專用訊息會改變既有訊息)
    let rd = getOptReader('w-package-tools-e2e createDistGuard', opt)
    let readPath = (key, def) => {
        try {
            let v = rd.strict(key, def, isestr, 'a non-empty string')
            if (rd.read(key) === null) { //null 於此亦拒(同改版前: 給了 null 即拋 invalid opt.<key>), 不悄悄改用預設
                throw new Error(`invalid opt.${key}: must be a non-empty string`)
            }
            return v
        }
        catch (err) {
            throw new Error(`createDistGuard: ${err.message}`)
        }
    }
    let projRoot = readPath('projRoot', process.cwd())
    let distDir = readPath('distDir', 'dist')
    let snapDir = readPath('snapDir', path.join('test', '_tmp', 'dist-guard'))
    let logRaw = rd.read('log')
    let log = logRaw === undefined ? console.log : logRaw
    let onStep = rd.read('onStep') ?? null
    let fdProj = path.resolve(projRoot)
    let fdDist = path.resolve(projRoot, distDir)
    let fdSnap = path.resolve(projRoot, snapDir)
    let fdLock = `${fdSnap}${LOCK_SUFFIX}`
    let fdFiles = path.join(fdSnap, 'files')
    let fpM = path.join(fdSnap, MANIFEST)
    if (path.parse(fdDist).root === fdDist) {
        throw new Error('createDistGuard: invalid opt.distDir: must be a directory that is not a drive root')
    }
    if (isSameOrAncestor(fdDist, fdProj)) {
        throw new Error('createDistGuard: invalid opt.distDir: must be a directory that is neither opt.projRoot nor its ancestor')
    }
    //兩者皆遞迴刪除之對象: 須在 projRoot 之內(不得為 projRoot 本身或其外)
    if (!isSameOrAncestor(fdProj, fdDist)) {
        throw new Error('createDistGuard: invalid opt.distDir: must be a directory inside opt.projRoot')
    }
    if (isSameOrAncestor(fdSnap, fdProj) || !isSameOrAncestor(fdProj, fdSnap)) {
        throw new Error('createDistGuard: invalid opt.snapDir: must be a directory inside opt.projRoot and not opt.projRoot itself')
    }
    if (isSameOrAncestor(fdDist, fdSnap) || isSameOrAncestor(fdSnap, fdDist)) {
        throw new Error('createDistGuard: invalid opt.snapDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir')
    }
    //鎖資料夾亦為建立與刪除之對象: 不得為 dist 本身或其祖先(snapDir 與 dist 同層而 dist 恰名為「<snapDir>.lock」者)
    if (isSameOrAncestor(fdLock, fdDist)) {
        throw new Error('createDistGuard: invalid opt.distDir: must be a directory that is neither the lock folder (opt.snapDir followed by .lock) nor inside it')
    }
    let say = (s) => {
        if (isfun(log)) {
            log(s)
        }
    }
    let step = (phase, rel) => {
        if (isfun(onStep)) {
            onStep({ phase, rel })
        }
    }
    //遞迴刪除資料夾(占用類錯誤有上限重試, 失敗拋錯; 標的不存在視為成功; 呼叫處皆已先確認標的為實體資料夾或不存在)
    //retries 取 20: 其總等待 25*20*21=10500ms, 對齊改版前 fs.rmSync(maxRetries 10、retryDelay 200)之線性退避總等待 11000ms
    let rm = (fd) => {
        chkFsResult(fsDeleteFolderSafe(fd, { retries: 20 }), 'createDistGuard: failed to delete folder')
    }

    //刪 snapDir 前確認其內只有本工具所建之項目(誤指到既有目錄時不刪)
    let rmSnap = () => {
        if (!fs.existsSync(fdSnap)) {
            return
        }
        if (!isRealDir(fdSnap)) {
            throw new Error(`createDistGuard: snapDir 不是目錄, 不處理(${fdSnap})`)
        }
        let others = fs.readdirSync(fdSnap).filter((n) => !SNAP_ENTRIES.includes(n))
        if (others.length > 0) {
            throw new Error(`createDistGuard: snapDir 內有非本工具所建之項目(${others.slice(0, 5).join(', ')}), 不刪除(${fdSnap})`)
        }
        rm(fdSnap)
    }

    let readManifest = () => {
        let r = fsReadJson(fpM)
        if (r.error) {
            throw new Error(`createDistGuard: manifest 無法讀取或解析(${fpM}): ${getErrorMessage(r.error)}; 備份保留, 請人工確認 dist 後處置`)
        }
        return r.success
    }

    //與 manifest 比對現況(不改任何檔)
    let compare = (m) => {
        let out = { extra: [], missing: [], changed: [], extraDirs: [], missingDirs: [] }
        if (!fs.existsSync(fdDist)) {
            if (m.existed) {
                out.missing = m.files.map((f) => f.rel)
                out.missingDirs = [...m.dirs]
            }
            return out
        }
        if (!m.existed) {
            //備份時 dist 不存在: dist 本身('.')與其內一切皆為多餘
            let t = listTree(fdDist, 'dist')
            out.extra = t.files
            out.extraDirs = ['.', ...t.dirs]
            return out
        }
        let t = listTree(fdDist, 'dist')
        let want = new Map(m.files.map((f) => [f.rel, f]))
        let have = new Set(t.files)
        out.extra = t.files.filter((r) => !want.has(r))
        out.missing = m.files.map((f) => f.rel).filter((r) => !have.has(r))
        out.changed = m.files.filter((f) => have.has(f.rel) && sha256(path.join(fdDist, f.rel)) !== f.sha256).map((f) => f.rel)
        let wantDirs = new Set(m.dirs)
        let haveDirs = new Set(t.dirs)
        out.extraDirs = t.dirs.filter((d) => !wantDirs.has(d))
        out.missingDirs = m.dirs.filter((d) => !haveDirs.has(d))
        return out
    }
    let isSame = (c) => ['extra', 'missing', 'changed', 'extraDirs', 'missingDirs'].every((k) => c[k].length === 0)

    //以 manifest 還原 dist(不刪備份); 回驗不符即拋錯(備份保留)
    let restoreCore = () => {
        let m = readManifest()
        if (fs.existsSync(fdDist)) {
            if (!isRealDir(fdDist)) {
                throw new Error(`createDistGuard: dist 不是目錄, 不處理(備份保留於 ${fdSnap})`)
            }
            listTree(fdDist, 'dist') //含連結即拋錯, 不刪
        }
        rm(fdDist)
        if (m.existed) {
            fs.mkdirSync(fdDist, { recursive: true })
            for (let d of m.dirs) {
                fs.mkdirSync(path.join(fdDist, d), { recursive: true })
            }
            for (let f of m.files) {
                step('restore', f.rel)
                let dst = path.join(fdDist, f.rel)
                fs.mkdirSync(path.dirname(dst), { recursive: true })
                fs.copyFileSync(path.join(fdFiles, f.rel), dst)
                fs.utimesSync(dst, f.atimeMs / 1000, f.mtimeMs / 1000)
            }
        }
        let c = compare(m)
        if (!isSame(c)) {
            throw new Error(`createDistGuard: 還原後與備份不符(多 ${c.extra.length + c.extraDirs.length}、缺 ${c.missing.length + c.missingDirs.length}、內容不同 ${c.changed.length}; 備份保留於 ${fdSnap})`)
        }
        //修改時間亦回驗(檔案系統精度內)
        let badTime = m.existed ? m.files.filter((f) => Math.abs(fs.statSync(path.join(fdDist, f.rel)).mtimeMs - f.mtimeMs) >= 2).map((f) => f.rel) : []
        if (badTime.length > 0) {
            throw new Error(`createDistGuard: 還原後修改時間與備份不符 ${badTime.length} 檔(備份保留於 ${fdSnap})`)
        }
        return m
    }

    let isRefused = false //start 是否因他行程持有而被拒: 備份與 dist 屬該行程, restore、useBuild 不得動

    //互斥鎖: 本行程自己留下之鎖(前次物件未還原)可接手, 故 isAlive 對本行程之 PID 回 false
    let isOtherAlive = (pid) => pid !== process.pid && pidExists(pid)
    let lock = createDirLock({ lockDir: fdLock, staleMs: LOCK_STALE_MS, isAlive: isOtherAlive })
    let lockNoOwner = createDirLock({ lockDir: fdLock, staleMs: LOCK_NO_OWNER_MS, isAlive: isOtherAlive })

    //鎖資料夾內是否只有本工具所建之項目(誤指到既有目錄時不刪); 已不存在者為 true
    let isLockOnly = () => {
        try {
            return isRealDir(fdLock) && fs.readdirSync(fdLock).every((n) => n === 'owner.json')
        }
        catch (err) {
            return err && err.code === 'ENOENT'
        }
    }

    //殘留之判定: 持有者行程已不存在; 或沒有可讀之持有者資訊而已逾 LOCK_NO_OWNER_MS(token 為空字串者才採用, 否則為仍存活而心跳停住者)
    let judgeLock = () => {
        let j = lock.judge()
        if (j) {
            return j
        }
        let q = lockNoOwner.judge()
        return q && q.token === '' ? q : null
    }

    //取鎖: 成功回 true; 他行程持有(或逾重試次數仍取不到)回 false
    let acquire = () => {
        fs.mkdirSync(path.dirname(fdLock), { recursive: true }) //鎖資料夾之上層須已存在
        for (let i = 0; i < LOCK_TRIES; i++) {
            if (lock.tryLock()) {
                return lock.isHeld() //當場再核對: 恰有他行程依先前之判定搬走本鎖者, 不視為取得
            }
            let judged = judgeLock()
            if (judged) {
                if (!isLockOnly()) {
                    return false
                }
                lock.reclaim(judged)
            }
            else if (fs.existsSync(fdLock)) {
                return false
            }
            sleepSync(LOCK_WAIT_MS)
        }
        return false
    }

    //備份已還原並刪除後清除鎖: 自己持有者照常釋放; 未經本物件 start 者(人工還原、同行程另建之物件)清除其備份原持有者所留之鎖
    let unlock = () => {
        if (lock.isHeld()) {
            lock.release()
            return
        }
        let left = createDirLock({ lockDir: fdLock, isAlive: () => false })
        let judged = left.judge()
        if (judged && isLockOnly()) {
            left.reclaim(judged)
        }
    }

    let startCore = () => {
        let staleRestored = false
        if (fs.existsSync(fpM)) {
            //持有者仍存活即他行程正在用(同一 snapDir 同時只能一個行程): 不自癒、不動 dist; PID 重用之誤判只會使本函數拒絕(安全側)
            let m0 = readManifest()
            if (Number.isInteger(m0.pid) && m0.pid !== process.pid && pidExists(m0.pid)) {
                isRefused = true
                throw new Error(`createDistGuard: 備份由仍在執行之行程 ${m0.pid} 持有(同一 snapDir 同時只能一個行程使用); 確定該行程非本工具(PID 重用)時, 另建 createDistGuard 並直接呼叫 restore() 還原後再 start`)
            }
            restoreCore()
            staleRestored = true
            say(`[dist-guard] 前次未還原(可能被強制結束), 已先自備份還原 ${fdDist}`)
        }
        rmSnap() //無 manifest 之殘留(備份途中被結束; 此時 dist 尚未被動過)或已還原之舊備份
        let existed = fs.existsSync(fdDist)
        if (existed && !isRealDir(fdDist)) {
            throw new Error(`createDistGuard: dist 不是目錄, 不處理(${fdDist})`)
        }
        let m = { existed, pid: process.pid, files: [], dirs: [] }
        if (existed) {
            let t = listTree(fdDist, 'dist') //含連結即拋錯, 尚未建立任何備份
            fs.mkdirSync(fdFiles, { recursive: true })
            m.dirs = t.dirs
            for (let rel of t.files) {
                let src = path.join(fdDist, rel)
                let dst = path.join(fdFiles, rel)
                fs.mkdirSync(path.dirname(dst), { recursive: true })
                fs.copyFileSync(src, dst)
                let st = fs.statSync(src)
                let h = sha256(src)
                if (sha256(dst) !== h) {
                    throw new Error(`createDistGuard: 備份 ${rel} 後 sha256 不符`)
                }
                m.files.push({ rel, sha256: h, size: st.size, atimeMs: st.atimeMs, mtimeMs: st.mtimeMs })
                step('backup', rel)
            }
        }
        else {
            fs.mkdirSync(fdSnap, { recursive: true })
        }
        //最後才寫 manifest(先寫暫存名再改名): 存在即代表備份完整
        fs.writeFileSync(`${fpM}.tmp`, JSON.stringify(m, null, 1), 'utf8')
        fs.renameSync(`${fpM}.tmp`, fpM)
        return { staleRestored, existed, nFiles: m.files.length }
    }

    let start = () => {
        isRefused = false
        if (!acquire()) {
            isRefused = true
            let owner = fsReadJson(lock.ownerFp).success
            let pid = owner && Number.isInteger(owner.pid) ? `, 目前由行程 ${owner.pid} 持有` : ''
            throw new Error(`createDistGuard: 取不到互斥鎖(${fdLock})${pid}; 同一 snapDir 同時只能一個行程使用; 確定沒有其他行程在使用(PID 重用)時, 有備份者另建 createDistGuard 並直接呼叫 restore() 還原後再 start, 無備份者人工刪除該鎖資料夾`)
        }
        try {
            return startCore()
        }
        catch (err) {
            lock.release() //未完成備份: dist 之狀態與未呼叫前相同或仍有完整備份, 下次 start 可重做, 不留鎖
            throw err
        }
    }

    let restore = () => {
        if (isRefused) {
            say(`[dist-guard] start() 因他行程持有備份而被拒, 不還原(${fdSnap})`)
            return { restored: false, nFiles: 0 }
        }
        if (!fs.existsSync(fpM)) {
            lock.release() //自己持有才會刪(核對 token); 未持有者無動作
            return { restored: false, nFiles: 0 }
        }
        let m = restoreCore() //失敗即拋錯: 備份與鎖皆保留(持有者仍為本行程), 由再次 restore 或下次 start 處理
        rmSnap()
        unlock()
        return { restored: true, nFiles: m.files.length }
    }

    let useBuild = (buildDir, uopt = {}) => {
        //mode 決定是否清空 dist(K3 之例外): 給了而無效或 uopt 非一般物件(V4)即拋錯, 不改用預設
        let mode = 'replace'
        try {
            let rdu = getOptReader('w-package-tools-e2e createDistGuard.useBuild', uopt)
            mode = rdu.strictEnum('mode', 'replace', ['replace', 'overlay'], 'one of replace, overlay')
            if (rdu.read('mode') === null) { //null 亦拒(同改版前), 不悄悄改用預設
                throw new Error('invalid opt.mode: must be one of replace, overlay')
            }
        }
        catch (err) {
            throw new Error(`createDistGuard: ${err.message}`)
        }
        if (isRefused || !fs.existsSync(fpM)) {
            throw new Error('createDistGuard: useBuild 前須先 start()(備份 dist)')
        }
        if (typeof buildDir !== 'string' || buildDir === '') {
            throw new Error('createDistGuard: invalid buildDir: must be a non-empty string')
        }
        let fdBuild = path.resolve(fdProj, buildDir) //以建立當時定案之專案根解析, 其後切換工作目錄不影響
        if (!fs.existsSync(fdBuild) || !isRealDir(fdBuild)) {
            throw new Error('createDistGuard: invalid buildDir: must be an existing directory')
        }
        if (isSameOrAncestor(fdBuild, fdDist) || isSameOrAncestor(fdDist, fdBuild)) {
            throw new Error('createDistGuard: invalid buildDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir')
        }
        let t = listTree(fdBuild, 'buildDir') //含連結即拋錯
        if (mode === 'replace') {
            if (fs.existsSync(fdDist)) {
                listTree(fdDist, 'dist')
            }
            rm(fdDist)
        }
        fs.mkdirSync(fdDist, { recursive: true })
        for (let d of t.dirs) {
            fs.mkdirSync(path.join(fdDist, d), { recursive: true })
        }
        for (let rel of t.files) {
            step('useBuild', rel)
            fs.copyFileSync(path.join(fdBuild, rel), path.join(fdDist, rel))
        }
        return { nFiles: t.files.length }
    }

    let status = () => {
        if (!fs.existsSync(fpM)) {
            return { backedUp: false, same: null, extra: [], missing: [], changed: [], extraDirs: [], missingDirs: [] }
        }
        let m = readManifest()
        let c = compare(m)
        return { backedUp: true, same: isSame(c), ...c }
    }

    return { start, restore, useBuild, status, distDir: fdDist, snapDir: fdSnap }
}


export default createDistGuard
