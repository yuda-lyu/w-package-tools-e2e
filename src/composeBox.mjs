import sharp from 'sharp'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'


/**
 * 把紅框以sharp疊到截圖buffer上(截圖後合成，不注入DOM)，標注本張標準圖之觀看或操作區
 *
 * 幾何：目標區外擴pad(預設6)，四邊夾在bounds內並留margin(預設3)；SVG之stroke置中於路徑，
 * 故外緣落在夾邊後之矩形上，等效DOM版border-box之5px內縮框線。框過小(寬或高不足stroke)時預設不畫、回傳原buffer(guardSmall=false則照畫，重現無此守門之專案)。
 * why不注入DOM：插入後又移除之暫時DOM偶發使整頁光柵化偏1px，量測工具不得改動被測頁
 *
 * opt須為一般物件，只讀其自有屬性且每鍵只讀一次；opt為undefined、null、非一般物件(陣列、函數、類別實例等)時整份視為未給，
 * 各鍵為undefined、null或給了而無效(含存取器拋錯)者亦視為未給、取預設，不拋錯(K3、V4)
 *
 * @param {Buffer} buf 輸入PNG之Buffer
 * @param {Object} box 輸入目標區物件{left,top,right,bottom}(buffer座標，已含捲動量)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，非一般物件視為未給，預設{}
 * @param {Object} [opt.bounds] 輸入夾邊範圍物件{left,top,right,bottom}(buffer座標)，預設為整張buffer；只框視窗內者給視窗矩形加捲動量；未給(含null)、假值者取整張buffer
 * @param {Number} [opt.pad=6] 輸入外擴像素(有限數字或十進位數字字串，轉換一次後使用)，無效者取預設，預設6
 * @param {Number} [opt.margin=3] 輸入夾邊時與邊界之距離像素(有限數字或十進位數字字串，轉換一次後使用)，無效者取預設，預設3
 * @param {Number} [opt.strokeWidth=5] 輸入框線寬度像素(有限數字或十進位數字字串，轉換一次後使用)，無效者取預設，預設5
 * @param {String} [opt.color='#f26'] 輸入框線顏色字串(非空字串)，無效者取預設，預設'#f26'
 * @param {Number} [opt.radius=4] 輸入圓角像素(有限數字或十進位數字字串，轉換一次後使用)，無效者取預設，預設4
 * @param {Boolean} [opt.guardSmall=true] 輸入框過小時是否不畫布林值，須恰為布林才採用(字串'false'、數字0與1皆視為未給)，預設true
 * @param {Function} [opt.onSkip] 輸入框過小而未畫時之回呼函數(reason)=>void，非函數視為未給，預設無；呼叫端可據以拋錯(captureStableWithBox 以此偵測「靜默無框」)
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳畫上紅框之PNG Buffer
 * @example
 *
 * import composeBox from 'w-package-tools-e2e/src/composeBox.mjs'
 *
 * buf = await composeBox(buf, { left: 100, top: 50, right: 300, bottom: 120 })
 *
 */
//框幾何預設值(外擴與框線寬)；itemsUnionBox 據以把框線置於相鄰項目之間隙正中，故集中於此一處
export const BOX_PAD = 6
export const BOX_STROKE = 5


async function composeBox(buf, box, opt) {

    //數值鍵為有限數字或其十進位數字字串(rd.num 轉換一次後使用, K4), 無效取預設(K3); guardSmall 恰為布林才採用(字串'false'、數字0與1視為未給); bounds 為物件類之鍵, 以 rd.read 取原值後依原判準(假值取整張buffer)
    let rd = getOptReader('w-package-tools-e2e composeBox', opt, { keys: ['pad', 'margin', 'strokeWidth', 'color', 'radius', 'guardSmall', 'bounds', 'onSkip'] })
    let pad = rd.num('pad', BOX_PAD, undefined, 'a valid number')
    let margin = rd.num('margin', 3, undefined, 'a valid number')
    let strokeWidth = rd.num('strokeWidth', BOX_STROKE, undefined, 'a valid number')
    let color = rd('color', '#f26', isestr, 'a non-empty string', `'#f26'`)
    let radius = rd.num('radius', 4, undefined, 'a valid number')
    let guardSmall = rd('guardSmall', true, isbol, 'a boolean', 'true')
    let onSkip = rd('onSkip', null, isfun, 'a function', 'none')
    let meta = await sharp(buf).metadata()
    let bounds = rd.read('bounds') || { left: 0, top: 0, right: meta.width, bottom: meta.height }
    let bl = Math.max(bounds.left + margin, box.left - pad)
    let bt = Math.max(bounds.top + margin, box.top - pad)
    let br = Math.min(bounds.right - margin, box.right + pad)
    let bb = Math.min(bounds.bottom - margin, box.bottom + pad)
    if (guardSmall && (br - bl <= strokeWidth || bb - bt <= strokeWidth)) {
        if (onSkip !== null) {
            //沿用原 opt.onSkip(...) 之呼叫形式(this 為 opt; 僅 opt 為一般物件時 onSkip 才非 null)
            onSkip.call(opt, `框過小(夾邊後 ${Math.round(br - bl)}x${Math.round(bb - bt)}px, 不足 stroke ${strokeWidth}px; 目標可能在畫面外或尺寸為 0)`)
        }
        return buf
    }
    let half = strokeWidth / 2
    let svg = `<svg width="${meta.width}" height="${meta.height}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect x="${bl + half}" y="${bt + half}" width="${br - bl - strokeWidth}" height="${bb - bt - strokeWidth}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" rx="${radius}" ry="${radius}"/>` +
        `</svg>`
    return await sharp(buf).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer()
}


export default composeBox
