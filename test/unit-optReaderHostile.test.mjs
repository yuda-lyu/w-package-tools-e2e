import fs from 'fs'
import path from 'path'
import assert from 'assert'
import cp from 'child_process'
import crypto from 'crypto'
import { syncBuiltinESMExports } from 'module'
import getE2eMode from '../src/getE2eMode.mjs'
import rowBoxSel from '../src/rowBoxSel.mjs'
import resetAgGridScroll from '../src/resetAgGridScroll.mjs'
import gridContentBox from '../src/gridContentBox.mjs'
import probeHttp from '../src/probeHttp.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import assertTextSpec from '../src/assertTextSpec.mjs'
import collectDomText from '../src/collectDomText.mjs'
import openCasePage from '../src/openCasePage.mjs'
import snapshotBaselines from '../src/snapshotBaselines.mjs'
import findOrphanBaselines from '../src/findOrphanBaselines.mjs'
import createKnownDefect from '../src/createKnownDefect.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'
import stepShots from '../src/stepShots.mjs'
import captureStable from '../src/captureStable.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import warnDistStale from '../src/warnDistStale.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import probeStuckTooltip from '../src/probeStuckTooltip.mjs'
import runIsolatedE2e from '../src/runIsolatedE2e.mjs'
import listenerPids from '../src/listenerPids.mjs'
import createServiceManager from '../src/createServiceManager.mjs'
import waitScrollIdle from '../src/waitScrollIdle.mjs'
import waitStyleSheets from '../src/waitStyleSheets.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'
import composeBox from '../src/composeBox.mjs'
import pollUntil from '../src/pollUntil.mjs'
import planE2eShards from '../src/planE2eShards.mjs'
import resolveE2ePort from '../src/resolveE2ePort.mjs'
import pidExists from '../src/pidExists.mjs'
import killOwnTree from '../src/killOwnTree.mjs'
import listDirLinks from '../src/listDirLinks.mjs'
import createDirLock from '../src/createDirLock.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import registerCleanupHooks from '../src/registerCleanupHooks.mjs'
import launchBrowser from '../src/launchBrowser.mjs'
import wpw from 'w-playwright'
import sharp from 'sharp'
import { hostileOpts, observe } from './tools/hostileOpts.mjs'


//敵意 opt 之矩陣(一般鍵; 規則帳本 rulebook_input.md §5 R-OR-10): 每個函數 × 九種敵意 opt
//  (null、陣列、函數、字串、類別實例、Map、已撤銷之 Proxy、繼承之鍵、讀取拋錯之存取器; 各帶一個「探針鍵」)
//  oracle(規格〈輸入參數之檢測機制〉V4、K3): 非一般物件或讀取拋錯之 opt, 其鍵一律視為未給取預設, 故觀察結果須逐位元等於「不給 opt」;
//    另證探針有效: 同一鍵以一般物件給時觀察結果不同(否則上列相等為空話)
//  觀察結果含拋錯訊息; 全程以假頁面、假 spawnSync 與假服務進行, 不啟動瀏覽器、不連網、不起或殺真實行程
//  預設值會作用於真實行程或瀏覽器者(registerCleanupHooks、launchBrowser、killOwnTree)以替身包住其出口後同法驗證(見各案)
//  不納入本矩陣者: reapShardProcesses、findProcessDescendants、killPortListeners(皆含嚴格鍵〔保護清單〕, 非一般物件之 opt 整份拒絕, 見 unit-optReaderHostileStrict);
//    其餘含嚴格鍵之函數見 unit-optReaderHostileStrict; 兩檔皆未列之函數由最末之〈覆蓋盤點〉案逐一對照其專檔(並檢查該專檔存在且提及該函數)


let fdRoot = path.resolve('./test/_tmp/optReaderHostile')


//暫換 process.platform、cp.spawnSync、process.kill 之替身(同 unit-optReaderPortShard 之作法), 使 listenerPids 與 killPortListeners 之預設路徑不起真實指令
function withStubs(platform, spawn, fn) {
    let dPlat = Object.getOwnPropertyDescriptor(process, 'platform')
    let origSpawn = cp.spawnSync
    let origKill = process.kill
    Object.defineProperty(process, 'platform', { ...dPlat, value: platform })
    cp.spawnSync = (prog, args, o) => spawn(prog, args, o)
    syncBuiltinESMExports()
    process.kill = () => true
    try {
        return fn()
    }
    finally {
        process.kill = origKill
        cp.spawnSync = origSpawn
        syncBuiltinESMExports()
        Object.defineProperty(process, 'platform', dPlat)
    }
}
//lsof 之輸出一律為 PID 321; 其他指令(ps、kill 之列舉)輸出空
let lsof321 = (prog) => ({ status: 0, stdout: Buffer.from(prog === 'lsof' ? '321\n' : ''), stderr: Buffer.alloc(0), error: undefined })


//假環境(同 unit-serviceManager): spawn 後第一次探測即就緒
function fakeEnv() {
    let env = { up: {}, spawns: [] }
    env.probe = async (svc) => !!env.up[svc.port]
    env.spawnOf = (name, port) => ({ args }) => {
        env.spawns.push({ name, args })
        env.up[port] = true
        return { pid: 1000 + env.spawns.length, name, exitCode: null, signalCode: null }
    }
    env.killTree = (child) => {
        env.up[child.name === 'backend' ? 11007 : 8080] = false
    }
    return env
}
let mkSm = (env) => createServiceManager({
    services: [
        { name: 'backend', port: 11007, readyTimeoutMs: 80, spawn: env.spawnOf('backend', 11007) },
        { name: 'frontend', port: 8080, readyTimeoutMs: 80, spawn: env.spawnOf('frontend', 8080) },
    ],
    probe: env.probe,
    pollMs: 1,
    portReleaseTimeoutMs: 50,
    portReleasePollMs: 1,
    killTree: env.killTree,
    killListeners: () => ({ pids: [], killed: [] }),
    verifyOwner: async () => {},
    log: () => {},
})

//靜音 console.warn(預設之警告出口)後執行
async function quietly(fn) {
    let ow = console.warn
    console.warn = () => {}
    try {
        return await fn()
    }
    finally {
        console.warn = ow
    }
}


//目錄 fd 之內容固定: a.png、b.txt
let snapDir = path.join(fdRoot, 'snap')
let emptyDir = path.join(fdRoot, 'empty')


//CASES: name 函數名(含鍵); key 探針鍵; val 探針值(一般物件給時須改變觀察結果); extra 探針一般物件之其餘必給鍵; run(opt) 回傳觀察值(可為 Promise)
let CASES = [
    {
        name: 'getE2eMode(argv)',
        key: 'argv',
        val: ['node', 'x', '--baseline'],
        run: (opt) => getE2eMode(opt),
    },
    {
        name: 'rowBoxSel(scope)',
        key: 'scope',
        val: '#dlg',
        run: (opt) => rowBoxSel(3, opt),
    },
    {
        name: 'resetAgGridScroll(settleMs)',
        key: 'settleMs',
        val: 7,
        run: async (opt) => {
            let ms = []
            await resetAgGridScroll({ evaluate: async () => {}, waitForTimeout: async (n) => ms.push(n) }, opt)
            return ms
        },
    },
    {
        name: 'gridContentBox(noRowsSel)',
        key: 'noRowsSel',
        val: '.x-no-rows',
        run: async (opt) => {
            let seen = null
            await gridContentBox('#g', opt).measure({
                evaluate: async (fn, arg) => {
                    seen = arg
                    return null
                }
            })
            return seen
        },
    },
    {
        name: 'probeHttp(accept)',
        key: 'accept',
        val: (s) => s === 200,
        before: () => {
            let orig = globalThis.fetch
            globalThis.fetch = async () => ({ status: 204, text: async () => '' }) //預設之 fetch 以替身取代, 不連網
            return () => {
                globalThis.fetch = orig
            }
        },
        run: (opt) => probeHttp('http://stub.invalid/', opt),
    },
    {
        name: 'waitAlertGone(timeout)',
        key: 'timeout',
        val: 9,
        run: async (opt) => {
            let seen = null
            await waitAlertGone({
                waitForFunction: async (fn, sel, o) => {
                    seen = [sel, o.timeout]
                },
                evaluate: async () => 0
            }, opt)
            return seen
        },
    },
    {
        name: 'waitUntilExist(timeout)',
        key: 'timeout',
        val: 9,
        run: async (opt) => {
            let seen = null
            await waitUntilExist({
                waitForFunction: async (fn, arg, o) => {
                    seen = o.timeout
                }
            }, 'x', () => true, opt)
            return seen
        },
    },
    {
        name: 'assertTextSpec(label)',
        key: 'label',
        val: 'L-probe',
        run: async (opt) => {
            let page = { evaluate: async (fn, arg) => (arg === undefined ? 'DUMP' : false) }
            await assertTextSpec(page, { mode: 'text', value: 'zzz' }, opt)
        },
    },
    {
        name: 'collectDomText(sep)',
        key: 'sep',
        val: ' ## ',
        run: async (opt) => {
            let seen = null
            await collectDomText({
                evaluate: async (fn, arg) => {
                    seen = arg
                    return ''
                }
            }, opt)
            return seen
        },
    },
    {
        name: 'openCasePage(contextOptions)',
        key: 'contextOptions',
        val: { locale: 'x-probe' },
        run: async (opt) => {
            let seen = null
            let page = { on: () => {} }
            await openCasePage({
                newContext: async (o) => {
                    seen = o
                    return { newPage: async () => page }
                }
            }, opt)
            return seen
        },
    },
    {
        name: 'openCasePage(onDialog)',
        key: 'onDialog',
        val: null,
        run: async (opt) => {
            let n = 0
            let page = {
                on: () => {
                    n++
                }
            }
            await openCasePage({ newContext: async () => ({ newPage: async () => page }) }, opt)
            return n
        },
    },
    {
        name: 'snapshotBaselines(pattern)',
        key: 'pattern',
        val: /\.txt$/,
        run: (opt) => Object.keys(snapshotBaselines(snapDir, opt)).sort(),
    },
    {
        name: 'findOrphanBaselines(cases)',
        key: 'cases',
        val: [],
        extra: { langs: ['eng'], pathOf: (lang, key) => path.join(emptyDir, `x-${lang}-${key}.png`) },
        run: (opt) => findOrphanBaselines(opt),
    },
    {
        name: 'createKnownDefect(ref)',
        key: 'ref',
        val: 'R-probe',
        run: (opt) => {
            let e = createKnownDefect('m', opt)
            return [e.message, e.ref]
        },
    },
    {
        name: 'itemsUnionBox(within)',
        key: 'within',
        val: '#w',
        run: (opt) => itemsUnionBox('.a', opt).label,
    },
    {
        name: 'stepShots(ready)',
        key: 'ready',
        val: async () => {},
        extra: { capture: async () => Buffer.from('x'), act: async () => {}, before: null, after: { sel: 'a' } },
        run: async (opt) => {
            let r = await stepShots({}, opt)
            return Object.keys(r)
        },
    },
    {
        name: 'captureStable(initialWaitMs)',
        key: 'initialWaitMs',
        val: 7,
        run: async (opt) => {
            let waits = []
            let png = Buffer.from('same')
            let page = {
                mouse: { move: async () => {} },
                waitForTimeout: async (n) => waits.push(n),
                evaluate: async (fn, arg) => (arg === undefined ? undefined : { pending: [], failed: [], rects: [] }),
                screenshot: async () => png,
            }
            await quietly(() => captureStable(page, opt))
            return waits
        },
    },
    {
        name: 'createBaselineGate(langs)',
        key: 'langs',
        val: ['eng'],
        extra: { cases: ['E2E-001-a'], argv: [], env: {}, log: null },
        run: (opt) => Object.keys(createBaselineGate(opt)).sort(),
    },
    {
        name: 'warnDistStale(projRoot)',
        key: 'projRoot',
        val: emptyDir,
        run: async (opt) => {
            let r = await quietly(() => warnDistStale(opt))
            return [r.stale, r.reason]
        },
    },
    {
        name: 'waitGridIdle(timeout)',
        key: 'timeout',
        val: 9,
        run: async (opt) => {
            let seen = null
            await waitGridIdle({
                evaluate: async (fn, o) => {
                    seen = o
                    return true
                }
            }, opt)
            return seen
        },
    },
    {
        name: 'probeStuckTooltip(rootSel)',
        key: 'rootSel',
        val: '#probe-root',
        run: async (opt) => {
            let seen = null
            await probeStuckTooltip({
                evaluate: async (fn, sel) => {
                    seen = sel
                    return []
                }
            }, opt)
            return seen
        },
    },
    {
        name: 'runIsolatedE2e(projRoot)',
        key: 'projRoot',
        val: 'x-probe',
        run: (opt) => runIsolatedE2e(opt), //projRoot、testDir 為必給, 無效即於起任何子行程之前拋錯
    },
    {
        name: 'listenerPids(exec)',
        key: 'exec',
        val: (prog, args, o) => ({ status: 0, stdout: '777\n', error: null }),
        extra: { platform: 'linux' },
        run: (opt) => withStubs('linux', lsof321, () => listenerPids(11007, opt)),
    },
    {
        name: 'createServiceManager.startServersOnce(only)',
        key: 'only',
        val: ['backend'],
        run: async (opt) => {
            let env = fakeEnv()
            await mkSm(env).startServersOnce(opt)
            return env.spawns.map((s) => s.name)
        },
    },
    {
        name: 'createServiceManager.restart(args)',
        key: 'args',
        val: ['./a-probe.json'],
        run: async (opt) => {
            let env = fakeEnv()
            let sm = mkSm(env)
            await sm.startServersOnce()
            env.spawns.length = 0
            await sm.restart('backend', opt)
            return env.spawns.map((s) => s.args)
        },
    },
    //----- 其餘轉用 getOptReader 之函數(同法; 頁面、行程、瀏覽器、網路皆以替身, 不啟動、不連網、不殺真實行程) -----
    {
        name: 'waitScrollIdle(timeout)',
        key: 'timeout',
        val: 777,
        run: async (opt) => {
            let args = []
            await waitScrollIdle({
                evaluate: async (fn, arg) => {
                    args.push(arg)
                    return { idle: true }
                }
            }, opt)
            return args
        },
    },
    {
        name: 'waitStyleSheets(timeout)',
        key: 'timeout',
        val: 777,
        run: async (opt) => {
            let args = []
            await waitStyleSheets({
                evaluate: async (fn, arg) => {
                    args.push(arg)
                    return { pending: [], failed: [], waitedMs: 0 }
                }
            }, opt)
            return args
        },
    },
    {
        name: 'waitColResizeOverlay(timeout)',
        key: 'timeout',
        val: 777,
        run: async (opt) => {
            let args = []
            await waitColResizeOverlay({
                evaluate: async (fn, arg) => {
                    args.push(arg)
                }
            }, opt)
            return args
        },
    },
    {
        name: 'waitDrawerReady(timeout)',
        key: 'timeout',
        val: 777,
        run: async (opt) => {
            let seen = []
            await waitDrawerReady({
                evaluate: async () => true,
                waitForFunction: async (fn, sel, o) => {
                    seen.push([sel, o])
                }
            }, opt)
            return seen
        },
    },
    {
        name: 'composeBox(color)',
        key: 'color',
        val: '#00f',
        run: async (opt) => {
            let buf = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#ffffff' } }).png().toBuffer()
            let out = await composeBox(buf, { left: 10, top: 10, right: 40, bottom: 40 }, opt)
            return crypto.createHash('sha256').update(out).digest('hex')
        },
    },
    {
        name: 'pollUntil(interval)',
        key: 'interval',
        val: 1,
        run: async (opt) => {
            //判斷於 300ms 後才成立: 預設間隔(200ms)只判斷數次, 間隔 1ms 者判斷數十次以上
            let calls = 0
            let stop = false
            let t = setTimeout(() => {
                stop = true
            }, 300)
            await pollUntil('hostile', () => {
                calls++
                return stop
            }, opt)
            clearTimeout(t)
            return { fast: calls > 6 }
        },
    },
    {
        name: 'planE2eShards(files)',
        key: 'files',
        val: ['e2e-a.test.mjs', 'e2e-b.test.mjs'],
        run: (opt) => planE2eShards(opt), //files 為必給: 非一般物件者以固定詞彙拒絕, 與未給相同
    },
    {
        name: 'resolveE2ePort(env)',
        key: 'env',
        val: { E2E_PORT_OFFSET: '100' },
        run: (opt) => resolveE2ePort(61234, opt), //基準埠取不與他案重疊者(resolveE2ePort 會記下以預設環境解析過之基準埠)
    },
    {
        name: 'pidExists(kill)',
        key: 'kill',
        val: () => {
            let e = new Error('gone')
            e.code = 'ESRCH'
            throw e
        },
        run: (opt) => pidExists(process.pid, opt),
    },
    {
        name: 'killOwnTree(killGroup)',
        key: 'killGroup',
        val: () => {
            throw new Error('group')
        },
        run: (opt) => withStubs('linux', () => ({ status: 0 }), () => {
            let rec = { group: [], own: [] }
            process.kill = (pid, sig) => {
                rec.group.push([pid, sig])
                return true
            }
            let child = { pid: 4242, exitCode: null, signalCode: null, kill: (s) => rec.own.push(s) }
            let r = killOwnTree(child, opt)
            return { r, ...rec }
        }),
    },
    {
        name: 'listDirLinks(skip)',
        key: 'skip',
        val: () => true,
        run: (opt) => listDirLinks(path.join(fdRoot, 'links'), opt).map((v) => v.rel),
    },
    {
        name: 'createDirLock(lockDir)',
        key: 'lockDir',
        val: path.join(fdRoot, 'lock-probe'),
        run: (opt) => Object.keys(createDirLock(opt)).sort(), //lockDir 為必給
    },
    {
        name: 'createCdnLocal(manifest)',
        key: 'manifest',
        val: { schema: 1, files: { 'https://cdn.fixture.invalid/a.txt': { sha256: 'a'.repeat(64), size: 1 } } },
        extra: { cacheDir: path.join(fdRoot, 'cdn') },
        run: (opt) => Object.keys(createCdnLocal(opt)).sort(), //manifest 為必給
    },
    {
        name: 'genCdnManifest(roots)',
        key: 'roots',
        val: { a: 'https://cdn.fixture.invalid/a.txt' },
        extra: { fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => new TextEncoder().encode('x').buffer }) },
        run: async (opt) => Object.keys((await genCdnManifest(opt)).files), //roots 為必給; fetch 為替身, 不連網
    },
    {
        name: 'registerCleanupHooks(signals)',
        key: 'signals',
        val: { SIGHUP: 129 },
        run: (opt) => {
            //預設掛在真實 process 與 globalThis: 暫以記錄用替身取代 process.on 與 mocha 之全域 after, 不真的註冊
            let events = []
            let hadOwnOn = Object.prototype.hasOwnProperty.call(process, 'on')
            let origOn = process.on
            let origAfter = globalThis.after
            process.on = (ev) => {
                events.push(ev)
                return process
            }
            globalThis.after = () => {}
            try {
                return { r: registerCleanupHooks(() => {}, opt), events }
            }
            finally {
                if (hadOwnOn) {
                    process.on = origOn
                }
                else {
                    delete process.on
                }
                globalThis.after = origAfter
            }
        },
    },
    {
        name: 'launchBrowser(args)',
        key: 'args',
        val: ['--probe-flag'],
        run: async (opt) => {
            //包住 wpw.launchChromium(不啟動瀏覽器), 觀察交給它之選項
            let seen = []
            let orig = wpw.launchChromium
            wpw.launchChromium = async (o) => {
                seen.push(o)
                return { stub: true }
            }
            try {
                await launchBrowser(opt)
            }
            finally {
                wpw.launchChromium = orig
            }
            return seen
        },
    },
]


describe('敵意 opt 之矩陣(一般鍵): 非一般物件或讀取拋錯之 opt 與未給 opt 之觀察結果逐位元相同', function() {
    this.timeout(60000)

    before(function() {
        fs.mkdirSync(snapDir, { recursive: true })
        fs.mkdirSync(emptyDir, { recursive: true })
        fs.writeFileSync(path.join(snapDir, 'a.png'), 'a')
        fs.writeFileSync(path.join(snapDir, 'b.txt'), 'b')
        //listDirLinks 之夾具: links/lk 為指向 snap 之目錄連結(junction; 無權限建立符號連結之環境亦可)
        fs.mkdirSync(path.join(fdRoot, 'links'), { recursive: true })
        fs.symlinkSync(snapDir, path.join(fdRoot, 'links', 'lk'), 'junction')
    })

    after(function() {
        //先拆目錄連結(只移除連結本身, 不動其目標), 再刪夾具夾
        try {
            fs.rmdirSync(path.join(fdRoot, 'links', 'lk'))
        }
        catch (err) {}
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    for (let c of CASES) {
        describe(c.name, function() {
            let restore = null
            let base = null

            before(async function() {
                restore = c.before ? c.before() : null
                base = await observe(() => c.run(undefined))
            })

            after(function() {
                if (restore) {
                    restore()
                }
            })

            it('探針有效: 同一鍵以一般物件給時, 觀察結果與未給不同(否則下列九案為空話)', async function() {
                let o = await observe(() => c.run({ ...(c.extra || {}), [c.key]: c.val }))
                assert.notDeepStrictEqual(o, base)
            })

            for (let [hn, h] of hostileOpts(c.key, c.val)) {
                it(`${hn}: 其鍵視為未給, 觀察結果等同未給 opt`, async function() {
                    let o = await observe(() => c.run(h))
                    assert.deepStrictEqual(o, base)
                })
            }
        })
    }
})


//覆蓋盤點: src/ 內凡使用 getOptReader 之檔, 其入口須列於本檔之 CASES、unit-optReaderHostileStrict 之 CASES, 或下表(以專檔涵蓋; 專檔須存在且提及該函數)
//  新增使用 getOptReader 之入口而未納入任一處者, 本案轉紅, 以免矩陣日久漏項
let COVERED_ELSEWHERE = {
    captureStableWithBox: 'unit-optReaderBoxes.test.mjs', //需完整頁面替身與量測流程, 非一般物件之 opt 與各鍵之處置由該專檔逐一釘住
    runShardedE2e: 'unit-optReaderShard.test.mjs', //root 為必給, 非一般物件之 opt 以固定詞彙拒絕(含 Map、已撤銷之 Proxy)
    compareTolKit: 'unit-maxDiffPixels.test.mjs', //內部模組: 收呼叫端之讀取函數而不自行建立(字樣只在 JSDoc 之範例), 其各呼叫端皆已列於矩陣
}
describe('敵意 opt 之矩陣: 覆蓋盤點', function() {
    it('src/ 內使用 getOptReader 之檔皆被矩陣或其專檔涵蓋', function() {
        let dirSrc = path.resolve('./src')
        let users = fs.readdirSync(dirSrc).filter((f) => f.endsWith('.mjs') && fs.readFileSync(path.join(dirSrc, f), 'utf8').includes('getOptReader(')).map((f) => f.replace(/\.mjs$/, ''))
        assert.ok(users.length > 40, `盤點式失效(命中 ${users.length} 檔)`)
        let general = new Set(CASES.map((c) => c.name.split(/[.(]/)[0]))
        let strictSrc = fs.readFileSync(path.resolve('./test/unit-optReaderHostileStrict.test.mjs'), 'utf8')
        let strict = new Set([...strictSrc.matchAll(/^\s+fn: '(\w+)/gm)].map((m) => m[1]))
        //同檔匯出多個函數者(如 reapShardProcesses.mjs 之 findProcessDescendants)以檔名對映
        let alias = { reapShardProcesses: ['findProcessDescendants'] }
        let missing = users.filter((u) => !general.has(u) && !strict.has(u) && !(alias[u] || []).some((a) => strict.has(a)) && !COVERED_ELSEWHERE[u])
        assert.deepStrictEqual(missing, [], `未納入敵意矩陣之入口: ${missing.join(', ')}`)
        for (let [name, file] of Object.entries(COVERED_ELSEWHERE)) {
            let fp = path.resolve('./test', file)
            assert.ok(fs.existsSync(fp), `${file} 不存在`)
            assert.ok(fs.readFileSync(fp, 'utf8').includes(name), `${file} 未提及 ${name}`)
            assert.ok(users.includes(name), `${name} 已不使用 getOptReader, 應自表中移除`)
        }
    })
})
