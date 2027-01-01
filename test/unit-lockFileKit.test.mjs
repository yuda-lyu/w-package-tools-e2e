import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { isOwnLockFile, releaseOwnLockFile, removeExpiredLockFile, removeOwnLockFile } from '../src/lockFileKit.mjs'


//鎖檔之核對與釋放(src/lockFileKit.mjs)集中為單一實作; 呼叫點之接線見 api-shardKillIdentity [S-W13]～[S-W15]、[S-W18] 與 unit-reserveE2ePorts [PR17b]、[PR17c]
//spec 句(sgud/rule/rulebook_shard.md S-K2): 內容仍為自己所寫者才刪; 已由他人接手、讀不到、刪不掉、已不存在者不刪亦不拋錯
//暫存檔落 ./test/_tmp/lockFileKit, 測完刪除


let fdRoot = path.resolve('test/_tmp/lockFileKit')
let MINE = JSON.stringify({ pid: 900000001, startMs: 1000, root: 'C:\\專案', known: [] })


describe('unit-lockFileKit', function() {
    let fp = path.join(fdRoot, 'a.lock')

    beforeEach(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('[LF01] 內容與自己所寫者完全相同: 判為自己之鎖, 釋放即刪除並回 true; 再次釋放回 false 不拋錯', function() {
        fs.writeFileSync(fp, MINE)
        assert.strictEqual(isOwnLockFile(fp, MINE), true)
        assert.strictEqual(fs.existsSync(fp), true, '核對不刪檔')
        assert.strictEqual(removeOwnLockFile(fp, MINE), true)
        assert.strictEqual(fs.existsSync(fp), false)
        assert.strictEqual(removeOwnLockFile(fp, MINE), false)
    })

    let kpOther = {
        '他人之內容': JSON.stringify({ pid: 900000002, startMs: 1000, root: 'C:\\專案', known: [] }),
        '自己之內容後多一字元': `${MINE} `,
        '自己之內容之前段(寫到一半)': MINE.slice(0, 10),
        '空檔': '',
    }
    for (let [name, text] of Object.entries(kpOther)) {
        it(`[LF02] 內容不同(${name}): 不判為自己之鎖, 釋放不刪亦不改`, function() {
            fs.writeFileSync(fp, text)
            assert.strictEqual(isOwnLockFile(fp, MINE), false)
            assert.strictEqual(removeOwnLockFile(fp, MINE), false)
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), text)
        })
    }

    it('[LF03] 不存在、上層不存在、該名稱為資料夾: 皆不判為自己之鎖, 釋放不拋錯; 資料夾仍在', function() {
        for (let p of [fp, path.join(fdRoot, 'none', 'a.lock')]) {
            assert.strictEqual(isOwnLockFile(p, MINE), false)
            assert.strictEqual(removeOwnLockFile(p, MINE), false)
        }
        fs.mkdirSync(fp)
        assert.strictEqual(isOwnLockFile(fp, MINE), false)
        assert.strictEqual(removeOwnLockFile(fp, MINE), false)
        assert.strictEqual(fs.statSync(fp).isDirectory(), true)
    })

    it('[LF04] 讀不到(Windows 被獨占開啟): 不判為自己之鎖, 釋放不拋錯, 檔案仍在; 放開後照常可釋放', function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        fs.writeFileSync(fp, MINE)
        let fd = fs.openSync(fp, fs.constants.O_RDONLY | 0x10000000) //UV_FS_O_EXLOCK
        try {
            assert.throws(() => fs.readFileSync(fp), { code: 'EBUSY' }, '前提: 讀不到')
            assert.strictEqual(isOwnLockFile(fp, MINE), false)
            assert.strictEqual(removeOwnLockFile(fp, MINE), false)
        }
        finally {
            fs.closeSync(fd)
        }
        assert.strictEqual(removeOwnLockFile(fp, MINE), true)
        assert.strictEqual(fs.existsSync(fp), false)
    })

    it('[LF05] 讀得到而刪不掉(被他程式開啟而不允許刪除): 回 false 不拋錯, 檔案仍在', function() {
        fs.writeFileSync(fp, MINE)
        let rmSync = fs.rmSync
        let n = 0
        fs.rmSync = () => {
            n++
            throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
        }
        try {
            assert.strictEqual(removeOwnLockFile(fp, MINE), false)
        }
        finally {
            fs.rmSync = rmSync
        }
        assert.strictEqual(n, 1, '前提: 確有嘗試刪除')
        assert.strictEqual(fs.readFileSync(fp, 'utf8'), MINE)
    })

    it('[LF06] releaseOwnLockFile 分辨「非自己之鎖」與「自己之鎖而刪除失敗」, 後者帶錯誤碼(無錯誤碼者為 UNKNOWN); 皆不拋錯', function() {
        assert.deepStrictEqual(releaseOwnLockFile(fp, MINE), { isOwn: false, removed: false, code: '' }, '不存在')
        fs.writeFileSync(fp, 'other')
        assert.deepStrictEqual(releaseOwnLockFile(fp, MINE), { isOwn: false, removed: false, code: '' }, '他人之內容')
        fs.writeFileSync(fp, MINE)
        let rmSync = fs.rmSync
        for (let [err, code] of [[Object.assign(new Error('x'), { code: 'EBUSY' }), 'EBUSY'], [new Error('x'), 'UNKNOWN'], [null, 'UNKNOWN']]) {
            fs.rmSync = () => {
                throw err
            }
            try {
                assert.deepStrictEqual(releaseOwnLockFile(fp, MINE), { isOwn: true, removed: false, code })
            }
            finally {
                fs.rmSync = rmSync
            }
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), MINE)
        }
        assert.deepStrictEqual(releaseOwnLockFile(fp, MINE), { isOwn: true, removed: true, code: '' })
        assert.strictEqual(fs.existsSync(fp), false)
    })

    //逾時守衛之清除(spec 句同檔 S-K2): 逾時者才清除; 判定後已換成他行程之新守衛者放回原處; 皆不留暫存檔
    let AGE = 60000
    let setAge = (p, ms) => {
        let t = new Date(Date.now() - ms)
        fs.utimesSync(p, t, t)
    }
    //name 之呼叫(第 n 次且首參為 p 者)完成後執行 act
    let after1 = (name, p, n, act, fn) => {
        let orig = fs[name]
        let k = 0
        fs[name] = (...args) => {
            let r = orig(...args)
            if (path.resolve(String(args[0])) === path.resolve(p) && ++k === n) {
                act()
            }
            return r
        }
        try {
            return fn()
        }
        finally {
            fs[name] = orig
            assert.ok(k >= n, '前提: 確有走到該次呼叫')
        }
    }

    it('[LF07] removeExpiredLockFile: 逾時者清除並回 true; 未逾時(含未到一秒之差)與已不存在者回 false 不動; 不留暫存檔', function() {
        assert.strictEqual(removeExpiredLockFile(fp, AGE), false, '不存在')
        for (let [ms, isGone] of [[0, false], [AGE - 5000, false], [AGE + 1000, true], [AGE * 1000, true]]) {
            fs.writeFileSync(fp, MINE)
            setAge(fp, ms)
            assert.strictEqual(removeExpiredLockFile(fp, AGE), isGone, `${ms} 毫秒前`)
            assert.deepStrictEqual(fs.readdirSync(fdRoot), isGone ? [] : ['a.lock'])
        }
    })

    it('[LF08] 判定逾時之後, 舊守衛已由他行程清掉並重建: 新守衛原樣放回, 回 false; 他行程只清掉而未重建者回 false', function() {
        for (let isNew of [true, false]) {
            fs.writeFileSync(fp, 'old')
            setAge(fp, AGE * 2)
            let r = after1('statSync', fp, 1, () => {
                fs.unlinkSync(fp)
                if (isNew) {
                    fs.writeFileSync(fp, 'other')
                }
            }, () => removeExpiredLockFile(fp, AGE))
            assert.strictEqual(r, false)
            assert.deepStrictEqual(fs.readdirSync(fdRoot), isNew ? ['a.lock'] : [])
            if (isNew) {
                assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'other')
                fs.unlinkSync(fp)
            }
        }
    })

    it('[LF09] 放回之前原名已由第三個行程建立: 不覆蓋, 回 false 而不拋錯, 不留暫存檔', function() {
        fs.writeFileSync(fp, 'old')
        setAge(fp, AGE * 2)
        let r = after1('statSync', fp, 1, () => fs.writeFileSync(fp, 'second'), () => after1('renameSync', fp, 1, () => fs.writeFileSync(fp, 'third'), () => removeExpiredLockFile(fp, AGE)))
        assert.strictEqual(r, false)
        assert.deepStrictEqual(fs.readdirSync(fdRoot), ['a.lock'])
        assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'third')
    })

    it('[LF10] 移不走(無權限、被占用)者拋出系統錯誤且原檔不動; 該名稱為資料夾者拋錯且不移動', function() {
        fs.writeFileSync(fp, 'old')
        setAge(fp, AGE * 2)
        let renameSync = fs.renameSync
        fs.renameSync = () => {
            throw Object.assign(new Error('x'), { code: 'EPERM' })
        }
        try {
            assert.throws(() => removeExpiredLockFile(fp, AGE), { code: 'EPERM' })
        }
        finally {
            fs.renameSync = renameSync
        }
        assert.deepStrictEqual([fs.readdirSync(fdRoot), fs.readFileSync(fp, 'utf8')], [['a.lock'], 'old'])
        fs.unlinkSync(fp)
        fs.mkdirSync(fp)
        fs.writeFileSync(path.join(fp, 'keep.txt'), 'x')
        setAge(fp, AGE * 2)
        assert.throws(() => removeExpiredLockFile(fp, AGE), { code: 'ERR_FS_EISDIR' })
        assert.deepStrictEqual([fs.readdirSync(fdRoot), fs.readdirSync(fp)], [['a.lock'], ['keep.txt']])
    })

    it('[LF11] 逾時以「超過」判定: 恰滿者不清除, 多 1 毫秒者清除', function() {
        let now = Date.now
        fs.writeFileSync(fp, MINE)
        let t = fs.statSync(fp).mtimeMs
        try {
            Date.now = () => t + AGE
            assert.strictEqual(removeExpiredLockFile(fp, AGE), false)
            Date.now = () => t + AGE + 1
            assert.strictEqual(removeExpiredLockFile(fp, AGE), true)
        }
        finally {
            Date.now = now
        }
        assert.deepStrictEqual(fs.readdirSync(fdRoot), [])
    })

    it('[LF12] 移走之暫存名在同一資料夾, 以原檔名起首、.stale 結尾; 移走後即被他程式清掉者回 false 而不拋錯', function() {
        fs.writeFileSync(fp, 'old')
        setAge(fp, AGE * 2)
        let gone = []
        let renameSync = fs.renameSync
        fs.renameSync = (from, to) => {
            renameSync(from, to)
            gone.push(to)
            fs.unlinkSync(to)
        }
        try {
            assert.strictEqual(removeExpiredLockFile(fp, AGE), false)
        }
        finally {
            fs.renameSync = renameSync
        }
        assert.strictEqual(gone.length, 1, '前提: 確有移走')
        assert.strictEqual(path.dirname(gone[0]), fdRoot)
        assert.match(path.basename(gone[0]), /^a\.lock\..+\.stale$/)
        assert.deepStrictEqual(fs.readdirSync(fdRoot), [])
    })

    it('[LF13] 既非檔案亦非資料夾者(具名管道等): 不移動, 依原名清除並回 true; 清除前已消失者亦同, 不拋錯', function() {
        let statSync = fs.statSync
        let renameSync = fs.renameSync
        fs.statSync = (p, o) => (path.resolve(String(p)) === fp ? { mtimeMs: 0, isFile: () => false } : statSync(p, o))
        fs.renameSync = () => {
            throw new Error('不得移動')
        }
        try {
            fs.writeFileSync(fp, 'pipe')
            assert.strictEqual(removeExpiredLockFile(fp, AGE), true)
            assert.deepStrictEqual(fs.readdirSync(fdRoot), [])
            assert.strictEqual(removeExpiredLockFile(fp, AGE), true, '清除前已消失')
        }
        finally {
            fs.statSync = statSync
            fs.renameSync = renameSync
        }
    })

})
