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

    //spec 句(JSDoc): 目標完全落在截圖(clampTo 為 viewport 者為視窗)範圍外者拋錯, 以未外擴之目標判定
    describe('目標完全在有效範圍外而外擴後落入', function() {

        let M_OUT = 'captureStableWithBox: 紅框未畫出——目標完全在截圖(或視窗)範圍外, 只有外擴之部分落入; 標準圖每張皆須有框(技能 §7.1), 目標須先捲入可視範圍(技能 §7.3-5), 確屬設計者請傳 allowNoBox:true'
        let S = 20
        //各截圖方式: [shotOpts, 圖寬, 圖高, clampTo, 有效範圍之視窗座標 {l,t,r,b}, 視窗座標換截圖座標之位移]
        let ways = [
            ['視窗', { fullPage: false }, VW, VH, 'buffer', { l: 0, t: 0, r: VW, b: VH }, [0, 0]],
            ['視窗 viewport', { fullPage: false }, VW, VH, 'viewport', { l: 0, t: 0, r: VW, b: VH }, [0, 0]],
            ['整頁', undefined, 700, 800, 'buffer', { l: -SX, t: -SY, r: 700 - SX, b: 800 - SY }, [SX, SY]],
            ['整頁 viewport', undefined, 700, 800, 'viewport', { l: 0, t: 0, r: VW, b: VH }, [SX, SY]],
            ['clip', { fullPage: false, clip: { x: 40, y: 30, width: 100, height: 90 } }, 100, 90, 'buffer', { l: 40, t: 30, r: 140, b: 120 }, [-40, -30]],
            ['clip viewport', { fullPage: false, clip: { x: 40, y: 30, width: 100, height: 90 } }, 100, 90, 'viewport', { l: 40, t: 30, r: 140, b: 120 }, [-40, -30]],
        ]
        //目標於四個方向上, 其近側緣進入範圍 n 像素(n 為 0 即恰相接、負為在外)
        let targets = (o, n) => {
            let mx = (o.l + o.r) / 2 - S / 2
            let my = (o.t + o.b) / 2 - S / 2
            return {
                '左': { x: o.l - S + n, y: my, width: S, height: S },
                '右': { x: o.r - n, y: my, width: S, height: S },
                '上': { x: mx, y: o.t - S + n, width: S, height: S },
                '下': { x: mx, y: o.b - n, width: S, height: S },
            }
        }
        let shoot = (way, target, extra = {}) => captureStableWithBox(mkPage(), target, {
            preWaitMs: 0,
            waitStyles: false,
            coverCheck: 'off',
            clampTo: way[4],
            boxOpts: { pad: 20 },
            ...(way[1] === undefined ? {} : { shotOpts: way[1] }),
            capture: async () => white(way[2], way[3]),
            ...extra,
        })

        it('[SF16] 四個方向、各截圖方式與 clampTo: 恰相接或相距 1 像素者拋錯(guardSmall 為 false 亦然); allowNoBox 為 true 者回傳原圖而無框', async function() {
            for (let way of ways) {
                for (let n of [0, -1]) {
                    for (let [side, t] of Object.entries(targets(way[5], n))) {
                        let name = `${way[0]} ${side} ${n}`
                        await assert.rejects(shoot(way, t), { message: M_OUT }, name)
                        await assert.rejects(shoot(way, t, { guardSmall: false }), { message: M_OUT }, `${name} guardSmall`)
                        assert.equal(await rangeOf(await shoot(way, t, { allowNoBox: true }), [255, 34, 102]), null, name)
                    }
                }
            }
        })

        it('[SF17] 只要有一部分在範圍內(1 像素或不足 1 像素)即照畫, 框為外擴後夾在範圍內(距緣 3 像素)之矩形', async function() {
            for (let way of ways) {
                let o = way[5]
                let [dx, dy] = way[6]
                for (let n of [1, 0.4]) {
                    for (let [side, t] of Object.entries(targets(o, n))) {
                        let q = [Math.max(o.l + 3, t.x - 20) + dx, Math.max(o.t + 3, t.y - 20) + dy, Math.min(o.r - 3, t.x + S + 20) + dx, Math.min(o.b - 3, t.y + S + 20) + dy]
                        let got = await rangeOf(await shoot(way, t), [255, 34, 102])
                        assert.ok(got !== null, `${way[0]} ${side} ${n}`)
                        //不足 1 像素者框緣落在像素之間, 純色之範圍至多內縮 1 像素
                        got.forEach((v, i) => assert.ok(Math.abs(v - q[i]) <= (n === 1 ? 0 : 1), `${way[0]} ${side} ${n}: ${got} 對 ${q}`))
                    }
                }
            }
        })

        it('[SF18] 多個目標以聯集判定: 其一在範圍內即照畫; 外擴後仍不落入範圍者, 訊息之原因同框過小', async function() {
            let way = ways[4]
            let out = targets(way[5], -1)['右']
            assert.deepEqual(await rangeOf(await shoot(way, [out, { x: 100, y: 65, width: S, height: S }]), [255, 34, 102]), [40, 15, 97, 75])
            await assert.rejects(shoot(way, { x: 400, y: 65, width: S, height: S }), /^Error: captureStableWithBox: 紅框未畫出——框過小\(夾邊後 -243x60px, 不足 stroke 5px; 目標可能在畫面外或尺寸為 0\); /)
        })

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
