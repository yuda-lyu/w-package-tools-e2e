import assert from 'assert/strict'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'


//收 timeout 之等待函數於真瀏覽器: timeout 為 0 只檢查一次, 條件不成立時立即拒絕而非一直等(Playwright 之 0 為不設上限); 帳本 sgud/rule/rulebook_ready.md R-WT-1
//  waitDrawerReady 見 e2e-waitDrawerReady; 各函數之檢查次數見 unit-waitOnce


//只檢查一次者之上限: 遠大於一次檢查所需, 遠小於各函數之預設逾時(10 至 30 秒)
let ONCE_MS = 5000


describe('timeout 為 0 只檢查一次(真瀏覽器)', function() {
    this.timeout(60000)

    let browser = null
    let page = null

    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
        browser = await launchBrowser()
    })
    after(async function() {
        if (browser) await browser.close()
    })
    beforeEach(async function() {
        let ctx = await browser.newContext({ viewport: { width: 400, height: 300 } })
        page = await ctx.newPage()
    })
    afterEach(async function() {
        if (page) await page.context().close()
    })

    //執行 fn, 回 { err, hung }: 逾 ONCE_MS 未結束者 hung 為 true
    let once = async (fn) => {
        let timer
        let r = await Promise.race([
            fn().then(() => ({ err: null, hung: false }), (err) => ({ err, hung: false })),
            new Promise((resolve) => {
                timer = setTimeout(() => resolve({ err: null, hung: true }), ONCE_MS)
            }),
        ])
        clearTimeout(timer)
        return r
    }

    it('[EWO1] 條件不成立: 各函數皆立即拒絕並附各自之訊息', async function() {
        await page.setContent('<div id="alt-1">提示</div><div class="ag-center-cols-viewport"></div>')
        let rows = [
            ['waitAlertGone', () => waitAlertGone(page, { timeout: 0 }), /提示浮窗未消失\(仍有 1 個/],
            ['waitUntilExist 同步', () => waitUntilExist(page, '#none', () => !!document.querySelector('#none'), { timeout: 0 }), /仍找不到「#none」/],
            ['waitUntilExist async', () => waitUntilExist(page, '#none', async () => !!document.querySelector('#none'), { timeout: 0 }), /仍找不到「#none」/],
            ['withAlertHeld', () => withAlertHeld(page, { text: '沒有這個提示', timeout: 0 }, async () => {}), /未出現所需之提示/],
            ['waitGridIdle', () => waitGridIdle(page, { timeout: 0 }), /表格仍未靜止/],
        ]
        for (let [name, fn, msg] of rows) {
            let r = await once(fn)
            assert.equal(r.hung, false, `${name}: 應立即結束`)
            assert.ok(r.err && msg.test(r.err.message), `${name}: ${r.err && r.err.message}`)
        }
    })

    it('[EWO2] 條件此刻已成立: 各函數皆照常完成', async function() {
        await page.setContent('<div id="here">x</div>')
        for (let [name, fn] of [
            ['waitAlertGone', () => waitAlertGone(page, { timeout: 0 })],
            ['waitUntilExist 同步', () => waitUntilExist(page, '#here', (s) => !!document.querySelector(s), { timeout: 0, arg: '#here' })],
            ['waitUntilExist async', () => waitUntilExist(page, '#here', async (s) => !!document.querySelector(s), { timeout: 0, arg: '#here' })],
            ['waitGridIdle(無表格)', () => waitGridIdle(page, { timeout: 0 })],
        ]) {
            assert.deepEqual(await once(fn), { err: null, hung: false }, name)
        }
        await page.setContent('<div id="alt-9">儲存成功</div>')
        assert.deepEqual(await once(() => withAlertHeld(page, { text: '儲存成功', timeout: 0 }, async () => {})), { err: null, hung: false })
    })

    it('[EWO3] captureStableWithBox 之 scrollTimeoutMs 為 0: 目標存在而不可見時不懸置, 依「量不到框」拋錯; 可見者照常捲入並畫框', async function() {
        await page.setContent('<div style="height:1500px"></div><div id="t" style="width:80px;height:30px;background:#0f0"></div><div id="hid" style="display:none">x</div><div style="height:500px"></div>')
        let opt = { scrollTimeoutMs: 0, preWaitMs: 0, initialWaitMs: 0, intervalMs: 50 }
        let r = await once(() => captureStableWithBox(page, '#hid', opt))
        assert.equal(r.hung, false)
        assert.ok(r.err instanceof Error)
        assert.equal(await page.evaluate(() => window.scrollY), 0)
        let buf = await captureStableWithBox(page, '#t', opt)
        assert.ok(Buffer.isBuffer(buf) && buf.length > 0)
        assert.ok(await page.evaluate(() => window.scrollY) > 0, '已捲入')
    })

})
