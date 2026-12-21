import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'
import planE2eShards from '../src/planE2eShards.mjs'
import killPortListeners from '../src/killPortListeners.mjs'


//補充 unit-optReaderShard / unit-optReaderPortShard: 預設值、警告用語(opt.funLog)、數值界線與預設數值之釘死(變異驗證之存活者補案)
//  只在 plan 模式或注入之 exec 下進行, 不起任何行程、不取鎖、不殺任何行程
//規則見帳本 sgud/rule/rulebook_input.md 之 R-OR-*; 暫存資料夾落 ./test/_tmp/optReaderShardDefaults, 測完刪除


let fdTmp = fileURLToPath(new URL('./_tmp/optReaderShardDefaults/', import.meta.url))
let cnt = 0
let mkRoot = () => {
    let root = path.join(fdTmp, `c${++cnt}`)
    fs.mkdirSync(path.join(root, 'test', 'tools'), { recursive: true })
    for (let i = 0; i < 4; i++) {
        fs.writeFileSync(path.join(root, 'test', `e2e-${'abcd'[i]}.test.mjs`), 'describe(\'x\', function() {})\n')
    }
    return root
}
let FILES = ['e2e-a.test.mjs', 'e2e-b.test.mjs', 'e2e-c.test.mjs']
//取得 getOptReader 之警告(funLog)與 [shard] 記錄; plan 模式
let runPlan = async (over = {}, root = null) => {
    getOptReader.resetWarned()
    let warns = []
    let logs = []
    let r = await runShardedE2e({ root: root || mkRoot(), ports: [], plan: true, availMemGb: 64, debug: true, funLog: (m) => warns.push(String(m)), log: (s) => logs.push(String(s)), ...over })
    return { r, warns, logs }
}
let warnsOf = (name) => (m) => m.startsWith(`[w-package-tools-e2e ${name}] invalid opt.`)
let planWarns = (over = {}) => {
    getOptReader.resetWarned()
    let warns = []
    let p = planE2eShards({ files: FILES, debug: true, funLog: (m) => warns.push(String(m)), ...over })
    return { p, warns }
}
//killPortListeners 用之空查詢結果(只為不發生真實查詢: 回非 0 離開碼, 視為查詢失敗而回 pids: null)
let failExec = () => ({ status: 1, stdout: '', stderr: '' })
let kpWarns = (over = {}) => {
    getOptReader.resetWarned()
    let warns = []
    let r = killPortListeners(1, { debug: true, funLog: (m) => warns.push(String(m)), platform: 'linux', exec: failExec, ...over })
    return { r, warns }
}

let P = '[w-package-tools-e2e runShardedE2e]'


describe('unit-optReaderShardDefaults', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('runShardedE2e: 無效之一般鍵之警告用語(debug 時由 opt.funLog 輸出)', function() {

        it('[SD01] log、proc、configPath、mochaArgs 無效: 警告含「必須為何」與「改用之預設」之固定詞彙', async function() {
            let keep = console.log
            let a
            try {
                console.log = () => {}
                a = await runPlan({ log: 5 })
            }
            finally {
                console.log = keep
            }
            assert.deepStrictEqual(a.warns, [`${P} invalid opt.log: must be a function, using default console.log`])
            let b = await runPlan({ proc: 5 })
            assert.deepStrictEqual(b.warns, [`${P} invalid opt.proc: must be an object with an on function, using default process`])
            let c = await runPlan({ configPath: 5 })
            assert.deepStrictEqual(c.warns, [`${P} invalid opt.configPath: must be a non-empty string, using default test/tools/e2eShard.json`])
            let d = await runPlan({ mochaArgs: 5 })
            assert.deepStrictEqual(d.warns, [`${P} invalid opt.mochaArgs: must be an array of strings, using default ["--timeout","180000"]`])
        })

        it('[SD02] proc 須為「帶 on 函數之物件」: 空物件、on 非函數、數字、字串皆無效(取預設 process); 帶 on 函數者有效', async function() {
            for (let bad of [{}, { on: 5 }, 5, 'x', true, []]) {
                let a = await runPlan({ proc: bad })
                assert.deepStrictEqual(a.warns.filter(warnsOf('runShardedE2e')).map((m) => /invalid opt\.proc/.test(m)), [true], `proc=${JSON.stringify(bad)} 應為無效`)
            }
            let ok = await runPlan({ proc: { on: () => {} } })
            assert.deepStrictEqual(ok.warns, [], 'proc 帶 on 函數為有效')
        })

        it('[SD03] portStep 為 1 至 65535 之整數: 65535 有效(ports 為空時無位移之加法), 0、65536、小數、負數無效並於 [shard] 記錄取預設 100', async function() {
            let M = '[shard] invalid opt.portStep: must be an integer from 1 to 65535, using default 100'
            let ok = await runPlan({ portStep: 65535, instances: 2 })
            assert.deepStrictEqual(ok.logs.filter((l) => /invalid opt/.test(l)), [], 'portStep 65535 有效')
            assert.deepStrictEqual(ok.warns, [])
            for (let bad of [0, -1, 65536, 1.5, 4294967296]) {
                let r = await runPlan({ portStep: bad, instances: 2 })
                assert.ok(r.logs.includes(M), `portStep=${bad}: ${JSON.stringify(r.logs)}`)
            }
        })

        it('[SD04] memPerInstanceGb 之預設為 1.5: 未給或無效時以 1.5 GB 估每實例, 可用 3 GB 時 4 個實例要求降為 2 個(若預設為 2.5 則降為 1 個)', async function() {
            for (let over of [{}, { memPerInstanceGb: 'x' }, { memPerInstanceGb: 0 }, { memPerInstanceGb: -1 }]) {
                let r = await runPlan({ availMemGb: 3, instances: 4, ...over })
                assert.strictEqual(r.r.plan.instancesUsed, 2, JSON.stringify(over))
            }
            let r2 = await runPlan({ availMemGb: 3, instances: 4, memPerInstanceGb: 1 })
            assert.strictEqual(r2.r.plan.instancesUsed, 3, '給 1 GB 時為 3')
        })

        it('[SD05] portTries 之預設為 20(無效時記錄「using default 20」); 1 至 4294967295 之整數有效, 0 與 4294967296 無效', async function() {
            let M = '[shard] invalid opt.portTries: must be a positive integer, using default 20'
            for (let bad of ['x', 0, -1, 1.5, 4294967296]) {
                let r = await runPlan({ portTries: bad })
                assert.ok(r.logs.includes(M), `portTries=${String(bad)}: ${JSON.stringify(r.logs)}`)
            }
            for (let ok of [1, 20, '30', 4294967295]) {
                let r = await runPlan({ portTries: ok })
                assert.deepStrictEqual(r.logs.filter((l) => /invalid opt/.test(l)), [], `portTries=${String(ok)} 應有效`)
            }
        })

    })

    describe('planE2eShards: 警告用語與數值界線', function() {

        it('[SD06] memPerInstanceGb、durations、instances、availMemGb 無效: 警告含「必須為何」與「改用之預設」之固定詞彙', function() {
            assert.deepStrictEqual(planWarns({ memPerInstanceGb: 'x' }).warns, ['[w-package-tools-e2e planE2eShards] invalid opt.memPerInstanceGb: must be a number greater than 0, using default 1.5'])
            assert.deepStrictEqual(planWarns({ memPerInstanceGb: 0 }).warns, ['[w-package-tools-e2e planE2eShards] invalid opt.memPerInstanceGb: must be a number greater than 0, using default 1.5'])
            assert.deepStrictEqual(planWarns({ instances: 0 }).warns, ['[w-package-tools-e2e planE2eShards] invalid opt.instances: must be a positive integer, using default 5'])
            assert.deepStrictEqual(planWarns({ availMemGb: 'x' }).warns, ['[w-package-tools-e2e planE2eShards] invalid opt.availMemGb: must be a valid number, using default null'])
        })

        it('[SD07] durations 須為物件(非陣列): 數字、字串、布林、陣列皆無效並警告取預設 {}; 一般物件有效', function() {
            let M = ['[w-package-tools-e2e planE2eShards] invalid opt.durations: must be an object, using default {}']
            for (let bad of [5, 'abc', true, [], ['e2e-a.test.mjs']]) {
                assert.deepStrictEqual(planWarns({ durations: bad }).warns, M, `durations=${JSON.stringify(bad)}`)
            }
            assert.deepStrictEqual(planWarns({ durations: {} }).warns, [])
            let r = planWarns({ durations: { 'e2e-a.test.mjs': 7 } })
            assert.deepStrictEqual(r.warns, [])
            assert.strictEqual(r.p.estimated['e2e-a.test.mjs'], 7)
        })

        it('[SD08] instances 為 1 至 4294967295 之整數: 4294967295 有效、4294967296 無效取預設 5', function() {
            let a = planWarns({ instances: 4294967295 })
            assert.strictEqual(a.p.instancesRequested, 4294967295)
            assert.deepStrictEqual(a.warns, [])
            let b = planWarns({ instances: 4294967296 })
            assert.strictEqual(b.p.instancesRequested, 5)
            assert.deepStrictEqual(b.warns, ['[w-package-tools-e2e planE2eShards] invalid opt.instances: must be a positive integer, using default 5'])
        })

    })

    describe('killPortListeners: 警告用語與保護清單之整數範圍', function() {

        it('[SD09] exec、platform、timeout 無效: 警告含「必須為何」與「改用之預設」之固定詞彙', function() {
            let P2 = '[w-package-tools-e2e killPortListeners]'
            //exec 無效取預設(平台為 linux 之 lsof, Windows 上不存在而查詢失敗, 不連到任何真實行程)
            let a = kpWarns({ exec: 5 })
            assert.deepStrictEqual(a.warns, [`${P2} invalid opt.exec: must be a function, using the default`])
            assert.deepStrictEqual(a.r, { pids: null, killed: [] })
            assert.deepStrictEqual(kpWarns({ platform: 5 }).warns, [`${P2} invalid opt.platform: must be a non-empty string, using default process.platform`])
            assert.deepStrictEqual(kpWarns({ timeout: 'x' }).warns, [`${P2} invalid opt.timeout: must be a number greater than 0 and at most 2147483647, using default 10000`])
        })

        it('[SD10] exclude 之 PID 須為 0 至 2147483647 之整數: 2147483647 有效, 2147483648 與負數、小數拒絕(固定訊息)', function() {
            let M = 'killPortListeners: invalid opt.exclude: must be an array of integer PIDs'
            assert.doesNotThrow(() => kpWarns({ exclude: [2147483647, '0', 0] }))
            for (let bad of [[2147483648], ['2147483648'], [-1], [1.5], [4294967296]]) {
                assert.throws(() => kpWarns({ exclude: bad }), { message: M }, JSON.stringify(bad))
            }
        })

    })

})
