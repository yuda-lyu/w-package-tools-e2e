import delay from 'wsemi/src/delay.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


const MAX_TIMER_MS = 2147483647
const DEFAULT_TIMEOUT_MS = 30000
const DEFAULT_INTERVAL_MS = 200


//計時毫秒之有效範圍: 大於 0 且不超過 2147483647 之數字或其十進位數字字串(rd.num 以 isenum 判定, Infinity、NaN、十六進位字串等無效); timeout 另收 0(只判斷一次)
let TIMER_SPEC = { gt: 0, max: MAX_TIMER_MS }
let TIMER_DESC = 'a number greater than 0 and at most 2147483647'


/**
 * 測試行程端之偵測驅動等待：反覆執行判斷函數直到回傳truthy，逾時即拋錯(代表真實異常，而非固定等待不夠)
 *
 * 用於等待瀏覽器外之非同步結果——後端週期計時器寫入資料庫(封鎖、補登記)、背景程序產檔、日誌出現某行——
 * 取代「固定等N秒再讀」：計時器於負載高時延遲，固定秒數只在一台機器、一種負載下成立(2026-09-28 w-web-sso autoblock
 * 以固定3秒等2秒週期計時器殷鑑)。與waitUntilExist分工：waitUntilExist之fn於瀏覽器頁面內執行(DOM、localStorage)，
 * 本函數之fn於測試行程執行(資料庫、檔案系統、HTTP)，可使用閉包。
 * fn拋錯視為「尚未成立」並繼續輪詢(例如查詢之紀錄尚不存在而取值失敗)，逾時訊息附最後一次錯誤。
 *
 * 每次判斷之期限(2026-11-24起，使用端之回饋)：每次判斷皆與「距整體逾時之剩餘時間」競賽(另給attemptTimeout時取兩者之小)，
 * 判斷卡住(例如對被壓垮之後端fetch而無回應)時不再等它——整體逾時一到即拋錯，不會超過opt.timeout太多；
 * 單次期限(attemptTimeout)先到時該次視為未成立並繼續輪詢。被放棄之判斷：其AbortSignal(fn之第一個參數ctx.signal)即被abort，
 * fn可據以中止(例如fetch(url,{signal:ctx.signal}))；其後才完成之結果一律忽略，其後才拋之錯誤亦已攔下(不成為unhandledRejection)。
 * 判斷於期限內完成者，signal不會被abort(回傳值為未讀完本體之Response等亦可安全使用)。
 * 改版前只在兩次判斷之間檢查逾時，最後一次判斷跨過逾時仍會等其完成、且其成立仍回傳成功；改版後跨過逾時者不再等(逾時前數毫秒才起跑之I/O判斷必被放棄)，
 * 同步或只經微工作即完成之判斷不受影響(與期限計時器競賽時先完成)。
 * timeout為0代表只判斷一次，不成立即拋錯(同本套件其他等待類函數；原視為未給而取30000)：該次判斷之期限為attemptTimeout，未給時為30000毫秒。
 * 計時參數(輸入參數之檢測機制 N2、K3、K4)：timeout為0至2147483647，interval、attemptTimeout皆為大於0且不超過2147483647(setTimeout之上限，超過者計時器約1ms即觸發)之數字或其十進位數字字串(轉換一次後使用)；
 * Infinity、NaN、負數(interval、attemptTimeout另含0)、超過上限者、十六進位字串、非數字字串、空字串、布林、null、陣列、物件、BigInt皆非有效值，給了而無效者一律視為未給：timeout取預設30000、interval取預設200、attemptTimeout取未給(單次期限為距整體逾時之剩餘時間)，不拋錯(等待逾時不屬K3之例外)；label、fn為必須參數，無效仍拋錯。
 * 2026-12-21起timeout:Infinity不再表示不限時(原只是夾上限之副作用，無使用端採用)而視為未給(取30000)，需長等待者給2147483647(約24.8天)。
 * 相容性：fn多收一個ctx參數；把「第一參數有他用(例如有預設值之選項物件)」之既有函數直接當fn傳入者，須包一層(()=>check())。
 *
 * @param {String} label 輸入錯誤訊息用之對象描述字串
 * @param {Function} fn 輸入判斷函數，可為async函數，回傳truthy代表成立；呼叫時傳入ctx物件{signal,attempt}，signal為本次判斷之AbortSignal(被放棄時abort)，attempt為第幾次判斷(自1起)
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.timeout=30000] 輸入逾時毫秒數(0至2147483647之數字或十進位數字字串，0為只判斷一次)，預設30000；給了而無效者視為未給，取預設，不拋錯
 * @param {Number} [opt.interval=200] 輸入輪詢間隔毫秒數(大於0且不超過2147483647之數字或十進位數字字串)，預設200；給了而無效者視為未給，取預設，不拋錯
 * @param {Number} [opt.attemptTimeout] 輸入單次判斷之期限毫秒數(大於0且不超過2147483647之數字或十進位數字字串)，未給(或無效)時單次判斷之期限為距整體逾時之剩餘時間
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve為fn最後一次之truthy回傳值，逾時reject
 * @example
 *
 * import pollUntil from 'w-package-tools-e2e/src/pollUntil.mjs'
 *
 * //等後端計時器把新IP補登記進ips表, 回傳查得之紀錄
 * let ips = await pollUntil('ips 補登記', async () => {
 *     let rs = await woItems.ips.select({ ip })
 *     return rs.length > 0 ? rs : null
 * }, { timeout: 60000 })
 *
 * //對可能卡住之後端輪詢: 單次5秒為限, 被放棄之請求以signal中止
 * await pollUntil('服務恢復', async ({ signal }) => {
 *     let res = await fetch(url, { signal })
 *     return res.ok
 * }, { timeout: 60000, interval: 500, attemptTimeout: 5000 })
 *
 */
async function pollUntil(label, fn, opt) {
    let rd = getOptReader('w-package-tools-e2e pollUntil', opt)
    //label、fn 為必須參數, 無效即拋錯(輸入參數檢測規格 K3)
    if (typeof label !== 'string' || label === '') {
        throw new Error('pollUntil: invalid label: must be a non-empty string')
    }
    if (!isfun(fn)) {
        throw new Error('pollUntil: invalid fn: must be a function')
    }
    //計時毫秒(輸入參數檢測規格 N2、K3、K4): 有效者(大於 0〔timeout 為不小於 0〕且不超過 2147483647 之數字或其十進位數字字串)轉換一次後使用,
    //未給或給了而無效(Infinity、NaN、超過計時上限〔setTimeout 會改以約 1ms 觸發〕、十六進位字串等)者視為未給, timeout 取 30000、interval 取 200、attemptTimeout 取未給; 等待逾時不屬 K3 之拋錯例外
    let timeout = rd.num('timeout', DEFAULT_TIMEOUT_MS, { use: 'timer' }, 'a number from 0 to 2147483647')
    let interval = rd.num('interval', DEFAULT_INTERVAL_MS, TIMER_SPEC, TIMER_DESC)
    let attemptTimeout = rd.num('attemptTimeout', null, TIMER_SPEC, TIMER_DESC)
    let deadline = Date.now() + timeout
    let lastErr = null
    let n = 0
    let lastHung = false //最後一次判斷是否因期限而被放棄
    for (;;) {
        n++
        //timeout 為 0(只判斷一次): 沒有剩餘時間可比, 該次判斷仍須有時間完成, 期限為所給之 attemptTimeout, 未給才取預設之逾時
        let remain = timeout > 0 ? Math.max(0, deadline - Date.now()) : (attemptTimeout ?? DEFAULT_TIMEOUT_MS)
        //timeout、attemptTimeout 皆已限於 2^31-1 毫秒內, limit 不超過 setTimeout 之上限
        let limit = attemptTimeout ? Math.min(attemptTimeout, remain) : remain
        let ac = new AbortController()
        let p
        try {
            //同步呼叫(與改版前相同之時點); 同步拋錯轉為 rejected
            p = Promise.resolve(fn({ signal: ac.signal, attempt: n }))
        }
        catch (err) {
            p = Promise.reject(err)
        }
        let timer = null
        let hung = new Promise((resolve) => {
            timer = setTimeout(() => resolve(true), limit)
        })
        let r = await Promise.race([
            p.then((v) => ({ ok: true, v }), (err) => ({ ok: false, err })),
            hung.then(() => ({ hung: true })),
        ])
        clearTimeout(timer)
        if (r.hung) {
            //被放棄: 通知 fn 中止; 其後之結果忽略、其後之錯誤攔下
            p.catch(() => {})
            ac.abort(new Error(`pollUntil: 單次判斷超過 ${limit}ms 未完成, 已放棄`))
            lastHung = true //lastErr 保留(此前之錯誤仍附於逾時訊息)
        }
        else if (!r.ok) {
            //與改版前同: 拋錯(含 reject(undefined))即覆寫最後一次錯誤
            lastHung = false
            lastErr = r.err
        }
        else {
            lastHung = false
            if (r.v) {
                return r.v
            }
        }
        //至少判斷一次; 逾時後不再睡. 時限為 0 者只判斷一次, 不靠時刻比較(系統時鐘可能往回校正)
        if (timeout === 0 || Date.now() >= deadline) {
            break
        }
        await delay(Math.min(interval, Math.max(0, deadline - Date.now())))
    }
    let errText = lastErr ? getErrorMessage(lastErr) : ''
    let tail = ''
    if (lastHung) {
        tail = `；最後一次判斷未於期限內完成(已放棄等待並 abort 其 signal)${errText ? `；此前最後一次判斷拋錯: ${errText}` : ''}`
    }
    else if (lastErr) {
        tail = `；最後一次判斷拋錯: ${errText}`
    }
    throw new Error(`pollUntil 超過 ${timeout}ms(判斷 ${n} 次)條件仍不成立「${label}」${tail} — 此為真實異常 (計時器未執行 / 寫入失敗)`)
}


export default pollUntil
