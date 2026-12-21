import getOptReader from 'wsemi/src/getOptReader.mjs'


/**
 * 等頁面上進行中之捲動(平滑捲動動畫、JS逐格捲動)結束：連續quietFrames個動畫影格內任何元素(含文件本身)皆無scroll事件即視為靜止；本函數不拋錯
 *
 * why(排程第 504 項，2026-11-24)：captureStableWithBox 於量框前以 Playwright 之 scrollIntoViewIfNeeded 把目標捲入，
 * 其底層為 CDP DOM.scrollIntoViewIfNeeded(瞬間捲動)；平滑捲動進行中呼叫時，進行中之動畫被截斷於中途
 * (使用端實測：scrollTop 停在 254 而非動畫終點 267，標準圖差約 13px 位移)，即使目標本已完整可見(被截斷者可為目標之外之捲動容器)。
 * 先等捲動靜止再呼叫，動畫跑完、終點確定；無捲動進行時只多等 quietFrames 個影格(約 50ms)，畫面不變。
 * 偵測：document 之 capture 階段監聽 scroll(元素之 scroll 事件不冒泡，但 capture 階段可收到)；scroll 事件於影格更新時、rAF 之前派發，
 * 有捲動之影格即歸零重數。頁面隱藏(背景分頁，rAF 停擺)而 250ms 內一個影格都沒有時視為靜止(無影格即無捲動動畫進行)；
 * 頁面可見而影格晚到(高負載)時照常等，由硬逾時兜底(不懸置)。
 * 逾時(仍持續捲動，例如跑馬燈)回傳 idle:false，由呼叫端決定(captureStableWithBox 印告警後續行)。
 *
 * opt須為一般物件，只讀其自有屬性且每鍵只讀一次；opt為undefined、null、非一般物件(陣列、函數、類別實例等)時整份視為未給，各鍵為undefined、null或給了而無效(含存取器拋錯)者亦視為未給、取預設，不拋錯(K3、V4)
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，非一般物件視為未給，預設{}
 * @param {Number} [opt.timeout=3000] 輸入等待上限毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，非預期之輸入視為未給，預設3000
 * @param {Number} [opt.quietFrames=3] 輸入連續無捲動之影格數(正整數或十進位數字字串，轉換一次後使用)，非預期之輸入視為未給，預設3
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳{idle,scrolls,frames,waitedMs}，idle為是否已靜止，scrolls為等待期間之scroll事件數，frames為經過之影格數
 * @example
 *
 * import waitScrollIdle from 'w-package-tools-e2e/src/waitScrollIdle.mjs'
 *
 * await page.locator('#btn').click() //觸發 el.scrollIntoView({ behavior: 'smooth' })
 * let r = await waitScrollIdle(page)
 * //r.idle===true 時捲動已結束
 *
 */
async function waitScrollIdle(page, opt) {

    //數值選項合格(數字或其十進位數字字串, rd.num、rd.int 轉換一次後才交給頁面, K4)即使用, 其餘視為未給(K3); 逾時交給頁面內之 setTimeout, 上限 2147483647(超過會被計時器改為 1 毫秒)
    let rd = getOptReader('w-package-tools-e2e waitScrollIdle', opt, { keys: ['timeout', 'quietFrames'] })
    let timeout = rd.num('timeout', 3000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let quietFrames = rd.int('quietFrames', 3, { use: 'count', min: 1 }, 'a positive integer')
    return await page.evaluate(({ timeoutMs, quietN }) => new Promise((resolve) => {
        let t0 = performance.now()
        let quiet = 0
        let frames = 0
        let scrolls = 0
        let ended = false
        let hHard = null
        let hNoFrame = null
        let onScroll = () => {
            scrolls++
            quiet = -1 //本影格有捲動: 其後之 rAF 會把它加回 0
        }
        let finish = (idle) => {
            if (ended) {
                return
            }
            ended = true
            clearTimeout(hHard)
            clearTimeout(hNoFrame)
            document.removeEventListener('scroll', onScroll, { capture: true })
            resolve({ idle, scrolls, frames, waitedMs: Math.round(performance.now() - t0) })
        }
        document.addEventListener('scroll', onScroll, { capture: true, passive: true })
        let tick = () => {
            if (ended) {
                return
            }
            frames++
            quiet++
            if (quiet >= quietN) {
                finish(true)
                return
            }
            if (performance.now() - t0 >= timeoutMs) {
                finish(false)
                return
            }
            requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        hHard = setTimeout(() => finish(false), timeoutMs)
        //rAF 停擺只發生於頁面隱藏(背景分頁)時: 此時亦無捲動動畫在進行, 判靜止; 頁面可見而影格晚到(高負載)時照常等, 由硬逾時兜底
        hNoFrame = setTimeout(() => {
            if (frames === 0 && document.hidden) {
                finish(scrolls === 0)
            }
        }, Math.min(250, timeoutMs))
    }), { timeoutMs: timeout, quietN: quietFrames })
}


export default waitScrollIdle
