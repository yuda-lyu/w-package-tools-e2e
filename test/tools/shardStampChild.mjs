import path from 'path'


//unit-shardOutDirStamp 之子行程: 於指定時區(父行程以 env.TZ 指定)與假時鐘下取得 runShardedE2e 之預設 outDir 名稱
//env: STAMP_ROOT(夾具專案根)、STAMP_NOWS(ISO時刻陣列之JSON; 逐一把無參數之 new Date() 固定為該時刻; 空陣列則以真時鐘跑一次)
//stdout: JSON陣列, 各元素 { now, offset(該時刻之getTimezoneOffset, 供父行程核對時區確已生效), rel(outDir相對root, '/'分隔), t0, t1 }

const RealDate = Date
let fixed = null

//固定「現在」: 無參數之 new Date()(現行之 dayjs 取現在經此)與 Date.now()(改經它取現在之等價寫法亦固定); 帶參數之 new Date(x) 不變
class FakeDate extends RealDate {
    constructor(...args) {
        super(...(args.length === 0 && fixed !== null ? [fixed] : args))
    }

    static now() {
        return fixed !== null ? fixed : RealDate.now()
    }
}
globalThis.Date = FakeDate

let { default: runShardedE2e } = await import('../../src/runShardedE2e.mjs')

let root = process.env.STAMP_ROOT
let nows = JSON.parse(process.env.STAMP_NOWS)
let out = []
for (let now of (nows.length > 0 ? nows : [null])) {
    fixed = now === null ? null : RealDate.parse(now)
    let t0 = RealDate.now()
    let r = await runShardedE2e({ root, ports: [], availMemGb: 64, plan: true, log: () => {} })
    let t1 = RealDate.now()
    out.push({
        now,
        offset: new RealDate(fixed === null ? t0 : fixed).getTimezoneOffset(),
        rel: path.relative(root, r.outDir).replace(/\\/g, '/'),
        t0,
        t1,
    })
}
process.stdout.write(JSON.stringify(out))
