import getOptReader from 'wsemi/src/getOptReader.mjs'
import isstr from 'wsemi/src/isstr.mjs'


/**
 * 建立「已知缺陷」錯誤：案例走到已登錄於spec〈已知落差〉之產品缺陷徵狀時拋出，
 * 產製端跳過缺陷畫面不寫圖(壞掉的畫面不得凍結為標準圖)，比對端交由測試框架標為pending
 *
 * 錯誤物件帶knownDefect:true與ref(〈已知落差〉之條目識別)；runBaselineCase據此分流。
 * 缺陷落在案例後段時(部分已知缺陷)，可帶shots(缺陷之前已取得、畫面正常之截圖，格式同run之回傳)，錯誤物件即帶shots(同一參考)；
 * runBaselineCase搭配stages與defectStages時，產製端照常寫出、比對端照常比對這些前段截圖，缺陷步之圖鍵不產不比。
 * 未帶shots者為整案已知缺陷(行為不變：產製端整案不寫、比對端不比任何一張)。
 * 帶shots之已知缺陷僅能由run拋出；1.0.8及之前shots被靜默忽略，此後生效
 *
 * @param {String} message 輸入徵狀描述字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {String} [opt.ref=''] 輸入已知落差條目識別字串(例如spec檔名與日期)，非字串視為未給，預設''
 * @param {Buffer|Object|Array} [opt.shots] 輸入缺陷之前已取得之截圖，格式同run之回傳(Buffer、{圖鍵:Buffer}、[{name,buf}]、{shots,page})，預設不帶(整案已知缺陷)；給定時須為物件，否則拋錯
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.ref無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Error} 回傳帶knownDefect標記之錯誤物件，有給shots時另帶shots
 * @example
 *
 * import createKnownDefect from 'w-package-tools-e2e/src/createKnownDefect.mjs'
 *
 * //整案已知缺陷
 * if (await page.locator('.webpack-dev-server-client-overlay').count() > 0) {
 *     throw createKnownDefect('儲存後出現未捕捉例外覆蓋層', { ref: 'spec/流程_xxx.md 已知落差 2026-09-27' })
 * }
 *
 * //部分已知缺陷: 第4步才走到缺陷, 前3步之截圖(shots)照常產製與比對(runBaselineCase 須給 stages 與 defectStages)
 * throw createKnownDefect('第4步全不選後出現空白表格', { ref: 'spec/流程_xxx.md 已知落差 2026-10-20', shots })
 *
 */
function createKnownDefect(message, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e createKnownDefect', opt)
    let ref = rd('ref', '', isstr, 'a string', '\'\'')
    let shots = rd.read('shots')
    let err = new Error(`[已知缺陷] ${message}${ref ? ` (${ref})` : ''}`)
    err.knownDefect = true
    err.ref = ref
    if (shots !== undefined && shots !== null) {
        if (typeof shots !== 'object') {
            throw new Error('createKnownDefect: invalid opt.shots: must be a Buffer, an object or an array')
        }
        err.shots = shots
    }
    return err
}


export default createKnownDefect
