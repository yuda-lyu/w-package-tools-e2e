import assert from 'assert/strict'
import sharp from 'sharp'
import maskRegions from '../src/maskRegions.mjs'
import overlayRegions from '../src/overlayRegions.mjs'
import overlayImageAt from '../src/overlayImageAt.mjs'
import cropRegion from '../src/cropRegion.mjs'
import * as rectKit from '../src/rectKit.mjs'


//矩形與圖片取交集(規格 sgud/rule/rulebook_input.md R-IMG-1): maskRegions、overlayRegions、overlayImageAt、cropRegion 四者以像素驗
//  spec 句(JSDoc): 超出 buffer 之部分自動裁切, 左緣或上緣為負者只處理落在圖內之部分, 其餘部分位置不變
//  對照值由本檔逐像素算出(像素是否在矩形內), 不取自被測函數; 完全在圖內者與改前逐位元組相同見 unit-imageOps


let { clipRect, shotFrame } = rectKit


let W = 40
let H = 30
let RW = 20
let RH = 10

//各圖之像素值皆由座標決定, 取錯位置即現形
let colorOf = (x, y) => [x * 6, y * 8, 100]
let refOf = (x, y) => [255 - x * 6, 255 - y * 8, 200]
let pieceOf = (x, y) => [x * 12 + 3, y * 20 + 5, 50]
let BLACK = [0, 0, 0]


function mkPng(w, h, fn) {
    let data = Buffer.alloc(w * h * 3)
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            data.set(fn(x, y), (y * w + x) * 3)
        }
    }
    return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer()
}


//逐像素比對, 回傳不符之說明(相符為空字串); 不以 deepEqual 比整張圖
async function diffOf(buf, w, h, fn) {
    let { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    if (info.width !== w || info.height !== h) {
        return `尺寸 ${info.width}x${info.height}, 應為 ${w}x${h}`
    }
    let n = 0
    let first = ''
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let i = (y * w + x) * info.channels
            let got = [data[i], data[i + 1], data[i + 2]]
            let exp = fn(x, y)
            if (got.some((v, k) => v !== exp[k])) {
                n++
                first = first || `(${x},${y}) 為 ${got}, 應為 ${exp}`
            }
        }
    }
    return n === 0 ? '' : `${n} 個像素不符, 首個 ${first}`
}


let isIn = (r) => (x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h

//[名稱, 矩形]: 部分在左、上、右、下之外, 四角, 跨整張圖, 完全在內
let PARTIAL = [
    ['左緣在外', { x: -8, y: 10, w: RW, h: RH }],
    ['上緣在外', { x: 10, y: -4, w: RW, h: RH }],
    ['右緣在外', { x: 30, y: 10, w: RW, h: RH }],
    ['下緣在外', { x: 10, y: 25, w: RW, h: RH }],
    ['左上角在外', { x: -8, y: -4, w: RW, h: RH }],
    ['右下角在外', { x: 33, y: 24, w: RW, h: RH }],
    ['左緣只剩一像素', { x: -19, y: 3, w: RW, h: RH }],
    ['上緣只剩一像素', { x: 3, y: -9, w: RW, h: RH }],
    ['完全在圖內', { x: 5, y: 6, w: RW, h: RH }],
]
//恰貼邊與遠離者
let OUTSIDE = [
    ['左', { x: -RW, y: 5, w: RW, h: RH }],
    ['上', { x: 5, y: -RH, w: RW, h: RH }],
    ['右', { x: W, y: 5, w: RW, h: RH }],
    ['下', { x: 5, y: H, w: RW, h: RH }],
    ['遠在左上', { x: -500, y: -500, w: RW, h: RH }],
    ['遠在右下', { x: 900, y: 900, w: RW, h: RH }],
]
let SPAN = ['跨整張圖', { x: -5, y: -6, w: W + 20, h: H + 20 }]


describe('unit-imageRectClip', function() {

    let img = null
    let ref = null
    let piece = null
    before(async function() {
        img = await mkPng(W, H, colorOf)
        ref = await mkPng(W, H, refOf)
        piece = await mkPng(RW, RH, pieceOf)
    })


    describe('maskRegions', function() {

        it('[RC01] 部分在圖外與跨整張圖: 只填交集, 交集外之像素不變', async function() {
            for (let [name, r] of [...PARTIAL, SPAN]) {
                let out = await maskRegions(img, [r])
                assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) ? BLACK : colorOf(x, y))), '', name)
            }
        })

        it('[RC02] 完全在圖外(含恰貼邊): 回傳原 buffer; 與有效矩形並列時只略過該個', async function() {
            for (let [name, r] of OUTSIDE) {
                assert.ok((await maskRegions(img, [r])) === img, name)
            }
            let r = PARTIAL[0][1]
            let out = await maskRegions(img, [OUTSIDE[0][1], r])
            assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) ? BLACK : colorOf(x, y))), '')
        })

    })


    describe('overlayRegions', function() {

        it('[RC03] 部分在圖外與跨整張圖: 只覆蓋交集, 內容取自參考圖之同座標', async function() {
            for (let [name, r] of [...PARTIAL, SPAN]) {
                let out = await overlayRegions(img, [r], ref)
                assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) ? refOf(x, y) : colorOf(x, y))), '', name)
            }
        })

        it('[RC04] 完全在圖外: 回傳原 buffer; 參考圖較小者另夾在參考圖內', async function() {
            for (let [name, r] of OUTSIDE) {
                assert.ok((await overlayRegions(img, [r], ref)) === img, name)
            }
            let small = await mkPng(12, 9, refOf)
            let r = { x: -4, y: -3, w: RW, h: 20 }
            let out = await overlayRegions(img, [r], small)
            assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) && x < 12 && y < 9 ? refOf(x, y) : colorOf(x, y))), '')
        })

    })


    describe('overlayImageAt', function() {

        it('[RC05] 部分在圖外: 小圖被裁掉在外之部分, 其餘部分之位置不變(不平移)', async function() {
            for (let [name, r] of PARTIAL) {
                let out = await overlayImageAt(img, piece, r.x, r.y)
                assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) ? pieceOf(x - r.x, y - r.y) : colorOf(x, y))), '', name)
            }
        })

        it('[RC06] 小圖大於圖片而四邊皆在外: 整張為小圖之對應部分; 完全在圖外回傳原 buffer', async function() {
            let bigOf = (x, y) => [x * 4, y * 5, 77]
            let big = await mkPng(W + 20, H + 20, bigOf)
            let out = await overlayImageAt(img, big, -5, -6)
            assert.equal(await diffOf(out, W, H, (x, y) => bigOf(x + 5, y + 6)), '')
            for (let [name, r] of OUTSIDE) {
                assert.ok((await overlayImageAt(img, piece, r.x, r.y)) === img, name)
            }
        })

    })


    describe('cropRegion', function() {

        it('[RC07] 部分在圖外與跨整張圖: 回傳交集之內容與尺寸', async function() {
            for (let [name, r] of [...PARTIAL, SPAN]) {
                let l = Math.max(0, r.x)
                let t = Math.max(0, r.y)
                let w = Math.min(W, r.x + r.w) - l
                let h = Math.min(H, r.y + r.h) - t
                assert.equal(await diffOf(await cropRegion(img, r), w, h, (x, y) => colorOf(x + l, y + t)), '', name)
            }
        })

        it('[RC08] 沒有交集(完全在圖外、寬高不大於 0): 以固定訊息拒絕', async function() {
            for (let [name, r] of [...OUTSIDE, ['寬為 0', { x: 5, y: 5, w: 0, h: 5 }], ['高為負', { x: 5, y: 5, w: 5, h: -1 }]]) {
                await assert.rejects(cropRegion(img, r), { message: 'cropRegion: invalid rect: must overlap the image' }, name)
            }
        })

        it('[RC09] 裁下後以交集左上角貼回(本函數說明所寫之用法): 與原圖逐像素相同', async function() {
            for (let [name, r] of PARTIAL) {
                let blank = await mkPng(W, H, () => [9, 9, 9])
                let out = await overlayImageAt(blank, await cropRegion(img, r), Math.max(0, r.x), Math.max(0, r.y))
                assert.equal(await diffOf(out, W, H, (x, y) => (isIn(r)(x, y) ? colorOf(x, y) : [9, 9, 9])), '', name)
            }
        })

    })


    describe('rectKit 之 clipRect、shotFrame', function() {

        it('[RC10] clipRect: 四值先各自四捨五入再取交集, 並回報左緣與上緣被裁掉多少', function() {
            assert.deepEqual(clipRect({ x: -10, y: 5, w: 30, h: 20 }, 100, 100), { left: 0, top: 5, width: 20, height: 20, cutLeft: 10, cutTop: 0 })
            assert.deepEqual(clipRect({ x: 90, y: -3, w: 30, h: 20 }, 100, 100), { left: 90, top: 0, width: 10, height: 17, cutLeft: 0, cutTop: 3 })
            assert.deepEqual(clipRect({ x: 10.4, y: 20.6, w: 99.5, h: 30.2 }, 500, 500), { left: 10, top: 21, width: 100, height: 30, cutLeft: 0, cutTop: 0 })
            assert.deepEqual(clipRect({ x: -5, y: -5, w: 200, h: 200 }, 100, 80), { left: 0, top: 0, width: 100, height: 80, cutLeft: 5, cutTop: 5 })
            assert.ok(clipRect({ x: -30, y: 0, w: 30, h: 10 }, 100, 100).width <= 0)
        })

        it('[RC11] shotFrame: 未給 fullPage 為全頁; clip 左上角為負者以 0 計; 未給 clip 為 0', function() {
            assert.deepEqual(shotFrame(), { fullPage: true, x: 0, y: 0, clip: false })
            assert.deepEqual(shotFrame({}), { fullPage: true, x: 0, y: 0, clip: false })
            assert.deepEqual(shotFrame({ fullPage: false }), { fullPage: false, x: 0, y: 0, clip: false })
            assert.deepEqual(shotFrame({ fullPage: undefined }), { fullPage: false, x: 0, y: 0, clip: false })
            assert.deepEqual(shotFrame({ clip: { x: 10, y: 20, width: 5, height: 5 } }), { fullPage: true, x: 10, y: 20, clip: true })
            assert.deepEqual(shotFrame({ fullPage: false, clip: { x: -10, y: -1, width: 50, height: 50 } }), { fullPage: false, x: 0, y: 0, clip: true })
            assert.deepEqual(shotFrame({ clip: { width: 5, height: 5 } }), { fullPage: true, x: 0, y: 0, clip: true })
        })

        it('[RC12] hasArea: 寬與高皆大於 0 才是有交集; 0、負數、NaN(任一值)皆為沒有', function() {
            let { hasArea } = rectKit
            assert.equal(hasArea({ width: 1, height: 1 }), true)
            for (let [width, height] of [[0, 1], [1, 0], [-1, 1], [1, -1], [NaN, 1], [1, NaN], [NaN, NaN]]) {
                assert.equal(hasArea({ width, height }), false, `${width}, ${height}`)
            }
            for (let k of ['x', 'y', 'w', 'h']) {
                assert.equal(hasArea(clipRect({ x: 1, y: 1, w: 5, h: 5, [k]: NaN }, W, H)), false, k)
            }
        })

    })

    //spec 句(JSDoc): 與圖片無交集者 maskRegions、overlayRegions、overlayImageAt 略過(回原圖), cropRegion 拋錯; 座標不是有限數字者視同無交集
    it('[RC13] 座標或寬高為 NaN 者視同與圖片無交集: 三個覆蓋函數回傳原 Buffer, cropRegion 以既有訊息拒絕, 皆不把 NaN 交給影像函式庫', async function() {
        let buf = await mkPng(W, H, colorOf)
        let ref = await mkPng(W, H, refOf)
        let piece = await mkPng(5, 5, pieceOf)
        for (let k of ['x', 'y', 'w', 'h']) {
            let bad = { x: 2, y: 3, w: 5, h: 5, [k]: NaN }
            assert.ok(await maskRegions(buf, [bad]) === buf, `maskRegions ${k}`)
            assert.ok(await overlayRegions(buf, [bad], ref) === buf, `overlayRegions ${k}`)
            await assert.rejects(cropRegion(buf, bad), { message: 'cropRegion: invalid rect: must overlap the image' }, `cropRegion ${k}`)
        }
        assert.ok(await overlayImageAt(buf, piece, NaN, 0) === buf, 'overlayImageAt x')
        assert.ok(await overlayImageAt(buf, piece, 0, NaN) === buf, 'overlayImageAt y')
        //同批之有效者照常處理
        let good = { x: 2, y: 3, w: 5, h: 5 }
        let inGood = (x, y) => x >= 2 && x < 7 && y >= 3 && y < 8
        assert.equal(await diffOf(await maskRegions(buf, [{ ...good, x: NaN }, good]), W, H, (x, y) => (inGood(x, y) ? BLACK : colorOf(x, y))), '')
        assert.equal(await diffOf(await overlayRegions(buf, [{ ...good, x: NaN }, good], ref), W, H, (x, y) => (inGood(x, y) ? refOf(x, y) : colorOf(x, y))), '')
    })

})
