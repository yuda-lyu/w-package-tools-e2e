import assert from 'assert/strict'
import { mock } from 'node:test'
import waitInPage from '../src/waitInPage.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import pollUntil from '../src/pollUntil.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//收 timeout 之等待函數: timeout 為 0 時只檢查一次, 不成立即拒絕(waitDrawerReady 依其契約不拋錯而放行), 且不把 0 交給 Playwright(其 0 為不設上限)
//  帳本 sgud/rule/rulebook_ready.md R-WT-1; 真瀏覽器見 e2e-waitOnce


//頁面替身: evaluate 依序回 results(用完後回最後一個; 為 Error 則拒絕), 並記錄呼叫; waitForFunction 只記錄, 依 wff 決定成敗
let mkPage = (results, wff = null) => {
    let rec = { evals: [], waits: [] }
    let page = {
        evaluate: async (fn, arg) => {
            let r = results[Math.min(rec.evals.length, results.length - 1)]
            rec.evals.push(arg)
            if (r instanceof Error) {
                throw r
            }
            return r
        },
        waitForFunction: async (fn, arg, o) => {
            rec.waits.push([arg, o])
            if (wff) {
                throw wff
            }
        },
    }
    return { page, rec }
}


describe('timeout 為 0: 只檢查一次', function() {

    describe('waitInPage(內部共用)', function() {

        it('[WO01] timeout 大於 0: 參數原樣交給 page.waitForFunction, 其拒絕原樣傳出; 不呼叫 evaluate', async function() {
            let ok = mkPage([true])
            let o = { timeout: 5, polling: 100 }
            await waitInPage(ok.page, () => true, 'A', o)
            assert.equal(ok.rec.waits.length, 1)
            assert.ok(ok.rec.waits[0][0] === 'A' && ok.rec.waits[0][1] === o)
            assert.equal(ok.rec.evals.length, 0)
            let e = new Error('x')
            await assert.rejects(waitInPage(mkPage([true], e).page, () => true, 'A', o), (err) => err === e)
        })

        it('[WO02] timeout 為 0: 檢查一次, 成立即回; 不成立以 name 為 TimeoutError 之錯誤拒絕; 檢查本身拋錯者原樣傳出; 皆不呼叫 waitForFunction', async function() {
            for (let v of [true, 1, 'x']) {
                let { page, rec } = mkPage([v])
                assert.equal(await waitInPage(page, () => true, 'A', { timeout: 0 }), undefined)
                assert.deepEqual(rec, { evals: ['A'], waits: [] })
            }
            for (let v of [false, 0, '', null, undefined]) {
                let { page, rec } = mkPage([v, true])
                await assert.rejects(waitInPage(page, () => true, 'A', { timeout: 0 }), (err) => err.name === 'TimeoutError')
                assert.deepEqual(rec, { evals: ['A'], waits: [] })
            }
            let e = new Error('closed')
            await assert.rejects(waitInPage(mkPage([e]).page, () => true, 'A', { timeout: 0 }), (err) => err === e)
        })

    })

    it('[WO03] waitAlertGone: 0 與 \'0\' 皆只檢查一次; 仍有提示即拒絕並附個數', async function() {
        for (let zero of [0, '0']) {
            let ok = mkPage([true])
            await waitAlertGone(ok.page, { timeout: zero })
            assert.equal(ok.rec.evals.length, 1)
            assert.equal(ok.rec.waits.length, 0)
            let ng = mkPage([false, 2])
            await assert.rejects(waitAlertGone(ng.page, { timeout: zero }), { message: 'waitAlertGone: 0ms 內提示浮窗未消失(仍有 2 個 [id^="alt-"])' })
            assert.equal(ng.rec.waits.length, 0)
        }
    })

    it('[WO04] waitUntilExist: 同步與 async 之判斷函數皆只檢查一次——此刻成立即回, 不成立即拒絕', async function() {
        for (let fn of [() => true, async () => true]) {
            let kind = fn.constructor.name
            let ok = mkPage([true])
            await waitUntilExist(ok.page, 'L', fn, { timeout: 0, arg: 'A' })
            assert.deepEqual(ok.rec, { evals: ['A'], waits: [] }, kind)
            let ng = mkPage([false, true])
            await assert.rejects(waitUntilExist(ng.page, 'L', fn, { timeout: 0, polling: 1 }), /^Error: waitUntilExist 超過 0ms 仍找不到「L」/)
            assert.deepEqual(ng.rec, { evals: [null], waits: [] }, `${kind}: 不再檢查第二次`)
        }
    })

    it('[WO05] waitUntilExist(async 判斷函數): 有時限者逾時前持續檢查, 逾時後不再檢查', async function() {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
        try {
            let { page, rec } = mkPage([false])
            let p = waitUntilExist(page, 'L', async () => false, { timeout: 250, polling: 100 }).then(() => null, (err) => err)
            for (let i = 0; i < 10; i++) {
                await new Promise((resolve) => setImmediate(resolve))
                mock.timers.tick(50)
            }
            let err = await p
            assert.ok(/超過 250ms/.test(err.message))
            assert.equal(rec.evals.length, 3, '於 0、100、200 各檢查一次')
        }
        finally {
            mock.timers.reset()
        }
    })

    it('[WO06] withAlertHeld: 此刻沒有所需之提示即拒絕(訊息同逾時), run 不執行、時鐘之還原照做; 有則照常執行', async function() {
        for (let zero of [0, '0']) {
            let ran = 0
            let run = async () => {
                ran++
                return 'R'
            }
            let ng = mkPage([false])
            await assert.rejects(withAlertHeld(ng.page, { text: 'T', timeout: zero }, run), { message: 'withAlertHeld: 0ms 內未出現所需之提示(須同時 1 個, 且其一含 opt.text)' })
            assert.equal(ran, 0)
            assert.equal(ng.rec.evals.length, 2, '檢查一次、還原一次')
            assert.equal(ng.rec.waits.length, 0)
            let ok = mkPage([true, 1])
            assert.equal(await withAlertHeld(ok.page, { text: 'T', timeout: zero }, run), 'R')
            assert.equal(ran, 1)
            assert.equal(ok.rec.waits.length, 0)
        }
    })

    it('[WO07] waitDrawerReady: 只檢查一次即放行(未穩定亦不拋錯), 不改用預設之 10 秒', async function() {
        for (let zero of [0, '0']) {
            for (let v of [true, false]) {
                let { page, rec } = mkPage([v])
                await waitDrawerReady(page, { timeout: zero })
                assert.deepEqual(rec, { evals: ['[state][changedrawerwidth]'], waits: [] })
            }
        }
    })

    it('[WO08] waitGridIdle: 頁面函數至少取樣一次——沒有表格即成立; 有表格而未達靜止時間者不成立, 且不再等', async function() {
        //頁面函數於 node 執行, 以最小之 document 替身供其取樣
        let run = async (hasGrid, opt) => {
            let samples = 0
            let page = {
                evaluate: async (fn, arg) => {
                    let g = globalThis.document
                    globalThis.document = {
                        querySelector: (s) => {
                            if (s === '.ag-center-cols-viewport') {
                                samples++
                                return hasGrid ? { scrollLeft: 0, scrollTop: 0 } : null
                            }
                            return null
                        },
                        querySelectorAll: () => [],
                    }
                    try {
                        return await fn(arg)
                    }
                    finally {
                        globalThis.document = g
                    }
                },
            }
            let err = await waitGridIdle(page, opt).then(() => null, (e) => e)
            return [samples, err === null ? '' : err.message]
        }
        assert.deepEqual(await run(false, { timeout: 0 }), [1, ''])
        assert.deepEqual(await run(true, { timeout: 0 }), [1, 'waitGridIdle 超過 0ms 表格仍未靜止'])
        assert.deepEqual(await run(true, { timeout: 30000, stableMs: 0, intervalMs: 1 }), [2, ''], '對照: 有時限者第二次取樣相同即成立')
    })

    describe('pollUntil', function() {

        it('[WO09] 只判斷一次: 成立即回其值; 不成立即拒絕(訊息之毫秒為 0、次數為 1), 不再判斷第二次', async function() {
            for (let zero of [0, '0', ' 0 ']) {
                let n = 0
                assert.equal(await pollUntil('x', () => {
                    n++
                    return 'v'
                }, { timeout: zero }), 'v')
                assert.equal(n, 1)
                n = 0
                await assert.rejects(pollUntil('x', () => {
                    n++
                    return n > 1
                }, { timeout: zero, interval: 1 }), /^Error: pollUntil 超過 0ms\(判斷 1 次\)條件仍不成立「x」 —/)
                assert.equal(n, 1)
                await assert.rejects(pollUntil('x', async () => {
                    throw new Error('not yet')
                }, { timeout: zero }), /最後一次判斷拋錯: not yet/)
            }
        })

        it('[WO10] 該次判斷仍有時間完成: 期限為 attemptTimeout, 未給時為 30000 毫秒; 到期即放棄並中止其 signal', async function() {
            let turn = () => new Promise((resolve) => setImmediate(resolve))
            for (let [opt, ms] of [[{ timeout: 0 }, 30000], [{ timeout: 0, attemptTimeout: 40 }, 40]]) {
                mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
                try {
                    //於期限前 1 毫秒完成者採用其結果
                    let release
                    let p1 = pollUntil('x', () => new Promise((resolve) => {
                        release = resolve
                    }), opt)
                    mock.timers.tick(ms - 1)
                    await turn()
                    release('late')
                    assert.equal(await p1, 'late', `${ms}`)
                    //永不完成者於期限到點放棄
                    let sig
                    let p2 = pollUntil('x', ({ signal }) => {
                        sig = signal
                        return new Promise(() => {})
                    }, opt).then(() => null, (err) => err)
                    mock.timers.tick(ms - 1)
                    await turn()
                    assert.equal(sig.aborted, false, `${ms}`)
                    mock.timers.tick(1)
                    let err = await p2
                    assert.equal(sig.aborted, true, `${ms}`)
                    assert.ok(/^pollUntil 超過 0ms\(判斷 1 次\).*未於期限內完成/.test(err.message), err.message)
                }
                finally {
                    mock.timers.reset()
                }
            }
        })

    })

    it('[WO12] pollUntil 之單次期限: timeout 為 0 時恰為所給之 attemptTimeout(大於 30000 者亦然); timeout 不為 0 時取 attemptTimeout 與剩餘時間之較小者', async function() {
        for (let [opt, ms] of [
            [{ timeout: 0, attemptTimeout: 45000 }, 45000],
            [{ timeout: 0, attemptTimeout: 2147483647 }, 2147483647],
            [{ timeout: 0, attemptTimeout: 30000 }, 30000],
            [{ timeout: 40, attemptTimeout: 45000, interval: 10 }, 40],
            [{ timeout: 1, attemptTimeout: 45000, interval: 10 }, 1],
        ]) {
            mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
            try {
                let sig
                let p = pollUntil('x', ({ signal }) => {
                    sig = signal
                    return new Promise(() => {})
                }, opt).then(() => null, (err) => err)
                mock.timers.tick(ms - 1)
                await new Promise((resolve) => setImmediate(resolve))
                assert.equal(sig.aborted, false, JSON.stringify(opt))
                mock.timers.tick(1)
                await new Promise((resolve) => setImmediate(resolve))
                assert.equal(sig.aborted, true, JSON.stringify(opt))
                let err = await p
                assert.ok(/^pollUntil 超過 \d+ms\(判斷 1 次\).*未於期限內完成/.test(err.message), err.message)
            }
            finally {
                mock.timers.reset()
            }
        }
    })

    it('[WO13] pollUntil 之最後一次判斷開始時已過整體期限者, 期限以 0 計(不為負、不另給時間), 放棄之原因寫 0ms', async function() {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
        try {
            let flush = () => new Promise((resolve) => setImmediate(resolve))
            let sigs = []
            let p = pollUntil('x', ({ signal, attempt }) => {
                sigs.push(signal)
                return attempt === 1 ? false : new Promise(() => {})
            }, { timeout: 40, interval: 10 }).then(() => null, (err) => err)
            await flush()
            mock.timers.tick(100) //間隔之等待被拖到整體期限之後才繼續
            await flush()
            assert.equal(sigs.length, 2)
            mock.timers.tick(1)
            await flush()
            assert.equal(sigs[1].aborted, true)
            assert.equal(sigs[1].reason.message, 'pollUntil: 單次判斷超過 0ms 未完成, 已放棄')
            assert.ok(/判斷 2 次/.test((await p).message))
        }
        finally {
            mock.timers.reset()
        }
    })

    it('[WO11] captureStableWithBox 之 scrollTimeoutMs: 0 時目標此刻可見才捲入(操作以 8000 為上限, 不交出 0), 不可見或查詢失敗者不捲入; 大於 0 者照原值且不查可見性', async function() {
        let run = async (scrollTimeoutMs, visible) => {
            let rec = { scrolls: [], tall: [], asked: 0 }
            let loc = {
                first: () => loc,
                count: async () => 1,
                isVisible: async () => {
                    rec.asked++
                    if (visible instanceof Error) {
                        throw visible
                    }
                    return visible
                },
                evaluate: async (fn, arg, o) => {
                    if (arg && arg.mode === 'tall') {
                        rec.tall.push(o.timeout)
                    }
                    return false
                },
                scrollIntoViewIfNeeded: async (o) => {
                    rec.scrolls.push(o.timeout)
                },
                boundingBox: async () => null,
            }
            let page = {
                locator: () => loc,
                waitForTimeout: async () => {},
                mouse: { move: async () => {} },
                evaluate: async (fn, arg) => (arg === undefined ? { vw: 100, vh: 100, sx: 0, sy: 0 } : null),
            }
            //量不到框即拋錯(與本案無關), 捲入發生於其前
            await captureStableWithBox(page, loc, { scrollTimeoutMs, preWaitMs: 0, waitStyles: false, waitScrollIdle: false, coverCheck: 'off', capture: async () => Buffer.alloc(0) }).catch(() => {})
            return rec
        }
        assert.deepEqual(await run(0, true), { scrolls: [8000], tall: [8000], asked: 1 })
        //不可見者不捲入, 亦不量高度(量測會等元素至 8000 毫秒, 且可能印出不會發生之捲入告警)
        assert.deepEqual(await run('0', false), { scrolls: [], tall: [], asked: 1 })
        assert.deepEqual(await run(0, new Error('closed')), { scrolls: [], tall: [], asked: 1 })
        assert.deepEqual(await run(1200, false), { scrolls: [1200], tall: [1200], asked: 0 })
    })

})
