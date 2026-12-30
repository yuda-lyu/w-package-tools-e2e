import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import createCdnLocal from '../src/createCdnLocal.mjs'
import { HOST, sha, deferred, makeFixture, startServer, mkCtx, mkBrowser, mkRoute } from './tools/cdnLocalFixture.mjs'


//createCdnLocal 之 routeBrowser 並行呼叫、isRouted 之時點、lookup 之副本、allow 之正則(帳本 sgud/rule/rulebook_cdn_wire.md R-CL-18、R-CL-19)
//  spec 句(JSDoc): 對同一目標並行呼叫者共用同一次掛接, 皆於掛接完成後才 resolve, 掛失敗則皆 reject 且可重試; isRouted 於掛接進行中為 false; lookup 回凍結之副本


let fdTmp = fileURLToPath(new URL('./_tmp/cdnRouteOnce/', import.meta.url))
let fx = makeFixture(3)
let U = HOST + '/pkg-1@1.0.1/dist/f1.js'
let turn = () => new Promise((resolve) => setImmediate(resolve))


describe('createCdnLocal 之並行掛接與對外副本', function() {

    let n = 0
    let cdnOf = async (extra = {}) => {
        let srv = await startServer(fx.bodies)
        let cdn = createCdnLocal({ manifest: fx.manifest, cacheDir: path.join(fdTmp, `c${++n}`), fetch: srv.fetch, retryDelayMs: 10, ...extra })
        try {
            await cdn.ensure()
        }
        finally {
            await srv.close()
        }
        return cdn
    }

    //context 替身, 其 route 等 gate 放行才完成; fail 給了則放行後拒絕
    let gatedCtx = (gate, fail = null) => {
        let ctx = mkCtx()
        let route = ctx.route
        ctx.nRoute = 0
        ctx.route = async (...a) => {
            ctx.nRoute++
            await gate.promise
            if (fail) {
                throw fail
            }
            return route(...a)
        }
        return ctx
    }

    //記下 Promise 是否已有結果
    let watch = (p) => {
        let w = { done: false, err: null }
        w.p = p.then(() => {
            w.done = true
        }, (err) => {
            w.done = true
            w.err = err
        })
        return w
    }

    let settle = async () => {
        for (let i = 0; i < 5; i++) {
            await turn()
        }
    }

    before(function() {
        //先清前次被強制終止者之殘留: 留下之 .lock 會使取用同名資料夾之案一直等待
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('[RO01] context: 並行之 routeBrowser 共用同一次掛接, 皆待掛接完成才 resolve; 進行中 isRouted 為 false, 完成後為 true; 計一次新掛、其餘為重複', async function() {
        let cdn = await cdnOf()
        let gate = deferred()
        let ctx = gatedCtx(gate)
        let ws = [1, 2, 3].map(() => watch(cdn.routeBrowser(ctx)))
        await settle()
        assert.deepEqual(ws.map((w) => w.done), [false, false, false], '掛接未完成前皆未 resolve')
        assert.equal(cdn.isRouted(ctx), false)
        gate.resolve()
        await Promise.all(ws.map((w) => w.p))
        assert.deepEqual(ws.map((w) => w.err), [null, null, null])
        assert.equal(cdn.isRouted(ctx), true)
        assert.equal(ctx.nRoute, 1)
        assert.equal(ctx.routes.length, 1)
        assert.deepEqual(cdn.stats().routed, { calls: 3, attached: 1, repeated: 2, failed: 0 })
        //完成後再呼叫: 不再掛
        await cdn.routeBrowser(ctx)
        assert.equal(ctx.nRoute, 1)
        assert.deepEqual(cdn.stats().routed, { calls: 4, attached: 1, repeated: 3, failed: 0 })
    })

    it('[RO02] browser: 已存在之 context 尚在掛接時, 並行之第二者亦未 resolve、isRouted 為 false; 完成後 close、newContext 只包裝一次', async function() {
        let cdn = await cdnOf()
        let gate = deferred()
        let b = mkBrowser()
        b.made.push(gatedCtx(gate))
        let ws = [1, 2].map(() => watch(cdn.routeBrowser(b)))
        await settle()
        assert.deepEqual(ws.map((w) => w.done), [false, false])
        assert.equal(cdn.isRouted(b), false)
        assert.equal(cdn.isRouted(b.made[0]), false)
        gate.resolve()
        await Promise.all(ws.map((w) => w.p))
        assert.deepEqual([cdn.isRouted(b), cdn.isRouted(b.made[0])], [true, true])
        assert.deepEqual(cdn.stats().routed, { calls: 2, attached: 1, repeated: 1, failed: 0 })
        let c = await b.newContext()
        assert.equal(c.routes.length, 1)
        await c.routes[0][1](mkRoute('https://outside.invalid/x.js'))
        let err = await b.close().then(() => null, (e) => e)
        assert.equal(err && err.code, 'E_CDN_EXTERNAL')
        assert.equal(err.violations.length, 1)
        assert.equal(b.closed, 1)
    })

    it('[RO03] 掛接失敗: 並行者皆以同一錯誤拒絕並各計一次失敗, isRouted 為 false; 其後重試照常掛上', async function() {
        let cdn = await cdnOf()
        let boom = new Error('context closed')
        for (let mk of ['context', 'browser']) {
            let before = cdn.stats().routed
            let gate = deferred()
            let ctx = gatedCtx(gate, boom)
            let target = ctx
            if (mk === 'browser') {
                target = mkBrowser()
                target.made.push(ctx)
            }
            let ws = [1, 2].map(() => watch(cdn.routeBrowser(target)))
            await settle()
            gate.resolve()
            await Promise.all(ws.map((w) => w.p))
            assert.ok(ws.every((w) => w.err === boom), `${mk}: 兩者皆以原錯誤拒絕`)
            assert.equal(cdn.isRouted(target), false, mk)
            let mid = cdn.stats().routed
            assert.deepEqual([mid.calls - before.calls, mid.attached - before.attached, mid.repeated - before.repeated, mid.failed - before.failed], [2, 0, 0, 2], mk)
            //重試: context 恢復可用
            ctx.route = async (pattern, handler) => ctx.routes.push([pattern, handler])
            await cdn.routeBrowser(target)
            assert.equal(cdn.isRouted(target), true, mk)
            assert.equal(ctx.routes.length, 1, mk)
            assert.equal(cdn.stats().routed.attached, before.attached + 1, mk)
        }
    })

    it('[RO04] 並行者之 failOnClose 依先到者', async function() {
        let cdn = await cdnOf()
        let gate = deferred()
        let ctx = gatedCtx(gate)
        let close = ctx.close
        let p1 = cdn.routeBrowser(ctx, { failOnClose: false })
        let p2 = cdn.routeBrowser(ctx)
        gate.resolve()
        await Promise.all([p1, p2])
        assert.ok(ctx.close === close, '先到者為 failOnClose:false, 不包裝 close')
    })

    it('[RO05] lookup 回凍結之副本: 每次為新物件, 改寫不成立; 內容同清單, 其後之供應仍依清單', async function() {
        let cdn = await cdnOf()
        let e = cdn.lookup(U)
        let want = { ...fx.manifest.files[U] }
        assert.deepEqual({ sha256: e.sha256, size: e.size }, { sha256: want.sha256, size: want.size })
        assert.ok(Object.isFrozen(e))
        assert.throws(() => {
            e.sha256 = '0'.repeat(64)
        }, TypeError)
        assert.throws(() => {
            e.type = 'text/plain'
        }, TypeError)
        assert.ok(cdn.lookup(U) !== e, '每次為新副本')
        assert.equal(cdn.lookup('https://outside.invalid/x.js'), null)
        let ctx = mkCtx()
        await cdn.routeBrowser(ctx)
        let r = mkRoute(U)
        await ctx.routes[0][1](r)
        assert.deepEqual(r.calls.map((c) => c[0]), ['fulfill'])
        assert.equal(sha(r.calls[0][1].body), want.sha256)
        assert.equal(r.calls[0][1].headers['content-type'], 'application/javascript; charset=utf-8')
        assert.equal(path.basename(cdn.fileOf(U)).includes(want.sha256), true)
    })

    it('[RO06] allow 之正則: 帶 g 者每次皆放行; 傳入之物件(含 lastIndex)不被改動, 建立後再改動傳入之陣列或物件亦無影響; y 仍只自開頭比對', async function() {
        let g = /api\.example\.test/g
        g.lastIndex = 7
        let y = /https:\/\/start\.example\.test\//y
        y.lastIndex = 5
        let list = [g, y]
        let cdn = await cdnOf({ allow: list })
        list.length = 0
        let ctx = mkCtx()
        await cdn.routeBrowser(ctx)
        let kindOf = async (u) => {
            let r = mkRoute(u)
            await ctx.routes[0][1](r)
            return r.calls[0][0]
        }
        let got = []
        for (let i = 0; i < 3; i++) {
            got.push(await kindOf('https://api.example.test/a'), await kindOf('https://start.example.test/a'))
        }
        assert.deepEqual(got, Array(6).fill('fallback'))
        assert.equal(await kindOf('https://other.example.test/?u=https://start.example.test/'), 'abort', 'y 只自開頭比對, 不因複本而放寬')
        assert.deepEqual([g.lastIndex, y.lastIndex], [7, 5])
    })

    it('[RO07] allow 之正則讀不出旗標者拒絕, 不當成未給', function() {
        let bad = /api/
        Object.defineProperty(bad, 'flags', {
            get: () => {
                throw new Error('unreadable')
            },
        })
        assert.throws(() => createCdnLocal({ manifest: fx.manifest, cacheDir: path.join(fdTmp, 'x'), allow: [bad] }), (err) => /opt\.allow: must be an array of RegExps or functions/.test(err.message))
    })

    it('[RO08] 已個別掛接之 context, 其後掛接所屬之 browser 時不再掛一次', async function() {
        let cdn = await cdnOf()
        let b = mkBrowser()
        let ctx = mkCtx()
        b.made.push(ctx)
        await cdn.routeBrowser(ctx)
        await cdn.routeBrowser(b)
        assert.equal(ctx.routes.length, 1)
        assert.deepEqual([cdn.isRouted(b), cdn.isRouted(ctx)], [true, true])
        assert.deepEqual(cdn.stats().routed, { calls: 2, attached: 2, repeated: 0, failed: 0 })
    })

    //spec 句(JSDoc): browser.close() 於其任一 context 曾有違規時拋 E_CDN_EXTERNAL; 掛失敗者可重試
    describe('同一個 browser 之違規歸同一處, 不論第幾次才掛成', function() {

        let X = 'https://other.example.test/x.js'
        let hit = (ctx, u = X) => ctx.routes[0][1](mkRoute(u))
        let isExternal = (n) => (err) => err.code === 'E_CDN_EXTERNAL' && err.violations.length === n && err.violations.every((v) => v.url === X)
        //第 2 個 context 首次掛接失敗之 browser
        let mkHalf = async (opt = {}) => {
            let cdn = await cdnOf()
            let b = mkBrowser()
            let [c1, c2] = [mkCtx(), mkCtx()]
            b.made.push(c1, c2)
            let route = c2.route
            c2.route = async () => {
                throw new Error('route failed')
            }
            await assert.rejects(cdn.routeBrowser(b, opt), { message: 'route failed' })
            assert.deepEqual([c1.routes.length, c2.routes.length, cdn.isRouted(b)], [1, 0, false], '前提: 第 1 個已掛, 第 2 個未掛')
            c2.route = route
            return { cdn, b, c1, c2 }
        }

        it('[RO09] 首次掛接中途失敗、重試後掛成: 首次已掛成之 context 於重試之前與之後之違規, 皆使 browser.close() 拋 E_CDN_EXTERNAL', async function() {
            for (let when of ['before', 'after', 'both']) {
                let { cdn, b, c1, c2 } = await mkHalf()
                if (when !== 'after') {
                    await hit(c1)
                }
                await cdn.routeBrowser(b)
                assert.deepEqual([c1.routes.length, c2.routes.length], [1, 1], '已掛者不重掛')
                if (when !== 'before') {
                    await hit(c1)
                }
                await assert.rejects(b.close(), isExternal(when === 'both' ? 2 : 1), when)
                assert.equal(b.closed, 1)
                await b.close()
                assert.equal(b.closed, 2, '同一筆違規只拋一次')
            }
        })

        it('[RO10] 各來源之 context(首次掛成、重試掛成、其後新建、先前個別掛接)各有一筆違規: 一次拋出全部, 沒有違規者正常關閉', async function() {
            let { cdn, b, c1, c2 } = await mkHalf()
            let own = mkCtx()
            b.made.push(own)
            await cdn.routeBrowser(own, { failOnClose: false })
            await cdn.routeBrowser(b)
            let c3 = await b.newContext()
            let c4 = (await b.newPage()).context()
            for (let ctx of [c1, c2, own, c3, c4]) {
                assert.equal(ctx.routes.length, 1)
                await hit(ctx)
            }
            await assert.rejects(b.close(), isExternal(5))
            let clean = await mkHalf()
            await clean.cdn.routeBrowser(clean.b)
            await clean.b.close()
            assert.equal(clean.b.closed, 1)
        })

        it('[RO11] 先前個別掛接之 context 自行關閉時已拋出其違規者, 其後 browser.close() 不重複拋出; 不同 browser 之違規互不相混', async function() {
            let cdn = await cdnOf()
            let b = mkBrowser()
            let own = mkCtx()
            b.made.push(own)
            await cdn.routeBrowser(own)
            await cdn.routeBrowser(b)
            await hit(own)
            await assert.rejects(own.close(), isExternal(1))
            await b.close()
            let b2 = mkBrowser()
            let c2 = mkCtx()
            b2.made.push(c2)
            await cdn.routeBrowser(b2)
            let b3 = mkBrowser()
            await cdn.routeBrowser(b3)
            await hit(c2)
            await b3.close()
            await assert.rejects(b2.close(), isExternal(1))
        })

        it('[RO12] 首次掛成之 context 於重試前已關閉(不再列於 contexts())者, 其違規仍使 browser.close() 拋出', async function() {
            let { cdn, b, c1 } = await mkHalf()
            await hit(c1)
            b.made.length = 0
            await cdn.routeBrowser(b)
            await assert.rejects(b.close(), isExternal(1))
        })

        it('[RO12b] 先前個別掛接之 context, 於 browser 首次掛接失敗後、重試前已關閉者, 其違規仍使 browser.close() 拋出; 並行掛接時亦由 browser.close() 拋出', async function() {
            let cdn = await cdnOf()
            let b = mkBrowser()
            let [own, bad] = [mkCtx(), mkCtx()]
            b.made.push(own, bad)
            await cdn.routeBrowser(own, { failOnClose: false })
            let route = bad.route
            bad.route = async () => {
                throw new Error('route failed')
            }
            await assert.rejects(cdn.routeBrowser(b), /route failed/)
            await hit(own)
            b.made.splice(0, 1)
            bad.route = route
            await cdn.routeBrowser(b)
            await assert.rejects(b.close(), isExternal(1))
            //browser 掛接途中再以其 context 呼叫: 等同一次掛接, 該 context 之 close() 不另檢查, 違規不遺失
            let gate = deferred()
            let b2 = mkBrowser()
            let ctx = gatedCtx(gate)
            b2.made.push(ctx)
            let ps = [cdn.routeBrowser(b2)]
            await settle()
            ps.push(cdn.routeBrowser(ctx))
            gate.resolve()
            await Promise.all(ps)
            await hit(ctx)
            await ctx.close()
            await assert.rejects(b2.close(), isExternal(1))
        })

        //spec 句(JSDoc): browser 掛接一開始即含其當下全部 context; 其間再以該 context 呼叫者不另檢查其 close(), 違規由 browser.close() 拋出
        it('[RO14] browser 掛接途中以尚未輪到之 context 呼叫: 併入同一次掛接(完成前不 resolve, 只掛一次), 其 close() 不拋, 違規依發生先後由 browser.close() 拋出', async function() {
            let cdn = await cdnOf()
            let b = mkBrowser()
            let gate = deferred()
            let gate2 = deferred()
            let [c1, c2, c3] = [gatedCtx(gate), gatedCtx(gate2), mkCtx()]
            b.made.push(c1, c2, c3)
            let wb = watch(cdn.routeBrowser(b))
            let w2 = watch(cdn.routeBrowser(c2))
            let w3 = watch(cdn.routeBrowser(c3, { failOnClose: true }))
            await settle()
            assert.deepEqual([wb.done, w2.done, w3.done, c1.nRoute, c2.nRoute, c3.routes.length], [false, false, false, 1, 0, 0], '前提: 尚停在第 1 個')
            assert.deepEqual([b, c1, c2, c3].map((t) => cdn.isRouted(t)), [false, false, false, false])
            gate.resolve()
            await settle()
            assert.deepEqual([wb.done, w2.done, w3.done, c2.nRoute], [false, false, false, 1], '輪到第 2 個')
            gate2.resolve()
            await Promise.all([wb.p, w2.p, w3.p])
            assert.deepEqual([wb.err, w2.err, w3.err], [null, null, null])
            assert.deepEqual([c1, c2, c3].map((c) => c.routes.length), [1, 1, 1])
            assert.deepEqual(cdn.stats().routed, { calls: 3, attached: 1, repeated: 2, failed: 0 })
            let us = [[c3, 'n1'], [c2, 'n2'], [c1, 'n3'], [c3, 'n4']].map(([c, s]) => [c, `https://other.example.test/${s}.js`])
            for (let [c, u] of us) {
                await hit(c, u)
            }
            await c2.close()
            await c3.close()
            assert.deepEqual([c2.closed, c3.closed], [1, 1])
            await assert.rejects(b.close(), (err) => {
                assert.equal(err.code, 'E_CDN_EXTERNAL')
                assert.deepEqual(err.violations.map((v) => v.url), us.map(([, u]) => u))
                return true
            })
        })

        it('[RO15] 掛接中途失敗: 尚未輪到而已併入者以同一錯誤拒絕, 登記一併撤回——其後個別掛接者自成一處(close() 自行拋出), 重試 browser 亦照常; 沒有併入者時不留未處理之拒絕', async function() {
            let unhandled = []
            let onUnhandled = (err) => unhandled.push(err)
            process.on('unhandledRejection', onUnhandled)
            try {
                for (let join of [true, false]) {
                    let cdn = await cdnOf()
                    let b = mkBrowser()
                    let gate = deferred()
                    let boom = new Error('route failed')
                    let c1 = gatedCtx(gate, boom)
                    let [c2, c3] = [mkCtx(), mkCtx()]
                    b.made.push(c1, c2, c3)
                    let wb = watch(cdn.routeBrowser(b))
                    let w2 = join ? watch(cdn.routeBrowser(c2)) : null
                    await settle()
                    gate.resolve()
                    await wb.p
                    await settle()
                    assert.ok(wb.err === boom)
                    if (join) {
                        assert.ok(w2.err === boom, '併入者之錯誤同 browser 者')
                        assert.deepEqual(cdn.stats().routed, { calls: 2, attached: 0, repeated: 0, failed: 2 })
                    }
                    assert.deepEqual([b, c1, c2, c3].map((t) => cdn.isRouted(t)), [false, false, false, false])
                    assert.deepEqual([c2.routes.length, c3.routes.length], [0, 0], '未輪到者未掛')
                    await cdn.routeBrowser(c2)
                    await hit(c2)
                    await assert.rejects(c2.close(), isExternal(1), '撤回後個別掛接者, 其 close() 自行檢查')
                    c1.route = async (...a) => c1.routes.push(a)
                    await cdn.routeBrowser(b)
                    assert.deepEqual([c1, c2, c3].map((c) => c.routes.length), [1, 1, 1])
                    await hit(c3)
                    await c3.close()
                    await assert.rejects(b.close(), isExternal(1))
                }
                assert.deepEqual(unhandled, [])
            }
            finally {
                process.off('unhandledRejection', onUnhandled)
            }
        })

        it('[RO16] 掛接 browser 之前已個別掛接或正在個別掛接之 context 不在此限: 其 close() 仍自行檢查; 只掛一次', async function() {
            for (let state of ['done', 'doing']) {
                let cdn = await cdnOf()
                let b = mkBrowser()
                let gate = deferred()
                let own = gatedCtx(gate)
                b.made.push(own)
                let w = watch(cdn.routeBrowser(own))
                if (state === 'done') {
                    gate.resolve()
                    await w.p
                }
                let wb = watch(cdn.routeBrowser(b))
                await settle()
                assert.equal(wb.done, state === 'done', state)
                gate.resolve()
                await Promise.all([w.p, wb.p])
                assert.deepEqual([w.err, wb.err, own.nRoute], [null, null, 1], state)
                await hit(own)
                await assert.rejects(own.close(), isExternal(1), state)
                await b.close()
            }
        })

        //spec 句(README §5): 重試所含之已關閉 context 只限第一次呼叫當下仍開著者
        it('[RO17] 先前個別掛接之 context 於第一次 routeBrowser(browser) 之前已關閉者: 其違規不由 browser.close() 拋出, 仍列於 getViolations()', async function() {
            let cdn = await cdnOf()
            let own = mkCtx()
            await cdn.routeBrowser(own, { failOnClose: false })
            await hit(own)
            await own.close()
            let b = mkBrowser()
            let bad = mkCtx()
            let route = bad.route
            bad.route = async () => {
                throw new Error('route failed')
            }
            b.made.push(bad)
            await assert.rejects(cdn.routeBrowser(b), /route failed/)
            bad.route = route
            await cdn.routeBrowser(b)
            await b.close()
            assert.equal(b.closed, 1)
            assert.deepEqual(cdn.getViolations().map((v) => v.url), [X])
        })

        it('[RO13] 多個 context 之違規依發生先後列出; newPage 不經 newContext 而自建 context 者, 於掛接完成後才交出', async function() {
            let cdn = await cdnOf()
            let b = mkBrowser()
            let [c1, c3] = [mkCtx(), mkCtx()]
            b.made.push(c1)
            let route = c3.route
            c3.route = async (...a) => {
                await new Promise((resolve) => setImmediate(resolve))
                return route(...a)
            }
            b.newPage = async () => {
                b.made.push(c3)
                return { context: () => c3 }
            }
            await cdn.routeBrowser(b)
            let c2 = await b.newContext()
            await b.newPage()
            assert.equal(c3.routes.length, 1)
            let seq = [c1, c2, c3, c1, c2, c3].map((ctx, i) => [ctx, `https://other.example.test/${i}.js`])
            for (let [ctx, u] of seq) {
                await hit(ctx, u)
            }
            let err = await b.close().then(() => null, (e) => e)
            assert.deepEqual(err.violations.map((v) => v.url), seq.map(([, u]) => u))
        })

    })

})
