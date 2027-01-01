import getOptReader from 'wsemi/src/getOptReader.mjs'
import isstr from 'wsemi/src/isstr.mjs'


/**
 * 收集頁面DOM之文字節點內容(略過SCRIPT、STYLE、NOSCRIPT)，以分隔字串串接，供語意斷言失敗時印出頁面內容
 *
 * 注意：只走訪DOM文字節點，不判斷元素是否可見(隱藏元素之文字亦會收入)；每個文字節點先trim，空白者略過
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {String} [opt.sep=' | '] 輸入分隔字串，非字串視為未給，預設' | '
 * @param {Number} [opt.maxLen=2000] 輸入回傳字串最大長度(0以上之數字，可為Infinity表示不截斷)，非預期視為未給，預設2000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳串接後之字串
 * @example
 *
 * import collectDomText from 'w-package-tools-e2e/src/collectDomText.mjs'
 *
 * console.log(await collectDomText(page))
 * // => 'Tokens | 金鑰清單 | test-token-1 | ...'
 *
 */
async function collectDomText(page, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e collectDomText', opt)
    let sep = rd('sep', ' | ', isstr, 'a string', '\' | \'')
    let maxLen = rd('maxLen', 2000, (v) => typeof v === 'number' && v >= 0, 'a non-negative number', '2000') //Infinity 表示不截斷, 故不用 isenum
    return await page.evaluate(({ sep, maxLen }) => {
        let parts = []
        let walk = (el) => {
            if (!el) return
            if (el.nodeType === 3) {
                let t = (el.nodeValue || '').trim()
                if (t) parts.push(t)
                return
            }
            if (el.nodeType !== 1) return
            let tag = el.tagName
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return
            for (let c of el.childNodes) walk(c)
        }
        walk(document.body)
        return parts.join(sep).slice(0, maxLen)
    }, { sep, maxLen })
}


export default collectDomText
