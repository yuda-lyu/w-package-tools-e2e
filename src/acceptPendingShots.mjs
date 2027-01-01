import fs from 'fs'
import path from 'path'
import { PNG } from 'pngjs'
import reviewPendingShots from './reviewPendingShots.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import fsRealPath from 'wsemi/src/fsRealPath.mjs'
import fsRenameFileSafe from 'wsemi/src/fsRenameFileSafe.mjs'
import genTmpFilePath from 'wsemi/src/genTmpFilePath.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import pathAtCall, { cwdAtCall } from './pathAtCall.mjs'
import sleepSync from './sleepSync.mjs'


//一段(資料夾名或檔名)之長度上限: Windows 為 255 個 UTF-16 碼元, 其他平台為 255 個 UTF-8 位元組
let NAME_MAX = 255


//被他程式短暫占用(掃描、索引)之錯誤碼, 與各次失敗後之等待毫秒(合計300), 同 wsemi fsRenameFileSafe 之預設重試
let BUSY_CODES = ['EPERM', 'EBUSY', 'EACCES']
let BUSY_WAITS = [50, 100, 150]


//執行 fun 並回傳其值; 拋出占用類錯誤者等待後再試, 其餘錯誤與用盡者以該次之錯誤拋出
function retryBusy(fun) {
    for (let i = 0; ; i++) {
        try {
            return fun()
        }
        catch (err) {
            if (i >= BUSY_WAITS.length || !BUSY_CODES.includes(err.code)) {
                throw err
            }
            sleepSync(BUSY_WAITS[i])
        }
    }
}


//標準圖路徑中不能作為名稱之第一段(執行平台不允許之字元、過長; 於 Windows 另含保留名、尾端為點或空白); 皆合者回傳 null
function badNameOf(to) {
    let isWin = process.platform === 'win32'
    let segs = to.slice(path.parse(to).root.length).split(path.sep)
    return segs.find((s) => !isFileName(s, { win32Strict: true }) || (isWin ? s.length : Buffer.byteLength(s)) > NAME_MAX) ?? null
}


//各路徑之上層有無同批之另一個: 回傳同長陣列, 各元素為 ps(絕對路徑)中嚴格位於其上層者之最小序號, 沒有者為 -1
//  逐層往上查表, 不兩兩比對(標籤數多時耗時依標籤數平方成長); Windows 不分大小寫, 長路徑前綴視同沒有
function ancestorsOf(ps) {
    let isWin = process.platform === 'win32'
    let keys = ps.map((p) => {
        let q = path.resolve(p)
        return isWin ? q.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\(?=[a-z]:\\)/i, '').toLowerCase() : q
    })
    let first = new Map()
    keys.forEach((k, i) => {
        if (!first.has(k)) {
            first.set(k, i)
        }
    })
    return keys.map((k) => {
        let r = -1
        for (let up = path.dirname(k); up !== k; k = up, up = path.dirname(k)) {
            let i = first.get(up)
            if (i !== undefined && (r < 0 || i < r)) {
                r = i
            }
        }
        return r
    })
}


//標準圖之資料夾是否存在或可建立: 不可者回傳擋住之路徑, 可者回傳 null。不建立任何東西
//  自標準圖所在資料夾逐層往上找第一個已存在之項目(lstat, 連結不解開), 其須為資料夾或指向既存資料夾之連結; 懸空連結(其目標不存在)與檔案皆使 mkdir 失敗
//  標準圖本身為懸空連結者, 複製時寫入其指向: 不會為其建立資料夾, 故其指向所在之資料夾須已存在
function blockedBy(to) {
    let statOf = (fn, p) => {
        try {
            return fn(p)
        }
        catch (err) {
            return ['ENOENT', 'ENOTDIR'].includes(err.code) ? null : err //其他錯誤(無權限、連結成環)即無從確認, 視為不可
        }
    }
    let isFolder = (p) => {
        let st = statOf(fs.statSync, p)
        return st !== null && !(st instanceof Error) && st.isDirectory()
    }
    let self = statOf(fs.lstatSync, to)
    if (self !== null && !(self instanceof Error) && self.isSymbolicLink() && !fs.existsSync(to)) {
        let real = fsRealPath(to)
        return real !== null && isFolder(path.dirname(real)) ? null : to
    }
    let fd = path.dirname(to)
    while (statOf(fs.lstatSync, fd) === null) {
        let up = path.dirname(fd)
        if (up === fd) {
            return fd //磁碟或分享不存在
        }
        fd = up
    }
    return isFolder(fd) ? null : fd
}


//標準圖是否可寫且可被取代: 唯讀(Windows 之唯讀屬性)、無寫入或刪除權限、正被他程式以不共用寫入或刪除之方式開著者為 false
//  Windows 之 accessSync 只看唯讀屬性, 不看 ACL: 另以可寫方式開啟後立即關閉實測(不寫入, 內容與修改時間不變)
//  why: 就位為改名取代, 所需者為刪除之權限, 故使用者以 ACL 禁止寫入之標準圖若不先擋下會被換掉, 其 ACL 亦隨舊檔消失
//  反之准許寫入而不准許刪除者(他程式不共用刪除、ACL)可寫而不能取代: 另以改名為自己實測(同一檔, 內容、修改時間、名稱皆不變; 他程式准許刪除者改得成); 非 Windows 平台之改名為自己恆成功, 無此判定
//  實測遇占用即重試: 只被短暫占用者不應使整批拒收
//  改名用磁碟上之實際名稱(fsRealPath): 以大小寫不同之寫法改名為自己, Windows 會把檔名改成該寫法; 標準圖本身為連結者所測為其指向, 同就位時所取代者
function canWrite(fp) {
    try {
        fs.accessSync(fp, fs.constants.W_OK)
        let real = fsRealPath(fp) ?? fp
        retryBusy(() => {
            fs.closeSync(fs.openSync(fp, 'r+'))
            fs.renameSync(real, real)
        })
        return true
    }
    catch (err) {
        return false
    }
}


//實際寫入之檔案: 標準圖本身為連結者寫入其指向(改名會換掉連結本身), 其餘為原路徑
function landingOf(to) {
    let st = fs.lstatSync(to, { throwIfNoEntry: false })
    return (st && st.isSymbolicLink() ? fsRealPath(to) : null) ?? to
}


//以改名就位, 回傳 fsRenameFileSafe 之結果物件
//  既有標準圖者取代之; 缺標準圖者不取代既有檔: 目標是否存在只於 fsRenameFileSafe 之入口查一次, 由其重試則等待期間他程式放入之同名檔會被蓋掉, 故改由此處重試, 每次皆重新經過該檢查
function putInPlace(tmp, dst, isMissing) {
    if (!isMissing) {
        return fsRenameFileSafe(tmp, dst, { overwrite: true, useBackupFallback: true })
    }
    try {
        return retryBusy(() => {
            let r = fsRenameFileSafe(tmp, dst, { overwrite: false, retries: 0 })
            if (r.error) {
                throw r.error
            }
            return r
        })
    }
    catch (err) {
        return { error: err }
    }
}


//逐層建立不存在之資料夾, 由本次建立者依序加入 made(上層在前; 其間由他程式建立者不計)
function makeFolder(fd, made) {
    if (fs.existsSync(fd)) {
        return
    }
    if (path.dirname(fd) !== fd) {
        makeFolder(path.dirname(fd), made)
    }
    try {
        fs.mkdirSync(fd)
        made.push(fd)
    }
    catch (err) {
        if (err.code !== 'EEXIST') {
            throw err
        }
    }
}


//清掉本次所建而未用上者: 暫名檔, 與本次新建且仍為空之資料夾(rmdir 不帶遞迴, 非空者失敗而留下); 回傳刪不掉之暫名檔
function cleanUnused(tmps, made) {
    let left = tmps.filter((fp) => fsDeleteFileSafe(fp).error)
    for (let fd of [...made].reverse()) {
        try {
            fs.rmdirSync(fd)
        }
        catch (err) {}
    }
    return left
}


/**
 * 採用比對失敗證據：把指定標籤之最新當次截圖(capture)複製為正式標準圖(收集模式之單趟執行後，審過差異才採用)
 *
 * 只處理labels明列之標籤(未給或空陣列即拋錯，不會改寫任何標準圖)；分三段：檢查、準備、就位。檢查任一標籤不合即整批拒收、一張都不採用，訊息列出全部不合之標籤與原因：
 * ①證據目錄須有該標籤之證據(給since者只看其後)；②正式標準圖路徑取自收集模式之案例清單(baselinePath)；無清單者無法證實其案例結局，須明示legacy:true並以pathOf(label)給定，否則拒收；
 * 相對路徑以明給之root解析，未給root則以案例清單所記比對時之工作目錄(cwd)解析，皆無才用呼叫當時之process.cwd()(自他目錄執行時不寫錯地方)；root與pendingDir本身為相對路徑者亦以呼叫當時之工作目錄解析，其後切換不影響；
 * ③案例清單之outcome為'failed'(案例另因語意斷言、比對錯誤等失敗)者、或證據被不同案例清單引用(conflict)者拒收(截圖可能是壞畫面；修好後重跑該案)；
 * ④證據過期即拒收：有baseline副本者正式標準圖須仍與副本逐位元相同(其後已被改寫即拒收)，缺標準圖之證據(MISSING)者正式標準圖須仍不存在；
 * ⑤capture須為可解碼之PNG；⑥多個標籤指向同一正式標準圖者拒收(後者會覆蓋前者；以檔案身分判定，標準圖尚不存在者以實際位置判定，junction、符號連結(含目標尚不存在之懸空連結)、硬連結、大小寫別名皆視為同一)；
 * ⑦標準圖所在資料夾須已存在或可建立(2026-12-24起)：其路徑經懸空連結(目標不存在)、經檔案而非資料夾、磁碟不存在者拒收；
 * ⑧標準圖路徑之每一段名稱須可使用(2026-12-24起)：含執行平台不允許之字元、過長者拒收，於Windows另拒保留名(如nul)與尾端為點或空白者；⑨既有標準圖須可寫且可被取代(2026-12-24起)：唯讀、無寫入權限、於Windows另含以ACL拒絕寫入或刪除、正被他程式以不共用寫入或不共用刪除之方式開著者拒收(以可寫方式開啟後立即關閉、再改名為自己實測，不寫入，內容、修改時間與檔名皆不變；只被短暫占用者重試3次、合計等待300毫秒)；
 * ⑩同批之標準圖不得有一張之檔案為另一張之上層資料夾(2026-12-24起)。
 *
 * 準備(2026-12-24起)：檢查全部通過後，才對全部標準圖建立資料夾，並把截圖複製為同資料夾之暫名檔(accept-*.tmp)。只有實際寫入時才知之失敗(無權限建立、磁碟已滿等)於此段發生：
 * 刪除本次之暫名檔與本次新建且仍為空之資料夾後拋錯，既有標準圖一個位元組都不變。每張複製後另把暫名檔改名為自己一次：資料夾准許建立而拒絕刪除(ACL)者不能以改名就位，亦於此段失敗(標準圖尚不存在者於檢查時無檔可測，dryRun照樣通過)，其刪不掉之暫名檔列於訊息；暫名檔只被短暫占用(掃描、索引類程式開啟剛寫好之檔)者同樣重試3次。
 * 就位：全部備妥後才逐一以改名取代標準圖(標準圖本身為連結者取代其指向之檔案，連結不變；另有硬連結者只有本路徑換為新圖)。缺標準圖者不取代既有檔：輪到該張時其位置已有檔案者不蓋掉，該張列為未採用；遇占用而重試者每次皆重新檢查，只剩檢查與改名之間之極短時間無法排除。
 * 標準圖正被他程式以共用方式(准許他人刪除，如Node.js之讀取)開著而不能直接取代者，改為先把舊標準圖移開(同資料夾之`<標準圖檔名>.*.tmp`)、截圖就位、再刪除移開者，其間約一次改名之時間標準圖不存在；就位失敗即移回。舊標準圖刪不掉者照常視為已採用，以opt.log告知其路徑。
 * 限制：檢查與準備皆通過後仍可能於就位途中失敗：標準圖於檢查之後才被不准許他人刪除或改名之程式開著、缺標準圖之位置於檢查之後才出現同名檔，或同批兩個缺標準圖之標籤以檢查看不出之寫法指向同一位置(如本機路徑與網路分享路徑，先者就位後，後者即不能就位)。此時已就位者不回復；拋出之訊息列出已採用與未採用之標籤，未採用者維持原狀(舊標準圖移開後移不回者，訊息列出其現在之路徑)、剩餘之暫名檔已刪除，排除原因後只以未採用之標籤重跑即可(已採用者其標準圖已改變，再給會以證據過期拒收；缺標準圖之位置已有檔案者亦同，須先重跑比對)。
 * 行程於準備或就位途中被強制結束者，標準圖資料夾內可能留下accept-*.tmp，可直接刪除；若留下`<標準圖檔名>.*.tmp`，則為移開之舊標準圖，標準圖已不在者將其改回原名即可復原。
 * dryRun為true時只做檢查並回傳預定之複製清單，不建立任何檔案或資料夾
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(只讀其自有屬性)；非一般物件(陣列、函數、類別實例、已撤銷之Proxy等)因含嚴格鍵root而拋錯`acceptPendingShots: invalid opt: must be a readable object`(以reject交回)，先於任何複製
 * @param {Array} opt.labels 輸入要採用之標籤字串陣列(證據檔名之標籤，即比對時之label)，必給，非非空陣列或含空字串即拋錯
 * @param {String} [opt.pendingDir='./testPending'] 輸入證據目錄字串(只讀)，非非空字串視為未給，預設'./testPending'
 * @param {String} [opt.root] 輸入解析相對標準圖路徑之根目錄字串(採用時之寫入目標，嚴格)，給了而非非空字串或含NUL即拋錯，預設為案例清單所記比對時之工作目錄，再預設process.cwd()
 * @param {Function} [opt.pathOf=null] 輸入無案例清單時之標準圖路徑函數(label)=>路徑字串，非函數視為未給，預設null
 * @param {Boolean} [opt.legacy=false] 輸入是否允許採用無案例清單之證據(非收集模式之舊證據)布林值，須併給pathOf，非布林視為未給，預設false
 * @param {Boolean} [opt.dryRun=false] 輸入是否只驗證不寫檔，真值即只驗證不寫檔，預設false
 * @param {Date|Number|String} [opt.since=null] 輸入只採用此時刻(含)之後之證據(同reviewPendingShots；本趟開始時間，免採用前幾趟殘留之舊證據)，原樣交給reviewPendingShots判定，預設null代表全部
 * @param {Function} [opt.log=console.log] 輸入輸出函數，未給取console.log，給了而非函數則不輸出，全部就位後才逐張輸出(舊標準圖刪不掉者另輸出其路徑)，預設console.log
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.pendingDir、opt.pathOf、opt.legacy無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳陣列，元素為{label,cls,from,to}；檢查不合、準備或就位失敗時reject
 * @example
 *
 * import acceptPendingShots from 'w-package-tools-e2e/src/acceptPendingShots.mjs'
 *
 * let done = await acceptPendingShots({ labels: ['sso-edit-eng-E2E-009-4-saved'] })
 * console.log(done) //[{ label, cls: 'CHANGED', from: './testPending/...__capture.png', to: 'C:/proj/test/pics/...png' }]
 *
 */
async function acceptPendingShots(opt = {}) {
    let rd = getOptReader('w-package-tools-e2e acceptPendingShots', opt)

    //root為採用時寫入標準圖之解析根(寫入目標之路徑): 給了而無效或opt非一般物件即拒, 先於任何複製(不靜默改寫到預設根)
    let rootGiven
    try {
        rootGiven = rd.strictPath('root', undefined)
    }
    catch (err) {
        throw new Error(`acceptPendingShots: ${err.message}`)
    }
    //root 與 pendingDir 於呼叫當時定案(先於 reviewPendingShots 之等待), 其後之讀寫一律用定案後之值
    let cwd0 = cwdAtCall()
    let at = (p) => pathAtCall(p, cwd0)
    let labels = rd.read('labels')
    let pendingDir = rd('pendingDir', './testPending', isestr, 'a non-empty string', '\'./testPending\'')
    let pathOf = rd('pathOf', null, isfun, 'a function', 'null')
    let legacy = rd('legacy', false, isbol, 'a boolean', 'false')
    let dryRun = !!rd.read('dryRun') //真值即只驗證不寫檔(維持既有判定, 未知值不致改為寫檔)
    let since = rd.read('since') ?? null
    let logRaw = rd.read('log')
    let log = logRaw === undefined ? console.log : logRaw //未給取console.log; 明給非函數(含null)為不輸出(isfun判定)
    if (!Array.isArray(labels) || labels.length === 0 || labels.some((s) => typeof s !== 'string' || s === '')) {
        throw new Error('acceptPendingShots: invalid opt.labels: must be a non-empty array of non-empty strings')
    }
    let rs = await reviewPendingShots({ pendingDir, labels, since })
    let byLabel = new Map(rs.map((r) => [r.label, r]))
    let plan = []
    let problems = []
    for (let label of labels) {
        let r = byLabel.get(label)
        if (!r) {
            problems.push(`${label}: ${pendingDir} 內無此標籤之證據${since ? '(since 之後)' : ''}`)
            continue
        }
        if (r.outcome === 'failed') {
            problems.push(`${label}: 所屬案例 ${r.caseKey} 另因錯誤失敗(語意斷言、比對錯誤等)，其截圖不得採用；修好後重跑該案`)
            continue
        }
        if (r.conflict) {
            problems.push(`${label}: 證據同時被不同案例或結局之案例清單引用(跨行程撞名等)，無法確認其結局；請重跑比對`)
            continue
        }
        //無案例清單者無法證實其案例結局(清單寫入失敗、遺失或非收集模式之證據): 須明示 legacy 才以 pathOf 採用
        if (!r.caseKey && !legacy) {
            problems.push(`${label}: 無案例清單(無法證實其案例結局)；確為非收集模式之證據者給 legacy:true 並以 pathOf 給路徑`)
            continue
        }
        //相對路徑之根: 明給 root 者以之, 否則以比對當時之工作目錄(案例清單之 cwd), 皆無則呼叫當時之工作目錄
        let base = at(rootGiven ?? (r.cwd || '.'))
        let raw = r.baselinePath || (isfun(pathOf) ? pathOf(label) : null)
        if (!raw) {
            problems.push(`${label}: 無案例清單可取標準圖路徑(非收集模式之證據)，請給 pathOf`)
            continue
        }
        let to = path.resolve(base, raw)
        let bad = badNameOf(to)
        if (bad !== null) {
            problems.push(`${label}: 正式標準圖 ${to} 之路徑含不能使用之名稱(${bad.length > 40 ? `${bad.slice(0, 40)}…, 共 ${bad.length} 字` : bad}: 有不允許之字元、為保留名、尾端為點或空白, 或過長)，請先修好該路徑`)
            continue
        }
        try {
            PNG.sync.read(fs.readFileSync(at(r.capturePath)))
        }
        catch (err) {
            problems.push(`${label}: 證據之 capture 不是可解碼之 PNG(${err.message})`)
            continue
        }
        if (r.baselineCopyPath) {
            if (!fs.existsSync(to) || !fs.readFileSync(to).equals(fs.readFileSync(at(r.baselineCopyPath)))) {
                problems.push(`${label}: 正式標準圖 ${to} 已與證據中之標準圖副本不同(證據過期)，請重跑比對`)
                continue
            }
            if (!canWrite(to)) {
                problems.push(`${label}: 正式標準圖 ${to} 為唯讀或無寫入權限(或不准許刪除、正被他程式開著而不能寫入或取代)，請先解除`)
                continue
            }
        }
        else if (fs.existsSync(to)) {
            problems.push(`${label}: 證據為缺標準圖，但 ${to} 現已存在(證據過期)，請重跑比對`)
            continue
        }
        plan.push({ label, cls: r.cls, from: r.capturePath, to })
    }
    //多個標籤指向同一標準圖: 後者會覆蓋前者, 拒收; 以檔案身分(已存在者之 dev:ino, 含硬連結)或實際位置(尚不存在者以 fsRealPath 解開 junction／符號連結, 含目標尚不存在之懸空連結)判定, Windows 不分大小寫
    //  實際位置取不到者(null: 連結成環、磁碟不存在、無權限等)以路徑字串比對
    let targetId = (p) => {
        let abs = path.resolve(p)
        if (fs.existsSync(abs)) {
            let st = fs.statSync(abs, { bigint: true })
            return `ino:${st.dev}:${st.ino}`
        }
        let id = fsRealPath(abs) ?? abs
        return process.platform === 'win32' ? id.toLowerCase() : id
    }
    let seen = new Map()
    for (let p of plan) {
        let k = targetId(p.to)
        if (seen.has(k)) {
            problems.push(`${p.label}: 與 ${seen.get(k)} 指向同一標準圖 ${p.to}，請只採用其一`)
            continue
        }
        seen.set(k, p.label)
    }
    //每一張之資料夾須已存在或可建立, 且不得為同批另一張之標準圖檔(兩張皆尚不存在時, 先寫入者使後寫入者無法建立資料夾)
    let uppers = ancestorsOf(plan.map((p) => fsRealPath(p.to) ?? p.to))
    plan.forEach((p, i) => {
        let fdBlock = blockedBy(p.to)
        if (fdBlock !== null) {
            problems.push(`${p.label}: 正式標準圖 ${p.to} 之資料夾不存在且無法建立(${fdBlock} 為目標不存在之連結, 或不是資料夾)，請先修好該路徑`)
            return
        }
        let k = uppers[i]
        if (k >= 0) {
            problems.push(`${p.label}: 正式標準圖 ${p.to} 之資料夾與 ${plan[k].label} 之標準圖檔 ${plan[k].to} 為同一路徑，請先修好其一`)
        }
    })
    if (problems.length > 0) {
        throw new Error(`acceptPendingShots: 未採用任何截圖:\n${problems.map((s) => `  - ${s}`).join('\n')}`)
    }
    if (dryRun) {
        return plan
    }

    //準備: 對全部標準圖建立資料夾, 並把截圖複製為同資料夾之暫名檔(先以排他建立之空檔預留); 任一失敗即清掉本次所建者, 既有標準圖皆未動
    //  每張複製後把暫名檔改名為自己一次: 資料夾准許建立而拒絕刪除(ACL)者, 暫名檔不能改名就位, 於此即知而不落到就位途中(缺標準圖者無檔可於檢查時實測)
    let tmps = [] //已建立而尚未就位之暫名檔, 順序同 plan
    let made = []
    let failWith = (head, lines) => {
        let left = cleanUnused(tmps, made)
        if (left.length > 0) {
            lines.push(`暫名檔刪不掉, 請自行刪除: ${left.join(', ')}`)
        }
        return new Error(`acceptPendingShots: ${head}:\n${lines.map((s) => `  - ${s}`).join('\n')}`)
    }
    let dsts = plan.map((p) => landingOf(p.to))
    plan.forEach((p, i) => {
        try {
            let fd = path.dirname(dsts[i])
            makeFolder(fd, made)
            tmps.push(genTmpFilePath('tmp', { fd, prefix: 'accept-', reserve: true }))
            fs.copyFileSync(at(p.from), tmps[i])
            retryBusy(() => fs.renameSync(tmps[i], tmps[i]))
        }
        catch (err) {
            throw failWith('未採用任何截圖', [`${p.label}: 準備寫入正式標準圖 ${p.to} 時失敗(${getErrorMessage(err)})`])
        }
    })

    //就位: 全部備妥後才逐一改名取代; 途中失敗(檢查之後才被他程式占用等)者, 已就位者不回復
    //  overwrite: 缺標準圖者不取代既有檔——檢查時不存在而此時存在者, 為他程式其間放入, 或同批另一標籤經檢查看不出之別名(如本機路徑與網路分享路徑)先就位者, 皆不得蓋掉
    //  useBackupFallback: 標準圖正被他程式以共用方式(准許他人刪除)開著時, Windows 之改名取代恆為 EPERM 而重試無用, 改走「移開舊標準圖 → 就位 → 刪除移開者」(就位失敗即移回); 不准許他人刪除或改名者移不開而照樣失敗
    //  leftovers: 就位成功者為刪不掉之舊標準圖; 失敗者為移不回之舊標準圖(此時標準圖已不在原路徑)
    let olds = [] //刪不掉之舊標準圖之告知, 併入其後失敗之訊息或輸出
    plan.forEach((p, i) => {
        let r = putInPlace(tmps[0], dsts[i], p.cls === 'MISSING')
        let lefts = (r.leftovers ?? []).map((v) => v.fp).join(', ')
        if (r.error) {
            let labelsOf = (ps) => ps.map((v) => v.label).join(', ')
            throw failWith(i === 0 ? '未採用任何截圖' : '只採用了部分截圖(已採用者不回復)', [
                ...(i === 0 ? [] : [`已採用: ${labelsOf(plan.slice(0, i))}`]),
                `未採用: ${labelsOf(plan.slice(i))}`,
                `${p.label}: 取代正式標準圖 ${p.to} 時失敗(${getErrorMessage(r.error)})`,
                ...(lefts === '' ? [] : [`${p.label}: 舊標準圖已移開而移不回, 請自行改回原名: ${lefts}`]),
                ...olds,
            ])
        }
        if (lefts !== '') {
            olds.push(`${p.label}: 已採用, 但舊標準圖刪不掉, 請自行刪除: ${lefts}`)
        }
        tmps.shift()
    })

    if (isfun(log)) {
        for (let p of plan) {
            log(`[accept] ${p.label} (${p.cls}) → ${p.to}`)
        }
        for (let s of olds) {
            log(`[accept] ${s}`)
        }
    }
    return plan
}


export default acceptPendingShots
