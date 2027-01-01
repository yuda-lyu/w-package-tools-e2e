import fs from 'fs'
import http from 'http'
import path from 'path'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import genCdnManifest from '../src/genCdnManifest.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import loadCdnManifest from '../src/loadCdnManifest.mjs'
import captureStable from '../src/captureStable.mjs'
import { maskUrl, maskUrlText } from '../src/urlMaskKit.mjs'
import { HOST, mkBrowser, mkReq, mkRoute, realFetch, sha, startServer } from './tools/cdnLocalFixture.mjs'
import { leakForms } from './tools/leakForms.mjs'


//交給使用端之網址只留來源與路徑(規格 sgud/rule/rulebook_cdn.md R-CL-URL): 清單產生、清單檢核、本地副本三處之錯誤、事件、違規紀錄與下載紀錄檔, 及截圖前樣式表未就緒之訊息皆同;
//  查詢值與帳密於 util.inspect、JSON、message、stack 皆查不到(原字串與百分比編碼), 主機與路徑仍可辨認。伺服器只綁 127.0.0.1


let fdTmp = fileURLToPath(new URL('./_tmp/urlMask/', import.meta.url))
let seq = 0
let dirOf = () => path.join(fdTmp, `c${seq++}`)

//假權杖: 含須編碼之字元; 參數名一者在憑證名稱之內(sig), 一者不在(pq)
let T1 = 'Zx9/Qm+7Lk=Wv2'
let T2 = 'Hy6Tn4Rb8Kd'
let PW = 'Vb3:Gf/8Jm'
let UK = 'Uk5Pw7Sd2Lc'
let MARKS = [T1, T2, PW, UK]
let QS = `sig=${encodeURIComponent(T1)}&pq=${T2}`
let noLeak = (v, what) => assert.deepEqual(leakForms(v, MARKS), [], what)


//沒有服務之本機埠(取得後即關閉)
async function deadPort() {
    let s = http.createServer()
    await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve))
    let { port } = s.address()
    await new Promise((resolve) => s.close(resolve))
    return port
}

let catchOf = (pm) => pm.then(() => null, (e) => e)


describe('網址之遮蔽', function() {
    let srv = null
    let port = 0
    let scenes = []

    before(async function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        srv = await startServer({})
        port = await deadPort()
        let hostOf = (s) => s.replace(/^http:\/\//, '')
        //[說明, 網址, 遮後之網址, 訊息須含, fetch(未給為原生)]
        scenes = [
            ['404', `${srv.baseUrl}/p/a.js?${QS}`, `${srv.baseUrl}/p/a.js`, /404/],
            ['連線被拒', `http://127.0.0.1:${port}/p/a.js?${QS}`, `http://127.0.0.1:${port}/p/a.js`, /./],
            ['帳號與密碼', `http://usr:${encodeURIComponent(PW)}@${hostOf(srv.baseUrl)}/p/a.js?${QS}`, `${srv.baseUrl}/p/a.js`, /./],
            ['只有帳號', `http://${UK}@${hostOf(srv.baseUrl)}/p/a.js`, `${srv.baseUrl}/p/a.js`, /./],
            ['底層訊息帶完整網址、單獨之值與其編碼', `${HOST}/npm/x@1.2.3/a.js?${QS}`, `${HOST}/npm/x@1.2.3/a.js`, /boom for https:\/\/cdn\.fixture\.invalid\/npm\/x@1\.2\.3\/a\.js.* cdn\.fixture\.invalid:443/, async (u) => {
                throw new Error(`boom for ${u} (${T1}|${encodeURIComponent(T1)}|${T2}) at cdn.fixture.invalid:443`)
            }],
            ['底層訊息帶另一網址(轉址)', `${HOST}/p/a.js?pq=${T2}`, `${HOST}/p/a.js`, /https:\/\/other\.fixture\.invalid\/r\/b\.js/, async () => {
                throw new Error(`redirected to https://${UK}@other.fixture.invalid/r/b.js?x=${encodeURIComponent(T1)}`)
            }],
        ]
    })

    after(async function() {
        await srv.close()
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(path.resolve(fdTmp))
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    it('[UM-01] genCdnManifest 下載失敗: 訊息與 url 只留來源與路徑, 底層訊息內單獨出現之查詢值與帳密亦遮; 原因仍在訊息內', async function() {
        for (let [what, url, masked, re, fetch] of scenes) {
            let err = await catchOf(genCdnManifest({ roots: { a: url }, ...(fetch ? { fetch } : {}), maxAttempts: 1, retryDelayMs: 0 }))
            assert.equal(err && err.code, 'E_CDN_GEN', what)
            noLeak(err, what)
            assert.equal(err.url, masked, what)
            assert.ok(err.message.startsWith(`genCdnManifest: 下載失敗 ${masked}: `), `${what}: ${err.message}`)
            let detail = err.message.slice(`genCdnManifest: 下載失敗 ${masked}: `.length)
            assert.match(detail, re, what)
            assert.doesNotMatch(detail, /^\w*Error: /, `${what}: 只取訊息, 不含錯誤類型`)
        }
    })

    it('[UM-02] genCdnManifest 無法解析之網址: 不帶出查詢值與帳密, 以 (invalid-url) 表示', async function() {
        for (let url of [`https://usr:${encodeURIComponent(PW)}@/a.js?${QS}`, `https://h.fixture.invalid:99999/a.js?${QS}`]) {
            let err = await catchOf(genCdnManifest({ roots: { a: url }, maxAttempts: 1, retryDelayMs: 0 }))
            assert.equal(err && err.code, 'E_CDN_GEN')
            noLeak(err, url)
            assert.equal(err.url, '(invalid-url)')
        }
    })

    it('[UM-03] genCdnManifest 未列入 roots 之絕對網址: 訊息與 urls 只留來源與路徑', async function() {
        let body = Buffer.from(`import 'https://cdn.fixture.invalid/y/abs.mjs?${QS}'\n`)
        let err = await catchOf(genCdnManifest({ roots: { a: `${HOST}/x/a.mjs` }, fetch: async () => new Response(body), retryDelayMs: 0 }))
        assert.equal(err && err.code, 'E_CDN_GEN')
        noLeak(err)
        assert.deepEqual(err.urls, ['https://cdn.fixture.invalid/y/abs.mjs'])
        assert.match(err.message, /: https:\/\/cdn\.fixture\.invalid\/y\/abs\.mjs$/)

        //逾 5 個者訊息只列前 5 個, urls 全列
        let us = [1, 2, 3, 4, 5, 6].map((k) => `https://cdn.fixture.invalid/y/m${k}.mjs`)
        let many = Buffer.from(us.map((u) => `import '${u}?${QS}'\n`).join(''))
        let e6 = await catchOf(genCdnManifest({ roots: { a: `${HOST}/x/a.mjs` }, fetch: async () => new Response(many), retryDelayMs: 0 }))
        assert.deepEqual(e6.urls, us)
        assert.ok(e6.message.endsWith(`: ${us.slice(0, 5).join(', ')}`), e6.message)
    })

    it('[UM-04] createCdnLocal 下載失敗: 訊息與 cdnUrl 同一形式', async function() {
        let body = Buffer.from('x=1')
        for (let [what, url, masked, re, fetch] of scenes) {
            let manifest = { schema: 1, files: { [url]: { sha256: sha(body), size: body.length } } }
            let cdn = createCdnLocal({ manifest, cacheDir: dirOf(), fetch: fetch || realFetch, maxAttempts: 1, retryDelayMs: 0 })
            let err = await catchOf(cdn.ensure())
            assert.ok(err instanceof Error, what)
            noLeak(err, what)
            assert.equal(err.cdnUrl, masked, what)
            assert.ok(err.message.startsWith(`createCdnLocal: 本地副本取得失敗: ${masked} → `), `${what}: ${err.message}`)
            assert.match(err.message.slice(`createCdnLocal: 本地副本取得失敗: ${masked} → `.length), re, what)
        }
    })

    it('[UM-05] createCdnLocal 離線缺檔、本機來源、未列入清單之 fileOf: missing[].url、cdnUrl 與訊息', async function() {
        let url = `https://usr:${encodeURIComponent(PW)}@cdn.fixture.invalid/p/a.js?${QS}`
        let masked = 'https://cdn.fixture.invalid/p/a.js'
        let body = Buffer.from('x=1')
        let manifest = { schema: 1, files: { [url]: { sha256: sha(body), size: body.length } } }
        let e1 = await catchOf(createCdnLocal({ manifest, cacheDir: dirOf(), offline: true }).ensure())
        assert.equal(e1.code, 'E_CDN_OFFLINE_MISSING')
        noLeak(e1)
        assert.deepEqual(e1.missing.map((m) => m.url), [masked])
        for (let [fp, reason] of [[path.join(fdTmp, 'nope.js'), 'missing'], [fdTmp, 'not-file']]) {
            let e2 = await catchOf(createCdnLocal({ manifest, cacheDir: dirOf(), sources: { [url]: fp } }).ensure())
            assert.deepEqual([e2.code, e2.reason, e2.cdnUrl], ['E_CDN_SOURCE', reason, masked])
            noLeak(e2)
            assert.ok(e2.message.endsWith(`: ${masked}`), e2.message)
        }
        let cdn = createCdnLocal({ manifest, cacheDir: dirOf() })
        assert.throws(() => cdn.fileOf(`https://o.fixture.invalid/q.js?${QS}`), { code: 'E_CDN_EXTERNAL', message: 'createCdnLocal: 未列入 CDN 本地對照表: https://o.fixture.invalid/q.js' })
        assert.throws(() => cdn.fileOf(`https://o.fixture.invalid:99999/q.js?${QS}`), { message: 'createCdnLocal: 未列入 CDN 本地對照表: (invalid-url)' })
    })

    it('[UM-06] createCdnLocal 成功路徑: 下載紀錄檔與 downloaded、served 事件同一形式; 供應仍依完整網址(查詢不同者為不同項目)', async function() {
        let a = Buffer.from('va=1')
        let b = Buffer.from('vb=22')
        let ua = `${HOST}/p/a.js?v=${T2}`
        let ub = `${HOST}/p/a.js?v=${encodeURIComponent(T1)}`
        let site = await startServer({ [`/p/a.js?v=${T2}`]: a, [`/p/a.js?v=${encodeURIComponent(T1)}`]: b })
        try {
            let events = []
            let manifest = { schema: 1, files: { [ua]: { sha256: sha(a), size: a.length }, [ub]: { sha256: sha(b), size: b.length } } }
            let cdn = createCdnLocal({ manifest, cacheDir: dirOf(), fetch: site.fetch, onTrace: (e) => events.push(e) })
            await cdn.ensure()
            let restore = cdn.patchFetch()
            try {
                assert.equal(await (await fetch(ua)).text(), 'va=1')
                assert.equal(await (await fetch(ub)).text(), 'vb=22')
            }
            finally {
                restore()
            }
            let br = mkBrowser()
            let ctx = await br.newContext()
            await cdn.routeBrowser(br)
            let r = mkRoute(ub)
            await ctx.routes[0][1](r)
            assert.equal(r.calls[0][0], 'fulfill')
            assert.equal(r.calls[0][1].body.toString(), 'vb=22')
            let got = events.filter((e) => e.url !== undefined).map((e) => [e.type, e.url])
            assert.deepEqual(got.map((e) => e[0]).sort(), ['downloaded', 'downloaded', 'served', 'served', 'served'])
            assert.deepEqual([...new Set(got.map((e) => e[1]))], [`${HOST}/p/a.js`])
            noLeak(events)
            let log = fs.readFileSync(cdn.journalFp, 'utf8').trim().split('\n').map((s) => JSON.parse(s))
            assert.deepEqual(log.map((x) => x.url), [`${HOST}/p/a.js`, `${HOST}/p/a.js`])
            assert.deepEqual(log.map((x) => x.sha256).sort(), [sha(a), sha(b)].sort())
            noLeak(log)
        }
        finally {
            await site.close()
        }
    })

    it('[UM-07] createCdnLocal 違規: 紀錄、事件、assertNoViolation 與 Node 端 fetch 之錯誤同一形式(含 WebSocket)', async function() {
        let events = []
        let body = Buffer.from('x=1')
        let inUrl = `${HOST}/p/in.js?${QS}`
        let manifest = { schema: 1, files: { [inUrl]: { sha256: sha(body), size: body.length } } }
        let cdn = createCdnLocal({ manifest, cacheDir: dirOf(), offline: true, onTrace: (e) => events.push(e) })
        let restore = cdn.patchFetch()
        try {
            let e1 = await catchOf(fetch(`https://o.fixture.invalid/q.js?${QS}`))
            assert.equal(e1.code, 'E_CDN_EXTERNAL')
            assert.ok(e1.message.endsWith(': https://o.fixture.invalid/q.js'), e1.message)
            noLeak(e1)
            let e2 = await catchOf(fetch(inUrl)) //清單內而本地副本不可用(離線缺檔), 原錯誤置於 cause
            assert.equal(e2.code, 'E_CDN_UNAVAILABLE')
            assert.ok(e2.message.endsWith(`: ${HOST}/p/in.js`), e2.message)
            noLeak(e2)
        }
        finally {
            restore()
        }
        let br = mkBrowser()
        let ctx = await br.newContext()
        await cdn.routeBrowser(br, { failOnClose: false })
        let u = `https://usr:${encodeURIComponent(PW)}@o.fixture.invalid/w.js?${QS}`
        await ctx.routes[0][1](mkRoute(u, mkReq(u)))
        await ctx.wsRoutes[0][1]({ url: () => `wss://${UK}@o.fixture.invalid/sock?${QS}`, close: async () => {} })
        assert.deepEqual(cdn.getViolations().map((v) => v.url), ['https://o.fixture.invalid/q.js', `${HOST}/p/in.js`, 'https://o.fixture.invalid/w.js', 'wss://o.fixture.invalid/sock'])
        assert.deepEqual(events.filter((e) => e.type === 'violation').map((e) => e.url), cdn.getViolations().map((v) => v.url))
        noLeak(cdn.getViolations())
        noLeak(events)
        assert.throws(() => cdn.assertNoViolation(), (err) => {
            noLeak(err)
            return err.code === 'E_CDN_EXTERNAL' && /https:\/\/o\.fixture\.invalid\/w\.js/.test(err.message)
        })
    })

    it('[UM-08] loadCdnManifest 不合法之項目: url 指出是哪一項而不帶查詢值與帳密; 沒有查詢、片段與帳密段者原樣', function() {
        let good = { sha256: 'a'.repeat(64), size: 1 }
        for (let [u, e, want] of [
            [`https://usr:${encodeURIComponent(PW)}@h.fixture.invalid/a.js?${QS}`, { ...good, size: -1 }, 'https://h.fixture.invalid/a.js'],
            [`https://h.fixture.invalid:99999/a.js?${QS}`, good, '(invalid-url)'],
            ['./a.js', good, './a.js'],
            ['https://h.fixture.invalid/npm/x@1.0.0/a.js', { ...good, size: -1 }, 'https://h.fixture.invalid/npm/x@1.0.0/a.js'],
        ]) {
            assert.throws(() => loadCdnManifest({ schema: 1, files: { [u]: e } }), (err) => {
                noLeak(err, u)
                assert.equal(err.url, want)
                return err.code === 'E_CDN_MANIFEST'
            })
        }
    })

    it('[UM-09] maskUrl: 有查詢、片段或帳密段者只留來源與路徑, 沒有者原樣; ws、wss 比照; 非字串先轉字串', function() {
        for (let [u, want] of [
            ['https://h.x/a/b.js?k=1#f', 'https://h.x/a/b.js'],
            ['https://h.x/a/b.js#f', 'https://h.x/a/b.js'],
            ['https://u:p@h.x:8443/a', 'https://h.x:8443/a'],
            ['https://H.x/A b', 'https://H.x/A b'],
            ['https://h.x/npm/@s/p@1.0.0/i.js', 'https://h.x/npm/@s/p@1.0.0/i.js'],
            ['ws://h.x/s?k=1', 'ws://h.x/s'],
            ['WSS://u@h.x:9000/s', 'wss://h.x:9000/s'],
            ['wss://h.x/s', 'wss://h.x/s'],
            ['ftp://u:p@h.x/s', 'ftp:'],
            ['a.js?k=1', '(invalid-url)'],
            ['', ''],
            [new URL('https://h.x/a?k=1'), 'https://h.x/a'],
        ]) {
            assert.equal(maskUrl(u), want, String(u))
        }
    })

    it('[UM-10] maskUrlText: 文字內之網址只留來源與路徑, 該網址之查詢值與帳密單獨出現亦遮; 主機與路徑、無關之文字不變', function() {
        let u = `https://usr:${encodeURIComponent(PW)}@h.fixture.invalid:8443/a/b.js?${QS}`
        for (let [t, want] of [
            [`get ${u} failed`, 'get https://h.fixture.invalid:8443/a/b.js failed'],
            [`"${u}", 'https://o.x/c?d=1'`, '"https://h.fixture.invalid:8443/a/b.js", \'https://o.x/c\''],
            [`v ${T1} ${encodeURIComponent(T1)} ${T2} ${PW}`, 'v *** *** *** ***'],
            ['connect ECONNREFUSED h.fixture.invalid:8443 /a/b.js', 'connect ECONNREFUSED h.fixture.invalid:8443 /a/b.js'],
            ['https://h.fixture.invalid/npm/x@1.0.0/a.js ok', 'https://h.fixture.invalid/npm/x@1.0.0/a.js ok'],
        ]) {
            assert.equal(maskUrlText(t, u), want)
        }
        assert.equal(maskUrlText(`a ${UK} b`, `https://${UK}@h.fixture.invalid/a`), 'a *** b')
        assert.equal(maskUrlText('a k9%40x2 k9@x2 b', 'https://k9%40x2@h.fixture.invalid/a'), 'a *** *** b', '編碼形與解碼形')
        assert.equal(maskUrlText('a k9%zzx2 b', 'https://k9%zzx2@h.fixture.invalid/a'), 'a *** b', '無法解碼之帳號')
        assert.equal(maskUrlText('login k9x2 rejected', 'https://k9x2:pw77@h.fixture.invalid/a'), 'login k9x2 rejected', '有密碼者, 單獨之帳號不是憑證')
        assert.equal(maskUrlText(undefined, 'https://h.x/a'), 'undefined')
        assert.equal(maskUrlText(`get ${u} ${T2}`), `get https://h.fixture.invalid:8443/a/b.js ${T2}`, '未給網址者只處置文字內之網址')
    })

    it('[UM-11] captureStable 樣式表未就緒: 拋錯與告警內之網址只留來源與路徑, 載入中與載入失敗者皆同, 仍可辨認是哪一個檔', async function() {
        let page = { mouse: { move: async () => {} }, waitForTimeout: async () => {}, evaluate: async () => [], screenshot: async () => Buffer.from('x') }
        let ok = 'https://h.fixture.invalid/ok.css'
        let list = [`https://usr:${encodeURIComponent(PW)}@h.fixture.invalid:8443/css/a.css?${QS}`, `https://${UK}@h.fixture.invalid/b.css`, `https://${UK}:${PW}@/c.css?${QS}`, ok]
        let want = `https://h.fixture.invalid:8443/css/a.css, https://h.fixture.invalid/b.css, (invalid-url), ${ok}`
        for (let [st, text] of [
            [{ pending: list, failed: [] }, `逾時 7ms 仍載入中 4 個: ${want}; 載入失敗 0 個`],
            [{ pending: [], failed: list }, `逾時 7ms 仍載入中 0 個; 載入失敗 4 個: ${want}`],
            [{ pending: [list[0]], failed: [ok] }, `逾時 7ms 仍載入中 1 個: https://h.fixture.invalid:8443/css/a.css; 載入失敗 1 個: ${ok}`],
        ]) {
            let opt = { waitStylesFn: async () => st, styleTimeoutMs: 7, freezeSvg: false }
            let err = await catchOf(captureStable(page, { ...opt, strict: true }))
            assert.equal(err.message, `captureStable: 樣式表未就緒(${text}) (regen 拒絕寫入樣式表未載入之畫面)`)
            noLeak(err, text)
            let warns = []
            let org = console.warn
            console.warn = (...a) => warns.push(a)
            try {
                await captureStable(page, { ...opt, strict: false })
            }
            finally {
                console.warn = org
            }
            assert.deepEqual(warns, [[`[style-not-ready] captureStable: 樣式表未就緒(${text})`]])
        }
    })

})
