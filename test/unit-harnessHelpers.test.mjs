import fs from 'fs'
import path from 'path'
import http from 'http'
import assert from 'assert'
import { EventEmitter } from 'events'
import { spawn } from 'child_process'
import { mock } from 'node:test'
import getE2eMode from '../src/getE2eMode.mjs'
import createTempSettings from '../src/createTempSettings.mjs'
import registerCleanupHooks from '../src/registerCleanupHooks.mjs'
import probeHttp from '../src/probeHttp.mjs'
import runIsolatedE2e from '../src/runIsolatedE2e.mjs'
import pollUntil from '../src/pollUntil.mjs'
import sleepSync from '../src/sleepSync.mjs'
import { isGone } from './tools/procAlive.mjs'


//中介資料落 ./test/_tmp/harnessHelpers (cwd 相對; gitignore), 測完刪除
let fdTmp = path.resolve('./test/_tmp/harnessHelpers')


describe('getE2eMode', function() {

    it('--baseline或E2E_REGEN=1為regen; E2E_STRICT_CAPTURE=1為strict', function() {
        assert.strict.deepStrictEqual(getE2eMode({ argv: ['node', 'x.mjs'], env: {} }), { regen: false, diag: false, strictCapture: false })
        assert.strict.deepStrictEqual(getE2eMode({ argv: ['node', 'x.mjs', '--baseline'], env: {} }).regen, true)
        assert.strict.deepStrictEqual(getE2eMode({ argv: ['node', 'x.mjs'], env: { E2E_REGEN: '1' } }).regen, true)
        assert.strict.deepStrictEqual(getE2eMode({ argv: ['node', 'x.mjs'], env: { E2E_REGEN: '0' } }).regen, false)
        assert.strict.deepStrictEqual(getE2eMode({ argv: [], env: { E2E_STRICT_CAPTURE: '1' } }).strictCapture, true)
    })

    it('診斷閘門: regen且E2E_BARE或E2E_DIAG時拋錯; 非regen時只標diag', function() {
        assert.throws(() => getE2eMode({ argv: ['--baseline'], env: { E2E_BARE: '1' } }), /診斷 env/)
        assert.throws(() => getE2eMode({ argv: [], env: { E2E_REGEN: '1', E2E_DIAG: 'x' } }), /診斷 env/)
        assert.strict.deepStrictEqual(getE2eMode({ argv: [], env: { E2E_DIAG: 'x' } }), { regen: false, diag: true, strictCapture: false })
        assert.strict.deepStrictEqual(getE2eMode({ argv: ['--baseline'], env: { E2E_BARE: '1' }, guard: false }).diag, true)
    })

})


describe('createTempSettings', function() {

    let fpBase = null
    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        fpBase = path.join(fdTmp, 'settings.json')
        //JSON5格式: 無引號鍵、單引號、註解、尾逗號
        fs.writeFileSync(fpBase, ['{', '  //註解', '  serverPort: 11007,', '  language: \'eng\',', '  logFd: \'./logs\',', '}', ''].join('\n'))
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    it('以JSON5基底淺合併overrides寫出純JSON, 檔名含pid與序號, cleanup逐檔刪除並刪空目錄', function() {
        let tmpDir = path.join(fdTmp, '_tmp')
        let ts = createTempSettings({ basePath: fpBase, tmpDir })
        let p1 = ts.genTempSettings({ language: 'cht' })
        let p2 = ts.genTempSettings({ extra: { a: 1 } })
        //序號由同一行程內之全部產生器共用, 故只驗格式與遞增
        let [n1, n2] = [p1, p2].map((p) => {
            let m = /^settings-e2e-(\d+)-(\d+)\.json$/.exec(path.basename(p))
            assert.strict.equal(m && m[1], String(process.pid), path.basename(p))
            return Number(m[2])
        })
        assert.strict.equal(n2, n1 + 1)
        assert.strict.deepStrictEqual(JSON.parse(fs.readFileSync(p1, 'utf8')), { serverPort: 11007, language: 'cht', logFd: './logs' })
        assert.strict.deepStrictEqual(JSON.parse(fs.readFileSync(p2, 'utf8')).extra, { a: 1 })
        assert.strict.deepStrictEqual(ts.files(), [p1, p2])
        ts.cleanupTempSettings()
        assert.strict.deepStrictEqual(fs.existsSync(p1) || fs.existsSync(p2), false)
        assert.strict.deepStrictEqual(fs.existsSync(tmpDir), false)
        assert.strict.deepStrictEqual(ts.files(), [])
    })

    it('目錄內另有他檔時cleanup只刪自己建立者、保留目錄', function() {
        let tmpDir = path.join(fdTmp, '_tmp2')
        fs.mkdirSync(tmpDir, { recursive: true })
        let other = path.join(tmpDir, 'other.json')
        fs.writeFileSync(other, '{}')
        let ts = createTempSettings({ basePath: fpBase, tmpDir })
        let p = ts.genTempSettings({})
        ts.cleanupTempSettings()
        assert.strict.deepStrictEqual(fs.existsSync(p), false)
        assert.strict.deepStrictEqual(fs.existsSync(other), true)
    })

    it('forbiddenKeys不可覆寫', function() {
        let ts = createTempSettings({ basePath: fpBase, tmpDir: path.join(fdTmp, '_tmp3'), forbiddenKeys: ['serverPort', 'logFd'] })
        //V19: 固定詞彙, 不寫出被覆寫之鍵名與值
        assert.throws(() => ts.genTempSettings({ serverPort: 1 }), { message: 'genTempSettings: invalid overrides: must be an object without the forbidden keys' })
        assert.throws(() => ts.genTempSettings({ logFd: 'x' }), { message: 'genTempSettings: invalid overrides: must be an object without the forbidden keys' })
        let p = ts.genTempSettings({ language: 'cht' })
        assert.strict.ok(fs.existsSync(p))
        ts.cleanupTempSettings()
    })

    it('basePath/tmpDir必填', function() {
        assert.throws(() => createTempSettings({ tmpDir: 'x' }), { message: 'createTempSettings: invalid opt.basePath: must be a non-empty string' })
        assert.throws(() => createTempSettings({ basePath: 'x' }), { message: 'createTempSettings: invalid opt.tmpDir: must be a non-empty string' })
    })

})


describe('registerCleanupHooks', function() {

    let fakeProc = () => {
        let p = new EventEmitter()
        p.exits = []
        p.exit = (code) => {
            p.exits.push(code)
        }
        return p
    }

    it('有mocha after時註冊root after(設逾時, 呼叫cleanup), 並註冊exit/SIGINT/SIGTERM', async function() {
        let calls = 0
        let cleanup = () => {
            calls++
        }
        let hooks = []
        let proc = fakeProc()
        let r = registerCleanupHooks(cleanup, { afterTimeoutMs: 12345, proc, globals: { after: (fn) => hooks.push(fn) } })
        assert.strict.deepStrictEqual(r, { mochaAfter: true })
        assert.strict.deepStrictEqual(hooks.length, 1)
        let ctx = {
            t: 0,
            timeout(ms) {
                this.t = ms
            },
        }
        await hooks[0].call(ctx)
        assert.strict.deepStrictEqual(ctx.t, 12345)
        assert.strict.deepStrictEqual(calls, 1)
        proc.emit('exit')
        assert.strict.deepStrictEqual(calls, 2)
        proc.emit('SIGINT')
        proc.emit('SIGTERM')
        assert.strict.deepStrictEqual(calls, 4)
        assert.strict.deepStrictEqual(proc.exits, [130, 143])
    })

    it('無mocha after(直跑)時只註冊process處理器', function() {
        let proc = fakeProc()
        let r = registerCleanupHooks(() => {}, { proc, globals: {} })
        assert.strict.deepStrictEqual(r, { mochaAfter: false })
        assert.strict.deepStrictEqual(proc.listenerCount('exit'), 1)
        assert.strict.deepStrictEqual(proc.listenerCount('SIGINT'), 1)
    })

    it('teardown給定時root after改呼叫teardown(可非同步); 可自訂訊號', async function() {
        let seq = []
        let hooks = []
        let proc = fakeProc()
        registerCleanupHooks(() => seq.push('cleanup'), {
            teardown: async () => {
                seq.push('teardown')
            },
            signals: { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 },
            proc,
            globals: { after: (fn) => hooks.push(fn) },
        })
        await hooks[0].call({ timeout() {} })
        assert.strict.deepStrictEqual(seq, ['teardown'])
        proc.emit('SIGHUP')
        assert.strict.deepStrictEqual(proc.exits, [129])
    })

})


describe('probeHttp', function() {

    let srv = null
    let port = 0
    before(async function() {
        srv = http.createServer((q, s) => {
            if (q.url === '/500') {
                s.statusCode = 500
                s.end('err')
                return
            }
            s.end('{"project":"w-web-sso"}')
        })
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        port = srv.address().port
    })
    after(async function() {
        await new Promise((resolve) => srv.close(resolve))
    })

    it('任何HTTP回應皆為true(含500); 無人監聽為false', async function() {
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${port}/`), true)
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${port}/500`), true)
        let free = http.createServer()
        await new Promise((resolve) => free.listen(0, '127.0.0.1', resolve))
        let freePort = free.address().port
        await new Promise((resolve) => free.close(resolve))
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${freePort}/`), false)
    })

    it('accept可限制狀態碼; identify可驗內文', async function() {
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${port}/500`, { accept: (s) => s < 500 }), false)
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${port}/`, { identify: (t) => t.includes('w-web-sso') }), true)
        assert.strict.deepStrictEqual(await probeHttp(`http://127.0.0.1:${port}/`, { identify: (t) => t.includes('w-web-perm') }), false)
    })

    it('逾時為false', async function() {
        let fetchFn = (url, o) => new Promise((resolve, reject) => {
            o.signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
        assert.strict.deepStrictEqual(await probeHttp('http://x/', { timeoutMs: 50, fetchFn }), false)
    })

    //spec 句(JSDoc): accept、identify 之回傳值先等待, 只認布林值; 其他值拋固定訊息(不含收到之值); 自身拋錯、連線失敗、逾時為 false
    let fetchOk = async () => ({ status: 200, text: async () => 'body' })
    let probe = (o) => probeHttp('http://x/', { fetchFn: fetchOk, timeoutMs: 60000, ...o })

    it('[PH-B1] accept、identify 可為 async: 等待其結果, 判為 false 者即 false(未等待者恆判為通過而沿用到他專案之服務)', async function() {
        for (let key of ['accept', 'identify']) {
            for (let v of [true, false]) {
                assert.strict.deepStrictEqual(await probe({ [key]: async () => v }), v, `${key} async ${v}`)
                assert.strict.deepStrictEqual(await probe({ [key]: () => new Promise((resolve) => setTimeout(() => resolve(v), 5)) }), v, `${key} 稍後才 ${v}`)
                assert.strict.deepStrictEqual(await probe({ [key]: () => v }), v, `${key} 同步 ${v}`)
            }
        }
        let seen = []
        assert.strict.deepStrictEqual(await probe({
            accept: async (s) => {
                seen.push(s)
                return false
            },
            identify: () => {
                seen.push('identify')
                return true
            },
        }), false)
        assert.strict.deepStrictEqual(seen, [200], 'accept 不通過者不讀內文')
    })

    it('[PH-B2] accept、identify 回傳布林以外者(漏寫 return、null、物件、字串、數字; 直接或經 Promise)以固定訊息拋錯, 不當成連線失敗而回 false, 訊息不含收到之值', async function() {
        for (let key of ['accept', 'identify']) {
            let message = `probeHttp: invalid return value of opt.${key}: must be true or false (or a promise of it)`
            for (let v of [undefined, null, 0, 1, '', 'SECRET-VALUE', { ok: true }, [], Object(true)]) {
                await assert.rejects(probe({ [key]: () => v }), { name: 'Error', message })
                await assert.rejects(probe({ [key]: async () => v }), { name: 'Error', message })
            }
        }
    })

    it('[PH-B3] 對照: 連線失敗、accept 或 identify 自身拋錯(含 reject)者仍為 false, 不拋出', async function() {
        assert.strict.deepStrictEqual(await probe({
            fetchFn: async () => {
                throw new Error('ECONNREFUSED')
            },
            accept: () => undefined,
        }), false)
        for (let key of ['accept', 'identify']) {
            for (let e of [new Error('x'), null]) {
                assert.strict.deepStrictEqual(await probe({
                    [key]: () => {
                        throw e
                    },
                }), false)
                assert.strict.deepStrictEqual(await probe({ [key]: () => Promise.reject(e) }), false)
            }
        }
    })

    it('[PH-B4] accept、identify 之 Promise 永不完成者於 timeoutMs 後為 false, 不懸置', async function() {
        for (let key of ['accept', 'identify']) {
            assert.strict.deepStrictEqual(await probe({ timeoutMs: 30, [key]: () => new Promise(() => {}) }), false)
        }
    })

})


describe('pollUntil', function() {

    it('條件於第N次成立即回傳該truthy值(不再多判斷)', async function() {
        let n = 0
        let v = await pollUntil('第3次成立', async () => {
            n++
            return n >= 3 ? { rows: [n] } : null
        }, { interval: 10 })
        assert.strict.deepStrictEqual(v, { rows: [3] })
        assert.strict.deepStrictEqual(n, 3)
    })

    it('同步函數亦可; 首次即成立不等待', async function() {
        let t0 = Date.now()
        let v = await pollUntil('立即成立', () => 'ok', { interval: 30000, timeout: 60000 })
        assert.strict.deepStrictEqual(v, 'ok')
        assert.strict.ok(Date.now() - t0 < 15000, '首次成立不應睡一個間隔')
    })

    it('判斷拋錯視為未成立並繼續輪詢(紀錄尚不存在而取值失敗之情形)', async function() {
        let n = 0
        let v = await pollUntil('先拋錯後成立', () => {
            n++
            if (n < 3) {
                throw new Error('尚無紀錄')
            }
            return true
        }, { interval: 10 })
        assert.strict.deepStrictEqual(v, true)
        assert.strict.deepStrictEqual(n, 3)
    })

    it('逾時拋錯, 訊息含對象、判斷次數與最後一次錯誤; 不早於逾時亦不大幅超過', async function() {
        let t0 = Date.now()
        await assert.rejects(
            pollUntil('永不成立', () => {
                throw new Error('查無')
            }, { timeout: 150, interval: 20 }),
            (err) => {
                assert.strict.match(err.message, /pollUntil 超過 150ms\(判斷 \d+ 次\)條件仍不成立「永不成立」/)
                assert.strict.match(err.message, /最後一次判斷拋錯: 查無/)
                return true
            }
        )
        let dt = Date.now() - t0
        assert.strict.ok(dt >= 140 && dt < 15000, `耗時應約為逾時, 實際 ${dt}ms`)
    })

    it('回傳falsy(0、空字串、null)皆為未成立; 未拋錯時逾時訊息不附錯誤', async function() {
        let seq = [0, '', null, false]
        let i = 0
        await assert.rejects(
            pollUntil('falsy', () => seq[Math.min(i++, seq.length - 1)], { timeout: 80, interval: 10 }),
            (err) => {
                assert.strict.ok(!err.message.includes('最後一次判斷拋錯'), err.message)
                return true
            }
        )
    })

    it('參數檢核', async function() {
        await assert.rejects(pollUntil('', () => true), { message: 'pollUntil: invalid label: must be a non-empty string' })
        await assert.rejects(pollUntil('x', null), { message: 'pollUntil: invalid fn: must be a function' })
        //spec 句(2026-12-21 主控判定 1; 輸入參數檢測機制 K3): timeout、interval 為選配之計時鍵, 給了而無效者視為未給、取預設, 不拋錯(label、fn 為必須參數, 仍拋錯)
        assert.strict.equal(await pollUntil('x', () => 'v', { timeout: 0 }), 'v')
        assert.strict.equal(await pollUntil('x', () => 'v', { interval: -1 }), 'v')
    })

    //非預期之計時毫秒(timeout、interval 共用): 0、負數、NaN、Infinity、超過計時器上限、十六進位、非數字字串、空字串、布林、null、陣列、物件、BigInt
    let BAD_MS = [0, -1, '0', '-5', NaN, Infinity, -Infinity, 2147483648, 3e9, '3000000000', '0x10', 'abc', '', ' ', true, false, null, [], [5], {}, 10n]
    //timeout 另收 0(只判斷一次, 見 unit-waitOnce), 故其無效集不含 0
    let BAD_TIMEOUTS = BAD_MS.filter((v) => v !== 0 && v !== '0')
    let showMs = (v) => (typeof v === 'bigint' ? `${String(v)}n` : (typeof v === 'string' || Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : String(v)))

    it('[PU-A10] timeout、interval 給了而無效者(Infinity、NaN、0、負數、超界、十六進位或帶字之字串、空字串、布林、null、陣列、物件、BigInt)視為未給、不拋錯(K3); 有效者(大於 0 且不超過 2147483647 之數字或十進位數字字串)照常', async function() {
        //spec 句(主控判定 1): 無效值取預設而非拋錯; 修前(2026-12-21 前一輪)此處拋 invalid opt.<鍵>
        for (let key of ['timeout', 'interval']) {
            for (let bad of BAD_MS) {
                let err = null
                let v = null
                try {
                    v = await pollUntil('x', () => 'v', { [key]: bad })
                }
                catch (e) {
                    err = e
                }
                assert.strict.equal(err, null, `${key}=${showMs(bad)} 不應拋錯(視為未給), 實得 ${err && err.message}`)
                assert.strict.equal(v, 'v', `${key}=${showMs(bad)}`)
            }
            for (let good of [1, 0.5, 200, '200', ' 200 ', '0.5', 2147483647, '2147483647']) {
                assert.strict.equal(await pollUntil('x', () => 'v', { [key]: good }), 'v', `${key}=${JSON.stringify(good)} 為有效值`)
            }
        }
        //無效之 timeout 不影響另一鍵: timeout 無效、interval 有效、判斷第 2 次成立
        let n = 0
        assert.strict.equal(await pollUntil('x', () => (++n >= 2 ? 'v2' : false), { timeout: NaN, interval: 5 }), 'v2')
    })

    //以假計時器(setTimeout 與 Date 之虛擬時間)判定「實際採用之毫秒」: 不以固定毫秒等待; 事件迴圈之回合以 setImmediate 讓出(不被假計時器取代)
    let turn = () => new Promise((resolve) => setImmediate(resolve))
    let withVirtualTime = async (fn) => {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
        try {
            return await fn()
        }
        finally {
            mock.timers.reset()
        }
    }

    it('[PU-A13] timeout 給了而無效者(0 除外)取預設 30000(假計時器: 判斷永不完成時, 單次期限為整體逾時, 於虛擬時間 30000 到點即拋逾時錯, 訊息之毫秒為 30000); 有效者採用其值(含數字字串, 轉換一次)', async function() {
        //spec 句(主控判定 1): 預設 timeout 30000; 給了而無效視為未給. 修前: 無效值於起跑前即拋 invalid opt.timeout, 不拋逾時錯
        let run = (opt) => withVirtualTime(async () => {
            let calls = 0
            let p = pollUntil('x', () => {
                calls++
                return new Promise(() => {})
            }, opt).then(() => null, (e) => e)
            //pollUntil 同步執行至首次判斷與期限計時器之建立(第一個 await 之前), 故此時已排好期限計時器
            let before = calls
            mock.timers.tick(29999)
            await turn()
            let early = calls
            mock.timers.tick(1)
            let err = await p
            return { before, early, err }
        })
        //有效者(正向對照, 證明本判定法分得出 30000 與他值; 1 為下界附近之有效值〔大於 0〕, 與 isenum 之 gt 下界綁定): 5000、1 與其數字字串於其值到點
        for (let [good, ms] of [[5000, 5000], ['5000', 5000], [' 5000 ', 5000], [1, 1], ['1', 1]]) {
            let r = await withVirtualTime(async () => {
                let p = pollUntil('x', () => new Promise(() => {}), { timeout: good }).then(() => null, (e) => e)
                mock.timers.tick(ms - 1)
                await turn()
                let settledEarly = await Promise.race([p.then(() => true), turn().then(() => false)])
                mock.timers.tick(1)
                return { settledEarly, err: await p }
            })
            assert.strict.equal(r.settledEarly, false, `timeout=${JSON.stringify(good)}: ${ms - 1} 時尚未逾時`)
            assert.strict.match(r.err.message, new RegExp(`^pollUntil 超過 ${ms}ms\\(判斷 1 次\\)條件仍不成立「x」`), `timeout=${JSON.stringify(good)}`)
        }
        for (let bad of [...BAD_TIMEOUTS, undefined]) {
            let r = await run({ timeout: bad, interval: 1000 })
            assert.strict.equal(r.before, 1, `timeout=${showMs(bad)}: 已進入首次判斷(未於起跑前拋錯)`)
            assert.strict.ok(r.err instanceof Error, `timeout=${showMs(bad)}: 應於虛擬時間 30000 拋逾時錯`)
            assert.strict.match(r.err.message, /^pollUntil 超過 30000ms\(判斷 1 次\)條件仍不成立「x」；最後一次判斷未於期限內完成/, `timeout=${showMs(bad)}`)
            assert.strict.equal(r.early, 1, `timeout=${showMs(bad)}: 29999 時仍只判斷 1 次(尚未逾時)`)
        }
    })

    it('[PU-A14] interval 給了而無效者取預設 200(假計時器: 輪詢間隔之虛擬時間 199 時不再判斷、200 時判斷第 2 次); 有效者採用其值(含數字字串)', async function() {
        //spec 句(主控判定 1): 預設 interval 200; 給了而無效視為未給. 修前: 無效值於起跑前即拋 invalid opt.interval
        let probe = (interval, wantMs) => withVirtualTime(async () => {
            let calls = 0
            let p = pollUntil('x', () => {
                calls++
                return calls >= 2 ? 'second' : false
            }, { timeout: 100000, interval }).then((v) => ({ v }), (err) => ({ err }))
            await turn() //首次判斷與其後之睡眠(delay)已排入假計時器
            let first = calls
            mock.timers.tick(wantMs - 1)
            await turn()
            let early = calls
            mock.timers.tick(1)
            let r = await p
            return { first, early, r, late: calls }
        })
        for (let [interval, wantMs] of [[50, 50], ['50', 50], [' 50 ', 50], [1, 1], ['1', 1]]) {
            let o = await probe(interval, wantMs)
            assert.strict.deepStrictEqual([o.first, o.early, o.r, o.late], [1, 1, { v: 'second' }, 2], `interval=${JSON.stringify(interval)} 應為 ${wantMs}ms(正向對照)`)
        }
        for (let bad of [...BAD_MS, undefined]) {
            let o = await probe(bad, 200)
            assert.strict.deepStrictEqual([o.first, o.early, o.r, o.late], [1, 1, { v: 'second' }, 2], `interval=${showMs(bad)}: 應為預設 200ms(199 時尚未判斷第 2 次、200 時判斷第 2 次且成立); 實得 ${JSON.stringify(o.r.err && o.r.err.message)}`)
        }
    })

    it('[PU-A11] 數字字串之 timeout、interval 轉換一次後使用: 逾時訊息之毫秒數為轉換後之數值, 輪詢間隔依 interval', async function() {
        let n = 0
        let err = await pollUntil('字串逾時', () => {
            n++
            return false
        }, { timeout: ' 120 ', interval: '20' }).then(() => null, (e) => e)
        assert.strict.ok(err instanceof Error)
        assert.strict.match(err.message, /^pollUntil 超過 120ms\(判斷 \d+ 次\)條件仍不成立「字串逾時」/)
        assert.strict.ok(n >= 1 && err.message.includes(`判斷 ${n} 次`), `訊息之判斷次數為實際次數(實得 ${n})`)
    })

    it('[PU-A12] attemptTimeout 為大於 0 且不超過 2147483647 之數字或十進位數字字串: 數字字串同數字(單次卡住即放棄並續輪詢)', async function() {
        for (let att of [50, '50', ' 50 ']) {
            let n = 0
            let sigs = []
            let r = await raceHang(pollUntil('字串單次期限', (ctx) => {
                n++
                sigs.push(ctx.signal)
                return n === 1 ? new Promise(() => {}) : 'second'
            }, { timeout: 5000, interval: 10, attemptTimeout: att }))
            assert.strict.ok(!r.hang && !r.err && r.v === 'second', `attemptTimeout=${JSON.stringify(att)}: 首次卡住應於單次期限放棄並續輪詢, 實得 ${r.err ? r.err.message : JSON.stringify(r)}`)
            assert.strict.equal(n, 2)
            assert.strict.ok(sigs[0].aborted === true, '被放棄者 signal abort')
        }
    })

    //以下為使用端之回饋(每次判斷之期限): 判斷卡住時不再等它, 整體逾時一到即拋錯; 被放棄者之 signal abort
    //懸置以事件判定: 以 5 秒守門 race 判「有無於逾時拋錯」(修前永久等待), 非以延時同步
    let raceHang = async (p, ms = 5000) => {
        let h = null
        let r = await Promise.race([
            p.then((v) => ({ v }), (err) => ({ err })),
            new Promise((resolve) => {
                h = setTimeout(() => resolve({ hang: true }), ms)
            }),
        ])
        clearTimeout(h)
        return r
    }

    it('[PU-A1] 判斷卡住(永不完成)時於整體逾時拋錯、不等該次判斷, 並abort其signal(未給attemptTimeout、attemptTimeout大於整體逾時兩者皆然)', async function() {
        for (let attemptTimeout of [undefined, 60000]) {
            let sig = null
            let r = await raceHang(pollUntil('卡住', (ctx) => {
                sig = ctx && ctx.signal
                return new Promise(() => {})
            }, { timeout: 200, interval: 20, attemptTimeout }))
            assert.strict.ok(!r.hang, `attemptTimeout=${attemptTimeout}: 應於整體逾時拋錯, 實際懸置`)
            assert.strict.ok(r.err instanceof Error, `attemptTimeout=${attemptTimeout}: 應拋錯`)
            assert.strict.match(r.err.message, /pollUntil 超過 200ms\(判斷 1 次\)條件仍不成立「卡住」；最後一次判斷未於期限內完成\(已放棄等待並 abort 其 signal\)/)
            assert.strict.ok(sig && sig.aborted === true, `attemptTimeout=${attemptTimeout}: 被放棄之判斷其 signal 應已 abort`)
        }
    })

    it('[PU-A2] 判斷於整體逾時之後才完成者不再等: 先拋錯, 其後才完成之truthy值不被回傳', async function() {
        let lateDone = false
        let doneAtReject = null
        let r = await raceHang(pollUntil('慢查詢', () => new Promise((resolve) => {
            setTimeout(() => {
                lateDone = true
                resolve('late')
            }, 1500)
        }), { timeout: 150, interval: 20 }).catch((err) => {
            doneAtReject = lateDone
            throw err
        }))
        assert.strict.ok(r.err instanceof Error, `應拋錯, 實得 ${JSON.stringify(r)}`)
        assert.strict.equal(doneAtReject, false, '拋錯時慢查詢尚未完成(未等它)')
    })

    it('[PU-A3] attemptTimeout: 單次卡住即放棄並續輪詢, 次一次成立即回傳; 被放棄者signal abort, 成立者signal不abort; ctx.attempt 自1遞增', async function() {
        let ctxs = []
        let r = await raceHang(pollUntil('單次期限', (ctx) => {
            ctxs.push(ctx)
            if (ctxs.length === 1) {
                return new Promise(() => {})
            }
            return { ok: ctxs.length }
        }, { timeout: 5000, interval: 10, attemptTimeout: 50 }))
        assert.strict.ok(!r.hang && !r.err, `應成立, 實得 ${r.err ? r.err.message : 'hang'}`)
        assert.strict.deepStrictEqual(r.v, { ok: 2 })
        assert.strict.deepStrictEqual(ctxs.map((c) => c.attempt), [1, 2])
        assert.strict.equal(ctxs[0].signal.aborted, true)
        await new Promise((resolve) => setImmediate(resolve))
        assert.strict.equal(ctxs[1].signal.aborted, false, '成立之判斷其 signal 不得被 abort(回傳值可能仍在讀取本體)')
    })

    it('[PU-A4] 被放棄之判斷於abort後才拋錯者被攔下, 不成為unhandledRejection; 其後判斷照常', async function() {
        let unhandled = []
        let onUnhandled = (reason) => {
            unhandled.push(reason)
        }
        process.on('unhandledRejection', onUnhandled)
        try {
            let n = 0
            let r = await raceHang(pollUntil('abort後拋錯', (ctx) => {
                n++
                if (n === 1) {
                    return new Promise((resolve, reject) => {
                        ctx.signal.addEventListener('abort', () => reject(new Error('aborted later')))
                    })
                }
                return true
            }, { timeout: 5000, interval: 10, attemptTimeout: 30 }))
            assert.strict.ok(!r.hang && !r.err && r.v === true, `應成立, 實得 ${r.err ? r.err.message : JSON.stringify(r)}`)
            await new Promise((resolve) => setTimeout(resolve, 50))
            assert.strict.equal(unhandled.length, 0, 'unhandledRejection 應為 0')
        }
        finally {
            process.removeListener('unhandledRejection', onUnhandled)
        }
    })

    it('[PU-A5] 判斷全數卡住且有attemptTimeout時, 逾時訊息之判斷次數大於1(有續輪詢)且仍於整體逾時拋錯', async function() {
        let sigs = []
        let r = await raceHang(pollUntil('每次皆卡', (ctx) => {
            sigs.push(ctx.signal)
            return new Promise(() => {})
        }, { timeout: 300, interval: 10, attemptTimeout: 40 }))
        assert.strict.ok(r.err instanceof Error, '應拋錯')
        let m = /判斷 (\d+) 次/.exec(r.err.message)
        assert.strict.ok(m && Number(m[1]) >= 2 && Number(m[1]) === sigs.length, r.err.message)
        assert.strict.ok(sigs.every((s) => s.aborted), '每次被放棄之判斷其 signal 皆應 abort')
        assert.strict.match(r.err.message, /最後一次判斷未於期限內完成/)
    })

    it('[PU-A6] attemptTimeout 之非預期輸入(0、負數、非數字字串、十六進位字串、NaN、Infinity、超過 2147483647、null)視為未給(K3, 不拋錯): 首次卡住即等到整體逾時(不以該值為單次期限)', async function() {
        for (let bad of [0, -1, 'x', '0x32', NaN, Infinity, 3e9, '3000000000', true, null, undefined]) {
            let n = 0
            let r = await raceHang(pollUntil('非預期之單次期限', () => {
                n++
                return n === 1 ? new Promise(() => {}) : 'second'
            }, { timeout: 200, interval: 10, attemptTimeout: bad }))
            assert.strict.ok(r.err instanceof Error && /判斷 1 次/.test(r.err.message), `attemptTimeout=${String(bad)}: 應等到整體逾時(視為未給), 實得 ${r.err ? r.err.message : JSON.stringify(r)}`)
        }
        assert.strict.equal(await pollUntil('x', () => 'v', { attemptTimeout: 'x' }), 'v')
    })

    it('[PU-A8] timeout 為上限值 2147483647 時照常輪詢(單次期限不超過計時器上限, 不致每次約 1ms 即放棄); Infinity 與超過上限者視為未給、取預設 30000(不拋錯、不夾上限, 見 PU-A10、PU-A13)', async function() {
        let n = 0
        let r = await raceHang(pollUntil('大逾時', () => new Promise((resolve) => {
            n++
            setTimeout(() => resolve(n >= 2 ? 'ok' : null), 30)
        }), { timeout: 2147483647, interval: 10 }))
        assert.strict.ok(!r.hang && !r.err && r.v === 'ok', `timeout=2147483647: 應成立, 實得 ${r.err ? r.err.message : JSON.stringify(r)}`)
        assert.strict.equal(n, 2)
        for (let timeout of [Infinity, 3e9]) {
            assert.strict.equal(await pollUntil('大逾時', () => true, { timeout }), true, `timeout=${timeout} 視為未給(不拋錯)`)
        }
    })

    it('[PU-A9] 先拋錯後卡住: 逾時訊息同時註明被放棄與此前之錯誤', async function() {
        let n = 0
        let r = await raceHang(pollUntil('先拋後卡', () => {
            n++
            if (n === 1) {
                throw new Error('第一次錯')
            }
            return new Promise(() => {})
        }, { timeout: 150, interval: 10 }))
        assert.strict.ok(r.err instanceof Error)
        assert.strict.match(r.err.message, /最後一次判斷未於期限內完成\(已放棄等待並 abort 其 signal\)；此前最後一次判斷拋錯: 第一次錯/)
    })

    it('[PU-A7] 期限內完成之判斷行為不變: 拋錯後回傳falsy者, 逾時訊息仍附最後一次錯誤(與改版前同)', async function() {
        let n = 0
        let r = await raceHang(pollUntil('先拋後falsy', () => {
            n++
            if (n === 1) {
                throw new Error('第一次')
            }
            return null
        }, { timeout: 120, interval: 10 }))
        assert.strict.ok(r.err instanceof Error)
        assert.strict.match(r.err.message, /最後一次判斷拋錯: 第一次/)
    })

})


//runIsolatedE2e 之 opt.spawnFn 替身所回之子行程: 於下一輪事件發出 exit(code) 或 error(err)
let exitWith = (code, err = null) => {
    let c = Object.assign(new EventEmitter(), { pid: err ? undefined : 2147483646, exitCode: null, signalCode: null })
    setImmediate(() => {
        if (err) {
            c.emit('error', err)
            return
        }
        c.exitCode = code
        c.emit('exit', code, null)
    })
    return c
}


describe('runIsolatedE2e', function() {

    let testDir = null
    before(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        testDir = path.join(fdTmp, 'proj', 'test')
        fs.mkdirSync(testDir, { recursive: true })
        for (let f of ['e2e-b.test.mjs', 'e2e-a.test.mjs', 'api-x.test.mjs', 'e2e-c.mjs']) {
            fs.writeFileSync(path.join(testDir, f), '')
        }
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    it('依pattern動態列舉並排序, 每檔前呼叫beforeEachFile, 以獨立mocha行程執行, 回傳逐檔結果', async function() {
        let seq = []
        let logs = []
        let spawnFn = (cmd, args, o) => {
            seq.push(['spawn', cmd, args.slice(0, 2), o.cwd])
            return exitWith(args[1].includes('e2e-b') ? 1 : 0)
        }
        let projRoot = path.dirname(testDir)
        let r = await runIsolatedE2e({
            projRoot,
            testDir,
            beforeEachFile: async (f) => {
                seq.push(['before', f])
            },
            afterAll: () => {
                seq.push(['afterAll'])
            },
            spawnFn,
            log: (s) => logs.push(s),
        })
        assert.strict.deepStrictEqual(seq, [
            ['before', 'e2e-a.test.mjs'],
            ['spawn', 'npx', ['mocha', path.join('test', 'e2e-a.test.mjs')], projRoot],
            ['before', 'e2e-b.test.mjs'],
            ['spawn', 'npx', ['mocha', path.join('test', 'e2e-b.test.mjs')], projRoot],
            ['afterAll'],
        ])
        assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-a.test.mjs', code: 0 }, { file: 'e2e-b.test.mjs', code: 1 }], failed: 1 })
        assert.strict.ok(logs.some((s) => s.includes('1 個 e2e 檔失敗')))
    })

    it('mocha參數附於檔案路徑之後(預設--reporter list --timeout 300000), 其後一律附--fail-zero', async function() {
        let got = null
        await runIsolatedE2e({
            projRoot: path.dirname(testDir),
            testDir,
            pattern: /^e2e-a\.test\.mjs$/,
            spawnFn: (cmd, args) => {
                got = args
                return exitWith(0)
            },
            log: () => {},
        })
        assert.strict.deepStrictEqual(got.slice(2), ['--reporter', 'list', '--timeout', '300000', '--fail-zero'])
    })

    it('projRoot/testDir必填', async function() {
        await assert.rejects(runIsolatedE2e({ testDir }), { message: 'runIsolatedE2e: invalid opt.projRoot: must be a non-empty string' })
        await assert.rejects(runIsolatedE2e({ projRoot: path.dirname(testDir) }), { message: 'runIsolatedE2e: invalid opt.testDir: must be a non-empty string' })
    })

    it('有本地mocha時以node直接執行(不經shell, 正則參數原樣傳入); 無則沿用npx', async function() {
        let projRoot = path.dirname(testDir)
        let bin = path.join(projRoot, 'node_modules', 'mocha', 'bin', 'mocha.js')
        fs.mkdirSync(path.dirname(bin), { recursive: true })
        fs.writeFileSync(bin, '')
        try {
            let got = []
            await runIsolatedE2e({
                projRoot,
                testDir,
                targets: [{ file: 'e2e-b.test.mjs', grep: 'E2E-0(0[2-9]|1[0-5])-' }],
                spawnFn: (cmd, args, o) => {
                    got.push([cmd, args, o.shell])
                    return exitWith(0)
                },
                log: () => {},
            })
            assert.strict.deepStrictEqual(got, [[process.execPath, [bin, path.join('test', 'e2e-b.test.mjs'), '--reporter', 'list', '--timeout', '300000', '--grep', 'E2E-0(0[2-9]|1[0-5])-', '--fail-zero'], false]])
        }
        finally {
            fs.rmSync(path.join(projRoot, 'node_modules'), { recursive: true, force: true })
        }
    })

    it('targets: 依給定順序只跑列出之檔(不用pattern), 有grep者加--grep, 皆附--fail-zero, 結果含grep; 檔案不存在即拋錯且一個都不跑', async function() {
        let projRoot = path.dirname(testDir)
        let seq = []
        let logs = []
        let r = await runIsolatedE2e({
            projRoot,
            testDir,
            targets: [{ file: 'e2e-b.test.mjs', grep: 'E2E-004-' }, 'api-x.test.mjs'],
            beforeEachFile: (f) => {
                seq.push(['before', f])
            },
            spawnFn: (cmd, args) => {
                seq.push(['spawn', args.slice(1)])
                return exitWith(args.includes('E2E-004-') ? 0 : 1)
            },
            log: (s) => logs.push(s),
        })
        assert.strict.deepStrictEqual(seq, [
            ['before', 'e2e-b.test.mjs'],
            ['spawn', [path.join('test', 'e2e-b.test.mjs'), '--reporter', 'list', '--timeout', '300000', '--grep', 'E2E-004-', '--fail-zero']],
            ['before', 'api-x.test.mjs'],
            ['spawn', [path.join('test', 'api-x.test.mjs'), '--reporter', 'list', '--timeout', '300000', '--fail-zero']],
        ])
        assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-b.test.mjs', grep: 'E2E-004-', code: 0 }, { file: 'api-x.test.mjs', code: 1 }], failed: 1 })
        assert.strict.ok(logs.some((s) => s.includes('e2e-b.test.mjs --grep E2E-004-')))
        let called = 0
        await assert.rejects(runIsolatedE2e({
            projRoot,
            testDir,
            targets: ['e2e-a.test.mjs', 'e2e-none.test.mjs'],
            spawnFn: () => {
                called++
                return exitWith(0)
            },
            log: () => {},
        }), { message: 'runIsolatedE2e: invalid opt.targets: must be an array of existing test files' })
        assert.strict.equal(called, 0)
    })

    it('[RI-P1] pattern 帶 g、y 旗標: 不因 lastIndex 而隔檔略過, 且不改動傳入之物件(含 lastIndex); 其他旗標照用', async function() {
        let projRoot = path.dirname(testDir)
        let listOf = async (pattern) => {
            let r = await runIsolatedE2e({ projRoot, testDir, pattern, spawnFn: () => exitWith(0), log: () => {} })
            return r.results.map((x) => x.file)
        }
        let all = ['api-x.test.mjs', 'e2e-a.test.mjs', 'e2e-b.test.mjs']
        for (let flags of ['', 'g', 'y', 'gy', 'gi', 'giy']) {
            for (let lastIndex of [0, 3]) {
                let re = new RegExp('^[a-z0-9]+-[a-z]\\.test\\.mjs$', flags)
                re.lastIndex = lastIndex
                assert.strict.deepStrictEqual(await listOf(re), all, `flags=${flags}, lastIndex=${lastIndex}`)
                assert.strict.deepStrictEqual([re.lastIndex, re.flags], [lastIndex, [...flags].sort().join('')], '傳入之物件不變')
            }
        }
        assert.strict.deepStrictEqual(await listOf(/^E2E-[A-Z]\.TEST/gi), ['e2e-a.test.mjs', 'e2e-b.test.mjs'], 'i 旗標照用')
        await assert.rejects(listOf(/^E2E-[A-Z]\.TEST/g), { message: 'runIsolatedE2e: no test files to run (set opt.allowEmpty to true to allow an empty run)' })
    })

    //spec 句(JSDoc): pattern 只列舉檔案, 名稱符合之資料夾不列入
    it('[RI-P2] 名稱符合樣式之資料夾(名稱如測試檔、輔助夾、指向資料夾之連結)不列入執行; 只有資料夾符合者同 0 檔而拒絕', async function() {
        let projRoot = path.dirname(testDir)
        let fds = ['e2e-dir.test.mjs', 'e2e-lib'].map((f) => path.join(testDir, f))
        let fdLink = path.join(testDir, 'e2e-link.test.mjs')
        for (let fd of fds) {
            fs.mkdirSync(fd)
            fs.writeFileSync(path.join(fd, 'z.mjs'), '')
        }
        fs.symlinkSync(fds[1], fdLink, 'junction')
        try {
            let ran = []
            let listOf = async (o) => {
                let r = await runIsolatedE2e({
                    projRoot,
                    testDir,
                    spawnFn: (cmd, args) => {
                        ran.push(path.basename(args[1]))
                        return exitWith(0)
                    },
                    log: () => {},
                    ...o,
                })
                return r.results.map((x) => x.file)
            }
            assert.strict.deepStrictEqual(await listOf({}), ['e2e-a.test.mjs', 'e2e-b.test.mjs'])
            assert.strict.deepStrictEqual(await listOf({ pattern: /^e2e-(a|lib|dir|link)/ }), ['e2e-a.test.mjs'])
            assert.strict.deepStrictEqual(ran, ['e2e-a.test.mjs', 'e2e-b.test.mjs', 'e2e-a.test.mjs'])
            await assert.rejects(listOf({ pattern: /^e2e-(lib|dir|link)/ }), { message: 'runIsolatedE2e: no test files to run (set opt.allowEmpty to true to allow an empty run)' })
            assert.strict.deepStrictEqual(await listOf({ pattern: /^e2e-(lib|dir|link)/, allowEmpty: true }), [])
            assert.strict.equal(ran.length, 3)
        }
        finally {
            fs.unlinkSync(fdLink)
            for (let fd of fds) {
                fs.rmSync(fd, { recursive: true, force: true })
            }
        }
    })

    //Windows 建立檔案連結須權限, 以 lstat 之替身使該檔看來為連結(stat 照舊為一般檔案)
    it('[RI-P3] 為檔案連結之測試檔照常列舉與指定(跟進連結判定)', async function() {
        let projRoot = path.dirname(testDir)
        let fp = path.join(testDir, 'e2e-a.test.mjs')
        let orig = fs.lstatSync
        fs.lstatSync = (p, ...args) => {
            let st = orig(p, ...args)
            if (path.resolve(String(p)) === fp) {
                return Object.assign(Object.create(st), { isFile: () => false, isSymbolicLink: () => true })
            }
            return st
        }
        try {
            assert.strict.equal(fs.lstatSync(fp).isFile(), false, '前提: 替身已生效')
            for (let o of [{ pattern: /^e2e-a/ }, { targets: ['e2e-a.test.mjs'] }]) {
                let r = await runIsolatedE2e({ projRoot, testDir, spawnFn: () => exitWith(0), log: () => {}, ...o })
                assert.strict.deepStrictEqual(r.results, [{ file: 'e2e-a.test.mjs', code: 0 }])
            }
        }
        finally {
            fs.lstatSync = orig
        }
    })

    //spec 句(JSDoc): 一個案例都沒有登記之檔記為失敗, 不假綠; 以 describe.skip、this.skip() 略過者案例仍登記, 不算 0 個
    it('[RI-Z1] 整檔執行而 0 個案例(整檔包在不成立之條件內、誤給輔助檔)記為失敗, 不印通過; 有案例或以略過寫法登記者照常通過(真 mocha)', async function() {
        this.timeout(120000)
        let fdZero = path.join(fdTmp, 'projZero')
        let kp = {
            'k-empty.test.mjs': ['if (process.argv.includes(\'--never\')) {\n    it(\'n\', () => {})\n}\n', 1],
            'k-helper.mjs': ['export let helper = 1\n', 1],
            'k-pass.test.mjs': ['it(\'a\', () => {})\n', 0],
            'k-skip.test.mjs': ['describe.skip(\'d\', () => {\n    it(\'n\', () => {})\n})\nit(\'m\', function() {\n    this.skip()\n})\n', 0],
        }
        fs.mkdirSync(path.join(fdZero, 'test'), { recursive: true })
        for (let [f, [s]] of Object.entries(kp)) {
            fs.writeFileSync(path.join(fdZero, 'test', f), s)
        }
        let logs = []
        let r = await runIsolatedE2e({
            projRoot: fdZero,
            testDir: path.join(fdZero, 'test'),
            pattern: /^k-/,
            mochaBin: path.resolve('node_modules/mocha/bin/mocha.js'),
            spawnFn: (cmd, args, o) => spawn(cmd, args, { ...o, stdio: 'ignore', windowsHide: true }),
            log: (s) => logs.push(s),
        })
        assert.strict.deepStrictEqual(r, { results: Object.entries(kp).map(([file, [, code]]) => ({ file, code })), failed: 2 })
        assert.strict.ok(logs.at(-1).includes('2 個 e2e 檔失敗'), logs.at(-1))
    })

    it('[RI-T3] targets 之元素指向資料夾(測試夾本身、上層、名稱如測試檔之資料夾)者同檔案不存在即拒絕且一個都不跑', async function() {
        let projRoot = path.dirname(testDir)
        let fdLike = path.join(testDir, 'e2e-dir.test.mjs')
        fs.mkdirSync(fdLike)
        try {
            let n = 0
            for (let bad of ['.', '..', './', 'e2e-dir.test.mjs', 'e2e-a.test.mjs/..']) {
                for (let targets of [[bad], ['e2e-a.test.mjs', { file: bad, grep: 'E2E-001-' }]]) {
                    await assert.rejects(runIsolatedE2e({
                        projRoot,
                        testDir,
                        targets,
                        beforeEachFile: () => {
                            n++
                        },
                        spawnFn: () => {
                            n++
                            return exitWith(0)
                        },
                        log: () => {},
                    }), { message: 'runIsolatedE2e: invalid opt.targets: must be an array of existing test files' }, bad)
                }
            }
            assert.strict.equal(n, 0)
        }
        finally {
            fs.rmdirSync(fdLike)
        }
    })

    it('mochaBin: 相對路徑以projRoot解析為絕對路徑(spawn之cwd為projRoot, projRoot本身為相對路徑亦同); 明確給定而不存在即拋錯且一個都不跑', async function() {
        let projRoot = path.dirname(testDir)
        let binRel = path.join('tools', 'my-mocha.js')
        fs.mkdirSync(path.join(projRoot, 'tools'), { recursive: true })
        fs.writeFileSync(path.join(projRoot, binRel), '')
        try {
            let got = []
            await runIsolatedE2e({
                projRoot: path.relative(process.cwd(), projRoot),
                testDir,
                targets: ['e2e-a.test.mjs'],
                mochaBin: binRel,
                spawnFn: (cmd, args, o) => {
                    got.push([cmd, args.slice(0, 2), o.shell])
                    return exitWith(0)
                },
                log: () => {},
            })
            assert.strict.deepStrictEqual(got, [[process.execPath, [path.join(projRoot, binRel), path.join('test', 'e2e-a.test.mjs')], false]])
        }
        finally {
            fs.rmSync(path.join(projRoot, 'tools'), { recursive: true, force: true })
        }
        let called = 0
        await assert.rejects(runIsolatedE2e({
            projRoot,
            testDir,
            mochaBin: path.join('node_modules', 'none', 'mocha.js'),
            beforeEachFile: () => {
                called++
            },
            spawnFn: () => {
                called++
                return exitWith(0)
            },
            log: () => {},
        }), { message: 'runIsolatedE2e: invalid opt.mochaBin: must be an existing file' })
        assert.strict.equal(called, 0)
    })

    it('無本地mocha而於Windows經npx(cmd.exe)時: 參數含空白或 " & | < > ^ % 即拋錯且一個都不跑; 無此類字元或非Windows照常以npx執行', async function() {
        let M_NPX = 'runIsolatedE2e: invalid opt: must have test file names, grep values and opt.mochaArgs free of whitespace and " & | < > ^ % when mocha runs through npx on Windows (install mocha locally or set opt.mochaBin)'
        let projRoot = path.dirname(testDir)
        let called = 0
        await assert.rejects(runIsolatedE2e({
            projRoot,
            testDir,
            targets: [{ file: 'e2e-a.test.mjs', grep: 'E2E-001-' }, { file: 'e2e-b.test.mjs', grep: 'E2E-0(0[2-9]|1[0-5])-' }],
            platform: 'win32',
            beforeEachFile: () => {
                called++
            },
            spawnFn: () => {
                called++
                return exitWith(0)
            },
            log: () => {},
        }), { message: M_NPX })
        assert.strict.equal(called, 0)
        for (let [grep, bad] of [['^E2E-001-', '^E2E-001-'], ['E2E-001 登入', 'E2E-001 登入'], ['a>b', 'a>b'], ['x%OS%y', 'x%OS%y']]) {
            await assert.rejects(runIsolatedE2e({ projRoot, testDir, targets: [{ file: 'e2e-a.test.mjs', grep }], platform: 'win32', spawnFn: () => exitWith(0), log: () => {} }), (err) => {
                assert.strict.equal(err.message, M_NPX) //V19 固定詞彙
                assert.strict.ok(!err.message.includes(bad), '不回顯輸入值(V20)')
                return true
            })
        }
        let got = []
        for (let [platform, grep] of [['win32', 'E2E-0(0[2-9])-[a-z]!'], ['linux', '^E2E-0(0[2-9]|1[0-5])-']]) {
            await runIsolatedE2e({
                projRoot,
                testDir,
                targets: [{ file: 'e2e-b.test.mjs', grep }],
                platform,
                spawnFn: (cmd, args, o) => {
                    got.push([cmd, args.slice(-3), o.shell])
                    return exitWith(0)
                },
                log: () => {},
            })
        }
        assert.strict.deepStrictEqual(got, [
            ['npx', ['--grep', 'E2E-0(0[2-9])-[a-z]!', '--fail-zero'], true],
            ['npx', ['--grep', '^E2E-0(0[2-9]|1[0-5])-', '--fail-zero'], false],
        ])
    })

    //使用端之回饋: 本函數常由背景(detached、排程)腳本呼叫; 無主控台之父行程起子行程而未帶 windowsHide 時 Windows 為其開新視窗
    it('[RI-W1] 起子行程一律帶windowsHide:true(npx兩平台與node直接執行兩條路徑, 含targets與grep); 其餘選項不變', async function() {
        let projRoot = path.dirname(testDir)
        let fdNm = path.join(projRoot, 'node_modules')
        let bin = path.join(fdNm, 'mocha', 'bin', 'mocha.js')
        let got = []
        let spawnFn = (cmd, args, o) => {
            got.push({ cmd: cmd === process.execPath ? 'node' : cmd, windowsHide: o.windowsHide, stdio: o.stdio, cwd: o.cwd, shell: o.shell })
            return exitWith(0)
        }
        fs.rmSync(fdNm, { recursive: true, force: true })
        for (let platform of ['win32', 'linux']) {
            await runIsolatedE2e({ projRoot, testDir, pattern: /^e2e-a\.test\.mjs$/, platform, spawnFn, log: () => {} })
        }
        fs.mkdirSync(path.dirname(bin), { recursive: true })
        fs.writeFileSync(bin, '')
        try {
            await runIsolatedE2e({ projRoot, testDir, targets: ['e2e-a.test.mjs', { file: 'e2e-b.test.mjs', grep: 'E2E-001-' }], spawnFn, log: () => {} })
        }
        finally {
            fs.rmSync(fdNm, { recursive: true, force: true })
        }
        assert.strict.deepStrictEqual(got, [
            { cmd: 'npx', windowsHide: true, stdio: 'inherit', cwd: projRoot, shell: true },
            { cmd: 'npx', windowsHide: true, stdio: 'inherit', cwd: projRoot, shell: false },
            { cmd: 'node', windowsHide: true, stdio: 'inherit', cwd: projRoot, shell: false },
            { cmd: 'node', windowsHide: true, stdio: 'inherit', cwd: projRoot, shell: false },
        ])
    })

    //規則帳本 rulebook_optkeys.md: 執行清單為 0 檔即拒絕, 不回報通過; 明給 allowEmpty:true 者才允許
    it('[RI-E1] 0 個測試檔(樣式不符、targets 為空陣列)即以固定訊息拒絕, 不呼叫任何回呼、不起子行程、不印通過', async function() {
        let projRoot = path.dirname(testDir)
        let M_EMPTY = 'runIsolatedE2e: no test files to run (set opt.allowEmpty to true to allow an empty run)'
        for (let o of [{ pattern: /^e2e-none.*$/ }, { targets: [] }, { targets: [], allowEmpty: false }, { targets: [], allowEmpty: null }]) {
            let called = []
            await assert.rejects(runIsolatedE2e({
                projRoot,
                testDir,
                ...o,
                beforeEachFile: () => called.push('before'),
                afterAll: () => called.push('afterAll'),
                spawnFn: () => {
                    called.push('spawn')
                    return exitWith(0)
                },
                log: (m) => called.push(m),
            }), { message: M_EMPTY })
            assert.strict.deepStrictEqual(called, [])
        }
    })

    it('[RI-E2] allowEmpty:true 時 0 檔不拋錯: 不起子行程, afterAll 照常, 回空結果, 輸出不稱「通過」; 有檔時照常執行', async function() {
        let projRoot = path.dirname(testDir)
        let logs = []
        let called = []
        let base = {
            projRoot,
            testDir,
            allowEmpty: true,
            afterAll: () => called.push('afterAll'),
            spawnFn: () => {
                called.push('spawn')
                return exitWith(0)
            },
            log: (m) => logs.push(m),
        }
        assert.strict.deepStrictEqual(await runIsolatedE2e({ ...base, targets: [] }), { results: [], failed: 0 })
        assert.strict.deepStrictEqual(called, ['afterAll'])
        assert.strict.ok(!logs.some((m) => m.includes('通過')), '0 檔不得印出通過')
        assert.strict.ok(logs.some((m) => m.includes('未執行任何 e2e 檔')))
        assert.strict.deepStrictEqual(await runIsolatedE2e({ ...base, targets: ['e2e-a.test.mjs'] }), { results: [{ file: 'e2e-a.test.mjs', code: 0 }], failed: 0 })
        assert.strict.deepStrictEqual(called, ['afterAll', 'spawn', 'afterAll'])
        assert.strict.ok(logs.some((m) => m.includes('全部通過')))
    })

    it('[RI-E3] allowEmpty 給了而非布林(字串、數字、物件)即拒絕, 訊息不含輸入值; 0 檔與有檔時皆然', async function() {
        let projRoot = path.dirname(testDir)
        for (let targets of [[], ['e2e-a.test.mjs']]) {
            for (let bad of ['true', 'SECRET-VALUE', 1, 0, {}, []]) {
                let n = 0
                await assert.rejects(runIsolatedE2e({
                    projRoot,
                    testDir,
                    targets,
                    allowEmpty: bad,
                    spawnFn: () => {
                        n++
                        return exitWith(0)
                    },
                    log: () => {},
                }), { message: 'runIsolatedE2e: invalid opt.allowEmpty: must be a boolean' })
                assert.strict.equal(n, 0)
            }
        }
    })

    it('[RI-T1] targets 給了而非陣列(字串、Set、物件、數字、布林)即拒絕且一個都不跑, 不改跑全部; undefined、null 為未給(依樣式列舉)', async function() {
        let projRoot = path.dirname(testDir)
        let M = 'runIsolatedE2e: invalid opt.targets: must be an array of non-empty file name strings or { file, grep } objects'
        let n = 0
        let base = {
            projRoot,
            testDir,
            spawnFn: () => {
                n++
                return exitWith(0)
            },
            log: () => {},
        }
        for (let bad of ['e2e-a.test.mjs', '', new Set(['e2e-a.test.mjs']), { file: 'e2e-a.test.mjs' }, { 0: 'e2e-a.test.mjs', length: 1 }, 5, true, false]) {
            await assert.rejects(runIsolatedE2e({ ...base, targets: bad }), { message: M })
        }
        assert.strict.equal(n, 0)
        for (let absent of [undefined, null]) {
            let r = await runIsolatedE2e({ ...base, targets: absent })
            assert.strict.deepStrictEqual(r.results.map((x) => x.file), ['e2e-a.test.mjs', 'e2e-b.test.mjs'])
        }
    })

    it('[RI-T2] targets 之元素須為非空字串或{file,grep}: 其餘(含稀疏陣列之空洞、file 非字串、grep 非字串、讀取即拋錯)即拒絕且一個都不跑; grep 為空字串或未給即整檔執行', async function() {
        let projRoot = path.dirname(testDir)
        let M = 'runIsolatedE2e: invalid opt.targets: must be an array of non-empty file name strings or { file, grep } objects'
        let n = 0
        let base = {
            projRoot,
            testDir,
            log: () => {},
        }
        let ok = 'e2e-a.test.mjs'
        let hole = [ok]
        hole.length = 2
        let thrower = Object.defineProperty({ file: ok }, 'grep', {
            enumerable: true,
            get() {
                throw new Error('SECRET-VALUE')
            },
        })
        for (let bad of [[''], [ok, ''], [null], [undefined], hole, [5], [{}], [{ file: '' }], [{ file: 5 }], [{ grep: 'x' }], [{ file: ok, grep: /x/ }], [{ file: ok, grep: 5 }], [[ok]], [new Map([['file', ok]])], [thrower]]) {
            await assert.rejects(runIsolatedE2e({
                ...base,
                targets: bad,
                spawnFn: () => {
                    n++
                    return exitWith(0)
                },
            }), { message: M })
        }
        assert.strict.equal(n, 0)
        let got = []
        await runIsolatedE2e({
            ...base,
            targets: [{ file: ok }, { file: ok, grep: '' }, { file: ok, grep: null }],
            spawnFn: (cmd, args) => {
                got.push(args.includes('--grep'))
                return exitWith(0)
            },
        })
        assert.strict.deepStrictEqual(got, [false, false, false])
    })

    //規格: 逾時即終止該行程樹、記為失敗並續跑下一檔, afterAll 照常執行; 孫行程(瀏覽器、後端)亦終止
    it('[RI-O1] 單檔逾 fileTimeoutMs: 以真行程驗其 mocha 行程與 detached 孫行程皆終止, 記為失敗(timedOut), 續跑下一檔, afterAll 照常', async function() {
        this.timeout(120000)
        let projRoot = path.dirname(testDir)
        let fdFix = path.join(projRoot, 'fix')
        let fpBin = path.join(fdFix, 'hangMocha.mjs')
        let fpRec = path.join(fdFix, 'grand.json')
        fs.mkdirSync(fdFix, { recursive: true })
        //孫行程: 寫下自己之 pid 與當下時刻後掛住; 60 秒自行結束(防殘留)
        fs.writeFileSync(path.join(fdFix, 'grand.mjs'), [
            'import fs from \'fs\'',
            'let fp = process.argv[2]',
            'fs.writeFileSync(fp + \'.tmp\', JSON.stringify({ pid: process.pid, at: Date.now() }))',
            'fs.renameSync(fp + \'.tmp\', fp)',
            'setTimeout(() => {}, 60000)',
        ].join('\n'))
        //假 mocha: 起一個 detached 孫行程(模擬測試所起之瀏覽器、後端; detached 使其不會因父行程結束而由系統一併結束)後掛住
        fs.writeFileSync(fpBin, [
            'import { spawn } from \'child_process\'',
            'import { fileURLToPath } from \'url\'',
            `let c = spawn(process.execPath, [fileURLToPath(new URL('./grand.mjs', import.meta.url)), ${JSON.stringify(fpRec)}], { detached: true, stdio: 'ignore', windowsHide: true })`,
            'c.unref()',
            'setTimeout(() => {}, 60000)',
        ].join('\n'))
        let seq = []
        let logs = []
        let mochaChild = null
        try {
            let r = await runIsolatedE2e({
                projRoot,
                testDir,
                mochaBin: fpBin,
                fileTimeoutMs: 200,
                beforeEachFile: (f) => {
                    seq.push(`before ${f}`)
                },
                afterAll: () => {
                    seq.push('afterAll')
                },
                spawnFn: (cmd, args, o) => {
                    if (args[1].includes('e2e-b')) {
                        return exitWith(0)
                    }
                    mochaChild = spawn(cmd, args, { ...o, stdio: 'ignore', windowsHide: true })
                    //等孫行程起來才返回(時限自返回後起算): 以其紀錄檔為準, 不以延時
                    for (let t = Date.now(); !fs.existsSync(fpRec) && Date.now() - t < 60000;) {
                        sleepSync(20)
                    }
                    return mochaChild
                },
                log: (m) => logs.push(m),
            })
            assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-a.test.mjs', code: null, timedOut: true }, { file: 'e2e-b.test.mjs', code: 0 }], failed: 1 })
            assert.strict.deepStrictEqual(seq, ['before e2e-a.test.mjs', 'before e2e-b.test.mjs', 'afterAll'])
            assert.strict.ok(logs.some((m) => m.includes('e2e-a.test.mjs 執行逾 200 毫秒') && !m.includes('請人工確認')))
            assert.strict.ok(logs.some((m) => m.includes('✘ e2e-a.test.mjs (逾時)')))
            assert.strict.ok(mochaChild.exitCode !== null || mochaChild.signalCode !== null, 'mocha 行程須已結束')
            let rec = JSON.parse(fs.readFileSync(fpRec, 'utf8'))
            let gone = false
            for (let t = Date.now(); !gone && Date.now() - t < 60000;) {
                gone = isGone(rec.pid, rec.at)
            }
            assert.strict.ok(gone, 'detached 之孫行程須已終止')
        }
        finally {
            if (mochaChild) {
                mochaChild.kill()
            }
            if (fs.existsSync(fpRec)) {
                let rec = JSON.parse(fs.readFileSync(fpRec, 'utf8'))
                if (!isGone(rec.pid, rec.at)) {
                    process.kill(rec.pid)
                }
            }
            fs.rmSync(fdFix, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        }
    })

    it('[RI-O2] 逾時而行程遲遲未結束(收不到 exit): 有上限等候後照記失敗並續跑, 輸出請人工確認', async function() {
        this.timeout(60000)
        let projRoot = path.dirname(testDir)
        //下殺對象為本案自己起之 node 子行程; 其 exit 不轉給被測函數(模擬終止後仍未結束)
        let own = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true })
        let stuck = Object.assign(new EventEmitter(), { pid: own.pid, exitCode: null, signalCode: null })
        let logs = []
        try {
            let r = await runIsolatedE2e({
                projRoot,
                testDir,
                fileTimeoutMs: 50,
                spawnFn: (cmd, args) => (args[1].includes('e2e-b') ? exitWith(2) : stuck),
                log: (m) => logs.push(m),
            })
            assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-a.test.mjs', code: null, timedOut: true }, { file: 'e2e-b.test.mjs', code: 2 }], failed: 2 })
            assert.strict.ok(logs.some((m) => m.includes('e2e-a.test.mjs 執行逾 50 毫秒') && m.includes('請人工確認')))
        }
        finally {
            own.kill()
        }
    })

    it('[RI-O3] fileTimeoutMs 之預設為 4 小時(14400000), 無效值取預設; 時限內完成者不受影響且不留計時器', async function() {
        let projRoot = path.dirname(testDir)
        for (let v of [undefined, 0, -1, 1.5, 'abc', NaN, Infinity, 2147483648, {}]) {
            let delays = []
            let live = new Set()
            let m1 = mock.method(globalThis, 'setTimeout', (fn, ms) => {
                delays.push(ms)
                let h = { ms }
                live.add(h)
                return h
            })
            let m2 = mock.method(globalThis, 'clearTimeout', (h) => {
                live.delete(h)
            })
            try {
                await runIsolatedE2e({ projRoot, testDir, targets: ['e2e-a.test.mjs'], fileTimeoutMs: v, spawnFn: () => exitWith(0), log: () => {} })
            }
            finally {
                m1.mock.restore()
                m2.mock.restore()
            }
            assert.strict.deepStrictEqual(delays, [14400000], String(v))
            assert.strict.equal(live.size, 0, '完成後計時器須清除')
        }
    })

    it('[RI-O4] 起不來之行程(error 事件、spawn 同步拋出系統錯誤)記為該檔失敗(code 為 null)並續跑, 輸出載明原因; 非系統錯誤照拋', async function() {
        let projRoot = path.dirname(testDir)
        let logs = []
        let sysErr = () => Object.assign(new Error('spawn npx ENOENT'), { code: 'ENOENT', syscall: 'spawn npx' })
        for (let mk of [() => exitWith(0, sysErr()), () => {
            throw sysErr()
        }]) {
            logs.length = 0
            let r = await runIsolatedE2e({
                projRoot,
                testDir,
                spawnFn: (cmd, args) => (args[1].includes('e2e-b') ? exitWith(0) : mk()),
                log: (m) => logs.push(m),
            })
            assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-a.test.mjs', code: null }, { file: 'e2e-b.test.mjs', code: 0 }], failed: 1 })
            assert.strict.ok(logs.some((m) => m.includes('e2e-a.test.mjs 之行程起不來') && m.includes('ENOENT')))
        }
        await assert.rejects(runIsolatedE2e({
            projRoot,
            testDir,
            spawnFn: () => {
                throw new TypeError('The "args[2]" argument must be of type string')
            },
            log: () => {},
        }), TypeError)
    })

    it('[RI-O5] 未注入 spawnFn: 以真行程取得離開碼(被測之 mochaBin 為自寫腳本), 執行期間事件迴圈照常運作', async function() {
        this.timeout(60000)
        let projRoot = path.dirname(testDir)
        let fpBin = path.join(projRoot, 'exitMocha.mjs')
        fs.writeFileSync(fpBin, 'process.exit(process.argv[2].includes(\'e2e-b\') ? 3 : 0)\n')
        let ticks = 0
        let t = setInterval(() => {
            ticks++
        }, 1)
        try {
            let r = await runIsolatedE2e({ projRoot, testDir, mochaBin: fpBin, log: () => {} })
            assert.strict.deepStrictEqual(r, { results: [{ file: 'e2e-a.test.mjs', code: 0 }, { file: 'e2e-b.test.mjs', code: 3 }], failed: 1 })
            assert.strict.ok(ticks > 0, '執行期間計時器須照常觸發')
        }
        finally {
            clearInterval(t)
            fs.rmSync(fpBin, { force: true })
        }
    })

})
