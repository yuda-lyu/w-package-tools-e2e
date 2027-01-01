import getOptReader from 'wsemi/src/getOptReader.mjs'
import waitInPage from './waitInPage.mjs'


/**
 * 【w-component-vue】等WDrawer抽屜到達穩定態(opened或hidden)，且抽屜內執行中之過場結束才放行
 *
 * 先讀WDrawer根節點之[state]屬性(平移transitionend決定性標記hidden/opening/opened/hiding)，所有抽屜皆為opened或hidden後，
 * 再等各抽屜根節點及其子孫執行中之過場(CSS transition，含延遲期)結束——切換佔版時撐開區之寬度過場進行中，state不變，只看state會截到半途之版面；沒有過場者不多等。
 * 事件驅動，不受主執行緒負載影響(取代易被減速尾段騙而截到半途之座標取樣)。頁面無WDrawer時立即放行；兩段等待共用同一時限，逾時(預設10000ms)不拋錯，交由呼叫端之連拍穩定兜底。
 * 不等：CSS動畫(animation)與程式動畫(element.animate)，載入圖示等循環播放者不會結束；已暫停之過場；抽屜根節點以外之過場；shadow DOM與iframe內之過場。
 * 抽屜根節點含其內容區：內容區不斷重新觸發過場者會等到逾時，可給較短之opt.timeout
 *
 * 只認WDrawer根節點，不認其他帶state之元件：w-component-vue 2.5.35起WDialog(根節點)、WTooltip／WPopup／WTextSelect等之浮層(.WPopperFix)、
 * WGroupDragdrop、WGroupTags、WListExpandItem(根節點)亦帶state屬性，其中WDialog與浮層之值域(hidden／opening／opened)與WDrawer重疊，
 * 若以裸[state]選取會等到它們，或把無抽屜之頁面誤判為有抽屜。
 * 辨識依據(w-component-vue 2.5.35實際渲染之DOM，探測於2026-11-01)：WDrawer根節點無固定class，
 * 帶有其獨有之changedrawerwidth屬性(WDrawer.vue:5之:changeDrawerWidth綁定，2022-04起；上列其他元件之根節點皆無，WDialog為changeparam、WListExpandItem為changeactive)，
 * 故預設選擇器為[state][changedrawerwidth]；該屬性屬元件內部實作，元件改版致其消失時預設選擇器會選不到抽屜(此時視為無WDrawer而立即放行)，可改傳opt.selector
 *
 * opt為選填，給了就檢測，非預期之輸入一律視為未給、改用預設，不拋錯(dspec〈輸入參數之檢測機制〉K3；以wsemi getOptReader讀取)：
 * opt本身為undefined、null或非一般物件(陣列、類別實例、Date、數字、字串等)時整份視為{}，只讀自有屬性且每鍵只讀一次；各鍵為undefined或null視為未給，存取器拋錯者視為該鍵無效；
 * opt.timeout須為0至2147483647之數字或數字字串(有效數字，去頭尾空白)，轉換後才使用，否則用10000；0為只檢查一次即放行(不交給Playwright，其0代表不逾時)；
 * opt.selector須為非空白字串且可被瀏覽器解析為CSS選擇器，否則用預設選擇器；
 * 未宣告之鍵忽略(本函數不轉傳opt)。
 * opt.debug為true時(非布林視為false)另輸出警告，說明哪個鍵因非預期已改用預設；警告出口為opt.funLog(函數，以(msg, { fn, reason, key })呼叫，fn為'w-package-tools-e2e waitDrawerReady'，reason為'invalid'、'unreadable'或'unknown')，未給則console.warn；
 * 警告為固定詞彙，只含函數名、鍵名、種類描述與所採之預設，不含傳入之值與頁面內容；同一鍵、同一原因每個行程只警告一次；出口拋錯一律忽略
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，非一般物件視為未給，預設{}
 * @param {Number|String} [opt.timeout=10000] 輸入逾時毫秒數，須為0至2147483647之有效數字(數字或數字字串)，0為只檢查一次，非預期者改用預設，預設10000
 * @param {String} [opt.selector='[state][changedrawerwidth]'] 輸入抽屜根節點之CSS選擇器字串，預設'[state][changedrawerwidth]'。
 *     用於預設選擇器失效或需改認他種元件時(例如傳'[state]'即為w-component-vue 2.5.35前之行為)，會取代預設而非疊加；
 *     命中元素之state仍須為hidden／opening／opened／hiding才計入；非字串、空白字串、無法解析之選擇器改用預設
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期輸入時輸出警告布林值，非布林視為false，預設false
 * @param {Function} [opt.funLog=null] 輸入警告出口函數，以(msg, { fn, reason, key })呼叫，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve代表已穩定或已逾時
 * @example
 *
 * import waitDrawerReady from 'w-package-tools-e2e/src/waitDrawerReady.mjs'
 *
 * await waitDrawerReady(page)
 *
 * @example
 *
 * import waitDrawerReady from 'w-package-tools-e2e/src/waitDrawerReady.mjs'
 *
 * await waitDrawerReady(page, { selector: '#myDrawer[state]', timeout: 5000 })
 *
 */
async function waitDrawerReady(page, opt) {

    //opt(K3、V4、V11): 非一般物件視為未給, 只讀自有屬性且每鍵只讀一次; 兩鍵給了而無效者取預設; 本函數不轉傳 opt, 故 debug 時提示未宣告之鍵
    let rd = getOptReader('w-package-tools-e2e waitDrawerReady', opt, { keys: ['selector', 'timeout'], known: ['selector', 'timeout'] })
    let selector = rd('selector', SELECTOR_DEF, (v) => typeof v === 'string' && v.trim() !== '', 'a non-empty string', `'${SELECTOR_DEF}'`)
    let timeout = rd.num('timeout', TIMEOUT_DEF, { use: 'timer' }, 'a number from 0 to 2147483647')

    //自訂選擇器須可被瀏覽器解析, 否則改用預設; 頁面不可用時(如已關閉)視為可解析, 交由下方等待照原樣吞掉
    if (selector !== SELECTOR_DEF) {
        let ok = await page.evaluate((s) => {
            try {
                document.querySelector(s)
                return true
            }
            catch (err) {
                return false
            }
        }, selector).catch(() => true)
        if (!ok) {
            rd.warn('selector', 'a valid CSS selector', `'${SELECTOR_DEF}'`)
            selector = SELECTOR_DEF
        }
    }

    await waitInPage(page, (sel) => {
        let drawers = Array.from(document.querySelectorAll(sel))
            .filter((e) => ['hidden', 'opening', 'opened', 'hiding'].includes(e.getAttribute('state')))
        //所有抽屜須為穩定態, 不可停在opening/hiding過渡中(無WDrawer者放行)
        if (!drawers.every((e) => ['opened', 'hidden'].includes(e.getAttribute('state')))) {
            return false
        }
        //state只標記平移: 切換佔版時撐開區之寬度過場進行中state不變, 故另等根節點及其子孫執行中之過場(CSS transition; 含延遲期)結束; 循環播放之CSS動畫與程式動畫不是過場, 不等
        return !drawers.some((e) => e.getAnimations({ subtree: true }).some((a) => a instanceof globalThis.CSSTransition && a.playState === 'running'))
    }, selector, { timeout, polling: 100 }).catch(() => {})
}


let SELECTOR_DEF = '[state][changedrawerwidth]'
let TIMEOUT_DEF = 10000


//重設已警告之紀錄(供測試, 不屬對外介面; 與wsemi內部之opt警告共用去重表, 一併重設)
waitDrawerReady.resetWarned = () => {
    getOptReader.resetWarned()
}


export default waitDrawerReady
