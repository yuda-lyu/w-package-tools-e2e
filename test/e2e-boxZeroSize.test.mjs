import assert from 'assert'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//captureStableWithBox 紅框聯集排除尺寸為 0 之目標: 真實 DOM 之 display:none(使用端之回饋; 無伺服器, 真 Chromium; 頁面替身版見 unit-boxZeroSize)
//spec 句: display:none 之目標 getBoundingClientRect 為 {0,0,0,0}, 不得把聯集框拉向視窗原點; ['#a','#h'] 之框須等同只給 '#a'
//頁面為 setContent 之純 HTML(無外連); 比對方式: 兩次截圖(['#a','#h'] 與 '#a')逐位元相同


let html = `<!doctype html><html><body style="margin:0;background:#fff;font:14px sans-serif">
<div id="a" style="position:absolute;left:294px;top:194px;width:80px;height:30px;background:#cde">a</div>
<div id="h" style="display:none;width:50px;height:50px">h</div>
<div id="t" style="position:absolute;left:10px;top:10px;width:0;height:40px;background:#000"></div>
</body></html>`


describe('captureStableWithBox 紅框聯集排除尺寸為 0 之目標(真 DOM, 真 Chromium)', function() {
    this.timeout(120000)

    let browser = null
    let page = null
    //縮短等待; coverCheck 'off': 本檔不測被蓋住
    let fast = { maxRetries: 2, intervalMs: 50, initialWaitMs: 0, preWaitMs: 0, scrollTimeoutMs: 500, scrollTall: false, waitScrollIdle: false, coverCheck: 'off' }

    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
        browser = await launchBrowser()
    })
    after(async function() {
        if (browser) await browser.close()
    })
    beforeEach(async function() {
        let ctx = await browser.newContext({ viewport: { width: 600, height: 400 } })
        page = await ctx.newPage()
        await page.setContent(html)
    })
    afterEach(async function() {
        if (page) await page.context().close()
    })

    it('[BZE01] display:none 與寬為 0 之目標並列: 框同只給 #a(修前聯集被拉向左上角)', async function() {
        //前提: #h 之矩形為 0,0,0,0、#t 寬為 0
        let r = await page.evaluate(() => ['#h', '#t'].map((s) => {
            let b = document.querySelector(s).getBoundingClientRect()
            return [b.width, b.height]
        }))
        assert.deepStrictEqual(r, [[0, 0], [0, 40]], '前提')
        let only = await captureStableWithBox(page, '#a', fast)
        let withH = await captureStableWithBox(page, ['#a', '#h'], fast)
        let withT = await captureStableWithBox(page, ['#t', '#a', '#h'], fast)
        assert.ok(withH.equals(only), `['#a','#h'] 與 '#a' 逐位元相同`)
        assert.ok(withT.equals(only), `['#t','#a','#h'] 與 '#a' 逐位元相同`)
    })

    it('[BZE02] 目標皆為 display:none: 預設拋錯, allowNoBox:true 不拋錯', async function() {
        await assert.rejects(captureStableWithBox(page, ['#h'], fast), /紅框目標皆找不到或尺寸為 0/)
        let buf = await captureStableWithBox(page, ['#h'], { ...fast, allowNoBox: true })
        assert.ok(Buffer.isBuffer(buf))
    })

})
