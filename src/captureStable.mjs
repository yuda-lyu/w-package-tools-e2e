import sharp from 'sharp'
import maskRegions from './maskRegions.mjs'
import { maskUrl } from './urlMaskKit.mjs'
import waitStyleSheets from './waitStyleSheets.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { shotFrame } from './rectKit.mjs'


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)


//去掉 SVG 之 SMIL 動畫元素(自閉合與成對兩種寫法), 留下初始靜態影格
function stripSmil(svg) {
    return svg
        .replace(/<(animate|animateTransform|animateMotion|animateColor|set)\b[^>]*\/>/gi, '')
        .replace(/<(animate|animateTransform|animateMotion|animateColor|set)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
}


/**
 * 標準圖截圖之唯一入口：先排除「還沒穩定」與「穩定到錯的狀態」兩類成因，再連拍至相鄰兩張完全相同才回傳
 *
 * 順序(不可調換)：滑鼠移到(0,0)消除hover → 初始等待(涵蓋setTimeout延遲顯示與hover離開動畫，animations:'disabled'不快轉setTimeout) →
 * settle掛鉤(元件狀態機優先，例如WDrawer之waitColResizeOverlay、waitDrawerReady) → 凍結inline SVG之SMIL動畫 → 等樣式表載入(waitStyles) → 等字型就緒 →
 * beforeShots掛鉤(例如ag-grid水平捲動歸零) → 偵測<img>內含<animate>之SVG區域(截圖後貼上該SVG去掉動畫元素之靜態影格，兩端同區同圖) →
 * 連拍：每張先遮罩再與前一張比對位元組，相同即回傳；重試用盡仍不同時，strict拋錯(產製端拒絕寫入未穩定畫面)，否則回傳最後一張交由比對揭露真實flake。
 * strict之決定：opt.strict為布林值時依之；否則呼叫strictDefault()(於每次呼叫時求值，預設讀環境變數E2E_STRICT_CAPTURE為'1')。
 * <img>動畫區座標須與截圖之座標系一致：全頁截圖為頁面座標(視窗座標加捲動量)、視窗截圖為視窗座標，給clip時再減去clip原點
 * (smilRectBasis預設'auto'即依shotOpts自動決定)。2026-09-28前四個姊妹專案之全頁截圖皆用視窗座標，頁面捲動時遮罩落錯位置、動畫露出，
 * 且Chrome暫停視窗外之<img>動畫而使連拍「穩定」於不固定影格。smilRectBasis設'viewport'可重現舊行為(僅供等價對照，不建議)
 * <img>動畫區之處理(imgSmilFill，2026-09-28)：'static'(預設)先以區外左側像素色填底，再貼上以sharp算繪之「去掉動畫元素之SVG」靜態影格——
 * 手冊用圖看得到真實圖示(技能 §8.2「該讓讀者看到的畫面不填黑」，原填黑使連線中畫面之轉圈成黑方塊)，且輸入固定故輸出決定；
 * 區域超出截圖邊界者退回填黑。'black'為2026-09-28前之行為(僅供等價對照)。
 * 等樣式表載入(waitStyles，2026-11-24起，使用端之回饋)：截圖前等 <link rel=stylesheet> 全部載入(見waitStyleSheets)；
 * 逾時仍載入中或同源者載入失敗時，strict拋錯(產製端拒絕寫入 CSS 未載入之素頁)，否則印[style-not-ready]告警並續行(交由比對揭露)。
 * 正常已載入之頁面不等待、畫面不變。waitStyles:false 為改版前之行為。
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性；各鍵非預期之值視為未給取預設，不拋錯，預設{}
 * @param {Number} [opt.maxRetries=8] 輸入最多重拍次數(不小於0之整數或十進位數字字串)，預設8
 * @param {Number} [opt.intervalMs=200] 輸入重拍間隔毫秒數(0至2147483647)，預設200
 * @param {Number} [opt.initialWaitMs=1500] 輸入初始等待毫秒數(0至2147483647)，預設1500
 * @param {Boolean} [opt.strict] 輸入是否未穩定即拋錯布林值，非布林(含未給、null)時由strictDefault決定
 * @param {Function} [opt.strictDefault] 輸入strict未給時之判斷函數()=>Boolean，非函數視為未給，預設()=>process.env.E2E_STRICT_CAPTURE==='1'
 * @param {Array} [opt.settle=[]] 輸入settle掛鉤陣列，每個為async(page)，非陣列視為未給，預設[]
 * @param {Array} [opt.beforeShots=[]] 輸入連拍前掛鉤陣列，每個為async(page)，非陣列視為未給，預設[]
 * @param {Boolean} [opt.freezeSvg=true] 輸入是否凍結inline SVG之SMIL動畫布林值，非布林視為未給，預設true
 * @param {Boolean} [opt.waitStyles=true] 輸入是否等<link rel=stylesheet>載入完成布林值，非布林視為未給，預設true
 * @param {Number} [opt.styleTimeoutMs=30000] 輸入等樣式表載入之上限毫秒數(0至2147483647)，預設30000
 * @param {Function} [opt.waitStylesFn=waitStyleSheets] 輸入等樣式表函數(page,{timeout})=>Promise<{pending,failed}>，預設waitStyleSheets(供測試注入)，非函數視為未給
 * @param {Boolean} [opt.waitFonts=true] 輸入是否等document.fonts.ready布林值，非布林視為未給，預設true
 * @param {Boolean} [opt.maskImgSmil=true] 輸入是否處理<img>內之SVG動畫區布林值，非布林視為未給，預設true
 * @param {String} [opt.imgSmilFill='static'] 輸入<img>動畫區之處理方式字串，'static'(貼靜態影格)或'black'(填黑)，其餘視為未給，預設'static'
 * @param {String} [opt.smilRectBasis='auto'] 輸入<img>動畫區之座標基準字串，'auto'(全頁截圖用'page'、視窗截圖用'viewport')、'page'(視窗座標加捲動量)或'viewport'，其餘視為未給，預設'auto'；有shotOpts.clip時一律再減去clip原點
 * @param {Object} [opt.shotOpts={fullPage:true,animations:'disabled'}] 輸入page.screenshot之參數物件，與預設值淺合併(例如{fullPage:false}或{clip})，非物件或為陣列視為未給
 * @param {Function} [opt.maskFn=maskRegions] 輸入遮罩函數，非函數視為未給，預設maskRegions
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵(opt.strict除外，無效時不警告)無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳PNG之Buffer
 * @example
 *
 * import captureStable from 'w-package-tools-e2e/src/captureStable.mjs'
 * import waitColResizeOverlay from 'w-package-tools-e2e/src/waitColResizeOverlay.mjs'
 * import waitDrawerReady from 'w-package-tools-e2e/src/waitDrawerReady.mjs'
 *
 * let buf = await captureStable(page, { settle: [waitColResizeOverlay, waitDrawerReady] })
 *
 */
async function captureStable(page, opt = {}) {
    //非預期之輸入視為未給取預設(依輸入參數檢測規格 K3; 本函數無寫入或刪除目標之路徑鍵, 無嚴格鍵)
    let rd = getOptReader('w-package-tools-e2e captureStable', opt)
    let maxRetries = rd.int('maxRetries', 8, { use: 'safe', min: 0 }, 'a non-negative integer')
    let intervalMs = rd.num('intervalMs', 200, { use: 'timer' }, 'a number from 0 to 2147483647')
    let initialWaitMs = rd.num('initialWaitMs', 1500, { use: 'timer' }, 'a number from 0 to 2147483647')
    let strict = rd.read('strict') //布林才採用, 其餘(含未給、null)由strictDefault決定
    let strictDefault = rd('strictDefault', () => process.env.E2E_STRICT_CAPTURE === '1', isfun, 'a function', 'reading E2E_STRICT_CAPTURE')
    let settle = rd('settle', [], Array.isArray, 'an array', '[]')
    let beforeShots = rd('beforeShots', [], Array.isArray, 'an array', '[]')
    let freezeSvg = rd('freezeSvg', true, isbol, 'a boolean', 'true')
    let waitStyles = rd('waitStyles', true, isbol, 'a boolean', 'true')
    let styleTimeoutMs = rd.num('styleTimeoutMs', 30000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let waitStylesFn = rd('waitStylesFn', waitStyleSheets, isfun, 'a function', 'waitStyleSheets')
    let waitFonts = rd('waitFonts', true, isbol, 'a boolean', 'true')
    let maskImgSmil = rd('maskImgSmil', true, isbol, 'a boolean', 'true')
    let imgSmilFill = rd.enum('imgSmilFill', 'static', ['static', 'black'])
    let smilRectBasis = rd.enum('smilRectBasis', 'auto', ['auto', 'page', 'viewport'])
    let shotOpts = rd('shotOpts', {}, isObj, 'an object', '{}')
    let maskFn = rd('maskFn', maskRegions, isfun, 'a function', 'maskRegions')
    let isStrict = typeof strict === 'boolean' ? strict : !!strictDefault()
    let so = { fullPage: true, animations: 'disabled', ...shotOpts }
    //遮罩座標系＝截圖之座標系: 全頁→頁面座標, 視窗→視窗座標; clip 之原點與截圖同座標系, 一併扣除
    let frame = shotFrame(so)
    let basis = smilRectBasis === 'auto' ? (frame.fullPage ? 'page' : 'viewport') : smilRectBasis

    //park mouse: 點擊後滑鼠留在被點元素上, hover態(按鈕/tooltip/表格列/抽屜邊緣)命中與否每次不同
    await page.mouse.move(0, 0)

    //初始等待: setTimeout延遲顯示(如300ms後才顯示之分隔條)與hover離開動畫, retry-until-stable治不了
    await page.waitForTimeout(initialWaitMs)

    for (let fn of settle) {
        await fn(page)
    }

    //凍結inline <svg>之SMIL動畫(animations:'disabled'只凍CSS)
    if (freezeSvg) {
        await page.evaluate(() => {
            document.querySelectorAll('svg').forEach((svg) => {
                if (typeof svg.pauseAnimations === 'function') {
                    svg.pauseAnimations()
                    if (typeof svg.setCurrentTime === 'function') {
                        svg.setCurrentTime(0)
                    }
                }
            })
        })
    }

    //等樣式表載入: 未載入之素頁本身穩定, 連拍相同即被回傳(使用端之回饋); 字型宣告於樣式表內, 故先於 fonts.ready
    if (waitStyles) {
        let st = await waitStylesFn(page, { timeout: styleTimeoutMs })
        let pending = (st && Array.isArray(st.pending)) ? st.pending : []
        let failed = (st && Array.isArray(st.failed)) ? st.failed : []
        if (pending.length > 0 || failed.length > 0) {
            //網址為頁面之外來值, 只留來源與路徑(見 urlMaskKit)
            let list = (us) => (us.length > 0 ? `: ${us.map((u) => maskUrl(u)).join(', ')}` : '')
            let msg = `captureStable: 樣式表未就緒(逾時 ${styleTimeoutMs}ms 仍載入中 ${pending.length} 個${list(pending)}; 載入失敗 ${failed.length} 個${list(failed)})`
            if (isStrict) {
                throw new Error(`${msg} (regen 拒絕寫入樣式表未載入之畫面)`)
            }
            console.warn(`[style-not-ready] ${msg}`)
        }
    }

    //等web fonts(含icon字型)載入, 否則截到glyph未渲染之佔位
    if (waitFonts) {
        await page.evaluate(() => {
            return document.fonts && typeof document.fonts.ready?.then === 'function' ? document.fonts.ready : Promise.resolve()
        })
    }

    for (let fn of beforeShots) {
        await fn(page)
    }

    //<img src="data:image/svg+xml...含<animate>">之區域: 由image pipeline渲染、DOM凍不到, 改截圖後貼靜態影格(或填黑)
    let animatedRects = []
    if (maskImgSmil) {
        animatedRects = await page.evaluate(({ basis, ox, oy }) => {
            let rects = []
            let sx = (basis === 'page' ? window.scrollX : 0) - ox
            let sy = (basis === 'page' ? window.scrollY : 0) - oy
            document.querySelectorAll('img').forEach((img) => {
                let src = img.src || ''
                if (!src.startsWith('data:image/svg+xml')) return
                let decoded = ''
                try {
                    if (src.startsWith('data:image/svg+xml;base64,')) {
                        decoded = atob(src.slice('data:image/svg+xml;base64,'.length))
                    }
                    else {
                        //取第一個逗號之後(去掉 data:image/svg+xml[;charset=…], 前綴); 原只作 <animate 偵測時連前綴解碼無妨, 靜態影格算繪須為純 SVG
                        decoded = decodeURIComponent(src.slice(src.indexOf(',') + 1))
                    }
                }
                catch (err) {
                    decoded = ''
                }
                if (/<animate/i.test(decoded)) {
                    let r = img.getBoundingClientRect()
                    rects.push({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height, svg: decoded })
                }
            })
            return rects
        }, { basis, ox: frame.x, oy: frame.y })
    }

    //靜態影格: 同一 SVG 同尺寸只算繪一次(連拍多張共用)
    let frameCache = new Map()
    let pasteStatic = async (b, rects) => {
        let { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true })
        let comps = []
        let fallback = []
        for (let r of rects) {
            let left = Math.round(r.x)
            let top = Math.round(r.y)
            let w = Math.round(r.w)
            let h = Math.round(r.h)
            if (w <= 0 || h <= 0 || left < 0 || top < 0 || left + w > info.width || top + h > info.height) {
                fallback.push(r)
                continue
            }
            //底色取動畫區左緣外 2px、垂直置中之像素(不在動畫區內, 各次截圖相同)
            let sx = Math.max(0, left - 2)
            let sy = Math.min(info.height - 1, top + Math.floor(h / 2))
            let i = (sy * info.width + sx) * info.channels
            let bg = { r: data[i], g: data[i + 1], b: data[i + 2] }
            let key = `${w}x${h}:${r.svg}`
            if (!frameCache.has(key)) {
                frameCache.set(key, await sharp(Buffer.from(stripSmil(r.svg)), { density: 288 }).resize(w, h, { fit: 'fill' }).png().toBuffer())
            }
            comps.push({ input: { create: { width: w, height: h, channels: 3, background: bg } }, left, top })
            comps.push({ input: frameCache.get(key), left, top })
        }
        if (fallback.length > 0) {
            b = await maskFn(b, fallback)
        }
        return comps.length > 0 ? await sharp(b).composite(comps).png().toBuffer() : b
    }

    let shot = async () => {
        let b = await page.screenshot(so)
        if (animatedRects.length > 0) {
            b = imgSmilFill === 'black' ? await maskFn(b, animatedRects) : await pasteStatic(b, animatedRects)
        }
        return b
    }
    let prev = await shot()
    for (let i = 0; i < maxRetries; i++) {
        await page.waitForTimeout(intervalMs)
        let curr = await shot()
        if (curr.equals(prev)) {
            return curr
        }
        prev = curr
    }
    if (isStrict) {
        throw new Error(`captureStable ${maxRetries} 次仍未 settle (regen 拒絕寫入未穩定畫面)`)
    }
    return prev
}


export default captureStable
