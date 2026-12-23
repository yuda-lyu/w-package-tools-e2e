import assert from 'assert'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import { EventEmitter } from 'events'
import execProcessKillPid from 'wsemi/src/execProcessKillPid.mjs'
import killOwnTree from '../src/killOwnTree.mjs'


//killOwnTree 之預設值細節(補強 unit-killOwnTree 之變異驗證存活項):
//  POSIX 分支之預設 killGroup 為 process.kill(-pid, 'SIGKILL')(整個行程群組); 其成功時不退回 child.kill, 拋錯時退回 child.kill('SIGKILL');
//  Windows 預設下殺交給 wsemi execProcessKillPid(useSync: true)並明給 timeout 10000, 此值同 wsemi 之預設逾時(本套件顯式傳入與其預設相同, 以 [KD03] 釘住此等價, wsemi 改預設時提醒重評);
//  全程以替身進行, 偽造之 PID 不進入真實之下殺; 暫換之 process.kill 與 child_process 方法於結束必還原


let FAKE_PID = 2147483646
let WIN = process.platform === 'win32'

let fakeChild = (o = {}) => {
    let c = Object.assign(new EventEmitter(), { pid: FAKE_PID, exitCode: null, signalCode: null, killed: [], ...o })
    c.kill = (sig) => {
        c.killed.push(sig)
    }
    return c
}


describe('killOwnTree 預設值細節(補強)', function() {

    it('[KD01] POSIX 分支(platform 非 win32)之預設 killGroup: 以 process.kill(-pid, \'SIGKILL\') 殺整個行程群組; 成功即不退回 child.kill', function() {
        let orig = process.kill
        let calls = []
        process.kill = (...a) => {
            calls.push(a)
            return true
        }
        let c = fakeChild({ pid: 4321 })
        try {
            let ret = killOwnTree(c, { platform: 'linux' })
            assert.strict.deepStrictEqual(ret, true)
        }
        finally {
            process.kill = orig
        }
        assert.strict.deepStrictEqual(calls, [[-4321, 'SIGKILL']], '須以負 PID 與 SIGKILL 呼叫 process.kill 一次')
        assert.strict.deepStrictEqual(c.killed, [], '行程群組下殺成功不退回 child.kill')
    })

    it('[KD02] POSIX 分支之預設 killGroup 拋錯: 退回 child.kill(\'SIGKILL\')(只殺該子行程), 不拋錯', function() {
        let orig = process.kill
        let calls = []
        process.kill = (...a) => {
            calls.push(a)
            throw Object.assign(new Error('fake ESRCH'), { code: 'ESRCH' })
        }
        let c = fakeChild({ pid: 8765 })
        let ret
        try {
            ret = killOwnTree(c, { platform: 'darwin' })
        }
        finally {
            process.kill = orig
        }
        assert.strict.deepStrictEqual([ret, calls, c.killed], [true, [[-8765, 'SIGKILL']], ['SIGKILL']])
    })

    it('[KD03] 等價之釘住: wsemi execProcessKillPid(useSync: true)未給 timeout 時其逾時預設為 10000(同本套件顯式傳入之值); 本案僅於 Windows 驗證', function() {
        if (!WIN) {
            return this.skip()
        }
        let seen = []
        let origSpawnSync = cp.spawnSync
        cp.spawnSync = (prog, args, o) => {
            seen.push({ prog: String(prog), timeout: o && o.timeout })
            return { status: 0, stdout: null, stderr: Buffer.alloc(0) }
        }
        syncBuiltinESMExports()
        try {
            execProcessKillPid(FAKE_PID, { useSync: true }) //不給 timeout
            execProcessKillPid(FAKE_PID, { useSync: true, timeout: 10000 }) //本套件之寫法
            killOwnTree(fakeChild(), { platform: 'win32' })
        }
        finally {
            cp.spawnSync = origSpawnSync
            syncBuiltinESMExports()
        }
        assert.strict.deepStrictEqual(seen.map((s) => s.timeout), [10000, 10000, 10000], '三種呼叫之逾時皆為 10000')
        assert.strict.ok(seen.every((s) => /taskkill\.exe$/i.test(s.prog)), '皆為 taskkill.exe')
    })

})
