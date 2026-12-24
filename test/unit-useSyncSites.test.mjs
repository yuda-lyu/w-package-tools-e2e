import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import cp from 'child_process'
import { pathToFileURL } from 'url'
import { syncBuiltinESMExports } from 'module'
import sleepSync from '../src/sleepSync.mjs'
import listenerPids from '../src/listenerPids.mjs'
import killOwnTree from '../src/killOwnTree.mjs'
import killPortListeners from '../src/killPortListeners.mjs'
import createDistGuard from '../src/createDistGuard.mjs'
import { listProcessTable } from '../src/reapShardProcesses.mjs'
import { isTableSpawn, procTableOk, procTableFail, procTableStdout } from './tools/procTableFake.mjs'
import { psOut } from './tools/portPidsFake.mjs'


//同步下殺、查詢、雜湊與睡眠改由 wsemi 同名函數之 useSync 模式執行(舊 execProcessKillPidSync、execProcessListSync、execProcessPortPidsSync、fsGetFileHashSync 即將自 wsemi 移除):
//  公開行為與回傳契約不變: 以下各案證明「確為同步模式」——漏寫 useSync: true 時 wsemi 同名函數回傳 Promise(真值), 各函數會得到 Promise 而非結果:
//    sleepSync 不阻塞; listenerPids 回 Promise 而非 PID 陣列; killOwnTree 與 killPortListeners 不經同步之 spawnSync、下殺落空;
//    行程表查詢得 Promise 而非陣列; createDistGuard 之 sha256 為 Promise(備份後回驗必不符)
//  全程以替身(暫換 cp.spawnSync、process.platform、process.kill)與夾具進行, 不起真實指令、不殺真實行程; 偽造之 PID 不進入真實下殺
//  夾具落 ./test/_tmp/useSyncSites, 測完刪除


let fdRoot = path.resolve('./test/_tmp/useSyncSites')
let fdSrc = path.resolve('./src')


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
let out = (text, status = 0) => ({ status, stdout: Buffer.from(text), stderr: Buffer.alloc(0), error: undefined })
//win32 之埠查詢(netstat 與 PowerShell 各一次, 同 wsemi 之輸出格式)皆指向 PID 4242 監聽 11108, 行程表內其起始時間固定; taskkill 回 killStatus
let winKill = (killStatus) => (prog, args) => {
    if (isTableSpawn(prog, args)) {
        return out(procTableStdout([{ pid: 4242, ppid: 1, startMs: 1793319707000 }], 'win32'))
    }
    if (/netstat/i.test(prog)) {
        return out('  TCP    0.0.0.0:11108          0.0.0.0:0              LISTENING       4242\r\n')
    }
    if (/powershell/i.test(prog)) {
        return out(psOut([[11108, '0.0.0.0', 0, 4242]]))
    }
    return out('', /taskkill/i.test(prog) ? killStatus : 1)
}
let FAKE_PID = 2147483646 //有效但不會是本機真實行程


describe('useSync 之同步模式(listenerPids、killOwnTree、killPortListeners、行程表查詢、createDistGuard、sleepSync)', function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })


    describe('sleepSync', function() {

        it('[US01] 阻塞至指定毫秒才返回(漏寫 useSync 時 delay 回 Promise, 立即返回)', function() {
            let t0 = Date.now()
            let r = sleepSync(120)
            let dt = Date.now() - t0
            assert.strictEqual(r, undefined, '回傳 undefined(不回 Promise)')
            assert.ok(dt >= 100 && dt < 3000, `應阻塞約 120 ms: ${dt}`)
        })

        it('[US02] ms 未給、NaN、負數、字串等無效值: 不無限等待, 於短時間內返回(改版前 Atomics.wait 之 NaN 逾時為無限等待; 於子行程執行, 以免卡住測試行程)', function() {
            let fp = pathToFileURL(path.join(fdSrc, 'sleepSync.mjs')).href
            let code = [
                `import sleepSync from ${JSON.stringify(fp)}`,
                'let ts = []',
                'for (let v of [undefined, NaN, -5, "x", null, Infinity]) {',
                '    let t0 = Date.now()',
                '    sleepSync(v)',
                '    ts.push(Date.now() - t0)',
                '}',
                'console.log(JSON.stringify(ts))',
            ].join('\n')
            let r = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000, windowsHide: true })
            assert.strictEqual(r.status, 0, `子行程應正常結束(逾時被殺為 null): status=${r.status} signal=${r.signal} stderr=${r.stderr}`)
            let ts = JSON.parse(r.stdout.trim().split('\n').pop())
            assert.strictEqual(ts.length, 6)
            for (let dt of ts) {
                assert.ok(dt >= 5 && dt < 3000, `無效 ms 應短暫睡眠後返回: ${JSON.stringify(ts)}`)
            }
        })
    })


    describe('listenerPids', function() {

        it('[US03] 回傳 PID 字串陣列(非 Promise), 且查詢經同步之 spawnSync 於返回前已完成', function() {
            let { calls, result } = withStubs('linux', (prog) => out(prog === 'lsof' ? '321\n' : ''), () => listenerPids(11007, { platform: 'linux' }))
            assert.ok(Array.isArray(result), `須為陣列: ${Object.prototype.toString.call(result)}`)
            assert.deepStrictEqual(result, ['321'])
            assert.ok(calls.some((c) => c.prog === 'lsof'), '須經 spawnSync 起 lsof')
        })

        it('[US04] 查詢失敗回 null(契約), 不拋錯; 無效 port 亦回 null(不起查詢)', function() {
            //lsof 離開碼 1 為「查無監聽者」(回 []); 離開碼 2 為查詢失敗(wsemi 同步模式拋錯, 本套件接住回 null)
            let r0 = withStubs('linux', () => out('', 1), () => listenerPids(11007, { platform: 'linux' }))
            assert.deepStrictEqual(r0.result, [], 'lsof 離開碼 1 = 無人監聽(回空陣列, 非 null)')
            let r1 = withStubs('linux', () => out('', 2), () => listenerPids(11007, { platform: 'linux' }))
            assert.strictEqual(r1.result, null)
            let r2 = withStubs('linux', () => out('321\n'), () => listenerPids('abc', { platform: 'linux' }))
            assert.strictEqual(r2.result, null)
            assert.deepStrictEqual(r2.calls, [], '無效 port 不得起任何查詢')
        })
    })


    describe('killOwnTree', function() {

        it('[US05] win32 預設下殺: 返回前已經同步之 spawnSync 起絕對路徑之 taskkill.exe /T /F 該 PID, 回 true(不依賴實際作業系統)', function() {
            let child = { pid: FAKE_PID, exitCode: null, signalCode: null, kill() {} }
            let { calls, result } = withStubs('win32', () => out(''), () => killOwnTree(child, { platform: 'win32' }))
            assert.strictEqual(result, true)
            let tk = calls.filter((c) => /taskkill/i.test(c.prog))
            assert.strictEqual(tk.length, 1, `應恰呼叫 taskkill 一次: ${JSON.stringify(calls.map((c) => c.prog))}`)
            assert.ok(path.isAbsolute(tk[0].prog), `絕對路徑: ${tk[0].prog}`)
            let args = tk[0].args.map((v) => String(v).toLowerCase())
            assert.ok(args.includes(String(FAKE_PID)) && args.includes('/t') && args.includes('/f'), tk[0].args.join(' '))
        })

        it('[US06] win32 預設下殺: taskkill 失敗(非零離開碼、spawnSync 拋錯)不拋錯, 仍回 true', function() {
            let child = { pid: FAKE_PID, exitCode: null, signalCode: null, kill() {} }
            let r1 = withStubs('win32', () => out('', 128), () => killOwnTree(child, { platform: 'win32' }))
            assert.strictEqual(r1.result, true)
            assert.strictEqual(r1.calls.filter((c) => /taskkill/i.test(c.prog)).length, 1)
            let r2 = withStubs('win32', () => {
                throw new Error('spawn failed')
            }, () => killOwnTree(child, { platform: 'win32' }))
            assert.strictEqual(r2.result, true)
        })
    })


    describe('killPortListeners', function() {

        it('[US07] 預設下殺(無 exec): 以同步之 spawnSync 起 taskkill 後, killed 含該 PID(成敗依明細 ok 判定; 漏寫 useSync 時得 Promise, killed 落空)', function() {
            let { calls, result } = withStubs('win32', winKill(0), () => killPortListeners(11108, { platform: 'win32', exclude: [] }))
            assert.ok(calls.some((c) => /taskkill/i.test(c.prog)), `應經 spawnSync 起 taskkill: ${JSON.stringify(calls.map((c) => c.prog))}`)
            assert.ok(Array.isArray(result.killed) && result.killed.includes('4242'), JSON.stringify(result))
        })

        it('[US08] 預設下殺(無 exec)而 taskkill 失敗: killed 不含該 PID(失敗不當成功), 不拋錯', function() {
            let { calls, result } = withStubs('win32', winKill(128), () => killPortListeners(11108, { platform: 'win32', exclude: [] }))
            assert.ok(calls.some((c) => /taskkill/i.test(c.prog)), '前提: 確實起過 taskkill')
            assert.deepStrictEqual(result.killed, [])
        })
    })


    describe('行程表查詢(reapShardProcesses 之 listProcessTable)', function() {

        let rows = [{ pid: 4242, ppid: 1, startMs: 1793319707000, image: 'a.exe' }, { pid: 4300, ppid: 4242, startMs: 1793319709000, image: 'b.exe' }]

        it('[US09] 注入 exec 時回傳行程表陣列(非 Promise)', function() {
            for (let platform of ['win32', 'linux']) {
                let t = listProcessTable({ exec: () => procTableOk(rows, platform), platform })
                assert.ok(Array.isArray(t), `${platform}: 須為陣列`)
                assert.deepStrictEqual(t.map((v) => [v.pid, v.ppid, v.startMs]), rows.map((v) => [v.pid, v.ppid, v.startMs]), platform)
            }
        })

        it('[US10] 預設(無 exec)經同步之 spawnSync 取行程表; 查詢失敗回 null(契約), 不拋錯', function() {
            let r1 = withStubs('linux', () => ({ status: 0, stdout: Buffer.from(procTableOk(rows, 'linux').stdout) }), () => listProcessTable({ platform: 'linux' }))
            assert.ok(Array.isArray(r1.result) && r1.result.length === 2, JSON.stringify(r1.result))
            //wsemi 於 POSIX 以 env 帶環境變數起 ps(prog 為 env, args 內含 ps)
            assert.ok(r1.calls.some((c) => [c.prog, ...(c.args || [])].some((v) => /(^|[\\/])ps$/.test(String(v)))), `須經 spawnSync 起 ps: ${JSON.stringify(r1.calls.map((c) => [c.prog, ...(c.args || [])]))}`)
            let r2 = withStubs('linux', () => ({ ...procTableFail(), stdout: Buffer.alloc(0) }), () => listProcessTable({ platform: 'linux' }))
            assert.strictEqual(r2.result, null)
        })
    })


    describe('createDistGuard', function() {

        it('[US11] 備份之 manifest 記逐檔 sha256(64 位十六進位小寫, 等於實際內容之雜湊); 狀態比對以同步雜湊判相同與變更', function() {
            let proj = path.join(fdRoot, 'proj')
            fs.mkdirSync(path.join(proj, 'dist'), { recursive: true })
            fs.writeFileSync(path.join(proj, 'dist', 'a.js'), 'hello')
            let g = createDistGuard({ projRoot: proj, distDir: 'dist', snapDir: 'snap', log: () => {} })
            g.start()
            let m = JSON.parse(fs.readFileSync(path.join(proj, 'snap', 'manifest.json'), 'utf8'))
            let want = crypto.createHash('sha256').update('hello').digest('hex')
            assert.strictEqual(m.files.length, 1)
            assert.strictEqual(m.files[0].sha256, want)
            assert.ok(/^[0-9a-f]{64}$/.test(m.files[0].sha256))
            assert.strictEqual(g.status().same, true)
            fs.writeFileSync(path.join(proj, 'dist', 'a.js'), 'HELLO')
            let s = g.status()
            assert.deepStrictEqual([s.same, s.changed], [false, ['a.js']])
            g.restore()
            assert.strictEqual(fs.readFileSync(path.join(proj, 'dist', 'a.js'), 'utf8'), 'hello', '原位元組還原')
        })
    })


    describe('原始碼', function() {

        it('[US12] src 內不再出現 wsemi 將移除之舊同步函數名稱與 Atomics.wait(含註解); 六處同步呼叫皆明給 useSync: true', function() {
            let files = fs.readdirSync(fdSrc).filter((f) => f.endsWith('.mjs'))
            assert.ok(files.length > 30, '盤點式有效(排除空集合)')
            let old = /execProcess(KillPid|List|PortPids)Sync|fsGetFileHashSync|Atomics\.wait/
            let hits = files.filter((f) => old.test(fs.readFileSync(path.join(fdSrc, f), 'utf8')))
            assert.deepStrictEqual(hits, [], '舊名稱殘留')
            //實際呼叫(非註解)之站點: 逐檔須有 useSync: true 之程式列
            let sites = { 'createDistGuard.mjs': 'fsGetFileHash', 'killOwnTree.mjs': 'execProcessKillPid', 'killPortListeners.mjs': 'execProcessKillPid', 'listenerPids.mjs': 'execProcessPortPids', 'reapShardProcesses.mjs': 'useSync: true', 'sleepSync.mjs': 'delay' }
            for (let [f, fn] of Object.entries(sites)) {
                let code = fs.readFileSync(path.join(fdSrc, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
                assert.ok(/useSync: true/.test(code), `${f}(${fn}): 程式列須含 useSync: true`)
            }
        })
    })
})
