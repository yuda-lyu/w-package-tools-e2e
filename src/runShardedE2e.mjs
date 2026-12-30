import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import chkValues from 'wsemi/src/chkValues.mjs'
import delay from 'wsemi/src/delay.mjs'
import fsCopyFolder from 'wsemi/src/fsCopyFolder.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import fsReadText from 'wsemi/src/fsReadText.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import getClearPathName from 'wsemi/src/getClearPathName.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import nowms2strp from 'wsemi/src/nowms2strp.mjs'
import planE2eShards from './planE2eShards.mjs'
import listDirLinks from './listDirLinks.mjs'
import removeE2eInstance, { snapshotLinkTarget } from './removeE2eInstance.mjs'
import listenerPids, { PORT_QUERY_TIMEOUT_MS } from './listenerPids.mjs'
import killOwnTree from './killOwnTree.mjs'
import isChildAlive from './isChildAlive.mjs'
import { releaseOwnLockFile, removeOwnLockFile } from './lockFileKit.mjs'
import pidExists from './pidExists.mjs'
import { waitPortsFree } from './checkPortFree.mjs'
import { createE2ePortClaimer } from './reserveE2ePorts.mjs'
import reapShardProcesses, { describePortOwners as describeOwners, fmtKillRecord, listProcessTable, mkKillRecord, sampleShardKnown, walkLiveTree } from './reapShardProcesses.mjs'
import isfun from 'wsemi/src/isfun.mjs'


export { findProcessDescendants, listProcessTable, reapShardProcesses, sampleShardKnown } from './reapShardProcesses.mjs'


let RE_E2E = /^e2e-.*\.test\.mjs$/
let DEFAULT_EXCLUDE = ['node_modules', '.git', 'docs', 'tmp', 'testPending', 'logs', 'sgud', 'test/pics', 'test/_tmp']
let CONFIG_KEYS = ['ports', 'instances', 'officialOnly', 'together', 'durations', 'exclude', 'portStep', 'portTries', 'portWaitMs']
let LOCK_NAME = 'shard.lock'
let SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']
let SIGNAL_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143, SIGBREAK: 149 }
//報告器位於本套件 tools/(模組自身位置, 全域 §7.1 場景 B)
let REPORTER = fileURLToPath(new URL('../tools/shardE2eReporter.cjs', import.meta.url))
let BASIS_OWN = 'own-child-handle'
let HOLD_ENV = 'E2E_PORT_HOLD'
let TREE_SAMPLE_MS = 10000


let min2 = (ms) => Math.round(ms / 600) / 100
let isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

//計時毫秒之範圍(輸入參數之檢測機制 K3: 超過 2147483647 者 setTimeout/setInterval 會改以 1ms 觸發, 逾時計時器立即殺掉各組、進度與取樣空轉, 故視為未給取預設)
let TIMER_SPEC = { use: 'timer', min: 1 }
let TIMER_DESC = 'an integer from 1 to 2147483647'


//記錄非預期之選項(opt.debug 為 true 時印出): V19 格式 `invalid opt.<鍵>: must be <種類描述>, using default <預設>`, 固定詞彙不含輸入值(K9)
function noteBad(probs, key, desc, def) {
    probs.push(`invalid opt.${key}: must be ${desc}, using default ${def}`)
}


//rd.int、rd.num 於「未給或無效」時回傳之代值(非數字之預設, 使 getOptReader 之警告結尾為 using the default; 有效值恆為數字, 不會與之相撞)
let NONE = Object.freeze({})

//讀取拋錯(取描述子或 getter 拋錯)之鍵之代值: 非陣列、非字串, 使 K3 例外之鍵(ports、officialOnly、together)於讀取拋錯時走既有之型別錯誤通道而被拒, 不被當成未給
let UNREADABLE = Object.freeze({})


//整數取值(rd.int: 數字字串去頭尾空白後轉換一次, K4), 給了而無效(含超出 spec 範圍、讀取拋錯)改用預設並記錄(K3, 訊息為固定詞彙不含輸入值, K9)
//  rd 為 getOptReader 之讀取函數(opt 或設定檔), spec 為 iseint 之範圍設定(use、min、max), desc 為其種類描述(英文, 接於 must be 之後)
function readInt(rd, probs, key, def, spec, desc) {
    let v = rd.int(key, NONE, spec, desc)
    if (v !== NONE) {
        return v
    }
    if (rd.status(key) !== 'absent') {
        noteBad(probs, key, desc, def)
    }
    return def
}


//正數(rd.num: 數字字串去頭尾空白後轉換一次, K4)取值, 給了而無效(NaN、Infinity、0、負數、非數字、讀取拋錯)改用預設並記錄(K3, K9)
//  defDesc 省略時記錄之預設值為 def 本身; 預設值須於取用時才算出者(如 os.freemem())傳其固定描述
function readPos(rd, probs, key, def, defDesc) {
    let v = rd.num(key, NONE, { gt: 0 }, 'a positive number')
    if (v !== NONE) {
        return v
    }
    if (rd.status(key) !== 'absent') {
        noteBad(probs, key, 'a positive number', defDesc === undefined ? def : defDesc)
    }
    return def
}


//寫入或刪除目標之路徑選項(workDir、outDir)給了就必須有效: 無效者拋錯而不靜默改用預設(輸入參數之檢測機制 K3 之例外: 寫入與刪除目標)
//  未給(undefined、null)回傳 undefined 由呼叫端用預設; 以 rd.strictPath 讀(讀取拋錯者同為無效), 訊息為其固定詞彙(不含輸入值, K9), 於前冠以函式名
//  呼叫時 opt 已確認為一般物件(root 為必須, 非一般物件之 opt 早已因缺 root 而拋錯), 故不會觸發 rd.strict 對非一般物件之 opt 之拒收
//  winName: 於 Windows 另拒收其他程式無法開啟或刪除之名稱(路徑任一段以點或空白結尾、保留裝置名), 只用於 outDir(留給使用者自行清理之輸出)
function readTargetPath(rd, key, winName = false) {
    try {
        return rd.strictPath(key, undefined, { nonBlank: true, winName })
    }
    catch (err) {
        throw new Error(`runShardedE2e: ${err.message}`)
    }
}


//讀設定檔(可不存在); 未知之鍵即拋錯: 拼錯 officialOnly 等於靜默丟掉限制
function readShardConfig(fp) {
    if (!fs.existsSync(fp)) {
        return { exists: false, cfg: {} }
    }
    let cfg
    try {
        cfg = chkFsResult(fsReadJson(fp), 'failed to read config json')
    }
    catch (err) {
        throw new Error('runShardedE2e: invalid config: must be a readable JSON file')
    }
    if (!isObj(cfg)) {
        throw new Error('runShardedE2e: invalid config: must be an object')
    }
    let unknown = Object.keys(cfg).filter((k) => !CONFIG_KEYS.includes(k))
    if (unknown.length > 0) {
        throw new Error(`runShardedE2e: invalid config: must contain only the keys ${CONFIG_KEYS.join(', ')}`)
    }
    return { exists: true, cfg }
}


//檢查基準埠陣列
function checkPorts(ports) {
    if (!Array.isArray(ports)) {
        throw new Error('runShardedE2e: invalid opt.ports: must be an array')
    }
    //元素須為 1 至 65535 之整數或其十進位數字字串(檢測之值即使用之值: 轉換一次, K4); 訊息為固定詞彙, 不回顯輸入值(K9)
    //  由 chkValues 逐元素判定並轉換(稀疏陣列之空洞視為 undefined 而無效; 存取器元素無效); 其訊息(帶索引)不採用, 維持本函數既有之固定訊息
    let r = chkValues(ports, 'N2', 'ports', { int: true, use: 'port' })
    if (!r.ok) {
        throw new Error('runShardedE2e: invalid opt.ports: must be an array of integers from 1 to 65535')
    }
    return [...new Set(r.vs)]
}


//算各組之實際埠, 並擋掉跨組重疊(例: ports [8080,8180] 且 portStep 100)與溢位
function buildPortTable(groups, ports, portStep) {
    let table = []
    let seen = new Map()
    for (let g of groups) {
        let offset = g.index * portStep
        for (let base of ports) {
            let port = base + offset
            if (port > 65535) {
                throw new Error('runShardedE2e: invalid opt.ports: must keep the port of every group (base port plus offset) at most 65535')
            }
            if (seen.has(port)) {
                throw new Error('runShardedE2e: invalid opt.ports: must give distinct ports to all groups (adjust opt.ports or opt.portStep)')
            }
            seen.set(port, g.index)
            table.push({ group: g.index, base, offset, port })
        }
    }
    return table
}


//鎖檔之持有者是否仍在: PID 存在且起始時間完全相符(查不到起始時間或紀錄無此欄時視為仍在, 收嚴)
function lockHolderAlive(info, ctx = {}) {
    if (!Number.isInteger(info.pid) || !pidExists(info.pid)) {
        return false
    }
    let table = listProcessTable(ctx)
    let cur = table ? table.find((p) => p.pid === info.pid) : null
    if (!cur || !Number.isFinite(info.procCreateMs)) {
        return true
    }
    return cur.startMs === info.procCreateMs
}


//取得鎖: 排他建立; 持有者仍在即拋錯; 已死之鎖在接手守衛(.takeover)內移除後重建, 免兩個接手者都以為取得; 回傳之 text 為自己最後寫入之內容(更新與釋放前據以核對仍為自己之鎖)
function acquireLock(workDir, info, ctx = {}) {
    fs.mkdirSync(workDir, { recursive: true })
    let fp = path.join(workDir, LOCK_NAME)
    let fpGuard = `${fp}.takeover`
    let text = JSON.stringify(info)
    let write = () => fs.writeFileSync(fp, text, { flag: 'wx' })
    try {
        write()
        return { fp, text, stale: null }
    }
    catch (err) {
        if (err.code !== 'EEXIST') {
            throw err
        }
    }
    let read = () => {
        try {
            return chkFsResult(fsReadJson(fp), 'failed to read json')
        }
        catch (err) {
            return null
        }
    }
    let judge = () => {
        let cur = read()
        if (cur) {
            return { cur, alive: lockHolderAlive(cur, ctx) }
        }
        //內容不可讀: 剛建立尚未寫完者視為仍在; 放久了才算已死
        let st = fs.statSync(fp, { throwIfNoEntry: false })
        return { cur: null, alive: !!st && Date.now() - st.mtimeMs < 60000 }
    }
    let first = judge()
    if (first.alive) {
        throw new Error(`runShardedE2e: 同一專案已有執行者(鎖 ${fp}${first.cur ? `, PID ${first.cur.pid}` : ''}), 不可並行`)
    }
    let stGuard = fs.statSync(fpGuard, { throwIfNoEntry: false })
    if (stGuard && Date.now() - stGuard.mtimeMs > 60000) {
        fs.rmSync(fpGuard, { force: true })
    }
    let textGuard = String(process.pid)
    try {
        fs.writeFileSync(fpGuard, textGuard, { flag: 'wx' })
    }
    catch (err) {
        throw new Error(`runShardedE2e: 另一執行者正在接手已死之鎖(${fpGuard}), 不可並行`)
    }
    try {
        let second = judge()
        if (second.alive) {
            throw new Error(`runShardedE2e: 同一專案已有執行者(鎖 ${fp}), 不可並行`)
        }
        fs.rmSync(fp, { force: true })
        write()
        return { fp, text, stale: second.cur || {} }
    }
    finally {
        removeOwnLockFile(fpGuard, textGuard) //守衛逾時者會被他行程換掉, 不刪他人之守衛
    }
}


//釋放鎖並刪空工作目錄(非空表示有實例未移除或鎖仍在, 保留); 鎖檔內容仍為自己所寫者才刪, 已由他人接手、讀不到、已不存在者不刪亦不拋錯, 仍在者印一行
//  已確認為自己之鎖而刪不掉(無權限、被占用)者印警告(鎖檔路徑與錯誤碼): 測試結果已得, 不拋錯、不改離開碼; 本行程結束後該鎖依殘留判定由下次執行接手
function releaseLock(lock, workDir, log) {
    let r = releaseOwnLockFile(lock.fp, lock.text)
    if (r.isOwn && !r.removed) {
        log(`[shard] 警告: 本次之鎖檔刪除失敗(${r.code}), 不影響本次結果; 本行程結束後可手動刪除, 或由下次執行接手: ${lock.fp}`)
    }
    else if (!r.removed && fs.existsSync(lock.fp)) {
        log(`[shard] 鎖檔未刪除(已屬他行程, 或讀不到): ${lock.fp}`)
    }
    try {
        fs.rmdirSync(workDir)
    }
    catch (err) {}
}


//正規化排除路徑
//  不改用 wsemi getClearPathName(p, { sep: '/' }): 輸入為使用者字串, 其會收合中段之重複分隔字元(a//b 成 a/b)而使 .//a 變為 a(舊式為 /a, 絕對路徑而被拒), 結果與舊式不同
function normExclude(list) {
    return list.map((v) => {
        let s = String(v).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
        if (s === '' || s === '.' || path.isAbsolute(s) || s.split('/').includes('..')) {
            throw new Error('runShardedE2e: invalid opt.exclude: must be an array of relative paths inside the project root') //固定詞彙, 不回顯輸入值(K9)
        }
        return s
    })
}


//排除判斷函數: rel 等於排除項或位於其下即排除(Windows 不分大小寫)
function makeExcluded(list) {
    let fold = process.platform === 'win32' ? (s) => s.toLowerCase() : (s) => s
    let items = list.map(fold)
    return (rel) => {
        let r = fold(rel)
        return items.some((e) => r === e || r.startsWith(`${e}/`))
    }
}


//複製專案樹(只用 OS 複製, 不讀檔案內容; .env 亦然): 交 wsemi fsCopyFolder(同步版以 copyFileSync 複製); 被排除者不查不走入, 來源任一層含連結即於寫入前拒收(複製前另有 listDirLinks 列出細節, 此處為防線),
//  目標位於來源內者(workDir 在專案樹內)只在其所在之子樹被排除時放行; 目標須為尚不存在或空之資料夾(不覆寫既有檔, 同原 COPYFILE_EXCL 之意)
async function copyTree(root, dst, isExcluded) {
    if (fs.existsSync(dst) && fs.readdirSync(dst).length > 0) {
        throw new Error('runShardedE2e: 實例目錄已存在且非空, 不覆寫')
    }
    let r = fsCopyFolder(root, dst, { funSkip: (rel) => isExcluded(rel) })
    chkFsResult(r, 'runShardedE2e: 複製專案樹失敗(來源含連結、目標與來源重疊, 或檔案複製錯誤)')
}


//專案是否已依 E2E_PORT_OFFSET 接線: 未接線時各組都用基準埠, 依沿用政策互打而不報錯(只掃 test/ 與 test/tools/ 之 .mjs)
function isPortOffsetAdopted(root, testDir) {
    let fds = [path.join(root, testDir), path.join(root, testDir, 'tools')]
    for (let fd of fds) {
        if (!fs.existsSync(fd)) {
            continue
        }
        for (let f of fs.readdirSync(fd)) {
            if (f.endsWith('.mjs') && /E2E_PORT_OFFSET|resolveE2ePort|reserveE2ePorts/.test(fs.readFileSync(path.join(fd, f), 'utf8'))) {
                return true
            }
        }
    }
    return false
}


//時間字串(輸出夾名): 執行主機之本機時間YYYYMMDD-HHmmss-SSS(供人對照主機時鐘找輸出夾); wsemi nowms2strp回傳YYYYMMDDHHmmssSSS, 只插入分隔
function stamp() {
    return nowms2strp().replace(/(\d{6})(\d{3})$/, '-$1-$2')
}


//mocha 格式之耗時
function fmtWall(ms) {
    return ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60000)}m`
}


//列印分組
function printPlan(plan, table, portStep, log) {
    log(`[shard] 分組 ${plan.instancesUsed} 組(要求 ${plan.instancesRequested}), 預估牆鐘 ${plan.wallMin} 分, 序列合計 ${plan.serialMin} 分`)
    for (let r of plan.reasons) {
        log(`[shard] 調降實例數: ${r}`)
    }
    for (let w of plan.warnings) {
        log(`[shard] 警告: ${w}`)
    }
    if (plan.unknownFiles.length > 0) {
        log(`[shard] 缺 durations(以平均值估算): ${plan.unknownFiles.join(', ')}`)
    }
    for (let g of plan.groups) {
        let ports = table.filter((t) => t.group === g.index).map((t) => t.port)
        log(`[shard]   第 ${g.index} 組 位移 ${g.index * portStep} 埠 [${ports.join(', ')}] 預估 ${g.estMin} 分: ${g.files.join(', ')}`)
    }
}


/**
 * 把一個專案之e2e檔分組，各組放進以埠位移之臨時實例同時跑，彙整結果後移除實例(只跑比對，不寫標準圖)
 *
 * 流程：讀設定(test/tools/e2eShard.json，可不存在，opt可覆寫)→列舉檔案與分組(含記憶體守門)→取鎖→清除上次中斷之殘留→配發各組之埠(每組預約並以實際綁定驗證，不沿用；沒有占用時位移＝組序×portStep；該組之埠被占用或被他人預約時改用下一個空的位移槽，至多試portTries個；含officialOnly之第0組只用位移0，被占用時等待至多portWaitMs；皆未過者於建立實例前拋錯並列出占用者；預約持有至收尾，故單開之自動換埠不會選到)→
 * 檢查來源樹無額外連結→建立實例(排除清單以外整份複製；node_modules與test/pics以junction指回；.env等只複製不讀取)→各實例以E2E_PORT_OFFSET=<配發之位移>執行mocha(cwd為實例根，輸出分寫各組log，不彈視窗)→彙整→收尾。
 * 收尾(成功、失敗、例外、SIGINT、SIGTERM、SIGBREAK、SIGHUP皆執行；Windows之taskkill /F與child.kill為TerminateProcess，處理器來不及執行，由下次開跑之殘留清除處理)：樹狀終止子行程與孤兒→回驗本次各埠已釋放→搬回各實例testPending(不覆蓋)→依全域技能full-run-and-instances §5.5拆連結、回驗、遞迴刪除並確認已不存在。任一步失敗大聲報錯、不繼續刪除該實例、離開碼非0。
 * 鎖檔只更新與刪除內容仍為自己所寫者：執行中已換為他人之鎖、讀不到或已不存在者，收尾時不刪亦不使流程失敗(他人之鎖仍在時工作目錄一併保留)。
 * 未經正面確認身分之行程一律不殺(reapShardProcesses)：取樣、收尾與下次開跑之殘留清除皆同；每次下殺之PID、映像名、起始時間與判定依據寫入[shard]輸出與summary.json。
 * log於執行中即直接寫入outDir(行程被硬殺仍保留)。有失敗、未跑完、某組沒有統計或收尾失敗，exitCode即非0；收到訊號時為128加訊號值。
 * 專案須已依E2E_PORT_OFFSET宣告埠(README §2.10)，ports未給、E2E_REGEN=1或mochaArgs含--baseline皆拋錯。
 *
 * 輸入設定：opt須為一般物件(非一般物件如陣列、字串、類別實例視為未給，因root為必須參數而拋錯)，只讀其自有屬性；除下列給了而無效即拋錯者(root、ports、officialOnly、together、workDir、outDir)外，各鍵給了而無效(型別不符、超範圍、NaN、讀取拋錯)者視為未給、改用預設，opt.debug為true時另輸出一行告知(不含輸入值)。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件，只讀其自有屬性
 * @param {String} opt.root 輸入專案根目錄字串，必須參數(未給、非非空字串或opt非一般物件者拋錯)，須為既有資料夾(連結跟進其目標；指向檔案者拋錯)
 * @param {String} [opt.configPath='test/tools/e2eShard.json'] 輸入設定檔路徑字串，相對路徑以root解析，檔案可不存在；給了而非非空字串者視為未給
 * @param {Array} [opt.ports] 輸入基準埠陣列(元素為1至65535之整數或其十進位數字字串)，覆寫設定檔；實跑時必須給(設定檔或此處)，專案確實無服務者明寫[]；給了而非陣列或含不合法之埠(含讀取拋錯、存取器元素)拋固定詞彙之錯誤、不回顯輸入值
 * @param {Number} [opt.instances=5] 輸入實例數，覆寫設定檔，預設5；正整數或其十進位數字字串，無效者視為未給(由planE2eShards判定)
 * @param {Array} [opt.officialOnly=[]] 輸入只能跑在位移0之檔名陣列(畫面或期望值含主機、埠者)，覆寫設定檔，預設[]；給了而無效者拋錯(由planE2eShards判定，含讀取拋錯)
 * @param {Array} [opt.together=[]] 輸入必須同組之檔名陣列之陣列，覆寫設定檔，預設[]；給了而無效者拋錯(由planE2eShards判定，含讀取拋錯)
 * @param {Object} [opt.durations={}] 輸入各檔耗時(分)物件，只用於分組，覆寫設定檔，缺者以已知檔之平均值估算，預設{}；給了而非物件者視為未給(由planE2eShards判定)
 * @param {Array} [opt.exclude=[]] 輸入額外不複製之路徑陣列(相對root)，覆寫設定檔，預設[]；給了而非陣列者視為未給，含絕對路徑、..、.與空字串之元素拋錯
 * @param {Number} [opt.portStep=100] 輸入各組之埠位移間距，覆寫設定檔，預設100；1至65535之整數或其十進位數字字串，無效者視為未給
 * @param {Number} [opt.portTries=20] 輸入每組最多試幾個位移槽，覆寫設定檔，預設20；給1即只試組序對應之槽，被占用即拋錯；正整數或其十進位數字字串，無效者視為未給
 * @param {Number} [opt.portWaitMs=1800000] 輸入含officialOnly之第0組等待基準埠之上限毫秒數，覆寫設定檔，預設1800000(30分)；1至2147483647之整數或其十進位數字字串，無效者視為未給
 * @param {String} [opt.portRegDir] 輸入埠預約之登錄目錄字串，預設同reserveE2ePorts；給了而非非空字串者視為未給
 * @param {Number} [opt.memPerInstanceGb=1.5] 輸入每實例需要之記憶體(GB)，預設1.5；大於0之有限數(數字字串亦可)，無效者視為未給
 * @param {Number} [opt.availMemGb] 輸入可用記憶體(GB)，預設os.freemem()，供測試注入；須為大於0之有限數(數字字串亦可)，NaN、Infinity、0、負數與非數字視為未給(opt.debug為true時印出一行告知)
 * @param {String} [opt.testDir='test'] 輸入測試檔目錄字串(相對root)，預設'test'；給了而非非空字串者視為未給
 * @param {String} [opt.workDir='<root>/tmp/e2e-shards'] 輸入實例與鎖檔之工作目錄字串，相對路徑以root解析，實例位於<workDir>/inst<N>/<專案名>；實例含.env等憑證副本，須位於gitignore範圍內；為寫入與刪除目標，給了而非字串、空字串、純空白或含NUL字元(含讀取拋錯)者拋錯(不改用預設)，未給(undefined、null)才用預設
 * @param {String} [opt.outDir='<root>/tmp/e2e-shards-out/<時間>'] 輸入各組log、統計與summary.json之輸出目錄字串，相對路徑以root解析；<時間>為執行主機之本機時間YYYYMMDD-HHmmss-SSS；為寫入目標，給了而無效者之處置同workDir(拋錯)，於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)
 * @param {Array} [opt.mochaArgs=['--timeout','180000']] 輸入附加於檔案之後之mocha參數陣列，不可含--reporter、-R、--baseline、--parallel、-p；須為字串陣列(取檢測當下之副本)，給了而無效者視為未給，含禁用之參數者拋錯
 * @param {Number} [opt.groupTimeoutMs=14400000] 輸入每組之執行上限毫秒數，逾時樹狀終止該組並判為未跑完，預設14400000(4小時)；1至2147483647之整數或其十進位數字字串，無效者視為未給
 * @param {Number} [opt.progressMs=300000] 輸入進度列印間隔毫秒數，預設300000(5分)；1至2147483647之整數或其十進位數字字串，無效者視為未給
 * @param {Number} [opt.treeSampleMs=10000] 輸入取樣各組子孫行程之間隔毫秒數，預設10000；取樣結果(只含身分已確認者)寫入鎖檔，供父子鏈中斷時(中間行程已結束)仍能以PID與起始時間辨識孤兒；未曾被取樣之孤兒無從辨識，一律不殺；1至2147483647之整數或其十進位數字字串，無效者視為未給
 * @param {Function} [opt.exec] 輸入同步執行子指令函數，供測試注入行程表與下殺，格式為(prog, args, { src, timeout, maxBuffer })=>{ status, stdout, error }(與child_process.spawnSync同形)，取行程表時src為'powershell'(win32)或'ps'(其他)、下殺時為'kill'(另帶targets)、查埠時為listenerPids之'netstat'、'powershell'、'lsof'，預設為不經shell、隱藏視窗之spawnSync
 * @param {Boolean} [opt.plan=false] 輸入是否只印分組與預估布林值，為true時不取鎖、不建立任何東西、不執行，預設false；須為原始布林值，其餘視為未給
 * @param {Boolean} [opt.updateDurations=false] 輸入是否把實測耗時寫回設定檔布林值，預設false(只印不改檔)；須為原始布林值，其餘視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否印出因非預期值而改用預設之選項布林值，須恰為true才生效，預設false；為true時另由getOptReader對各無效鍵輸出警告(出口為opt.funLog，未給則console.warn)
 * @param {Function} [opt.funLog] 輸入opt.debug為true時之警告輸出函數，格式同getOptReader之opt.funLog，未給或非函數則用console.warn
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log；給了而非函數者視為未給
 * @param {Object} [opt.proc=process] 輸入註冊訊號處理器之對象，供測試注入，預設process；須有函數on，其餘視為未給
 * @returns {Promise} 回傳Promise，resolve回傳物件{planned,exitCode,signal,plan,groups,totals,wallMs,durations,outDir,teardownErrors,kills,killSkipped,knownCount}，groups元素為{index,offset,ports,files,ms,exit,signal,passing,failing,pending,total,complete,note,failures,logPath,resultPath}，totals為{passing,failing,pending,failures,incomplete}，kills元素為{pid,image,startMs,start,basis,phase,result}，killSkipped元素為{pid,image,startMs,start,reason,phase,port}，knownCount為{current,total}；預檢、設定、鎖等開跑前之問題reject(err.kills帶已發生之下殺紀錄，有紀錄時亦寫入outDir之summary.json)
 * @example
 *
 * import runShardedE2e from 'w-package-tools-e2e/src/runShardedE2e.mjs'
 *
 * let r = await runShardedE2e({ root: process.cwd(), ports: [11006, 8090], instances: 5 })
 * process.exit(r.exitCode)
 *
 */
async function runShardedE2e(opt = {}) {
    //opt 須為一般物件(非一般物件視為未給, V4), 只讀其自有屬性; root 為必須參數: 未給、非非空字串或 opt 非一般物件皆拋錯
    let rd = getOptReader('w-package-tools-e2e runShardedE2e', opt)
    let rootOpt = rd.read('root')
    if (typeof rootOpt !== 'string' || rootOpt === '') {
        throw new Error('runShardedE2e: invalid opt: must be an object with a non-empty string root')
    }
    let root = path.resolve(rootOpt)
    //須為資料夾(檔案路徑可通過 existsSync 而其後以他種訊息失敗); 連結(junction、symlink)跟進其目標判定
    if (!fsIsFolder(root, { followLink: true })) {
        throw new Error('runShardedE2e: invalid opt.root: must be an existing directory')
    }
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let proc = rd('proc', process, (v) => !!v && isfun(v.on), 'an object with an on function', 'process')
    let ctx = { exec: rd('exec', undefined, isfun, 'a function') }
    let probs = []

    //設定: opt 覆寫設定檔
    let fpConfig = path.resolve(root, rd('configPath', path.join('test', 'tools', 'e2eShard.json'), isestr, 'a non-empty string', 'test/tools/e2eShard.json'))
    let { cfg } = readShardConfig(fpConfig)
    //srd 為取設定檔值之讀取函數(只含 CONFIG_KEYS 之鍵, 不含 debug, 故不另輸出警告; 無效值之記錄同 opt)
    let srd = getOptReader('w-package-tools-e2e runShardedE2e', cfg, { name: 'cfg' })
    //opt 有給(含給了而無效、讀取拋錯)之鍵以 opt 為準, 未給(undefined、null)才取設定檔
    let rdOf = (k) => (rd.status(k) === 'absent' ? srd : rd)
    //取值(不檢測, 交下游依各鍵之規則處置): 讀取拋錯者取代值 UNREADABLE(非陣列, 使 K3 例外之鍵被拒)
    let pick = (k) => (rd.status(k) === 'unreadable' ? UNREADABLE : rdOf(k).read(k))
    let ports = pick('ports')
    let portsGiven = ports !== undefined && ports !== null
    ports = portsGiven ? checkPorts(ports) : []
    let portStep = readInt(rdOf('portStep'), probs, 'portStep', 100, { use: 'port' }, 'an integer from 1 to 65535')
    let memPerInstanceGb = readPos(rd, probs, 'memPerInstanceGb', 1.5)
    let testDir = rd('testDir', 'test', isestr, 'a non-empty string', 'test')
    let groupTimeoutMs = readInt(rd, probs, 'groupTimeoutMs', 14400000, TIMER_SPEC, TIMER_DESC)
    let progressMs = readInt(rd, probs, 'progressMs', 300000, TIMER_SPEC, TIMER_DESC)
    let treeSampleMs = readInt(rd, probs, 'treeSampleMs', TREE_SAMPLE_MS, TIMER_SPEC, TIMER_DESC)
    let portTries = readInt(rdOf('portTries'), probs, 'portTries', 20, { use: 'count', min: 1 }, 'a positive integer')
    let portWaitMs = readInt(rdOf('portWaitMs'), probs, 'portWaitMs', 1800000, TIMER_SPEC, TIMER_DESC)
    //mochaArgs: 字串陣列(取檢測當下之副本: 檢測之值即使用之值), 給了而無效者改用預設並記錄
    let mochaArgs = null
    rd('mochaArgs', null, (v) => {
        let c = Array.isArray(v) ? [...v] : null
        if (c === null || c.some((s) => typeof s !== 'string')) {
            return false
        }
        mochaArgs = c
        return true
    }, 'an array of strings', '["--timeout","180000"]')
    if (mochaArgs === null) {
        if (rd.status('mochaArgs') !== 'absent') {
            noteBad(probs, 'mochaArgs', 'an array of strings', '["--timeout","180000"]')
        }
        mochaArgs = ['--timeout', '180000']
    }
    let exUser = pick('exclude')
    if (exUser !== undefined && exUser !== null && !Array.isArray(exUser)) {
        noteBad(probs, 'exclude', 'an array', '[]')
        exUser = []
    }
    let exclude = normExclude([...DEFAULT_EXCLUDE, ...(exUser || [])])
    //workDir 為實例之建立與刪除目標、outDir 為輸出目標: 給了而無效者拋錯(不靜默改用預設), 未給才用預設
    let workDir = path.resolve(root, readTargetPath(rd, 'workDir') ?? path.join('tmp', 'e2e-shards'))
    let outDir = path.resolve(root, readTargetPath(rd, 'outDir', true) ?? path.join('tmp', 'e2e-shards-out', stamp()))
    //可用記憶體(GB): 有限正數(含數字字串)才採用, 其餘(NaN、Infinity、0、負數、非數字)視為未給, 取 os.freemem()
    let availMemGb = readPos(rd, probs, 'availMemGb', null, 'os.freemem() in GB')
    if (availMemGb === null) {
        availMemGb = os.freemem() / 2 ** 30
    }
    if (rd.debug) {
        probs.forEach((p) => log(`[shard] ${p}`))
    }

    //工作目錄不得為專案根或其上層(刪除範圍), 也不得落在連結目標內
    if (isPathInside(workDir, root, { includeSelf: true })) {
        throw new Error('runShardedE2e: invalid opt.workDir: must be a directory that is neither the project root nor its ancestor')
    }
    //path.relative 之結果已正規化(Windows 下無重複與尾端分隔字元), 故以 getClearPathName(sep 為 '/')把反斜線改為 '/'; 使用者字串(exclude、testDir)不適用, 見 normExclude
    if (makeExcluded(['node_modules', 'test/pics', '.git'])(getClearPathName(path.relative(root, workDir), { sep: '/' }).path)) {
        throw new Error('runShardedE2e: invalid opt.workDir: must be a directory outside node_modules, test/pics and .git')
    }
    //工作目錄與輸出目錄在專案樹內時不複製
    let inRoot = (p) => (isPathInside(root, p) ? getClearPathName(path.relative(root, p), { sep: '/' }).path : '')
    let isExcluded = makeExcluded([...exclude, inRoot(workDir), inRoot(outDir)].filter(Boolean))

    //列舉與分組
    let fdTest = path.resolve(root, testDir)
    let files = fs.existsSync(fdTest) ? fs.readdirSync(fdTest).filter((f) => RE_E2E.test(f)).sort() : []
    if (files.length === 0) {
        throw new Error(`runShardedE2e: ${fdTest} 內沒有 e2e-*.test.mjs`)
    }
    let plan = planE2eShards({
        files,
        instances: pick('instances'),
        officialOnly: pick('officialOnly'),
        together: pick('together'),
        durations: pick('durations'),
        availMemGb,
        memPerInstanceGb,
    })
    let table = buildPortTable(plan.groups, ports, portStep)
    printPlan(plan, table, portStep, log)
    let base = { plan, groups: [], totals: { passing: 0, failing: 0, pending: 0, failures: [], incomplete: [] }, wallMs: 0, durations: {}, outDir, teardownErrors: [], kills: [], killSkipped: [], knownCount: { current: 0, total: 0 } }

    if (rd('plan', false, isbol, 'a boolean', 'false') === true) {
        if (!portsGiven) {
            log('[shard] 警告: 未給 ports, 實跑時會拋錯(專案確實無服務者明寫 ports: [])')
        }
        return { planned: true, exitCode: 0, signal: null, ...base }
    }

    //開跑前之守門: 皆不建立任何東西
    if (!portsGiven) {
        throw new Error('runShardedE2e: invalid opt.ports: must be given as an array of base ports (use [] when the project has no service)')
    }
    if (process.env.E2E_REGEN === '1') {
        throw new Error('runShardedE2e: 本工具只跑比對; 環境變數 E2E_REGEN=1 會經 test/pics 之 junction 寫入正式標準圖, 請先移除')
    }
    let badArgs = mochaArgs.filter((v) => ['--baseline', '--reporter', '-R', '--parallel', '-p'].includes(v) || /^--reporter=/.test(v))
    if (badArgs.length > 0) {
        throw new Error('runShardedE2e: invalid opt.mochaArgs: must be an array without --baseline, --reporter, -R, --parallel and -p')
    }
    let hasNm = fs.existsSync(path.join(root, 'node_modules', 'mocha', 'bin', 'mocha.js'))
    if (!hasNm) {
        throw new Error(`runShardedE2e: 找不到 ${path.join(root, 'node_modules', 'mocha', 'bin', 'mocha.js')}`)
    }
    if (ports.length > 0 && plan.groups.length > 1 && !isPortOffsetAdopted(root, testDir)) {
        throw new Error(`runShardedE2e: ${testDir}/ 與 ${testDir}/tools/ 之 .mjs 皆未使用 resolveE2ePort 或 E2E_PORT_OFFSET; 專案未接線時各組都用基準埠, 依沿用政策互打而不報錯(導入方式見 README §2.10)`)
    }

    let projName = path.basename(root)
    let instOf = (i) => path.join(workDir, `inst${i}`)
    let projOf = (i) => path.join(instOf(i), projName)
    log(`[shard] 專案根 ${root}`)
    log(`[shard] 工作目錄 ${workDir}`)
    log(`[shard] 輸出目錄 ${outDir}`)

    //連結目標: node_modules 只看兩層名稱(執行中可能新增快取), test/pics 整棵逐檔(工具只讀比對, 不得有任何變動); expectPics 為執行前之快照
    let targetsOf = (expectPics) => [
        { path: path.join(root, 'node_modules'), depth: 2, meta: false, allowAdded: true },
        ...(fs.existsSync(path.join(root, 'test', 'pics')) ? [{ path: path.join(root, 'test', 'pics'), ...(expectPics ? { expect: expectPics } : {}) }] : []),
    ]

    //鎖檔: procCreateMs 為行程表之真實起始時間(取不到時為 null, 他人視為仍在); known 只含身分已確認者
    let tableSelf = listProcessTable(ctx)
    let rowSelf = tableSelf ? tableSelf.find((p) => p.pid === process.pid) : null
    let lockInfo = { pid: process.pid, procCreateMs: rowSelf ? rowSelf.startMs : null, startMs: Date.now(), root, known: [] }
    let lock = acquireLock(workDir, lockInfo, ctx)
    //更新鎖檔, 回傳是否已了結(false 為暫時寫不成, 由下次取樣再寫): 只寫自己之鎖(鎖檔已不存在者重建); 已換為他人之鎖者不寫, 否則他人之鎖被改成自己之內容, 收尾之核對隨之失效
    //  以原子取代寫入: 寫到一半失敗者鎖檔仍為原內容, 收尾仍認得為自己之鎖; 占用時不同步等待(retries 0), 不擋其他計時器
    let writeLock = () => {
        if (fs.existsSync(lock.fp)) {
            let cur = fsReadText(lock.fp).success
            if (cur !== lock.text) {
                return cur !== undefined //讀不到者待下次取樣
            }
        }
        let text = JSON.stringify(lockInfo)
        if (fsWriteTextAtomic(lock.fp, text, { retries: 0 }).error) {
            return false
        }
        lock.text = text
        return true
    }
    //summary.json 以原子取代寫入(寫入中途被終止亦不留半份; 上層資料夾不存在時自動建立); 失敗拋固定訊息之錯誤(其 code 為系統錯誤碼)
    let writeSummary = (obj) => chkFsResult(fsWriteTextAtomic(path.join(outDir, 'summary.json'), JSON.stringify(obj, null, 2)), 'failed to write summary.json')

    let t0 = Date.now()
    let kills = []
    let killSkipped = []
    let knownEver = new Set()
    //埠預約: 持有至收尾; 各組之 mocha 以環境變數繼承(使用端呼叫 reserveE2ePorts 時沿用, 不再換埠)
    let claimer = createE2ePortClaimer({ root, regDir: rd('portRegDir', undefined, isestr, 'a non-empty string'), exec: ctx.exec, log: (s) => log(s.replace(/^\[e2e-port\]/, '[shard]')) })
    //收尾(含終止子行程)途中之輸出: 輸出函數拋錯時略過該則, 收尾照做, 亦不蓋過原錯誤; 一般進度之輸出不經此
    let logSafe = (s) => {
        try {
            log(s)
        }
        catch (err) {}
    }
    //下殺一律經此: 只殺身分已確認者並留紀錄
    let reap = (o) => {
        let r = reapShardProcesses({ ...ctx, log, ...o })
        kills.push(...r.kills)
        killSkipped.push(...r.skipped)
        return r
    }
    let signal = null
    let groups = []
    let started = []
    let created = []
    let onAbort = []
    let fatal = null
    let teardownErrors = []
    let picsBefore = null
    let timerProgress = null
    let timerSample = null

    let handlers = SIGNALS.map((sig) => {
        let h = () => {
            if (signal) {
                logSafe(`[shard] 再次收到 ${sig}: 收尾中, 請稍候(中斷收尾會留下實例)`)
                return
            }
            signal = sig
            logSafe(`[shard] 收到 ${sig}: 終止子行程並收尾`)
            onAbort.forEach((f) => f())
        }
        proc.on(sig, h)
        return [sig, h]
    })

    //清除一個實例(搬回證據、拆連結、回驗、刪除); 失敗只記錄, 不影響其他實例之清除
    let removeInst = (instRoot, expectPics, logInst = log) => {
        let pendingMoves = []
        if (fs.existsSync(instRoot)) {
            for (let ent of fs.readdirSync(instRoot, { withFileTypes: true })) {
                if (ent.isDirectory()) {
                    pendingMoves.push({ from: path.join(instRoot, ent.name, 'testPending'), to: path.join(root, 'testPending') })
                }
            }
        }
        removeE2eInstance({ instRoot, workDir, pendingMoves, targets: targetsOf(expectPics), log: logInst })
    }

    try {
        //上一次中斷之殘留: 先殺其存活且身分相符之子行程, 再依拆除程序清掉; 鎖檔可能已存放數日, 同樣逐筆比對
        if (lock.stale) {
            if (Array.isArray(lock.stale.known)) {
                log(`[shard] 接手已死之鎖(PID ${lock.stale.pid}): 終止其殘留之子行程`)
                let r = reap({
                    known: lock.stale.known,
                    phase: 'stale-lock',
                })
                log(`[shard] 上次殘留: 鎖檔 known ${lock.stale.known.length} 筆, 下殺 ${r.kills.length} 筆`)
            }
            else if (Array.isArray(lock.stale.groups) && lock.stale.groups.length > 0) {
                log(`[shard] 警告: 接手已死之舊格式鎖檔(PID ${lock.stale.pid}), 其 ${lock.stale.groups.length} 筆紀錄無法確認身分, 不下殺; 如有殘留由預檢與刪實例報錯`)
            }
        }
        let staleInsts = fs.readdirSync(workDir).filter((d) => /^inst\d+$/.test(d))
        for (let d of staleInsts) {
            log(`[shard] 清除上次中斷之殘留實例 ${path.join(workDir, d)}`)
            removeInst(path.join(workDir, d), null)
        }
        //剛殺掉殘留行程時埠可能還要片刻才釋放; 真被占用者下方預檢照樣擋下
        if (lock.stale) {
            await waitPortsFree(table.map((t) => t.port), 10000)
        }

        //配發埠: 每組預約其埠並以實際綁定驗證(不沿用); 沒有占用時位移＝組序×portStep, 與未支援換埠前相同
        //被占用或被他人預約: 改用下一個空的位移槽; 含 officialOnly 之第 0 組畫面含埠, 只能用位移 0, 等待不換槽; 皆未過即拋錯, 不建立實例
        let blocked = []
        let usedPorts = new Set()
        let pinnedZero = ports.length > 0 && (pick('officialOnly') || []).length > 0
        let nextTable = []
        let slotsTaken = new Set()
        for (let g of plan.groups) {
            if (signal || ports.length === 0) {
                break
            }
            let gotOffset = null
            let groupBlocked = []
            if (g.index === 0 && pinnedZero) {
                let tWait = Date.now()
                let tLog = 0
                while (true) {
                    //signal 由訊號處理器於等待期間設定
                    if (signal) {
                        break
                    }
                    let r = claimer.tryOffset(ports, 0, { basePorts: ports, group: 0, baseOnly: true })
                    if (r.ok) {
                        gotOffset = 0
                        break
                    }
                    groupBlocked = r.blocked
                    if (Date.now() - tWait >= portWaitMs) {
                        break
                    }
                    if (Date.now() - tLog >= 30000) {
                        tLog = Date.now()
                        log(`[shard] 第 0 組含 officialOnly, 只能用基準埠, 被占用時等待(上限 ${min2(portWaitMs)} 分): ${groupBlocked.map((b) => `埠 ${b.port} ${b.owners}`).join(' | ')}`)
                    }
                    await delay(1000)
                }
            }
            else {
                let slot = g.index
                let tries = 0
                while (tries < portTries) {
                    let offset = slot * portStep
                    let cand = ports.map((b) => b + offset)
                    if (slotsTaken.has(slot) || cand.some((p) => usedPorts.has(p))) {
                        slot++
                        continue
                    }
                    if (cand.some((p) => p > 65535)) {
                        groupBlocked.push({ base: ports[0], offset, port: Math.max(...cand), code: 'OVERFLOW', host: '', owners: '位移後超過 65535' })
                        break
                    }
                    tries++
                    let r = claimer.tryOffset(ports, offset, { basePorts: ports, group: g.index })
                    if (r.ok) {
                        gotOffset = offset
                        slotsTaken.add(slot)
                        break
                    }
                    groupBlocked.push(...r.blocked)
                    slot++
                }
            }
            if (gotOffset === null) {
                blocked.push(...groupBlocked.map((b) => ({ ...b, group: g.index })))
                continue
            }
            if (gotOffset !== g.index * portStep) {
                log(`[shard] 第 ${g.index} 組之埠不可用, 改用位移 ${gotOffset}: ${groupBlocked.map((b) => `埠 ${b.port} ${b.code}${b.host ? `@${b.host}` : ''} ${b.owners}`).join(' | ')}`)
            }
            for (let base of ports) {
                usedPorts.add(base + gotOffset)
                nextTable.push({ group: g.index, base, offset: gotOffset, port: base + gotOffset })
            }
        }
        if (blocked.length > 0) {
            let err = new Error(`runShardedE2e: 預檢失敗, 下列埠無法綁定(不沿用, 未建立任何實例; 未下殺任何占用者):\n${blocked.map((b) => `  第 ${b.group} 組 埠 ${b.port}(基準 ${b.base}+${b.offset}): ${b.code}${b.host ? `@${b.host}` : ''}; ${b.owners}`).join('\n')}`)
            err.blocked = blocked
            throw err
        }
        if (ports.length > 0 && !signal) {
            table = nextTable
        }

        //來源樹內之連結: 不複製之路徑以外不得有連結(node_modules、test/pics 屬排除項, 不在此列)
        let extra = listDirLinks(root, { skip: (rel) => isExcluded(rel) })
        if (extra.length > 0) {
            throw new Error(`runShardedE2e: 來源樹內有不允許之連結(未建立任何實例; 請改為實體檔或列入 exclude):\n${extra.map((l) => `  ${l.rel} -> ${l.target}`).join('\n')}`)
        }

        fs.mkdirSync(outDir, { recursive: true })
        picsBefore = fs.existsSync(path.join(root, 'test', 'pics')) ? snapshotLinkTarget(path.join(root, 'test', 'pics')) : null

        //建立實例
        for (let g of plan.groups) {
            if (signal) {
                break
            }
            let dst = projOf(g.index)
            log(`[shard] 建立實例 ${dst}`)
            created.push(g.index)
            await copyTree(root, dst, isExcluded)
            fs.symlinkSync(path.join(root, 'node_modules'), path.join(dst, 'node_modules'), 'junction')
            if (fs.existsSync(path.join(root, 'test', 'pics'))) {
                fs.mkdirSync(path.join(dst, 'test'), { recursive: true })
                fs.symlinkSync(path.join(root, 'test', 'pics'), path.join(dst, 'test', 'pics'), 'junction')
            }
            //logs 被排除, 但服務啟動時常需此夾
            fs.mkdirSync(path.join(dst, 'logs'), { recursive: true })
            let links = listDirLinks(instOf(g.index)).map((l) => l.rel)
            let expectLinks = [`${projName}/node_modules`, ...(fs.existsSync(path.join(root, 'test', 'pics')) ? [`${projName}/test/pics`] : [])].sort()
            if (JSON.stringify(links) !== JSON.stringify(expectLinks)) {
                throw new Error(`runShardedE2e: 實例內之連結不符預期: ${links.join(', ')}`)
            }
            let lack = g.files.filter((f) => !fs.existsSync(path.join(dst, testDir, f)))
            if (lack.length > 0) {
                throw new Error(`runShardedE2e: 實例內缺測試檔(exclude 排除了?): ${lack.join(', ')}`)
            }
        }

        //根被樹狀終止前留紀錄(taskkill /T 不回報殺了誰, 故以當下之行程表列出; 取不到時只記根)
        let recordStop = (run) => {
            if (run.stopRecorded) {
                return
            }
            run.stopRecorded = true
            let tb = listProcessTable(ctx)
            let row = tb ? tb.find((p) => p.pid === run.pid) : null
            let list = row ? walkLiveTree(tb, [{ row, basis: BASIS_OWN }]) : [{ row: { pid: run.pid, image: '', startMs: null }, basis: BASIS_OWN }]
            for (let v of list) {
                let rec = mkKillRecord(v.row, v.basis, 'stop', 'tree-kill-requested')
                kills.push(rec)
                logSafe(fmtKillRecord(rec))
            }
        }

        //執行
        let runGroup = (g) => {
            let rowsOfGroup = table.filter((t) => t.group === g.index)
            let offset = rowsOfGroup.length > 0 ? rowsOfGroup[0].offset : g.index * portStep
            let cwd = projOf(g.index)
            let logPath = path.join(outDir, `group${g.index}.log`)
            let resultPath = path.join(outDir, `group${g.index}.result.json`)
            let rec = {
                index: g.index,
                offset,
                ports: table.filter((t) => t.group === g.index).map((t) => t.port),
                files: g.files,
                ms: 0,
                exit: null,
                signal: null,
                passing: 0,
                failing: 0,
                pending: 0,
                total: 0,
                complete: false,
                note: '',
                failures: [],
                logPath,
                resultPath,
                fileMs: {},
            }
            groups.push(rec)
            let fd = fs.openSync(logPath, 'a')
            //測試檔引數: testDir 為使用者字串, 不改用 getClearPathName(其會收合 test//sub、去 test/ 之尾端分隔字元而與舊式結果不同), 維持只把反斜線改為 '/'
            let args = [
                'node_modules/mocha/bin/mocha.js',
                '--no-parallel',
                ...g.files.map((f) => `${testDir}/${f}`.replace(/\\/g, '/')),
                ...mochaArgs,
                '--reporter',
                REPORTER,
            ]
            let tStart = Date.now()
            let child = spawn(process.execPath, args, {
                cwd,
                env: { ...process.env, E2E_PORT_OFFSET: String(offset), E2E_SHARD_RESULT: resultPath, [HOLD_ENV]: claimer.token },
                stdio: ['ignore', fd, fd],
                windowsHide: true,
                detached: process.platform !== 'win32',
            })
            fs.closeSync(fd)
            let run = { rec, child, pid: child.pid, startMs: tStart, timedOut: false, done: false, rootSeen: false, stopRecorded: false, known: [] }
            started.push(run)
            run.promise = new Promise((resolve) => {
                let finish = (code, sig, spawnErr) => {
                    if (run.done) {
                        return
                    }
                    run.done = true
                    rec.ms = Date.now() - tStart
                    rec.exit = code
                    rec.signal = sig
                    if (spawnErr) {
                        rec.note = `無法啟動 mocha(${spawnErr.message})`
                    }
                    resolve()
                }
                run.finish = finish
                child.once('error', (err) => finish(null, null, err))
                child.once('close', (code, sig) => finish(code, sig, null))
            })
            run.stop = () => {
                if (!run.done && isChildAlive(child)) {
                    recordStop(run)
                    try {
                        killOwnTree(child)
                    }
                    catch (err) {}
                }
                //kill 後 close 遲遲不來時不得卡住收尾
                if (!run.tForce) {
                    run.tForce = setTimeout(() => run.finish(null, null, null), 20000)
                }
            }
            let tTimeout = setTimeout(() => {
                run.timedOut = true
                logSafe(`[shard] 第 ${g.index} 組逾時(${min2(groupTimeoutMs)} 分), 終止`)
                run.stop()
            }, groupTimeoutMs)
            tTimeout.unref()
            run.promise.then(() => {
                clearTimeout(tTimeout)
                clearTimeout(run.tForce)
            })
            return run
        }

        if (!signal) {
            onAbort.push(() => started.forEach((r) => r.stop()))
            plan.groups.forEach(runGroup)
            let readStat = (p) => {
                try {
                    return chkFsResult(fsReadJson(p), 'failed to read stat json')
                }
                catch (err) {
                    return null
                }
            }
            timerProgress = setInterval(() => {
                let parts = started.map((r) => {
                    let s = readStat(r.rec.resultPath)
                    let cnt = s ? `${s.passing + s.failing + s.pending}/${s.total}(✘${s.failing})` : '尚無統計'
                    return `第${r.rec.index}組 ${r.done ? '完成' : '執行中'} ${cnt}`
                })
                log(`[shard] 進度 ${min2(Date.now() - t0)} 分: ${parts.join(' | ')}`)
            }, progressMs)
            //取樣子孫: 根或中間行程被硬殺後父子鏈即斷(Windows 之 libuv job 只連帶殺直屬子行程, 其下如 shell:true 之服務成孤兒), 故趁存活時記下 PID 與起始時間
            //根: 持有 child 且尚未 exit 時 PID 不會被回收, 由行程表取真實起始時間; 其餘只沿存活父子鏈走, 誤認不會進 known
            let isLockDue = false //known 有變而鎖檔尚未寫成
            let sampleNow = () => {
                let tb = listProcessTable(ctx)
                if (!tb) {
                    return
                }
                let changed = false
                for (let r of started) {
                    let seed = r.known
                    if (!r.rootSeen && !r.done && isChildAlive(r.child)) {
                        let row = tb.find((p) => p.pid === r.pid)
                        if (row) {
                            r.rootSeen = true
                            changed = true
                            seed = [...r.known, { pid: row.pid, startMs: row.startMs, image: row.image || '' }]
                        }
                    }
                    let s = sampleShardKnown(tb, seed)
                    r.known = s.known
                    r.known.forEach((k) => knownEver.add(`${k.pid}@${k.startMs}`))
                    changed = changed || s.added > 0 || s.dropped > 0
                }
                if (changed) {
                    lockInfo.known = started.flatMap((r) => r.known)
                    isLockDue = true
                }
                if (isLockDue) {
                    isLockDue = !writeLock()
                }
            }
            sampleNow()
            timerSample = setInterval(sampleNow, treeSampleMs)
            await Promise.all(started.map((r) => r.promise))
        }
    }
    catch (err) {
        fatal = err
    }
    clearInterval(timerProgress)
    clearInterval(timerSample)

    //收尾: 樹狀終止 → 回驗埠 → 標準圖未動 → 逐實例拆除
    for (let r of started) {
        if (!r.done) {
            r.stop()
        }
    }
    await Promise.all(started.map((r) => r.promise))
    let busyPorts = []
    if (started.length > 0) {
        let knownNow = () => started.flatMap((r) => r.known)
        reap({ known: knownNow(), since: t0, phase: 'teardown', log: logSafe })
        let portsOfRun = started.flatMap((r) => r.rec.ports)
        let busy = await waitPortsFree(portsOfRun, 15000)
        if (busy.length > 0) {
            //仍占埠之監聽者: 開跑後才起之行程不一定是本次的(可能是他人接手該埠), 身分未確認者不下殺, 由下方大聲報錯
            let extra = busy.flatMap((b) => (listenerPids(b.port, { useBoth: true, timeout: PORT_QUERY_TIMEOUT_MS, exec: ctx.exec }) || []).map((pid) => ({ pid: Number(pid), port: b.port })))
            reap({ known: knownNow(), since: t0, extra, phase: 'teardown-port', log: logSafe })
            busy = await waitPortsFree(busy.map((b) => b.port), 15000)
        }
        busyPorts = busy.map((b) => b.port)
        for (let b of busy) {
            teardownErrors.push(`埠 ${b.port} 未釋放: ${b.code}@${b.host}; ${describeOwners(b.port, ctx)}`)
        }
    }
    let knownCount = { current: started.flatMap((r) => r.known).length, total: knownEver.size }
    if (started.length > 0 || kills.length > 0) {
        logSafe(`[shard] 行程清理: known 現存 ${knownCount.current} 筆(累計 ${knownCount.total}), 下殺 ${kills.length} 筆, 未下殺 ${killSkipped.length} 筆`)
    }
    let picsChanged = false
    if (picsBefore) {
        let d = snapshotLinkTarget(path.join(root, 'test', 'pics'))
        let diffKeys = Object.keys({ ...picsBefore.entries, ...d.entries }).filter((k) => picsBefore.entries[k] !== d.entries[k])
        if (diffKeys.length > 0) {
            picsChanged = true
            teardownErrors.push(`test/pics 於本次執行中被改動(工具只讀比對): ${diffKeys.slice(0, 10).join(', ')}${diffKeys.length > 10 ? ` 等 ${diffKeys.length} 項` : ''}`)
        }
    }
    for (let i of created) {
        let inst = instOf(i)
        let rec = started.find((r) => r.rec.index === i)
        if (rec && rec.rec.ports.some((p) => busyPorts.includes(p))) {
            teardownErrors.push(`實例 ${inst} 未刪除: 其埠未釋放(可能仍有行程使用該實例)`)
            continue
        }
        if (picsChanged) {
            teardownErrors.push(`實例 ${inst} 未刪除: test/pics 不完好, 留待查明(實例內含 .env 等憑證副本, 查明後請重跑本工具清除)`)
            continue
        }
        try {
            removeInst(inst, picsBefore, logSafe)
        }
        catch (err) {
            teardownErrors.push(err.message)
        }
    }

    handlers.forEach(([sig, h]) => {
        if (isfun(proc.removeListener)) {
            proc.removeListener(sig, h)
        }
    })
    //預約一律釋放: 埠未釋放者仍在監聽, 他人之實際綁定會擋下
    claimer.releaseAll()
    releaseLock(lock, workDir, logSafe)
    for (let e of teardownErrors) {
        logSafe(`[shard] ✘ 收尾失敗: ${e}`)
    }
    if (teardownErrors.length > 0 && fs.existsSync(workDir)) {
        logSafe(`[shard] ✘ 工作目錄仍存在(可能含 .env 等憑證副本): ${workDir}; 查明後重跑本工具即依拆除程序清除, 切勿直接遞迴刪除或 robocopy 鏡像清除`)
    }

    if (fatal) {
        if (teardownErrors.length > 0) {
            fatal.message = `${fatal.message}\n另有收尾失敗: ${teardownErrors.join(' | ')}`
        }
        fatal.teardownErrors = teardownErrors
        fatal.kills = kills
        //有下殺即須可事後查: 例外路徑沒有彙整, 另寫 summary.json; 沒有下殺則不建立任何東西
        if (kills.length > 0) {
            try {
                writeSummary({ planned: false, fatal: fatal.message, teardownErrors, kills, killSkipped, knownCount, outDir })
            }
            catch (err) {
                logSafe(`[shard] 警告: 寫 summary.json 失敗${err.code ? `(${err.code})` : ''}`)
            }
        }
        throw fatal
    }

    //彙整
    let totals = { passing: 0, failing: 0, pending: 0, failures: [], incomplete: [] }
    for (let r of started) {
        let rec = r.rec
        let s = null
        try {
            s = chkFsResult(fsReadJson(rec.resultPath), 'failed to read result json')
        }
        catch (err) {}
        if (s) {
            rec.passing = s.passing
            rec.failing = s.failing
            rec.pending = s.pending
            rec.total = s.total
            rec.failures = s.failures.map((f) => ({ title: f.title, file: f.file, group: rec.index })) //錯誤訊息(message)只留於該組之結果檔, 彙整之格式不含
            rec.fileMs = s.fileMs || {}
        }
        let ran = rec.passing + rec.failing + rec.pending
        if (!rec.note) {
            if (r.timedOut) {
                rec.note = '逾時'
            }
            else if (!s) {
                rec.note = '未產生統計'
            }
            else if (!s.done && !(s.total > 0 && ran >= s.total)) {
                rec.note = `未跑完(${ran}/${s.total})`
            }
            else if (ran === 0) {
                rec.note = '空跑(0 案例)'
            }
            else if (rec.exit !== 0 && rec.failing === 0) {
                rec.note = `mocha 離開碼 ${rec.exit === null ? `訊號 ${rec.signal}` : rec.exit} 與統計不符`
            }
        }
        rec.complete = !rec.note
        totals.passing += rec.passing
        totals.failing += rec.failing
        totals.pending += rec.pending
        totals.failures.push(...rec.failures)
        if (!rec.complete) {
            totals.incomplete.push(rec.index)
        }
    }
    //未開跑之組(收到訊號時)亦屬未跑完
    for (let g of plan.groups) {
        if (!started.some((r) => r.rec.index === g.index)) {
            totals.incomplete.push(g.index)
        }
    }

    let wallMs = Date.now() - t0
    let durations = {}
    for (let r of started) {
        for (let [f, ms] of Object.entries(r.rec.fileMs)) {
            durations[f] = min2(ms)
        }
    }

    log('[shard] ── 各組結果 ──')
    for (let r of started) {
        let c = r.rec
        log(`[shard] 第 ${c.index} 組 位移 ${c.offset} ${min2(c.ms)} 分 通過 ${c.passing} 失敗 ${c.failing} pending ${c.pending}${c.note ? ` ✘${c.note}` : ''}: ${c.files.join(', ')}`)
    }
    log('')
    log(`  ${totals.passing} passing (${fmtWall(wallMs)})`)
    log(`  ${totals.failing} failing`)
    log(`  ${totals.pending} pending`)
    log('')
    totals.failures.forEach((f, i) => {
        log(`  ${i + 1}) [第${f.group}組${f.file ? ` ${f.file}` : ''}] ${f.title}`)
    })
    if (totals.incomplete.length > 0) {
        log(`[shard] ✘ 未跑完之組: ${[...new Set(totals.incomplete)].join(', ')}`)
    }
    if (Object.keys(durations).length > 0) {
        log('[shard] durations 實測值(分; 可貼回 e2eShard.json):')
        log(JSON.stringify({ durations }, null, 4))
    }
    if (rd('updateDurations', false, isbol, 'a boolean', 'false') === true && Object.keys(durations).length > 0) {
        let { cfg: cur } = readShardConfig(fpConfig)
        cur.durations = { ...(isObj(cur.durations) ? cur.durations : {}), ...durations }
        //原子取代寫入(寫入中途被終止亦不留半份設定檔; 上層資料夾不存在時自動建立); 失敗拋固定訊息之錯誤(其 code 為系統錯誤碼)
        chkFsResult(fsWriteTextAtomic(fpConfig, `${JSON.stringify(cur, null, 4)}\n`), 'runShardedE2e: 寫回設定檔失敗(目標為資料夾或連結、上層無法建立, 或檔案寫入錯誤)')
        log(`[shard] 已寫回 durations: ${fpConfig}`)
    }

    let exitCode = 0
    if (signal) {
        exitCode = SIGNAL_CODES[signal] || 1
    }
    else if (totals.failing > 0 || totals.incomplete.length > 0 || teardownErrors.length > 0) {
        exitCode = 1
    }
    let groupsOut = started.map((r) => r.rec)
    let result = {
        planned: false,
        exitCode,
        signal,
        plan,
        groups: groupsOut,
        totals,
        wallMs,
        durations,
        outDir,
        teardownErrors,
        kills,
        killSkipped,
        knownCount,
    }
    try {
        writeSummary(result)
    }
    catch (err) {
        log(`[shard] 警告: 寫 summary.json 失敗${err.code ? `(${err.code})` : ''}`)
    }
    log(`[shard] log 與統計: ${outDir}`)
    log(`[shard] ${exitCode === 0 ? '✔ 全部通過, 實例已移除' : `✘ 離開碼 ${exitCode}`}`)
    return result
}


export default runShardedE2e
