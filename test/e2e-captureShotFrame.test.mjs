import assert from 'assert/strict'
import sharp from 'sharp'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'


//captureStableWithBox 之紅框與遮罩依實際之截圖方式換算座標(整頁、視窗、clip): 真實 Chromium + page.setContent, 無伺服器
//  spec 句(JSDoc): 全頁截圖(預設)加捲動量, {fullPage:false} 為視窗座標, 給 clip 者再減去 clip 左上角; 帳本 sgud/rule/rulebook_settle.md R-SF-1
//  判定不用函數自己之座標: 目標為純綠、遮罩對象為純藍, 自圖上找其像素範圍, 紅框與遮罩須與之相符


let VW = 800
let VH = 600
let T = { x: 900, y: 1100, w: 120, h: 40 } //目標(頁面座標), 水平與垂直皆須捲動才入鏡
let M = { x: 900, y: 1180, w: 60, h: 30 } //遮罩對象
let GREEN = [0, 255, 0]
let BLUE = [0, 0, 255]
let RED = [255, 34, 102] //#f26
let BLACK = [0, 0, 0]
let PAD = 6 //框之外緣距目標(composeBox 預設)
let MARGIN = 3 //框夾在圖內時距圖緣(composeBox 預設)


//圖上某純色之像素範圍 { l, t, r, b }(r、b 不含), 沒有則 null
async function readImg(buf) {
    let { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    let boxOf = (c) => {
        let o = null
        for (let y = 0; y < info.height; y++) {
            for (let x = 0; x < info.width; x++) {
                let i = (y * info.width + x) * 3
                if (data[i] === c[0] && data[i + 1] === c[1] && data[i + 2] === c[2]) {
                    o = o || { l: x, t: y, r: x + 1, b: y + 1 }
                    o.l = Math.min(o.l, x)
                    o.r = Math.max(o.r, x + 1)
                    o.b = y + 1
                }
            }
        }
        return o
    }
    return { w: info.width, h: info.height, boxOf }
}

let grow = (b, n) => ({ l: b.l - n, t: b.t - n, r: b.r + n, b: b.b + n })


describe('captureStableWithBox 之框與遮罩位置(整頁、視窗、clip)', function() {
    this.timeout(120000)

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
        let ctx = await browser.newContext({ viewport: { width: VW, height: VH } })
        page = await ctx.newPage()
        let div = (id, r, c) => `<div id="${id}" style="position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;background:rgb(${c})"></div>`
        await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff"><div style="position:relative;width:1300px;height:2000px">${div('t', T, GREEN)}${div('m', M, BLUE)}</div></body></html>`)
    })
    afterEach(async function() {
        if (page) await page.context().close()
    })

    let shot = async (opt = {}) => {
        let buf = await captureStableWithBox(page, '#t', { mask: ['#m'], initialWaitMs: 0, intervalMs: 50, preWaitMs: 0, ...opt })
        let scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }))
        return { img: await readImg(buf), scroll }
    }

    //圖上之目標應在 at(由頁面座標與捲動量獨立算出), 紅框外緣距目標 6 像素, 遮罩恰蓋住對象而不多蓋
    let check = (img, at, label) => {
        let g = img.boxOf(GREEN)
        assert.deepEqual(g, { l: at.x, t: at.y, r: at.x + T.w, b: at.y + T.h }, `${label}: 目標於圖上之位置`)
        assert.deepEqual(img.boxOf(RED), grow(g, PAD), `${label}: 紅框`)
        assert.equal(img.boxOf(BLUE), null, `${label}: 遮罩對象已全數蓋住`)
        let mx = at.x + M.x - T.x
        let my = at.y + M.y - T.y
        assert.deepEqual(img.boxOf(BLACK), { l: mx, t: my, r: mx + M.w, b: my + M.h }, `${label}: 遮罩範圍`)
    }

    it('[SF01] 整頁(預設, 及明給 fullPage:true): 框與遮罩為頁面座標', async function() {
        for (let shotOpts of [undefined, {}, { fullPage: true }]) {
            let { img, scroll } = await shot(shotOpts ? { shotOpts } : {})
            assert.ok(scroll.x > 0 && scroll.y > 0, '前提: 已捲動(未捲動則各座標系相同, 驗不出差別)')
            assert.deepEqual([img.w, img.h], [1300, 2000])
            check(img, T, JSON.stringify(shotOpts))
        }
    })

    it('[SF02] 視窗(fullPage:false): 框與遮罩為視窗座標', async function() {
        let { img, scroll } = await shot({ shotOpts: { fullPage: false } })
        assert.ok(scroll.x > 0 && scroll.y > 0)
        assert.deepEqual([img.w, img.h], [VW, VH])
        check(img, { x: T.x - scroll.x, y: T.y - scroll.y }, '視窗')
    })

    it('[SF03] clip: 再減去 clip 左上角; 視窗截圖之 clip 為視窗座標, 整頁截圖之 clip 為頁面座標', async function() {
        let c1 = { x: 350, y: 180, width: 420, height: 350 }
        let v = await shot({ shotOpts: { fullPage: false, clip: c1 } })
        assert.deepEqual([v.img.w, v.img.h], [c1.width, c1.height])
        check(v.img, { x: T.x - v.scroll.x - c1.x, y: T.y - v.scroll.y - c1.y }, '視窗之 clip')
        let c2 = { x: 850, y: 1040, width: 300, height: 260 }
        for (let shotOpts of [{ clip: c2 }, { fullPage: true, clip: c2 }]) {
            let p = await shot({ shotOpts })
            assert.deepEqual([p.img.w, p.img.h], [c2.width, c2.height])
            check(p.img, { x: T.x - c2.x, y: T.y - c2.y }, '整頁之 clip')
        }
    })

    it('[SF04] clip 只含目標之一部分: 框夾在圖內(距圖緣 3 像素), 不位移; clampTo 為 viewport 時亦夾在圖內', async function() {
        let clip = { x: T.x + 50, y: 1040, width: 200, height: 260 }
        for (let clampTo of ['buffer', 'viewport']) {
            let { img } = await shot({ clampTo, shotOpts: { clip } })
            let g = img.boxOf(GREEN)
            assert.deepEqual(g, { l: 0, t: 60, r: T.w - 50, b: 60 + T.h }, clampTo)
            assert.deepEqual(img.boxOf(RED), { ...grow(g, PAD), l: MARGIN }, clampTo)
        }
    })

    it('[SF05] 目標完全在 clip 之外: 拋錯而不產出框錯位置之圖; allowNoBox 為 true 者回無框圖', async function() {
        let shotOpts = { clip: { x: 0, y: 0, width: 300, height: 300 } }
        await assert.rejects(shot({ shotOpts }), /框/)
        let { img } = await shot({ shotOpts, allowNoBox: true })
        assert.deepEqual([img.w, img.h], [300, 300])
        assert.equal(img.boxOf(RED), null)
    })

    it('[SF06] clampTo 為 viewport: 目標貼視窗右緣時框夾在視窗內; 視窗截圖與整頁截圖框在畫面上之同一處', async function() {
        await page.evaluate(() => {
            let t = document.querySelector('#t')
            t.style.position = 'fixed'
            t.style.left = '760px'
            t.style.top = '100px'
            window.scrollTo(200, 500)
        })
        let at = {}
        for (let fullPage of [false, true]) {
            //整頁截圖時 position:fixed 之元素隨頁面重新配置, 不以其像素判定, 只比框之位置
            let { img, scroll } = await shot({ clampTo: 'viewport', coverCheck: 'off', mask: [], shotOpts: { fullPage } })
            let r = img.boxOf(RED)
            let o = fullPage ? scroll : { x: 0, y: 0 }
            at[fullPage] = { l: r.l - o.x, t: r.t - o.y, r: r.r - o.x, b: r.b - o.y }
        }
        assert.deepEqual(at.false, { l: 760 - PAD, t: 100 - PAD, r: VW - MARGIN, b: 100 + T.h + PAD })
        assert.deepEqual(at.true, at.false)
    })

})
