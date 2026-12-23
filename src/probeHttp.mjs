import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'

/**
 * 探測HTTP服務是否有回應(用於「port已有服務則沿用、否則啟動」之判斷)
 *
 * 預設只要有任何HTTP回應即為true(連線失敗或逾時為false)；opt.accept可限制狀態碼(例如status<500)；
 * opt.identify可讀回應內文判斷是否為本專案之服務(契約C2：health回專案識別才沿用，避免沿用到他專案之服務)
 *
 * @param {String} url 輸入網址字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.timeoutMs=1500] 輸入逾時毫秒數(0至2147483647)，非預期視為未給，預設1500
 * @param {Function} [opt.accept] 輸入狀態碼判斷函數(status)=>Boolean，非函數視為未給，預設全部接受
 * @param {Function} [opt.identify] 輸入內文判斷函數(text)=>Boolean，非函數視為未給，預設不讀內文
 * @param {Function} [opt.fetchFn=fetch] 輸入fetch函數(供測試注入)，非函數視為未給，預設全域fetch
 * @returns {Promise} 回傳Promise，resolve回傳是否有(符合條件之)回應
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
    try {
        let res = await fetchFn(url, { signal: ctrl.signal })
        if (!accept(res.status)) {
            return false
        }
        if (isfun(identify)) {
            let text = await res.text()
            return !!identify(text)
        }
        return true
    }
    catch (err) {
        return false
    }
    finally {
        clearTimeout(timer)
    }
}


export default probeHttp
