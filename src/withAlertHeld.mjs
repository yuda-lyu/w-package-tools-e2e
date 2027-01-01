import genID from 'wsemi/src/genID.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import waitInPage from './waitInPage.mjs'


//頁面內之停住狀態只有一份: window.__wpteAlertHeld = { now: 原本之 Date.now, keys: 持有者(每次呼叫各一)之集合 }
//  第一個持有者存下原函數並停住, 其後者只加入集合; 最後一個釋放者才還原並移除狀態
//  why: 各呼叫自存「當時之 Date.now」並各自還原者, 只有巢狀正確; 交錯(先開始者先結束)時後結束者會把時鐘還原成停住之函數, 其後頁面時鐘不再前進


//於頁面執行(序列化傳入, 不可用閉包): 計算同時顯示之提示數, 其中至少一個須含 text, 否則為 0
//  只計最外層符合 selector 者: domAlert 之容器與其內之關閉按鈕 id 皆以 alt- 開頭, 不得把一個提示計成二個
//  給了 key 者: 數量達 count 才於同一次檢查內停住 Date.now(確認與停住之間無空檔)並回傳 true, 不足回傳 false
function checkInPage({ selector, text, count, key }) {
    let tops = Array.from(document.querySelectorAll(selector)).filter((el) => !(el.parentElement && el.parentElement.closest(selector)))
    let n = tops.some((el) => (el.innerText || '').includes(text)) ? tops.length : 0
    if (!key) {
        return n
    }
    if (n < count) {
        return false
    }
    if (!window.__wpteAlertHeld) {
        let t = Date.now()
        window.__wpteAlertHeld = { now: Date.now, keys: new Set() }
        Date.now = () => t
    }
    window.__wpteAlertHeld.keys.add(key)
    return true
}


//於頁面執行: 釋放一個持有者, 為最後一個時還原 Date.now; 未曾停住、已釋放過、或停住後已換頁(新頁面之時鐘本即正常)者無事可做
function restoreInPage(key) {
    let st = window.__wpteAlertHeld
    if (!st || !st.keys.delete(key) || st.keys.size > 0) {
        return
    }
    Date.now = st.now
    delete window.__wpteAlertHeld
}


/**
 * 停住會自行關閉之提示(wsemi domAlert，即w-component-vue WAlert／vo.$alert)後執行截圖，截圖後還原
 *
 * domAlert預設約4秒後自行關閉，機器忙時定位加截圖會超過該時間而拍到「紅框在、提示已關」之畫面。domAlert以頁面之Date.now差值判斷是否到時，
 * 故於「提示已出現」之同一次頁面檢查內停住Date.now(確認與停住之間無空檔)，執行run(截圖)，其後核對提示仍在(不足即拋錯，不讓已關閉之畫面進入比對或成為標準圖)，最後一律還原時鐘(run拋錯、等待逾時亦然)，提示隨即照常關閉。
 *
 * 只停Date.now，不停setTimeout、setInterval、requestAnimationFrame、performance.now與new Date()：以setTimeout計時關閉之元件不適用本函數。
 * 本套件之等待類函數(waitGridIdle、waitColResizeOverlay、waitScrollIdle、waitStyleSheets等)不以頁面之Date.now計時，於run內照常成立與逾時；專案自寫而以頁面之Date.now計時之等待，停住期間不會逾時亦不會滿足靜止時間，須於呼叫本函數之前先做完。
 *
 * 同一頁可巢狀或並行呼叫：頁面內只存一份原本之Date.now與持有者集合，第一個停住者使時刻停住，最後一個結束者才還原；其間各自核對自己之提示，其中一個失敗不影響其他呼叫。
 *
 * @param {Object} page 輸入Playwright Page
 * @param {Object} opt 輸入設定物件，須為一般物件，只讀其自有屬性；各鍵給了而無效即拋錯，先於對頁面之任何操作
 * @param {String} opt.text 輸入其中一個提示須含之文字非空字串，必給
 * @param {Number} [opt.count=1] 輸入須同時顯示之提示數正整數，預設1
 * @param {String} [opt.selector='div[id^="alt-"]'] 輸入提示之選擇器非空字串，只計最外層符合者(符合者之內另有符合者時不重複計)，預設'div[id^="alt-"]'(wsemi domAlert之容器)
 * @param {Number} [opt.timeout=10000] 輸入等待提示出現之上限毫秒數(0至2147483647，0為只檢查一次，提示未出現即reject)，預設10000
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效；本函數各鍵無效時直接拋錯，目前無會輸出警告之鍵，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @param {Function} run 輸入停住期間執行之函數，可為async函數，通常為截圖
 * @returns {Promise} 回傳Promise，resolve回傳run之結果；等待逾時、run拋錯、執行後提示不足、無法還原時鐘時reject
 * @example
 *
 * import withAlertHeld from 'w-package-tools-e2e/src/withAlertHeld.mjs'
 * import captureStableWithBox from 'w-package-tools-e2e/src/captureStableWithBox.mjs'
 *
 * await page.click('#save')
 * let buf = await withAlertHeld(page, { text: '儲存成功' }, () => captureStableWithBox(page, page.getByText('儲存成功').last()))
 *
 */
async function withAlertHeld(page, opt, run) {
    let rd = getOptReader('w-package-tools-e2e withAlertHeld', opt)
    let text
    let count
    let selector
    let timeout
    try {
        text = rd.strict('text', '', isestr, 'a non-empty string')
        count = rd.strictInt('count', 1, { min: 1 }, 'a positive integer')
        selector = rd.strict('selector', 'div[id^="alt-"]', isestr, 'a non-empty selector string')
        timeout = rd.strictNum('timeout', 10000, { use: 'timer' }, 'a number from 0 to 2147483647')
    }
    catch (err) {
        throw new Error(`withAlertHeld: ${err.message}`)
    }
    if (text === '') {
        throw new Error('withAlertHeld: invalid opt.text: must be a non-empty string') //必給
    }
    if (!isfun(run)) {
        throw new Error('withAlertHeld: invalid run: must be a function')
    }
    let key = genID() //持有者之識別: 隨機值, 同一頁由不同行程或不同份模組操作時亦不相撞

    let res
    let failed = null
    try {
        await waitInPage(page, checkInPage, { selector, text, count, key }, { timeout }).catch((err) => {
            throw err && err.name === 'TimeoutError' ? new Error(`withAlertHeld: ${timeout}ms 內未出現所需之提示(須同時 ${count} 個, 且其一含 opt.text)`) : err
        })
        res = await run()
        let n = await page.evaluate(checkInPage, { selector, text, count, key: '' })
        if (n < count) {
            throw new Error(`withAlertHeld: 執行 run 之後提示已關閉或內容已改變(剩 ${n} 個, 應有 ${count} 個)`)
        }
    }
    catch (err) {
        failed = { err }
    }

    //等待逾時者亦須還原: 頁面可能恰於逾時之際完成檢查而已停住; 還原失敗(頁面已關閉等)不遮蔽先發生之錯誤
    try {
        await page.evaluate(restoreInPage, key)
    }
    catch (err) {
        failed = failed || { err }
    }
    if (failed) {
        throw failed.err
    }
    return res
}


export default withAlertHeld
