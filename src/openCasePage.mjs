import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)


/**
 * 為單一案例開新的瀏覽器context與頁面，並掛上對話框(alert/confirm/prompt)處理器
 *
 * 每案例fresh context，避免cookie、localStorage與快取跨案例殘留；contextOptions透傳給browser.newContext
 * (viewport、locale、timezoneId等確定性參數依專案給定，不給即沿用Playwright預設)
 *
 * @param {Browser} browser 輸入Playwright之Browser
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Object} [opt.contextOptions={}] 輸入browser.newContext之參數物件，非物件或為陣列視為未給，預設{}
 * @param {String|Function|null} [opt.onDialog='accept'] 輸入對話框處理方式，'accept'自動接受、'dismiss'自動取消、函數則自行處理(傳入dialog)、null不掛，未給(undefined)取'accept'，其餘值不掛處理器(同本版之前)，預設'accept'
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.contextOptions無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳Playwright之Page
 * @example
 *
 * import openCasePage from 'w-package-tools-e2e/src/openCasePage.mjs'
 *
 * let page = await openCasePage(browser)
 * let page2 = await openCasePage(browser, { contextOptions: { viewport: { width: 1440, height: 900 } } })
 *
 */
async function openCasePage(browser, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e openCasePage', opt)
    let contextOptions = rd('contextOptions', {}, isObj, 'an object', '{}')
    let onDialogRaw = rd.read('onDialog')
    let onDialog = onDialogRaw === undefined ? 'accept' : onDialogRaw //未給取'accept'；明給null為不掛處理器
    let context = await browser.newContext(contextOptions)
    let page = await context.newPage()
    if (onDialog === 'accept') {
        page.on('dialog', async (dialog) => {
            await dialog.accept()
        })
    }
    else if (onDialog === 'dismiss') {
        page.on('dialog', async (dialog) => {
            await dialog.dismiss()
        })
    }
    else if (isfun(onDialog)) {
        page.on('dialog', onDialog)
    }
    return page
}


export default openCasePage
