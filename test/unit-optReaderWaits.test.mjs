import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import waitScrollIdle from '../src/waitScrollIdle.mjs'
import waitStyleSheets from '../src/waitStyleSheets.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'


//等待類函數(waitScrollIdle、waitStyleSheets、waitColResizeOverlay、waitDrawerReady)之 opt 讀取統一改用 wsemi getOptReader 後之行為釘死(TE7、E7):
//  逾時等數值鍵: 0 至 2147483647 之數字或十進位數字字串(轉換一次後才交給頁面), 其餘取預設(K3), 與改版前之 isenum 判定相同(E7 等價);
//  V4: opt 為類別實例、陣列、函數、已撤銷之 Proxy 等非一般物件者視為未給, 不讀其屬性; V11: 鍵之存取器拋錯視為該鍵無效取預設(不拋錯), 且每鍵只讀一次;
//  debug:true 時於鍵無效處以 funLog(msg, { fn, reason, key }) 輸出固定詞彙之警告(fn 為 'w-package-tools-e2e <函數名>', reason 為 invalid、unreadable、unknown), debug 未給或非 true 不警告;
//  全程以頁面替身進行, 不啟動瀏覽器, 不連網, 不寫檔


let TIMER_MAX = 2147483647
let P = (name) => `[w-package-tools-e2e ${name}] `

//頁面替身: evaluate 記錄傳入頁面之參數(轉換後之值才應交給頁面), 回傳該函數之合法結果
let mkPage = (ret) => {
    let args = []
    return {
        args,
        page: {
            evaluate: async (fn, arg) => {
                args.push(arg); return ret
            }
        }
    }
}

//三個逾時型等待函數: def 為預設逾時, pick 取出交給頁面之逾時毫秒數
let FUNS = [
    { name: 'waitScrollIdle', fn: waitScrollIdle, def: 3000, ret: { idle: true }, pick: (args) => args[0].timeoutMs },
    { name: 'waitStyleSheets', fn: waitStyleSheets, def: 30000, ret: { pending: [], failed: [], waitedMs: 0 }, pick: (args) => args[0].timeoutMs },
    { name: 'waitColResizeOverlay', fn: waitColResizeOverlay, def: 5000, ret: undefined, pick: (args) => args[0] },
]

class Opts {
    constructor(props) {
        Object.assign(this, props)
    }
}
let revoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}
let boom = () => {
    throw new Error('getter boom')
}
let withGetter = (key, get, base = {}) => Object.defineProperty({ ...base }, key, { enumerable: true, configurable: true, get })

//執行 fn 並收集其間之 console.warn
async function warnsOf(fn) {
    let warns = []
    let orig = console.warn
    console.warn = (...a) => {
        warns.push(a.join(' '))
    }
    try {
        await fn()
    }
    finally {
        console.warn = orig
    }
    return warns
}


describe('等待類函數之 opt 讀取(getOptReader)', function() {

    beforeEach(function() {
        getOptReader.resetWarned()
        waitDrawerReady.resetWarned()
    })

    after(function() {
        getOptReader.resetWarned()
    })

    describe('逾時選項(waitScrollIdle、waitStyleSheets、waitColResizeOverlay)', function() {

        it('[OW01] timeout: 0 至 2147483647 之數字或十進位數字字串轉為數字後使用(含 0、2147483647、\'100\'、\'  100 \'、1.5), 其餘(-1、2147483648、NaN、Infinity、十六進位字串、布林、null、undefined)取預設(E7 等價)', async function() {
            for (let { name, fn, def, ret, pick } of FUNS) {
                for (let [v, exp] of [[0, 0], [TIMER_MAX, TIMER_MAX], ['100', 100], ['  100 ', 100], [1.5, 1.5], ['1e2', 100], [-1, def], [TIMER_MAX + 1, def], [NaN, def], [Infinity, def], ['0x10', def], ['abc', def], ['', def], [true, def], [null, def], [undefined, def]]) {
                    let { args, page } = mkPage(ret)
                    await fn(page, { timeout: v })
                    assert.strictEqual(pick(args), exp, `${name} timeout=${JSON.stringify(v)}`)
                }
            }
        })

        it('[OW02] V4: opt 為類別實例、陣列、函數、繼承鍵、已撤銷之 Proxy、null、數字、字串者視為未給(其 timeout 不被採用), 不拋錯', async function() {
            let shapes = [
                ['類別實例', () => new Opts({ timeout: 777 })],
                ['陣列帶屬性', () => Object.assign([], { timeout: 777 })],
                ['函數帶屬性', () => Object.assign(() => {}, { timeout: 777 })],
                ['僅繼承之鍵', () => Object.create({ timeout: 777 })],
                ['已撤銷之 Proxy', () => revoked()],
                ['null', () => null],
                ['數字', () => 5],
                ['字串', () => 'abc'],
            ]
            for (let { name, fn, def, ret, pick } of FUNS) {
                for (let [label, mk] of shapes) {
                    let { args, page } = mkPage(ret)
                    await fn(page, mk())
                    assert.strictEqual(pick(args), def, `${name} opt=${label}`)
                }
            }
            //waitScrollIdle 之另一鍵 quietFrames 亦然
            let { args, page } = mkPage({ idle: true })
            await waitScrollIdle(page, new Opts({ quietFrames: 9 }))
            assert.strictEqual(args[0].quietN, 3, 'waitScrollIdle 類別實例之 quietFrames 不被採用')
        })

        it('[OW03] V11: 鍵之存取器拋錯視為該鍵無效取預設且不拋錯; 存取器只讀一次並採用其值', async function() {
            for (let { name, fn, def, ret, pick } of FUNS) {
                let { args, page } = mkPage(ret)
                await fn(page, withGetter('timeout', boom))
                assert.strictEqual(pick(args), def, `${name} 存取器拋錯`)
                let n = 0
                let m = mkPage(ret)
                await fn(m.page, withGetter('timeout', () => {
                    n++; return 1234
                }))
                assert.strictEqual(n, 1, `${name} 存取器只讀一次`)
                assert.strictEqual(pick(m.args), 1234, `${name} 採用讀到之值`)
            }
            let { args, page } = mkPage({ idle: true })
            await waitScrollIdle(page, withGetter('quietFrames', boom))
            assert.strictEqual(args[0].quietN, 3, 'waitScrollIdle quietFrames 存取器拋錯取預設')
        })

        it('[OW04] debug:true 時鍵無效以 funLog(msg, { fn, reason, key }) 輸出固定詞彙之警告(不含傳入之值); debug 未給或非 true 不警告; 同一鍵同一原因每個行程只警告一次', async function() {
            for (let { name, fn, def, ret } of FUNS) {
                let logs = []
                let funLog = (m, info) => logs.push([m, info])
                let { page } = mkPage(ret)
                await fn(page, { timeout: 'SECRETVALUE', debug: true, funLog })
                let msg = `${P(name)}invalid opt.timeout: must be a number from 0 to 2147483647, using default ${def}`
                assert.deepStrictEqual(logs, [[msg, { fn: `w-package-tools-e2e ${name}`, reason: 'invalid', key: 'timeout' }]], name)
                assert.ok(!msg.includes('SECRET'), '警告不含傳入之值')
                //同一鍵同一原因只警告一次; 重設後再警告
                await fn(page, { timeout: 'x', debug: true, funLog })
                assert.strictEqual(logs.length, 1, `${name} 去重`)
                getOptReader.resetWarned()
                await fn(page, { timeout: 'x', debug: true, funLog })
                assert.strictEqual(logs.length, 2, `${name} 重設後再警告`)
                //debug 未給或非 true: 不警告, funLog 不被呼叫
                getOptReader.resetWarned()
                for (let d of [undefined, false, 'true', 1, {}, null]) {
                    let before = logs.length
                    await fn(page, { timeout: 'x', debug: d, funLog })
                    assert.strictEqual(logs.length, before, `${name} debug=${String(d)}`)
                }
                //合法之值不警告
                await fn(page, { timeout: 100, debug: true, funLog })
                assert.strictEqual(logs.length, 2, `${name} 合法值不警告`)
            }
        })

        it('[OW05] debug:true 且 funLog 非函數: 改用 console.warn; waitScrollIdle 之 quietFrames 無效另有警告(須為正整數)', async function() {
            let { page } = mkPage({ idle: true })
            let warns = await warnsOf(async () => {
                await waitScrollIdle(page, { quietFrames: 0, timeout: 'x', debug: true, funLog: 'notfun' })
            })
            assert.deepStrictEqual(warns.sort(), [
                `${P('waitScrollIdle')}invalid opt.quietFrames: must be a positive integer, using default 3`,
                `${P('waitScrollIdle')}invalid opt.timeout: must be a number from 0 to 2147483647, using default 3000`,
            ])
        })

    })

    describe('waitDrawerReady', function() {

        let SEL_DEF = '[state][changedrawerwidth]'
        let FN = 'w-package-tools-e2e waitDrawerReady'
        let M_SEL = `${P('waitDrawerReady')}invalid opt.selector: must be a non-empty string, using default '${SEL_DEF}'`
        let M_SYN = `${P('waitDrawerReady')}invalid opt.selector: must be a valid CSS selector, using default '${SEL_DEF}'`
        let M_TMO = `${P('waitDrawerReady')}invalid opt.timeout: must be a positive number up to 2147483647, using default 10000`

        //頁面替身: evaluate 為選擇器語法檢查(含 '##' 者視為無法解析), waitForFunction 記錄選擇器與逾時
        let mkDrawerPage = () => {
            let rec = { syntax: [], waits: [] }
            let page = {
                evaluate: async (fn, sel) => {
                    rec.syntax.push(sel); return !String(sel).includes('##')
                },
                waitForFunction: async (fn, sel, o) => {
                    rec.waits.push([sel, o.timeout, o.polling])
                },
            }
            return { page, rec }
        }
        let run = async (opt) => {
            let { page, rec } = mkDrawerPage()
            await waitDrawerReady(page, opt)
            return rec
        }

        it('[OW06] 預設與合法值: 未給 opt 用預設選擇器與 10000(不做語法檢查); 自訂選擇器先做語法檢查; timeout 數字字串轉為數字', async function() {
            assert.deepStrictEqual(await run(), { syntax: [], waits: [[SEL_DEF, 10000, 100]] })
            assert.deepStrictEqual(await run({ selector: '#d[state]', timeout: '2500' }), { syntax: ['#d[state]'], waits: [['#d[state]', 2500, 100]] })
            assert.deepStrictEqual(await run({ selector: SEL_DEF }), { syntax: [], waits: [[SEL_DEF, 10000, 100]] }, '與預設相同者免檢查')
        })

        it('[OW07] timeout 須大於 0 且不超過 2147483647(0 在 Playwright 代表不逾時, 不收): 0、負數、超界、NaN、Infinity、十六進位字串、布林取預設; 0.001、2147483647、\'  100 \' 有效', async function() {
            for (let [v, exp] of [[0.001, 0.001], [TIMER_MAX, TIMER_MAX], ['  100 ', 100], ['2147483647', TIMER_MAX], [0, 10000], ['0', 10000], [-1, 10000], [TIMER_MAX + 1, 10000], [NaN, 10000], [Infinity, 10000], ['0x10', 10000], [true, 10000], ['', 10000], [null, 10000], [undefined, 10000]]) {
                let rec = await run({ timeout: v })
                assert.strictEqual(rec.waits[0][1], exp, `timeout=${JSON.stringify(v)}`)
            }
        })

        it('[OW08] selector 須為非空白字串: 空字串、純空白、數字、布林、物件、null 取預設(不做語法檢查); 無法解析之選擇器取預設', async function() {
            for (let v of ['', '   ', 5, true, {}, [], null, undefined]) {
                let rec = await run({ selector: v })
                assert.deepStrictEqual(rec, { syntax: [], waits: [[SEL_DEF, 10000, 100]] }, `selector=${JSON.stringify(v)}`)
            }
            let rec = await run({ selector: '##bad' })
            assert.deepStrictEqual(rec, { syntax: ['##bad'], waits: [[SEL_DEF, 10000, 100]] }, '無法解析者檢查後改用預設')
        })

        it('[OW09] V4、V11: 非一般物件視為未給(其 selector 與 timeout 不被採用); 存取器拋錯取預設不拋錯', async function() {
            for (let o of [new Opts({ selector: '#x', timeout: 4000 }), Object.assign([], { selector: '#x', timeout: 4000 }), Object.create({ selector: '#x', timeout: 4000 }), revoked(), null, 5, 'abc']) {
                let rec = await run(o)
                assert.deepStrictEqual(rec, { syntax: [], waits: [[SEL_DEF, 10000, 100]] })
            }
            let rec = await run(withGetter('timeout', boom, { selector: '#d[state]' }))
            assert.deepStrictEqual(rec, { syntax: ['#d[state]'], waits: [['#d[state]', 10000, 100]] }, 'timeout 存取器拋錯取預設, selector 照常')
            let rec2 = await run(withGetter('selector', boom, { timeout: 321 }))
            assert.deepStrictEqual(rec2, { syntax: [], waits: [[SEL_DEF, 321, 100]] }, 'selector 存取器拋錯取預設, timeout 照常')
        })

        it('[OW10] debug:true 以 funLog(msg, { fn, reason, key }) 輸出: 值無效 reason 為 invalid; 無法解析之選擇器亦 invalid(專屬訊息); 存取器拋錯 reason 為 unreadable; 未宣告之鍵 reason 為 unknown(過長之鍵名 key 為空字串, 不外露)', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            let take = () => logs.splice(0)

            await run({ debug: true, funLog, selector: 123, timeout: -1 })
            assert.deepStrictEqual(take(), [[M_SEL, { fn: FN, reason: 'invalid', key: 'selector' }], [M_TMO, { fn: FN, reason: 'invalid', key: 'timeout' }]])

            waitDrawerReady.resetWarned()
            await run({ debug: true, funLog, selector: '##bad' })
            assert.deepStrictEqual(take(), [[M_SYN, { fn: FN, reason: 'invalid', key: 'selector' }]])

            waitDrawerReady.resetWarned()
            let opt2 = withGetter('selector', boom, { debug: true, funLog })
            Object.defineProperty(opt2, 'timeout', { enumerable: true, configurable: true, get: boom }) //withGetter 展開基底物件, 其存取器拋錯者不可再作基底, 故逐一加上
            await run(opt2)
            assert.deepStrictEqual(take(), [[M_SEL, { fn: FN, reason: 'unreadable', key: 'selector' }], [M_TMO, { fn: FN, reason: 'unreadable', key: 'timeout' }]])

            waitDrawerReady.resetWarned()
            let longKey = `SECRET_KEY_${'x'.repeat(40)}`
            await run({ debug: true, funLog, selecter: '[state]', [longKey]: 'SECRETVAL' })
            let got = take()
            assert.deepStrictEqual(got.map((g) => g[0]).sort(), [`${P('waitDrawerReady')}invalid opt.selecter: unknown option, ignored`, `${P('waitDrawerReady')}invalid opt: unknown option, ignored`].sort())
            assert.deepStrictEqual(got.map((g) => g[1].reason), ['unknown', 'unknown'])
            assert.ok(got.every((g) => !g[0].includes('SECRET')), '警告不含過長之鍵名與傳入之值')
        })

        it('[OW11] debug 未給或非 true 不警告(funLog 亦不被呼叫); funLog 非函數改用 console.warn; funLog 拋錯忽略照常放行; 同一鍵同一原因只警告一次, resetWarned 後再警告', async function() {
            let logs = []
            for (let d of [undefined, false, 'true', 1, {}, null]) {
                let rec = await run({ debug: d, funLog: (m) => logs.push(m), selector: 123, timeout: 'abc' })
                assert.deepStrictEqual(rec.waits, [[SEL_DEF, 10000, 100]], `debug=${String(d)}`)
            }
            assert.deepStrictEqual(logs, [])
            let w1 = await warnsOf(async () => {
                await run({ debug: true, selector: 123, funLog: 'x' })
            })
            assert.deepStrictEqual(w1, [M_SEL])
            waitDrawerReady.resetWarned()
            let logBoom = () => {
                throw new Error('boom')
            }
            let rec = await run({ debug: true, selector: 123, funLog: logBoom })
            assert.deepStrictEqual(rec.waits, [[SEL_DEF, 10000, 100]], 'funLog 拋錯: 照常放行')
            waitDrawerReady.resetWarned()
            let seq = []
            for (let o of [{ selector: 123 }, { selector: true }, { selector: '##bad' }, { timeout: 'abc' }]) {
                seq.push(await warnsOf(async () => {
                    await run({ debug: true, ...o })
                }))
            }
            waitDrawerReady.resetWarned()
            seq.push(await warnsOf(async () => {
                await run({ debug: true, selector: 123 })
            }))
            assert.deepStrictEqual(seq, [[M_SEL], [], [M_SYN], [M_TMO], [M_SEL]])
        })

    })

})
