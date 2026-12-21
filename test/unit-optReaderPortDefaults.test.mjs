import fs from 'fs'
import path from 'path'
import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import reserveE2ePorts, { createE2ePortClaimer, assertE2eBasePort } from '../src/reserveE2ePorts.mjs'


//補充 unit-optReaderPortShard: reserveE2ePorts、createE2ePortClaimer、assertE2eBasePort 之預設值、警告用語(opt.funLog)與 env 取用之釘死(變異驗證之存活者補案)
//  全程以注入之偵測與替身進行, 不起行程、不連網; 預約檔落 ./test/_tmp/optReaderPortDefaults, 測完刪除


let fdRoot = path.resolve('./test/_tmp/optReaderPortDefaults')
let cnt = 0
let handles = []
let mkDir = () => {
    let d = path.join(fdRoot, `c${++cnt}`)
    fs.mkdirSync(d, { recursive: true })
    return d
}
let probe = (ports) => ports.map((port) => ({ port, free: true, host: '', code: '' }))
let exec = () => {
    throw new Error('未預期之 exec')
}
//警告(debug 時由 opt.funLog 輸出); build(over) 建立被測物, 回傳 { r, warns }
let warnsOf = (build) => {
    getOptReader.resetWarned()
    let warns = []
    let r = build({ debug: true, funLog: (m) => warns.push(String(m)) })
    if (r && typeof r.release === 'function') {
        handles.push(r)
    }
    return { r, warns }
}
let rsv = (over = {}) => (extra) => reserveE2ePorts([8080], { regDir: mkDir(), probe, exec, env: {}, log: () => {}, exists: () => true, ...over, ...extra })
let clm = (over = {}) => (extra) => createE2ePortClaimer({ regDir: mkDir(), probe, exec, env: {}, log: () => {}, exists: () => true, ...over, ...extra })

let R = '[w-package-tools-e2e reserveE2ePorts]'
let C = '[w-package-tools-e2e createE2ePortClaimer]'


describe('unit-optReaderPortDefaults', function() {

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
    })

    afterEach(function() {
        for (let h of handles.splice(0)) {
            try {
                if (typeof h.releaseAll === 'function') {
                    h.releaseAll()
                }
                else {
                    h.release()
                }
            }
            catch (err) {}
        }
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    describe('reserveE2ePorts: 無效之一般鍵之警告用語與預設值', function() {

        it('[PD01] log、portStep、maxTries、waitTimeoutMs、waitPollMs、sleepFn、applyEnv、baseOnly 無效: 警告含「必須為何」與「改用之預設」之固定詞彙', function() {
            let go = (over) => warnsOf(rsv(over)).warns
            assert.deepStrictEqual(go({ log: 5 }), [`${R} invalid opt.log: must be a function, using default console.log`])
            assert.deepStrictEqual(go({ portStep: 'x' }), [`${R} invalid opt.portStep: must be an integer from 1 to 65535, using default 100`])
            assert.deepStrictEqual(go({ maxTries: 0 }), [`${R} invalid opt.maxTries: must be a positive integer, using default 20`])
            assert.deepStrictEqual(go({ waitTimeoutMs: 0 }), [`${R} invalid opt.waitTimeoutMs: must be a positive integer, using default 1800000`])
            assert.deepStrictEqual(go({ waitPollMs: 0 }), [`${R} invalid opt.waitPollMs: must be an integer from 1 to 2147483647, using default 1000`])
            assert.deepStrictEqual(go({ sleepFn: 5 }), [`${R} invalid opt.sleepFn: must be a function, using default sleepSync`])
            assert.deepStrictEqual(go({ applyEnv: 'x' }), [`${R} invalid opt.applyEnv: must be a boolean, using default true`])
            assert.deepStrictEqual(go({ baseOnly: 'x' }), [`${R} invalid opt.baseOnly: must be a boolean, using default false`])
            assert.deepStrictEqual(go({ avoid: 5 }), [`${R} invalid opt.avoid: must be an array of ports, using default []`])
        })

        it('[PD02] 有效值不警告: avoid 陣列(含被略過之無效元素)、applyEnv/baseOnly 布林、maxTries 與 waitPollMs 之邊界', function() {
            let go = (over) => warnsOf(rsv(over)).warns
            assert.deepStrictEqual(go({ avoid: [8080, '9090', 'x', 0, 70000] }), [], 'avoid 為陣列即有效(元素不合格者略過)')
            assert.deepStrictEqual(go({ avoid: [] }), [])
            assert.deepStrictEqual(go({ applyEnv: false }), [])
            assert.deepStrictEqual(go({ baseOnly: true }), [])
            assert.deepStrictEqual(go({ maxTries: 1 }), [])
            assert.deepStrictEqual(go({ maxTries: '3' }), [])
            assert.deepStrictEqual(go({ waitPollMs: 1 }), [])
            assert.deepStrictEqual(go({ waitPollMs: 2147483647 }), [])
            assert.deepStrictEqual(go({ waitPollMs: 2147483648 }), [`${R} invalid opt.waitPollMs: must be an integer from 1 to 2147483647, using default 1000`])
        })

        it('[PD03] avoid 之合格元素(整數或十進位數字字串之埠)被避開: 預約之位移越過它; 不合格元素略過', function() {
            let env = {}
            let h = rsv()({ env, avoid: [8080, 'x', '0x50', 0], applyEnv: true })
            handles.push(h)
            assert.deepStrictEqual(h.ports, [8180], '8080 被避開, 位移 100')
            assert.strictEqual(env.E2E_PORT_OFFSET, '100')
        })

    })

    describe('createE2ePortClaimer: env 取用與警告用語', function() {

        it('[PD04] opt.env 被採用: 登錄目錄取自 opt.env 之 E2E_PORT_REG_DIR(regDir 未給時); opt.regDir 優先; 無效之 env 警告並取 process.env', function() {
            let d = mkDir()
            let c = createE2ePortClaimer({ root: fdRoot, env: { E2E_PORT_REG_DIR: d }, probe, exec, log: () => {}, exists: () => true })
            assert.strictEqual(c.regDir, path.resolve(d), 'regDir 取自 opt.env')
            let d2 = mkDir()
            let c2 = createE2ePortClaimer({ root: fdRoot, regDir: d2, env: { E2E_PORT_REG_DIR: d }, probe, exec, log: () => {}, exists: () => true })
            assert.strictEqual(c2.regDir, path.resolve(d2), 'opt.regDir 優先')
            let r = warnsOf((o) => createE2ePortClaimer({ ...o, root: fdRoot, regDir: d2, env: 5, probe, exec, log: () => {}, exists: () => true }))
            assert.deepStrictEqual(r.warns, [`${C} invalid opt.env: must be an object, using default process.env`])
        })

        it('[PD05] token、exists、ownTokens、log、probe 無效: 警告含「必須為何」與「改用之預設」之固定詞彙; ownTokens 陣列有效', function() {
            let go = (over) => warnsOf(clm(over)).warns
            assert.deepStrictEqual(go({ token: 5 }), [`${C} invalid opt.token: must be a non-empty string, using default a random UUID`])
            assert.deepStrictEqual(go({ exists: 5 }), [`${C} invalid opt.exists: must be a function, using default pidExists`])
            assert.deepStrictEqual(go({ ownTokens: 5 }), [`${C} invalid opt.ownTokens: must be an array, using default []`])
            assert.deepStrictEqual(go({ log: 5 }), [`${C} invalid opt.log: must be a function, using default console.log`])
            assert.deepStrictEqual(go({ probe: 5 }), [`${C} invalid opt.probe: must be a function, using default the built-in probe`])
            assert.deepStrictEqual(go({ ownTokens: ['a', 'b'] }), [])
        })

        it('[PD05b] ownTokens: 預約檔之持有者在 ownTokens 內視為本持有鏈(已持有); 不在、或 ownTokens 非陣列則視為他人而被擋(RESERVED)', function() {
            let dir = mkDir()
            //他人之預約檔: 持有者為本行程(存活), 無 startApproxMs 故不查行程表
            fs.writeFileSync(path.join(dir, 'p8080.json'), JSON.stringify({ token: 'holder-A', pid: process.pid, root: fdRoot, offset: 0, known: [], port: 8080 }))
            let mk = (over) => createE2ePortClaimer({ root: fdRoot, regDir: dir, probe, exec, log: () => {}, exists: () => true, ...over })
            let blockedBy = (c) => c.tryOffset([8080], 0)

            let own = blockedBy(mk({ token: 'tk', ownTokens: ['x', 'holder-A'] }))
            assert.strictEqual(own.ok, true, 'ownTokens 內之持有者視為本持有鏈')
            assert.deepStrictEqual(own.blocked, [])

            for (let over of [{ token: 'tk2' }, { token: 'tk3', ownTokens: ['x'] }, { token: 'tk4', ownTokens: 'holder-A' }, { token: 'tk5', ownTokens: 5 }]) {
                let r = blockedBy(mk(over))
                assert.strictEqual(r.ok, false, `不在 ownTokens 內: ${JSON.stringify(over)}`)
                assert.strictEqual(r.blocked[0].code, 'RESERVED')
                assert.ok(/PID \d+/.test(r.blocked[0].owners), r.blocked[0].owners)
            }

            //token 本身亦視為本持有鏈: 持有者為 token 自己
            fs.writeFileSync(path.join(dir, 'p8081.json'), JSON.stringify({ token: 'tk6', pid: process.pid, root: fdRoot, offset: 0, known: [], port: 8081 }))
            assert.strictEqual(mk({ token: 'tk6' }).tryOffset([8081], 0).ok, true)
        })

    })

    describe('assertE2eBasePort', function() {

        it('[PD06] opt.env 非物件: 警告並取 process.env; opt.env 之位移非 0 即拋錯, 0 或未設通過', function() {
            let r = warnsOf((o) => assertE2eBasePort('flow', { ...o, env: 5 }))
            assert.deepStrictEqual(r.warns, ['[w-package-tools-e2e assertE2eBasePort] invalid opt.env: must be an object, using default process.env'])
            assert.doesNotThrow(() => assertE2eBasePort('flow', { env: {} }))
            assert.doesNotThrow(() => assertE2eBasePort('flow', { env: { E2E_PORT_OFFSET: '0' } }))
            assert.throws(() => assertE2eBasePort('flow', { env: { E2E_PORT_OFFSET: '100' } }), /E2E_PORT_OFFSET=100/)
        })

    })

})
