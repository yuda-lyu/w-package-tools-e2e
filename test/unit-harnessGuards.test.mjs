import fs from 'fs'
import path from 'path'
import net from 'net'
import EventEmitter from 'events'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import createTempSettings from '../src/createTempSettings.mjs'
import runIsolatedE2e from '../src/runIsolatedE2e.mjs'
import checkPortFree, { waitPortsFree } from '../src/checkPortFree.mjs'
import assertTextSpec from '../src/assertTextSpec.mjs'
import pageHasText from '../src/pageHasText.mjs'
import probeHttp from '../src/probeHttp.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'


//測試輔助函數之輸入檢核與收尾(帳本 sgud/rule/rulebook_input.md R-TS-1～R-TS-3、R-TX-1、R-PF-1; rulebook_ready.md R-RI-6)


let fdTmp = fileURLToPath(new URL('./_tmp/harnessGuards/', import.meta.url))


describe('測試輔助函數之輸入檢核與收尾', function() {

    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    describe('createTempSettings', function() {

        let M_FORBID = { message: 'genTempSettings: invalid overrides: must be an object without the forbidden keys' }
        let M_PLAIN = { message: 'genTempSettings: invalid overrides: must be a plain object' }
        let tmpDir = path.join(fdTmp, 'out')
        let mk = (opt = {}, base = '{ serverPort: 11007, language: \'eng\' }') => {
            let basePath = path.join(fdTmp, 'base.json')
            fs.writeFileSync(basePath, base)
            return createTempSettings({ basePath, tmpDir, ...opt })
        }
        let listOut = () => (fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir) : [])

        it('[TG01] forbiddenKeys 於建立時複製: 其後清空或改動傳入之陣列, 保護照舊', function() {
            let keys = ['serverPort']
            let ts = mk({ forbiddenKeys: keys })
            keys.length = 0
            assert.throws(() => ts.genTempSettings({ serverPort: 1 }), M_FORBID)
            keys.push('language')
            assert.equal(JSON.parse(fs.readFileSync(ts.genTempSettings({ language: 'cht' }), 'utf8')).language, 'cht')
        })

        it('[TG02] 只看 overrides 之自有鍵: 保護鍵與原型上之名稱同名(constructor、toString)而未覆寫者不拒絕; 自有者拒絕', function() {
            let ts = mk({ forbiddenKeys: ['constructor', 'toString'] })
            assert.equal(JSON.parse(fs.readFileSync(ts.genTempSettings({ language: 'cht' }), 'utf8')).language, 'cht')
            assert.throws(() => ts.genTempSettings({ toString: 'x' }), M_FORBID)
            assert.throws(() => ts.genTempSettings(JSON.parse('{ "constructor": 1 }')), M_FORBID)
        })

        it('[TG03] overrides 須為一般物件: 未給為 {}; 其餘(null、字串、陣列、數字、函數、類別實例)拒絕且不寫檔', function() {
            let ts = mk()
            assert.deepEqual(JSON.parse(fs.readFileSync(ts.genTempSettings(), 'utf8')), { serverPort: 11007, language: 'eng' })
            assert.equal(listOut().length, 1)
            for (let bad of [null, 'abc', '', ['a'], [], 5, true, () => {}, new Date(0), new Map([['a', 1]])]) {
                assert.throws(() => ts.genTempSettings(bad), M_PLAIN, Object.prototype.toString.call(bad))
            }
            assert.equal(listOut().length, 1, '拒絕者不寫檔')
            assert.equal(ts.files().length, 1)
        })

        it('[TG04] 基底檔內容須為物件: 陣列、字串、數字、null 皆拒絕且不寫檔', function() {
            for (let base of ['[1, 2]', '\'abc\'', '5', 'null']) {
                assert.throws(() => mk({}, base).genTempSettings({}), { message: 'genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object' }, base)
            }
            assert.deepEqual(listOut(), [])
        })

        it('[TG05] prefix 須為單一檔名片段: 含路徑分隔、..、空字串、非字串者於建立時拒絕; 有效者照用且檔案落在 tmpDir', function() {
            for (let bad of ['../up', 'a/b', 'a\\b', '..', '', 5, {}, true]) {
                assert.throws(() => mk({ prefix: bad }), (err) => /^createTempSettings: invalid opt\.prefix: must be /.test(err.message) && !err.message.includes('up'), JSON.stringify(bad))
            }
            let p = mk({ prefix: 'case-7' }).genTempSettings({})
            assert.equal(path.dirname(p), tmpDir)
            assert.match(path.basename(p), new RegExp(`^case-7-${process.pid}-\\d+\\.json$`))
            for (let none of [undefined, null]) {
                assert.match(path.basename(mk({ prefix: none }).genTempSettings({})), new RegExp(`^settings-e2e-${process.pid}-\\d+\\.json$`))
            }
        })

        it('[TG06] forbiddenKeys 給了而非陣列(含類陣列物件、Set、字串)於建立時拒絕, 不退為不保護', function() {
            for (let bad of ['serverPort', 5, true, {}, { 0: 'serverPort', length: 1 }, new Set(['serverPort'])]) {
                assert.throws(() => mk({ forbiddenKeys: bad }), { message: 'createTempSettings: invalid opt.forbiddenKeys: must be an array' }, Object.prototype.toString.call(bad))
            }
            assert.deepEqual(listOut(), [])
        })

        //spec 句(JSDoc): 序號由同一行程內之全部產生器共用, 並以獨占方式建立(同名檔已存在者不覆寫, 取下一號), 故多個產生器可共用同一個 tmpDir; cleanup 只刪本產生器建立之檔案
        let read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

        it('[TG07] 同一行程之兩個產生器共用 tmpDir 與 prefix: 各得不同之檔與各自之內容, 其一 cleanup 不動另一者之檔', function() {
            let a = mk()
            let b = mk()
            let pa1 = a.genTempSettings({ language: 'a1' })
            let pb1 = b.genTempSettings({ language: 'b1' })
            let pb2 = b.genTempSettings({ language: 'b2' })
            let pa2 = a.genTempSettings({ language: 'a2' })
            assert.equal(new Set([pa1, pb1, pb2, pa2]).size, 4)
            assert.deepEqual([pa1, pb1, pb2, pa2].map((p) => read(p).language), ['a1', 'b1', 'b2', 'a2'])
            a.cleanupTempSettings()
            assert.deepEqual([pa1, pb1, pb2, pa2].map((p) => fs.existsSync(p)), [false, true, true, false])
            assert.deepEqual([a.files(), b.files()], [[], [pb1, pb2]])
            b.cleanupTempSettings()
            assert.equal(fs.existsSync(tmpDir), false, '最後一者清完即刪空資料夾')
        })

        it('[TG08] 下一號之檔已存在(他人所留)者不覆寫, 取其後第一個未用之號; cleanup 不刪該檔', function() {
            let ts = mk()
            let n = Number(/-(\d+)\.json$/.exec(ts.genTempSettings({}))[1])
            let nameOf = (k) => path.join(tmpDir, `settings-e2e-${process.pid}-${k}.json`)
            for (let k of [1, 2]) {
                fs.writeFileSync(nameOf(n + k), 'other')
            }
            let p = ts.genTempSettings({ language: 'cht' })
            assert.equal(p, nameOf(n + 3))
            assert.equal(read(p).language, 'cht')
            ts.cleanupTempSettings()
            assert.deepEqual(listOut().sort(), [n + 1, n + 2].map((k) => path.basename(nameOf(k))).sort())
            assert.deepEqual([n + 1, n + 2].map((k) => fs.readFileSync(nameOf(k), 'utf8')), ['other', 'other'])
        })

        it('[TG09] 寫不出(同名檔已存在以外之錯誤)者照拋原錯誤, 不另取號重試, 亦不計入自己所建之檔', function() {
            fs.writeFileSync(tmpDir, 'x') //tmpDir 為既有之檔案: 其下寫不出任何檔
            let ts = mk()
            assert.throws(() => ts.genTempSettings({}), (err) => err.code === 'ENOENT' || err.code === 'ENOTDIR')
            assert.deepEqual(ts.files(), [])
            assert.equal(fs.readFileSync(tmpDir, 'utf8'), 'x')
        })

        it('[TG10] 序號於模組載入時自 0 起、逐檔加 1(檔名同前版); 內容為縮排 2 格之純 JSON', async function() {
            //以查詢字串載入另一份模組實例: 本檔之模組已被前面各案取過號
            let fresh = (await import('../src/createTempSettings.mjs?fresh')).default
            let basePath = path.join(fdTmp, 'base.json')
            fs.writeFileSync(basePath, '{ serverPort: 11007, list: [1] }')
            let ts = fresh({ basePath, tmpDir })
            let ps = [ts.genTempSettings({ a: { b: 1 } }), ts.genTempSettings({})]
            assert.deepEqual(ps.map((p) => path.basename(p)), [0, 1].map((k) => `settings-e2e-${process.pid}-${k}.json`))
            assert.equal(fs.readFileSync(ps[0], 'utf8'), '{\n  "serverPort": 11007,\n  "list": [\n    1\n  ],\n  "a": {\n    "b": 1\n  }\n}')
            ts.cleanupTempSettings()
        })

        //spec 句(JSDoc): 基底設定檔讀不到或內容不合者以固定訊息拋錯(讀不到者帶原錯誤之 code, 不是 JSON5 者帶其列與欄), 訊息、堆疊與其他欄位皆不含路徑與檔案內容
        let M_READ = 'genTempSettings: failed to read the file of opt.basePath'
        let M_BASE = 'genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object'
        let caught = (fn) => {
            try {
                fn()
            }
            catch (err) {
                return err
            }
            return assert.fail('應拋錯')
        }
        //err 可見之全部文字: 訊息、堆疊首列、自有欄位(含不可列舉者; stack 之其餘列為呼叫位置, 不取)、cause
        let textOf = (err) => [err.message, err.stack.split('\n')[0], String(err), err.cause, ...Object.getOwnPropertyNames(err).filter((k) => k !== 'stack').map((k) => `${k}=${String(err[k])}`)].join('\n')

        it('[TG11] 基底檔讀不到(不存在、為資料夾、被占用): 固定訊息帶原錯誤之 code, 不含路徑, 不寫檔', function() {
            let lack = createTempSettings({ basePath: path.join(fdTmp, 'secret-name.json'), tmpDir })
            let errLack = caught(() => lack.genTempSettings({}))
            assert.deepEqual([errLack.message, errLack.code], [M_READ, 'ENOENT'])
            fs.mkdirSync(path.join(fdTmp, 'secret-folder'))
            let errDir = caught(() => createTempSettings({ basePath: path.join(fdTmp, 'secret-folder'), tmpDir }).genTempSettings({}))
            assert.deepEqual([errDir.message, errDir.code], [M_READ, 'EISDIR'])

            //被占用: 讀該檔時由替身拋 EBUSY(訊息與 path 欄位帶完整路徑, 同原生錯誤), 其他檔照原樣
            let ts = mk()
            let basePath = path.join(fdTmp, 'base.json')
            let org = fs.readFileSync
            let n = 0
            fs.readFileSync = function(fp, ...args) {
                if (path.resolve(String(fp)) === path.resolve(basePath)) {
                    n++
                    throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${fp}'`), { code: 'EBUSY', syscall: 'open', path: String(fp) })
                }
                return org.call(this, fp, ...args)
            }
            let errBusy
            try {
                errBusy = caught(() => ts.genTempSettings({}))
            }
            finally {
                fs.readFileSync = org
            }
            assert.ok(n > 0, '前提: 替身確被呼叫')
            assert.deepEqual([errBusy.message, errBusy.code], [M_READ, 'EBUSY'])

            for (let err of [errLack, errDir, errBusy]) {
                assert.ok(!/secret|harnessGuards|base\.json/.test(textOf(err)), '不含路徑')
            }
            assert.deepEqual(listOut(), [])
            ts.genTempSettings({}) //其後讀得到者照常產生
            assert.equal(listOut().length, 1)
        })

        it('[TG12] 基底檔不是 JSON5(含空檔): 與內容不是物件者同一固定訊息, 帶列與欄, 不含內容字元與路徑, 不寫檔', function() {
            for (let [base, line, col] of [['{ token: 鑰 }', 1, 10], ['{\n  a: 1,\n  b: §\n}', 3, 6], ['', 1, 1], ['{ "a": ', 1, 8]]) {
                let err = caught(() => mk({}, base).genTempSettings({}))
                assert.deepEqual([err.message, err.lineNumber, err.columnNumber], [M_BASE, line, col], JSON.stringify(base))
                assert.ok(!/[鑰§]|token|harnessGuards|base\.json/.test(textOf(err)), '不含內容與路徑')
            }
            //是 JSON5 而不是物件者沒有列與欄
            let err = caught(() => mk({}, '[1]').genTempSettings({}))
            assert.deepEqual([err.message, 'lineNumber' in err, 'columnNumber' in err], [M_BASE, false, false])
            assert.deepEqual(listOut(), [])
        })

    })

    describe('runIsolatedE2e 之 afterAll', function() {

        let exitWith = (code) => {
            let c = Object.assign(new EventEmitter(), { pid: 2147483646, exitCode: null, signalCode: null })
            setImmediate(() => {
                c.exitCode = code
                c.emit('exit', code, null)
            })
            return c
        }
        //跑兩檔; 回傳 { err, n: afterAll 之呼叫次數, logs, ran: 起過之檔數 }
        let run = async (over) => {
            let testDir = path.join(fdTmp, 'proj', 'test')
            fs.mkdirSync(testDir, { recursive: true })
            for (let f of ['e2e-a.test.mjs', 'e2e-b.test.mjs']) {
                fs.writeFileSync(path.join(testDir, f), '')
            }
            let r = { err: null, n: 0, logs: [], ran: 0 }
            let after = over.afterAll
            await runIsolatedE2e({
                projRoot: path.dirname(testDir),
                testDir,
                spawnFn: () => {
                    r.ran++
                    return exitWith(0)
                },
                log: (s) => r.logs.push(String(s)),
                ...over,
                afterAll: async () => {
                    r.n++
                    if (after) {
                        await after()
                    }
                },
            }).catch((err) => {
                r.err = err
            })
            return r
        }

        it('[IA01] beforeEachFile 拋錯(第一檔與第二檔): 以原錯誤拒絕, afterAll 恰執行一次', async function() {
            for (let at of ['e2e-a.test.mjs', 'e2e-b.test.mjs']) {
                let boom = new Error('backend not ready')
                let r = await run({
                    beforeEachFile: async (f) => {
                        if (f === at) {
                            throw boom
                        }
                    }
                })
                assert.ok(r.err === boom, at)
                assert.equal(r.n, 1, at)
                assert.equal(r.ran, at === 'e2e-a.test.mjs' ? 0 : 1, '其後之檔不跑')
                assert.ok(!r.logs.some((s) => s.includes('逐檔結果')), '提早結束不印逐檔結果')
            }
        })

        it('[IA02] spawnFn 拋出非作業系統之錯誤: 以原錯誤拒絕, afterAll 恰執行一次; 作業系統拒絕(帶 syscall)者記為失敗並續跑, 末尾執行一次', async function() {
            let boom = new TypeError('bad args')
            let r = await run({
                spawnFn: () => {
                    throw boom
                }
            })
            assert.ok(r.err === boom)
            assert.equal(r.n, 1)
            let r2 = await run({
                spawnFn: () => {
                    throw Object.assign(new Error('spawn E'), { syscall: 'spawn' })
                }
            })
            assert.equal(r2.err, null)
            assert.equal(r2.n, 1)
            assert.ok(r2.logs.some((s) => s.includes('2 個 e2e 檔失敗')))
        })

        it('[IA03] 提早結束後 afterAll 亦拋錯: 原錯誤優先, afterAll 之錯誤只記錄; 全部跑完者 afterAll 之錯誤照拋', async function() {
            let boom = new Error('first')
            let after = async () => {
                throw new Error('teardown failed')
            }
            let r = await run({
                beforeEachFile: () => {
                    throw boom
                },
                afterAll: after
            })
            assert.ok(r.err === boom)
            assert.equal(r.n, 1)
            assert.equal(r.logs.filter((s) => s.includes('teardown failed')).length, 1)
            let r2 = await run({ afterAll: after })
            assert.equal(r2.err && r2.err.message, 'teardown failed')
            assert.equal(r2.n, 1)
            assert.equal(r2.ran, 2)
        })

        it('[IA05] 提早結束後 afterAll 與輸出函數皆拋錯: 仍以原錯誤拒絕', async function() {
            let boom = new Error('first')
            let n = 0
            let r = await run({
                beforeEachFile: () => {
                    throw boom
                },
                afterAll: async () => {
                    throw new Error('teardown failed')
                },
                log: () => {
                    n++
                    throw new Error('log unavailable')
                },
            })
            assert.ok(r.err === boom, String(r.err))
            assert.deepEqual([r.n, n], [1, 1])
        })

        it('[IA04] 設定無效(一檔都未開始)者不執行 afterAll', async function() {
            let r = await run({ targets: ['none.test.mjs'] })
            assert.ok(/invalid opt\.targets/.test(r.err.message))
            assert.equal(r.n, 0)
        })

    })

    describe('checkPortFree、waitPortsFree 之參數', function() {

        let origCreate = net.createServer
        let binds = 0

        //試綁定替身: busy 為真則一律占用
        let install = (busy) => {
            binds = 0
            net.createServer = () => {
                let onError
                return {
                    once: (ev, fn) => {
                        onError = fn
                    },
                    listen: (o, cb) => {
                        binds++
                        setImmediate(() => (busy ? onError({ code: 'EADDRINUSE' }) : cb()))
                    },
                    close: (cb) => cb(),
                }
            }
        }

        afterEach(function() {
            net.createServer = origCreate
        })

        let BAD_PORTS = [0, '0', -1, 65536, 1.5, NaN, Infinity, 'abc', '', '0x10', null, undefined, true, {}, [8080]]

        it('[PF01] checkPortFree: 非 1 至 65535 之整數(含 0)拒絕, 且不綁定; 1、65535 與數字字串有效', async function() {
            install(false)
            for (let bad of BAD_PORTS) {
                await assert.rejects(checkPortFree(bad), { message: 'checkPortFree: invalid port: must be an integer from 1 to 65535' }, String(bad))
            }
            assert.equal(binds, 0)
            for (let ok of [1, 65535, '8080']) {
                assert.deepEqual(await checkPortFree(ok), { port: ok, free: true, host: '', code: '' })
            }
        })

        it('[PF02] waitPortsFree: 埠清單任一不合(含稀疏陣列、非陣列)即拒絕, 且不綁定; 空陣列回空陣列', async function() {
            install(false)
            let sparse = [8081]
            sparse[2] = 8082
            for (let bad of [...BAD_PORTS.map((p) => [8080, p]), sparse, undefined, null, 8080, '8080', { 0: 8080, length: 1 }]) {
                await assert.rejects(waitPortsFree(bad, 100), { message: 'waitPortsFree: invalid ports: must be an array of integers from 1 to 65535' })
            }
            assert.equal(binds, 0)
            assert.deepEqual(await waitPortsFree([], 100), [])
            assert.equal(binds, 0)
        })

        it('[PF03] waitPortsFree: timeoutMs 未給、NaN、Infinity、負數、非數字拒絕, 且不綁定(占用中亦不進入輪詢)', async function() {
            install(true)
            for (let bad of [undefined, null, NaN, Infinity, -1, 'abc', '', true, {}]) {
                await assert.rejects(waitPortsFree([8080], bad), { message: 'waitPortsFree: invalid timeoutMs: must be a non-negative number' }, String(bad))
            }
            await assert.rejects(waitPortsFree([], undefined), { message: 'waitPortsFree: invalid timeoutMs: must be a non-negative number' })
            assert.equal(binds, 0)
        })

        it('[PF04] waitPortsFree: timeoutMs 為 0(或 \'0\')只檢查一次, 回傳仍占用者', async function() {
            for (let zero of [0, '0']) {
                install(true)
                assert.deepEqual(await waitPortsFree([8080, 8081], zero), [8080, 8081].map((port) => ({ port, free: false, host: '127.0.0.1', code: 'EADDRINUSE' })))
                assert.equal(binds, 2)
                install(false)
                assert.deepEqual(await waitPortsFree([8080], zero), [])
            }
        })

        it('[PF05] waitPortsFree: 全部可用者檢查一次即回傳, 不等到上限; 占用者再查時只查仍占用之埠, 釋放後回空陣列', async function() {
            let ONE = 5 //一個可用之埠試綁定五種位址
            install(false)
            assert.deepEqual(await waitPortsFree([8080], 700), [])
            assert.equal(binds, ONE)
            install(false)
            let create = net.createServer
            let busyLeft = 1
            net.createServer = () => {
                let srv = create()
                let listen = srv.listen
                srv.listen = (o, cb) => {
                    if (o.port === 8081 && busyLeft > 0) {
                        busyLeft--
                        binds++
                        let onError = srv.onError
                        setImmediate(() => onError({ code: 'EADDRINUSE' }))
                        return
                    }
                    listen(o, cb)
                }
                srv.once = (ev, fn) => {
                    srv.onError = fn
                }
                return srv
            }
            assert.equal((await waitPortsFree([8080, 8081], 5000)).length, 0, '占用者釋放後才回傳')
            assert.equal(binds, ONE + 1 + ONE, '首輪: 可用者五次、占用者一次; 次輪只查占用者')
        })

        it('[PF06] waitPortsFree: 無占用者不睡即回傳; 經過時間恰為上限時即回傳, 不再多等一輪', async function() {
            //假時鐘: 每一次 300ms 之睡眠觸發時才前進 300(實際不等)
            let realNow = Date.now
            let realSet = globalThis.setTimeout
            let base = realNow()
            let slept = 0
            let start = 0
            Date.now = () => base + 300 * (slept - start)
            globalThis.setTimeout = function(f, ms, ...args) {
                if (ms !== 300) {
                    return realSet.call(this, f, ms, ...args)
                }
                return realSet.call(this, (...vs) => {
                    slept++
                    f(...vs)
                }, 0, ...args)
            }
            try {
                install(false)
                assert.deepEqual([await waitPortsFree([8080], 900), slept], [[], 0])
                install(true)
                for (let [ms, n] of [[300, 1], [301, 2], [600, 2]]) {
                    start = slept
                    let busy = await waitPortsFree([8080], ms)
                    assert.deepEqual([busy.map((v) => v.port), slept - start], [[8080], n], String(ms))
                }
            }
            finally {
                Date.now = realNow
                globalThis.setTimeout = realSet
            }
        })

    })

    describe('assertTextSpec、pageHasText 之期望文字', function() {

        //頁面替身: 計次, 一律回報含有
        let mkPage = () => {
            let page = { n: 0 }
            page.evaluate = async () => {
                page.n++
                return true
            }
            return page
        }
        let BAD = [undefined, null, '', 5, true, {}, [], ['a'], /a/]

        it('[TX01] 期望文字未給、為空字串或非字串即拋錯, 兩種 mode 皆然, 且不讀頁面', async function() {
            for (let mode of ['text', 'absentText']) {
                for (let bad of BAD) {
                    let page = mkPage()
                    await assert.rejects(assertTextSpec(page, { mode, value: bad }), { message: 'assertTextSpec: invalid spec.value: must be a non-empty string' })
                    assert.equal(page.n, 0)
                }
                let page = mkPage()
                await assert.rejects(assertTextSpec(page, { mode }), { message: 'assertTextSpec: invalid spec.value: must be a non-empty string' })
            }
            await assertTextSpec(mkPage(), { mode: 'text', value: '0' })
        })

        it('[TX02] pageHasText 同樣拒絕, 有效者回傳頁面之結果', async function() {
            for (let bad of BAD) {
                let page = mkPage()
                await assert.rejects(pageHasText(page, bad), { message: 'pageHasText: invalid text: must be a non-empty string' })
                assert.equal(page.n, 0)
            }
            assert.equal(await pageHasText(mkPage(), ' '), true, '空白字元為有效之查詢文字')
        })

        it('[TX03] 有效之期望文字: 依頁面之結果判定, 不符者拋斷言錯誤並附文字、標記與頁面文字', async function() {
            //依次回傳: 是否含有、頁面文字
            let mk = (has) => {
                let q = [has, '頁面 | 文字']
                return { evaluate: async () => q.shift() }
            }
            await assertTextSpec(mk(true), { mode: 'text', value: '甲' })
            await assertTextSpec(mk(false), { mode: 'absentText', value: '甲' })
            await assert.rejects(assertTextSpec(mk(false), { mode: 'text', value: '甲' }, { label: 'E2E-9' }), { name: 'AssertionError', message: '預期含 "甲" (E2E-9), 實際: 頁面 | 文字' })
            await assert.rejects(assertTextSpec(mk(true), { mode: 'absentText', value: '甲' }, { label: 'E2E-9' }), { name: 'AssertionError', message: '預期不含 "甲" (E2E-9), 但見到. 可見文字: 頁面 | 文字' })
        })

    })

    describe('probeHttp 之判斷函數於逾時後才拒絕', function() {

        it('[PL01] accept、identify 於逾時後才拒絕: 探測已回 false, 且不成為未處理之拒絕', async function() {
            let seen = []
            let on = (err) => seen.push(err)
            let prev = process.listeners('unhandledRejection')
            process.removeAllListeners('unhandledRejection')
            process.on('unhandledRejection', on)
            try {
                for (let key of ['accept', 'identify']) {
                    let release
                    let late = new Promise((resolve) => {
                        release = resolve
                    }).then(() => {
                        throw new Error(`late ${key}`)
                    })
                    let r = await probeHttp('http://127.0.0.1:1/', { timeoutMs: 20, fetchFn: async () => ({ status: 200, text: async () => 'x' }), [key]: () => late })
                    assert.equal(r, false, key)
                    release()
                    for (let i = 0; i < 5; i++) {
                        await new Promise((resolve) => setImmediate(resolve))
                    }
                    assert.deepEqual(seen, [], key)
                }
                //對照: 本判定法看得到真正未處理之拒絕
                Promise.reject(new Error('control'))
                for (let i = 0; i < 5 && seen.length === 0; i++) {
                    await new Promise((resolve) => setImmediate(resolve))
                }
                assert.deepEqual(seen.map((e) => e.message), ['control'])
            }
            finally {
                process.removeListener('unhandledRejection', on)
                for (let fn of prev) {
                    process.on('unhandledRejection', fn)
                }
            }
        })

    })

    describe('runShardedE2e 之 outDir', function() {

        it('[SO01] outDir 任一段以點或空白結尾、或為 Windows 保留裝置名者拒絕(只於 Windows), 先於任何寫入', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let root = path.join(fdTmp, 'root')
            fs.mkdirSync(root)
            //plan:true 只規劃、不建立任何東西: 未拒絕時亦不留下刪不掉之檔名
            let run = (name) => runShardedE2e({ root, plan: true, outDir: `${path.join(root, 'o')}/${name}`, log: () => {} })
            for (let bad of ['out.', 'out ', 'a./b', 'nul', 'x/con', '...']) {
                await assert.rejects(run(bad), { message: 'runShardedE2e: invalid opt.outDir: must not contain a name that is reserved on Windows or ends with a dot or space' }, JSON.stringify(bad))
            }
            //對照: 一般名稱(含點起首者)通過此檢核, 走到其後之「沒有測試檔」
            for (let ok of ['out', '..out', 'a.b/c']) {
                await assert.rejects(run(ok), (err) => !/outDir/.test(err.message), ok)
            }
            //workDir 不在此檢核之內(實例夾由本函數自己建立與刪除)
            await assert.rejects(runShardedE2e({ root, plan: true, workDir: `${path.join(root, 'w')}/w.`, log: () => {} }), (err) => !/workDir/.test(err.message))
            assert.deepEqual(fs.readdirSync(root), [])
        })

    })

})
