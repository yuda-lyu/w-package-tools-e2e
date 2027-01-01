import getOptReader from 'wsemi/src/getOptReader.mjs'
import iseint from 'wsemi/src/iseint.mjs'


//本行程已取過實際埠之基準埠: reserveE2ePorts 據以擋下「保留前已取值」(其後換埠時那些值會過期); 拋錯者沒有取得值, 不記
export let resolvedBasePorts = new Set()


/**
 * 依環境變數E2E_PORT_OFFSET把基準埠位移為本實例之實際埠(多開臨時實例與自動換埠共用；自動換埠由reserveE2ePorts寫入位移)
 *
 * 實際埠＝基準埠＋位移；位移未設、空字串或為0時原樣回傳基準埠(不驗證、不轉型，與未支援位移前逐位元一致)。
 * 位移須為非負整數字串，位移後之埠須為1～65535之整數，否則拋錯(不靜默沿用基準埠：沿用即會連到他實例之服務)。
 * 專案端只宣告基準埠：服務以createServiceManager之services[].port宣告(其內部已套用位移，spawn收到之port即實際埠)，
 * 前端網址、設定檔內之埠、killPortListeners之對象等其餘組埠處一律經本函數取實際埠。probeHttp收完整網址，不另位移
 *
 * @param {Number} basePort 輸入基準埠，1至65535之整數或其十進位數字字串(去頭尾空白後轉換一次；位移為0時原樣回傳、不驗證)，位移後須仍為1至65535；其餘(小數、十六進位字串、布林、陣列、BigInt等)拋固定詞彙之錯誤、不回顯輸入值
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，預設process.env
 * @param {String} [opt.offsetEnv='E2E_PORT_OFFSET'] 輸入位移之環境變數名稱字串，預設'E2E_PORT_OFFSET'
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Number} 回傳實際埠
 * @example
 *
 * import resolveE2ePort from 'w-package-tools-e2e/src/resolveE2ePort.mjs'
 *
 * //E2E_PORT_OFFSET=100 時
 * let baseUrl = `http://127.0.0.1:${resolveE2ePort(8080)}` //http://127.0.0.1:8180
 *
 */
function resolveE2ePort(basePort, opt) {

    //opt: undefined、null 為未給, 非一般物件視為{}; env 須為物件、offsetEnv 須為非空字串, 非預期之輸入視為未給(取預設, K3)
    let rd = getOptReader('w-package-tools-e2e resolveE2ePort', opt)
    let env = rd('env', process.env, (v) => v !== null && typeof v === 'object', 'an object', 'process.env')
    let offsetEnv = rd('offsetEnv', 'E2E_PORT_OFFSET', (v) => typeof v === 'string' && v !== '', 'a non-empty string', 'E2E_PORT_OFFSET')
    //回傳實際埠之唯一出口: 記下已取值之基準埠
    let done = (port) => {
        if (env === process.env && offsetEnv === 'E2E_PORT_OFFSET') {
            resolvedBasePorts.add(Number(basePort))
        }
        return port
    }
    let raw = env[offsetEnv]
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return done(basePort)
    }

    //訊息為固定詞彙, 不回顯輸入值(位移之環境變數值、基準埠、算得之埠; K9); 環境變數名稱只在其為一般識別字時寫入訊息
    let name = typeof offsetEnv === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(offsetEnv) ? offsetEnv : 'offsetEnv'
    let s = String(raw).trim()
    if (!/^\d+$/.test(s)) {
        throw new Error(`resolveE2ePort: invalid ${name}: must be a non-negative integer`)
    }
    let offset = Number(s)
    if (offset === 0) {
        return done(basePort)
    }

    //基準埠須為 1 至 65535 之整數(或其十進位數字字串, 去頭尾空白後轉換一次, K4); 陣列、布林、十六進位字串、BigInt 等非預期之值無效
    if (!iseint(basePort, { use: 'port' })) {
        throw new Error('resolveE2ePort: invalid basePort: must be an integer from 1 to 65535')
    }
    let port = Number(basePort) + offset
    if (!iseint(port, { use: 'port' })) {
        throw new Error(`resolveE2ePort: invalid ${name}: must be an offset that keeps the port at most 65535`)
    }
    return done(port)
}


export default resolveE2ePort
