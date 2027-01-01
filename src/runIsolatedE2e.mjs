import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import execProcessKillPid from 'wsemi/src/execProcessKillPid.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isChildAlive from './isChildAlive.mjs'
import pathAtCall from './pathAtCall.mjs'
import waitChildExit from './waitChildExit.mjs'


//逾時終止行程樹之指令時限, 與其後等該檔行程結束之上限(毫秒); 仍未結束者照記失敗並續跑, 不無限等待
let KILL_TIMEOUT_MS = 10000
let KILL_WAIT_MS = 5000

//targets 之元素之種類描述(整個 targets 與其元素之訊息共用)
let TARGETS_DESC = 'an array of non-empty file name strings or { file, grep } objects'


//RegExp 判定(wsemi 無 isregex)
let isreg = (v) => Object.prototype.toString.call(v) === '[object RegExp]'


//targets 之一個元素轉為 { file, grep }(grep 未給為空字串, 即整檔執行); 不是非空字串或 { file, grep } 者即拋錯(不回顯輸入值)
let toItem = (t) => {
    if (isestr(t)) {
        return { file: t, grep: '' }
    }
    let file = ''
    let grep = ''
    try {
        let rt = getOptReader('w-package-tools-e2e runIsolatedE2e', t)
        file = rt.strict('file', '', isestr, 'a non-empty string')
        grep = rt.strict('grep', '', (v) => typeof v === 'string', 'a string')
    }
    catch (err) {
        file = ''
    }
    if (file === '') {
        throw new Error(`runIsolatedE2e: invalid opt.targets: must be ${TARGETS_DESC}`)
    }
    return { file, grep }
}


//等一個測試檔之行程結束: resolve 回 { code, timedOut, err }
//  逾時: 以 wsemi execProcessKillPid 終止該行程及其子孫(Windows 為 taskkill /T /F; 其他平台以行程表列出子孫逐一 SIGKILL), 再等其結束(至多 KILL_WAIT_MS)
//  why: 不用 spawnSync 之 timeout——它只殺直接子行程, 測試檔所起之瀏覽器、後端(detached 者)會留在機器上(實測)
//  起不來(error 事件, 如執行檔不存在)者 code 為 null, 同改版前 spawnSync 之 status 為 null; 事件判定而不以 PID 判定, 不受 PID 回收影響
let waitFile = (child, timeoutMs) => {
    return new Promise((resolve) => {
        let timer = null
        let done = (r) => {
            clearTimeout(timer)
            resolve(r)
        }
        let onExit = (code) => done({ code: code ?? null, timedOut: false, err: null })
        child.once('exit', onExit)
        //error 之監聽不移除: 終止失敗等後到之 error 事件不得成為未處理之錯誤
        child.on('error', (err) => {
            if (!child.pid) {
                done({ code: null, timedOut: false, err })
            }
        })
        timer = setTimeout(async () => {
            child.removeListener('exit', onExit) //逾時即定案為失敗, 其後之離開碼不採用
            let err = null
            if (isChildAlive(child)) {
                try {
                    let r = await execProcessKillPid(child.pid, { timeout: KILL_TIMEOUT_MS, returnDetail: true })
                    if (!r.ok && !r.notFound) {
                        err = new Error(r.msg)
                    }
                }
                catch (e) {
                    err = e
                }
            }
            let exited = await waitChildExit(child, KILL_WAIT_MS)
            resolve({ code: null, timedOut: true, err, exited })
        }, timeoutMs)
    })
}


/**
 * 逐檔隔離執行e2e：每個e2e檔以獨立之mocha行程執行，檔與檔之間由beforeEachFile換新後端等狀態
 *
 * why：多個e2e檔塞在單一mocha行程時，會共用被前面測試改過狀態之後端(記憶體內計數、快取、換過設定之實例、RPC正規化過之欄位順序)，
 * 與各檔單獨產製標準圖之環境不同；逐檔各給全新後端即回到單獨執行之狀態。前端通常無狀態且啟動慢，由各檔之startServersOnce沿用。
 * 測試檔以pattern於testDir動態列舉(新增之檔自動納入，不因寫死清單而靜默漏跑)，依檔名排序執行。
 * 只重跑受改動影響之案例時(依差異範圍驗證)，以targets逐檔指定檔案與--grep：每檔仍換新後端。
 * 每檔一律附加mocha之--fail-zero(2026-12-24起；原只加於有grep者)：一個案例都沒有登記之檔(grep對不到、整檔包在不成立之條件內、誤給輔助檔)記為失敗，不假綠。
 * 依條件不跑整檔者，改以describe.skip或於案例內呼叫this.skip()略過：案例仍登記(列為pending)，不算0個。
 * 限制：--fail-zero由mocha於跑到結束時判定，下列情形不在此列，一個案例都沒有執行而仍可能記為通過：行程先以0離開(載入測試檔時或before內呼叫process.exit(0)、頂層await永不完成)、describe.only指向空的describe、專案另有.mocharc而其spec或file列有其他測試檔(併入同一行程執行，其案例計入)。
 * afterAll於開始執行後必呼叫一次：beforeEachFile拋錯或起子行程時遇非作業系統拒絕之錯誤而提早結束者亦呼叫，此時拋出原錯誤，afterAll自己之錯誤只以log輸出；全部檔案跑完者，afterAll之錯誤照拋。設定無效或0檔而於執行前即拋錯者不呼叫。
 * 殺port等屬專案政策，一律以beforeEachFile/afterAll回呼注入，本函數除逾時之測試檔行程樹外不殺任何行程
 *
 * 執行清單為0檔即拋錯而不回報通過(2026-12-24起；目錄給錯、樣式不符、只有資料夾符合樣式或targets為空陣列時原會印出「全部通過」)；確實允許沒有測試檔者明給allowEmpty:true。
 * 每檔以fileTimeoutMs為時限(2026-12-24起)：逾時即終止該檔之mocha行程及其子孫行程、記為失敗(結果另含timedOut:true，code為null)，續跑下一檔，afterAll照常執行。
 * 子孫行程依父子關係找出，故父行程已先結束而脫離者(例如測試檔起了後端而中間之行程已結束)不在其內，由beforeEachFile/afterAll依port收掉。
 * 以非同步方式起子行程(2026-12-24起；原為spawnSync，期間事件迴圈停住)：執行期間本行程之計時器、伺服器與訊號處理器照常運作。
 *
 * 啟動方式：有mocha執行檔(mochaBin，預設projRoot下之node_modules/mocha/bin/mocha.js)時以目前之node直接執行之(不經shell)，否則沿用npx mocha(Windows下經shell)。
 * why：Windows下npx須經cmd.exe，參數被拼接成一行後由cmd.exe重新解析(2026-09-30實測)：| & 切出另一指令(如'E2E-0(0[2-9]|1[0-5])-'被切成管線而exit 255)，
 * < > 為轉向(> 把輸出寫成cwd下之檔案且exit 0)，^ 與 " 被吃掉、空白拆成多個參數、%名稱% 展開為環境變數(皆exit 0，靜默改變篩選)；
 * 括號、[ ]、! , ; = * ? \ 與中文原樣傳遞。Node 24另警告DEP0190。故經npx且於Windows時，參數含空白或 " & | < > ^ % 即於執行前拋錯，不跑被改寫之指令。
 * mocha執行檔之路徑一律以projRoot解析為絕對路徑(spawn之cwd為projRoot，相對路徑會被重複疊加)；明確給定之mochaBin不存在即拋錯，不默默改用npx。
 * 起子行程一律帶windowsHide:true(2026-11-24起)：由無主控台之背景行程(detached、排程)呼叫時，未帶者Windows會為每個mocha行程開一個新視窗；由前景主控台呼叫時子行程沿用該主控台，輸出不變。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，必給之projRoot與testDir因此缺漏而拋錯)，只讀其自有屬性；選配之鍵給了而無效(型別不符)取預設、不拋錯，targets、allowEmpty給了而無效，與mochaBin給了而非字串或檔案不存在者即拋錯
 * @param {String} opt.projRoot 輸入專案根目錄字串(mocha之工作目錄)，相對路徑以呼叫當時之工作目錄解析，spawnFn收到之cwd為絕對路徑
 * @param {String} opt.testDir 輸入測試檔目錄字串
 * @param {RegExp} [opt.pattern=/^e2e-.*\.test\.mjs$/] 輸入測試檔名樣式，預設/^e2e-.*\.test\.mjs$/，有給targets時不使用；只列舉檔案(連結跟進判定)，名稱符合之資料夾不列入(2026-12-24起；mocha會以一個行程跑完資料夾內全部檔案，不再是逐檔隔離)；帶g或y旗標者以去除該兩旗標之複本比對(兩者會使比對自上次命中處續找而略過檔案)，不改動傳入之物件(含lastIndex)
 * @param {Array} [opt.targets] 輸入指定執行之目標陣列，元素為非空檔名字串或{file,grep}物件(grep可省略)，依陣列順序執行；有grep者附加['--grep',grep]。未給(undefined、null)時依pattern列舉；給了而非陣列(字串、Set、物件等)、元素不合上述、檔案不存在或不是檔案(例如資料夾)即拋錯，不改跑全部
 * @param {Boolean} [opt.allowEmpty=false] 輸入執行清單為0檔時是否允許(不執行任何測試檔、afterAll照常執行、回傳results為空陣列)布林值，給了而非布林值即拋錯，預設false(0檔即拋錯)
 * @param {Integer} [opt.fileTimeoutMs=14400000] 輸入每個測試檔之執行上限毫秒數，逾時即終止該檔之行程樹、記為失敗並續跑下一檔，1至2147483647之整數或其十進位數字字串，無效者取預設14400000(4小時)
 * @param {Function} [opt.beforeEachFile] 輸入每檔執行前之回呼(可回傳Promise)，傳入檔名，預設無動作
 * @param {Function} [opt.afterAll] 輸入全部執行後之回呼(可回傳Promise)，中途拋錯而提早結束者亦呼叫，預設無動作
 * @param {Array} [opt.mochaArgs=['--reporter','list','--timeout','300000']] 輸入附加於檔案路徑後之mocha參數陣列(其後固定再附加--fail-zero)
 * @param {String} [opt.mochaBin] 輸入mocha執行檔路徑字串(相對路徑以projRoot解析)，預設為projRoot下之node_modules/mocha/bin/mocha.js，預設者不存在時改用npx；明確給定而不存在即拋錯
 * @param {Function} [opt.spawnFn=spawn] 輸入起子行程之函數(供測試注入)，簽章與回傳同child_process之spawn(回傳之子行程須有pid、exitCode、signalCode並發出exit事件)，預設spawn
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串(供測試注入)，預設process.platform
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.pattern、opt.beforeEachFile、opt.afterAll、opt.mochaArgs、opt.spawnFn、opt.platform、opt.log、opt.fileTimeoutMs無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳物件{results,failed}，results為[{file,code}](有grep者另含grep，逾時者另含timedOut:true)，code為mocha之離開碼(逾時、被訊號終止或起不來者為null)，failed為失敗檔數(code不為0者)
 * @example
 *
 * import runIsolatedE2e from 'w-package-tools-e2e/src/runIsolatedE2e.mjs'
 * import killPortListeners from 'w-package-tools-e2e/src/killPortListeners.mjs'
 *
 * let { failed } = await runIsolatedE2e({
 *     projRoot, testDir,
 *     beforeEachFile: async () => { killPortListeners(11007); await new Promise((r) => setTimeout(r, 2000)) },
 *     afterAll: () => { killPortListeners(11007) },
 * })
 * process.exit(failed === 0 ? 0 : 1)
 *
 * //只重跑受影響之案例(每檔仍換新後端)
 * await runIsolatedE2e({
 *     projRoot, testDir,
 *     targets: [{ file: 'e2e-adduser.test.mjs', grep: 'E2E-0(0[2-9]|1[0-5])-' }, { file: 'e2e-ips.test.mjs', grep: 'E2E-004-' }],
 *     beforeEachFile, afterAll,
 * })
 *
 */
async function runIsolatedE2e(opt = {}) {
    //opt 須為一般物件(非一般物件各鍵視為未給, 必給之 projRoot 與 testDir 因此缺漏而拋錯)且只讀自有屬性
    let rd = getOptReader('w-package-tools-e2e runIsolatedE2e', opt)
    let projRoot = rd.read('projRoot')
    let testDir = rd.read('testDir')
    if (typeof projRoot !== 'string' || projRoot === '') {
        throw new Error('runIsolatedE2e: invalid opt.projRoot: must be a non-empty string')
    }
    if (typeof testDir !== 'string' || testDir === '') {
        throw new Error('runIsolatedE2e: invalid opt.testDir: must be a non-empty string')
    }
    let pattern = rd('pattern', /^e2e-.*\.test\.mjs$/, isreg, 'a RegExp', '/^e2e-.*\\.test\\.mjs$/')
    //targets、allowEmpty 決定跑哪些檔與「一檔都沒跑」是否可接受: 給了而無效即拒絕, 不改用預設(原 targets 非陣列時悄悄改跑全部)
    let targets = null
    let allowEmpty = false
    try {
        targets = rd.strict('targets', null, Array.isArray, TARGETS_DESC)
        allowEmpty = rd.strict('allowEmpty', false, isbol, 'a boolean')
    }
    catch (err) {
        throw new Error(`runIsolatedE2e: ${err.message}`)
    }
    let fileTimeoutMs = rd.int('fileTimeoutMs', 14400000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')
    let beforeEachFile = rd('beforeEachFile', async () => {}, isfun, 'a function', 'a no-op')
    let afterAll = rd('afterAll', async () => {}, isfun, 'a function', 'a no-op')
    let mochaArgs = rd('mochaArgs', ['--reporter', 'list', '--timeout', '300000'], Array.isArray, 'an array', '[\'--reporter\', \'list\', \'--timeout\', \'300000\']')
    //mochaBin: 給了(非 undefined、null)而非字串即拒絕(同給了而檔案不存在之訊息)
    let mochaBin = rd.read('mochaBin') ?? null
    if (mochaBin !== null && typeof mochaBin !== 'string') {
        throw new Error('runIsolatedE2e: invalid opt.mochaBin: must be an existing file')
    }
    let spawnFn = rd('spawnFn', spawn, isfun, 'a function', 'spawn')
    let platform = rd('platform', process.platform, isestr, 'a non-empty string', 'process.platform')
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let isWin = platform === 'win32'
    let rel = path.relative(projRoot, testDir)
    let cwdOfChild = pathAtCall(projRoot) //子行程之工作目錄於呼叫當時定案: 各檔起於 beforeEachFile 等之等待之後, 其間切換工作目錄不影響

    //執行清單: targets 依給定順序; 否則依 pattern 列舉並排序
    //  兩者皆須為檔案: 資料夾(如 '.'、名稱符合樣式之輔助夾)會使 mocha 一次跑其內全部檔案, 不再是逐檔隔離
    let isTestFile = (f) => fsIsFile(path.join(testDir, f), { followLink: true })
    let items
    if (targets !== null) {
        items = Array.from(targets, toItem) //不用 map: 稀疏陣列之空洞亦須檢查
        if (items.some((t) => !isTestFile(t.file))) {
            throw new Error('runIsolatedE2e: invalid opt.targets: must be an array of existing test files')
        }
    }
    else {
        //g、y 旗標使 test 自 lastIndex 起找而隔檔略過: 以去除兩者之複本比對, 傳入之物件不動
        let re = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''))
        items = fs.readdirSync(testDir).filter((f) => re.test(f) && isTestFile(f)).sort().map((f) => ({ file: f, grep: '' }))
    }

    //0 檔: 沒有任何檢查執行過, 不得回報通過(先於一切回呼與子行程)
    if (items.length === 0 && !allowEmpty) {
        throw new Error('runIsolatedE2e: no test files to run (set opt.allowEmpty to true to allow an empty run)')
    }

    //mocha 啟動方式: 有 mocha 執行檔即以 node 直接執行(不經 shell), 否則 npx; 路徑以 projRoot 解析為絕對路徑(spawn 之 cwd 為 projRoot)
    let bin = path.resolve(projRoot, mochaBin || path.join('node_modules', 'mocha', 'bin', 'mocha.js'))
    let useNode = fs.existsSync(bin)
    if (mochaBin && !useNode) {
        throw new Error('runIsolatedE2e: invalid opt.mochaBin: must be an existing file')
    }

    //Windows 下之 npx 退路經 cmd.exe 重新解析參數: 含空白或 " & | < > ^ % 者會被拆開、吃掉、展開或轉向, 執行前即拋錯(一個都不跑)
    if (!useNode && isWin) {
        let bad = items
            .flatMap(({ file, grep }) => [path.join(rel, file), ...mochaArgs, ...(grep ? [grep] : [])])
            .filter((a, i, arr) => /[\s"&|<>^%]/.test(a) && arr.indexOf(a) === i)
        if (bad.length > 0) {
            throw new Error('runIsolatedE2e: invalid opt: must have test file names, grep values and opt.mochaArgs free of whitespace and " & | < > ^ % when mocha runs through npx on Windows (install mocha locally or set opt.mochaBin)')
        }
    }

    let results = []
    let runOne = async ({ file, grep }) => {
        await beforeEachFile(file)
        log(`\n=== [run-e2e-isolated] 執行 ${file}${grep ? ` --grep ${grep}` : ''}（全新後端）===`)
        //--fail-zero: 該檔一個案例都沒有登記時離開碼為 1; 沒有任何檢查執行過者不得記為通過(同上之 0 檔)
        let args = [path.join(rel, file), ...mochaArgs, ...(grep ? ['--grep', grep] : []), '--fail-zero']
        //windowsHide: 本函數常由背景(detached、排程)之腳本呼叫, 無主控台之父行程起子行程時 Windows 會為其開新視窗(使用端之回饋)
        let r
        try {
            let child = useNode
                ? spawnFn(process.execPath, [bin, ...args], { cwd: cwdOfChild, stdio: 'inherit', shell: false, windowsHide: true })
                : spawnFn('npx', ['mocha', ...args], { cwd: cwdOfChild, stdio: 'inherit', shell: isWin, windowsHide: true })
            r = await waitFile(child, fileTimeoutMs)
        }
        catch (err) {
            //作業系統拒絕起行程(spawn 同步拋出, 帶 syscall)者記為該檔失敗並續跑, 同改版前 spawnSync 之 status 為 null; 其他(如 mochaArgs 含非字串)照拋
            if (!err || !err.syscall) {
                throw err
            }
            r = { code: null, timedOut: false, err }
        }
        if (r.timedOut) {
            log(`=== [run-e2e-isolated] ${file} 執行逾 ${fileTimeoutMs} 毫秒, 已終止其行程樹並記為失敗${r.exited ? '' : '(行程仍未結束, 請人工確認)'}${r.err ? `(終止指令失敗: ${getErrorMessage(r.err)})` : ''} ===`)
        }
        else if (r.err) {
            log(`=== [run-e2e-isolated] ${file} 之行程起不來: ${getErrorMessage(r.err)} ===`)
        }
        results.push({ file, ...(grep ? { grep } : {}), code: r.code, ...(r.timedOut ? { timedOut: true } : {}) })
    }
    try {
        for (let item of items) {
            await runOne(item)
        }
    }
    catch (err) {
        //提早結束亦須收尾(後端等由 afterAll 收掉); 原錯誤優先, afterAll 之錯誤只記錄
        try {
            await afterAll()
        }
        catch (e) {
            try {
                log(`=== [run-e2e-isolated] 提早結束後之 afterAll 失敗: ${getErrorMessage(e)} ===`)
            }
            catch (e2) {} //輸出函數自己拋錯者亦不得蓋過原錯誤
        }
        throw err
    }
    await afterAll()

    log('\n=== [run-e2e-isolated] 逐檔結果 ===')
    let failed = 0
    for (let { file, grep, code, timedOut } of results) {
        log(`  ${code === 0 ? '✔' : '✘'} ${file}${grep ? ` --grep ${grep}` : ''} (${timedOut ? '逾時' : `exit ${code}`})`)
        if (code !== 0) {
            failed++
        }
    }
    if (results.length === 0) {
        log('\n未執行任何 e2e 檔(allowEmpty)')
    }
    else {
        log(`\n${failed === 0 ? '✔ e2e 全部通過' : `✘ ${failed} 個 e2e 檔失敗`}`)
    }
    return { results, failed }
}


export default runIsolatedE2e
