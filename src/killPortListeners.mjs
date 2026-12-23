import getOptReader from 'wsemi/src/getOptReader.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import execProcessKillPid from 'wsemi/src/execProcessKillPid.mjs'
import listenerPids from './listenerPids.mjs'


/**
 * 殺監聽指定port之全部行程(含其行程樹；同步)
 *
 * 【政策】本函數會殺非本行程所建立之行程，只可用於「該port專屬本專案」且已於專案映射表明文登錄之情形
 * (例如重啟本專案後端而port被手動啟動之同專案後端佔用、逐檔隔離runner每檔前換新後端)；絕不可用於他專案或共用port。
 * 以listenerPids(useBoth:true)查監聽者(殺行程須完整集合，不接受netstat漏列之部分結果)；
 * 預設(未給opt.exec)以wsemi之execProcessKillPid(useSync: true、returnDetail: true)連行程樹一併殺：Windows為`taskkill /T /F`(絕對路徑、隱藏視窗)，其他平台先以`ps`列舉其子孫，由深至淺以SIGKILL終止，最後終止該行程(`ps`失敗時只終止該行程)，依實際之process.platform判定；
 * 給了opt.exec(測試替身)者維持以該函數下殺該行程之單一指令(Windows為`taskkill /F /T /PID`，其他平台為`kill -9`)，偽造之PID不致進入真實之下殺；exclude內之PID(預設本行程)本身不下殺(其為被殺監聽者之子孫時仍隨該樹終止，與原taskkill /T相同)
 *
 * @param {Number} port 輸入port，必給，須為1~65535之整數(或其十進位數字字串)；其餘輸入(含未給、0、小數、超出範圍、非數字)於查詢與下殺前拋錯killPortListeners: invalid port: must be an integer from 1 to 65535(不回傳{ pids: null, killed: [] }，那專指查詢失敗)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給)，只讀其自有屬性，預設{}；給了而非一般物件(陣列、函數、數字、字串、類別實例、Map、已撤銷之Proxy)者，於查詢與下殺前拋錯(killPortListeners: invalid opt: must be a readable object)，因exclude為保護清單，不得靜默改用預設
 * @param {Function} [opt.exec] 輸入同步執行子指令函數，供測試注入，查詢與下殺共用，格式為(prog, args, { src, timeout, maxBuffer })=>{ status, stdout, error }(與child_process.spawnSync同形)，查詢之src為'netstat'、'powershell'、'lsof'，下殺之src為'taskkill'、'kill'；未給時查詢用listenerPids之預設(不經shell、隱藏視窗之spawnSync)，下殺用wsemi之execProcessKillPid(useSync: true、returnDetail: true，行程樹)；非函數視為未給
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串(非空字串)，決定查詢監聽者之指令與給了opt.exec時之下殺指令，預設process.platform；預設之下殺(未給opt.exec)依實際之process.platform，不受此值影響；非非空字串視為未給
 * @param {Number} [opt.timeout=10000] 輸入每個子指令之逾時毫秒數(大於0且不超過2147483647之數字或十進位數字字串)，查詢與下殺皆用，於exit/signal處理器內呼叫時宜給較短值，非預期之輸入視為未給，預設10000
 * @param {Array} [opt.exclude=[process.pid]] 輸入不殺之PID(整數或其十進位數字字串)陣列，預設[process.pid]；給了而非陣列或含非PID之元素者於下殺前拋錯(保護清單不得靜默改用預設)
 * @returns {Object} 回傳物件{pids,killed}，pids為查得之監聽PID字串陣列(查詢失敗時為null)，killed為已下殺成功之PID字串陣列
 * @example
 *
 * import killPortListeners from 'w-package-tools-e2e/src/killPortListeners.mjs'
 *
 * let r = killPortListeners(11007)
 * console.log(r)
 * // => { pids: ['18168'], killed: ['18168'] }
 *
 */
function killPortListeners(port, opt) {
    //port 為必給參數(K2): 非 1~65535 之整數(含十進位數字字串)即拋錯(先於任何查詢與下殺), 不回 { pids: null, killed: [] }(那專指「查詢失敗」, 呼叫端不得把它當成無人)
    if (!iseint(port, { use: 'port' })) {
        throw new Error('killPortListeners: invalid port: must be an integer from 1 to 65535')
    }
    //opt: undefined、null 為未給; 給了而非一般物件(陣列、函數、數字、字串、類別實例、Map、已撤銷之 Proxy)者, 一般鍵視為未給取預設, 讀 exclude(K3 例外鍵, 保護清單)時拒(V4)
    let rd = getOptReader('w-package-tools-e2e killPortListeners', opt)
    let exec = rd('exec', undefined, isfun, 'a function')
    let platform = rd('platform', process.platform, isestr, 'a non-empty string', 'process.platform')
    //逾時: 大於 0 且不超過 2147483647 之數字或其十進位數字字串; 其餘(非正數、非數字、Infinity、十六進位字串、布林、陣列、超過計時上限)為預設; 小數進位為整數(spawnSync之timeout須為整數)
    let to = Math.ceil(rd.num('timeout', 10000, { gt: 0, max: 2147483647 }, 'a number greater than 0 and at most 2147483647'))
    //不殺之 PID: 未給(undefined、null)取預設[process.pid]; 給了(含讀取拋錯)須為 PID(整數或其十進位數字字串)之陣列, 否則於下殺前即拋錯——
    //  決定「不殺誰」之保護清單不得靜默改用預設(使用者要保護之行程會被殺掉, K3 之例外: 影響刪除與下殺之鍵); 訊息為固定詞彙, 不回顯輸入值(K9)
    //  opt 給了而非一般物件(V4)者同拒, 訊息為 killPortListeners: invalid opt: must be a readable object(wsemi rd.strict 自帶); 取檢測當下之副本(檢測之值即使用之值)
    let ex = [String(process.pid)]
    let list = null
    try {
        rd.strict('exclude', null, (v) => {
            let c = Array.isArray(v) ? Array.from(v) : null
            if (c === null || c.some((p) => !iseint(p, { use: 'int32', min: 0 }))) {
                return false
            }
            list = c
            return true
        }, 'an array of integer PIDs')
    }
    catch (err) {
        throw new Error(`killPortListeners: ${err.message}`)
    }
    if (list !== null) {
        ex = list.map((p) => String(Number(p)))
    }
    let pids = listenerPids(port, { exec, platform, timeout: to, useBoth: true })
    if (pids === null) {
        return { pids: null, killed: [] }
    }
    //下殺: 預設(未注入 exec)以 wsemi 之 execProcessKillPid(useSync: true) 殺整棵行程樹(Windows 為 taskkill /T /F; POSIX 為列舉子孫後由深至淺 SIGKILL, 最後殺該行程),
    //  依實際之 process.platform 判定; 注入 exec 者(測試替身)維持以 exec 下殺該行程之單一指令形, 偽造之 PID 不致進入真實之下殺
    let injected = isfun(exec)
    let killed = []
    for (let pid of pids) {
        if (ex.includes(String(pid))) continue
        try {
            if (injected) {
                let win = platform === 'win32'
                let src = win ? 'taskkill' : 'kill'
                let prog = win ? 'taskkill' : 'sh'
                let args = win ? ['/F', '/T', '/PID', String(pid)] : ['-c', 'kill -9 "$1"', 'sh', String(pid)]
                let r = exec(prog, args, { src, timeout: to, maxBuffer: 1024 * 1024 })
                if (r && !r.error && r.status === 0) {
                    killed.push(String(pid))
                }
            }
            else {
                //同步模式(useSync: true)之新形式於 pid 無效時拋錯; returnDetail 取明細物件, 成敗以其 ok 判定(殺程序失敗不拋)
                let d = execProcessKillPid(pid, { timeout: to, returnDetail: true, useSync: true })
                if (d && d.ok === true) {
                    killed.push(String(pid))
                }
            }
        }
        catch (e) {} //已結束或無權限; 是否釋放由呼叫端回驗
    }
    return { pids, killed }
}


export default killPortListeners
