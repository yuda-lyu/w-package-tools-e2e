import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import assertTextSpec from '../src/assertTextSpec.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import createCdnLocal from '../src/createCdnLocal.mjs'
import createDirLock from '../src/createDirLock.mjs'
import createDistGuard from '../src/createDistGuard.mjs'
import findOrphanBaselines from '../src/findOrphanBaselines.mjs'
import genCdnManifest from '../src/genCdnManifest.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'
import loadCdnManifest from '../src/loadCdnManifest.mjs'
import rowBoxSel from '../src/rowBoxSel.mjs'


//規則帳本 sgud/rule/rulebook_message.md R-MSG-1(輸入無效之失敗訊息為 `invalid <名稱>: must be <種類描述>`, 英文、固定詞彙、不回顯輸入值; 2026-12-14 使用端之回饋)
//  本檔釘住「其他單元測試只以錯誤碼或正則比對、未逐字釘住」之各則訊息(逐條對照見帳本 §3); 各檔其餘訊息已由各自之單元測試以完整字串釘住
//  每案之無效輸入皆夾帶可辨識之值(如 'SECRET-VALUE'), 斷言訊息不含該值(V20)
let fdTmp = fileURLToPath(new URL('./_tmp/messageFormat/', import.meta.url))
let fdTools = fileURLToPath(new URL('../tools/', import.meta.url))
let VAL = 'SECRET-VALUE'
let EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
let MANIFEST = { schema: 1, files: { 'https://cdn.x.invalid/a.js': { sha256: EMPTY, size: 0 } } }
let n = 0
let dirOf = (name) => path.join(fdTmp, `${name}-${++n}`)

//斷言拋出之訊息逐字相同且不含輸入值; code 有給時一併比對
let msgIs = (message, code) => (err) => {
    assert.strictEqual(err.message, message)
    assert.ok(!err.message.includes(VAL), '訊息不得回顯輸入值')
    if (code !== undefined) {
        assert.strictEqual(err.code, code)
    }
    return true
}

//以子行程執行命令列工具, 回 { code, first }(first 為 stderr 之第一行)
let runTool = (tool, args) => {
    let r = spawnSync(process.execPath, [path.join(fdTools, tool), ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    return { code: r.status, first: String(r.stderr || '').split(/\r?\n/)[0] }
}


describe('unit-messageFormat: 輸入無效之失敗訊息(V19; 逐字釘住)', function() {

    before(function() {
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })


    it('[MF01] assertTextSpec: spec.mode 非 text／absentText(含未給 spec)拋固定訊息, 不回顯 mode 與 label', async function() {
        let M = 'assertTextSpec: invalid spec.mode: must be one of text, absentText'
        await assert.rejects(assertTextSpec(null, { mode: VAL }, { label: VAL }), msgIs(M))
        await assert.rejects(assertTextSpec(null, undefined), msgIs(M))
        await assert.rejects(assertTextSpec(null, null, { label: VAL }), msgIs(M))
    })

    it('[MF02] createBaselineGate: opt.cases 之項目無 name(物件缺 name、空字串)', function() {
        let M = 'createBaselineGate: invalid opt.cases: must be an array of case names or objects with a non-empty name'
        for (let bad of [[{}], [''], [{ name: '' }], ['ok', { stages: [VAL] }]]) {
            assert.throws(() => createBaselineGate({ langs: ['eng'], cases: bad, argv: ['node', 'x'], env: {}, log: () => {} }), msgIs(M), JSON.stringify(bad))
        }
    })

    it('[MF03] createBaselineGate: --names、--langs 之值解析後為空(只有逗號、空白)拋 non-empty comma-separated list; 缺值之訊息另見 [G..]', function() {
        for (let flag of ['--names', '--langs']) {
            for (let v of [',', ' , ', ',,']) {
                assert.throws(() => createBaselineGate({ langs: ['eng'], cases: ['A'], argv: ['node', 'x', flag, v], env: {}, log: () => {} }), msgIs(`invalid ${flag}: must be a non-empty comma-separated list`), `${flag} ${JSON.stringify(v)}`)
            }
        }
    })

    it('[MF04] createBaselineGate: --names 之階段圖鍵為多個(非只比對)案例所共有: 拋 stage key owned by exactly one case', function() {
        let cases = [{ name: 'A', stages: ['s1'] }, { name: 'B', stages: ['s1'] }]
        assert.throws(() => createBaselineGate({ langs: ['eng'], cases, argv: ['node', 'x', '--names', 's1'], env: {}, log: () => {} }), msgIs('invalid --names: must be a stage key owned by exactly one case'))
        //前提: 只有一個案例擁有該圖鍵時不拋錯(使上列之拋錯確由「多案例共有」而來)
        let one = [{ name: 'A', stages: ['s1'] }, { name: 'B', stages: ['s2'] }]
        assert.doesNotThrow(() => createBaselineGate({ langs: ['eng'], cases: one, argv: ['node', 'x', '--names', 's1'], env: {}, log: () => {} }))
    })

    it('[MF05] createCdnLocal: opt.manifest 未給(含 null、非物件之 opt)、清單內有正規化後相同而內容不同之網址、opt.cacheDir、opt.allow、routeLaunch 之 next、assertNoViolation 之 mark 無效', async function() {
        //opt.manifest 未給
        for (let o of [undefined, null, {}, 5, { manifest: null }]) {
            assert.throws(() => createCdnLocal(o), msgIs('createCdnLocal: invalid opt.manifest: must be a manifest object or a manifest file path', 'E_CDN_ARG'), String(o))
        }
        //正規化後相同(大小寫主機、預設埠)而內容不同: 一致者併為一項不拋錯
        let e = { sha256: EMPTY, size: 0 }
        let dup = (second) => ({ schema: 1, files: { 'https://CDN.x.invalid:443/a.js': e, 'https://cdn.x.invalid/a.js': second } })
        let M_DUP = 'createCdnLocal: invalid opt.manifest: must be a manifest without urls that are equal once normalized but differ in content'
        for (let second of [{ ...e, size: 2 }, { ...e, sha256: 'a'.repeat(64) }, { ...e, type: 'text/css' }]) {
            assert.throws(() => createCdnLocal({ manifest: dup(second), cacheDir: dirOf('dup') }), msgIs(M_DUP, 'E_CDN_MANIFEST'), JSON.stringify(second))
        }
        assert.doesNotThrow(() => createCdnLocal({ manifest: dup({ ...e }), cacheDir: dirOf('dup') }))
        //opt.cacheDir 給了而無效
        for (let bad of ['', 5, true, ['a'], {}]) {
            assert.throws(() => createCdnLocal({ manifest: MANIFEST, cacheDir: bad }), msgIs('createCdnLocal: invalid opt.cacheDir: must be a non-empty string', 'E_CDN_ARG'), String(bad))
        }
        assert.throws(() => createCdnLocal({ manifest: MANIFEST, cacheDir: 'a\0b' }), msgIs('createCdnLocal: invalid opt.cacheDir: must not contain a NUL character', 'E_CDN_ARG'), '含 NUL')
        //opt.allow 給了而無效
        for (let bad of ['x', 5, {}, [5], [/a/, 'b'], [null]]) {
            assert.throws(() => createCdnLocal({ manifest: MANIFEST, cacheDir: dirOf('allow'), allow: bad }), msgIs('createCdnLocal: invalid opt.allow: must be an array of RegExps or functions', 'E_CDN_ARG'), String(bad))
        }
        assert.doesNotThrow(() => createCdnLocal({ manifest: MANIFEST, cacheDir: dirOf('allow'), allow: [/a/, () => false] }))
        //routeLaunch 之 next、assertNoViolation 之 mark
        let cdn = createCdnLocal({ manifest: MANIFEST, cacheDir: dirOf('call') })
        for (let bad of [undefined, null, 5, 'x', {}]) {
            await assert.rejects(cdn.routeLaunch(bad), msgIs('createCdnLocal: invalid next: must be a function', 'E_CDN_ARG'), String(bad))
        }
        let other = createCdnLocal({ manifest: MANIFEST, cacheDir: dirOf('call') })
        let M_MARK = 'createCdnLocal: invalid mark: must be a value returned by violationMark() of this instance'
        for (let bad of ['x', 5, true, {}, { id: VAL, n: 0 }, { ...cdn.violationMark(), n: -1 }, { ...cdn.violationMark(), n: 1.5 }, other.violationMark()]) {
            assert.throws(() => cdn.assertNoViolation(bad), msgIs(M_MARK, 'E_CDN_ARG'), JSON.stringify(bad))
        }
        assert.doesNotThrow(() => cdn.assertNoViolation(cdn.violationMark()))
        assert.doesNotThrow(() => cdn.assertNoViolation())
    })

    it('[MF06] createDirLock: opt.lockDir 未給或非非空字串; createDistGuard.useBuild: buildDir 非非空字串(先 start 後才檢查)', function() {
        let M_LOCK = 'createDirLock: invalid opt.lockDir: must be a non-empty string'
        for (let args of [[], [undefined], [null], [{}], [{ lockDir: '' }], [{ lockDir: 5 }], [{ lockDir: null }], [{ lockDir: [VAL] }]]) {
            assert.throws(() => createDirLock(...args), msgIs(M_LOCK), JSON.stringify(args))
        }
        let proj = dirOf('dg')
        fs.mkdirSync(path.join(proj, 'dist'), { recursive: true })
        fs.writeFileSync(path.join(proj, 'dist', 'index.html'), 'x')
        let g = createDistGuard({ projRoot: proj, log: null })
        g.start()
        try {
            for (let bad of ['', undefined, null, 5, {}, [VAL]]) {
                assert.throws(() => g.useBuild(bad), msgIs('createDistGuard: invalid buildDir: must be a non-empty string'), String(bad))
            }
        }
        finally {
            g.restore()
        }
    })

    it('[MF07] findOrphanBaselines: opt.cases 非陣列、opt.langs 非空陣列、opt.pathOf 非函數(依序檢查)', function() {
        let f = (o) => () => findOrphanBaselines(o)
        for (let o of [undefined, {}, { cases: 'x' }, { cases: null, langs: ['eng'], pathOf: () => '' }]) {
            assert.throws(f(o), msgIs('findOrphanBaselines: invalid opt.cases: must be an array'), JSON.stringify(o))
        }
        for (let langs of [undefined, [], 'eng', null]) {
            assert.throws(f({ cases: [], langs, pathOf: () => '' }), msgIs('findOrphanBaselines: invalid opt.langs: must be a non-empty array'), JSON.stringify(langs))
        }
        for (let pathOf of [undefined, null, 'x', {}, 5]) {
            assert.throws(f({ cases: [], langs: ['eng'], pathOf }), msgIs('findOrphanBaselines: invalid opt.pathOf: must be a function'), String(pathOf))
        }
    })

    it('[MF08] genCdnManifest: opt.roots 為空物件／空陣列／非物件、含非 http(s) 網址或含空白與 #; loadCdnManifest: 空字串路徑', async function() {
        let M_EMPTY = 'genCdnManifest: invalid opt.roots: must be a non-empty object of key to url, or an array of urls'
        for (let o of [undefined, null, {}, { roots: undefined }, { roots: null }, { roots: {} }, { roots: [] }, { roots: 5 }, { roots: '' }]) {
            await assert.rejects(genCdnManifest(o), msgIs(M_EMPTY, 'E_CDN_GEN'), JSON.stringify(o))
        }
        let M_URL = 'genCdnManifest: invalid opt.roots: must contain only http(s) urls without whitespace or #'
        for (let roots of [{ a: 'ftp://x.invalid/a.js' }, { a: `https://x.invalid/${VAL} a.js` }, { a: 'https://x.invalid/a.js#h' }, { a: 5 }, [`https://x.invalid/${VAL}\n`], ['not a url']]) {
            await assert.rejects(genCdnManifest({ roots }), msgIs(M_URL, 'E_CDN_GEN'), JSON.stringify(roots))
        }
        assert.throws(() => loadCdnManifest(''), msgIs('loadCdnManifest: invalid input: must be a non-empty manifest file path', 'E_CDN_MANIFEST'))
    })

    it('[MF09] itemsUnionBox: opt.graphicAreas 為空字串、空白、非字串或其陣列; rowBoxSel: opt.order 含未知之區段', function() {
        let M_AREA = 'itemsUnionBox: invalid opt.graphicAreas: must be a non-empty selector string or an array of non-empty selector strings'
        for (let bad of ['', '  ', 5, true, [''], ['#a', ' '], [5], [VAL, 7], {}]) {
            assert.throws(() => itemsUnionBox('#t', { graphicAreas: bad }), msgIs(M_AREA), JSON.stringify(bad))
        }
        //前提: 無效值以外(未給、null、false、非空字串、其陣列)不拋錯
        for (let ok of [undefined, null, false, '#a', ['#a', '#b']]) {
            assert.doesNotThrow(() => itemsUnionBox('#t', { graphicAreas: ok }), JSON.stringify(ok))
        }
        //itemSel 為空字串、空白、空陣列、非字串之物件(非 Locator)、未給
        for (let bad of ['', '  ', [], [''], undefined, null, 5, {}, { evaluateAll: VAL }]) {
            assert.throws(() => itemsUnionBox(bad), msgIs('itemsUnionBox: invalid itemSel: must be a non-empty selector string, an array of selector strings or a Locator'), JSON.stringify(bad))
        }
        for (let order of [['right'], ['pinned-left', VAL], [5]]) {
            assert.throws(() => rowBoxSel(1, { order }), msgIs('rowBoxSel: invalid opt.order: must be an array of pinned-left or center'), JSON.stringify(order))
        }
    })

    it('[MF10] loadCdnManifest: files 內有無效項時訊息為固定詞彙(不含網址); 診斷用之 err.url 為只留來源與路徑之網址(查詢與帳密不外露), 此即訊息不回顯而仍可定位之途', function() {
        let M = 'loadCdnManifest: invalid input.files: must be an object of http(s) url to { sha256 of 64 hex digits, size of a non-negative integer, optional type of 1 to 200 printable ASCII characters }'
        for (let [u, masked] of [
            [`https://cdn.x.invalid/a.js?token=${VAL}`, 'https://cdn.x.invalid/a.js'],
            ['https://user:pass@cdn.x.invalid/b.js', 'https://cdn.x.invalid/b.js'],
        ]) {
            assert.throws(() => loadCdnManifest({ schema: 1, files: { [u]: { sha256: 'bad', size: 1 } } }), (err) => {
                assert.strictEqual(err.message, M)
                assert.strictEqual(err.code, 'E_CDN_MANIFEST')
                assert.strictEqual(err.url, masked)
                assert.ok(!err.message.includes(VAL) && !err.message.includes('user:pass'), '訊息不得含網址之祕密')
                return true
            }, u)
        }
    })

    it('[MF11] createBaselineGate: --names 命中只比對案例(其宣告之共用圖鍵、或未宣告 stages 時以編號相符)拋 compare-only 訊息; 現況:共用圖鍵之精確比對優先於案例名(生產案例未宣告 stages 而與只比對案例共用其名稱時, 點名該名稱被拒, 見報告〈需你決定〉)', function() {
        let M = 'invalid --names: must not select compare-only cases (they produce no images)'
        let gate = (cases, names) => () => createBaselineGate({ langs: ['eng'], cases, argv: ['node', 'x', '--names', names], env: {}, log: () => {} })
        //① 精確圖鍵: 只比對案例之 stages 含該名稱, 生產案例未宣告 stages
        let c1 = [{ name: 'E2E-004-no-token' }, { name: 'E2E-006-expired', stages: ['E2E-004-no-token'], compareOnly: true }]
        assert.throws(gate(c1, 'E2E-004-no-token'), msgIs(M))
        //前提: 生產案例宣告 stages 時選得到(不拋錯), 使上列之拋錯確由「只命中只比對案例」而來
        let c1b = [{ name: 'E2E-004-no-token', stages: ['E2E-004-no-token'] }, { name: 'E2E-006-expired', stages: ['E2E-004-no-token'], compareOnly: true }]
        assert.doesNotThrow(gate(c1b, 'E2E-004-no-token'))
        //④ 編號相符: 只比對案例未宣告 stages, 點名之字不與案例名成邊界而編號相同
        let c2 = [{ name: 'E2E-002-a' }, { name: 'E2E-015-login-again', compareOnly: true }]
        assert.throws(gate(c2, 'E2E-015-zzz'), msgIs(M))
        //前提: 同寫法於一般案例選得到(不拋錯)
        assert.doesNotThrow(gate([{ name: 'E2E-002-a' }, { name: 'E2E-015-login-again' }], 'E2E-015-zzz'))
    })

    it('[MF12] tools/reviewPending.mjs: --max-diff 非非負整數、未知旗標(列出允許之旗標, 不回顯該字)、缺值; 離開碼 2, 訊息於 stderr 第一行', function() {
        for (let v of ['x', '-1', '1.5', '']) {
            let r = runTool('reviewPending.mjs', ['--max-diff', v])
            assert.deepStrictEqual(r, { code: 2, first: 'invalid --max-diff: must be a non-negative integer' }, JSON.stringify(v))
        }
        //缺值: 其後無引數、或其後為另一旗標
        for (let args of [['--max-diff'], ['--max-diff', '--json']]) {
            assert.deepStrictEqual(runTool('reviewPending.mjs', args), { code: 2, first: 'invalid --max-diff: must be followed by a value' }, JSON.stringify(args))
        }
        let r = runTool('reviewPending.mjs', [`--${VAL}`])
        assert.deepStrictEqual(r, { code: 2, first: 'invalid argument: must be one of --pending, --since, --root, --max-diff, --crops, --json, --accept, --dry-run' })
        assert.ok(!r.first.includes(VAL))
        assert.deepStrictEqual(runTool('reviewPending.mjs', ['--pending']), { code: 2, first: 'invalid --pending: must be followed by a value' })
    })

    it('[MF13] tools/shardE2e.mjs: --durations 非 JSON、未知旗標(不回顯該字)、旗標缺值; 離開碼 2, 訊息於 stderr 第一行', function() {
        assert.deepStrictEqual(runTool('shardE2e.mjs', ['--durations', `{${VAL}`]), { code: 2, first: 'invalid --durations: must be a JSON object' })
        let r = runTool('shardE2e.mjs', [`--${VAL}`])
        assert.deepStrictEqual(r, { code: 2, first: 'invalid argument: must be one of the options in usage' })
        assert.ok(!r.first.includes(VAL))
        assert.deepStrictEqual(runTool('shardE2e.mjs', ['--root']), { code: 2, first: 'invalid --root: must be followed by a value' })
    })

    it('[MF13b] tools/shardE2e.mjs: --durations 須為 JSON 物件(數字、字串、陣列、null、布林亦拒, 修前靜默當 {}); 物件照常; 以 --plan 與專屬根目錄執行, 不起任何行程', function() {
        //spec 句(使用端之回饋): 給了而非物件即報錯, 不靜默視為未給(輸入錯誤須讓使用者看見)
        let root = dirOf('shard-durations')
        fs.mkdirSync(path.join(root, 'test'), { recursive: true })
        fs.writeFileSync(path.join(root, 'test', 'e2e-a.test.mjs'), 'describe(\'x\', function() {})\n')
        for (let v of ['5', '1.5', '0', '"x"', '""', '[1,2]', '[]', 'null', 'true', 'false']) {
            assert.deepStrictEqual(runTool('shardE2e.mjs', ['--plan', '--root', root, '--durations', v]), { code: 2, first: 'invalid --durations: must be a JSON object' }, v)
        }
        for (let v of ['{}', '{"e2e-a.test.mjs":4}']) {
            assert.deepStrictEqual(runTool('shardE2e.mjs', ['--plan', '--root', root, '--ports', '8080', '--durations', v]), { code: 0, first: '' }, v)
        }
    })

})
