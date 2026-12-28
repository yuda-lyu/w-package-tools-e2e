/**
 * 於頁面等待判斷函數成立，timeout為0時只檢查一次
 *
 * 本套件內部共用(waitUntilExist、waitAlertGone、withAlertHeld、waitDrawerReady之等待單一實作)，不屬對外介面。
 * why：Playwright之timeout為0代表不設上限，原樣傳入會使條件不成立之等待永不結束；本套件之timeout為0一律為「檢查一次，不成立即結束」
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Function} fn 輸入於頁面執行之判斷函數，回傳truthy代表成立
 * @param {*} arg 輸入傳給fn之參數
 * @param {Object} opt 輸入設定物件，{timeout,polling}，timeout為已檢核之毫秒數，timeout大於0時原樣傳給page.waitForFunction
 * @returns {Promise} 回傳Promise，成立時resolve，逾時或單次檢查不成立時reject(err.name為'TimeoutError')
 * @example
 *
 * import waitInPage from './waitInPage.mjs'
 *
 * await waitInPage(page, (s) => document.querySelectorAll(s).length === 0, '.mask', { timeout: 5000, polling: 100 })
 *
 */
async function waitInPage(page, fn, arg, opt) {
    if (opt.timeout > 0) {
        await page.waitForFunction(fn, arg, opt)
        return
    }
    if (!(await page.evaluate(fn, arg))) {
        let err = new Error('waitInPage: condition not met on the single check (timeout is 0)')
        err.name = 'TimeoutError'
        throw err
    }
}


export default waitInPage
