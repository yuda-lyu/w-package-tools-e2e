import assert from 'assert'
import { spawn } from 'child_process'
import { listProcessTable } from '../src/reapShardProcesses.mjs'
import { execNoSample, isGone, isSameProcess } from './tools/procAlive.mjs'


//分組多開測試輔助 test/tools/procAlive.mjs 之判定(真實子行程與真實行程表): 紀錄之行程是否仍在以 PID＋起始時間判, 不只看 PID 是否存在。
//「PID 被他行程取得」以同一個活著之子行程、取早於其起始之紀錄時間重現(表內同 PID 者起始晚於紀錄時間)。sgud/rule/rulebook_shard.md S-TH1
describe('procAlive(分組多開測試輔助)', function() {

    this.timeout(30000)

    let child = null
    let atOld = 0 //早於子行程起始之紀錄時間
    let atNow = 0 //子行程起始後之紀錄時間
    let deadPid = 0

    let holder = () => new Promise((resolve) => {
        let c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
        c.once('spawn', () => resolve(c))
    })
    let stop = (c) => new Promise((resolve) => {
        c.once('exit', resolve)
        c.kill()
    })

    before(async function() {
        atOld = Date.now() - 5000
        child = await holder()
        await new Promise((resolve) => setTimeout(resolve, 100)) //Date.now() 可較系統時間(行程表之起始時間)慢數毫秒, spawn 當下即取會早於起始; 真實紀錄由行程自己於起始後才寫
        atNow = Date.now()
        let d = await holder()
        deadPid = d.pid
        await stop(d)
    })

    after(async function() {
        if (child && child.exitCode === null && child.signalCode === null) {
            await stop(child)
        }
    })

    //經注入之 exec 取行程表(同 runShardedE2e 之取表路徑)
    let viaExec = (records, opt) => listProcessTable({ exec: execNoSample(records, opt) })

    it('[S-TH1] execNoSample: 紀錄之行程仍在(起始不晚於紀錄時間)回失敗; 同 PID 而起始晚於紀錄時間(PID 被他行程取得)給真實表', function() {
        assert.strict.equal(viaExec(() => [{ mochaPid: child.pid, at: atNow }]), null, '仍在: 查表失敗')
        let t = viaExec(() => [{ mochaPid: child.pid, at: atOld }])
        assert.strict.ok(Array.isArray(t) && t.some((p) => p.pid === child.pid), 'PID 為他行程所有: 回真實表')
    })

    it('[S-TH2] execNoSample: 無紀錄回失敗; PID 已不存在給真實表; PID 存在而查表失敗回失敗', function() {
        assert.strict.equal(viaExec(() => []), null)
        let t = viaExec(() => [{ mochaPid: deadPid, at: atNow }])
        assert.strict.ok(Array.isArray(t) && t.some((p) => p.pid === process.pid))
        let bads = [{ status: 1, stdout: '' }, { status: 0, stdout: '' }, { status: null, error: new Error('x'), stdout: '' }]
        assert.strict.deepStrictEqual(bads.map((bad) => viaExec(() => [{ mochaPid: child.pid, at: atOld }], { run: () => bad })), [null, null, null])
    })

    it('[S-TH3] execNoSample: 行程表以外之指令原樣執行(紀錄之行程仍在亦同)', function() {
        let seen = []
        let run = (prog, args, o) => {
            seen.push([prog, o.src])
            return { status: 0, stdout: 'raw' }
        }
        let exec = execNoSample(() => [{ mochaPid: child.pid, at: atNow }], { run })
        assert.strict.deepStrictEqual(exec('netstat', ['-ano'], { src: 'netstat' }), { status: 0, stdout: 'raw' })
        assert.strict.deepStrictEqual(seen, [['netstat', 'netstat']])
    })

    it('[S-TH4] isGone: 紀錄之行程仍在回 false; PID 為他行程所有或已不存在回 true; PID 存在而查不到行程表回 false', function() {
        let noTable = { exec: () => ({ status: 1, stdout: '' }) }
        assert.strict.deepStrictEqual([
            isGone(child.pid, atNow),
            isGone(child.pid, atOld),
            isGone(deadPid, atNow),
            isGone(child.pid, atOld, noTable),
            isGone(deadPid, atNow, noTable),
        ], [false, true, true, false, true])
    })

    it('[S-TH5] isSameProcess: 起始等於紀錄時間算同一行程; 缺 pid 或 at 即拋錯(舊格式紀錄不得靜默判定)', function() {
        let table = [{ pid: 7, startMs: 1000 }]
        assert.strict.deepStrictEqual([isSameProcess(table, 7, 1000), isSameProcess(table, 7, 999), isSameProcess(table, 8, 1000)], [true, false, false])
        assert.throws(() => isSameProcess(table, 7, undefined), /須含 pid 與寫紀錄之時間/)
        assert.throws(() => isSameProcess(table, undefined, 1000), /須含 pid 與寫紀錄之時間/)
    })

})
