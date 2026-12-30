import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert'
import EventEmitter from 'events'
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

    //spec 句(rulebook_shard.md S-X4): 收尾途中輸出函數拋錯者略過該則, 收尾照做, 不蓋過原錯誤
    describe('收尾途中輸出函數拋錯', function() {

        //符合 re 之輸出即拋錯; 記下所拋之錯誤與各則
        let badLog = (re) => {
            let o = { thrown: [], logs: [] }
            o.log = (s) => {
                o.logs.push(String(s))
                if (re.test(String(s))) {
                    let err = new Error(`log unavailable ${o.thrown.length}`)
                    o.thrown.push(err)
                    throw err
                }
            }
            return o
        }
        let isCleaned = (fx) => {
            assert.strict.equal(fs.existsSync(fx.fpLock), false, '鎖已釋放')
            assert.strict.equal(fs.existsSync(fx.workDir), false, '實例已移除, 工作目錄為空而刪除')
        }
        //一直不結束之測試: 進入後寫一個標記檔
        let hang = (fp) => `import fs from 'fs'
describe('a', function() {
    it('x', function() {
        this.timeout(0)
        fs.writeFileSync(${JSON.stringify(fp)}, String(process.pid))
        return new Promise((resolve) => setTimeout(resolve, 600000))
    })
})
`
        let mkHang = () => {
            let fx = mkProj()
            fx.fpMark = path.join(fx.fdCase, 'mark.txt')
            fs.writeFileSync(path.join(fx.root, 'test', 'e2e-a.test.mjs'), hang(fx.fpMark))
            return fx
        }
        let isAlive = (pid) => {
            try {
                process.kill(pid, 0)
                return true
            }
            catch (err) {
                return false
            }
        }
        //等到條件成立(上限 60 秒)
        let until = async (fn, what) => {
            let t0 = Date.now()
            while (!fn()) {
                if (Date.now() - t0 > 60000) {
                    throw new Error('等候逾時: ' + what)
                }
                await new Promise((resolve) => setTimeout(resolve, 50))
            }
        }

        it('[SW06] 正常跑完者: 收尾之輸出拋錯不影響結果, 實例與鎖照常移除', async function() {
            let fx = mkProj()
            let o = badLog(/行程清理|\[e2e-instance\] 已移除/)
            let r = await run(fx, { log: o.log }).pm
            assert.strict.deepEqual([r.exitCode, r.totals.passing, r.teardownErrors], [0, 1, []])
            assert.ok(o.logs.some((s) => /行程清理/.test(s)) && o.logs.some((s) => /\[e2e-instance\] 已移除/.test(s)), '前提: 收尾之輸出確有執行')
            let { current, total } = r.knownCount
            assert.ok(o.logs.includes(`[shard] 行程清理: known 現存 ${current} 筆(累計 ${total}), 下殺 ${r.kills.length} 筆, 未下殺 ${r.killSkipped.length} 筆`), o.logs.join('\n'))
            isCleaned(fx)
        })

        it('[SW07] 例外路徑: 以原錯誤拒絕(不以其後輸出之錯誤), 鎖與實例照常清除; 有下殺者 kills 照附, 寫 summary.json 失敗之警告拋錯亦然', async function() {
            //原錯誤即進度之輸出拋錯(建立實例), 其後每一則皆拋錯
            let fx = mkProj()
            let on = false
            let thrown = []
            let err = await run(fx, {
                log: (s) => {
                    on = on || /建立實例/.test(String(s))
                    if (on) {
                        thrown.push(new Error(`log unavailable ${thrown.length}`))
                        throw thrown[thrown.length - 1]
                    }
                }
            }).pm.then(() => null, (e) => e)
            assert.ok(err !== null && err === thrown[0], String(err))
            isCleaned(fx)
            //鎖檔殘留下殺後預檢失敗, summary.json 又寫不成
            let P = 900000710
            let s = net.createServer()
            await new Promise((resolve) => s.listen(PORT_BUSY, '127.0.0.1', resolve))
            try {
                let fx2 = mkProj()
                let { exec } = staleLockAndExec(fx2, P)
                dirSummary(fx2)
                let o = badLog(/行程清理|寫 summary\.json 失敗/)
                let err2 = await run(fx2, { ports: [PORT_BUSY], portTries: 1, exec, log: o.log }).pm.then(() => null, (e) => e)
                assert.ok(err2 && /預檢失敗/.test(err2.message), String(err2))
                assert.strict.deepEqual(err2.kills.map((v) => v.pid), [P])
                assert.strict.equal(o.thrown.length, 2, '前提: 兩則皆曾輸出')
                assert.strict.equal(fs.existsSync(fx2.fpLock), false, '鎖已釋放')
            }
            finally {
                await new Promise((resolve) => s.close(resolve))
            }
        })

        it('[SW08] 收到訊號(含重複)與每組逾時: 輸出拋錯時仍終止子行程並收尾', async function() {
            for (let how of ['signal', 'timeout']) {
                let fx = mkHang()
                let proc = new EventEmitter()
                let on = false
                let done = false
                let n = 0
                let logs = []
                let pm = run(fx, {
                    proc,
                    ...(how === 'timeout' ? { groupTimeoutMs: 15000 } : {}),
                    log: (s) => {
                        logs.push(String(s))
                        on = on || /逾時|收到 SIG/.test(String(s))
                        //收尾結束(彙整)後恢復
                        done = done || /各組結果/.test(String(s))
                        if (on && !done) {
                            n++
                            throw new Error('log unavailable')
                        }
                    }
                }).pm
                await until(() => fs.existsSync(fx.fpMark) && fs.readFileSync(fx.fpMark, 'utf8') !== '', '進入測試')
                let pid = Number(fs.readFileSync(fx.fpMark, 'utf8'))
                assert.ok(isAlive(pid), '前提: 子行程執行中')
                let r = null
                try {
                    if (how === 'signal') {
                        proc.emit('SIGTERM')
                        proc.emit('SIGTERM')
                    }
                    r = await Promise.race([pm, new Promise((resolve, reject) => setTimeout(() => reject(new Error('60 秒內未收尾')), 60000).unref())])
                }
                finally {
                    //沒有收尾者由本案結束所起之行程, 不留到測試之後
                    if (isAlive(pid)) {
                        process.kill(pid)
                        await pm.catch(() => {})
                    }
                }
                assert.strict.equal(r.exitCode, how === 'signal' ? 143 : 1, how)
                assert.ok(n >= 3, `${how}: 前提, 收尾之輸出確有拋錯`)
                assert.strict.equal(isAlive(pid), false, `${how}: 子行程已終止`)
                assert.ok(r.kills.some((v) => v.pid === pid && v.phase === 'stop'), how)
                //各則之內容與輸出函數正常時相同
                let text = logs.join('\n')
                for (let s of how === 'signal' ? ['[shard] 收到 SIGTERM: 終止子行程並收尾', '[shard] 再次收到 SIGTERM: 收尾中, 請稍候(中斷收尾會留下實例)'] : [`[shard] 第 ${r.groups[0].index} 組逾時(0.25 分), 終止`]) {
                    assert.ok(logs.includes(s), text)
                }
                assert.ok(logs.some((s) => s.startsWith(`[shard] 下殺 PID ${pid} `)), text)
                isCleaned(fx)
            }
        })

        it('[SW09] 收尾有錯者: 「收尾失敗」「工作目錄仍存在」之輸出拋錯時, 結果照常回傳而鎖已釋放, 各則內容完整', async function() {
            //測試改動 test/pics(多開只讀比對): 實例保留待查
            let fx = mkProj(`import fs from 'fs'
${ONE}after(function() {
    fs.writeFileSync('test/pics/evil.png', 'x')
})
`)
            fs.mkdirSync(path.join(fx.root, 'test', 'pics'), { recursive: true })
            let o = badLog(/收尾失敗|工作目錄仍存在/)
            let r = await run(fx, { log: o.log }).pm
            assert.strict.notEqual(r.exitCode, 0)
            assert.strict.equal(r.totals.passing, 1)
            assert.strict.equal(r.teardownErrors.length, 2, r.teardownErrors.join('\n'))
            assert.strict.deepEqual(o.logs.filter((s) => /收尾失敗|工作目錄仍存在/.test(s)), [
                ...r.teardownErrors.map((e) => `[shard] ✘ 收尾失敗: ${e}`),
                `[shard] ✘ 工作目錄仍存在(可能含 .env 等憑證副本): ${fx.workDir}; 查明後重跑本工具即依拆除程序清除, 切勿直接遞迴刪除或 robocopy 鏡像清除`,
            ])
            assert.strict.equal(o.thrown.length, 3)
            assert.strict.equal(fs.existsSync(fx.fpLock), false, '鎖已釋放')
        })

    })

    //spec 句(rulebook_shard.md S-F2): 逐實例搬回 testPending、拆連結、回驗、刪除
    it('[SW10] 移除實例: 其 testPending 搬回專案; 標準圖於收尾之核對以後才被改動者, 移除時以開跑當時之快照回驗而不刪除該實例', async function() {
        //搬回證據
        let a = mkProj(`import fs from 'fs'
${ONE}after(function() {
    fs.mkdirSync('testPending', { recursive: true })
    fs.writeFileSync('testPending/flow__capture.png', 'from-instance')
})
`)
        let ra = await run(a).pm
        assert.strict.deepEqual([ra.exitCode, ra.teardownErrors], [0, []])
        assert.strict.equal(fs.readFileSync(path.join(a.root, 'testPending', 'flow__capture.png'), 'utf8'), 'from-instance')
        assert.strict.equal(fs.existsSync(a.workDir), false)

        //收尾之核對(行程清理之後)通過, 至移除該實例時標準圖才被改動
        let b = mkProj()
        let fdPics = path.join(b.root, 'test', 'pics')
        fs.mkdirSync(fdPics, { recursive: true })
        fs.writeFileSync(path.join(fdPics, 'a.png'), 'old')
        let fdInst = path.join(b.workDir, 'inst0')
        let { existsSync } = fs
        let on = false
        let hit = 0
        fs.existsSync = (fp) => {
            if (on && hit === 0 && path.resolve(String(fp)) === fdInst) {
                hit++
                fs.writeFileSync(path.join(fdPics, 'a.png'), 'changed')
            }
            return existsSync(fp)
        }
        let rb = null
        try {
            rb = await run(b, {
                log: (s) => {
                    on = on || /行程清理/.test(String(s))
                },
            }).pm
        }
        finally {
            fs.existsSync = existsSync
        }
        assert.strict.equal(hit, 1, '前提: 於移除該實例時改動')
        assert.strict.notEqual(rb.exitCode, 0)
        assert.strict.equal(rb.teardownErrors.length, 1, rb.teardownErrors.join('\n'))
        assert.ok(/連結目標不完好/.test(rb.teardownErrors[0]), rb.teardownErrors[0])
        assert.strict.equal(fs.existsSync(fdInst), true, '實例保留')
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
