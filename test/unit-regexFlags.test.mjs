import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import snapshotBaselines from '../src/snapshotBaselines.mjs'
import diffBaselineSnapshots from '../src/diffBaselineSnapshots.mjs'
import findOrphanBaselines from '../src/findOrphanBaselines.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import { HOST, startServer } from './tools/cdnLocalFixture.mjs'


//收正則之選項: 帶 g 或 y 旗標者結果與不帶者相同(不隨檔案或呼叫次序漏判), 傳入之物件(含 lastIndex)不被改動(帳本 sgud/rule/rulebook_input.md R-RX-1)
//  runIsolatedE2e 之 pattern 見 unit-harnessHelpers, compareImageDirs 之 pattern 見 unit-compareImageDirsExt CI19, createCdnLocal 之 allow 見 unit-cdnRouteOnce


let fdTmp = fileURLToPath(new URL('./_tmp/regexFlags/', import.meta.url))


//同一樣式各加旗標: 無旗標者為對照; lastIndex 先設非零
let variants = (source, flags = '') => ['', 'g', 'y', 'gy'].map((f) => {
    let re = new RegExp(source, flags + f)
    re.lastIndex = f === '' ? 0 : 2
    return re
})

let idxOf = (res) => res.map((re) => re.lastIndex)


describe('收正則之選項不受 g、y 旗標影響', function() {

    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('[RF01] snapshotBaselines 之 pattern: 相鄰之檔皆列入; 其後之比對看得出每一檔之改變', function() {
        for (let i = 1; i <= 4; i++) {
            fs.writeFileSync(path.join(fdTmp, `p${i}.PNG`), `v${i}`)
        }
        let all = ['p1.PNG', 'p2.PNG', 'p3.PNG', 'p4.PNG']
        let res = variants('p\\d\\.png$', 'i')
        let snaps = res.map((re) => snapshotBaselines(fdTmp, { pattern: re }))
        assert.deepEqual(snaps.map((s) => Object.keys(s).sort()), res.map(() => all), '四種旗標皆列出全部(i 旗標保留)')
        assert.deepEqual(idxOf(res), [0, 2, 2, 2])
        for (let f of all) {
            let before = snapshotBaselines(fdTmp, { pattern: res[1] })
            fs.writeFileSync(path.join(fdTmp, f), `changed-${f}`)
            let after = snapshotBaselines(fdTmp, { pattern: res[1] })
            assert.deepEqual(diffBaselineSnapshots(before, after).unchanged, false, f)
        }
    })

    it('[RF02] findOrphanBaselines 之 idPattern: 帶 g 者仍取得編號, 不把已宣告案例之圖列為孤兒', function() {
        for (let k of ['E2E-001-a', 'E2E-001-b', 'E2E-002-x', 'E2E-009-z']) {
            fs.writeFileSync(path.join(fdTmp, `eng-${k}.png`), k)
        }
        let res = variants('^(E2E-\\d+)(?=-|$)')
        for (let re of res) {
            let r = findOrphanBaselines({ cases: ['E2E-001-a', 'E2E-002-x'], langs: ['eng'], pathOf: (lang, k) => path.join(fdTmp, `${lang}-${k}.png`), idPattern: re })
            assert.deepEqual(r.map((f) => path.basename(f)), ['eng-E2E-009-z.png'], String(re))
        }
        assert.deepEqual(idxOf(res), [0, 2, 2, 2])
    })

    it('[RF03] createBaselineGate 之 idPattern: 帶旗標者仍以編號對到案例(執行後驗證圖鍵)', function() {
        let res = variants('^(E2E-\\d+)(?=-|$)')
        for (let re of res) {
            let g = createBaselineGate({ langs: ['eng'], cases: [{ name: 'E2E-007-view' }], argv: ['node', 'x.mjs', '--baseline', '--names', 'E2E-007-2-second-stage'], env: {}, idPattern: re })
            assert.deepEqual(g.casesFor('eng').map((c) => c.name), ['E2E-007-view'], String(re))
            assert.equal(g.shouldWrite('eng', 'E2E-007-view', 'E2E-007-2-second-stage'), true, String(re))
        }
        assert.deepEqual(idxOf(res), [0, 2, 2, 2])
    })

    it('[RF04] compareImageDirs 之 drift[].files: 每一張適用之圖皆套用登錄點; 登錄項之其他鍵照用、傳入之物件不被改動', function() {
        let fdA = path.join(fdTmp, 'a')
        let fdB = path.join(fdTmp, 'b')
        fs.mkdirSync(fdA)
        fs.mkdirSync(fdB)
        let png = (d) => {
            let p = new PNG({ width: 4, height: 4 })
            p.data.fill(200)
            p.data[(1 * 4 + 2) * 4] = 200 + d //(2,1) 之 R
            return PNG.sync.write(p)
        }
        for (let i = 1; i <= 4; i++) {
            fs.writeFileSync(path.join(fdA, `eng-${i}.png`), png(8))
            fs.writeFileSync(path.join(fdB, `eng-${i}.png`), png(0))
        }
        let res = variants('^eng-')
        for (let re of res) {
            let drift = [{ x: 2, y: 1, maxDelta: 8, files: re }]
            let r = compareImageDirs(fdA, fdB, { drift })
            assert.deepEqual(r.files.map((f) => f.equivalent), [true, true, true, true], String(re))
            assert.ok(drift[0].files === re, '傳入之登錄項不被改動')
            //對照: 上限低於實際差者不適用
            assert.deepEqual(compareImageDirs(fdA, fdB, { drift: [{ x: 2, y: 1, maxDelta: 7, files: re }] }).files.map((f) => f.equivalent), [false, false, false, false], String(re))
        }
        assert.deepEqual(idxOf(res), [0, 2, 2, 2])
    })

    //spec 句(JSDoc): files 只決定適用哪些檔, 登錄點之其餘各鍵同未給 files 者
    it('[RF08] compareImageDirs 之 drift: 座標與上限由原型繼承(多筆共用)、以存取器或不可列舉屬性提供者, 給了 files 之結果同未給者; 傳入之物件與正則不被改動', function() {
        let fdA = path.join(fdTmp, 'pa')
        let fdB = path.join(fdTmp, 'pb')
        fs.mkdirSync(fdA)
        fs.mkdirSync(fdB)
        let png = (d) => {
            let p = new PNG({ width: 4, height: 4 })
            p.data.fill(200)
            p.data[(1 * 4 + 2) * 4] = 200 + d //(2,1) 之 R
            return PNG.sync.write(p)
        }
        fs.writeFileSync(path.join(fdA, 'shot.png'), png(8))
        fs.writeFileSync(path.join(fdB, 'shot.png'), png(0))
        let base = { x: 2, y: 1, maxDelta: 8 }
        let kinds = {
            '繼承': (files) => Object.assign(Object.create(base), { files }),
            '全部繼承': (files) => Object.create({ ...base, files }),
            '存取器': (files) => ({
                get x() {
                    return 2
                },
                get y() {
                    return 1
                },
                get maxDelta() {
                    return 8
                },
                files
            }),
            '不可列舉': (files) => Object.defineProperties({ files }, { x: { value: 2 }, y: { value: 1 }, maxDelta: { value: 8 } }),
        }
        for (let [k, mk] of Object.entries(kinds)) {
            for (let files of [undefined, null, /^shot/, /^shot/g]) {
                let p = Object.freeze(mk(files))
                assert.equal(compareImageDirs(fdA, fdB, { drift: [p] }).files[0].equivalent, true, `${k} ${files}`)
            }
            assert.equal(compareImageDirs(fdA, fdB, { drift: [mk(/^other/)] }).files[0].equivalent, false, `${k}: 對照, 不適用之檔`)
        }
    })

    it('[RF05] genCdnManifest 之 esm: 相對匯入鏈之每一檔皆解析, 閉包不因旗標而缺檔', async function() {
        let site = {}
        for (let i = 0; i < 4; i++) {
            site[`/m/f${i}.js`] = Buffer.from(i < 3 ? `import './f${i + 1}.js'\n` : 'export default 3\n')
        }
        let srv = await startServer(site)
        try {
            let res = variants('\\/m\\/f\\d\\.js$') //比對之對象為網址之路徑部分
            for (let re of res) {
                let m = await genCdnManifest({ roots: { main: `${HOST}/m/f0.js` }, fetch: srv.fetch, retryDelayMs: 1, concurrency: 1, esm: re })
                assert.deepEqual(Object.keys(m.files), Object.keys(site).map((p) => HOST + p), String(re))
            }
            assert.deepEqual(idxOf(res), [0, 2, 2, 2])
        }
        finally {
            await srv.close()
        }
    })

    it('[RF06] 與預設不同之樣式照用, 其他旗標(i)保留', async function() {
        for (let f of ['p1.PNG', 'q1.PNG', 'sub.txt', 'eng-CASE-001-a.png', 'eng-CASE-001-b.png', 'eng-CASE-009-z.png']) {
            fs.writeFileSync(path.join(fdTmp, f), f)
        }
        assert.deepEqual(Object.keys(snapshotBaselines(fdTmp, { pattern: /p\d\.png$/ig })), ['p1.PNG'])

        let pathOf = (lang, k) => path.join(fdTmp, `${lang}-${k}.png`)
        let orphans = (extra) => findOrphanBaselines({ cases: ['CASE-001-a'], langs: ['eng'], pathOf, ...extra }).map((f) => path.basename(f))
        assert.deepEqual(orphans({ idPattern: /^(case-\d+)(?=-|$)/ig }), ['eng-CASE-009-z.png'])
        assert.notDeepEqual(orphans({}), ['eng-CASE-009-z.png'], '對照: 預設樣式取不出此種編號')

        let should = (extra) => {
            try {
                return createBaselineGate({ langs: ['eng'], cases: [{ name: 'CASE-007-view' }], argv: ['node', 'x.mjs', '--baseline', '--names', 'CASE-007-2-second'], env: {}, ...extra }).shouldWrite('eng', 'CASE-007-view', 'CASE-007-2-second')
            }
            catch (err) {
                return 'rejected'
            }
        }
        assert.equal(should({ idPattern: /^(case-\d+)(?=-|$)/ig }), true)
        assert.equal(should({}), 'rejected', '對照: 預設樣式取不出此種編號, 篩選無對應之案例')

        let fdA = path.join(fdTmp, 'a')
        let fdB = path.join(fdTmp, 'b')
        for (let [fd, v] of [[fdA, 208], [fdB, 200]]) {
            fs.mkdirSync(fd)
            let p = new PNG({ width: 2, height: 2 })
            p.data.fill(200)
            p.data[0] = v
            fs.writeFileSync(path.join(fd, 'eng-1.png'), PNG.sync.write(p))
        }
        let eqv = (files) => compareImageDirs(fdA, fdB, { drift: [{ x: 0, y: 0, maxDelta: 8, files }] }).files[0].equivalent
        assert.equal(eqv(/^ENG-/ig), true)
        assert.equal(eqv(/^cht-/ig), false, '對照: 不適用之檔')

        let srv = await startServer({ '/m/f0.js': Buffer.from('import \'./f1.js\'\n'), '/m/f1.js': Buffer.from('export default 1\n') })
        try {
            let m = await genCdnManifest({ roots: { main: `${HOST}/m/f0.js` }, fetch: srv.fetch, retryDelayMs: 1, esm: /\.JS$/ig })
            assert.deepEqual(Object.keys(m.files), [`${HOST}/m/f0.js`, `${HOST}/m/f1.js`])
        }
        finally {
            await srv.close()
        }
    })

    it('[RF07] 非正則者改用預設; opt.debug 為 true 時警告指出鍵、所需之型別與所用之預設', async function() {
        let site = { '/m/f0.mjs': Buffer.from('import \'./f1.mjs\'\n'), '/m/f1.mjs': Buffer.from('export default 1\n') }
        let srv = await startServer(site)
        let msgs = []
        let dbg = { debug: true, funLog: (m) => msgs.push(m) }
        fs.writeFileSync(path.join(fdTmp, 'eng-E2E-001-a.png'), 'a')
        getOptReader.resetWarned() //同一 tag、鍵每個行程只警告一次: 案前後皆清, 不影響其他檔之警告斷言
        try {
            assert.deepEqual(Object.keys(snapshotBaselines(fdTmp, { pattern: 'png', ...dbg })), ['eng-E2E-001-a.png'])
            assert.deepEqual(findOrphanBaselines({ cases: ['E2E-001-a'], langs: ['eng'], pathOf: (lang, k) => path.join(fdTmp, `${lang}-${k}.png`), idPattern: 'E2E', ...dbg }), [])
            assert.deepEqual(createBaselineGate({ langs: ['eng'], cases: [{ name: 'E2E-001' }], argv: [], env: {}, idPattern: 'E2E', ...dbg }).casesFor('eng').map((c) => c.name), ['E2E-001'])
            assert.deepEqual(Object.keys((await genCdnManifest({ roots: { main: `${HOST}/m/f0.mjs` }, fetch: srv.fetch, retryDelayMs: 1, esm: 'mjs', ...dbg })).files).length, 2)
        }
        finally {
            getOptReader.resetWarned()
            await srv.close()
        }
        let T = '[w-package-tools-e2e '
        assert.deepEqual(msgs, [
            T + 'snapshotBaselines] invalid opt.pattern: must be a RegExp, using default /\\.png$/i',
            T + 'findOrphanBaselines] invalid opt.idPattern: must be a RegExp, using default /^(E2E-\\d+)(?=-|$)/',
            T + 'createBaselineGate] invalid opt.idPattern: must be a RegExp, using default /^(E2E-\\d+)(?=-|$)/',
            T + 'genCdnManifest] invalid opt.esm: must be a RegExp, using default /\\.mjs$/',
        ])
    })

})
