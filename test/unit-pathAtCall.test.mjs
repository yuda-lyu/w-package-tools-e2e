import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import pathAtCall, { cwdAtCall } from '../src/pathAtCall.mjs'


//相對路徑於呼叫當時定案(規格 sgud/rule/rulebook.md R-PATH-AT-CALL): 呼叫後立即切換工作目錄, 其後(等待之後、方法內、計時器內)之讀寫仍在原處, 另一處之同名項目不動;
//  回傳值與訊息維持使用端之原字串; 交給使用端函數與子行程之路徑為絕對路徑
//切換工作目錄影響整個行程, 故全部案例在一個子行程內依序做(tools/pathAtCallChild.mjs), 本檔只斷言其輸出; 中介資料落 ./test/_tmp/pathAtCall, 測完刪除


let fdTmp = path.resolve('./test/_tmp/pathAtCall')
let CHILD = fileURLToPath(new URL('./tools/pathAtCallChild.mjs', import.meta.url))


//B 未被動到
let sameB = (r) => assert.deepEqual(r.b, r.b0)

//夾內某一種檔之個數與內容
let pick = (o, re) => Object.entries(o).filter(([k]) => re.test(k)).map(([, v]) => v)


describe('相對路徑於呼叫當時定案', function() {
    let R = {}

    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        let r = spawnSync(process.execPath, [CHILD, path.join(fdTmp, 'w')], { cwd: fdTmp, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 1 << 26 })
        assert.equal(r.status, 0, `子行程失敗: ${r.stderr}`)
        R = JSON.parse(r.stdout)
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    it('[PC-01] writeBaselineIfChanged: 覆蓋函數等待期間切換者, 標準圖自原處讀、寫到原處; 覆蓋函數收到絕對路徑', function() {
        let r = R.write
        assert.equal(r.err, undefined)
        assert.deepEqual(r.seen, ['A/pics/x.png'])
        assert.deepEqual(r.r, { written: true, reason: 'diff=400px', numDiff: 400 })
        assert.equal(r.a['out/x.png'], '20x20:10')
        assert.equal(r.a['pics/x.png'], '20x20:200')
        sameB(r)
    })

    it('[PC-02] writeBaselineIfChanged: 自訂寫檔函數收到絕對路徑, 以之寫回原處之標準圖', function() {
        let r = R.writeCustom
        assert.equal(r.err, undefined)
        assert.deepEqual(r.seen, ['A/pics/x.png'])
        assert.equal(r.a['pics/x.png'], '20x20:10')
        sameB(r)
    })

    it('[PC-03] acceptPendingShots: 相對之 root 與 pendingDir 以呼叫當時解析, 採用到原處; 回傳之證據路徑為原字串形式', function() {
        let r = R.accept
        assert.equal(r.err, undefined)
        assert.deepEqual(r.r, [['p1', 'pend/p1__capture.png', 'A/pics/p1.png'], ['p2', 'pend/p2__capture.png', 'A/pics/p2.png']])
        assert.deepEqual([r.a['pics/p1.png'], r.a['pics/p2.png']], ['20x20:10', '20x20:20'])
        sameB(r)
    })

    it('[PC-04] acceptPendingShots: 沒有案例清單且未給 root 者, pathOf 之相對路徑以呼叫當時解析', function() {
        let r = R.acceptLegacy
        assert.equal(r.err, undefined)
        assert.deepEqual(r.r, [['p1', 'A/pics/p1.png']])
        assert.equal(r.a['pics/p1.png'], '20x20:10')
        sameB(r)
    })

    it('[PC-05] reviewPendingShots: 第一張裁圖之等待之後, 其餘證據之讀取與裁圖輸出仍在原處; 回傳之路徑為原字串形式', function() {
        let r = R.review
        assert.equal(r.err, undefined)
        assert.deepEqual(r.r, [['p1', 'CHANGED', 'crop/p1__side.png', false], ['p2', 'CHANGED', 'crop/p2__side.png', false]])
        assert.equal(pick(r.a, /^crop\/p\d__side\.png$/).length, 2)
        sameB(r)
    })

    it('[PC-06] createBaselineCollector: 案例清單與證據同處(證據之相對路徑以其產生當時解析), 清單記下當時之工作目錄; 訊息為原字串', function() {
        let r = R.collector
        assert.match(r.msg, /\(案例清單 pend\/eng-E2E-001__TScollect\.json\)$/)
        let [mf] = pick(r.a, /^pend\/eng-E2E-001__.*__collect\.json$/)
        assert.ok(mf, 'A 內應有案例清單')
        assert.equal(JSON.parse(mf).cwd, path.join(fdTmp, 'w', 'collector', 'A'))
        sameB(r)
    })

    it('[PC-07] createBaselineCollector: 沒有證據者, 清單寫到建立當時之 pendingDir', function() {
        let r = R.collectorOwnDir
        assert.equal(pick(r.a, /^pend\/eng-E2E-001__.*__collect\.json$/).length, 1)
        sameB(r)
    })

    it('[PC-08] createTempSettings: 切換後才產生者仍讀寫原處, 清除不動另一處之同名檔; 回傳與 files() 為原字串形式', function() {
        let r = R.settings
        assert.equal(r.err, undefined)
        assert.deepEqual(r.made, { who: 'A', n: 1 })
        assert.deepEqual(r.ret, [true, true])
        assert.deepEqual([r.left, r.inB], [false, true])
        assert.deepEqual([R.settingsCleanup.left, R.settingsCleanup.inB], [false, true])
        sameB(R.settingsCleanup)
    })

    it('[PC-09] createDirLock: 取得後切換者仍持有、他人仍取不到、釋放確實移除原處之鎖; 另一處之同名鎖不動; lockDir 與 ownerFp 為原字串形式', function() {
        let r = R.lock
        assert.deepEqual([r.got, r.held, r.judged, r.again, r.left], [true, true, null, false, false])
        assert.deepEqual(r.names, ['l', 'l/owner.json'])
        sameB(r)
    })

    it('[PC-10] createDirLock: 切換後才取得、殘留之判定與回收, 皆對建立當時之位置', function() {
        assert.deepEqual([R.lockLate.got, R.lockLate.inA, R.lockLate.inB], [true, true, false])
        sameB(R.lockLate)
        assert.deepEqual([R.lockReclaim.judged, R.lockReclaim.r, R.lockReclaim.left], [{ token: 'dead' }, true, false])
        sameB(R.lockReclaim)
    })

    it('[PC-11] runBaselineCase 比對端: 標準圖與證據目錄以呼叫當時解析; compareBuf 收 pathOf 之原字串', function() {
        let r = R.caseCompare
        assert.match(r.msg, /^截圖與標準圖不一致 \(diff=400px > maxDiffPixels=100\): k1 — capture\/baseline\/diff 已存 pend\/k1__TS\*\.png 供 diff$/)
        assert.deepEqual(r.seen, ['./pics/k1.png'])
        assert.equal(pick(r.a, /^pend\/k1__.*__(capture|baseline|diff)\.png$/).length, 3)
        sameB(r)
    })

    it('[PC-12] runBaselineCase 收集模式: 案例清單在原處, 其後由另一工作目錄採用仍寫回原處', function() {
        let r = R.caseCollect
        assert.match(r.msg, /×1\/1 \[eng-E2E-001\]: k1\(400px\)/)
        let [mf] = pick(r.a, /^pend\/eng-E2E-001__.*__collect\.json$/)
        assert.equal(JSON.parse(mf).records[0].baselinePath, './pics/k1.png')
        assert.deepEqual(r.r, ['A/pics/k1.png'])
        assert.equal(r.a['pics/k1.png'], '20x20:10')
        sameB(r)
    })

    it('[PC-13] runBaselineCase 產製端: pathOf 之相對路徑以呼叫當時解析(直接寫出、有變更才改寫、自訂寫檔函數)', function() {
        assert.deepEqual(R.caseRegen.r, ['k1'])
        assert.equal(R.caseRegen.a['pics/k1.png'], '20x20:10')
        sameB(R.caseRegen)
        let r = R.caseRegenKeep
        assert.deepEqual(r.r, [['k2'], ['k1']])
        assert.deepEqual(r.seen, ['A/pics/k2.png'])
        assert.equal(r.a['pics/k2.png'], '20x20:20')
        sameB(r)
    })

    it('[PC-14] createBaselineGate: 判定用之標準圖與相對之輸出目錄以當時解析, outDir 為原字串而 outPath() 為絕對路徑', function() {
        let r = R.caseRegenGate
        assert.equal(r.err, undefined)
        assert.deepEqual(r.r, [['k2'], ['k1']])
        assert.deepEqual([r.outDir, r.outPath], ['out', 'A/out/k2.png'])
        assert.equal(r.a['out/k2.png'], '20x20:20')
        sameB(r)
    })

    it('[PC-15] createDistGuard: 切換後之 useBuild 與 restore 仍對原專案', function() {
        let r = R.distGuard
        assert.equal(r.err, undefined)
        assert.equal(r.mid, 'new')
        assert.deepEqual(r.back, { restored: true, nFiles: 1 })
        assert.equal(r.a['p/dist/x.js'], 'orig')
        sameB(r)
    })

    it('[PC-16] runIsolatedE2e: 等待之後才起之子行程, 其工作目錄為呼叫當時解析之專案根', function() {
        let r = R.isolated
        assert.equal(r.err, undefined)
        assert.deepEqual(r.r, [['e2e-x.test.mjs', 0], ['e2e-y.test.mjs', 0]])
        assert.deepEqual(r.seen, [
            ['A/p', 'A/p/node_modules/mocha/bin/mocha.js', 'test/e2e-x.test.mjs'],
            ['A/p', 'A/p/node_modules/mocha/bin/mocha.js', 'test/e2e-y.test.mjs'],
        ])
        sameB(r)
    })

    it('[PC-17] pathAtCall: 相對路徑以指定之工作目錄解析; 完整之絕對路徑、非字串、空字串原樣交回; 工作目錄取不到時, 只給絕對路徑者照常', function() {
        let cwd = path.join(fdTmp, 'c')
        assert.equal(pathAtCall('a/b', cwd), path.join(cwd, 'a', 'b'))
        assert.equal(pathAtCall('.', cwd), cwd)
        assert.equal(pathAtCall('a'), path.resolve('a'))
        for (let v of ['', undefined, null, 5]) {
            assert.equal(pathAtCall(v, cwd), v)
        }
        let abs = process.platform === 'win32' ? ['C:/a/../b', 'C:\\a', '\\\\h\\s\\a', '//h/s/a'] : ['/a/../b', '//a']
        for (let p of abs) {
            assert.equal(pathAtCall(p, cwd), p)
        }
        if (process.platform === 'win32') {
            assert.equal(pathAtCall('/a', 'D:\\x'), 'D:\\a') //只有根而無磁碟代號者依工作目錄之磁碟
        }
        let keep = process.cwd
        process.cwd = () => {
            throw new Error('ENOENT')
        }
        try {
            assert.equal(cwdAtCall(), undefined)
            assert.equal(pathAtCall(abs[0]), abs[0])
        }
        finally {
            process.cwd = keep
        }
        assert.equal(cwdAtCall(), process.cwd())
    })

})
