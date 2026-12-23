import assert from 'assert'
import path from 'path'
import cp, { spawn } from 'child_process'
import { syncBuiltinESMExports } from 'module'
import { EventEmitter } from 'events'
import killOwnTree from '../src/killOwnTree.mjs'
import pidExists from '../src/pidExists.mjs'
import pollUntil from '../src/pollUntil.mjs'
import isChildAlive from '../src/isChildAlive.mjs'


//killOwnTree 之預設下殺(未給 opt.exec)改由 wsemi execProcessKillPid(useSync: true) 執行之單元測試(2026-12 起):
//  win32: 絕對路徑之 taskkill.exe(經 cp.spawnSync, 隱藏視窗, 不經 shell, 逾時 10 秒), 結果一律忽略, 仍回 true;
//  給了 opt.exec(測試替身)者維持以該函數同步執行單一指令 `taskkill /F /T /PID <pid>`, 偽造之 PID 不進入真實下殺;
//  POSIX 分支(killGroup、child.kill)不變。
//  替身以暫換 cp.spawnSync / cp.execSync 觀察(syncBuiltinESMExports 同步具名匯出), 偽造 PID 不進入真實之下殺; 結束必還原
//  [真實]案只殺本測試自建之子行程樹


let FAKE_PID = 2147483646 //有效但不會是本機真實行程(測試以替身攔截, 不會真的下殺)
let WIN = process.platform === 'win32'

let fakeChild = (o = {}) => {
    let c = Object.assign(new EventEmitter(), { pid: FAKE_PID, exitCode: null, signalCode: null, killed: [], ...o })
    if (!Object.prototype.hasOwnProperty.call(o, 'kill')) {
        c.kill = (sig) => {
            c.killed.push(sig)
        }
    }
    return c
}


//暫換 cp.spawnSync 與 cp.execSync 為記錄用替身(不呼叫原函數), 回傳 { calls, restore }
//  spawnSync 之回傳依 mode 變化(ok、status1、error、throw), 皆不涉及真實行程
function installFakes(mode = 'ok') {
    let calls = []
    let origSpawnSync = cp.spawnSync
    let origExecSync = cp.execSync
    cp.spawnSync = (prog, args, o) => {
        calls.push({ api: 'spawnSync', prog: String(prog), args: [...(args || [])], o: { ...o } })
        if (mode === 'throw') {
            throw new Error('fake spawnSync throws')
        }
        if (mode === 'status1') {
            return { status: 1, stdout: null, stderr: Buffer.from('ERROR'), error: undefined }
        }
        if (mode === 'error') {
            return { status: null, error: Object.assign(new Error('spawn failed'), { code: 'ENOENT' }) }
        }
        return { status: 0, stdout: null, stderr: Buffer.alloc(0) }
    }
    cp.execSync = (cmd, o) => {
        calls.push({ api: 'execSync', cmd, o })
        return Buffer.alloc(0)
    }
    syncBuiltinESMExports()
    return {
        calls,
        restore() {
            cp.spawnSync = origSpawnSync
            cp.execSync = origExecSync
            syncBuiltinESMExports()
        },
    }
}

//於替身下執行 fn, 結束必還原
function withFakes(mode, fn) {
    let f = installFakes(mode)
    try {
        let ret = fn()
        return { ret, calls: f.calls }
    }
    finally {
        f.restore()
    }
}


describe('killOwnTree 預設下殺(wsemi execProcessKillPid(useSync: true))', function() {

    it('[KO01] win32 預設(未給 exec): 以 spawnSync 起絕對路徑之 taskkill.exe 樹殺該 PID(/T /F), 隱藏視窗、不經 shell、逾時 10000, 且不經 execSync; 回 true', function() {
        if (!WIN) {
            return this.skip() //execProcessKillPid(useSync: true) 依實際 process.platform: 非 Windows 不呼叫 taskkill
        }
        let { ret, calls } = withFakes('ok', () => killOwnTree(fakeChild(), { platform: 'win32' }))
        assert.strict.deepStrictEqual(ret, true)
        assert.strict.deepStrictEqual(calls.map((c) => c.api), ['spawnSync'], '只經 spawnSync 一次, 不得再經 execSync(舊為 execSync 之字串指令)')
        let c = calls[0]
        assert.strict.ok(path.isAbsolute(c.prog) && /[\\/]taskkill\.exe$/i.test(c.prog), `須為絕對路徑之 taskkill.exe: ${c.prog}`)
        let args = c.args.map((v) => String(v).toLowerCase())
        assert.strict.ok(args.includes(String(FAKE_PID)) && args.includes('/t') && args.includes('/f'), `須含 PID、/T、/F: ${c.args.join(' ')}`)
        assert.strict.deepStrictEqual([c.o.windowsHide, !!c.o.shell, c.o.timeout], [true, false, 10000])
    })

    it('[KO02] win32 預設: taskkill 回非零狀態、回 error、或 spawnSync 拋錯, 皆不拋錯且仍回 true(是否真的結束由呼叫端回驗)', function() {
        if (!WIN) {
            return this.skip()
        }
        for (let mode of ['status1', 'error', 'throw']) {
            let { ret, calls } = withFakes(mode, () => killOwnTree(fakeChild(), { platform: 'win32' }))
            assert.strict.deepStrictEqual(ret, true, mode)
            assert.strict.deepStrictEqual(calls.map((c) => c.api), ['spawnSync'], mode)
        }
    })

    it('[KO03] 已結束(exitCode、signalCode)、無 PID、PID 為 0、child 為 null/undefined: 回 false, 不下殺(其 PID 可能已被系統回收給無關行程)', function() {
        let cases = [fakeChild({ exitCode: 0 }), fakeChild({ signalCode: 'SIGKILL' }), fakeChild({ pid: undefined }), fakeChild({ pid: 0 }), null, undefined]
        let { ret, calls } = withFakes('ok', () => cases.map((c) => killOwnTree(c, { platform: 'win32' })))
        assert.strict.deepStrictEqual(ret, cases.map(() => false))
        assert.strict.deepStrictEqual(calls, [], '不得呼叫 spawnSync 或 execSync')
    })

    it('[KO04] 給了 opt.exec(測試替身): 維持以該函數同步執行單一指令 taskkill /F /T /PID <pid>(含 stdio、逾時、隱藏視窗選項), 不經 spawnSync, 偽造之 PID 不進入真實下殺', function() {
        let got = []
        let exec = (cmd, o) => {
            got.push({ cmd, o })
        }
        let { ret, calls } = withFakes('ok', () => killOwnTree(fakeChild(), { platform: 'win32', exec }))
        assert.strict.deepStrictEqual(ret, true)
        assert.strict.deepStrictEqual(got, [{ cmd: `taskkill /F /T /PID ${FAKE_PID}`, o: { stdio: 'ignore', timeout: 10000, windowsHide: true } }])
        assert.strict.deepStrictEqual(calls, [], '給了 exec 時不得另行經 spawnSync / execSync')
    })

    it('[KO05] 給了 opt.exec 而其拋錯: 不拋錯、仍回 true(由呼叫端回驗)', function() {
        let n = 0
        let exec = () => {
            n++
            throw new Error('128')
        }
        let { ret, calls } = withFakes('ok', () => killOwnTree(fakeChild(), { platform: 'win32', exec }))
        assert.strict.deepStrictEqual([ret, n, calls], [true, 1, []])
    })

    it('[KO06] opt.exec 非函數(null、字串、數字、物件、陣列、布林)視為未給, 走預設下殺(舊為呼叫非函數而拋 TypeError 被吞掉, 沒有下殺)', function() {
        if (!WIN) {
            return this.skip()
        }
        for (let bad of [null, undefined, 'taskkill', 5, {}, [], true]) {
            let { ret, calls } = withFakes('ok', () => killOwnTree(fakeChild(), { platform: 'win32', exec: bad }))
            assert.strict.deepStrictEqual(ret, true, String(bad))
            assert.strict.deepStrictEqual(calls.map((c) => c.api), ['spawnSync'], `exec=${JSON.stringify(bad)}: 須走預設下殺`)
        }
    })

    it('[KO07] platform 非 win32(如 linux、darwin): 即使給了 opt.exec 亦只走行程群組: killGroup 成功不退回 child.kill; killGroup 拋錯退回 child.kill(SIGKILL); 皆不經 exec 與 spawnSync', function() {
        let execCalls = 0
        let exec = () => {
            execCalls++
        }
        for (let platform of ['linux', 'darwin']) {
            let groups = []
            let ok = fakeChild({ pid: 55 })
            let r1 = withFakes('ok', () => killOwnTree(ok, { platform, exec, killGroup: (pid) => groups.push(pid) }))
            assert.strict.deepStrictEqual([r1.ret, groups, ok.killed, r1.calls], [true, [55], [], []], platform)
            let fb = fakeChild({ pid: 66 })
            let r2 = withFakes('ok', () => killOwnTree(fb, {
                platform,
                exec,
                killGroup: () => {
                    throw new Error('ESRCH')
                },
            }))
            assert.strict.deepStrictEqual([r2.ret, fb.killed, r2.calls], [true, ['SIGKILL'], []], platform)
        }
        assert.strict.deepStrictEqual(execCalls, 0)
    })

    it('[KO08] POSIX 分支: killGroup 與 child.kill 皆拋錯仍不拋錯、回 true', function() {
        let c = fakeChild({
            pid: 77,
            kill() {
                throw new Error('EPERM')
            },
        })
        let { ret } = withFakes('ok', () => killOwnTree(c, {
            platform: 'linux',
            killGroup: () => {
                throw new Error('ESRCH')
            },
        }))
        assert.strict.deepStrictEqual(ret, true)
    })

    it('[KO09] [真實] Windows: 預設下殺自建之子行程與其孫行程(整棵行程樹)皆結束', async function() {
        if (!WIN) {
            return this.skip()
        }
        this.timeout(60000)
        //子行程起一個孫行程後兩者皆常駐; 孫行程之 PID 由子行程之 stdout 回報(事件同步, 不等固定時間)
        let code = `const { spawn } = require('child_process'); const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }); console.log('G ' + g.pid); setInterval(() => {}, 1000)`
        let child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        let exited = new Promise((resolve) => child.once('exit', resolve))
        let gpid = null
        try {
            let line = await new Promise((resolve, reject) => {
                child.stdout.once('data', (b) => resolve(String(b).trim()))
                child.once('error', reject)
                child.once('exit', () => resolve('EXIT'))
            })
            assert.strict.ok(/^G \d+$/.test(line), `子行程未回報孫行程 PID: ${line}`)
            gpid = Number(line.slice(2))
            assert.strict.deepStrictEqual([isChildAlive(child), pidExists(gpid)], [true, true], '下殺前子行程與孫行程皆存活(否則本案沒有鑑別力)')
            assert.strict.deepStrictEqual(killOwnTree(child), true)
            await exited
            assert.strict.deepStrictEqual(isChildAlive(child), false)
            await pollUntil('孫行程結束', () => !pidExists(gpid), { timeout: 15000, interval: 100 })
            assert.strict.deepStrictEqual(pidExists(gpid), false)
        }
        finally {
            //保險: 只收尾本測試自建之行程
            for (let p of [child.pid, gpid]) {
                if (p && pidExists(p)) {
                    try {
                        process.kill(p, 'SIGKILL')
                    }
                    catch (e) {}
                }
            }
        }
    })

})
