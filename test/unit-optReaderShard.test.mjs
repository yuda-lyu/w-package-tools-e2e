import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'


//runShardedE2e 之 opt 讀取統一改用 wsemi getOptReader 後之行為釘死(plan 模式與起行程前之守門, 不起任何行程、不取鎖):
//  V4: opt 須為一般物件且只讀自有屬性, 非一般物件(陣列、字串、類別實例、Map、已撤銷之 Proxy、原型非 Object.prototype 者)視為未給, 因 root 為必須而拋固定詞彙;
//  K3: 一般鍵給了而無效(含讀取拋錯)取預設; K3 之例外鍵(ports、officialOnly、together、workDir、outDir)讀取拋錯仍拒, 訊息為固定詞彙, 不外洩原錯誤;
//  ports 之元素改由 wsemi chkValues 判定(存取器元素、空洞無效); debug 時 getOptReader 之警告出口為 opt.funLog;
//  summary.json 與設定檔寫回改為原子寫入(fsWriteTextAtomic)
//規則見帳本 sgud/rule/rulebook_input.md 之 R-IC-*; 暫存資料夾落 ./test/_tmp/optReaderShard, 測完刪除


let fdTmp = fileURLToPath(new URL('./_tmp/optReaderShard/', import.meta.url))
let cnt = 0
let dirOf = () => {
    let fd = path.join(fdTmp, `c${++cnt}`)
    fs.mkdirSync(fd, { recursive: true })
    return fd
}
//專案根夾具: test/ 下有 4 個 e2e 檔, 可帶設定檔文字
let mkRoot = (cfgText = null) => {
    let root = dirOf()
    fs.mkdirSync(path.join(root, 'test', 'tools'), { recursive: true })
    for (let i = 0; i < 4; i++) {
        fs.writeFileSync(path.join(root, 'test', `e2e-${'abcd'[i]}.test.mjs`), 'describe(\'x\', function() {})\n')
    }
    if (cfgText !== null) {
        fs.writeFileSync(path.join(root, 'test', 'tools', 'e2eShard.json'), cfgText)
    }
    return root
}
//物件之某鍵為讀取即拋錯之存取器
let withThrowing = (key, base) => Object.defineProperty({ ...base }, key, {
    enumerable: true,
    configurable: true,
    get() {
        throw new Error('boom')
    },
})
//plan 模式之結果摘要(輸出夾之時間字串以占位取代)
let sum = (r) => ({ planned: r.planned, exitCode: r.exitCode, plan: r.plan, outDir: r.outDir.replace(/\d{8}-\d{6}-\d{3}/, '<STAMP>') })

let M_ROOT = 'runShardedE2e: invalid opt: must be an object with a non-empty string root'
let M_PORTS = 'runShardedE2e: invalid opt.ports: must be an array of integers from 1 to 65535'
let M_PORTS_ARR = 'runShardedE2e: invalid opt.ports: must be an array'
let M_STR = (key) => `runShardedE2e: invalid opt.${key}: must be a non-empty string`
let M_INDIR = 'runShardedE2e: invalid opt.workDir: must be a directory outside node_modules, test/pics and .git'
let M_EXCLUDE = 'runShardedE2e: invalid opt.exclude: must be an array of relative paths inside the project root'


describe('unit-optReaderShard', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('opt 本身(V4)', function() {

        it('[OS01] 非一般物件之 opt(陣列、字串、數字、布林、函數、類別實例、Map、已撤銷 Proxy、原型非 Object.prototype 者)視為未給: root 為必須而拋固定詞彙, 不讀其屬性、不拋 TypeError', async function() {
            let root = mkRoot()
            let own = { root, ports: [], plan: true, availMemGb: 64, log: () => {} }
            class Opt {
                constructor() {
                    Object.assign(this, own)
                }
            }
            let rv = Proxy.revocable({ ...own }, {})
            rv.revoke()
            let bads = {
                'null': null,
                '陣列': [],
                '字串': 'str',
                '數字': 42,
                '布林': true,
                '函數(帶自有 root)': Object.assign(() => {}, own),
                '類別實例(帶自有 root)': new Opt(),
                'Map': new Map([['root', root]]),
                '已撤銷 Proxy': rv.proxy,
                '原型上有 root(自有無)': Object.assign(Object.create({ root }), { ports: [], plan: true, availMemGb: 64, log: () => {} }),
            }
            for (let [name, bad] of Object.entries(bads)) {
                await assert.rejects(runShardedE2e(bad), { message: M_ROOT }, name)
            }
            await assert.rejects(runShardedE2e(), { message: M_ROOT }, '未給')
        })

        it('[OS02] 原型為 null 之一般物件可用; 自有存取器(回傳有效值)照常讀取', async function() {
            let root = mkRoot()
            let o = Object.assign(Object.create(null), { ports: [], plan: true, availMemGb: 64, log: () => {} })
            Object.defineProperty(o, 'root', { get: () => root, enumerable: true })
            let r = await runShardedE2e(o)
            assert.strictEqual(r.planned, true)
            assert.strictEqual(r.plan.instancesUsed, 4)
        })

    })

    describe('一般鍵給了而無效(含讀取拋錯)取預設(K3)', function() {

        it('[OS03] 一般鍵讀取拋錯: 視為未給, 結果與未給者相同(plan 模式), 不拋原錯誤', async function() {
            let root = mkRoot()
            let base = { root, ports: [], plan: true, availMemGb: 64, log: () => {} }
            let want = sum(await runShardedE2e(base))
            for (let key of ['instances', 'durations', 'exclude', 'portStep', 'portTries', 'portWaitMs', 'memPerInstanceGb', 'testDir', 'mochaArgs', 'configPath', 'groupTimeoutMs', 'progressMs', 'treeSampleMs', 'portRegDir', 'debug', 'exec', 'proc', 'updateDurations']) {
                let r = await runShardedE2e(withThrowing(key, base))
                assert.deepStrictEqual(sum(r), want, `${key} 讀取拋錯應同未給`)
            }
        })

        it('[OS04] debug 時, 無效之一般鍵除 [shard] 記錄外, 另由 getOptReader 之警告出口(opt.funLog)輸出; 非 debug 不輸出', async function() {
            let root = mkRoot()
            let run = async (over) => {
                let logs = []
                let warns = []
                getOptReader.resetWarned()
                await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: (s) => logs.push(String(s)), funLog: (m) => warns.push(String(m)), ...over })
                return { logs, warns }
            }
            let a = await run({ debug: true, portStep: 'bad' })
            assert.ok(a.logs.includes('[shard] invalid opt.portStep: must be an integer from 1 to 65535, using default 100'), JSON.stringify(a.logs))
            assert.ok(a.warns.some((m) => /invalid opt\.portStep/.test(m)), `funLog 應收到警告: ${JSON.stringify(a.warns)}`)
            let b = await run({ portStep: 'bad' })
            assert.deepStrictEqual(b.warns, [], '非 debug 不輸出警告')
            assert.ok(!b.logs.some((l) => /invalid opt\./.test(l)), '非 debug 不記錄')
        })

        it('[OS05] mochaArgs 取檢測當下之副本; 稀疏陣列(空洞)視為無效元素: 改用預設並於 debug 記錄(修前 some 略過空洞而放行)', async function() {
            let root = mkRoot()
            let flagged = async (mochaArgs) => {
                let logs = []
                await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, debug: true, funLog: () => {}, mochaArgs, log: (s) => logs.push(String(s)) })
                return logs.filter((l) => /^\[shard\] invalid opt\.mochaArgs/.test(l))
            }
            let M = '[shard] invalid opt.mochaArgs: must be an array of strings, using default ["--timeout","180000"]'
            let hole = ['--timeout', 'x', '5']
            delete hole[1]
            assert.deepStrictEqual(await flagged(hole), [M])
            assert.deepStrictEqual(await flagged(['--timeout', 5]), [M])
            assert.deepStrictEqual(await flagged(['--timeout', '5']), [])
            assert.deepStrictEqual(await flagged([]), [])
        })

    })

    describe('K3 例外之鍵(給了而無效仍拒)', function() {

        it('[OS06] 讀取拋錯: ports、workDir、outDir、officialOnly、together 仍拒, 訊息為固定詞彙(不外洩原錯誤); 實跑亦於起行程前拒', async function() {
            let root = mkRoot()
            let base = { root, ports: [], availMemGb: 64, log: () => {} }
            let cases = [
                ['ports', M_PORTS_ARR],
                ['workDir', M_STR('workDir')],
                ['outDir', M_STR('outDir')],
                ['officialOnly', 'planE2eShards: invalid opt.officialOnly: must be an array of file names'],
                ['together', 'planE2eShards: invalid opt.together: must be an array of arrays of file names'],
            ]
            for (let [key, msg] of cases) {
                await assert.rejects(runShardedE2e(withThrowing(key, { ...base, plan: true })), { message: msg }, `${key}(plan)`)
                await assert.rejects(runShardedE2e(withThrowing(key, base)), { message: msg }, `${key}(實跑)`)
            }
        })

        it('[OS07] ports 元素: 存取器元素、空洞、非埠值皆拒(固定詞彙, 不回顯輸入值); 合法之整數與數字字串(去頭尾空白)收, 重複者合併', async function() {
            let root = mkRoot()
            let run = (ports) => runShardedE2e({ root, ports, plan: true, availMemGb: 64, log: () => {} })
            let acc = [8080]
            Object.defineProperty(acc, 0, { get: () => 8080, enumerable: true })
            let hole = [8080, 0, 8180]
            delete hole[1]
            let bads = { '存取器元素': acc, '空洞': hole, '零': [0], '超界': [65536], '小數': [1.5], '十六進位字串': ['0x50'], '非數字': ['x'], 'null': [null], 'NaN': [NaN], '巢狀': [[8080]] }
            for (let [name, bad] of Object.entries(bads)) {
                await assert.rejects(run(bad), { message: M_PORTS }, name)
            }
            await assert.rejects(run('x'), { message: M_PORTS_ARR }, '非陣列')
            let logs = []
            await runShardedE2e({ root, ports: ['8080', ' 8185 ', 8080], plan: true, availMemGb: 64, log: (s) => logs.push(String(s)) })
            assert.ok(logs.some((l) => /第 0 組 位移 0 埠 \[8080, 8185\]/.test(l)), JSON.stringify(logs))
            assert.ok(logs.some((l) => /第 1 組 位移 100 埠 \[8180, 8285\]/.test(l)), '數字字串轉為數值後位移為加法: ' + JSON.stringify(logs))
        })

    })

    describe('設定檔與 opt 之合併', function() {

        let run = async (cfg, over = {}) => {
            let root = mkRoot(typeof cfg === 'string' ? cfg : JSON.stringify(cfg))
            let logs = []
            let r = await runShardedE2e({ root, plan: true, availMemGb: 64, debug: true, funLog: () => {}, log: (s) => logs.push(String(s)), ...over })
            return { r, logs }
        }

        it('[OS08] 設定檔之值被採用(ports、portStep 之數字字串轉為數值); opt 有給者覆寫設定檔', async function() {
            let a = await run({ ports: [8080], portStep: '50', instances: 2 })
            assert.strictEqual(a.r.plan.instancesUsed, 2)
            assert.ok(a.logs.some((l) => /第 1 組 位移 50 埠 \[8130\]/.test(l)), JSON.stringify(a.logs))
            let b = await run({ ports: [8080], portStep: '50', instances: 2 }, { portStep: 7, ports: [9000], instances: 3 })
            assert.strictEqual(b.r.plan.instancesUsed, 3)
            assert.ok(b.logs.some((l) => /第 1 組 位移 7 埠 \[9007\]/.test(l)), JSON.stringify(b.logs))
        })

        it('[OS09] opt 給了而無效者取預設(不退回設定檔之值); 設定檔之值無效者取預設; 皆於 debug 記錄固定詞彙', async function() {
            let M = '[shard] invalid opt.portStep: must be an integer from 1 to 65535, using default 100'
            let a = await run({ ports: [8080], portStep: 50 }, { portStep: 'bad' })
            assert.ok(a.logs.includes(M), JSON.stringify(a.logs))
            assert.ok(a.logs.some((l) => /第 1 組 位移 100 埠 \[8180\]/.test(l)), '應取預設 100, 非設定檔之 50')
            let b = await run({ ports: [8080], portStep: 'bad' })
            assert.ok(b.logs.includes(M), JSON.stringify(b.logs))
            assert.ok(b.logs.some((l) => /第 1 組 位移 100 埠 \[8180\]/.test(l)))
            let c = await run({ ports: [8080], portStep: null }, { portStep: null })
            assert.ok(!c.logs.some((l) => /invalid opt\./.test(l)), 'null 為未給, 不記錄')
        })

        it('[OS10] 設定檔之 ports 型別錯誤、未知鍵、非物件: 沿用既有之固定詞彙', async function() {
            await assert.rejects(run({ ports: 'x' }, { ports: undefined }), { message: M_PORTS_ARR })
            await assert.rejects(run({ ports: [0] }, { ports: undefined }), { message: M_PORTS })
            await assert.rejects(run({ nope: 1 }), { message: 'runShardedE2e: invalid config: must contain only the keys ports, instances, officialOnly, together, durations, exclude, portStep, portTries, portWaitMs' })
            await assert.rejects(run('[]'), { message: 'runShardedE2e: invalid config: must be an object' })
        })

    })

    describe('路徑字串(E11)', function() {

        it('[OS11] workDir 之反斜線、尾端分隔字元等寫法: 仍依 node_modules、test/pics、.git 判定而拒; 一般路徑照常', async function() {
            let root = mkRoot()
            let run = (workDir) => runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, workDir, log: () => {} })
            for (let bad of ['node_modules/x', 'node_modules\\x', 'node_modules\\', 'test/pics', 'test\\pics\\a', '.git', '.git\\hooks']) {
                await assert.rejects(run(bad), { message: M_INDIR }, bad)
            }
            for (let ok of ['tmp/w', 'tmp\\w', 'tmp\\\\w', 'tmp/w/']) {
                let r = await run(ok)
                assert.strictEqual(r.planned, true, ok)
            }
        })

        it('[OS12] exclude 之使用者字串維持舊式正規化(只改反斜線、去 ./ 起首與尾端斜線): .//docs 為絕對路徑而拒, 不被收合為 docs', async function() {
            let root = mkRoot()
            let run = (exclude) => runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, exclude, log: () => {} })
            for (let bad of [['.//docs'], ['/abs'], ['..'], ['.'], [''], ['./']]) {
                await assert.rejects(run(bad), { message: M_EXCLUDE }, JSON.stringify(bad))
            }
            for (let ok of [['docs'], ['./docs/'], ['a\\b\\'], ['a//b']]) {
                let r = await run(ok)
                assert.strictEqual(r.planned, true, JSON.stringify(ok))
            }
        })

    })

    describe('寫入(原子寫入)', function() {

        it('[OS13] summary.json 與設定檔寫回以 fsWriteTextAtomic 寫入(原子取代, 中途被終止亦不留半份), 不再以 fs.writeFileSync 直接覆寫(原始碼掃描: 起行程之路徑無法於單元測試驅動)', function() {
            let text = fs.readFileSync(fileURLToPath(new URL('../src/runShardedE2e.mjs', import.meta.url)), 'utf8')
            assert.ok(/fsWriteTextAtomic\(path\.join\(outDir, 'summary\.json'\)/.test(text), 'summary.json 應以原子寫入')
            assert.ok(/fsWriteTextAtomic\(fpConfig,/.test(text), '設定檔寫回應以原子寫入')
            assert.ok(!/writeFileSync\(path\.join\(outDir, 'summary\.json'\)/.test(text), 'summary.json 不得直接覆寫')
            assert.ok(!/writeFileSync\(fpConfig/.test(text), '設定檔不得直接覆寫')
            //排他建立之鎖檔、接手守衛仍為 flag: 'wx'(不是原子取代, 不在此限)
            assert.ok(/flag: 'wx'/.test(text), '鎖檔之排他建立不得被改動')
        })

    })

})
