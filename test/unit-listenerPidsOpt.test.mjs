import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import listenerPids from '../src/listenerPids.mjs'
import { ok, psOut, fakeExec } from './tools/portPidsFake.mjs'


//listenerPids 之選項處置(使用端之回饋 2026-12-21 第三輪甲段, 改 getOptReader 讀取後之逐鍵釘住):
//  ①各鍵給了而無效 → 取預設、不拋錯; opt.debug 恰為 true 時以 funLog 輸出一則固定詞彙(tag、鍵、種類描述、預設值描述; 不含傳入之值)
//  ②timeout 之有效範圍: 大於 0 且不超過 2147483647 之數字(含十進位數字字串), 其餘取預設(與 listenerPids 之無效埠回 null 之契約無關, 該契約見 unit-useSyncSites [US04])
//  無效之 port(此處用 'abc')使 wsemi 不進入任何子指令而回 null, 故警告案不起真實子行程


let TAG = '[w-package-tools-e2e listenerPids]'
let MSG_TIMEOUT = `${TAG} invalid opt.timeout: must be a number greater than 0 and at most 2147483647, using default undefined`


//以 debug 讀 opt, 回傳 funLog 收到之訊息(每次先重設「每行程每 tag 與鍵一次」之去重表)
function warnsOf(opt, port = 'abc') {
    getOptReader.resetWarned()
    let msgs = []
    let r = listenerPids(port, { debug: true, funLog: (m) => msgs.push(m), ...opt })
    return { r, msgs }
}


//以注入之 exec 替身查詢(win32: netstat 缺埠、PowerShell 無列), 回傳各次子指令之 timeout
function timeoutsOf(opt) {
    let calls = []
    let exec = fakeExec({ netstat: ok(''), powershell: ok(psOut([])) }, calls)
    let r = listenerPids(11108, { exec, platform: 'win32', ...opt })
    return { r, timeouts: calls.map((c) => c.timeout) }
}


describe('listenerPids 之選項處置', function() {

    it('[LO01] 各鍵無效值於 debug 時各輸出一則固定詞彙之警告(不含傳入之值); 查詢照常(無效埠回 null)', function() {
        let secret = 'sEcRet-値'
        let cases = [
            [{ exec: 5 }, [`${TAG} invalid opt.exec: must be a function, using the default`]],
            [{ platform: '' }, [`${TAG} invalid opt.platform: must be a non-empty string, using the default`]],
            [{ platform: 5 }, [`${TAG} invalid opt.platform: must be a non-empty string, using the default`]],
            [{ useBoth: `x${secret}` }, [`${TAG} invalid opt.useBoth: must be a boolean, using default false`]],
            [{ onTrace: `x${secret}` }, [`${TAG} invalid opt.onTrace: must be a function, using default null`]],
        ]
        for (let [opt, want] of cases) {
            let { r, msgs } = warnsOf(opt)
            assert.strict.deepStrictEqual(msgs, want, JSON.stringify(Object.keys(opt)))
            assert.strict.equal(r, null, '無效埠回 null(查詢失敗)')
            assert.ok(!msgs.join('').includes(secret), '訊息不含傳入之值')
        }
        //全部有效或未給: 不輸出
        assert.strict.deepStrictEqual(warnsOf({ useBoth: true, onTrace: () => {}, platform: 'win32', timeout: 1234 }).msgs, [])
        assert.strict.deepStrictEqual(warnsOf({}).msgs, [])
        //未給 debug: 不輸出
        getOptReader.resetWarned()
        let msgs = []
        listenerPids('abc', { useBoth: 'x', onTrace: 5, timeout: 0, funLog: (m) => msgs.push(m) })
        assert.strict.deepStrictEqual(msgs, [])
    })

    it('[LO02] timeout 之有效範圍: 無效(0、負數、超過 2147483647、NaN、Infinity、非數字字串、空字串、布林)皆警告而取預設; 恰為 2147483647 與 1 有效', function() {
        for (let bad of [0, -1, -0.5, 2147483648, 1e12, NaN, Infinity, 'abc', '', true]) {
            let { r, msgs } = warnsOf({ timeout: bad })
            assert.strict.deepStrictEqual(msgs, [MSG_TIMEOUT], `timeout=${String(bad)}`)
            assert.strict.equal(r, null)
        }
        for (let good of [1, 2147483647, 1234, '1234', 0.5]) {
            let { msgs } = warnsOf({ timeout: good })
            assert.strict.deepStrictEqual(msgs, [], `timeout=${String(good)}`)
        }
    })

    it('[LO03] timeout 傳至每個子指令: 有效者原樣(含上限), 無效者取預設(與未給相同, 且不等於所給之值)', function() {
        let dflt = timeoutsOf({}).timeouts
        assert.strict.ok(dflt.length > 0 && dflt.every((t) => t > 0 && t <= 2147483647), `預設須為合理正數: ${dflt}`)
        assert.strict.deepStrictEqual(timeoutsOf({ timeout: 2147483647 }).timeouts, dflt.map(() => 2147483647))
        assert.strict.deepStrictEqual(timeoutsOf({ timeout: '1234' }).timeouts, dflt.map(() => 1234))
        for (let bad of [0, -1, 2147483648, 1e12, NaN, Infinity, 'abc']) {
            assert.strict.deepStrictEqual(timeoutsOf({ timeout: bad }).timeouts, dflt, `timeout=${String(bad)}`)
        }
    })

})
