import fs from 'fs'
import path from 'path'
import assert from 'assert'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import pollUntil from '../src/pollUntil.mjs'
import killPortListeners from '../src/killPortListeners.mjs'
import planE2eShards from '../src/planE2eShards.mjs'
import reserveE2ePorts, { createE2ePortClaimer, assertE2eBasePort, getActiveE2ePortReservation } from '../src/reserveE2ePorts.mjs'
import { psOut, ok, fakeExec } from './tools/portPidsFake.mjs'
import { isTableSpawn, procTableStdout } from './tools/procTableFake.mjs'


//opt 讀取統一改用 wsemi getOptReader(pollUntil、killPortListeners、planE2eShards、reserveE2ePorts 與其 claimer、assertE2eBasePort)後之行為釘死:
//  V4(使用者 2026-11-30 裁示「丙」): opt 為 undefined、null 視為未給(不拋 TypeError); 無 K3 例外鍵之函數(pollUntil、planE2eShards、assertE2eBasePort)視類別實例、已撤銷之 Proxy 等非一般物件為未給(不讀其屬性);
//    讀 K3 例外鍵之函數(killPortListeners 之 exclude、reserveE2ePorts 與其 claimer 之 root、regDir、env)遇非一般物件之 opt 即拒(invalid opt: must be a readable object), 先於任何偵測、預約、下殺與環境變數寫入;
//  K3: 一般鍵給了而無效(含讀取拋錯)取預設; K3 之例外鍵(保護清單、安全限制、預約檔之寫入刪除位置、決定下殺範圍、環境變數寫入目標)給了而無效仍拋固定訊息, 且先於任何偵測與下殺;
//  basePorts 之元素改由 wsemi chkValues 判定(存取器元素收嚴).
//  全程以注入之偵測、執行函數與替身進行, 不連網、不起真實行程、不殺真實行程; 預約檔落 ./test/_tmp/optReaderPortShard, 測完刪除


let fdRoot = path.resolve('./test/_tmp/optReaderPortShard')
let cnt = 0
let handles = []

let M_FILES = 'planE2eShards: invalid opt.files: must be a non-empty array of non-empty strings'
let M_BASEPORTS = 'reserveE2ePorts: invalid basePorts: must be an array of integers from 1 to 65535'
let M_ROOT = 'invalid opt.root: must be a non-empty string'
let M_REGDIR = 'invalid opt.regDir: must be a non-empty string'
let M_REGDIR_NUL = 'invalid opt.regDir: must not contain a NUL character'
let M_ENV = 'invalid opt.env: must be an object'
let M_EXCLUDE = 'killPortListeners: invalid opt.exclude: must be an array of integer PIDs'
let M_OPT = 'invalid opt: must be a readable object'
let M_OPT_KILL = `killPortListeners: ${M_OPT}`


//物件之某鍵為讀取即拋錯之存取器(boom)
function withThrowing(key, base = {}) {
    return Object.defineProperty({ ...base }, key, {
        enumerable: true,
        configurable: true,
        get() {
            throw new Error('boom')
        },
    })
}

//已撤銷之 Proxy
function revoked() {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}

//非一般物件之 opt: 類別實例帶合法鍵(其鍵不得被讀取)
function classOpt(props) {
    class Opt {
        constructor() {
            Object.assign(this, props)
        }
    }
    return new Opt()
}

//執行 fn, 回傳其拋出之錯誤(未拋錯為 null); 回傳預約把手者納入 handles, 由 afterEach 釋放
function attempt(fn) {
    try {
        let h = fn()
        if (h && typeof h.release === 'function') {
            handles.push(h)
        }
        return null
    }
    catch (err) {
        return err
    }
}

//每案一個登錄目錄與注入之偵測(全空閒)、執行(未預期即拋)、輸出收集
function mk() {
    let regDir = path.join(fdRoot, `c${++cnt}`)
    fs.mkdirSync(regDir, { recursive: true })
    let probes = []
    let probe = (ports) => {
        probes.push([...ports])
        return ports.map((port) => ({ port, free: true, host: '', code: '' }))
    }
    let exec = (prog, args, o) => {
        throw new Error(`未預期之 exec: ${o && o.src}`)
    }
    let opt = { regDir, probe, exec, env: {}, log: () => {}, exists: () => true }
    return { regDir, probes, opt }
}

let regFiles = (fx) => fs.readdirSync(fx.regDir).sort()


//暫換 process.platform、cp.spawnSync、process.kill(同 unit-procPrimitives 之作法); spawn(prog, args, o) 回傳該次之結果; 回傳 { calls, signals, result }
function withStubs(platform, spawn, fn) {
    let dPlat = Object.getOwnPropertyDescriptor(process, 'platform')
    let origSpawn = cp.spawnSync
    let origKill = process.kill
    let calls = []
    let signals = []
    Object.defineProperty(process, 'platform', { ...dPlat, value: platform })
    cp.spawnSync = (prog, args, o) => {
        calls.push({ prog, args, o })
        return spawn(prog, args, o)
    }
    syncBuiltinESMExports()
    process.kill = (pid, sig) => {
        signals.push([pid, sig])
        return true
    }
    let result
    try {
        result = fn()
    }
    finally {
        process.kill = origKill
        cp.spawnSync = origSpawn
        syncBuiltinESMExports()
        Object.defineProperty(process, 'platform', dPlat)
    }
    return { calls, signals, result }
}

//spawnSync 替身之結果形(wsemi 以 Buffer 讀 stdout)
let out = (text, status = 0) => ({ status, stdout: Buffer.from(text), stderr: Buffer.alloc(0), error: undefined })


describe('opt 讀取改用 getOptReader(pollUntil、killPortListeners、planE2eShards、reserveE2ePorts)', function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    afterEach(function() {
        handles.splice(0).forEach((h) => {
            try {
                h.release()
            }
            catch (err) {}
        })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })


    describe('pollUntil', function() {

        it('[OP01] opt 為 null、已撤銷之 Proxy、類別實例、陣列、函數、字串、數字: 視為未給, 不拋 TypeError(判斷成立即回傳其值)', async function() {
            for (let [name, o] of [['null', null], ['undefined', undefined], ['已撤銷 Proxy', revoked()], ['類別實例', classOpt({ timeout: 'bad' })], ['陣列', []], ['函數', () => {}], ['字串', 'x'], ['數字', 5]]) {
                assert.strictEqual(await pollUntil('標的', () => 'v', o), 'v', `opt=${name}`)
            }
        })

        it('[OP02] label、fn 為必須參數: opt 為 null 時仍拋固定訊息(不被 opt 之 TypeError 取代)', async function() {
            await assert.rejects(pollUntil('', () => true, null), { message: 'pollUntil: invalid label: must be a non-empty string' })
            await assert.rejects(pollUntil('x', null, null), { message: 'pollUntil: invalid fn: must be a function' })
        })

        it('[OP03] timeout、interval、attemptTimeout 之 getter 讀取即拋錯: 視為未給取預設, 不傳播其錯誤(判斷成立即回傳)', async function() {
            for (let key of ['timeout', 'interval', 'attemptTimeout']) {
                assert.strictEqual(await pollUntil('標的', () => 'v', withThrowing(key)), 'v', key)
            }
        })

    })


    describe('killPortListeners', function() {

        it('[OP04] V4(exclude 為保護清單, K3 例外鍵): opt 為 undefined、null 視為未給(exclude 取預設[process.pid]); 為類別實例、已撤銷之 Proxy、陣列、函數、字串、數字、Map 者拒(killPortListeners: invalid opt: must be a readable object), 先於查詢與下殺(不起任何子指令、不發任何訊號); 以 spawnSync 與 process.kill 替身驗, 不殺真實行程', function() {
            //行程表: 4242 為監聽者(無子孫); 其餘指令一律失敗
            let table = out(procTableStdout([{ pid: 4242, ppid: 1, startMs: Date.UTC(2026, 0, 1) }], 'linux')) //身分核對用
            let spawn = (prog, args) => (prog === 'lsof' ? out('4242\n') : isTableSpawn(prog, args) ? table : prog === 'ps' ? out('    1     0\n 4242     1\n') : out('', 1))
            for (let [name, o] of [['null', null], ['undefined', undefined]]) {
                let { result, signals } = withStubs('linux', spawn, () => killPortListeners(11007, o))
                assert.deepStrictEqual(result, { pids: ['4242'], killed: ['4242'] }, name)
                assert.deepStrictEqual(signals, [[4242, 'SIGKILL']], `${name}: 只對監聽者發 SIGKILL(替身)`)
            }
            //給了而非一般物件: 其所帶之 exclude(含合法者)不得被讀, 亦不得靜默改用預設而下殺
            let hostile = [
                ['類別實例帶無效 exclude', classOpt({ exclude: 'bad', timeout: 'bad' })],
                ['類別實例帶合法 exclude', classOpt({ exclude: [4242] })],
                ['已撤銷 Proxy', revoked()],
                ['陣列帶 exclude', Object.assign([], { exclude: [4242] })],
                ['函數帶 exclude', Object.assign(() => {}, { exclude: [4242] })],
                ['字串', 'x'],
                ['數字', 5],
                ['Map', new Map([['exclude', [4242]]])],
            ]
            for (let [name, o] of hostile) {
                let { result, calls, signals } = withStubs('linux', spawn, () => attempt(() => killPortListeners(11007, o)))
                assert.ok(result && result.message === M_OPT_KILL, `${name}: ${result && result.message}`)
                assert.deepStrictEqual(calls, [], `${name}: 不得起任何子指令`)
                assert.deepStrictEqual(signals, [], `${name}: 不得發任何訊號`)
            }
        })

        it('[OP05] exclude 為保護清單(K3 之例外鍵): 讀取即拋錯之存取器、含存取器元素之陣列、已撤銷之 Proxy 皆拋固定訊息, 於查詢與下殺前(不起任何子指令)', function() {
            let withBadElem = [1]
            Object.defineProperty(withBadElem, 1, {
                enumerable: true,
                get() {
                    throw new Error('boom')
                },
            })
            //以函數組 opt(withThrowing 之存取器不可經展開複製, 否則於組 opt 時即被讀取)
            for (let [name, mkOpt] of [['getter 拋錯', (b) => withThrowing('exclude', b)], ['存取器元素拋錯', (b) => ({ ...b, exclude: withBadElem })], ['已撤銷 Proxy', (b) => ({ ...b, exclude: revoked() })]]) {
                let calls = []
                let o = mkOpt({ exec: fakeExec({ lsof: ok('321\n'), kill: ok('') }, calls), platform: 'linux' })
                assert.throws(() => killPortListeners(11007, o), { message: M_EXCLUDE }, name)
                assert.strictEqual(calls.length, 0, `${name}: 不得起任何子指令`)
            }
        })

        it('[OP06] platform 給了而非非空字串(K3)取 process.platform: 查詢與下殺用同一作業系統, 不致以預設平台查詢卻以 sh kill 下殺', function() {
            let outs = {
                netstat: ok('  TCP    0.0.0.0:11007          0.0.0.0:0              LISTENING       321\r\n'),
                powershell: ok(psOut([[11007, '0.0.0.0', 0, 321]])),
                lsof: ok('321\n'),
                taskkill: ok(''),
                kill: ok(''),
            }
            let srcsOf = (opt) => {
                let calls = []
                killPortListeners(11007, { exec: fakeExec(outs, calls), exclude: [], ...opt })
                return calls.map((c) => c.src)
            }
            let base = srcsOf({})
            assert.strictEqual(base[base.length - 1], process.platform === 'win32' ? 'taskkill' : 'kill', '未給 platform 之基準: 末一次為下殺')
            for (let bad of ['', 5, true, [], {}]) {
                assert.deepStrictEqual(srcsOf({ platform: bad }), base, `platform=${JSON.stringify(bad)} 同未給`)
            }
        })

    })


    describe('planE2eShards', function() {

        let files = ['e2e-a.test.mjs', 'e2e-b.test.mjs']

        it('[OP07] opt 為 null、類別實例(其 files 不得被讀)、已撤銷之 Proxy: 視為未給 files 而拋固定訊息(不拋 TypeError)', function() {
            for (let [name, o] of [['null', null], ['類別實例帶 files', classOpt({ files })], ['已撤銷 Proxy', revoked()], ['陣列', Object.assign([], { files })]]) {
                assert.throws(() => planE2eShards(o), { message: M_FILES }, name)
            }
        })

        it('[OP08] officialOnly、together 為安全限制(K3 之例外鍵): 讀取即拋錯者走既有之型別錯誤訊息(不傳播其錯誤、不當成未給)', function() {
            assert.throws(() => planE2eShards(withThrowing('officialOnly', { files })), { message: 'planE2eShards: invalid opt.officialOnly: must be an array of file names' })
            assert.throws(() => planE2eShards(withThrowing('together', { files })), { message: 'planE2eShards: invalid opt.together: must be an array of arrays of file names' })
        })

        it('[OP09] instances、memPerInstanceGb、availMemGb、durations 之 getter 讀取即拋錯: 視為未給取預設(不傳播其錯誤)', function() {
            for (let key of ['instances', 'memPerInstanceGb', 'availMemGb', 'durations']) {
                let p = planE2eShards(withThrowing(key, { files }))
                assert.strictEqual(p.instancesRequested, 5, key)
                assert.strictEqual(p.instancesUsed, 2, `${key}: 2 個檔最多 2 組`)
                assert.deepStrictEqual(p.unknownFiles, files, `${key}: 無耗時資料, 全以預設估算`)
            }
        })

        it('[OP10] 兩位小數沿用二進位乘積之取捨(不改用 wsemi round: 其依印出之十進位文字, 1.005 會變 1.01): 耗時 1.005 之估計為 1', function() {
            let p = planE2eShards({ files: [files[0]], durations: { [files[0]]: 1.005 } })
            assert.strictEqual(p.groups[0].estMin, 1, 'estMin')
            assert.strictEqual(p.serialMin, 1, 'serialMin')
            assert.strictEqual(p.wallMin, 1, 'wallMin')
        })

    })


    describe('reserveE2ePorts 與 createE2ePortClaimer', function() {

        it('[OP11] basePorts 之元素改由 chkValues 判定: 存取器元素無效(拋固定訊息, 先於任何偵測); 一般之數字字串與重複仍照收', function() {
            let fx = mk()
            let arr = [8080]
            Object.defineProperty(arr, 1, { enumerable: true, configurable: true, get: () => 9000 })
            assert.strictEqual(attempt(() => reserveE2ePorts(arr, fx.opt)).message, M_BASEPORTS)
            assert.deepStrictEqual(fx.probes, [], '不得偵測')
            let h = reserveE2ePorts([' 8080 ', 8080, '9000'], fx.opt)
            handles.push(h)
            assert.deepStrictEqual(h.basePorts, [8080, 9000], '去頭尾空白之數字字串轉數字, 重複去重')
        })

        it('[OP12] root 為決定下殺範圍之鍵(K3 之例外): 給了而非非空字串(含讀取拋錯)即拋固定訊息, 不偵測、不寫預約檔', function() {
            //Object('x') 為字串包裝物件(非原始字串)
            for (let bad of ['', 5, true, false, 0, [], {}, () => {}, Object('x')]) {
                let fx = mk()
                let err = attempt(() => reserveE2ePorts([8080], { ...fx.opt, root: bad }))
                assert.ok(err && err.message === M_ROOT, `reserveE2ePorts root=${String(typeof bad === 'object' ? JSON.stringify(bad) : bad)}: ${err && err.message}`)
                assert.deepStrictEqual(fx.probes, [], '不得偵測')
                assert.deepStrictEqual(regFiles(fx), [], '不得寫預約檔')
                let fx2 = mk()
                let err2 = attempt(() => createE2ePortClaimer({ ...fx2.opt, root: bad }))
                assert.ok(err2 && err2.message === M_ROOT, `createE2ePortClaimer root=${String(typeof bad === 'object' ? JSON.stringify(bad) : bad)}: ${err2 && err2.message}`)
            }
            //非空字串而不能作為路徑者: 純空白(會解析為工作目錄下以空白為名之資料夾)、含 NUL
            for (let [bad, msg] of [[' ', 'must be a non-blank string'], ['\u3000', 'must be a non-blank string'], ['a\0b', 'must not contain a NUL character']]) {
                let fx = mk()
                assert.strictEqual(attempt(() => reserveE2ePorts([8080], { ...fx.opt, root: bad })).message, `invalid opt.root: ${msg}`)
                assert.deepStrictEqual([fx.probes, regFiles(fx)], [[], []], '不得偵測與寫預約檔')
                assert.strictEqual(attempt(() => createE2ePortClaimer({ ...mk().opt, root: bad })).message, `invalid opt.root: ${msg}`)
            }
            let fx = mk()
            assert.strictEqual(attempt(() => reserveE2ePorts([8080], withThrowing('root', fx.opt))).message, M_ROOT, 'getter 拋錯')
            assert.deepStrictEqual(fx.probes, [], '不得偵測')
            //合格者照用
            let c = createE2ePortClaimer({ ...mk().opt, root: 'proj-root' })
            assert.strictEqual(c.root, path.resolve('proj-root'))
        })

        it('[OP13] regDir 為預約檔之寫入刪除位置(K3 之例外): 給了而非有效路徑字串(空字串、非字串、含 NUL、讀取拋錯)即拋固定訊息, 不退到環境變數或預設位置(含 NUL 者原先只警告而不預約地繼續)', function() {
            for (let [bad, msg] of [['', M_REGDIR], [5, M_REGDIR], [true, M_REGDIR], [false, M_REGDIR], [0, M_REGDIR], [[], M_REGDIR], [{}, M_REGDIR], [() => {}, M_REGDIR], [Object('x'), M_REGDIR], ['a\0b', M_REGDIR_NUL]]) {
                //環境變數指向測試目錄: 若(舊行為)退到環境變數, 預約檔會落在此處而可被察覺
                let fx = mk()
                let envDir = path.join(fdRoot, `env${cnt}`)
                let o = { ...fx.opt, regDir: bad, env: { E2E_PORT_REG_DIR: envDir } }
                let err = attempt(() => reserveE2ePorts([8080], o))
                let name = typeof bad === 'object' || typeof bad === 'function' ? Object.prototype.toString.call(bad) : JSON.stringify(bad)
                assert.ok(err && err.message === msg, `reserveE2ePorts regDir=${name}: ${err && err.message}`)
                assert.deepStrictEqual(fx.probes, [], '不得偵測')
                assert.ok(!fs.existsSync(envDir), `regDir=${name} 不得退到環境變數指定之目錄`)
                let err2 = attempt(() => createE2ePortClaimer(o))
                assert.ok(err2 && err2.message === msg, `createE2ePortClaimer regDir=${name}: ${err2 && err2.message}`)
            }
            let fx = mk()
            assert.strictEqual(attempt(() => createE2ePortClaimer(withThrowing('regDir', fx.opt))).message, M_REGDIR, 'getter 拋錯')
        })

        it('[OP14] env 為位移與持有識別碼之寫入目標(K3 之例外): 給了而非物件即拋固定訊息, 不改寫到 process.env; 陣列與函數照舊可承載', function() {
            let before = [process.env.E2E_PORT_HOLD, process.env.E2E_PORT_OFFSET]
            for (let bad of ['x', 5, true, false, 0, '']) {
                let fx = mk()
                let err = attempt(() => reserveE2ePorts([8080], { ...fx.opt, env: bad }))
                assert.ok(err && err.message === M_ENV, `env=${JSON.stringify(bad)}: ${err && err.message}`)
                assert.deepStrictEqual(fx.probes, [], '不得偵測')
            }
            let fx = mk()
            assert.strictEqual(attempt(() => reserveE2ePorts([8080], withThrowing('env', fx.opt))).message, M_ENV, 'getter 拋錯')
            assert.deepStrictEqual([process.env.E2E_PORT_HOLD, process.env.E2E_PORT_OFFSET], before, 'process.env 未被改寫')
            for (let box of [[], () => {}]) {
                let fx2 = mk()
                let h = reserveE2ePorts([8080], { ...fx2.opt, env: box })
                handles.push(h)
                assert.strictEqual(typeof box.E2E_PORT_HOLD, 'string', '持有識別碼寫在給定之容器上')
                assert.deepStrictEqual([process.env.E2E_PORT_HOLD, process.env.E2E_PORT_OFFSET], before, 'process.env 未被改寫')
            }
        })

        it('[OP15] createE2ePortClaimer(root、regDir 為 K3 例外鍵): opt 為 undefined、null 視為未給(登錄目錄取環境變數, 不拋 TypeError); 為類別實例(其 regDir、root 不得被讀)、陣列、函數、已撤銷之 Proxy、字串、數字、Map 者拒(invalid opt: must be a readable object), 不建立任何登錄目錄', function() {
            let dirEnv = path.join(fdRoot, `viaEnv${++cnt}`)
            let dirOther = path.join(fdRoot, `other${cnt}`)
            let saved = process.env.E2E_PORT_REG_DIR
            process.env.E2E_PORT_REG_DIR = dirEnv
            try {
                //先驗拒絕(此時登錄目錄尚未被任何建立者建出; 建出 claimer 即建其登錄目錄, 故 null 與 undefined 之未給案排在其後)
                let listBefore = fs.readdirSync(fdRoot).sort()
                let hostile = [
                    ['類別實例帶 regDir', classOpt({ regDir: dirOther, root: dirOther, token: 'tk' })],
                    ['陣列帶 regDir', Object.assign([], { regDir: dirOther })],
                    ['函數帶 regDir', Object.assign(() => {}, { regDir: dirOther })],
                    ['已撤銷 Proxy', revoked()],
                    ['字串', 'x'],
                    ['數字', 5],
                    ['Map', new Map([['regDir', dirOther]])],
                ]
                for (let [name, o] of hostile) {
                    let err = attempt(() => createE2ePortClaimer(o))
                    assert.ok(err && err.message === M_OPT, `${name}: ${err && err.message}`)
                }
                assert.ok(!fs.existsSync(dirOther), '類別實例所帶之 regDir 不得被建立')
                assert.ok(!fs.existsSync(dirEnv), '環境變數指定之登錄目錄不得被建立')
                assert.deepStrictEqual(fs.readdirSync(fdRoot).sort(), listBefore, '不得建立任何登錄目錄')
                //null 與 undefined 視為未給: 登錄目錄取環境變數(建出 claimer 時才建立該目錄)
                for (let [name, o] of [['null', null], ['undefined', undefined]]) {
                    let c = createE2ePortClaimer(o)
                    assert.strictEqual(c.regDir, path.resolve(dirEnv), name)
                }
                assert.ok(!fs.existsSync(dirOther), '未給案亦不得建立他處之登錄目錄')
            }
            finally {
                if (saved === undefined) {
                    delete process.env.E2E_PORT_REG_DIR
                }
                else {
                    process.env.E2E_PORT_REG_DIR = saved
                }
            }
        })

        it('[OP16] createE2ePortClaimer 之一般鍵給了而無效取預設(K3): token 非字串取隨機識別碼, 合格者照用; ownTokens 為已撤銷之 Proxy 不拋錯', function() {
            let fx = mk()
            for (let bad of [5, true, {}, [], '']) {
                let c = createE2ePortClaimer({ ...fx.opt, token: bad })
                assert.ok(typeof c.token === 'string' && /^[0-9a-f-]{36}$/.test(c.token), `token=${JSON.stringify(bad)} 取隨機識別碼: ${String(c.token)}`)
            }
            assert.strictEqual(createE2ePortClaimer({ ...fx.opt, token: 'my-token' }).token, 'my-token')
            assert.doesNotThrow(() => createE2ePortClaimer({ ...fx.opt, ownTokens: revoked() }))
        })

        it('[OP19] ownTokens、avoid 為陣列類: 合格之 ownTokens 取副本, 以其內識別碼預約之埠視同自己所有; 非陣列者取預設, debug 時警告不含其值', function() {
            let fx = mk()
            let holder = createE2ePortClaimer({ ...fx.opt, token: 'secret' })
            let warns = []
            let debug = { debug: true, funLog: (msg) => warns.push(msg) }
            try {
                assert.strictEqual(holder.tryOffset([8080], 0).ok, true)
                let list = ['x', 'secret']
                let same = createE2ePortClaimer({ ...fx.opt, ...debug, ownTokens: list })
                list.length = 0
                assert.strictEqual(same.tryOffset([8080], 0).ok, true)
                assert.deepStrictEqual(warns, [])
                let r = createE2ePortClaimer({ ...fx.opt, ...debug, ownTokens: 'secret' }).tryOffset([8080], 0)
                assert.deepStrictEqual([r.ok, r.blocked.map((b) => b.code)], [false, ['RESERVED']])
            }
            finally {
                holder.releaseAll()
            }
            assert.deepStrictEqual(warns, ['[w-package-tools-e2e createE2ePortClaimer] invalid opt.ownTokens: must be an array, using default []'])
            warns.length = 0
            fx = mk()
            assert.strictEqual(attempt(() => reserveE2ePorts([8080], { ...fx.opt, ...debug, applyEnv: false, avoid: 'secret' })), null)
            assert.deepStrictEqual(fx.probes, [[8080]])
            assert.deepStrictEqual(warns, ['[w-package-tools-e2e reserveE2ePorts] invalid opt.avoid: must be an array of ports, using default []'])
        })

        it('[OP20] 同一行程再次呼叫(位移已定): root、regDir 無效者照樣先拒, 不補預約', function() {
            let fx = mk()
            assert.strictEqual(attempt(() => reserveE2ePorts([8080], fx.opt)), null)
            let files = regFiles(fx)
            for (let [o, msg] of [[{ root: ' ' }, 'invalid opt.root: must be a non-blank string'], [{ root: 5 }, M_ROOT], [{ regDir: 'a\0b' }, M_REGDIR_NUL]]) {
                assert.strictEqual(attempt(() => reserveE2ePorts([9000], { ...fx.opt, ...o }))?.message, msg)
            }
            assert.deepStrictEqual([fx.probes, regFiles(fx)], [[[8080]], files])
            //對照: 合格者補預約
            assert.strictEqual(attempt(() => reserveE2ePorts([9000], { ...fx.opt, root: fdRoot })), null)
            assert.ok(regFiles(fx).length > files.length)
        })

        it('[OP17] assertE2eBasePort: opt 為類別實例(其 env 不得被讀)、null、已撤銷之 Proxy 視為未給(取 process.env); env 之 getter 讀取即拋錯取預設; 合格之 env 照用', function() {
            let saved = process.env.E2E_PORT_OFFSET
            delete process.env.E2E_PORT_OFFSET
            try {
                let env100 = { E2E_PORT_OFFSET: '100' }
                assert.throws(() => assertE2eBasePort('流程甲', { env: env100 }), /只能在基準埠跑/, '合格之 env 照用(位移 100 即拋錯)')
                for (let [name, o] of [['類別實例帶 env', classOpt({ env: env100 })], ['null', null], ['已撤銷 Proxy', revoked()], ['env 之 getter 拋錯', withThrowing('env')]]) {
                    assert.doesNotThrow(() => assertE2eBasePort('流程甲', o), name)
                }
            }
            finally {
                if (saved !== undefined) {
                    process.env.E2E_PORT_OFFSET = saved
                }
            }
        })

        it('[OP18] reserveE2ePorts(env、root、regDir 為 K3 例外鍵): opt 為 undefined、null 視為未給(取 process.env, 此處以上層保留之路徑驗, 不預約、不偵測); 為類別實例(其 env、root、regDir 不得被讀)、陣列、函數、已撤銷之 Proxy、字串、數字、Map 者拒(invalid opt: must be a readable object), 先於預約與環境變數之寫入: 不建立登錄目錄、不改 process.env、不留有效之預約', function() {
            let KEYS = ['E2E_PORT_HOLD', 'E2E_PORT_OFFSET', 'E2E_PORT_REG_DIR']
            let saved = KEYS.map((k) => process.env[k])
            let dirEnv = path.join(fdRoot, `viaEnv${++cnt}`)
            let dirOther = path.join(fdRoot, `other${cnt}`)
            let envAll = () => JSON.stringify(process.env)
            let origLog = console.log
            try {
                delete process.env.E2E_PORT_OFFSET
                process.env.E2E_PORT_REG_DIR = dirEnv
                process.env.E2E_PORT_HOLD = 'upper-hold'
                //給了而非一般物件: 拒, 環境變數(含 E2E_PORT_HOLD 與位移)、登錄目錄、有效預約皆不動
                //(先驗拒絕: 沿用上層保留之未給案會建出登錄目錄, 故排在其後)
                let before = envAll()
                let listBefore = fs.readdirSync(fdRoot).sort()
                let hostile = [
                    ['類別實例帶 env 與 regDir', classOpt({ env: {}, regDir: dirOther, root: dirOther })],
                    ['陣列帶 regDir', Object.assign([], { regDir: dirOther })],
                    ['函數帶 env', Object.assign(() => {}, { env: {} })],
                    ['已撤銷 Proxy', revoked()],
                    ['字串', 'x'],
                    ['數字', 5],
                    ['Map', new Map([['regDir', dirOther], ['env', {}]])],
                ]
                for (let [name, o] of hostile) {
                    let err = attempt(() => reserveE2ePorts([8080], o))
                    assert.ok(err && err.message === M_OPT, `${name}: ${err && err.message}`)
                    assert.strictEqual(getActiveE2ePortReservation(), null, `${name}: 不得留有效之預約`)
                }
                assert.strictEqual(envAll(), before, 'process.env 未被改寫')
                assert.ok(!fs.existsSync(dirOther) && !fs.existsSync(dirEnv), '不得建立任何登錄目錄')
                assert.deepStrictEqual(fs.readdirSync(fdRoot).sort(), listBefore, '登錄目錄之上層無新增項目')
                //基準埠本身無效仍先拋(先於 opt 之判定, 既有順序不變)
                assert.throws(() => reserveE2ePorts([0], 5), { message: M_BASEPORTS })
                assert.throws(() => reserveE2ePorts('x', 5), { message: 'reserveE2ePorts: invalid basePorts: must be an array' })
                //undefined、null 為未給: 沿用上層保留(inherited), 不預約、不偵測, 取得之把手可釋放
                console.log = () => {}
                for (let [name, o] of [['null', null], ['undefined', undefined]]) {
                    let h = reserveE2ePorts([8080], o)
                    handles.push(h)
                    assert.strictEqual(h.source, 'inherited', name)
                    assert.deepStrictEqual(h.ports, [8080], name)
                    h.release()
                    assert.strictEqual(getActiveE2ePortReservation(), null, `${name}: 釋放後無有效預約`)
                }
                console.log = origLog
                assert.ok(!fs.existsSync(dirOther), '未給案亦不得建立他處之登錄目錄')
            }
            finally {
                console.log = origLog
                KEYS.forEach((k, i) => {
                    if (saved[i] === undefined) {
                        delete process.env[k]
                    }
                    else {
                        process.env[k] = saved[i]
                    }
                })
            }
        })

    })

})
