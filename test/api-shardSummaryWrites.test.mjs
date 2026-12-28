import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert'
import { createRequire } from 'module'
import { spawnSync } from 'child_process'
import listDirLinks from '../src/listDirLinks.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'
import { isTableCall, procTableStdout } from './tools/procTableFake.mjs'


//runShardedE2e 之 summary.json 與設定檔寫回(變異驗證之存活者補案; 規格見 sgud/rule/rulebook_shard.md):
//  summary.json 以原子取代寫入(2 個空白縮排); 寫入失敗只警告不影響結果(警告含系統錯誤碼者帶括號, 無碼者不帶); 例外路徑(有下殺)同;
//  updateDurations 僅在為 true 且有實測值時以 4 個空白縮排寫回設定檔
//真 spawn mocha(單案之小專案, 無服務); 下殺一律攔下不轉送(夾具列之 PID 為 9 位數, 不是真實行程); 固定埠 19510(只有占埠案使用)
//暫存資料夾落 ./test/_tmp/shardSummaryWrites, 測完拆除連結後刪除


let require = createRequire(import.meta.url)
let realMocha = path.dirname(require.resolve('mocha/package.json'))
let fdRoot = path.resolve('test/_tmp/shardSummaryWrites')
let PORT_BUSY = 19510
let cnt = 0
let isWin = process.platform === 'win32'
let CMD_TABLE = 'Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { \'{0} {1} {2} {3}\' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToUniversalTime().ToString(\'o\'), $_.Name } }'
let ONE = 'describe(\'a\', function() { it(\'x\', function() {}) })\n'
let ZERO = 'describe(\'a\', function() {})\n'
let W = '[shard] 警告: 寫 summary.json 失敗'


//小專案: 一個 e2e 檔, node_modules/mocha 為連結(測完先拆除)
function mkProj(body = ONE) {
    let root = path.join(fdRoot, `c${++cnt}`, 'proj')
    fs.mkdirSync(path.join(root, 'test'), { recursive: true })
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fix"}')
    fs.symlinkSync(realMocha, path.join(root, 'node_modules', 'mocha'), 'junction')
    fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), body)
    let fdCase = path.dirname(root)
    return { root, fdCase, outDir: path.join(fdCase, 'out'), fpConfig: path.join(root, 'test', 'tools', 'e2eShard.json'), workDir: path.join(root, 'tmp', 'e2e-shards'), fpLock: path.join(root, 'tmp', 'e2e-shards', 'shard.lock') }
}

function run(fx, over = {}) {
    let logs = []
    let pm = runShardedE2e({ root: fx.root, ports: [], availMemGb: 64, instances: 1, outDir: fx.outDir, progressMs: 3600000, log: (s) => logs.push(String(s)), ...over })
    return { pm, logs }
}

function warnsOf(logs) {
    return logs.filter((l) => /警告/.test(l))
}

function safeRemove(fd) {
    if (!fs.existsSync(fd)) {
        return
    }
    for (let l of listDirLinks(fd)) {
        fs.unlinkSync(l.path)
    }
    assert.strict.deepEqual(listDirLinks(fd), [])
    fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}

//summary.json 之位置預先放一個唯讀檔(Windows 上改名取代唯讀檔得 EPERM 系統錯誤碼, 重試用盡後失敗); 回傳還原函數
function lockSummary(fx) {
    fs.mkdirSync(fx.outDir, { recursive: true })
    let fp = path.join(fx.outDir, 'summary.json')
    fs.writeFileSync(fp, 'old')
    fs.chmodSync(fp, 0o444)
    return () => fs.chmodSync(fp, 0o666)
}

//summary.json 之位置預先放一個資料夾(寫入失敗, 錯誤碼 EISDIR; wsemi 1.9.127 以前無碼)
function dirSummary(fx) {
    fs.mkdirSync(path.join(fx.outDir, 'summary.json'), { recursive: true })
}

//疊加執行函數(同 api-shardKillIdentity): 行程表為真實表加夾具列, 下殺只記錄
function realRows() {
    let r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', CMD_TABLE], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 })
    return String(r.stdout || '').split(/\r?\n/).map((l) => {
        let m = /^(\d+) (\d+) (\S+) ?(.*)$/.exec(l.trim())
        return m ? { pid: Number(m[1]), ppid: Number(m[2]), startMs: Date.parse(m[3]), image: m[4] } : null
    }).filter(Boolean)
}
function overlayExec(extra) {
    let rec = { kills: [] }
    let exec = (prog, args, opt) => {
        if (isTableCall(prog, args, opt)) {
            let rows = realRows()
            return { status: 0, stdout: procTableStdout([...rows, ...extra(rows)]) }
        }
        if (opt.src === 'kill') {
            rec.kills.push(...opt.targets)
            return { status: 0, stdout: opt.targets.map((t) => `${t.pid} killed`).join('\r\n') }
        }
        return spawnSync(prog, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: opt.timeout, maxBuffer: opt.maxBuffer, windowsHide: true })
    }
    return { exec, rec }
}
function deadPid() {
    return spawnSync(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true }).pid
}
//鎖檔殘留(持有者已死)且記有已知行程 P, 其後預檢因埠被占用而失敗: 例外路徑有下殺
function staleLockAndExec(fx, P) {
    let tOld = Date.now() - 3600000
    fs.mkdirSync(fx.workDir, { recursive: true })
    fs.writeFileSync(fx.fpLock, JSON.stringify({ pid: deadPid(), procCreateMs: tOld - 1000, startMs: tOld, root: fx.root, runId: 'old-run', known: [{ pid: P, startMs: tOld + 10 }] }))
    return overlayExec(() => [{ pid: P, ppid: P - 1, startMs: tOld + 10, image: 'stale.exe' }])
}


describe('api-shardSummaryWrites', function() {

    this.timeout(120000)

    after(function() {
        safeRemove(fdRoot)
    })

    it('[SW01] 實跑一組: summary.json 以 2 個空白縮排寫入, 內容即回傳值之彙整(planned false、exitCode 0、通過 1)', async function() {
        let fx = mkProj()
        let { pm, logs } = run(fx)
        let r = await pm
        assert.strict.equal(r.exitCode, 0)
        let text = fs.readFileSync(path.join(fx.outDir, 'summary.json'), 'utf8')
        assert.ok(text.startsWith('{\n  "planned": false,\n  "exitCode": 0,\n  "signal": null,\n  "plan": {\n    "instancesRequested": 1,'), JSON.stringify(text.slice(0, 120)))
        assert.strict.equal(text, JSON.stringify(JSON.parse(text), null, 2), '縮排為 2 個空白且無結尾換行')
        let sum = JSON.parse(text)
        assert.strict.equal(sum.totals.passing, 1)
        assert.strict.equal(sum.outDir, fx.outDir)
        assert.deepStrictEqual(warnsOf(logs), [])
        assert.ok(logs.includes(`[shard] log 與統計: ${fx.outDir}`), logs.join('\n'))
    })

    it('[SW02] 彙整之寫入失敗(系統錯誤碼): 只警告「[shard] 警告: 寫 summary.json 失敗(EPERM)」, 不影響結果(exitCode 0), 既有檔不變(原子取代)', async function() {
        if (!isWin) {
            this.skip()
        }
        let fx = mkProj()
        let restore = lockSummary(fx)
        try {
            let { pm, logs } = run(fx)
            let r = await pm
            assert.strict.equal(r.exitCode, 0)
            assert.deepStrictEqual(warnsOf(logs), [`${W}(EPERM)`])
            assert.strict.equal(fs.readFileSync(path.join(fx.outDir, 'summary.json'), 'utf8'), 'old')
        }
        finally {
            restore()
        }
    })

    it('[SW03] 彙整之寫入失敗(目標為資料夾): 警告帶(EISDIR), 不影響結果', async function() {
        let fx = mkProj()
        dirSummary(fx)
        let { pm, logs } = run(fx)
        let r = await pm
        assert.strict.equal(r.exitCode, 0)
        assert.deepStrictEqual(warnsOf(logs), [`${W}(EISDIR)`])
        assert.ok(fs.statSync(path.join(fx.outDir, 'summary.json')).isDirectory())
    })

    it('[SW04] 例外路徑(鎖檔殘留下殺後預檢失敗)之寫入: 成功時 summary.json 以 2 個空白縮排記下殺紀錄; 失敗時只警告(有碼帶括號、無碼不帶), 例外仍為原預檢失敗且帶 kills', async function() {
        let P = 900000700
        let s = net.createServer()
        await new Promise((resolve) => s.listen(PORT_BUSY, '127.0.0.1', resolve))
        try {
            let go = async (prep) => {
                let fx = mkProj()
                let { exec, rec } = staleLockAndExec(fx, P)
                let restore = prep ? prep(fx) : null
                let logs = []
                try {
                    let err = await runShardedE2e({ root: fx.root, ports: [PORT_BUSY], portTries: 1, availMemGb: 64, instances: 1, exec, outDir: fx.outDir, log: (x) => logs.push(String(x)) }).then(() => null, (e) => e)
                    assert.ok(err && /預檢失敗/.test(err.message), err && err.message)
                    assert.deepStrictEqual(err.kills.map((v) => [v.pid, v.basis]), [[P, 'identity']])
                    assert.deepStrictEqual(rec.kills.map((v) => v.pid), [P])
                    return { fx, logs }
                }
                finally {
                    if (restore) {
                        restore()
                    }
                }
            }
            //成功
            let a = await go(null)
            let text = fs.readFileSync(path.join(a.fx.outDir, 'summary.json'), 'utf8')
            assert.ok(text.startsWith('{\n  "planned": false,\n  "fatal": '), JSON.stringify(text.slice(0, 80)))
            assert.strict.equal(text, JSON.stringify(JSON.parse(text), null, 2))
            assert.deepStrictEqual(warnsOf(a.logs), [])
            //失敗(有碼: 目標為資料夾)
            let b = await go((fx) => {
                dirSummary(fx)
            })
            assert.deepStrictEqual(warnsOf(b.logs), [`${W}(EISDIR)`])
            if (isWin) {
                //失敗(有碼: 唯讀檔)
                let c = await go(lockSummary)
                assert.deepStrictEqual(warnsOf(c.logs), [`${W}(EPERM)`])
            }
            //失敗(無碼: 就位之改名拋出不帶 code 之錯誤): 不帶括號, 不印出 undefined
            let d = await go(() => {
                let rename = fs.renameSync
                fs.renameSync = (from, to) => {
                    if (path.basename(String(to)) === 'summary.json') {
                        throw new Error('no code')
                    }
                    return rename(from, to)
                }
                return () => {
                    fs.renameSync = rename
                }
            })
            assert.deepStrictEqual(warnsOf(d.logs), [W])
        }
        finally {
            await new Promise((resolve) => s.close(resolve))
        }
    })

    it('[SW05] updateDurations: true 且有實測值時以 4 個空白縮排(結尾換行)寫回設定檔並記錄; 未給、false、無實測值(空跑)皆不建立設定檔', async function() {
        //寫回
        let fx = mkProj()
        let { pm, logs } = run(fx, { updateDurations: true })
        let r = await pm
        assert.strict.equal(r.exitCode, 0)
        let text = fs.readFileSync(fx.fpConfig, 'utf8')
        assert.strict.equal(text, '{\n    "durations": {\n        "e2e-a.test.mjs": 0\n    }\n}\n')
        assert.ok(logs.includes(`[shard] 已寫回 durations: ${fx.fpConfig}`), logs.join('\n'))
        //未給、false: 即使有實測值亦不寫
        for (let over of [{}, { updateDurations: false }, { updateDurations: 'true' }, { updateDurations: 1 }]) {
            let fx2 = mkProj()
            let r2 = await run(fx2, over).pm
            assert.strict.equal(r2.exitCode, 0)
            assert.deepStrictEqual(r2.durations, { 'e2e-a.test.mjs': 0 }, '有實測值')
            assert.strict.equal(fs.existsSync(fx2.fpConfig), false, JSON.stringify(over))
        }
        //為 true 而無實測值(0 案例之空跑): 不寫
        let fx3 = mkProj(ZERO)
        let r3 = await run(fx3, { updateDurations: true }).pm
        assert.strict.equal(r3.exitCode, 1, '空跑為未完成')
        assert.deepStrictEqual(r3.durations, {})
        assert.strict.equal(fs.existsSync(fx3.fpConfig), false)
    })

})
