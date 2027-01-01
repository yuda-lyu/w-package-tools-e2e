import fs from 'fs'
import path from 'path'
import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import createDirLock from '../src/createDirLock.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import createServiceManager from '../src/createServiceManager.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import { mkCtx, mkRoute, mkReq } from './tools/cdnLocalFixture.mjs'


//createDirLock、genCdnManifest、createServiceManager、createCdnLocal 之 opt 讀取改用 getOptReader(TE7、1182④)之單元測試:
//  V4(opt 須為一般物件, 非一般物件視為未給)、K3(一般鍵給了而無效取預設, 含存取器讀取拋錯)、K3 例外鍵(給了而無效仍拋錯, 錯誤碼與訊息逐字不變, 讀取拋錯亦拋標準訊息)、
//  E8(loopbackPorts 以 chkValues 檢測)、E13(genCdnManifest 以 pmRetry 重試)、debug 警告詞彙; 全程以替身, 不連網、不起外部程式; 中介資料落 ./test/_tmp/optReaderCdn, 測完刪除


let fdTmp = path.resolve('./test/_tmp/optReaderCdn')

class Holder {
    constructor(o) {
        Object.assign(this, o)
    }
}

//含存取器(讀取即拋錯)之設定物件: key 以外取自 base
let thrower = (key, base = {}) => {
    let o = { ...base }
    delete o[key]
    return Object.defineProperty(o, key, {
        enumerable: true,
        get() {
            throw new Error(`boom-${key}`)
        },
    })
}

//非一般物件之各型態(皆帶合法鍵 o): 類別實例、陣列、函數、原型上有鍵者
let nonPlain = (o) => [
    ['類別實例', new Holder(o)],
    ['陣列', Object.assign([], o)],
    ['函數', Object.assign(() => {}, o)],
    ['繼承鍵', Object.create(o)],
]

//暫時隱藏 mocha 之全域掛鉤(測試內不得把掛鉤註冊到執行中之 mocha), 結束後還原
let HOOK_NAMES = ['before', 'after', 'beforeEach', 'afterEach']
let withoutHooks = (fn) => {
    let saved = HOOK_NAMES.map((k) => [k, globalThis[k]])
    for (let k of HOOK_NAMES) {
        globalThis[k] = undefined
    }
    try {
        return fn()
    }
    finally {
        for (let [k, v] of saved) {
            globalThis[k] = v
        }
    }
}

//記錄 wsemi delay 排程之等待毫秒(只計其呼叫, 實際改以 0 毫秒觸發, 不真等)
let withDelays = async (fn) => {
    let real = globalThis.setTimeout
    let delays = []
    globalThis.setTimeout = (cb, ms, ...a) => {
        if (/wsemi[\\/]src[\\/]delay\.mjs/.test(new Error().stack)) {
            delays.push(ms)
            return real(cb, 0, ...a)
        }
        return real(cb, ms, ...a)
    }
    try {
        await fn()
    }
    finally {
        globalThis.setTimeout = real
    }
    return delays
}

//訊息(逐字, 下游以之比對)
let M_LOCKDIR = 'createDirLock: invalid opt.lockDir: must be a non-empty string'
let M_ROOTS = 'genCdnManifest: invalid opt.roots: must be a non-empty object of key to url, or an array of urls'
let M_SERVICES = 'createServiceManager: invalid opt.services: must be a non-empty array'
let M_MODE = 'createServiceManager: invalid opt.failureMode: must be one of once, sticky'
let M_MANIFEST = 'createCdnLocal: invalid opt.manifest: must be a manifest object or a manifest file path'
let M_STUBS = 'createCdnLocal: invalid opt.stubs: must be an array of urls or { url, type } objects'
let M_SOURCES = 'createCdnLocal: invalid opt.sources: must be a plain object of url to local file path'
let M_CACHE = 'createCdnLocal: invalid opt.cacheDir: must be a non-empty string'
let M_ALLOW = 'createCdnLocal: invalid opt.allow: must be an array of RegExps or functions'
let M_PORTS = 'createCdnLocal: invalid opt.loopbackPorts: must be an array of integers from 1 to 65535'
let isArgErr = (msg) => (err) => err.code === 'E_CDN_ARG' && err.message === msg

let URL_T = 'https://cdn.fixture.invalid/a.txt'
let MANIFEST = { schema: 1, files: { [URL_T]: { sha256: 'a'.repeat(64), size: 1 } } }
let mkCdn = (opt = {}) => createCdnLocal({ manifest: MANIFEST, cacheDir: path.join(fdTmp, 'cdn'), ...opt })

//genCdnManifest 用之 fetch 替身: script 為各次嘗試之步驟('ok'、'http500'、Error 或其他丟出值), 超出者沿用最後一個
let mkFetch = (script = ['ok']) => {
    let st = { tries: 0 }
    let f = async () => {
        st.tries++
        let step = script[Math.min(st.tries, script.length) - 1]
        if (step === 'ok') {
            return { ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => new TextEncoder().encode('x').buffer }
        }
        if (step === 'http500') {
            return { ok: false, status: 500, headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(0) }
        }
        throw step
    }
    return { f, st }
}


describe('opt 讀取改用 getOptReader(OC, TE7 與 1182④)', function() {

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    describe('createDirLock', function() {

        it('[OC01] opt 須為一般物件(V4): 類別實例、陣列、函數、繼承鍵、數字、字串、null 皆視為未給(因必給之 lockDir 缺而拋標準訊息); 一般物件與 null 原型物件通過', function() {
            let lockDir = path.join(fdTmp, 'oc01', '.lock')
            fs.mkdirSync(path.dirname(lockDir), { recursive: true })
            for (let [label, v] of [...nonPlain({ lockDir }), ['42', 42], ['字串', 'str'], ['true', true], ['null', null], ['undefined', undefined]]) {
                assert.throws(() => createDirLock(v), { message: M_LOCKDIR }, label)
            }
            assert.strictEqual(createDirLock({ lockDir }).lockDir, lockDir)
            assert.strictEqual(createDirLock(Object.assign(Object.create(null), { lockDir })).lockDir, lockDir, 'null 原型物件')
        })

        it('[OC02] 存取器讀取拋錯: lockDir 拋標準訊息(K3 例外, 不外洩原錯); staleMs、isAlive、now 視為未給取預設(K3)', function() {
            let lockDir = path.join(fdTmp, 'oc02', '.lock')
            fs.mkdirSync(path.dirname(lockDir), { recursive: true })
            assert.throws(() => createDirLock(thrower('lockDir')), { message: M_LOCKDIR })
            let a = createDirLock({ lockDir, staleMs: 60000 })
            assert.strictEqual(a.tryLock(), true)
            try {
                let tok = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8')).token
                //staleMs 取預設 150000: 心跳已逾 200 秒者判殘留
                let b1 = createDirLock(thrower('staleMs', { lockDir, isAlive: () => true, now: () => Date.now() + 200000 }))
                assert.deepStrictEqual(b1.judge(), { token: tok })
                //isAlive 取預設(pidExists): 持有者為本行程, 存活, 不判殘留
                let b2 = createDirLock(thrower('isAlive', { lockDir, staleMs: 60000 }))
                assert.strictEqual(b2.judge(), null)
                //now 取預設(Date.now): 剛建立之鎖不殘留
                let b3 = createDirLock(thrower('now', { lockDir, staleMs: 60000, isAlive: () => true }))
                assert.strictEqual(b3.judge(), null)
            }
            finally {
                a.release()
            }
        })

    })

    describe('genCdnManifest', function() {

        it('[OC03] opt 須為一般物件(V4): 非一般物件視為未給(因必給之 roots 缺而以 E_CDN_GEN 拒絕, 不下載); 一般物件與 null 原型物件通過', async function() {
            let roots = { a: URL_T }
            for (let [label, mk] of [['類別實例', (o) => new Holder(o)], ['陣列', (o) => Object.assign([], o)], ['繼承鍵', (o) => Object.create(o)]]) {
                let { f, st } = mkFetch()
                await assert.rejects(async () => genCdnManifest(mk({ roots, fetch: f })), (err) => err.code === 'E_CDN_GEN' && err.message === M_ROOTS, label)
                assert.strictEqual(st.tries, 0, `${label} 不得下載`)
            }
            let { f } = mkFetch()
            let m = await genCdnManifest({ roots, fetch: f })
            assert.deepStrictEqual(Object.keys(m.files), [URL_T])
            let m2 = await genCdnManifest(Object.assign(Object.create(null), { roots, fetch: mkFetch().f }))
            assert.deepStrictEqual(Object.keys(m2.files), [URL_T], 'null 原型物件')
        })

        it('[OC04] 重試語意(E13, 以 pmRetry 實作): maxAttempts 為含首次之總嘗試數, 第 n 次失敗後等 retryDelayMs×n(夾在 2147483647 內), 末次失敗後不等待; 訊息帶最後一次之錯誤', async function() {
            let roots = { a: URL_T }
            let run = async (script, opt = {}) => {
                let { f, st } = mkFetch(script)
                let out = null
                let delays = await withDelays(async () => {
                    try {
                        out = { m: await genCdnManifest({ roots, fetch: f, ...opt }) }
                    }
                    catch (err) {
                        out = { err }
                    }
                })
                return { tries: st.tries, delays, out }
            }
            //一律失敗: 預設共 3 次, 等 5、10; 訊息為最後一次之錯誤
            let r = await run([new Error('e1'), new Error('e2'), new Error('e3')], { retryDelayMs: 5 })
            assert.strictEqual(r.tries, 3)
            assert.deepStrictEqual(r.delays, [5, 10])
            assert.strictEqual(r.out.err.code, 'E_CDN_GEN')
            assert.strictEqual(r.out.err.message, `genCdnManifest: 下載失敗 ${URL_T}: e3`)
            assert.strictEqual(r.out.err.url, URL_T)
            //第三次成功
            r = await run([new Error('e1'), 'http500', 'ok'], { retryDelayMs: 5 })
            assert.strictEqual(r.tries, 3)
            assert.deepStrictEqual(r.delays, [5, 10])
            assert.deepStrictEqual(Object.keys(r.out.m.files), [URL_T])
            //首次成功不等待
            r = await run(['ok'], { retryDelayMs: 5 })
            assert.deepStrictEqual([r.tries, r.delays], [1, []])
            //maxAttempts 1: 不重試、不等待
            r = await run([new Error('only')], { maxAttempts: 1, retryDelayMs: 5 })
            assert.deepStrictEqual([r.tries, r.delays], [1, []])
            assert.strictEqual(r.out.err.message, `genCdnManifest: 下載失敗 ${URL_T}: only`)
            //HTTP 非 2xx 視為失敗: 訊息為 HTTP 狀態
            r = await run(['http500'], { maxAttempts: 2, retryDelayMs: 0 })
            assert.deepStrictEqual([r.tries, r.delays], [2, [0]])
            assert.strictEqual(r.out.err.message, `genCdnManifest: 下載失敗 ${URL_T}: HTTP 500`)
            //丟出非 Error 者: 訊息取其 message(無則為 null 之字串)
            r = await run([null], { maxAttempts: 2, retryDelayMs: 0 })
            assert.strictEqual(r.out.err.message, `genCdnManifest: 下載失敗 ${URL_T}: unknown error`)
            //非 Error 之拋出值取其文字, 網址之查詢值照遮
            r = await run(['plain text'], { maxAttempts: 1 })
            assert.strictEqual(r.out.err.message, `genCdnManifest: 下載失敗 ${URL_T}: plain text`)
            let thrower = Object.defineProperty({}, 'message', {
                enumerable: true,
                get: () => {
                    throw new Error('text-thrown-by-caller')
                },
            })
            r = await run([thrower], { maxAttempts: 1 })
            assert.deepStrictEqual([r.out.err.message, r.out.err.code], [`genCdnManifest: 下載失敗 ${URL_T}: unknown error`, 'E_CDN_GEN'])
            //重試間隔夾在計時器上限內; 數字字串轉為數值; 預設 1000×n
            r = await run([new Error('x')], { retryDelayMs: 2147483647 })
            assert.deepStrictEqual(r.delays, [2147483647, 2147483647])
            r = await run([new Error('x')], { retryDelayMs: ' 7 ', maxAttempts: ' 4 ' })
            assert.deepStrictEqual([r.tries, r.delays], [4, [7, 14, 21]])
            r = await run([new Error('x')])
            assert.deepStrictEqual([r.tries, r.delays], [3, [1000, 2000]])
        })

        it('[OC05] 一般鍵之存取器讀取拋錯視為未給取預設(K3): maxAttempts 預設 3 次、retryDelayMs 預設 1000×n、concurrency、esm、note、fetch(取全域 fetch)', async function() {
            let roots = { a: URL_T }
            let failing = async (key) => {
                let { f, st } = mkFetch([new Error('x')])
                let out = null
                let delays = await withDelays(async () => {
                    try {
                        await genCdnManifest(thrower(key, { roots, fetch: f, retryDelayMs: key === 'maxAttempts' ? 0 : 1000 }))
                    }
                    catch (err) {
                        out = err
                    }
                })
                return { tries: st.tries, delays, out }
            }
            let r = await failing('maxAttempts')
            assert.deepStrictEqual([r.tries, r.out && r.out.code], [3, 'E_CDN_GEN'])
            r = await failing('retryDelayMs')
            assert.deepStrictEqual([r.tries, r.delays], [3, [1000, 2000]])
            for (let key of ['concurrency', 'esm']) {
                let m = await genCdnManifest(thrower(key, { roots, fetch: mkFetch().f }))
                assert.deepStrictEqual(Object.keys(m.files), [URL_T], key)
            }
            let m = await genCdnManifest(thrower('note', { roots, fetch: mkFetch().f }))
            assert.ok(/genCdnManifest/.test(m.note), '取內建說明')
            //fetch 取全域 fetch(以替身取代, 不連網)
            let saved = globalThis.fetch
            let g = mkFetch()
            globalThis.fetch = g.f
            try {
                let m2 = await genCdnManifest(thrower('fetch', { roots }))
                assert.deepStrictEqual(Object.keys(m2.files), [URL_T])
                assert.strictEqual(g.st.tries, 1, '走全域 fetch')
            }
            finally {
                globalThis.fetch = saved
            }
        })

        it('[OC06] roots 為 K3 例外鍵: 給了而無效、或存取器讀取拋錯, 一律以 E_CDN_GEN 與固定訊息拒絕(不外洩原錯、不下載)', async function() {
            for (let bad of [undefined, null, {}, [], 'str', 5, true, ['https://cdn.fixture.invalid/a b'], { a: 5 }]) {
                let { f, st } = mkFetch()
                await assert.rejects(async () => genCdnManifest({ roots: bad, fetch: f }), (err) => err.code === 'E_CDN_GEN' && /^genCdnManifest: invalid opt\.roots: /.test(err.message), `roots=${JSON.stringify(bad)}`)
                assert.strictEqual(st.tries, 0)
            }
            let { f, st } = mkFetch()
            await assert.rejects(async () => genCdnManifest(thrower('roots', { fetch: f })), (err) => err.code === 'E_CDN_GEN' && err.message === M_ROOTS, '存取器拋錯')
            assert.strictEqual(st.tries, 0)
        })

    })

    describe('createServiceManager', function() {

        let mkSvc = (over = {}) => ({ name: 'be', port: 18123, readyTimeoutMs: 200, spawn: () => ({ pid: 4321, exitCode: null, signalCode: null }), ...over })
        let baseSm = (over = {}) => ({ services: [mkSvc()], env: {}, probe: async () => true, log: () => {}, ...over })

        it('[OC07] opt 須為一般物件(V4): null 與非一般物件視為未給(因必給之 services 缺而拋標準訊息, 不拋 TypeError); 一般物件與 null 原型物件通過', function() {
            for (let [label, v] of [...nonPlain(baseSm()), ['null', null], ['undefined', undefined], ['42', 42], ['字串', 'str']]) {
                assert.throws(() => createServiceManager(v), { message: M_SERVICES }, label)
            }
            assert.doesNotThrow(() => createServiceManager(baseSm()))
            assert.doesNotThrow(() => createServiceManager(Object.assign(Object.create(null), baseSm())), 'null 原型物件')
        })

        it('[OC08] host 須為非空字串, 否則視為未給取 127.0.0.1(K3): null、空字串、數字、物件、布林不再原樣組入網址', async function() {
            let urlsOf = async (host) => {
                let urls = []
                let probe = async (s) => {
                    urls.push(s.url)
                    return true
                }
                await createServiceManager(baseSm({ host, probe })).startServersOnce()
                return urls
            }
            for (let bad of [null, '', 5, {}, true, []]) {
                assert.deepStrictEqual(await urlsOf(bad), ['http://127.0.0.1:18123/'], `host=${JSON.stringify(bad)}`)
            }
            assert.deepStrictEqual(await urlsOf('localhost'), ['http://localhost:18123/'], '合法 host 照用')
        })

        it('[OC09] probe 非函數視為未給, 取預設 probeHttp(經全域 fetch 探測 svc.url; 以替身取代, 不連網)', async function() {
            let saved = globalThis.fetch
            let urls = []
            globalThis.fetch = async (u) => {
                urls.push(u)
                return { status: 200 }
            }
            try {
                for (let bad of [5, 'x', true, {}, []]) {
                    let sm = createServiceManager({ services: [mkSvc()], env: {}, log: () => {}, probe: bad })
                    await sm.startServersOnce()
                }
            }
            finally {
                globalThis.fetch = saved
            }
            assert.deepStrictEqual(urls, new Array(5).fill('http://127.0.0.1:18123/'))
        })

        it('[OC10] log 為 null 或非函數視為未給, 取 console.log(舊版原樣使用而於使用時拋 TypeError)', async function() {
            let saved = console.log
            let lines = []
            console.log = (...a) => lines.push(a.join(' '))
            try {
                for (let bad of [null, 5, 'x', {}]) {
                    lines.length = 0
                    let sm = createServiceManager({ services: [mkSvc()], env: {}, probe: async () => true, log: bad })
                    await sm.startServersOnce()
                    assert.deepStrictEqual(lines, ['[e2e-setup] be already running on 18123, reusing'], `log=${JSON.stringify(bad)}`)
                }
            }
            finally {
                console.log = saved
            }
        })

        //外來服務(非本管理器 spawn)佔用埠之 restart 情境: 允許下殺時以 killListeners 清掉再 spawn
        let mkForeign = (kf) => {
            let st = { up: true, killed: [], spawns: 0 }
            let sm = createServiceManager({
                services: [mkSvc({
                    spawn: () => {
                        st.up = true
                        st.spawns++
                        return { pid: 4321, exitCode: null, signalCode: null }
                    },
                })],
                env: {},
                probe: async () => st.up,
                sleep: async () => {},
                pollMs: 1,
                portReleasePollMs: 1,
                log: () => {},
                verifyOwner: async () => {},
                killTree: () => {},
                killListeners: (port) => {
                    st.killed.push(port)
                    st.up = false
                    return { pids: [1], killed: [1] }
                },
                killForeignOnRestart: kf,
            })
            return { sm, st }
        }

        it('[OC11] killForeignOnRestart 須為布林值, 非布林視為未給(取 false, 不下殺外部行程; 舊版以真值判定, 字串 \'false\'、1、物件亦下殺); true 才下殺', async function() {
            let want = 'restart be: port 18123 被非本行程建立之服務佔用, 且未允許殺外部行程 (killForeignOnRestart=false)'
            for (let bad of [false, undefined, null, 'true', 'false', 1, 0, '', {}, []]) {
                let { sm, st } = mkForeign(bad)
                await assert.rejects(() => sm.restart('be'), { message: want }, `killForeignOnRestart=${JSON.stringify(bad)}`)
                assert.deepStrictEqual(st.killed, [], `killForeignOnRestart=${JSON.stringify(bad)} 不得下殺`)
            }
            let { sm, st } = mkForeign(true)
            await sm.restart('be')
            assert.deepStrictEqual(st.killed, [18123])
            assert.strictEqual(st.spawns, 1)
        })

        it('[OC12] killTree、killListeners、reservation 為 K3 例外鍵(決定下殺之執行者與範圍): 給了而無效於建構時即拋(訊息逐字: invalid opt.<鍵>: must be <種類>); null、未給取預設; 有效者通過', function() {
            for (let key of ['killTree', 'killListeners']) {
                for (let bad of [5, 'x', true, false, {}, []]) {
                    assert.throws(() => createServiceManager(baseSm({ [key]: bad })), { message: `createServiceManager: invalid opt.${key}: must be a function` }, `${key}=${JSON.stringify(bad)}`)
                }
                assert.doesNotThrow(() => createServiceManager(baseSm({ [key]: () => ({}) })), `${key} 函數`)
                assert.doesNotThrow(() => createServiceManager(baseSm({ [key]: null })), `${key}=null 視為未給`)
                assert.doesNotThrow(() => createServiceManager(baseSm({ [key]: undefined })), `${key}=undefined`)
            }
            for (let bad of [5, 'x', true, false, 0, '', () => {}]) {
                assert.throws(() => createServiceManager(baseSm({ reservation: bad })), { message: 'createServiceManager: invalid opt.reservation: must be an object' }, `reservation=${String(bad)}`)
            }
            assert.doesNotThrow(() => createServiceManager(baseSm({ reservation: { source: 'manual', noteOwn: () => {}, killOwnListeners: () => ({}) } })), 'reservation 物件')
            assert.doesNotThrow(() => createServiceManager(baseSm({ reservation: null })), 'reservation=null 視為未給')
        })

        it('[OC13] failureMode: null 視為未給(取 once); 其餘無效值拋固定訊息; once 與 sticky 之後續呼叫語意不變', async function() {
            for (let bad of ['x', '', 5, true, {}, []]) {
                assert.throws(() => createServiceManager(baseSm({ failureMode: bad })), { message: M_MODE }, `failureMode=${JSON.stringify(bad)}`)
            }
            let failSpawn = () => {
                throw new Error('spawn-failed')
            }
            let failing = (fm) => createServiceManager(baseSm({ services: [mkSvc({ spawn: failSpawn })], probe: async () => false, failureMode: fm }))
            for (let fm of [null, undefined, 'once']) {
                let sm = failing(fm)
                await assert.rejects(() => sm.startServersOnce(), { message: 'spawn-failed' }, `failureMode=${String(fm)} 首次拋原錯`)
                await assert.rejects(() => sm.startServersOnce(), (err) => err.code === 'E2E_START_FAILED' && err.service === 'be' && err.cause && err.cause.message === 'spawn-failed', `failureMode=${String(fm)} 其後拋 E2E_START_FAILED`)
            }
            let sticky = failing('sticky')
            await assert.rejects(() => sticky.startServersOnce(), { message: 'spawn-failed' })
            await assert.rejects(() => sticky.startServersOnce(), { message: 'spawn-failed' }, 'sticky 持續拋同一錯誤')
        })

        it('[OC14] 存取器讀取拋錯: services、failureMode、killTree、killListeners、reservation(K3 例外)以固定訊息拋(不外洩原錯); 其餘一般鍵視為未給取預設', function() {
            let msgs = {
                services: M_SERVICES,
                failureMode: M_MODE,
                killTree: 'createServiceManager: invalid opt.killTree: must be a function',
                killListeners: 'createServiceManager: invalid opt.killListeners: must be a function',
                reservation: 'createServiceManager: invalid opt.reservation: must be an object',
            }
            for (let [key, msg] of Object.entries(msgs)) {
                assert.throws(() => createServiceManager(thrower(key, baseSm())), { message: msg }, key)
            }
            for (let key of ['host', 'env', 'probe', 'pollMs', 'killForeignOnRestart', 'portReleaseTimeoutMs', 'portReleasePollMs', 'sleep', 'onCleanup', 'log', 'exec', 'ownerRetryMs', 'verifyOwner', 'onTrace']) {
                assert.doesNotThrow(() => createServiceManager(thrower(key, baseSm())), key)
            }
        })

        it('[OC15] 計時鍵(pollMs): 數字字串轉為數值使用(K4); 0、負數、超過 2147483647、非數字視為未給取預設 500(K3)', async function() {
            let sleepsOf = async (pollMs) => {
                let sleeps = []
                let n = 0
                let sm = createServiceManager(baseSm({
                    probe: async () => {
                        n++
                        return n > 3
                    },
                    sleep: async (ms) => {
                        sleeps.push(ms)
                    },
                    killTree: () => {},
                    verifyOwner: async () => {},
                    pollMs,
                }))
                await sm.startServersOnce()
                return sleeps
            }
            for (let [v, want] of [[7, 7], ['7', 7], [' 7 ', 7], [1, 1], [2147483647, 2147483647], [0, 500], [-1, 500], [2147483648, 500], ['x', 500], ['0x10', 500], [NaN, 500], [null, 500], [undefined, 500], [true, 500]]) {
                assert.deepStrictEqual(await sleepsOf(v), [want, want], `pollMs=${String(v)}`)
            }
        })

    })

    describe('createCdnLocal', function() {

        it('[OC16] opt 須為一般物件(V4): 類別實例、陣列、繼承鍵之 manifest 不被讀取(拋 E_CDN_ARG 之 manifest 訊息); 一般物件與 null 原型物件通過', function() {
            let o = { manifest: MANIFEST, cacheDir: path.join(fdTmp, 'cdn') }
            for (let [label, v] of [...nonPlain(o), ['null', null], ['undefined', undefined], ['42', 42], ['字串', 'str']]) {
                assert.throws(() => createCdnLocal(v), isArgErr(M_MANIFEST), label)
            }
            assert.doesNotThrow(() => createCdnLocal(o))
            assert.doesNotThrow(() => createCdnLocal(Object.assign(Object.create(null), o)), 'null 原型物件')
        })

        it('[OC17] K3 例外鍵(manifest、stubs、sources、cacheDir、allow、loopbackPorts)給了而無效仍拋 E_CDN_ARG, 訊息逐字不變(下游以 code 與訊息比對)', function() {
            let bads = [
                [{ manifest: undefined }, M_MANIFEST], [{ manifest: null }, M_MANIFEST],
                ...['x', {}, 5, true].map((v) => [{ stubs: v }, M_STUBS]),
                ...[[], 'x', 5, new Map(), new Holder({})].map((v) => [{ sources: v }, M_SOURCES]),
                ...['', 5, {}, [], true].map((v) => [{ cacheDir: v }, M_CACHE]),
                [{ cacheDir: 'a\0b' }, 'createCdnLocal: invalid opt.cacheDir: must not contain a NUL character'],
                ...['x', {}, 5, [5], [null], [/a/, 'b']].map((v) => [{ allow: v }, M_ALLOW]),
                ...['3000', 3000, {}, true, [0], [65536], [1.5], ['0x10'], [1n], [null]].map((v) => [{ loopbackPorts: v }, M_PORTS]),
                [{ allowLoopback: false, loopbackPorts: [80] }, 'createCdnLocal: invalid opt.allowLoopback: must be true or omitted when opt.loopbackPorts is non-empty'],
            ]
            for (let [o, msg] of bads) {
                assert.throws(() => mkCdn(o), isArgErr(msg), JSON.stringify(Object.keys(o)) + ' ' + String(Object.values(o)[0]))
            }
            //未給或 null 取預設(V5)
            for (let k of ['stubs', 'sources', 'cacheDir', 'allow', 'loopbackPorts']) {
                assert.doesNotThrow(() => mkCdn({ [k]: null }), `${k}=null`)
                assert.doesNotThrow(() => mkCdn({ [k]: undefined }), `${k}=undefined`)
            }
        })

        it('[OC18] 存取器讀取拋錯: K3 例外鍵(manifest、stubs、sources、cacheDir、allow、loopbackPorts)以 E_CDN_ARG 與固定訊息拋(不外洩原錯); 一般鍵視為未給取預設', function() {
            let base = { manifest: MANIFEST, cacheDir: path.join(fdTmp, 'cdn') }
            for (let [key, msg] of [['manifest', M_MANIFEST], ['stubs', M_STUBS], ['sources', M_SOURCES], ['cacheDir', M_CACHE], ['allow', M_ALLOW], ['loopbackPorts', M_PORTS]]) {
                assert.throws(() => createCdnLocal(thrower(key, base)), isArgErr(msg), key)
            }
            let d = mkCdn().timeouts
            for (let key of ['budgetMs', 'fileTimeoutMs', 'staleMs', 'waitMs']) {
                assert.deepStrictEqual(createCdnLocal(thrower(key, base)).timeouts, d, `${key} 取預設`)
            }
            for (let key of ['allowLoopback', 'offline', 'pollMs', 'concurrency', 'maxAttempts', 'retryDelayMs', 'fetch', 'onTrace']) {
                assert.doesNotThrow(() => createCdnLocal(thrower(key, base)), key)
            }
        })

        //以路由處理器之分支驗放行與否: fallback＝放行, abort＝外部請求(並記違規)
        let verdict = async (cdn, u) => {
            let ctx = mkCtx()
            await cdn.routeBrowser(ctx)
            let r = mkRoute(u, mkReq(u))
            await ctx.routes[0][1](r)
            return r.calls[0][0]
        }

        it('[OC19] loopbackPorts 以 chkValues 檢測(E8): 元素為 1 至 65535 之整數或十進位數字字串(轉為數字後入集合); 十六進位、小數、0、65536、BigInt、布林、巢狀陣列、空洞與非陣列皆拋同一固定訊息; 讀取拋錯(存取器元素、已撤銷 Proxy)亦拋該訊息', async function() {
            let cdn = mkCdn({ loopbackPorts: ['3000', ' 3001 ', 3002] })
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3000/a'), 'fallback')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3001/a'), 'fallback')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3002/a'), 'fallback')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3003/a'), 'abort')
            for (let p of [0, -1, 65536, 1.5, '1.5', '0x10', '1e400', '', ' ', 'abc', NaN, Infinity, 1n, true, null, undefined, [80], Number.MAX_SAFE_INTEGER]) {
                assert.throws(() => mkCdn({ loopbackPorts: [3000, p] }), isArgErr(M_PORTS), String(p))
            }
            let sparse = [3000, 1, 3001]
            delete sparse[1]
            let accessor = [80]
            Object.defineProperty(accessor, 0, {
                get() {
                    throw new Error('boom-elem')
                },
            })
            let revoked = Proxy.revocable([], {})
            revoked.revoke()
            for (let [label, v] of [['空洞', sparse], ['存取器元素拋錯', accessor], ['已撤銷 Proxy', revoked.proxy], ['Set', new Set([80])], ['類陣列', { length: 1, 0: 80 }]]) {
                assert.throws(() => mkCdn({ loopbackPorts: v }), isArgErr(M_PORTS), label)
            }
            assert.doesNotThrow(() => mkCdn({ loopbackPorts: [1, 65535, 3000, 3000] }))
            assert.doesNotThrow(() => mkCdn({ allowLoopback: false, loopbackPorts: [] }))
        })

        it('[OC20] allow 為 K3 例外鍵: 讀取拋錯(已撤銷 Proxy、RegExp 之 source 讀取即拋錯)與稀疏陣列之空位亦以固定訊息拋; 凍結陣列(以檢測當下之副本使用)照收', function() {
            let revoked = Proxy.revocable([], {})
            revoked.revoke()
            assert.throws(() => mkCdn({ allow: revoked.proxy }), isArgErr(M_ALLOW))
            let sparse = [/a/, /b/]
            delete sparse[0]
            assert.throws(() => mkCdn({ allow: sparse }), isArgErr(M_ALLOW), '空位')
            let bad = Object.defineProperty(/a/, 'source', {
                get: () => {
                    throw new Error('text-thrown-by-caller')
                },
            })
            assert.throws(() => mkCdn({ allow: [bad] }), isArgErr(M_ALLOW), 'source 讀取拋錯')
            assert.doesNotThrow(() => mkCdn({ allow: Object.freeze([/a/, () => true]) }))
        })

        it('[OC21] routeBrowser 之 opt.failOnClose 須為布林: 非布林視為未給(取 true, 包裝 close); 非一般物件(類別實例、繼承鍵)與存取器拋錯視為未給(V4、K3)', async function() {
            let wrapped = async (ropt) => {
                let ctx = mkCtx()
                let orig = ctx.close
                await mkCdn().routeBrowser(ctx, ropt)
                return ctx.close !== orig
            }
            assert.strictEqual(await wrapped({ failOnClose: false }), false, 'false 不包裝')
            assert.strictEqual(await wrapped(Object.assign(Object.create(null), { failOnClose: false })), false, 'null 原型物件')
            for (let [label, v] of [['未給', undefined], ['null', null], ['{}', {}], ['true', { failOnClose: true }], ['\'false\'', { failOnClose: 'false' }], ['0', { failOnClose: 0 }], ['null 值', { failOnClose: null }], ['陣列', []], ['字串', 'str'], ['類別實例', new Holder({ failOnClose: false })], ['繼承鍵', Object.create({ failOnClose: false })], ['存取器拋錯', thrower('failOnClose')]]) {
                assert.strictEqual(await wrapped(v), true, label)
            }
        })

        it('[OC22] useMocha 之 opt: ensure、guard 須為布林(非布林視為未給取 true)、install 須為函數、hooks 須為物件(否則取 globalThis); 非一般物件與存取器拋錯視為未給(V4、K3); 缺掛鉤拋 E_CDN_ARG', function() {
            let regOf = (uopt) => {
                let reg = []
                let hooks = {}
                for (let k of HOOK_NAMES) {
                    hooks[k] = () => reg.push(k)
                }
                withoutHooks(() => mkCdn().useMocha(typeof uopt === 'function' ? uopt(hooks) : { hooks, ...uopt }))
                return reg
            }
            assert.deepStrictEqual(regOf({}), ['before', 'beforeEach', 'afterEach'], '預設 ensure 與 guard 皆 true')
            assert.deepStrictEqual(regOf({ ensure: false }), ['beforeEach', 'afterEach'])
            assert.deepStrictEqual(regOf({ guard: false }), ['before'])
            assert.deepStrictEqual(regOf({ ensure: false, guard: false }), [])
            assert.deepStrictEqual(regOf({ ensure: false, guard: false, install: () => () => {} }), ['before', 'after'], 'install 為函數: 註冊 before 與 after')
            assert.deepStrictEqual(regOf({ install: 5 }), ['before', 'beforeEach', 'afterEach'], 'install 非函數視為未給')
            assert.deepStrictEqual(regOf({ ensure: 'no', guard: 0 }), ['before', 'beforeEach', 'afterEach'], '非布林視為未給(取 true)')
            assert.deepStrictEqual(regOf((hooks) => thrower('ensure', { hooks })), ['before', 'beforeEach', 'afterEach'], '存取器拋錯視為未給')
            //非一般物件之 opt 視為未給: 取 globalThis 之掛鉤(此處已隱藏), 缺掛鉤即拋
            let hooksOnly = Object.fromEntries(HOOK_NAMES.map((k) => [k, () => {}]))
            for (let [label, v] of nonPlain({ hooks: hooksOnly })) {
                assert.throws(() => withoutHooks(() => mkCdn().useMocha(v)), isArgErr('createCdnLocal: useMocha 須於 mocha 環境呼叫(找不到掛鉤 before)，或由 opt.hooks 提供'), label)
            }
            //hooks 非物件視為未給
            for (let bad of [null, 5, 'x', () => {}]) {
                assert.throws(() => withoutHooks(() => mkCdn().useMocha({ hooks: bad })), (err) => err.code === 'E_CDN_ARG' && /找不到掛鉤 before/.test(err.message), `hooks=${String(bad)}`)
            }
            //缺掛鉤: 訊息指名缺者
            let partial = { before: () => {}, beforeEach: () => {} }
            assert.throws(() => withoutHooks(() => mkCdn().useMocha({ hooks: partial })), (err) => err.code === 'E_CDN_ARG' && /找不到掛鉤 afterEach/.test(err.message))
        })

        it('[OC23] 一般鍵之數值與布林(K3、K4): 數字字串轉為數值、無效值取預設; 計時鍵之讀取結果見 timeouts; 非布林之 allowLoopback、offline 視為未給', function() {
            let d = mkCdn().timeouts
            assert.deepStrictEqual({ ...mkCdn({ budgetMs: '2000', fileTimeoutMs: ' 3000 ', staleMs: '4000', waitMs: '5000' }).timeouts }, { budgetMs: 2000, fileTimeoutMs: 3000, staleMs: 4000, waitMs: 5000, hookTimeoutMs: 5000 + 2000 + 3000 + 60000 })
            for (let bad of [0, -1, '0x10', 'abc', '', NaN, Infinity, 2147483648, null, true, {}, []]) {
                assert.deepStrictEqual(mkCdn({ budgetMs: bad, fileTimeoutMs: bad, staleMs: bad, waitMs: bad }).timeouts, d, `budgetMs 等=${String(bad)} 取預設`)
            }
            //非布林之 allowLoopback、offline 視為未給(allowLoopback 取 true, 與非空 loopbackPorts 不矛盾)
            assert.doesNotThrow(() => mkCdn({ allowLoopback: 'false', loopbackPorts: [80] }))
            assert.doesNotThrow(() => mkCdn({ allowLoopback: 0, loopbackPorts: [80] }))
            assert.doesNotThrow(() => mkCdn({ offline: 'yes' }))
        })

    })

    describe('opt.debug 警告詞彙', function() {

        it('[OC24] opt.debug 為 true 時, 無效之一般鍵以固定詞彙警告(含 tag 與鍵, 不含輸入值); 各檔之 tag 為 w-package-tools-e2e <函數名>(routeBrowser 與 useMocha 為 createCdnLocal.<名>)', async function() {
            getOptReader.resetWarned() //同一 tag、鍵每個行程只警告一次: 先清, 不受同行程較早執行之測試檔影響
            let M_MARK = 'S3NT1N3L'
            let collect = () => {
                let logs = []
                return { logs, funLog: (m) => logs.push(String(m)) }
            }
            let keysOf = (logs, tag) => {
                let re = new RegExp(`^\\[w-package-tools-e2e ${tag.replace(/\./g, '\\.')}\\] invalid opt\\.(\\w+): must be .+, using default .+$`)
                return logs.map((l) => {
                    let m = re.exec(l)
                    assert.ok(m, `警告格式: ${l}`)
                    return m[1]
                }).sort()
            }
            let noEcho = (logs) => assert.ok(logs.every((l) => !l.includes(M_MARK)), `警告不得回顯輸入值: ${logs.join(' / ')}`)

            //createDirLock
            let c1 = collect()
            createDirLock({ lockDir: path.join(fdTmp, 'oc24', '.lock'), staleMs: M_MARK, isAlive: M_MARK, now: M_MARK, debug: true, funLog: c1.funLog })
            assert.deepStrictEqual(keysOf(c1.logs, 'createDirLock'), ['isAlive', 'now', 'staleMs'])
            noEcho(c1.logs)

            //createServiceManager
            let c2 = collect()
            createServiceManager({ services: [mkSvcOf()], host: 5, env: 5, probe: M_MARK, pollMs: M_MARK, portReleaseTimeoutMs: M_MARK, portReleasePollMs: M_MARK, ownerRetryMs: M_MARK, killForeignOnRestart: M_MARK, sleep: M_MARK, onCleanup: M_MARK, log: M_MARK, exec: M_MARK, verifyOwner: M_MARK, onTrace: M_MARK, debug: true, funLog: c2.funLog })
            assert.deepStrictEqual(keysOf(c2.logs, 'createServiceManager'), ['env', 'exec', 'host', 'killForeignOnRestart', 'log', 'onCleanup', 'onTrace', 'ownerRetryMs', 'pollMs', 'portReleasePollMs', 'portReleaseTimeoutMs', 'probe', 'sleep', 'verifyOwner'])
            noEcho(c2.logs)

            //genCdnManifest
            let c3 = collect()
            await genCdnManifest({ roots: { a: URL_T }, fetch: mkFetch().f, maxAttempts: M_MARK, retryDelayMs: M_MARK, concurrency: M_MARK, esm: M_MARK, note: 5, debug: true, funLog: c3.funLog })
            assert.deepStrictEqual(keysOf(c3.logs, 'genCdnManifest'), ['concurrency', 'esm', 'maxAttempts', 'note', 'retryDelayMs'])
            noEcho(c3.logs)

            //createCdnLocal、routeBrowser、useMocha
            let c4 = collect()
            let cdn = createCdnLocal({ manifest: MANIFEST, cacheDir: path.join(fdTmp, 'cdn'), allowLoopback: M_MARK, offline: M_MARK, budgetMs: M_MARK, fileTimeoutMs: M_MARK, staleMs: M_MARK, waitMs: M_MARK, pollMs: M_MARK, concurrency: M_MARK, maxAttempts: M_MARK, retryDelayMs: M_MARK, onTrace: M_MARK, debug: true, funLog: c4.funLog })
            assert.deepStrictEqual(keysOf(c4.logs, 'createCdnLocal'), ['allowLoopback', 'budgetMs', 'concurrency', 'fileTimeoutMs', 'maxAttempts', 'offline', 'onTrace', 'pollMs', 'retryDelayMs', 'staleMs', 'waitMs'])
            noEcho(c4.logs)
            let c5 = collect()
            await cdn.routeBrowser(mkCtx(), { failOnClose: M_MARK, debug: true, funLog: c5.funLog })
            assert.deepStrictEqual(keysOf(c5.logs, 'createCdnLocal.routeBrowser'), ['failOnClose'])
            noEcho(c5.logs)
            let c6 = collect()
            let hooks = Object.fromEntries(HOOK_NAMES.map((k) => [k, () => {}]))
            withoutHooks(() => cdn.useMocha({ hooks, ensure: M_MARK, guard: M_MARK, install: M_MARK, debug: true, funLog: c6.funLog }))
            assert.deepStrictEqual(keysOf(c6.logs, 'createCdnLocal.useMocha'), ['ensure', 'guard', 'install'])
            noEcho(c6.logs)

            //debug 未給或非 true 者不警告
            let c7 = collect()
            createDirLock({ lockDir: path.join(fdTmp, 'oc24', '.lock'), staleMs: -1, debug: 'true', funLog: c7.funLog })
            assert.deepStrictEqual(c7.logs, [])
        })

    })

})


//OC24 用之最小服務宣告(不 spawn、不探測)
function mkSvcOf() {
    return { name: 'be', port: 18123, spawn: () => ({ pid: 4321, exitCode: null, signalCode: null }) }
}
