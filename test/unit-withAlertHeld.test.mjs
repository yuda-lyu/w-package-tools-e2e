import vm from 'vm'
import assert from 'assert/strict'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'


//截圖期間停住會自行關閉之提示(withAlertHeld)之單元測試: 以假 page 執行, 不開瀏覽器; 真瀏覽器與真 domAlert 之驗證見 e2e-withAlertHeld
//spec 句(JSDoc): 於同一次頁面檢查內確認提示出現並停住 Date.now → 執行 run → 核對提示仍在(不足即拋錯) → 一律還原時鐘
//假 page 以函數之原始碼重建頁面函數後執行(同 Playwright 之序列化): 用到閉包變數者於此即為 ReferenceError


let SEL = 'div[id^="alt-"]'
let T0 = 1793319707000


//假頁面: els 為 { id, text, parent } 之陣列(皆視為 div); now 為頁面目前時刻; mkEnv(st) 可另給頁面之全域物件
function mkPage(els = [], mkEnv = () => ({})) {
    let st = { els, now: T0, log: [], beforeEval: null, onPoll: null }
    let win = {}
    let clock = { now: () => st.now }
    let nowOrig = clock.now
    let matches = (e) => e.id.startsWith('alt-')
    let sels = (s) => st.log.push(`sel:${s}`)
    let closest = (e, s) => {
        sels(s)
        if (matches(e)) {
            return wrap(e)
        }
        return e.parent ? closest(e.parent, s) : null
    }
    let wrap = (e) => (e ? { innerText: e.text, parentElement: wrap(e.parent), closest: (s) => closest(e, s) } : null)
    let doc = {
        querySelectorAll: (s) => {
            sels(s)
            return st.els.filter(matches).map(wrap)
        },
    }
    let exec = (fn, arg) => vm.runInNewContext(`(${fn})(${JSON.stringify(arg)})`, { document: doc, window: win, Date: clock, ...mkEnv(st) })
    let page = {
        //輪詢至為真; 逾時拋 TimeoutError(以次數代替時間: onPoll 可於每次檢查前改變頁面)
        waitForFunction: async (fn, arg, o) => {
            st.log.push(`wait:${o.timeout}`)
            for (let i = 0; i < 5; i++) {
                if (st.onPoll) {
                    st.onPoll(i)
                }
                if (exec(fn, arg)) {
                    if (st.lateTimeout) {
                        break //頁面已完成檢查而本行程先逾時
                    }
                    return
                }
            }
            throw Object.assign(new Error('Timeout'), { name: 'TimeoutError' })
        },
        evaluate: async (fn, arg) => {
            if (st.beforeEval) {
                st.beforeEval(arg)
            }
            let r = exec(fn, arg)
            return st.twice ? exec(fn, arg) : r //twice: 同一次呼叫重複執行(重複釋放)
        },
    }
    return { page, st, win, clock, isRestored: () => clock.now === nowOrig && Object.keys(win).length === 0 }
}

//domAlert 之結構: 容器與其內之關閉按鈕 id 皆以 alt- 開頭
function mkAlert(i, text) {
    let box = { id: `alt-${i}`, text, parent: null }
    let btn = { id: `alt-${i}c`, text: '', parent: { id: 'x', text, parent: box } }
    return [box, btn]
}


//可由外部放行之 run: started 於 run 開始時完成, run 等到 end(值) 或 fail(錯誤) 才結束
function mkGate() {
    let g = {}
    g.started = new Promise((resolve) => {
        g.onStart = resolve
    })
    g.done = new Promise((resolve, reject) => {
        g.end = resolve
        g.fail = reject
    })
    g.run = () => {
        g.onStart()
        return g.done
    }
    return g
}


describe('unit-withAlertHeld', function() {

    it('[WA1] 提示出現即停住 Date.now, run 期間時刻不前進; 結束後回傳 run 之結果並還原時鐘(頁面不留任何鍵)', async function() {
        let p = mkPage(mkAlert(1, '儲存成功'))
        let seen = []
        let r = await withAlertHeld(p.page, { text: '儲存成功' }, async () => {
            seen.push(p.clock.now())
            p.st.now += 60000
            seen.push(p.clock.now())
            return 'buf'
        })
        assert.equal(r, 'buf')
        assert.deepEqual(seen, [T0, T0], '停住期間時刻不變')
        assert.equal(p.clock.now(), T0 + 60000, '還原後為真實時刻')
        assert.equal(p.isRestored(), true)
    })

    it('[WA2] 尚未出現、文字不符、數量不足者不執行 run 亦不停住時鐘; 出現後才放行; 文字於其中一個提示內即可', async function() {
        let p = mkPage([])
        let atRun = -1
        p.st.onPoll = (i) => {
            assert.equal(p.isRestored(), true, `第 ${i} 次檢查前尚未停住`)
            p.st.els = [[], mkAlert(1, '別的訊息'), mkAlert(1, '儲存成功'), [...mkAlert(1, '別的訊息'), ...mkAlert(2, '儲存成功')], []][i]
            atRun = i
        }
        await withAlertHeld(p.page, { text: '儲存成功', count: 2 }, () => {
            assert.equal(atRun, 3, '第 4 次檢查才同時有 2 個且其一含文字')
        })
        assert.equal(p.isRestored(), true)
    })

    it('[WA3] 逾時: 以固定訊息拋錯(不含 text), 不執行 run; 恰於逾時之際頁面已停住者亦還原', async function() {
        for (let lateTimeout of [false, true]) {
            let p = mkPage(lateTimeout ? mkAlert(1, '機密文字') : [])
            p.st.lateTimeout = lateTimeout
            let nRun = 0
            await assert.rejects(withAlertHeld(p.page, { text: '機密文字', timeout: 1234 }, () => nRun++), { message: 'withAlertHeld: 1234ms 內未出現所需之提示(須同時 1 個, 且其一含 opt.text)' })
            assert.equal(nRun, 0)
            assert.equal(p.isRestored(), true, `lateTimeout=${lateTimeout}`)
        }
    })

    it('[WA4] run 之後提示已關閉、減少、文字已改變者拋錯(不交出該次截圖), 並還原時鐘', async function() {
        let kp = {
            '全部關閉': [[], 0],
            '減少為一個': [mkAlert(1, '儲存成功'), 1],
            '文字已改變': [[...mkAlert(1, 'x'), ...mkAlert(2, 'y')], 0],
        }
        for (let [name, [els, n]] of Object.entries(kp)) {
            let p = mkPage([...mkAlert(1, '儲存成功'), ...mkAlert(2, '其他')])
            await assert.rejects(withAlertHeld(p.page, { text: '儲存成功', count: 2 }, () => {
                p.st.els = els
                return 'buf'
            }), { message: `withAlertHeld: 執行 run 之後提示已關閉或內容已改變(剩 ${n} 個, 應有 2 個)` }, name)
            assert.equal(p.isRestored(), true, name)
        }
    })

    it('[WA5] 提示內另有符合選擇器者(domAlert 之關閉按鈕)不重複計: 一個提示不滿足 count 2', async function() {
        let p = mkPage(mkAlert(1, '儲存成功'))
        await assert.rejects(withAlertHeld(p.page, { text: '儲存成功', count: 2 }, () => {}), /未出現所需之提示/)
        let p2 = mkPage([...mkAlert(1, '儲存成功'), ...mkAlert(2, '儲存成功')])
        assert.equal(await withAlertHeld(p2.page, { text: '儲存成功', count: 2 }, () => 7), 7)
    })

    it('[WA6] run 拋錯: 原錯誤交回並還原時鐘; 還原本身失敗(頁面已關閉)不遮蔽原錯誤, 無其他錯誤時則拋出', async function() {
        let e1 = new Error('capture failed')
        let p = mkPage(mkAlert(1, '儲存成功'))
        await assert.rejects(withAlertHeld(p.page, { text: '儲存成功' }, () => {
            throw e1
        }), (e) => e === e1)
        assert.equal(p.isRestored(), true)
        let closed = new Error('page closed')
        let p2 = mkPage(mkAlert(1, '儲存成功'))
        p2.st.beforeEval = () => {
            throw closed
        }
        await assert.rejects(withAlertHeld(p2.page, { text: '儲存成功' }, () => {
            throw e1
        }), (e) => e === e1)
        let p3 = mkPage(mkAlert(1, '儲存成功'))
        p3.st.beforeEval = (arg) => {
            if (typeof arg === 'string') {
                throw closed //只有還原失敗
            }
        }
        await assert.rejects(withAlertHeld(p3.page, { text: '儲存成功' }, () => {}), (e) => e === closed)
    })

    it('[WA7] 巢狀呼叫: 內層結束後時刻仍停住, 外層結束後才還原為原函數', async function() {
        let p = mkPage(mkAlert(1, '儲存成功'))
        await withAlertHeld(p.page, { text: '儲存成功' }, async () => {
            p.st.now += 1000
            await withAlertHeld(p.page, { text: '儲存' }, () => assert.equal(p.clock.now(), T0))
            p.st.now += 1000
            assert.equal(p.clock.now(), T0, '內層結束後仍停住')
        })
        assert.equal(p.isRestored(), true)
    })

    it('[WA8] 選項: text 必給; 各鍵給了而無效、opt 非一般物件、run 非函數者以固定訊息拒絕, 先於對頁面之任何操作; 預設選擇器與逾時、自訂值原樣交給頁面', async function() {
        let M = (key, desc) => `withAlertHeld: invalid opt.${key}: must be ${desc}`
        let D = { text: 'a non-empty string', count: 'a positive integer', selector: 'a non-empty selector string', timeout: 'a number from 0 to 2147483647' }
        let bads = [
            [undefined, M('text', D.text)],
            [{}, M('text', D.text)],
            [{ text: null }, M('text', D.text)],
            ...['', 5, ['a'], {}].map((v) => [{ text: v }, M('text', D.text)]),
            ...[0, -1, 1.5, 'x', true, Infinity].map((v) => [{ text: 'a', count: v }, M('count', D.count)]),
            ...['', 5, []].map((v) => [{ text: 'a', selector: v }, M('selector', D.selector)]),
            ...[-1, 'x', Infinity, 2147483648].map((v) => [{ text: 'a', timeout: v }, M('timeout', D.timeout)]),
            ...['a', 5, ['a'], new Map()].map((v) => [v, 'withAlertHeld: invalid opt: must be a readable object']),
        ]
        for (let [opt, message] of bads) {
            let p = mkPage(mkAlert(1, 'a'))
            await assert.rejects(withAlertHeld(p.page, opt, () => {}), { message })
            assert.deepEqual(p.st.log, [], '未操作頁面')
        }
        for (let run of [undefined, null, 'x', {}]) {
            let p = mkPage(mkAlert(1, 'a'))
            await assert.rejects(withAlertHeld(p.page, { text: 'a' }, run), { message: 'withAlertHeld: invalid run: must be a function' })
            assert.deepEqual(p.st.log, [])
        }
        let p1 = mkPage(mkAlert(1, 'a'))
        await withAlertHeld(p1.page, { text: 'a', count: null }, () => {})
        assert.deepEqual([p1.st.log[0], [...new Set(p1.st.log.slice(1))]], ['wait:10000', [`sel:${SEL}`]])
        let p2 = mkPage(mkAlert(1, 'a'))
        await withAlertHeld(p2.page, { text: 'a', selector: '.toast', timeout: '3000', count: '1' }, () => {})
        assert.deepEqual([p2.st.log[0], [...new Set(p2.st.log.slice(1))]], ['wait:3000', ['sel:.toast']])
    })

    it('[WA9] 非逾時之等待錯誤(如選擇器語法錯誤、頁面已關閉)原樣交回, 不誤報為提示未出現', async function() {
        let e1 = new Error('Failed to execute querySelectorAll')
        let p = mkPage([])
        p.page.waitForFunction = async () => {
            throw e1
        }
        await assert.rejects(withAlertHeld(p.page, { text: 'a' }, () => {}), (e) => e === e1)
    })

    //spec 句(JSDoc): 同一頁可巢狀或並行呼叫: 第一個停住者使時刻停住, 最後一個結束者才還原
    describe('同一頁之並行呼叫', function() {

        //兩個交錯之呼叫 a(先開始)、b(後開始); first 先結束; ends 為各自之結束方式; 斷言先結束者之後仍停住、後結束者之後才還原
        let interleave = async (first, ends, setup = () => {}) => {
            let p = mkPage([...mkAlert(1, '儲存成功'), ...mkAlert(2, '其他')])
            setup(p)
            let ga = mkGate()
            let gb = mkGate()
            let kp = { a: { g: ga }, b: { g: gb } }
            kp.a.pm = withAlertHeld(p.page, { text: '儲存成功' }, ga.run)
            await ga.started
            p.st.now += 1000
            kp.b.pm = withAlertHeld(p.page, { text: '其他' }, gb.run)
            await gb.started
            assert.equal(p.clock.now(), T0, '後開始者沿用先開始者停住之時刻')
            let second = first === 'a' ? 'b' : 'a'
            let rs = {}
            for (let k of [first, second]) {
                p.st.now += 1000
                ends[k](kp[k].g, p)
                rs[k] = await kp[k].pm.then((v) => v, (e) => e.message)
                if (k === first) {
                    assert.equal(p.clock.now(), T0, '仍有持有者: 時刻須仍停住')
                    assert.equal(Object.keys(p.win).length, 1)
                }
            }
            assert.equal(p.clock.now(), p.st.now, '最後一個結束後時刻恢復前進')
            assert.equal(p.isRestored(), true, '還原為原函數且頁面不留任何鍵')
            return rs
        }
        let ok = { a: (g) => g.end('A'), b: (g) => g.end('B') }

        it('[WA10] 交錯: 先開始者先結束、後開始者先結束, 皆於最後一個結束後才還原為原函數', async function() {
            assert.deepEqual(await interleave('a', ok), { a: 'A', b: 'B' })
            assert.deepEqual(await interleave('b', ok), { a: 'A', b: 'B' })
        })

        it('[WA11] 其中一個之 run 拋錯: 錯誤只交回該呼叫, 另一個照常完成, 最後一個結束後還原(兩種先後 × 先後何者拋錯)', async function() {
            for (let first of ['a', 'b']) {
                assert.deepEqual(await interleave(first, { ...ok, a: (g) => g.fail(new Error('A 失敗')) }), { a: 'A 失敗', b: 'B' })
                assert.deepEqual(await interleave(first, { ...ok, b: (g) => g.fail(new Error('B 失敗')) }), { a: 'A', b: 'B 失敗' })
            }
        })

        it('[WA12] 其中一個於執行後之核對失敗(其提示已關閉): 只有該呼叫拋錯, 另一個照常完成, 最後一個結束後還原', async function() {
            let M = 'withAlertHeld: 執行 run 之後提示已關閉或內容已改變(剩 0 個, 應有 1 個)'
            for (let first of ['a', 'b']) {
                //a 之提示(儲存成功)於 a 結束前關閉, b 之提示(其他)仍在
                assert.deepEqual(await interleave(first, {
                    ...ok,
                    a: (g, p) => {
                        p.st.els = mkAlert(2, '其他')
                        g.end('A')
                    },
                }), { a: M, b: 'B' })
            }
        })

        it('[WA13] 同一持有者重複釋放無作用: 不得替另一個仍在執行之呼叫提前還原', async function() {
            let twice = (p) => {
                p.st.twice = true
            }
            assert.deepEqual(await interleave('a', ok, twice), { a: 'A', b: 'B' })
            assert.deepEqual(await interleave('b', ok, twice), { a: 'A', b: 'B' })
        })

        it('[WA14] 停住期間換頁(頁面狀態消失): 舊頁之持有者釋放時不影響新頁上之停住者', async function() {
            let p = mkPage(mkAlert(1, '儲存成功'))
            let ga = mkGate()
            let gb = mkGate()
            let orig = p.clock.now
            let pa = withAlertHeld(p.page, { text: '儲存成功' }, ga.run)
            await ga.started
            for (let k of Object.keys(p.win)) {
                delete p.win[k] //換頁: 新頁面之全域狀態為空、時鐘正常
            }
            p.clock.now = orig
            p.st.now += 1000
            let pb = withAlertHeld(p.page, { text: '儲存成功' }, gb.run)
            await gb.started
            ga.end('A')
            assert.equal(await pa, 'A')
            p.st.now += 1000
            assert.equal(p.clock.now(), T0 + 1000, '新頁之停住者未結束, 時刻仍停住')
            gb.end('B')
            assert.equal(await pb, 'B')
            assert.equal(p.isRestored(), true)
        })

    })

    //spec 句(JSDoc): 本套件之等待類函數不以頁面之 Date.now 計時, 於 run 內照常成立與逾時
    describe('停住期間之頁面內等待(waitGridIdle、waitColResizeOverlay)', function() {

        //頁面環境: performance.now 照常前進, 每次 setTimeout 使兩個時鐘各前進其毫秒數; 等待次數逾上限即拋錯(永不逾時者不得使測試懸置)
        //  grid: null 為無表格, 否則為取得第 n 次取樣內容之函數; bars: 拖曳分隔條之 opacity 陣列
        let mkWaitPage = ({ grid = null, bars = [] }) => {
            let nWait = 0
            let nSample = 0
            let els = mkAlert(1, '儲存成功')
            let alerts = els.map((e) => ({ innerText: e.text, parentElement: e.parent ? { closest: () => ({}) } : null }))
            let doc = {
                querySelectorAll: (s) => {
                    if (s.includes('alt-')) {
                        return alerts
                    }
                    if (s.includes('col-resize')) {
                        return bars.map((opacity) => ({ opacity }))
                    }
                    return s.includes('.ag-row[row-index') ? [{ getAttribute: () => 'c', innerText: grid(nSample++) }] : [{}]
                },
                querySelector: (s) => {
                    if (s === '.ag-center-cols-viewport' && grid) {
                        return { scrollLeft: 0, scrollTop: 0 }
                    }
                    return null
                },
            }
            return mkPage(els, (st) => {
                st.perf = st.perf ?? 5
                return {
                    document: doc,
                    performance: { now: () => st.perf },
                    getComputedStyle: (b) => b,
                    setTimeout: (fn, ms) => {
                        if (++nWait > 1000) {
                            throw new Error('等待未於期限內結束')
                        }
                        st.perf += ms
                        st.now += ms
                        setImmediate(fn)
                    },
                }
            })
        }

        it('[WA15] waitGridIdle: 停住期間表格靜止滿 stableMs 即放行(不提前), 持續變動者於 timeout 逾時拋錯; 未停住時相同', async function() {
            for (let isHeld of [true, false]) {
                let within = (p, fn) => (isHeld ? withAlertHeld(p.page, { text: '儲存成功' }, fn) : fn())
                let p = mkWaitPage({ grid: () => '固定' })
                await within(p, () => waitGridIdle(p.page, { stableMs: 1000, intervalMs: 100, timeout: 15000 }))
                assert.equal(p.st.perf - 5, 1000, '自第一次取樣起滿 1000ms 才放行')
                let p2 = mkWaitPage({ grid: (n) => `第 ${n} 次` })
                await assert.rejects(within(p2, () => waitGridIdle(p2.page, { stableMs: 1000, intervalMs: 100, timeout: 3000 })), { message: 'waitGridIdle 超過 3000ms 表格仍未靜止' })
                assert.equal(p2.st.perf - 5, 3000)
            }
        })

        it('[WA16] waitColResizeOverlay: 停住期間覆蓋層已就緒即放行, 一直未就緒者於 timeout 後結束而不懸置; 未停住時相同', async function() {
            for (let isHeld of [true, false]) {
                let within = (p, fn) => (isHeld ? withAlertHeld(p.page, { text: '儲存成功' }, fn) : fn())
                let p = mkWaitPage({ bars: ['1', '1'] })
                await within(p, () => waitColResizeOverlay(p.page, { timeout: 2000 }))
                assert.equal(p.st.perf - 5, 0)
                let p2 = mkWaitPage({ bars: ['1', '0.5'] })
                await within(p2, () => waitColResizeOverlay(p2.page, { timeout: 2000 }))
                assert.equal(p2.st.perf - 5, 2000)
            }
        })

    })

})
