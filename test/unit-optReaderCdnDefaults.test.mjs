import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { spawnSync } from 'child_process'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import createDirLock from '../src/createDirLock.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import createServiceManager from '../src/createServiceManager.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'


//補充 unit-optReaderCdn: createCdnLocal、createDirLock、createServiceManager、genCdnManifest 之預設值、數值界線、警告用語(opt.funLog)、讀取順序與預設行程判定之釘死
//  (變異驗證之存活者補案); 全程以替身, 不連網、不起外部程式; 中介資料落 ./test/_tmp/optReaderCdnDefaults, 測完刪除


let fdTmp = path.resolve('./test/_tmp/optReaderCdnDefaults')
let URL_T = 'https://cdn.fixture.invalid/a.txt'
let MANIFEST = { schema: 1, files: { [URL_T]: { sha256: 'a'.repeat(64), size: 1 } } }
let cnt = 0

//取得警告(debug 時由 opt.funLog 輸出); build(opt) 建立被測物
let warnsOf = (build) => {
    getOptReader.resetWarned()
    let warns = []
    let r = build({ debug: true, funLog: (m) => warns.push(String(m)) })
    return { r, warns }
}
let mkCdn = (opt = {}) => createCdnLocal({ manifest: MANIFEST, cacheDir: path.join(fdTmp, 'cdn'), ...opt })
//記錄讀取順序之設定物件: props 為各鍵之值, 讀取時依序記入 order
let recorder = (props, order) => {
    let o = {}
    for (let [k, v] of Object.entries(props)) {
        Object.defineProperty(o, k, {
            enumerable: true,
            get() {
                order.push(k)
                return v
            },
        })
    }
    return o
}
let mkSvc = (over = {}) => ({ name: 'be', port: 18123, readyTimeoutMs: 200, spawn: () => ({ pid: 4321, exitCode: null, signalCode: null }), ...over })
let baseSm = (over = {}) => ({ services: [mkSvc()], env: {}, probe: async () => true, log: () => {}, ...over })
let mkFetch = () => async () => ({ ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => new TextEncoder().encode('x').buffer })


describe('unit-optReaderCdnDefaults', function() {

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('createCdnLocal 之計時與次數選項', function() {

        it('[CD01] staleMs 須大於 0(小數可): 1、0.5 有效; 0、負數、非數字取預設(逾時 + 30 秒); 預設值 = fileTimeoutMs + 30 秒', function() {
            assert.strictEqual(mkCdn({ staleMs: 1 }).timeouts.staleMs, 1)
            assert.strictEqual(mkCdn({ staleMs: 0.5 }).timeouts.staleMs, 0.5)
            assert.strictEqual(mkCdn({ staleMs: '7' }).timeouts.staleMs, 7)
            let def = mkCdn({ fileTimeoutMs: 5000 }).timeouts.staleMs
            assert.strictEqual(def, 35000)
            for (let bad of [0, -1, 'x', true, [5], 2147483648, NaN, Infinity]) {
                assert.strictEqual(mkCdn({ fileTimeoutMs: 5000, staleMs: bad }).timeouts.staleMs, 35000, `staleMs=${String(bad)}`)
            }
            assert.strictEqual(mkCdn({ staleMs: 2147483647 }).timeouts.staleMs, 2147483647)
        })

        it('[CD02] waitMs 預設 = max(budgetMs + fileTimeoutMs + 30 秒, staleMs + 30 秒); hookTimeoutMs = waitMs + budgetMs + fileTimeoutMs + 60 秒(上限 2147483647)', function() {
            //預算大: 第一項較大
            let a = mkCdn({ budgetMs: 100000, fileTimeoutMs: 1000 }).timeouts
            assert.strictEqual(a.staleMs, 31000)
            assert.strictEqual(a.waitMs, 131000, 'budget + file + 30s')
            assert.strictEqual(a.hookTimeoutMs, 131000 + 100000 + 1000 + 60000)
            //staleMs 大: 第二項較大
            let b = mkCdn({ budgetMs: 1000, fileTimeoutMs: 1000, staleMs: 10000000 }).timeouts
            assert.strictEqual(b.waitMs, 10030000, 'stale + 30s')
            assert.strictEqual(b.hookTimeoutMs, 10030000 + 1000 + 1000 + 60000)
            //兩者相近時取較大者(預設 staleMs = file + 30s 故第二項 = file + 60s)
            let c = mkCdn({ budgetMs: 1000, fileTimeoutMs: 1000 }).timeouts
            assert.strictEqual(c.waitMs, 61000, 'file + 60s 大於 budget + file + 30s')
            //明給者照用
            assert.strictEqual(mkCdn({ waitMs: 123 }).timeouts.waitMs, 123)
            //hookTimeoutMs 不超過計時器上限
            assert.strictEqual(mkCdn({ waitMs: 2147483647, budgetMs: 2147483647 }).timeouts.hookTimeoutMs, 2147483647)
        })

        it('[CD03] maxAttempts 須為 1 至 10 之整數、retryDelayMs 須為 0 至 2147483647 之數字: 邊界值有效無警告; 越界或非預期者警告並取預設 3 與 1000', function() {
            let M_ATT = '[w-package-tools-e2e createCdnLocal] invalid opt.maxAttempts: must be an integer from 1 to 10, using default 3'
            let M_DLY = '[w-package-tools-e2e createCdnLocal] invalid opt.retryDelayMs: must be a number from 0 to 2147483647, using default 1000'
            for (let ok of [1, 2, 10, '10', '1']) {
                assert.deepStrictEqual(warnsOf((o) => mkCdn({ ...o, maxAttempts: ok })).warns, [], `maxAttempts=${String(ok)}`)
            }
            for (let bad of [0, -1, 11, 1.5, 'x', '', true, [3], NaN, Infinity, 2 ** 53]) {
                assert.deepStrictEqual(warnsOf((o) => mkCdn({ ...o, maxAttempts: bad })).warns, [M_ATT], `maxAttempts=${String(bad)}`)
            }
            for (let ok of [0, 1, 1000.5, 2147483647, '0', '250']) {
                assert.deepStrictEqual(warnsOf((o) => mkCdn({ ...o, retryDelayMs: ok })).warns, [], `retryDelayMs=${String(ok)}`)
            }
            for (let bad of [-1, 2147483648, 'x', '', true, [1], NaN, Infinity]) {
                assert.deepStrictEqual(warnsOf((o) => mkCdn({ ...o, retryDelayMs: bad })).warns, [M_DLY], `retryDelayMs=${String(bad)}`)
            }
        })

        it('[CD04] 非一般物件之 opt 一律以必給之 manifest 先拒(固定訊息): 嚴格鍵之 opt 非一般物件分支不可達, 其預設值不影響結果(等價證據之釘死)', function() {
            let M = 'createCdnLocal: invalid opt.manifest: must be a manifest object or a manifest file path'
            let rv = Proxy.revocable({ manifest: MANIFEST }, {})
            rv.revoke()
            //已撤銷之 Proxy 連字串化都會拋錯, 故訊息以序號標示
            let bads = [null, undefined, 5, 'x', [], () => {}, new Map([['manifest', MANIFEST]]), rv.proxy, Object.create({ manifest: MANIFEST })]
            for (let [i, bad] of bads.entries()) {
                assert.throws(() => createCdnLocal(bad), (e) => e.code === 'E_CDN_ARG' && e.message === M, `case #${i}`)
            }
        })

    })

    describe('createCdnLocal.useMocha', function() {

        let fakeHooks = () => ({ before() {}, after() {}, beforeEach() {}, afterEach() {} })

        it('[CD05] 讀取順序: hooks、ensure、guard、install 先於 debug(建立時依 keys 順序預讀, 只讀一次); debug 為真時才續讀 funLog', function() {
            let cdn = mkCdn()
            let order = []
            let o = recorder({ hooks: fakeHooks(), ensure: false, guard: false, install: undefined, debug: false, funLog: undefined }, order)
            cdn.useMocha(o)
            assert.deepStrictEqual(order, ['hooks', 'ensure', 'guard', 'install', 'debug'])
        })

        it('[CD06] hooks 須為非 null 物件: 數字、字串、布林、函數之外之非物件值警告取全域(null、undefined 視為未給無警告); 物件有效', function() {
            let cdn = mkCdn()
            let M = '[w-package-tools-e2e createCdnLocal.useMocha] invalid opt.hooks: must be an object, using default the global object'
            for (let bad of [5, 'x', true, 0, '']) {
                let { warns } = warnsOf((o) => cdn.useMocha({ ...o, hooks: bad, ensure: false, guard: false }))
                assert.deepStrictEqual(warns, [M], `hooks=${JSON.stringify(bad)}`)
            }
            for (let ok of [null, undefined, fakeHooks(), {}]) {
                let { warns } = warnsOf((o) => cdn.useMocha({ ...o, hooks: ok, ensure: false, guard: false }))
                assert.deepStrictEqual(warns, [], 'hooks 有效或未給')
            }
        })

        it('[CD07] hooks 非物件(數字)而需要掛鉤時: 取全域(mocha)之掛鉤, 不以數字之屬性判定而拋「找不到掛鉤」', function() {
            //以全域暫換為假掛鉤, 驗證確實取用全域者
            let saved = ['before', 'after', 'beforeEach', 'afterEach'].map((k) => [k, globalThis[k]])
            let regs = []
            for (let [k] of saved) {
                globalThis[k] = (fn) => regs.push(k)
            }
            try {
                mkCdn().useMocha({ hooks: 5 })
            }
            finally {
                for (let [k, v] of saved) {
                    globalThis[k] = v
                }
            }
            assert.deepStrictEqual(regs.sort(), ['afterEach', 'before', 'beforeEach'])
        })

    })

    describe('createDirLock', function() {

        let lockDirOf = () => path.join(fdTmp, `dl${++cnt}`)

        it('[CD08] staleMs 為大於 0 且不超過 2147483647 之數字: 邊界值有效無警告; 超界、0、非數字警告並取預設 150000', function() {
            let M = '[w-package-tools-e2e createDirLock] invalid opt.staleMs: must be a number greater than 0 and at most 2147483647, using default 150000'
            for (let ok of [1, 0.5, 2147483647, '2147483647', '60000']) {
                assert.deepStrictEqual(warnsOf((o) => createDirLock({ ...o, lockDir: lockDirOf(), staleMs: ok })).warns, [], `staleMs=${String(ok)}`)
            }
            for (let bad of [0, -1, 2147483648, 'x', '', true, [1], NaN, Infinity]) {
                assert.deepStrictEqual(warnsOf((o) => createDirLock({ ...o, lockDir: lockDirOf(), staleMs: bad })).warns, [M], `staleMs=${String(bad)}`)
            }
        })

        it('[CD09] 預設之行程存活判定為 pidExists: 持有者(本行程, 心跳新)為活鎖, judge 回 null; 持有者已結束者為殘留, judge 回其 token', function() {
            let mk = (pid) => {
                let lockDir = lockDirOf()
                fs.mkdirSync(lockDir, { recursive: true })
                fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid, token: 'tok-1', t: Date.now() }))
                return createDirLock({ lockDir })
            }
            assert.strictEqual(mk(process.pid).judge(), null, '持有者存活')
            let dead = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true }).pid
            assert.deepStrictEqual(mk(dead).judge(), { token: 'tok-1' }, '持有者已結束')
            //注入之 isAlive 優先
            let lockDir = lockDirOf()
            fs.mkdirSync(lockDir, { recursive: true })
            fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: process.pid, token: 'tok-2', t: Date.now() }))
            assert.deepStrictEqual(createDirLock({ lockDir, isAlive: () => false }).judge(), { token: 'tok-2' })
            assert.strictEqual(createDirLock({ lockDir, isAlive: () => true }).judge(), null)
        })

    })

    describe('createServiceManager', function() {

        it('[CD10] ownerRetryMs 為 0 至 2147483647 之數字: 邊界值有效無警告; 超界、負數、非數字警告並取預設 1000', function() {
            let M = '[w-package-tools-e2e createServiceManager] invalid opt.ownerRetryMs: must be a number from 0 to 2147483647, using default 1000'
            for (let ok of [0, 1, 2147483647, '2147483647', '5']) {
                assert.deepStrictEqual(warnsOf((o) => createServiceManager(baseSm({ ...o, ownerRetryMs: ok }))).warns, [], `ownerRetryMs=${String(ok)}`)
            }
            for (let bad of [-1, 2147483648, 'x', '', true, [1], NaN, Infinity]) {
                assert.deepStrictEqual(warnsOf((o) => createServiceManager(baseSm({ ...o, ownerRetryMs: bad }))).warns, [M], `ownerRetryMs=${String(bad)}`)
            }
        })

        it('[CD11] portReleaseTimeoutMs 為 0 以上之數字: 0 與大數有效無警告; 負數、非數字警告並取預設 5000', function() {
            let M = '[w-package-tools-e2e createServiceManager] invalid opt.portReleaseTimeoutMs: must be a non-negative number, using default 5000'
            for (let ok of [0, 1, 2147483648, '0', '5000']) {
                assert.deepStrictEqual(warnsOf((o) => createServiceManager(baseSm({ ...o, portReleaseTimeoutMs: ok }))).warns, [], `portReleaseTimeoutMs=${String(ok)}`)
            }
            for (let bad of [-1, 'x', '', true, [1], NaN, Infinity]) {
                assert.deepStrictEqual(warnsOf((o) => createServiceManager(baseSm({ ...o, portReleaseTimeoutMs: bad }))).warns, [M], `portReleaseTimeoutMs=${String(bad)}`)
            }
        })

        it('[CD12] 非一般物件之 opt 一律以必給之 services 先拒(固定訊息): 嚴格鍵之 opt 非一般物件分支不可達(等價證據之釘死)', function() {
            let M = 'createServiceManager: invalid opt.services: must be a non-empty array'
            let rv = Proxy.revocable(baseSm(), {})
            rv.revoke()
            //已撤銷之 Proxy 連字串化都會拋錯, 故訊息以序號標示
            let bads = [null, undefined, 5, 'x', [], () => {}, new Map([['services', [mkSvc()]]]), rv.proxy, Object.create(baseSm())]
            for (let [i, bad] of bads.entries()) {
                assert.throws(() => createServiceManager(bad), { message: M }, `case #${i}`)
            }
        })

    })

    describe('genCdnManifest', function() {

        let roots = { a: 'http://127.0.0.1:9/a.js' }

        it('[CD13] fetch 非函數: 警告「using default the native fetch」並取原生 fetch(本案以不可連之本機埠使其即失敗, 不連外)', async function() {
            getOptReader.resetWarned()
            let warns = []
            await genCdnManifest({ roots, fetch: 5, maxAttempts: 1, retryDelayMs: 0, debug: true, funLog: (m) => warns.push(String(m)) }).then(() => null, () => null)
            assert.deepStrictEqual(warns, ['[w-package-tools-e2e genCdnManifest] invalid opt.fetch: must be a function, using default the native fetch'])
        })

        it('[CD14] maxAttempts 須為 1 至 10 之整數、concurrency 為 1 至 16 之整數: 邊界值有效無警告; 0、越界、非整數警告並取預設 3 與 4', async function() {
            let M_ATT = '[w-package-tools-e2e genCdnManifest] invalid opt.maxAttempts: must be an integer from 1 to 10, using default 3'
            let M_CON = '[w-package-tools-e2e genCdnManifest] invalid opt.concurrency: must be an integer from 1 to 16, using default 4'
            let go = async (over) => {
                getOptReader.resetWarned()
                let warns = []
                await genCdnManifest({ roots, fetch: mkFetch(), retryDelayMs: 0, debug: true, funLog: (m) => warns.push(String(m)), ...over })
                return warns
            }
            for (let ok of [1, 10, '10']) {
                assert.deepStrictEqual(await go({ maxAttempts: ok }), [], `maxAttempts=${String(ok)}`)
            }
            for (let bad of [0, -1, 11, 1.5, 'x', true]) {
                assert.deepStrictEqual(await go({ maxAttempts: bad }), [M_ATT], `maxAttempts=${String(bad)}`)
            }
            for (let ok of [1, 16, '16']) {
                assert.deepStrictEqual(await go({ concurrency: ok }), [], `concurrency=${String(ok)}`)
            }
            for (let bad of [0, -1, 17, 1.5, 'x', true]) {
                assert.deepStrictEqual(await go({ concurrency: bad }), [M_CON], `concurrency=${String(bad)}`)
            }
        })

    })

})
