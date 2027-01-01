import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'


//compareImageDirs 之擴充(帳本 sgud/rule/rulebook_compare.md R-CI-1～R-CI-9; 使用端「升版視覺比對」之回饋):
//  各檔 maxChannelDelta、回傳 onlyInA 與 summary.onlyInA、opt.sideBySideDir(左 A、中 B、右為差異遮罩之並排圖)。皆為加法, 既有欄位與預設行為不變。
//輸入檢查與配對(規則 R-CI-10～R-CI-17; 規格 dspec 輸入參數之檢測機制 K2、K3、V4; 為行為變更, 見 README〈Breaking changes〉):
//  dirA、dirB 為必填路徑字串且須為既有之可讀資料夾(不存在者不再視為空)、opt 非一般物件之處置、opt 各鍵無效取預設、sizeMismatch 之 sizeA/sizeB、
//  兩側依列舉之檔名逐字配對(大小寫相異者即不同檔)。
//中介檔落 test/_tmp/compareImageDirsExt, 測完即刪


let root = path.resolve('./test/_tmp/compareImageDirsExt')
let dirA = path.join(root, 'A')
let dirB = path.join(root, 'B')
let dirS = path.join(root, 'S')
let MSG_SBS_SAME = 'compareImageDirs: invalid opt.sideBySideDir: must be a directory different from dirA and dirB' //V19: 與來源夾同一夾(含別名)


//逐像素相異之底圖(各像素各通道之值由位置決定, 搬位置或通道即不同), patch 為 [x, y, [r, g, b, a]] 陣列
let mkPng = (w, h, patch = [], salt = 0) => {
    let p = new PNG({ width: w, height: h })
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let i = (y * w + x) * 4
            p.data[i] = (x * 37 + y * 11 + salt) % 200
            p.data[i + 1] = (x * 13 + y * 29 + 50 + salt) % 200
            p.data[i + 2] = (x * 7 + y * 53 + 100 + salt) % 200
            p.data[i + 3] = 255
        }
    }
    for (let [x, y, rgba] of patch) {
        let i = (y * w + x) * 4
        p.data[i] = rgba[0]
        p.data[i + 1] = rgba[1]
        p.data[i + 2] = rgba[2]
        p.data[i + 3] = rgba[3]
    }
    return p
}
let enc = (p, opt) => PNG.sync.write(p, opt)
let write = (d, name, buf) => {
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, name), buf)
}
//取 (x, y) 之 RGBA
let px = (p, x, y) => {
    let i = (y * p.width + x) * 4
    return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]]
}
//B 為 A 加上 patch(各 patch 之值 = A 之該像素各通道加 delta[r,g,b,a])
let shifted = (a, pts) => {
    let b = PNG.sync.read(PNG.sync.write(a))
    for (let [x, y, d] of pts) {
        let i = (y * a.width + x) * 4
        for (let c = 0; c < 4; c++) {
            b.data[i + c] = Math.max(0, Math.min(255, a.data[i + c] + d[c]))
        }
    }
    return b
}
let listFiles = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : [])
let walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : [])
//單色底圖(各像素同值), patch 為 [x, y, [r, g, b]]; 供 pixelmatch 計數之孤立像素差異(不受反鋸齒判定影響)
let solid = (w, h, rgb, patch = []) => {
    let p = new PNG({ width: w, height: h })
    for (let i = 0; i < p.data.length; i += 4) {
        p.data[i] = rgb[0]
        p.data[i + 1] = rgb[1]
        p.data[i + 2] = rgb[2]
        p.data[i + 3] = 255
    }
    for (let [x, y, c] of patch) {
        let i = (y * w + x) * 4
        p.data[i] = c[0]
        p.data[i + 1] = c[1]
        p.data[i + 2] = c[2]
    }
    return p
}
//案名用之值標籤(值可能為不可轉字串者, 不得讓標籤本身拋錯)
let lab = (v) => {
    try {
        return `${typeof v}:${String(v)}`
    }
    catch (err) {
        return typeof v
    }
}


describe('compareImageDirs 擴充: maxChannelDelta、onlyInA、sideBySideDir', function() {

    beforeEach(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    //[CI12] 置於檔首(mutcheck 補案): 輸出夾驗證若變成無窮迴圈(同步懸置), 同行程內之案例會把整個 mocha 卡住而只能逾時; 改於全新子行程跑並設總時限,
    //  懸置即成為紅案(搭 --bail 時先於其餘會懸置之案例失敗, 不致拖到工具逾時)
    it('[CI12] 輸出夾驗證(既有之輸出夾、不存在而上層既有、自身為檔案)於全新子行程內於時限內完成, 不懸置', function() {
        this.timeout(60000)
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        fs.mkdirSync(dirS, { recursive: true }) //既有之輸出夾(驗證之上溯迴圈對既有路徑須立即結束)
        let plain = path.join(root, 'plain-file')
        fs.writeFileSync(plain, 'x')
        let script = [
            `import compareImageDirs from ${JSON.stringify(pathToFileURL(path.resolve('./src/compareImageDirs.mjs')).href)}`,
            `let [A, B, S, N, P] = JSON.parse(process.argv[1])`,
            `let out = []`,
            `out.push(compareImageDirs(A, B, { sideBySideDir: S }).files[0].sideBySide)`,
            `out.push(compareImageDirs(A, B, { sideBySideDir: N }).files[0].sideBySide)`,
            `try { compareImageDirs(A, B, { sideBySideDir: P }) } catch (err) { out.push(err.message) }`,
            `console.log(JSON.stringify(out))`,
        ].join('\n')
        let nested = path.join(dirS, 'sub', 'deeper')
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify([dirA, dirB, dirS, nested, plain])], { encoding: 'utf8', timeout: 20000, windowsHide: true })
        assert.strictEqual(r.status, 0, `status=${r.status} signal=${r.signal} error=${r.error && r.error.code} stderr=${String(r.stderr).slice(0, 300)}`)
        assert.deepStrictEqual(JSON.parse(r.stdout.trim()), [path.join(dirS, 'd.png'), path.join(nested, 'd.png'), 'compareImageDirs: invalid opt.sideBySideDir: must be a path whose nearest existing parent is a directory'])
    })

    it('[CI01] maxChannelDelta: 相異像素之 RGBA 四通道差之最大值(取各通道、各像素之最大); 相同者 0; missingInB、sizeMismatch 為 null', function() {
        let a = mkPng(8, 6)
        //單通道各一檔: 最大差落在不同通道, 只算 R 或只算 RGB 者無法全對
        let cases = {
            'r.png': [[1, 1, [5, 0, 0, 0]]],
            'g.png': [[2, 2, [0, 40, 0, 0]]],
            'b.png': [[3, 3, [0, 0, -12, 0]]],
            'a.png': [[4, 4, [0, 0, 0, -90]]],
            //多像素: 各通道差 R 7、G 31、B 16(基準值 14 + 16 = 30, 不被截為 0)、alpha 差 3 → 最大 31; 最大者非首個亦非末個像素
            'multi.png': [[0, 0, [7, 0, 0, 0]], [5, 3, [0, 31, 0, 0]], [7, 5, [0, 0, 16, -3]]],
        }
        let want = { 'r.png': 5, 'g.png': 40, 'b.png': 12, 'a.png': 90, 'multi.png': 31 }
        for (let [f, pts] of Object.entries(cases)) {
            write(dirA, f, enc(shifted(a, pts)))
            write(dirB, f, enc(a))
        }
        //位元組相同、RGBA 相同但編碼不同(掃描列濾波)、只在 A、尺寸不同
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'reenc.png', enc(a, { filterType: 0 }))
        write(dirB, 'reenc.png', enc(a, { filterType: 4 }))
        write(dirA, 'new.png', enc(a))
        write(dirA, 'size.png', enc(mkPng(8, 7)))
        write(dirB, 'size.png', enc(a))
        let r = compareImageDirs(dirA, dirB)
        let by = Object.fromEntries(r.files.map((f) => [f.file, f]))
        for (let [f, v] of Object.entries(want)) {
            assert.strictEqual(by[f].maxChannelDelta, v, `${f}: ${JSON.stringify(by[f])}`)
        }
        assert.strictEqual(by['same.png'].bytesEqual, true)
        assert.strictEqual(by['same.png'].maxChannelDelta, 0)
        assert.strictEqual(by['reenc.png'].bytesEqual, false)
        assert.strictEqual(by['reenc.png'].rgbaEqual, true)
        assert.strictEqual(by['reenc.png'].maxChannelDelta, 0, 'RGBA 相同(位元組不同): 0')
        assert.strictEqual(by['new.png'].status, 'missingInB')
        assert.strictEqual(by['new.png'].maxChannelDelta, null)
        assert.strictEqual(by['size.png'].status, 'sizeMismatch')
        assert.strictEqual(by['size.png'].maxChannelDelta, null)
        //任一檔皆有此欄位(型別為 number 或 null)
        assert.ok(r.files.every((f) => f.maxChannelDelta === null || Number.isInteger(f.maxChannelDelta)), JSON.stringify(r.files.map((f) => f.maxChannelDelta)))
    })

    it('[CI02] maxChannelDelta 與等價層、容差層無關: 登錄漂移點內之相異像素仍計入最大差; 容差內之相異亦計入', function() {
        let a = mkPng(8, 6)
        write(dirA, 'eng-x.png', enc(shifted(a, [[1, 1, [8, 0, 0, 0]]])))
        write(dirB, 'eng-x.png', enc(a))
        let r = compareImageDirs(dirA, dirB, { drift: [{ x: 1, y: 1, maxDelta: 9 }] })
        let f = r.files[0]
        assert.strictEqual(f.equivalent, true, '前提: 漂移點內視為等價')
        assert.strictEqual(f.maxChannelDelta, 8, '等價者之最大差仍如實回報(不歸零)')
        assert.strictEqual(f.rgbaDiff, 1)
    })

    it('[CI03] onlyInA: 在 A 而不在 B 之檔名(已排序), 與 status:missingInB 同一集合; summary.onlyInA 為其筆數; 其餘 summary 鍵與值不變', function() {
        let a = mkPng(4, 4)
        write(dirA, 'zz-new.png', enc(a))
        write(dirA, 'aa-new.png', enc(a))
        write(dirA, 'both.png', enc(a))
        write(dirA, 'note.txt', Buffer.from('not a png'))
        write(dirB, 'both.png', enc(a))
        write(dirB, 'only-b.png', enc(a))
        let r = compareImageDirs(dirA, dirB)
        assert.deepStrictEqual(r.onlyInA, ['aa-new.png', 'zz-new.png'])
        assert.deepStrictEqual(r.onlyInA, r.files.filter((f) => f.status === 'missingInB').map((f) => f.file))
        assert.deepStrictEqual(r.onlyInB, ['only-b.png'])
        assert.deepStrictEqual(r.summary, { total: 3, bytesEqual: 1, rgbaEqual: 1, equivalent: 1, withinTolerance: 1, exceeded: 0, missingInB: 2, sizeMismatch: 0, onlyInB: 1, onlyInA: 2 })
        assert.strictEqual(r.summary.onlyInA, r.summary.missingInB, '兩者同一集合')
        //無檔: A 為既有之空資料夾 → 空陣列與 0(A 目錄不存在者改為拋錯, 見 [CI16])
        let emptyA = path.join(root, 'emptyA')
        fs.mkdirSync(emptyA, { recursive: true })
        let r0 = compareImageDirs(emptyA, dirB)
        assert.deepStrictEqual([r0.files, r0.onlyInA, r0.summary.onlyInA, r0.onlyInB], [[], [], 0, ['both.png', 'only-b.png']])
        //套用 pattern: 只在 A 之 txt 在 pattern 外, 不列入
        let r1 = compareImageDirs(dirA, dirB, { pattern: /\.txt$/ })
        assert.deepStrictEqual([r1.onlyInA, r1.files.length], [['note.txt'], 1])
    })

    it('[CI04] 未給 sideBySideDir(含 undefined、null)不寫任何檔、不建任何夾, 各檔 sideBySide 為 null', function() {
        let a = mkPng(6, 6)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [30, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let snap = () => [...walk(root), ...fs.readdirSync(root).filter((e) => fs.statSync(path.join(root, e)).isDirectory()).map((e) => `[dir]${e}`)].sort()
        let before = snap()
        for (let opt of [undefined, {}, { sideBySideDir: undefined }, { sideBySideDir: null }]) {
            let r = compareImageDirs(dirA, dirB, opt)
            assert.strictEqual(r.files[0].sideBySide, null, JSON.stringify(opt))
            assert.deepStrictEqual(snap(), before, `${JSON.stringify(opt)}: 不得寫任何檔或建夾`)
        }
        assert.ok(!fs.existsSync(dirS))
    })

    it('[CI05] sideBySideDir: 只對「非 RGBA 相同」之檔寫一張同名 PNG(寬 3 倍、高同); 位元組相同、RGBA 相同(編碼不同)、缺檔、尺寸不同者不寫; 輸出夾無其他檔', function() {
        let a = mkPng(8, 6)
        let b = shifted(a, [[1, 1, [10, 0, 0, 0]]])
        write(dirA, 'diff.png', enc(b))
        write(dirB, 'diff.png', enc(a))
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'reenc.png', enc(a, { filterType: 0 }))
        write(dirB, 'reenc.png', enc(a, { filterType: 4 }))
        write(dirA, 'new.png', enc(a))
        write(dirA, 'size.png', enc(mkPng(8, 7)))
        write(dirB, 'size.png', enc(a))
        let r = compareImageDirs(dirA, dirB, { sideBySideDir: dirS })
        assert.deepStrictEqual(listFiles(dirS), ['diff.png'])
        let by = Object.fromEntries(r.files.map((f) => [f.file, f]))
        assert.strictEqual(by['diff.png'].sideBySide, path.join(path.resolve(dirS), 'diff.png'))
        for (let f of ['same.png', 'reenc.png', 'new.png', 'size.png']) {
            assert.strictEqual(by[f].sideBySide, null, f)
        }
        let out = PNG.sync.read(fs.readFileSync(by['diff.png'].sideBySide))
        assert.deepStrictEqual([out.width, out.height], [8 * 3, 6])
        //來源之 A、B 不被動到
        assert.ok(fs.readFileSync(path.join(dirA, 'same.png')).equals(enc(a)))
    })

    it('[CI06] 並排圖內容: 左段 = A 逐像素、中段 = B 逐像素、右段 = 差異遮罩(相異像素紅 255,0,0,255; 相同像素淡化之灰); 互換 A、B 則左中互換', function() {
        let w = 9
        let h = 7
        let a = mkPng(w, h)
        //相異像素: 單通道(R、G、B 各一處)、只有 alpha、差 1 級; 其餘相同
        let pts = [[0, 0, [1, 0, 0, 0]], [3, 2, [0, 25, 0, 0]], [5, 4, [0, 0, -40, 0]], [8, 6, [0, 0, 0, -77]], [4, 5, [0, 0, 1, 0]]]
        let b = shifted(a, pts)
        write(dirA, 'p.png', enc(a))
        write(dirB, 'p.png', enc(b))
        let r = compareImageDirs(dirA, dirB, { sideBySideDir: dirS })
        let out = PNG.sync.read(fs.readFileSync(path.join(dirS, 'p.png')))
        assert.deepStrictEqual([out.width, out.height], [w * 3, h])
        let isDiff = new Set(pts.map(([x, y]) => `${x},${y}`))
        let nRed = 0
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                assert.deepStrictEqual(px(out, x, y), px(a, x, y), `左段 (${x},${y}) 應為 A`)
                assert.deepStrictEqual(px(out, w + x, y), px(b, x, y), `中段 (${x},${y}) 應為 B`)
                let m = px(out, 2 * w + x, y)
                if (isDiff.has(`${x},${y}`)) {
                    nRed++
                    assert.deepStrictEqual(m, [255, 0, 0, 255], `右段 (${x},${y}) 相異像素應標紅`)
                }
                else {
                    let [ar, ag, ab] = px(a, x, y)
                    let g = Math.round((ar + ag + ab) / 3 * 0.25 + 191)
                    assert.deepStrictEqual(m, [g, g, g, 255], `右段 (${x},${y}) 相同像素應淡化為灰 ${g}`)
                }
            }
        }
        assert.strictEqual(nRed, pts.length)
        assert.strictEqual(r.files[0].rgbaDiff, pts.length, '遮罩之紅色像素數 = rgbaDiff')
        //互換: 左為(原)B、中為(原)A, 遮罩之紅點集合不變
        fs.rmSync(dirS, { recursive: true, force: true })
        compareImageDirs(dirB, dirA, { sideBySideDir: dirS })
        let sw = PNG.sync.read(fs.readFileSync(path.join(dirS, 'p.png')))
        assert.deepStrictEqual([px(sw, 0, 0), px(sw, w, 0)], [px(b, 0, 0), px(a, 0, 0)])
        assert.deepStrictEqual(px(sw, 2 * w + 3, 2), [255, 0, 0, 255])
    })

    it('[CI07] 登錄漂移點內(等價)之相異檔亦寫並排圖(判準為「非 RGBA 相同」); 並排圖之有無不影響其餘回傳欄位', function() {
        let a = mkPng(8, 6)
        write(dirA, 'eng-x.png', enc(shifted(a, [[1, 1, [8, 0, 0, 0]]])))
        write(dirB, 'eng-x.png', enc(a))
        write(dirA, 'big.png', enc(shifted(a, [[2, 2, [120, 0, 0, 0]], [3, 3, [0, 0, 90, 0]]])))
        write(dirB, 'big.png', enc(a))
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'new.png', enc(a))
        write(dirB, 'old.png', enc(a))
        let opt = { drift: [{ x: 1, y: 1, maxDelta: 9, files: /^eng-/ }], maxDiffPixels: 5 }
        let plain = compareImageDirs(dirA, dirB, opt)
        let withSbs = compareImageDirs(dirA, dirB, { ...opt, sideBySideDir: dirS })
        assert.deepStrictEqual(listFiles(dirS), ['big.png', 'eng-x.png'])
        let strip = (r) => ({ ...r, files: r.files.map(({ sideBySide, ...rest }) => rest) })
        assert.deepStrictEqual(strip(withSbs), strip(plain), '其餘回傳欄位逐一相同')
        assert.strictEqual(withSbs.files.find((f) => f.file === 'eng-x.png').equivalent, true)
    })

    it('[CI08] 輸出夾: 不存在則(含多層)建立; 相對路徑依工作目錄; 再次執行覆寫同名並排圖; 工作目錄之外不留檔', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let rel = path.relative(process.cwd(), path.join(root, 'out', 'deep', 'er'))
        assert.ok(!path.isAbsolute(rel) && rel.startsWith('test'), rel)
        let r = compareImageDirs(dirA, dirB, { sideBySideDir: rel })
        assert.deepStrictEqual(listFiles(path.join(root, 'out', 'deep', 'er')), ['d.png'])
        assert.strictEqual(r.files[0].sideBySide, path.resolve(rel, 'd.png'))
        //改 A 之內容後再跑: 同名檔被覆寫為新內容
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]], [4, 4, [0, 60, 0, 0]]])))
        compareImageDirs(dirA, dirB, { sideBySideDir: rel })
        let out = PNG.sync.read(fs.readFileSync(path.join(root, 'out', 'deep', 'er', 'd.png')))
        assert.deepStrictEqual(px(out, 10 + 4, 4), [255, 0, 0, 255], '第二次之相異點(4,4)已在遮罩')
    })

    it('[CI09] sideBySideDir 為寫入目標: 給了而無效(非字串、空字串、空白、含 NUL、與 dirA 或 dirB 同一夾、自身或最近之既有上層為檔案)即拒絕, 固定訊息不回顯值, 先於任何寫入', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let bytesA = fs.readFileSync(path.join(dirA, 'd.png'))
        let bytesB = fs.readFileSync(path.join(dirB, 'd.png'))
        let secret = 'zzSECRETzz'
        let bad = [123, true, {}, [], ['x'], () => dirS, '', '   ', `a\0${secret}`, Object(dirS)]
        for (let v of bad) {
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: v }), (err) => {
                assert.strictEqual(err.message, 'compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string', String(typeof v))
                assert.ok(!err.message.includes(secret))
                return true
            }, `值 ${typeof v} ${JSON.stringify(v)}`)
        }
        assert.ok(!fs.existsSync(dirS), '無效值先於寫入: 不建夾')
        //與來源同夾(會以並排圖覆寫來源圖): 絕對、相對、結尾斜線、含 . 與 .. 之寫法皆拒(連結別名與 Windows 大小寫見 [CI10])
        //含 . 與 .. 者以字串接成(path.join 會先正規化, 等於直接傳 dirB, 送不進未正規化之路徑)
        let raw = `${dirB}${path.sep}x${path.sep}..`
        assert.notStrictEqual(raw, path.normalize(raw), '前提: 送入者為未正規化之字串')
        let same = [dirA, dirA + path.sep, path.relative(process.cwd(), dirB), raw, `${dirA}${path.sep}.`]
        for (let v of same) {
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: v }), { message: MSG_SBS_SAME }, v)
        }
        assert.ok(fs.readFileSync(path.join(dirA, 'd.png')).equals(bytesA), '來源 A 未被覆寫')
        assert.ok(fs.readFileSync(path.join(dirB, 'd.png')).equals(bytesB), '來源 B 未被覆寫')
        //自身為既有檔案、或最近之既有上層為檔案: 以固定詞彙先拒(不待首次寫入才以系統訊息失敗; 無差異檔時亦拒)
        let fileAsDir = path.join(root, 'plain-file')
        fs.writeFileSync(fileAsDir, 'x')
        let notDir = { message: 'compareImageDirs: invalid opt.sideBySideDir: must be a path whose nearest existing parent is a directory' }
        for (let v of [fileAsDir, path.join(fileAsDir, 'sub', 'deeper')]) {
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: v }), notDir, v)
            assert.throws(() => compareImageDirs(dirA, dirA, { sideBySideDir: v }), notDir, `${v}(無差異檔)`)
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: v }), (err) => !err.message.includes(root), '訊息不含路徑')
        }
        assert.strictEqual(fs.readFileSync(fileAsDir, 'utf8'), 'x', '既有檔案未被動到')
        assert.deepStrictEqual(fs.readdirSync(root).filter((e) => e !== 'A' && e !== 'B').sort(), ['plain-file'], '未建任何夾')
        //dirA 之子夾為合法輸出夾(不是來源夾本身)
        compareImageDirs(dirA, dirB, { sideBySideDir: path.join(dirA, 'sbs') })
        assert.deepStrictEqual(listFiles(path.join(dirA, 'sbs')), ['d.png'])
        assert.ok(fs.readFileSync(path.join(dirA, 'd.png')).equals(bytesA))
    })

    it('[CI10] sideBySideDir 為來源夾之別名(目錄連結; Windows 另含大小寫不同之寫法)亦拒, 且來源圖不被覆寫(README §2.14 之主張)', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let bytesA = fs.readFileSync(path.join(dirA, 'd.png'))
        let link = path.join(root, 'alias-of-A')
        fs.symlinkSync(dirA, link, 'junction') //Windows 為 junction(免系統管理員權限), 其他平台為目錄符號連結
        try {
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: link }), { message: MSG_SBS_SAME }, '連結別名')
            assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: `${link}${path.sep}.` }), { message: MSG_SBS_SAME }, '連結別名(帶 ., 未經 path.join 正規化)')
            if (process.platform === 'win32') {
                assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: dirA.toUpperCase() }), { message: MSG_SBS_SAME }, '大小寫不同')
                assert.throws(() => compareImageDirs(dirA, dirB, { sideBySideDir: dirB.toLowerCase() }), { message: MSG_SBS_SAME }, '大小寫不同(B)')
            }
            assert.deepStrictEqual(listFiles(dirA), ['d.png'], '拒絕先於寫入: 來源夾內未多出檔')
            assert.ok(fs.readFileSync(path.join(dirA, 'd.png')).equals(bytesA), '來源 A 未被覆寫')
        }
        finally {
            fs.rmSync(link, { force: true }) //只移除連結本身(不跟進)
            assert.ok(fs.existsSync(path.join(dirA, 'd.png')), '移除連結後來源夾仍完好')
        }
    })

    it('[CI10b] Windows 上路徑之同一性以檔名之比對鍵判定: 鍵相同者(磁碟上雖可並存)亦拒, 且不建立該夾', function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let a = mkPng(5, 5)
        let src = path.join(root, 'kk')
        write(src, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let same = path.join(root, '\u{212A}k') //克耳文符號與 k 之比對鍵相同
        assert.throws(() => compareImageDirs(src, dirB, { sideBySideDir: same }), { message: MSG_SBS_SAME })
        assert.ok(!fs.existsSync(same))
        //對照: 鍵不同者照寫
        let other = path.join(root, 'kk2')
        compareImageDirs(src, dirB, { sideBySideDir: other })
        assert.deepStrictEqual(listFiles(other), ['d.png'])
    })

    it('[CI11] 給了 sideBySideDir 而無任何應寫之檔(全相同、只缺檔、只尺寸不同)時不建輸出夾(首次要寫時才建), 各檔 sideBySide 為 null', function() {
        let a = mkPng(6, 5)
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'reenc.png', enc(a, { filterType: 0 }))
        write(dirB, 'reenc.png', enc(a, { filterType: 4 }))
        write(dirA, 'new.png', enc(a))
        write(dirA, 'size.png', enc(mkPng(6, 6)))
        write(dirB, 'size.png', enc(a))
        let out = path.join(root, 'out', 'deep')
        let r = compareImageDirs(dirA, dirB, { sideBySideDir: out })
        assert.deepStrictEqual(r.files.map((f) => f.sideBySide), [null, null, null, null], '無一檔寫出')
        assert.ok(!fs.existsSync(path.join(root, 'out')), '無應寫之檔: 輸出夾(含上層)皆不建立')
        //有差異檔時才建: 同一輸出夾, 加入一個差異檔後建立
        write(dirA, 'diff.png', enc(shifted(a, [[1, 1, [9, 0, 0, 0]]])))
        write(dirB, 'diff.png', enc(a))
        compareImageDirs(dirA, dirB, { sideBySideDir: out })
        assert.deepStrictEqual(listFiles(out), ['diff.png'])
    })

    //[CI13][CI14] mutcheck 補案: 既有欄位之逐欄全等與容差邊界、不存在路徑之大小寫同一性
    it('[CI13] 各檔回傳物件之全欄位(逐欄全等): 缺檔、尺寸不同、位元組相同、RGBA 相同而編碼不同、RGBA 相異; withinTolerance 以 numDiff <= maxDiffPixels 判(預設 100, 含等號)', function() {
        let a = mkPng(8, 6)
        //三個相異像素(R +100 於 (1,1)、G -100 於 (4,2)、B +100 於 (6,5); 皆不被截值), 最大通道差 100
        let b = shifted(a, [[1, 1, [100, 0, 0, 0]], [4, 2, [0, -100, 0, 0]], [6, 5, [0, 0, 100, 0]]])
        write(dirA, 'diff.png', enc(b))
        write(dirB, 'diff.png', enc(a))
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'reenc.png', enc(a, { filterType: 0 }))
        write(dirB, 'reenc.png', enc(a, { filterType: 4 }))
        write(dirA, 'new.png', enc(a))
        write(dirA, 'size.png', enc(mkPng(8, 7)))
        write(dirB, 'size.png', enc(a))
        let r = compareImageDirs(dirA, dirB)
        let by = Object.fromEntries(r.files.map((f) => [f.file, f]))
        let nd = by['diff.png'].numDiff
        assert.ok(nd >= 1 && nd <= 100, `前提: 相異像素數須落在預設容差內(1～100), 實得 ${nd}`)
        //sizeA、sizeB(尺寸不同時才有值, 其餘為 null)為本輪新增之欄位, 見 [CI21]
        assert.deepStrictEqual(by['diff.png'], { file: 'diff.png', status: 'ok', bytesEqual: false, rgbaEqual: false, rgbaDiff: 3, rgbaDiffBox: { x0: 1, y0: 1, x1: 6, y1: 5 }, maxChannelDelta: 100, equivalent: false, numDiff: nd, withinTolerance: true, sideBySide: null, sizeA: null, sizeB: null })
        assert.deepStrictEqual(by['same.png'], { file: 'same.png', status: 'ok', bytesEqual: true, rgbaEqual: true, rgbaDiff: 0, rgbaDiffBox: null, maxChannelDelta: 0, equivalent: true, numDiff: 0, withinTolerance: true, sideBySide: null, sizeA: null, sizeB: null })
        assert.deepStrictEqual(by['reenc.png'], { file: 'reenc.png', status: 'ok', bytesEqual: false, rgbaEqual: true, rgbaDiff: 0, rgbaDiffBox: null, maxChannelDelta: 0, equivalent: true, numDiff: 0, withinTolerance: true, sideBySide: null, sizeA: null, sizeB: null })
        assert.deepStrictEqual(by['new.png'], { file: 'new.png', status: 'missingInB', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null, sizeA: null, sizeB: null })
        assert.deepStrictEqual(by['size.png'], { file: 'size.png', status: 'sizeMismatch', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null, sizeA: { width: 8, height: 7 }, sizeB: { width: 8, height: 6 } })
        //容差之邊界(含等號): maxDiffPixels 等於 numDiff 仍在容差內, 少 1 即超出; 0 時超出
        let at = (maxDiffPixels) => compareImageDirs(dirA, dirB, { maxDiffPixels }).files.find((f) => f.file === 'diff.png')
        assert.strictEqual(at(nd).withinTolerance, true, `maxDiffPixels = numDiff(${nd})`)
        assert.strictEqual(at(nd - 1).withinTolerance, false, 'maxDiffPixels = numDiff - 1')
        assert.strictEqual(at(0).withinTolerance, false, 'maxDiffPixels = 0')
        assert.strictEqual(compareImageDirs(dirA, dirB, { maxDiffPixels: nd - 1 }).summary.exceeded, 1, 'exceeded 隨之')
    })

    //[CI14] 原為「來源夾不存在時 sideBySideDir 與之大小寫同一性」; 來源夾不存在已一律拋錯(見 [CI16]), 該前提不再可達, 改釘「來源夾之檢查先於 sideBySideDir 之同一性比對」之順序
    it('[CI14] 來源夾之檢查先於 sideBySideDir 之同一性比對: 來源夾不存在時報 dirA 或 dirB 之訊息, 不是 sideBySideDir 之同一性訊息(不論 sideBySideDir 與之是否同名或僅大小寫相異)', function() {
        let a = path.join(root, 'CaseA')
        let alias = path.join(root, 'casea')
        write(dirA, 'x.png', enc(mkPng(3, 3)))
        write(dirB, 'x.png', enc(mkPng(3, 3)))
        assert.ok(!fs.existsSync(a) && !fs.existsSync(alias), '前提: 兩者皆不存在')
        for (let sbs of [alias, a]) {
            assert.throws(() => compareImageDirs(a, dirB, { sideBySideDir: sbs }), (err) => {
                assert.strictEqual(err.message, 'compareImageDirs: invalid dirA: must be an existing readable directory')
                return true
            })
            assert.throws(() => compareImageDirs(dirA, a, { sideBySideDir: sbs }), (err) => {
                assert.strictEqual(err.message, 'compareImageDirs: invalid dirB: must be an existing readable directory')
                return true
            })
        }
        assert.ok(!fs.existsSync(a) && !fs.existsSync(alias), '未建任何夾')
    })

})


describe('compareImageDirs 輸入檢查(dirA、dirB、opt)、sizeA/sizeB、檔名逐字配對', function() {

    let MSG_A_STR = 'compareImageDirs: invalid dirA: must be a non-empty path string'
    let MSG_B_STR = 'compareImageDirs: invalid dirB: must be a non-empty path string'
    let MSG_A_DIR = 'compareImageDirs: invalid dirA: must be an existing readable directory'
    let MSG_B_DIR = 'compareImageDirs: invalid dirB: must be an existing readable directory'
    let MSG_OPT = 'compareImageDirs: invalid opt: must be a readable object'
    let MSG_SBS = 'compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string'
    let secret = 'zzSECRETzz'

    //斷言拋出之訊息逐字等於 msg, 且不含 secret 與夾具根(固定詞彙、不回顯值與路徑)
    let thrown = (fn, msg, label) => {
        assert.throws(fn, (err) => {
            assert.strictEqual(err.message, msg, label)
            assert.ok(!err.message.includes(secret), `${label}: 訊息不得回顯值`)
            assert.ok(!err.message.includes(root), `${label}: 訊息不得含路徑`)
            return true
        }, label)
    }

    beforeEach(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })
    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    it('[CI15] dirA、dirB 為必填路徑字串(dspec K2): 非字串、空字串、空白、含 NUL 即拋固定訊息(含參數名、不回顯值), 先 dirA 後 dirB, 先於 opt, 先於任何寫入', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let bad = [undefined, null, 123, true, {}, [], ['x'], () => dirA, '', '   ', `a\0${secret}`, Object(dirA)]
        for (let v of bad) {
            thrown(() => compareImageDirs(v, dirB), MSG_A_STR, `dirA ${lab(v)}`)
            thrown(() => compareImageDirs(dirA, v), MSG_B_STR, `dirB ${lab(v)}`)
        }
        //兩者皆無效: 先報 dirA
        thrown(() => compareImageDirs(null, 5), MSG_A_STR, '兩者皆無效')
        //dirA、dirB 之檢查先於 opt: opt 亦無效時報 dirA 或 dirB 之訊息
        thrown(() => compareImageDirs(null, dirB, 'not-an-object'), MSG_A_STR, 'dirA 無效且 opt 無效')
        thrown(() => compareImageDirs(dirA, '', 123), MSG_B_STR, 'dirB 無效且 opt 無效')
        //先於任何寫入: 有差異檔且給了有效之輸出夾, 亦不建夾不寫檔
        thrown(() => compareImageDirs(null, dirB, { sideBySideDir: dirS }), MSG_A_STR, '先於寫入(dirA)')
        thrown(() => compareImageDirs(dirA, null, { sideBySideDir: dirS }), MSG_B_STR, '先於寫入(dirB)')
        assert.ok(!fs.existsSync(dirS), '不得建輸出夾')
    })

    it('[CI16] 不存在或不是資料夾之 dirA、dirB 一律拋錯(不再視為空, 避免兩側皆空而假綠 0 差異): 固定訊息含參數名、不回顯路徑; 兩者皆無效報 dirA; 先於 sideBySideDir 與任何寫入; 既有之空資料夾仍合法', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let none = path.join(root, `none-${secret}`)
        let plain = path.join(root, `plain-${secret}`)
        fs.writeFileSync(plain, 'x')
        let under = path.join(plain, 'sub') //上層為檔案
        for (let bad of [none, plain, under]) {
            thrown(() => compareImageDirs(bad, dirB), MSG_A_DIR, `dirA ${path.basename(bad).slice(0, 4)}`)
            thrown(() => compareImageDirs(dirA, bad), MSG_B_DIR, `dirB ${path.basename(bad).slice(0, 4)}`)
        }
        //兩側皆不存在(原行為: 皆視為空 → 0 差異之假綠): 拋錯, 且報 dirA(不是 dirB, 也不是 must differ)
        thrown(() => compareImageDirs(none, none), MSG_A_DIR, '兩側皆不存在')
        thrown(() => compareImageDirs(none, plain), MSG_A_DIR, '兩者皆無效')
        thrown(() => compareImageDirs(none, path.join(root, 'none2')), MSG_A_DIR, '兩側不同之不存在路徑')
        //先於 sideBySideDir 之檢查與寫入
        thrown(() => compareImageDirs(none, dirB, { sideBySideDir: dirS }), MSG_A_DIR, '先於寫入(dirA)')
        thrown(() => compareImageDirs(dirA, none, { sideBySideDir: dirS }), MSG_B_DIR, '先於寫入(dirB)')
        thrown(() => compareImageDirs(none, dirB, { sideBySideDir: dirB }), MSG_A_DIR, '先於 sideBySideDir 之同一性比對')
        assert.ok(!fs.existsSync(dirS), '不得建輸出夾')
        assert.strictEqual(fs.readFileSync(plain, 'utf8'), 'x', '既有檔案未被動到')
        //既有之空資料夾合法: 無檔, 與一般目錄相同處理
        let empty = path.join(root, 'empty')
        fs.mkdirSync(empty)
        let r = compareImageDirs(empty, dirB)
        assert.deepStrictEqual([r.files, r.onlyInA, r.onlyInB, r.summary.total], [[], [], ['d.png'], 0])
        let r2 = compareImageDirs(dirA, empty)
        assert.deepStrictEqual([r2.files.map((f) => f.status), r2.onlyInA, r2.onlyInB], [['missingInB'], ['d.png'], []])
    })

    it('[CI17] opt 本身(dspec V4): undefined、null、一般物件(含原型為 null 者)可用; 非一般物件(原始值、陣列、函數、Map、類別實例、帶繼承鍵者、已撤銷之 Proxy)拋固定訊息, 先於寫入', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [100, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        for (let opt of [undefined, null, {}, Object.create(null)]) {
            let r = compareImageDirs(dirA, dirB, opt)
            assert.strictEqual(r.summary.total, 1, lab(opt))
            assert.strictEqual(r.files[0].withinTolerance, true, lab(opt))
        }
        //原型為 null 之物件為一般物件, 其自有鍵照讀(maxDiffPixels 0 使有差異之檔超出容差)
        assert.ok(compareImageDirs(dirA, dirB).files[0].numDiff >= 1, '前提: 該檔 pixelmatch 計數不為 0')
        let np = Object.assign(Object.create(null), { maxDiffPixels: 0 })
        assert.strictEqual(compareImageDirs(dirA, dirB, np).files[0].withinTolerance, false)
        let rev = Proxy.revocable({}, {})
        rev.revoke()
        class Opt {
            constructor() {
                this.sideBySideDir = dirS
            }
        }
        let bad = [
            ['string', 'x'], ['number', 123], ['true', true], ['false', false], ['zero', 0], ['empty string', ''], ['array', []],
            ['array with key', Object.assign([], { sideBySideDir: dirS })], ['function', () => ({})], ['Map', new Map()],
            ['class instance', new Opt()], ['inherited key', Object.create({ sideBySideDir: dirS })], ['revoked proxy', rev.proxy],
        ]
        for (let [name, opt] of bad) {
            thrown(() => compareImageDirs(dirA, dirB, opt), MSG_OPT, name)
        }
        assert.ok(!fs.existsSync(dirS), '無效 opt 不得寫任何檔(含類別實例與繼承鍵所帶之 sideBySideDir)')
    })

    it('[CI18] opt.threshold、opt.maxDiffPixels(dspec K3): 給了而無效(超出範圍、非數字、非十進位寫法之字串、NaN、Infinity 等)取預設且不拋錯; 有效值(含邊界 0、1)照用; maxDiffPixels 之 Infinity 屬非預期取預設 100(dspec §11 第 20 項); 十進位數字字串之有效情形見 [CI23]', function() {
        let g = [100, 100, 100]
        //thr.png: 一個大差異點(黑對灰, 預設 0.1 即計入)與一個小差異點(R +30, 僅 threshold 小於約 0.07 才計入)
        write(dirA, 'thr.png', enc(solid(12, 12, g, [[3, 3, [0, 0, 0]], [8, 8, [130, 100, 100]]])))
        write(dirB, 'thr.png', enc(solid(12, 12, g)))
        //mx.png: 三個孤立之黑點(numDiff 3, 在預設容差內)
        write(dirA, 'mx.png', enc(solid(12, 12, g, [[1, 1, [0, 0, 0]], [5, 5, [0, 0, 0]], [9, 9, [0, 0, 0]]])))
        write(dirB, 'mx.png', enc(solid(12, 12, g)))
        //big.png: 全黑對全白(numDiff 400, 超過預設容差 100)
        write(dirA, 'big.png', enc(solid(20, 20, [0, 0, 0])))
        write(dirB, 'big.png', enc(solid(20, 20, [255, 255, 255])))
        let at = (opt, f) => compareImageDirs(dirA, dirB, opt).files.find((x) => x.file === f)
        //threshold: 前提(以有效值確認各檔之計數確實隨 threshold 而變, 否則取預設與取無效值分不出)
        assert.strictEqual(at(undefined, 'thr.png').numDiff, 1, '前提: 預設 0.1 只計大差異點')
        assert.strictEqual(at({ threshold: 0.05 }, 'thr.png').numDiff, 2, '前提: 較小之有效 threshold 多計小差異點')
        assert.strictEqual(at({ threshold: 0 }, 'thr.png').numDiff, 2, 'threshold 0 為有效值')
        assert.strictEqual(at({ threshold: 1 }, 'thr.png').numDiff, 0, 'threshold 1 為有效值')
        //字串型數字之有效情形(去頭尾空白之十進位寫法)見 [CI23]; 此處只列無效之字串(非十進位寫法、超出範圍、溢位)
        for (let v of [-1, -1e-9, 1.0000001, 2, Infinity, -Infinity, NaN, '', ' ', 'abc', '0x10', '0b1', 'Infinity', '-0.05', '1.0000001', '2', '1e400', '0.05abc', '0,05', true, [], {}, () => 0.05]) {
            assert.strictEqual(at({ threshold: v }, 'thr.png').numDiff, 1, `threshold ${lab(v)} 無效, 取預設`)
        }
        //maxDiffPixels
        assert.strictEqual(at(undefined, 'mx.png').numDiff, 3, '前提')
        assert.strictEqual(at(undefined, 'mx.png').withinTolerance, true, '前提: 預設 100 內')
        assert.strictEqual(at(undefined, 'big.png').numDiff, 400, '前提')
        assert.strictEqual(at(undefined, 'big.png').withinTolerance, false, '前提: 超出預設 100')
        for (let v of [-1, -1e-9, -Infinity, NaN, '', ' ', 'abc', '0x10', 'Infinity', '-Infinity', '-1', '1e400', '2abc', '2,5', true, [], {}, () => 0]) {
            assert.strictEqual(at({ maxDiffPixels: v }, 'mx.png').withinTolerance, true, `maxDiffPixels ${lab(v)} 無效, 取預設 100`)
        }
        //大圖(numDiff 400 > 預設 100)以無效之字串給大容差: 仍取預設 100 而超出(不得誤當有效值或 Infinity 而放行)
        //數字型 Infinity 亦屬非預期(dspec §11 第 20 項: 不可把「永不超出」當有效值), 同取預設 100: 大圖超出(舊行為為永不超出, 見 README 之破壞性變更)
        for (let v of [Infinity, 'Infinity', '0x1000', 'abc', '1e400']) {
            assert.strictEqual(at({ maxDiffPixels: v }, 'big.png').withinTolerance, false, `maxDiffPixels ${lab(v)} 無效, 取預設 100(大圖超出)`)
        }
        assert.strictEqual(at({ maxDiffPixels: 0 }, 'mx.png').withinTolerance, false, '0 為有效值')
        assert.strictEqual(at({ maxDiffPixels: 2.5 }, 'mx.png').withinTolerance, false, '非整數為有效值')
        assert.strictEqual(at({ maxDiffPixels: 3 }, 'mx.png').withinTolerance, true)
        assert.strictEqual(at({ maxDiffPixels: 399 }, 'big.png').withinTolerance, false)
        assert.strictEqual(at({ maxDiffPixels: 400 }, 'big.png').withinTolerance, true)
        assert.strictEqual(at({ maxDiffPixels: Infinity }, 'big.png').withinTolerance, false, 'Infinity 非預期取預設 100(大圖超出)')
        assert.deepStrictEqual(compareImageDirs(dirA, dirB, { maxDiffPixels: Infinity }).summary, compareImageDirs(dirA, dirB).summary, 'Infinity 與未給之 summary 全同(exceeded 隨之)')
        //預設值 100 之界線(mutcheck 補案: 預設 100 → 101、99 之變異): 恰 100 個不同像素在容差內, 101 個超出; 取預設與給 100 同結果
        write(dirA, 'e100.png', enc(solid(100, 1, [0, 0, 0])))
        write(dirB, 'e100.png', enc(solid(100, 1, [255, 255, 255])))
        write(dirA, 'e101.png', enc(solid(101, 1, [0, 0, 0])))
        write(dirB, 'e101.png', enc(solid(101, 1, [255, 255, 255])))
        assert.strictEqual(at(undefined, 'e100.png').numDiff, 100, '前提: 恰 100 個不同像素')
        assert.strictEqual(at(undefined, 'e101.png').numDiff, 101, '前提: 恰 101 個不同像素')
        assert.strictEqual(at({ maxDiffPixels: 100 }, 'e100.png').withinTolerance, true, '前提: 明給 100, 恰 100 個在容差內')
        assert.strictEqual(at({ maxDiffPixels: 100 }, 'e101.png').withinTolerance, false, '前提: 明給 100, 101 個超出')
        for (let v of [undefined, NaN, -1, 'abc']) {
            let opt = v === undefined ? undefined : { maxDiffPixels: v }
            assert.strictEqual(at(opt, 'e100.png').withinTolerance, true, `maxDiffPixels ${lab(v)}(預設 100): 恰 100 個在容差內`)
            assert.strictEqual(at(opt, 'e101.png').withinTolerance, false, `maxDiffPixels ${lab(v)}(預設 100): 101 個超出`)
        }
    })

    it('[CI19] opt.pattern、opt.drift(dspec K3): 給了而無效取預設且不拋錯; 帶 g、y 旗標之 pattern 不因 lastIndex 狀態而漏列', function() {
        let a = mkPng(5, 5)
        for (let f of ['p1.png', 'p2.png', 'p3.png', 'p4.png']) {
            write(dirA, f, enc(a))
            write(dirB, f, enc(a))
        }
        write(dirA, 'note.txt', Buffer.from('t'))
        write(dirB, 'note.txt', Buffer.from('t'))
        let tot = (opt) => compareImageDirs(dirA, dirB, opt).summary.total
        assert.strictEqual(tot(undefined), 4, '前提: 預設只列 png')
        assert.strictEqual(tot({ pattern: /\.txt$/ }), 1, '有效之 pattern 照用')
        assert.strictEqual(tot({ pattern: /^p[12]/ }), 2)
        for (let v of ['png', 123, true, {}, [], () => true, { test: () => true }, Symbol('x')]) {
            assert.strictEqual(tot({ pattern: v }), 4, `pattern ${lab(v)} 無效, 取預設`)
        }
        //g、y 旗標: 以副本使用(列舉每一檔), 不因 lastIndex 之狀態使交替之檔漏列, 使用端之正規式亦不被改動
        for (let rx of [/\.png$/g, /\.png$/gi, /^p/y, /^p\d\.png$/gy]) {
            let r = compareImageDirs(dirA, dirB, { pattern: rx })
            assert.deepStrictEqual(r.files.map((f) => f.file), ['p1.png', 'p2.png', 'p3.png', 'p4.png'], String(rx))
            assert.deepStrictEqual([r.onlyInA, r.onlyInB, rx.lastIndex], [[], [], 0], String(rx))
        }
        //使用端之正規式 lastIndex 非零時亦不被改動(以副本比對, 不歸零、不推進; 外審補案)
        let rxNz = /\.png$/g
        rxNz.lastIndex = 3
        let rNz = compareImageDirs(dirA, dirB, { pattern: rxNz })
        assert.deepStrictEqual(rNz.files.map((f) => f.file), ['p1.png', 'p2.png', 'p3.png', 'p4.png'], 'lastIndex 非零之 g 旗標 pattern 仍列出全部')
        assert.strictEqual(rxNz.lastIndex, 3, '使用端之 lastIndex 不被改動')
        //i 旗標須保留(只去除 g、y; mutcheck 補案: 副本之旗標整個丟失之變異): 預設 pattern 之 i 與自給之 /i、/gi
        write(dirA, 'UP.PNG', enc(a))
        write(dirB, 'UP.PNG', enc(a))
        assert.strictEqual(tot(undefined), 5, '預設 pattern 帶 i 旗標: 大寫副檔名 UP.PNG 納入')
        assert.strictEqual(tot({ pattern: /^up/i }), 1, '自給之 /i 保留')
        assert.strictEqual(tot({ pattern: /^up/gi }), 1, '/gi 去除 g 後 i 仍保留')
        assert.strictEqual(tot({ pattern: /^up/ }), 0, '前提: 無 i 旗標時大小寫敏感(不納入 UP.PNG)')
        //drift: eng.png 單點差 8
        write(dirA, 'eng.png', enc(shifted(a, [[1, 1, [8, 0, 0, 0]]])))
        write(dirB, 'eng.png', enc(a))
        let eq = (opt) => compareImageDirs(dirA, dirB, opt).files.find((f) => f.file === 'eng.png').equivalent
        let ok = { x: 1, y: 1, maxDelta: 9 }
        assert.strictEqual(eq(undefined), false, '前提: 無漂移點不等價')
        assert.strictEqual(eq({ drift: [ok] }), true, '前提: 有效之漂移點使其等價')
        assert.strictEqual(eq({ drift: [{ ...ok, files: /^eng/ }] }), true)
        //files 有給而非 RegExp(含假值 ''、0、false、NaN)即 drift 無效取預設(外審補案: 假值曾被當成未給而使差異誤判為等價); 只有 undefined、null 視為未給(適用全部檔)
        for (let f of ['', 0, false, NaN, 'eng']) {
            assert.strictEqual(eq({ drift: [{ ...ok, files: f }] }), false, `drift 項之 files ${lab(f)} 無效, drift 取預設(無漂移點)`)
        }
        for (let f of [undefined, null]) {
            assert.strictEqual(eq({ drift: [{ ...ok, files: f }] }), true, `drift 項之 files ${lab(f)} 視為未給(適用全部檔)`)
        }
        assert.strictEqual(eq({ drift: [{ ...ok, files: /^zzz/ }] }), false, '前提: files 為 RegExp 但不含 eng.png 者不適用')
        let hole = [ok, ok]
        delete hole[1]
        for (let v of ['x', 5, true, {}, () => [], [null], [5], ['x'], [ok, null], [ok, 5], [{ ...ok, files: 'eng' }], hole]) {
            assert.strictEqual(eq({ drift: v }), false, `drift ${lab(v)} 無效, 取預設(無漂移點)`)
        }
    })

    it('[CI20] opt 之鍵讀取拋錯(存取器)視為未給取預設, 不外洩訊息; sideBySideDir 為寫入目標則拋固定訊息; opt.debug 為 true 時以 funLog 輸出不含值之警告(每鍵一則)', function() {
        let a = mkPng(5, 5)
        write(dirA, 'd.png', enc(shifted(a, [[2, 2, [100, 0, 0, 0]]])))
        write(dirB, 'd.png', enc(a))
        let boom = () => {
            throw new Error(`boom-${secret}`)
        }
        let opt = {
            get pattern() {
                return boom()
            },
            get threshold() {
                return boom()
            },
            get maxDiffPixels() {
                return boom()
            },
            get drift() {
                return boom()
            },
        }
        let r = compareImageDirs(dirA, dirB, opt)
        assert.deepStrictEqual([r.summary.total, r.files[0].numDiff > 0, r.files[0].withinTolerance, r.files[0].equivalent], [1, true, true, false], '各鍵皆取預設')
        thrown(() => compareImageDirs(dirA, dirB, {
            get sideBySideDir() {
                return boom()
            },
        }), MSG_SBS, 'sideBySideDir 之存取器拋錯')
        assert.ok(!fs.existsSync(dirS))
        //debug: 無效之鍵各一則警告(格式含程式常數之鍵名與預設值描述, 不含傳入之值)
        getOptReader.resetWarned()
        let msgs = []
        compareImageDirs(dirA, dirB, { pattern: `x${secret}`, threshold: 5, maxDiffPixels: -1, drift: 3, debug: true, funLog: (m) => msgs.push(m) })
        let tag = '[w-package-tools-e2e compareImageDirs]'
        assert.deepStrictEqual(msgs.slice().sort(), [
            `${tag} invalid opt.drift: must be an array of objects, using default []`,
            `${tag} invalid opt.maxDiffPixels: must be a non-negative number, using default 100`,
            `${tag} invalid opt.pattern: must be a RegExp, using default /\\.png$/i`,
            `${tag} invalid opt.threshold: must be a number from 0 to 1, using default 0.1`,
        ].sort())
        //未給 debug: 不輸出
        getOptReader.resetWarned()
        let msgs2 = []
        compareImageDirs(dirA, dirB, { threshold: 5, funLog: (m) => msgs2.push(m) })
        assert.deepStrictEqual(msgs2, [])
    })

    it('[CI21] sizeMismatch 之各檔帶 sizeA、sizeB({ width, height }, 各為 A、B 之尺寸); 其餘各檔(ok、bytesEqual、missingInB)兩者皆為 null; summary 之鍵不變', function() {
        let a = mkPng(8, 6)
        write(dirA, 'size.png', enc(mkPng(8, 7)))
        write(dirB, 'size.png', enc(a))
        write(dirA, 'swap.png', enc(mkPng(3, 9)))
        write(dirB, 'swap.png', enc(mkPng(9, 3)))
        write(dirA, 'diff.png', enc(shifted(a, [[1, 1, [10, 0, 0, 0]]])))
        write(dirB, 'diff.png', enc(a))
        write(dirA, 'same.png', enc(a))
        write(dirB, 'same.png', enc(a))
        write(dirA, 'new.png', enc(a))
        let r = compareImageDirs(dirA, dirB)
        let by = Object.fromEntries(r.files.map((f) => [f.file, f]))
        assert.deepStrictEqual(by['size.png'].sizeA, { width: 8, height: 7 })
        assert.deepStrictEqual(by['size.png'].sizeB, { width: 8, height: 6 })
        assert.deepStrictEqual(by['swap.png'].sizeA, { width: 3, height: 9 }, '寬高不得對調')
        assert.deepStrictEqual(by['swap.png'].sizeB, { width: 9, height: 3 }, 'A、B 不得對調')
        for (let f of ['size.png', 'swap.png']) {
            assert.strictEqual(by[f].status, 'sizeMismatch', f)
        }
        for (let f of ['diff.png', 'same.png', 'new.png']) {
            assert.strictEqual(by[f].sizeA, null, `${f}.sizeA`)
            assert.strictEqual(by[f].sizeB, null, `${f}.sizeB`)
        }
        assert.deepStrictEqual(Object.keys(r), ['files', 'onlyInA', 'onlyInB', 'summary'])
        assert.deepStrictEqual(Object.keys(r.summary), ['total', 'bytesEqual', 'rgbaEqual', 'equivalent', 'withinTolerance', 'exceeded', 'missingInB', 'sizeMismatch', 'onlyInB', 'onlyInA'])
        assert.strictEqual(r.summary.sizeMismatch, 2)
    })

    it('[CI22] 檔名逐字配對(不論平臺之檔案系統是否分大小寫): 大小寫相異者即不同檔, 一側為 missingInB 與另一側之 onlyInB; 同一檔不會既被比對又列為只在一側', function() {
        let a = mkPng(5, 5)
        write(dirA, 'Both.png', enc(a))
        write(dirB, 'Both.png', enc(a))
        write(dirA, 'CaseOnly.png', enc(a))
        write(dirB, 'caseonly.png', enc(a))
        write(dirA, 'lower.png', enc(a))
        write(dirB, 'Lower.png', enc(a))
        write(dirA, 'OnlyA.png', enc(a))
        write(dirB, 'OnlyB.png', enc(a))
        let r = compareImageDirs(dirA, dirB)
        assert.deepStrictEqual(r.files.map((f) => [f.file, f.status]), [['Both.png', 'ok'], ['CaseOnly.png', 'missingInB'], ['OnlyA.png', 'missingInB'], ['lower.png', 'missingInB']])
        assert.deepStrictEqual(r.onlyInA, ['CaseOnly.png', 'OnlyA.png', 'lower.png'])
        assert.deepStrictEqual(r.onlyInB, ['Lower.png', 'OnlyB.png', 'caseonly.png'])
        assert.deepStrictEqual(r.summary, { total: 4, bytesEqual: 1, rgbaEqual: 1, equivalent: 1, withinTolerance: 1, exceeded: 0, missingInB: 3, sizeMismatch: 0, onlyInB: 3, onlyInA: 3 })
        //不變式: 被比對者(status 非 missingInB)不出現於 onlyInB(逐字與不分大小寫兩種比對皆然)
        let compared = r.files.filter((f) => f.status !== 'missingInB').map((f) => f.file)
        assert.ok(r.onlyInB.every((n) => !compared.includes(n) && !compared.some((c) => c.toLowerCase() === n.toLowerCase())), JSON.stringify([compared, r.onlyInB]))
        //並排圖亦不為只在一側者寫出
        write(dirA, 'Sbs.png', enc(shifted(a, [[2, 2, [50, 0, 0, 0]]])))
        write(dirB, 'sbs.png', enc(a))
        let r2 = compareImageDirs(dirA, dirB, { sideBySideDir: dirS })
        assert.ok(!fs.existsSync(dirS), '只在一側者不寫並排圖')
        assert.deepStrictEqual(r2.files.find((f) => f.file === 'Sbs.png').sideBySide, null)
    })

    it('[CI23] opt.threshold、opt.maxDiffPixels 收十進位數字字串(去頭尾空白, 同 wsemi isenum; dspec K3、K4: 檢測之值即使用之值): 結果與同值之數字相同; 無效之字串仍取預設且不拋錯; 有效之字串不警告、無效者警告不含值', function() {
        let g = [100, 100, 100]
        //與 [CI18] 同樣之夾具: thr.png(大差異點 + 僅 threshold 小於約 0.07 才計入之小差異點)、mx.png(numDiff 3)、big.png(numDiff 400)
        write(dirA, 'thr.png', enc(solid(12, 12, g, [[3, 3, [0, 0, 0]], [8, 8, [130, 100, 100]]])))
        write(dirB, 'thr.png', enc(solid(12, 12, g)))
        write(dirA, 'mx.png', enc(solid(12, 12, g, [[1, 1, [0, 0, 0]], [5, 5, [0, 0, 0]], [9, 9, [0, 0, 0]]])))
        write(dirB, 'mx.png', enc(solid(12, 12, g)))
        write(dirA, 'big.png', enc(solid(20, 20, [0, 0, 0])))
        write(dirB, 'big.png', enc(solid(20, 20, [255, 255, 255])))
        let at = (opt, f) => compareImageDirs(dirA, dirB, opt).files.find((x) => x.file === f)
        let thr = (v) => at({ threshold: v }, 'thr.png').numDiff
        let within = (v, f) => at({ maxDiffPixels: v }, f).withinTolerance
        //前提: 有效之數字使結果與預設不同(否則「字串被取為預設」與「字串被轉為該值」分不出)
        assert.deepStrictEqual([thr(undefined), thr(0.05), thr(0), thr(1)], [1, 2, 2, 0], '前提: threshold 0.05、0 多計小差異點, 1 全不計, 預設 0.1 只計大差異點')
        assert.deepStrictEqual([within(undefined, 'mx.png'), within(2, 'mx.png'), within(undefined, 'big.png'), within(400, 'big.png')], [true, false, false, true], '前提: maxDiffPixels 2 使 mx 超出, 400 使 big 在內, 預設 100 則相反')
        //threshold: 各種十進位寫法(去頭尾空白、正負號、小數點省略整數或小數、科學記號、前導與尾隨之零)與同值之數字同結果
        for (let [s, n] of [['0.05', 0.05], [' 0.05 ', 0.05], ['\t0.05\n', 0.05], ['+0.05', 0.05], ['.05', 0.05], ['5e-2', 0.05], ['0.0500', 0.05], ['0', 0], ['-0', 0], ['0.', 0], ['1', 1], [' 1 ', 1], ['1.0', 1], ['1e0', 1], ['+1', 1]]) {
            assert.strictEqual(thr(s), thr(n), `threshold ${lab(s)} 應同數字 ${n}`)
        }
        //maxDiffPixels: 同上; mx.png(numDiff 3)與 big.png(numDiff 400)各取界線兩側
        for (let [s, n] of [['2', 2], [' 2 ', 2], ['2.5', 2.5], ['3', 3], ['+3', 3], ['3.0', 3], ['3e0', 3], ['0', 0], ['-0', 0], ['0.', 0], ['.5', 0.5]]) {
            assert.strictEqual(within(s, 'mx.png'), within(n, 'mx.png'), `maxDiffPixels ${lab(s)} 應同數字 ${n}(mx.png)`)
        }
        for (let [s, n] of [['399', 399], ['400', 400], [' 400 ', 400], ['4e2', 400], ['0400', 400], ['+400.0', 400], ['401', 401]]) {
            assert.strictEqual(within(s, 'big.png'), within(n, 'big.png'), `maxDiffPixels ${lab(s)} 應同數字 ${n}(big.png)`)
        }
        assert.deepStrictEqual(['2', '3', '399', '400'].map((s) => within(s, s === '2' || s === '3' ? 'mx.png' : 'big.png')), [false, true, false, true], '界線: 2<3、399<400 兩側')
        //數字型之 Infinity 與字串 'Infinity'、包裝物件、超出範圍之 threshold 字串皆無效(取預設; dspec §11 第 20 項, 數字型 Infinity 自本輪起亦屬非預期)
        // eslint-disable-next-line no-new-wrappers
        for (let v of [Infinity, 'Infinity', '+Infinity', 'infinity', '1e400', '0x1000', new Number(400), new String('400'), ['400'], { valueOf: () => 400 }]) {
            assert.strictEqual(within(v, 'big.png'), false, `maxDiffPixels ${lab(v)} 無效, 取預設 100(big.png 超出)`)
        }
        for (let v of ['-1', '-0.5', ' -1 ']) {
            assert.strictEqual(within(v, 'mx.png'), true, `maxDiffPixels ${lab(v)} 為負值, 無效, 取預設 100`)
        }
        // eslint-disable-next-line no-new-wrappers
        for (let v of ['0.0500x', '5e', 'e2', '0.05.1', '0.05 0.06', new Number(0.05), new String('0.05')]) {
            assert.strictEqual(thr(v), 1, `threshold ${lab(v)} 無效, 取預設`)
        }
        //整體結果: 字串與數字給法之回傳逐欄全等
        assert.deepStrictEqual(compareImageDirs(dirA, dirB, { threshold: ' 0.05 ', maxDiffPixels: '2.5' }), compareImageDirs(dirA, dirB, { threshold: 0.05, maxDiffPixels: 2.5 }))
        assert.notDeepStrictEqual(compareImageDirs(dirA, dirB, { threshold: '0.05', maxDiffPixels: '2' }), compareImageDirs(dirA, dirB), '前提: 與預設之結果不同')
        //檢測之值即使用之值: 存取器只讀一次(轉為數值後用同一個值)
        let reads = { threshold: 0, maxDiffPixels: 0 }
        let opt = {
            get threshold() {
                reads.threshold++
                return '0.05'
            },
            get maxDiffPixels() {
                reads.maxDiffPixels++
                return '2'
            },
        }
        let r = compareImageDirs(dirA, dirB, opt)
        assert.deepStrictEqual(reads, { threshold: 1, maxDiffPixels: 1 }, '各鍵之存取器只讀一次')
        assert.deepStrictEqual(r, compareImageDirs(dirA, dirB, { threshold: 0.05, maxDiffPixels: 2 }), '以讀到之字串轉為數值使用')
        //debug: 有效之字串不警告; 無效之字串各一則警告, 不含傳入之值
        getOptReader.resetWarned()
        let ok = []
        compareImageDirs(dirA, dirB, { threshold: ' 0.05 ', maxDiffPixels: '2', debug: true, funLog: (m) => ok.push(m) })
        assert.deepStrictEqual(ok, [], '有效之字串不警告')
        getOptReader.resetWarned()
        let bad = []
        compareImageDirs(dirA, dirB, { threshold: '0x10', maxDiffPixels: 'abc123', debug: true, funLog: (m) => bad.push(m) })
        let tag = '[w-package-tools-e2e compareImageDirs]'
        assert.deepStrictEqual(bad.slice().sort(), [
            `${tag} invalid opt.maxDiffPixels: must be a non-negative number, using default 100`,
            `${tag} invalid opt.threshold: must be a number from 0 to 1, using default 0.1`,
        ])
        assert.ok(bad.every((m) => !m.includes('0x10') && !m.includes('abc123')), '警告不含傳入之值')
    })

})
