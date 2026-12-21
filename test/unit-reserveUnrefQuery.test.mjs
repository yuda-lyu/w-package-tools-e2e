import fs from 'fs'
import path from 'path'
import assert from 'assert'
import cp from 'child_process'
import { EventEmitter } from 'events'
import { syncBuiltinESMExports } from 'module'
import reserveE2ePorts from '../src/reserveE2ePorts.mjs'
import { procTableStdout } from './tools/procTableFake.mjs'


//reserveE2ePorts 之預設非同步取行程表(noteOwn 未注入 tableAsync 時用): 以替身 child_process.spawn 驗其行為(補強變異驗證之存活項, 不起真實行程)
//  成功: 輸出整段收齊、離開碼 0 即解析為行程表; 子行程、其 stdout 與逾時計時器皆 unref(不阻擋行程結束), 完成後計時器已清除;
//  逾時上限 = noteTimeoutMs(給 execProcessList 之 timeout, 即該查詢之計時器延時); 輸出恰等於 wsemi 之 maxBuffer(64 MiB)不算逾量、多一個位元組即逾量(終止子行程並判失敗);
//  子行程之 error 事件與逾時皆判該次查詢失敗(noteOwn 以 ok:false 解開); 全程不連網、不起真實行程; 替身與全域計時器之暫換於結束必還原
//  預約檔落 ./test/_tmp/reserveUnrefQuery, 測完刪除


let fdRoot = path.resolve('./test/_tmp/reserveUnrefQuery')
let cnt = 0
let MAX_BUFFER = 64 * 1024 * 1024
let TMO = 54321
let probe = (ports) => ports.map((port) => ({ port, free: true, host: '', code: '' }))
let exec = () => {
    throw new Error('未預期之 exec')
}

let child = () => ({ pid: process.pid, exitCode: null, signalCode: null })
let tableOf = () => procTableStdout([{ pid: process.pid, ppid: 1, startMs: Date.now() - 60000, image: 'node.exe' }])

//替身 spawn: script(cpFake) 於 spawn 回傳後(下一個 setImmediate)被呼叫, 驅動 stdout/close/error 事件
let withFakes = async (script, run, { throwOnSpawn = false } = {}) => {
    let spawned = []
    let origSpawn = cp.spawn
    let origSet = globalThis.setTimeout
    let origClear = globalThis.clearTimeout
    let timers = []
    let cleared = new Set()
    globalThis.setTimeout = (fn, ms, ...a) => {
        let t = origSet(fn, ms, ...a)
        timers.push({ t, ms })
        return t
    }
    globalThis.clearTimeout = (t) => {
        cleared.add(t)
        return origClear(t)
    }
    cp.spawn = () => {
        if (throwOnSpawn) {
            throw new Error('spawn 失敗(替身)')
        }
        let fake = Object.assign(new EventEmitter(), { unrefCalled: false, killCalls: 0 })
        fake.stdout = Object.assign(new EventEmitter(), { unrefCalled: false })
        fake.stdout.unref = () => {
            fake.stdout.unrefCalled = true
        }
        fake.unref = () => {
            fake.unrefCalled = true
        }
        fake.kill = () => {
            fake.killCalls++
            return true
        }
        spawned.push(fake)
        origSet(() => script(fake), 0)
        return fake
    }
    syncBuiltinESMExports()
    try {
        return await run({ spawned, timers, cleared })
    }
    finally {
        cp.spawn = origSpawn
        globalThis.setTimeout = origSet
        globalThis.clearTimeout = origClear
        syncBuiltinESMExports()
    }
}

let mkHandle = (over = {}) => reserveE2ePorts([8080], { regDir: path.join(fdRoot, `c${++cnt}`), probe, exec, env: {}, log: () => {}, exists: () => true, noteTries: 1, noteTimeoutMs: TMO, ...over })


describe('reserveE2ePorts 之預設非同步取行程表(替身 spawn)', function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('[UQ01] 成功: 整段輸出收齊且離開碼 0 即解析為行程表而記入(noteOwn 以 ok:true 解開); 子行程與其 stdout 皆 unref; 逾時計時器延時為 noteTimeoutMs、皆 unref 且皆已清除; 不終止子行程', async function() {
        let h = mkHandle()
        try {
            let { r, spawned, timers, cleared } = await withFakes((fake) => {
                let all = Buffer.from(tableOf(), 'utf8')
                //分兩段送出, 驗證收齊後才解析
                fake.stdout.emit('data', all.subarray(0, 10))
                fake.stdout.emit('data', all.subarray(10))
                fake.emit('close', 0)
            }, async (ctx) => ({ r: await h.noteOwn(child()), ...ctx }))
            assert.strict.deepStrictEqual(r, { ok: true, attempts: 1, reason: 'recorded' })
            assert.strict.equal(spawned.length, 1, '查詢一次')
            assert.strict.ok(spawned[0].unrefCalled, '子行程 unref')
            assert.strict.ok(spawned[0].stdout.unrefCalled, 'stdout unref')
            assert.strict.equal(spawned[0].killCalls, 0, '成功不終止子行程')
            let mine = timers.filter((x) => x.ms === TMO)
            assert.strict.equal(mine.length, 2, `延時為 noteTimeoutMs 之計時器: 取樣逾時一個、查詢逾時一個(實得 ${mine.map((x) => x.ms).join(',')} / 全部 ${timers.map((x) => x.ms).join(',')})`)
            assert.strict.ok(mine.every((x) => !x.t.hasRef()), '計時器皆 unref(不阻擋行程結束)')
            assert.strict.ok(mine.every((x) => cleared.has(x.t)), '完成後計時器皆已清除')
        }
        finally {
            h.release()
        }
    })

    it('[UQ02] 輸出恰等於 maxBuffer(64 MiB)不算逾量(不終止子行程), 多一個位元組即逾量(終止子行程並判失敗); 兩者皆因非行程表格式而 ok:false', async function() {
        let h = mkHandle()
        try {
            let exact = await withFakes((fake) => {
                fake.stdout.emit('data', Buffer.alloc(MAX_BUFFER, 0x20))
                fake.emit('close', 0)
            }, async (ctx) => ({ r: await h.noteOwn(child()), ...ctx }))
            assert.strict.equal(exact.r.ok, false)
            assert.strict.equal(exact.spawned[0].killCalls, 0, '恰等於上限不終止')
            let over = await withFakes((fake) => {
                fake.stdout.emit('data', Buffer.alloc(MAX_BUFFER + 1, 0x20))
                fake.emit('close', 0)
            }, async (ctx) => ({ r: await h.noteOwn(child()), ...ctx }))
            assert.strict.equal(over.r.ok, false)
            assert.strict.equal(over.spawned[0].killCalls, 1, '逾量即終止子行程(一次)')
        }
        finally {
            h.release()
        }
    })

    it('[UQ03] 子行程之 error 事件(如 ENOENT)判該次查詢失敗: noteOwn 以 table-failed 解開, 不拋未處理之例外; spawn 同步拋錯亦同', async function() {
        let h = mkHandle()
        try {
            let r1 = await withFakes((fake) => {
                fake.emit('error', Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }))
            }, async () => await h.noteOwn(child()))
            assert.strict.deepStrictEqual(r1, { ok: false, attempts: 1, reason: 'table-failed' })
            let r2 = await withFakes(() => {}, async () => await h.noteOwn(child()), { throwOnSpawn: true })
            assert.strict.deepStrictEqual(r2, { ok: false, attempts: 1, reason: 'table-failed' })
        }
        finally {
            h.release()
        }
    })

    it('[UQ04] 逾時: 子行程無任何回應則逾 noteTimeoutMs 判失敗(table-timeout), 且終止該子行程', async function() {
        let h = mkHandle({ noteTimeoutMs: 60 })
        try {
            let { r, spawned } = await withFakes(() => {}, async (ctx) => {
                let r = await h.noteOwn(child())
                await new Promise((resolve) => setTimeout(resolve, 100)) //等查詢端之逾時計時器(與取樣端同延時)亦已觸發
                return { r, ...ctx }
            })
            assert.strict.deepStrictEqual(r, { ok: false, attempts: 1, reason: 'table-timeout' })
            assert.strict.equal(spawned[0].killCalls, 1, '逾時終止子行程')
        }
        finally {
            h.release()
        }
    })

})
