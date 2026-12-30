import net from 'net'
import delay from 'wsemi/src/delay.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isenum from 'wsemi/src/isenum.mjs'


//1 至 65535 之整數或其十進位數字字串. 0 為由系統另選埠, 綁定必成功而與所問之埠無關, 不收
let isPort = (v) => iseint(v, { use: 'port' })


//依序試綁定之位址與選項。Windows 下每種位址只和同一形式之占用者衝突(2026-11-05 實測),
//雙棧 :: 與 ipv6Only 之 :: 是兩種形式(後者不與前四種衝突, 只試雙棧 :: 偵測不到), 故第 5 種單獨試; label 為失敗時回傳之 host
let BIND_TRIES = [
    { host: '127.0.0.1' },
    { host: '0.0.0.0' },
    { host: '::' },
    { host: '::1' },
    { host: '::', ipv6Only: true, label: '::(ipv6Only)' },
]


//試綁定一個埠一次: 回 null 為成功, 否則回錯誤碼; 前四種不帶 ipv6Only 選項(與舊版同形), 只有第 5 種帶
function tryBind(port, t) {
    return new Promise((resolve) => {
        let s = net.createServer()
        s.once('error', (err) => resolve(err.code || 'ERROR'))
        let o = { port, host: t.host, exclusive: true }
        if (t.ipv6Only === true) {
            o.ipv6Only = true
        }
        s.listen(o, () => {
            s.close(() => resolve(null))
        })
    })
}


/**
 * 以實際綁定檢查埠是否可用：逐一試127.0.0.1、0.0.0.0、::(雙棧)、::1、::(ipv6Only)，綁定後立即釋放
 *
 * Windows下特定位址與萬用位址可並存，只試一種會漏掉占用者；雙棧::與ipv6Only之::亦可並存，故分開試(只試雙棧::偵測不到ipv6Only之占用者)；本機無IPv6者不算占用。
 *
 * @param {Number} port 輸入埠(1至65535之整數或其十進位數字字串)，其他(含0)即拋錯，先於任何綁定
 * @returns {Promise} 回傳Promise，resolve回傳物件{port,free,host,code}，free為是否可用，不可用時host為失敗之位址(ipv6Only之::記為'::(ipv6Only)')、code為錯誤碼
 * @example
 *
 * import checkPortFree from 'w-package-tools-e2e/src/checkPortFree.mjs'
 *
 * console.log(await checkPortFree(8080))
 * // => { port: 8080, free: true, host: '', code: '' }
 *
 */
async function checkPortFree(port) {
    if (!isPort(port)) {
        throw new Error('checkPortFree: invalid port: must be an integer from 1 to 65535')
    }
    for (let t of BIND_TRIES) {
        let code = await tryBind(Number(port), t)
        if (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT') {
            if (t.host.includes(':')) {
                continue
            }
        }
        if (code !== null) {
            return { port, free: false, host: t.label || t.host, code }
        }
    }
    return { port, free: true, host: '', code: '' }
}


/**
 * 等多個埠皆可綁定，回傳逾時後仍不可綁定者
 *
 * 兩參數皆必給，無效即拋錯，先於任何綁定(時限無效者遇占用會無止盡輪詢，不改用預設)
 *
 * @param {Array} ports 輸入埠陣列，元素為1至65535之整數或其十進位數字字串，空陣列即回傳空陣列
 * @param {Number} timeoutMs 輸入等待上限毫秒數，不小於0之有限數字或其十進位數字字串，0為只檢查一次
 * @returns {Promise} 回傳Promise，resolve回傳陣列，元素同checkPortFree之回傳，皆可綁定時為空陣列
 * @example
 *
 * import { waitPortsFree } from 'w-package-tools-e2e/src/checkPortFree.mjs'
 *
 * console.log(await waitPortsFree([8080, 11007], 5000))
 * // => []
 *
 */
export async function waitPortsFree(ports, timeoutMs) {
    let remain = Array.isArray(ports) ? Array.from(ports) : null //複本(稀疏陣列之空洞成為 undefined 而一併檢查)
    if (remain === null || !remain.every(isPort)) {
        throw new Error('waitPortsFree: invalid ports: must be an array of integers from 1 to 65535')
    }
    if (!isenum(timeoutMs, { min: 0 })) {
        throw new Error('waitPortsFree: invalid timeoutMs: must be a non-negative number')
    }
    let limit = Number(timeoutMs)
    let start = Date.now()
    while (true) {
        let rs = await Promise.all(remain.map((p) => checkPortFree(p)))
        let busy = rs.filter((r) => !r.free)
        //時限為 0 者只檢查一次, 不靠時刻比較(系統時鐘可能往回校正)
        if (busy.length === 0 || limit === 0 || Date.now() - start >= limit) {
            return busy
        }
        remain = busy.map((r) => r.port)
        await delay(300)
    }
}


export default checkPortFree
