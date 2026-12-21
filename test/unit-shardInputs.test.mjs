import fs from 'fs'
import os from 'os'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import runShardedE2e from '../src/runShardedE2e.mjs'


//runShardedE2e 之輸入檢測更正(第 3、4、5 項; plan 模式, 不起任何行程)
//  availMemGb: 須為正數(或其十進位數字字串, 轉換一次); NaN、Infinity、負數、0、非數字視為未給, 改用 os.freemem()(GB), debug 時記錄固定詞彙
//  root: 須為既有「資料夾」(檔案路徑不是; 指向資料夾之連結可)
//  workDir、outDir: 寫入與刪除之目標, 給了而無效(非字串、空字串、純空白、含 NUL)即拋固定詞彙之錯誤(不靜默改用預設), 未給(undefined、null)才用預設
//規則見帳本 sgud/rule/rulebook_input.md 之 R-IC-*(輸入參數之檢測機制 K3 之例外: 寫入與刪除之目標)


let fdTmp = fileURLToPath(new URL('./_tmp/shardInputs/', import.meta.url))
let cnt = 0
let dirOf = () => {
    let fd = path.join(fdTmp, `c${++cnt}`)
    fs.mkdirSync(fd, { recursive: true })
    return fd
}
//專案根夾具: test/ 下有 4 個 e2e 檔
let mkRoot = (n = 4) => {
    let root = dirOf()
    fs.mkdirSync(path.join(root, 'test'), { recursive: true })
    for (let i = 0; i < n; i++) {
        fs.writeFileSync(path.join(root, 'test', `e2e-${'abcdefgh'[i]}.test.mjs`), 'describe(\'x\', function() {})\n')
    }
    return root
}
let GB = 2 ** 30
let show = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))

//以替身取代 os.freemem(模組與本檔共用同一個 os 物件), 結束必還原
async function withFreeMem(gb, fn) {
    let orig = os.freemem
    os.freemem = () => gb * GB
    try {
        return await fn()
    }
    finally {
        os.freemem = orig
    }
}


describe('unit-shardInputs', function() {

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    describe('availMemGb(第 3 項)', function() {

        let root
        before(function() {
            root = mkRoot(4)
        })
        //instances 4、每實例 1GB(memPerInstanceGb): 實例數 = min(4, floor(可用GB))
        let run = async (availMemGb) => {
            let logs = []
            let r = await runShardedE2e({ root, ports: [], plan: true, debug: true, instances: 4, memPerInstanceGb: 1, ...(availMemGb === undefined ? {} : { availMemGb }), log: (s) => logs.push(String(s)) })
            return { used: r.plan.instancesUsed, flagged: logs.filter((l) => /^\[shard\] invalid opt\./.test(l)) }
        }

        it('[SN01] 有效值(正數、數字字串)轉為數值作為可用記憶體: 實例數依其降低; 不記為非預期', async function() {
            await withFreeMem(2.5, async () => {
                for (let [v, used] of [[64, 4], [4, 4], [3.2, 3], ['3.2', 3], [' 2.9 ', 2], [1.5, 1], [0.2, 1]]) {
                    let r = await run(v)
                    assert.strictEqual(r.used, used, `availMemGb=${show(v)}`)
                    assert.deepStrictEqual(r.flagged, [], `availMemGb=${show(v)} 為有效值`)
                }
            })
        })

        it('[SN02] 未給(undefined、null): 用 os.freemem()(GB)', async function() {
            for (let [free, used] of [[2.5, 2], [64, 4]]) {
                await withFreeMem(free, async () => {
                    for (let v of [undefined, null]) {
                        let r = await run(v)
                        assert.strictEqual(r.used, used, `os.freemem=${free}GB, availMemGb=${show(v)}`)
                        assert.deepStrictEqual(r.flagged, [], '未給不記錄')
                    }
                })
            }
        })

        it('[SN03] NaN、Infinity、負數、0、非數字、十六進位字串、布林、物件視為未給: 改用 os.freemem()(GB)並於 debug 記錄固定詞彙(不含輸入值)', async function() {
            //修前: NaN、Infinity 不做記憶體守門(實例數 4)、負數與 0 被當成可用 0 而降為 1 個實例
            await withFreeMem(2.5, async () => {
                for (let bad of [NaN, Infinity, -Infinity, -5, 0, '0x10', 'abc', '', ' ', true, {}, []]) {
                    let r = await run(bad)
                    assert.strictEqual(r.used, 2, `availMemGb=${show(bad)} 應視為未給, 改用 os.freemem()=2.5GB(實例數 2)`)
                    assert.deepStrictEqual(r.flagged, ['[shard] invalid opt.availMemGb: must be a positive number, using default os.freemem() in GB'], `availMemGb=${show(bad)}`)
                }
            })
        })

        it('[SN04] 無 debug 時不輸出(只於 debug 記錄), 且無效值之記憶體守門同未給', async function() {
            await withFreeMem(2.5, async () => {
                let logs = []
                let r = await runShardedE2e({ root, ports: [], plan: true, instances: 4, memPerInstanceGb: 1, availMemGb: NaN, log: (s) => logs.push(String(s)) })
                assert.strictEqual(r.plan.instancesUsed, 2)
                assert.deepStrictEqual(logs.filter((l) => /invalid opt\./.test(l)), [])
                assert.ok(r.plan.reasons.some((x) => x.includes('2.5 GB')), `降低之理由應依 os.freemem(): ${JSON.stringify(r.plan.reasons)}`)
            })
        })

    })

    describe('root 須為資料夾(第 4 項)', function() {

        let M_ROOT = 'runShardedE2e: invalid opt.root: must be an existing directory'

        it('[SN05] root 為檔案路徑: 拋固定詞彙之錯誤(修前通過 existsSync 而後以他種訊息失敗); 不存在者同訊息', async function() {
            let root = mkRoot(1)
            let fpFile = path.join(root, 'test', 'e2e-a.test.mjs')
            assert.ok(fs.statSync(fpFile).isFile(), '前提: 為檔案')
            await assert.rejects(runShardedE2e({ root: fpFile, ports: [], plan: true, log: () => {} }), { message: M_ROOT })
            await assert.rejects(runShardedE2e({ root: path.join(root, 'none'), ports: [], plan: true, log: () => {} }), { message: M_ROOT })
        })

        it('[SN06] root 為資料夾(含指向資料夾之連結)者照常運作', async function() {
            let root = mkRoot(2)
            let r = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {} })
            assert.strictEqual(r.planned, true)
            let link = path.join(dirOf(), 'lnk')
            fs.symlinkSync(root, link, 'junction')
            try {
                let r2 = await runShardedE2e({ root: link, ports: [], plan: true, availMemGb: 64, log: () => {} })
                assert.strictEqual(r2.planned, true, '連結指向資料夾: 跟進')
                assert.deepStrictEqual(r2.plan.groups.map((g) => g.files), r.plan.groups.map((g) => g.files))
            }
            finally {
                fs.rmdirSync(link) //只拆連結, 不動目標
            }
            assert.ok(fs.existsSync(path.join(root, 'test', 'e2e-a.test.mjs')), '連結目標完好')
        })

    })

    describe('workDir、outDir(第 5 項)', function() {

        let root
        before(function() {
            root = mkRoot(2)
        })
        let M = (key, tail) => `runShardedE2e: invalid opt.${key}: must ${tail}`
        let bads = [
            [5, 'be a non-empty string'],
            ['', 'be a non-empty string'],
            [true, 'be a non-empty string'],
            [{}, 'be a non-empty string'],
            [[], 'be a non-empty string'],
            [NaN, 'be a non-empty string'],
            ['a\0b', 'not contain a NUL character'],
            ['   ', 'be a non-blank string'],
        ]

        it('[SN07] 給了而無效(非字串、空字串、純空白、含 NUL): 拋固定詞彙之錯誤、不回顯輸入值(修前靜默改用預設)', async function() {
            for (let key of ['workDir', 'outDir']) {
                for (let [bad, tail] of bads) {
                    let err = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {}, [key]: bad }).then(() => null, (e) => e)
                    assert.ok(err, `${key}=${show(bad)} 應拋錯`)
                    assert.strictEqual(err.message, M(key, tail), `${key}=${show(bad)}`)
                }
            }
        })

        it('[SN08] 實跑(非 plan)時亦於建立任何東西之前拋錯: 專案根下不出現 tmp', async function() {
            for (let key of ['workDir', 'outDir']) {
                for (let bad of [5, '', true]) {
                    await assert.rejects(runShardedE2e({ root, ports: [], availMemGb: 64, log: () => {}, [key]: bad }), { message: M(key, 'be a non-empty string') }, `${key}=${show(bad)}`)
                }
            }
            assert.strictEqual(fs.existsSync(path.join(root, 'tmp')), false, '未建立 tmp')
        })

        it('[SN09] 未給(undefined、null)用預設; 有效字串(相對者以 root 解析、絕對者原樣)照常使用', async function() {
            let base = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {} })
            assert.ok(base.outDir.startsWith(path.join(root, 'tmp', 'e2e-shards-out') + path.sep), base.outDir)
            for (let v of [undefined, null]) {
                let r = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {}, workDir: v, outDir: v })
                assert.ok(r.outDir.startsWith(path.join(root, 'tmp', 'e2e-shards-out') + path.sep), `outDir=${show(v)}: ${r.outDir}`)
            }
            let r2 = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {}, workDir: 'tmp/w-x', outDir: 'tmp/o-x' })
            assert.strictEqual(r2.outDir, path.join(root, 'tmp', 'o-x'))
            let abs = path.join(root, 'tmp', 'o-abs')
            let r3 = await runShardedE2e({ root, ports: [], plan: true, availMemGb: 64, log: () => {}, outDir: abs })
            assert.strictEqual(r3.outDir, abs)
        })

    })

})
