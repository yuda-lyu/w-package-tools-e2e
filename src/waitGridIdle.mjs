import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isstr from 'wsemi/src/isstr.mjs'


/**
 * 【ag-grid】等表格靜止：以「內容簽章＋版面幾何」每intervalMs取樣一次，連續stableMs毫秒完全相同才放行
 *
 * 簽章：.ag-cell總數、指定列(rowIndex)各儲存格之欄位id與前30字、中央欄容器／標頭／首列之矩形、水平與垂直捲動量。
 * why：只看文字之簽章抓不到1px位移，兩次雙重requestAnimationFrame(約4個frame)之觀察窗太短，技能列為已驗證無效之手法；
 * 本函數取代各測試檔手寫之雙重rAF判斷。頁面無表格(.ag-center-cols-viewport)時立即放行，但minCells大於0時視為未就緒(等表格出現)；
 * requireSelector未出現、儲存格數少於minCells或(requireScrollLeftZero時)水平捲動量不為0之取樣視為未就緒並重新計時；逾時拋錯。
 * 逾時與靜止時間以頁面之performance.now計(2026-12-24起；原為Date.now)，於withAlertHeld停住Date.now之期間照常成立與逾時
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，不拋錯)，只讀其自有屬性；給了而無效(型別不符、超出範圍)之鍵取預設、不拋錯，預設{}
 * @param {Number} [opt.stableMs=1000] 輸入須連續相同之毫秒數(0至2147483647)，預設1000
 * @param {Number} [opt.intervalMs=100] 輸入取樣間隔毫秒數(0至2147483647)，預設100
 * @param {Number} [opt.timeout=15000] 輸入逾時毫秒數(0至2147483647，0為只取樣一次：頁面無表格者放行，其餘因無從判定靜止而reject)，預設15000
 * @param {String} [opt.scope=''] 輸入限定範圍之選擇器前綴字串(例如對話框內之表格)，預設''
 * @param {String} [opt.requireSelector=null] 輸入須已出現之選擇器字串(例如某欄之標頭)，預設null
 * @param {Number} [opt.rowIndex=0] 輸入納入簽章之列row-index，預設0
 * @param {Number} [opt.minCells=0] 輸入至少須有之儲存格數，預設0；大於0時表格尚未出現亦視為未就緒
 * @param {Boolean} [opt.requireScrollLeftZero=false] 輸入是否要求水平捲動量為0布林值，預設false
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve代表已靜止，逾時reject
 * @example
 *
 * import waitGridIdle from 'w-package-tools-e2e/src/waitGridIdle.mjs'
 *
 * await waitGridIdle(page, { requireSelector: '.ag-header-cell[col-id="token"]', requireScrollLeftZero: true })
 *
 */
async function waitGridIdle(page, opt = {}) {
    //opt 須為一般物件(非一般物件各鍵視為未給)且只讀自有屬性; 給了而無效(型別不符、超出範圍)之鍵取預設、不拋錯
    let rd = getOptReader('w-package-tools-e2e waitGridIdle', opt)
    let stableMs = rd.num('stableMs', 1000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let intervalMs = rd.num('intervalMs', 100, { use: 'timer' }, 'a number from 0 to 2147483647')
    let timeout = rd.num('timeout', 15000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let scope = rd('scope', '', isstr, 'a string', '\'\'')
    let requireSelector = rd('requireSelector', null, isestr, 'a non-empty string', 'null')
    let rowIndex = rd.int('rowIndex', 0, { use: 'safe', min: 0 }, 'a non-negative integer')
    let minCells = rd.int('minCells', 0, { use: 'safe', min: 0 }, 'a non-negative integer')
    let requireScrollLeftZero = rd('requireScrollLeftZero', false, isbol, 'a boolean', 'false')
    let ok = await page.evaluate(async (o) => {
        let sel = (s) => (o.scope ? `${o.scope} ${s}` : s)
        let rect = (e) => {
            if (!e) return ''
            let r = e.getBoundingClientRect()
            return `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`
        }
        //回傳 { skip } 代表頁面無表格; null 代表未就緒; { sig } 為簽章
        let sample = () => {
            let body = document.querySelector(sel('.ag-center-cols-viewport'))
            if (!body) return o.minCells > 0 ? null : { skip: true }
            if (o.requireSelector && !document.querySelector(o.requireSelector)) return null
            if (o.requireScrollLeftZero && body.scrollLeft !== 0) return null
            let cells = document.querySelectorAll(sel('.ag-cell'))
            if (cells.length < o.minCells) return null
            let row = Array.from(document.querySelectorAll(sel(`.ag-row[row-index="${o.rowIndex}"] .ag-cell`)))
            return {
                sig: JSON.stringify([
                    cells.length,
                    row.map((c) => `${c.getAttribute('col-id') || ''}:${(c.innerText || '').slice(0, 30)}`),
                    rect(document.querySelector(sel('.ag-center-cols-container'))),
                    rect(document.querySelector(sel('.ag-header'))),
                    rect(document.querySelector(sel('.ag-row'))),
                    body.scrollLeft,
                    body.scrollTop,
                ]),
            }
        }
        let deadline = performance.now() + o.timeout //不用 Date.now: withAlertHeld 會停住它, 停住期間將永不逾時亦永不滿足靜止時間
        let prev = null
        let since = 0
        do {
            let s = sample()
            if (s && s.skip) return true
            let now = performance.now()
            if (!s) {
                prev = null
            }
            else if (s.sig !== prev) {
                prev = s.sig
                since = now
            }
            else if (now - since >= o.stableMs) {
                return true
            }
            //至少取樣一次; 逾時後不再睡
            if (performance.now() >= deadline) break
            await new Promise((resolve) => setTimeout(resolve, o.intervalMs))
        } while (performance.now() < deadline)
        return false
    }, { stableMs, intervalMs, timeout, scope, requireSelector, rowIndex, minCells, requireScrollLeftZero })
    if (!ok) {
        throw new Error(`waitGridIdle 超過 ${timeout}ms 表格仍未靜止${requireSelector ? ` (或未出現 ${requireSelector})` : ''}`)
    }
}


export default waitGridIdle
