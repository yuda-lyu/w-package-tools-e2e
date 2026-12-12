//測試用 HTTP 取 JSON: 每次新連線、要求 Connection: close, 不經全域連線池(fetch/undici)之 keep-alive 重用
//
//為何不用 fetch: 夾具伺服器(http.createServer)之 keepAliveTimeout 預設 5 秒, 閒置之連線於伺服端逾時即被關閉;
//  全域連線池之用戶端以計時器於逾時前淘汰該連線, 但事件迴圈被擋住(spawnSync、同步等待, 例如 sm.restart 內之查詢與起行程)超過該時限時,
//  計時器與連線關閉事件皆未被處理, 下一個 fetch 取到已被伺服端關掉之連線即 ECONNRESET(被驗之行程並未異常; 負載高時偶發, 見 SA21)。
//  新連線不共用連線池, 即無過期連線可取(本檔不證明「全部」, 只保證不會取到先前請求留下之連線)。
import http from 'http'


/**
 * 以新連線取 JSON(不重用連線)
 *
 * @param {String} url 輸入http網址字串
 * @param {Number} [timeoutMs=10000] 輸入逾時毫秒數，預設10000；自發出請求起算之總時限(非閒置時限：回應慢速滴流亦逾時)
 * @returns {Promise} 回傳Promise，resolve回傳解析後之JSON值(不檢查HTTP狀態碼，同改前之 `(await fetch(url)).json()`)；連線失敗、逾時或內容非JSON則reject
 */
function getJson(url, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
        let timer = null
        let settle = (fn, v) => {
            clearTimeout(timer)
            fn(v)
        }
        let req = http.get(url, { agent: false, headers: { connection: 'close' } }, (res) => {
            let chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('error', (err) => settle(reject, err))
            res.on('end', () => {
                try {
                    settle(resolve, JSON.parse(Buffer.concat(chunks).toString('utf8')))
                }
                catch (err) {
                    settle(reject, err)
                }
            })
        })
        timer = setTimeout(() => req.destroy(new Error(`request timeout ${timeoutMs}ms`)), timeoutMs)
        req.on('error', (err) => settle(reject, err))
    })
}


export default getJson
