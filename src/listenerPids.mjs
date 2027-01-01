import execProcessPortPids from 'wsemi/src/execProcessPortPids.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//本套件查埠與取行程表之逾時(每個子指令): 太短會把忙碌當成查詢失敗(null); 只影響查詢真的失敗時多久才回報(查埠最久約 2 倍, 同步阻塞)
//2026-11-05 實測 useBoth 之查埠: 無負載 0.4 秒; CPU 2 倍超載 12.5 秒(最長 13.2); CPU 4 倍超載加 2000 條連線 20.4 秒(最長 25.5); 取行程表退回 Get-CimInstance 時 CPU 2 倍超載 33 秒
export let PORT_QUERY_TIMEOUT_MS = 60000


/**
 * 查詢監聽指定port之PID(同步)
 *
 * 實際查詢委由wsemi之execProcessPortPids(useSync: true)：判定不依狀態欄，只看「本地埠相符、遠端為萬用位址且遠端埠0」之TCP列。
 * Windows先`netstat -ano`，查無或失敗時再以PowerShell確認(部分系統之netstat會漏列新起之監聽、並把對外連線之狀態錯置為LISTENING，故不單靠netstat判無人)，
 * PowerShell優先呼叫作業系統API(GetExtendedTcpTable)，不可用時退回`Get-NetTCPConnection -LocalPort`，其查無才判無人；其他平台以`lsof -nP -iTCP:<port> -sTCP:LISTEN -t`。無人監聽回傳[]，查詢失敗回傳null(呼叫端不得把null當成無人)。
 *
 * 耗時(useBoth:true，2026-11-05實測)：無負載約0.4秒；1.2萬條TCP連線約0.8～1秒；CPU 2倍超載約12.5秒；CPU 4倍超載加2000條連線約20秒、最長25.5秒。退回`Get-NetTCPConnection`(受限語言模式)時隨連線數增加，1.2萬條約13秒。
 * 子指令阻塞事件迴圈，最久約2倍timeout(Windows)。本套件自身之查詢一律用PORT_QUERY_TIMEOUT_MS；太短會把系統忙碌當成查詢失敗，只有於exit/signal處理器內呼叫(行程要儘快結束)才傳較短之timeout。
 *
 * 要確認「監聽者恰為某行程」(身分確認)或依監聽者殺行程時請傳useBoth:true：netstat有列出時預設不再查PowerShell，可能只得部分監聽者。
 *
 * 依賴可注入，供單元測試。移植自w-web-task test/tools/harnessProc.mjs
 *
 * @param {Number} port 輸入port，須為1~65535之整數(或其十進位數字字串)；其餘輸入(含未給、0、小數、超出範圍、非數字)不查詢，與查詢失敗同回傳null(不拋錯；下游之單元測試釘住此契約)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，不拋錯)，只讀其自有屬性；給了而無效之鍵取預設，預設{}
 * @param {Function} [opt.exec=null] 輸入同步執行子指令函數，格式為(prog, args, { src, timeout, maxBuffer })=>{ status, stdout, error }(與child_process.spawnSync同形)，src為'netstat'、'powershell'、'lsof'，預設null為wsemi內建之spawnSync執行函數(隱藏視窗、不經shell)
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，'win32'走netstat與Get-NetTCPConnection，其餘走lsof，預設process.platform
 * @param {Number} [opt.timeout=10000] 輸入每個子指令之逾時毫秒數，預設10000
 * @param {Boolean} [opt.useBoth=false] 輸入Windows下netstat有查到時是否仍以Get-NetTCPConnection再查並取聯集，為true時Get-NetTCPConnection失敗即回傳null，預設false
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，傳入凍結之事件物件{ type, ... }，type為'run'、'result'、'settle'，失敗之訊息為settle事件之msg，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array|null} 回傳PID字串陣列(去重、由小到大)，無人回傳[]，查詢失敗回傳null
 * @example
 *
 * import listenerPids from 'w-package-tools-e2e/src/listenerPids.mjs'
 *
 * console.log(listenerPids(11007))
 * // => ['18168']
 *
 * console.log(listenerPids(11007, { useBoth: true, timeout: 5000 }))
 * // => ['18168']
 *
 */
function listenerPids(port, opt = {}) {
    //port 非 1~65535 之整數時, wsemi 之同步模式拋錯, 於下方與查詢失敗同處理而回傳 null(維持既有契約: 下游之單元測試釘住「port 不合法回 null」, 故不在此改拋錯)
    //opt 須為一般物件(undefined、null 為未給; 非一般物件各鍵視為未給取預設, 不拋錯)且只讀自有屬性; 給了而無效之鍵取預設
    let rd = getOptReader('w-package-tools-e2e listenerPids', opt)
    let exec = rd('exec', undefined, isfun, 'a function')
    let platform = rd('platform', undefined, isestr, 'a non-empty string')
    let timeout = rd.num('timeout', undefined, { gt: 0, max: 2147483647 }, 'a number greater than 0 and at most 2147483647')
    let useBoth = rd('useBoth', false, isbol, 'a boolean', 'false')
    let onTrace = rd('onTrace', null, isfun, 'a function', 'null')
    //同步模式(useSync: true)失敗即拋錯(新形式); 本函數之契約為查詢失敗回傳 null, 故於此攔下
    let pids = null
    try {
        pids = execProcessPortPids(port, { exec, platform, timeout, useBoth, onTrace, useSync: true })
    }
    catch (err) {
        return null
    }
    return pids.map(String)
}


export default listenerPids
