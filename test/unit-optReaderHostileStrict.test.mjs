import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { PNG } from 'pngjs'
import createTempSettings from '../src/createTempSettings.mjs'
import assertBaselineMatch from '../src/assertBaselineMatch.mjs'
import createBaselineCollector from '../src/createBaselineCollector.mjs'
import reviewPendingShots from '../src/reviewPendingShots.mjs'
import acceptPendingShots from '../src/acceptPendingShots.mjs'
import runBaselineCase from '../src/runBaselineCase.mjs'
import removeE2eInstance from '../src/removeE2eInstance.mjs'
import createDistGuard from '../src/createDistGuard.mjs'
import reserveE2ePorts from '../src/reserveE2ePorts.mjs'
import reapShardProcesses, { findProcessDescendants } from '../src/reapShardProcesses.mjs'
import killPortListeners from '../src/killPortListeners.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'
import writeBaselineIfChanged from '../src/writeBaselineIfChanged.mjs'
import inkRect from '../src/inkRect.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'
import { hostileOpts, observe } from './tools/hostileOpts.mjs'


//敵意 opt 之矩陣(嚴格鍵; 規則帳本 rulebook_input.md §5 R-OR-11): 寫入、刪除、下殺之對象與保護清單(K3 之例外鍵)
//  × 八種敵意 opt(陣列、函數、字串、類別實例、Map、已撤銷之 Proxy、繼承之鍵、讀取拋錯之存取器; null 為「未給」之等價形, 不在此列)
//  oracle(規格〈輸入參數之檢測機制〉V4、K3、V19、V20):
//    非一般物件之 opt(含已撤銷之 Proxy、繼承之鍵): 拋 `<函數>: invalid opt: must be a readable object`;
//    一般物件而該鍵讀取即拋錯: 拋 `<函數>: invalid opt.<鍵>: must be ...`, 且不外洩存取器之錯誤訊息;
//    給了而無效之值: 同上之固定訊息, 且不回顯輸入值;
//  一律先於任何寫入、刪除與下殺: 夾具目錄之內容(含大小)逐位元不變, 替身(偵測、執行、刪除、啟動)一次都不被呼叫
//  另證探針有效: 同一鍵以一般物件給合格值時不被判為「非一般物件」(否則上列拒絕為空話)
//  全程以注入之替身與夾具進行, 不連網、不起瀏覽器、不起或殺真實行程; 夾具落 ./test/_tmp/optReaderHostileStrict, 測完刪除


let fdRoot = path.resolve('./test/_tmp/optReaderHostileStrict')
let cnt = 0
let handles = []

let M_OPT = 'invalid opt: must be a readable object'
let MARK = 'ECHO-MARK'


//樹狀快照: 每項為 `相對路徑/`(資料夾)或 `相對路徑:大小`(檔案); 不存在為 ['<absent>']
function tree(p) {
    if (!fs.existsSync(p)) {
        return ['<absent>']
    }
    let out = []
    let walk = (d, rel) => {
        let es = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
        for (let e of es) {
            let r = rel ? `${rel}/${e.name}` : e.name
            if (e.isDirectory()) {
                out.push(`${r}/`)
                walk(path.join(d, e.name), r)
            }
            else {
                out.push(`${r}:${fs.statSync(path.join(d, e.name)).size}`)
            }
        }
    }
    walk(p, '')
    return out
}

//4x4 純色 PNG
function png(r, g, b) {
    let p = new PNG({ width: 4, height: 4 })
    for (let i = 0; i < 16; i++) {
        p.data[i * 4] = r
        p.data[i * 4 + 1] = g
        p.data[i * 4 + 2] = b
        p.data[i * 4 + 3] = 255
    }
    return PNG.sync.write(p)
}

let noop = () => {}
let hex = (v) => (typeof v === 'object' && v !== null ? Object.prototype.toString.call(v) : JSON.stringify(v))

//給了而無效之值(依鍵之種類); 帶 MARK 者用於證明訊息不回顯輸入值
let BAD = {
    path: [['number', 123], ['zero', 0], ['false', false], ['true', true], ['empty string', ''], ['NUL string', `${MARK}\0x`], ['object', { toString: () => MARK }], ['array', [MARK]]],
    array: [['string', MARK], ['number', 123], ['zero', 0], ['false', false], ['true', true], ['empty string', ''], ['object', { [MARK]: 1 }]],
    str: [['number', 123], ['zero', 0], ['false', false], ['true', true], ['empty string', ''], ['object', { [MARK]: 1 }], ['array', [MARK]]],
    env: [['string', MARK], ['number', 5], ['zero', 0], ['false', false], ['true', true], ['empty string', '']],
    int: [['string', `${MARK}x`], ['negative', -1], ['float', 1.5], ['NaN', NaN], ['Infinity', Infinity], ['over uint32', 4294967296], ['object', { [MARK]: 1 }], ['array', [MARK]], ['true', true]],
    mode: [['string', MARK], ['number', 123], ['zero', 0], ['false', false], ['true', true], ['empty string', ''], ['array', [MARK]], ['object', { [MARK]: 1 }]],
    pids: [['string', MARK], ['number', 123], ['true', true], ['object', { [MARK]: 1 }], ['non-PID element', [MARK]], ['float element', [1.5]], ['negative element', [-1]]],
    nonneg: [['string', MARK], ['negative', -1], ['NaN', NaN], ['Infinity', Infinity], ['true', true], ['object', { [MARK]: 1 }], ['array', [MARK]]],
    alpha: [['string', MARK], ['negative', -1], ['over 255', 256], ['NaN', NaN], ['Infinity', Infinity], ['true', true], ['object', { [MARK]: 1 }], ['array', [MARK]]],
}
//各種類之固定訊息(含鍵): 路徑類另有 NUL 之訊息
let BAD_MSG = {
    path: (key) => new RegExp(`invalid opt\\.${key}: must (be a non-empty string|not contain a NUL character)$`),
    array: (key) => new RegExp(`invalid opt\\.${key}: must be an array$`),
    str: (key) => new RegExp(`invalid opt\\.${key}: must be a non-empty string$`),
    env: (key) => new RegExp(`invalid opt\\.${key}: must be an object$`),
    int: (key) => new RegExp(`invalid opt\\.${key}: must be a non-negative integer$`),
    mode: (key) => new RegExp(`invalid opt\\.${key}: must be one of replace, overlay$`),
    pids: (key) => new RegExp(`invalid opt\\.${key}: must be an array of integer PIDs$`),
    nonneg: (key) => new RegExp(`invalid (opt\\.)?${key}: must be a non-negative number$`), //inkRect 之 pad 沿用原文(不含 opt.)
    alpha: (key) => new RegExp(`invalid opt\\.${key}: must be a number from 0 to 255$`),
}
//函數自訂之固定訊息(沿用原文者): c.badRe[kind](key); 未自訂者用 BAD_MSG
let badRe = (c, kind, key) => (c.badRe && c.badRe[kind] ? c.badRe[kind](key) : BAD_MSG[kind](key))


//CASES: fn 函數名; prefix 訊息前綴; keys 各嚴格鍵之種類; extraBad 該函數額外之無效值(種類 → 值組);
//  setup(fx, calls) 回傳 { valid, fixed, call, watch }: valid 為各嚴格鍵之合格值, fixed 為其餘必給之鍵, call(opt) 為被測呼叫, watch 為「不得改變」之路徑; calls 收集替身之呼叫
let table = [{ pid: 10, ppid: 1, startMs: 100 }, { pid: 11, ppid: 10, startMs: 110 }]
let CASES = [
    {
        fn: 'createTempSettings',
        prefix: 'createTempSettings: ',
        keys: { tmpDir: 'path', forbiddenKeys: 'array' },
        setup(fx) {
            let basePath = path.join(fx, 'base.json')
            fs.writeFileSync(basePath, '{"a":1}')
            return {
                valid: { tmpDir: path.join(fx, 'out'), forbiddenKeys: ['x'] },
                fixed: { basePath },
                call: (opt) => createTempSettings(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'assertBaselineMatch',
        prefix: 'assertBaselineMatch: ',
        keys: { pendingDir: 'path' },
        setup(fx) {
            let base = path.join(fx, 'base.png')
            fs.writeFileSync(base, png(255, 0, 0))
            let blue = png(0, 0, 255) //與標準圖不同: 若誤判為合格之 opt, 證據會寫入 pendingDir
            return {
                valid: { pendingDir: path.join(fx, 'pending') },
                fixed: {},
                call: (opt) => assertBaselineMatch(blue, base, 'lbl', opt),
                watch: [fx, path.resolve('./testPending')],
            }
        },
    },
    {
        fn: 'createBaselineCollector',
        prefix: 'createBaselineCollector: ',
        keys: { pendingDir: 'path' },
        setup(fx) {
            return {
                valid: { pendingDir: path.join(fx, 'pending') },
                fixed: { caseKey: 'k', enabled: true, log: noop },
                call: (opt) => createBaselineCollector(opt),
                watch: [fx, path.resolve('./testPending')],
            }
        },
    },
    {
        fn: 'reviewPendingShots',
        prefix: 'reviewPendingShots: ',
        keys: { cropDir: 'path' },
        setup(fx) {
            let pendingDir = path.join(fx, 'pending')
            fs.mkdirSync(pendingDir, { recursive: true })
            return {
                valid: { cropDir: path.join(fx, 'crops') },
                fixed: { pendingDir },
                call: (opt) => reviewPendingShots(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'acceptPendingShots',
        prefix: 'acceptPendingShots: ',
        keys: { root: 'path' },
        setup(fx) {
            let pendingDir = path.join(fx, 'pending')
            fs.mkdirSync(pendingDir, { recursive: true })
            return {
                valid: { root: path.join(fx, 'root') },
                fixed: { labels: ['lbl'], pendingDir, log: noop },
                call: (opt) => acceptPendingShots(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'runBaselineCase',
        prefix: 'runBaselineCase: ',
        keys: { pendingDir: 'path' },
        setup(fx, calls) {
            let spy = (name) => () => {
                calls.push(name)
                throw new Error(`SENTINEL ${name}`)
            }
            return {
                valid: { pendingDir: path.join(fx, 'pending') },
                fixed: { mode: 'compare', lang: 'eng', name: 'n', launch: spy('launch'), run: spy('run'), prepare: spy('prepare'), pathOf: () => path.join(fx, 'base.png'), log: noop },
                call: (opt) => runBaselineCase(opt),
                watch: [fx, path.resolve('./testPending')],
            }
        },
    },
    {
        fn: 'removeE2eInstance',
        prefix: 'removeE2eInstance: ',
        keys: { instRoot: 'path', workDir: 'path', pendingMoves: 'array', targets: 'array' },
        setup(fx, calls) {
            let work = path.join(fx, 'work')
            let inst = path.join(work, 'inst1')
            fs.mkdirSync(inst, { recursive: true })
            fs.writeFileSync(path.join(inst, 'keep.txt'), 'keep')
            let ev = path.join(fx, 'ev')
            fs.mkdirSync(ev, { recursive: true })
            fs.writeFileSync(path.join(ev, 'f.txt'), 'evidence')
            return {
                valid: { instRoot: inst, workDir: work, pendingMoves: [{ from: ev, to: path.join(fx, 'dest') }], targets: [] },
                fixed: {
                    rmDir: () => {
                        calls.push('rmDir')
                    },
                    log: noop
                },
                call: (opt) => removeE2eInstance(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'createDistGuard',
        prefix: 'createDistGuard: ',
        keys: { projRoot: 'str', distDir: 'str', snapDir: 'str' }, //含 NUL 之字串維持改版前之處置(型別檢測通過, 隨後於路徑內判定拒絕, 見 unit-distTools DG-18), 故屬 str 而非 path
        extraBad: { str: [['null', null]] }, //明給 null 亦拒(同改版前)
        setup(fx, calls) {
            let proj = path.join(fx, 'proj')
            fs.mkdirSync(path.join(proj, 'dist'), { recursive: true })
            fs.writeFileSync(path.join(proj, 'dist', 'a.js'), 'a')
            return {
                valid: { projRoot: proj, distDir: 'dist', snapDir: 'snap' },
                fixed: {
                    log: noop,
                    onStep: () => {
                        calls.push('onStep')
                    }
                },
                call: (opt) => createDistGuard(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'createDistGuard.useBuild',
        prefix: 'createDistGuard: ',
        keys: { mode: 'mode' },
        extraBad: { mode: [['null', null]] },
        setup(fx) {
            let proj = path.join(fx, 'proj')
            fs.mkdirSync(path.join(proj, 'dist'), { recursive: true })
            fs.writeFileSync(path.join(proj, 'dist', 'a.js'), 'a')
            fs.mkdirSync(path.join(proj, 'build'), { recursive: true })
            fs.writeFileSync(path.join(proj, 'build', 'b.js'), 'b')
            let g = createDistGuard({ projRoot: proj, distDir: 'dist', snapDir: 'snap', log: noop })
            g.start() //備份已完成後才取「不得改變」之快照; useBuild 之 replace 會清空 dist
            return {
                valid: { mode: 'replace' },
                fixed: {},
                call: (opt) => g.useBuild('build', opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'reapShardProcesses',
        prefix: 'reapShardProcesses: ',
        keys: { known: 'array', only: 'array', selfPid: 'int', parentPid: 'int' },
        setup(fx, calls) {
            return {
                valid: { known: [], only: [], selfPid: 987654, parentPid: 987653 },
                fixed: {
                    exec: (prog, args, o) => {
                        calls.push(`exec:${o && o.src}`)
                        return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), error: undefined }
                    },
                    platform: 'linux',
                    log: noop
                },
                call: (opt) => reapShardProcesses(opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'findProcessDescendants',
        prefix: 'findProcessDescendants: ',
        keys: { protect: 'array' },
        setup(fx) {
            return {
                valid: { protect: [11] },
                fixed: {},
                call: (opt) => findProcessDescendants(table, [{ pid: 10, startMs: 100 }], opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'killPortListeners',
        prefix: 'killPortListeners: ',
        keys: { exclude: 'pids' },
        setup(fx, calls) {
            return {
                valid: { exclude: [4321] },
                fixed: {
                    exec: (prog, args, o) => {
                        calls.push(`exec:${o && o.src}`)
                        return { status: 0, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), error: undefined }
                    },
                    platform: 'linux',
                    timeout: 50
                },
                call: (opt) => killPortListeners(11007, opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'compareImageDirs',
        prefix: 'compareImageDirs: ',
        keys: { sideBySideDir: 'path' },
        badRe: { path: (key) => new RegExp(`invalid opt\\.${key}: must be a non-empty path string$`) }, //沿用原文之固定詞彙
        setup(fx) {
            let a = path.join(fx, 'a')
            let b = path.join(fx, 'b')
            fs.mkdirSync(a, { recursive: true })
            fs.mkdirSync(b, { recursive: true })
            fs.writeFileSync(path.join(a, 'x.png'), png(1, 2, 3))
            fs.writeFileSync(path.join(b, 'x.png'), png(1, 2, 3))
            return {
                valid: { sideBySideDir: path.join(fx, 'sbs') },
                fixed: {},
                call: (opt) => compareImageDirs(a, b, opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'writeBaselineIfChanged',
        prefix: '', //此函式之拒絕訊息無函式名前綴(第二輪既有, rulebook_input.md R-OR-2)
        keys: { outPath: 'path' },
        setup(fx, calls) {
            let baselinePath = path.join(fx, 'base.png')
            return {
                valid: { outPath: path.join(fx, 'out.png') },
                fixed: {
                    writeFile: () => {
                        calls.push('writeFile')
                    }
                },
                call: (opt) => writeBaselineIfChanged(png(9, 9, 9), baselinePath, opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'inkRect',
        prefix: 'inkRect: ',
        keys: { pad: 'nonneg' },
        setup(fx) {
            return {
                valid: { pad: 2 },
                fixed: {},
                call: (opt) => inkRect({ x: 1, y: 2, width: 3, height: 4 }, opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'canvasInkRects',
        prefix: 'canvasInkRects: ',
        keys: { alpha: 'alpha' },
        setup(fx, calls) {
            let page = {
                evaluate: async () => {
                    calls.push('evaluate')
                    return []
                },
                locator: () => {
                    calls.push('locator')
                    throw new Error('no page')
                },
            }
            return {
                valid: { alpha: 10 },
                fixed: {},
                call: (opt) => canvasInkRects(page, [{ x: 0, y: 0, width: 5, height: 5 }], opt),
                watch: [fx],
            }
        },
    },
    {
        fn: 'withAlertHeld',
        prefix: 'withAlertHeld: ',
        keys: { text: 'str', selector: 'str', count: 'nonneg', timeout: 'nonneg' },
        badRe: { //各鍵之種類描述不同
            str: (key) => new RegExp(`invalid opt\\.${key}: must be a non-empty ${key === 'selector' ? 'selector ' : ''}string$`),
            nonneg: (key) => new RegExp(`invalid opt\\.${key}: must be ${key === 'count' ? 'a positive integer' : 'a number from 0 to 2147483647'}$`),
        },
        extraBad: { nonneg: [['over timer limit or float', 2147483647.5]] },
        setup(fx, calls) {
            let page = Object.fromEntries(['waitForFunction', 'evaluate'].map((k) => [k, async () => {
                calls.push(k)
                return 9
            }]))
            return {
                valid: { text: 'a', selector: '.toast', count: 2, timeout: 1000 },
                fixed: {},
                call: (opt) => withAlertHeld(page, opt, () => calls.push('run')),
                watch: [fx],
            }
        },
    },
    {
        fn: 'reserveE2ePorts',
        prefix: '', //reserveE2ePorts 之嚴格鍵訊息不帶函數前綴(同改版前, 見 unit-optReaderPortShard)
        keys: { env: 'env', root: 'str', regDir: 'path' },
        setup(fx, calls) {
            let regDir = path.join(fx, 'reg')
            return {
                valid: { env: {}, root: path.join(fx, 'proj'), regDir },
                fixed: {
                    probe: (ports) => {
                        calls.push('probe')
                        return ports.map((port) => ({ port, free: true, host: '', code: '' }))
                    },
                    exec: () => {
                        calls.push('exec')
                        throw new Error('unexpected exec')
                    },
                    exists: () => true,
                    log: noop,
                },
                call: (opt) => {
                    let h = reserveE2ePorts([11555], opt)
                    if (h && typeof h.release === 'function') {
                        handles.push(h)
                    }
                    return h
                },
                watch: [fx],
            }
        },
    },
]


//嚴格鍵所涉之全域狀態: 不得被改寫
let e2ePortEnv = () => Object.keys(process.env).filter((k) => k.startsWith('E2E_PORT')).sort().map((k) => `${k}=${process.env[k]}`)

let HOSTILE_NAMES = hostileOpts('k', 1).map((v) => v[0]).filter((n) => n !== 'null')


//展開為 (函數, 鍵) 對, 各自一組案
function mkFx() {
    let fx = path.join(fdRoot, `c${++cnt}`)
    fs.mkdirSync(fx, { recursive: true })
    return fx
}
function carrier(c, key, calls) {
    let fx = mkFx()
    let s = c.setup(fx, calls)
    let extra = { ...s.fixed }
    for (let k of Object.keys(s.valid)) {
        if (k !== key) {
            extra[k] = s.valid[k]
        }
    }
    return { fx, s, extra, val: s.valid[key] }
}


describe('敵意 opt 之矩陣(嚴格鍵: 寫入、刪除、下殺之對象與保護清單)', function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    afterEach(function() {
        handles.splice(0).forEach((h) => {
            try {
                h.release()
            }
            catch (err) {}
        })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })


    for (let c of CASES) {
        for (let [key, kind] of Object.entries(c.keys)) {
            describe(`${c.fn}(${key})`, function() {

                it('探針有效: 同一鍵以一般物件給合格值時, 不被判為非一般物件(其餘結果不拘)', async function() {
                    let calls = []
                    let { s, extra, val } = carrier(c, key, calls)
                    let r = await observe(() => s.call({ ...extra, [key]: val }))
                    if (!r.ok) {
                        assert.ok(r.msg !== `${c.prefix}${M_OPT}`, `合格值被拒為非一般物件: ${r.msg}`)
                        assert.ok(!new RegExp(`invalid opt\\.${key}: must`).test(r.msg), `合格值被拒: ${r.msg}`)
                    }
                })

                for (let name of HOSTILE_NAMES) {
                    it(`${name}: 拒絕(固定訊息、不回顯、不外洩存取器之錯誤), 先於任何寫入、刪除與下殺`, async function() {
                        let calls = []
                        let { s, extra, val } = carrier(c, key, calls)
                        let opt = hostileOpts(key, val, extra).find((v) => v[0] === name)[1]
                        let beforeTrees = s.watch.map(tree)
                        let beforeEnv = e2ePortEnv()
                        let r = await observe(() => s.call(opt))
                        assert.strictEqual(r.ok, false, `應拒絕, 卻回傳: ${hex(r.r)}`)
                        assert.ok(!r.msg.includes('boom'), `存取器之錯誤訊息外洩: ${r.msg}`)
                        if (name === 'throwing accessor') {
                            assert.ok(badRe(c, kind, key).test(r.msg) && r.msg.startsWith(c.prefix), `讀取拋錯之鍵: ${r.msg}`)
                        }
                        else {
                            assert.strictEqual(r.msg, `${c.prefix}${M_OPT}`)
                        }
                        assert.deepStrictEqual(s.watch.map(tree), beforeTrees, '夾具內容(含大小)須逐位元不變')
                        assert.deepStrictEqual(e2ePortEnv(), beforeEnv, 'process.env 之 E2E_PORT* 不得被改寫')
                        assert.deepStrictEqual(calls, [], '替身(偵測、執行、刪除、啟動)一次都不得被呼叫')
                    })
                }

                it('給了而無效之值: 固定訊息、不回顯輸入值, 先於任何寫入、刪除與下殺', async function() {
                    let bads = [...BAD[kind], ...((c.extraBad && c.extraBad[kind]) || [])]
                    for (let [label, bad] of bads) {
                        let calls = []
                        let { s, extra } = carrier(c, key, calls)
                        let beforeTrees = s.watch.map(tree)
                        let beforeEnv = e2ePortEnv()
                        let r = await observe(() => s.call({ ...extra, [key]: bad }))
                        assert.strictEqual(r.ok, false, `${key}=${label}: 應拒絕, 卻回傳: ${hex(r.r)}`)
                        assert.ok(r.msg.startsWith(c.prefix) && badRe(c, kind, key).test(r.msg), `${key}=${label}: ${r.msg}`)
                        assert.ok(!r.msg.includes(MARK), `${key}=${label}: 訊息回顯了輸入值: ${r.msg}`)
                        assert.deepStrictEqual(s.watch.map(tree), beforeTrees, `${key}=${label}: 夾具內容須不變`)
                        assert.deepStrictEqual(e2ePortEnv(), beforeEnv, `${key}=${label}: process.env 不得被改寫`)
                        assert.deepStrictEqual(calls, [], `${key}=${label}: 替身不得被呼叫`)
                    }
                })
            })
        }
    }


    describe('逐案補強', function() {

        it('assertBaselineMatch: pendingDir 無效者即使兩圖相符亦拒(不因比對通過而略過檢測)', function() {
            let fx = mkFx()
            let base = path.join(fx, 'base.png')
            let buf = png(1, 2, 3)
            fs.writeFileSync(base, buf)
            for (let [label, bad] of BAD.path) {
                assert.throws(() => assertBaselineMatch(buf, base, 'lbl', { pendingDir: bad }), (err) => /^assertBaselineMatch: invalid opt\.pendingDir: must /.test(err.message) && !err.message.includes(MARK), label)
            }
            assert.throws(() => assertBaselineMatch(buf, base, 'lbl', []), { message: `assertBaselineMatch: ${M_OPT}` })
            assert.doesNotThrow(() => assertBaselineMatch(buf, base, 'lbl', { pendingDir: path.join(fx, 'pending') }))
        })

        it('removeE2eInstance: 被拒時實例夾與證據夾原封不動(刪除對象不被誤讀)', async function() {
            let calls = []
            let { fx, s, extra } = carrier(CASES.find((v) => v.fn === 'removeE2eInstance'), 'instRoot', calls)
            let inst = s.valid.instRoot
            for (let [label, bad] of [...BAD.path, ['null', null]]) {
                let r = await observe(() => s.call({ ...extra, instRoot: bad }))
                assert.strictEqual(r.ok, false, label)
                assert.ok(/^removeE2eInstance: invalid opt\.instRoot: must be a non-empty string$|^removeE2eInstance: invalid opt\.instRoot: must not contain a NUL character$/.test(r.msg), `${label}: ${r.msg}`)
            }
            assert.ok(fs.existsSync(path.join(inst, 'keep.txt')), '實例夾內之檔仍在')
            assert.ok(fs.existsSync(path.join(fx, 'ev', 'f.txt')), '證據夾仍在')
            assert.ok(!fs.existsSync(path.join(fx, 'dest')), '證據未被搬動')
            assert.deepStrictEqual(calls, [])
        })

        it('reserveE2ePorts: 同一行程以同一 env 再次呼叫時, 無效之 root、regDir 於補預約前即拒(不因先返回而漏檢)', function() {
            let fx = mkFx()
            let env = {}
            let probes = []
            let o = {
                env,
                regDir: path.join(fx, 'reg'),
                probe: (ports) => {
                    probes.push([...ports])
                    return ports.map((port) => ({ port, free: true, host: '', code: '' }))
                },
                exec: () => {
                    throw new Error('unexpected exec')
                },
                exists: () => true,
                log: noop,
            }
            let h = reserveE2ePorts([11555], o)
            handles.push(h)
            let regBefore = tree(o.regDir)
            let nProbes = probes.length
            let cases = [
                ['root', BAD.str, /^invalid opt\.root: must be a non-empty string$/],
                ['regDir', BAD.path, /^invalid opt\.regDir: must (be a non-empty string|not contain a NUL character)$/],
            ]
            for (let [key, bads, re] of cases) {
                for (let [label, bad] of bads) {
                    let err = null
                    try {
                        reserveE2ePorts([11556], { ...o, [key]: bad })
                    }
                    catch (e) {
                        err = e
                    }
                    assert.ok(err && re.test(err.message) && !err.message.includes(MARK), `${key}=${label}: ${err && err.message}`)
                }
            }
            assert.deepStrictEqual(tree(o.regDir), regBefore, '被拒之第二次呼叫不得補寫預約檔')
            assert.strictEqual(probes.length, nProbes, '被拒之第二次呼叫不得偵測')
            assert.deepStrictEqual(h.basePorts, [11555], '被拒之第二次呼叫不得擴充既有預約')
            //合格之第二次呼叫: 照常補預約(證明上列之拒絕來自 root、regDir 之檢測, 而非第二次呼叫本身不可行)
            let h2 = reserveE2ePorts([11556], o)
            assert.strictEqual(h2, h, '同一行程再次呼叫回傳同一把手')
            assert.deepStrictEqual(h.basePorts, [11555, 11556])
        })
    })
})
