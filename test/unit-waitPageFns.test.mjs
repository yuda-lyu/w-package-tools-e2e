import assert from 'assert/strict'
import { mock } from 'node:test'
import waitInPage from '../src/waitInPage.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import pollUntil from '../src/pollUntil.mjs'


//等待函數交給頁面之判斷內容、交給 Playwright 之時限與輪詢間隔, 以及時限之邊界(帳本 sgud/rule/rulebook_ready.md R-WT-1、R-PU-1; timeout 為 0 者見 unit-waitOnce)
//  判斷函數於 node 實際執行(document 為替身), 時鐘以替身推進


//於替身之全域下執行頁面函數
let withGlobals = async (g, fn) => {
    let prev = {}
    for (let k of Object.keys(g)) {
        prev[k] = Object.getOwnPropertyDescriptor(globalThis, k)
        Object.defineProperty(globalThis, k, { value: g[k], configurable: true, writable: true })
    }
    try {
        return await fn()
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


//頁面替身: evaluate 與 waitForFunction 皆執行判斷函數一次; waitForFunction 記錄選項與判定, 不成立以 TimeoutError 拒絕
let mkPage = (document) => {
    let page = { opts: [], results: [] }
    page.evaluate = (fn, arg) => withGlobals({ document }, () => fn(arg))
    page.waitForFunction = async (fn, arg, o) => {
        page.opts.push(o)
        let v = await page.evaluate(fn, arg)
        page.results.push(v)
        if (!v) {
            throw Object.assign(new Error('timeout'), { name: 'TimeoutError' })
        }
    }
    return page
}

let turns = async (n = 10) => {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


describe('等待函數之頁面判斷與時限邊界', function() {

    it('[WP01] waitAlertGone: 以所給之選擇器計數, 0 個才成立; 時限與輪詢間隔 100 毫秒照交', async function() {
        let doc = (n) => ({ querySelectorAll: (s) => ({ length: s === '.a' ? n : 0 }) })
        for (let timeout of [700, 0]) {
            let ok = mkPage(doc(0))
            await waitAlertGone(ok, { sel: '.a', timeout })
            assert.deepEqual(ok.opts, timeout > 0 ? [{ timeout, polling: 100 }] : [])
            for (let n of [1, 2]) {
                await assert.rejects(waitAlertGone(mkPage(doc(n)), { sel: '.a', timeout }), { message: `waitAlertGone: ${timeout}ms 內提示浮窗未消失(仍有 ${n} 個 .a)` })
            }
        }
    })

    it('[WP02] waitUntilExist(同步之判斷函數): 函數、引數與時限照交', async function() {
        for (let timeout of [700, 0]) {
            let page = mkPage({ title: 'T' })
            await waitUntilExist(page, 'L', (t) => document.title === t, { timeout, arg: 'T' })
            assert.deepEqual(page.opts, timeout > 0 ? [{ timeout }] : [])
            await assert.rejects(waitUntilExist(page, 'L', (t) => document.title === t, { timeout, arg: 'U' }), new RegExp(`超過 ${timeout}ms 仍找不到「L」`))
        }
    })

    it('[WP03] waitDrawerReady: 沒有抽屜或皆為穩定態、且其內沒有執行中之過場才成立, 過渡中不成立; 等到頁面判斷有結果才返回', async function() {
        class CSSTransition {
            constructor(playState) {
                this.playState = playState
            }
        }
        let run = new CSSTransition('running')
        let end = new CSSTransition('finished')
        let other = { playState: 'running' } //不是過場之動畫
        let asked = []
        let doc = (items) => {
            let els = items.map(([s, anims = []]) => ({
                getAttribute: (k) => (k === 'state' ? s : null),
                getAnimations: (o) => {
                    asked.push(o)
                    return anims
                },
            }))
            return { querySelectorAll: (sel) => (sel === '[state][changedrawerwidth]' ? els : []) }
        }
        let cases = [
            [[], true], [[['opened']], true], [[['hidden'], ['opened']], true], [[['opening']], false], [[['opened'], ['hiding']], false], [[['other']], true],
            [[['opened', [run]]], false], [[['hidden', [run]]], false], [[['opened'], ['opened', [end, other, run]]], false],
            [[['opened', [end]]], true], [[['opened', [other]]], true], [[['other', [run]], ['opened']], true],
        ]
        for (let [items, want] of cases) {
            let page = mkPage(doc(items))
            await withGlobals({ CSSTransition }, () => waitDrawerReady(page, { timeout: 700 }))
            assert.deepEqual(page.opts, [{ timeout: 700, polling: 100 }])
            assert.deepEqual(page.results, [want], JSON.stringify(items))
        }
        assert.ok(asked.length > 0 && asked.every((o) => o.subtree === true), '含子孫元素')
        let release
        let gate = new Promise((resolve) => {
            release = resolve
        })
        let done = false
        let p = waitDrawerReady({ waitForFunction: () => gate }, { timeout: 700 }).then(() => {
            done = true
        })
        await turns()
        assert.equal(done, false)
        release()
        await p
    })

    it('[WP04] waitInPage 只檢查一次而不成立之錯誤訊息', async function() {
        await assert.rejects(waitInPage(mkPage({}), () => false, null, { timeout: 0 }), { name: 'TimeoutError', message: 'waitInPage: condition not met on the single check (timeout is 0)' })
    })

    it('[WP05] waitGridIdle: 恰滿靜止時間即成立; 恰到時限即不再取樣; timeout 為 0 者取樣後不睡即拒絕', async function() {
        //時鐘只由睡眠推進
        let run = async (opt) => {
            let t = 0
            let samples = 0
            let sleeps = 0
            let document = {
                querySelector: (s) => {
                    if (s !== '.ag-center-cols-viewport') {
                        return null
                    }
                    samples++
                    return { scrollLeft: 0, scrollTop: 0 }
                },
                querySelectorAll: () => [],
            }
            let g = {
                document,
                performance: { now: () => t },
                setTimeout: (fn, ms) => {
                    sleeps++
                    t += ms
                    setImmediate(fn)
                },
            }
            let page = { evaluate: (fn, arg) => withGlobals(g, () => fn(arg)) }
            let ok = await waitGridIdle(page, opt).then(() => true, () => false)
            return { ok, samples, sleeps }
        }
        assert.deepEqual(await run({ stableMs: 100, intervalMs: 100, timeout: 1000 }), { ok: true, samples: 2, sleeps: 1 })
        assert.deepEqual(await run({ stableMs: 1000, intervalMs: 100, timeout: 100 }), { ok: false, samples: 1, sleeps: 1 })
        assert.deepEqual(await run({ stableMs: 1000, intervalMs: 100, timeout: 0 }), { ok: false, samples: 1, sleeps: 0 })
    })

    describe('時鐘替身', function() {

        beforeEach(function() {
            mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
        })

        afterEach(function() {
            mock.timers.reset()
        })

        it('[WP06] waitUntilExist(async 之判斷函數): 恰到時限即不再檢查; timeout 為 0 者檢查後不睡即拒絕', async function() {
            let n = 0
            let page = {
                evaluate: async () => {
                    n++
                    return false
                },
            }
            let err = null
            let p = waitUntilExist(page, 'L', async () => false, { timeout: 200, polling: 100 }).catch((e) => {
                err = e
            })
            for (let i = 0; i < 2; i++) {
                await turns()
                mock.timers.tick(100)
            }
            await turns()
            assert.ok(err !== null && /超過 200ms/.test(err.message))
            await p
            assert.equal(n, 2, '於 0、100 各檢查一次')
            err = null
            waitUntilExist(page, 'L', async () => false, { timeout: 0, polling: 100 }).catch((e) => {
                err = e
            })
            await turns()
            assert.ok(err !== null, '時鐘未推進即已拒絕')
            assert.equal(n, 3)
        })

        it('[WP07] pollUntil: 單次判斷之期限為距逾時之剩餘時間, 已過逾時者為 0; 期限寫於中止原因', async function() {
            //依序於 ticks 推進; fn 於第 hangAt 次起不回應; 回傳各次被放棄之中止訊息
            let run = async (timeout, hangAt, ticks) => {
                let reasons = []
                let err = null
                let fn = ({ signal, attempt }) => {
                    if (attempt < hangAt) {
                        return false
                    }
                    signal.addEventListener('abort', () => reasons.push(signal.reason.message))
                    return new Promise(() => {})
                }
                pollUntil('L', fn, { timeout, interval: 100 }).catch((e) => {
                    err = e
                })
                for (let ms of ticks) {
                    await turns()
                    mock.timers.tick(ms)
                }
                await turns()
                assert.ok(err !== null, `timeout=${timeout}: 應已拒絕`)
                return reasons
            }
            let M = (ms) => `pollUntil: 單次判斷超過 ${ms}ms 未完成, 已放棄`
            assert.deepEqual(await run(100, 1, [100]), [M(100)])
            assert.deepEqual(await run(1, 1, [1]), [M(1)])
            assert.deepEqual(await run(100, 2, [150, 1]), [M(0)], '睡醒時已過逾時: 最後一次判斷之期限為 0')
        })

    })

})
