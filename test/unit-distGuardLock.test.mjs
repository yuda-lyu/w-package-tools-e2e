import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import createDistGuard from '../src/createDistGuard.mjs'
import waitChildExit from '../src/waitChildExit.mjs'
import { deadPid, waitUntil } from './tools/cdnLocalFixture.mjs'


//規則帳本 sgud/rule/rulebook_ready.md R-DG-5、R-DG-8(createDistGuard 之互斥鎖): start 一開始即取鎖(取不到即拒絕)、restore 完成後釋放、持有者已結束者可接手
//  他行程一律為本檔自己起之 node 子行程(test/tools/distGuardChild.mjs), 以訊號檔定步, 不依賴延時; 中介資料落 ./test/_tmp/distGuardLock(gitignore), 測完刪除


let fdTmp = path.resolve('./test/_tmp/distGuardLock')
let fpChild = fileURLToPath(new URL('./tools/distGuardChild.mjs', import.meta.url))


describe('unit-distGuardLock: createDistGuard 之互斥鎖', function() {

    let n = 0
    let proj = null
    let fdDist = null
    let fdLock = null
    let fdSig = null
    let children = []

    let startChild = (mode) => {
        let c = spawn(process.execPath, [fpChild, proj, fdSig, mode], { stdio: 'ignore', windowsHide: true })
        children.push(c)
        return c
    }
    let sig = (name) => path.join(fdSig, name)
    let reached = (name) => waitUntil(() => {
        assert.equal(fs.existsSync(sig('err')) ? fs.readFileSync(sig('err'), 'utf8') : '', '', '子行程不得拋錯')
        return fs.existsSync(sig(name))
    }, 60000, `子行程到達 ${name}`)
    let killOwn = async (c) => {
        c.kill('SIGKILL')
        assert.equal(await waitChildExit(c, 30000), true, '子行程須結束')
    }
    let listDist = () => fs.readdirSync(fdDist).sort().map((f) => [f, fs.readFileSync(path.join(fdDist, f), 'utf8')])
    let ORIG = [['a.txt', 'a-0'], ['b.txt', 'b-0']]
    let guardOf = (o = {}) => createDistGuard({ projRoot: proj, log: null, ...o })

    beforeEach(function() {
        proj = path.join(fdTmp, `p${++n}`)
        fdDist = path.join(proj, 'dist')
        fdLock = path.join(proj, 'test', '_tmp', 'dist-guard.lock')
        fdSig = path.join(proj, 'sig')
        fs.mkdirSync(fdDist, { recursive: true })
        fs.mkdirSync(fdSig, { recursive: true })
        fs.writeFileSync(path.join(fdDist, 'a.txt'), 'a-0')
        fs.writeFileSync(path.join(fdDist, 'b.txt'), 'b-0')
    })
    afterEach(async function() {
        for (let c of children.splice(0)) {
            c.kill('SIGKILL')
            await waitChildExit(c, 30000)
        }
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })


    it('[DGL01] start 至 restore 期間持有鎖(與備份目錄同層), restore 後鎖與備份皆消失; start 失敗(dist 非目錄、備份途中拋錯)者不留鎖', function() {
        let g = guardOf()
        g.start()
        assert.equal(JSON.parse(fs.readFileSync(path.join(fdLock, 'owner.json'), 'utf8')).pid, process.pid)
        assert.deepEqual(g.restore(), { restored: true, nFiles: 2 })
        assert.deepEqual(fs.readdirSync(path.join(proj, 'test', '_tmp')), [], '備份與鎖皆已刪除')
        assert.throws(() => guardOf({
            onStep: () => {
                throw new Error('中途')
            },
        }).start(), { message: '中途' })
        assert.equal(fs.existsSync(fdLock), false, '備份途中失敗者不留鎖')
        fs.rmSync(fdDist, { recursive: true })
        fs.writeFileSync(fdDist, 'x')
        assert.throws(() => guardOf().start(), /dist 不是目錄/)
        assert.equal(fs.existsSync(fdLock), false)
    })

    it('[DGL02] 他行程正在備份(manifest 尚未寫)時 start 即拒絕, 不動 dist 與其備份; 其 restore、useBuild 亦不動作; 他行程還原並釋放後照常取得', async function() {
        this.timeout(120000)
        startChild('backup')
        await reached('in')
        assert.equal(fs.existsSync(path.join(proj, 'test', '_tmp', 'dist-guard', 'manifest.json')), false, '前提: 只看 manifest 者此時無從得知他行程在使用')
        let snapFiles = fs.readdirSync(path.join(proj, 'test', '_tmp', 'dist-guard', 'files'))
        assert.ok(snapFiles.length > 0, '前提: 備份進行中')
        let pid = children[0].pid
        let g = guardOf()
        assert.throws(() => g.start(), (err) => {
            assert.ok(err.message.startsWith(`createDistGuard: 取不到互斥鎖(${fdLock}), 目前由行程 ${pid} 持有; `), err.message)
            return true
        })
        assert.deepEqual(g.restore(), { restored: false, nFiles: 0 })
        assert.throws(() => g.useBuild('build'), /useBuild 前須先 start/)
        assert.deepEqual(listDist(), ORIG)
        assert.deepEqual(fs.readdirSync(path.join(proj, 'test', '_tmp', 'dist-guard', 'files')), snapFiles, '不動他行程之備份')
        assert.equal(JSON.parse(fs.readFileSync(path.join(fdLock, 'owner.json'), 'utf8')).pid, pid, '不動他行程之鎖')
        fs.writeFileSync(sig('go'), '')
        await reached('done')
        assert.deepEqual(g.start(), { staleRestored: false, existed: true, nFiles: 2 }, '他行程釋放後可取得')
        assert.deepEqual(g.restore(), { restored: true, nFiles: 2 })
        assert.deepEqual(listDist(), ORIG)
    })

    it('[DGL03] 持有者以同步工作占住事件迴圈(心跳停住)而仍存活: 心跳時間再舊亦不接手; 持有者被強制結束後 start 接手鎖並自癒', async function() {
        this.timeout(120000)
        let c = startChild('started')
        await reached('in')
        let old = new Date(Date.now() - 3600000)
        fs.utimesSync(path.join(fdLock, 'owner.json'), old, old)
        fs.utimesSync(fdLock, old, old)
        assert.throws(() => guardOf().start(), /取不到互斥鎖/)
        assert.deepEqual(listDist(), [...ORIG, ['built.txt', 'built']], '持有者之 dist 不被還原')
        await killOwn(c)
        assert.ok(fs.existsSync(fdLock), '前提: 被強制結束者留下鎖')
        let g = guardOf()
        assert.deepEqual(g.start(), { staleRestored: true, existed: true, nFiles: 2 })
        assert.deepEqual(listDist(), ORIG)
        g.restore()
        assert.equal(fs.existsSync(fdLock), false)
    })

    it('[DGL04] 備份途中被強制結束(只有鎖與不完整備份): start 接手鎖並重做備份', async function() {
        this.timeout(120000)
        let c = startChild('backup')
        await reached('in')
        await killOwn(c)
        assert.ok(fs.existsSync(fdLock), '前提: 留下鎖')
        let g = guardOf()
        assert.deepEqual(g.start(), { staleRestored: false, existed: true, nFiles: 2 })
        fs.writeFileSync(path.join(fdDist, 'a.txt'), 'a-1')
        g.restore()
        assert.deepEqual(listDist(), ORIG)
        assert.equal(fs.existsSync(fdLock), false)
    })

    it('[DGL05] 持有者未還原即正常結束: 未經 start 之物件直接 restore 可還原, 且其鎖一併清除(其後 start 不受阻)', async function() {
        this.timeout(120000)
        let c = startChild('free')
        await reached('done')
        assert.equal(await waitChildExit(c, 30000), true)
        assert.ok(fs.existsSync(fdLock), '前提: 留下鎖')
        assert.deepEqual(guardOf().restore(), { restored: true, nFiles: 2 })
        assert.deepEqual(listDist(), ORIG)
        assert.equal(fs.existsSync(fdLock), false)
    })

    it('[DGL06] 人工還原: 鎖與 manifest 之 PID 皆為仍存活之他行程(PID 重用)時 start 拒絕; 另建物件直接 restore 後鎖亦清除, start 恢復', function() {
        guardOf().start()
        fs.writeFileSync(path.join(fdDist, 'a.txt'), 'a-1')
        //以父行程之 PID 代表 PID 重用後仍存活之無關行程(只供判定存活, 本套件不對其下殺)
        for (let fp of [path.join(fdLock, 'owner.json'), path.join(proj, 'test', '_tmp', 'dist-guard', 'manifest.json')]) {
            fs.writeFileSync(fp, JSON.stringify({ ...JSON.parse(fs.readFileSync(fp, 'utf8')), pid: process.ppid }))
        }
        let g = guardOf()
        assert.throws(() => g.start(), /取不到互斥鎖/)
        assert.deepEqual(guardOf().restore(), { restored: true, nFiles: 2 })
        assert.deepEqual(listDist(), ORIG)
        assert.equal(fs.existsSync(fdLock), false, '還原後其鎖一併清除')
        assert.equal(g.start().staleRestored, false)
        g.restore()
    })

    it('[DGL07] 鎖資料夾內沒有持有者資訊(建鎖途中被結束): 剛建立者拒絕, 逾 150 秒者接手; 內有非本工具之項目者一律拒絕且不刪', function() {
        this.timeout(30000)
        fs.mkdirSync(fdLock, { recursive: true })
        assert.throws(() => guardOf().start(), /取不到互斥鎖/, '剛建立: 可能他行程正要寫入持有者資訊')
        let old = new Date(Date.now() - 160000)
        fs.utimesSync(fdLock, old, old)
        let g = guardOf()
        assert.equal(g.start().staleRestored, false)
        g.restore()
        assert.equal(fs.existsSync(fdLock), false)
        //非本工具之資料夾, 以及已結束者之鎖內多出他檔
        fs.mkdirSync(fdLock, { recursive: true })
        fs.writeFileSync(path.join(fdLock, 'mine.txt'), 'keep')
        fs.utimesSync(fdLock, old, old)
        assert.throws(() => guardOf().start(), /取不到互斥鎖/)
        fs.writeFileSync(path.join(fdLock, 'owner.json'), JSON.stringify({ pid: deadPid(), token: 'x' }))
        assert.throws(() => guardOf().start(), /取不到互斥鎖/)
        assert.equal(fs.readFileSync(path.join(fdLock, 'mine.txt'), 'utf8'), 'keep')
        assert.deepEqual(listDist(), ORIG)
    })

    it('[DGL08] dist 為鎖資料夾本身或在其內者於建立時拒絕(鎖資料夾為建立與刪除之對象), 不動任何檔', function() {
        let M = 'createDistGuard: invalid opt.distDir: must be a directory that is neither the lock folder (opt.snapDir followed by .lock) nor inside it'
        for (let distDir of ['snap.lock', path.join('snap.lock', 'dist')]) {
            assert.throws(() => createDistGuard({ projRoot: proj, snapDir: 'snap', distDir, log: null }), { message: M })
        }
        assert.doesNotThrow(() => createDistGuard({ projRoot: proj, snapDir: 'snap', distDir: 'snap.lock2', log: null }))
        assert.deepEqual(fs.readdirSync(proj).sort(), ['dist', 'sig'])
    })

    it('[DGL09] restore 失敗(備份被竄改)時備份與鎖皆保留, 修復後再 restore 即完成並釋放', function() {
        let g = guardOf()
        g.start()
        let fp = path.join(proj, 'test', '_tmp', 'dist-guard', 'files', 'a.txt')
        fs.writeFileSync(fp, 'bad')
        assert.throws(() => g.restore(), /還原後與備份不符/)
        assert.ok(fs.existsSync(fdLock))
        fs.writeFileSync(fp, 'a-0')
        assert.deepEqual(g.restore(), { restored: true, nFiles: 2 })
        assert.equal(fs.existsSync(fdLock), false)
    })

})
