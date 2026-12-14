import fs from 'fs'
import path from 'path'
import assert from 'assert'
import EventEmitter from 'events'
import { createRequire } from 'module'
import listDirLinks from '../src/listDirLinks.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'
import { makeMountLink, removeMountLinks } from './tools/mountLink.mjs'


//runShardedE2e 之路徑內判定(排程第 737 項; 規格 sgud/rule/rulebook_shard.md S-D1): workDir 守門與 workDir／outDir 之複製排除,
//以路徑分段判定(名稱以 '..' 起首之子項在內)。中介資料落 ./test/_tmp/shardPaths(gitignore), 測完刪除(junction 先拆, 不跟進)。
//寫入類之案: 單案 30 秒、組上限 25 秒、夾具總大小 200MB 上限(超過即送 SIGTERM 收尾並判失敗);
//workDir 之案一律在 workDir 內放一個探測 junction: 判定一旦把 workDir 當成不在專案樹內, 來源樹連結檢查即於複製之前拋錯, 不會自我複製。
//守門之拒收案一律 plan:true(守門在 plan 返回之前, 判定錯誤時只會回傳分組、不建立任何東西)。
let fdTmp = path.resolve('./test/_tmp/shardPaths')
let realMocha = path.dirname(createRequire(import.meta.url).resolve('mocha/package.json'))
let isWin = process.platform === 'win32'
let WRITE_CAP = 200 * 1024 * 1024


//測試檔: 把實例根(cwd)內哪些路徑存在寫到紀錄檔
let bodyRecord = `
import fs from 'fs'
describe('a', function() {
    it('record', function() {
        let seen = {}
        for (let p of ['..work', '..out', '..keep/k.txt', 'src/a.txt', 'wk', 'ot']) {
            seen[p] = fs.existsSync(p)
        }
        fs.writeFileSync(process.env.SHARD_PATHS_RECORD, JSON.stringify(seen))
    })
})
`


//建一個小專案: <fdTmp>/<name>/base/<rootRel>
function mkFx(name, rootRel = 'proj') {
    let base = path.join(fdTmp, name, 'base')
    let root = path.join(base, rootRel)
    fs.mkdirSync(path.join(root, 'test'), { recursive: true })
    fs.mkdirSync(path.join(root, 'src'), { recursive: true })
    fs.mkdirSync(path.join(root, '..keep'), { recursive: true })
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fix"}')
    fs.writeFileSync(path.join(root, 'src', 'a.txt'), 'copied')
    fs.writeFileSync(path.join(root, '..keep', 'k.txt'), 'kept')
    fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), bodyRecord)
    fs.symlinkSync(realMocha, path.join(root, 'node_modules', 'mocha'), 'junction')
    return { base, root, record: path.join(fdTmp, name, 'record.json'), reg: path.join(fdTmp, name, 'reg') }
}


//探測 junction: 置於 workDir 內(工具不該走到), 目標為專案根內之 src
function addProbeLink(fx, dir) {
    fs.mkdirSync(dir, { recursive: true })
    let p = path.join(dir, '_probeLink')
    fs.symlinkSync(path.join(fx.root, 'src'), p, 'junction')
    return p
}


function sizeOf(dir) {
    let n = 0
    let walk = (d) => {
        for (let e of fs.readdirSync(d, { withFileTypes: true })) {
            let p = path.join(d, e.name)
            if (e.isSymbolicLink()) {
                continue
            }
            if (e.isDirectory()) {
                walk(p)
            }
            else {
                n += fs.statSync(p).size
            }
        }
    }
    try {
        walk(dir)
    }
    catch (err) {}
    return n
}


//實跑一組(無服務, ports: []); 回傳 { r, seen }
async function runReal(fx, opt) {
    let proc = new EventEmitter()
    let over = false
    let timer = setInterval(() => {
        if (sizeOf(fx.base) > WRITE_CAP) {
            over = true
            proc.emit('SIGTERM')
        }
    }, 500)
    process.env.SHARD_PATHS_RECORD = fx.record
    fs.rmSync(fx.record, { force: true })
    try {
        let r = await runShardedE2e({
            root: fx.root,
            ports: [],
            instances: 1,
            availMemGb: 64,
            groupTimeoutMs: 25000,
            mochaArgs: ['--timeout', '20000'],
            portRegDir: fx.reg,
            log: () => {},
            proc,
            ...opt,
        })
        assert.strict.equal(over, false, '寫入量超過上限')
        return { r, seen: JSON.parse(fs.readFileSync(fx.record, 'utf8')) }
    }
    finally {
        clearInterval(timer)
        delete process.env.SHARD_PATHS_RECORD
    }
}


//守門結果: 'planned' 或固定訊息(去掉其後之路徑)
async function guardOf(fx, workDir) {
    try {
        let r = await runShardedE2e({ root: fx.root, ports: [], availMemGb: 64, plan: true, workDir, log: () => {} })
        return r.planned === true ? 'planned' : 'ran'
    }
    catch (err) {
        return err.message.replace(/: (?=[A-Za-z]:|[\\/]).*$/s, '')
    }
}


describe('runShardedE2e 之路徑內判定(排程第 737 項; S-D1)', function() {

    this.timeout(30000)

    let E_UP = 'runShardedE2e: invalid opt.workDir: must be a directory that is neither the project root nor its ancestor'
    let E_IN = 'runShardedE2e: invalid opt.workDir: must be a directory outside node_modules, test/pics and .git'

    let removeFx = () => {
        removeMountLinks()
        if (!fs.existsSync(fdTmp)) {
            return
        }
        for (let l of listDirLinks(fdTmp)) {
            fs.rmdirSync(l.path)
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
    }
    beforeEach(removeFx)
    after(removeFx)

    let check = async (fx, rows) => {
        let got = []
        for (let [w] of rows) {
            got.push([w, await guardOf(fx, w)])
        }
        assert.strict.deepStrictEqual(got, rows)
    }

    it('[S-D1] workDir: 專案根本身與其上層拒收; 之內(含 ..work、...、a/..b)與他處接受; plan:true 不建立任何東西', async function() {
        let fx = mkFx('g1')
        await check(fx, [
            ['.', E_UP],
            [fx.root, E_UP],
            ['..', E_UP],
            ['../..', E_UP],
            [fx.base, E_UP],
            ['wk', 'planned'],
            ['..work', 'planned'],
            ['...', 'planned'],
            ['a/..b', 'planned'],
            [path.join(fx.root, 'sub'), 'planned'],
            ['../sib', 'planned'],
            ['../..sib', 'planned'],
            [path.join(fx.base, 'other'), 'planned'],
            [`${fx.root}2`, 'planned'],
            ['node_modules/x', E_IN],
            ['.git', E_IN],
            ['test/pics/w', E_IN],
        ])
        assert.strict.equal(fs.existsSync(path.join(fx.root, 'tmp')), false)
        assert.strict.equal(fs.existsSync(path.join(fx.base, 'other')), false)
    })

    it('[S-D2] workDir 為專案根之上層而根之相對路徑以 .. 起首(根名 ..proj、中間層 ..up): 拒收', async function() {
        let fx = mkFx('g2', '..proj')
        await check(fx, [
            [fx.base, E_UP],
            [fx.root, E_UP],
            ['..', E_UP],
            [path.join(fx.root, 'wk'), 'planned'],
            [path.join(fx.base, '..other'), 'planned'],
        ])
        let fx2 = mkFx('g3', path.join('..up', 'proj'))
        await check(fx2, [
            [fx2.base, E_UP],
            [path.join(fx2.base, '..up'), E_UP],
            [path.join(fx2.base, 'up'), 'planned'],
        ])
        assert.strict.equal(fs.existsSync(path.join(fx.base, 'shard.lock')), false, 'plan 不建立任何東西')
    })

    it('[S-D3] Windows: workDir 之大小寫不分; 另一磁碟與 UNC 在外', async function() {
        if (!isWin) {
            this.skip()
        }
        let fx = mkFx('g4', '..Proj')
        await check(fx, [
            [fx.root.toUpperCase(), E_UP],
            [fx.base.toUpperCase(), E_UP],
            [path.join(fx.root.toUpperCase(), '..work'), 'planned'],
            ['Z:\\wk', 'planned'],
            ['Z:\\', 'planned'],
            ['\\\\server\\share\\wk', 'planned'],
        ])
    })

    it('[S-D4] workDir 在專案樹內且名稱以 .. 起首: 不複製(探測連結不被走到、實例內無 ..work), 其他 .. 起首之資料夾照常複製', async function() {
        let fx = mkFx('r1')
        let link = addProbeLink(fx, path.join(fx.root, '..work'))
        let { r, seen } = await runReal(fx, { workDir: '..work', outDir: path.join(fx.base, 'out') })
        assert.strict.deepStrictEqual([r.exitCode, r.totals.passing, r.teardownErrors], [0, 1, []])
        assert.strict.deepStrictEqual(seen, { '..work': false, '..out': false, '..keep/k.txt': true, 'src/a.txt': true, 'wk': false, 'ot': false })
        assert.strict.ok(fs.lstatSync(link).isSymbolicLink(), '探測連結原樣保留')
        assert.strict.equal(fs.readFileSync(path.join(fx.root, 'src', 'a.txt'), 'utf8'), 'copied')
    })

    it('[S-D5] outDir 在專案樹內且名稱以 .. 起首: 不複製(實例內無 ..out)', async function() {
        let fx = mkFx('r2')
        fs.mkdirSync(path.join(fx.root, '..out'))
        fs.writeFileSync(path.join(fx.root, '..out', 'prev.txt'), 'previous')
        let { r, seen } = await runReal(fx, { outDir: '..out' })
        assert.strict.deepStrictEqual([r.exitCode, r.totals.passing, r.teardownErrors], [0, 1, []])
        assert.strict.deepStrictEqual([seen['..out'], seen['..keep/k.txt'], seen['src/a.txt']], [false, true, true])
        assert.strict.ok(fs.existsSync(path.join(fx.root, '..out', 'summary.json')))
    })

    it('[S-D6] workDir、outDir 為專案樹內之一般名稱: 照舊不複製', async function() {
        let fx = mkFx('r3')
        addProbeLink(fx, path.join(fx.root, 'wk'))
        fs.mkdirSync(path.join(fx.root, 'ot'))
        fs.writeFileSync(path.join(fx.root, 'ot', 'prev.txt'), 'previous')
        let { r, seen } = await runReal(fx, { workDir: path.join(fx.root, 'wk'), outDir: 'ot' })
        assert.strict.deepStrictEqual([r.exitCode, r.teardownErrors], [0, []])
        assert.strict.deepStrictEqual([seen.wk, seen.ot, seen['..keep/k.txt'], seen['src/a.txt']], [false, false, true, true])
    })

    it('[S-D7] outDir 在專案樹外(上層、同層 ..outsib)或恰為專案根: 不排除任何來源路徑', async function() {
        let rows = [['..', 'r4'], [path.join('..', '..outsib'), 'r5'], ['.', 'r6']]
        let got = []
        for (let [outDir, name] of rows) {
            let fx = mkFx(name)
            let { r, seen } = await runReal(fx, { outDir })
            got.push([outDir, r.exitCode, seen['..keep/k.txt'], seen['src/a.txt']])
        }
        assert.strict.deepStrictEqual(got, rows.map(([outDir]) => [outDir, 0, true, true]))
    })

    it('[S-D8] Windows: 大小寫不同之 workDir(..Work2)仍判在專案樹內而不複製; 另一根(\\\\?\\ 前置)之 outDir 在外', async function() {
        if (!isWin) {
            this.skip()
        }
        let fx = mkFx('r7')
        addProbeLink(fx, path.join(fx.root, '..work'))
        let { r, seen } = await runReal(fx, { workDir: path.join(fx.root.toUpperCase(), '..WORK'), outDir: `\\\\?\\${path.join(fx.base, 'ot2')}` })
        assert.strict.deepStrictEqual([r.exitCode, r.teardownErrors], [0, []])
        assert.strict.deepStrictEqual([seen['..work'], seen['..keep/k.txt']], [false, true])
        assert.strict.ok(fs.existsSync(path.join(fx.base, 'ot2', 'summary.json')))
    })

    it('[S-D9] 來源樹內之掛載點型目錄連結(lstat 回報為資料夾): 於建立實例前拒收並列出, 指向處不變', async function() {
        if (!isWin) {
            this.skip()
        }
        let fx = mkFx('r8')
        let ext = path.join(fx.base, 'ext')
        fs.mkdirSync(ext)
        fs.writeFileSync(path.join(ext, 'keep.txt'), 'keep-ext')
        makeMountLink(ext, path.join(fx.root, 'src', 'mnt'))
        let msg = ''
        try {
            await runReal(fx, { outDir: path.join(fx.base, 'out') })
        }
        catch (err) {
            msg = err.message
        }
        assert.strict.ok(/來源樹內有不允許之連結[^\n]*\n {2}src\/mnt -> null$/.test(msg), msg)
        assert.strict.deepStrictEqual([fs.existsSync(path.join(fx.root, 'tmp', 'e2e-shards')), fs.readdirSync(ext)], [false, ['keep.txt']])
    })

})
