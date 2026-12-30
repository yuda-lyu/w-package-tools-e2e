import fs from 'fs'
import assert from 'assert/strict'
import { mock } from 'node:test'
import createServiceManager from '../src/createServiceManager.mjs'


//createServiceManager 之收尾: cleanup() 之後不再起任何行程、同一服務之 restart 依序執行、就緒前失敗者收掉自建行程(帳本 sgud/rule/rulebook_ready.md R-SM-1～R-SM-3)
//  spec 句(JSDoc): 起行程前後與每次等待後各檢查一次, 已收尾者結束剛起之行程並拋錯(err.code 為 'E2E_CLEANED_UP'、err.service 為服務名); cleanup 之後才呼叫者照常執行
//  以替身之 spawn／probe／kill 使 cleanup 恰落在各個等待點; 真實行程見 api-serviceCleanup


let MSG = 'createServiceManager: aborted because cleanup() has been called'

let isAborted = (name) => (err) => err.message === MSG && err.code === 'E2E_CLEANED_UP' && err.service === name


//替身: up[port] 為該埠是否有回應; onProbe／onSleep／onBefore／onSpawn 於對應時點(該函數內、結果返回前)被呼叫, 供在該處執行 cleanup
function mkEnv(over = {}) {
    let e = { up: {}, spawns: [], kills: [], alive: new Set(), maxAlive: 0, hook: {}, queries: 0 }
    let fire = async (k, ...a) => {
        await Promise.resolve()
        if (e.hook[k]) {
            await e.hook[k](...a)
        }
    }
    let nProbe = 0
    let svc = (name, port, ext = {}) => ({
        name,
        port,
        readyTimeoutMs: 60000,
        beforeSpawn: async (o) => {
            await fire('before', name, o.phase)
        },
        spawn: ({ args }) => {
            let child = { pid: 1001 + e.spawns.length, name, port, exitCode: null, signalCode: null }
            e.spawns.push([name, ...args])
            e.alive.add(child)
            e.maxAlive = Math.max(e.maxAlive, [...e.alive].filter((c) => c.name === name).length)
            e.up[port] = true
            if (e.hook.spawn) {
                e.hook.spawn(name)
            }
            return child
        },
        ...ext,
    })
    e.sm = createServiceManager({
        services: [svc('backend', 11007, over.backend), svc('frontend', 8080, over.frontend)],
        probe: async (s) => {
            nProbe++
            let r = e.probe ? e.probe(s, nProbe) : !!e.up[s.port]
            await fire('probe', s.name, nProbe)
            return r
        },
        sleep: async (ms) => {
            await fire('sleep', ms)
        },
        killTree: (child) => {
            e.kills.push(child.pid)
            e.alive.delete(child)
            e.up[child.port] = false
        },
        killListeners: () => {
            e.queries++
            return { pids: null, killed: [] } //查詢失敗: 逼出重試之等待
        },
        verifyOwner: async (s) => {
            await fire('verify', s.name)
        },
        log: () => {},
        ...over.opt,
    })
    return e
}

//於第 k 次符合之時點執行 cleanup 一次
let cleanupAt = (e, key, cond = () => true) => {
    let done = false
    e.hook[key] = (...a) => {
        if (!done && cond(...a)) {
            done = true
            e.sm.cleanup()
        }
    }
    return () => done
}


describe('unit-serviceCleanup', function() {


    describe('cleanup() 之後, 進行中之 startServersOnce 不再起行程', function() {

        it('[SG01] cleanup 於初次探測途中: 不起行程、不執行 beforeSpawn, 以固定訊息拒絕, 其後之服務亦不處理', async function() {
            let e = mkEnv()
            let befores = 0
            e.hook.before = () => {
                befores++
            }
            let done = cleanupAt(e, 'probe')
            await assert.rejects(e.sm.startServersOnce(), isAborted('backend'))
            assert.ok(done())
            assert.deepEqual([e.spawns, befores], [[], 0])
        })

        it('[SG02] cleanup 於 beforeSpawn 途中: 不起行程', async function() {
            let e = mkEnv()
            cleanupAt(e, 'before')
            await assert.rejects(e.sm.startServersOnce(), isAborted('backend'))
            assert.deepEqual(e.spawns, [])
        })

        it('[SG03] cleanup 於 spawn 之內同步執行(當時尚無行程可殺): 剛起之行程隨即被結束一次', async function() {
            let e = mkEnv()
            cleanupAt(e, 'spawn')
            await assert.rejects(e.sm.startServersOnce(), isAborted('backend'))
            assert.deepEqual([e.spawns, e.kills, e.alive.size], [[['backend']], [1001], 0])
        })

        it('[SG04] cleanup 於等待就緒之探測、睡眠途中與核對途中: 行程只被結束一次, 不起其後之服務', async function() {
            for (let key of ['probe', 'sleep', 'verify']) {
                let e = mkEnv()
                e.probe = (s, n) => key === 'verify' && n >= 2 //probe、sleep 兩案: 一直未就緒
                cleanupAt(e, key, () => e.spawns.length === 1)
                await assert.rejects(e.sm.startServersOnce(), isAborted('backend'), key)
                assert.deepEqual([e.spawns, e.kills, e.alive.size], [[['backend']], [1001], 0], key)
                assert.deepEqual(e.sm.state('backend'), { owned: false, pid: null, attempted: false }, key)
            }
        })

        it('[SG05] cleanup 於第一個服務就緒之後、第二個服務啟動途中: 兩者皆已結束, 第二個不起', async function() {
            let e = mkEnv()
            cleanupAt(e, 'probe', (name) => name === 'frontend')
            await assert.rejects(e.sm.startServersOnce(), isAborted('frontend'))
            assert.deepEqual([e.spawns, e.kills, e.alive.size], [[['backend']], [1001], 0])
        })

        it('[SG06] 並發等待同一次啟動者亦得同一種拒絕(不包成 E2E_START_FAILED); 沿用既有服務之探測途中 cleanup 亦拒絕', async function() {
            let e = mkEnv()
            e.probe = () => false
            cleanupAt(e, 'sleep')
            let rs = await Promise.allSettled([e.sm.startServersOnce(), e.sm.startServersOnce({ only: ['backend'] })])
            assert.deepEqual(rs.map((r) => [r.status, isAborted('backend')(r.reason)]), [['rejected', true], ['rejected', true]])
            let e2 = mkEnv()
            e2.up[11007] = true
            cleanupAt(e2, 'probe')
            await assert.rejects(e2.sm.startServersOnce(), isAborted('backend'))
            assert.deepEqual(e2.spawns, [])
        })

        it('[SG07] cleanup 之後才呼叫者照常執行, 且不受先前被中止者影響(先前者不結束新起之行程)', async function() {
            let e = mkEnv()
            let release
            let gate = new Promise((resolve) => {
                release = resolve
            })
            let slept
            let atSleep = new Promise((resolve) => {
                slept = resolve
            })
            let nSleep = 0
            e.probe = (s, n) => (s.name === 'backend' && e.spawns.length === 1 ? false : !!e.up[s.port])
            e.hook.sleep = async () => {
                nSleep++
                if (nSleep === 1) {
                    slept()
                    await gate //第一次啟動停在等待就緒
                }
            }
            let p1 = e.sm.startServersOnce({ only: ['backend'] }).then(() => 'ok', (err) => err)
            await atSleep
            e.sm.cleanup()
            await e.sm.startServersOnce({ only: ['backend'] })
            release()
            assert.ok(isAborted('backend')(await p1))
            assert.deepEqual([e.spawns.length, e.kills], [2, [1001]])
            assert.deepEqual(e.sm.state('backend'), { owned: true, pid: 1002, attempted: true })
        })

    })


    describe('cleanup() 之後, 進行中之 restart 不再起行程', function() {

        it('[SG08] 沒有自建行程: cleanup 於探測途中, 不查也不殺監聽者, 不起行程', async function() {
            let e = mkEnv({ opt: { killForeignOnRestart: true } })
            e.up[11007] = true
            cleanupAt(e, 'probe')
            await assert.rejects(e.sm.restart('backend'), isAborted('backend'))
            assert.deepEqual([e.spawns, e.queries], [[], 0])
        })

        it('[SG09] 有自建行程: cleanup 於等待埠釋放之探測、睡眠途中, 不起新行程', async function() {
            for (let key of ['probe', 'sleep']) {
                let e = mkEnv()
                await e.sm.startServersOnce({ only: ['backend'] })
                e.probe = () => true //殺後仍有回應
                cleanupAt(e, key)
                await assert.rejects(e.sm.restart('backend', { args: ['B'] }), isAborted('backend'), key)
                assert.deepEqual([e.spawns, e.alive.size], [[['backend']], 0], key)
            }
        })

        it('[SG10] 查監聽者失敗而等待重試途中 cleanup: 不再查、不起行程', async function() {
            let e = mkEnv({ opt: { killForeignOnRestart: true } })
            e.up[11007] = true
            cleanupAt(e, 'sleep')
            await assert.rejects(e.sm.restart('backend'), isAborted('backend'))
            assert.deepEqual([e.spawns, e.queries], [[], 1])
        })

        it('[SG11] 排隊中之 restart: 前者進行中 cleanup, 兩者皆以固定訊息拒絕, 不起行程', async function() {
            let e = mkEnv()
            await e.sm.startServersOnce({ only: ['backend'] })
            cleanupAt(e, 'before')
            let rs = await Promise.allSettled([e.sm.restart('backend', { args: ['A'] }), e.sm.restart('backend', { args: ['B'] })])
            assert.deepEqual(rs.map((r) => [r.status, isAborted('backend')(r.reason)]), [['rejected', true], ['rejected', true]])
            assert.deepEqual([e.spawns, e.alive.size], [[['backend']], 0])
        })

    })


    describe('同一服務之啟動與重啟依序執行', function() {

        it('[SG12] 並發之 restart: 依呼叫順序各起一次, 同時至多一個自建行程, 最後留下者為最後一次所起', async function() {
            let e = mkEnv()
            await e.sm.startServersOnce({ only: ['backend'] })
            await Promise.all(['A', 'B', 'C'].map((a) => e.sm.restart('backend', { args: [a] })))
            assert.deepEqual(e.spawns, [['backend'], ['backend', 'A'], ['backend', 'B'], ['backend', 'C']])
            assert.deepEqual([e.maxAlive, e.kills, e.sm.state('backend').pid], [1, [1001, 1002, 1003], 1004])
            e.sm.cleanup()
            assert.equal(e.alive.size, 0)
        })

        it('[SG13] 前一次 restart 失敗不影響後一次; startServersOnce 與 restart 並發亦只有一個行程', async function() {
            let e = mkEnv()
            e.hook.verify = () => {
                if (e.spawns.length === 1) {
                    throw new Error('第一次核對失敗')
                }
            }
            let rs = await Promise.allSettled([e.sm.restart('backend', { args: ['A'] }), e.sm.restart('backend', { args: ['B'] })])
            assert.deepEqual(rs.map((r) => r.status), ['rejected', 'fulfilled'])
            assert.equal(rs[0].reason.message, '第一次核對失敗')
            assert.deepEqual([e.spawns, e.alive.size, e.sm.state('backend').pid], [[['backend', 'A'], ['backend', 'B']], 1, 1002])

            let e2 = mkEnv()
            await Promise.all([e2.sm.restart('backend', { args: ['A'] }), e2.sm.startServersOnce({ only: ['backend'] })])
            assert.deepEqual([e2.spawns, e2.maxAlive], [[['backend', 'A']], 1], 'restart 完成後, 啟動沿用之而不另起')
        })

        it('[SG14] 不同服務之 restart 不互相等待', async function() {
            let e = mkEnv()
            let release
            let gate = new Promise((resolve) => {
                release = resolve
            })
            e.hook.before = (name) => (name === 'backend' ? gate : undefined)
            let p = e.sm.restart('backend')
            await e.sm.restart('frontend')
            assert.deepEqual(e.spawns, [['frontend']])
            release()
            await p
            assert.deepEqual(e.spawns, [['frontend'], ['backend']])
        })

    })


    describe('就緒前失敗者收掉自建行程', function() {

        it('[SG15] 就緒逾時、探測拋錯、核對不符: 皆於拋錯前結束自建行程(不待 cleanup), 原錯誤照拋', async function() {
            let rows = [
                ['就緒逾時', { frontend: { readyTimeoutMs: 0 } }, () => false, null, /^server not ready on port 8080 after 0s$/],
                ['探測拋錯', {}, (s, n) => {
                    if (n > 1) {
                        throw new Error('探測壞了')
                    }
                    return false
                }, null, /^探測壞了$/],
                ['核對不符', {}, null, () => {
                    throw new Error('不是本服務')
                }, /^不是本服務$/],
            ]
            for (let [name, over, probe, verify, re] of rows) {
                for (let how of ['start', 'restart']) {
                    let e = mkEnv(over)
                    e.probe = probe
                    e.hook.verify = verify
                    let p = how === 'start' ? e.sm.startServersOnce({ only: ['frontend'] }) : e.sm.restart('frontend')
                    await assert.rejects(p, (err) => re.test(err.message), `${name} ${how}`)
                    assert.deepEqual([e.spawns.length, e.kills, e.alive.size, e.sm.state('frontend').owned], [1, [1001], 0, false], `${name} ${how}`)
                    e.sm.cleanup()
                    assert.deepEqual(e.kills, [1001], `${name} ${how}: cleanup 不重複殺`)
                }
            }
        })

        it('[SG16] 結束自建行程之函數拋錯: 原錯誤照拋', async function() {
            let e = mkEnv({
                backend: { readyTimeoutMs: 0 },
                opt: {
                    killTree: () => {
                        throw new Error('殺不掉')
                    },
                },
            })
            e.probe = () => false
            await assert.rejects(e.sm.startServersOnce(), /^Error: server not ready on port 11007 after 0s$/)
        })

        //spec 句(JSDoc): 終止該行程之函數拋錯者保留其紀錄(原錯誤照拋), 由其後之 cleanup、restart 或啟動再試一次
        //  替身: 第 1 次就緒前失敗, 且 killTree 於 broken 為 true 時拋錯(行程仍在、埠仍有回應)
        let mkStuck = (over = {}) => {
            let e = mkEnv({
                opt: {
                    portReleaseTimeoutMs: 0,
                    killTree: (child) => {
                        e.kills.push(child.pid)
                        if (e.broken) {
                            throw new Error('殺不掉')
                        }
                        e.alive.delete(child)
                        e.up[child.port] = false
                    },
                    verifyOwner: async () => {
                        if (e.fail) {
                            throw new Error('verify failed')
                        }
                    },
                    ...over
                }
            })
            e.broken = true
            e.fail = true
            return e
        }
        let only = { only: ['backend'] }

        it('[SG35] 結束自建行程之函數拋錯: 紀錄保留, 其後 cleanup 再試一次而收掉; cleanup 自己之下殺拋錯者照舊清掉紀錄而不拋', async function() {
            for (let how of ['start', 'restart']) {
                let e = mkStuck()
                await assert.rejects(how === 'start' ? e.sm.startServersOnce(only) : e.sm.restart('backend'), { message: 'verify failed' }, how)
                assert.deepEqual([e.kills, e.alive.size], [[1001], 1], '前提: 下殺失敗, 行程仍在')
                assert.deepEqual([e.sm.state('backend').owned, e.sm.state('backend').pid], [true, 1001], how)
                e.broken = false
                e.sm.cleanup()
                assert.deepEqual([e.kills, e.alive.size, e.sm.state('backend').owned], [[1001, 1001], 0, false], how)
                e.sm.cleanup()
                assert.equal(e.kills.length, 2, '收掉後不再下殺')
            }
            let k = mkStuck()
            await assert.rejects(k.sm.startServersOnce(only), { message: 'verify failed' })
            k.sm.cleanup()
            assert.deepEqual([k.kills, k.sm.state('backend').owned], [[1001, 1001], false])
            k.sm.cleanup()
            assert.equal(k.kills.length, 2, 'cleanup 之下殺拋錯者不再有紀錄')
        })

        it('[SG36] 結束自建行程之函數拋錯後 restart: 再試一次——收掉後起新的; 仍拋錯者以其錯誤拒絕, 紀錄仍在, 不起行程', async function() {
            let e = mkStuck()
            await assert.rejects(e.sm.startServersOnce(only), { message: 'verify failed' })
            await assert.rejects(e.sm.restart('backend'), { message: '殺不掉' })
            assert.deepEqual([e.kills, e.spawns.length, e.sm.state('backend').pid], [[1001, 1001], 1, 1001])
            e.broken = false
            e.fail = false
            await e.sm.restart('backend')
            assert.deepEqual([e.kills, e.spawns.length, [...e.alive].map((c) => c.pid), e.sm.state('backend').pid], [[1001, 1001, 1001], 2, [1002], 1002])
        })

        it('[SG37] 結束自建行程之函數拋錯後首次 startServersOnce: 先再試一次, 不沿用未通過就緒之行程, 亦不另起一個而失去其紀錄', async function() {
            for (let source of ['none', 'auto']) {
                let e = mkStuck(source === 'none' ? {} : { exec: () => ({ status: 1, stdout: '', stderr: '' }), reservation: { source: 'auto', noteOwn: () => {}, killOwnListeners: () => ({ pids: [], killed: [], skipped: [] }) } })
                await assert.rejects(e.sm.restart('backend'), { message: 'verify failed' }, source)
                await assert.rejects(e.sm.startServersOnce(only), { message: '殺不掉' }, source)
                assert.deepEqual([e.kills, e.spawns.length, e.sm.state('backend').pid], [[1001, 1001], 1, 1001], source)
                await assert.rejects(e.sm.startServersOnce(only), { code: 'E2E_START_FAILED' }, '啟動只試一次')
                //另一個: 再試時收掉, 等其放開埠後起新的
                let f = mkStuck({ ...(source === 'none' ? {} : { exec: () => ({ status: 1, stdout: '', stderr: '' }), reservation: { source: 'auto', noteOwn: () => {}, killOwnListeners: () => ({ pids: [], killed: [], skipped: [] }) } }), portReleaseTimeoutMs: 60000 })
                await assert.rejects(f.sm.restart('backend'), { message: 'verify failed' }, source)
                f.broken = false
                f.fail = false
                //收掉後該埠再過兩次等待才放開: 沒有等它者會把舊實例之回應當成可沿用之服務
                let left = 2
                let sleptAtSpawn = -1
                f.hook.sleep = () => {
                    left--
                }
                f.hook.spawn = () => {
                    sleptAtSpawn = 2 - left
                }
                f.probe = () => f.alive.size > 0 || left > 0
                await f.sm.startServersOnce(only)
                assert.deepEqual([f.kills, f.spawns.length, [...f.alive].map((c) => c.pid), sleptAtSpawn], [[1001, 1001], 2, [1002], 2], source)
                //再一個: 收掉後該埠仍有回應者為他人——自動換埠者拒絕沿用, 其餘沿用而不視為自己所起
                let h = mkStuck(source === 'none' ? {} : { exec: () => ({ status: 1, stdout: '', stderr: '' }), reservation: { source: 'auto', noteOwn: () => {}, killOwnListeners: () => ({ pids: [], killed: [], skipped: [] }) } })
                await assert.rejects(h.sm.restart('backend'), { message: 'verify failed' }, source)
                h.broken = false
                h.probe = () => true
                let r = await h.sm.startServersOnce(only).then(() => '沿用', (err) => err.message)
                assert.ok(source === 'none' ? r === '沿用' : /於保留後被他人占用/.test(r), `${source}: ${r}`)
                assert.deepEqual([h.kills, h.spawns.length, h.sm.state('backend').owned], [[1001, 1001], 1, false], source)
            }
        })

    })


    describe('時限為 0: 只檢查一次', function() {

        it('[SG17] readyTimeoutMs 為 0: 起行程後探測一次, 有回應即就緒, 沒有即拒絕而不睡', async function() {
            let e = mkEnv({ backend: { readyTimeoutMs: 0 } })
            let sleeps = 0
            e.hook.sleep = () => {
                sleeps++
            }
            await e.sm.startServersOnce({ only: ['backend'] })
            assert.deepEqual([e.sm.state('backend').owned, sleeps], [true, 0])
        })

        it('[SG18] portReleaseTimeoutMs 為 0: 殺後探測一次, 已釋放者不當成仍被占用(不查監聽者)', async function() {
            let e = mkEnv({ opt: { portReleaseTimeoutMs: 0, killForeignOnRestart: true } })
            await e.sm.startServersOnce({ only: ['backend'] })
            await e.sm.restart('backend')
            assert.deepEqual([e.spawns.length, e.queries], [2, 0])
        })

    })


    describe('每個等待點之後都確認未被收尾; 時限之邊界', function() {

        let events
        let nQuery

        beforeEach(function() {
            events = []
            nQuery = 0
            mock.timers.enable({ apis: ['Date'], now: 0 })
        })

        afterEach(function() {
            mock.timers.reset()
        })

        //依序記下各事件; 時鐘只由 sleep 推進; 查監聽者第一次失敗、其後成功; probes 為各次探測之結果(用完為 false); 給了 at 者於第 at 個事件之內執行 cleanup
        let mkTraced = async ({ own = false, probes = [], opt = {}, backend = {} }, at = -1) => {
            let e = mkEnv({
                backend,
                opt: {
                    pollMs: 100,
                    portReleasePollMs: 100,
                    ownerRetryMs: 100,
                    killListeners: () => {
                        events.push('query')
                        nQuery++
                        return { pids: nQuery === 1 ? null : [], killed: [] }
                    },
                    ...opt,
                },
            })
            if (own) {
                await e.sm.startServersOnce({ only: ['backend'] })
            }
            let k = 0
            e.probe = () => probes[k++] === true
            for (let key of ['probe', 'sleep', 'before', 'spawn', 'verify']) {
                e.hook[key] = (...a) => {
                    events.push(key)
                    if (key === 'sleep') {
                        mock.timers.tick(a[0])
                    }
                    if (events.length - 1 === at) {
                        e.sm.cleanup()
                    }
                }
            }
            return e
        }

        let scenes = [
            {
                name: '啟動',
                probes: [false, false, true],
                act: (e) => e.sm.startServersOnce({ only: ['backend'] }),
                events: ['probe', 'before', 'spawn', 'probe', 'sleep', 'probe', 'verify'],
            },
            {
                name: '重啟: 自建行程已殺而埠一直有回應',
                own: true,
                probes: [true, true, false, true],
                opt: { killForeignOnRestart: true, portReleaseTimeoutMs: 200 },
                act: (e) => e.sm.restart('backend'),
                events: ['probe', 'sleep', 'probe', 'sleep', 'query', 'sleep', 'query', 'probe', 'before', 'spawn', 'probe', 'verify'],
            },
            {
                name: '重啟: 埠為他人占用',
                probes: [true, false, true],
                opt: { killForeignOnRestart: true },
                act: (e) => e.sm.restart('backend'),
                events: ['probe', 'query', 'sleep', 'query', 'probe', 'before', 'spawn', 'probe', 'verify'],
            },
        ]

        it('[SG20] 於任一事件之內 cleanup: 其後不再有任何探測、等待、查詢、掛鉤、起行程或核對, 以固定訊息拒絕, 無存活之行程', async function() {
            for (let scene of scenes) {
                events = []
                nQuery = 0
                let e = await mkTraced(scene)
                await scene.act(e)
                assert.deepEqual(events, scene.events, `${scene.name}: 前提為完整之次序`)
                assert.equal(e.alive.size, 1)
                for (let at = 0; at < scene.events.length; at++) {
                    if (scene.events[at] === 'query') {
                        continue //查監聽者為同步之呼叫, 其間不會執行 cleanup
                    }
                    let label = `${scene.name}, 第 ${at} 個事件(${scene.events[at]})`
                    events = []
                    nQuery = 0
                    e = await mkTraced(scene, at)
                    await assert.rejects(scene.act(e), isAborted('backend'), label)
                    assert.deepEqual(events, scene.events.slice(0, at + 1), label)
                    assert.equal(e.alive.size, 0, label)
                }
            }
        })

        it('[SG21] 等待就緒: 恰到時限即不再探測; 時限為 0 者探測一次後不睡即拒絕', async function() {
            for (let [readyTimeoutMs, waits] of [[200, ['probe', 'sleep', 'probe', 'sleep']], [0, ['probe']]]) {
                events = []
                let e = await mkTraced({ backend: { readyTimeoutMs } })
                await assert.rejects(e.sm.startServersOnce({ only: ['backend'] }), { message: `server not ready on port 11007 after ${readyTimeoutMs / 1000}s` })
                assert.deepEqual(events, ['probe', 'before', 'spawn', ...waits])
            }
        })

        it('[SG40] 探測本身用掉時間而恰到時限者不再睡(等待就緒、等待埠釋放); 時限大於 0 而未到者(1 毫秒)睡一次', async function() {
            //每次探測推進 ms 毫秒
            let slowProbe = (e, ms) => {
                let hook = e.hook.probe
                e.hook.probe = (...a) => {
                    hook(...a)
                    mock.timers.tick(ms)
                }
            }
            for (let [readyTimeoutMs, ms, waits] of [[200, 200, ['probe']], [200, 199, ['probe', 'sleep']], [1, 0, ['probe', 'sleep']]]) {
                events = []
                let e = await mkTraced({ backend: { readyTimeoutMs } })
                if (ms > 0) {
                    slowProbe(e, ms)
                }
                await assert.rejects(e.sm.startServersOnce({ only: ['backend'] }), { message: `server not ready on port 11007 after ${readyTimeoutMs / 1000}s` })
                assert.deepEqual(events, ['probe', 'before', 'spawn', ...waits], `${readyTimeoutMs}, ${ms}`)
            }
            for (let [ms, waits] of [[200, ['probe']], [199, ['probe', 'sleep']]]) {
                events = []
                let e = await mkTraced({ own: true, probes: [true, true], opt: { portReleaseTimeoutMs: 200 } })
                slowProbe(e, ms)
                await e.sm.restart('backend')
                assert.deepEqual(events, [...waits, 'before', 'spawn', 'probe', 'verify'], String(ms))
            }
        })

        it('[SG22] 等待埠釋放: 時限為 0 者探測一次後不睡, 仍有回應亦照常起新行程並記錄', async function() {
            let logs = []
            let e = await mkTraced({ own: true, probes: [true, true], opt: { portReleaseTimeoutMs: 0, log: (m) => logs.push(m) } })
            logs.length = 0
            await e.sm.restart('backend')
            assert.deepEqual(events, ['probe', 'before', 'spawn', 'probe', 'verify'])
            assert.equal(logs[0], '[e2e-setup] port 11007 於 0ms 內仍有回應, 照常繼續')
        })

        it('[SG23] cleanup 之後核對才拋錯: 仍以固定訊息拒絕, 不以核對之錯誤', async function() {
            let e = await mkTraced({ probes: [false, true] })
            e.hook.verify = () => {
                e.sm.cleanup()
                throw new Error('核對失敗')
            }
            await assert.rejects(e.sm.startServersOnce({ only: ['backend'] }), isAborted('backend'))
            assert.equal(e.alive.size, 0)
        })

        it('[SG24] 內建核對因查詢失敗而等待重試途中 cleanup: 不再查詢', async function() {
            let checks = 0
            let e = await mkTraced({
                probes: [false, true],
                opt: {
                    verifyOwner: null,
                    exec: () => {
                        throw new Error('查詢失敗')
                    },
                    onTrace: (ev) => {
                        checks += ev.type === 'owner-check' ? 1 : 0
                    },
                },
            })
            cleanupAt(e, 'sleep')
            await assert.rejects(e.sm.startServersOnce({ only: ['backend'] }), isAborted('backend'))
            assert.deepEqual([checks, e.alive.size], [1, 0])
        })

        it('[SG27] 排隊中之 restart 與 startServersOnce: 前者進行中 cleanup, 輪到時即拒絕而不探測', async function() {
            let e = await mkTraced({}, 1) //第 1 個事件為第一個 restart 之 beforeSpawn
            let ps = [e.sm.restart('backend'), e.sm.restart('backend'), e.sm.startServersOnce({ only: ['backend'] })]
            let rs = await Promise.allSettled(ps)
            assert.deepEqual(rs.map((r) => [r.status, isAborted('backend')(r.reason)]), [['rejected', true], ['rejected', true], ['rejected', true]])
            assert.deepEqual(events, ['probe', 'before'])
        })

    })


    it('[SG28] cleanup 於兩個服務之間: 後一個服務不處理, 其後再呼叫者照常啟動', async function() {
        let e = mkEnv()
        await e.sm.startServersOnce()
        let p = e.sm.startServersOnce() //第一個服務已啟動過, 停在等它之結果
        e.sm.cleanup()
        await assert.rejects(p, isAborted('frontend'))
        await e.sm.startServersOnce()
        assert.deepEqual([e.spawns.length, e.alive.size], [4, 2])
    })

    it('[SG25] 前一次已結束者, 其後之 restart 於呼叫當下即開始(同步結束舊行程)', async function() {
        let e = mkEnv()
        await e.sm.startServersOnce({ only: ['backend'] })
        await new Promise((resolve) => setImmediate(resolve))
        let p = e.sm.restart('backend')
        assert.deepEqual(e.kills, [1001])
        await p
        assert.equal(e.spawns.length, 2)
    })

    it('[SG29] restart 時埠為他人占用而未允許殺外部行程: 拒絕之訊息寫明服務名與埠', async function() {
        let e = mkEnv()
        e.up[11007] = true
        await assert.rejects(e.sm.restart('backend'), { message: 'restart backend: port 11007 被非本行程建立之服務佔用, 且未允許殺外部行程 (killForeignOnRestart=false)' })
        assert.deepEqual([e.spawns, e.queries], [[], 0])
    })

    //spec 句(JSDoc): 已導入 reserveE2ePorts 時, 埠於保留後被他人占用不沿用, 拋錯寫明占用者; 自己所起而尚未收回者不在此限
    describe('自動換埠(保留)時, 已收回自建行程之服務不再視為自己所起', function() {

        let isTaken = (err) => /^服務 backend 之埠 11007 於保留後被他人占用\(.*\), 不沿用、不下殺; 重跑即重選埠$/.test(err.message)
        //exec: 訊息內之占用者查詢以替身回報失敗(不查真實之埠)
        //  portReleaseTimeoutMs 為 0: 收回後之等候只探測一次(等候本身見 [SG34])
        let mkAuto = (over = {}) => mkEnv({ ...over, opt: { portReleaseTimeoutMs: 0, exec: () => ({ status: 1, stdout: '', stderr: '' }), reservation: { source: 'auto', noteOwn: () => {}, killOwnListeners: () => ({ pids: [], killed: [], skipped: [] }) }, ...over.opt } })
        let only = { only: ['backend'] }
        //他人占用: 該埠有回應, 而不是本行程所起(沒有存活之自建行程)
        let occupy = (e) => {
            assert.equal(e.alive.size, 0, '前提: 自建行程已收回')
            e.up[11007] = true
        }

        it('[SG30] 對照: 自己所起而尚未收回者, 其後再啟動與 restart 之後皆沿用, 不另起行程', async function() {
            let e = mkAuto()
            await e.sm.startServersOnce(only)
            await e.sm.startServersOnce(only)
            assert.equal(e.spawns.length, 1)
            let r = mkAuto()
            await r.sm.restart('backend')
            await r.sm.startServersOnce(only)
            assert.equal(r.spawns.length, 1)
        })

        it('[SG31] cleanup 之後埠被他人占用: 再啟動即拒絕, 不沿用, 不起行程', async function() {
            let e = mkAuto()
            await e.sm.startServersOnce(only)
            e.sm.cleanup()
            occupy(e)
            await assert.rejects(e.sm.startServersOnce(only), isTaken)
            assert.deepEqual([e.spawns.length, e.kills], [1, [1001]])
            //spawn 沒有回傳行程物件(無從下殺)者亦清回
            let n = mkAuto({
                backend: {
                    spawn: () => {
                        n.up[11007] = true
                    },
                },
            })
            await n.sm.startServersOnce(only)
            n.sm.cleanup()
            await assert.rejects(n.sm.startServersOnce(only), isTaken)
            //埠未被占用者照常再啟動
            let f = mkAuto()
            await f.sm.startServersOnce(only)
            f.sm.cleanup()
            await f.sm.startServersOnce(only)
            assert.equal(f.spawns.length, 2)
        })

        it('[SG32] 就緒失敗而已收回行程後埠被他人占用: restart 失敗之後、啟動失敗且 cleanup 之後, 再啟動皆拒絕沿用', async function() {
            for (let how of ['start', 'restart']) {
                let fail = true
                let e = mkAuto({
                    opt: {
                        verifyOwner: async () => {
                            if (fail) {
                                throw new Error('verify failed')
                            }
                        },
                    },
                })
                await assert.rejects(how === 'start' ? e.sm.startServersOnce(only) : e.sm.restart('backend'), { message: 'verify failed' }, how)
                fail = false
                occupy(e)
                if (how === 'start') {
                    await assert.rejects(e.sm.startServersOnce(only), { code: 'E2E_START_FAILED' }, '啟動只試一次')
                    e.sm.cleanup()
                }
                await assert.rejects(e.sm.startServersOnce(only), isTaken, how)
                assert.equal(e.spawns.length, 1, how)
            }
        })

        it('[SG33] restart 已收回舊行程而新行程未起(beforeSpawn 或 spawn 拋錯)後埠被他人占用: 拒絕沿用', async function() {
            for (let k of ['beforeSpawn', 'spawn']) {
                let bad = false
                let e = mkAuto({
                    backend: {
                        [k]: k === 'spawn'
                            ? () => {
                                if (bad) {
                                    throw new Error('spawn failed')
                                }
                                let child = { pid: 1001, name: 'backend', port: 11007, exitCode: null, signalCode: null }
                                e.alive.add(child)
                                e.up[11007] = true
                                return child
                            }
                            : async () => {
                                if (bad) {
                                    throw new Error('beforeSpawn failed')
                                }
                            },
                    },
                })
                await e.sm.restart('backend')
                bad = true
                await assert.rejects(e.sm.restart('backend'), { message: `${k} failed` })
                occupy(e)
                await assert.rejects(e.sm.startServersOnce(only), isTaken, k)
            }
        })

        it('[SG34] 收回自建行程後之首次啟動先等舊實例放開埠(同 restart 之輪詢): 放開即起新的; 逾上限才視為他人, 且不印「照常繼續」; 只等一次; 沒有收回過者不等', async function() {
            let sleeps = 0
            let logs = []
            let mk = (ms) => {
                sleeps = 0
                logs = []
                let e = mkAuto({ opt: { portReleaseTimeoutMs: ms, portReleasePollMs: 7, log: (s) => logs.push(s) } })
                return e
            }
            //第 3 次等候後放開
            let e = mk(60000)
            await e.sm.startServersOnce(only)
            e.sm.cleanup()
            occupy(e)
            let polls = []
            e.hook.sleep = (ms) => {
                polls.push(ms)
                if (polls.length === 3) {
                    e.up[11007] = false
                }
            }
            await e.sm.startServersOnce(only)
            assert.deepEqual([e.spawns.length, polls], [2, [7, 7, 7]])
            //一直不放開: 等到上限(以真時鐘 20 毫秒)才拒絕; 收尾後再試不再等
            let f = mk(20)
            await f.sm.startServersOnce(only)
            f.sm.cleanup()
            occupy(f)
            f.hook.sleep = async () => {
                sleeps++
                await new Promise((resolve) => setTimeout(resolve, 5))
            }
            await assert.rejects(f.sm.startServersOnce(only), isTaken)
            assert.ok(sleeps >= 1)
            assert.ok(logs.every((s) => !s.includes('照常繼續')), logs.join(' '))
            f.sm.cleanup()
            sleeps = 0
            await assert.rejects(f.sm.startServersOnce(only), isTaken)
            assert.equal(sleeps, 0)
            //從未起過: 不等
            let n = mk(60000)
            n.up[11007] = true
            n.hook.sleep = () => {
                sleeps++
            }
            await assert.rejects(n.sm.startServersOnce(only), isTaken)
            assert.equal(sleeps, 0)
            //等候途中收尾: 以固定訊息中止, 不起行程
            let c = mk(60000)
            await c.sm.startServersOnce(only)
            c.sm.cleanup()
            occupy(c)
            let done = cleanupAt(c, 'sleep')
            await assert.rejects(c.sm.startServersOnce(only), isAborted('backend'))
            assert.deepEqual([done(), c.spawns.length], [true, 1])
            //該次等候未完成: 其後之啟動仍先等
            c.hook.sleep = () => {
                c.up[11007] = false
            }
            await c.sm.startServersOnce(only)
            assert.equal(c.spawns.length, 2)
        })

    })

    //spec 句(JSDoc): 剛收回自建行程者, 其後之 restart 先等其放開埠(上限 portReleaseTimeoutMs), 仍有回應者才視為他人
    describe('收回自建行程後之 restart 先等埠放開', function() {

        //自建行程被下殺後仍回應, 至第 nWait 次等候後才放開
        let mkSlow = (over, nWait) => {
            let polls = []
            let e = mkEnv({
                opt: {
                    portReleaseTimeoutMs: 60000,
                    portReleasePollMs: 7,
                    killTree: (child) => {
                        e.kills.push(child.pid)
                        e.alive.delete(child)
                    },
                    verifyOwner: async () => {
                        if (e.fail) {
                            throw new Error('verify failed')
                        }
                    },
                    ...over
                }
            })
            e.polls = polls
            e.hook.sleep = (ms) => {
                polls.push(ms)
                if (polls.length >= nWait) {
                    e.up[11007] = false
                }
            }
            return e
        }
        let only = { only: ['backend'] }

        it('[SG38] 就緒失敗後立即 restart、cleanup 之後之 restart: 埠片刻才放開者不判為他人, 等到放開即起新的', async function() {
            for (let how of ['failed', 'cleanup']) {
                for (let killForeignOnRestart of [false, true]) {
                    let e = mkSlow({ killForeignOnRestart }, 3)
                    e.fail = how === 'failed'
                    if (how === 'failed') {
                        await assert.rejects(e.sm.startServersOnce(only), { message: 'verify failed' })
                    }
                    else {
                        await e.sm.startServersOnce(only)
                        e.sm.cleanup()
                    }
                    assert.deepEqual([e.kills, e.up[11007], e.alive.size], [[1001], true, 0], '前提: 已收回而埠仍有回應')
                    e.fail = false
                    await e.sm.restart('backend')
                    assert.deepEqual([e.spawns.length, e.polls, e.queries], [2, [7, 7, 7], 0], `${how} ${killForeignOnRestart}: 不查亦不殺監聽者`)
                }
            }
        })

        it('[SG39] 逾上限仍有回應者才視為他人(依 killForeignOnRestart 處置); 只等一次; 從未起過者不等', async function() {
            let isForeign = /^Error: restart backend: port 11007 被非本行程建立之服務佔用, 且未允許殺外部行程/
            //時限 0: 等候只探測一次
            let e = mkSlow({ portReleaseTimeoutMs: 0 }, Infinity)
            await e.sm.startServersOnce(only)
            e.sm.cleanup()
            let nProbe = 0
            e.probe = () => {
                nProbe++
                return true
            }
            await assert.rejects(e.sm.restart('backend'), isForeign)
            assert.deepEqual([nProbe, e.polls, e.spawns.length], [2, [], 1], '偵測一次、等候一次')
            nProbe = 0
            await assert.rejects(e.sm.restart('backend'), isForeign)
            assert.equal(nProbe, 1, '已等過者不再等')
            //允許時: 等過之後才查監聽者
            let k = mkSlow({ portReleaseTimeoutMs: 0, killForeignOnRestart: true }, Infinity)
            await k.sm.startServersOnce(only)
            k.sm.cleanup()
            await assert.rejects(k.sm.restart('backend'), /查不到 port 11007 之監聽者/)
            assert.equal(k.queries, 3)
            //從未起過: 不等
            let n = mkSlow({}, Infinity)
            n.up[11007] = true
            await assert.rejects(n.sm.restart('backend'), isForeign)
            assert.deepEqual(n.polls, [])
            //等候途中收尾: 以固定訊息中止, 不起行程
            let c = mkSlow({}, Infinity)
            await c.sm.startServersOnce(only)
            c.sm.cleanup()
            let done = cleanupAt(c, 'sleep')
            await assert.rejects(c.sm.restart('backend'), isAborted('backend'))
            assert.deepEqual([done(), c.spawns.length], [true, 1])
        })

    })

    it('[SG26] beforeSpawn 與 spawn 之參數皆附該服務之實際埠', async function() {
        let ports = []
        let e = mkEnv({
            backend: {
                beforeSpawn: async (o) => {
                    ports.push(['before', o.port])
                },
                spawn: (o) => {
                    ports.push(['spawn', o.port])
                    e.up[11007] = true
                    return { pid: 1, exitCode: null, signalCode: null }
                },
            },
        })
        await e.sm.startServersOnce({ only: ['backend'] })
        assert.deepEqual(ports, [['before', 11007], ['spawn', 11007]])
    })

    it('[SG19] JSDoc 與 README 之 createServiceManager 範例不示範 killForeignOnRestart: true', function() {
        let src = fs.readFileSync(new URL('../src/createServiceManager.mjs', import.meta.url), 'utf8')
        let ex = src.slice(src.indexOf(' * @example'), src.indexOf('function createServiceManager('))
        assert.ok(ex.includes('createServiceManager({'), '前提: 取得到範例')
        assert.equal(/killForeignOnRestart/.test(ex), false)
        let md = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8')
        assert.ok(md.includes('createServiceManager'), '前提: README 含本函數')
        assert.equal(/^\s*killForeignOnRestart:\s*true/m.test(md), false)
    })

})
