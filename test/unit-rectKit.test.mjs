import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { PNG } from 'pngjs'
import { isRect, toRect } from '../src/rectKit.mjs'
import inkRect from '../src/inkRect.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import { stripComments } from './tools/srcScan.mjs'


//數值矩形之判定與轉換(src/rectKit.mjs)集中為單一實作, 三個呼叫點(canvasInkRects、inkRect、captureStableWithBox)共用(TE8; 原各有一份 isRect 與 toRect)
//spec 句(sgud/rule/rulebook_input.md R-IC-06): 矩形四值為有限數字或十進位數字字串, 轉為數字後使用; NaN、Infinity、十六進位字串、布林無效
//  RK01～RK03 釘死 rectKit 本身; RK04 以同一組輸入驗三個呼叫點之接受與拒絕皆與 rectKit 一致(接線案, 任一處改回自備判定且有出入即紅);
//  RK05 以靜態盤點驗三個呼叫點不再自備判定; 全程以頁面替身進行, 不啟動瀏覽器, 不寫檔


let W = 200
let H = 200
let blank = () => PNG.sync.write(new PNG({ width: W, height: H }))

//合法之矩形值(數字、十進位數字字串、含前後空白、小數、科學記號)與不合法者(NaN、Infinity、十六進位、布林、空字串、純空白、非數字字串、陣列、物件、null、undefined)
let VALID = [10, 0, 1.5, -5, '10', ' 10 ', '1e2', '-5', '.5', '5.', '+5']
let INVALID = [NaN, Infinity, -Infinity, '0x10', '0b11', true, false, null, undefined, '', ' ', 'abc', [], [5], {}]
let KEYS = ['x', 'y', 'width', 'height']
let R0 = { x: 20, y: 20, width: 60, height: 40 }


describe('rectKit 與三個呼叫點之矩形判定', function() {

    it('[RK01] isRect: 四值皆為有限數字或十進位數字字串才是矩形; 任一值為 NaN、Infinity、十六進位字串、布林、空字串、null、undefined 等即不是(逐鍵逐值)', function() {
        for (let k of KEYS) {
            for (let v of VALID) {
                assert.strictEqual(isRect({ ...R0, [k]: v }), true, `${k}=${JSON.stringify(v)}`)
            }
            for (let v of INVALID) {
                assert.strictEqual(isRect({ ...R0, [k]: v }), false, `${k}=${String(v)}`)
            }
            let miss = { ...R0 }
            delete miss[k]
            assert.strictEqual(isRect(miss), false, `缺 ${k}`)
        }
        assert.strictEqual(isRect(R0), true)
        assert.strictEqual(isRect({ x: '1', y: ' 2 ', width: '3', height: '4' }), true)
    })

    it('[RK02] isRect: 非物件(null、undefined、數字、字串、布林、函數)不是矩形且不拋錯', function() {
        for (let v of [null, undefined, 0, 5, 'abc', '', true, false, () => {}]) {
            assert.strictEqual(isRect(v), false, String(v))
        }
    })

    it('[RK03] toRect: 回傳四值皆為數字之新物件(數字字串轉為數字), 不改動輸入, 不帶入四鍵以外之屬性', function() {
        let src = { x: '1', y: ' 2 ', width: 3, height: '4.5', label: 'drop' }
        let r = toRect(src)
        assert.deepStrictEqual(r, { x: 1, y: 2, width: 3, height: 4.5 })
        assert.ok(r !== src)
        assert.deepStrictEqual(src, { x: '1', y: ' 2 ', width: 3, height: '4.5', label: 'drop' }, '輸入不被改動')
        assert.deepStrictEqual(Object.keys(r), ['x', 'y', 'width', 'height'])
    })

    describe('三個呼叫點與 rectKit 同一判定(接線)', function() {

        //canvasInkRects: 頁面替身記錄傳入頁面之 rects
        let canvasOutcome = async (rect) => {
            let seen = []
            let page = {
                evaluate: async (fn, arg) => {
                    seen.push(arg.rects); return arg.rects.map(() => null)
                }
            }
            try {
                await canvasInkRects(page, [rect])
                return { ok: true, rect: seen[0][0] }
            }
            catch (err) {
                return { ok: false, msg: err.message }
            }
        }

        //captureStableWithBox: 矩形目標(直接給、或由量測型目標回傳)為矩形時不得被當成選擇器查詢, 且畫出紅框; 否則視為找不到而拋錯
        let boxOutcome = async (target) => {
            let selectorEvals = 0
            let loc = {
                first() {
                    return loc
                },
                count: async () => 0,
                evaluate: async () => false,
                scrollIntoViewIfNeeded: async () => {},
            }
            let page = {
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
                    selectorEvals++
                    return null
                },
            }
            let opt = { coverCheck: 'off', capture: async () => blank(), waitStylesFn: async () => ({ pending: [], failed: [] }), waitScrollIdleFn: async () => ({ idle: true, scrolls: 0 }) }
            try {
                let buf = await captureStableWithBox(page, target, opt)
                return { ok: true, drawn: !buf.equals(blank()), selectorEvals }
            }
            catch (err) {
                return { ok: false, msg: err.message, selectorEvals }
            }
        }

        it('[RK04] 同一組輸入(逐鍵逐值)下, inkRect(rect 與 neighbors)、canvasInkRects(rects)、captureStableWithBox(矩形目標與量測型回傳)之接受與拒絕皆與 rectKit.isRect 一致, 接受者以 toRect 轉為數字後使用', async function() {
            let nb = { x: 32, y: 10, width: 10, height: 20 } //緊鄰 R 右側之鄰項, 使有效之鄰項改變 inkRect 之結果
            let R = { x: 10, y: 10, width: 20, height: 20 }
            let plain = inkRect(R)
            assert.notDeepStrictEqual(inkRect(R, { neighbors: [nb] }), plain, '前提: 有效鄰項使結果不同於無鄰項')
            for (let k of KEYS) {
                for (let v of [...VALID, ...INVALID]) {
                    let want = isRect({ ...R0, [k]: v })
                    let tag = `${k}=${typeof v === 'string' ? JSON.stringify(v) : String(v)}`

                    //inkRect: rect 不合拋原訊息; 合格者結果與以 toRect 轉換後者相同
                    let rr = { ...R, [k]: v }
                    if (want) {
                        assert.deepStrictEqual(inkRect(rr), inkRect(toRect(rr)), `inkRect rect ${tag}`)
                    }
                    else {
                        assert.throws(() => inkRect(rr), { message: 'inkRect: invalid rect: must be a rectangle with numeric x, y, width and height' }, `inkRect rect ${tag}`)
                    }

                    //inkRect neighbors: 不合格之鄰項略過(結果同無鄰項); 合格者轉換後與數字同結果
                    let nn = { ...nb, [k]: v }
                    let withNb = inkRect(R, { neighbors: [nn] })
                    if (isRect(nn)) {
                        assert.deepStrictEqual(withNb, inkRect(R, { neighbors: [toRect(nn)] }), `inkRect neighbor ${tag}`)
                    }
                    else {
                        assert.deepStrictEqual(withNb, plain, `inkRect neighbor ${tag} 應略過`)
                    }

                    //canvasInkRects
                    let co = await canvasOutcome({ ...R0, [k]: v })
                    assert.strictEqual(co.ok, want, `canvasInkRects ${tag}`)
                    if (want) {
                        assert.deepStrictEqual(co.rect, toRect({ ...R0, [k]: v }), `canvasInkRects ${tag} 轉為數字`)
                    }
                    else {
                        assert.strictEqual(co.msg, 'canvasInkRects: invalid rects: must be an array of rectangles with numeric x, y, width and height', `canvasInkRects ${tag}`)
                    }

                    //captureStableWithBox: 直接給矩形; 量測型目標回傳矩形(不合格者略過); 合格而寬或高不大於 0 者(如 width:0、-5)為零尺寸, 同樣拋「皆找不到或尺寸為 0」
                    let direct = await boxOutcome({ ...R0, [k]: v })
                    let viaMeasure = await boxOutcome({ measure: async () => ({ ...R0, [k]: v }) })
                    let rt = want ? toRect({ ...R0, [k]: v }) : null
                    let sized = want && rt.width > 0 && rt.height > 0
                    for (let [name, o] of [['矩形目標', direct], ['量測型回傳', viaMeasure]]) {
                        assert.strictEqual(o.ok, sized, `captureStableWithBox ${name} ${tag}`)
                        if (sized) {
                            assert.ok(o.drawn, `captureStableWithBox ${name} ${tag} 應畫出紅框`)
                        }
                        else {
                            assert.match(o.msg, /紅框目標皆找不到/, `captureStableWithBox ${name} ${tag}`)
                        }
                    }
                    assert.strictEqual(direct.selectorEvals === 0, want, `captureStableWithBox 矩形目標 ${tag}: 合格者不得被當成選擇器查詢, 不合格者才落到選擇器查詢`)
                }
            }
        })

        it('[RK05] 三個呼叫點不自備矩形判定: 皆自 ./rectKit.mjs 匯入, 無自定之 toRect 與 isNumRect, 四鍵清單 [x, y, width, height] 只出現在 rectKit', function() {
            let code = (f) => stripComments(fs.readFileSync(path.join('src', f), 'utf8'))
            let LIST = /\[\s*'x'\s*,\s*'y'\s*,\s*'width'\s*,\s*'height'\s*\]/
            for (let f of ['canvasInkRects.mjs', 'inkRect.mjs', 'captureStableWithBox.mjs']) {
                let c = code(f)
                assert.ok(/from '\.\/rectKit\.mjs'/.test(c), `${f} 應自 rectKit 匯入`)
                assert.ok(!/\b(?:let|const|var|function)\s+(?:toRect|isNumRect)\b/.test(c), `${f} 不得自定 toRect 或 isNumRect`)
                assert.ok(!LIST.test(c), `${f} 不得另列矩形四鍵清單`)
                if (f === 'captureStableWithBox.mjs') {
                    //本函數之 isRect 僅於 rectKit 判定之外另排除 Locator 與量測型目標(其刻意收 Playwright 物件類別實例), 判定本體仍為 rectKit 之 isRect
                    assert.ok(/let isRect = [^\n]*isNumRect\(/.test(c), `${f} 之 isRect 應以 rectKit 之 isRect(匯入別名 isNumRect) 為判定本體`)
                }
                else {
                    assert.ok(!/\b(?:let|const|var|function)\s+isRect\b/.test(c), `${f} 不得自定 isRect`)
                }
            }
            assert.ok(LIST.test(code('rectKit.mjs')), 'rectKit 為四鍵清單之唯一處')
        })

    })

})
