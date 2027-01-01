import delay from 'wsemi/src/delay.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import waitInPage from './waitInPage.mjs'


/**
 * 偵測驅動之等待：每步驟先偵測對象存在或就緒再進下一步，逾時即拋錯(代表真實異常，而非固定等待不夠)
 *
 * fn於瀏覽器端執行，跨行程序列化故不可使用閉包變數，傳值一律經opt.arg。
 * fn為async函數(例如頁面內fetch後端再判斷)時改為逐次page.evaluate並await其結果輪詢：Playwright之waitForFunction同步呼叫predicate，
 * async函數回傳之Promise為truthy而第一次即放行(不重試、逾時無效，條件不成立也照樣通過；2026-09-28查得共20處：
 * w-web-sso之ag-grid等待以async判斷直呼waitForFunction 14處、w-web-task以async判斷呼叫waitUntilExist 6處)
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {String} label 輸入錯誤訊息用之對象描述字串
 * @param {Function} fn 輸入於頁面執行之判斷函數，回傳truthy代表就緒；可為async函數
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.timeout=10000] 輸入逾時毫秒數(0至2147483647，0為只檢查一次，不成立即reject)，非預期視為未給，預設10000
 * @param {*} [opt.arg=null] 輸入傳給fn之參數，原樣傳遞不檢測，預設null
 * @param {Number} [opt.polling=100] 輸入async函數之輪詢間隔毫秒數(0至2147483647)，原值交給wsemi之delay：非數字或超過2147483647者delay改睡10ms，預設100(未給時)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeout無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve代表就緒，逾時reject
 * @example
 *
 * import waitUntilExist from 'w-package-tools-e2e/src/waitUntilExist.mjs'
 *
 * await waitUntilExist(page, '表格列', () => document.querySelectorAll('.ag-row').length > 0)
 * await waitUntilExist(page, '訊息', (t) => document.body.innerText.includes(t), { arg: '儲存成功' })
 *
 */
async function waitUntilExist(page, label, fn, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e waitUntilExist', opt)
    let timeout = rd.num('timeout', 10000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let arg = rd.read('arg') ?? null
    //polling 原值交給 wsemi delay(非數字或超過計時器上限者 delay 改取 10ms, 見 unit-inputChecks IC30); 未給(undefined)取 100
    let pollingRaw = rd.read('polling')
    let polling = pollingRaw === undefined ? 100 : pollingRaw
    let fail = () => new Error(`waitUntilExist 超過 ${timeout}ms 仍找不到「${label}」 — 此為真實異常 (production race / 元件未渲染)`)
    if (isfun(fn) && fn.constructor && fn.constructor.name === 'AsyncFunction') {
        let deadline = Date.now() + timeout
        do {
            //evaluate會await fn回傳之Promise; 導頁中之評估失敗視為未就緒, 繼續輪詢
            let v = await page.evaluate(fn, arg).catch(() => false)
            if (v) {
                return
            }
            //至少檢查一次; 逾時後不再睡. 時限為 0 者只檢查一次, 不靠時刻比較(系統時鐘可能往回校正)
            if (timeout === 0 || Date.now() >= deadline) {
                break
            }
            await delay(polling)
        } while (Date.now() < deadline)
        throw fail()
    }
    try {
        await waitInPage(page, fn, arg, { timeout })
    }
    catch (err) {
        throw fail()
    }
}


export default waitUntilExist
