import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import assertBaselineMatch from '../src/assertBaselineMatch.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import reviewPendingShots from '../src/reviewPendingShots.mjs'


//maxDiffPixels 之統一語意(使用端之回饋 2026-12-21 第三輪甲段, 任務 3(c)): 不小於 0 之有限數字才有效(0 有效、只容許零個真不同像素),
//負數、Infinity、NaN、字串、null 皆為無效而取預設 100(不拋錯; opt.debug 恰為 true 時以 funLog 輸出不含值之警告)
//compareImageDirs 另由 unit-compareImageDirsExt 逐案釘住; 本檔釘住其餘三處讀取者: assertBaselineMatch、createBaselineGate(write-mode=changed)、reviewPendingShots(NOISE 判定)
//各站以「真不同像素數 n(0、1、5、6、100、101)是否在容差內」之判定表驅動, 同一張表套到三站(接線逐點測)


let fdTmp = path.resolve('./test/_tmp/maxDiffPixels')
let W = 300
let H = 200

//背景為灰, 於互不相鄰之位置改 n 個像素為黑(皆為「真不同」而非反鋸齒)
function png(n) {
    let p = new PNG({ width: W, height: H })
    for (let i = 0; i < W * H; i++) {
        p.data[i * 4] = 250
        p.data[i * 4 + 1] = 250
        p.data[i * 4 + 2] = 250
        p.data[i * 4 + 3] = 255
    }
    for (let k = 0; k < n; k++) {
        let x = 10 + (k % 100) * 2
        let y = 10 + Math.floor(k / 100) * 3
        let i = (y * W + x) * 4
        p.data[i] = 0
        p.data[i + 1] = 0
        p.data[i + 2] = 0
    }
    return PNG.sync.write(p)
}

let fpBase = path.join(fdTmp, 'base.png')
let NS = [0, 1, 5, 6, 100, 101]

//opt.maxDiffPixels 之各種給法 → 實際容差
let TABLE = [
    { title: '未給 → 預設 100', opt: {}, eff: 100 },
    { title: '數字 5', opt: { maxDiffPixels: 5 }, eff: 5 },
    { title: '數字 0(有效: 只容許零個真不同像素)', opt: { maxDiffPixels: 0 }, eff: 0 },
    { title: '數字 100(同預設)', opt: { maxDiffPixels: 100 }, eff: 100 },
    { title: '負數 -1(無效)→ 預設 100', opt: { maxDiffPixels: -1 }, eff: 100 },
    { title: '負數 -0.5(無效)→ 預設 100', opt: { maxDiffPixels: -0.5 }, eff: 100 },
    { title: 'Infinity(無效)→ 預設 100', opt: { maxDiffPixels: Infinity }, eff: 100 },
    { title: 'NaN(無效)→ 預設 100', opt: { maxDiffPixels: NaN }, eff: 100 },
    { title: '字串 abc(無效)→ 預設 100', opt: { maxDiffPixels: 'abc' }, eff: 100 },
    { title: 'null(無效)→ 預設 100', opt: { maxDiffPixels: null }, eff: 100 },
]


//各站之判定: 真不同像素數 n 是否「在容差內」
let SITES = {
    assertBaselineMatch: {
        tag: '[w-package-tools-e2e assertBaselineMatch]',
        within: async (n, opt) => {
            let fdPending = path.join(fdTmp, 'pending-abm')
            fs.rmSync(fdPending, { recursive: true, force: true })
            try {
                assertBaselineMatch(png(n), fpBase, 'x', { pendingDir: fdPending, warn: () => {}, ...opt })
                return true
            }
            catch (err) {
                assert.ok(/> maxDiffPixels=/.test(err.message), `非預期之錯誤: ${err.message}`)
                return false
            }
            finally {
                fs.rmSync(fdPending, { recursive: true, force: true })
            }
        },
        warns: async (opt) => {
            assertBaselineMatch(png(0), fpBase, 'x', { pendingDir: path.join(fdTmp, 'pending-abm'), ...opt })
        },
    },
    createBaselineGate: {
        tag: '[w-package-tools-e2e createBaselineGate]',
        mk: (opt) => createBaselineGate({ langs: ['eng'], cases: ['E2E-001-x'], argv: ['node', 'x.test.mjs', '--baseline', '--write-mode', 'changed'], env: {}, log: null, ...opt }),
        within: async (n, opt) => {
            let g = SITES.createBaselineGate.mk(opt)
            return g.decideWrite(png(n), fpBase).write === false
        },
        warns: async (opt) => {
            SITES.createBaselineGate.mk(opt)
        },
    },
    reviewPendingShots: {
        tag: '[w-package-tools-e2e reviewPendingShots]',
        within: async (n, opt) => {
            let fdPending = path.join(fdTmp, 'pending-review')
            fs.rmSync(fdPending, { recursive: true, force: true })
            fs.mkdirSync(fdPending, { recursive: true })
            fs.writeFileSync(path.join(fdPending, 'x__2026-12-21_20-00-00-000__capture.png'), png(n))
            fs.writeFileSync(path.join(fdPending, 'x__2026-12-21_20-00-00-000__baseline.png'), png(0))
            let rs = await reviewPendingShots({ pendingDir: fdPending, ...opt })
            fs.rmSync(fdPending, { recursive: true, force: true })
            assert.strict.equal(rs.length, 1)
            assert.ok(['SAME', 'NOISE', 'CHANGED'].includes(rs[0].cls), `非預期之分類: ${rs[0].cls}`)
            return rs[0].cls !== 'CHANGED'
        },
        warns: async (opt) => {
            await reviewPendingShots({ pendingDir: path.join(fdTmp, 'pending-none'), ...opt })
        },
    },
}


describe('maxDiffPixels 之統一語意(assertBaselineMatch、createBaselineGate、reviewPendingShots)', function() {

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        fs.writeFileSync(fpBase, png(0))
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    for (let [name, site] of Object.entries(SITES)) {
        describe(name, function() {

            for (let row of TABLE) {
                it(`[MD-A] ${row.title}: 容差 ${row.eff}(n=${NS.join('、')} 之判定)`, async function() {
                    for (let n of NS) {
                        assert.strict.equal(await site.within(n, row.opt), n <= row.eff, `n=${n} 應${n <= row.eff ? '在' : '超出'}容差 ${row.eff}`)
                    }
                })
            }

            it('[MD-B] 無效值於 debug 時以 funLog 輸出一則不含值之警告; 有效值與未給 debug 皆不輸出', async function() {
                let secret = 'sEcRet-値'
                let run = async (opt) => {
                    getOptReader.resetWarned()
                    let msgs = []
                    await site.warns({ funLog: (m) => msgs.push(m), ...opt })
                    return msgs
                }
                let want = [`${site.tag} invalid opt.maxDiffPixels: must be a non-negative number, using default 100`]
                assert.deepStrictEqual(await run({ maxDiffPixels: -1, debug: true }), want, '負數')
                assert.deepStrictEqual(await run({ maxDiffPixels: Infinity, debug: true }), want, 'Infinity')
                assert.deepStrictEqual(await run({ maxDiffPixels: `x${secret}`, debug: true }), want, '字串(訊息不含傳入之值)')
                assert.deepStrictEqual(await run({ maxDiffPixels: 0, debug: true }), [], '0 有效')
                assert.deepStrictEqual(await run({ maxDiffPixels: 7, debug: true }), [], '7 有效')
                assert.deepStrictEqual(await run({ maxDiffPixels: -1 }), [], '未給 debug 不輸出')
            })

        })
    }

})
