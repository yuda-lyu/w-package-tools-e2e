/**
 * 釋放Playwright之ElementHandle(或JSHandle)：未釋放者其遠端物件留在頁面內直到導頁，同一頁連續呼叫即累積
 *
 * 本套件內部共用(captureStableWithBox、typeIntoInput、canvasInkRects取得之句柄皆於finally呼叫)，不屬對外介面。
 * 釋放失敗(頁面已關閉、已導頁)不拋錯：釋放只是收尾，不得蓋過原本之結果或錯誤
 *
 * @param {ElementHandle} h 輸入句柄，null或undefined(沒有取得)則不做事
 * @returns {Promise} 回傳Promise，resolve無回傳值，不reject
 * @example
 *
 * import releaseHandle from './releaseHandle.mjs'
 *
 * let h = await page.$('#a')
 * try {
 *     await h.evaluate((el) => el.tagName)
 * }
 * finally {
 *     await releaseHandle(h)
 * }
 *
 */
async function releaseHandle(h) {
    try {
        await h.dispose()
    }
    catch (err) {}
}


export default releaseHandle
