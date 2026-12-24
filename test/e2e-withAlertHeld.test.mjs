import fs from 'fs'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import captureStable from '../src/captureStable.mjs'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'


//withAlertHeld 之真瀏覽器驗證: 真實 Chromium + 真實 wsemi domAlert(由已安裝之 wsemi umd 注入頁面), 不需任何伺服器、不連外
//spec 句(JSDoc): domAlert 以頁面之 Date.now 差值判斷是否到時, 停住期間不關閉; run 結束後還原, 提示隨即照常關閉


let fpWsemi = fileURLToPath(new URL('../node_modules/wsemi/dist/wsemi.umd.js', import.meta.url))
let SHOW_MS = 1500 //提示之顯示時間: 短於 run 所耗, 未停住者必已關閉


describe('withAlertHeld(真瀏覽器、真 domAlert)', function() {
    this.timeout(120000)

    let browser = null
    let page = null

    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS) //啟動可能遇首次瀏覽器安裝, 不沿用 describe 層之 120 秒
        assert.ok(fs.existsSync(fpWsemi), '前提: 已安裝 wsemi 之 umd')
        browser = await launchBrowser()
    })
    after(async function() {
        if (browser) await browser.close()
    })
    beforeEach(async function() {
        let ctx = await browser.newContext({ viewport: { width: 800, height: 600 } })
        page = await ctx.newPage()
        await page.setContent('<!doctype html><html><body><p>底層頁面</p></body></html>')
        await page.addScriptTag({ path: fpWsemi })
    })
    afterEach(async function() {
        if (page) await page.context().close()
    })

    let show = (msgs) => page.evaluate(({ msgs, time }) => {
        for (let m of msgs) {
            window.wsemi.domAlert(m, { time })
        }
    }, { msgs, time: SHOW_MS })
    let countAlerts = () => page.evaluate(() => document.querySelectorAll('body > div[id^="alt-"]').length)
    //等頁面之計時器實際走過指定毫秒(performance.now 不受停住影響)
    let elapse = (ms) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms)

    it('[EWA1] 對照: 未停住時, 提示於顯示時間後自行關閉', async function() {
        await show(['儲存成功'])
        assert.equal(await countAlerts(), 1, '前提: 提示已出現')
        await waitAlertGone(page, { timeout: 10000 })
        assert.equal(await countAlerts(), 0)
    })

    it('[EWA2] 停住期間提示不關閉(run 所耗遠逾顯示時間), 截圖內仍有提示; 結束後時鐘還原、提示照常關閉', async function() {
        await show(['儲存成功'])
        let r = await withAlertHeld(page, { text: '儲存成功' }, async () => {
            await elapse(SHOW_MS * 3)
            let n = await countAlerts()
            return { n, buf: await captureStable(page), t: await page.evaluate(() => [Date.now(), Date.now()]) }
        })
        assert.equal(r.n, 1)
        assert.equal(r.t[0], r.t[1])
        assert.ok(r.buf.length > 0)
        await waitAlertGone(page, { timeout: 10000 })
        let after = await captureStable(page)
        assert.equal(r.buf.equals(after), false, '截圖內有提示, 與提示關閉後之畫面不同')
        let t = await page.evaluate(() => [Date.now(), performance.timeOrigin + performance.now()])
        assert.ok(Math.abs(t[0] - t[1]) < 2000, `時鐘已還原: ${t.join(', ')}`)
        assert.deepEqual(await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__wpteAlertHeld'))), [])
    })

    it('[EWA3] 同時二個提示: count 2 以容器計(關閉按鈕不計); 只有一個時逾時拋錯且時鐘未停', async function() {
        await show(['第一則', '第二則'])
        assert.equal(await withAlertHeld(page, { text: '第二則', count: 2 }, () => countAlerts()), 2)
        await waitAlertGone(page, { timeout: 10000 })
        await show(['第一則'])
        await assert.rejects(withAlertHeld(page, { text: '第一則', count: 2, timeout: 1000 }, () => {}), /1000ms 內未出現所需之提示/)
        await waitAlertGone(page, { timeout: 10000 }) //時鐘未停: 提示照常關閉
    })

    it('[EWA4] run 期間使用者關閉提示: 執行後核對不足而拋錯', async function() {
        await show(['儲存成功'])
        await assert.rejects(withAlertHeld(page, { text: '儲存成功' }, async () => {
            await page.evaluate(() => document.querySelector('body > div[id^="alt-"]').remove())
            return 'buf'
        }), /執行 run 之後提示已關閉或內容已改變\(剩 0 個, 應有 1 個\)/)
    })

    it('[EWA5] 同一頁交錯之兩次呼叫(先開始者先結束): 先結束者之後提示仍不關閉, 兩者皆結束後時鐘還原、提示照常關閉', async function() {
        await show(['第一則', '第二則'])
        let endA
        let held = new Promise((resolve) => {
            endA = resolve
        })
        let pa
        let started = new Promise((resolve) => {
            pa = withAlertHeld(page, { text: '第一則' }, () => {
                resolve()
                return held
            })
        })
        await started
        let n = await withAlertHeld(page, { text: '第二則' }, async () => {
            endA()
            await pa
            await elapse(SHOW_MS * 2)
            return await countAlerts()
        })
        assert.equal(n, 2)
        await waitAlertGone(page, { timeout: 10000 })
        assert.deepEqual(await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__wpteAlertHeld'))), [])
    })

    it('[EWA6] 停住期間 waitGridIdle 照常成立與逾時、waitColResizeOverlay 照常逾時而不懸置', async function() {
        await page.evaluate(() => {
            document.body.insertAdjacentHTML('beforeend', '<div class="ag-center-cols-viewport"><div class="ag-row" row-index="0"><div class="ag-cell" col-id="a">1</div></div></div><div style="cursor:col-resize; opacity:0.5;"></div>')
        })
        await show(['儲存成功'])
        await withAlertHeld(page, { text: '儲存成功' }, async () => {
            await waitGridIdle(page, { stableMs: 300, timeout: 10000 })
            await waitColResizeOverlay(page, { timeout: 300 })
            await assert.rejects(waitGridIdle(page, { requireSelector: '.none', timeout: 300 }), /waitGridIdle 超過 300ms/)
        })
        await waitAlertGone(page, { timeout: 10000 })
    })

})
