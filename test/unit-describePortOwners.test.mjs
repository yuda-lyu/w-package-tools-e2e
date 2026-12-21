import assert from 'assert'
import { describePortOwners, listProcessTable } from '../src/reapShardProcesses.mjs'
import { psOut, ok } from './tools/portPidsFake.mjs'
import { isTableCall, procTableOk } from './tools/procTableFake.mjs'


//describePortOwners 之輸出組字與行程表查詢之 platform 取用(補強 unit-serviceOwner 之變異驗證存活項):
//  占用者字串 = 查埠得之 PID(一次行程表查詢供映像名): 行程表有該 PID 者為 `PID <pid> <映像名>`, 行程表查詢失敗或該 PID 不在表內者只列 `PID <pid>`(不拋錯、不補假名稱);
//  listProcessTable 之 platform 為非空字串才交給 wsemi, 其餘(未給、空字串、非字串)取當前平台, 與未給同結果;
//  查埠與行程表一律注入, 不碰真實埠與行程; 查埠之替身為 Windows 之 netstat／PowerShell 輸出, 其餘平台之案略過


let PORT = 19801
let WIN = process.platform === 'win32'
let FAIL = { status: 1, stdout: '', error: new Error('查詢失敗(注入)') }
let MSG_NO_LISTENER = '查無監聽者(可能為僅綁定未監聽之 socket 或保留埠; 連線殘留 TIME_WAIT 實測不影響綁定)'
let row = (pid, ppid, startMs, image) => ({ pid, ppid, startMs, image })
let TABLE = [row(100, 1, 5000, 'cmd.exe'), row(777, 1, 3000, 'occupant.exe')]

//listeners: PID 字串陣列, null 為查埠失敗; table: 行程列陣列, null 為行程表查詢失敗
let mkExec = ({ listeners, table }, calls = []) => (prog, args, o) => {
    let src = isTableCall(prog, args, o) ? 'table' : o.src
    calls.push(src)
    if (src === 'netstat') {
        return listeners ? ok(listeners.map((p) => `  TCP    127.0.0.1:${PORT}    0.0.0.0:0    LISTENING    ${p}\r\n`).join('')) : FAIL
    }
    if (src === 'powershell') {
        return listeners ? ok(psOut(listeners.map((p) => [PORT, '127.0.0.1', 0, p]))) : FAIL
    }
    if (src === 'table') {
        return table ? procTableOk(table) : FAIL
    }
    throw new Error(`未預期之 src: ${o.src}`)
}


describe('describePortOwners 與行程表查詢之 platform', function() {

    beforeEach(function() {
        if (!WIN) {
            this.skip()
        }
    })

    it('[DP01] 行程表有該 PID: `PID <pid> <映像名>`; 多個監聽者依 PID 由小到大以「, 」串接', function() {
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['777'], table: TABLE }) }), 'PID 777 occupant.exe')
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['777', '100'], table: TABLE }) }), 'PID 100 cmd.exe, PID 777 occupant.exe')
    })

    it('[DP02] 行程表查詢失敗(null): 不拋錯, 只列 `PID <pid>`(無映像名)', function() {
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['777'], table: null }) }), 'PID 777')
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['100', '777'], table: null }) }), 'PID 100, PID 777')
    })

    it('[DP03] 監聽者不在行程表內: 只列 `PID <pid>`, 不補假名稱(不得為 true、x 等字樣); 同表有名者照列', function() {
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['555'], table: TABLE }) }), 'PID 555')
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: ['100', '555'], table: TABLE }) }), 'PID 100 cmd.exe, PID 555')
    })

    it('[DP04] 查無監聽者: 回說明文字且不取行程表; 查埠失敗: 回「占用者查詢失敗」', function() {
        let calls = []
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: [], table: TABLE }, calls) }), MSG_NO_LISTENER)
        assert.strict.ok(!calls.includes('table'), `查無監聽者不取行程表: ${calls.join(',')}`)
        assert.strict.equal(describePortOwners(PORT, { exec: mkExec({ listeners: null, table: TABLE }) }), '占用者查詢失敗')
    })

    it('[DP05] listProcessTable 之 platform: 非空字串才採用(未給、空字串、數字、null、物件皆取當前平台, 與未給同結果); wsemi 對無效 platform 亦取當前平台(等價之釘住)', function() {
        let seen = []
        let exec = (prog, args, o) => {
            seen.push(o.src)
            return procTableOk(TABLE)
        }
        let expected = [row(100, 1, 5000, 'cmd.exe'), row(777, 1, 3000, 'occupant.exe')]
        let base = listProcessTable({ exec })
        assert.strict.deepStrictEqual(base, expected)
        for (let bad of [undefined, '', 5, null, {}, true]) {
            assert.strict.deepStrictEqual(listProcessTable({ exec, platform: bad }), expected, `platform=${JSON.stringify(bad)} 取當前平台`)
        }
        assert.strict.deepStrictEqual(seen, new Array(7).fill('powershell'), '皆走 win32 之 powershell')
    })

    it('[DP06] listProcessTable 之 platform 為非空字串時採用: 明給 linux 則走 ps 並以 ps 格式解析(起始時刻取 GMT 秒)', function() {
        let seen = []
        let exec = (prog, args, o) => {
            seen.push(o.src)
            return procTableOk([row(10, 1, 1000000, 'bash'), row(20, 10, 2000000, 'node')], 'linux')
        }
        let t = listProcessTable({ exec, platform: 'linux' })
        assert.strict.deepStrictEqual(seen, ['ps'])
        assert.strict.deepStrictEqual(t, [row(10, 1, 1000000, 'bash'), row(20, 10, 2000000, 'node')])
    })

})
