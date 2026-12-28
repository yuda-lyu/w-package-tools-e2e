import sharp from 'sharp'
import { clipRect, hasArea } from './rectKit.mjs'


/**
 * 自截圖buffer裁切指定矩形落在圖內之部分，供把動態區域存成參考小圖
 *
 * 矩形部分在圖外時，回傳圖片之寬高為交集之寬高(小於rect之w、h)；貼回時以overlayImageAt給交集之左上角，即Math.max(0, x)與Math.max(0, y)
 *
 * @param {Buffer} buf 輸入PNG之Buffer
 * @param {Object} rect 輸入矩形物件{x,y,w,h}(buffer座標)
 * @returns {Promise} 回傳Promise，resolve回傳裁切後之PNG Buffer，矩形與圖片沒有交集(完全在圖外、寬高不大於0，或座標、寬高不是數字)時reject
 * @example
 *
 * import cropRegion from 'w-package-tools-e2e/src/cropRegion.mjs'
 *
 * let ref = await cropRegion(buf, { x: 240, y: 330, w: 1000, h: 380 })
 *
 */
async function cropRegion(buf, rect) {
    let meta = await sharp(buf).metadata()
    let c = clipRect(rect, meta.width, meta.height)
    if (!hasArea(c)) {
        throw new Error('cropRegion: invalid rect: must overlap the image')
    }
    let { left, top, width, height } = c
    return await sharp(buf).extract({ left, top, width, height }).png().toBuffer()
}


export default cropRegion
