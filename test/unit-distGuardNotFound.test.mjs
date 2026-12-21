import fs from 'fs'
import path from 'path'
import assert from 'assert'
import createDistGuard from '../src/createDistGuard.mjs'


//createDistGuard 之「路徑不存在」固定訊息(補強 unit-distTools 之變異驗證存活項):
//  判定「是否為實體資料夾」之內部函數(wsemi fsGetEntryKind)對不存在之路徑拋 `createDistGuard: path not found`(code 為 'ENOENT'), 不當成「不是資料夾」而放行;
//  所有呼叫處皆先以 existsSync 確認存在, 故正常流程不會走到; 本案以暫換 fs.existsSync 模擬「判存在之後路徑被移走」(競態)走到該拋錯, 結束必還原
//  中介資料落 ./test/_tmp/distGuardNotFound(gitignore), 測完刪除


let fdTmp = path.resolve('./test/_tmp/distGuardNotFound')


describe('createDistGuard 路徑不存在之固定訊息', function() {

    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('[DN01] start: dist 於判存在後消失(existsSync 為真而實際不存在): 拋固定訊息 `createDistGuard: path not found` 且 code 為 ENOENT, 訊息不含路徑; 備份未被建立', function() {
        let guard = createDistGuard({ projRoot: fdTmp, log: () => {} })
        let fdDist = path.join(fdTmp, 'dist')
        assert.strict.deepStrictEqual(fs.existsSync(fdDist), false, '前提: dist 實際不存在')
        let orig = fs.existsSync
        fs.existsSync = (p) => (path.resolve(String(p)) === fdDist ? true : orig(p))
        let err = null
        try {
            guard.start()
        }
        catch (e) {
            err = e
        }
        finally {
            fs.existsSync = orig
        }
        assert.strict.ok(err instanceof Error, '須拋錯')
        assert.strict.deepStrictEqual(err.message, 'createDistGuard: path not found')
        assert.strict.deepStrictEqual(err.code, 'ENOENT')
        assert.strict.ok(!err.message.includes(fdTmp), '訊息不含路徑')
        assert.strict.deepStrictEqual(fs.existsSync(path.join(fdTmp, 'test', '_tmp', 'dist-guard', 'manifest.json')), false, '拋錯前未寫 manifest')
    })

    it('[DN02] useBuild: buildDir 於判存在後消失: 拋 `createDistGuard: path not found`(code ENOENT)而非 buildDir 之訊息', function() {
        let fdDist = path.join(fdTmp, 'dist')
        fs.mkdirSync(fdDist, { recursive: true })
        fs.writeFileSync(path.join(fdDist, 'a.txt'), 'a')
        let guard = createDistGuard({ projRoot: fdTmp, log: () => {} })
        guard.start()
        try {
            let fdBuild = path.join(fdTmp, 'build-gone')
            assert.strict.deepStrictEqual(fs.existsSync(fdBuild), false, '前提: build 實際不存在')
            let orig = fs.existsSync
            fs.existsSync = (p) => (path.resolve(String(p)) === fdBuild ? true : orig(p))
            let err = null
            try {
                guard.useBuild('build-gone')
            }
            catch (e) {
                err = e
            }
            finally {
                fs.existsSync = orig
            }
            assert.strict.ok(err instanceof Error, '須拋錯')
            assert.strict.deepStrictEqual([err.message, err.code], ['createDistGuard: path not found', 'ENOENT'])
        }
        finally {
            guard.restore()
        }
        assert.strict.deepStrictEqual(fs.readFileSync(path.join(fdDist, 'a.txt'), 'utf8'), 'a', 'restore 後 dist 還原')
    })

})
