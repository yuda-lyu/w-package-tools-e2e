import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import pidExists from '../src/pidExists.mjs'
import resolveE2ePort, { resolvedBasePorts } from '../src/resolveE2ePort.mjs'
import { waitPortsFree } from '../src/checkPortFree.mjs'
import createBaselineCollector from '../src/createBaselineCollector.mjs'
import createDirLock from '../src/createDirLock.mjs'
import reserveE2ePorts from '../src/reserveE2ePorts.mjs'
import createServiceManager from '../src/createServiceManager.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import killPortListeners from '../src/killPortListeners.mjs'
import planE2eShards from '../src/planE2eShards.mjs'
import waitScrollIdle from '../src/waitScrollIdle.mjs'
import waitStyleSheets from '../src/waitStyleSheets.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'
import inkRect from '../src/inkRect.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'
import writeBaselineIfChanged, { resolveKeepSame } from '../src/writeBaselineIfChanged.mjs'
import runBaselineCase from '../src/runBaselineCase.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import loadCdnManifest from '../src/loadCdnManifest.mjs'
import pollUntil from '../src/pollUntil.mjs'
import { PNG } from 'pngjs'
import { deadPid, makeFixture, mkCtx, mkRoute, mkReq, sleep } from './tools/cdnLocalFixture.mjs'
import { psOut, ok, fakeExec } from './tools/portPidsFake.mjs'
import { isTableCall, procTableOk } from './tools/procTableFake.mjs'


//輸入參數之檢測(主控規格〈輸入參數之檢測機制〉K3、K4、K9、O1、V4; 使用端之回饋之本套件部分)之單元測試:
//  TE2 pidExists(無效 pid 一律 false, 不得讓 0、負數、空值到達 kill)、TE3 計時毫秒(上限 2147483647, 超過視為未給; 超過即被 Node 改以 1ms 觸發)、
//  TE9 埠(1 至 65535 之整數, 數字字串轉換一次; 訊息不回顯輸入值)、
//  TE19～TE21 手寫之 opt 解析與數值檢查(killPortListeners、planE2eShards、waitScrollIdle、waitStyleSheets、waitColResizeOverlay、captureStableWithBox、
//  canvasInkRects、inkRect、itemsUnionBox: 數字字串轉換一次後使用, NaN、Infinity、十六進位字串、布林、超界視為無效; compareImageDirs 路徑改以 chkPath 判定而訊息不變)
//  帳本 sgud/rule/rulebook.md 之 R-IC-*


let fdTmp = fileURLToPath(new URL('./_tmp/inputChecks/', import.meta.url))
let cnt = 0
let dirOf = () => {
    let fd = path.join(fdTmp, `c${++cnt}`)
    fs.mkdirSync(fd, { recursive: true })
    return fd
}
let TIMER_MAX = 2147483647

//記錄執行期間交給全域 setTimeout 之毫秒引數(不倚賴計時精度: Windows 計時器解析度可達 15.6ms); delay 為該計時器是否經 wsemi delay 設定(依呼叫堆疊);
//shrink(ms) 為真者改以 1ms 實際觸發(只縮短等待, 記錄仍為原引數), 供驗證「預設 1000ms」等不真等之情形
let timerLog = async (fn, shrink = () => false) => {
    let seen = []
    let orig = globalThis.setTimeout
    globalThis.setTimeout = function(f, ms, ...args) {
        seen.push({ ms, delay: /wsemi[\\/]src[\\/]delay\.mjs/.test(String(new Error().stack)) })
        return orig.call(this, f, shrink(ms) ? 1 : ms, ...args)
    }
    try {
        await fn()
    }
    finally {
        globalThis.setTimeout = orig
    }
    return seen
}


describe('unit-inputChecks', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('pidExists(TE2)', function() {

        it('[IC01] 無效 pid 一律 false 且不探測(0、負數、空值、非整數、超出 pid_t、非十進位字串、非原始值): kill(0, 0) 作用於本行程群組, 不得以轉型放行', function() {
            let calls = []
            let spy = (p, s) => {
                calls.push([p, s])
                return true
            }
            // eslint-disable-next-line no-new-wrappers
            let bads = [undefined, null, '', '  ', 0, '0', -1, '-1', NaN, Infinity, 1.5, '1.5', '0x10', '1e400', 2147483648, '2147483648', 1e21, true, false, [], [process.pid], {}, 10n, Symbol('x'), () => 1, new Number(process.pid)]
            for (let bad of bads) {
                assert.strictEqual(pidExists(bad), false, `真實探測 pid=${typeof bad === 'bigint' || typeof bad === 'symbol' ? String(bad) : JSON.stringify(bad)}`)
                assert.strictEqual(pidExists(bad, { kill: spy }), false, `注入 kill pid=${typeof bad === 'bigint' || typeof bad === 'symbol' ? String(bad) : JSON.stringify(bad)}`)
            }
            assert.deepStrictEqual(calls, [], '無效 pid 不得到達 kill')
        })

        it('[IC02] 有效 pid(數字、十進位數字字串、含頭尾空白)依真實行程判定; 已結束之行程為 false', function() {
            for (let v of [process.pid, String(process.pid), ` ${process.pid} `]) {
                assert.strictEqual(pidExists(v), true, `pid=${JSON.stringify(v)}`)
            }
            assert.strictEqual(pidExists(deadPid()), false)
        })

        it('[IC03] 注入 kill(測試接縫): 以數值呼叫 kill(n, 0); 成功與 EPERM 為存在, 只有 ESRCH 為不存在(其他錯誤保守視為存在, 同 wsemi isPidAlive); opt 非預期之輸入視為未給', function() {
            let calls = []
            let mkKill = (code) => (p, s) => {
                calls.push([p, s])
                if (code) {
                    throw Object.assign(new Error('x'), { code })
                }
                return true
            }
            assert.strictEqual(pidExists('1234', { kill: mkKill('') }), true)
            assert.strictEqual(pidExists(' 1234 ', { kill: mkKill('EPERM') }), true)
            assert.strictEqual(pidExists(1234, { kill: mkKill('ESRCH') }), false)
            assert.strictEqual(pidExists(1234, { kill: mkKill('EOTHER') }), true, '無法判定不存在者保守視為存在(不把活著之持有者誤判為已死)')
            assert.deepStrictEqual(calls, [[1234, 0], [1234, 0], [1234, 0], [1234, 0]], '以數值與訊號 0 呼叫')
            for (let bad of [undefined, null, 5, 'x', [], () => null, { kill: 'x' }, { kill: null }, { kill: 5 }]) {
                assert.strictEqual(pidExists(process.pid, bad), true, `opt=${String(JSON.stringify(bad))} 視為未給, 走真實探測`)
            }
        })

    })

    describe('createDirLock staleMs(TE3)', function() {

        let judgeWith = (staleMs, ageMs) => {
            let lockDir = path.join(dirOf(), '.lock')
            let a = createDirLock({ lockDir, staleMs: 60000 })
            assert.strictEqual(a.tryLock(), true)
            let tok = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8')).token
            let b = createDirLock({ lockDir, staleMs, isAlive: () => true, now: () => Date.now() + ageMs })
            let r = b.judge()
            a.release()
            return { r, tok }
        }

        it('[IC04] staleMs 超過計時上限 2147483647 視為未給(取預設 150000), 數字字串轉為數值: 心跳 200 秒前者, 超限值不得使其被當成存活', function() {
            for (let bad of [TIMER_MAX + 1, 3e9, 1e21, '3000000000', '0x10', 'abc', '', 0, -1, NaN, Infinity, null, undefined, true, {}, []]) {
                let { r, tok } = judgeWith(bad, 200000)
                assert.deepStrictEqual(r, { token: tok }, `staleMs=${typeof bad === 'object' ? JSON.stringify(bad) : String(bad)} 應取預設 150000(心跳已逾 200 秒, 判殘留)`)
            }
            let ok1 = judgeWith(TIMER_MAX, 200000)
            assert.strictEqual(ok1.r, null, '上限值本身有效: 200 秒前之心跳仍新鮮')
            let ok2 = judgeWith(' 400000 ', 200000)
            assert.strictEqual(ok2.r, null, '數字字串去頭尾空白後轉為數值(K4)')
            let st = judgeWith('1000', 200000)
            assert.deepStrictEqual(st.r, { token: st.tok }, '數字字串 1000 轉為數值後, 200 秒前之心跳逾期')
        })

    })

    describe('resolveE2ePort(TE9, K9)', function() {

        it('[IC05] 訊息為固定詞彙, 不回顯輸入值(位移之環境變數值、基準埠、算得之埠); 基準埠以 1 至 65535 之整數判定(數字字串去頭尾空白後轉換), 非原始數字(陣列、布林、十六進位字串)無效', function() {
            let msgOf = (fn) => {
                try {
                    fn()
                }
                catch (err) {
                    return String(err.message)
                }
                return null
            }
            let M_BASE = 'resolveE2ePort: invalid basePort: must be an integer from 1 to 65535'
            let m1 = msgOf(() => resolveE2ePort(8080, { env: { E2E_PORT_OFFSET: '12ab' } }))
            assert.strictEqual(m1, 'resolveE2ePort: invalid E2E_PORT_OFFSET: must be a non-negative integer')
            assert.ok(!/12ab/.test(m1), `不得回顯位移之值: ${m1}`)
            let m2 = msgOf(() => resolveE2ePort('S3NT1N3L', { env: { E2E_PORT_OFFSET: '1' } }))
            assert.strictEqual(m2, M_BASE)
            assert.ok(!/S3NT1N3L/.test(m2), `不得回顯基準埠: ${m2}`)
            let m3 = msgOf(() => resolveE2ePort(65500, { env: { E2E_PORT_OFFSET: '137' } }))
            assert.strictEqual(m3, 'resolveE2ePort: invalid E2E_PORT_OFFSET: must be an offset that keeps the port at most 65535')
            assert.ok(!/65500|137|65637/.test(m3), `不得回顯基準埠、位移與算得之埠: ${m3}`)
            for (let bad of [0, -1, 65536, 1.5, 'x', '', null, undefined, NaN, Infinity, true, false, [8080], {}, '0x50', '1e400', 10n]) {
                assert.throws(() => resolveE2ePort(bad, { env: { E2E_PORT_OFFSET: '1' } }), { message: M_BASE }, typeof bad === 'bigint' ? String(bad) : JSON.stringify(bad))
            }
            assert.strictEqual(resolveE2ePort(' 8080 ', { env: { E2E_PORT_OFFSET: '1' } }), 8081, '數字字串去頭尾空白後轉換, 回傳數值')
            assert.strictEqual(resolveE2ePort('65535', { env: { E2E_PORT_OFFSET: '0' } }), '65535', '位移為 0 時原樣回傳(不驗證、不轉型, 與未支援位移前一致)')
        })

    })

    describe('埠陣列(runShardedE2e.ports、reserveE2ePorts.basePorts; TE9, K9)', function() {

        let mkRoot = () => {
            let root = dirOf()
            fs.mkdirSync(path.join(root, 'test'), { recursive: true })
            fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), 'describe(\'x\', function() {})\n')
            return root
        }

        it('[IC06] runShardedE2e.ports: 元素須為 1 至 65535 之整數或其十進位字串(轉換一次); 陣列、布林、十六進位字串、小數無效; 訊息不回顯輸入值', async function() {
            let root = mkRoot()
            let run = (ports) => runShardedE2e({ root, ports, plan: true, availMemGb: 64, log: () => {} })
            let M_PORTS = 'runShardedE2e: invalid opt.ports: must be an array of integers from 1 to 65535'
            for (let bad of [[0], [-1], [65536], [1.5], ['x'], [''], [null], [NaN], [Infinity], [true], [[8080]], [{}], ['0x50'], ['1e400'], [10n]]) {
                await assert.rejects(run(bad), { message: M_PORTS }, typeof bad[0] === 'bigint' ? String(bad[0]) : JSON.stringify(bad))
            }
            let err = await run([71234, 'S3NT1N3L']).then(() => null, (e) => e)
            assert.ok(err && err.message === M_PORTS, String(err && err.message))
            assert.ok(!/71234|S3NT1N3L/.test(err.message), `不得回顯輸入值: ${err.message}`)
            let r = await run(['8080', ' 8180 ', 8080])
            assert.strictEqual(r.planned, true, '數字字串與重複之埠可通過')
        })

        it('[IC07] reserveE2ePorts.basePorts: 數字字串視為埠(去頭尾空白), 十六進位字串、陣列、布林無效; 訊息不回顯輸入值', function() {
            let M_BASEPORTS = 'reserveE2ePorts: invalid basePorts: must be an array of integers from 1 to 65535'
            for (let bad of [['0x50'], [[8080]], [true], [{}], ['1e400'], [10n]]) {
                assert.throws(() => reserveE2ePorts(bad, { env: {} }), { message: M_BASEPORTS }, typeof bad[0] === 'bigint' ? String(bad[0]) : JSON.stringify(bad))
            }
            let err = null
            try {
                reserveE2ePorts([71234, 'S3NT1N3L'], { env: {} })
            }
            catch (e) {
                err = e
            }
            assert.ok(err && err.message === M_BASEPORTS, String(err && err.message))
            assert.ok(!/71234|S3NT1N3L/.test(err.message), `不得回顯輸入值: ${err.message}`)
        })

    })

    describe('runShardedE2e 計時與埠選項(TE3、TE9; plan 模式 debug 列出非預期之選項, 不起任何行程)', function() {

        let root
        before(function() {
            root = dirOf()
            fs.mkdirSync(path.join(root, 'test'), { recursive: true })
            fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), 'describe(\'x\', function() {})\n')
        })

        let flagged = async (over) => {
            let logs = []
            await runShardedE2e({ root, ports: [], plan: true, debug: true, availMemGb: 64, log: (s) => logs.push(String(s)), ...over })
            return logs.filter((l) => /^\[shard\] invalid opt\./.test(l))
        }
        let timerKeys = [['groupTimeoutMs', 14400000], ['progressMs', 300000], ['treeSampleMs', 10000]]
        let show = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))

        it('[IC08] 計時毫秒(groupTimeoutMs、progressMs、treeSampleMs)須為 1 至 2147483647 之整數(數字字串轉換一次): 0、負數、小數、超過上限(Node 會改以 1ms 觸發)、十六進位字串、非數字視為未給(取預設並於 debug 記錄)', async function() {
            let bads = [0, -1, 1.5, NaN, Infinity, TIMER_MAX + 1, 3e9, 1e21, '3000000000', '0x10', 'abc', '', true, {}, []]
            for (let [key, def] of timerKeys) {
                for (let bad of bads) {
                    let fl = await flagged({ [key]: bad })
                    assert.strictEqual(fl.length, 1, `${key}=${show(bad)} 應被記為非預期: ${JSON.stringify(fl)}`)
                    assert.strictEqual(fl[0], `[shard] invalid opt.${key}: must be an integer from 1 to 2147483647, using default ${def}`, '固定詞彙(V19 格式: 含期望之種類描述與預設, 不含輸入值)')
                }
                for (let good of [1, TIMER_MAX, 250000, '200', ' 200 ']) {
                    assert.deepStrictEqual(await flagged({ [key]: good }), [], `${key}=${show(good)} 為有效值`)
                }
            }
        })

        it('[IC09] portWaitMs 同計時毫秒(1 至 2147483647); portStep 為 1 至 65535 之整數; portTries 為正整數; memPerInstanceGb 為正數: 其餘視為未給(取預設並於 debug 記錄)', async function() {
            //[鍵, 預設, 無效值, 有效值, 期望之種類描述]; portTries 之 4294967296 為正整數(count)之上界(含)以外
            let cases = [
                ['portWaitMs', 1800000, [0, -1, 1.5, TIMER_MAX + 1, 3e9, '0x10', 'abc', true], [1, TIMER_MAX, '500'], 'an integer from 1 to 2147483647'],
                ['portStep', 100, [0, -1, 1.5, 65536, 70000, 1e21, '0x10', 'abc', true], [1, 65535, '100'], 'an integer from 1 to 65535'],
                ['portTries', 20, [0, -1, 1.5, NaN, Infinity, 4294967296, '0x10', 'abc', true], [1, 5, '5'], 'a positive integer'],
                ['memPerInstanceGb', 1.5, [0, -1, NaN, Infinity, '0x10', 'abc', true], [0.5, 2, '2'], 'a positive number'],
            ]
            for (let [key, def, bads, goods, desc] of cases) {
                for (let bad of bads) {
                    let fl = await flagged({ [key]: bad })
                    assert.strictEqual(fl.length, 1, `${key}=${show(bad)} 應被記為非預期: ${JSON.stringify(fl)}`)
                    assert.strictEqual(fl[0], `[shard] invalid opt.${key}: must be ${desc}, using default ${def}`, '固定詞彙(V19 格式: 含期望之種類描述與預設, 不含輸入值)')
                }
                for (let good of goods) {
                    assert.deepStrictEqual(await flagged({ [key]: good }), [], `${key}=${show(good)} 為有效值`)
                }
            }
        })

        it('[IC09c] mochaArgs 須為字串陣列、exclude 須為陣列: 其餘視為未給(取預設並於 debug 記錄, 不含輸入值); null 與未給不記錄', async function() {
            for (let bad of ['x', 5, true, {}, [1], ['--timeout', 5], [null]]) {
                assert.deepStrictEqual(await flagged({ mochaArgs: bad }), ['[shard] invalid opt.mochaArgs: must be an array of strings, using default ["--timeout","180000"]'], `mochaArgs=${show(bad)}`)
            }
            for (let good of [undefined, null, [], ['--timeout', '5']]) {
                assert.deepStrictEqual(await flagged({ mochaArgs: good }), [], `mochaArgs=${show(good)} 不記錄`)
            }
            for (let bad of ['x', 5, true, {}]) {
                assert.deepStrictEqual(await flagged({ exclude: bad }), ['[shard] invalid opt.exclude: must be an array, using default []'], `exclude=${show(bad)}`)
            }
            for (let good of [undefined, null, [], ['docs']]) {
                assert.deepStrictEqual(await flagged({ exclude: good }), [], `exclude=${show(good)} 不記錄`)
            }
        })

        it('[IC09b] exclude 之無效元素: 訊息不回顯輸入值(K9)', async function() {
            let err = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, exclude: ['/S3NT1N3L/abs'], log: () => {} }).then(() => null, (e) => e)
            assert.ok(err && err.message === 'runShardedE2e: invalid opt.exclude: must be an array of relative paths inside the project root', String(err && err.message))
            assert.ok(!/S3NT1N3L/.test(err.message), `不得回顯輸入值: ${err.message}`)
        })

        it('[IC43] 埠陣列之數字字串轉為數值後排入埠表(位移為數值加法, 不是字串連接); memPerInstanceGb 之有效值(數字、數字字串)轉為數值交給分組(記憶體守門依其計算)', async function() {
            let logs = []
            await runShardedE2e({ root, ports: ['8080', ' 8180 ', 8080], plan: true, availMemGb: 64, log: (s) => logs.push(String(s)) })
            assert.ok(logs.some((l) => /第 0 組 位移 0 埠 \[8080, 8180\]/.test(l)), `埠表應列 8080、8180(重複者合併): ${JSON.stringify(logs)}`)
            //4 個檔、可用 3GB: 每實例 2GB 時只容納 1 個; 取預設 1.5GB 則容納 2 個
            let root4 = dirOf()
            fs.mkdirSync(path.join(root4, 'test'), { recursive: true })
            for (let f of ['a', 'b', 'c', 'd']) {
                fs.writeFileSync(path.join(root4, 'test', `e2e-${f}.test.mjs`), 'describe(\'x\', function() {})\n')
            }
            for (let mem of [2, '2', ' 2 ']) {
                let r = await runShardedE2e({ root: root4, ports: [], plan: true, instances: 4, availMemGb: 3, memPerInstanceGb: mem, log: () => {} })
                assert.strictEqual(r.plan.instancesUsed, 1, `memPerInstanceGb=${JSON.stringify(mem)} 應轉為 2: 3GB 只容納 1 個實例`)
            }
            let rd = await runShardedE2e({ root: root4, ports: [], plan: true, instances: 4, availMemGb: 3, log: () => {} })
            assert.strictEqual(rd.plan.instancesUsed, 2, '未給取預設 1.5GB: 3GB 容納 2 個實例')
        })

    })

    describe('createServiceManager 計時間隔(TE3)', function() {

        let mkSm = (over, sleeps) => {
            let n = 0
            let up = false
            return createServiceManager({
                services: [{ name: 'svc', port: 18997, readyTimeoutMs: 5000, spawn: () => ({ pid: 4242, exitCode: null, signalCode: null }) }],
                env: {},
                probe: async () => {
                    n++
                    if (n >= 3) {
                        up = true
                    }
                    return up
                },
                killTree: () => {},
                killListeners: () => ({ pids: [], killed: [] }),
                verifyOwner: async () => {},
                sleep: async (ms) => {
                    sleeps.push(ms)
                },
                log: () => {},
                ...over,
            })
        }

        it('[IC10] pollMs 須為 1 至 2147483647 之計時毫秒(數字字串轉換一次): 超過上限(Node 會改以 1ms 觸發而空轉)、0、負數、非數字視為未給(取預設 500)', async function() {
            for (let bad of [TIMER_MAX + 1, 3e9, 0, -1, NaN, Infinity, 'abc', '0x10', true, {}]) {
                let sleeps = []
                let sm = mkSm({ pollMs: bad }, sleeps)
                await sm.startServersOnce()
                assert.ok(sleeps.length > 0 && sleeps.every((v) => v === 500), `pollMs=${show(bad)} 應取預設 500: ${JSON.stringify(sleeps)}`)
                sm.cleanup()
            }
            for (let [good, want] of [[1, 1], [TIMER_MAX, TIMER_MAX], ['25', 25], [' 25 ', 25]]) {
                let sleeps = []
                let sm = mkSm({ pollMs: good }, sleeps)
                await sm.startServersOnce()
                assert.ok(sleeps.length > 0 && sleeps.every((v) => v === want), `pollMs=${show(good)} 應用 ${want}: ${JSON.stringify(sleeps)}`)
                sm.cleanup()
            }
        })

        it('[IC39] portReleaseTimeoutMs 為 0 以上之數字或數字字串(轉換一次): 0 有效, 負數與非數字取預設 5000; 未注入 sleep 時, 等候釋放之睡眠經 wsemi delay 實際睡 portReleasePollMs', async function() {
            //自建服務(restart 時先殺再等 port 釋放): tailN 為殺後仍回應之探測次數(Infinity 為永不釋放)
            let build = (over, logs, tailN) => {
                let up = false
                let killed = false
                let tail = 0
                return createServiceManager({
                    services: [{
                        name: 'svc',
                        port: 18997,
                        readyTimeoutMs: 5000,
                        spawn: () => {
                            up = true
                            killed = false
                            return { pid: 4242, exitCode: null, signalCode: null }
                        },
                    }],
                    env: {},
                    probe: async () => {
                        if (killed) {
                            if (tail > 0) {
                                tail--
                                return true
                            }
                            return false
                        }
                        return up
                    },
                    killTree: () => {
                        killed = true
                        tail = tailN
                    },
                    killListeners: () => ({ pids: [], killed: [] }),
                    verifyOwner: async () => {},
                    killForeignOnRestart: false,
                    log: (s) => logs.push(String(s)),
                    ...over,
                })
            }
            //虛擬時鐘: 注入之 sleep 只推進時間而不真等(Date.now 於原時間加上推進量), 逾時判定(與現在時刻相減)才能不等 5 秒
            let realNow = Date.now
            let virt = 0
            let limitOf = async (portReleaseTimeoutMs) => {
                let logs = []
                virt = 0
                Date.now = () => realNow() + virt
                try {
                    let sleep = async (ms) => {
                        virt += ms
                    }
                    let sm = build({ portReleaseTimeoutMs, portReleasePollMs: 200, pollMs: 200, sleep }, logs, Infinity)
                    await sm.startServersOnce()
                    await sm.restart('svc')
                    sm.cleanup()
                }
                finally {
                    Date.now = realNow
                }
                let l = logs.find((s) => /內仍有回應/.test(s))
                assert.ok(l, `portReleaseTimeoutMs=${show(portReleaseTimeoutMs)} 應記錄逾時: ${JSON.stringify(logs)}`)
                return l
            }
            for (let [v, want] of [[0, 0], ['30', 30], [' 7 ', 7], [undefined, 5000], [-1, 5000], [NaN, 5000], ['abc', 5000], ['0x10', 5000], [true, 5000], [Infinity, 5000]]) {
                assert.strictEqual(await limitOf(v), `[e2e-setup] port 18997 於 ${want}ms 內仍有回應, 照常繼續`, `portReleaseTimeoutMs=${show(v)}`)
            }
            //未注入 sleep: 殺後仍回應 2 次再釋放 → 等候釋放睡 2 次(portReleasePollMs 25), 每次經 delay 並被等候
            let logs2 = []
            let seen = await timerLog(async () => {
                let sm = build({ portReleaseTimeoutMs: 5000, portReleasePollMs: 25, pollMs: 20 }, logs2, 2)
                await sm.startServersOnce()
                await sm.restart('svc')
                sm.cleanup()
            })
            let ds = seen.filter((s) => s.delay).map((s) => s.ms)
            assert.strictEqual(ds.filter((ms) => ms === 25).length, 2, `預設睡眠應經 wsemi delay 睡 portReleasePollMs(25) 兩次: ${JSON.stringify(ds)}`)
            assert.ok(!logs2.some((s) => /內仍有回應/.test(s)), '第三次探測已釋放, 不逾時')
        })

        function show(v) {
            return typeof v === 'object' ? JSON.stringify(v) : String(v)
        }

    })

    describe('genCdnManifest retryDelayMs(TE3)', function() {

        it('[IC11] retryDelayMs 超過計時上限 2147483647 視為未給(取預設 1000, 否則 Node 以 1ms 觸發而不等待); 0 為有效(不等待)', async function() {
            let mkFetch = () => {
                let n = 0
                return async () => {
                    n++
                    if (n === 1) {
                        throw new Error('first fail')
                    }
                    return { ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => new TextEncoder().encode('hello').buffer }
                }
            }
            let roots = { a: 'https://cdn.example.invalid/a.txt' }
            //看交給計時器之毫秒數, 不看實際耗時: 整機滿載時不等待者亦可能耗時逾秒
            let msOf = async (retryDelayMs) => (await timerLog(() => genCdnManifest({ roots, fetch: mkFetch(), retryDelayMs }), (ms) => ms === 1000)).filter((s) => s.delay).map((s) => s.ms)
            assert.deepStrictEqual(await msOf(3e9), [1000], '超限值應取預設 1000ms 後才重試')
            assert.deepStrictEqual((await msOf(0)).filter((ms) => ms !== 0), [], '0 為有效值: 不等待即重試')
        })

    })

    describe('createCdnLocal 埠與計時選項(TE9、TE3、K4)', function() {

        let fx = makeFixture(2)
        let mk = (opt = {}) => createCdnLocal({ manifest: fx.manifest, cacheDir: dirOf(), ...opt })

        //以路由處理器之分支驗放行與否: fallback＝放行, abort＝外部請求(並記違規)
        let verdict = async (cdn, u) => {
            let ctx = mkCtx()
            await cdn.routeBrowser(ctx)
            let r = mkRoute(u, mkReq(u))
            await ctx.routes[0][1](r)
            return r.calls[0][0]
        }

        it('[IC12] opt.loopbackPorts 之元素為 1 至 65535 之整數或其十進位數字字串(轉為數字後入集合, 與請求網址之埠以數字比對); 十六進位字串、空字串、布林無效並拋 E_CDN_ARG(訊息不回顯輸入值)', async function() {
            let cdn = mk({ loopbackPorts: ['3000', ' 3001 ', 3002] })
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3000/a'), 'fallback', '\'3000\'')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3001/a'), 'fallback', '\' 3001 \'')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3002/a'), 'fallback', '3002')
            assert.strictEqual(await verdict(cdn, 'http://127.0.0.1:3003/a'), 'abort', '未列入之埠')
            for (let bad of [['0x50'], ['1e400'], [''], ['S3NT1N3L'], [true], [[80]], [1n]]) {
                let err = null
                try {
                    mk({ loopbackPorts: bad })
                }
                catch (e) {
                    err = e
                }
                assert.ok(err && err.code === 'E_CDN_ARG' && /opt\.loopbackPorts/.test(err.message), `loopbackPorts=${typeof bad[0] === 'bigint' ? String(bad[0]) : JSON.stringify(bad)} 應拋 E_CDN_ARG`)
                assert.ok(!/S3NT1N3L|0x50|1e400/.test(err.message), `不得回顯輸入值: ${err.message}`)
            }
        })

        it('[IC13] opt.budgetMs、fileTimeoutMs、staleMs、waitMs 為大於 0 且不超過 2147483647 之數字或其十進位數字字串(轉換一次); 超界與非數字視為未給取預設', function() {
            let c = mk({ budgetMs: '20000', fileTimeoutMs: ' 5000 ', staleMs: '7000', waitMs: '9000' })
            assert.deepStrictEqual({ budgetMs: c.timeouts.budgetMs, fileTimeoutMs: c.timeouts.fileTimeoutMs, staleMs: c.timeouts.staleMs, waitMs: c.timeouts.waitMs }, { budgetMs: 20000, fileTimeoutMs: 5000, staleMs: 7000, waitMs: 9000 }, '數字字串轉為數值使用')
            let d = mk().timeouts
            for (let bad of ['3000000000', '0x10', 'abc', '', '0', 3e9, 2147483648]) {
                assert.deepStrictEqual(mk({ budgetMs: bad, fileTimeoutMs: bad, staleMs: bad, waitMs: bad }).timeouts, d, `budgetMs 等=${String(bad)} 應取預設`)
            }
            assert.strictEqual(mk({ budgetMs: 2147483647 }).timeouts.budgetMs, 2147483647, '上限值本身有效')
            assert.strictEqual(mk({ budgetMs: 1 }).timeouts.budgetMs, 1, '1 為有效值(大於 0 即可)')
            assert.strictEqual(mk({ budgetMs: 0.5 }).timeouts.budgetMs, 0.5, '小於 1 之正數為有效值')
            assert.deepStrictEqual(mk({ budgetMs: 0 }).timeouts, d, '0 不大於 0: 取預設')
        })

        it('[IC44] opt.retryDelayMs(0 至 2147483647, 數字字串轉換一次)交給下載之重試等待: 0 有效、數字字串轉為數值、未給或無效取預設 1000', async function() {
            //第一次下載失敗(連線錯誤)、第二次成功: 下載函式於重試前睡 retryDelayMs×1 毫秒; 睡眠 1000 以上者縮為 1ms 觸發(只記錄引數)
            let fx1 = makeFixture(1)
            let body = Buffer.from(Object.values(fx1.bodies)[0])
            let waitOf = async (retryDelayMs) => {
                let n = 0
                let seen = await timerLog(async () => {
                    let cdn = mk({
                        manifest: fx1.manifest,
                        fetch: async () => {
                            n++
                            if (n === 1) {
                                throw new Error('net')
                            }
                            return new Response(body)
                        },
                        maxAttempts: 3,
                        retryDelayMs,
                    })
                    await cdn.ensure()
                }, (ms) => ms >= 1000 && ms <= 1001)
                assert.strictEqual(n, 2, `retryDelayMs=${String(retryDelayMs)} 第一次失敗後重試一次`)
                return seen.map((s) => s.ms).filter((ms) => ms <= 1001)
            }
            for (let [v, want] of [[0, 0], [7, 7], ['13', 13], [' 13 ', 13], [undefined, 1000], [-1, 1000], [3e9, 1000], ['0x10', 1000], ['abc', 1000]]) {
                assert.deepStrictEqual(await waitOf(v), [want], `retryDelayMs=${String(v)} 應等 ${want}ms`)
            }
        })

        it('[IC44b] opt.concurrency: 合格者(1 至 32 之整數或其十進位數字字串)限制同時下載之檔數; 0、33 與非數字視為未給取預設 6(不得因 0 個工作者而不下載)', async function() {
            let fx40 = makeFixture(40)
            let inflightOf = async (concurrency) => {
                let cur = 0
                let max = 0
                let cdn = createCdnLocal({
                    manifest: fx40.manifest,
                    cacheDir: dirOf(),
                    fetch: async (u) => {
                        cur++
                        max = Math.max(max, cur)
                        await sleep(20)
                        cur--
                        return new Response(fx40.bodies[new URL(String(u)).pathname])
                    },
                    concurrency,
                    retryDelayMs: 10,
                })
                await cdn.ensure()
                return max
            }
            for (let [v, want] of [[1, 1], ['3', 3], [undefined, 6], [0, 6], [33, 6], ['0x10', 6], [1.5, 6], ['abc', 6]]) {
                let max = await inflightOf(v)
                assert.ok(max <= want && max >= Math.min(want, 2), `concurrency=${String(v)} 同時下載數應不超過 ${want}(實得 ${max})`)
            }
        })

        it('[IC45] 下載失敗之錯誤: 錯誤碼取下載函式之字串碼(連線錯誤 E_NETWORK)、cdnUrl 為遮蔽後之網址、訊息帶原因; routeLaunch 掛路由失敗時, stderr 之訊息帶(經遮蔽之)原因而非空白', async function() {
            let fx1 = makeFixture(1)
            let url = Object.keys(fx1.manifest.files)[0]
            let fetchFail = async () => {
                throw new Error('boom-IC45')
            }
            let cdn = createCdnLocal({ manifest: fx1.manifest, cacheDir: dirOf(), fetch: fetchFail, maxAttempts: 1, retryDelayMs: 0 })
            let err = await cdn.ensure().catch((e) => e)
            assert.ok(err instanceof Error, '下載失敗應拋錯')
            assert.strictEqual(err.code, 'E_NETWORK', '取下載函式之錯誤碼')
            assert.strictEqual(err.cdnUrl, url, 'cdnUrl 為遮蔽後之網址(不含查詢字串之網址原樣)')
            assert.ok(err.message.startsWith(`createCdnLocal: 本地副本取得失敗: ${url} → `), err.message)
            assert.ok(/→ [^]*boom-IC45/.test(err.message), `訊息須帶原因: ${err.message}`)
            let lines = []
            let orig = console.error
            console.error = (...a) => lines.push(a.join(' '))
            try {
                let c2 = createCdnLocal({ manifest: fx1.manifest, cacheDir: dirOf() })
                await assert.rejects(c2.routeLaunch(async () => ({ close: async () => {} })), (e) => e.code === 'E_CDN_ARG')
            }
            finally {
                console.error = orig
            }
            assert.strictEqual(lines.length, 1, JSON.stringify(lines))
            assert.strictEqual(lines[0], 'createCdnLocal.routeLaunch: 掛路由失敗(code E_CDN_ARG): createCdnLocal: invalid target: must be a Playwright browser, context or page', '原因(經遮蔽)印到 stderr')
        })

    })

    describe('reserveE2ePorts 數值選項與 avoid(TE3、TE9、K4)', function() {

        let fixtures = []
        let mkReserve = (busy = []) => {
            let regDir = dirOf()
            let state = { busy: new Set(busy) }
            let probe = (ports) => ports.map((port) => (state.busy.has(port) ? { port, free: false, host: '127.0.0.1', code: 'EADDRINUSE' } : { port, free: true, host: '', code: '' }))
            let exec = (prog, args, o) => {
                let ports = [...state.busy]
                //取行程表(src 為 'powershell'(win32)或 'ps', 與查埠之 'powershell' 同名)須先以 isTableCall 辨識; 占用者映像名由行程表列供應
                if (isTableCall(prog, args, o)) {
                    return procTableOk([{ pid: 4321, ppid: 0, startMs: 1, image: 'occupant.exe' }])
                }
                if (o.src === 'netstat') {
                    return ok(ports.map((p) => `  TCP    127.0.0.1:${p}    0.0.0.0:0    LISTENING    4321\r\n`).join(''))
                }
                if (o.src === 'powershell') {
                    return ok(psOut(ports.map((p) => [p, '127.0.0.1', 0, 4321])))
                }
                throw new Error(`未預期之 src: ${o.src}`)
            }
            let handles = []
            let f = {
                state,
                reserve: (ports, opt = {}) => {
                    let h = reserveE2ePorts(ports, { regDir, probe, exec, env: {}, log: () => {}, exists: () => true, ...opt })
                    handles.push(h)
                    return h
                },
                done: () => handles.splice(0).forEach((h) => h.release()),
            }
            fixtures.push(f)
            return f
        }

        afterEach(function() {
            fixtures.splice(0).forEach((f) => f.done())
        })

        it('[IC14] portStep(1 至 65535)、maxTries(正整數)為整數或十進位數字字串, 轉換一次使用; 超界與非數字視為未給取預設(100、20)', function() {
            assert.strictEqual(mkReserve([8080]).reserve([8080], { portStep: '7' }).offset, 7, 'portStep \'7\'')
            assert.strictEqual(mkReserve([8080]).reserve([8080], { portStep: ' 7 ' }).offset, 7, 'portStep \' 7 \'')
            for (let bad of [70000, 65536, 0, -1, 1.5, '0x10', 'abc', true]) {
                assert.strictEqual(mkReserve([8080]).reserve([8080], { portStep: bad }).offset, 100, `portStep=${String(bad)} 應取預設 100`)
            }
            assert.throws(() => mkReserve([8080, 8180, 8280]).reserve([8080], { maxTries: '2' }), /試了 2 個位移/, 'maxTries \'2\'')
            for (let bad of [0, -1, 1.5, '0x10', 'abc', true]) {
                assert.strictEqual(mkReserve([8080, 8180, 8280]).reserve([8080], { maxTries: bad }).offset, 300, `maxTries=${String(bad)} 應取預設 20`)
            }
        })

        it('[IC15] baseOnly 之 waitTimeoutMs、waitPollMs: 數字字串轉為數值使用; waitPollMs 超過 2147483647(交給計時器會被改為 1 毫秒)與非數字視為未給取預設 1000', function() {
            let run = (opt) => {
                let f = mkReserve([8080])
                let sleeps = []
                f.reserve([8080], {
                    baseOnly: true,
                    sleepFn: (ms) => {
                        sleeps.push(ms)
                        if (sleeps.length >= 2) {
                            f.state.busy.clear()
                        }
                    },
                    ...opt,
                })
                return sleeps
            }
            assert.deepStrictEqual(run({ waitTimeoutMs: '60000', waitPollMs: '7' }), [7, 7], '數字字串')
            assert.deepStrictEqual(run({ waitPollMs: 2147483647 }), [2147483647, 2147483647], '上限值本身有效')
            for (let bad of [2147483648, 3e9, 0, -1, 1.5, '0x10', 'abc', true]) {
                assert.deepStrictEqual(run({ waitPollMs: bad }), [1000, 1000], `waitPollMs=${String(bad)} 應取預設 1000`)
            }
        })

        it('[IC16] avoid 只收合格之埠(整數或十進位數字字串): 十六進位字串、陣列、布林不得被 Number() 轉成可誤避開之數字; 合格之數字字串轉換後生效', function() {
            for (let bad of ['0x1F90', [8080], true, null, {}]) {
                assert.strictEqual(mkReserve([]).reserve([8080], { avoid: [bad] }).offset, 0, `avoid=[${typeof bad === 'object' ? JSON.stringify(bad) : String(bad)}] 之元素無效, 不得避開 8080`)
            }
            assert.strictEqual(mkReserve([]).reserve([8080], { avoid: [' 8080 '] }).offset, 100, 'avoid [\' 8080 \'] 轉為 8080 而避開')
            assert.strictEqual(mkReserve([]).reserve([8080], { avoid: [8080] }).offset, 100, 'avoid [8080] 避開')
        })

        it('[IC38] maxTries 預設 20(第 21 個位移不試; 4294967296 超出正整數上限而視為未給)、waitPollMs 之 1 為有效、waitTimeoutMs 之 0 與負數視為未給(取預設而非立即逾時)', function() {
            //21 個位移(0、100…2000)皆被占用: 預設最多試 20 個而拋錯, 訊息之個數即實際採用之上限
            let busy = Array.from({ length: 21 }, (_, i) => 8080 + 100 * i)
            assert.throws(() => mkReserve(busy).reserve([8080]), /試了 20 個位移/, '預設 20')
            assert.throws(() => mkReserve(busy).reserve([8080], { maxTries: 4294967296 }), /試了 20 個位移/, 'maxTries 4294967296 超出正整數上限, 視為未給')
            assert.strictEqual(mkReserve(busy).reserve([8080], { maxTries: 22 }).offset, 2100, 'maxTries 22 為有效值: 第 22 個位移(2100)可用')
            let sleepsOf = (opt) => {
                let f = mkReserve([8080])
                let sleeps = []
                f.reserve([8080], {
                    baseOnly: true,
                    sleepFn: (ms) => {
                        sleeps.push(ms)
                        if (sleeps.length >= 2) {
                            f.state.busy.clear()
                        }
                    },
                    ...opt,
                })
                return sleeps
            }
            assert.deepStrictEqual(sleepsOf({ waitPollMs: 1 }), [1, 1], 'waitPollMs 1 為有效值(計時類下界為 1)')
            for (let bad of [0, -1, 1.5, '0x10', 'abc', true]) {
                //無效之等候上限取預設 1800000: 若被採用為 0 或負數, 首次占用即逾時而拋 E2E_PORT_BASE_BUSY
                assert.deepStrictEqual(sleepsOf({ waitTimeoutMs: bad }), [1000, 1000], `waitTimeoutMs=${String(bad)} 應取預設而非立即逾時`)
            }
            assert.deepStrictEqual(sleepsOf({ waitTimeoutMs: '60000' }), [1000, 1000], '數字字串為有效值')
        })

    })

    describe('killPortListeners timeout 與 exclude(TE3、TE19、K3、K9)', function() {

        //以 linux 之 lsof/kill 替身執行, 不起任何真實行程; 回傳呼叫紀錄與結果
        let runKp = (opt) => {
            let calls = []
            let r = killPortListeners(11007, { exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux', ...opt })
            return { r, calls }
        }

        it('[IC17] timeout 須為大於 0 且不超過 2147483647 之數字或十進位數字字串(小數進位), 其餘視為未給取預設 10000(超界交給 spawnSync 即失效, 十六進位字串與布林不得被轉型放行)', function() {
            let tos = (timeout) => runKp({ exclude: [], timeout }).calls.map((c) => c.timeout)
            let x4 = (n) => [n, n, n, n] //lsof、行程表二次(取得起始時間、下殺前核對)、kill
            assert.deepStrictEqual(tos(2500), x4(2500), '數字')
            assert.deepStrictEqual(tos('2500'), x4(2500), '數字字串轉換一次後使用')
            assert.deepStrictEqual(tos(2500.2), x4(2501), '小數進位')
            assert.deepStrictEqual(tos(TIMER_MAX), x4(TIMER_MAX), '上限值本身有效')
            for (let bad of ['0x10', true, [5], 3e9, TIMER_MAX + 1, 0, -1, NaN, Infinity, 'abc', '']) {
                assert.deepStrictEqual(tos(bad), x4(10000), `timeout=${String(bad)} 應取預設 10000`)
            }
        })

        it('[IC18] exclude 為決定「不殺誰」之保護清單: 給了而非陣列、或含非 PID 之元素, 於查詢與下殺前即拋固定訊息(不回顯值), 不得靜默改用預設而殺到要保護之行程; 未給(undefined、null)取預設[process.pid]; 數字與十進位字串之 PID 皆生效', function() {
            for (let bad of ['321', 321, {}, [true], [1.5], [-1], [[1]], ['0x10'], ['abc'], [null], [TIMER_MAX * 2]]) {
                let calls = []
                assert.throws(() => killPortListeners(11007, { exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux', exclude: bad }), (e) => e.message === 'killPortListeners: invalid opt.exclude: must be an array of integer PIDs', `exclude=${JSON.stringify(bad)}`)
                assert.strictEqual(calls.length, 0, `exclude=${JSON.stringify(bad)} 不得起任何子指令`)
            }
            for (let ex of [['321'], [321], [' 321 ']]) {
                let { r, calls } = runKp({ exclude: ex })
                assert.deepStrictEqual(r, { pids: ['321'], killed: [] }, `exclude=${JSON.stringify(ex)}`)
                assert.deepStrictEqual(calls.map((c) => c.src), ['lsof'], '被保護之 PID 不得下殺')
            }
            //未給: 預設只保護本行程; 其他 PID 照殺
            for (let ex of [undefined, null]) {
                let calls = []
                let r = killPortListeners(11007, { exec: fakeExec({ lsof: ok(`${process.pid}\n321\n`), kill: ok('') }, calls), platform: 'linux', exclude: ex })
                assert.deepStrictEqual(r.killed, ['321'], `exclude=${String(ex)} 取預設[process.pid]`)
            }
        })

    })

    describe('planE2eShards 數值選項(TE19、K3、K4)', function() {

        let files = Array.from({ length: 8 }, (_, i) => `e2e-f${i}.test.mjs`)
        let plan = (o) => planE2eShards({ files, ...o })

        it('[IC19] instances 須為正整數或其十進位數字字串(轉換一次), 其餘(十六進位字串、布林、陣列、小數、0、負數、非數字)視為未給取預設 5; availMemGb 為有限數字或數字字串(Infinity、NaN、十六進位字串不做記憶體守門); memPerInstanceGb 為正數或數字字串, 十六進位字串取預設 1.5', function() {
            assert.strictEqual(plan({ instances: '2' }).instancesRequested, 2, 'instances \'2\'')
            assert.strictEqual(plan({ instances: 3 }).instancesRequested, 3, 'instances 3')
            for (let bad of ['0x10', true, [3], 1.5, 0, -1, 'abc', null]) {
                assert.strictEqual(plan({ instances: bad }).instancesRequested, 5, `instances=${String(bad)} 應取預設 5`)
            }
            //記憶體守門: 4 GB ÷ 1.5 GB = 2 個
            assert.strictEqual(plan({ availMemGb: 4 }).instancesUsed, 2, 'availMemGb 4')
            assert.strictEqual(plan({ availMemGb: '4' }).instancesUsed, 2, 'availMemGb \'4\' 轉為數字後使用')
            for (let bad of ['0x10', true, [8], Infinity, NaN, 'abc', '']) {
                assert.strictEqual(plan({ availMemGb: bad }).instancesUsed, 5, `availMemGb=${String(bad)} 不做記憶體守門`)
            }
            //memPerInstanceGb: 12 GB ÷ 1.5 GB = 8 個, 實例數仍為要求之 5; '0x10' 若被轉成 16 則 12 ÷ 16 不足 1 個而降為 1
            assert.strictEqual(plan({ availMemGb: 12, memPerInstanceGb: '0x10' }).instancesUsed, 5, 'memPerInstanceGb \'0x10\' 取預設 1.5')
            assert.strictEqual(plan({ availMemGb: 12, memPerInstanceGb: '3' }).instancesUsed, 4, 'memPerInstanceGb \'3\' 轉為數字: 12 ÷ 3 = 4 個')
        })

    })

    describe('等待類函數之逾時選項(waitScrollIdle、waitStyleSheets、waitColResizeOverlay; TE3、TE19、K4)', function() {

        //頁面替身: evaluate 記錄傳入頁面之參數(轉換後之值才應交給頁面), 回傳該函數之合法結果
        let mkPage = (ret) => {
            let args = []
            return {
                args,
                page: {
                    evaluate: async (fn, arg) => {
                        args.push(arg); return ret
                    }
                }
            }
        }
        let GOOD = [[0, 0], ['2500', 2500], [2500.5, 2500.5], [TIMER_MAX, TIMER_MAX]]
        let BAD = ['0x10', true, [5], 3e9, TIMER_MAX + 1, -1, NaN, Infinity, 'abc', '', null]

        it('[IC20] waitScrollIdle: timeout 為 0 至 2147483647 之數字或數字字串(轉換一次後才交給頁面), quietFrames 為正整數或數字字串; 其餘視為未給取預設(3000、3)', async function() {
            for (let [v, exp] of GOOD) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { timeout: v })
                assert.deepStrictEqual(args[0], { timeoutMs: exp, quietN: 3 }, `timeout=${String(v)}`)
            }
            for (let bad of BAD) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { timeout: bad })
                assert.deepStrictEqual(args[0], { timeoutMs: 3000, quietN: 3 }, `timeout=${String(bad)} 應取預設 3000`)
            }
            for (let [v, exp] of [['4', 4], [4, 4], [TIMER_MAX, TIMER_MAX]]) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { quietFrames: v })
                assert.deepStrictEqual(args[0], { timeoutMs: 3000, quietN: exp }, `quietFrames=${String(v)}`)
            }
            for (let bad of ['0x10', true, [5], 0, -1, 1.5, NaN, Infinity, 'abc', '', null]) {
                let { args, page } = mkPage({ idle: true })
                await waitScrollIdle(page, { quietFrames: bad })
                assert.deepStrictEqual(args[0], { timeoutMs: 3000, quietN: 3 }, `quietFrames=${String(bad)} 應取預設 3`)
            }
        })

        it('[IC46] waitScrollIdle: opt 為 null 視為未給(不因解構 null 而拋 TypeError); quietFrames 之 1 為有效(正整數之下界)', async function() {
            let { args, page } = mkPage({ idle: true })
            await waitScrollIdle(page, null)
            assert.deepStrictEqual(args[0], { timeoutMs: 3000, quietN: 3 }, 'opt=null 取預設')
            for (let o of [undefined, 'x', 5, true]) {
                let m = mkPage({ idle: true })
                await waitScrollIdle(m.page, o)
                assert.deepStrictEqual(m.args[0], { timeoutMs: 3000, quietN: 3 }, `opt=${String(o)} 取預設`)
            }
            let one = mkPage({ idle: true })
            await waitScrollIdle(one.page, { quietFrames: 1 })
            assert.deepStrictEqual(one.args[0], { timeoutMs: 3000, quietN: 1 }, 'quietFrames 1 為有效值')
        })

        it('[IC21] waitStyleSheets: timeout 同上(預設 30000); waitColResizeOverlay: 數字字串須先轉為數字才交給頁面(字串與 Date.now() 相加成為字串連接, 逾時形同無限), 預設 5000', async function() {
            for (let [v, exp] of GOOD) {
                let { args, page } = mkPage({ pending: [], failed: [], waitedMs: 0 })
                await waitStyleSheets(page, { timeout: v })
                assert.deepStrictEqual(args[0], { timeoutMs: exp, graceMs: 1000 }, `waitStyleSheets timeout=${String(v)}`)
                let c = mkPage(undefined)
                await waitColResizeOverlay(c.page, { timeout: v })
                assert.strictEqual(c.args[0], exp, `waitColResizeOverlay timeout=${String(v)} 須為數字(非字串)`)
            }
            for (let bad of BAD) {
                let { args, page } = mkPage({ pending: [], failed: [], waitedMs: 0 })
                await waitStyleSheets(page, { timeout: bad })
                assert.deepStrictEqual(args[0], { timeoutMs: 30000, graceMs: 1000 }, `waitStyleSheets timeout=${String(bad)} 應取預設 30000`)
                let c = mkPage(undefined)
                await waitColResizeOverlay(c.page, { timeout: bad })
                assert.strictEqual(c.args[0], 5000, `waitColResizeOverlay timeout=${String(bad)} 應取預設 5000`)
            }
            //opt 為 null(視為未給)與未給皆取預設
            for (let o of [undefined, null]) {
                let { args, page } = mkPage({ pending: [], failed: [], waitedMs: 0 })
                await waitStyleSheets(page, o)
                assert.strictEqual(args[0].timeoutMs, 30000, `opt=${String(o)}`)
            }
        })

    })

    describe('captureStableWithBox 之數值檢查(TE20、K4)', function() {

        let blank = () => PNG.sync.write(new PNG({ width: 200, height: 200 }))

        //頁面替身: 記錄 waitForTimeout 與 scrollIntoViewIfNeeded 之逾時、evaluate 之參數; evaluate 以參數形狀區分——陣列為遮罩區、無參數為視窗資訊、其餘為選擇器目標(找不到)
        let mkBoxPage = () => {
            let rec = { waits: [], scroll: [], idle: [], style: [], selectorEvals: 0 }
            let loc = {
                first() {
                    return loc
                },
                isVisible: async () => true,
                count: async () => 0,
                evaluate: async () => false,
                scrollIntoViewIfNeeded: async (o) => {
                    rec.scroll.push(o.timeout)
                }
            }
            let page = {
                locator: () => loc,
                waitForTimeout: async (ms) => {
                    rec.waits.push(ms)
                },
                screenshot: async () => blank(),
                mouse: { move: async () => {} },
                evaluate: async (fn, arg) => {
                    if (Array.isArray(arg)) {
                        return []
                    }
                    if (arg === undefined) {
                        return { vw: 200, vh: 200, sx: 0, sy: 0 }
                    }
                    rec.selectorEvals++
                    return null
                },
            }
            return { page, rec }
        }
        let mkOpt = (rec, extra) => ({
            coverCheck: 'off',
            capture: async () => blank(),
            waitStylesFn: async (p, o) => {
                rec.style.push(o.timeout); return { pending: [], failed: [] }
            },
            waitScrollIdleFn: async (p, o) => {
                rec.idle.push(o.timeout); return { idle: true, scrolls: 0 }
            },
            ...extra,
        })

        it('[IC22] 矩形目標(含量測型回傳之矩形): 四值為有限數字或數字字串者轉為數字後入框(不被當成選擇器); NaN、Infinity、十六進位字串者不是矩形(找不到, 不得以 NaN 畫框)', async function() {
            let base = blank()
            for (let rect of [{ x: 20, y: 20, width: 60, height: 40 }, { x: '20', y: ' 20 ', width: '60', height: '40' }]) {
                let { page, rec } = mkBoxPage()
                let buf = await captureStableWithBox(page, rect, mkOpt(rec))
                assert.ok(Buffer.isBuffer(buf) && !buf.equals(base), `矩形 ${JSON.stringify(rect)} 應畫出紅框`)
                assert.strictEqual(rec.selectorEvals, 0, `矩形 ${JSON.stringify(rect)} 不得被當成選擇器查詢`)
                let m = mkBoxPage()
                let buf2 = await captureStableWithBox(m.page, { measure: async () => rect }, mkOpt(m.rec))
                assert.ok(!buf2.equals(base), `量測型回傳矩形 ${JSON.stringify(rect)} 應畫出紅框`)
            }
            for (let rect of [{ x: NaN, y: 20, width: 60, height: 40 }, { x: 20, y: 20, width: Infinity, height: 40 }, { x: '0x10', y: 20, width: 60, height: 40 }, { x: true, y: 20, width: 60, height: 40 }]) {
                let { page, rec } = mkBoxPage()
                await assert.rejects(captureStableWithBox(page, rect, mkOpt(rec)), /紅框目標皆找不到/, `矩形 ${String(rect.x)},${String(rect.width)} 不是有限數字矩形`)
                let m = mkBoxPage()
                await assert.rejects(captureStableWithBox(m.page, { measure: async () => rect }, mkOpt(m.rec)), /紅框目標皆找不到/, `量測型回傳 ${String(rect.x)},${String(rect.width)}`)
            }
        })

        it('[IC23] 毫秒選項 scrollTimeoutMs、scrollIdleTimeoutMs、preWaitMs、styleTimeoutMs: 0 至 2147483647 之數字或數字字串轉換一次後使用, 其餘(NaN、Infinity、負數、十六進位字串、布林、超界)取預設(8000、3000、300、30000); opt 為 null 視為未給', async function() {
            let target = () => ({ scroll: '#x', measure: async () => ({ x: 20, y: 20, width: 60, height: 40 }) })
            let run = async (extra) => {
                let { page, rec } = mkBoxPage()
                await captureStableWithBox(page, target(), mkOpt(rec, extra))
                return [rec.scroll[0], rec.idle[0], rec.waits[0], rec.style[0]]
            }
            assert.deepStrictEqual(await run({}), [8000, 3000, 300, 30000], '預設')
            assert.deepStrictEqual(await run({ scrollTimeoutMs: '1200', scrollIdleTimeoutMs: '1300', preWaitMs: '7', styleTimeoutMs: '1400' }), [1200, 1300, 7, 1400], '數字字串轉為數字')
            assert.deepStrictEqual(await run({ scrollTimeoutMs: 0, scrollIdleTimeoutMs: 0, preWaitMs: 0, styleTimeoutMs: 0 }), [8000, 0, 0, 0], '0 有效(scrollTimeoutMs 之 0 為只檢查一次目標可見, 不把 0 交給 Playwright; 捲入操作本身以 8000 為上限)')
            for (let bad of ['0x10', true, [5], 3e9, TIMER_MAX + 1, -1, NaN, Infinity, 'abc', null]) {
                assert.deepStrictEqual(await run({ scrollTimeoutMs: bad, scrollIdleTimeoutMs: bad, preWaitMs: bad, styleTimeoutMs: bad }), [8000, 3000, 300, 30000], `毫秒選項=${String(bad)} 應取預設`)
            }
            //opt 為 null 視為未給(V4): 不得於解構時拋 TypeError(其後走真實之 captureStable, 對頁面替身成敗不論)
            let { page } = mkBoxPage()
            let err = await captureStableWithBox(page, { x: 20, y: 20, width: 60, height: 40 }, null).then(() => null, (e) => e)
            assert.ok(err === null || !/destructur/i.test(String(err && err.message)), 'opt=null 不得因解構 null 而拋 TypeError')
        })

        it('[IC47] 矩形目標之位置: 只差 x 或只差 y 之兩矩形畫出不同之框, 數字字串與數值同框(x、y 經轉換後使用); 量框前樣式表未就緒(仍載入中、載入失敗)時印 [style-not-ready] 告警(等候其結果)', async function() {
            let draw = async (rect, extra) => {
                let { page, rec } = mkBoxPage()
                return await captureStableWithBox(page, rect, mkOpt(rec, extra))
            }
            let a = await draw({ x: 20, y: 20, width: 60, height: 40 })
            let sx = await draw({ x: 120, y: 20, width: 60, height: 40 })
            let sy = await draw({ x: 20, y: 120, width: 60, height: 40 })
            assert.ok(!a.equals(sx), '只差 x: 框之位置不同')
            assert.ok(!a.equals(sy), '只差 y: 框之位置不同')
            assert.ok((await draw({ x: '20', y: ' 20 ', width: '60', height: '40' })).equals(a), '數字字串與數值同框')
            let warns = []
            let orig = console.warn
            console.warn = (...x) => warns.push(x.join(' '))
            try {
                await draw({ x: 20, y: 20, width: 60, height: 40 }, { waitStylesFn: async () => ({ pending: ['a.css'], failed: ['b.css', 'c.css'] }) })
                await draw({ x: 20, y: 20, width: 60, height: 40 }, { waitStylesFn: async () => ({ pending: [], failed: [] }) })
            }
            finally {
                console.warn = orig
            }
            assert.deepStrictEqual(warns, ['[style-not-ready] captureStableWithBox 量框前樣式表未就緒(仍載入中 1 個、載入失敗 2 個), 框可能依未套用樣式表之版面'], '未就緒時恰告警一次; 全就緒不告警')
        })

    })

    describe('canvasInkRects、inkRect、itemsUnionBox 之數值檢查(TE20、K4)', function() {

        let R = { x: 10, y: 10, width: 20, height: 20 }
        let RS = { x: '10', y: ' 10 ', width: '20', height: '20' }
        let mkCanvasPage = () => {
            let seen = []
            return {
                seen,
                page: {
                    evaluate: async (fn, arg) => {
                        seen.push(arg); return arg.rects.map(() => null)
                    }
                }
            }
        }

        it('[IC24] canvasInkRects: rects 四值、alpha、bg 三值為有限數字或數字字串, 轉為數字後才交給頁面; NaN、Infinity、十六進位字串、布林無效並維持原訊息', async function() {
            let { seen, page } = mkCanvasPage()
            await canvasInkRects(page, [RS, R], { alpha: '50', bg: ['1', ' 2 ', 3] })
            assert.deepStrictEqual(seen[0].rects, [{ x: 10, y: 10, width: 20, height: 20 }, { x: 10, y: 10, width: 20, height: 20 }], 'rects 轉為數字')
            assert.strictEqual(seen[0].alpha, 50, 'alpha \'50\' 轉為數字')
            assert.deepStrictEqual(seen[0].bg, [1, 2, 3], 'bg 轉為數字')
            for (let bad of [{ ...R, x: NaN }, { ...R, width: Infinity }, { ...R, y: '0x10' }, { ...R, height: true }, { ...R, x: '' }]) {
                await assert.rejects(canvasInkRects(mkCanvasPage().page, [bad]), { message: 'canvasInkRects: invalid rects: must be an array of rectangles with numeric x, y, width and height' }, JSON.stringify(bad))
            }
            for (let bad of [NaN, Infinity, '0x10', true, -1, 256, 'abc', '']) {
                await assert.rejects(canvasInkRects(mkCanvasPage().page, [R], { alpha: bad }), { message: 'canvasInkRects: invalid opt.alpha: must be a number from 0 to 255' }, `alpha=${String(bad)}`)
            }
            //opt.alpha 為 null 與未給同義(取預設 40, 不再拒絕; 第二輪 getOptReader 之 V5)
            let nullAlpha = mkCanvasPage()
            await canvasInkRects(nullAlpha.page, [R], { alpha: null })
            assert.strictEqual(nullAlpha.seen[0].alpha, 40, 'alpha:null 取預設 40')
            for (let bad of [[NaN, 0, 0], [0, Infinity, 0], ['0x10', 1, 2], [true, 1, 2], [1, 2], 'abc', 5]) {
                await assert.rejects(canvasInkRects(mkCanvasPage().page, [R], { bg: bad }), { message: 'canvasInkRects: invalid opt.bg: must be null or an array of 3 numbers' }, `bg=${JSON.stringify(bad)}`)
            }
            await canvasInkRects(page, [R], null) //opt 為 null 視為未給, 不拋 TypeError
        })

        it('[IC25] inkRect: rect、neighbors 為數字或數字字串者轉為數字後計算(同結果); pad(含簡寫與 opt.pad)為有限非負數或數字字串, Infinity、NaN、負數、布林拋原訊息', function() {
            let nbNum = [{ x: 32, y: 10, width: 10, height: 20 }]
            let nbStr = [{ x: '32', y: '10', width: '10', height: '20' }]
            let plain = inkRect(R)
            let withNb = inkRect(R, { neighbors: nbNum })
            assert.notDeepStrictEqual(withNb, plain, '前提: 鄰項使框線退到間隙正中(結果不同於無鄰項)')
            assert.deepStrictEqual(inkRect(RS), plain, 'rect 數字字串')
            assert.deepStrictEqual(inkRect(R, { neighbors: nbStr }), withNb, 'neighbors 數字字串須與數字同結果(不得被當成非矩形而略過)')
            assert.deepStrictEqual(inkRect(R, '6'), inkRect(R, 6), 'pad 簡寫之數字字串')
            assert.deepStrictEqual(inkRect(R, { pad: '6' }), inkRect(R, { pad: 6 }), 'opt.pad 之數字字串')
            for (let bad of [{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 }, { x: '0x10', y: 0, width: 1, height: 1 }, null, 5]) {
                assert.throws(() => inkRect(bad), { message: 'inkRect: invalid rect: must be a rectangle with numeric x, y, width and height' }, JSON.stringify(bad))
            }
            for (let bad of [Infinity, NaN, -1, true, '0x10']) {
                assert.throws(() => inkRect(R, { pad: bad }), { message: 'inkRect: invalid pad: must be a non-negative number' }, `opt.pad=${String(bad)}`)
            }
            assert.throws(() => inkRect(R, Infinity), { message: 'inkRect: invalid pad: must be a non-negative number' }, '簡寫 Infinity')
            assert.throws(() => inkRect(R, NaN), { message: 'inkRect: invalid pad: must be a non-negative number' }, '簡寫 NaN')
        })

        it('[IC26] itemsUnionBox.inkPad: 有限非負數或數字字串(轉為數字後交給頁面); Infinity、NaN、負數、十六進位字串、布林拋原訊息', async function() {
            let seen = []
            let loc = {
                evaluateAll: async (fn, arg) => {
                    seen.push(arg.inkPad); return null
                }
            }
            for (let [v, exp] of [[6, 6], ['6', 6], [0, 0], [2.5, 2.5]]) {
                await itemsUnionBox(loc, { fit: true, inkPad: v }).measure({})
                assert.strictEqual(seen[seen.length - 1], exp, `inkPad=${String(v)}`)
            }
            for (let bad of [Infinity, NaN, -1, '0x10', true, 'abc', null]) {
                assert.throws(() => itemsUnionBox(loc, { inkPad: bad }), { message: 'itemsUnionBox: invalid opt.inkPad: must be a non-negative number' }, `inkPad=${String(bad)}`)
            }
        })

    })

    describe('compareImageDirs 路徑檢查(TE21; chkPath 之說明字串不外露, 訊息維持文件載明之固定詞彙)', function() {

        it('[IC27] dirA、dirB、opt.sideBySideDir 之非字串、空字串、純空白(含全形空白、BOM)、含 NUL 一律為固定詞彙, 不回顯值; opt 非一般物件之訊息照舊', function() {
            let fdA = dirOf()
            let fdB = dirOf()
            let MSG = (name) => `compareImageDirs: invalid ${name}: must be a non-empty path string`
            for (let bad of [undefined, null, '', ' ', '　', '﻿', 'a\0b', 5, [], {}, true]) {
                assert.throws(() => compareImageDirs(bad, fdB), (e) => e.message === MSG('dirA'), `dirA=${JSON.stringify(bad)}`)
                assert.throws(() => compareImageDirs(fdA, bad), (e) => e.message === MSG('dirB'), `dirB=${JSON.stringify(bad)}`)
            }
            for (let bad of ['', ' ', '　', '﻿', 'a\0b', 5, [], {}, true, false, 0]) {
                assert.throws(() => compareImageDirs(fdA, fdB, { sideBySideDir: bad }), (e) => e.message === MSG('opt.sideBySideDir'), `sideBySideDir=${JSON.stringify(bad)}`)
            }
            for (let ok1 of [undefined, null]) {
                assert.doesNotThrow(() => compareImageDirs(fdA, fdB, { sideBySideDir: ok1 }), `sideBySideDir=${String(ok1)} 視為未給`)
            }
            assert.throws(() => compareImageDirs(fdA, fdB, 'abc'), (e) => e.message === 'compareImageDirs: invalid opt: must be a readable object')
        })

    })

    describe('布林選項之判定(TE-E13; keepSame、collect 恰為布林才採用, 不以 !! 轉型)', function() {

        let NOT_BOOL = ['false', '0', '', 'true', 0, 1, [], {}]

        it('[IC28] resolveKeepSame、writeBaselineIfChanged 之 keepSame: 恰為布林才採用, 字串 false、數字 0 與 1 等視為未給而依環境變數 E2E_BASELINE_KEEP_SAME(未設即不啟用, 不得因 !!\'false\' 為真而啟用有變更才改寫)', async function() {
            for (let v of NOT_BOOL) {
                let tag = `keepSame=${JSON.stringify(v)}`
                assert.deepStrictEqual(resolveKeepSame({ keepSame: v, env: {} }), { keepSame: false, keepMaxDiff: null }, `${tag} 環境變數未設`)
                assert.deepStrictEqual(resolveKeepSame({ keepSame: v, env: { E2E_BASELINE_KEEP_SAME: '1' } }), { keepSame: true, keepMaxDiff: 100 }, `${tag} 環境變數啟用`)
            }
            assert.deepStrictEqual(resolveKeepSame({ keepSame: false, env: { E2E_BASELINE_KEEP_SAME: '1' } }), { keepSame: false, keepMaxDiff: null }, '明給 false 優先於環境變數')
            assert.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {} }), { keepSame: true, keepMaxDiff: 100 }, '明給 true 優先於環境變數')
            //寫檔入口: 標準圖不存在時, 啟用才走 missing; 未啟用即直接寫出(reason 為空字串)
            let writes = []
            let writeFile = (p) => {
                writes.push(p)
            }
            let fp = path.join(dirOf(), 'none.png')
            for (let v of ['false', 0]) {
                let r = await writeBaselineIfChanged(Buffer.from('x'), fp, { keepSame: v, env: {}, writeFile })
                assert.deepStrictEqual([r.written, r.reason], [true, ''], `writeBaselineIfChanged keepSame=${JSON.stringify(v)} 不得啟用`)
            }
            let r2 = await writeBaselineIfChanged(Buffer.from('x'), fp, { keepSame: true, env: {}, writeFile })
            assert.deepStrictEqual([r2.written, r2.reason], [true, 'missing'], '明給 true 啟用')
        })

        it('[IC29] runBaselineCase 之 collect: 同上; 產製端(regen)啟用收集模式即於開瀏覽器前拋互斥錯誤, 非布林之 collect 依 E2E_COLLECT 判定', async function() {
            let mk = (collect, env) => runBaselineCase({
                mode: 'regen',
                lang: 'eng',
                name: 'x',
                launch: async () => {
                    throw new Error('LAUNCH-REACHED')
                },
                run: async () => ({}),
                pathOf: () => 'x.png',
                collect,
                env
            })
            for (let v of NOT_BOOL) {
                await assert.rejects(mk(v, {}), /LAUNCH-REACHED/, `collect=${JSON.stringify(v)} 環境變數未設: 不得啟用收集模式(應走到 launch)`)
                await assert.rejects(mk(v, { E2E_COLLECT: '1' }), /收集模式.*互斥/, `collect=${JSON.stringify(v)} 環境變數啟用: 依環境變數啟用`)
            }
            await assert.rejects(mk(true, {}), /收集模式.*互斥/, '明給 true 啟用')
            await assert.rejects(mk(false, { E2E_COLLECT: '1' }), /LAUNCH-REACHED/, '明給 false 優先於環境變數')
        })

    })

    describe('JSON 檔之讀取改用 fsReadJson(TE14; 檔首 BOM 移除後解析, 失敗之錯誤碼維持)', function() {

        it('[IC31] loadCdnManifest: 檔首有 BOM 之清單檔可讀入(內容仍逐項檢核); 檔案不存在回報 code ENOENT, 內容損毀回報 code PARSE', function() {
            let fd = dirOf()
            let man = { schema: 1, files: { 'https://cdn.example.com/a.js': { sha256: 'a'.repeat(64), size: 10 } } }
            let fpBom = path.join(fd, 'bom.json')
            fs.writeFileSync(fpBom, '\u{FEFF}' + JSON.stringify(man), 'utf8')
            let m = loadCdnManifest(fpBom)
            assert.deepStrictEqual(m.files['https://cdn.example.com/a.js'], { sha256: 'a'.repeat(64), size: 10 })
            assert.throws(() => loadCdnManifest(path.join(fd, 'none.json')), /清單檔無法讀取或解析\(code ENOENT\)/)
            let fpBad = path.join(fd, 'bad.json')
            fs.writeFileSync(fpBad, '{"schema":1,', 'utf8')
            assert.throws(() => loadCdnManifest(fpBad), /清單檔無法讀取或解析\(code PARSE\)/)
            //BOM 不放寬檢核: 內容不合法者照樣拋錯
            let fpBomBad = path.join(fd, 'bomBad.json')
            fs.writeFileSync(fpBomBad, '\u{FEFF}' + JSON.stringify({ schema: 2, files: {} }), 'utf8')
            assert.throws(() => loadCdnManifest(fpBomBad), { message: 'loadCdnManifest: invalid input.schema: must be 1' })
        })

        it('[IC32] createDirLock.judge: owner.json 檔首有 BOM 仍能解析其 pid 與 token(持有者已不存在即判殘留, 不因 BOM 被當成「寫到一半」而只依時間判定)', function() {
            let lockDir = path.join(dirOf(), 'lk')
            fs.mkdirSync(lockDir)
            fs.writeFileSync(path.join(lockDir, 'owner.json'), '\u{FEFF}' + JSON.stringify({ pid: 424242, token: 'bom-tok', t: 0 }), 'utf8')
            let seen = []
            let lock = createDirLock({
                lockDir,
                isAlive: (pid) => {
                    seen.push(pid); return false
                }
            })
            assert.deepStrictEqual(lock.judge(), { token: 'bom-tok' })
            assert.deepStrictEqual(seen, [424242], 'isAlive 應收到 owner.json 之 pid')
        })

    })

    describe('錯誤訊息之取得改用 getErrorMessage(TE15; 任何拋出值皆不使取訊息本身再拋錯)', function() {

        it('[IC33] pollUntil: 判斷函數拋出已撤銷之 Proxy 或 message 讀取即拋錯之物件時, 仍回報逾時之固定錯誤(不得讓取訊息之 TypeError 取代它); 一般 Error 與字串之訊息照附', async function() {
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            let getterThrows = {
                get message() {
                    throw new Error('getter-boom')
                }
            }
            for (let [tag, v] of [['已撤銷之 Proxy', rv.proxy], ['message 讀取拋錯之物件', getterThrows]]) {
                await assert.rejects(
                    pollUntil('標的', () => {
                        throw v
                    }, { timeout: 60, interval: 10 }),
                    (err) => err instanceof Error && /^pollUntil 超過 60ms\(判斷 \d+ 次\)條件仍不成立「標的」/.test(err.message),
                    tag
                )
            }
            await assert.rejects(pollUntil('標的', () => {
                throw new Error('boom-1')
            }, { timeout: 60, interval: 10 }), /最後一次判斷拋錯: boom-1/)
            await assert.rejects(pollUntil('標的', () => {
                // eslint-disable-next-line no-throw-literal
                throw 'plain-text'
            }, { timeout: 60, interval: 10 }), /最後一次判斷拋錯: plain-text/)
        })

    })

    describe('以 wsemi delay 取代自寫 sleep(TE10)', function() {

        it('[IC30] waitUntilExist(async 判斷): 輪詢之睡眠毫秒數 polling 為非數字或超出計時器上限(2147483647)時依 delay 改取 10ms(不把原值交給 setTimeout; 其對該類值一律約 1ms 觸發而退化為緊密輪詢); 合格之 polling 原值傳入', async function() {
            //記錄輪詢期間交給全域 setTimeout 之毫秒引數(wsemi delay 於呼叫時才取全域 setTimeout; 不倚賴計時精度, Windows 計時器解析度可達 15.6ms 而使 1ms 與 10ms 難分)
            let probe = async (polling) => {
                let seen = []
                let orig = globalThis.setTimeout
                globalThis.setTimeout = function(fn, ms, ...args) {
                    seen.push(ms)
                    return orig.call(this, fn, ms, ...args)
                }
                let calls = 0
                try {
                    let page = {
                        evaluate: async () => {
                            calls++; return false
                        }
                    }
                    let fn = async () => false
                    await assert.rejects(waitUntilExist(page, 'x', fn, { timeout: 150, polling }), /waitUntilExist 超過 150ms 仍找不到「x」/)
                }
                finally {
                    globalThis.setTimeout = orig
                }
                return { seen, calls }
            }
            for (let polling of [1e12, 2147483648, Infinity, NaN, 'abc']) {
                let r = await probe(polling)
                assert.ok(r.calls >= 2, `polling=${String(polling)} 至少判斷兩次(實得 ${r.calls})`)
                assert.ok(r.seen.length >= 1, `polling=${String(polling)} 有睡眠`)
                assert.ok(r.seen.every(ms => ms === 10), `polling=${String(polling)} 睡眠毫秒數應為 10(實得 ${JSON.stringify(r.seen.slice(0, 5))})`)
                //每次睡眠皆被等候: 150ms 內至多判斷約 15 次(睡眠未被等候即為緊密輪詢, 判斷次數以千計)
                assert.ok(r.calls <= 40, `polling=${String(polling)} 睡眠須被等候(判斷 ${r.calls} 次)`)
            }
            //合格之 polling 維持原行為: 原值傳入(含 0)
            for (let polling of [50, 0]) {
                let r = await probe(polling)
                assert.ok(r.seen.length >= 1 && r.seen.every(ms => ms === polling), `polling=${polling} 原值傳入(實得 ${JSON.stringify(r.seen.slice(0, 5))})`)
                if (polling === 50) {
                    assert.ok(r.calls <= 8, `polling=${polling} 睡眠須被等候(判斷 ${r.calls} 次)`)
                }
            }
        })

    })

    //變異檢查(使用端之回饋)存活者之補案: 各檢查之邊界值、固定詞彙、睡眠之引數與是否被等候
    describe('邊界與固定詞彙之補案(變異檢查存活者; TE2、TE3、TE9、TE19、K3、K4、K9)', function() {

        it('[IC34] resolveE2ePort: env 須為物件、offsetEnv 須為非空字串, 非預期者取預設; 只在讀預設之 process.env 與預設變數名時登記已取過實際埠之基準埠; 變數名非識別字時訊息不回顯名稱; 超過 65535 之訊息帶變數名', function() {
            let KEY = 'E2E_PORT_OFFSET'
            let saved = process.env[KEY]
            process.env[KEY] = '100'
            try {
                for (let env of ['x', null, 5, true]) {
                    assert.strictEqual(resolveE2ePort(54001, { env }), 54101, `env=${JSON.stringify(env)} 非物件視為未給, 取 process.env(位移 100)`)
                }
                for (let offsetEnv of ['', 5, null, true, ['X'], {}]) {
                    assert.strictEqual(resolveE2ePort(54001, { offsetEnv }), 54101, `offsetEnv=${JSON.stringify(offsetEnv)} 非空字串以外視為未給`)
                }
                //登記: 只在讀預設之 process.env 與預設變數名時
                resolveE2ePort(54311, { env: {} })
                resolveE2ePort(54312, { env: { E2E_PORT_OFFSET: '1' } })
                resolveE2ePort(54313, { offsetEnv: 'IC34_OFFSET' })
                resolveE2ePort(54314)
                assert.deepStrictEqual([54311, 54312, 54313, 54314].map((p) => resolvedBasePorts.has(p)), [false, false, false, true], '只有讀預設環境(process.env 與 E2E_PORT_OFFSET)者登記為已取過實際埠')
            }
            finally {
                if (saved === undefined) {
                    delete process.env[KEY]
                }
                else {
                    process.env[KEY] = saved
                }
            }
            let msgOf = (fn) => {
                try {
                    fn()
                }
                catch (err) {
                    return String(err.message)
                }
                return null
            }
            assert.strictEqual(msgOf(() => resolveE2ePort(54001, { env: { 'BAD NAME!': 'abc' }, offsetEnv: 'BAD NAME!' })), 'resolveE2ePort: invalid offsetEnv: must be a non-negative integer', '非識別字之變數名不寫入訊息')
            assert.strictEqual(msgOf(() => resolveE2ePort(54001, { env: { MY_OFF: 'abc' }, offsetEnv: 'MY_OFF' })), 'resolveE2ePort: invalid MY_OFF: must be a non-negative integer', '識別字之變數名寫入訊息')
            assert.strictEqual(msgOf(() => resolveE2ePort(65500, { env: { E2E_PORT_OFFSET: '137' } })), 'resolveE2ePort: invalid E2E_PORT_OFFSET: must be an offset that keeps the port at most 65535')
            assert.strictEqual(msgOf(() => resolveE2ePort(65500, { env: { MY_OFF: '137' }, offsetEnv: 'MY_OFF' })), 'resolveE2ePort: invalid MY_OFF: must be an offset that keeps the port at most 65535')
            assert.strictEqual(msgOf(() => resolveE2ePort(65500, { env: { 'BAD NAME!': '137' }, offsetEnv: 'BAD NAME!' })), 'resolveE2ePort: invalid offsetEnv: must be an offset that keeps the port at most 65535', '非識別字之變數名以 offsetEnv 代稱')
        })

        it('[IC50] resolveE2ePort 拋錯者(位移無效、基準埠無效、超過 65535)沒有取得實際埠, 不登記: 修正後 reserveE2ePorts 不以「保留前已取值」拒絕; 取值成功之三種出口皆登記', function() {
            let KEY = 'E2E_PORT_OFFSET'
            let saved = process.env[KEY]
            let setEnv = (v) => {
                if (v === undefined) {
                    delete process.env[KEY]
                }
                else {
                    process.env[KEY] = v
                }
            }
            try {
                setEnv('abc')
                assert.throws(() => resolveE2ePort(54321), { message: 'resolveE2ePort: invalid E2E_PORT_OFFSET: must be a non-negative integer' })
                setEnv('20000')
                assert.throws(() => resolveE2ePort(54322), { message: 'resolveE2ePort: invalid E2E_PORT_OFFSET: must be an offset that keeps the port at most 65535' })
                assert.throws(() => resolveE2ePort('0x10'), /^Error: resolveE2ePort: invalid basePort: /)
                assert.deepStrictEqual([54321, 54322, 16].map((p) => resolvedBasePorts.has(p)), [false, false, false])
                //三種成功之出口: 未給位移、位移 0、位移大於 0
                for (let [p, v, want] of [[54331, undefined, 54331], [54332, '0', 54332], [54333, '7', 54340]]) {
                    setEnv(v)
                    assert.strictEqual(resolveE2ePort(p), want)
                    assert.strictEqual(resolvedBasePorts.has(p), true, String(v))
                }
                //保留: 未登記者走到偵測(以注入之偵測拋錯停在此處, 不碰真實埠、不寫環境變數), 已登記者於偵測之前即以「保留前已取值」拒絕
                setEnv(undefined)
                let envBefore = JSON.stringify(process.env)
                let n = 0
                let reserve = (ports) => reserveE2ePorts(ports, {
                    regDir: dirOf(),
                    log: () => {},
                    probe: () => {
                        n++
                        throw new Error('probe reached')
                    },
                })
                assert.throws(() => reserve([54321, 54322]), (err) => !/已於保留前呼叫/.test(err.message))
                assert.strictEqual(n, 1)
                assert.throws(() => reserve([54321, 54331]), /^Error: reserveE2ePorts: resolveE2ePort\(54331\) .*已於保留前呼叫/)
                assert.strictEqual(n, 1)
                assert.strictEqual(JSON.stringify(process.env), envBefore)
            }
            finally {
                setEnv(saved)
            }
        })

        it('[IC35] getOptReader 之警告詞彙(opt.debug 為 true): pidExists.kill、resolveE2ePort.env 與 offsetEnv 無效時, 以固定詞彙警告(含 tag、鍵、期望之種類、預設值描述; 不含輸入值)', function() {
            let KEY = 'E2E_PORT_OFFSET'
            let saved = process.env[KEY]
            delete process.env[KEY]
            let logs = []
            let funLog = (m) => logs.push(String(m))
            try {
                assert.strictEqual(pidExists(process.pid, { debug: true, funLog, kill: 'S3NT1N3L' }), true, '無效之 kill 取預設 process.kill')
                assert.strictEqual(resolveE2ePort(54002, { debug: true, funLog, env: 'S3NT1N3L', offsetEnv: 5 }), 54002)
            }
            finally {
                if (saved !== undefined) {
                    process.env[KEY] = saved
                }
            }
            assert.deepStrictEqual(logs, [
                '[w-package-tools-e2e pidExists] invalid opt.kill: must be a function, using default process.kill',
                '[w-package-tools-e2e resolveE2ePort] invalid opt.env: must be an object, using default process.env',
                '[w-package-tools-e2e resolveE2ePort] invalid opt.offsetEnv: must be a non-empty string, using default E2E_PORT_OFFSET',
            ])
        })

        it('[IC36] killPortListeners: opt 為 null 視為未給(不因解構 null 而拋 TypeError); timeout 之 1 與小於 1 之正數(進位為 1)為有效; exclude 之 PID 0 為合格元素(不拋錯)', function() {
            let r = killPortListeners(1, null)
            assert.ok(r && Array.isArray(r.killed) && r.killed.length === 0, `opt=null 取預設(無人監聽之埠不下殺): ${JSON.stringify(r)}`)
            let calls
            let tos = (timeout) => {
                calls = []
                killPortListeners(11007, { exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux', exclude: [], timeout })
                return calls.map((c) => c.timeout)
            }
            assert.deepStrictEqual(tos(1), [1, 1, 1, 1], 'timeout 1(lsof、行程表二次、kill)')
            assert.deepStrictEqual(tos(0.5), [1, 1, 1, 1], 'timeout 0.5 進位為 1')
            calls = []
            let r2 = killPortListeners(11007, { exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux', exclude: [0] })
            assert.deepStrictEqual(r2.killed, ['321'], 'exclude [0] 為合格元素, 其餘照殺')
        })

        it('[IC49] killPortListeners: port 為必給, 須為 1 至 65535 之整數或其十進位數字字串; 其餘先於任何查詢與下殺拋 invalid port(固定詞彙, 不回顯輸入值); 有效者進入查詢(listenerPids 之無效埠仍回 null 見 [US04])', function() {
            let M = 'killPortListeners: invalid port: must be an integer from 1 to 65535'
            //無效: 未給、null、0、負數、超過 65535、小數、NaN、Infinity、空字串、非數字字串、十六進位字串、超界之數字字串、布林、陣列、物件
            let bads = [undefined, null, 0, -1, 65536, 1.5, NaN, Infinity, '', 'abc', '0x10', '65536', true, [80], {}]
            for (let bad of bads) {
                let calls = []
                assert.throws(() => killPortListeners(bad, { exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux', exclude: [] }), (e) => e.message === M, `port=${String(bad)}`)
                assert.deepStrictEqual(calls, [], `port=${String(bad)}: 先於任何查詢與下殺(不起任何子指令)`)
            }
            //有效: 最小、最大、十進位數字字串(皆進入查詢; 無人監聽即不下殺)
            for (let good of [1, 65535, '11007']) {
                let calls = []
                let r = killPortListeners(good, { exec: fakeExec({ lsof: ok(''), kill: ok('') }, calls), platform: 'linux', exclude: [] })
                assert.deepStrictEqual(r.killed, [], `port=${String(good)}: 無人監聽不下殺`)
                assert.ok(calls.length >= 1, `port=${String(good)}: 有進入查詢`)
            }
        })

        it('[IC37] planE2eShards: 耗時為 0 或負數視為缺(以已知檔之平均值估算); instances 之 1 為有效(要求 1 個), 4294967296 以上視為未給(取預設 5)', function() {
            let files = ['e2e-a.test.mjs', 'e2e-b.test.mjs', 'e2e-c.test.mjs']
            let p = planE2eShards({ files, durations: { 'e2e-a.test.mjs': 0, 'e2e-b.test.mjs': 4, 'e2e-c.test.mjs': -3 }, availMemGb: 64 })
            assert.deepStrictEqual(p.unknownFiles, ['e2e-a.test.mjs', 'e2e-c.test.mjs'], '耗時 0 與負數視為缺')
            assert.deepStrictEqual(p.estimated, { 'e2e-a.test.mjs': 4, 'e2e-b.test.mjs': 4, 'e2e-c.test.mjs': 4 }, '缺者以已知平均值 4 估算')
            assert.strictEqual(planE2eShards({ files, instances: 1 }).instancesRequested, 1, 'instances 1 為有效值')
            for (let bad of [4294967296, 2 ** 53, 0, -1, 1.5, '0x10']) {
                assert.strictEqual(planE2eShards({ files, instances: bad }).instancesRequested, 5, `instances=${String(bad)} 視為未給取預設 5`)
            }
        })

        it('[IC40] genCdnManifest: retryDelayMs(0 至 2147483647)之重試等待為 retryDelayMs×次數且夾在計時器上限內, 無效值(負數、超界、非數字)取預設 1000; maxAttempts 為 1 至 10(預設 3); concurrency 為 1 至 16(預設 4)', async function() {
            let roots = { a: 'https://cdn.example.invalid/a.txt' }
            let failing = async (opt) => {
                let n = 0
                let fetchFail = async () => {
                    n++
                    throw new Error('x')
                }
                let seen = await timerLog(async () => {
                    await assert.rejects(genCdnManifest({ roots, fetch: fetchFail, ...opt }), /下載失敗/)
                }, (ms) => ms >= 1000)
                return { tries: n, waits: seen.filter((s) => s.delay).map((s) => s.ms) }
            }
            for (let [v, waits] of [[undefined, [1000, 2000]], [0, [0, 0]], ['5', [5, 10]], [' 5 ', [5, 10]], [-1, [1000, 2000]], [TIMER_MAX + 1, [1000, 2000]], ['abc', [1000, 2000]], ['0x10', [1000, 2000]], [true, [1000, 2000]], [TIMER_MAX, [TIMER_MAX, TIMER_MAX]]]) {
                let r = await failing({ retryDelayMs: v })
                assert.strictEqual(r.tries, 3, `retryDelayMs=${String(v)} 預設試 3 次`)
                assert.deepStrictEqual(r.waits, waits, `retryDelayMs=${String(v)} 之等待(第 n 次重試前等 retryDelayMs×n, 夾在 ${TIMER_MAX} 內)`)
            }
            for (let [v, want] of [[10, 10], [1, 1], ['4', 4], [0, 3], [11, 3], ['0x10', 3], [1.5, 3], [undefined, 3]]) {
                let r = await failing({ retryDelayMs: 0, maxAttempts: v })
                assert.strictEqual(r.tries, want, `maxAttempts=${String(v)} 應試 ${want} 次`)
                assert.strictEqual(r.waits.length, want - 1, `maxAttempts=${String(v)} 之重試間等待次數`)
            }
            let urls = Array.from({ length: 20 }, (_, i) => `https://cdn.example.invalid/f${i}.txt`)
            let inflightOf = async (concurrency) => {
                let cur = 0
                let max = 0
                let fetchOk = async () => {
                    cur++
                    max = Math.max(max, cur)
                    await sleep(30)
                    cur--
                    return { ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => new TextEncoder().encode('x').buffer }
                }
                await genCdnManifest({ roots: urls, concurrency, fetch: fetchOk })
                return max
            }
            for (let [v, want] of [[1, 1], [16, 16], ['3', 3], [17, 4], [0, 4], ['0x10', 4], [1.5, 4], [undefined, 4]]) {
                assert.strictEqual(await inflightOf(v), want, `concurrency=${String(v)} 同時下載數應為 ${want}`)
            }
        })

        it('[IC41] pollUntil: 睡眠(wsemi delay)之毫秒數為 min(interval, 距期限之剩餘), 首次睡 interval、剩餘較短時睡剩餘; 期限已過而剩餘為負時夾為 0(不交負值給 delay); 睡眠被等候(不空轉)', async function() {
            let calls = 0
            let seen = await timerLog(async () => {
                await assert.rejects(pollUntil('ic41', () => {
                    calls++
                    return false
                }, { timeout: 130, interval: 50 }), /pollUntil 超過 130ms/)
            })
            let ds = seen.filter((s) => s.delay).map((s) => s.ms)
            assert.ok(ds.length >= 2 && ds.length <= 5, `130ms 內以 50ms 輪詢應睡 2 至 5 次(實得 ${JSON.stringify(ds)})`)
            assert.strictEqual(ds[0], 50, '首次睡 interval')
            assert.ok(ds.every((ms) => ms >= 0 && ms <= 50), `每次睡眠介於 0 與 interval: ${JSON.stringify(ds)}`)
            assert.ok(calls <= 8, `睡眠須被等候(判斷 ${calls} 次)`)
            //期限已過而剩餘為負: 以假 Date.now 於「檢查期限」後、「算剩餘」時跳過期限(第 4 次讀取)
            let realNow = Date.now
            let base = realNow()
            let n = 0
            Date.now = () => {
                n++
                return n >= 4 ? base + 100000 : base
            }
            let ds2 = []
            try {
                let s2 = await timerLog(async () => {
                    await assert.rejects(pollUntil('ic41b', () => false, { timeout: 1000, interval: 50 }), /pollUntil 超過 1000ms/)
                })
                ds2 = s2.filter((s) => s.delay).map((s) => s.ms)
            }
            finally {
                Date.now = realNow
            }
            assert.deepStrictEqual(ds2, [0], '剩餘為負時夾為 0')
        })

        it('[IC42] waitPortsFree: 仍被占用之埠每 300ms 重查一次(經 wsemi delay 睡 300 且被等候), 逾時回報占用者', async function() {
            let srv = net.createServer()
            await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
            let port = srv.address().port
            //以假時鐘計時: 每一次 300ms 之睡眠觸發時才前進 300(實際只等 50ms). 用真時鐘者, 整機滿載時探測一次即耗去數百毫秒而睡眠次數不定
            let realNow = Date.now
            let realSet = globalThis.setTimeout
            let base = realNow()
            let fired = 0
            Date.now = () => base + 300 * fired
            globalThis.setTimeout = function(f, ms, ...args) {
                if (ms !== 300) {
                    return realSet.call(this, f, ms, ...args)
                }
                return realSet.call(this, (...vs) => {
                    fired++
                    f(...vs)
                }, 50, ...args)
            }
            try {
                let busy = null
                let seen = await timerLog(async () => {
                    busy = await waitPortsFree([port], 700)
                })
                assert.deepStrictEqual(busy.map((b) => [b.port, b.free]), [[port, false]], '逾時後回報仍被占用之埠')
                assert.deepStrictEqual(seen.filter((s) => s.delay).map((s) => s.ms), [300, 300, 300], '於 0、300、600 時各睡 300ms 後重查, 900 時已逾 700 而結束')
            }
            finally {
                Date.now = realNow
                globalThis.setTimeout = realSet
                await new Promise((resolve) => srv.close(resolve))
            }
        })

        it('[IC48] createBaselineCollector 之案例清單(__collect.json): 記錄 cwd(process.cwd()); 有 error 紀錄而無 message 時 error 欄為空字串', async function() {
            let dir = path.join(dirOf(), 'pend')
            let col = createBaselineCollector({ caseKey: 'ic48', enabled: true, pendingDir: dir, log: () => {} })
            await col.run(async () => {
                col.add({ label: 'x', status: 'error', numDiff: null, stem: null })
            }).catch(() => {})
            let mf = fs.readdirSync(dir).filter((f) => f.endsWith('__collect.json'))
            assert.strictEqual(mf.length, 1, JSON.stringify(mf))
            let data = JSON.parse(fs.readFileSync(path.join(dir, mf[0]), 'utf8'))
            assert.strictEqual(data.cwd, process.cwd(), '記錄產生時之工作目錄')
            assert.strictEqual(data.error, '', '無 message 時為空字串(不是 null、不是其他值)')
            assert.strictEqual(data.outcome, 'failed')
        })

    })

})
