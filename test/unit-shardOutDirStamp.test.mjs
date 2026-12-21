import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import runShardedE2e from '../src/runShardedE2e.mjs'


//runShardedE2e 之預設輸出夾名(規格 sgud/rule/rulebook_shard.md S-O5; 主控排程第 846 項: 時間字串改由 wsemi nowms2strp 產生)
//<root>/tmp/e2e-shards-out/<本機時間 YYYYMMDD-HHmmss-SSS>。時區語意為「執行主機之本機時間」(供人對照主機時鐘找輸出夾),
//故各時區以 node 子行程之 env.TZ 指定並斷言 getTimezoneOffset 確已生效(Git Bash 之 TZ=區/城 不傳給原生程式, 不可用);
//期望值為手算之字面值, 不經被測碼之任何函數。一律 plan: true(回傳 outDir 後即返回, 不建立任何東西)。
//中介資料落 ./test/_tmp/shardOutDirStamp(gitignore), 測完刪除。
let fdTmp = path.resolve('./test/_tmp/shardOutDirStamp')
let CHILD = fileURLToPath(new URL('./tools/shardStampChild.mjs', import.meta.url))

//固定時刻: 個位數之月日時分秒與毫秒補零、往後跨年、閏日(跨月)、北美夏令時間起始、往前跨年(西半球)、紐約夏令時間結束之第二個 01:30
let NOWS = [
    '2026-03-05T04:03:02.005Z',
    '2026-12-31T16:00:00.000Z',
    '2028-02-29T23:59:59.999Z',
    '2026-03-08T07:00:00.000Z',
    '2027-01-01T00:00:00.007Z',
    '2026-11-01T06:30:00.000Z',
]

//各時區之期望值: [getTimezoneOffset, 本機時間字串]
let EXPECT = {
    'UTC': [
        [0, '20260305-040302-005'],
        [0, '20261231-160000-000'],
        [0, '20280229-235959-999'],
        [0, '20260308-070000-000'],
        [0, '20270101-000000-007'],
        [0, '20261101-063000-000'],
    ],
    'Asia/Taipei': [
        [-480, '20260305-120302-005'],
        [-480, '20270101-000000-000'],
        [-480, '20280301-075959-999'],
        [-480, '20260308-150000-000'],
        [-480, '20270101-080000-007'],
        [-480, '20261101-143000-000'],
    ],
    'America/New_York': [
        [300, '20260304-230302-005'],
        [300, '20261231-110000-000'],
        [300, '20280229-185959-999'],
        [240, '20260308-030000-000'],
        [300, '20261231-190000-007'],
        [300, '20261101-013000-000'],
    ],
    //負之非整點偏移(紐芬蘭 -3:30／夏令 -2:30)
    'America/St_Johns': [
        [210, '20260305-003302-005'],
        [210, '20261231-123000-000'],
        [210, '20280229-202959-999'],
        [150, '20260308-043000-000'],
        [210, '20261231-203000-007'],
        [210, '20261101-030000-000'],
    ],
    'Asia/Kathmandu': [
        [-345, '20260305-094802-005'],
        [-345, '20261231-214500-000'],
        [-345, '20280301-054459-999'],
        [-345, '20260308-124500-000'],
        [-345, '20270101-054500-007'],
        [-345, '20261101-121500-000'],
    ],
    'Pacific/Kiritimati': [
        [-840, '20260305-180302-005'],
        [-840, '20270101-060000-000'],
        [-840, '20280301-135959-999'],
        [-840, '20260308-210000-000'],
        [-840, '20270101-140000-007'],
        [-840, '20261101-203000-000'],
    ],
}


function mkRoot(name) {
    let root = path.join(fdTmp, name)
    fs.mkdirSync(path.join(root, 'test'), { recursive: true })
    fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), '')
    return root
}


function runChild(tz, root, nows) {
    let r = spawnSync(process.execPath, [CHILD], {
        env: { ...process.env, TZ: tz, STAMP_ROOT: root, STAMP_NOWS: JSON.stringify(nows) },
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
    })
    assert.strict.equal(r.status, 0, `子行程失敗(${tz}): ${r.error ? r.error.message : r.stderr}`)
    return JSON.parse(r.stdout)
}


//以 Intl 取得某時區之本機時間字串(獨立於被測碼所用之 Date 讀值方法)
function intlStamp(tz, ms) {
    let fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 })
    let p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
    return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}-${p.fractionalSecond}`
}


describe('runShardedE2e 之預設輸出夾名(排程第 846 項; S-O5)', function() {

    this.timeout(120000)

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    for (let [tz, rows] of Object.entries(EXPECT)) {
        it(`[S-O5] ${tz}: 本機時間 YYYYMMDD-HHmmss-SSS(補零、跨年、閏日、夏令起訖)`, function() {
            let got = runChild(tz, mkRoot('tz'), NOWS)
            assert.strict.deepStrictEqual(got.map((g) => g.offset), rows.map((r) => r[0]), '子行程之時區未如預期生效')
            assert.strict.deepStrictEqual(got.map((g) => g.rel), rows.map((r) => `tmp/e2e-shards-out/${r[1]}`))
        })
    }

    it('[S-O5] 鑑別前提: 各時區對同一時刻之期望值兩兩不同(取錯時區必被抓到)', function() {
        let vals = Object.values(EXPECT).map((rows) => rows[0][1])
        assert.strict.equal(new Set(vals).size, vals.length)
    })

    it('[S-O5] 年份小於 1000 補足四位(自寫版不補; 格式 YYYYMMDD 之四位年)', function() {
        let got = runChild('UTC', mkRoot('y50'), ['0050-03-04T05:06:07.008Z'])
        assert.strict.equal(got[0].offset, 0)
        assert.strict.equal(got[0].rel, 'tmp/e2e-shards-out/00500304-050607-008')
    })

    it('[S-O5] 不注入假時鐘: 取呼叫當下之本機時間(落在呼叫前後之間)', function() {
        let tz = 'Asia/Kathmandu'
        let [g] = runChild(tz, mkRoot('now'), [])
        let name = g.rel.replace('tmp/e2e-shards-out/', '')
        assert.ok(/^\d{8}-\d{6}-\d{3}$/.test(name), name)
        //字串為定寬之年月日時分秒毫秒, 字典序即時間序
        let lo = intlStamp(tz, g.t0)
        let hi = intlStamp(tz, g.t1)
        assert.ok(lo <= name && name <= hi, `${lo} <= ${name} <= ${hi}`)
    })

    it('[S-O5] outDir 為非空字串時原樣以專案根解析(不加時間字串); undefined、null 視為未給; 給了而非非空字串即拋錯(2026-12-21 起, 寫入目標不取預設)', async function() {
        let root = mkRoot('given')
        let run = async (outDir) => {
            let r = await runShardedE2e({ root, ports: [], availMemGb: 64, plan: true, log: () => {}, outDir })
            return path.relative(root, r.outDir).replace(/\\/g, '/')
        }
        assert.strict.equal(await run('my-out'), 'my-out')
        assert.strict.equal(await run(path.join(root, 'abs-out')), 'abs-out')
        for (let unset of [undefined, null]) {
            let rel = await run(unset)
            assert.ok(/^tmp\/e2e-shards-out\/\d{8}-\d{6}-\d{3}$/.test(rel), `${JSON.stringify(unset)} → ${rel}`)
        }
        //給了而無效: 寫入目標不悄悄改走預設位置(對應 DF-TE3), 訊息固定、不回顯輸入值
        for (let bad of ['', 0, 123, false, {}]) {
            await assert.rejects(() => run(bad), (err) => {
                assert.strict.equal(err.message, 'runShardedE2e: invalid opt.outDir: must be a non-empty string', JSON.stringify(bad))
                return true
            })
        }
    })

})
