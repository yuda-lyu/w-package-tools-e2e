import assert from 'assert'
import createServiceManager from '../src/createServiceManager.mjs'


//生命週期管理器之單元測試(假 spawn / probe / kill, 不啟動任何行程): 沿用、spawn、失敗語意、並發、restart 兩分支、cleanup


//假環境: up[port] 代表該 port 是否有回應; spawn 後依 readyAfter 次探測轉為 up
function fakeEnv() {
    let env = {
        up: {},
        spawns: [],
        kills: [],
        listenerKills: [],
        probes: 0,
        readyAfter: {}, //port → 還要幾次探測才 up (Infinity 代表永不就緒)
    }
    env.probe = async (svc) => {
        env.probes++
        let p = svc.port
        if (!env.up[p] && env.readyAfter[p] !== undefined) {
            env.readyAfter[p]--
            if (env.readyAfter[p] <= 0) env.up[p] = true
        }
        return !!env.up[p]
    }
    env.spawnOf = (name, port, readyAfter = 1) => ({ args, env: e }) => {
        let child = { pid: 1000 + env.spawns.length, name, exitCode: null, signalCode: null }
        env.spawns.push({ name, args, env: e })
        env.readyAfter[port] = readyAfter
        return child
    }
    env.killTree = (child) => {
        env.kills.push(child.name)
        let port = child.name === 'backend' ? 11007 : 8080
        env.up[port] = false
        delete env.readyAfter[port]
    }
    env.killListeners = (port) => {
        env.listenerKills.push(port)
        env.up[port] = false
        return { pids: ['9'], killed: ['9'] }
    }
    return env
}

function mkSm(env, over = {}) {
    return createServiceManager({
        services: [
            { name: 'backend', port: 11007, readyTimeoutMs: 80, spawn: env.spawnOf('backend', 11007) },
            { name: 'frontend', port: 8080, readyTimeoutMs: 80, spawn: env.spawnOf('frontend', 8080) },
        ],
        probe: env.probe,
        pollMs: 1,
        portReleaseTimeoutMs: 50,
        portReleasePollMs: 1,
        killTree: env.killTree,
        killListeners: env.killListeners,
        //假 child 沒有真實行程; 就緒核對另見 unit-serviceOwner、api-serviceOwner
        verifyOwner: async () => {},
        log: () => {},
        ...over,
    })
}


describe('createServiceManager', function() {

    it('port 已有服務即沿用: 不 spawn、cleanup 不殺', async function() {
        let env = fakeEnv()
        env.up[11007] = true
        env.up[8080] = true
        let sm = mkSm(env)
        await sm.startServersOnce()
        assert.strict.equal(env.spawns.length, 0)
        assert.strict.deepStrictEqual(sm.state('backend'), { owned: false, pid: null, attempted: true })
        sm.cleanup()
        assert.strict.deepStrictEqual(env.kills, [])
    })

    it('port 無人即 spawn 並等就緒; 之後之呼叫不再探測; cleanup 依反序殺自建並重置, 之後重新偵測', async function() {
        let env = fakeEnv()
        let cleaned = 0
        let sm = mkSm(env, { onCleanup: () => cleaned++ })
        await sm.startServersOnce()
        assert.strict.deepStrictEqual(env.spawns.map((s) => [s.name, s.args, s.env === process.env]), [['backend', [], true], ['frontend', [], true]])
        let probes = env.probes
        await sm.startServersOnce()
        assert.strict.equal(env.probes, probes)
        sm.cleanup()
        assert.strict.deepStrictEqual(env.kills, ['frontend', 'backend'])
        assert.strict.equal(cleaned, 1)
        assert.strict.deepStrictEqual(sm.state('backend'), { owned: false, pid: null, attempted: false })
        await sm.startServersOnce()
        assert.strict.equal(env.spawns.length, 4)
    })

    it('就緒逾時: 首次呼叫拋出含 port 之錯誤; failureMode once 之後之呼叫不重試、亦拋出明示之失敗(帶 code、cause、服務名), 不再補起尚未處理之服務; only 指定未嘗試者仍可啟動', async function() {
        let env = fakeEnv()
        let services = [
            { name: 'backend', port: 11007, readyTimeoutMs: 30, spawn: env.spawnOf('backend', 11007, Infinity) },
            { name: 'frontend', port: 8080, readyTimeoutMs: 80, spawn: env.spawnOf('frontend', 8080) },
        ]
        let sm = mkSm(env, { services })
        let first = await sm.startServersOnce().then(() => null, (err) => err)
        assert.ok(first instanceof Error)
        assert.ok(/server not ready on port 11007 after 0\.03s/.test(first.message), '首次錯誤: 就緒逾時')
        assert.strict.notEqual(first.code, 'E2E_START_FAILED', '首次呼叫拿到原始錯誤')
        assert.strict.deepStrictEqual(env.spawns.map((s) => s.name), ['backend'])
        //修前: 之後之呼叫靜默回傳(吞掉錯誤); 修後: 拋出明示之失敗, 不重試、不補起 frontend
        let later = await sm.startServersOnce().then(() => null, (err) => err)
        assert.ok(later instanceof Error, '之後之呼叫須失敗')
        assert.strict.equal(later.code, 'E2E_START_FAILED')
        assert.strict.equal(later.service, 'backend')
        assert.strict.equal(later.cause, first, 'cause 為首次之原始錯誤')
        assert.ok(later.message.includes('backend') && later.message.includes('11007'), '訊息寫明服務與原因')
        assert.strict.deepStrictEqual(env.spawns.map((s) => s.name), ['backend'], '不重試、不補起其後之服務')
        //再呼叫仍失敗(不是只失敗一次)
        await assert.rejects(sm.startServersOnce(), (err) => err.code === 'E2E_START_FAILED')
        //only 指定另一個未嘗試之服務: 不受 backend 之失敗影響, 照常啟動
        await sm.startServersOnce({ only: ['frontend'] })
        assert.strict.deepStrictEqual(env.spawns.map((s) => s.name), ['backend', 'frontend'])
        //only 指定已失敗者: 仍失敗
        await assert.rejects(sm.startServersOnce({ only: ['backend'] }), (err) => err.code === 'E2E_START_FAILED')
        sm.cleanup()
        assert.strict.deepStrictEqual(env.kills, ['backend', 'frontend']) //未就緒之自建行程於失敗當下即收掉, 其餘由 cleanup 收掉
    })

    it('failureMode once: 並發呼叫共用同一次失敗之啟動, 先到者拿原始錯誤, 其餘亦失敗(不得靜默通過)', async function() {
        let env = fakeEnv()
        let sm = mkSm(env, { services: [{ name: 'backend', port: 11007, readyTimeoutMs: 30, spawn: env.spawnOf('backend', 11007, Infinity) }] })
        let rs = await Promise.allSettled([sm.startServersOnce(), sm.startServersOnce(), sm.startServersOnce()])
        assert.strict.deepStrictEqual(rs.map((r) => r.status), ['rejected', 'rejected', 'rejected'])
        assert.strict.equal(env.spawns.length, 1, '只 spawn 一次')
        assert.ok(/not ready/.test(rs[0].reason.message), '建立啟動者拿原始錯誤')
        assert.strict.equal(rs[1].reason.code, 'E2E_START_FAILED')
        assert.strict.equal(rs[2].reason.code, 'E2E_START_FAILED')
    })

    it('failureMode once: 後續呼叫之包裝錯誤帶首次錯誤之文字(Error 取其 message; 非 Error 之拋出值取其文字; 取不到文字者為 unknown error; 不論拋出何值皆包成同一種錯誤)', async function() {
        //首次錯誤由 beforeSpawn 之拋出值決定(其值原樣成為啟動之 rejection 原因, 不經任何包裝)
        let thrower = Object.defineProperty({}, 'message', {
            enumerable: true,
            get: () => {
                throw new Error('text-thrown-by-caller')
            },
        })
        let cases = [
            [new Error('boom-1'), '首次錯誤: boom-1)'],
            [new Error(''), '首次錯誤: unknown error)'],
            ['plain-str', '首次錯誤: plain-str)'],
            [undefined, '首次錯誤: unknown error)'],
            [null, '首次錯誤: unknown error)'],
            [{ code: 'E1' }, '首次錯誤: {"code":"E1"})'],
            //轉不成字串、讀取即拋錯者
            [Object.create(null), '首次錯誤: {})'],
            [thrower, '首次錯誤: unknown error)'],
        ]
        let settle = (p) => p.then(() => ({ threw: false }), (err) => ({ threw: true, err }))
        for (let [thrown, tail] of cases) {
            let env = fakeEnv()
            let beforeSpawn = () => {
                throw thrown
            }
            let services = [{ name: 'backend', port: 11007, readyTimeoutMs: 30, spawn: env.spawnOf('backend', 11007), beforeSpawn }]
            let sm = mkSm(env, { services })
            let first = await settle(sm.startServersOnce())
            assert.strict.equal(first.threw, true)
            assert.strict.equal(first.err, thrown, '首次呼叫拿到原樣之拋出值')
            let later = await settle(sm.startServersOnce())
            assert.strict.equal(later.threw, true, '之後之呼叫須失敗')
            assert.ok(later.err instanceof Error, 'later 為包裝之 Error(拋出值為 undefined 時亦然)')
            assert.strict.equal(later.err.code, 'E2E_START_FAILED')
            assert.strict.equal(later.err.service, 'backend')
            assert.strict.equal(later.err.cause, thrown)
            assert.ok(later.err.message.endsWith(tail), later.err.message)
            assert.strict.equal(env.spawns.length, 0, 'beforeSpawn 拋錯即不 spawn')
        }
    })

    it('failureMode once: cleanup 後重置失敗狀態, 之後之呼叫重新偵測與啟動', async function() {
        let env = fakeEnv()
        let sm = mkSm(env, { services: [{ name: 'backend', port: 11007, readyTimeoutMs: 30, spawn: env.spawnOf('backend', 11007, Infinity) }] })
        await assert.rejects(sm.startServersOnce(), /not ready/)
        await assert.rejects(sm.startServersOnce(), (err) => err.code === 'E2E_START_FAILED')
        sm.cleanup()
        env.readyAfter = {}
        env.up[11007] = true
        await sm.startServersOnce() //重新偵測: 埠已有服務即沿用, 不拋
        assert.strict.equal(sm.state('backend').attempted, true)
    })

    it('failureMode sticky: 之後之呼叫持續拋出同一錯誤, 直到 cleanup', async function() {
        let env = fakeEnv()
        let sm = mkSm(env, { failureMode: 'sticky', services: [{ name: 'backend', port: 11007, readyTimeoutMs: 30, spawn: env.spawnOf('backend', 11007, Infinity) }] })
        await assert.rejects(sm.startServersOnce(), /not ready/)
        await assert.rejects(sm.startServersOnce(), /not ready/)
        assert.strict.equal(env.spawns.length, 1)
        sm.cleanup()
        env.readyAfter = {}
        env.up[11007] = true
        await sm.startServersOnce()
    })

    it('並發呼叫共用同一個進行中之啟動(只 spawn 一次, 兩者皆等到就緒)', async function() {
        let env = fakeEnv()
        let sm = mkSm(env, { services: [{ name: 'backend', port: 11007, readyTimeoutMs: 200, spawn: env.spawnOf('backend', 11007, 3) }] })
        await Promise.all([sm.startServersOnce(), sm.startServersOnce()])
        assert.strict.equal(env.spawns.length, 1)
        assert.strict.equal(env.up[11007], true)
    })

    it('only: 只處理指定服務', async function() {
        let env = fakeEnv()
        let sm = mkSm(env)
        await sm.startServersOnce({ only: ['backend'] })
        assert.strict.deepStrictEqual(env.spawns.map((s) => s.name), ['backend'])
    })

    it('restart(有自建): 殺自建樹 → 等 port 釋放 → 以 args 與合併後 env spawn; env 只作用於本次; 不改一次性狀態', async function() {
        let env = fakeEnv()
        let sm = mkSm(env)
        await sm.startServersOnce({ only: ['backend'] })
        await sm.restart('backend', { args: ['./test/_tmp/s.json'], env: { EM_SRC_PORT: '1' } })
        assert.strict.deepStrictEqual(env.kills, ['backend'])
        let last = env.spawns[env.spawns.length - 1]
        assert.strict.deepStrictEqual(last.args, ['./test/_tmp/s.json'])
        assert.strict.equal(last.env.EM_SRC_PORT, '1')
        assert.strict.equal(last.env.PATH, process.env.PATH)
        await sm.restart('backend', { args: ['./settings.json'] })
        assert.strict.equal(env.spawns[env.spawns.length - 1].env, process.env)
        assert.strict.equal(sm.state('backend').owned, true)
        assert.strict.deepStrictEqual(env.listenerKills, [])
    })

    it('restart(無自建而 port 被佔用): killForeignOnRestart=false 拋錯不殺; true 則殺監聽者後 spawn', async function() {
        let env = fakeEnv()
        env.up[11007] = true
        let sm = mkSm(env)
        await assert.rejects(sm.restart('backend'), /killForeignOnRestart=false/)
        assert.strict.deepStrictEqual(env.listenerKills, [])
        let sm2 = mkSm(env, { killForeignOnRestart: true })
        await sm2.restart('backend', { args: ['./settings.json'] })
        assert.strict.deepStrictEqual(env.listenerKills, [11007])
        assert.strict.equal(sm2.state('backend').owned, true)
    })

    it('restart 後再 startServersOnce: 沿用 restart 之自建實例(不重複 spawn), cleanup 仍殺它', async function() {
        let env = fakeEnv()
        env.up[8080] = true
        let sm = mkSm(env)
        await sm.restart('backend', { args: ['./settings.json'] })
        await sm.startServersOnce()
        assert.strict.equal(env.spawns.length, 1)
        sm.cleanup()
        assert.strict.deepStrictEqual(env.kills, ['backend'])
    })

    it('beforeSpawn: 只在確定要 spawn 時呼叫並等完才 spawn (沿用時不呼叫); restart 帶 phase=restart、合併後 env 與 hookArg', async function() {
        let env = fakeEnv()
        env.up[8080] = true
        let calls = []
        let beforeSpawn = async (o) => {
            await new Promise((resolve) => setTimeout(resolve, 5))
            calls.push({ phase: o.phase, args: o.args, hookArg: o.hookArg, spawnsSoFar: env.spawns.length, em: o.env.EM_SRC_PORT })
        }
        let services = [
            { name: 'backend', port: 11007, readyTimeoutMs: 80, spawn: env.spawnOf('backend', 11007), beforeSpawn },
            { name: 'frontend', port: 8080, readyTimeoutMs: 80, spawn: env.spawnOf('frontend', 8080), beforeSpawn },
        ]
        let sm = mkSm(env, { services })
        await sm.startServersOnce()
        assert.strict.deepStrictEqual(calls, [{ phase: 'start', args: [], hookArg: null, spawnsSoFar: 0, em: process.env.EM_SRC_PORT }])
        await sm.restart('backend', { args: ['./s.json'], env: { EM_SRC_PORT: '1' }, hookArg: { reseed: true } })
        assert.strict.deepStrictEqual(calls[1], { phase: 'restart', args: ['./s.json'], hookArg: { reseed: true }, spawnsSoFar: 1, em: '1' })
        assert.strict.equal(env.spawns.length, 2)
    })

    it('restart(有自建但殺後 port 仍被佔): killForeignOnRestart=true 殺監聽者後 spawn; false 只記錄並照常 spawn', async function() {
        for (let kf of [true, false]) {
            let env = fakeEnv()
            //模擬另一個同專案實例: 殺自建樹後 port 仍有回應
            let killTree = (child) => {
                env.kills.push(child.name)
            }
            let sm = mkSm(env, { killForeignOnRestart: kf, killTree })
            await sm.startServersOnce({ only: ['backend'] })
            await sm.restart('backend', { args: ['./s.json'] })
            assert.strict.deepStrictEqual(env.kills, ['backend'])
            assert.strict.deepStrictEqual(env.listenerKills, kf ? [11007] : [], `kf=${kf}`)
            assert.strict.deepStrictEqual(env.spawns.map((s) => s.args), [[], ['./s.json']], `kf=${kf}`)
            assert.strict.equal(sm.state('backend').owned, true)
        }
    })

    //規格: 自訂 probe 只認恰為 true, 回傳布林以外者以固定訊息拒絕(指出回傳型別之規定)
    it('[SM-PB1] 自訂 probe 回傳布林以外(undefined、null、物件、字串、數字、Boolean 物件; 同步與 Promise 皆然)即拒絕: startServersOnce 於 spawn 之前拋固定訊息, 不沿用', async function() {
        let M = 'createServiceManager: invalid return value of opt.probe: must be true or false (or a promise of it)'
        for (let bad of [undefined, null, { ok: false, status: 404 }, {}, [], 'false', 'SECRET-VALUE', '', 1, 0, Object(true), Object(false)]) {
            for (let probe of [async () => bad, () => bad]) {
                let env = fakeEnv()
                let sm = mkSm(env, { probe })
                await assert.rejects(sm.startServersOnce({ only: ['backend'] }), { message: M })
                assert.strict.equal(env.spawns.length, 0)
            }
        }
    })

    it('[SM-PB2] 其餘三個使用處(等就緒、等埠釋放、無自建行程之 restart)同樣拒絕; 布林值照常(同步回傳之 true／false 亦可)', async function() {
        let M = { message: 'createServiceManager: invalid return value of opt.probe: must be true or false (or a promise of it)' }
        //等就緒: spawn 之前回 false、之後回物件
        let env = fakeEnv()
        let sm = mkSm(env, { probe: () => (env.spawns.length > 0 ? { ok: true } : false) })
        await assert.rejects(sm.startServersOnce({ only: ['backend'] }), M)
        assert.strict.equal(env.spawns.length, 1)
        sm.cleanup()
        assert.strict.deepStrictEqual(env.kills, ['backend'], '已起之行程由 cleanup 收掉')
        //等埠釋放: 自建行程被殺之後回 0
        let env2 = fakeEnv()
        let sm2 = mkSm(env2, { probe: () => (env2.kills.length > 0 ? 0 : env2.spawns.length > 0) })
        await sm2.startServersOnce({ only: ['backend'] })
        await assert.rejects(sm2.restart('backend'), M)
        assert.strict.equal(env2.spawns.length, 1, '未確認釋放即不再 spawn')
        //無自建行程之 restart: 不得把非布林值當成「有人占用」而下殺
        let env3 = fakeEnv()
        let sm3 = mkSm(env3, { probe: () => 'occupied', killForeignOnRestart: true })
        await assert.rejects(sm3.restart('backend'), M)
        assert.strict.deepStrictEqual([env3.listenerKills, env3.spawns.length], [[], 0])
        //布林值照常
        let env4 = fakeEnv()
        let sm4 = mkSm(env4, { probe: () => env4.spawns.length > 0 })
        await sm4.startServersOnce({ only: ['backend'] })
        assert.strict.equal(sm4.state('backend').owned, true)
        sm4.cleanup()
    })

    it('參數檢查', function() {
        assert.throws(() => createServiceManager({ services: [] }), { message: 'createServiceManager: invalid opt.services: must be a non-empty array' })
        assert.throws(() => createServiceManager({ services: [{ name: 'a', port: 1 }] }), { message: 'createServiceManager: invalid opt.services: must be an array of services each with name, port and spawn' })
        assert.throws(() => createServiceManager({ services: [{ name: 'a', port: 1, spawn: () => {} }], failureMode: 'x' }), { message: 'createServiceManager: invalid opt.failureMode: must be one of once, sticky' })
        assert.throws(() => createServiceManager({ services: [{ name: 'a', port: 1, spawn: () => {}, beforeSpawn: 'x' }] }), { message: 'createServiceManager: invalid opt.services: must be an array of services whose beforeSpawn is a function when given' })
        assert.throws(() => createServiceManager({ services: [{ name: 'a', port: 1, spawn: () => {} }, { name: 'a', port: 2, spawn: () => {} }] }), { message: 'createServiceManager: invalid opt.services: must be an array of services with unique names' })
        let sm = createServiceManager({ services: [{ name: 'a', port: 1, spawn: () => {} }] })
        assert.throws(() => sm.state('b'), { message: 'createServiceManager: invalid name: must be the name of a declared service' })
    })

})
