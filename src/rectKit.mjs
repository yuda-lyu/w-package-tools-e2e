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


/**
 * 矩形與圖片(左上角為原點)之交集：四值先各自四捨五入，再取落在圖內之部分；左緣或上緣在圖外時，被裁掉多少寬高就減多少
 *
 * 本套件內部共用(maskRegions、overlayRegions、overlayImageAt、cropRegion單一實作)，不屬對外介面。
 * 沒有交集時width或height不大於0，任一輸入非有限數字時對應之值為NaN；兩者皆由使用端以hasArea判定
 *
 * @param {Object} r 輸入矩形物件{x,y,w,h}(圖片座標，可在圖外)
 * @param {Number} imgW 輸入圖片寬度像素
 * @param {Number} imgH 輸入圖片高度像素
 * @returns {Object} 回傳{left,top,width,height,cutLeft,cutTop}，前四者為交集(圖片座標)，cutLeft與cutTop為左緣與上緣被裁掉之像素數
 * @example
 *
 * import { clipRect } from './rectKit.mjs'
 *
 * clipRect({ x: -10, y: 5, w: 30, h: 20 }, 100, 100) //{ left: 0, top: 5, width: 20, height: 20, cutLeft: 10, cutTop: 0 }
 *
 */
export function clipRect(r, imgW, imgH) {
    let x = Math.round(r.x)
    let y = Math.round(r.y)
    let left = Math.max(0, x)
    let top = Math.max(0, y)
    let width = Math.min(x + Math.round(r.w), imgW) - left
    let height = Math.min(y + Math.round(r.h), imgH) - top
    return { left, top, width, height, cutLeft: left - x, cutTop: top - y }
}


/**
 * clipRect之結果是否確有交集：寬與高皆大於0才是(NaN與任何數比較皆為false，故以「大於0」判定；以「不大於0即沒有」判定時NaN會被當成有)
 *
 * 本套件內部共用(maskRegions、overlayRegions、overlayImageAt、cropRegion單一實作)，不屬對外介面
 *
 * @param {Object} c 輸入clipRect回傳之物件(取其width與height)
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * import { clipRect, hasArea } from './rectKit.mjs'
 *
 * hasArea(clipRect({ x: 90, y: 5, w: 30, h: 20 }, 100, 100)) //true
 * hasArea(clipRect({ x: NaN, y: 5, w: 30, h: 20 }, 100, 100)) //false
 *
 */
export function hasArea(c) {
    return c.width > 0 && c.height > 0
}


/**
 * 由page.screenshot之參數取得截圖之座標系：全頁截圖以頁面左上角為原點、視窗截圖以視窗左上角為原點，給clip者再以clip左上角為原點
 *
 * 本套件內部共用(captureStable之<img>動畫區與captureStableWithBox之紅框、遮罩單一實作)，不屬對外介面。
 * 視窗座標換為截圖座標：全頁截圖加捲動量，再減去x、y。clip左上角為負者以0計(Playwright會把clip裁到頁面或視窗內)
 *
 * @param {Object} [shotOpts={}] 輸入page.screenshot之參數物件，未給fullPage鍵者為全頁(本套件之預設)
 * @returns {Object} 回傳{fullPage,x,y,clip}，fullPage為是否全頁截圖布林值，x、y為clip左上角(未給clip為0)，clip為是否給了clip布林值
 * @example
 *
 * import { shotFrame } from './rectKit.mjs'
 *
 * shotFrame({ fullPage: false, clip: { x: 10, y: 20, width: 100, height: 50 } }) //{ fullPage: false, x: 10, y: 20, clip: true }
 *
 */
export function shotFrame(shotOpts) {
    let { fullPage, clip } = { fullPage: true, ...shotOpts }
    return {
        fullPage: !!fullPage,
        x: clip ? Math.max(0, clip.x || 0) : 0,
        y: clip ? Math.max(0, clip.y || 0) : 0,
        clip: !!clip,
    }
}
