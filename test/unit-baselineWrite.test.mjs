import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import writeBaselineIfChanged, { resolveKeepSame, writeBaselineFile } from '../src/writeBaselineIfChanged.mjs'
import runBaselineCase from '../src/runBaselineCase.mjs'


//標準圖寫檔入口(writeBaselineIfChanged、writeBaselineFile 與 runBaselineCase 之預設寫檔)之單元測試:
//  預設寫檔改為原子寫入(wsemi fsWriteBufferAtomic: 先寫同資料夾暫存檔再改名)並以固定訊息拋錯(不帶路徑與系統訊息);
//  標準圖是否存在以「跟進連結之一般檔案」判定(資料夾與連結不算存在, 走 missing);
//  opt 依 getOptReader 讀取: undefined、null 為未給(V4); 一般鍵無效取預設(K3), 例外為 outPath 與 keepMaxDiff(寫出落點與是否改寫標準圖之依據: 給了而無效即拒; opt 給了而非一般物件者亦拒, keepMaxDiff 只在啟用時才讀)
//  既有之 keepSame 判定案例見 unit-keepSame.test.mjs; 中介資料落 ./test/_tmp/baselineWrite, 測完刪除(連結先拆再刪)


let fdTmp = path.resolve('./test/_tmp/baselineWrite')
let FIXED = 'writeBaselineFile: failed to write baseline image'
let P = '[w-package-tools-e2e writeBaselineIfChanged] ' //debug 警告之前綴

//純色圖(底色 bg), 另把 dots 個像素改黑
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
let NEW = png(300, 200, 150) //與 BASE 差 150 像素(逾預設容差 100)
let D50 = png(300, 200, 50) //與 BASE 差 50 像素(預設容差內)
let fpOf = (name) => path.join(fdTmp, `${name}.png`)

//寫一張標準圖(內容 buf)
function seed(name, buf = BASE) {
    let fp = fpOf(name)
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, buf)
    return fp
}

//檔案識別(Windows 為檔案索引): 原子寫入(暫存檔改名取代)後會換新, 就地覆寫則不變; 取不到(0)時回 null
let inoOf = (fp) => {
    let ino = fs.statSync(fp, { bigint: true }).ino
    return ino === 0n ? null : ino
}

function spyWrite() {
    let calls = []
    let fn = (p, b) => {
        calls.push([p, b && b.length])
    }
    return { calls, fn }
}

//列出資料夾內全部檔名(含遞迴, 相對路徑, 已排序; 不跟進連結)
function listAll(d, rel = '') {
    let out = []
    for (let e of fs.readdirSync(d, { withFileTypes: true })) {
        let r = rel === '' ? e.name : `${rel}/${e.name}`
        out.push(r)
        if (e.isDirectory() && !e.isSymbolicLink()) {
            out.push(...listAll(path.join(d, e.name), r))
        }
    }
    return out.sort()
}

//遞迴拆除夾具內之連結(只拆連結本身, 不穿過)
function removeLinks(d) {
    if (!fs.existsSync(d)) return
    for (let e of fs.readdirSync(d, { withFileTypes: true })) {
        let p = path.join(d, e.name)
        if (e.isSymbolicLink()) {
            try {
                fs.rmdirSync(p)
            }
            catch (err) {
                fs.unlinkSync(p)
            }
        }
        else if (e.isDirectory()) {
            removeLinks(p)
        }
    }
}

function fakeBrowser() {
    return {
        async newContext() {
            return {
                async newPage() {
                    return { on() {} }
                }
            }
        },
        async close() {},
    }
}


describe('標準圖寫檔入口(預設寫檔、存在判定、opt 讀取)', function() {

    let savedEnv = {}

    beforeEach(function() {
        removeLinks(fdTmp)
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        //opt.env 未給時讀 process.env: 測試期間清掉會影響判定之兩個變數, 結束還原
        for (let k of ['E2E_BASELINE_KEEP_SAME', 'E2E_BASELINE_KEEP_MAXDIFF']) {
            savedEnv[k] = process.env[k]
            delete process.env[k]
        }
        getOptReader.resetWarned()
    })

    afterEach(function() {
        for (let [k, v] of Object.entries(savedEnv)) {
            if (v === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = v
            }
        }
    })

    after(function() {
        removeLinks(fdTmp)
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    describe('預設寫檔(原子寫入, 固定訊息)', function() {

        it('[BW01] 覆寫既有標準圖: 內容為新圖、資料夾內無暫存檔殘留、檔案識別換新(暫存檔改名取代; 舊為就地覆寫)', async function() {
            let fp = seed('a')
            let before = inoOf(fp)
            let r = await writeBaselineIfChanged(NEW, fp, { env: {} })
            assert.strict.deepStrictEqual(r, { written: true, reason: '', numDiff: null })
            assert.ok(fs.readFileSync(fp).equals(NEW))
            assert.strict.deepStrictEqual(listAll(fdTmp), ['a.png'], '不得殘留暫存檔')
            if (before === null) {
                return this.skip() //檔案系統不提供檔案索引, 無從區分就地覆寫與改名取代
            }
            assert.notStrictEqual(inoOf(fp), before, '應以暫存檔改名取代, 檔案識別須換新')
        })

        it('[BW02] 目標之上層資料夾不存在: 自動建立(含多層); 寫出者為整份位元組', async function() {
            let fp = path.join(fdTmp, 'x', 'y', 'z', 'n.png')
            let r = await writeBaselineIfChanged(NEW, fp, { env: {} })
            assert.strict.deepStrictEqual(r, { written: true, reason: '', numDiff: null })
            assert.ok(fs.readFileSync(fp).equals(NEW))
            assert.strict.deepStrictEqual(listAll(fdTmp), ['x', 'x/y', 'x/y/z', 'x/y/z/n.png'])
        })

        it('[BW03] 寫入失敗以固定訊息拋錯, 不帶路徑與系統訊息: 目標為既有資料夾時, 資料夾仍為資料夾且無暫存檔', async function() {
            let dir = path.join(fdTmp, 'asdir.png')
            fs.mkdirSync(dir)
            fs.writeFileSync(path.join(dir, 'keep.txt'), 'k')
            let err = null
            try {
                await writeBaselineIfChanged(NEW, dir, { env: {} })
            }
            catch (e) {
                err = e
            }
            assert.ok(err, '應拋錯')
            assert.strict.deepStrictEqual(err.message, FIXED)
            assert.ok(!err.message.includes(fdTmp) && !err.message.includes('asdir'), `訊息不得帶路徑: ${err.message}`)
            assert.ok(fs.statSync(dir).isDirectory())
            assert.strict.deepStrictEqual(listAll(fdTmp), ['asdir.png', 'asdir.png/keep.txt'])
        })

        it('[BW04] buf 須為 Buffer 或 Uint8Array: Uint8Array 照寫; 字串、數字、null、undefined、ArrayBuffer、陣列以固定訊息拒絕, 不寫出任何檔(舊為就地寫入, 字串亦寫出)', async function() {
            let fp = path.join(fdTmp, 'b.png')
            let r = await writeBaselineIfChanged(new Uint8Array(NEW), fp, { env: {} })
            assert.strict.deepStrictEqual(r.written, true)
            assert.ok(fs.readFileSync(fp).equals(NEW))
            fs.rmSync(fp)
            for (let bad of ['not a buffer', 5, null, undefined, new ArrayBuffer(8), [1, 2, 3]]) {
                await assert.rejects(writeBaselineIfChanged(bad, fp, { env: {} }), { message: FIXED }, `buf=${String(bad)}`)
                assert.strict.deepStrictEqual(listAll(fdTmp), [], `buf=${String(bad)} 不得寫出任何檔`)
            }
        })

        it('[BW05] writeBaselineFile(預設寫檔函數)可單獨使用: 無回傳值、自動建上層; 失敗之固定訊息不含路徑', function() {
            let fp = path.join(fdTmp, 'w', 'a.png')
            assert.strict.deepStrictEqual(writeBaselineFile(fp, NEW), undefined)
            assert.ok(fs.readFileSync(fp).equals(NEW))
            for (let bad of [fdTmp, path.join(fdTmp, 'w'), '', 5, null]) {
                assert.throws(() => writeBaselineFile(bad, NEW), (e) => e.message === FIXED, `p=${String(bad)}`)
            }
            assert.throws(() => writeBaselineFile(fp, 'str'), { message: FIXED })
            assert.ok(fs.readFileSync(fp).equals(NEW), '失敗不得破壞既有內容')
            assert.strict.deepStrictEqual(listAll(fdTmp), ['w', 'w/a.png'])
        })

        it('[BW06] runBaselineCase 之預設寫檔同為 writeBaselineFile: 原子寫入(檔案識別換新、無殘留); 落點為既有資料夾時以固定訊息拒絕', async function() {
            let fp = seed('flow-eng-E2E-001-1-a')
            let before = inoOf(fp)
            let opt = (pathOf) => ({
                mode: 'regen',
                lang: 'eng',
                name: 'E2E-001',
                launch: async () => fakeBrowser(),
                run: async () => ({ 'E2E-001-1-a': NEW }),
                pathOf,
                log: () => {},
                env: {},
            })
            let r = await runBaselineCase(opt((lang, k) => fpOf(`flow-${lang}-${k}`)))
            assert.strict.deepStrictEqual(r.written, ['E2E-001-1-a'])
            assert.ok(fs.readFileSync(fp).equals(NEW))
            assert.strict.deepStrictEqual(listAll(fdTmp), ['flow-eng-E2E-001-1-a.png'])
            if (before !== null) {
                assert.notStrictEqual(inoOf(fp), before)
            }
            let dir = path.join(fdTmp, 'is-a-dir')
            fs.mkdirSync(dir)
            await assert.rejects(runBaselineCase(opt(() => dir)), { message: FIXED })
            assert.ok(fs.statSync(dir).isDirectory())
        })

    })

    describe('標準圖是否存在(啟用有變更才改寫時)', function() {

        let ON = { keepSame: true, env: {} }

        it('[BW07] 標準圖路徑為資料夾: 視為不存在(missing)而交寫檔函數(舊為 existsSync 為真後讀檔以 EISDIR 拋錯); 預設寫檔拒絕且資料夾不被動', async function() {
            let dir = path.join(fdTmp, 'adir.png')
            fs.mkdirSync(dir)
            fs.writeFileSync(path.join(dir, 'keep.txt'), 'k')
            let w = spyWrite()
            let r = await writeBaselineIfChanged(NEW, dir, { ...ON, writeFile: w.fn })
            assert.strict.deepStrictEqual([r, w.calls], [{ written: true, reason: 'missing', numDiff: null }, [[dir, NEW.length]]])
            await assert.rejects(writeBaselineIfChanged(NEW, dir, ON), { message: FIXED })
            assert.strict.deepStrictEqual(listAll(fdTmp), ['adir.png', 'adir.png/keep.txt'])
        })

        it('[BW08] 標準圖路徑為指向資料夾之連結(junction): 視為不存在(missing); 預設寫檔以固定訊息拒絕, 連結目標不被動', async function() {
            let target = path.join(fdTmp, 'target')
            fs.mkdirSync(target)
            fs.writeFileSync(path.join(target, 'sentinel.txt'), 'S')
            let link = path.join(fdTmp, 'link.png')
            try {
                fs.symlinkSync(target, link, 'junction')
            }
            catch (e) {
                return this.skip() //無法建立目錄連結
            }
            let w = spyWrite()
            let r = await writeBaselineIfChanged(NEW, link, { ...ON, writeFile: w.fn })
            assert.strict.deepStrictEqual([r.reason, w.calls], ['missing', [[link, NEW.length]]])
            await assert.rejects(writeBaselineIfChanged(NEW, link, ON), { message: FIXED })
            assert.strict.deepStrictEqual(fs.readFileSync(path.join(target, 'sentinel.txt'), 'utf8'), 'S')
            assert.strict.deepStrictEqual(listAll(target), ['sentinel.txt'])
        })

        it('[BW09] 標準圖路徑非字串、空字串、含 NUL: 視為不存在(missing), 不拋出系統錯誤', async function() {
            for (let bad of ['', `${fpOf('a')}\0x`, 123, null, undefined, {}]) {
                let w = spyWrite()
                let r = await writeBaselineIfChanged(NEW, bad, { ...ON, writeFile: w.fn })
                assert.strict.deepStrictEqual([r.written, r.reason, w.calls.length], [true, 'missing', 1], `baselinePath=${String(bad)}`)
            }
        })

        it('[BW10] 標準圖為一般檔案與其副本(同內容)之既有判定不變: 相同者保留(不呼叫寫檔函數)', async function() {
            let fp = seed('a')
            let w = spyWrite()
            let r = await writeBaselineIfChanged(png(300, 200), fp, { ...ON, writeFile: w.fn })
            assert.strict.deepStrictEqual([r, w.calls], [{ written: false, reason: 'same', numDiff: 0 }, []])
        })

    })

    describe('opt 之讀取(V4 非一般物件、K3 無效鍵取預設、例外鍵)', function() {

        it('[BW11] V4(outPath 為寫入目標, K3 例外鍵): opt 為 undefined、null 視為未給, 以預設寫到標準圖路徑; 為非一般物件(陣列、字串、數字、函數、類別實例、Map、繼承者、已撤銷之 Proxy)者於入口拒(invalid opt: must be a readable object), 不寫任何檔(其所帶之 outPath 與 keepSame 不生效、標準圖不被動)', async function() {
            class Opts {
                constructor() {
                    this.outPath = path.join(fdTmp, 'viaClass.png')
                    this.keepSame = true
                }
            }
            let revoked = Proxy.revocable({}, {})
            revoked.revoke()
            let viaProto = path.join(fdTmp, 'viaProto.png')
            for (let [k, o] of Object.entries({ null: null, undefined })) {
                let fp = seed('a')
                let r = await writeBaselineIfChanged(NEW, fp, o)
                assert.strict.deepStrictEqual(r, { written: true, reason: '', numDiff: null }, k)
                assert.ok(fs.readFileSync(fp).equals(NEW), `${k}: 應寫到標準圖路徑`)
                assert.strict.deepStrictEqual(listAll(fdTmp), ['a.png'], `${k}: 不得寫到其他路徑`)
                fs.rmSync(fp)
            }
            let opts = {
                array: Object.assign([], { outPath: path.join(fdTmp, 'viaArr.png') }),
                string: 'x',
                number: 42,
                fn: Object.assign(() => {}, { outPath: path.join(fdTmp, 'viaFn.png') }),
                cls: new Opts(),
                map: new Map([['outPath', path.join(fdTmp, 'viaMap.png')]]),
                inherited: Object.create({ outPath: viaProto, keepSame: true }),
                revoked: revoked.proxy,
            }
            for (let [k, o] of Object.entries(opts)) {
                let fp = seed('a')
                await assert.rejects(writeBaselineIfChanged(NEW, fp, o), { message: 'invalid opt: must be a readable object' }, k)
                assert.ok(fs.readFileSync(fp).equals(BASE), `${k}: 標準圖不被動`)
                assert.strict.deepStrictEqual(listAll(fdTmp), ['a.png'], `${k}: 不得寫到 opt 所帶之其他路徑(亦不留暫存檔)`)
                fs.rmSync(fp)
            }
        })

        it('[BW12] resolveKeepSame(keepMaxDiff 為 K3 例外鍵, 只在啟用時才讀): opt 為 undefined、null 視為未給; 為非一般物件而未啟用(環境變數未設)時不讀、不拋錯; 啟用時 undefined、null 之 keepMaxDiff 取預設 100, 非一般物件者拒(invalid opt: must be a readable object)', function() {
            let revoked = Proxy.revocable({}, {})
            revoked.revoke()
            class Opts {
                constructor() {
                    this.keepMaxDiff = 3
                }
            }
            let nonPlain = [[], 'x', 5, () => {}, new Map(), new Opts(), revoked.proxy]
            for (let o of [null, undefined, ...nonPlain]) {
                assert.strict.deepStrictEqual(resolveKeepSame(o), { keepSame: false, keepMaxDiff: null }, '未啟用: 不讀 keepMaxDiff')
            }
            process.env.E2E_BASELINE_KEEP_SAME = '1'
            for (let o of [null, undefined]) {
                assert.strict.deepStrictEqual(resolveKeepSame(o), { keepSame: true, keepMaxDiff: 100 })
            }
            for (let o of nonPlain) {
                assert.throws(() => resolveKeepSame(o), { message: 'invalid opt: must be a readable object' })
            }
        })

        it('[BW13] keepMaxDiff(是否改寫標準圖之依據, K3 之例外): 啟用時給了而無效即拋原訊息、不改用預設; 數字字串採用其整數值; 超出安全整數者無效; 取值拋錯(存取器)者亦拋同一訊息', function() {
            let M = { message: 'invalid opt.keepMaxDiff: must be a non-negative integer' }
            for (let bad of [-1, 1.5, NaN, Infinity, 2 ** 53, 1e21, '', 'str', '0.2', 'false', true, false, [], {}, () => 1]) {
                assert.throws(() => resolveKeepSame({ keepSame: true, keepMaxDiff: bad, env: {} }), M, `keepMaxDiff=${String(bad)}`)
            }
            let boom = () => {
                throw new Error('boom')
            }
            let getter = Object.defineProperty({ keepSame: true, env: {} }, 'keepMaxDiff', { enumerable: true, get: boom })
            assert.throws(() => resolveKeepSame(getter), M)
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, keepMaxDiff: '7', env: {} }), { keepSame: true, keepMaxDiff: 7 })
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, keepMaxDiff: 0, env: {} }), { keepSame: true, keepMaxDiff: 0 })
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, keepMaxDiff: null, env: {} }), { keepSame: true, keepMaxDiff: 100 }, 'null 視為未給')
            //未啟用時不讀、不驗
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: false, keepMaxDiff: -1, env: {} }), { keepSame: false, keepMaxDiff: null })
        })

        it('[BW14] writeBaselineIfChanged 啟用時 keepMaxDiff 無效同樣拋原訊息(不寫檔、不改用預設)', async function() {
            let fp = seed('a')
            let w = spyWrite()
            await assert.rejects(writeBaselineIfChanged(D50, fp, { keepSame: true, keepMaxDiff: '-3', env: {}, writeFile: w.fn }), { message: 'invalid opt.keepMaxDiff: must be a non-negative integer' })
            assert.strict.deepStrictEqual(w.calls, [])
            let r = await writeBaselineIfChanged(D50, fp, { keepSame: true, keepMaxDiff: '7', env: {}, writeFile: w.fn })
            assert.strict.deepStrictEqual([r.written, r.reason, w.calls.length], [true, 'diff=50px', 1], '上限 7 小於 50 像素差, 應寫')
        })

        it('[BW15] maxDiffPixels(一般鍵)無效取預設 100(不拋錯): 負數、NaN、Infinity、非數字字串、布林、陣列、物件; 不小於 0 之有限數字(含小數)與數字字串採用其值(同比對端)', function() {
            for (let [v, want] of [[1.5, 1.5], ['1.5', 1.5], [0.5, 0.5], [2 ** 53, 2 ** 53]]) {
                assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: v }), { keepSame: true, keepMaxDiff: want }, `maxDiffPixels=${String(v)}`)
            }
            for (let bad of [-1, -0.5, NaN, Infinity, 'x', '', true, false, [], {}]) {
                assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: bad }), { keepSame: true, keepMaxDiff: 100 }, `maxDiffPixels=${String(bad)}`)
            }
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: '50' }), { keepSame: true, keepMaxDiff: 50 })
            assert.strict.deepStrictEqual(resolveKeepSame({ keepSame: true, env: {}, maxDiffPixels: 0 }), { keepSame: true, keepMaxDiff: 0 })
        })

        it('[BW16] threshold(一般鍵)須為 0 至 1 之數字, 超範圍或非預期取預設 0.1(舊原樣交 pixelmatch, 如 7 使差異算成 0 而被視為相同)', async function() {
            let fp = seed('a')
            for (let bad of [7, -1, 60, NaN, Infinity, 'x', true, [], {}]) {
                let w = spyWrite()
                let r = await writeBaselineIfChanged(D50, fp, { keepSame: true, env: {}, threshold: bad, writeFile: w.fn })
                assert.strict.deepStrictEqual([r.reason, r.numDiff, w.calls.length], ['same(diff=50px≤100)', 50, 0], `threshold=${String(bad)}`)
            }
        })

        it('[BW17] transient 須恰為布林: 非布林(1、字串、物件、陣列)視為 false, 既有標準圖有變更者照寫(舊為真值即不改寫); true 仍不改寫', async function() {
            let fp = seed('a')
            for (let bad of [1, 'true', 'x', {}, [], 0]) {
                let w = spyWrite()
                let r = await writeBaselineIfChanged(NEW, fp, { keepSame: true, env: {}, transient: bad, writeFile: w.fn })
                assert.strict.deepStrictEqual([r.written, r.reason, w.calls.length], [true, 'diff=150px', 1], `transient=${JSON.stringify(bad)}`)
            }
            let w = spyWrite()
            let r = await writeBaselineIfChanged(NEW, fp, { keepSame: true, env: {}, transient: true, writeFile: w.fn })
            assert.strict.deepStrictEqual([r.written, r.reason, w.calls.length], [false, 'transient', 0])
        })

        it('[BW18] writeFile 非函數視為未給, 改用預設寫檔(舊為呼叫非函數而拋 TypeError); toCompare 非函數視為未給(不覆蓋); env 非物件(null、字串、數字)視為未給', async function() {
            for (let bad of [0, 1, 'x', null, {}, [], true]) {
                let fp = seed('a')
                let r = await writeBaselineIfChanged(NEW, fp, { env: {}, writeFile: bad })
                assert.strict.deepStrictEqual(r, { written: true, reason: '', numDiff: null }, `writeFile=${JSON.stringify(bad)}`)
                assert.ok(fs.readFileSync(fp).equals(NEW), `writeFile=${JSON.stringify(bad)}: 預設寫檔應落檔`)
            }
            let fp = seed('a')
            for (let bad of ['x', 5, {}, [], true]) {
                let w = spyWrite()
                let r = await writeBaselineIfChanged(D50, fp, { keepSame: true, env: {}, toCompare: bad, writeFile: w.fn })
                assert.strict.deepStrictEqual([r.reason, w.calls.length], ['same(diff=50px≤100)', 0], `toCompare=${JSON.stringify(bad)}`)
            }
            //env 非物件: 取 process.env(此處已清掉 KEEP 變數 → 不啟用 → 直接寫)
            for (let bad of [null, 'x', 5, []]) {
                let w = spyWrite()
                let r = await writeBaselineIfChanged(D50, fp, { env: bad, writeFile: w.fn })
                assert.strict.deepStrictEqual([r.written, r.reason, w.calls.length], [true, '', 1], `env=${JSON.stringify(bad)}`)
            }
        })

        it('[BW19] outPath(寫出落點, 寫入目標屬 K3 例外): 未給與 null 為標準圖路徑(舊把 null 交給寫檔函數); 給了而有效(非空字串、不含 NUL)之路徑原樣交寫檔函數; 給了而無效(非字串、空字串、含 NUL、存取器拋錯)於入口即拒, 先於任何讀取與寫出(不呼叫寫檔函數、不改寫到標準圖路徑、標準圖不被動)', async function() {
            let fp = seed('a')
            for (let unset of [undefined, null]) {
                let w = spyWrite()
                await writeBaselineIfChanged(NEW, fp, { env: {}, outPath: unset, writeFile: w.fn })
                assert.strict.deepStrictEqual(w.calls, [[fp, NEW.length]], `outPath=${String(unset)}`)
            }
            let w = spyWrite()
            let other = path.join(fdTmp, 'out', 'o.png')
            await writeBaselineIfChanged(NEW, fp, { env: {}, outPath: other, writeFile: w.fn })
            assert.strict.deepStrictEqual(w.calls, [[other, NEW.length]])
            let w2 = spyWrite()
            let boom = () => {
                throw new Error('boom')
            }
            let M_STR = 'invalid opt.outPath: must be a non-empty string'
            let M_NUL = 'invalid opt.outPath: must not contain a NUL character'
            let revoked = Proxy.revocable({}, {})
            revoked.revoke()
            let bads = [[5, M_STR], [true, M_STR], [false, M_STR], [0, M_STR], ['', M_STR], [{}, M_STR], [[], M_STR], [() => 1, M_STR], [Symbol('x'), M_STR], [revoked.proxy, M_STR], [`${other}\0x`, M_NUL]]
            for (let keepSame of [false, true]) {
                for (let [i, [bad, msg]] of bads.entries()) {
                    //標籤不經 JSON.stringify(已撤銷之 Proxy 會使其拋錯)
                    await assert.rejects(writeBaselineIfChanged(NEW, fp, { env: {}, keepSame, outPath: bad, writeFile: w2.fn }), { message: msg }, `keepSame=${keepSame} bads[${i}]`)
                }
                //存取器拋錯(逐一以 defineProperty 組, 不展開含拋錯存取器之物件)
                let getter = Object.defineProperty({ env: {}, keepSame, writeFile: w2.fn }, 'outPath', { enumerable: true, get: boom })
                await assert.rejects(writeBaselineIfChanged(NEW, fp, getter), { message: M_STR }, `keepSame=${keepSame} outPath 之存取器拋錯`)
            }
            assert.strict.deepStrictEqual(w2.calls, [], '不得呼叫寫檔函數(亦不得改寫到標準圖路徑)')
            assert.strict.deepStrictEqual(listAll(fdTmp), ['a.png'], '不留任何檔案')
            assert.ok(fs.readFileSync(fp).equals(BASE), '標準圖不被動')
        })

        it('[BW20] debug:true 時以 funLog 說明哪個鍵無效而改用預設(不含傳入之值); 未給 debug 或非 true 時不警告', async function() {
            let fp = seed('a')
            let w = spyWrite()
            let logs = []
            await writeBaselineIfChanged(NEW, fp, { env: {}, debug: true, transient: 'SECRET', writeFile: w.fn, funLog: (m) => logs.push(m) })
            assert.strict.deepStrictEqual(logs, [`${P}invalid opt.transient: must be a boolean, using default false`])
            assert.ok(!logs.join('').includes('SECRET'))
            for (let d of [undefined, false, 'true', 1, null]) {
                getOptReader.resetWarned()
                let logs2 = []
                await writeBaselineIfChanged(NEW, fp, { env: {}, debug: d, transient: 'x', writeFile: w.fn, funLog: (m) => logs2.push(m) })
                assert.strict.deepStrictEqual(logs2, [], `debug=${String(d)}`)
            }
        })

    })

})
