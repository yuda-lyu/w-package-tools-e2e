import fs from 'fs'
import path from 'path'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import listDirLinks, { isLinkPath } from './listDirLinks.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'


//目錄列舉所得之項目是否為不得往下走、不得搬動之連結: lstat 認得者, 或 Dirent 判為連結而 lstat 回報為資料夾者(掛載點型目錄連結)
//(Dirent 判為連結而 lstat 回報為一般檔者不在此列: 無從往下走, 照一般檔處理, 其大小與修改時間仍列入比對)
let isLinkEntry = (ent, st) => st.isSymbolicLink() || (ent.isSymbolicLink() && st.isDirectory())


//失敗一律以此拋出: step 標明停在哪一步, 其後各步皆未執行(尤其遞迴刪除)
function stepError(step, instRoot, msg) {
    let err = new Error(`removeE2eInstance: [${step}] ${msg}; 實例未刪除: ${instRoot}`)
    err.step = step
    err.instRoot = instRoot
    return err
}


/**
 * 取連結目標之快照(不跟進連結)，供拆除前後比對目標是否完好
 *
 * @param {String} dir 輸入目標目錄字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.depth=Infinity] 輸入遞迴深度(不小於1之整數或Infinity)，1為只列第一層，非預期視為未給，預設Infinity
 * @param {Boolean} [opt.meta=true] 輸入檔案是否記錄大小與修改時間布林值，非布林視為未給，預設true
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{dir,exists,entries}，entries之鍵為相對路徑，值為'd'(目錄)、'l'(連結)或檔案之`大小:修改時間`(meta為false時為'f')
 */
export function snapshotLinkTarget(dir, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e snapshotLinkTarget', opt)
    let depth = rd('depth', Infinity, (v) => v === Infinity || (Number.isInteger(v) && v >= 1), 'a positive integer or Infinity', 'Infinity')
    let meta = rd('meta', true, isbol, 'a boolean', 'true')
    let abs = path.resolve(dir)
    if (!fs.existsSync(abs)) {
        return { dir: abs, exists: false, entries: {} }
    }
    let entries = {}
    let walk = (d, lv) => {
        for (let ent of fs.readdirSync(d, { withFileTypes: true })) {
            let p = path.join(d, ent.name)
            let rel = path.relative(abs, p).replace(/\\/g, '/')
            let st = fs.lstatSync(p)
            if (isLinkEntry(ent, st)) {
                entries[rel] = 'l'
            }
            else if (st.isDirectory()) {
                entries[rel] = 'd'
                if (lv < depth) {
                    walk(p, lv + 1)
                }
            }
            else {
                entries[rel] = meta ? `${st.size}:${st.mtimeMs}` : 'f'
            }
        }
    }
    walk(abs, 1)
    return { dir: abs, exists: true, entries }
}


/**
 * 比對連結目標之兩份快照
 *
 * @param {Object} before 輸入先前之快照
 * @param {Object} after 輸入之後之快照
 * @returns {Object} 回傳物件{missing,changed,added}，三者皆為相對路徑陣列
 */
export function diffLinkTarget(before, after) {
    let missing = []
    let changed = []
    let added = []
    for (let k of Object.keys(before.entries)) {
        if (!(k in after.entries)) {
            missing.push(k)
        }
        else if (before.entries[k] !== after.entries[k]) {
            changed.push(k)
        }
    }
    for (let k of Object.keys(after.entries)) {
        if (!(k in before.entries)) {
            added.push(k)
        }
    }
    if (before.exists && !after.exists) {
        missing.unshift('.')
    }
    return { missing, changed, added }
}


//是否為 snapshotLinkTarget 所回之快照之形狀: 一般物件, exists 為布林值、entries 為一般物件
let isSnapshot = (v) => isPlainObj(v) && isbol(v.exists) && isPlainObj(v.entries)


//目標是否完好: 不缺、不變; allowAdded 為假時也不得多出
function targetProblem(t, before, after) {
    let d = diffLinkTarget(before, after)
    let parts = []
    if (d.missing.length > 0) {
        parts.push(`缺少 ${d.missing.length} 項(${d.missing.slice(0, 5).join(', ')})`)
    }
    if (d.changed.length > 0) {
        parts.push(`變動 ${d.changed.length} 項(${d.changed.slice(0, 5).join(', ')})`)
    }
    if (d.added.length > 0 && !t.allowAdded) {
        parts.push(`多出 ${d.added.length} 項(${d.added.slice(0, 5).join(', ')})`)
    }
    return parts.length > 0 ? `${t.path}: ${parts.join('; ')}` : ''
}


//只拆連結本身: unlink 不成再 rmdir(不帶遞迴, 實體目錄非空時失敗而不會刪內容), 回傳前確認連結已不存在
function removeLink(p) {
    try {
        fs.unlinkSync(p)
    }
    catch (err) {
        fs.rmdirSync(p)
    }
    if (fs.lstatSync(p, { throwIfNoEntry: false })) {
        throw new Error('拆除後仍存在')
    }
}


//撞名時之下一個檔名: 證據檔之 N 加在時間戳之後(<標籤>__<時間戳>-N__<種類>, 同 assertBaselineMatch), 其餘加在副檔名之前
function nextName(name, n) {
    let m = name.match(/^(.+__\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3})(?:-\d+)?(__.+)$/)
    if (m) {
        return `${m[1]}-${n}${m[2]}`
    }
    let ext = path.extname(name)
    return `${name.slice(0, name.length - ext.length)}-${n}${ext}`
}


//搬移目錄內全部檔案至 to, 不覆蓋(排他複製, 撞名加序號); 複製成功才刪來源; 來源本身或其內之連結(含掛載點型目錄連結)不跟進也不搬
function moveFilesNoOverwrite(from, to) {
    let moved = []
    let st = fs.lstatSync(from, { throwIfNoEntry: false })
    if (!st || !st.isDirectory() || isLinkPath(from)) {
        return moved
    }
    let walk = (dir) => {
        for (let ent of fs.readdirSync(dir, { withFileTypes: true })) {
            let name = ent.name
            let p = path.join(dir, name)
            let s = fs.lstatSync(p)
            if (isLinkEntry(ent, s)) {
                continue
            }
            if (s.isDirectory()) {
                walk(p)
                continue
            }
            let relDir = path.relative(from, dir)
            let dstDir = path.join(to, relDir)
            fs.mkdirSync(dstDir, { recursive: true })
            let dst = path.join(dstDir, name)
            for (let n = 1; ; n++) {
                try {
                    fs.copyFileSync(p, dst, fs.constants.COPYFILE_EXCL)
                    break
                }
                catch (err) {
                    if (err.code !== 'EEXIST') {
                        throw err
                    }
                    dst = path.join(dstDir, nextName(name, n))
                }
            }
            fs.unlinkSync(p)
            moved.push(dst)
        }
    }
    walk(from)
    return moved
}


/**
 * 移除一個臨時實例：先搬回失敗證據、以不跟進連結之方式列出並逐一拆除連結、回驗清單為空且連結目標完好，才遞迴刪除並確認已不存在
 *
 * 實例內之連結指向正式專案之node_modules與test/pics：robocopy鏡像空目錄(含/XJ、/XJD)會穿過junction把目標內容刪光，故尚有連結時絕不遞迴刪除(全域技能full-run-and-instances §5.5)。
 * targets之項目，未給expect而路徑不存在、或expect取自不存在之路徑(快照之exists為false；不論該路徑現在是否存在)者，於任何搬移、拆除與刪除之前即拋錯(err.step為'targets')：以「不存在」為基準時，其後之回驗必過或只報多出(allowAdded者亦必過)而等同沒有保護(路徑寫錯時不會有任何提示)；確實允許不存在者於該項明給optional:true。
 * expect給了而不是快照之形狀(一般物件，exists為布林值、entries為一般物件；自檔案讀回者亦須兩鍵俱在)者，同樣於任何搬移、拆除與刪除之前即拋錯(err.step為'targets'；2026-12-24起)。targets為稀疏陣列者，其空洞比照無效之項目，同樣先行拋錯(err.step為'targets')，不略過。
 * 任一步失敗即拋錯(err.step標明停在哪一步)，其後各步皆不執行，不繼續刪除；已拆除連結之實例留待下次執行清除。
 * 呼叫前須已停止實例之服務並回驗(本函數不殺行程)。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(只讀其自有屬性)；非一般物件(陣列、函數、類別實例、已撤銷之Proxy等)因含嚴格鍵而拋錯`removeE2eInstance: invalid opt: must be a readable object`，先於任何搬移、拆除與刪除
 * @param {String} opt.instRoot 輸入實例目錄字串(刪除目標，嚴格)，須位於workDir之直屬下且名稱為inst<N>，必給，缺、非非空字串或含NUL即拋錯，不符守門亦拋錯
 * @param {String} opt.workDir 輸入實例所在之工作目錄字串(嚴格)，必給，缺、非非空字串或含NUL即拋錯
 * @param {Array} [opt.pendingMoves=[]] 輸入失敗證據之搬移陣列(搬移與刪除對象，嚴格)，元素為{from,to}，搬移不覆蓋(撞名加序號)，須先於拆連結與刪除，失敗即不刪除；給了而非陣列即拋錯
 * @param {Array} [opt.targets=[]] 輸入連結目標陣列(保護清單，嚴格；靜默改為[]會略過連結目標之回驗)，元素為{path,depth,meta,allowAdded,expect,optional}，depth、meta同snapshotLinkTarget，allowAdded為true時多出之項不算不完好，expect為先前之快照(snapshotLinkTarget之回傳；undefined、null為未給，以拆連結前當下之快照為準；其他不是快照形狀者即拋錯)，未給expect而path不存在、或expect之exists為false者即拋錯，optional恰為true時允許之；給了而非陣列即拋錯
 * @param {Function} [opt.rmDir] 輸入遞迴刪除函數(dir)，預設為wsemi之fsDeleteFolderSafe(占用類錯誤重試33次、總等待約28秒，失敗以chkFsResult拋錯)，僅供測試注入，非函數視為未給
 * @param {Function} [opt.log=console.log] 輸入輸出函數，非函數視為未給，預設console.log
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.log無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{instRoot,links,moved}，links為已拆除之連結相對路徑陣列，moved為已搬回之檔案路徑陣列
 * @example
 *
 * import removeE2eInstance from 'w-package-tools-e2e/src/removeE2eInstance.mjs'
 *
 * removeE2eInstance({
 *     instRoot: './tmp/e2e-shards/inst1',
 *     workDir: './tmp/e2e-shards',
 *     pendingMoves: [{ from: './tmp/e2e-shards/inst1/w-web-perm/testPending', to: './testPending' }],
 *     targets: [{ path: './node_modules', depth: 2, meta: false, allowAdded: true }, { path: './test/pics' }],
 * })
 *
 */
function removeE2eInstance(opt = {}) {
    //刪除與搬移之對象(instRoot、workDir、pendingMoves)與保護清單(targets: 連結目標完好之回驗)一律嚴格讀取: 給了而無效、或opt非一般物件即拒, 先於任何搬移、拆除與刪除
    //(無效之targets若靜默改為[]會略過連結目標之回驗; 無效之instRoot若改走預設會刪到非預期之夾)
    let rd = getOptReader('w-package-tools-e2e removeE2eInstance', opt)
    let rdStrict = (fn) => {
        try {
            return fn()
        }
        catch (err) {
            throw new Error(`removeE2eInstance: ${err.message}`)
        }
    }
    let instRoot = rdStrict(() => rd.strictPath('instRoot', undefined))
    if (instRoot === undefined) {
        throw new Error('removeE2eInstance: invalid opt.instRoot: must be a non-empty string')
    }
    let workDir = rdStrict(() => rd.strictPath('workDir', undefined))
    if (workDir === undefined) {
        throw new Error('removeE2eInstance: invalid opt.workDir: must be a non-empty string')
    }
    let pendingMoves = rdStrict(() => rd.strict('pendingMoves', [], Array.isArray, 'an array'))
    let targets = rdStrict(() => rd.strict('targets', [], Array.isArray, 'an array'))
    let rmDir = rd.read('rmDir')
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    if (!isfun(rmDir)) {
        //預設遞迴刪除(占用類錯誤有上限重試, 失敗拋錯由下方 step 'rm' 攔下; 標的須為實體資料夾或不存在, 其內連結只移除連結本身)
        //retries 取 33: 其總等待 25*33*34=28050ms, 對齊改版前 fs.rmSync(maxRetries 10、retryDelay 500)之線性退避總等待 27500ms
        rmDir = (dir) => {
            chkFsResult(fsDeleteFolderSafe(dir, { retries: 33 }), 'failed to delete instance folder')
        }
    }
    let inst = path.resolve(instRoot)
    let work = path.resolve(workDir)

    //守門: 遞迴刪除之對象只能是工作目錄直屬之 inst<N>, 路徑組錯時不得刪到別處
    if (path.dirname(inst) !== work || !/^inst\d+$/.test(path.basename(inst))) {
        throw stepError('guard', inst, `對象須為 ${work} 直屬之 inst<N>`)
    }
    if (!fs.existsSync(inst)) {
        return { instRoot: inst, links: [], moved: [] }
    }

    //保護清單先於一切搬移、拆除與刪除查完; 訊息只列項次(自 0 起), 不帶路徑; optional 只認恰為 true
    //  bads: expect 給了而不是快照者(缺 exists 者會使下列之缺項判不出來, 其餘者要到拆完連結後之比對才拋錯)
    //  lacks: 未給 expect(以當下之快照為基準)而路徑不存在, 或 expect 取自不存在之路徑者, 基準為空, 其後之回驗必過(路徑其後已存在者只能報多出, allowAdded 時亦必過), 等同沒有保護
    //    expect 取自存在之路徑而現已不存在者不在此列: 由其後之比對判為不完好
    //  Array.from: 稀疏陣列之空洞轉為 undefined 而於下列讀 expect 時拋錯, 同明給 undefined 之項; 否則 map 與 forEach 略過空洞, 該項等同沒有保護且無提示
    let expects
    let bads
    let lacks
    try {
        targets = Array.from(targets)
        let idxOf = (fn) => targets.map((t, i) => (fn(t, i) ? i : -1)).filter((i) => i >= 0)
        expects = targets.map((t) => t.expect ?? null)
        bads = idxOf((t, i) => expects[i] !== null && !isSnapshot(expects[i]))
        lacks = bads.length > 0 ? [] : idxOf((t, i) => t.optional !== true && (expects[i] === null ? !fs.existsSync(t.path) : !expects[i].exists))
    }
    catch (err) {
        throw stepError('targets', inst, `檢查連結目標失敗(${err.message})`)
    }
    if (bads.length > 0) {
        throw stepError('targets', inst, `expect 不是快照, 須為一般物件且 exists 為布林值、entries 為一般物件(targets 第 ${bads.join(', ')} 項)`)
    }
    if (lacks.length > 0) {
        throw stepError('targets', inst, `連結目標不存在, 或 expect 取自不存在之路徑(targets 第 ${lacks.join(', ')} 項); 允許不存在者於該項明給 optional: true`)
    }

    //搬回失敗證據(先於一切刪除動作)
    let moved = []
    try {
        for (let { from, to } of pendingMoves) {
            moved.push(...moveFilesNoOverwrite(path.resolve(from), path.resolve(to)))
        }
    }
    catch (err) {
        throw stepError('pending', inst, `搬回失敗證據失敗(${err.message})`)
    }

    //列出連結(不跟進); 枚舉失敗不得視為沒有連結
    let links
    try {
        links = listDirLinks(inst)
    }
    catch (err) {
        throw stepError('listLinks', inst, `列出連結失敗(${err.message})`)
    }

    //目標之基準: 給了 expect 者比對整輪(例: 執行前之標準圖快照), 否則比對拆連結前後
    let bases
    try {
        bases = targets.map((t, i) => expects[i] ?? snapshotLinkTarget(t.path, t))
    }
    catch (err) {
        throw stepError('targets', inst, `取連結目標快照失敗(${err.message})`)
    }

    //逐一拆除, 只拆連結本身
    let removed = []
    for (let l of links) {
        try {
            removeLink(l.path)
            removed.push(l.rel)
        }
        catch (err) {
            throw stepError('unlink', inst, `拆除連結失敗 ${l.path}(${err.message})`)
        }
    }

    //回驗: 清單須為空
    let remain
    try {
        remain = listDirLinks(inst)
    }
    catch (err) {
        throw stepError('relist', inst, `回驗連結失敗(${err.message})`)
    }
    if (remain.length > 0) {
        throw stepError('relist', inst, `拆除後仍有連結: ${remain.map((v) => v.rel).join(', ')}`)
    }

    //回驗: 目標完好
    let checkTargets = (step) => {
        let probs = []
        try {
            targets.forEach((t, i) => {
                let p = targetProblem(t, bases[i], snapshotLinkTarget(t.path, t))
                if (p) {
                    probs.push(p)
                }
            })
        }
        catch (err) {
            throw stepError(step, inst, `取連結目標快照失敗(${err.message})`)
        }
        if (probs.length > 0) {
            throw stepError(step, inst, `連結目標不完好: ${probs.join(' | ')}`)
        }
    }
    checkTargets('targets')

    //此時實例內已無連結, 才遞迴刪除並確認已不存在
    try {
        rmDir(inst)
    }
    catch (err) {
        throw stepError('rm', inst, `刪除失敗(${err.message}; 實例內已無連結)`)
    }
    if (fs.existsSync(inst)) {
        throw stepError('rm', inst, '刪除後仍存在(實例內已無連結)')
    }
    checkTargets('targetsAfter')

    log(`[e2e-instance] 已移除 ${inst}(拆連結 ${removed.length} 個、搬回證據 ${moved.length} 檔)`)
    return { instRoot: inst, links: removed, moved }
}


export default removeE2eInstance
