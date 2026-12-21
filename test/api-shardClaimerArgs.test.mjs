import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert'
import { createRequire } from 'module'
import listDirLinks from '../src/listDirLinks.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'


//runShardedE2e 建立埠預約者(claimer)時交下去之 root、regDir、log(變異驗證之存活者補案; 規格見 sgud/rule/rulebook_shard.md):
//  root: 預約檔記下之專案根為 opt.root(不是行程之 cwd); regDir: 預約檔寫入 opt.portRegDir(不是環境變數或家目錄預設);
//  log: 預約者之警告經 opt.log 輸出且前綴由 [e2e-port] 改為 [shard]
//真 spawn mocha(單案之小專案, 無服務); 暫存資料夾落 ./test/_tmp/shardClaimerArgs, 測完拆除連結後刪除


let require = createRequire(import.meta.url)
let realMocha = path.dirname(require.resolve('mocha/package.json'))
let fdRoot = path.resolve('test/_tmp/shardClaimerArgs')
let cnt = 0
let ONE = 'describe(\'a\', function() { it(\'x\', function() {}) })\n'


//小專案: 一個 e2e 檔, node_modules/mocha 為連結(測完先拆除)
function mkProj(body = ONE) {
    let root = path.join(fdRoot, `c${++cnt}`, 'proj')
    fs.mkdirSync(path.join(root, 'test'), { recursive: true })
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fix"}')
    fs.symlinkSync(realMocha, path.join(root, 'node_modules', 'mocha'), 'junction')
    fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), body)
    let fdCase = path.dirname(root)
    return { root, fdCase, outDir: path.join(fdCase, 'out') }
}

function run(fx, over = {}) {
    let logs = []
    let pm = runShardedE2e({ root: fx.root, ports: [], availMemGb: 64, instances: 1, outDir: fx.outDir, progressMs: 3600000, log: (s) => logs.push(String(s)), ...over })
    return { pm, logs }
}

function safeRemove(fd) {
    if (!fs.existsSync(fd)) {
        return
    }
    for (let l of listDirLinks(fd)) {
        fs.unlinkSync(l.path)
    }
    assert.strict.deepEqual(listDirLinks(fd), [])
    fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}

//取一個當下可用之埠(listen(0) 後關閉)
function freePort() {
    return new Promise((resolve, reject) => {
        let srv = net.createServer()
        srv.on('error', reject)
        srv.listen(0, '127.0.0.1', () => {
            let { port } = srv.address()
            srv.close(() => resolve(port))
        })
    })
}


describe('api-shardClaimerArgs', function() {

    this.timeout(120000)

    after(function() {
        safeRemove(fdRoot)
    })

    it('[CA01] 實跑期間預約檔寫在 opt.portRegDir, 且記下之專案根為 opt.root(不是 cwd; 不是預設登錄目錄)', async function() {
        let regDir = path.join(fdRoot, 'reg01')
        let seen = path.join(fdRoot, 'seen01.json')
        //子行程(mocha)之案內讀取預約目錄並落檔, 即「執行期間」之內容
        let body = `import fs from 'fs'\nimport path from 'path'\ndescribe('a', function() { it('x', function() { let d = ${JSON.stringify(regDir)}; let o = fs.existsSync(d) ? fs.readdirSync(d).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) : []; fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(o)) }) })\n`
        fs.mkdirSync(fdRoot, { recursive: true })
        let fx = mkProj(body)
        let port = await freePort()
        let { pm } = run(fx, { ports: [port], portRegDir: regDir })
        let r = await pm
        assert.strict.equal(r.exitCode, 0)
        assert.ok(fs.existsSync(seen), '案內應已寫出預約目錄之內容')
        let rows = JSON.parse(fs.readFileSync(seen, 'utf8'))
        assert.ok(rows.length >= 1, `預約目錄(opt.portRegDir)應有預約檔: ${JSON.stringify(rows)}`)
        for (let row of rows) {
            assert.strict.equal(row.root, fx.root)
            assert.notStrictEqual(row.root, path.resolve(process.cwd()))
        }
    })

    it('[CA02] 預約目錄無法建立: 預約者之警告經 opt.log 輸出, 前綴為 [shard](非 [e2e-port]), 且指向 opt.portRegDir', async function() {
        fs.mkdirSync(fdRoot, { recursive: true })
        let fx = mkProj()
        let fpFile = path.join(fx.fdCase, 'afile')
        fs.writeFileSync(fpFile, 'x')
        let regDir = path.join(fpFile, 'sub')
        let { pm, logs } = run(fx, { portRegDir: regDir })
        let r = await pm
        assert.strict.equal(r.exitCode, 0)
        let hit = logs.filter((l) => l.startsWith(`[shard] 警告: 無法建立預約目錄 ${path.resolve(regDir)}(`))
        assert.strict.equal(hit.length, 1, logs.join('\n'))
        assert.ok(!logs.some((l) => l.includes('[e2e-port]')), logs.join('\n'))
    })

})
