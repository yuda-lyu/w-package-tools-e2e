import assert from 'assert/strict'
import sharp from 'sharp'
import captureStable from '../src/captureStable.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//captureStableWithBox 之紅框與遮罩依 opt.shotOpts 換算座標(帳本 sgud/rule/rulebook_settle.md R-SF-1): 頁面與截圖皆為替身, 只驗換算; 真瀏覽器見 e2e-captureShotFrame
//  視窗 200x150, 已捲動 (300, 400); 目標與遮罩以視窗座標之矩形給


let VW = 200
let VH = 150
let SX = 300
let SY = 400
let T = { x: 60, y: 50, width: 40, height: 20 }
let M = { x: 110, y: 90, width: 15, height: 10 }


let mkPage = () => ({
    locator: () => {
        throw new Error('矩形目標不查元素')
    },
    waitForTimeout: async () => {},
    mouse: { move: async () => {} },
    //未帶引數者為量視窗與捲動量; 帶陣列者為量遮罩(選擇器清單)之視窗矩形
    evaluate: async (fn, arg) => {
        if (arg === undefined) {
            return { vw: VW, vh: VH, sx: SX, sy: SY }
        }
        return Array.isArray(arg) ? arg.map(() => ({ x: M.x, y: M.y, w: M.width, h: M.height })) : null
    },
})

let white = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer()

//圖上某純色之像素範圍 [左, 上, 右, 下](右、下不含)
async function rangeOf(buf, c) {
    let { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    let o = null
    for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
            let i = (y * info.width + x) * 3
            if (data[i] === c[0] && data[i + 1] === c[1] && data[i + 2] === c[2]) {
                o = o === null ? [x, y, x + 1, y + 1] : [Math.min(o[0], x), o[1], Math.max(o[2], x + 1), y + 1]
            }
        }
    }
    return o
}


describe('captureStableWithBox 之座標換算(替身)', function() {

    //imgW、imgH 為該截圖方式應得之圖片尺寸
    let run = async (shotOpts, imgW, imgH, extra = {}) => {
        let got = []
        let buf = await captureStableWithBox(mkPage(), T, {
            mask: ['#m'],
            preWaitMs: 0,
            waitStyles: false,
            coverCheck: 'off',
            ...(shotOpts === undefined ? {} : { shotOpts }),
            capture: async (page, o) => {
                got.push(o.shotOpts)
                return white(imgW, imgH)
            },
            ...extra,
        })
        assert.equal(got.length, 1)
        assert.ok(got[0] === shotOpts, 'shotOpts 原樣交給 capture')
        return { red: await rangeOf(buf, [255, 34, 102]), black: await rangeOf(buf, [0, 0, 0]) }
    }
    //以截圖座標之位移求期望: 框之外緣距目標 6 像素
    let want = (dx, dy) => ({
        red: [T.x + dx - 6, T.y + dy - 6, T.x + T.width + dx + 6, T.y + T.height + dy + 6],
        black: [M.x + dx, M.y + dy, M.x + M.width + dx, M.y + M.height + dy],
    })

    it('[SF11] 整頁(未給、空物件、fullPage 為 true、非物件): 加捲動量', async function() {
        for (let so of [undefined, null, {}, { fullPage: true }, 'x', [{ fullPage: false }]]) {
            assert.deepEqual(await run(so, 700, 800), want(SX, SY), JSON.stringify(so))
        }
    })

    it('[SF12] 視窗: 不加捲動量', async function() {
        assert.deepEqual(await run({ fullPage: false }, VW, VH), want(0, 0))
    })

    it('[SF13] clip: 視窗與整頁各減去 clip 左上角; 左上角為負者以 0 計, 缺 x、y 者為 0', async function() {
        assert.deepEqual(await run({ fullPage: false, clip: { x: 20, y: 30, width: 170, height: 110 } }, 170, 110), want(-20, -30))
        assert.deepEqual(await run({ clip: { x: 310, y: 420, width: 180, height: 120 } }, 180, 120), want(SX - 310, SY - 420))
        assert.deepEqual(await run({ fullPage: false, clip: { x: -5, y: -7, width: 190, height: 140 } }, 185, 133), want(0, 0))
        assert.deepEqual(await run({ fullPage: false, clip: { width: 190, height: 140 } }, 190, 140), want(0, 0))
    })

    it('[SF14] clampTo 為 viewport: 整頁與視窗皆夾在視窗內(距視窗緣 3 像素); 給 clip 者另夾在圖內', async function() {
        let near = { x: 150, y: 100, width: 80, height: 80 } //右、下超出視窗
        let shot = async (shotOpts, w, h, target) => {
            let buf = await captureStableWithBox(mkPage(), target, { preWaitMs: 0, waitStyles: false, coverCheck: 'off', clampTo: 'viewport', shotOpts, capture: async () => white(w, h) })
            return rangeOf(buf, [255, 34, 102])
        }
        let far = { x: -10, y: -10, width: 60, height: 60 } //左、上超出視窗
        assert.deepEqual(await shot({ fullPage: true }, 700, 800, near), [SX + 144, SY + 94, SX + VW - 3, SY + VH - 3])
        assert.deepEqual(await shot({ fullPage: true }, 700, 800, far), [SX + 3, SY + 3, SX + 56, SY + 56])
        assert.deepEqual(await shot({ fullPage: false }, VW, VH, near), [144, 94, VW - 3, VH - 3])
        assert.deepEqual(await shot({ fullPage: false }, VW, VH, far), [3, 3, 56, 56])
        //視窗右下角在 clip 內: 夾在視窗緣; clip 右下角在視窗內: 夾在圖緣
        assert.deepEqual(await shot({ clip: { x: 400, y: 450, width: 200, height: 200 } }, 200, 200, near), [44, 44, 97, 97])
        assert.deepEqual(await shot({ clip: { x: 350, y: 430, width: 145, height: 115 } }, 145, 115, near), [94, 64, 142, 112])
        //視窗左上角在 clip 內; clip 左上角在視窗內
        assert.deepEqual(await shot({ clip: { x: 290, y: 380, width: 200, height: 200 } }, 200, 200, far), [13, 23, 66, 76])
        assert.deepEqual(await shot({ clip: { x: 305, y: 408, width: 100, height: 100 } }, 100, 100, far), [3, 3, 51, 48])
    })

    it('[SF15] captureStable: <img> 動畫區之遮罩依同一換算——視窗座標加捲動量(整頁)後再減去 clip 左上角', async function() {
        let run = async (shotOpts) => {
            let args = []
            let page = {
                mouse: { move: async () => {} },
                waitForTimeout: async () => {},
                evaluate: async (fn, arg) => {
                    if (arg && typeof arg === 'object' && 'basis' in arg) {
                        args.push(arg)
                    }
                    return []
                },
                screenshot: async () => white(10, 10),
            }
            await captureStable(page, { shotOpts, waitStyles: false, initialWaitMs: 0, intervalMs: 0 })
            return args[0]
        }
        assert.deepEqual(await run({}), { basis: 'page', ox: 0, oy: 0 })
        assert.deepEqual(await run({ fullPage: false }), { basis: 'viewport', ox: 0, oy: 0 })
        assert.deepEqual(await run({ fullPage: false, clip: { x: 3, y: 4, width: 5, height: 5 } }), { basis: 'viewport', ox: 3, oy: 4 })
        assert.deepEqual(await run({ clip: { x: -3, y: 4, width: 5, height: 5 } }), { basis: 'page', ox: 0, oy: 4 })
    })

})
