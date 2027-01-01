import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'

/**
 * 探測HTTP服務是否有回應(用於「port已有服務則沿用、否則啟動」之判斷)
 *
 * 預設只要有任何HTTP回應即為true(連線失敗或逾時為false)；opt.accept可限制狀態碼(例如status<500)；
 * opt.identify可讀回應內文判斷是否為本專案之服務(契約C2：health回專案識別才沿用，避免沿用到他專案之服務)
 *
 * accept與identify之回傳值先等待(可為Promise)，且只認布林值(2026-12-24起)：true為通過、false為不通過，其他值(漏寫return之undefined、null、物件、字串、數字等)即拋錯，不以真假值推定；
 * 原以真假值判定且不等待，非同步之identify恆判為通過，會沿用到他專案之服務。兩函數自身拋錯(含其Promise被reject)者視為不通過，回傳false；連同其執行時間合計逾timeoutMs者亦為false。
 *
 * @param {String} url 輸入網址字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.timeoutMs=1500] 輸入逾時毫秒數(0至2147483647；自發出請求起，含等待accept與identify之Promise)，非預期視為未給，預設1500
 * @param {Function} [opt.accept] 輸入狀態碼判斷函數(status)=>Boolean，可為async函數，須回傳布林值，非函數視為未給，預設全部接受
 * @param {Function} [opt.identify] 輸入內文判斷函數(text)=>Boolean，可為async函數，須回傳布林值，非函數視為未給，預設不讀內文
 * @param {Function} [opt.fetchFn=fetch] 輸入fetch函數(供測試注入)，非函數視為未給，預設全域fetch
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳是否有(符合條件之)回應；accept或identify之回傳值非布林值時reject
 * @example
 *
 * import probeHttp from 'w-package-tools-e2e/src/probeHttp.mjs'
 *
 * let up = await probeHttp('http://127.0.0.1:11007/')
 *
 */
async function probeHttp(url, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e probeHttp', opt)
    let timeoutMs = rd.num('timeoutMs', 1500, { use: 'timer' }, 'a number from 0 to 2147483647')
    let accept = rd('accept', () => true, isfun, 'a function', 'accepting all status codes')
    let identify = rd('identify', null, isfun, 'a function', 'null')
    let fetchFn = rd('fetchFn', fetch, isfun, 'a function', 'fetch')
    let ctrl = new AbortController()
    let timer = setTimeout(() => ctrl.abort(), timeoutMs)

    //判斷函數之結果: 先等待再只認布林值(未等待者 Promise 恆為真); 其他值記於 invalid, 由下方拋出而不被「連線失敗回 false」吞掉
    //  與逾時競賽: 永不完成之 Promise 不得使探測懸置; 已有結果者(同步回傳)不受影響
    let invalid = null
    let aborted = new Promise((resolve, reject) => {
        ctrl.signal.addEventListener('abort', () => reject(new Error('probeHttp: timeout')), { once: true })
    })
    aborted.catch(() => {}) //無人等待時亦不成為未處理之拒絕
    let ask = async (key, fn, v) => {
        let r = await Promise.race([fn(v), aborted])
        if (r !== true && r !== false) {
            invalid = new Error(`probeHttp: invalid return value of opt.${key}: must be true or false (or a promise of it)`)
            throw invalid
        }
        return r
    }

    try {
        let res = await fetchFn(url, { signal: ctrl.signal })
        if (!(await ask('accept', accept, res.status))) {
            return false
        }
        if (isfun(identify)) {
            let text = await res.text()
            return await ask('identify', identify, text)
        }
        return true
    }
    catch (err) {
        if (invalid !== null) {
            throw invalid
        }
        return false
    }
    finally {
        clearTimeout(timer)
    }
}


export default probeHttp
