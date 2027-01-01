import fs from 'fs'
import path from 'path'
import assert from 'assert'
import crypto from 'crypto'
import { spawn, spawnSync, execFileSync } from 'child_process'
import { fileURLToPath } from 'url'
import { PNG } from 'pngjs'
import assertBaselineMatch from '../src/assertBaselineMatch.mjs'
import createBaselineCollector from '../src/createBaselineCollector.mjs'
import reviewPendingShots from '../src/reviewPendingShots.mjs'
import acceptPendingShots from '../src/acceptPendingShots.mjs'


//收集模式之審查與採用工具(Gitea issue #19 第1項之 3)之單元測試: 分類(SAME/NOISE/CHANGED/SIZE/MISSING)、取最新、案例清單之帶出、
//採用只處理明列標籤且先全部驗證(另因錯誤失敗、證據過期、無路徑皆拒收)、CLI 未給 --accept 不改寫任何標準圖; 中介資料落 ./test/_tmp/reviewPending, 測完刪除


let fdTmp = path.resolve('./test/_tmp/reviewPending')
let fdPending = path.join(fdTmp, 'testPending')
let fdPics = path.join(fdTmp, 'pics')
let tool = fileURLToPath(new URL('../tools/reviewPending.mjs', import.meta.url))

function png(w, h, dots = 0, bg = 250) {
    let p = new PNG({ width: w, height: h })
    for (let i = 0; i < w * h; i++) {
        p.data[i * 4] = bg
        p.data[i * 4 + 1] = bg
        p.data[i * 4 + 2] = bg
        p.data[i * 4 + 3] = 255
    }
    for (let k = 0; k < dots; k++) {
        let x = 10 + (k % 100) * 2
        let y = 10 + Math.floor(k / 100) * 3
        let i = (y * w + x) * 4
        p.data[i] = 0
        p.data[i + 1] = 0
        p.data[i + 2] = 0
    }
    return PNG.sync.write(p)
}

let BASE = png(300, 200)
let picOf = (k) => path.join(fdPics, `${k}.png`)

//標準圖目錄之 sha256 快照(證明未改寫)
function snap() {
    let r = {}
    if (!fs.existsSync(fdPics)) {
        return r
    }
    for (let f of fs.readdirSync(fdPics).sort()) {
        let fp = path.join(fdPics, f)
        r[f] = [crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex'), fs.statSync(fp).mtimeMs]
    }
    return r
}

//以收集模式之真實流程產生證據: 案例 A(不符 chg、缺 miss、尺寸 size、同一標籤先後兩組之 twice), 案例 B(另因語意錯誤失敗之 bad), 非收集之 legacy
async function makeEvidence() {
    fs.rmSync(fdTmp, { recursive: true, force: true })
    fs.mkdirSync(fdPics, { recursive: true })
    for (let k of ['chg', 'size', 'bad', 'legacy', 'twice']) {
        fs.writeFileSync(picOf(k), BASE)
    }
    let abm = (buf, k) => assertBaselineMatch(buf, path.relative(process.cwd(), picOf(k)), k, { pendingDir: fdPending })
    let a = createBaselineCollector({ caseKey: 'flow-eng-E2E-001', enabled: true, log: () => {} })
    await assert.rejects(a.run(async () => {
        abm(png(300, 200, 150), 'chg')
        abm(BASE, 'miss')
        abm(png(320, 200), 'size')
        abm(png(300, 200, 150), 'twice')
        await new Promise((resolve) => setTimeout(resolve, 5))
        abm(png(300, 200, 300), 'twice')
    }), /×5\/5/)
    let b = createBaselineCollector({ caseKey: 'flow-eng-E2E-002', enabled: true, log: () => {} })
    await assert.rejects(b.run(async () => {
        abm(png(300, 200, 150), 'bad')
        throw new Error('語意: 應顯示 3 列')
    }), /語意/)
    assert.throws(() => abm(png(300, 200, 150), 'legacy'), /截圖與標準圖不一致/)
}

//以收集模式之真實流程產生證據: kv 為 { 標籤: [標準圖路徑, 圖] }; 標準圖不存在者為缺標準圖, 已存在而不同者為不符
async function collect(kv) {
    let col = createBaselineCollector({ caseKey: 'flow-eng-E2E-006', enabled: true, log: () => {} })
    await assert.rejects(col.run(async () => {
        for (let [k, [fp, buf]] of Object.entries(kv)) {
            assertBaselineMatch(buf, fp, k, { pendingDir: fdPending })
        }
    }), new RegExp(`×${Object.keys(kv).length}/${Object.keys(kv).length}`))
}
let imgA = png(300, 200, 150)
let imgB = png(300, 200, 170)
let imgC = png(300, 200, 190)

//資料夾內全部項目(含暫名檔與空資料夾)之快照: 檔案記內容雜湊與修改時間
function tree(fd) {
    let r = {}
    for (let f of fs.readdirSync(fd, { recursive: true }).sort()) {
        let st = fs.lstatSync(path.join(fd, f))
        r[f] = st.isFile() ? [crypto.createHash('sha256').update(fs.readFileSync(path.join(fd, f))).digest('hex'), st.mtimeMs] : 'dir'
    }
    return r
}


describe('reviewPendingShots／acceptPendingShots／tools/reviewPending.mjs', function() {

    beforeEach(async function() {
        await makeEvidence()
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    it('[R01] 分類與帶出: 各標籤取最新一組; CHANGED 附差異外框; 缺標準圖為 MISSING; 案例清單帶出 caseKey／outcome／標準圖路徑; 另因錯誤失敗與非收集之證據不可採用', async function() {
        let before = snap()
        let rs = await reviewPendingShots({ pendingDir: fdPending })
        let brief = rs.map((r) => [r.label, r.cls, r.numDiff, r.caseKey, r.outcome, r.acceptable])
        assert.strict.deepStrictEqual(brief, [
            ['bad', 'CHANGED', 150, 'flow-eng-E2E-002', 'failed', false],
            ['chg', 'CHANGED', 150, 'flow-eng-E2E-001', 'mismatch', true],
            ['legacy', 'CHANGED', 150, null, null, false],
            ['miss', 'MISSING', null, 'flow-eng-E2E-001', 'mismatch', true],
            ['size', 'SIZE', null, 'flow-eng-E2E-001', 'mismatch', true],
            ['twice', 'CHANGED', 300, 'flow-eng-E2E-001', 'mismatch', true],
        ])
        let chg = rs.find((r) => r.label === 'chg')
        assert.strict.deepStrictEqual(chg.box, { x: 10, y: 10, w: 199, h: 4 })
        assert.strict.equal(path.resolve(chg.baselinePath), picOf('chg'))
        //證據三聯組之路徑: 存在者為其檔, 不存在者為 null(缺標準圖者只有當次截圖)
        assert.strict.deepStrictEqual(['chg', 'miss'].map((label) => {
            let r = rs.find((v) => v.label === label)
            return [r.capturePath, r.baselineCopyPath, r.diffPath].map((p) => p && p.slice(r.stem.length))
        }), [['__capture.png', '__baseline.png', '__diff.png'], ['__capture.png', null, null]])
        assert.strict.deepStrictEqual(snap(), before)
        //labels 篩選、容差放寬即改判 NOISE、RGBA 相同為 SAME
        let rs2 = await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'], maxDiffPixels: 200 })
        assert.strict.deepStrictEqual(rs2.map((r) => [r.label, r.cls]), [['chg', 'NOISE']])
        let stem = rs2[0].stem
        fs.copyFileSync(`${stem}__baseline.png`, `${stem}__capture.png`)
        assert.strict.equal((await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'] }))[0].cls, 'SAME')
        assert.strict.deepStrictEqual(await reviewPendingShots({ pendingDir: path.join(fdTmp, 'none') }), [])
    })

    it('[R02] cropDir: CHANGED 者寫並排裁圖(左標準圖、右當次截圖, 差異外框外擴 margin)', async function() {
        let fdCrop = path.join(fdTmp, 'crops')
        let rs = await reviewPendingShots({ pendingDir: fdPending, labels: ['chg', 'miss'], cropDir: fdCrop, margin: 5 })
        let chg = rs.find((r) => r.label === 'chg')
        let side = PNG.sync.read(fs.readFileSync(chg.sidePath))
        //外框 199x4 外擴 5 → 209x14, 並排加間隔 8
        assert.strict.deepStrictEqual([side.width, side.height], [209 * 2 + 8, 14])
        assert.strict.equal(rs.find((r) => r.label === 'miss').sidePath, null)
        assert.strict.deepStrictEqual(fs.readdirSync(fdCrop), ['chg__side.png'])
    })

    it('[R03] acceptPendingShots: 未指定標籤即拋錯; 任一標籤不合格(無證據／另因錯誤失敗／非收集無路徑)即全部不採用', async function() {
        let before = snap()
        for (let labels of [undefined, [], [''], 'chg']) {
            await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels }), { message: 'acceptPendingShots: invalid opt.labels: must be a non-empty array of non-empty strings' })
        }
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['chg', 'nope'] }), /nope: .+內無此標籤之證據/)
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['chg', 'bad'] }), /bad: 所屬案例 flow-eng-E2E-002 另因錯誤失敗/)
        //無案例清單之證據: 未明示 legacy 即拒收(即使給了 pathOf; 複審 G7); 明示 legacy 而無 pathOf 亦拒收
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['legacy'], pathOf: (l) => picOf(l) }), /legacy: 無案例清單\(無法證實其案例結局\)/)
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['legacy'], legacy: true }), /legacy: 無案例清單可取標準圖路徑/)
        assert.strict.deepStrictEqual(snap(), before)
    })

    it('[R04] acceptPendingShots: 證據過期(正式標準圖已改寫, 或缺標準圖之證據而正式圖已出現)即拒收; dryRun 只回預定清單不寫', async function() {
        fs.writeFileSync(picOf('chg'), png(300, 200, 7))
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['chg'] }), /chg: 正式標準圖 .+已與證據中之標準圖副本不同\(證據過期\)/)
        fs.writeFileSync(picOf('miss'), BASE)
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['miss'] }), /miss: 證據為缺標準圖，但 .+現已存在\(證據過期\)/)
        fs.rmSync(picOf('miss'))
        let before = snap()
        let plan = await acceptPendingShots({ pendingDir: fdPending, labels: ['size', 'miss'], dryRun: true })
        assert.strict.deepStrictEqual(plan.map((p) => [p.label, p.cls, p.to]), [['size', 'SIZE', picOf('size')], ['miss', 'MISSING', picOf('miss')]])
        assert.strict.deepStrictEqual(snap(), before)
    })

    it('[R05] acceptPendingShots: 只把明列標籤之最新 capture 複製為正式標準圖(含缺標準圖者新建); 未列者不動; 非收集證據可以 pathOf 指定路徑', async function() {
        let logs = []
        let before = snap()
        let done = await acceptPendingShots({ pendingDir: fdPending, labels: ['twice', 'miss'], log: (s) => logs.push(s) })
        assert.strict.deepStrictEqual(done.map((p) => p.label), ['twice', 'miss'])
        assert.ok(fs.readFileSync(picOf('twice')).equals(png(300, 200, 300)))
        assert.ok(fs.readFileSync(picOf('miss')).equals(BASE))
        let after = snap()
        for (let k of ['bad.png', 'chg.png', 'legacy.png', 'size.png']) {
            assert.strict.deepStrictEqual(after[k], before[k])
        }
        assert.strict.equal(logs.length, 2)
        assert.match(logs[0], /^\[accept\] twice \(CHANGED\) → .+twice\.png$/)
        await acceptPendingShots({ pendingDir: fdPending, labels: ['legacy'], legacy: true, pathOf: (l) => picOf(l), log: null })
        assert.ok(fs.readFileSync(picOf('legacy')).equals(png(300, 200, 150)))
    })

    it('[R06] CLI: 未給 --accept 只審查(印分類、寫 --json)不改寫任何標準圖; --accept 不合格者離開碼 1 且一張都不寫; 合格者只寫明列者; 不明參數離開碼 2', function() {
        let before = snap()
        let fpJson = path.join(fdTmp, 'review.json')
        let r = spawnSync(process.execPath, [tool, '--pending', fdPending, '--json', fpJson], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r.status, 0, r.stderr)
        assert.match(r.stdout, /\[review-pending\] .+: 6 個標籤 CHANGED=4 MISSING=1 SIZE=1/)
        assert.match(r.stdout, /CHANGED {2}bad diff=150px box=10,10,199x4 case=flow-eng-E2E-002\(failed\) 不可採用/)
        assert.strict.equal(JSON.parse(fs.readFileSync(fpJson, 'utf8')).length, 6)
        assert.strict.deepStrictEqual(snap(), before)
        let r1 = spawnSync(process.execPath, [tool, '--pending', fdPending, '--accept', 'chg,bad'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r1.status, 1)
        assert.match(r1.stderr, /未採用任何截圖/)
        assert.strict.deepStrictEqual(snap(), before)
        let rd = spawnSync(process.execPath, [tool, '--pending', fdPending, '--accept', 'chg', '--dry-run'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(rd.status, 0, rd.stderr)
        assert.match(rd.stdout, /\[accept-dry-run\] chg \(CHANGED\) → /)
        assert.strict.deepStrictEqual(snap(), before)
        let r2 = spawnSync(process.execPath, [tool, '--pending', fdPending, '--accept', 'chg'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r2.status, 0, r2.stderr)
        let after = snap()
        assert.notDeepStrictEqual(after['chg.png'], before['chg.png'])
        delete after['chg.png']
        delete before['chg.png']
        assert.strict.deepStrictEqual(after, before)
        let r3 = spawnSync(process.execPath, [tool, '--bogus'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r3.status, 2)
        let r4 = spawnSync(process.execPath, [tool, '--accept'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r4.status, 2)
        let r5 = spawnSync(process.execPath, [tool, '--pending', fdPending, '--since', 'not-a-time'], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r5.status, 2)
        assert.ok(r5.stderr.startsWith('reviewPendingShots: invalid opt.since: must be a Date, a number of milliseconds or a date string\nusage: '), r5.stderr) //V19 固定詞彙, 其後接用法列
        assert.ok(!r5.stderr.includes('not-a-time'), '不回顯輸入值')
    })

    it('[R08] 多個標籤指向同一標準圖即全部不採用(外審 F15)', async function() {
        let col = createBaselineCollector({ caseKey: 'flow-eng-E2E-003', enabled: true, log: () => {} })
        await assert.rejects(col.run(async () => {
            assertBaselineMatch(png(300, 200, 150), picOf('legacy'), 'dupA', { pendingDir: fdPending })
            assertBaselineMatch(png(300, 200, 170), picOf('legacy'), 'dupB', { pendingDir: fdPending })
        }), /×2\/2/)
        let before = snap()
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['dupA', 'dupB'] }), /dupB: 與 dupA 指向同一標準圖/)
        assert.strict.deepStrictEqual(snap(), before)
    })

    it('[R09] 證據之 capture 不是可解碼之 PNG 即拒收(外審 F17)', async function() {
        let r = (await reviewPendingShots({ pendingDir: fdPending, labels: ['miss'] }))[0]
        fs.writeFileSync(r.capturePath, 'not a png')
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['miss'] }), /miss: 證據之 capture 不是可解碼之 PNG/)
        assert.strict.equal(fs.existsSync(picOf('miss')), false)
    })

    it('[R10] 相對標準圖路徑以比對時之工作目錄解析(自他目錄執行 CLI 仍寫回原處); --root 明給者以之(外審 F18)', function() {
        let fdOther = path.join(fdTmp, 'other')
        fs.mkdirSync(fdOther, { recursive: true })
        let r = spawnSync(process.execPath, [tool, '--pending', fdPending, '--accept', 'miss'], { encoding: 'utf8', cwd: fdOther, windowsHide: true })
        assert.strict.equal(r.status, 0, r.stderr)
        assert.strict.equal(fs.existsSync(picOf('miss')), true)
        assert.strict.equal(fs.existsSync(path.join(fdOther, path.relative(process.cwd(), picOf('miss')))), false)
        fs.rmSync(picOf('miss'))
        let r2 = spawnSync(process.execPath, [tool, '--pending', fdPending, '--accept', 'miss', '--root', fdOther], { encoding: 'utf8', windowsHide: true })
        assert.strict.equal(r2.status, 0, r2.stderr)
        assert.strict.equal(fs.existsSync(path.join(fdOther, path.relative(process.cwd(), picOf('miss')))), true)
        assert.strict.equal(fs.existsSync(picOf('miss')), false)
    })

    it('[R10b] pathOf 回傳相對路徑時亦以 root 解析(legacy 證據)', async function() {
        let fdRoot = path.join(fdTmp, 'root2')
        //目標須仍與證據中之標準圖副本相同(過期檢查)
        fs.mkdirSync(path.join(fdRoot, 'pics'), { recursive: true })
        fs.writeFileSync(path.join(fdRoot, 'pics', 'legacy.png'), BASE)
        await acceptPendingShots({ pendingDir: fdPending, labels: ['legacy'], legacy: true, root: fdRoot, pathOf: (l) => `pics/${l}.png`, log: null })
        assert.ok(fs.readFileSync(path.join(fdRoot, 'pics', 'legacy.png')).equals(png(300, 200, 150)))
    })

    it('[R13] 跨目錄同名證據(同標籤同毫秒)以完整證據路徑對應清單紀錄, 取各自之 cwd(複審 G8)', async function() {
        let ts = '2026-09-27_12-34-56-789'
        let mk = (dir) => {
            fs.mkdirSync(dir, { recursive: true })
            fs.writeFileSync(path.join(dir, `x__${ts}__capture.png`), BASE)
            return path.join(dir, `x__${ts}`)
        }
        let p1 = path.join(fdTmp, 'cwdA', 'pend')
        let p2 = path.join(fdTmp, 'cwdB', 'pend')
        let s1 = mk(p1)
        let s2 = mk(p2)
        let cwdA = path.join(fdTmp, 'cwdA')
        let cwdB = path.join(fdTmp, 'cwdB')
        let recs = [
            { label: 'x', status: 'missing', baselinePath: 'pics/x.png', cwd: cwdA, stem: path.relative(cwdA, s1) },
            { label: 'x', status: 'missing', baselinePath: 'pics/x.png', cwd: cwdB, stem: path.relative(cwdB, s2) },
        ]
        for (let d of [p1, p2]) {
            fs.writeFileSync(path.join(d, `case__${ts}__collect.json`), JSON.stringify({ caseKey: 'case', outcome: 'mismatch', error: null, cwd: cwdA, records: recs }))
        }
        let r = (await reviewPendingShots({ pendingDir: p2 }))[0]
        assert.strict.deepStrictEqual([r.cwd, r.conflict, r.acceptable], [cwdB, false, true])
        if (process.platform === 'win32') { //Windows 之路徑不分大小寫: 所給證據目錄之大小寫與清單所記者不同仍對應到同一筆
            let rr = (await reviewPendingShots({ pendingDir: p2.toUpperCase() }))[0]
            assert.strict.deepStrictEqual([rr.cwd, rr.conflict, rr.acceptable], [cwdB, false, true])
        }
        await acceptPendingShots({ pendingDir: p2, labels: ['x'], log: null })
        assert.strict.deepStrictEqual([fs.existsSync(path.join(cwdB, 'pics', 'x.png')), fs.existsSync(path.join(cwdA, 'pics', 'x.png'))], [true, false])
    })

    it('[R14] 同一目的地之別名(junction、大小寫)亦視為同一, 全部不採用(複審 G9)', async function() {
        let real = path.join(fdTmp, 'realPics')
        let alias = path.join(fdTmp, 'aliasPics')
        fs.mkdirSync(real, { recursive: true })
        fs.symlinkSync(real, alias, 'junction')
        try {
            let col = createBaselineCollector({ caseKey: 'flow-eng-E2E-004', enabled: true, log: () => {} })
            await assert.rejects(col.run(async () => {
                assertBaselineMatch(BASE, path.join(real, 'j.png'), 'jA', { pendingDir: fdPending })
                assertBaselineMatch(png(300, 200, 150), path.join(alias, 'j.png'), 'jB', { pendingDir: fdPending })
                assertBaselineMatch(png(300, 200, 170), path.join(real, 'J.PNG'), 'jC', { pendingDir: fdPending })
            }), /×3\/3/)
            await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['jA', 'jB'] }), /jB: 與 jA 指向同一標準圖/)
            if (process.platform === 'win32') {
                await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['jA', 'jC'] }), /jC: 與 jA 指向同一標準圖/)
            }
            assert.strict.equal(fs.existsSync(path.join(real, 'j.png')), false)
            //既有標準圖經 junction 之別名: 以檔案身分判定為同一
            fs.writeFileSync(path.join(real, 'k.png'), BASE)
            let col2 = createBaselineCollector({ caseKey: 'flow-eng-E2E-005', enabled: true, log: () => {} })
            await assert.rejects(col2.run(async () => {
                assertBaselineMatch(png(300, 200, 150), path.join(real, 'k.png'), 'kA', { pendingDir: fdPending })
                assertBaselineMatch(png(300, 200, 170), path.join(alias, 'k.png'), 'kB', { pendingDir: fdPending })
            }), /×2\/2/)
            await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['kA', 'kB'] }), /kB: 與 kA 指向同一標準圖/)
            assert.ok(fs.readFileSync(path.join(real, 'k.png')).equals(BASE))
        }
        finally {
            fs.rmdirSync(alias)
        }
    })

    it('[R14c] 尚不存在之標準圖, 其名稱只差大小寫(含詞尾之希臘字母 Σ 與 σ)者於 Windows 為同一檔: 視為同一而全部不採用; 為另一張之上層資料夾者亦然', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let col = createBaselineCollector({ caseKey: 'flow-eng-E2E-006', enabled: true, log: () => {} })
        await assert.rejects(col.run(async () => {
            assertBaselineMatch(BASE, path.join(fdPics, '\u0391\u03a3_x.png'), 'sA', { pendingDir: fdPending })
            assertBaselineMatch(png(300, 200, 150), path.join(fdPics, '\u03b1\u03c3_x.png'), 'sB', { pendingDir: fdPending })
            assertBaselineMatch(png(300, 200, 170), path.join(fdPics, '\u03b1\u03c3_x.png', 'in.png'), 'sC', { pendingDir: fdPending })
        }), /×3\/3/)
        let before = snap()
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['sA', 'sB'], log: null }), /未採用任何截圖:\n {2}- sB: 與 sA 指向同一標準圖/)
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['sA', 'sC'], log: null }), /未採用任何截圖:\n {2}- sC: /)
        assert.strict.deepStrictEqual(snap(), before, '未改寫任何標準圖')
    })

    it('[R14b] 已存在之標準圖互為硬連結者視為同一(以檔案身分判定, 實際位置之字串不同), 不分先後皆拒收且不改寫(帳本 §8.2 規則 25)', async function() {
        let h1 = path.join(fdPics, 'h1.png')
        let h2 = path.join(fdPics, 'h2.png')
        fs.writeFileSync(h1, BASE)
        fs.linkSync(h1, h2)
        let col = createBaselineCollector({ caseKey: 'flow-eng-E2E-007', enabled: true, log: () => {} })
        await assert.rejects(col.run(async () => {
            assertBaselineMatch(png(300, 200, 150), h1, 'hA', { pendingDir: fdPending })
            assertBaselineMatch(png(300, 200, 170), h2, 'hB', { pendingDir: fdPending })
        }), /×2\/2/)
        let before = snap()
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['hA', 'hB'], log: null }), /未採用任何截圖:\n {2}- hB: 與 hA 指向同一標準圖/)
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['hB', 'hA'], log: null }), /未採用任何截圖:\n {2}- hA: 與 hB 指向同一標準圖/)
        assert.strict.deepStrictEqual(snap(), before)
    })

    describe('同一目的地之判定: 標準圖資料夾尚不存在、或經懸空連結(帳本 §8.2 規則 25)', function() {

        let fdGone = path.join(fdTmp, 'gonePics') //懸空連結所指之位置, 尚不存在
        let links = {
            dang: path.join(fdTmp, 'dangPics'), //指向 fdGone
            dang2: path.join(fdTmp, 'dangPics2'), //指向 dang(連結之連結)
        }

        beforeEach(function() {
            //makeEvidence 已清空 fdTmp; 懸空連結須先建(上層已在)
            fs.symlinkSync(fdGone, links.dang, 'junction')
            fs.symlinkSync(links.dang, links.dang2, 'junction')
            assert.strict.equal(fs.existsSync(links.dang), false, '前提: 連結為懸空')
        })

        afterEach(function() {
            for (let fp of [links.dang2, links.dang]) {
                fs.rmdirSync(fp)
            }
        })

        //別名之寫法: 皆與 gonePics/<rel> 為同一處
        let kpAlias = {
            '懸空連結': (rel) => path.join(links.dang, rel),
            '連結之連結(末端懸空)': (rel) => path.join(links.dang2, rel),
        }
        if (process.platform === 'win32') {
            kpAlias['懸空連結且大小寫不同'] = (rel) => path.join(links.dang, rel).toUpperCase()
            kpAlias['資料夾尚不存在而大小寫不同'] = (rel) => path.join(fdGone, rel).toUpperCase()
        }

        for (let [name, toAlias] of Object.entries(kpAlias)) {
            for (let rel of ['x.png', path.join('sub', 'x.png')]) {
                it(`[R15] ${name}(${rel.length > 5 ? '其下尚有不存在之子層' : '直屬'}): 兩標籤不分先後皆拒收, dryRun 與實寫同, 一張都不寫`, async function() {
                    await collect({ gA: [path.join(fdGone, rel), imgA], gB: [toAlias(rel), imgB] })
                    let before = snap()
                    //gA(實際位置)在前: 先建出資料夾, 後者即經連結寫到同一檔而覆蓋; gB 在前者若未先判重則得 ENOENT, 故以訊息確認拒收原因
                    for (let dryRun of [true, false]) {
                        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['gA', 'gB'], dryRun, log: null }), /未採用任何截圖:\n {2}- gB: 與 gA 指向同一標準圖/)
                        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['gB', 'gA'], dryRun, log: null }), /未採用任何截圖:\n {2}- gA: 與 gB 指向同一標準圖/)
                    }
                    assert.strict.equal(fs.existsSync(fdGone), false, '未建立資料夾, 未寫任何檔')
                    assert.strict.deepStrictEqual(snap(), before)
                })
            }
        }

        it('[R15b] 對照: 經懸空連結而為不同檔者不誤判為重複(拒收之原因為資料夾無法建立); 建好其目標資料夾後, 兩張各自寫入', async function() {
            await collect({ gA: [path.join(fdGone, 'x.png'), imgA], gB: [path.join(links.dang, 'y.png'), imgB] })
            await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['gA', 'gB'], log: null }), (e) => !e.message.includes('指向同一標準圖') && /未採用任何截圖:\n {2}- gB: 正式標準圖 .+ 之資料夾不存在且無法建立/.test(e.message))
            fs.mkdirSync(fdGone)
            let r = await acceptPendingShots({ pendingDir: fdPending, labels: ['gA', 'gB'], log: null })
            assert.strict.deepStrictEqual(r.map((v) => v.label), ['gA', 'gB'])
            assert.ok(fs.readFileSync(path.join(fdGone, 'x.png')).equals(imgA))
            assert.ok(fs.readFileSync(path.join(fdGone, 'y.png')).equals(imgB))
        })

        //spec 句(帳本 §8.2 規則 25): 任一標籤不合格即全部不採用, 含標準圖之資料夾不存在且無法建立者; 須於寫第一檔之前查完
        it('[R16] 標準圖之資料夾不存在且無法建立(經懸空連結、其下尚有子層、經連結之連結、經檔案、標準圖本身為指向不存在資料夾之懸空連結): 整批拒收, 排在前面之合格標籤亦未寫入; dryRun 同樣拒收', async function() {
            let fpFile = path.join(fdTmp, 'aFile')
            fs.writeFileSync(fpFile, 'x')
            let kpBad = {
                '懸空連結': path.join(links.dang, 'b.png'),
                '懸空連結之子層': path.join(links.dang, 'sub', 'b.png'),
                '連結之連結': path.join(links.dang2, 'b.png'),
                '經檔案': path.join(fpFile, 'b.png'),
                '經檔案之子層': path.join(fpFile, 'sub', 'b.png'),
            }
            //標準圖本身為懸空連結: Windows 建立檔案連結須權限, 以不須權限之 junction 代之(判定相同: 皆為連結而目標不存在)
            let fpLink = path.join(fdTmp, 'linkFile.png')
            fs.symlinkSync(path.join(fdTmp, 'noDir', 'b.png'), fpLink, process.platform === 'win32' ? 'junction' : 'file')
            kpBad['標準圖本身為懸空連結'] = fpLink
            let fpGood = path.join(fdTmp, 'newPics', 'sub', 'a.png') //合格: 資料夾尚不存在而可建立
            let n = 0
            for (let [name, fpBad] of Object.entries(kpBad)) {
                n++
                await collect({ [`ok${n}`]: [fpGood, imgA], [`ng${n}`]: [fpBad, imgB] })
                for (let dryRun of [true, false]) {
                    await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: [`ok${n}`, `ng${n}`], dryRun, log: null }), new RegExp(`未採用任何截圖:\\n {2}- ng${n}: 正式標準圖 .+ 之資料夾不存在且無法建立`), name)
                }
                assert.strict.equal(fs.existsSync(path.join(fdTmp, 'newPics')), false, `${name}: 排在前面者未寫入, 亦未建立其資料夾`)
            }
            //對照: 只採用合格者, 資料夾自動建立
            await acceptPendingShots({ pendingDir: fdPending, labels: ['ok1'], log: null })
            assert.ok(fs.readFileSync(fpGood).equals(imgA))
        })

        it('[R15c] 實際位置取不到者(連結互指成環)不因判重而拋外來錯誤: 以路徑字串比對, 不同字串不誤判為重複(拒收之原因為資料夾無法建立)', async function() {
            let c1 = path.join(fdTmp, 'cyc1')
            let c2 = path.join(fdTmp, 'cyc2')
            fs.symlinkSync(c2, c1, 'junction')
            fs.symlinkSync(c1, c2, 'junction')
            try {
                await collect({ gA: [path.join(c1, 'x.png'), imgA], gB: [path.join(c1, 'y.png'), imgB], gC: [path.join(c1, 'x.png'), imgB] })
                await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['gA', 'gB'], dryRun: true, log: null }), (e) => {
                    assert.strict.deepStrictEqual(e.message.split('\n').slice(1).map((s) => s.replace(/^ {2}- (g\w): 正式標準圖 .+ 之資料夾不存在且無法建立.*$/, '$1')), ['gA', 'gB'])
                    return true
                })
                await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['gA', 'gC'], dryRun: true, log: null }), /gC: 與 gA 指向同一標準圖/)
            }
            finally {
                fs.rmdirSync(c1)
                fs.rmdirSync(c2)
            }
        })

    })

    describe('整批採用: 檢查 → 全部備妥 → 逐一就位(帳本 §8.2 規則 29)', function() {

        let win = process.platform === 'win32'
        let fdBatch = path.join(fdTmp, 'batch')
        let at = (...ss) => path.join(fdBatch, ...ss)
        let old = (fp) => {
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, BASE)
            fs.utimesSync(fp, 1700000000, 1700000000) //固定之舊時刻: 被改寫者修改時間必不同
            return fp
        }
        let accept = (labels, o = {}) => acceptPendingShots({ pendingDir: fdPending, labels, log: null, ...o })

        //以 ACL 拒絕寫入或刪除者(只對本測試自建之檔與資料夾; S-1-1-0 為 Everyone, 不依賴帳號與語系), 每案之後一律還原
        let denied = []
        let icacls = (...args) => execFileSync('icacls', args, { windowsHide: true, stdio: 'pipe' }).toString('latin1')
        let denyWrite = (fp) => {
            denied.push(fp)
            icacls(fp, '/deny', '*S-1-1-0:(WD,AD)')
        }
        //資料夾准許建立與寫入檔案而拒絕刪除: 其內既有與其後新建之檔案皆不能刪除、改名
        let denyDelete = (fd) => {
            denied.push(fd)
            icacls(fd, '/deny', '*S-1-1-0:(OI)(CI)(DE,DC)')
        }
        let undeny = () => {
            for (let fp of denied.splice(0)) {
                if (fs.existsSync(fp)) {
                    icacls(fp, '/reset', '/T')
                    assert.strict.equal(icacls(fp, '/T').includes('(DENY)'), false, 'ACL 已還原')
                }
            }
        }

        beforeEach(function() {
            fs.mkdirSync(fdBatch, { recursive: true })
        })

        afterEach(undeny)

        //spec 句(JSDoc): 檢查任一不合即整批拒收, 既有標準圖一個位元組都不變, 不留下暫名檔與新資料夾; dryRun 做同樣之檢查而不建立任何東西
        //鍵為後一張(bad)之不合情形, 值為 [取得其標準圖路徑(需已存在者並建立), 訊息須含之原因]; 前兩張(good 尚不存在、old 已存在)一律合格
        let M_NAME = '之路徑含不能使用之名稱'
        let kpBadWin = {
            '資料夾名含 ?': [() => at('a?b', 'b.png'), M_NAME],
            '檔名含 ?': [() => at('b?.png'), M_NAME],
            '檔名含冒號(替代資料流)': [() => at('b:1.png'), M_NAME],
            '資料夾名為保留名': [() => at('con', 'b.png'), M_NAME],
            '檔名為保留名': [() => at('nul.png'), M_NAME],
            '資料夾名尾端為點': [() => at('sub.', 'b.png'), M_NAME],
            '資料夾名尾端為空白': [() => at('sub ', 'b.png'), M_NAME],
            '前一張之檔名為後一張之資料夾而大小寫不同': [() => at('new', 'GOOD.PNG', 'b.png'), '之資料夾與 good 之標準圖檔'],
            '既有標準圖以 ACL 拒絕寫入': [() => old(at('acl.png')), '為唯讀或無寫入權限'],
        }
        let kpBad = {
            '資料夾名過長': [() => at('x'.repeat(256), 'b.png'), M_NAME],
            '檔名過長': [() => at(`${'x'.repeat(252)}.png`), M_NAME],
            '前一張之檔名為後一張之資料夾': [() => at('new', 'good.png', 'b.png'), '之資料夾與 good 之標準圖檔'],
            '前一張之檔名為後一張之上層資料夾': [() => at('new', 'good.png', 'sub', 'b.png'), '之資料夾與 good 之標準圖檔'],
            //J 為指向 new 之連結: 兩張之路徑字串無上下層關係, 須以實際位置判定
            '前一張之檔名為後一張之資料夾而經連結之別名': [() => {
                fs.mkdirSync(at('new'))
                fs.symlinkSync(at('new'), at('J'), 'junction')
                return at('J', 'good.png', 'b.png')
            }, '之資料夾與 good 之標準圖檔'],
            '既有標準圖唯讀': [() => old(at('ro.png')), '為唯讀或無寫入權限'],
            ...(win ? kpBadWin : {}),
        }
        for (let [name, [mk, reason]] of Object.entries(kpBad)) {
            it(`[R17] ${name}: 不分先後整批拒收, 前一張(既有或尚不存在)與其他檔案之內容與修改時間皆不變, 無殘留; dryRun 同樣拒收`, async function() {
                old(at('pics', 'old.png'))
                let fpBad = mk()
                await collect({ good: [at('new', 'good.png'), imgA], old: [at('pics', 'old.png'), imgA], bad: [fpBad, imgB] })
                if (name.includes('ACL')) {
                    denyWrite(fpBad)
                    fs.accessSync(fpBad, fs.constants.W_OK) //前提: 只看唯讀屬性之判定看不出(不拋錯), 實際寫入則被拒
                    assert.throws(() => fs.openSync(fpBad, 'r+'), { code: 'EPERM' })
                }
                else if (reason.includes('唯讀')) {
                    fs.chmodSync(fpBad, 0o444)
                }
                try {
                    let before = tree(fdBatch)
                    for (let labels of [['good', 'old', 'bad'], ['bad', 'old', 'good']]) {
                        for (let dryRun of [true, false]) {
                            await assert.rejects(accept(labels, { dryRun }), (e) => {
                                assert.strict.deepStrictEqual(e.message.split('\n').length, 2, '只有一個標籤不合')
                                assert.ok(e.message.startsWith(`acceptPendingShots: 未採用任何截圖:\n  - bad: 正式標準圖 ${fpBad} `), e.message)
                                assert.ok(e.message.includes(reason), e.message)
                                return true
                            })
                            assert.strict.deepStrictEqual(tree(fdBatch), before)
                        }
                    }
                }
                finally {
                    if (fs.existsSync(fpBad)) {
                        fs.chmodSync(fpBad, 0o666)
                    }
                    if (fs.lstatSync(at('J'), { throwIfNoEntry: false })) {
                        fs.unlinkSync(at('J'))
                    }
                }
                if (name.includes('ACL')) {
                    assert.strict.ok(icacls(fpBad).includes('(DENY)'), '使用者所設之 ACL 仍在')
                }
            })
        }

        it('[R17g] 同批多張互為上下層: 每一張皆列為不合, 並指名同批中序號最小之上層; 不同名、僅名稱互為前綴、同一資料夾者不誤判', async function() {
            let kp = {
                other: at('tree', 'b.png'),
                a: at('tree', 'a.png'),
                ab: at('tree', 'a.png', 'b.png'),
                abc: at('tree', 'a.png', 'b.png', 'x', 'c.png'),
                pre: at('tree', 'a.pngx', 'c.png'),
            }
            await collect(Object.fromEntries(Object.entries(kp).map(([k, fp]) => [k, [fp, imgA]])))
            let msgsOf = (labels) => accept(labels, { dryRun: true }).then(() => [], (e) => e.message.split('\n').slice(1))
            let line = (k, up) => `  - ${k}: 正式標準圖 ${kp[k]} 之資料夾與 ${up} 之標準圖檔 ${kp[up]} 為同一路徑，請先修好其一`
            assert.strict.deepStrictEqual(await msgsOf(['other', 'a', 'ab', 'abc', 'pre']), [line('ab', 'a'), line('abc', 'a')])
            assert.strict.deepStrictEqual(await msgsOf(['abc', 'ab', 'pre', 'a', 'other']), [line('abc', 'ab'), line('ab', 'a')])
            assert.strict.deepStrictEqual(await msgsOf(['other', 'a', 'pre']), [])
            assert.strict.deepStrictEqual(await msgsOf(['ab', 'a', 'abc']), [line('ab', 'a'), line('abc', 'ab')])
            //同一路徑有兩張者, 其下之張指名先列者
            kp.a2 = kp.a
            await collect({ a2: [kp.a2, imgA] })
            assert.strict.deepStrictEqual(await msgsOf(['a', 'a2', 'ab']), [`  - a2: 與 a 指向同一標準圖 ${kp.a}，請只採用其一`, line('ab', 'a')])
            assert.strict.deepStrictEqual(await msgsOf(['a2', 'a', 'ab']), [`  - a: 與 a2 指向同一標準圖 ${kp.a}，請只採用其一`, line('ab', 'a2')])
        })

        it('[R17h] 上下層之判定於 Windows 視長路徑前綴與大小寫不同者為同一路徑', async function() {
            if (!win) {
                this.skip()
            }
            let fpUp = at('LongP', 'good.png')
            for (let [up, low] of [
                [`\\\\?\\${fpUp}`, path.join(fpUp, 'b.png')],
                [fpUp, `\\\\?\\${path.join(fpUp, 'b.png')}`],
                [fpUp.toLowerCase(), `\\\\?\\${path.join(fpUp, 'b.png')}`],
            ]) {
                await collect({ up: [up, imgA], low: [low, imgB] })
                for (let labels of [['up', 'low'], ['low', 'up']]) {
                    await assert.rejects(accept(labels, { dryRun: true }), (e) => e.message.split('\n').length === 2 && e.message.includes('  - low: ') && e.message.includes('之資料夾與 up 之標準圖檔'), `${up} ${low}`)
                }
            }
        })

        it('[R17i] 取不到實際位置者以路徑字串判定上下層: 本機與網路分享之長路徑前綴視同沒有', async function() {
            if (!win) {
                this.skip()
            }
            let fd = at('noreal')
            fs.mkdirSync(fd, { recursive: true })
            //替身: 分享路徑 //srv/share(含長路徑寫法)對到本測試之資料夾, 不連線; 實際位置一律取不到
            let toLocal = (p) => (typeof p === 'string' ? p.replace(/^\\\\(?:\?\\UNC\\)?srv\\share(?=\\|$)/i, () => fd) : p)
            let orig = { existsSync: fs.existsSync, lstatSync: fs.lstatSync, statSync: fs.statSync, native: fs.realpathSync.native }
            let long = '\\\\?\\'
            let cases = [
                [path.join(fd, 'a.png'), `${long}${path.join(fd, 'a.png', 'b.png')}`],
                [`${long}${path.join(fd, 'a.png')}`, path.join(fd, 'a.png', 'b.png')],
                ['\\\\srv\\share\\a.png', `${long}UNC\\srv\\share\\a.png\\b.png`],
                [`${long}UNC\\srv\\share\\a.png`, '\\\\srv\\share\\a.png\\b.png'],
            ]
            try {
                for (let k of ['existsSync', 'lstatSync', 'statSync']) {
                    fs[k] = (p, ...rest) => orig[k](toLocal(p), ...rest)
                }
                fs.realpathSync.native = () => {
                    throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
                }
                for (let [up, low] of cases) {
                    await collect({ up: [up, imgA], low: [low, imgB] })
                    await assert.rejects(accept(['low', 'up'], { dryRun: true }), { message: `acceptPendingShots: 未採用任何截圖:\n  - low: 正式標準圖 ${low} 之資料夾與 up 之標準圖檔 ${up} 為同一路徑，請先修好其一` })
                }
            }
            finally {
                Object.assign(fs, { existsSync: orig.existsSync, lstatSync: orig.lstatSync, statSync: orig.statSync })
                fs.realpathSync.native = orig.native
            }
        })

        //spec 句(JSDoc ⑨): 正被他程式以不共用寫入之方式開著者於檢查即整批拒收, 不落到就位途中之部分採用
        //  cmd 之 >> 以可讀、不可寫之共用方式開著該檔; 等 stdin 之一行才結束, 期間不寫入任何內容
        it('[R17b] 既有標準圖正被他程式以不共用寫入之方式開著(可讀): 不分先後整批拒收且全部不變; 放開後同一批照常採用', async function() {
            if (!win) {
                this.skip()
            }
            old(at('pics', 'a.png'))
            let fpB = old(at('pics', 'b.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB] })
            let before = tree(fdBatch)
            let child = spawn('cmd.exe', ['/d', '/s', '/c', `"(set /p x=) >> "${fpB}""`], { windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'ignore', 'ignore'] })
            let gone = new Promise((resolve) => child.once('exit', resolve))
            try {
                let isHeld = () => {
                    try {
                        fs.closeSync(fs.openSync(fpB, 'r+'))
                        return false
                    }
                    catch (err) {
                        return err.code === 'EBUSY'
                    }
                }
                for (let t0 = Date.now(); !isHeld();) {
                    assert.ok(Date.now() - t0 < 90000, '前提: 他程式須已開著該檔') //整機滿載時起一個 cmd 可能逾 20 秒
                    await new Promise((resolve) => setTimeout(resolve, 10))
                }
                assert.strict.ok(fs.readFileSync(fpB).equals(BASE), '前提: 可讀')
                for (let labels of [['a', 'b'], ['b', 'a']]) {
                    for (let dryRun of [true, false]) {
                        await assert.rejects(accept(labels, { dryRun }), { message: `acceptPendingShots: 未採用任何截圖:\n  - b: 正式標準圖 ${fpB} 為唯讀或無寫入權限(或不准許刪除、正被他程式開著而不能寫入或取代)，請先解除` })
                        assert.strict.deepStrictEqual(tree(fdBatch), before)
                    }
                }
            }
            finally {
                child.stdin.end('\n')
                await gone
            }
            assert.strict.deepStrictEqual((await accept(['a', 'b'])).map((p) => p.label), ['a', 'b'])
            assert.ok(fs.readFileSync(fpB).equals(imgB))
        })

        //spec 句(JSDoc ⑨): 准許寫入而不准許刪除者可寫而不能以改名取代, 亦於檢查即整批拒收(以改名為自己實測)
        //  cmd 之 3< 以准許他人讀寫、不准許刪除之共用方式開著該檔; 等 stdin 之一行才結束
        it('[R17c] 既有標準圖正被准許讀寫而不准許刪除之程式開著: 不分先後整批拒收且全部不變, dryRun 同樣拒收; 放開後同一批照常採用', async function() {
            if (!win) {
                this.skip()
            }
            old(at('pics', 'a.png'))
            let fpB = old(at('pics', 'b.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB], c: [at('n1', 'c.png'), imgC] })
            let before = tree(fdBatch)
            let child = spawn('cmd.exe', ['/d', '/s', '/c', `"(echo ready& set /p x=) 3< "${fpB}""`], { windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'ignore'] })
            let gone = new Promise((resolve) => child.once('exit', resolve))
            try {
                await new Promise((resolve, reject) => {
                    child.stdout.once('data', resolve)
                    child.once('exit', () => reject(new Error('子行程提早結束')))
                })
                fs.closeSync(fs.openSync(fpB, 'r+')) //前提: 可寫(不拋錯), 只看可寫與否看不出; 而移不開
                assert.throws(() => fs.renameSync(fpB, `${fpB}.aside`), { code: 'EBUSY' })
                for (let labels of [['a', 'c', 'b'], ['b', 'c', 'a']]) {
                    for (let dryRun of [true, false]) {
                        await assert.rejects(accept(labels, { dryRun }), { message: `acceptPendingShots: 未採用任何截圖:\n  - b: 正式標準圖 ${fpB} 為唯讀或無寫入權限(或不准許刪除、正被他程式開著而不能寫入或取代)，請先解除` })
                        assert.strict.deepStrictEqual(tree(fdBatch), before)
                    }
                }
            }
            finally {
                child.stdin.end('\n')
                await gone
            }
            assert.strict.deepStrictEqual((await accept(['a', 'c', 'b'])).map((p) => p.label), ['a', 'c', 'b'])
            assert.ok(fs.readFileSync(fpB).equals(imgB))
        })

        it('[R17d] 既有標準圖所在資料夾以 ACL 准許寫入而拒絕刪除: 不分先後整批拒收且全部不變, dryRun 同樣拒收; 還原後同一批照常採用', async function() {
            if (!win) {
                this.skip()
            }
            old(at('pics', 'a.png'))
            let fpB = old(at('ro', 'b.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB] })
            denyDelete(at('ro'))
            fs.closeSync(fs.openSync(fpB, 'r+')) //前提: 可寫(不拋錯), 只看可寫與否看不出; 而不能改名
            assert.throws(() => fs.renameSync(fpB, `${fpB}.aside`), { code: 'EPERM' })
            let before = tree(fdBatch)
            for (let labels of [['a', 'b'], ['b', 'a']]) {
                for (let dryRun of [true, false]) {
                    await assert.rejects(accept(labels, { dryRun }), { message: `acceptPendingShots: 未採用任何截圖:\n  - b: 正式標準圖 ${fpB} 為唯讀或無寫入權限(或不准許刪除、正被他程式開著而不能寫入或取代)，請先解除` })
                    assert.strict.deepStrictEqual(tree(fdBatch), before)
                }
            }
            undeny()
            await accept(['a', 'b'])
            assert.ok(fs.readFileSync(fpB).equals(imgB))
        })

        //spec 句(JSDoc ⑨): 實測不寫入, 內容、修改時間與檔名皆不變; 標準圖路徑之大小寫與磁碟上者不同時, 以該寫法改名為自己會改掉檔名
        it('[R17e] 標準圖路徑之大小寫與磁碟上之檔名不同者: dryRun 通過而檔名不變', async function() {
            if (!win) {
                this.skip()
            }
            old(at('pics', 'Shot A.png'))
            await collect({ a: [at('pics', 'SHOT A.PNG'), imgA] })
            let before = tree(fdBatch)
            assert.strict.deepStrictEqual((await accept(['a'], { dryRun: true })).map((p) => p.label), ['a'])
            assert.strict.deepStrictEqual(tree(fdBatch), before)
            assert.strict.deepStrictEqual(fs.readdirSync(at('pics')), ['Shot A.png'])
        })

        it('[R18] 對照: 名稱恰為長度上限、名稱互為前綴而非上下層者皆可採用; 不留下暫名檔', async function() {
            let fpLong = at('y'.repeat(255), `${'x'.repeat(251)}.png`)
            await collect({ a: [fpLong, imgA], b: [at('p.png'), imgA], c: [at('p.pngs', 'c.png'), imgB] })
            await accept(['a', 'b', 'c'])
            assert.ok(fs.readFileSync(fpLong).equals(imgA))
            assert.strict.deepStrictEqual(fs.readdirSync(fdBatch, { recursive: true }).length, 5, '二個資料夾與三張標準圖')
        })

        it('[R18b] dryRun: 全部合格者回傳預定清單而不建立任何東西(新資料夾、暫名檔皆無), 既有標準圖不變; 其後實際採用之清單相同', async function() {
            old(at('pics', 'a.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('n1', 'n2', 'b.png'), imgB] })
            let before = tree(fdBatch)
            let logs = []
            let plan = await accept(['a', 'b'], { dryRun: true, log: (s) => logs.push(s) })
            assert.strict.deepStrictEqual(plan.map((p) => [p.label, p.to]), [['a', at('pics', 'a.png')], ['b', at('n1', 'n2', 'b.png')]])
            assert.strict.deepStrictEqual(tree(fdBatch), before)
            assert.strict.deepStrictEqual(logs, [])
            assert.strict.deepStrictEqual(await accept(['a', 'b'], { log: (s) => logs.push(s) }), plan)
            assert.strict.equal(logs.length, 2)
            assert.ok(fs.readFileSync(at('n1', 'n2', 'b.png')).equals(imgB))
        })

        it('[R19] 準備途中失敗(最後一張複製到一半磁碟已滿): 整批拒收, 既有標準圖不變, 本次之暫名檔與新資料夾皆刪除; 原有之空資料夾、他程式放入檔案之新資料夾保留', async function() {
            old(at('pics', 'a.png'))
            fs.mkdirSync(at('empty'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('n1', 'n2', 'b.png'), imgB], c: [at('empty', 'c.png'), imgC] })
            let copy = fs.copyFileSync
            for (let isOther of [false, true]) {
                let before = tree(fdBatch)
                let seen = null
                fs.copyFileSync = (from, to) => {
                    if (path.dirname(to) === at('n1', 'n2')) {
                        fs.writeFileSync(to, 'half')
                        seen = tree(fdBatch)
                        if (isOther) {
                            fs.writeFileSync(at('n1', 'other.txt'), 'other')
                        }
                        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
                    }
                    return copy(from, to)
                }
                try {
                    await assert.rejects(accept(['a', 'c', 'b']), { message: `acceptPendingShots: 未採用任何截圖:\n  - b: 準備寫入正式標準圖 ${at('n1', 'n2', 'b.png')} 時失敗(ENOSPC: no space left on device)` })
                }
                finally {
                    fs.copyFileSync = copy
                }
                assert.strict.deepStrictEqual(Object.keys(seen).filter((f) => f.endsWith('.tmp')).map((f) => path.dirname(f)).sort(), ['empty', path.join('n1', 'n2'), 'pics'], '前提: 失敗當下已有三個暫名檔(含原有之空資料夾內者)')
                let after = tree(fdBatch)
                if (isOther) {
                    assert.strict.deepStrictEqual(Object.keys(after).filter((f) => !(f in before)), ['n1', path.join('n1', 'other.txt')], '他程式之檔案與其資料夾不刪')
                    delete after.n1
                    delete after[path.join('n1', 'other.txt')]
                }
                assert.strict.deepStrictEqual(after, before)
            }
        })

        it('[R19b] 準備途中他程式先建好同一資料夾(mkdir 得 EEXIST): 不計為本次所建, 其後失敗時該空資料夾保留', async function() {
            old(at('pics', 'a.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('other', 'b.png'), imgB] })
            let before = tree(fdBatch)
            let { mkdirSync, copyFileSync } = fs
            let n = 0
            fs.mkdirSync = (fd, ...args) => {
                if (fd === at('other')) {
                    n++
                    mkdirSync(fd) //他程式於本次檢查不存在之後、建立之前建好
                }
                return mkdirSync(fd, ...args)
            }
            fs.copyFileSync = (from, to) => {
                if (path.dirname(to) === at('other')) {
                    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
                }
                return copyFileSync(from, to)
            }
            try {
                await assert.rejects(accept(['a', 'b']), { message: `acceptPendingShots: 未採用任何截圖:\n  - b: 準備寫入正式標準圖 ${at('other', 'b.png')} 時失敗(ENOSPC: no space left on device)` })
            }
            finally {
                Object.assign(fs, { mkdirSync, copyFileSync })
            }
            assert.strict.equal(n, 1, '前提: 確有競爭')
            assert.strict.deepStrictEqual(tree(fdBatch), { ...before, other: 'dir' }, '他程式之空資料夾仍在, 本次之暫名檔已刪')
        })

        //spec 句(JSDoc 準備): 資料夾准許建立而拒絕刪除者, 暫名檔不能改名就位, 於準備段即整批不採用, 刪不掉之暫名檔列於訊息
        it('[R19c] 缺標準圖者之資料夾以 ACL 准許建立而拒絕刪除: 檢查看不出(dryRun 通過), 於準備時整批不採用且既有標準圖不變, 不分先後; 訊息列出刪不掉之暫名檔; 還原後刪除該檔, 同一批照常採用', async function() {
            if (!win) {
                this.skip()
            }
            old(at('pics', 'a.png'))
            fs.mkdirSync(at('ro'))
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('ro', 'b.png'), imgB], c: [at('n1', 'c.png'), imgC] })
            let before = tree(fdBatch)
            for (let labels of [['a', 'c', 'b'], ['b', 'c', 'a']]) {
                denyDelete(at('ro'))
                assert.strict.deepStrictEqual((await accept(labels, { dryRun: true })).map((p) => p.label), labels)
                let ls = []
                await assert.rejects(accept(labels), (e) => {
                    ls = e.message.split('\n')
                    return true
                })
                let lefts = fs.readdirSync(at('ro'))
                assert.strict.equal(lefts.length, 1)
                assert.match(lefts[0], /^accept-.+\.tmp$/)
                assert.strict.equal(ls.length, 3)
                assert.strict.equal(ls[0], 'acceptPendingShots: 未採用任何截圖:')
                assert.ok(ls[1].startsWith(`  - b: 準備寫入正式標準圖 ${at('ro', 'b.png')} 時失敗(EPERM`), ls[1])
                assert.strict.equal(ls[2], `  - 暫名檔刪不掉, 請自行刪除: ${at('ro', lefts[0])}`)
                undeny()
                fs.unlinkSync(at('ro', lefts[0]))
                assert.strict.deepStrictEqual(tree(fdBatch), before, '除該暫名檔外全部不變, 無其他殘留')
            }
            await accept(['a', 'b', 'c'])
            assert.ok(fs.readFileSync(at('ro', 'b.png')).equals(imgB))
        })

        //busyFirst, 使符合 isHit 之改名其前 n 次以占用類錯誤失敗(onBusy 於每次失敗之當下呼叫), 執行 run 後還原; 回傳符合者之呼叫次數
        let busyFirst = async (isHit, n, run, { code = 'EBUSY', onBusy = () => {} } = {}) => {
            let ren = fs.renameSync
            let k = 0
            fs.renameSync = (from, to) => {
                if (isHit(from, to)) {
                    k++
                    if (k <= n) {
                        onBusy(k)
                        throw Object.assign(new Error(`${code}: injected`), { code })
                    }
                }
                return ren(from, to)
            }
            try {
                await run()
            }
            finally {
                fs.renameSync = ren
            }
            return k
        }

        //spec 句(JSDoc ⑨): 只被短暫占用者重試 3 次; 用盡者整批拒收
        it('[R17f] 既有標準圖於檢查時只被短暫占用: 重試 3 次內放開者整批照常採用(三種占用類錯誤碼), 始終占用者試 4 次後整批拒收且全部不變', async function() {
            let fpB = at('pics', 'b.png')
            let isTest = (from, to) => from === to && path.basename(from) === 'b.png'
            for (let code of ['EPERM', 'EBUSY', 'EACCES']) {
                fs.rmSync(fdBatch, { recursive: true, force: true })
                old(at('pics', 'a.png'))
                old(fpB)
                await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB] })
                let n = await busyFirst(isTest, 3, async () => {
                    assert.strict.deepStrictEqual((await accept(['a', 'b'])).map((p) => p.label), ['a', 'b'])
                }, { code })
                assert.strict.equal(n, 4, code)
                assert.ok(fs.readFileSync(fpB).equals(imgB), code)
            }
            fs.rmSync(fdBatch, { recursive: true, force: true })
            old(at('pics', 'a.png'))
            old(fpB)
            await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB] })
            let before = tree(fdBatch)
            let n = await busyFirst(isTest, Infinity, async () => {
                await assert.rejects(accept(['a', 'b']), (e) => e.message.startsWith(`acceptPendingShots: 未採用任何截圖:\n  - b: 正式標準圖 ${fpB} 為唯讀或無寫入權限`))
            })
            assert.strict.equal(n, 4)
            assert.strict.deepStrictEqual(tree(fdBatch), before)
        })

        //spec 句(JSDoc 準備): 剛寫好之暫名檔只被短暫占用者重試 3 次; 非占用類之錯誤不重試
        it('[R19d] 暫名檔於準備時只被短暫占用: 重試 3 次內放開者整批照常採用, 始終占用者與非占用類之錯誤整批不採用且無殘留', async function() {
            let isTest = (from, to) => from === to && path.basename(from).startsWith('accept-')
            for (let [times, code, exp] of [[3, 'EBUSY', { n: 5, ok: true }], [Infinity, 'EPERM', { n: 4, ok: false }], [Infinity, 'EIO', { n: 1, ok: false }]]) {
                fs.rmSync(fdBatch, { recursive: true, force: true })
                old(at('pics', 'a.png'))
                await collect({ a: [at('pics', 'a.png'), imgA], c: [at('n1', 'c.png'), imgC] })
                let before = tree(fdBatch)
                let n = await busyFirst(isTest, times, async () => {
                    if (exp.ok) {
                        await accept(['a', 'c'])
                        return
                    }
                    await assert.rejects(accept(['a', 'c']), { message: `acceptPendingShots: 未採用任何截圖:\n  - a: 準備寫入正式標準圖 ${at('pics', 'a.png')} 時失敗(${code}: injected)` })
                }, { code })
                assert.strict.equal(n, exp.n, code) //成功者為第一張 4 次、第二張 1 次
                if (exp.ok) {
                    assert.ok(fs.readFileSync(at('pics', 'a.png')).equals(imgA) && fs.readFileSync(at('n1', 'c.png')).equals(imgC))
                }
                else {
                    assert.strict.deepStrictEqual(tree(fdBatch), before)
                }
            }
        })

        //暫名檔就位(改名為 fpBlock)之前使該標準圖無法取代亦不能移開: Windows 真的以獨占方式開著該檔; 其他平台不擋改名, 以錯誤代之
        //  以路徑判定而不以呼叫次數: 檢查與準備段另有改名為自己之實測(兩路徑相同), 一律放行
        let blockAt = async (fpBlock, run) => {
            let ren = fs.renameSync
            let hd = null
            let first = null
            fs.renameSync = (from, to) => {
                if (from === to) {
                    return ren(from, to)
                }
                if (first === null) {
                    first = tree(fdBatch)
                }
                if (to === fpBlock && hd === null && path.basename(from).startsWith('accept-')) {
                    hd = win ? fs.openSync(fpBlock, fs.constants.O_RDONLY | 0x10000000) : -1
                }
                if (hd === -1 && [from, to].includes(fpBlock)) {
                    throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
                }
                ren(from, to)
            }
            try {
                await run()
            }
            finally {
                fs.renameSync = ren
                if (hd !== null && hd !== -1) {
                    fs.closeSync(hd)
                }
            }
            assert.ok(hd !== null, '前提: 確有占用')
            return first
        }

        it('[R20] 就位途中失敗(標準圖於檢查之後被他程式獨占): 已就位者不回復, 其餘維持原狀; 訊息列出已採用與未採用之標籤; 暫名檔與未用上之新資料夾皆刪除; 就位前全部已備妥', async function() {
            for (let k of ['a', 'b']) {
                old(at('pics', `${k}.png`))
            }
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('pics', 'b.png'), imgB], c: [at('n1', 'c.png'), imgC] })
            let before = tree(fdBatch)
            let logs = []
            let first = await blockAt(at('pics', 'b.png'), async () => {
                await assert.rejects(accept(['a', 'b', 'c'], { log: (s) => logs.push(s) }), (e) => {
                    let ls = e.message.split('\n')
                    assert.strict.deepStrictEqual(ls.slice(0, 3), ['acceptPendingShots: 只採用了部分截圖(已採用者不回復):', '  - 已採用: a', '  - 未採用: b, c'])
                    assert.ok(ls[3].startsWith(`  - b: 取代正式標準圖 ${at('pics', 'b.png')} 時失敗(`) && /E(PERM|BUSY|ACCES)/.test(ls[3]), ls[3])
                    assert.strict.equal(ls.length, 4)
                    return true
                })
            })
            //第一次就位之當下: 三個暫名檔已於各自標準圖之同一資料夾備妥, 既有標準圖尚未變動
            let tmps = Object.entries(first).filter(([f]) => f.endsWith('.tmp'))
            let sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
            assert.strict.deepStrictEqual(tmps.map(([f, v]) => [path.dirname(f), v[0]]).sort(), [['n1', sha(imgC)], ['pics', sha(imgA)], ['pics', sha(imgB)]].sort())
            for (let k of Object.keys(before)) {
                assert.strict.deepStrictEqual(first[k], before[k])
            }
            assert.ok(fs.readFileSync(at('pics', 'a.png')).equals(imgA))
            let after = tree(fdBatch)
            let fa = path.join('pics', 'a.png')
            assert.strict.deepStrictEqual({ ...after, [fa]: null }, { ...before, [fa]: null })
            //只就未採用之標籤重跑即可完成
            await accept(['b', 'c'])
            assert.ok(fs.readFileSync(at('pics', 'b.png')).equals(imgB) && fs.readFileSync(at('n1', 'c.png')).equals(imgC))
        })

        it('[R20b] 第一張即無法就位者: 訊息為未採用任何截圖, 全部不變且無殘留', async function() {
            old(at('pics', 'a.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], c: [at('n1', 'c.png'), imgC] })
            let before = tree(fdBatch)
            await blockAt(at('pics', 'a.png'), async () => {
                await assert.rejects(accept(['a', 'c']), (e) => e.message.startsWith('acceptPendingShots: 未採用任何截圖:\n  - 未採用: a, c\n  - a: 取代正式標準圖 '))
            })
            assert.strict.deepStrictEqual(tree(fdBatch), before)
        })

        //spec 句(JSDoc 就位): 缺標準圖者不取代既有檔, 輪到該張時其位置已有檔案者不蓋掉, 該張列為未採用
        it('[R20c] 缺標準圖之位置於檢查之後才出現他程式之同名檔: 該檔之內容與修改時間不變, 該張列為未採用; 排在前面者照常採用, 為第一張者訊息為未採用任何截圖; 無殘留', async function() {
            let fpB = at('pics', 'b.png')
            for (let labels of [['a', 'b', 'c'], ['b', 'a', 'c']]) {
                fs.rmSync(fdBatch, { recursive: true, force: true })
                old(at('pics', 'a.png'))
                await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB], c: [at('n1', 'c.png'), imgC] })
                let before = tree(fdBatch)
                let copy = fs.copyFileSync
                let n = 0
                fs.copyFileSync = (from, to) => {
                    copy(from, to)
                    if (path.dirname(to) === at('n1')) { //最後一張備妥之當下, 他程式放入同名檔
                        old(fpB)
                        n++
                    }
                }
                let ls = []
                try {
                    await assert.rejects(accept(labels), (e) => {
                        ls = e.message.split('\n')
                        return true
                    })
                }
                finally {
                    fs.copyFileSync = copy
                }
                assert.strict.equal(n, 1, '前提: 同名檔出現於檢查之後、就位之前')
                let isFirst = labels[0] === 'b'
                assert.strict.deepStrictEqual(ls, [
                    ...(isFirst
                        ? ['acceptPendingShots: 未採用任何截圖:', '  - 未採用: b, a, c']
                        : ['acceptPendingShots: 只採用了部分截圖(已採用者不回復):', '  - 已採用: a', '  - 未採用: b, c']),
                    `  - b: 取代正式標準圖 ${fpB} 時失敗(invalid fpNew: must not already exist)`,
                ])
                let after = tree(fdBatch)
                assert.strict.deepStrictEqual(after[path.join('pics', 'b.png')], [crypto.createHash('sha256').update(BASE).digest('hex'), 1700000000000], '他程式之檔不變')
                assert.strict.deepStrictEqual(Object.keys(after).sort(), [...Object.keys(before), path.join('pics', 'b.png')].sort(), '無暫名檔、移開之檔與新資料夾')
                assert.ok(fs.readFileSync(at('pics', 'a.png')).equals(isFirst ? BASE : imgA))
            }
        })

        //spec 句(JSDoc 就位): 遇占用而重試者每次皆重新檢查其位置是否已有檔案
        it('[R20e] 缺標準圖者就位時暫名檔被短暫占用: 重試 3 次內放開者照常採用; 等待期間他程式放入同名檔者不蓋掉而列為未採用; 始終占用者列為未採用; 皆無殘留', async function() {
            let fpB = at('pics', 'b.png')
            let isPut = (from, to) => to === fpB && from !== to
            for (let [times, put, exp] of [[3, false, { n: 4, err: null }], [Infinity, true, { n: 1, err: 'invalid fpNew: must not already exist' }], [Infinity, false, { n: 4, err: 'operation failed (code EBUSY)' }]]) {
                fs.rmSync(fdBatch, { recursive: true, force: true })
                old(at('pics', 'a.png'))
                await collect({ a: [at('pics', 'a.png'), imgA], b: [fpB, imgB] })
                let n = await busyFirst(isPut, times, async () => {
                    if (exp.err === null) {
                        await accept(['a', 'b'])
                        return
                    }
                    await assert.rejects(accept(['a', 'b']), { message: `acceptPendingShots: 只採用了部分截圖(已採用者不回復):\n  - 已採用: a\n  - 未採用: b\n  - b: 取代正式標準圖 ${fpB} 時失敗(${exp.err})` })
                }, { onBusy: () => put && old(fpB) })
                assert.strict.equal(n, exp.n)
                assert.strict.equal(fs.existsSync(fpB) ? (fs.readFileSync(fpB).equals(imgB) ? 'shot' : 'other') : 'none', exp.err === null ? 'shot' : (put ? 'other' : 'none'))
                assert.strict.deepStrictEqual(Object.keys(tree(fdBatch)).filter((f) => f.endsWith('.tmp')), [])
            }
        })

        //檢查看不出之同一位置(本機路徑與網路分享路徑等)以真實操作重現: 檢查後、準備第二張之前, 其資料夾換成指向第一張資料夾之連結
        it('[R20d] 兩個缺標準圖之標籤指向同一位置而檢查看不出: 第二張不蓋掉第一張, 列為未採用; 無殘留', async function() {
            fs.mkdirSync(at('n1'))
            await collect({ a: [at('n1', 'x.png'), imgA], b: [at('n2', 'x.png'), imgB] })
            let copy = fs.copyFileSync
            let n = 0
            fs.copyFileSync = (from, to) => {
                copy(from, to)
                if (path.dirname(to) === at('n1')) {
                    fs.symlinkSync(at('n1'), at('n2'), 'junction')
                    n++
                }
            }
            try {
                await assert.rejects(accept(['a', 'b']), { message: `acceptPendingShots: 只採用了部分截圖(已採用者不回復):\n  - 已採用: a\n  - 未採用: b\n  - b: 取代正式標準圖 ${at('n2', 'x.png')} 時失敗(invalid fpNew: must not already exist)` })
                assert.strict.equal(n, 1, '前提: 兩標籤確為同一位置')
                assert.strict.equal(fs.realpathSync(at('n2', 'x.png')), fs.realpathSync(at('n1', 'x.png')))
            }
            finally {
                fs.copyFileSync = copy
                if (fs.lstatSync(at('n2'), { throwIfNoEntry: false })) {
                    fs.unlinkSync(at('n2'))
                }
            }
            assert.ok(fs.readFileSync(at('n1', 'x.png')).equals(imgA), '第一張之圖未被蓋掉')
            assert.strict.deepStrictEqual(Object.keys(tree(fdBatch)).sort(), ['n1', path.join('n1', 'x.png')])
        })

        //spec 句(JSDoc): 標準圖正被他程式以共用方式開著(例如只是讀取)而不能直接取代者, 改為移開舊標準圖、就位、刪除移開者
        it('[R22] 另一行程以一般方式(r)開著第二張: 整批完成, 內容皆為新圖, 不留下暫名檔與移開之舊標準圖', async function() {
            for (let k of ['a', 'b', 'c']) {
                old(at('pics', `${k}.png`))
            }
            await collect({ a: [at('pics', 'a.png'), imgA], b: [at('pics', 'b.png'), imgB], c: [at('pics', 'c.png'), imgC] })
            let child = spawn(process.execPath, ['-e', 'require("fs").openSync(process.argv[1], "r"); console.log("ready"); process.stdin.resume(); process.stdin.on("end", () => process.exit(0))', at('pics', 'b.png')], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
            let gone = new Promise((resolve) => child.once('exit', resolve))
            try {
                await new Promise((resolve, reject) => {
                    child.stdout.once('data', resolve)
                    child.once('exit', () => reject(new Error('子行程提早結束')))
                })
                if (win) {
                    fs.writeFileSync(at('scratch'), 's')
                    assert.throws(() => fs.renameSync(at('scratch'), at('pics', 'b.png')), { code: 'EPERM' }, '前提: 開著期間不能直接以改名取代')
                    fs.unlinkSync(at('scratch'))
                }
                let logs = []
                let r = await accept(['a', 'b', 'c'], { log: (s) => logs.push(s) })
                assert.strict.deepStrictEqual(r.map((p) => p.label), ['a', 'b', 'c'])
                assert.strict.deepStrictEqual(logs.map((s) => s.replace(/ → .+$/, '')), ['[accept] a (CHANGED)', '[accept] b (CHANGED)', '[accept] c (CHANGED)'])
                for (let [k, img] of [['a', imgA], ['b', imgB], ['c', imgC]]) {
                    assert.ok(fs.readFileSync(at('pics', `${k}.png`)).equals(img), `${k} 已為新圖`)
                }
                assert.strict.deepStrictEqual(fs.readdirSync(at('pics')).sort(), ['a.png', 'b.png', 'c.png'])
            }
            finally {
                child.stdin.end()
                await gone
            }
        })

        //標準圖 fp 不能直接以改名取代(替身: 目標存在即 EPERM; 檢查段之改名為自己不在此列), 故走移開舊標準圖之路徑; failOf 為其後要失敗之步驟('unlink' 為刪不掉移開者, 'restore' 為就位與移回皆失敗)
        let withMoved = async (fp, failOf, run) => {
            let { renameSync, unlinkSync } = fs
            let deny = (code) => {
                throw Object.assign(new Error(code), { code })
            }
            let isMoved = (p) => p.startsWith(`${fp}.`) && p.endsWith('.tmp')
            fs.renameSync = (from, to) => {
                if (to === fp && from !== fp && (failOf === 'restore' || fs.existsSync(fp))) {
                    deny('EPERM')
                }
                return renameSync(from, to)
            }
            fs.unlinkSync = (p) => {
                if (isMoved(p) && failOf === 'unlink') {
                    deny('EBUSY')
                }
                return unlinkSync(p)
            }
            try {
                await run()
            }
            finally {
                Object.assign(fs, { renameSync, unlinkSync })
            }
            let left = fs.readdirSync(path.dirname(fp)).map((f) => path.join(path.dirname(fp), f)).filter(isMoved)
            assert.strict.equal(left.length, 1, '前提: 舊標準圖留在移開之處')
            assert.ok(fs.readFileSync(left[0]).equals(BASE), '移開者為舊標準圖')
            return left[0]
        }

        it('[R23] 移開之舊標準圖刪不掉: 照常採用, 以 log 告知其路徑; 其後之標籤就位失敗者, 其路徑併入拋出之訊息', async function() {
            for (let isLaterFail of [false, true]) {
                fs.rmSync(at('pics'), { recursive: true, force: true })
                for (let k of ['a', 'b']) {
                    old(at('pics', `${k}.png`))
                }
                await collect({ a: [at('pics', 'a.png'), imgA], b: [at('pics', 'b.png'), imgB] })
                let logs = []
                let msg = ''
                let left = await withMoved(at('pics', 'a.png'), 'unlink', async () => {
                    let run = () => accept(['a', 'b'], { log: (s) => logs.push(s) })
                    if (!isLaterFail) {
                        assert.strict.deepStrictEqual((await run()).map((p) => p.label), ['a', 'b'])
                        return
                    }
                    await blockAt(at('pics', 'b.png'), async () => {
                        await assert.rejects(run(), (e) => {
                            msg = e.message
                            return true
                        })
                    })
                })
                assert.ok(fs.readFileSync(at('pics', 'a.png')).equals(imgA))
                assert.ok(fs.readFileSync(at('pics', 'b.png')).equals(isLaterFail ? BASE : imgB))
                let tip = `a: 已採用, 但舊標準圖刪不掉, 請自行刪除: ${left}`
                if (isLaterFail) {
                    assert.strict.deepStrictEqual(logs, [])
                    assert.strict.deepStrictEqual(msg.split('\n').slice(1, 3), ['  - 已採用: a', '  - 未採用: b'])
                    assert.strict.equal(msg.split('\n').at(-1), `  - ${tip}`)
                }
                else {
                    assert.strict.deepStrictEqual(logs, [`[accept] a (CHANGED) → ${at('pics', 'a.png')}`, `[accept] b (CHANGED) → ${at('pics', 'b.png')}`, `[accept] ${tip}`])
                }
            }
        })

        it('[R23b] 就位失敗而移開之舊標準圖亦移不回: 拋錯並列出舊標準圖現在之路徑, 改回原名即復原; 其餘標籤不變', async function() {
            old(at('pics', 'a.png'))
            await collect({ a: [at('pics', 'a.png'), imgA], c: [at('n1', 'c.png'), imgC] })
            let before = tree(fdBatch)
            let ls = []
            let left = await withMoved(at('pics', 'a.png'), 'restore', async () => {
                await assert.rejects(accept(['a', 'c']), (e) => {
                    ls = e.message.split('\n')
                    return true
                })
            })
            assert.strict.deepStrictEqual(ls.slice(0, 2), ['acceptPendingShots: 未採用任何截圖:', '  - 未採用: a, c'])
            assert.ok(ls[2].startsWith(`  - a: 取代正式標準圖 ${at('pics', 'a.png')} 時失敗(`), ls[2])
            assert.strict.deepStrictEqual(ls.slice(3), [`  - a: 舊標準圖已移開而移不回, 請自行改回原名: ${left}`])
            fs.renameSync(left, at('pics', 'a.png'))
            assert.strict.deepStrictEqual(tree(fdBatch), before)
        })

        it('[R21] 標準圖本身為連結者寫入其指向, 連結仍為連結', async function() {
            //Windows 建立檔案連結須權限, 以不須權限之 junction 代之(判定相同: 皆為連結)
            fs.mkdirSync(at('real'))
            fs.symlinkSync(at('real', 'x.png'), at('link.png'), win ? 'junction' : 'file')
            await collect({ a: [at('link.png'), imgA] })
            await accept(['a'])
            assert.ok(fs.readFileSync(at('real', 'x.png')).equals(imgA))
            assert.strict.equal(fs.lstatSync(at('link.png')).isSymbolicLink(), true)
            assert.strict.deepStrictEqual(fs.readdirSync(fdBatch).sort(), ['link.png', 'real'])
            fs.unlinkSync(at('link.png'))
        })

    })

    it('[R11] 並排裁圖排他建立, 永不覆蓋既有檔(cropDir 誤指標準圖目錄亦不改寫; 外審 F21)', async function() {
        let fpAlias = path.join(fdPics, 'chg__side.png')
        fs.writeFileSync(fpAlias, BASE)
        let before = snap()
        let rs = await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'], cropDir: fdPics })
        assert.strict.equal(path.basename(rs[0].sidePath), 'chg__side-1.png')
        let after = snap()
        assert.strict.deepStrictEqual(after['chg__side.png'], before['chg__side.png'])
        assert.ok(fs.readFileSync(fpAlias).equals(BASE))
        //-1 亦已存在時取 -2, 仍不覆蓋
        let side1 = fs.readFileSync(path.join(fdPics, 'chg__side-1.png'))
        let rs2 = await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'], cropDir: fdPics })
        assert.strict.equal(path.basename(rs2[0].sidePath), 'chg__side-2.png')
        assert.ok(fs.readFileSync(path.join(fdPics, 'chg__side-1.png')).equals(side1))
    })

    it('[R12] 同一證據被不同案例或結局之清單引用(跨行程撞名)即標衝突、不可採用(外審 F16)', async function() {
        let r = (await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'] }))[0]
        let mf = fs.readdirSync(fdPending).find((f) => f.startsWith('flow-eng-E2E-001__') && f.endsWith('__collect.json'))
        let data = JSON.parse(fs.readFileSync(path.join(fdPending, mf), 'utf8'))
        data.caseKey = 'flow-eng-E2E-777'
        data.outcome = 'failed'
        data.records = data.records.filter((x) => x.stem && path.basename(x.stem) === path.basename(r.stem))
        fs.writeFileSync(path.join(fdPending, 'flow-eng-E2E-777__2026-10-28_00-00-00-000__collect.json'), JSON.stringify(data))
        let r2 = (await reviewPendingShots({ pendingDir: fdPending, labels: ['chg'] }))[0]
        assert.strict.deepStrictEqual([r2.conflict, r2.acceptable], [true, false])
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['chg'] }), /chg: 證據同時被不同案例或結局之案例清單引用/)
    })

    it('[R07] since: 只看(與只採用)該時刻之後之證據, 前幾趟殘留之舊證據不列入、不可採用', async function() {
        let all = await reviewPendingShots({ pendingDir: fdPending })
        let toMs = (ts) => Date.parse(ts.replace(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})-(\d{3})$/, '$1T$2:$3:$4.$5Z'))
        let tChg = toMs(all.find((r) => r.label === 'chg').ts)
        let tLegacy = toMs(all.find((r) => r.label === 'legacy').ts)
        assert.ok(tLegacy > tChg)
        let rs = await reviewPendingShots({ pendingDir: fdPending, since: tLegacy })
        assert.ok(rs.some((r) => r.label === 'legacy'))
        assert.ok(!rs.some((r) => r.label === 'chg'))
        assert.strict.deepStrictEqual(await reviewPendingShots({ pendingDir: fdPending, since: new Date(tLegacy + 60000) }), [])
        assert.strict.equal((await reviewPendingShots({ pendingDir: fdPending, since: '2000-01-01T00:00:00Z' })).length, 6)
        await assert.rejects(reviewPendingShots({ pendingDir: fdPending, since: 'x' }), { message: 'reviewPendingShots: invalid opt.since: must be a Date, a number of milliseconds or a date string' })
        let before = snap()
        await assert.rejects(acceptPendingShots({ pendingDir: fdPending, labels: ['chg'], since: tLegacy }), /chg: .+內無此標籤之證據\(since 之後\)/)
        assert.strict.deepStrictEqual(snap(), before)
    })

})
