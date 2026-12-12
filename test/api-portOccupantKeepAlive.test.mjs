import net from 'net'
import http from 'http'
import assert from 'assert'
import { spawnOccupant, assertOccupantIntact, stopChild } from './tools/portOccupant.mjs'
import getJson from './tools/httpGetJson.mjs'


//占用者回驗(assertOccupantIntact)不得因連線池之過期連線而 ECONNRESET(排程第 1047 項; 帳本 sgud/rule/rulebook_port.md R-37)
//背景: 占用者(http.createServer)之 keepAliveTimeout 預設 5 秒, 閒置連線於伺服端逾時即被關閉; fetch 之全域連線池以計時器於逾時前淘汰該連線,
//  但事件迴圈被擋住(spawnSync、同步等待)超過該時限時計時器與關閉事件皆未被處理, 其後之 fetch 取到已被關閉之連線即 ECONNRESET, 占用者並未異常(api-serviceOwner [SA21] 於負載下偶發轉紅)。
//作法: [PK01] 以占用者記錄之連線資訊斷言回驗不重用連線(確定性); [PK02] 於測試內注入延遲(縮短占用者之 keepAliveTimeout 並以 Atomics.wait 擋住事件迴圈), 不加壓、不依負載。
//兩案之修前紅以「就緒輪詢與回驗皆改回 fetch」之鏡像驗證(報告); [PK02] 另於擋住前以 fetch 種下連線池內之閒置連線(同 [SA21] 之 restart 前讀取),
//  故只把 assertOccupantIntact 一處改回 fetch 亦會紅(外審 R3; 就緒輪詢已不經連線池, 不種則回驗為該源之第一個請求而取新連線)
//[PK03] 為 getJson 之逾時語意(總時限, 非閒置時限); 中介行程皆以 stopChild 收掉


let spawned = []
let freePort = () => new Promise((resolve, reject) => {
    let s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
        let p = s.address().port
        s.close(() => resolve(p))
    })
})
//擋住事件迴圈(同 sm.restart 內 spawnSync 之效果: 計時器與 socket 事件皆不被處理)
let blockLoop = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)


describe('占用者回驗不重用連線(連線池之過期連線 ECONNRESET)', function() {

    this.timeout(180000)

    afterEach(function() {
        spawned.splice(0).forEach(stopChild)
    })

    it('[PK01] 就緒輪詢與回驗之每個請求皆要求 Connection: close 並各用新連線(占用者端記錄之 connection 標頭皆為 close、用戶端埠兩兩不同)', async function() {
        let port = await freePort()
        let o = await spawnOccupant(port, '127.0.0.1', spawned)
        await assertOccupantIntact(o)
        await assertOccupantIntact(o)
        await assertOccupantIntact(o)
        let conns = await getJson(`http://127.0.0.1:${port}/__conns`)
        assert.ok(conns.length >= 4, `就緒輪詢至少 1 次加回驗 3 次: ${JSON.stringify(conns)}`)
        assert.deepStrictEqual(conns.filter((c) => String(c.connection).toLowerCase() !== 'close'), [], `不得有要求 keep-alive 之請求: ${JSON.stringify(conns)}`)
        assert.strictEqual(new Set(conns.map((c) => c.rport)).size, conns.length, `各請求須用新連線(用戶端埠不得重複): ${JSON.stringify(conns)}`)
        //取 /__conns 本身不被記錄(回傳之筆數不隨之增加)
        assert.strictEqual((await getJson(`http://127.0.0.1:${port}/__conns`)).length, conns.length)
    })

    it('[PK02] 注入延遲: 占用者 keepAliveTimeout 縮為 3.2 秒, 事件迴圈被擋住 4.2 秒(超過該時限 1 秒)後回驗, 連做 6 次皆不得 ECONNRESET', async function() {
        //參數取自實測(修前之回驗, 每組 10 次): 擋住時間比占用者時限長 1 秒時最易重現——(3.2 秒, 4.2 秒) 7 次紅; (3.5 秒, 4.5 秒) 4 次紅; (5 秒預設, 6 秒) 18／30 次紅;
        //  差 0.3～0.5 秒或差 1.4 秒以上者 0 次紅(連線池之淘汰計時與伺服端關閉之先後), 故固定取差 1 秒; 連做 6 次, 修前至少紅 1 次之機率約 99.9%
        let reds = []
        for (let i = 0; i < 6; i++) {
            let port = await freePort()
            let o = await spawnOccupant(port, '127.0.0.1', spawned, { keepAliveMs: 3200 })
            try {
                //種下連線池內之閒置連線(刻意用 fetch: 重現 [SA21] 之 restart 前讀取; 回驗若取用池內連線即於擋住後 ECONNRESET)
                assert.strictEqual((await (await fetch(o.url)).json()).pid, o.child.pid)
                blockLoop(4200)
                await new Promise((resolve) => setImmediate(resolve)) //擋住之後讓出一輪事件迴圈(同 await 之間之處理): 修前之連線池於此時機取到過期連線
                await assertOccupantIntact(o)
            }
            catch (err) {
                reds.push(`第 ${i + 1} 次: ${err.message}${err.cause ? ` (cause: ${err.cause.code || err.cause.message})` : ''}`)
            }
        }
        assert.deepStrictEqual(reds, [], '回驗不得因過期連線而失敗')
    })

    it('[PK03] getJson 之逾時為總時限: 回應標頭後持續慢速滴流(每 100 毫秒 1 位元組、不結束)者, 700 毫秒時限內即 reject(閒置時限會被滴流重置而永不逾時)', async function() {
        let socks = new Set()
        let srv = http.createServer((q, s) => {
            s.writeHead(200, { 'content-type': 'application/json' })
            let t = setInterval(() => s.write(' '), 100)
            s.on('close', () => clearInterval(t))
        })
        srv.on('connection', (c) => {
            socks.add(c)
            c.on('close', () => socks.delete(c))
        })
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        try {
            let t0 = Date.now()
            let outcome = await Promise.race([
                getJson(`http://127.0.0.1:${srv.address().port}/`, 700).then(() => 'resolved', (err) => `rejected: ${err.message}`),
                new Promise((resolve) => setTimeout(() => resolve('NOT-REJECTED-IN-3S'), 3000)),
            ])
            assert.ok(/^rejected: request timeout 700ms$/.test(outcome), `須於時限內以逾時 reject: ${outcome}`)
            assert.ok(Date.now() - t0 < 2500, `逾時不得遠逾時限: ${Date.now() - t0}ms`)
        }
        finally {
            socks.forEach((c) => c.destroy())
            await new Promise((resolve) => srv.close(resolve))
        }
    })

})
