import sharp from 'sharp'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import captureStable from './captureStable.mjs'
import maskRegions from './maskRegions.mjs'
import composeBox from './composeBox.mjs'
import waitStyleSheets from './waitStyleSheets.mjs'
import waitScrollIdle from './waitScrollIdle.mjs'
import { isRect as isNumRect, shotFrame, toRect } from './rectKit.mjs'
import releaseHandle from './releaseHandle.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//被蓋住檢查之上緣探測點: 目標上緣往下之像素數(水平取中點)
const COVER_TOP_PROBE_PX = 6


//opt.scrollTimeoutMs 之預設; 給 0(只檢查一次)時亦為捲入操作本身之上限
const SCROLL_TIMEOUT_MS = 8000


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)


//本函數自用之 opt 鍵(逐一檢測); 其餘之鍵(含 strict、settle、debug、funLog 等)不在本層檢測, 整批轉傳給 capture(V8)
const SELF_KEYS = ['mask', 'clampTo', 'guardSmall', 'allowNoBox', 'coverCheck', 'boxOpts', 'scrollTimeoutMs', 'scrollTall', 'waitScrollIdle', 'scrollIdleTimeoutMs', 'waitScrollIdleFn', 'preWaitMs', 'capture']


//取 opt 之自有可列舉鍵(字串與 Symbol)去掉自用之鍵之淺複本, 同物件解構之 ...rest(轉傳給 capture 之 opt, 方式不變);
//字串鍵之值取自 rd 之快照(與自用之鍵共用, 每鍵只讀一次, 存取器拋錯者為 undefined), Symbol 鍵直接讀(拋錯者略過); opt 非一般物件(V4)時回 {}
function pickRest(rd, opt, skip) {
    let ent = []
    if (rd.opt === 'object') {
        try {
            for (let k of Reflect.ownKeys(opt)) {
                if (typeof k === 'string' && skip.has(k)) {
                    continue
                }
                if (!Object.prototype.propertyIsEnumerable.call(opt, k)) {
                    continue
                }
                if (typeof k === 'string') {
                    ent.push([k, rd.read(k)])
                }
                else {
                    try {
                        ent.push([k, opt[k]])
                    }
                    catch (err) {
                        //存取器拋錯之 Symbol 鍵略過
                    }
                }
            }
        }
        catch (err) {
            //列舉鍵拋錯(Proxy 之陷阱)者, 保留已取得者
        }
    }
    return Object.fromEntries(ent) //以 CreateDataProperty 建立自有屬性(自有之 '__proto__' 鍵不會改寫原型)
}


//於頁面內對單一元素做版面判定(經 evaluate 序列化, 須自足, 不得引用模組內之變數)
//  arg.mode 'tall'：回傳目標是否「比其可視區(視窗與各層捲動/裁切祖先之交集)大且已部分入鏡」(捲入前判定)
//  arg.mode 'cover'：回傳 { kind, desc } 或 null——kind 'center' 為中心點被他物蓋住、'top' 為上緣探測點(arg.probePx)被他物蓋住, desc 為蓋住者之簡述；
//    最上層元素為目標本身、其子孫或祖先者不算蓋住(同改版前之中心點判定)；中心與上緣皆被蓋住時只回中心；
//    上緣僅於「目標高度不大於其可視區、上緣在視窗內、高度大於探測距離」時判定(高於可視區者多為整個檢視面板，其上緣可能合法地位於標題帶之下，判之會大面積新誤報，故不判且上緣被蓋住時漏報，見帳本 rulebook_cover.md §3；上緣不在視窗內時 elementFromPoint 無從判定)
function inspectInPage(el, arg) {
    let r = el.getBoundingClientRect()
    let vis = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        let cs = window.getComputedStyle(p)
        if (/(auto|scroll|hidden)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
            let pr = p.getBoundingClientRect()
            vis = { left: Math.max(vis.left, pr.left), top: Math.max(vis.top, pr.top), right: Math.min(vis.right, pr.right), bottom: Math.min(vis.bottom, pr.bottom) }
        }
    }
    let tallV = r.height > (vis.bottom - vis.top) + 1
    if (arg.mode === 'tall') {
        let inView = r.right > vis.left && r.left < vis.right && r.bottom > vis.top && r.top < vis.bottom
        let tooBig = tallV || r.width > (vis.right - vis.left) + 1
        return inView && tooBig
    }
    if (r.width <= 0 || r.height <= 0) {
        return null
    }
    let hitAt = (x, y) => {
        let h = document.elementFromPoint(x, y)
        if (!h || el.contains(h) || h.contains(el)) {
            return null
        }
        let cls = (typeof h.className === 'string' && h.className.trim()) ? `.${h.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''
        let shield = (h.closest('[style*="overscroll-behavior"]') ? '(彈窗遮罩層內)' : '')
        let txt = (h.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 30)
        return `${h.tagName.toLowerCase()}${cls}${shield}${txt ? `「${txt}」` : ''}`
    }
    let cx = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1)
    let cy = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1)
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) {
        return null
    }
    let dc = hitAt(cx, cy)
    if (dc) {
        return { kind: 'center', desc: dc }
    }
    let ty = r.top + arg.probePx
    if (!tallV && r.top >= 0 && ty < r.bottom && ty <= window.innerHeight - 1) {
        let dt = hitAt(cx, ty)
        if (dt) {
            return { kind: 'top', desc: dt }
        }
    }
    return null
}


/**
 * 全頁穩定截圖並以紅框標注本張之觀看或操作區(截圖後以sharp合成，不注入DOM)，可另遮黑非決定性區域
 *
 * target：CSS選擇器字串、Playwright Locator、視窗座標矩形{x,y,width,height}、量測型目標{scroll,measure,label}，或以上混合之陣列(多個取聯集畫「一個」框)。
 * 量測型目標：measure(page)回傳視窗矩形、矩形陣列或null，於「捲入與等待之後」呼叫(故量到的是截圖當下之版面)；scroll為捲入用之選擇器或Locator(可省略)；
 * probe為被蓋住檢查用之選擇器或Locator(可省略，省略者不做被蓋住檢查)。
 * 框對象須由頁面內容決定(例如表格之標頭與可見資料列、清單之可見項目)時用之，見gridContentBox、itemsUnionBox。
 * 流程：第一個非矩形目標先捲入視窗(逾時不中斷) → 等待preWaitMs並把滑鼠移到(0,0) → 量各目標與遮罩之視窗矩形及捲動量(皆在截圖「之前」量) →
 * capture(預設captureStable，其餘opt原樣透傳，例如strict、settle) → 遮罩(先) → 紅框(後，框永遠可見)。
 * mask：選擇器字串，或{sel,fixedWidth}(自元素右緣往左取固定寬，數字位數變動時黑塊邊界不浮動)。
 * clampTo：'buffer'(框夾在整張截圖內)或'viewport'(框夾在截圖當下之視窗內，全頁截圖時加捲動量)
 * 紅框與遮罩之座標依opt.shotOpts所定之截圖方式換算：全頁截圖(預設)加捲動量，{fullPage:false}為視窗座標，給clip者再減去clip左上角；
 * 目標完全落在截圖範圍(clampTo為'viewport'者為視窗)外者依下述防護拋錯，以目標本身(未外擴)判定，不因外擴後之框有一部分落入而畫框。自訂之opt.capture若不依opt.shotOpts而自行改變截圖範圍，本函數無從得知，須把同一參數一併給於opt.shotOpts。
 * 靜默無框防護(2026-09-28)：目標全數找不到或量得尺寸為 0 時於截圖前拋錯；框夾邊後過小(composeBox 將不畫)時於合成後拋錯——
 * 標準圖每張皆須有框(技能 §7.1)，原「找不到即回無框圖」會產出永遠比對通過之無框標準圖(SSO stainfor E2E-002 殷鑑)。
 * 確屬設計如此者(極少)須顯式傳 allowNoBox:true。
 * 聯集只取有尺寸者(寬與高皆大於 0)：display:none 等寬或高為 0 之目標不參與聯集，混在陣列中不會把框拉向畫面原點；全數無尺寸時依上述無框防護(預設拋錯，allowNoBox:true 則不畫框)。
 * 被蓋住檢查(2026-09-28)：選擇器/Locator 目標(與量測型目標之 probe)之中心點(夾在視窗內)以 elementFromPoint 取最上層元素，
 * 若非目標本身、其子孫或祖先(例如彈窗遮罩、蓋在上面之面板)即視為「框了被蓋住的東西」——技能 §7.3-4 規定改框蓋在上面者。
 * 上緣一帶(2026-12-12，使用端之回饋)：另取「目標上緣往下 6px 之水平中點」做同一判定(訊息為「…之上緣(往下 6px)被 … 蓋住」)——
 * 目標上緣被固定標題帶、黏性表頭、浮出面板等蓋住而中心未蓋住者，過去照樣通過而紅框落在蓋住者上(技能 §7.3-5：目標須完整在可視範圍內)。
 * 擇此而不取「捲動容器之可視上緣」：後者只認得捲動容器之裁切，認不得固定覆蓋層等任何蓋在上緣之元素，且須先找到捲動容器。
 * 上緣僅於「目標高度不大於其可視區(視窗與各層捲動/裁切祖先之交集)、上緣在視窗內(top≥0)、高度大於 6px」時判定；
 * 大於可視區之目標(使用者本來就看不到其上緣)、上緣已捲出視窗者不判上緣；同一目標只報一次(中心優先，中心與上緣皆被蓋住時訊息同改版前)。
 * 此為變嚴：原通過而上緣被蓋住 7px 以上(探測點被蓋住)之版面，預設('throw')改為拋錯；盤查期可設 coverCheck:'warn' 或 E2E_COVER_CHECK=warn 先列出(見 README §5)。
 * coverCheck：'throw'(預設，可由環境變數 E2E_COVER_CHECK 覆寫)、'warn'(印 [box-covered] 告警，供全量盤查)、'off'(確屬設計者)。
 * 量框前之就緒(2026-11-24起)：①等樣式表載入(使用端之回饋；讀 opt.waitStyles／styleTimeoutMs／waitStylesFn，與 captureStable 同一組選項且照常透傳)——
 * 框於截圖前量，CSS 未載入時量到的是素頁之版面；本處只等待不拋錯，strict 之判定由 captureStable 做。
 * ②捲入前先等進行中之捲動結束(使用端之回饋；waitScrollIdle，預設開)——scrollIntoViewIfNeeded 會截斷進行中之平滑捲動
 * (scrollTop 停在動畫中途)；無捲動進行時只多等約 3 個影格，畫面不變。waitScrollIdle:false 為改版前之行為。
 *
 * opt須為一般物件，只讀其自有屬性且每鍵只讀一次；opt為undefined、null、非一般物件(陣列、函數、類別實例等)時整份視為未給(轉傳給capture者亦為{})，
 * 自用之各鍵為undefined、null或給了而無效(型別不符、超範圍、NaN、存取器拋錯)者視為未給、取預設，不拋錯(K3、V4)；
 * 自用以外之鍵(含strict、settle、debug、funLog等)本層不檢測，整批轉傳給capture由其檢測(V8)。
 * 布林之鍵(guardSmall、allowNoBox、scrollTall、waitScrollIdle)須恰為布林才採用，字串'false'、數字0與1皆視為未給(取預設)，不以真假值判定。
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {String|Object|Array} target 輸入框選目標
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，非一般物件視為未給，預設{}，除下列鍵外皆透傳給capture
 * @param {Array} [opt.mask=[]] 輸入遮罩目標陣列，非陣列視為未給，預設[]
 * @param {String} [opt.clampTo='buffer'] 輸入紅框夾邊範圍字串，'buffer'或'viewport'，其餘視為未給，預設'buffer'
 * @param {Boolean} [opt.guardSmall=true] 輸入框過小時是否不畫布林值，須恰為布林才採用，預設true
 * @param {Boolean} [opt.allowNoBox=false] 輸入是否容許無框(目標找不到或框過小時回傳無框圖而不拋錯)布林值，須恰為布林才採用，預設false
 * @param {String} [opt.coverCheck] 輸入被蓋住檢查模式字串，'throw'、'warn'或'off'，其餘視為未給，預設讀環境變數E2E_COVER_CHECK，未設為'throw'
 * @param {Object} [opt.boxOpts={}] 輸入透傳給composeBox之樣式參數物件(pad、margin、strokeWidth、color、radius)，其鍵由composeBox檢測，預設{}
 * @param {Number} [opt.scrollTimeoutMs=8000] 輸入捲入視窗之逾時毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，0為只檢查一次(目標此刻可見才捲入，不等它出現)，預設8000
 * @param {Boolean} [opt.scrollTall=true] 輸入目標比其可視區大且已部分入鏡時是否仍捲入布林值，須恰為布林才採用，預設true(向後相容，並印[box-scroll]告警)；false則不捲、框其可見部分
 * @param {Boolean} [opt.waitScrollIdle=true] 輸入捲入前是否先等進行中之捲動結束布林值，須恰為布林才採用，預設true；只在有捲入對象(第一個目標非矩形)時執行
 * @param {Number} [opt.scrollIdleTimeoutMs=3000] 輸入等捲動結束之上限毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，預設3000；逾時印[box-scroll-busy]告警後續行
 * @param {Function} [opt.waitScrollIdleFn=waitScrollIdle] 輸入等捲動結束函數(page,{timeout})=>Promise<{idle}>，非函數視為未給，預設waitScrollIdle(供測試注入)
 * @param {Number} [opt.preWaitMs=300] 輸入捲入後之等待毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，預設300
 * @param {Function} [opt.capture=captureStable] 輸入截圖函數(page,opt)=>Promise<Buffer>，非函數視為未給，預設captureStable
 * @param {Object} [opt.shotOpts] 輸入page.screenshot之參數物件，照常透傳給capture，本函數另以其fullPage與clip換算紅框與遮罩之座標，非物件或為陣列視為未給(全頁截圖)
 * @param {Number} [opt.styleTimeoutMs=30000] 輸入量框前等樣式表之上限毫秒數(0至2147483647之數字或十進位數字字串，轉換一次後使用)，預設30000；同時照常透傳給capture
 * @returns {Promise} 回傳Promise，resolve回傳PNG之Buffer
 * @example
 *
 * import captureStableWithBox from 'w-package-tools-e2e/src/captureStableWithBox.mjs'
 *
 * let buf = await captureStableWithBox(page, '.ag-root-wrapper')
 * let buf2 = await captureStableWithBox(page, [page.locator('.ag-row').filter({ hasText: '帳號' })], { mask: [{ sel: '.clock', fixedWidth: 80 }] })
 *
 */
async function captureStableWithBox(page, target, opt) {

    //自用之鍵(V4: opt 非一般物件視為未給; K3: 給了而無效取預設; V11: 自用之鍵先預讀, 每鍵只讀一次)
    //  毫秒數: 0 至 2147483647 之數字或其十進位數字字串, rd.num 轉換一次後使用(K4); 其餘(NaN、Infinity、負數、十六進位字串、布林、超過計時上限)視為未給取預設(K3)
    //  布林: 恰為布林才採用(字串'false'、數字0與1視為未給, 不以真假值判定)
    //  物件類(boxOpts 為轉傳給 composeBox 之展開來源)以 rd.read 取原值, 不誤拒類別實例
    let rd = getOptReader('w-package-tools-e2e captureStableWithBox', opt, { keys: SELF_KEYS })
    let mask = rd('mask', [], Array.isArray, 'an array', '[]')
    let clampTo = rd.enum('clampTo', 'buffer', ['buffer', 'viewport'])
    let guardSmall = rd('guardSmall', true, isbol, 'a boolean', 'true')
    let allowNoBox = rd('allowNoBox', false, isbol, 'a boolean', 'false')
    let coverCheck = rd('coverCheck', process.env.E2E_COVER_CHECK || 'throw', (v) => v === 'throw' || v === 'warn' || v === 'off', `one of 'throw', 'warn', 'off'`, `'throw' or the E2E_COVER_CHECK environment variable`)
    let boxOpts = rd.read('boxOpts')
    let scrollTimeoutMs = rd.num('scrollTimeoutMs', SCROLL_TIMEOUT_MS, { use: 'timer' }, 'a number from 0 to 2147483647')
    let scrollTall = rd('scrollTall', true, isbol, 'a boolean', 'true')
    let doWaitScrollIdle = rd('waitScrollIdle', true, isbol, 'a boolean', 'true')
    let scrollIdleTimeoutMs = rd.num('scrollIdleTimeoutMs', 3000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let waitScrollIdleFn = rd('waitScrollIdleFn', waitScrollIdle, isfun, 'a function', 'waitScrollIdle')
    let preWaitMs = rd.num('preWaitMs', 300, { use: 'timer' }, 'a number from 0 to 2147483647')
    let capture = rd('capture', captureStable, isfun, 'a function', 'captureStable')

    //其餘之鍵不在本層檢測, 整批轉傳給 capture(V8)
    let captureOpts = pickRest(rd, opt, new Set(SELF_KEYS))
    let items = Array.isArray(target) ? target : [target]

    //量框前先等樣式表載入(與 captureStable 同一組選項, 照常透傳給 capture; 本處不拋錯)
    if (captureOpts.waitStyles !== false) {
        let fnStyles = isfun(captureOpts.waitStylesFn) ? captureOpts.waitStylesFn : waitStyleSheets
        let st = await fnStyles(page, { timeout: rd.num('styleTimeoutMs', 30000, { use: 'timer' }, 'a number from 0 to 2147483647') })
        let np = (st && Array.isArray(st.pending)) ? st.pending.length : 0
        let nf = (st && Array.isArray(st.failed)) ? st.failed.length : 0
        if (np > 0 || nf > 0) {
            //量框所據之版面可能未套用樣式表; strict 與否由其後之 capture 判定(captureStable 會再等一次並拋錯或告警)
            console.warn(`[style-not-ready] captureStableWithBox 量框前樣式表未就緒(仍載入中 ${np} 個、載入失敗 ${nf} 個), 框可能依未套用樣式表之版面`)
        }
    }
    let isLoc = (x) => x && typeof x === 'object' && isfun(x.boundingBox)
    let isMeasure = (x) => x && typeof x === 'object' && !isLoc(x) && isfun(x.measure)
    //數值矩形(rectKit 之 isRect: 四個鍵皆為有限數字或其十進位數字字串; NaN、Infinity、十六進位字串不是); 使用時以 toRect 轉為數字(檢測之值即使用之值, K4)
    //  本處另排除 Locator 與量測型目標(其刻意收 Playwright 物件類別實例, 不當矩形)
    let isRect = (x) => !isLoc(x) && !isMeasure(x) && isNumRect(x)

    //先把第一個目標捲進視窗(同組目標應在同一捲動位置); 矩形為已量得之視窗座標, 不捲動; 量測型目標捲其 scroll(未給則不捲)
    //目標比其可視區(視窗與各層捲動/裁切容器之交集)大且已部分入鏡者(例：點分頁後整個檢視面板)，捲入只會改變版面而仍無法完整入鏡——
    //使用者不會捲動，此為測試手段造成之假畫面(w-web-api display E2E-007 殷鑑：分頁列被捲出畫面、捲動並延續到下一張)。
    //scrollTall:false 時不捲；預設沿用捲入(向後相容)並印 [box-scroll] 告警，由呼叫端逐案判斷使用者此刻會不會捲動：
    //切分頁後之整個檢視面板不會(改傳 itemsUnionBox(loc, { scroll: null }) 或 scrollTall:false)；送出後出現在下方之回應卡會(照常捲入)
    if (items.length > 0 && !isRect(items[0])) {
        let first = isMeasure(items[0]) ? items[0].scroll : items[0]
        if (first) {
            //先等進行中之捲動結束: scrollIntoViewIfNeeded(CDP 瞬間捲動)會截斷進行中之平滑捲動(使用端之回饋)
            if (doWaitScrollIdle) {
                let si = await waitScrollIdleFn(page, { timeout: scrollIdleTimeoutMs })
                if (si && si.idle === false) {
                    console.warn(`[box-scroll-busy] 等捲動結束逾時(${scrollIdleTimeoutMs}ms, 期間 scroll 事件 ${si.scrolls} 次), 照常捲入與量框`)
                }
            }
            let firstLoc = isLoc(first) ? first.first() : page.locator(first).first()
            //0 為只檢查一次: 不傳給 Playwright(其 0 為不設上限); 目標此刻可見才量高度與捲入(不可見者兩者皆不做, 不等它), 操作本身以預設值為上限
            let canScroll = scrollTimeoutMs > 0 || await firstLoc.isVisible().catch(() => false)
            let actTimeoutMs = scrollTimeoutMs > 0 ? scrollTimeoutMs : SCROLL_TIMEOUT_MS
            let tall = canScroll && (await firstLoc.count()) > 0 && await firstLoc.evaluate(inspectInPage, { mode: 'tall' }, { timeout: actTimeoutMs }).catch(() => false)
            if (tall && !scrollTall) {
                //不捲動：框其可見部分
            }
            else {
                if (tall) {
                    console.log(`[box-scroll] 目標比其可視區大且已部分入鏡，捲入會改變版面(假畫面)；框整個檢視區宜傳 itemsUnionBox(loc, { scroll: null }) 或 scrollTall:false`)
                }
                if (canScroll) {
                    await firstLoc.scrollIntoViewIfNeeded({ timeout: actTimeoutMs }).catch(() => {})
                }
            }
        }
    }
    await page.waitForTimeout(preWaitMs)
    await page.mouse.move(0, 0)

    //各目標之視窗矩形
    let rects = []
    for (let it of items) {
        if (isRect(it)) {
            rects.push(toRect(it))
        }
        else if (isMeasure(it)) {
            let m = await it.measure(page)
            let ms = Array.isArray(m) ? m : [m]
            for (let r of ms) {
                if (isNumRect(r)) {
                    rects.push(toRect(r))
                }
            }
        }
        else if (isLoc(it)) {
            let bb = await it.first().boundingBox()
            if (bb) {
                rects.push(bb)
            }
        }
        else {
            let r = await page.evaluate((s) => {
                let e = document.querySelector(s)
                if (!e) {
                    return null
                }
                let rc = e.getBoundingClientRect()
                return { x: rc.left, y: rc.top, width: rc.width, height: rc.height }
            }, it)
            if (r) {
                rects.push(r)
            }
        }
    }

    //被蓋住檢查: 選擇器/Locator 目標之中心點、上緣(往下 COVER_TOP_PROBE_PX 之水平中點)之最上層元素須為目標本身、其子孫或祖先; 否則目標被他物(彈窗遮罩、固定標題帶等)蓋住
    if (coverCheck !== 'off') {
        let covered = []
        for (let t of items) {
            //量測型目標帶 probe(Locator 或選擇器)者照常檢查(例：itemsUnionBox 包住單一 Locator); 其餘量測型與矩形不檢查
            let it = isMeasure(t) ? (t.probe || null) : t
            if (!it || isRect(it)) {
                continue
            }
            let arg = { mode: 'cover', probePx: COVER_TOP_PROBE_PX }
            let hit = null
            if (isLoc(it)) {
                hit = await it.first().evaluate(inspectInPage, arg, { timeout: 2000 }).catch(() => null)
            }
            else {
                let h = await page.$(it).catch(() => null)
                try {
                    hit = h ? await h.evaluate(inspectInPage, arg).catch(() => null) : null
                }
                finally {
                    await releaseHandle(h)
                }
            }
            if (hit) {
                //同一目標只報一次(中心優先: 中心與上緣皆被蓋住時為整片遮罩, 訊息同改版前)
                let name = isLoc(it) ? 'Locator' : String(it)
                covered.push(hit.kind === 'top' ? `${name} 之上緣(往下 ${COVER_TOP_PROBE_PX}px)被 ${hit.desc} 蓋住` : `${name} 之中心被 ${hit.desc} 蓋住`)
            }
        }
        if (covered.length > 0) {
            let msg = `captureStableWithBox: 紅框目標被其他元素蓋住(技能 §7.3-4 被蓋住就框蓋在上面的): ${covered.join('; ')}`
            if (coverCheck === 'warn') {
                console.warn(`[box-covered] ${msg}`)
            }
            else {
                throw new Error(`${msg}; 確屬設計者請傳 coverCheck:'off'`)
            }
        }
    }

    //寬或高為 0 之目標(display:none、未佔位者)不參與聯集框: 其 rect 為 (0,0,0,0) 或零面積, 併入會把聯集拉向畫面原點
    let validRects = rects.filter((r) => r.width > 0 && r.height > 0)

    //無框防護: 目標皆找不到或尺寸皆為 0 → 截圖前即拋錯(不產出無框圖)
    if (validRects.length === 0 && !allowNoBox) {
        let desc = items.map((it) => (isRect(it) ? `rect(${it.x},${it.y},${it.width}x${it.height})` : isLoc(it) ? 'Locator' : isMeasure(it) ? (it.label || 'measure') : String(it))).join(' | ')
        throw new Error(`captureStableWithBox: 紅框目標皆找不到或尺寸為 0 (${desc}); 標準圖每張皆須有框(技能 §7.1), 確屬設計者請傳 allowNoBox:true`)
    }

    //遮罩區之視窗矩形
    let maskRects = await page.evaluate((ms) => {
        let out = []
        ms.forEach((s) => {
            let sel = (typeof s === 'string') ? s : s.sel
            let e = document.querySelector(sel)
            if (!e) {
                return
            }
            let r = e.getBoundingClientRect()
            let left = r.left
            let width = r.width
            if (typeof s === 'object' && s.fixedWidth) {
                width = s.fixedWidth
                left = (r.left + r.width) - width
            }
            out.push({ x: left, y: r.top, w: width, h: r.height })
        })
        return out
    }, mask)

    //截圖座標 = 視窗座標 + (dx,dy): 全頁截圖為捲動量, 視窗截圖為 0, 給 clip 者再減去其左上角; shotOpts 之有效性與 captureStable 同一判定
    let env = await page.evaluate(() => ({ vw: window.innerWidth, vh: window.innerHeight, sx: window.scrollX, sy: window.scrollY }))
    let frame = shotFrame(isObj(captureOpts.shotOpts) ? captureOpts.shotOpts : {})
    let dx = (frame.fullPage ? env.sx : 0) - frame.x
    let dy = (frame.fullPage ? env.sy : 0) - frame.y

    let buf = await capture(page, captureOpts)
    if (maskRects.length > 0) {
        buf = await maskRegions(buf, maskRects.map((r) => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h })))
    }
    //無有效目標(皆找不到或尺寸為 0, 僅 allowNoBox:true 走得到此處)不畫框
    if (validRects.length > 0) {
        let meta = await sharp(buf).metadata()
        let bounds = { left: 0, top: 0, right: meta.width, bottom: meta.height }
        if (clampTo === 'viewport') {
            bounds = { left: dx, top: dy, right: dx + env.vw, bottom: dy + env.vh }
            if (frame.clip) {
                //clip 可能只含視窗之一部分: 框須同時在視窗與截圖範圍內
                bounds = { left: Math.max(0, bounds.left), top: Math.max(0, bounds.top), right: Math.min(meta.width, bounds.right), bottom: Math.min(meta.height, bounds.bottom) }
            }
        }
        let area = {
            left: Math.min(...validRects.map((r) => r.x)) + dx,
            top: Math.min(...validRects.map((r) => r.y)) + dy,
            right: Math.max(...validRects.map((r) => r.x + r.width)) + dx,
            bottom: Math.max(...validRects.map((r) => r.y + r.height)) + dy,
        }
        //目標(未外擴)與有效範圍之交集: 沒有交集者, 框即使因外擴(pad)而落入範圍, 框住的也是空白處
        let w = Math.min(bounds.right, area.right) - Math.max(bounds.left, area.left)
        let h = Math.min(bounds.bottom, area.bottom) - Math.max(bounds.top, area.top)
        let isOutside = !(w > 0 && h > 0)
        let skipped = null
        let bufBox = await composeBox(buf, area, {
            ...boxOpts,
            bounds,
            guardSmall: guardSmall || isOutside,
            onSkip: (reason) => {
                skipped = reason
            },
        })
        if (isOutside && !skipped) {
            skipped = '目標完全在截圖(或視窗)範圍外, 只有外擴之部分落入'
        }
        if (!skipped) {
            buf = bufBox
        }
        if (skipped && !allowNoBox) {
            throw new Error(`captureStableWithBox: 紅框未畫出——${skipped}; 標準圖每張皆須有框(技能 §7.1), 目標須先捲入可視範圍(技能 §7.3-5), 確屬設計者請傳 allowNoBox:true`)
        }
    }
    return buf
}


export default captureStableWithBox
