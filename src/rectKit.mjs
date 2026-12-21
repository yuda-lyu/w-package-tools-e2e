import isenum from 'wsemi/src/isenum.mjs'


//數值矩形之四個鍵
const RECT_KEYS = ['x', 'y', 'width', 'height']


/**
 * 是否為數值矩形：物件且x、y、width、height四個鍵皆為有限數字(數字或其十進位數字字串；NaN、Infinity、十六進位字串不是)
 *
 * 本套件內部共用(canvasInkRects、inkRect、captureStableWithBox之矩形判定單一實作)，不屬對外介面；使用時以toRect轉為數字(檢測之值即使用之值，K4)
 * 只看四個鍵之值，不排除Playwright Locator等物件(captureStableWithBox於本函數之外另行排除)
 *
 * @param {*} r 輸入任意資料
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * import { isRect } from './rectKit.mjs'
 *
 * isRect({ x: 1, y: '2', width: 3, height: 4 }) //true
 * isRect({ x: NaN, y: 2, width: 3, height: 4 }) //false
 *
 */
export function isRect(r) {
    return !!r && typeof r === 'object' && RECT_KEYS.every((k) => isenum(r[k]))
}


/**
 * 數值矩形轉為四個鍵皆為數字之新物件(須先經isRect判定為true)
 *
 * @param {Object} r 輸入數值矩形物件{x,y,width,height}
 * @returns {Object} 回傳{x,y,width,height}，四值皆為數字
 * @example
 *
 * import { toRect } from './rectKit.mjs'
 *
 * toRect({ x: '1', y: ' 2 ', width: 3, height: 4 }) //{ x: 1, y: 2, width: 3, height: 4 }
 *
 */
export function toRect(r) {
    return { x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) }
}
