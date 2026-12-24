import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { isOwnLockFile, releaseOwnLockFile, removeOwnLockFile } from '../src/lockFileKit.mjs'


//鎖檔之核對與釋放(src/lockFileKit.mjs)集中為單一實作; 呼叫點之接線見 api-shardKillIdentity [S-W13]～[S-W15] 與 unit-reserveE2ePorts [PR17b]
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

})
