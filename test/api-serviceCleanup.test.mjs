import http from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import { spawn } from 'child_process'
import assert from 'assert/strict'
import createServiceManager from '../src/createServiceManager.mjs'
import killOwnTree from '../src/killOwnTree.mjs'
import { isGone } from './tools/procAlive.mjs'


//createServiceManager 之收尾以真實之 node 子行程驗「收尾後無殘留」(帳本 sgud/rule/rulebook_ready.md R-SM-1～R-SM-3; 各等待點之替身案見 unit-serviceCleanup)
//  服務為 test/tools/portFixtureSrv.mjs(back 為 HTTP, tcp 接受連線而不回應 HTTP), 只聽 127.0.0.1; 埠由 listen(0) 取得


let fpSrv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'portFixtureSrv.mjs')
let WAIT_MS = 30000


//取得一個目前可用之埠
let freePort = () => new Promise((resolve, reject) => {
    let srv = http.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
        let port = srv.address().port
        srv.close(() => resolve(port))
    })
})


//等到所記之行程全部結束; 逾時回仍在者之 PID
async function leftovers(recs) {
    let end = Date.now() + WAIT_MS
    let left = recs
    for (;;) {
        left = left.filter((r) => !isGone(r.pid, r.at))
        if (left.length === 0 || Date.now() >= end) {
            return left.map((r) => r.pid)
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
}


describe('createServiceManager 收尾後無殘留(真實子行程)', function() {
    this.timeout(120000)

    let recs = []
    let children = []

    //role 為 back 或 tcp; onSpawn 於起行程後同步呼叫
    let mk = async (role, over = {}, onSpawn = null) => {
        let port = await freePort()
        let sm = createServiceManager({
            services: [{
                name: 'srv',
                port,
                readyTimeoutMs: over.readyTimeoutMs ?? WAIT_MS,
                spawn: () => {
                    let child = spawn(process.execPath, [fpSrv, role, String(port)], { stdio: 'ignore', windowsHide: true })
                    children.push(child)
                    recs.push({ pid: child.pid, at: Date.now() })
                    if (onSpawn) {
                        onSpawn(recs.length)
                    }
                    return child
                },
            }],
            env: {},
            pollMs: 50,
            portReleasePollMs: 50,
            log: () => {},
        })
        return { sm, port }
    }

    beforeEach(function() {
        recs = []
        children = []
    })

    afterEach(async function() {
        //斷言失敗時亦不留下行程
        for (let c of children) {
            if (c.exitCode === null && c.signalCode === null) {
                killOwnTree(c)
            }
        }
        await leftovers(recs)
    })

    it('[SX01] 等待就緒期間 cleanup: 啟動以固定訊息拒絕, 已起之行程結束', async function() {
        let started
        let spawned = new Promise((resolve) => {
            started = resolve
        })
        let { sm } = await mk('tcp', {}, () => started())
        let p = sm.startServersOnce().then(() => null, (err) => err)
        await spawned
        sm.cleanup()
        let err = await p
        assert.equal(err && err.code, 'E2E_CLEANED_UP')
        assert.equal(err.service, 'srv')
        assert.equal(recs.length, 1)
        assert.deepEqual(await leftovers(recs), [])
    })

    it('[SX02] 並發之 restart 依序執行; 其間 cleanup 後不再起行程, 已起者全部結束', async function() {
        let { sm } = await mk('back')
        await sm.startServersOnce()
        let done = []
        let ps = [1, 2, 3].map((k) => sm.restart('srv').then(() => done.push(k), (err) => err))
        await ps[0]
        assert.deepEqual(done, [1], '第一個完成時, 其後兩個尚未完成')
        let n = recs.length
        assert.ok(n === 2 || n === 3, `啟動一次與重啟一次之後, 至多已開始第二次重啟(實得 ${n})`)
        sm.cleanup()
        let atCleanup = recs.length
        let errs = await Promise.all(ps.slice(1))
        assert.deepEqual(errs.map((e) => e && e.code), ['E2E_CLEANED_UP', 'E2E_CLEANED_UP'])
        assert.equal(recs.length, atCleanup, 'cleanup 之後未再起行程')
        assert.deepEqual(await leftovers(recs), [])
    })

    it('[SX03] 就緒逾時: 啟動失敗即結束自己所起之行程, 不待 cleanup', async function() {
        let { sm } = await mk('tcp', { readyTimeoutMs: 300 })
        await assert.rejects(sm.startServersOnce(), /server not ready on port \d+ after 0\.3s/)
        assert.equal(recs.length, 1)
        assert.deepEqual(await leftovers(recs), [])
    })

    it('[SX04] 並發之 restart 全部完成後只有最後一個行程在執行; cleanup 後無殘留, 其後仍可再啟動', async function() {
        let { sm, port } = await mk('back')
        await sm.startServersOnce()
        await Promise.all([sm.restart('srv'), sm.restart('srv')])
        assert.equal(recs.length, 3)
        assert.deepEqual(await leftovers(recs.slice(0, 2)), [], '被取代者已結束')
        let info = await (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' } })).json()
        assert.equal(info.pid, recs[2].pid, '回應者為最後一次重啟所起者')
        sm.cleanup()
        assert.deepEqual(await leftovers(recs), [])
        await sm.startServersOnce()
        assert.equal(recs.length, 4)
        sm.cleanup()
        assert.deepEqual(await leftovers(recs), [])
    })

})
