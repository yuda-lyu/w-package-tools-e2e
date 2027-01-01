import getOptReader from 'wsemi/src/getOptReader.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import { BOX_PAD, BOX_STROKE } from './composeBox.mjs'
import { isRect, toRect } from './rectKit.mjs'


/**
 * 文字墨跡之紅框留白：紅框幾何為目標 ±6 且 5px 描邊內縮，目標矩形緊貼文字墨跡時框內僅剩約 1px(紅框壓字)。
 * 墨跡外擴 INK_PAD(4px)後框內留白約 5px，與自帶內距之按鈕相當(2026-09-28)。
 * itemsUnionBox 之 fit 以同一常數外擴 DOM 文字墨跡；本函數供「無 DOM 之緊貼墨跡矩形」(canvas 圖例列、翻頁箭頭、圖例項等，
 * 由圖表程式庫回報之視窗座標矩形)使用，交給 captureStableWithBox 作為矩形目標。
 * neighbors(2026-09-28)：同一列之其他項目矩形(例：其他圖例項)；外擴後框線不越過與鄰項間隙之正中，不壓到鄰項(業主：亂框亂壓遮蔽有效資訊即缺陷)。
 * 矩形須為「實際墨跡」：圖表程式庫回報之文字／項目矩形常比畫出之字形寬數 px，以之取中點框線會偏向鄰項——先經 canvasInkRects 收斂；
 * 鄰項須含畫面上有墨跡之全部項目(被捲動窗裁掉一部分者亦算，canvasInkRects 只回其可見部分)，不可只取完整顯示者
 * (w-web-perm 統計圖例項殷鑑：兩者皆未做時，框線距自身文字 7px、貼下一項圖示 0px)。
 *
 * rect為必須參數，須為數值矩形(四值為有限數字或十進位數字字串)，否則拋錯；opt為數字或十進位數字字串時視為{pad}，其餘須為一般物件(undefined、null視為未給)，只讀其自有屬性且每鍵只讀一次，
 * opt給了而非一般物件(陣列、函數、布林、非數字之字串、類別實例、Map、已撤銷之Proxy)者拋錯(inkRect: invalid opt: must be a readable object)，
 * neighbors給了而非陣列者視為未給(取預設)，pad給了而無效者拋錯(框線外擴量錯誤會使框錯位，不改用預設)(K3、V4)
 *
 * @param {Object} rect 輸入視窗座標矩形物件{x,y,width,height}
 * @param {Number|Object} [opt=INK_PAD] 輸入外擴像素數字(或十進位數字字串)，或設定物件{pad,neighbors}，物件須為一般物件(undefined、null視為未給；給了而非一般物件者拋錯)
 * @param {Number} [opt.pad=INK_PAD] 輸入外擴像素(有限非負數或十進位數字字串，轉換一次後使用)，給了而無效者拋錯，預設INK_PAD(4)
 * @param {Array} [opt.neighbors=[]] 輸入鄰項矩形陣列(同為{x,y,width,height}，非矩形之元素略過)，非陣列視為未給，預設[]
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.neighbors無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳外擴後之矩形物件{x,y,width,height}
 * @example
 *
 * import inkRect from 'w-package-tools-e2e/src/inkRect.mjs'
 *
 * let buf = await captureStableWithBox(page, inkRect(legend.rect))
 * let buf2 = await captureStableWithBox(page, inkRect(item.rect, { neighbors: others.map((o) => o.rect) }))
 *
 */
export const INK_PAD = 4


function inkRect(rect, opt = INK_PAD) {
    //數值矩形: 四個鍵皆為有限數字(數字或其十進位數字字串; NaN、Infinity、十六進位字串不是); 使用時以 toRect 轉為數字(檢測之值即使用之值, K4)
    if (!isRect(rect)) {
        throw new Error('inkRect: invalid rect: must be a rectangle with numeric x, y, width and height')
    }
    rect = toRect(rect)

    //opt 為數字(或十進位數字字串)時視為 { pad }, 其餘須為一般物件(undefined、null 為未給)
    let rd = getOptReader('w-package-tools-e2e inkRect', (typeof opt === 'number' || isenum(opt)) ? { pad: opt } : opt, { keys: ['pad', 'neighbors'] })

    //pad: 給了而無效者拋錯(外擴量錯誤會使框線錯位, 沿用既有失敗通道與訊息; 以 rd.strictNum 讀, 鍵之訊息對映回原文);
    //  opt 給了而非一般物件(V4: 陣列、函數、布林、非數字之字串、類別實例、Map、已撤銷之 Proxy)者同拒: inkRect: invalid opt: must be a readable object
    let pad
    try {
        pad = rd.strictNum('pad', INK_PAD, { min: 0 }, 'a non-negative number')
    }
    catch (err) {
        throw new Error(err.message === 'invalid opt.pad: must be a non-negative number' ? 'inkRect: invalid pad: must be a non-negative number' : `inkRect: ${err.message}`)
    }

    //neighbors: 須為陣列(取檢測當下之副本), 其餘視為未給; 元素非數值矩形者於下方略過
    let neighbors = []
    rd('neighbors', null, (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        neighbors = Array.from(v) //Array.from 使稀疏陣列之空洞成為 undefined, 由 isRect 攔下
        return true
    }, 'an array of rectangles', '[]')
    let left = rect.x - pad
    let top = rect.y - pad
    let right = rect.x + rect.width + pad
    let bottom = rect.y + rect.height + pad
    //框線中心在目標邊外 edge 處；與鄰項間隙之正中為界
    let edge = BOX_PAD - BOX_STROKE / 2
    let r0 = { l: rect.x, t: rect.y, r: rect.x + rect.width, b: rect.y + rect.height }
    for (let n0 of neighbors) {
        if (!isRect(n0)) {
            continue
        }
        let n = toRect(n0)
        let nb = { l: n.x, t: n.y, r: n.x + n.width, b: n.y + n.height }
        let vOverlap = nb.b > r0.t && nb.t < r0.b
        let hOverlap = nb.r > r0.l && nb.l < r0.r
        if (vOverlap && nb.l >= r0.r - 1) {
            right = Math.min(right, (r0.r + nb.l) / 2 - edge)
        }
        else if (vOverlap && nb.r <= r0.l + 1) {
            left = Math.max(left, (nb.r + r0.l) / 2 + edge)
        }
        else if (hOverlap && nb.t >= r0.b - 1) {
            bottom = Math.min(bottom, (r0.b + nb.t) / 2 - edge)
        }
        else if (hOverlap && nb.b <= r0.t + 1) {
            top = Math.max(top, (nb.b + r0.t) / 2 + edge)
        }
    }
    if (right - left < 1 || bottom - top < 1) {
        return { x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }
    }
    return { x: left, y: top, width: right - left, height: bottom - top }
}


export default inkRect
