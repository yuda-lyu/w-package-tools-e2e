import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import pollUntil from '../src/pollUntil.mjs'
import waitScrollIdle from '../src/waitScrollIdle.mjs'
import waitStyleSheets from '../src/waitStyleSheets.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'


//等待類函數(pollUntil、waitScrollIdle、waitStyleSheets、waitColResizeOverlay、waitDrawerReady)之 opt 讀取細節(補強 unit-optReaderWaits 之變異驗證存活項):
//  K3/V11: 數值鍵於函數進入時(第一個 await 之前)即以 keys 事前讀取, 順序為「宣告之鍵(依宣告序)、debug」, 之後才讀 funLog(debug 為 true 時);
//  waitScrollIdle 之 quietFrames: 合格為 1 至 4294967295 之整數或十進位整數字串, 其餘取預設 3, 轉換後才交給頁面;
//  pollUntil 之 debug 警告: 固定詞彙, 含計時範圍之描述與預設值(attemptTimeout 之預設為 null);
//  全程以頁面替身進行, 不啟動瀏覽器, 不連網, 不寫檔


let P = (name) => `[w-package-tools-e2e ${name}] `
let TIMER_DESC = 'a number greater than 0 and at most 2147483647'

//存取器記錄讀取順序之 opt: 每個鍵讀取時把鍵名 push 進 order, 回傳 values 內之值
let recOpt = (order, values) => {
    let o = {}
    for (let k of Object.keys(values)) {
        Object.defineProperty(o, k, {
            enumerable: true,
            configurable: true,
            get() {
                order.push(k)
                return values[k]
            },
        })
    }
    return o
}

//頁面替身: evaluate 記錄傳入頁面之參數
let mkPage = (ret) => {
    let args = []
    return {
        args,
        page: {
            evaluate: async (fn, arg) => {
                args.push(arg)
                return ret
            },
            waitForSelector: async () => {},
            waitForFunction: async () => {},
            locator: () => ({ waitFor: async () => {} }),
        },
    }
}


describe('等待類函數之 opt 讀取細節(補強)', function() {

    beforeEach(function() {
        getOptReader.resetWarned()
        waitDrawerReady.resetWarned()
    })

    after(function() {
        getOptReader.resetWarned()
    })

    describe('鍵之事前讀取順序(keys)', function() {

        it('[WD01] 數值鍵於函數進入時即依宣告序讀取(宣告之鍵、debug), 先於其後之任何非同步動作: waitScrollIdle、waitStyleSheets、waitColResizeOverlay、waitDrawerReady', async function() {
            let cases = [
                { name: 'waitScrollIdle', fn: waitScrollIdle, ret: { idle: true }, values: { quietFrames: 2, timeout: 100, debug: false, funLog: null }, exp: ['timeout', 'quietFrames', 'debug'] },
                { name: 'waitStyleSheets', fn: waitStyleSheets, ret: { pending: [], failed: [], waitedMs: 0 }, values: { debug: false, timeout: 100, funLog: null }, exp: ['timeout', 'debug'] },
                { name: 'waitColResizeOverlay', fn: waitColResizeOverlay, ret: undefined, values: { debug: false, timeout: 100, funLog: null }, exp: ['timeout', 'debug'] },
                { name: 'waitDrawerReady', fn: waitDrawerReady, ret: undefined, values: { timeout: 100, debug: false, selector: '[state]', funLog: null }, exp: ['selector', 'timeout', 'debug'] },
            ]
            for (let { name, fn, ret, values, exp } of cases) {
                let order = []
                let { page } = mkPage(ret)
                //同步段內之讀取: 呼叫後尚未 await 即檢視順序(函數於第一個 await 之前已讀完所有鍵)
                let pr = fn(page, recOpt(order, values))
                let atEntry = order.slice()
                await pr
                assert.deepStrictEqual(atEntry, exp, `${name} 進入時(同步段)之讀取順序`)
                assert.deepStrictEqual(order, exp, `${name} 全程之讀取順序`)
            }
        })

        it('[WD02] debug 為 true 時於鍵之後才讀 funLog, 且每鍵只讀一次: 值無效之警告輸出時(鍵 timeout 無效)順序為「宣告之鍵、debug、funLog」', async function() {
            let cases = [
                { name: 'waitScrollIdle', fn: waitScrollIdle, ret: { idle: true }, keys: ['timeout', 'quietFrames'] },
                { name: 'waitStyleSheets', fn: waitStyleSheets, ret: { pending: [], failed: [], waitedMs: 0 }, keys: ['timeout'] },
                { name: 'waitColResizeOverlay', fn: waitColResizeOverlay, ret: undefined, keys: ['timeout'] },
                { name: 'waitDrawerReady', fn: waitDrawerReady, ret: undefined, keys: ['selector', 'timeout'] },
            ]
            for (let { name, fn, ret, keys } of cases) {
                getOptReader.resetWarned()
                waitDrawerReady.resetWarned()
                let order = []
                let { page } = mkPage(ret)
                let values = { funLog: () => {}, debug: true, timeout: 'x' }
                for (let k of keys) {
                    if (!(k in values)) {
                        values[k] = k === 'selector' ? '[state]' : 2
                    }
                }
                await fn(page, recOpt(order, values))
                assert.deepStrictEqual(order, [...keys, 'debug', 'funLog'], `${name} debug:true 之讀取順序`)
            }
        })

    })

    describe('waitScrollIdle 之 quietFrames', function() {

        it('[WD10] 合格值(1、2、100、4294967295、\'7\'、\'  9 \')轉換後交給頁面; 其餘(0、-1、1.5、4294967296、NaN、Infinity、\'abc\'、\'0x10\'、\'\'、true、null、undefined)取預設 3', async function() {
            for (let [v, exp] of [[1, 1], [2, 2], [100, 100], [4294967295, 4294967295], ['7', 7], ['  9 ', 9], [0, 3], [-1, 3], [1.5, 3], [4294967296, 3], [NaN, 3], [Infinity, 3], ['abc', 3], ['0x10', 3], ['', 3], [true, 3], [null, 3], [undefined, 3]]) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { quietFrames: v })
                assert.strictEqual(args.length, 1, `quietFrames=${String(v)} 交給頁面一次`)
                assert.strictEqual(args[0].quietN, exp, `quietFrames=${JSON.stringify(v)}`)
                assert.strictEqual(args[0].timeoutMs, 3000, `quietFrames=${JSON.stringify(v)} 之 timeout 為預設`)
            }
        })

        it('[WD11] timeout 之合格值(0、2147483647、\'100\')轉換後交給頁面; 與 quietFrames 互不影響', async function() {
            for (let [t, q, expT, expQ] of [[0, 1, 0, 1], [2147483647, 5, 2147483647, 5], ['100', '4', 100, 4], [-1, 0, 3000, 3]]) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { timeout: t, quietFrames: q })
                assert.deepStrictEqual(args, [{ timeoutMs: expT, quietN: expQ }], `timeout=${JSON.stringify(t)} quietFrames=${JSON.stringify(q)}`)
            }
        })

    })

    describe('pollUntil 之 debug 警告', function() {

        it('[WD20] debug:true 時 timeout、interval、attemptTimeout 無效各警告一次: 訊息含計時範圍描述與預設值(attemptTimeout 之預設為 null), 並帶 { fn, reason, key }', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            let r = await pollUntil('lbl', () => 'ok', { timeout: -1, interval: 'abc', attemptTimeout: 0, debug: true, funLog })
            assert.strictEqual(r, 'ok')
            let fn = 'w-package-tools-e2e pollUntil'
            assert.deepStrictEqual(logs, [
                [`${P('pollUntil')}invalid opt.timeout: must be a number from 0 to 2147483647, using default 30000`, { fn, reason: 'invalid', key: 'timeout' }],
                [`${P('pollUntil')}invalid opt.interval: must be ${TIMER_DESC}, using default 200`, { fn, reason: 'invalid', key: 'interval' }],
                [`${P('pollUntil')}invalid opt.attemptTimeout: must be ${TIMER_DESC}, using default null`, { fn, reason: 'invalid', key: 'attemptTimeout' }],
            ])
        })

        it('[WD21] 合格值(timeout:100、interval:10、attemptTimeout:50)不警告; debug 未給或非 true 不警告; 同一鍵同一原因只警告一次, resetWarned 後再警告', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            await pollUntil('lbl', () => 1, { timeout: 100, interval: 10, attemptTimeout: 50, debug: true, funLog })
            assert.deepStrictEqual(logs, [])
            for (let d of [undefined, false, 'true', 1, {}, null]) {
                await pollUntil('lbl', () => 1, { timeout: -1, debug: d, funLog })
            }
            assert.deepStrictEqual(logs, [])
            await pollUntil('lbl', () => 1, { timeout: -1, debug: true, funLog })
            await pollUntil('lbl', () => 1, { timeout: 'abc', debug: true, funLog })
            assert.strictEqual(logs.length, 1, '同一鍵同一原因只警告一次')
            getOptReader.resetWarned()
            await pollUntil('lbl', () => 1, { timeout: -1, debug: true, funLog })
            assert.strictEqual(logs.length, 2, 'resetWarned 後再警告')
        })

    })

})
