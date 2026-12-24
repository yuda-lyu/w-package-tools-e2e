import fs from 'fs'
import path from 'path'
import assert from 'assert'
import listDirLinks from '../src/listDirLinks.mjs'
import removeE2eInstance, { snapshotLinkTarget, diffLinkTarget } from '../src/removeE2eInstance.mjs'
import { makeMountLink, removeMountLinks, withFakeDirent } from './tools/mountLink.mjs'


//臨時實例之移除(全域技能 full-run-and-instances §5.5): 尚有連結時絕不遞迴刪除; 目標完好以連結目標內之哨兵檔實測
//夾具全在 test/_tmp/removeE2eInstance/, 連結目標亦為夾具(不碰真 node_modules)


let fdRoot = path.resolve('test/_tmp/removeE2eInstance')
let cnt = 0


//會跟進連結之惡意刪除(模擬 robocopy /MIR 穿過 junction): 若呼叫時連結尚在, 目標內之哨兵檔即被刪
function followingRm(dir) {
    for (let name of fs.readdirSync(dir)) {
        let p = path.join(dir, name)
        let stFollow = fs.statSync(p) //跟進連結
        if (stFollow.isDirectory()) {
            followingRm(p)
        }
        else {
            fs.unlinkSync(p)
        }
    }
    fs.rmdirSync(dir)
}


function mk() {
    let base = path.join(fdRoot, `c${++cnt}`)
    let proj = path.join(base, 'proj')
    let work = path.join(proj, 'tmp', 'e2e-shards')
    let inst = path.join(work, 'inst0')
    let dst = path.join(inst, 'proj')
    fs.mkdirSync(path.join(proj, 'node_modules', 'pkg'), { recursive: true })
    fs.mkdirSync(path.join(proj, 'test', 'pics', 'flow'), { recursive: true })
    fs.writeFileSync(path.join(proj, 'node_modules', 'pkg', 'sentinel.txt'), 'nm')
    fs.writeFileSync(path.join(proj, 'test', 'pics', 'flow', 'base.png'), 'pics')
    fs.mkdirSync(path.join(dst, 'test'), { recursive: true })
    fs.writeFileSync(path.join(dst, '.env'), 'SECRET=fixture-only')
    fs.symlinkSync(path.join(proj, 'node_modules'), path.join(dst, 'node_modules'), 'junction')
    fs.symlinkSync(path.join(proj, 'test', 'pics'), path.join(dst, 'test', 'pics'), 'junction')
    let targets = [
        { path: path.join(proj, 'node_modules'), depth: 2, meta: false, allowAdded: true },
        { path: path.join(proj, 'test', 'pics') },
    ]
    let intact = () => {
        return fs.readFileSync(path.join(proj, 'node_modules', 'pkg', 'sentinel.txt'), 'utf8') === 'nm' &&
            fs.readFileSync(path.join(proj, 'test', 'pics', 'flow', 'base.png'), 'utf8') === 'pics'
    }
    return { base, proj, work, inst, dst, targets, intact }
}


//案例結束時拆掉殘留連結(夾具之目標亦在 test/_tmp, 不會波及外部)
function cleanupCase(c) {
    if (fs.existsSync(c.inst)) {
        for (let l of listDirLinks(c.inst)) {
            fs.rmSync(l.path, { force: true, recursive: false })
        }
    }
    fs.rmSync(c.base, { recursive: true, force: true })
}


describe('removeE2eInstance', function() {

    this.timeout(30000)

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('[S-R1] 拆連結後才刪除: 以會跟進連結之刪除注入, 目標內哨兵檔仍在、實例已不存在', function() {
        let c = mk()
        let seen = null
        let r = removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            targets: c.targets,
            log: () => {},
            rmDir: (d) => {
                seen = listDirLinks(d).length
                followingRm(d)
            },
        })
        assert.strict.equal(seen, 0) //刪除當下實例內已無連結
        assert.strict.deepEqual(r.links.slice().sort(), ['proj/node_modules', 'proj/test/pics'])
        assert.strict.equal(fs.existsSync(c.inst), false)
        assert.strict.equal(c.intact(), true)
        cleanupCase(c)
    })

    it('[S-R2] 預設刪除實測: 實例含 .env 副本一併刪除, 目標完好', function() {
        let c = mk()
        removeE2eInstance({ instRoot: c.inst, workDir: c.work, targets: c.targets, log: () => {} })
        assert.strict.equal(fs.existsSync(c.inst), false)
        assert.strict.equal(c.intact(), true)
        cleanupCase(c)
    })

    it('[S-R3] testPending 先搬回且不覆蓋: 撞名之證據加 -N, 既有檔內容不變', function() {
        let c = mk()
        let from = path.join(c.dst, 'testPending')
        let to = path.join(c.proj, 'testPending')
        fs.mkdirSync(path.join(from, 'sub'), { recursive: true })
        fs.mkdirSync(to, { recursive: true })
        let ev = 'flow-E2E-001__2026-11-04_07-00-00-000__capture.png'
        fs.writeFileSync(path.join(from, ev), 'new')
        fs.writeFileSync(path.join(from, 'x__collect.json'), 'm')
        fs.writeFileSync(path.join(from, 'sub', 'y.txt'), 'y')
        fs.writeFileSync(path.join(to, ev), 'old')
        let r = removeE2eInstance({ instRoot: c.inst, workDir: c.work, pendingMoves: [{ from, to }], targets: c.targets, log: () => {} })
        assert.strict.equal(fs.readFileSync(path.join(to, ev), 'utf8'), 'old')
        assert.strict.equal(fs.readFileSync(path.join(to, 'flow-E2E-001__2026-11-04_07-00-00-000-1__capture.png'), 'utf8'), 'new')
        assert.strict.equal(fs.readFileSync(path.join(to, 'x__collect.json'), 'utf8'), 'm')
        assert.strict.equal(fs.readFileSync(path.join(to, 'sub', 'y.txt'), 'utf8'), 'y')
        assert.strict.equal(r.moved.length, 3)
        assert.strict.equal(fs.existsSync(c.inst), false)
        cleanupCase(c)
    })

    it('[S-R3b] 非證據格式之檔撞名時序號加在副檔名前; 無 testPending 不報錯', function() {
        let c = mk()
        let from = path.join(c.dst, 'testPending')
        let to = path.join(c.proj, 'testPending')
        fs.mkdirSync(from, { recursive: true })
        fs.mkdirSync(to, { recursive: true })
        fs.writeFileSync(path.join(from, 'a.txt'), 'n')
        fs.writeFileSync(path.join(to, 'a.txt'), 'o')
        fs.writeFileSync(path.join(to, 'a-1.txt'), 'o1')
        removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            pendingMoves: [{ from, to }, { from: path.join(c.dst, 'none'), to }],
            targets: c.targets,
            log: () => {},
        })
        assert.strict.equal(fs.readFileSync(path.join(to, 'a-2.txt'), 'utf8'), 'n')
        cleanupCase(c)
    })

    it('[S-R4] 搬回失敗 → 大聲報錯、未刪除、連結未拆', function() {
        let c = mk()
        let from = path.join(c.dst, 'testPending')
        fs.mkdirSync(from, { recursive: true })
        fs.writeFileSync(path.join(from, 'a.txt'), 'n')
        //to 為既有之檔: mkdir 失敗
        let to = path.join(c.proj, 'blocked')
        fs.writeFileSync(to, 'file')
        let rmCalled = false
        assert.throws(() => removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            pendingMoves: [{ from, to }],
            targets: c.targets,
            log: () => {},
            rmDir: () => {
                rmCalled = true
            },
        }), (err) => err.step === 'pending' && /實例未刪除/.test(err.message))
        assert.strict.equal(rmCalled, false)
        assert.strict.equal(listDirLinks(c.inst).length, 2)
        assert.strict.equal(fs.existsSync(path.join(from, 'a.txt')), true)
        cleanupCase(c)
    })

    it('[S-R5] 目標不完好(expect 與現況不符)→ 大聲報錯、不刪除', function() {
        let c = mk()
        let expect = snapshotLinkTarget(path.join(c.proj, 'test', 'pics'))
        fs.writeFileSync(path.join(c.proj, 'test', 'pics', 'flow', 'new.png'), 'x')
        let rmCalled = false
        assert.throws(() => removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            targets: [c.targets[0], { path: path.join(c.proj, 'test', 'pics'), expect }],
            log: () => {},
            rmDir: () => {
                rmCalled = true
            },
        }), (err) => err.step === 'targets' && /連結目標不完好/.test(err.message) && /多出 1 項/.test(err.message))
        assert.strict.equal(rmCalled, false)
        assert.strict.equal(fs.existsSync(path.join(c.dst, '.env')), true)
        cleanupCase(c)
    })

    it('[S-R14] targets 之路徑不存在(路徑寫錯、指向已不存在處之連結)而未給 expect, 或 expect 取自不存在之路徑(不論現在是否存在); 或 expect 不是快照; 或陣列有空洞: 先於搬移、拆除與刪除即拒絕, 一項都不動; 訊息只列項次、不含路徑', function() {
        let c = mk()
        let from = path.join(c.dst, 'testPending')
        let to = path.join(c.proj, 'testPending')
        fs.mkdirSync(from, { recursive: true })
        fs.writeFileSync(path.join(from, 'ev.png'), 'ev')
        let gone = path.join(c.base, 'gone')
        let dangling = path.join(c.base, 'dangling')
        fs.mkdirSync(gone)
        fs.symlinkSync(gone, dangling, 'junction')
        fs.rmdirSync(gone)
        let lack = path.join(c.proj, 'node_modulez')
        let none = snapshotLinkTarget(lack)
        assert.strict.deepEqual([none.exists, none.entries], [false, {}])
        let M_LACK = (idx) => `連結目標不存在, 或 expect 取自不存在之路徑(targets 第 ${idx} 項); 允許不存在者於該項明給 optional: true`
        let M_BAD = (idx) => `expect 不是快照, 須為一般物件且 exists 為布林值、entries 為一般物件(targets 第 ${idx} 項)`
        //expect 給了而不是快照之形狀: 缺 exists 者原會照刪; 其餘者原於搬回證據、拆完連結後才拋錯
        let pics = c.targets[1]
        class Snap {
            exists = true
            entries = {}
        }
        let bads = [
            {}, { entries: {} }, { exists: true }, { exists: false }, { exists: 0, entries: {} }, { exists: 1, entries: {} }, { exists: 'true', entries: {} }, { exists: null, entries: {} },
            { exists: true, entries: null }, { exists: true, entries: [] }, { exists: true, entries: 'x' }, { exists: false, entries: new Map() },
            true, false, 0, 1, '', 'x', [], [none], new Map(), new Snap(), () => none,
        ]
        let rows = [
            [[{ path: lack }], M_LACK('0')],
            [[c.targets[0], { path: lack }, c.targets[1], { path: dangling }], M_LACK('1, 3')],
            [[{ path: lack, expect: null }], M_LACK('0')],
            [[{ path: lack, optional: 'true' }], M_LACK('0')], //optional 只認恰為 true
            [[{ path: lack, optional: 1 }], M_LACK('0')],
            [[{ path: lack, optional: false }], M_LACK('0')],
            //expect 取自不存在之路徑: 基準為空, 比對必過, 同未給 expect
            [[{ path: lack, expect: none }], M_LACK('0')],
            [[c.targets[0], { path: lack, expect: none, optional: 'true' }, { path: dangling, expect: snapshotLinkTarget(dangling) }], M_LACK('1, 2')],
            [[{ path: lack, expect: { exists: false, entries: {} } }], M_LACK('0')],
            //其路徑現已存在者: 比對只能報多出(allowAdded 時必過), 保護不到其內容
            [[{ ...pics, expect: none }], M_LACK('0')],
            [[{ ...pics, expect: none, allowAdded: true }], M_LACK('0')],
            [[c.targets[0], { ...pics, expect: JSON.parse(JSON.stringify(none)), allowAdded: true, optional: 'true' }], M_LACK('1')],
            //形狀不合
            ...bads.map((expect) => [[{ ...pics, expect }], M_BAD('0')]),
            [[{ path: lack, expect: { entries: {} } }], M_BAD('0')],
            [[{ path: lack, expect: { entries: {} }, optional: true, allowAdded: true }], M_BAD('0')], //optional 不放行形狀不合者
            [[{ path: lack }, { ...pics, expect: true }, pics, { path: lack, expect: {} }], M_BAD('1, 3')],
        ]
        //稀疏陣列之空洞(在前、在中、在後、整個皆是): 同明給 undefined 之項, 不得略過(略過即該項沒有保護而無提示)
        let sparse = (n, kv) => Object.assign(new Array(n), kv)
        for (let targets of [sparse(3, { 1: c.targets[0], 2: pics }), sparse(3, { 0: c.targets[0], 2: pics }), sparse(3, { 0: c.targets[0], 1: pics }), new Array(1)]) {
            assert.strict.equal(Object.keys(targets).length, targets.length - 1, '前提: 確有一個空洞')
            rows.push([targets, 'Cannot read'])
        }
        rows.push([[c.targets[0], undefined, pics], 'Cannot read'])
        for (let [targets, msg] of rows) {
            assert.throws(() => removeE2eInstance({
                instRoot: c.inst,
                workDir: c.work,
                pendingMoves: [{ from, to }],
                targets,
                log: () => {},
                rmDir: () => assert.fail('不得刪除'),
            }), (err) => {
                assert.strict.equal(err.step, 'targets')
                if (msg === 'Cannot read') { //空洞與 undefined: 括號內為執行環境之訊息, 只認其起首
                    assert.ok(err.message.startsWith('removeE2eInstance: [targets] 檢查連結目標失敗(Cannot read'), err.message)
                    return true
                }
                assert.strict.equal(err.message, `removeE2eInstance: [targets] ${msg}; 實例未刪除: ${c.inst}`)
                return true
            })
            assert.strict.deepEqual(listDirLinks(c.inst).map((l) => l.rel).sort(), ['proj/node_modules', 'proj/test/pics'], '連結未拆')
            assert.strict.equal(fs.readFileSync(path.join(from, 'ev.png'), 'utf8'), 'ev', '證據未搬')
            assert.strict.equal(fs.existsSync(to), false)
        }
        assert.strict.equal(c.intact(), true)
        fs.rmSync(dangling, { force: true })
        cleanupCase(c)
    })

    it('[S-R15] optional: true 者路徑不存在時照常移除(刪除過程中冒出者仍報不完好); 存在者同一般項目受保護; expect 取自存在之路徑者不受此檢查, 由比對把關', function() {
        let c = mk()
        let lack = path.join(c.proj, 'test', 'pics2')
        let r = removeE2eInstance({ instRoot: c.inst, workDir: c.work, targets: [...c.targets, { path: lack, optional: true }], log: () => {} })
        assert.strict.deepEqual(r.links.slice().sort(), ['proj/node_modules', 'proj/test/pics'])
        assert.strict.equal(fs.existsSync(c.inst), false)
        assert.strict.equal(c.intact(), true)
        cleanupCase(c)
        let c2 = mk()
        assert.throws(() => removeE2eInstance({
            instRoot: c2.inst,
            workDir: c2.work,
            targets: [{ ...c2.targets[1], optional: true }],
            log: () => {},
            rmDir: (d) => {
                fs.rmSync(d, { recursive: true, force: true })
                fs.rmSync(path.join(c2.proj, 'test', 'pics', 'flow'), { recursive: true, force: true })
            },
        }), (err) => err.step === 'targetsAfter' && /缺少 2 項/.test(err.message))
        cleanupCase(c2)
        let c3 = mk()
        let p3 = path.join(c3.proj, 'test', 'pics3')
        fs.mkdirSync(p3)
        fs.writeFileSync(path.join(p3, 'a.png'), 'a')
        let expect = snapshotLinkTarget(p3)
        fs.rmSync(p3, { recursive: true })
        assert.throws(() => removeE2eInstance({ instRoot: c3.inst, workDir: c3.work, targets: [{ path: p3, expect }], log: () => {}, rmDir: () => assert.fail('不得刪除') }), (err) => err.step === 'targets' && /連結目標不完好/.test(err.message) && /缺少 2 項/.test(err.message))
        cleanupCase(c3)
        //expect 取自不存在之路徑: 明給 optional: true 者允許; 路徑其後已存在者由比對判為多出
        let c4 = mk()
        let p4 = path.join(c4.proj, 'test', 'pics4')
        let none = snapshotLinkTarget(p4)
        assert.strict.equal(none.exists, false)
        fs.mkdirSync(p4)
        fs.writeFileSync(path.join(p4, 'a.png'), 'a')
        assert.throws(() => removeE2eInstance({ instRoot: c4.inst, workDir: c4.work, targets: [{ path: p4, expect: none, optional: true }], log: () => {}, rmDir: () => assert.fail('不得刪除') }), (err) => err.step === 'targets' && /連結目標不完好/.test(err.message) && /多出 1 項/.test(err.message))
        cleanupCase(c4)
        let c5 = mk()
        let p5 = path.join(c5.proj, 'test', 'pics5')
        removeE2eInstance({ instRoot: c5.inst, workDir: c5.work, targets: [...c5.targets, { path: p5, expect: snapshotLinkTarget(p5), optional: true }], log: () => {} })
        assert.strict.equal(fs.existsSync(c5.inst), false)
        assert.strict.equal(c5.intact(), true)
        cleanupCase(c5)
    })

    it('[S-R6] 刪除失敗或刪除後仍存在 → 大聲報錯', function() {
        let c = mk()
        assert.throws(() => removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            targets: c.targets,
            log: () => {},
            rmDir: () => {
                throw new Error('EBUSY')
            },
        }), (err) => err.step === 'rm' && /EBUSY/.test(err.message))
        cleanupCase(c)
        let c2 = mk()
        assert.throws(() => removeE2eInstance({
            instRoot: c2.inst,
            workDir: c2.work,
            targets: c2.targets,
            log: () => {},
            rmDir: () => {},
        }), (err) => err.step === 'rm' && /刪除後仍存在/.test(err.message))
        cleanupCase(c2)
    })

    it('[S-R7] 刪除過程傷及目標 → targetsAfter 報錯(目標完好不可只看沒有報錯)', function() {
        let c = mk()
        assert.throws(() => removeE2eInstance({
            instRoot: c.inst,
            workDir: c.work,
            targets: c.targets,
            log: () => {},
            rmDir: (d) => {
                fs.rmSync(d, { recursive: true, force: true })
                fs.rmSync(path.join(c.proj, 'node_modules', 'pkg'), { recursive: true, force: true })
            },
        }), (err) => err.step === 'targetsAfter' && /缺少/.test(err.message))
        cleanupCase(c)
    })

    it('[S-R8] 守門: 對象須為 workDir 直屬之 inst<N>, 否則不動任何東西', function() {
        let c = mk()
        for (let [instRoot, workDir] of [
            [c.proj, c.work], //專案根
            [c.work, c.work], //工作目錄本身
            [c.dst, c.work], //非直屬
            [path.join(c.work, 'instX'), c.work], //名稱不符
            [c.inst, path.join(c.proj, 'tmp')], //workDir 不符
        ]) {
            assert.throws(() => removeE2eInstance({ instRoot, workDir, targets: [], log: () => {}, rmDir: () => assert.fail('不得刪除') }), (err) => err.step === 'guard')
        }
        assert.throws(() => removeE2eInstance({}), { message: 'removeE2eInstance: invalid opt.instRoot: must be a non-empty string' })
        assert.throws(() => removeE2eInstance({ instRoot: 1, workDir: c.work }), { message: 'removeE2eInstance: invalid opt.instRoot: must be a non-empty string' })
        assert.throws(() => removeE2eInstance({ instRoot: c.work }), { message: 'removeE2eInstance: invalid opt.workDir: must be a non-empty string' })
        assert.strict.equal(c.intact(), true)
        assert.strict.equal(fs.existsSync(c.dst), true)
        cleanupCase(c)
    })

    it('[S-R9] 實例不存在: 無動作, 回傳空', function() {
        let c = mk()
        let r = removeE2eInstance({ instRoot: path.join(c.work, 'inst9'), workDir: c.work, log: () => {} })
        assert.strict.deepEqual(r.links, [])
        cleanupCase(c)
    })

    it('[S-R10] 建立後多出之連結也只拆連結(目標之內容不動)', function() {
        let c = mk()
        let outer = path.join(c.base, 'outer')
        fs.mkdirSync(outer)
        fs.writeFileSync(path.join(outer, 'keep.txt'), 'k')
        fs.symlinkSync(outer, path.join(c.dst, 'extra'), 'junction')
        let r = removeE2eInstance({ instRoot: c.inst, workDir: c.work, targets: c.targets, log: () => {} })
        assert.strict.ok(r.links.includes('proj/extra'))
        assert.strict.equal(fs.readFileSync(path.join(outer, 'keep.txt'), 'utf8'), 'k')
        assert.strict.equal(fs.existsSync(c.inst), false)
        cleanupCase(c)
    })

})


describe('listDirLinks', function() {

    let fd = path.join(fdRoot, 'links')

    before(function() {
        fs.mkdirSync(path.join(fd, 'tree', 'a', 'b'), { recursive: true })
        fs.mkdirSync(path.join(fd, 'target', 'inner'), { recursive: true })
        fs.mkdirSync(path.join(fd, 'target2'), { recursive: true })
        //目標內也有連結: 不跟進時不可列出
        fs.symlinkSync(path.join(fd, 'target2'), path.join(fd, 'target', 'nested'), 'junction')
        fs.symlinkSync(path.join(fd, 'target'), path.join(fd, 'tree', 'a', 'j1'), 'junction')
        fs.symlinkSync(path.join(fd, 'target'), path.join(fd, 'tree', 'skipme'), 'junction')
    })

    after(function() {
        for (let p of [path.join(fd, 'tree', 'a', 'j1'), path.join(fd, 'tree', 'skipme'), path.join(fd, 'target', 'nested')]) {
            fs.rmSync(p, { force: true })
        }
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it('[S-L1] 只列樹內之連結、不跟進到目標內部', function() {
        let r = listDirLinks(path.join(fd, 'tree'))
        assert.strict.deepEqual(r.map((v) => v.rel), ['a/j1', 'skipme'])
        assert.strict.ok(r.every((v) => path.isAbsolute(v.path)))
    })

    it('[S-L2] skip 可略過路徑', function() {
        let r = listDirLinks(path.join(fd, 'tree'), { skip: (rel) => rel === 'skipme' })
        assert.strict.deepEqual(r.map((v) => v.rel), ['a/j1'])
        let r2 = listDirLinks(path.join(fd, 'tree'), { skip: (rel) => rel === 'a' })
        assert.strict.deepEqual(r2.map((v) => v.rel), ['skipme'])
    })

    it('[S-L3] 根本身為連結時只回傳該連結', function() {
        let r = listDirLinks(path.join(fd, 'tree', 'skipme'))
        assert.strict.deepEqual(r.map((v) => v.rel), [''])
    })

    it('[S-L4] 枚舉失敗拋錯, 不視為沒有連結; 參數錯誤拋錯', function() {
        assert.throws(() => listDirLinks(path.join(fd, 'none')), /ENOENT/)
        assert.throws(() => listDirLinks(''), { message: 'listDirLinks: invalid root: must be a non-empty string' })
        assert.throws(() => listDirLinks(1), { message: 'listDirLinks: invalid root: must be a non-empty string' })
    })

})


//掛載點型目錄連結(junction 指向 \\?\Volume{GUID}\...): lstat 回報為資料夾, 目錄列舉之 Dirent 判為連結(sgud/rule/rulebook_shard.md S-L2);
//真連結之案限 Windows, 判定另以目錄列舉之替身於各平台驗
describe('掛載點型目錄連結之列舉與移除', function() {

    this.timeout(30000)

    let fd = path.join(fdRoot, 'mnt')
    let isWin = process.platform === 'win32'
    //指向處: 一個檔與一個指向 other 之一般 junction(走進指向處即會列到它、拆到它)
    let mkExt = (base, name = 'ext') => {
        let ext = path.join(base, name)
        let other = path.join(base, `${name}-other`)
        fs.mkdirSync(ext, { recursive: true })
        fs.mkdirSync(other, { recursive: true })
        fs.writeFileSync(path.join(ext, 'keep.txt'), `keep-${name}`)
        fs.writeFileSync(path.join(other, 'o.txt'), `other-${name}`)
        let inner = path.join(ext, 'inner')
        fs.symlinkSync(other, inner, 'junction')
        let intact = () => assert.strict.deepStrictEqual(
            [fs.readdirSync(ext).sort(), fs.readFileSync(path.join(ext, 'keep.txt'), 'utf8'), fs.lstatSync(inner).isSymbolicLink(), fs.readFileSync(path.join(inner, 'o.txt'), 'utf8')],
            [['inner', 'keep.txt'], `keep-${name}`, true, `other-${name}`],
            `指向處須不變: ${name}`)
        return { ext, inner, intact }
    }
    let clear = () => {
        removeMountLinks()
        if (fs.existsSync(fd)) {
            let walk = (d) => {
                for (let e of fs.readdirSync(d, { withFileTypes: true })) {
                    let p = path.join(d, e.name)
                    if (e.isSymbolicLink()) {
                        fs.rmdirSync(p)
                    }
                    else if (e.isDirectory()) {
                        walk(p)
                    }
                }
            }
            walk(fd)
            fs.rmSync(fd, { recursive: true, force: true })
        }
    }
    beforeEach(clear)
    after(function() {
        clear()
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('[S-L5] 樹內之掛載點型連結(指向他處、指向同層他項)列出且不往下走, target 為 null; 一般 junction 照舊', function() {
        if (!isWin) {
            this.skip()
        }
        let a = mkExt(fd)
        let tree = path.join(fd, 'tree')
        fs.mkdirSync(path.join(tree, 'a'), { recursive: true })
        fs.mkdirSync(path.join(tree, 'sib', 'real'), { recursive: true })
        makeMountLink(a.ext, path.join(tree, 'a', 'mnt'))
        makeMountLink(path.join(tree, 'sib', 'real'), path.join(tree, 'sib', 'mnt2'))
        fs.symlinkSync(a.ext, path.join(tree, 'j1'), 'junction')
        let r = listDirLinks(tree)
        assert.strict.deepStrictEqual(r.map((v) => [v.rel, v.target === null]), [['a/mnt', true], ['j1', false], ['sib/mnt2', true]])
        assert.strict.deepStrictEqual(listDirLinks(tree, { skip: (rel) => rel === 'a' }).map((v) => v.rel), ['j1', 'sib/mnt2'])
        a.intact()
    })

    it('[S-L6] 根本身為掛載點型連結(指向他處、指向同層他項且大小寫不同)只回傳該連結; 一般 junction 根照舊; 實體資料夾根照常列舉', function() {
        if (!isWin) {
            this.skip()
        }
        let a = mkExt(fd)
        fs.mkdirSync(path.join(fd, 'sib', 'real', 'x'), { recursive: true })
        fs.symlinkSync(a.ext, path.join(fd, 'sib', 'real', 'x', 'j'), 'junction')
        let m1 = makeMountLink(a.ext, path.join(fd, 'm1'))
        let m2 = makeMountLink(path.join(fd, 'sib', 'real'), path.join(fd, 'sib', 'mnt2'))
        fs.symlinkSync(a.ext, path.join(fd, 'j1'), 'junction')
        let rel = (p) => listDirLinks(p).map((v) => [v.rel, v.path])
        assert.strict.deepStrictEqual(rel(m1), [['', m1]])
        let upper = path.join(fd, 'sib', 'MNT2')
        assert.strict.deepStrictEqual(rel(upper), [['', upper]])
        assert.strict.deepStrictEqual(rel(m2), [['', m2]])
        assert.strict.deepStrictEqual(rel(path.join(fd, 'j1')), [['', path.join(fd, 'j1')]])
        assert.strict.deepStrictEqual(listDirLinks(path.join(fd, 'sib', 'real')).map((v) => v.rel), ['x/j'])
        a.intact()
    })

    it('[S-L7] 判定依目錄列舉之 Dirent(替身): 子項與根; 上層列舉不到該名稱或上層不可列舉時仍辨識掛載點型連結, 實體資料夾不誤判', function() {
        let a = mkExt(fd)
        let tree = path.join(fd, 'tree')
        let x = path.join(tree, 'x')
        fs.mkdirSync(x, { recursive: true })
        fs.symlinkSync(a.ext, path.join(x, 'j'), 'junction')
        assert.strict.deepStrictEqual(listDirLinks(tree).map((v) => v.rel), ['x/j'])
        assert.strict.deepStrictEqual(withFakeDirent({ links: [x] }, () => listDirLinks(tree)).map((v) => v.rel), ['x'])
        assert.strict.deepStrictEqual(withFakeDirent({ links: [tree] }, () => listDirLinks(tree)).map((v) => v.rel), [''])
        assert.strict.deepStrictEqual(withFakeDirent({ drop: [tree] }, () => listDirLinks(tree)).map((v) => v.rel), ['x/j'])
        assert.strict.deepStrictEqual(withFakeDirent({ deny: [fd] }, () => listDirLinks(tree)).map((v) => v.rel), ['x/j'])
        if (isWin) {
            //退路(fsIsFolder)只認得實際位置在他處者: 指向處置於另一上層
            let far = mkExt(path.join(fd, 'far'))
            let m = makeMountLink(far.ext, path.join(fd, 'm1'))
            assert.strict.deepStrictEqual(withFakeDirent({ drop: [m] }, () => listDirLinks(m)).map((v) => v.rel), [''])
            assert.strict.deepStrictEqual(withFakeDirent({ deny: [fd] }, () => listDirLinks(m)).map((v) => v.rel), [''])
            far.intact()
        }
        a.intact()
    })

    //實例夾具: <fd>/proj/tmp/e2e-shards/inst0/proj
    let mkInst = () => {
        let proj = path.join(fd, 'proj')
        let work = path.join(proj, 'tmp', 'e2e-shards')
        let inst = path.join(work, 'inst0')
        let dst = path.join(inst, 'proj')
        fs.mkdirSync(dst, { recursive: true })
        fs.writeFileSync(path.join(dst, 'own.txt'), 'own')
        return { proj, work, inst, dst }
    }

    it('[S-R11] 實例內之掛載點型連結被列出並只拆連結本身: 指向處(含其內之連結)不變, 實例移除', function() {
        if (!isWin) {
            this.skip()
        }
        let a = mkExt(fd)
        let c = mkInst()
        makeMountLink(a.ext, path.join(c.dst, 'mnt'))
        let r = removeE2eInstance({ instRoot: c.inst, workDir: c.work, log: () => {} })
        assert.strict.deepStrictEqual([r.links, fs.existsSync(c.inst)], [['proj/mnt'], false])
        a.intact()
    })

    it('[S-R12] testPending 內之掛載點型連結、testPending 本身為掛載點型連結: 指向處之檔不搬走; 判為連結而實為一般檔者照常搬回', function() {
        let a = mkExt(fd)
        let c = mkInst()
        let from = path.join(c.dst, 'testPending')
        let to = path.join(c.proj, 'testPending')
        fs.mkdirSync(from, { recursive: true })
        fs.writeFileSync(path.join(from, 'own.png'), 'own-evidence')
        if (isWin) {
            makeMountLink(a.ext, path.join(from, 'mnt'))
        }
        let r = withFakeDirent({ links: [path.join(from, 'own.png')] }, () => removeE2eInstance({ instRoot: c.inst, workDir: c.work, pendingMoves: [{ from, to }], log: () => {} }))
        assert.strict.deepStrictEqual([r.moved, fs.readdirSync(to)], [[path.join(to, 'own.png')], ['own.png']])
        a.intact()
        if (isWin) {
            let c2 = mkInst()
            let b = mkExt(fd, 'ext2')
            let from2 = path.join(c2.dst, 'testPending')
            makeMountLink(b.ext, from2)
            let r2 = removeE2eInstance({ instRoot: c2.inst, workDir: c2.work, pendingMoves: [{ from: from2, to }], log: () => {} })
            assert.strict.deepStrictEqual([r2.moved, r2.links, fs.readdirSync(to)], [[], ['proj/testPending'], ['own.png']])
            b.intact()
        }
    })

    it('[S-R13] 實例根本身為掛載點型連結: 與一般 junction 相同(拆該連結後回驗失敗即停), 指向處不變', function() {
        if (!isWin) {
            this.skip()
        }
        let got = []
        for (let kind of ['junction', 'mount']) {
            let a = mkExt(fd, `ext-${kind}`)
            let c = mkInst()
            fs.rmSync(c.inst, { recursive: true, force: true })
            if (kind === 'mount') {
                makeMountLink(a.ext, c.inst)
            }
            else {
                fs.symlinkSync(a.ext, c.inst, 'junction')
            }
            let step = ''
            try {
                removeE2eInstance({ instRoot: c.inst, workDir: c.work, log: () => {} })
            }
            catch (err) {
                step = err.step
            }
            got.push([kind, step, fs.existsSync(c.inst)])
            a.intact()
        }
        assert.strict.deepStrictEqual(got, [['junction', 'relist', false], ['mount', 'relist', false]])
    })

})


describe('snapshotLinkTarget／diffLinkTarget', function() {

    let fd = path.join(fdRoot, 'snap')

    before(function() {
        fs.mkdirSync(path.join(fd, 'a', 'b'), { recursive: true })
        fs.writeFileSync(path.join(fd, 'a', 'b', 'f.txt'), '1')
        fs.writeFileSync(path.join(fd, 'g.txt'), '2')
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('[S-T3] 掛載點型目錄連結記為連結、不往下走: 指向處之改動不影響快照; 一般 junction 照舊', function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let base = path.join(fdRoot, 'snapMnt')
        let ext = path.join(base, 'ext')
        let tgt = path.join(base, 'tgt')
        fs.mkdirSync(ext, { recursive: true })
        fs.mkdirSync(path.join(tgt, 'real'), { recursive: true })
        fs.writeFileSync(path.join(ext, 'keep.txt'), 'k')
        fs.writeFileSync(path.join(tgt, 'real', 'f.txt'), '1')
        try {
            makeMountLink(ext, path.join(tgt, 'mnt'))
            fs.symlinkSync(ext, path.join(tgt, 'jn'), 'junction')
            let before = snapshotLinkTarget(tgt, { meta: false })
            assert.strict.deepStrictEqual(before.entries, { 'jn': 'l', 'mnt': 'l', 'real': 'd', 'real/f.txt': 'f' })
            fs.writeFileSync(path.join(ext, 'added.txt'), 'a')
            assert.strict.deepStrictEqual(diffLinkTarget(before, snapshotLinkTarget(tgt, { meta: false })), { missing: [], changed: [], added: [] })
        }
        finally {
            removeMountLinks()
            fs.rmdirSync(path.join(tgt, 'jn'))
        }
    })

    it('[S-T4] 目錄列舉判為連結之資料夾記為連結(替身); 判為連結而實為一般檔之重剖析點仍記大小與修改時間', function() {
        let base = path.join(fdRoot, 'snapFake')
        fs.mkdirSync(path.join(base, 'd'), { recursive: true })
        fs.writeFileSync(path.join(base, 'd', 'inner.txt'), 'i')
        fs.writeFileSync(path.join(base, 'f.txt'), 'ff')
        let r = withFakeDirent({ links: [path.join(base, 'd'), path.join(base, 'f.txt')] }, () => snapshotLinkTarget(base))
        let st = fs.lstatSync(path.join(base, 'f.txt'))
        assert.strict.deepStrictEqual(r.entries, { 'd': 'l', 'f.txt': `${st.size}:${st.mtimeMs}` })
    })

    it('[S-T1] depth 與 meta; 不存在之目錄 exists 為 false', function() {
        assert.strict.deepEqual(Object.keys(snapshotLinkTarget(fd, { depth: 1 }).entries).sort(), ['a', 'g.txt'])
        assert.strict.deepEqual(Object.keys(snapshotLinkTarget(fd).entries).sort(), ['a', 'a/b', 'a/b/f.txt', 'g.txt'])
        assert.strict.equal(snapshotLinkTarget(fd, { meta: false }).entries['g.txt'], 'f')
        assert.strict.equal(snapshotLinkTarget(path.join(fd, 'none')).exists, false)
    })

    it('[S-T2] diff 分出缺少、變動、多出; 目錄整個消失列 "."', function() {
        let a = { exists: true, entries: { x: '1:1', y: '1:1', z: 'd' } }
        let b = { exists: true, entries: { x: '2:2', z: 'd', w: '1:1' } }
        assert.strict.deepEqual(diffLinkTarget(a, b), { missing: ['y'], changed: ['x'], added: ['w'] })
        assert.strict.deepEqual(diffLinkTarget(a, { exists: false, entries: {} }).missing, ['.', 'x', 'y', 'z'])
    })

})
