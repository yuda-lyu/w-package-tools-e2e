import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import { PNG } from 'pngjs'
import assertBaselineMatch from '../src/assertBaselineMatch.mjs'
import runBaselineCase from '../src/runBaselineCase.mjs'
import createBaselineCollector from '../src/createBaselineCollector.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import reviewPendingShots from '../src/reviewPendingShots.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import { makeFixture } from './tools/cdnLocalFixture.mjs'


//留給使用者自行清理之輸出資料夾, 於 Windows 拒收任一段以點或空白結尾、或為保留裝置名者(帳本 sgud/rule/rulebook_input.md R-IC-16; runShardedE2e.outDir 見 unit-harnessGuards [SO01])
//  理由: 這類名稱經 node 建立後, 檔案總管與多數程式開不了也刪不掉
//  各站之輸入皆為「即使未拒絕亦不寫入任何東西」者(圖片相同、證據夾不存在、只建立而不執行), 測試不留下刪不掉之名稱


let fdTmp = fileURLToPath(new URL('./_tmp/outDirWinName/', import.meta.url))
let WHY = 'must not contain a name that is reserved on Windows or ends with a dot or space'
let png = PNG.sync.write(new PNG({ width: 20, height: 10 }))
let fdPics = path.join(fdTmp, 'pics')
let fpPic = path.join(fdPics, 'a.png')
let fx = makeFixture(1)


let gateOf = (env, ext = {}) => createBaselineGate({ langs: ['eng'], cases: ['E2E-001-x'], argv: ['node', 'x.test.mjs', '--baseline'], env, log: null, ...ext })

//各站: run 以 dir 為輸出資料夾執行一次; msg 為拒絕之訊息
let SITES = {
    'assertBaselineMatch.pendingDir': {
        msg: `assertBaselineMatch: invalid opt.pendingDir: ${WHY}`,
        run: async (dir) => assertBaselineMatch(png, fpPic, 'x', { pendingDir: dir }),
    },
    'runBaselineCase.pendingDir': {
        msg: `runBaselineCase: invalid opt.pendingDir: ${WHY}`,
        run: async (dir) => runBaselineCase({
            mode: 'compare',
            lang: 'eng',
            name: 'E2E-001',
            launch: async () => ({ close: async () => {} }),
            openPage: async () => ({}),
            run: async () => ({ a: png }),
            pathOf: () => fpPic,
            env: {},
            log: () => {},
            pendingDir: dir,
        }),
    },
    'createBaselineCollector.pendingDir': {
        msg: `createBaselineCollector: invalid opt.pendingDir: ${WHY}`,
        run: async (dir) => createBaselineCollector({ caseKey: 'k', enabled: true, pendingDir: dir, log: () => {} }),
    },
    'reviewPendingShots.cropDir': {
        msg: `reviewPendingShots: invalid opt.cropDir: ${WHY}`,
        run: async (dir) => reviewPendingShots({ pendingDir: path.join(fdTmp, 'none'), cropDir: dir }),
    },
    'compareImageDirs.sideBySideDir': {
        msg: `compareImageDirs: invalid opt.sideBySideDir: ${WHY}`,
        run: async (dir) => compareImageDirs(fdPics, fdPics, { sideBySideDir: dir }),
    },
    'createBaselineGate 之 E2E_BASELINE_OUT_DIR': {
        msg: `invalid E2E_BASELINE_OUT_DIR: ${WHY}`,
        run: async (dir) => gateOf({ E2E_BASELINE_OUT_DIR: dir }),
    },
    'createBaselineGate 之 outDirEnv(自訂變數名)': {
        msg: `invalid MY_OUT: ${WHY}`,
        run: async (dir) => gateOf({ MY_OUT: dir }, { outDirEnv: 'MY_OUT' }),
    },
    'createBaselineGate 之 outDirEnv(變數名非一般識別字者不寫入訊息)': {
        msg: `invalid opt.outDirEnv: ${WHY}`,
        run: async (dir) => gateOf({ 'MY OUT': dir }, { outDirEnv: 'MY OUT' }),
    },
    'createCdnLocal.cacheDir': {
        msg: `createCdnLocal: invalid opt.cacheDir: ${WHY}`,
        run: async (dir) => createCdnLocal({ manifest: fx.manifest, cacheDir: dir }),
    },
}


describe('unit-outDirWinName', function() {

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdPics, { recursive: true })
        fs.writeFileSync(fpPic, png)
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    for (let [name, site] of Object.entries(SITES)) {

        it(`[ON01] ${name}: 任一段以點或空白結尾、或為保留裝置名者拒絕(只於 Windows)`, async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            for (let bad of ['out.', 'out ', 'a./b', 'nul', 'x/con', '...']) {
                await assert.rejects(site.run(`${path.join(fdTmp, 'o')}/${bad}`), { message: site.msg }, JSON.stringify(bad))
            }
            assert.deepEqual(fs.readdirSync(fdTmp), ['pics'], '不留下任何項目')
        })

        it(`[ON02] ${name}: 對照, 一般名稱(含點起首、名稱中間有點、含 . 與 .. 之相對路徑)照常`, async function() {
            for (let ok of ['out', '.out', 'a.b/c', './p/../q']) {
                await site.run(`${path.join(fdTmp, 'o')}/${ok}`)
            }
            assert.deepEqual(fs.readdirSync(fdTmp), ['pics'])
        })

    }

})
