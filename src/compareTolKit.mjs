import isenum from 'wsemi/src/isenum.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'


//maxDiffPixels 之有效範圍: 不小於 0 之有限數字或其十進位數字字串(wsemi isenum)
let SPEC_MAX_DIFF = { min: 0 }


/**
 * 讀取比對容差maxDiffPixels(容許之真不同像素數)：不小於0之有限數字或其十進位數字字串，轉為數字回傳；未給或無效(負數、NaN、Infinity、非數字字串、布林、陣列等)為預設100
 *
 * 本套件內部共用(assertBaselineMatch、compareImageDirs、createBaselineGate、reviewPendingShots、runBaselineCase、writeBaselineIfChanged單一實作)，不屬對外介面。
 * 產製端與比對端各自讀取時，同一個輸入必得同一個容差：任一端另立判準(例如只收整數)，即會保留比對端判為不符之標準圖
 *
 * @param {Function} rd 輸入wsemi之getOptReader所回傳之讀取函數
 * @returns {Number} 回傳容差數字
 * @example
 *
 * import getOptReader from 'wsemi/src/getOptReader.mjs'
 * import { readMaxDiffPixels } from './compareTolKit.mjs'
 *
 * readMaxDiffPixels(getOptReader('demo', { maxDiffPixels: 1.5 })) //1.5
 * readMaxDiffPixels(getOptReader('demo', { maxDiffPixels: 'abc' })) //100
 *
 */
export function readMaxDiffPixels(rd) {
    return rd.num('maxDiffPixels', 100, SPEC_MAX_DIFF, 'a non-negative number')
}


/**
 * 是否確有給定可用之maxDiffPixels：判準同readMaxDiffPixels(未給與給了而無效者皆為否，兩者之容差皆為預設)
 *
 * 本套件內部共用，不屬對外介面；供「須明給容差」之守門使用
 *
 * @param {Function} rd 輸入wsemi之getOptReader所回傳之讀取函數
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * import getOptReader from 'wsemi/src/getOptReader.mjs'
 * import { hasMaxDiffPixels } from './compareTolKit.mjs'
 *
 * hasMaxDiffPixels(getOptReader('demo', { maxDiffPixels: 0 })) //true
 * hasMaxDiffPixels(getOptReader('demo', { maxDiffPixels: 'abc' })) //false
 *
 */
export function hasMaxDiffPixels(rd) {
    return isenum(rd.read('maxDiffPixels'), SPEC_MAX_DIFF)
}


/**
 * 讀取pixelmatch之色差門檻threshold：0至1之數字或其十進位數字字串，轉為數字回傳；未給或無效為pixelmatchOpt.threshold
 *
 * 本套件內部共用(同readMaxDiffPixels之各站)，不屬對外介面
 *
 * @param {Function} rd 輸入wsemi之getOptReader所回傳之讀取函數
 * @returns {Number} 回傳門檻數字
 * @example
 *
 * import getOptReader from 'wsemi/src/getOptReader.mjs'
 * import { readThreshold } from './compareTolKit.mjs'
 *
 * readThreshold(getOptReader('demo', { threshold: '0.2' })) //0.2
 * readThreshold(getOptReader('demo', { threshold: 7 })) //0.1
 *
 */
export function readThreshold(rd) {
    return rd.num('threshold', pixelmatchOpt.threshold, { min: 0, max: 1 }, 'a number from 0 to 1')
}
