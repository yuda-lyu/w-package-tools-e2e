import assert from 'assert/strict'
import { PNG } from 'pngjs'
import typeIntoInput from '../src/typeIntoInput.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'


//取得 ElementHandle 之函數用畢即釋放(帳本 sgud/rule/rulebook_ready.md R-EH-1): typeIntoInput、captureStableWithBox(選擇器目標之被蓋住檢查)、canvasInkRects
//  規則: 成功、失敗皆釋放一次, 且於用畢之後; 釋放本身拋錯不影響原本之結果或錯誤
//  全程以頁面替身進行, 不啟動瀏覽器


//句柄替身: 記下 dispose 之次數; bad 為 true 者 dispose 拒絕(如頁面已關閉)
//  與真實者同為跨行程之往返: 於下一輪事件迴圈才完成並記下, 沒有等它完成者於函數返回時尚無紀錄
let mkHandle = (rec, bad, ext = {}) => ({
    ...ext,
    dispose: async () => {
        await new Promise((resolve) => setImmediate(resolve))
        rec.push('dispose')
        if (bad) {
            throw new Error('dispose failed')
        }
    },
})


//於假之全域物件下執行頁面函數
let withGlobals = (g, fn) => {
    let prev = Object.fromEntries(Object.keys(g).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
    for (let k of Object.keys(g)) {
        Object.defineProperty(globalThis, k, { value: g[k], configurable: true, writable: true })
    }
    try {
        return fn()
    }
    finally {
        for (let k of Object.keys(g)) {
            if (prev[k]) {
                Object.defineProperty(globalThis, k, prev[k])
            }
            else {
                delete globalThis[k]
            }
        }
    }
}


describe('unit-elementHandleDispose', function() {

    describe('typeIntoInput', function() {

        //focusFail: 前幾次之焦點檢查逾時; miss: 前幾次注入漏字
        let mk = ({ focusFail = false, miss = 0, bad = false } = {}) => {
            let rec = []
            let handles = []
            let waits = []
            let value = ''
            let nInsert = 0
            let locator = {
                waitFor: async () => {},
                click: async () => {},
                elementHandle: async () => {
                    rec.push('handle')
                    handles.push(mkHandle(rec, bad))
                    return handles[handles.length - 1]
                },
                inputValue: async () => value,
            }
            let page = {
                waitForTimeout: async () => {},
                waitForFunction: async (...args) => {
                    rec.push('focus')
                    waits.push(args)
                    if (focusFail) {
                        throw new Error('focus timeout')
                    }
                },
                keyboard: {
                    press: async () => {},
                    insertText: async (s) => {
                        nInsert++
                        value = nInsert <= miss ? s.slice(1) : s
                    },
                },
            }
            return { rec, handles, waits, run: () => typeIntoInput(page, locator, 'abc') }
        }

        it('[EH01] 每次嘗試取得之句柄於焦點檢查後釋放一次; 釋放拋錯者照常完成', async function() {
            let warn = console.warn
            console.warn = () => {}
            try {
                for (let bad of [false, true]) {
                    let one = mk({ bad })
                    await one.run()
                    assert.deepEqual(one.rec, ['handle', 'focus', 'dispose'], `bad=${bad}`)
                    let two = mk({ miss: 1, bad })
                    await two.run()
                    assert.deepEqual(two.rec, ['handle', 'focus', 'dispose', 'handle', 'focus', 'dispose'], `bad=${bad}`)
                }
            }
            finally {
                console.warn = warn
            }
        })

        it('[EH02] 焦點檢查失敗者亦釋放, 原錯誤照拋(釋放拋錯者亦同)', async function() {
            for (let bad of [false, true]) {
                let m = mk({ focusFail: true, bad })
                await assert.rejects(m.run(), { message: 'focus timeout' })
                assert.deepEqual(m.rec, ['handle', 'focus', 'dispose'], `bad=${bad}`)
            }
        })

        it('[EH06] 焦點檢查以該句柄為引數、期限 3000 毫秒: 該元素為作用中元素才成立', async function() {
            let m = mk()
            await m.run()
            assert.equal(m.waits.length, 1)
            let [fn, handle, opt] = m.waits[0]
            assert.ok(handle === m.handles[0], '交出者即取得之句柄')
            assert.deepEqual(opt, { timeout: 3000 })
            let [a, b] = [{}, {}]
            assert.equal(withGlobals({ document: { activeElement: a } }, () => fn(a)), true)
            assert.equal(withGlobals({ document: { activeElement: a } }, () => fn(b)), false)
        })

    })

    describe('captureStableWithBox 之被蓋住檢查(選擇器目標)', function() {

        let W = 200
        let H = 200
        let blank = () => PNG.sync.write(new PNG({ width: W, height: H }))

        //evalFail: 頁面內之檢查拒絕; hit: 檢查之回傳(null 為未被蓋住); maskTo: 給者以假之頁面實際執行檢查函數, 縱座標小於此值處之最上層元素為遮罩
        let mk = ({ evalFail = false, hit = null, bad = false, none = false, maskTo = null } = {}) => {
            let rec = []
            let loc = {
                first: () => loc,
                count: async () => 1,
                isVisible: async () => true,
                evaluate: async () => false,
                scrollIntoViewIfNeeded: async () => {},
            }
            let page = {
                locator: () => loc,
                $: async (s) => {
                    rec.push(`$${s}`)
                    if (none) {
                        return null
                    }
                    return mkHandle(rec, bad, {
                        evaluate: async (fn, arg) => {
                            rec.push('evaluate')
                            if (evalFail) {
                                throw new Error('evaluate failed')
                            }
                            if (maskTo === null) {
                                return hit
                            }
                            let el = {
                                parentElement: null,
                                getBoundingClientRect: () => ({ left: 50, top: 40, right: 120, bottom: 90, width: 70, height: 50 }),
                                contains: (e) => e === el,
                            }
                            let mask = { tagName: 'DIV', className: 'mask', innerText: '', contains: () => false, closest: () => null }
                            return withGlobals({
                                window: { innerWidth: W, innerHeight: H },
                                document: { elementFromPoint: (x, y) => (y < maskTo ? mask : el) },
                            }, () => fn(el, arg))
                        },
                    })
                },
                waitForTimeout: async () => {},
                mouse: { move: async () => {} },
                evaluate: async (fn, arg) => {
                    if (Array.isArray(arg)) {
                        return []
                    }
                    if (arg === undefined) {
                        return { vw: W, vh: H, sx: 0, sy: 0 }
                    }
                    return { x: 50, y: 40, width: 70, height: 50 }
                },
            }
            let opt = {
                coverCheck: 'throw',
                preWaitMs: 0,
                capture: async () => blank(),
                waitStylesFn: async () => ({ pending: [], failed: [] }),
                waitScrollIdleFn: async () => ({ idle: true, scrolls: 0 }),
            }
            return { rec, run: (target = '#a') => captureStableWithBox(page, target, opt) }
        }

        it('[EH03] 每個選擇器目標之句柄於檢查後釋放一次, 檢查之回傳拒絕、釋放拋錯者皆照常完成', async function() {
            for (let o of [{}, { evalFail: true }, { bad: true }, { evalFail: true, bad: true }]) {
                let m = mk(o)
                assert.ok(Buffer.isBuffer(await m.run()), JSON.stringify(o))
                assert.deepEqual(m.rec, ['$#a', 'evaluate', 'dispose'], JSON.stringify(o))
            }
            let two = mk()
            await two.run(['#a', '#b'])
            assert.deepEqual(two.rec, ['$#a', 'evaluate', 'dispose', '$#b', 'evaluate', 'dispose'])
        })

        it('[EH04] 判為被蓋住者亦先釋放再拋錯; 找不到元素者沒有句柄可釋放, 照常完成', async function() {
            for (let bad of [false, true]) {
                let m = mk({ hit: { kind: 'center', desc: 'div.mask' }, bad })
                await assert.rejects(m.run(), /紅框目標被其他元素蓋住.*#a 之中心被 div\.mask 蓋住/)
                assert.deepEqual(m.rec, ['$#a', 'evaluate', 'dispose'], `bad=${bad}`)
            }
            let none = mk({ none: true })
            assert.ok(Buffer.isBuffer(await none.run()))
            assert.deepEqual(none.rec, ['$#a'])
        })

        it('[EH07] 選擇器目標之檢查函數與其引數確實交給句柄: 中心被蓋住、只有上緣被蓋住、未被蓋住三者分得出來', async function() {
            //目標上緣 40、中心 65
            await assert.rejects(mk({ maskTo: 200 }).run(), /#a 之中心被 div\.mask 蓋住/)
            await assert.rejects(mk({ maskTo: 60 }).run(), /#a 之上緣\(往下 \d+px\)被 div\.mask 蓋住/)
            assert.ok(Buffer.isBuffer(await mk({ maskTo: 0 }).run()))
        })

    })

    describe('canvasInkRects', function() {

        let R = { x: 10, y: 10, width: 20, height: 20 }
        let mk = ({ evalFail = false, bad = false } = {}) => {
            let rec = []
            let loc = {
                first: () => loc,
                count: async () => 1,
                elementHandle: async () => {
                    rec.push('handle')
                    return mkHandle(rec, bad)
                },
            }
            let page = {
                locator: () => loc,
                evaluate: async (fn, arg) => {
                    rec.push('evaluate')
                    if (evalFail) {
                        throw new Error('evaluate failed')
                    }
                    return arg.rects.map(() => R)
                },
            }
            return { rec, run: (opt) => canvasInkRects(page, [R], opt) }
        }

        it('[EH05] 明給 canvas 選擇器者, 其句柄於取像素後釋放一次; 取像素失敗者亦釋放且原錯誤照拋; 釋放拋錯不影響兩者', async function() {
            for (let bad of [false, true]) {
                let m = mk({ bad })
                assert.deepEqual(await m.run({ canvas: '#c' }), [R], `bad=${bad}`)
                assert.deepEqual(m.rec, ['handle', 'evaluate', 'dispose'], `bad=${bad}`)
                let f = mk({ bad, evalFail: true })
                await assert.rejects(f.run({ canvas: '#c' }), { message: 'evaluate failed' })
                assert.deepEqual(f.rec, ['handle', 'evaluate', 'dispose'], `bad=${bad}`)
            }
            //未明給者不取句柄
            let none = mk()
            await none.run({})
            assert.deepEqual(none.rec, ['evaluate'])
        })

    })

})
