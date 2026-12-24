import getOptReader from 'wsemi/src/getOptReader.mjs'


/**
 * 【w-component-vue】等WDrawer拖曳分隔條(cursor:col-resize)之覆蓋層opacity變為1
 *
 * 該覆蓋層之opacity由setTimeout(300ms)控制0到1，CPU忙時可能被延後超過初始等待，故於頁面內輪詢(每50ms)至全部為1；
 * 頁面無此元素時立即放行，逾時(預設5000ms)不拋錯。逾時以頁面之performance.now計(2026-12-24起；原為Date.now)，於withAlertHeld停住Date.now之期間照常逾時
 *
 * opt須為一般物件，只讀其自有屬性且每鍵只讀一次；opt為undefined、null、非一般物件(陣列、函數、類別實例等)時整份視為未給，各鍵為undefined、null或給了而無效(含存取器拋錯)者亦視為未給、取預設，不拋錯(K3、V4)
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，非一般物件視為未給，預設{}
 * @param {Number} [opt.timeout=5000] 輸入逾時毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，非預期之輸入視為未給，預設5000
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.timeout無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve代表已就緒或已逾時
 * @example
 *
 * import waitColResizeOverlay from 'w-package-tools-e2e/src/waitColResizeOverlay.mjs'
 *
 * await waitColResizeOverlay(page)
 *
 */
async function waitColResizeOverlay(page, opt) {

    //逾時: 0 至 2147483647 之數字或其十進位數字字串(rd.num 轉換一次後才交給頁面: 字串直接與現在時刻相加會成為字串連接而幾乎永不逾時, K4), 其餘視為未給(K3)
    let rd = getOptReader('w-package-tools-e2e waitColResizeOverlay', opt, { keys: ['timeout'] })
    let timeout = rd.num('timeout', 5000, { use: 'timer' }, 'a number from 0 to 2147483647')
    await page.evaluate(async (t) => {
        let deadline = performance.now() + t //不用 Date.now: withAlertHeld 會停住它, 停住期間將永不逾時
        while (performance.now() < deadline) {
            let bars = Array.from(document.querySelectorAll('[style*="cursor:col-resize"], [style*="cursor: col-resize"]'))
            if (bars.length === 0) return //無WDrawer, 直接過
            let allReady = bars.every((b) => parseFloat(getComputedStyle(b).opacity) === 1)
            if (allReady) return
            await new Promise((resolve) => setTimeout(resolve, 50))
        }
    }, timeout)
}


export default waitColResizeOverlay
