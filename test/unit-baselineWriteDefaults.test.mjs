import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import writeBaselineIfChanged, { resolveKeepSame } from '../src/writeBaselineIfChanged.mjs'


//writeBaselineIfChanged / resolveKeepSame 之選項讀取細節(補強 unit-baselineWrite、unit-keepSame 之變異驗證存活項):
//  debug 警告之固定詞彙(各鍵之描述與預設值描述); env 須為物件才採用(null、數字視為未給而用 process.env); E2E_BASELINE_KEEP_MAXDIFF 溢位為 Infinity 者拒;
//  threshold 之界線(0 至 1 含邊界, 超出者取預設 0.1)以 1x1 像素之 pixelmatch 計數觀察; baselinePath 為連結(lstat 非檔案、stat 為檔案)時須跟進;
//  toCompare 以 (buf, baselinePath) 呼叫並 await; 寫檔以替身記錄, 不連網、不開瀏覽器; 暫存資料夾落 ./test/_tmp/baselineWriteDefaults, 測完刪除


let fdTmp = path.resolve('./test/_tmp/baselineWriteDefaults')
let P = (name) => `[w-package-tools-e2e ${name}] `
let FN = (name) => `w-package-tools-e2e ${name}`

//1 列像素之 PNG(px 為 [r, g, b] 之陣列)
let png = (px) => {
    let p = new PNG({ width: px.length, height: 1 })
    px.forEach((c, i) => {
        p.data[i * 4] = c[0]
        p.data[i * 4 + 1] = c[1]
        p.data[i * 4 + 2] = c[2]
        p.data[i * 4 + 3] = 255
    })
    return PNG.sync.write(p)
}
let MOD_A = [[200, 200, 200]] //與 MOD_B 之色差適中: pixelmatch 於 threshold 0.1 不計, 於 threshold 0 計為 1
let MOD_B = [[230, 200, 200]]
let BLACK = [[40, 40, 40]] //與白之色差極大(OKLab HyAB 距離介於 0.5 與 0.9 之間): 於 threshold 0.1 至 0.5 計為 1, 於 threshold 0.9 與 1 不計(pixelmatch 8: threshold 為 OKLab HyAB 距離之上限, 1 為黑對白; 純黑對白於 threshold 1 因浮點仍計為 1, 故不用)
let WHITE = [[255, 255, 255]]

let writes = []
let writeFile = (p, b) => {
    writes.push([p, b])
}


describe('writeBaselineIfChanged 選項讀取細節(補強)', function() {

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })
    beforeEach(function() {
        getOptReader.resetWarned()
        writes.length = 0
    })
    after(function() {
        getOptReader.resetWarned()
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //寫出基準圖並回傳其路徑
    let mkBase = (name, px) => {
        let fp = path.join(fdTmp, name)
        fs.writeFileSync(fp, png(px))
        return fp
    }

    it('[BD01] debug:true 時各鍵無效之警告: 固定詞彙, 含該鍵之描述與預設值之描述(transient、toCompare、threshold、writeFile、env、keepSame), 並帶 { fn, reason, key }', async function() {
        let logs = []
        let funLog = (m, info) => logs.push([m, info])
        let out = path.join(fdTmp, 'bd01-out.png')
        await writeBaselineIfChanged(png(BLACK), path.join(fdTmp, 'bd01.png'), { outPath: out, transient: 5, toCompare: 5, threshold: 7, writeFile: 'x', keepSame: 'x', env: 5, debug: true, funLog })
        assert.strict.ok(fs.existsSync(out), 'writeFile 無效取預設 writeBaselineFile 而寫出')
        let fn = FN('writeBaselineIfChanged')
        let M = (s) => `${P('writeBaselineIfChanged')}${s}`
        assert.strict.deepStrictEqual(logs, [
            [M('invalid opt.transient: must be a boolean, using default false'), { fn, reason: 'invalid', key: 'transient' }],
            [M('invalid opt.toCompare: must be a function, using default null'), { fn, reason: 'invalid', key: 'toCompare' }],
            [M('invalid opt.threshold: must be a number from 0 to 1, using default 0.1'), { fn, reason: 'invalid', key: 'threshold' }],
            [M('invalid opt.writeFile: must be a function, using default writeBaselineFile'), { fn, reason: 'invalid', key: 'writeFile' }],
            [M('invalid opt.env: must be an object, using default process.env'), { fn, reason: 'invalid', key: 'env' }],
            [M('invalid opt.keepSame: must be a boolean, using default the environment variable E2E_BASELINE_KEEP_SAME'), { fn, reason: 'invalid', key: 'keepSame' }],
        ])
    })

    it('[BD02] resolveKeepSame 之 debug 警告: maxDiffPixels 無效之固定詞彙; keepMaxDiff 未給且 env 未設時取 maxDiffPixels(預設 100)', function() {
        let logs = []
        let funLog = (m, info) => logs.push([m, info])
        let r = resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: 'x', debug: true, funLog })
        assert.strict.deepStrictEqual(r, { keepSame: true, keepMaxDiff: 100 })
        assert.strict.deepStrictEqual(logs, [[`${P('resolveKeepSame')}invalid opt.maxDiffPixels: must be a non-negative integer, using default 100`, { fn: FN('resolveKeepSame'), reason: 'invalid', key: 'maxDiffPixels' }]])
        assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: 7 }), { keepSame: true, keepMaxDiff: 7 })
        assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: '0' }), { keepSame: true, keepMaxDiff: 0 })
    })

    it('[BD03] opt.env 為物件才採用(取其 E2E_BASELINE_KEEP_SAME、E2E_BASELINE_KEEP_MAXDIFF); null、數字、字串視為未給而用 process.env', function() {
        assert.strict.deepStrictEqual(resolveKeepSame({ env: { E2E_BASELINE_KEEP_SAME: '1', E2E_BASELINE_KEEP_MAXDIFF: '5' } }), { keepSame: true, keepMaxDiff: 5 })
        assert.strict.deepStrictEqual(resolveKeepSame({ env: { E2E_BASELINE_KEEP_SAME: '1', E2E_BASELINE_KEEP_MAXDIFF: ' 7 ' } }), { keepSame: true, keepMaxDiff: 7 })
        assert.strict.deepStrictEqual(resolveKeepSame({ env: { E2E_BASELINE_KEEP_SAME: '0' } }), { keepSame: false, keepMaxDiff: null })
        let orig = process.env.E2E_BASELINE_KEEP_SAME
        let origMax = process.env.E2E_BASELINE_KEEP_MAXDIFF
        process.env.E2E_BASELINE_KEEP_SAME = '1'
        process.env.E2E_BASELINE_KEEP_MAXDIFF = '3'
        try {
            for (let bad of [null, 5, 'abc', true, undefined]) {
                assert.strict.deepStrictEqual(resolveKeepSame({ env: bad }), { keepSame: true, keepMaxDiff: 3 }, `env=${JSON.stringify(bad)} 視為未給而用 process.env`)
            }
            assert.strict.deepStrictEqual(resolveKeepSame({ env: { E2E_BASELINE_KEEP_SAME: '0' } }), { keepSame: false, keepMaxDiff: null }, '給了物件即以其為準, 不退回 process.env')
        }
        finally {
            for (let [k, v] of [['E2E_BASELINE_KEEP_SAME', orig], ['E2E_BASELINE_KEEP_MAXDIFF', origMax]]) {
                if (v === undefined) {
                    delete process.env[k]
                }
                else {
                    process.env[k] = v
                }
            }
        }
    })

    it('[BD04] E2E_BASELINE_KEEP_MAXDIFF 為位數過多而溢位為 Infinity 之數字字串: 拋固定訊息 invalid opt.keepMaxDiff; 合法之整數字串(含 0)轉為數字', function() {
        for (let [raw, exp] of [['0', 0], ['5', 5], ['  12 ', 12], ['9'.repeat(15), 999999999999999]]) {
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: { E2E_BASELINE_KEEP_MAXDIFF: raw } }), { keepSame: true, keepMaxDiff: exp }, raw)
        }
        assert.strict.throws(() => resolveKeepSame({ keepSame: true, env: { E2E_BASELINE_KEEP_MAXDIFF: '9'.repeat(400) } }), (e) => {
            assert.strict.deepStrictEqual(e.message, 'invalid opt.keepMaxDiff: must be a non-negative integer')
            return true
        })
        assert.strict.throws(() => resolveKeepSame({ keepSame: true, env: { E2E_BASELINE_KEEP_MAXDIFF: '-1' } }), (e) => {
            assert.strict.deepStrictEqual(e.message, 'invalid E2E_BASELINE_KEEP_MAXDIFF: must be a non-negative integer')
            return true
        })
    })

    it('[BD05] threshold 之界線: 0 與 1 為有效(含邊界, 轉換後交給 pixelmatch), 負數、超過 1、NaN 取預設 0.1; 以 1x1 像素之計數觀察(適中色差:0.1 不計、0 計為 1; 極大色差:0.1 計為 1、1 不計)', async function() {
        let run = async (a, b, threshold) => {
            let fp = mkBase('bd05-base.png', a)
            let opt = { keepSame: true, keepMaxDiff: 0, env: {}, writeFile }
            if (threshold !== undefined) {
                opt.threshold = threshold
            }
            return (await writeBaselineIfChanged(png(b), fp, opt)).reason
        }
        let ZERO = 'rgbaDiff(diff=0px)'
        let ONE = 'diff=1px'
        //適中色差(MOD): 0.1 與其他合法大者不計, 0 計為 1
        assert.strict.deepStrictEqual(await run(MOD_A, MOD_B), ZERO, '未給 → 預設 0.1')
        assert.strict.deepStrictEqual(await run(MOD_A, MOD_B, 0), ONE, 'threshold 0 有效(含下界)')
        assert.strict.deepStrictEqual(await run(MOD_A, MOD_B, '0'), ONE, '數字字串 0')
        assert.strict.deepStrictEqual(await run(MOD_A, MOD_B, 0.5), ZERO)
        //極大色差(BW): 0.1 計為 1, 1 不計(含上界)
        assert.strict.deepStrictEqual(await run(WHITE, BLACK), ONE, '未給 → 預設 0.1')
        assert.strict.deepStrictEqual(await run(WHITE, BLACK, 1), ZERO, 'threshold 1 有效(含上界)')
        assert.strict.deepStrictEqual(await run(WHITE, BLACK, '1'), ZERO, '數字字串 1')
        //超出界線: 取預設 0.1(極大色差仍計為 1; 若被誤收為有效, 其平方放大使之不計)
        for (let bad of [-1, -0.5, 1.5, 2, 7, NaN, Infinity, 'abc', true]) {
            assert.strict.deepStrictEqual(await run(WHITE, BLACK, bad), ONE, `threshold=${String(bad)} 取預設`)
        }
        //超出界線之下界另以適中色差驗: 若 0 以下被收為有效(0 或負), 適中色差會計為 1
        for (let bad of [-1, -0.001]) {
            assert.strict.deepStrictEqual(await run(MOD_A, MOD_B, bad), ZERO, `threshold=${String(bad)} 取預設`)
        }
    })

    it('[BD06] baselinePath 為連結(lstat 判非檔案、stat 判為檔案)時跟進連結而視為存在: 比對結果為 same, 不當成 missing 而寫; 懸空或非檔案者仍為 missing', async function() {
        //本機無法建立符號連結(Windows 需權限), 暫換 fs.lstatSync 讓該路徑看起來是連結, fs.statSync 取其所指之真實檔案
        let fp = mkBase('bd06-base.png', MOD_A)
        let origLstat = fs.lstatSync
        fs.lstatSync = (p, ...a) => (path.resolve(String(p)) === path.resolve(fp)
            ? { isFile: () => false, isSymbolicLink: () => true, isDirectory: () => false, size: 1 }
            : origLstat(p, ...a))
        let r
        try {
            r = await writeBaselineIfChanged(png(MOD_A), fp, { keepSame: true, keepMaxDiff: 0, env: {}, writeFile })
        }
        finally {
            fs.lstatSync = origLstat
        }
        assert.strict.deepStrictEqual(r, { written: false, reason: 'same', numDiff: 0 })
        assert.strict.deepStrictEqual(writes, [])
        //不存在者 missing
        let r2 = await writeBaselineIfChanged(png(MOD_A), path.join(fdTmp, 'bd06-none.png'), { keepSame: true, keepMaxDiff: 0, env: {}, writeFile })
        assert.strict.deepStrictEqual([r2.written, r2.reason, writes.length], [true, 'missing', 1])
    })

    it('[BD07] toCompare 以 (當次截圖, 標準圖路徑) 呼叫並 await 其結果; 其結果非 Buffer 拋固定訊息; outPath 未給、null 為 baselinePath, 給了(有效之路徑字串)即原樣交寫檔函數(無效者於入口即拒, 見 unit-baselineWrite 之 [BW19])', async function() {
        let fp = mkBase('bd07-base.png', MOD_A)
        let cur = png(MOD_A)
        let seen = []
        let toCompare = async (b, p) => {
            seen.push([b, p])
            await new Promise((resolve) => setTimeout(resolve, 5))
            return png(MOD_A)
        }
        let r = await writeBaselineIfChanged(cur, fp, { keepSame: true, keepMaxDiff: 0, env: {}, writeFile, toCompare })
        assert.strict.deepStrictEqual(r, { written: false, reason: 'same', numDiff: 0 })
        assert.strict.deepStrictEqual(seen.length, 1)
        assert.strict.ok(seen[0][0] === cur, '第一個引數為當次截圖本身')
        assert.strict.deepStrictEqual(seen[0][1], fp, '第二個引數為標準圖路徑')
        await assert.strict.rejects(writeBaselineIfChanged(cur, fp, { keepSame: true, keepMaxDiff: 0, env: {}, writeFile, toCompare: async () => 'notbuf' }), (e) => {
            assert.strict.deepStrictEqual(e.message, 'writeBaselineIfChanged: invalid opt.toCompare: must be a function returning a Buffer of a PNG')
            return true
        })
        //outPath
        for (let o of [undefined, null]) {
            writes.length = 0
            await writeBaselineIfChanged(cur, fp, { env: {}, writeFile, outPath: o })
            assert.strict.deepStrictEqual(writes.map((w) => w[0]), [fp], `outPath=${String(o)} 為 baselinePath`)
        }
        writes.length = 0
        let other = path.join(fdTmp, 'bd07-other.png')
        await writeBaselineIfChanged(cur, fp, { env: {}, writeFile, outPath: other })
        assert.strict.deepStrictEqual(writes.map((w) => w[0]), [other], 'outPath 給了(有效之路徑字串)即原樣交寫檔函數')
    })

})
