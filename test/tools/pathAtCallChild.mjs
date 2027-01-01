import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'
import { PNG } from 'pngjs'
import acceptPendingShots from '../../src/acceptPendingShots.mjs'
import assertBaselineMatch from '../../src/assertBaselineMatch.mjs'
import createBaselineCollector from '../../src/createBaselineCollector.mjs'
import createBaselineGate from '../../src/createBaselineGate.mjs'
import createDirLock from '../../src/createDirLock.mjs'
import createDistGuard from '../../src/createDistGuard.mjs'
import createTempSettings from '../../src/createTempSettings.mjs'
import reviewPendingShots from '../../src/reviewPendingShots.mjs'
import runBaselineCase from '../../src/runBaselineCase.mjs'
import runIsolatedE2e from '../../src/runIsolatedE2e.mjs'
import writeBaselineIfChanged from '../../src/writeBaselineIfChanged.mjs'


//unit-pathAtCall 之子行程(切換工作目錄會影響整個行程, 故不在測試行程內做)
//用法: node pathAtCallChild.mjs <空資料夾之絕對路徑>
//  每案各建 A、B 兩夾並放同名項目(內容可分辨), 於 A 呼叫被測函數後立即切換到 B, 等其結束後記下 A、B 之內容與回傳值
//stdout: { 案名: { ...案例之輸出, a, b, b0 } }, a、b 為結束後之內容(相對路徑 → 文字; 圖為 '<寬>x<高>:<首像素>'), b0 為切換前 B 之內容


let root = process.argv[2]


//純色圖: v 為灰階值, 供由內容分辨來源
function png(v, w = 20, h = 20) {
    let p = new PNG({ width: w, height: h })
    for (let i = 0; i < w * h; i++) {
        p.data[i * 4] = v
        p.data[i * 4 + 1] = v
        p.data[i * 4 + 2] = v
        p.data[i * 4 + 3] = 255
    }
    return PNG.sync.write(p)
}

function put(fd, files) {
    for (let [rel, v] of Object.entries(files)) {
        let fp = path.join(fd, rel)
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        fs.writeFileSync(fp, v)
    }
}

function show(fd) {
    let r = {}
    for (let f of fs.readdirSync(fd, { recursive: true }).sort()) {
        let fp = path.join(fd, f)
        let k = f.replace(/\\/g, '/')
        if (fs.statSync(fp).isDirectory()) {
            r[`${k}/`] = ''
            continue
        }
        let buf = fs.readFileSync(fp)
        if (/\.png$/.test(k)) {
            let p = PNG.sync.read(buf)
            r[k] = `${p.width}x${p.height}:${p.data[0]}`
            continue
        }
        r[k] = buf.toString('utf8')
    }
    return r
}

let tick = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms))


let out = {}

//fn({ a, b, toB }) 於 A 內執行; 呼叫被測函數後以 toB() 切換(切換前記下 B 之內容)
async function on(name, setup, fn) {
    let a = path.join(root, name, 'A')
    let b = path.join(root, name, 'B')
    fs.mkdirSync(a, { recursive: true })
    fs.mkdirSync(b, { recursive: true })
    setup(a, b)
    process.chdir(a)
    let b0 = null
    let r
    try {
        r = await fn({
            a,
            b,
            toB: () => {
                b0 = show(b)
                process.chdir(b)
            },
        })
    }
    catch (err) {
        r = { err: String(err && err.message) }
    }
    process.chdir(root)
    out[name] = { ...r, a: show(a), b: show(b), b0 }
}

//絕對路徑改為以 A、B 表示, 供父行程直接比對
function rel(p, { a, b }) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) {
        return `raw:${p}`
    }
    for (let [n, fd] of [['A', a], ['B', b]]) {
        let r = path.relative(fd, p)
        if (r === '') {
            return n
        }
        if (!r.startsWith('..') && !path.isAbsolute(r)) {
            return `${n}/${r.replace(/\\/g, '/')}`
        }
    }
    return p
}

//假瀏覽器
let fakeBrowser = () => ({
    async newContext() {
        return {
            async newPage() {
                return { on() {} }
            },
        }
    },
    async close() {},
})
let caseOpt = (over) => ({
    lang: 'eng',
    name: 'E2E-001',
    launch: async () => {
        await tick()
        return fakeBrowser()
    },
    run: async () => ({ k1: png(10) }),
    pathOf: (lang, key) => `./pics/${key}.png`,
    env: {},
    log: () => {},
    ...over,
})


//標準圖與寫出落點: toCompare 等待期間切換
await on('write', (a, b) => {
    put(a, { 'pics/x.png': png(200), 'out/.keep': '' })
    put(b, { 'pics/x.png': png(10), 'out/x.png': png(77) })
}, async (c) => {
    let seen = []
    let pm = writeBaselineIfChanged(png(10), 'pics/x.png', {
        outPath: 'out/x.png',
        keepSame: true,
        keepMaxDiff: 0,
        env: {},
        toCompare: async (buf, p) => {
            seen.push(rel(p, c))
            await tick()
            return buf
        },
    })
    c.toB()
    let r = await pm
    return { r, seen }
})

//自訂寫檔函數收到之路徑(未給 outPath, 寫回標準圖)
await on('writeCustom', (a, b) => {
    put(a, { 'pics/x.png': png(200) })
    put(b, { 'pics/x.png': png(10) })
}, async (c) => {
    let seen = []
    let pm = writeBaselineIfChanged(png(10), './pics/x.png', {
        keepSame: true,
        keepMaxDiff: 0,
        env: {},
        toCompare: async (buf) => {
            await tick()
            return buf
        },
        writeFile: (p, buf) => {
            seen.push(rel(p, c))
            fs.writeFileSync(p, buf)
        },
    })
    c.toB()
    let r = await pm
    return { r, seen }
})

//於目前工作目錄產生一組證據(收集模式): 標籤 → [標準圖原有之灰階, 截圖之灰階]
async function makeEvidence(kv) {
    let col = createBaselineCollector({ caseKey: 'eng-E2E-001', enabled: true, pendingDir: 'pend', log: () => {} })
    try {
        await col.run(async () => {
            for (let [k, [, v]] of Object.entries(kv)) {
                assertBaselineMatch(png(v), `pics/${k}.png`, k, { pendingDir: 'pend' })
            }
        })
    }
    catch (err) {}
}
let putBase = (fd, kv) => put(fd, Object.fromEntries(Object.entries(kv).map(([k, [v]]) => [`pics/${k}.png`, png(v)])))

//採用: root 與 pendingDir 皆為相對
let KV = { p1: [200, 10], p2: [200, 20] }
await on('accept', (a, b) => {
    putBase(a, KV)
    putBase(b, KV)
}, async (c) => {
    await makeEvidence(KV)
    let pm = acceptPendingShots({ labels: ['p1', 'p2'], pendingDir: 'pend', root: '.', log: null })
    c.toB()
    let r = await pm
    return { r: r.map((p) => [p.label, p.from.replace(/\\/g, '/').replace(/__.*__/, '__'), rel(p.to, c)]) }
})

//採用: 沒有案例清單之證據以 pathOf 給相對路徑, 未給 root
await on('acceptLegacy', (a, b) => {
    putBase(a, KV)
    putBase(b, KV)
}, async (c) => {
    try {
        assertBaselineMatch(png(10), 'pics/p1.png', 'p1', { pendingDir: 'pend' })
    }
    catch (err) {}
    let pm = acceptPendingShots({ labels: ['p1'], pendingDir: 'pend', legacy: true, pathOf: (k) => `pics/${k}.png`, log: null })
    c.toB()
    let r = await pm
    return { r: r.map((p) => [p.label, rel(p.to, c)]) }
})

//審查: 並排裁圖之輸出, 與第二個標籤起之證據讀取(在第一張裁圖之等待之後)
await on('review', (a, b) => {
    putBase(a, KV)
    putBase(b, KV)
}, async (c) => {
    await makeEvidence(KV)
    let pm = reviewPendingShots({ pendingDir: 'pend', cropDir: 'crop' })
    c.toB()
    let rs = await pm
    return { r: rs.map((r) => [r.label, r.cls, String(r.sidePath).replace(/\\/g, '/'), path.isAbsolute(r.capturePath)]) }
})

//收集器: 案例清單於案例末才寫(證據目錄同時為相對)
await on('collector', (a, b) => {
    put(a, { 'pics/x.png': png(200) })
    put(b, { 'pics/x.png': png(10) })
}, async (c) => {
    let col = createBaselineCollector({ caseKey: 'eng-E2E-001', enabled: true, pendingDir: 'pend', log: () => {} })
    let msg = ''
    try {
        await col.run(async () => {
            try {
                assertBaselineMatch(png(10), 'pics/x.png', 'x', { pendingDir: 'pend' })
            }
            finally {
                c.toB()
            }
            await tick()
        })
    }
    catch (err) {
        msg = String(err.message)
    }
    return { msg: msg.replace(/\\/g, '/').replace(/20\d\d-[\d_-]+/g, 'TS') }
})

//收集器: 只有不帶證據之紀錄者, 清單寫到 pendingDir
await on('collectorOwnDir', (a, b) => {
    put(b, { 'pend/keep.txt': 'b' })
}, async (c) => {
    let col = createBaselineCollector({ caseKey: 'eng-E2E-001', enabled: true, pendingDir: 'pend', log: () => {} })
    c.toB()
    try {
        await col.run(async () => {
            col.add({ label: 'x', status: 'error', numDiff: null, message: 'm', stem: null })
        })
    }
    catch (err) {}
    return {}
})

//臨時設定檔: 切換後才產生、列出、清除
await on('settings', (a, b) => {
    put(a, { 'settings.json': '{"who":"A"}' })
    put(b, { 'settings.json': '{"who":"B"}' })
}, async (c) => {
    let g = createTempSettings({ basePath: 'settings.json', tmpDir: 'tmp' })
    c.toB()
    let p = g.genTempSettings({ n: 1 })
    let fn = path.basename(p)
    let made = fs.existsSync(path.join(c.a, 'tmp', fn)) ? JSON.parse(fs.readFileSync(path.join(c.a, 'tmp', fn), 'utf8')) : null
    let ret = [p === path.join('tmp', fn), g.files().length === 1 && g.files()[0] === p]
    put(c.b, { [`tmp/${fn}`]: 'b' }) //B 之同名檔: 清除時不得動到
    g.cleanupTempSettings()
    return { made, ret, left: fs.existsSync(path.join(c.a, 'tmp', fn)), inB: fs.existsSync(path.join(c.b, 'tmp', fn)), fn }
})

//臨時設定檔: 清除在切換之後
await on('settingsCleanup', (a, b) => {
    put(a, { 'settings.json': '{"who":"A"}' })
}, async (c) => {
    let g = createTempSettings({ basePath: 'settings.json', tmpDir: 'tmp' })
    let fn = path.basename(g.genTempSettings())
    put(c.b, { [`tmp/${fn}`]: 'b' })
    c.toB()
    g.cleanupTempSettings()
    return { left: fs.existsSync(path.join(c.a, 'tmp')), inB: fs.existsSync(path.join(c.b, 'tmp', fn)) }
})

//互斥鎖: 取得後切換, 仍持有、釋放刪到原處; B 之同名鎖(他人所有)不動
await on('lock', (a, b) => {
    put(b, { 'l/owner.json': '{"pid":1,"token":"other"}' })
}, async (c) => {
    let lock = createDirLock({ lockDir: 'l' })
    let got = lock.tryLock()
    c.toB()
    let held = lock.isHeld()
    let judged = lock.judge()
    let again = createDirLock({ lockDir: path.join(c.a, 'l') }).tryLock()
    lock.release()
    return { got, held, judged, again, left: fs.existsSync(path.join(c.a, 'l')), names: [lock.lockDir, lock.ownerFp.replace(/\\/g, '/')] }
})

//互斥鎖: 切換後才取得者亦落在建立當時之位置
await on('lockLate', () => {}, async (c) => {
    let lock = createDirLock({ lockDir: 'l' })
    c.toB()
    let got = lock.tryLock()
    let inA = fs.existsSync(path.join(c.a, 'l'))
    let inB = fs.existsSync(path.join(c.b, 'l'))
    lock.release()
    return { got, inA, inB }
})

//互斥鎖: 殘留之回收
await on('lockReclaim', (a, b) => {
    put(a, { 'l/owner.json': '{"pid":4242,"token":"dead"}' })
    put(b, { 'l/owner.json': '{"pid":4242,"token":"alive"}' })
}, async (c) => {
    let lock = createDirLock({ lockDir: 'l', isAlive: () => false })
    c.toB()
    let judged = lock.judge()
    let r = lock.reclaim(judged)
    return { judged, r, left: fs.existsSync(path.join(c.a, 'l')) }
})

//案例管線, 比對端: 標準圖與證據目錄
await on('caseCompare', (a, b) => {
    put(a, { 'pics/k1.png': png(200) })
    put(b, { 'pics/k1.png': png(10) })
}, async (c) => {
    let seen = []
    let pm = runBaselineCase(caseOpt({
        mode: 'compare',
        pendingDir: 'pend',
        compareBuf: (buf, p) => {
            seen.push(p)
            return buf
        },
    }))
    c.toB()
    let msg = ''
    try {
        await pm
    }
    catch (err) {
        msg = String(err.message)
    }
    return { msg: msg.replace(/\\/g, '/').replace(/20\d\d-[\d_-]+/g, 'TS'), seen }
})

//案例管線, 比對端之收集模式: 案例清單與證據同處
await on('caseCollect', (a, b) => {
    put(a, { 'pics/k1.png': png(200) })
    put(b, { 'pics/k1.png': png(10) })
}, async (c) => {
    let pm = runBaselineCase(caseOpt({ mode: 'compare', collect: true, pendingDir: 'pend' }))
    c.toB()
    let msg = ''
    try {
        await pm
    }
    catch (err) {
        msg = String(err.message)
    }
    //採用時以清單內之 cwd 與標準圖原字串解析: 由另一工作目錄採用, 仍寫回 A
    let r = null
    try {
        r = (await acceptPendingShots({ labels: ['k1'], pendingDir: path.join(c.a, 'pend'), log: null })).map((p) => rel(p.to, c))
    }
    catch (err) {
        r = String(err.message)
    }
    return { msg: msg.replace(/\\/g, '/').replace(/20\d\d-[\d_-]+/g, 'TS'), r }
})

//案例管線, 產製端: pathOf 之相對路徑
await on('caseRegen', (a, b) => {
    put(a, { 'pics/k1.png': png(200) })
    put(b, { 'pics/k1.png': png(77) })
}, async (c) => {
    let pm = runBaselineCase(caseOpt({ mode: 'regen' }))
    c.toB()
    let r = await pm
    return { r: r.written }
})

//案例管線, 產製端: 有變更才改寫(標準圖之讀取)與自訂寫檔函數
await on('caseRegenKeep', (a, b) => {
    put(a, { 'pics/k1.png': png(10), 'pics/k2.png': png(200) })
    put(b, { 'pics/k1.png': png(200), 'pics/k2.png': png(20) })
}, async (c) => {
    let seen = []
    let pm = runBaselineCase(caseOpt({
        mode: 'regen',
        keepSame: true,
        keepMaxDiff: 0,
        run: async () => ({ k1: png(10), k2: png(20) }),
        writeFile: (p, buf) => {
            seen.push(rel(p, c))
            fs.writeFileSync(p, buf)
        },
    }))
    c.toB()
    let r = await pm
    return { r: [r.written, r.kept], seen }
})

//案例管線, 產製端: 篩選器(只寫缺圖)與相對之輸出目錄
await on('caseRegenGate', (a, b) => {
    put(a, { 'pics/k1.png': png(200) })
    put(b, { 'pics/k2.png': png(200) })
}, async (c) => {
    let gate = createBaselineGate({ langs: ['eng'], cases: ['E2E-001'], argv: ['--write-mode', 'missing'], env: { E2E_BASELINE_OUT_DIR: 'out' }, log: () => {} })
    let pm = runBaselineCase(caseOpt({ mode: 'regen', gate, run: async () => ({ k1: png(10), k2: png(20) }) }))
    c.toB()
    let r = await pm
    return { r: [r.written, r.kept], outDir: gate.outDir, outPath: rel(gate.outPath('pics/k2.png'), c) }
})

//打包產物守衛: 相對之專案根, 切換後換入建置產物並還原
let G0 = { 'p/dist/x.js': 'orig', 'p/build/x.js': 'new' }
await on('distGuard', (a, b) => {
    put(a, G0)
    put(b, { 'p/dist/x.js': 'b-orig', 'p/build/x.js': 'b-new' })
}, async (c) => {
    let g = createDistGuard({ projRoot: 'p', snapDir: 'tmp/snap', log: null })
    g.start()
    c.toB()
    let r = g.useBuild('build')
    let mid = fs.readFileSync(path.join(c.a, 'p/dist/x.js'), 'utf8')
    let back = g.restore()
    return { r, mid, back }
})

//逐檔隔離: 子行程之工作目錄(各檔起於 beforeEachFile 之等待之後)
await on('isolated', (a, b) => {
    for (let fd of [a, b]) {
        put(fd, { 'p/test/e2e-x.test.mjs': '', 'p/test/e2e-y.test.mjs': '', 'p/node_modules/mocha/bin/mocha.js': '' })
    }
}, async (c) => {
    let seen = []
    let pm = runIsolatedE2e({
        projRoot: 'p',
        testDir: 'p/test',
        log: () => {},
        beforeEachFile: () => tick(),
        spawnFn: (cmd, args, o) => {
            seen.push([rel(o.cwd, c), rel(args[0], c), args[1].replace(/\\/g, '/')])
            let child = new EventEmitter()
            setTimeout(() => child.emit('exit', 0), 1)
            return child
        },
    })
    c.toB()
    let r = await pm
    return { r: r.results.map((v) => [v.file, v.code]), seen }
})


process.chdir(path.dirname(root))
fs.writeSync(1, JSON.stringify(out))
