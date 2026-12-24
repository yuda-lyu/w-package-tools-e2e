import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import killOwnTree from '../src/killOwnTree.mjs'
import waitChildExit from '../src/waitChildExit.mjs'


//多開各組之報告器(tools/shardE2eReporter.cjs)對結果檔之寫入: 真 spawn mocha(一次一個), 不經 runShardedE2e; 彙整之格式見 api-shardE2e [S-I7]
//spec 句(sgud/rule/rulebook_shard.md S-O4): 每一案失敗當下即把案名與錯誤訊息寫入該組之結果檔, 執行被終止時不遺失
//夾具落 ./test/_tmp/shardReporter, 測完刪除


let fdPkg = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
let fdRoot = path.resolve('./test/_tmp/shardReporter')
let fpReporter = path.join(fdPkg, 'tools', 'shardE2eReporter.cjs')
let children = []


//以本套件之 mocha 與報告器跑一個夾具檔; 回傳 { child, fpResult }
function start(name, body) {
    let fd = path.join(fdRoot, name)
    fs.mkdirSync(fd, { recursive: true })
    let fpTest = path.join(fd, 'fixture.mjs')
    let fpResult = path.join(fd, 'group0.result.json')
    fs.writeFileSync(fpTest, body)
    let child = spawn(process.execPath, [path.join(fdPkg, 'node_modules', 'mocha', 'bin', 'mocha.js'), '--no-parallel', fpTest, '--timeout', '100000', '--reporter', fpReporter], {
        cwd: fdPkg,
        env: { ...process.env, E2E_SHARD_RESULT: fpResult },
        stdio: 'ignore',
        windowsHide: true,
        detached: process.platform !== 'win32',
    })
    children.push(child)
    return { child, fd, fpResult }
}

function read(fp) {
    try {
        return JSON.parse(fs.readFileSync(fp, 'utf8'))
    }
    catch (err) {
        return null
    }
}

//等結果檔符合條件(子行程所寫; 逾時僅為防懸置)
async function untilResult(fp, fn) {
    let t0 = Date.now()
    while (Date.now() - t0 < 60000) {
        let j = read(fp)
        if (j && fn(j)) {
            return j
        }
        await new Promise((resolve) => setTimeout(resolve, 30))
    }
    throw new Error(`等待逾時: ${JSON.stringify(read(fp))}`)
}


describe('api-shardReporter', function() {

    this.timeout(120000)

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    after(async function() {
        for (let c of children) {
            killOwnTree(c)
            await waitChildExit(c, 10000)
        }
        fs.rmSync(fdRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    it('[SR1] 失敗當下即寫入案名、檔名與錯誤訊息(整個執行尚未結束); 其後被強制終止仍留存, 結果檔為完整 JSON, 不留暫存檔', async function() {
        let { child, fd, fpResult } = start('abort', `
describe('外層', function() {
    it('先通過之案', function() {})
    it('失敗之案', function() {
        throw new Error('第一個錯誤之訊息')
    })
    it('卡住之案', async function() {
        await new Promise((resolve) => setTimeout(resolve, 90000))
    })
})
`)
        //失敗之後沒有任何其他案結束(下一案卡住): 能讀到即為失敗當下所寫, 不是由其後之事件順帶寫出
        let j = await untilResult(fpResult, (v) => v.failing === 1)
        let want = [{ title: '外層 失敗之案', file: 'fixture.mjs', message: '第一個錯誤之訊息' }]
        assert.deepEqual([j.done, j.total, j.passing, j.failing, j.failures], [false, 3, 1, 1, want], '執行中即已寫入')
        killOwnTree(child)
        assert.equal(await waitChildExit(child, 20000), true)
        assert.deepEqual([read(fpResult).done, read(fpResult).failures], [false, want], '終止後仍留存')
        assert.deepEqual(fs.readdirSync(fd).sort(), ['fixture.mjs', 'group0.result.json'], '不留原子寫入之暫存檔')
    })

    it('[SR3] 結果檔每次皆整檔換掉(先寫暫存檔再改名), 不清空原檔後重寫: 恰於寫入中被終止者仍為前一次之完整內容', async function() {
        //以檔案身分判定: 就地覆寫者身分不變, 改名取代者每次皆為新檔(舊檔於改名之前仍在, 故相鄰兩次必不同)
        let { child, fpResult } = start('atomic', `
import fs from 'fs'
let idOf = () => String(fs.statSync(process.env.E2E_SHARD_RESULT, { bigint: true }).ino)
let prev = ''
describe('外層', function() {
    it('一', function() {
        prev = idOf()
    })
    it('二', function() {
        if (idOf() === prev) {
            throw new Error('就地覆寫')
        }
    })
})
`)
        let j = await untilResult(fpResult, (v) => v.done)
        assert.equal(await waitChildExit(child, 20000), true)
        assert.deepEqual([j.passing, j.failures], [2, []])
    })

    it('[SR2] 訊息過長者截斷並註明; 非 Error 之拋出、訊息讀取拋錯、鉤子失敗皆不使報告器中斷, 其後之案照常統計', async function() {
        let { child, fpResult } = start('odd', `
describe('外層', function() {
    it('過長', function() {
        throw new Error('長'.repeat(5000))
    })
    it('讀取訊息即拋錯', function() {
        throw Object.defineProperty(new Error('x'), 'message', { get() { throw new Error('boom') } })
    })
    it('拋出字串', function() {
        throw 'plain'
    })
    it('通過', function() {})
    describe('內層', function() {
        before(function() {
            throw new Error('鉤子之錯誤')
        })
        it('跑不到', function() {})
    })
})
`)
        let j = await untilResult(fpResult, (v) => v.done)
        assert.equal(await waitChildExit(child, 20000), true)
        assert.equal(j.passing, 1)
        assert.equal(j.failures.length, 4)
        assert.equal(j.failures[0].message, `${'長'.repeat(4000)}…(以下略)`)
        assert.equal(typeof j.failures[1].message, 'string')
        assert.match(j.failures[2].message, /plain/)
        assert.deepEqual([j.failures[3].message, /"before all" hook/.test(j.failures[3].title)], ['鉤子之錯誤', true])
    })

})
