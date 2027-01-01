import wpw from 'w-playwright'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import chromiumLaunchArgs from './chromiumLaunchArgs.mjs'


//INSTALL_BUDGET_MS、LAUNCH_HOOK_TIMEOUT_MS: 自w-playwright轉出(單一事實來源，本檔不自行定義第二份數值，w-playwright改值時隨之改變)
//INSTALL_BUDGET_MS為launchBrowser之autoInstall(受管瀏覽器缺檔時之安裝)之預設整體上限，LAUNCH_HOOK_TIMEOUT_MS為使用端before(內含可能遇首次安裝之launchBrowser)之建議時限；
//兩者之推導、與createCdnLocal之before時限(cdn.hookTimeoutMs)合用之建議值見launchBrowser之JSDoc與README之〈瀏覽器之取得與啟動〉
export const INSTALL_BUDGET_MS = wpw.INSTALL_BUDGET_MS
export const LAUNCH_HOOK_TIMEOUT_MS = wpw.LAUNCH_HOOK_TIMEOUT_MS


//reLangStr, 語系字串之語法(同w-playwright之判準: 2~3字母之語言碼加以-相接之1~8字英數子標籤, 單一語系, 總長至多35)
let reLangStr = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/


//isLangStr, 是否為w-playwright採用之語系字串(opt.lang之有效值)
function isLangStr(v) {
    return typeof v === 'string' && v.length <= 35 && reLangStr.test(v)
}


//isLangSwitch, 是否為語系開關(同w-playwright之辨識: 去前置-、不分大小寫、取=之前為lang; 含--lang=xx、-lang=xx、--LANG=xx、--lang、--lang=)
function isLangSwitch(a) {
    return typeof a === 'string' && /^-+lang(?:=|$)/i.test(a)
}


/**
 * 以確定性渲染旗標啟動無頭Chromium，為e2e測試端、標準圖產製端與探測腳本之唯一啟動出口
 *
 * 經自有套件w-playwright啟動(wpw.launchChromium)，不直接使用playwright：預設為無頭並帶chromiumLaunchArgs八旗標(六旗標＋--lang=zh-TW＋--disable-smooth-scrolling)，opt.args另附加於八旗標之後，
 * 並帶autoInstall與installDeps(受管瀏覽器缺檔時安裝一次再啟動，Linux缺系統相依時安裝相依；兩者給布林值可覆寫，非布林值改用預設true)；其餘鍵原樣交給wpw.launchChromium(亦可給其debug、funLog、onTrace、installTimeout)。
 * w-playwright於args之末合併唯一之--disable-features(Playwright預設＋AutofillAiWalletPrivatePasses＋呼叫端自給者)，
 * 停用AutofillAiWalletPrivatePasses使Windows上Chromium 153起之瀏覽器不再以無效密碼替目前使用者呼叫LogonUser(錯誤密碼次數累計將鎖定帳號)。
 * opt.args任一元素無效(如不以-開頭)或連同旗標組逾10000項時w-playwright視整個args為[](旗標組一併失去，含--lang=zh-TW，只留守門之一串與w-playwright補入之主機語系)，故只給合法旗標。
 * 語系：預設以--lang=zh-TW固定應用程式語系(Chromium 159起不再繼承主機系統語系，字型隨語系而變，見chromiumLaunchArgs)，不隨執行機器之系統語系而變；
 * 另以--disable-smooth-scrolling關閉平滑捲動(鍵盤與滾輪之捲動即時到位，不因動畫相位而時序競賽)；呼叫端欲開平滑捲動者於opt.args另給--enable-smooth-scrolling(附加於旗標組之後，實測可開啟，見e2e-launchBrowserScroll [SS02])。
 * 呼叫端自給語系者(opt.args含語系開關，如--lang=en-US、-lang=en-US、--LANG=en-US、--lang；或opt.lang為語系字串或false)以呼叫端者為準，launchBrowser不帶旗標組之--lang，
 * 故最終命令列之語系開關恰為呼叫端所給者(opt.args與opt.lang並存時以opt.args為準，opt.lang被w-playwright忽略；opt.lang為false則不帶任何--lang)；opt.lang為無效值時視為未給，仍用zh-TW。
 * 啟動與安裝之失敗reject w-playwright之固定詞彙錯誤(帶code，如E_LAUNCH、E_BROWSER_MISSING、E_INSTALL、E_ENV)，不附Playwright原錯誤(原錯誤只交opt.funLog)；
 * opt須為一般物件(undefined、null視為未給；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，不拋錯)，只讀其自有屬性；
 * 讀取即拋錯之鍵視為無效而取預設(本函數不解讀之鍵由w-playwright如此處理，opt.debug為true時以固定詞彙警告)，呼叫端所拋錯誤之內容不進入回傳之錯誤與警告
 *
 * 安裝之整體上限：autoInstall(預設true)之安裝有真實上限opt.installTimeout(毫秒；預設INSTALL_BUDGET_MS，w-playwright 1.0.6起為15分鐘；0表不限，須明確給0才不限；
 * 受管瀏覽器與Linux系統相依兩次安裝共用)，逾時即結束安裝子行程樹並reject E_INSTALL。installTimeout與其他未宣告之鍵同樣原樣交給wpw.launchChromium(本函數不解讀、不補預設、不改寫；無效值由w-playwright依其規則改用預設)，
 * 多行程並行首次安裝時後到者等Playwright安裝目錄鎖之時間亦在此上限內(實際等候上限約7.8分鐘，較小者先到，見w-playwright README)。
 *
 * before時限：使用端之before(內含可能遇首次安裝之launchBrowser)請掛this.timeout(LAUNCH_HOOK_TIMEOUT_MS)，不沿用mocha全域之逾時(如180秒)；
 * 本檔自w-playwright轉出INSTALL_BUDGET_MS與LAUNCH_HOOK_TIMEOUT_MS(值以w-playwright為準，本檔不另定義；LAUNCH_HOOK_TIMEOUT_MS ＝ INSTALL_BUDGET_MS ＋ 結束安裝子行程樹之等待上限10秒 ＋ 啟動逾時預設3分鐘 ＋ 餘裕1分鐘)，
 * 呼叫端另給installTimeout者，時限以差額調整：LAUNCH_HOOK_TIMEOUT_MS − INSTALL_BUDGET_MS ＋ installTimeout(installTimeout給0即不限，此時before亦無有限之建議時限)；
 * 另給timeout(Playwright之啟動逾時，預設3分鐘)者，同理以其取代該項(再加上timeout與3分鐘之差額)。
 * 同一個before先後做「首次瀏覽器安裝」與「createCdnLocal之cdn.ensure()」者，兩段最壞時間相加：串行(先await cdn.ensure()再await launchBrowser())掛this.timeout(cdn.hookTimeoutMs + LAUNCH_HOOK_TIMEOUT_MS)(取兩者較大者不足以涵蓋兩段皆最壞)，
 * 以Promise.all並行者取兩者較大者，分在兩個before者各掛各自之時限(cdn.hookTimeoutMs與LAUNCH_HOOK_TIMEOUT_MS)；mocha之時限上限為2147483647毫秒。
 *
 * @param {Object} [opt={}] 輸入wpw.launchChromium(即Playwright chromium.launch加w-playwright自用鍵)之設定物件，預設{}
 * @param {Boolean} [opt.headless=true] 輸入是否無頭布林值，預設true(無頭且未給channel時為Playwright受管之headless shell)
 * @param {Array} [opt.args=[]] 輸入附加於旗標組(八旗標)後之旗標字串陣列，非陣列時忽略；含語系開關時不帶旗標組之--lang，預設[]
 * @param {String|Boolean} [opt.lang] 輸入啟動語系(語系字串如'en-US'，或false表不帶任何--lang)，由w-playwright處理；有效值時launchBrowser不帶旗標組之--lang，無效值視為未給，預設未給(用zh-TW)
 * @param {Boolean} [opt.autoInstall=true] 輸入受管瀏覽器缺檔時是否安裝一次再啟動布林值，非布林值時用預設，預設true
 * @param {Boolean} [opt.installDeps=true] 輸入Linux缺系統相依時是否安裝相依布林值(安裝子行程不接主控台輸入，須互動輸入密碼之sudo會失敗)，非布林值時用預設，預設true
 * @param {Number|String} [opt.installTimeout] 輸入autoInstall之整體安裝上限毫秒(有效數字0~2147483647，數字字串轉值後使用；0表不限，須明確給0才不限)，原樣交給wpw.launchChromium，預設未給(由w-playwright採INSTALL_BUDGET_MS)，無效值時w-playwright改用其預設
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.args、opt.autoInstall、opt.installDeps無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，接收本函數之警告(msg, { fn, reason, key })，並原樣交給wpw.launchChromium而接收其安裝輸出與啟動失敗之原錯誤；未給則本函數之警告用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳Browser，reject回傳帶code之錯誤
 * @example
 *
 * import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from 'w-package-tools-e2e/src/launchBrowser.mjs'
 *
 * let browser = await launchBrowser()
 * let page = await browser.newPage()
 * await page.goto('http://127.0.0.1:8080')
 * await browser.close()
 *
 * //mocha之before內啟動瀏覽器(可能遇首次安裝)：時限不沿用全域180秒
 * before(async function() {
 *     this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
 *     browser = await launchBrowser()
 * })
 *
 */
async function launchBrowser(opt = {}) {
    //opt 須為一般物件(undefined、null 為未給; 非一般物件各鍵視為未給取預設, 不拋錯)且只讀自有屬性, 本函數所讀之四鍵各讀一次
    let rd = getOptReader('w-package-tools-e2e launchBrowser', opt)
    let extra = rd('args', [], Array.isArray, 'an array', '[]')
    let lang = rd.read('lang')
    //autoInstall、installDeps: 非布林值(含undefined、null)視為未給、改用本函數之預設true(輸入參數檢測K3), 不交由w-playwright之預設false
    let autoInstall = rd('autoInstall', true, isbol, 'a boolean', 'true')
    let installDeps = rd('installDeps', true, isbol, 'a boolean', 'true')

    //語系: 呼叫端自給(opt.args含語系開關、opt.lang為false或有效語系字串)者以呼叫端為準, 旗標組之--lang不帶, 使最終命令列之語系開關不重複(w-playwright對args內兩個--lang原樣保留為兩個, opt.lang於args已有語系開關時被忽略)
    let callerLang = extra.some(isLangSwitch) || lang === false || isLangStr(lang)
    let base = callerLang ? chromiumLaunchArgs.filter((a) => !isLangSwitch(a)) : chromiumLaunchArgs

    //其餘之鍵(headless、channel、timeout、installTimeout、debug、funLog、onTrace 等 Playwright 與 w-playwright 自用鍵; lang 未給者不帶)原樣交給 wpw.launchChromium, 本函數不解讀:
    //  只取一般物件之自有可列舉字串鍵、每鍵只讀一次; 讀取拋錯之鍵照帶為會拋固定詞彙錯誤之存取器, 由 w-playwright 視為無效(不當成未給), 故以屬性描述複製而不以展開運算子讀值
    //  lang 已據以取捨語系旗標, 讀得到者以所讀之值明給(不可列舉者不在上述範圍, 只靠整批轉交會遺漏)
    let omit = ['args', 'autoInstall', 'installDeps']
    let own = { autoInstall, installDeps, args: [...base, ...extra] }
    if (rd.status('lang') !== 'unreadable') {
        omit.push('lang')
        if (lang !== undefined) {
            own.lang = lang
        }
    }
    let o = Object.defineProperties({ headless: true }, Object.getOwnPropertyDescriptors(rd.rest(omit)))

    return wpw.launchChromium(Object.assign(o, own))
}


export default launchBrowser
