import assert from 'assert'
import path from 'path'
import { fileURLToPath } from 'url'
import wpw from 'w-playwright'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import launchBrowser from '../src/launchBrowser.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import { makeFixture, mkCtx, mkBrowser, mkRoute, deferred } from './tools/cdnLocalFixture.mjs'


//規則帳本 sgud/rule/rulebook_cdn_wire.md R-CL-17(I1～I10): createCdnLocal 之安裝輔助 install、suspendInstall 與 stats().routed／installed
//  以替身 wpw(只實作 onBrowserCreated，記錄註冊與還原)與 Playwright 替身(mkBrowser／mkCtx)驗證，不起瀏覽器、不連網；真 w-playwright 與真瀏覽器見 e2e-createCdnLocal [CE19]
//  install 為模組層單一安裝(同一行程只容許一個實例)：每案皆於 afterEach 還原並探測無殘留，免連累其後之案例

let fdTmp = fileURLToPath(new URL('./_tmp/cdnInstall/', import.meta.url)) //只作為 cacheDir 之名稱(本檔不呼叫 ensure，不建立該夾)
let n = 0
let origFetch = globalThis.fetch
let ZEROS = { calls: 0, attached: 0, repeated: 0, failed: 0 }


//wpw 替身: onBrowserCreated(hook) 記錄註冊(含 this)並回傳還原函數; launch(browser) 模擬 w-playwright 啟動後對最終回傳之瀏覽器依序套當下已註冊之鉤子
let mkWpw = () => {
    let w = { hooks: [], registered: 0, removed: 0, thisSeen: [], fetchAtRegister: [] }
    w.onBrowserCreated = function(hook) {
        w.thisSeen.push(this)
        w.fetchAtRegister.push(globalThis.fetch === origFetch)
        let entry = { hook }
        w.hooks.push(entry)
        w.registered++
        return () => {
            w.removed++
            let i = w.hooks.indexOf(entry)
            if (i >= 0) {
                w.hooks.splice(i, 1)
            }
        }
    }
    w.launch = async (browser = mkBrowser()) => {
        for (let e of w.hooks.slice()) {
            await e.hook(browser, { fn: 'launchChromium', kind: 'browser' })
        }
        return browser
    }
    return w
}

//攔 console.error: 回傳 { lines, off }
let hookErr = () => {
    let lines = []
    let orig = console.error
    console.error = (...a) => lines.push(a.join(' '))
    return {
        lines,
        off: () => {
            console.error = orig
        }
    }
}

let isArg = (err) => !!err && err.code === 'E_CDN_ARG'

let patched = () => globalThis.fetch !== origFetch


describe('unit-cdnInstall', function() {
    let fx = makeFixture(2)
    let live = [] //本案安裝之還原函數(afterEach 一律呼叫，還原函數可重複呼叫)
    let mkCdn = (extra = {}) => createCdnLocal({ manifest: fx.manifest, cacheDir: path.join(fdTmp, `c-${++n}`), ...extra })
    let track = (r) => {
        live.push(r)
        return r
    }

    afterEach(function() {
        for (let r of live.splice(0)) {
            r()
        }
        assert.strictEqual(globalThis.fetch, origFetch, '案後全域 fetch 須已還原')
        //探測無殘留之安裝(模組層狀態): 殘留者使此處之安裝拋錯，歸咎於留下殘留之該案
        let probe = mkCdn().install({ wpw: mkWpw() })
        probe()
    })


    describe('I1 install(opt)：同步、必給 wpw、無效即拋錯', function() {

        it('[IN01] 同步執行並回傳還原函數; wpw 之 onBrowserCreated 以 wpw 為 this 呼叫、只讀一次; 鉤子已註冊一份', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r = cdn.install({ wpw: w })
            track(r)
            assert.strictEqual(typeof r, 'function', '同步回傳還原函數(不是 Promise)')
            assert.strictEqual(w.registered, 1)
            assert.strictEqual(w.thisSeen[0], w, 'onBrowserCreated 以 wpw 為 this')
            assert.strictEqual(cdn.stats().installed, true)

            //檢測之值即使用之值: onBrowserCreated 之存取器只讀一次, 呼叫者即該次讀到之函數
            let w2 = mkWpw()
            let first = w2.onBrowserCreated
            let reads = 0
            let w3 = {
                get onBrowserCreated() {
                    reads++
                    return reads === 1
                        ? first.bind(w2)
                        : () => {
                            throw new Error('第二次讀取之函數不得被使用')
                        }
                },
            }
            r()
            let r3 = track(cdn.install({ wpw: w3 }))
            assert.strictEqual(reads, 1)
            assert.strictEqual(w2.registered, 1)
            r3()
        })

        it('[IN02] opt 未給或非一般物件、wpw 缺或無效(含存取器拋錯、onBrowserCreated 非函數、wpw 為函數)一律拋 E_CDN_ARG, 不靜默不掛、不改變狀態', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            class X {}
            let optBad = [[undefined, 'invalid opt.wpw'], [null, 'invalid opt.wpw'], [{}, 'invalid opt.wpw'], [[], 'readable object'], [5, 'readable object'], ['x', 'readable object'], [() => {}, 'readable object'], [new X(), 'readable object'], [new Map(), 'readable object']]
            for (let [o, msg] of optBad) {
                assert.throws(() => cdn.install(o), (err) => isArg(err) && err.message.includes(msg), String(o))
            }
            let fnWpw = Object.assign(() => {}, { onBrowserCreated: () => () => {} })
            let wpwBad = [null, 5, 'wpw', true, {}, { onBrowserCreated: 'x' }, { onBrowserCreated: null }, { onBrowserCreated: {} }, fnWpw,
                {
                    get onBrowserCreated() {
                        throw new Error('boom')
                    }
                }]
            for (let v of wpwBad) {
                assert.throws(() => cdn.install({ wpw: v }), (err) => isArg(err) && err.message.includes('invalid opt.wpw'), String(v))
            }
            assert.throws(() => cdn.install({
                get wpw() {
                    throw new Error('boom')
                }
            }), (err) => isArg(err) && err.message.includes('invalid opt.wpw'))
            assert.strictEqual(cdn.stats().installed, false)
            assert.strictEqual(w.registered, 0)
            assert.strictEqual(patched(), false)

            //onBrowserCreated 未回傳還原函數: 拋錯、不成為已安裝(且不占用單一安裝之名額)
            let wBad = { onBrowserCreated: () => undefined }
            assert.throws(() => cdn.install({ wpw: wBad }), (err) => isArg(err) && err.message.includes('restore function'))
            assert.strictEqual(cdn.stats().installed, false)
            track(cdn.install({ wpw: w }))
            assert.strictEqual(cdn.stats().installed, true)
        })

        it('[IN02b] 非一般物件之 opt 之錯誤訊息為 V4 詞彙 (invalid opt: must be a readable object)', function() {
            let cdn = mkCdn()
            assert.throws(() => cdn.install([]), (err) => isArg(err) && err.message === 'createCdnLocal: invalid opt: must be a readable object')
            assert.throws(() => cdn.install({}), (err) => isArg(err) && err.message === 'createCdnLocal: invalid opt.wpw: must be an object with an onBrowserCreated function')
            assert.throws(() => cdn.install({ wpw: { onBrowserCreated: 1 } }), (err) => isArg(err) && err.message === 'createCdnLocal: invalid opt.wpw: must be an object with an onBrowserCreated function')
        })

        it('[IN02c] patchFetch、failOnClose 於入口快照(V4 之讀取時點): wpw.onBrowserCreated 之存取器於被讀取時改寫 opt, 不影響已快照之兩鍵', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let o = {
                patchFetch: false,
                failOnClose: true,
                wpw: {
                    get onBrowserCreated() {
                        o.patchFetch = true //讀 wpw 期間改寫 opt: 入口已快照之鍵不受影響
                        o.failOnClose = false
                        return w.onBrowserCreated.bind(w)
                    },
                },
            }
            track(cdn.install(o))
            assert.strictEqual(o.patchFetch, true, '探針: 存取器確已改寫 opt')
            assert.strictEqual(patched(), false, 'patchFetch 取入口之 false(未攔 fetch)')
            let b = mkBrowser()
            let orig = b.close
            await w.launch(b)
            assert.notStrictEqual(b.close, orig, 'failOnClose 取入口之 true(包裝 close)')
            assert.strictEqual(cdn.stats().installed, true)
        })

        it('[IN02d] opt.debug 為 true 時 install 之 patchFetch、failOnClose 與 routeBrowser 之 failOnClose 無效者以固定詞彙警告(含 tag、鍵、說明與預設值描述, 不含輸入值)', async function() {
            getOptReader.resetWarned() //同一 tag、鍵每個行程只警告一次: 先清, 並於案後再清, 不影響其他檔之警告斷言
            try {
                let cdn = mkCdn()
                let logs = []
                let funLog = (m) => logs.push(String(m))
                let r = track(cdn.install({ wpw: mkWpw(), patchFetch: 'S3NT1N3L', failOnClose: 'S3NT1N3L', debug: true, funLog }))
                r()
                await cdn.routeBrowser(mkCtx(), { failOnClose: 'S3NT1N3L', debug: true, funLog })
                assert.deepStrictEqual(logs, [
                    '[w-package-tools-e2e createCdnLocal.install] invalid opt.patchFetch: must be a boolean, using default false',
                    '[w-package-tools-e2e createCdnLocal.install] invalid opt.failOnClose: must be a boolean, using default true',
                    '[w-package-tools-e2e createCdnLocal.routeBrowser] invalid opt.failOnClose: must be a boolean, using default true',
                ])
                assert.ok(logs.every((l) => !l.includes('S3NT1N3L')), '警告不得回顯輸入值')
            }
            finally {
                getOptReader.resetWarned()
            }
        })

    })


    describe('I2 patchFetch、failOnClose 選項', function() {

        it('[IN03] patchFetch 預設 false(不動 fetch)、true 時攔 Node 端 fetch(清單外拋 E_CDN_EXTERNAL); 非布林視為未給(false)', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r = track(cdn.install({ wpw: w }))
            assert.strictEqual(patched(), false, '預設不攔 fetch')
            r()
            for (let v of ['true', 1, {}, [], null, undefined]) {
                let rv = track(cdn.install({ wpw: w, patchFetch: v }))
                assert.strictEqual(patched(), false, `非布林 ${JSON.stringify(v)} 視為未給`)
                rv()
            }
            let r2 = track(cdn.install({ wpw: w, patchFetch: true }))
            assert.strictEqual(patched(), true)
            await assert.rejects(() => fetch('https://example.invalid/x.js'), (err) => err.code === 'E_CDN_EXTERNAL')
            assert.strictEqual(cdn.stats().violations, 1)
            r2()
            assert.strictEqual(patched(), false)
        })

        it('[IN04] failOnClose 傳給 routeBrowser: 預設 true(close 於有違規時拋 E_CDN_EXTERNAL)、false 不包裝 close; 非布林視為未給(true)', async function() {
            let viol = async (b) => {
                let ctx = await b.newContext()
                await ctx.routes[0][1](mkRoute('https://example.invalid/z.js')) //清單外之請求: 記違規
            }
            for (let [o, wrapped] of [[{}, true], [{ failOnClose: true }, true], [{ failOnClose: false }, false], [{ failOnClose: 'no' }, true], [{ failOnClose: 0 }, true], [{ failOnClose: null }, true]]) {
                let cdn = mkCdn()
                let w = mkWpw()
                let r = track(cdn.install({ wpw: w, ...o }))
                let b = mkBrowser()
                let orig = b.close
                await w.launch(b)
                assert.strictEqual(b.close !== orig, wrapped, JSON.stringify(o))
                await viol(b)
                if (wrapped) {
                    await assert.rejects(() => b.close(), (err) => err.code === 'E_CDN_EXTERNAL', JSON.stringify(o))
                }
                else {
                    await b.close()
                }
                assert.strictEqual(b.closed, 1)
                r()
            }
        })

    })


    describe('I3 次序與撤回: 先掛鉤子、後攔 fetch; 後者拋錯時撤回前者', function() {

        it('[IN05] 鉤子先於 fetch 補丁安裝(註冊鉤子當下 fetch 尚未被攔)', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            track(cdn.install({ wpw: w, patchFetch: true }))
            assert.deepStrictEqual(w.fetchAtRegister, [true])
            assert.strictEqual(patched(), true)
        })

        it('[IN06] 攔 fetch 拋錯: 已掛之鉤子被撤回、狀態回到未安裝(不占名額)、原錯誤原樣拋出; 其後可重試', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let desc = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
            Object.defineProperty(globalThis, 'fetch', { ...desc, writable: false }) //嚴格模式下賦值拋 TypeError
            try {
                assert.throws(() => cdn.install({ wpw: w, patchFetch: true }), (err) => err instanceof TypeError && err.code === undefined && /fetch/.test(err.message))
                assert.deepStrictEqual([w.registered, w.removed, w.hooks.length], [1, 1, 0], '鉤子已撤回')
                assert.strictEqual(cdn.stats().installed, false)
                //未占用單一安裝之名額
                let other = mkCdn()
                other.install({ wpw: mkWpw() })()
            }
            finally {
                Object.defineProperty(globalThis, 'fetch', desc)
            }
            let r = track(cdn.install({ wpw: w, patchFetch: true }))
            assert.deepStrictEqual([w.registered, w.hooks.length, patched(), cdn.stats().installed], [2, 1, true, true], '重試成功')
            r()
        })

        it('[IN07] 撤回鉤子時還原函數拋錯: 不蓋掉原錯誤, 失敗印到 stderr', function() {
            let cdn = mkCdn()
            let w = {
                onBrowserCreated: () => () => {
                    throw new Error('unhook failed')
                }
            }
            let desc = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
            Object.defineProperty(globalThis, 'fetch', { ...desc, writable: false })
            let h = hookErr()
            try {
                assert.throws(() => cdn.install({ wpw: w, patchFetch: true }), (err) => err instanceof TypeError)
            }
            finally {
                h.off()
                Object.defineProperty(globalThis, 'fetch', desc)
            }
            assert.strictEqual(h.lines.length, 1)
            assert.ok(/createCdnLocal\.install: 還原失敗: .*unhook failed/.test(h.lines[0]), h.lines[0])
            assert.strictEqual(cdn.stats().installed, false)
        })

    })


    describe('I4 冪等', function() {

        it('[IN08] 已安裝而以相同 wpw、patchFetch、failOnClose 再呼叫: 回傳同一個 restore, 不重複掛(含非布林正規化後相同者)', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r = track(cdn.install({ wpw: w, patchFetch: true, failOnClose: false }))
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: true, failOnClose: false }), r)
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: true, failOnClose: false, extra: 1 }), r, '其餘鍵不影響')
            assert.deepStrictEqual([w.registered, w.hooks.length], [1, 1])
            r()
            let r2 = track(cdn.install({ wpw: w }))
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: 'x', failOnClose: 'y' }), r2, '非布林視為未給, 與預設相同')
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: false, failOnClose: true }), r2)
            assert.strictEqual(w.registered, 2)
        })

        it('[IN09] 三者任一不同(wpw、patchFetch、failOnClose)拋 E_CDN_ARG, 現有安裝不變', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let w2 = mkWpw()
            let r = track(cdn.install({ wpw: w, patchFetch: true, failOnClose: true }))
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: true }), r, '省略 failOnClose 即預設 true, 與現有相同')
            let diffs = { wpw: { wpw: w2, patchFetch: true, failOnClose: true }, patchFetch: { wpw: w, patchFetch: false, failOnClose: true }, failOnClose: { wpw: w, patchFetch: true, failOnClose: false }, 預設: { wpw: w } }
            for (let [k, o] of Object.entries(diffs)) {
                assert.throws(() => cdn.install(o), (err) => isArg(err) && /different opt/.test(err.message), k)
            }
            assert.deepStrictEqual([w.registered, w.hooks.length, w2.registered, patched(), cdn.stats().installed], [1, 1, 0, true, true])
            r()
            assert.deepStrictEqual([w.hooks.length, patched()], [0, false], '現有安裝之 restore 仍有效')
        })

    })


    describe('I5 restore', function() {

        it('[IN10] restore 撤回全部項目(鉤子、fetch 補丁); 重複呼叫無作用; 還原後可再 install; 舊 restore 對其後之新安裝無作用', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r1 = track(cdn.install({ wpw: w, patchFetch: true }))
            assert.deepStrictEqual([w.hooks.length, patched()], [1, true])
            r1()
            assert.deepStrictEqual([w.hooks.length, w.removed, patched(), cdn.stats().installed], [0, 1, false, false])
            r1()
            assert.strictEqual(w.removed, 1, '重複呼叫無作用')

            let r2 = track(cdn.install({ wpw: w, patchFetch: true }))
            assert.notStrictEqual(r2, r1, '還原後再安裝為新的一份')
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])
            r1()
            assert.deepStrictEqual([w.hooks.length, w.removed, patched(), cdn.stats().installed], [1, 1, true, true], '舊 restore 對新安裝無作用')
            r2()
            assert.deepStrictEqual([w.hooks.length, w.removed, patched(), cdn.stats().installed], [0, 2, false, false])
        })

        it('[IN11] patchFetch 未給時 restore 不動 fetch(含使用端自己另行補丁者); 還原函數拋錯不拋出、不跳過其餘項目、狀態仍清除', function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let mine = track(cdn.patchFetch()) //使用端自行補丁
            let r = track(cdn.install({ wpw: w }))
            r()
            assert.strictEqual(patched(), true, '未要求 patchFetch 之安裝不還原使用端之補丁')
            mine()

            //還原鉤子拋錯: restore 不拋、fetch 補丁仍被還原、可重新安裝
            let boomW = {
                onBrowserCreated: () => () => {
                    throw new Error('unhook failed')
                }
            }
            let r2 = cdn.install({ wpw: boomW, patchFetch: true })
            let h = hookErr()
            try {
                assert.doesNotThrow(() => r2())
            }
            finally {
                h.off()
            }
            assert.strictEqual(h.lines.length, 1)
            assert.ok(/還原失敗/.test(h.lines[0]), h.lines[0])
            assert.deepStrictEqual([patched(), cdn.stats().installed], [false, false])
            track(cdn.install({ wpw: w }))
        })

    })


    describe('I6 鉤子: routeBrowser＋isRouted 斷言, 失敗處置與 routeLaunch 共用', function() {

        it('[IN12] 鉤子對啟動後之瀏覽器(browser 與持久 context)掛路由, 其後建立之 context 亦掛; 不改變 target', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            track(cdn.install({ wpw: w }))
            let b = mkBrowser()
            assert.strictEqual(await w.launch(b), b)
            assert.strictEqual(cdn.isRouted(b), true)
            await b.newContext()
            assert.strictEqual(b.made[0].routes.length, 1)
            let ctx = mkCtx()
            await w.launch(ctx)
            assert.strictEqual(cdn.isRouted(ctx), true)
            assert.strictEqual(ctx.routes.length, 1)
        })

        it('[IN13] 掛路由失敗: 發 route-launch-failed 事件、遮蔽後之原因印到 stderr(前綴 install)、原錯誤原樣拋出, 鉤子內不關閉瀏覽器(對照 routeLaunch 關閉)', async function() {
            let events = []
            let cdn = mkCdn({ onTrace: (e) => events.push(e) })
            let w = mkWpw()
            track(cdn.install({ wpw: w }))
            let secret = 'https://x.invalid/a.js?token=SECRETVALUE123&pq=PLAINVALUE456'
            let boom = Object.assign(new Error('route failed ' + secret), { code: 'E_BOOM' })
            let mkBad = async () => {
                let b = mkBrowser()
                let bad = await b.newContext()
                bad.route = async () => {
                    throw boom
                }
                return b
            }
            let h = hookErr()
            try {
                let b = await mkBad()
                await assert.rejects(() => w.launch(b), (err) => err === boom)
                assert.strictEqual(b.closed, 0, '關閉瀏覽器由 w-playwright 負責, 鉤子內不關')
                assert.strictEqual(cdn.isRouted(b), false)
                assert.deepStrictEqual(events.filter((e) => e.type === 'route-launch-failed').map((e) => e.code), ['E_BOOM'])
                assert.strictEqual(h.lines.length, 1)
                assert.ok(/^createCdnLocal\.install: 掛路由失敗\(code E_BOOM\)/.test(h.lines[0]), h.lines[0])
                assert.ok(h.lines[0].endsWith(': route failed https://x.invalid/a.js'), '網址只留來源與路徑: ' + h.lines[0])

                //同一處置之另一呼叫端 routeLaunch: 前綴為 routeLaunch、且另關閉瀏覽器
                let b2 = await mkBad()
                await assert.rejects(() => cdn.routeLaunch(async () => b2), (err) => err === boom)
                assert.strictEqual(b2.closed, 1)
                assert.strictEqual(h.lines.length, 2)
                assert.ok(/^createCdnLocal\.routeLaunch: 掛路由失敗\(code E_BOOM\)/.test(h.lines[1]), h.lines[1])
                assert.deepStrictEqual(events.filter((e) => e.type === 'route-launch-failed').map((e) => e.code), ['E_BOOM', 'E_BOOM'])
            }
            finally {
                h.off()
            }
        })

        it('[IN14] 非 Playwright 物件(測試用假瀏覽器): 鉤子拋 E_CDN_ARG 並同樣處置(事件、stderr)', async function() {
            let events = []
            let cdn = mkCdn({ onTrace: (e) => events.push(e) })
            let w = mkWpw()
            track(cdn.install({ wpw: w }))
            let h = hookErr()
            try {
                await assert.rejects(() => w.launch({}), isArg)
            }
            finally {
                h.off()
            }
            assert.deepStrictEqual(events.filter((e) => e.type === 'route-launch-failed').map((e) => e.code), ['E_CDN_ARG'])
            assert.strictEqual(h.lines.length, 1)
            assert.ok(/install: 掛路由失敗\(code E_CDN_ARG\)/.test(h.lines[0]), h.lines[0])
        })

        it('[IN15] 掛完而 isRouted 為假(page 之 context() 每次回不同物件): 鉤子與 routeLaunch 皆拋 E_CDN_ROUTE 並同樣處置', async function() {
            let events = []
            let cdn = mkCdn({ onTrace: (e) => events.push(e) })
            let w = mkWpw()
            track(cdn.install({ wpw: w }))
            let mkPage = () => ({ route: async () => {}, context: () => mkCtx() })
            let h = hookErr()
            try {
                await assert.rejects(() => w.launch(mkPage()), (err) => err.code === 'E_CDN_ROUTE')
                await assert.rejects(() => cdn.routeLaunch(async () => mkPage()), (err) => err.code === 'E_CDN_ROUTE')
            }
            finally {
                h.off()
            }
            assert.deepStrictEqual(events.filter((e) => e.type === 'route-launch-failed').map((e) => e.code), ['E_CDN_ROUTE', 'E_CDN_ROUTE'])
            assert.strictEqual(h.lines.length, 2)
        })

    })


    describe('I7 同一行程只容許一個實例安裝', function() {

        it('[IN16] 另一實例已安裝時 install 拋 E_CDN_ARG(不論選項同或異), 不掛任何鉤子; restore 後釋出', function() {
            let a = mkCdn()
            let b = mkCdn()
            let w = mkWpw()
            let ra = track(a.install({ wpw: w }))
            for (let o of [{ wpw: w }, { wpw: mkWpw(), patchFetch: true }]) {
                assert.throws(() => b.install(o), (err) => isArg(err) && /another createCdnLocal instance/.test(err.message))
            }
            assert.deepStrictEqual([w.registered, w.hooks.length, patched(), b.stats().installed, a.stats().installed], [1, 1, false, false, true], '同一瀏覽器不被兩個實例各包一層')
            ra()
            let rb = track(b.install({ wpw: w }))
            assert.strictEqual(b.stats().installed, true)
            assert.throws(() => a.install({ wpw: w }), isArg, '名額轉由 b 持有')
            rb()
            track(a.install({ wpw: w }))
        })

        it('[IN17] 未安裝實例之(舊)restore 不釋出他實例持有之名額', function() {
            let a = mkCdn()
            let b = mkCdn()
            let w = mkWpw()
            let ra = a.install({ wpw: w })
            ra()
            track(b.install({ wpw: w }))
            ra()
            assert.throws(() => a.install({ wpw: w }), isArg, 'a 之舊 restore 不得釋出 b 之名額')
            assert.strictEqual(b.stats().installed, true)
        })

        it('[IN18] 實例於暫停期間釋出名額: 另一實例可安裝並於 fn 內還原, 復裝成功', async function() {
            let a = mkCdn()
            let b = mkCdn()
            let w = mkWpw()
            let ra = track(a.install({ wpw: w, patchFetch: true }))
            await a.suspendInstall(async () => {
                let rb = track(b.install({ wpw: w }))
                assert.strictEqual(w.hooks.length, 1, '暫停期間只有 b 之鉤子')
                rb()
            })
            assert.deepStrictEqual([a.stats().installed, b.stats().installed, w.hooks.length, patched()], [true, false, 1, true])
            ra()
        })

    })


    describe('I8 suspendInstall(fn)', function() {

        it('[IN19] 非同步; fn 執行期間撤回鉤子與 fetch(啟動之瀏覽器不掛路由、stats().installed 為假), 結束後以原選項復裝; 回傳 fn 之結果(同步值、Promise 值皆可)', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r = track(cdn.install({ wpw: w, patchFetch: true, failOnClose: false }))
            let p = cdn.suspendInstall(() => 'sync-value')
            assert.ok(p instanceof Promise, '非同步')
            assert.strictEqual(await p, 'sync-value')
            let seen = null
            let out = await cdn.suspendInstall(async (...args) => {
                seen = { args, hooks: w.hooks.length, patched: patched(), installed: cdn.stats().installed }
                let b = await w.launch()
                assert.strictEqual(cdn.isRouted(b), false, '暫停期間啟動者未掛路由')
                return { v: 42 }
            })
            assert.deepStrictEqual(seen, { args: [], hooks: 0, patched: false, installed: false })
            assert.deepStrictEqual(out, { v: 42 })
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true], '復裝')
            let b = await w.launch()
            assert.strictEqual(cdn.isRouted(b), true, '復裝後啟動者掛路由')
            let b2 = mkBrowser()
            let close2 = b2.close
            await w.launch(b2)
            assert.strictEqual(b2.close, close2, '復裝後仍為 failOnClose:false')
            assert.strictEqual(cdn.install({ wpw: w, patchFetch: true, failOnClose: false }), r, '復裝後選項不變, 冪等回傳同一個 restore')
            r() //舊 restore 於復裝後仍有效
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [0, false, false])
        })

        it('[IN20] fn 拋錯(含非 Error 值)照拋, 且復裝', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            track(cdn.install({ wpw: w, patchFetch: true }))
            let boom = new Error('fn failed')
            await assert.rejects(() => cdn.suspendInstall(async () => {
                throw boom
            }), (err) => err === boom)
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])
            await assert.rejects(() => cdn.suspendInstall(() => {
                // eslint-disable-next-line no-throw-literal
                throw 'plain'
            }), (err) => err === 'plain')
            await assert.rejects(() => cdn.suspendInstall(() => Promise.reject(undefined)), (err) => err === undefined)
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])
        })

        it('[IN21] fn 非函數、未安裝、已在暫停中(巢狀、並行): 拋 E_CDN_ARG 且不改變狀態、fn 不被呼叫', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let called = 0
            let fn = async () => {
                called++
            }
            await assert.rejects(() => cdn.suspendInstall(fn), (err) => isArg(err) && /not installed/.test(err.message), '未安裝')
            track(cdn.install({ wpw: w, patchFetch: true }))
            for (let bad of [undefined, null, 'x', 5, {}, []]) {
                await assert.rejects(() => cdn.suspendInstall(bad), (err) => isArg(err) && /invalid fn/.test(err.message), String(bad))
            }
            assert.deepStrictEqual([called, w.hooks.length, patched(), cdn.stats().installed], [0, 1, true, true])

            //巢狀
            await cdn.suspendInstall(async () => {
                await assert.rejects(() => cdn.suspendInstall(fn), (err) => isArg(err) && /already suspended/.test(err.message))
                assert.deepStrictEqual([called, w.hooks.length, cdn.stats().installed], [0, 0, false], '巢狀之失敗不改變暫停狀態')
            })
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])

            //並行
            let gate = deferred()
            let p1 = cdn.suspendInstall(async () => {
                await gate.promise
                return 'first'
            })
            await assert.rejects(() => cdn.suspendInstall(fn), (err) => isArg(err) && /already suspended/.test(err.message))
            assert.strictEqual(called, 0)
            gate.resolve()
            assert.strictEqual(await p1, 'first')
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])
        })

        it('[IN22] 暫停期間呼叫 install 亦拋 E_CDN_ARG(同或異選項), 不改變狀態', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            track(cdn.install({ wpw: w, patchFetch: true }))
            await cdn.suspendInstall(async () => {
                for (let o of [{ wpw: w, patchFetch: true }, { wpw: w }, { wpw: mkWpw() }]) {
                    assert.throws(() => cdn.install(o), (err) => isArg(err) && /suspendInstall is running/.test(err.message))
                }
                assert.deepStrictEqual([w.registered, w.hooks.length, patched()], [1, 0, false])
            })
            assert.deepStrictEqual([w.hooks.length, patched(), cdn.stats().installed], [1, true, true])
        })

        it('[IN23] 暫停期間呼叫 restore: fn 結束後不復裝(鉤子與 fetch 皆不再掛), 其後可重新安裝; 暫停期間之 restore 不釋出他實例持有之名額', async function() {
            let cdn = mkCdn()
            let other = mkCdn()
            let w = mkWpw()
            let r = track(cdn.install({ wpw: w, patchFetch: true }))
            await cdn.suspendInstall(async () => {
                r()
                assert.strictEqual(cdn.stats().installed, false)
                assert.throws(() => cdn.install({ wpw: w }), isArg, '暫停期間仍拒 install')
                await assert.rejects(() => cdn.suspendInstall(async () => {}), isArg)
            })
            assert.deepStrictEqual([w.hooks.length, w.registered, patched(), cdn.stats().installed], [0, 1, false, false], '不復裝')
            let r2 = track(cdn.install({ wpw: w }))
            assert.deepStrictEqual([w.hooks.length, cdn.stats().installed], [1, true])
            r2()

            //暫停期間他實例持有名額, 本實例(暫停中)之 restore 不得釋出它
            let r3 = track(cdn.install({ wpw: w }))
            let ro
            await cdn.suspendInstall(async () => {
                ro = track(other.install({ wpw: w }))
                r3()
            })
            assert.strictEqual(other.stats().installed, true, '他實例之安裝不受影響')
            assert.throws(() => cdn.install({ wpw: w }), isArg, '名額仍由他實例持有')
            ro()
        })

        it('[IN24] 復裝失敗: fn 內另一實例仍安裝著 → 拋 E_CDN_ARG(狀態為未安裝, 他實例不受影響); fn 自身亦拋錯者以 fn 之錯誤為準, 復裝之失敗印到 stderr', async function() {
            let a = mkCdn()
            let b = mkCdn()
            let w = mkWpw()
            track(a.install({ wpw: w }))
            let rb
            await assert.rejects(() => a.suspendInstall(async () => {
                rb = track(b.install({ wpw: w }))
            }), (err) => isArg(err) && /cannot reinstall/.test(err.message))
            assert.deepStrictEqual([a.stats().installed, b.stats().installed, w.hooks.length], [false, true, 1], '只剩 b 之鉤子')
            assert.throws(() => a.install({ wpw: w }), isArg, '名額仍由 b 持有')
            rb()
            track(a.install({ wpw: w }))
            assert.strictEqual(a.stats().installed, true)

            //fn 亦拋錯
            let boom = new Error('fn failed')
            let h = hookErr()
            try {
                await assert.rejects(() => a.suspendInstall(async () => {
                    rb = track(b.install({ wpw: w }))
                    throw boom
                }), (err) => err === boom)
            }
            finally {
                h.off()
            }
            assert.strictEqual(h.lines.length, 1)
            assert.ok(/^createCdnLocal\.suspendInstall: 復裝失敗\(code E_CDN_ARG\): .*cannot reinstall/.test(h.lines[0]), h.lines[0])
            assert.deepStrictEqual([a.stats().installed, b.stats().installed], [false, true])
            rb()
        })

        it('[IN25] 復裝時攔 fetch 拋錯: 已掛之鉤子撤回、拋原錯誤、狀態為未安裝; 還原後可重新安裝', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            track(cdn.install({ wpw: w, patchFetch: true }))
            let desc = null
            try {
                await assert.rejects(() => cdn.suspendInstall(async () => {
                    desc = Object.getOwnPropertyDescriptor(globalThis, 'fetch') //暫停期間之 fetch 已還原為原值
                    Object.defineProperty(globalThis, 'fetch', { ...desc, writable: false })
                }), (err) => err instanceof TypeError)
            }
            finally {
                Object.defineProperty(globalThis, 'fetch', desc)
            }
            assert.strictEqual(globalThis.fetch, origFetch)
            assert.deepStrictEqual([w.registered, w.removed, w.hooks.length, cdn.stats().installed], [2, 2, 0, false])
            track(cdn.install({ wpw: w, patchFetch: true }))
            assert.deepStrictEqual([w.hooks.length, patched()], [1, true])
        })

        it('[IN26] 撤回時還原函數拋錯: suspendInstall 不被卡住(印 stderr, 照常執行 fn 並復裝)', async function() {
            let cdn = mkCdn()
            let calls = 0
            let w = {
                onBrowserCreated: () => {
                    let k = ++calls
                    return () => {
                        if (k === 1) {
                            throw new Error('unhook failed')
                        }
                    }
                }
            }
            track(cdn.install({ wpw: w, patchFetch: true }))
            let h = hookErr()
            let ran = 0
            try {
                await cdn.suspendInstall(async () => {
                    ran++
                    assert.strictEqual(patched(), false, '鉤子還原拋錯仍撤回 fetch 補丁')
                })
            }
            finally {
                h.off()
            }
            assert.strictEqual(ran, 1)
            assert.strictEqual(h.lines.length, 1)
            assert.deepStrictEqual([calls, patched(), cdn.stats().installed], [2, true, true])
        })

        it('[IN36] 第二個實例於 fn 內接管(README 之暫停範例①): 暫停期間第二實例可安裝, 其啟動者只經它掛路由; 它於 fn 結束前還原, 則第一實例順利復裝', async function() {
            let a = mkCdn()
            let b = mkCdn()
            let w = mkWpw()
            track(a.install({ wpw: w }))
            let during = null
            await a.suspendInstall(async () => {
                let rb = b.install({ wpw: w })
                try {
                    let br = await w.launch()
                    during = { byB: b.isRouted(br), byA: a.isRouted(br), hooks: w.hooks.length, aInstalled: a.stats().installed, bInstalled: b.stats().installed }
                }
                finally {
                    rb()
                }
            })
            assert.deepStrictEqual(during, { byB: true, byA: false, hooks: 1, aInstalled: false, bInstalled: true })
            assert.deepStrictEqual([a.stats().installed, b.stats().installed, w.hooks.length], [true, false, 1], '復裝成功、第二實例已還原')
            let br2 = await w.launch()
            assert.deepStrictEqual([a.isRouted(br2), b.isRouted(br2)], [true, false], '復裝後只經第一實例')
        })

    })


    describe('I9 stats().routed 與 installed', function() {

        let inv = (s) => s.calls === s.attached + s.repeated + s.failed

        it('[IN27] routed: calls 為目標有效之 routeBrowser 呼叫數(無效目標不計)、attached 新掛成功、repeated 對已掛者、failed 掛失敗(重試成功再計 attached); 全部完成後 calls = attached + repeated + failed', async function() {
            let cdn = mkCdn()
            let r = () => cdn.stats().routed
            assert.deepStrictEqual(r(), ZEROS)
            for (let bad of [null, undefined, {}, 5, { route: 1 }, { newContext: async () => {} }]) {
                await assert.rejects(() => cdn.routeBrowser(bad), isArg)
            }
            assert.deepStrictEqual(r(), ZEROS, '無效目標不計')

            let b = mkBrowser()
            await cdn.routeBrowser(b)
            assert.deepStrictEqual(r(), { calls: 1, attached: 1, repeated: 0, failed: 0 })
            await cdn.routeBrowser(b)
            assert.deepStrictEqual(r(), { calls: 2, attached: 1, repeated: 1, failed: 0 })

            let ctx = mkCtx()
            let ok = ctx.route
            ctx.route = async () => {
                throw new Error('context closed')
            }
            await assert.rejects(() => cdn.routeBrowser(ctx), /context closed/)
            assert.deepStrictEqual(r(), { calls: 3, attached: 1, repeated: 1, failed: 1 })
            ctx.route = ok
            await cdn.routeBrowser(ctx)
            assert.deepStrictEqual(r(), { calls: 4, attached: 2, repeated: 1, failed: 1 }, '失敗後重試成功')

            let page = { route: async () => {}, context: () => ctx }
            await cdn.routeBrowser(page)
            assert.deepStrictEqual(r(), { calls: 5, attached: 2, repeated: 2, failed: 1 }, 'page 取其 context, 已掛者為 repeated')
            let ctx2 = mkCtx()
            await cdn.routeBrowser({ route: async () => {}, context: () => ctx2 })
            assert.deepStrictEqual(r(), { calls: 6, attached: 3, repeated: 2, failed: 1 })

            //browser 掛失敗(已存在之 context 掛不上)
            let b2 = mkBrowser()
            let bad = await b2.newContext()
            bad.route = async () => {
                throw new Error('route failed')
            }
            await assert.rejects(() => cdn.routeBrowser(b2), /route failed/)
            assert.deepStrictEqual(r(), { calls: 7, attached: 3, repeated: 2, failed: 2 })
            assert.ok(inv(r()))

            //回傳為快照(改動不影響內部計數)
            let s = cdn.stats()
            s.routed.calls = 99
            assert.strictEqual(cdn.stats().routed.calls, 7)
        })

        it('[IN28] routed 含經 routeLaunch 與 install 之鉤子之呼叫(同一組計數)', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let r = () => cdn.stats().routed
            await cdn.routeLaunch(async () => mkBrowser())
            assert.deepStrictEqual(r(), { calls: 1, attached: 1, repeated: 0, failed: 0 })
            track(cdn.install({ wpw: w }))
            let b = await w.launch()
            assert.deepStrictEqual(r(), { calls: 2, attached: 2, repeated: 0, failed: 0 })
            await w.launch(b)
            assert.deepStrictEqual(r(), { calls: 3, attached: 2, repeated: 1, failed: 0 }, '對已掛者再套鉤子為 repeated')
            let bad = mkBrowser()
            ;(await bad.newContext()).route = async () => {
                throw new Error('route failed')
            }
            let h = hookErr()
            try {
                await assert.rejects(() => w.launch(bad), /route failed/)
            }
            finally {
                h.off()
            }
            assert.deepStrictEqual(r(), { calls: 4, attached: 2, repeated: 1, failed: 1 })
            assert.ok(inv(r()))
        })

        it('[IN29] installed: 未安裝 false、安裝後 true、暫停中 false、復裝後 true、restore 後 false', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            assert.strictEqual(cdn.stats().installed, false)
            let r = track(cdn.install({ wpw: w }))
            assert.strictEqual(cdn.stats().installed, true)
            await cdn.suspendInstall(async () => {
                assert.strictEqual(cdn.stats().installed, false)
            })
            assert.strictEqual(cdn.stats().installed, true)
            r()
            assert.strictEqual(cdn.stats().installed, false)
        })

    })


    describe('狀態組合表(逐格): 〔未安裝 S0、已安裝 S1、暫停中 S2、另一實例已安裝 S3〕×〔install 同選項、install 異選項、restore、舊 restore、suspendInstall〕', function() {

        //A 為受測實例, B 為另一實例, 共用同一個 wpw 替身(同一瀏覽器被兩個實例各包一層, 由鉤子數即可看出)
        //  old 為 A 較早一代之 restore(已還原), last 為 A 最近一代之 restore(選項為 { wpw, patchFetch: true }; S0、S3 時已還原, S1、S2 時有效)
        let mkEnv = (st) => {
            let w = mkWpw()
            let A = mkCdn()
            let B = mkCdn()
            let old = track(A.install({ wpw: w }))
            old()
            let last = track(A.install({ wpw: w, patchFetch: true }))
            let e = { w, A, B, old, last, called: 0, during: null, rB: null }
            if (st === 'S0' || st === 'S3') {
                last()
            }
            if (st === 'S3') {
                e.rB = track(B.install({ wpw: w }))
            }
            return e
        }
        let snap = (e) => ({ hooks: e.w.hooks.length, patched: patched(), a: e.A.stats().installed, b: e.B.stats().installed, removed: e.w.removed, registered: e.w.registered })
        let eqSnap = (s, exp, label) => {
            let got = {}
            for (let k of Object.keys(exp)) {
                got[k] = s[k]
            }
            assert.deepStrictEqual(got, exp, label)
        }
        let okOut = (o) => assert.strictEqual(o.err, undefined, o.err ? String(o.err.message) : '')
        let argOut = (o, re) => {
            assert.ok(isArg(o.err) && re.test(o.err.message), o.err ? o.err.message : '應拋 E_CDN_ARG')
        }

        let actions = {
            同: async (e) => ({ r: e.A.install({ wpw: e.w, patchFetch: true }) }),
            異: async (e) => ({ r: e.A.install({ wpw: e.w, patchFetch: false }) }),
            restore: async (e) => {
                e.last()
                return {}
            },
            舊restore: async (e) => {
                e.old()
                return {}
            },
            suspend: async (e) => ({
                out: await e.A.suspendInstall(async () => {
                    e.called++
                    e.during = snap(e)
                    return 'ok'
                }),
            }),
        }

        //期望: (e, o, base, s, s2) => 斷言; base 為動作前, s 為動作後(S2 為 fn 內), s2 僅 S2(復裝之後)
        let UP = { hooks: 1, patched: true, a: true, b: false } //A 已安裝(patchFetch)
        let DOWN = { hooks: 0, patched: false, a: false, b: false } //全無
        let T = {
            S0: {
                同: (e, o, base, s) => {
                    okOut(o)
                    assert.ok(typeof o.r === 'function' && o.r !== e.last)
                    track(o.r)
                    eqSnap(s, UP)
                },
                異: (e, o, base, s) => {
                    okOut(o)
                    track(o.r)
                    eqSnap(s, { hooks: 1, patched: false, a: true, b: false })
                },
                restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { ...DOWN, removed: base.removed })
                },
                舊restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { ...DOWN, removed: base.removed })
                },
                suspend: (e, o, base, s) => {
                    argOut(o, /not installed/)
                    assert.strictEqual(e.called, 0)
                    eqSnap(s, { ...DOWN, registered: base.registered })
                },
            },
            S1: {
                同: (e, o, base, s) => {
                    okOut(o)
                    assert.strictEqual(o.r, e.last, '冪等: 回傳同一個 restore')
                    eqSnap(s, { ...UP, registered: base.registered })
                },
                異: (e, o, base, s) => {
                    argOut(o, /different opt/)
                    eqSnap(s, { ...UP, registered: base.registered, removed: base.removed })
                },
                restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { ...DOWN, removed: base.removed + 1 })
                },
                舊restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { ...UP, removed: base.removed })
                },
                suspend: (e, o, base, s) => {
                    okOut(o)
                    assert.strictEqual(o.out, 'ok')
                    assert.strictEqual(e.called, 1)
                    eqSnap(e.during, DOWN)
                    eqSnap(s, { ...UP, registered: base.registered + 1 })
                },
            },
            S2: {
                同: (e, o, base, s, s2) => {
                    argOut(o, /suspendInstall is running/)
                    eqSnap(s, { ...DOWN, registered: base.registered })
                    eqSnap(s2, UP)
                },
                異: (e, o, base, s, s2) => {
                    argOut(o, /suspendInstall is running/)
                    eqSnap(s, { ...DOWN, registered: base.registered })
                    eqSnap(s2, UP)
                },
                restore: (e, o, base, s, s2) => {
                    okOut(o)
                    eqSnap(s, { ...DOWN, registered: base.registered })
                    eqSnap(s2, { ...DOWN, registered: base.registered }, 'fn 結束後不復裝')
                },
                舊restore: (e, o, base, s, s2) => {
                    okOut(o)
                    eqSnap(s, { ...DOWN, removed: base.removed })
                    eqSnap(s2, UP)
                },
                suspend: (e, o, base, s, s2) => {
                    argOut(o, /already suspended/)
                    assert.strictEqual(e.called, 0)
                    eqSnap(s, { ...DOWN, registered: base.registered })
                    eqSnap(s2, UP)
                },
            },
            S3: {
                同: (e, o, base, s) => {
                    argOut(o, /another createCdnLocal instance/)
                    eqSnap(s, { hooks: 1, patched: false, a: false, b: true, registered: base.registered })
                },
                異: (e, o, base, s) => {
                    argOut(o, /another createCdnLocal instance/)
                    eqSnap(s, { hooks: 1, patched: false, a: false, b: true, registered: base.registered })
                },
                restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { hooks: 1, patched: false, a: false, b: true, removed: base.removed })
                    assert.throws(() => e.A.install({ wpw: e.w }), isArg, '已還原者之 restore 不釋出他實例之名額')
                },
                舊restore: (e, o, base, s) => {
                    okOut(o)
                    eqSnap(s, { hooks: 1, patched: false, a: false, b: true, removed: base.removed })
                    assert.throws(() => e.A.install({ wpw: e.w }), isArg, '舊 restore 不釋出他實例之名額')
                },
                suspend: (e, o, base, s) => {
                    argOut(o, /not installed/)
                    assert.strictEqual(e.called, 0)
                    eqSnap(s, { hooks: 1, patched: false, a: false, b: true, registered: base.registered })
                },
            },
        }

        let stName = { S0: '未安裝', S1: '已安裝', S2: '暫停中', S3: '另一實例已安裝' }
        let acName = { 同: 'install 同選項', 異: 'install 異選項', restore: 'restore', 舊restore: '舊 restore', suspend: 'suspendInstall' }
        let cells = 0
        for (let st of Object.keys(stName)) {
            for (let ac of Object.keys(acName)) {
                cells++
                it(`[IN31-${st}-${ac}] ${stName[st]} × ${acName[ac]}`, async function() {
                    let e = mkEnv(st)
                    let run = async () => {
                        try {
                            return await actions[ac](e)
                        }
                        catch (err) {
                            return { err }
                        }
                    }
                    let base = snap(e)
                    let o = null
                    let s = null
                    let s2 = null
                    if (st === 'S2') {
                        await e.A.suspendInstall(async () => {
                            base = snap(e)
                            o = await run()
                            s = snap(e)
                        })
                        s2 = snap(e)
                    }
                    else {
                        o = await run()
                        s = snap(e)
                    }
                    T[st][ac](e, o, base, s, s2)
                })
            }
        }

        it('[IN32] 狀態組合表完整: 4 狀態 × 5 動作 = 20 格皆有案例與期望', function() {
            assert.strictEqual(cells, 20)
            for (let st of Object.keys(stName)) {
                assert.deepStrictEqual(Object.keys(T[st]).sort(), Object.keys(acName).sort(), st)
            }
            assert.deepStrictEqual(Object.keys(actions).sort(), Object.keys(acName).sort())
        })

    })


    describe('mocha 組合(無新增選項): useMocha({ install: () => cdn.install({ wpw }) })', function() {

        it('[IN33] before 內安裝(install 收 routeLaunch 而不使用它)、after 還原; after 重複執行無作用', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let reg = {}
            let hooks = {}
            for (let k of ['before', 'beforeEach', 'afterEach', 'after']) {
                hooks[k] = (f) => {
                    reg[k] = f
                }
            }
            let argSeen = null
            cdn.useMocha({
                hooks,
                ensure: false,
                install: (routeLaunch) => {
                    argSeen = routeLaunch
                    return cdn.install({ wpw: w })
                }
            })
            assert.strictEqual(cdn.stats().installed, false, '註冊掛鉤時尚未安裝')
            let ctx = {
                timeoutSet: null,
                timeout(ms) {
                    this.timeoutSet = ms
                }
            }
            await reg.before.call(ctx)
            track(() => reg.after.call(ctx))
            assert.strictEqual(typeof argSeen, 'function', 'install 回呼收 routeLaunch')
            assert.strictEqual(cdn.stats().installed, true, 'before 內已安裝')
            assert.strictEqual(w.hooks.length, 1)
            assert.strictEqual(ctx.timeoutSet, cdn.hookTimeoutMs, 'before 之時限仍對齊 hookTimeoutMs')
            let b = await w.launch()
            assert.strictEqual(cdn.isRouted(b), true, '安裝後啟動者已掛路由')
            reg.after.call(ctx)
            assert.strictEqual(cdn.stats().installed, false, 'after 還原')
            assert.strictEqual(w.hooks.length, 0)
            reg.after.call(ctx)
            assert.strictEqual(w.removed, 1, 'after 重複執行不再還原')
        })

        it('[IN37] 巢狀 describe 各自 useMocha: 內層 after 不撤回外層之安裝(其後之另一內層仍受保護), 外層 after 才撤回; 先於他處(如橋接檔載入時)完成之安裝亦不被 after 撤回', async function() {
            let cdn = mkCdn()
            let w = mkWpw()
            let mkMocha = () => {
                let reg = {}
                let hooks = {}
                for (let k of ['before', 'after']) {
                    hooks[k] = (f) => {
                        reg[k] = f
                    }
                }
                cdn.useMocha({ hooks, ensure: false, guard: false, install: () => track(cdn.install({ wpw: w })) })
                return reg
            }
            let assertOn = async (msg) => {
                assert.strictEqual(cdn.stats().installed, true, msg)
                assert.strictEqual(w.hooks.length, 1, `${msg}: 鉤子恰一份`)
                assert.strictEqual(cdn.isRouted(await w.launch()), true, `${msg}: 啟動者已掛路由`)
            }

            //mocha 之執行次序: 外層 before → 內層 before → 內層 after →(另一內層之案例)→ 外層 after
            let outer = mkMocha()
            let inner = mkMocha()
            await outer.before()
            await inner.before()
            await assertOn('內層執行中')
            inner.after()
            await assertOn('內層結束後')
            outer.after()
            assert.strictEqual(cdn.stats().installed, false, '外層 after 撤回')
            assert.strictEqual(w.hooks.length, 0)

            //還原後再用同一組掛鉤: 此時為自己所裝, after 撤回
            await inner.before()
            await assertOn('內層單獨安裝')
            inner.after()
            assert.strictEqual(cdn.stats().installed, false, '自己所裝者由自己撤回')

            //他處已安裝
            let own = track(cdn.install({ wpw: w }))
            await inner.before()
            inner.after()
            await assertOn('他處之安裝')
            own()
            assert.strictEqual(cdn.stats().installed, false)
        })

    })


    describe('真 w-playwright 之接縫以假瀏覽器驗證(不啟動 Chrome; README 之假瀏覽器範例)', function() {

        it('[IN34] 假瀏覽器(只有 newContext、newPage、contexts、close)經 wpw.setBrowserTypeForTest 之替身與 launchBrowser(): 替身內(鉤子套用之前)尚未掛, launchBrowser() 回傳之後已掛; 還原後再啟動者不再掛', async function() {
            let cdn = mkCdn()
            //假瀏覽器: routeBrowser 只認這幾個成員(newContext、contexts 即判為 browser)
            let fake = { newContext: async () => ({}), newPage: async () => ({}), contexts: () => [], close: async () => {} }
            let inStandIn = null
            let restoreFake = wpw.setBrowserTypeForTest({
                launch: () => {
                    inStandIn = cdn.isRouted(fake) //替身內取得之瀏覽器尚未經鉤子(鉤子套在最終回傳給呼叫端者上), 此時斷言會誤判為未掛
                    return fake
                }
            })
            let restore = cdn.install({ wpw })
            track(restore)
            try {
                let browser = await launchBrowser()
                assert.strictEqual(browser, fake)
                assert.strictEqual(inStandIn, false, '替身內尚未掛(只在啟動函數回傳之後斷言)')
                assert.strictEqual(cdn.isRouted(browser), true, 'launchBrowser() 回傳之後已掛')
                assert.deepStrictEqual(cdn.stats().routed, { calls: 1, attached: 1, repeated: 0, failed: 0 })

                restore()
                inStandIn = null
                let b2 = await launchBrowser()
                assert.strictEqual(b2, fake, '同一個假瀏覽器物件')
                assert.strictEqual(cdn.stats().routed.calls, 1, '還原後啟動不經鉤子, 不再計數')
            }
            finally {
                restore()
                restoreFake()
            }
        })

        it('[IN35] 鉤子掛路由失敗(替身回傳非 Playwright 物件): launchBrowser() 以 E_LAUNCH_HOOK reject 且該物件由 w-playwright 關閉(鉤子不關); 原因經遮蔽印到 stderr(前綴 createCdnLocal.install)、發 route-launch-failed 事件; 目標無效者不計入 routed', async function() {
            let events = []
            let cdn = mkCdn({ onTrace: (e) => events.push(e) })
            let closed = 0
            let notBrowser = {
                close: async () => {
                    closed++
                }
            }
            let restoreFake = wpw.setBrowserTypeForTest({ launch: () => notBrowser })
            let restore = cdn.install({ wpw })
            track(restore)
            let h = hookErr()
            try {
                await assert.rejects(() => launchBrowser(), (err) => err.code === 'E_LAUNCH_HOOK')
            }
            finally {
                h.off()
                restore()
                restoreFake()
            }
            assert.strictEqual(closed, 1, '由 w-playwright 關閉一次')
            assert.ok(h.lines.some((l) => l.startsWith('createCdnLocal.install: 掛路由失敗(code E_CDN_ARG)')), h.lines.join('\n'))
            assert.deepStrictEqual(events.filter((e) => e.type === 'route-launch-failed').map((e) => e.code), ['E_CDN_ARG'])
            assert.deepStrictEqual(cdn.stats().routed, ZEROS, '目標無效者不計入 routed(calls 只計有效目標)')
        })

    })


    describe('I10 既有公開方法不變', function() {

        it('[IN30] 公開成員只增 install、suspendInstall; stats() 只增 routed、installed 兩鍵; 既有鍵之值不變', function() {
            let cdn = mkCdn()
            assert.deepStrictEqual(Object.keys(cdn).sort(), ['assertNoViolation', 'cacheDir', 'ensure', 'fileOf', 'getViolations', 'hookTimeoutMs', 'install', 'isRouted', 'journalFp', 'lockDir', 'lookup', 'patchFetch', 'routeBrowser', 'routeLaunch', 'stats', 'suspendInstall', 'timeouts', 'useMocha', 'violationMark'])
            let s = cdn.stats()
            assert.deepStrictEqual(Object.keys(s).sort(), ['cacheDir', 'contents', 'downloaded', 'files', 'installed', 'offline', 'ready', 'routed', 'served', 'sourced', 'stubs', 'violations'])
            assert.deepStrictEqual({ ...s, routed: undefined, installed: undefined }, { files: 2, contents: 2, ready: false, downloaded: 0, sourced: 0, stubs: 0, served: { browser: 0, fetch: 0 }, violations: 0, offline: s.offline, cacheDir: s.cacheDir, routed: undefined, installed: undefined })
        })

    })

})
