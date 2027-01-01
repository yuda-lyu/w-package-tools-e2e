import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import pageHasText from './pageHasText.mjs'
import collectDomText from './collectDomText.mjs'


/**
 * 以spec衍生之期望文字斷言頁面：mode為'text'時頁面須含value，'absentText'時頁面不得含value；不符即拋出斷言錯誤並附頁面文字供診斷
 *
 * 期望文字應自spec與語系檔衍生(可觀察之訊息原文)，不可取自現狀；像素比對只是補強層，每案仍須先有此類語意斷言
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} spec 輸入期望物件{mode,value}，mode為'text'或'absentText'，value為非空字串；不合者於讀取頁面前即拋錯(空字串恆為找到，漏給者無從比對，皆不成其為斷言)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {String} [opt.label=''] 輸入錯誤訊息用之案例標籤字串，非字串視為未給，預設''
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，符合時resolve，不符時reject斷言錯誤
 * @example
 *
 * import assertTextSpec from 'w-package-tools-e2e/src/assertTextSpec.mjs'
 *
 * await assertTextSpec(page, { mode: 'text', value: 'Save tokens successfully' }, { label: 'E2E-002' })
 *
 */
async function assertTextSpec(page, spec, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e assertTextSpec', opt)
    let label = rd('label', '', isstr, 'a string', '\'\'')
    if (!spec || (spec.mode !== 'text' && spec.mode !== 'absentText')) {
        throw new Error('assertTextSpec: invalid spec.mode: must be one of text, absentText')
    }
    let value = spec.value
    if (!isestr(value)) {
        throw new Error('assertTextSpec: invalid spec.value: must be a non-empty string')
    }
    let has = await pageHasText(page, value)
    if (spec.mode === 'text' && !has) {
        let dump = await collectDomText(page)
        assert.fail(`預期含 "${value}" (${label}), 實際: ${dump}`)
    }
    if (spec.mode === 'absentText' && has) {
        let dump = await collectDomText(page)
        assert.fail(`預期不含 "${value}" (${label}), 但見到. 可見文字: ${dump}`)
    }
}


export default assertTextSpec
