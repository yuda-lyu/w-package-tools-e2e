import assert from 'assert'
import { PNG } from 'pngjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//captureStableWithBox 紅框聯集排除尺寸為 0 之目標(使用端之回饋; 頁面替身, 不啟動瀏覽器)
//spec 句: 紅框框「有內容之元素」(技能 §7.3-2); display:none 等寬或高為 0 之目標不可把聯集框拉向原點(量得 {0,0,0,0})
//  ['#a','#h'](#h 為 display:none)之框須與只給 '#a' 者相同; 目標皆為 0 者依 allowNoBox 語意: 預設拋錯, allowNoBox:true 回無框圖(不在零尺寸處畫小框)
//其餘同型聯集函數之盤點: itemsUnionBox 與 gridContentBox 本就濾掉零尺寸/隱藏者(見各自之測試), 只有本函數之聯集直接取全部 rects


let W = 200
let H = 200
let blank = () => PNG.sync.write(new PNG({ width: W, height: H }))

//頁面替身: 選擇器依 rectOf 回傳矩形(未列者為 null=找不到); 其餘形狀同 unit-inputChecks 之 mkBoxPage
function mkPage(rectOf = {}) {
    let loc = {
        first() {
            return loc
        },
        count: async () => 0,
        evaluate: async () => false,
        scrollIntoViewIfNeeded: async () => {},
    }
    return {
        locator: () => loc,
        waitForTimeout: async () => {},
        screenshot: async () => blank(),
        mouse: { move: async () => {} },
        evaluate: async (fn, arg) => {
            if (Array.isArray(arg)) {
                return []
            }
            if (arg === undefined) {
                return { vw: W, vh: H, sx: 0, sy: 0 }
            }
            return Object.prototype.hasOwnProperty.call(rectOf, arg) ? rectOf[arg] : null
        },
    }
}

let mkOpt = (extra) => ({
    coverCheck: 'off',
    capture: async () => blank(),
    waitStylesFn: async () => ({ pending: [], failed: [] }),
    waitScrollIdleFn: async () => ({ idle: true, scrolls: 0 }),
    ...extra,
})

//紅框(#f26 = 255,34,102)之外接框(含端點); 無紅框回 null
function redBox(buf) {
    let png = PNG.sync.read(buf)
    let b = null
    for (let y = 0; y < png.height; y++) {
        for (let x = 0; x < png.width; x++) {
            let i = (png.width * y + x) << 2
            if (png.data[i + 3] > 200 && png.data[i] > 200 && png.data[i + 1] < 80 && png.data[i + 2] > 60 && png.data[i + 2] < 140) {
                if (!b) {
                    b = { x1: x, y1: y, x2: x, y2: y }
                }
                b.x1 = Math.min(b.x1, x)
                b.y1 = Math.min(b.y1, y)
                b.x2 = Math.max(b.x2, x)
                b.y2 = Math.max(b.y2, y)
            }
        }
    }
    return b
}

let A = { x: 100, y: 100, width: 50, height: 30 } //有效目標; 框 = 外擴 6px → x 94..155, y 94..135(含端點)
let A_BOX = { x1: 94, y1: 94, x2: 155, y2: 135 }
let ZERO = { x: 0, y: 0, width: 0, height: 0 } //display:none 之 getBoundingClientRect


describe('captureStableWithBox 紅框聯集排除尺寸為 0 之目標', function() {

    let withA = async (target, extra, rectOf) => captureStableWithBox(mkPage({ '#a': A, '#h': ZERO, '#w0': { x: 5, y: 5, width: 0, height: 30 }, '#h0': { x: 5, y: 5, width: 30, height: 0 }, ...rectOf }), target, mkOpt(extra))

    it('[BZ01] 選擇器目標: 只給 #a 之框(前提: 外接框為 #a 外擴 6px)', async function() {
        let box = redBox(await withA('#a'))
        assert.deepStrictEqual(box, A_BOX)
    })

    it('[BZ02] 選擇器目標 [#a, #h](#h 之矩形為 0,0,0,0): 框只含 #a(修前聯集被拉向原點)', async function() {
        assert.deepStrictEqual(redBox(await withA(['#a', '#h'])), A_BOX)
        assert.deepStrictEqual(redBox(await withA(['#h', '#a'])), A_BOX, '零尺寸目標在前亦同')
        assert.ok((await withA(['#a', '#h'])).equals(await withA('#a')), '輸出與只給 #a 逐位元相同')
    })

    it('[BZ03] 寬或高有一者為 0(非原點、非 display:none 之細線元素)亦排除; 多個零尺寸並列', async function() {
        assert.deepStrictEqual(redBox(await withA(['#a', '#w0'])), A_BOX, '寬 0')
        assert.deepStrictEqual(redBox(await withA(['#a', '#h0'])), A_BOX, '高 0')
        assert.deepStrictEqual(redBox(await withA(['#w0', '#a', '#h', '#h0'])), A_BOX, '混合並列')
    })

    it('[BZ04] 矩形目標與量測型目標(單一矩形、矩形陣列)中之零尺寸矩形同樣排除', async function() {
        assert.deepStrictEqual(redBox(await withA([A, { x: 5, y: 5, width: 0, height: 30 }])), A_BOX, '矩形目標')
        assert.deepStrictEqual(redBox(await withA([A, { measure: async () => ZERO }])), A_BOX, '量測型回傳單一零矩形')
        assert.deepStrictEqual(redBox(await withA({ measure: async () => [ZERO, A, { x: 9, y: 9, width: 0, height: 0 }] })), A_BOX, '量測型回傳矩形陣列(含零尺寸)')
    })

    it('[BZ05] Locator 目標: boundingBox 為零尺寸者排除(null 為找不到, 本就不列入)', async function() {
        let loc = (bb) => ({ first: () => ({ boundingBox: async () => bb }), boundingBox: async () => bb })
        assert.deepStrictEqual(redBox(await withA(['#a', loc({ x: 0, y: 0, width: 0, height: 0 })])), A_BOX, 'Locator 零尺寸')
        assert.deepStrictEqual(redBox(await withA(['#a', loc(null)])), A_BOX, 'Locator null')
    })

    it('[BZ06] 有效目標之聯集不變: 兩個有效目標取聯集(含不相鄰), 不受零尺寸目標在或不在影響', async function() {
        let B = { x: 20, y: 50, width: 30, height: 20 }
        let u = redBox(await withA(['#a', '#b'], {}, { '#b': B }))
        assert.deepStrictEqual(u, { x1: 14, y1: 44, x2: 155, y2: 135 }, '聯集左上取 #b、右下取 #a')
        assert.deepStrictEqual(redBox(await withA(['#a', '#b', '#h'], {}, { '#b': B })), u, '加零尺寸目標不變')
    })

    it('[BZ07] 目標皆為零尺寸: 預設拋「紅框目標皆找不到或尺寸為 0」; allowNoBox:true 回無框圖(不在零尺寸處畫小框)', async function() {
        let Z = { '#z1': { x: 50, y: 50, width: 0, height: 0 }, '#z2': { x: 120, y: 80, width: 0, height: 20 } }
        await assert.rejects(withA(['#z1', '#z2'], {}, Z), /紅框目標皆找不到或尺寸為 0/)
        let buf = await withA(['#z1', '#z2'], { allowNoBox: true }, Z)
        assert.strictEqual(redBox(buf), null, 'allowNoBox:true: 不畫框')
        assert.ok(buf.equals(blank()), '回傳為未畫框之原截圖')
        //有效目標與零尺寸目標並存且 allowNoBox:true: 框只含有效者
        assert.deepStrictEqual(redBox(await withA(['#a', '#z1'], { allowNoBox: true }, Z)), A_BOX)
        //無有效目標時不呼叫合成: guardSmall:false 時合成不會替空聯集擋下(以無限大座標畫出怪異之圖), 故此案能區分「不呼叫」與「呼叫而被 guardSmall 擋下」
        let unguarded = await withA(['#z1', '#z2'], { allowNoBox: true, guardSmall: false }, Z)
        assert.ok(unguarded.equals(blank()), '無有效目標: 未呼叫合成, 回傳為未畫框之原截圖(guardSmall:false 亦然)')
    })

    it('[BZ08] 遮罩照常套用(不受聯集改動影響): 零尺寸目標 + allowNoBox:true 時遮罩區仍被遮黑', async function() {
        let page = mkPage({ '#z': { x: 50, y: 50, width: 0, height: 0 } })
        let evaluate = page.evaluate
        page.evaluate = async (fn, arg) => (Array.isArray(arg) ? [{ x: 10, y: 10, w: 20, h: 20 }] : evaluate(fn, arg))
        let buf = await captureStableWithBox(page, '#z', mkOpt({ allowNoBox: true, mask: ['.m'] }))
        let png = PNG.sync.read(buf)
        let i = (png.width * 15 + 15) << 2
        assert.deepStrictEqual([png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]], [0, 0, 0, 255], '遮罩區為黑')
        assert.strictEqual(redBox(buf), null)
    })

    it('[BZ09] 寬或高恰為 1 之細線目標為有效目標(只排除 0): 併入聯集', async function() {
        let T = { '#t1': { x: 60, y: 60, width: 1, height: 30 }, '#t2': { x: 60, y: 120, width: 30, height: 1 } }
        //#t1(寬 1): 聯集左上取 #t1; 外接框 = x 54..155, y 54..135
        assert.deepStrictEqual(redBox(await withA(['#a', '#t1'], {}, T)), { x1: 54, y1: 54, x2: 155, y2: 135 }, '寬 1 之目標併入')
        //#t2(高 1): 聯集左取 #t2、上取 #a; 外接框 = x 54..155, y 94..135
        assert.deepStrictEqual(redBox(await withA(['#a', '#t2'], {}, T)), { x1: 54, y1: 94, x2: 155, y2: 135 }, '高 1 之目標併入')
        //單獨一個細線目標亦成框(不被當成零尺寸而拋「皆找不到或尺寸為 0」)
        assert.ok(redBox(await withA('#t1', {}, T)) !== null, '寬 1 之單一目標有框')
        assert.ok(redBox(await withA('#t2', {}, T)) !== null, '高 1 之單一目標有框')
    })

})
