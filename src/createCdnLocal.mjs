import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { Transform, Writable } from 'stream'
import { pipeline } from 'stream/promises'
import fsDownloadFileVerify from 'wsemi/src/fsDownloadFileVerify.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import fsGetFileBasicHash from 'wsemi/src/fsGetFileBasicHash.mjs'
import pmMap from 'wsemi/src/pmMap.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import delay from 'wsemi/src/delay.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import getTrace from 'wsemi/src/getTrace.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import chkValues from 'wsemi/src/chkValues.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import createDirLock from './createDirLock.mjs'
import loadCdnManifest from './loadCdnManifest.mjs'
import { maskUrl, maskUrlText } from './urlMaskKit.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'


//時限常數(毫秒)，供使用端之before掛this.timeout(CDN_HOOK_TIMEOUT_MS)，不沿用mocha全域之逾時
//下載預算：持鎖者逾預算不再派發新檔(進行中之檔另受單檔上限約束，故最壞結束於 預算 + 單檔上限)
export const CDN_BUDGET_MS = 15 * 60 * 1000

//單檔下載整體上限(含重試)
export const CDN_FILE_TOTAL_MS = 120 * 1000

//殘留判定時長：持鎖者心跳逾此即視為殘留，須大於單檔上限(使慢檔不被誤判為殘留)
export const CDN_LOCK_STALE_MS = CDN_FILE_TOTAL_MS + 30 * 1000

//等候者之等候上限：須涵蓋持鎖者之最壞結束時刻(預算 + 單檔上限 + 清殘留與回驗等收尾之餘裕 30 秒)，且大於殘留判定時長
export const CDN_WAIT_MS = CDN_BUDGET_MS + CDN_FILE_TOTAL_MS + 30 * 1000

//取得點(before)之時限：等候(上限CDN_WAIT_MS)後可能接手為持鎖者而自行下載(預算 + 單檔上限)，再加餘裕
export const CDN_HOOK_TIMEOUT_MS = CDN_WAIT_MS + CDN_BUDGET_MS + CDN_FILE_TOTAL_MS + 60 * 1000


let MAX_TIMER_MS = 2147483647

//空內容之sha256(opt.stubs之空腳本以此釘選，內容為0位元組)
let EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

//URL之預設埠(回送位址之埠判定用：網址未寫埠時依協定)
let DEFAULT_PORTS = { 'http:': 80, 'https:': 443, 'ws:': 80, 'wss:': 443 }

//createCdnLocal所包之fetch補丁之標記(跨模組實例共用，供取得下載用之原生fetch時剝除)
let WRAPPED = Symbol.for('w-package-tools-e2e.createCdnLocal.fetch')

let seqInst = 0

//目前已經 install 安裝(啟動後鉤子與選配之 fetch 補丁)之實例編號(模組層狀態，同一行程內只容許一個實例安裝；restore 與 suspendInstall 期間釋出)，無者為 null
let installedId = null


function mkErr(code, msg, extra = {}) {
    let err = new Error(msg)
    err.code = code
    return Object.assign(err, extra)
}


//網路請求(http、https、ws、wss)；data:、blob:、about:、file: 等非網路請求不屬外部請求
let isNetworkUrl = (u) => /^(https?|wss?):\/\//i.test(u)


let isLoopbackHost = (h) => {
    let s = String(h).toLowerCase()
    return s === 'localhost' || s.endsWith('.localhost') || s === '[::1]' || s === '::1' || /^127(\.\d{1,3}){3}$/.test(s)
}


let MIMES = {
    css: 'text/css; charset=utf-8',
    js: 'application/javascript; charset=utf-8',
    mjs: 'application/javascript; charset=utf-8',
    cjs: 'application/javascript; charset=utf-8',
    json: 'application/json; charset=utf-8',
    map: 'application/json; charset=utf-8',
    html: 'text/html; charset=utf-8',
    htm: 'text/html; charset=utf-8',
    txt: 'text/plain; charset=utf-8',
    wasm: 'application/wasm',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    ico: 'image/x-icon',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
}


/**
 * 依網址之副檔名回傳content-type字串(未知者為application/octet-stream)，供路由與Node端fetch補丁回應本地副本使用
 *
 * @param {String} url 輸入網址字串
 * @returns {String} 回傳content-type字串
 * @example
 *
 * import { cdnMimeOf } from 'w-package-tools-e2e/src/createCdnLocal.mjs'
 *
 * console.log(cdnMimeOf('https://cdn.example.com/a/b.mjs?v=1'))
 * // => 'application/javascript; charset=utf-8'
 *
 */
export function cdnMimeOf(url) {
    let ext = ''
    try {
        let m = /\.([A-Za-z0-9]+)$/.exec(new URL(url).pathname)
        ext = m ? m[1].toLowerCase() : ''
    }
    catch (err) {}
    return MIMES[ext] || 'application/octet-stream'
}


/**
 * 取得下載用之原生fetch：剝除createCdnLocal所裝之全域fetch補丁(補丁內再連網會被自己攔下)，不剝除他人之補丁；取不到fetch函數回傳null
 *
 * 供createCdnLocal與genCdnManifest取得下載用之fetch，使用端通常不需直接呼叫。
 *
 * @returns {Function|null} 回傳fetch函數，無可用者為null
 * @example
 *
 * import { cdnNativeFetch } from 'w-package-tools-e2e/src/createCdnLocal.mjs'
 *
 * let f = cdnNativeFetch()
 * console.log(typeof f)
 * // => 'function'
 *
 */
export function cdnNativeFetch() {
    let f = globalThis.fetch
    while (isfun(f) && f[WRAPPED]) {
        f = f[WRAPPED].prev
    }
    return isfun(f) ? f : null
}


//fetch 之第一參數轉成網址字串：字串、Request(取 url)、其餘依 fetch 自己之規則轉字串(URL 為 href、帶 toString 之物件)；轉不出者回空字串
let urlOfInput = (input) => {
    try {
        if (typeof input === 'string') {
            return input
        }
        if (input && typeof input === 'object' && typeof input.url === 'string') {
            return input.url
        }
        return String(input)
    }
    catch (err) {
        return ''
    }
}


//正規化網址(依 WHATWG URL：去前後空白與 tab／換行、主機小寫、預設埠省略、路徑正規化)並去片段，作為清單比對之鍵；無法解析(相對網址等)回傳 null
//清單之鍵、瀏覽器端與 Node 端 fetch 之請求網址皆經此，故 fetch(' https://…')、fetch('ht\ttps://…') 與瀏覽器之網址正規化一致，不因寫法不同而繞過判定
let canonOf = (u) => {
    try {
        let x = new URL(String(u))
        x.hash = ''
        return x.href
    }
    catch (err) {
        return null
    }
}


/**
 * 建立測試用之CDN本地副本：依清單取得外部函式庫一次(校驗、內容定址快取、跨行程只下載一次)，並把測試開啟之頁面與Node端fetch之外部網址導到本地副本，清單以外之外部請求一律拋錯
 *
 * 用於讓各套件之測試「不連CDN」(外網不穩時大量轉紅，且測到之內容隨CDN改版而飄)。使用端之測試於開瀏覽器處呼叫routeBrowser、於載入時呼叫patchFetch、於before呼叫ensure，
 * 不改產品程式(src)，產品之預設行為與輸出不變。
 *
 * 取得：依清單(網址 → { sha256, size })下載，經wsemi fsDownloadFileVerify(暫存檔、sha256與大小校驗、原子更名)存為內容定址之檔(檔名即其sha256，置於cacheDir內)；
 * 已備妥且校驗相符者不連網；同內容(sha256相同)之多個網址只取一次；快取內檔案遭損毀(同長度內容不同)即被偵測並只重取該檔；每次下載追加一列到cacheDir/downloads.jsonl(只下載一次之證據)。
 * 離線(opt.offline或環境變數W_CDN_OFFLINE=1)時缺檔不連網，直接拋E_CDN_OFFLINE_MISSING。
 *
 * 跨行程只下載一次：多行程(例如mocha --parallel之多個worker)同時首次取得時，以cacheDir/.lock之資料夾鎖(createDirLock：mkdir原子互斥、owner.json記pid與token、持有者心跳)保證只由一個行程下載，
 * 其餘行程輪詢等候後直接採用其成果。殘留鎖(持有者行程已不存在，或心跳逾staleMs)由等候者以原子改名回收並核對token，回收不誤刪他人新建之鎖；
 * 持鎖者逾budgetMs不再派發新檔，等候者之等候上限waitMs涵蓋持鎖者之最壞結束時刻且大於殘留判定時長；持鎖後先清除已逾殘留判定時長之殘留暫存檔(.part)與墓碑資料夾。
 * 取得(ensure)於本實例內只做一次，失敗亦記住(不讓每個請求重跑整個預算)。
 *
 * 瀏覽器端(routeBrowser)：對Playwright之browser、context或page之context掛上涵蓋全部網址之route(glob為雙星號加斜線加星號)，清單內之網址由本地副本回應(content-type、CORS)，
 * 清單外之http(s)請求中止並記錄違規，清單外之ws(s)連線以routeWebSocket關閉並記錄違規；回送位址(localhost、127.x.x.x、[::1])與opt.allow明列者不屬外部請求，原樣放行(fallback)；
 * data:、blob:、file:等非網路請求不處理。清單內者優先於放行(清單內之網址即使為回送位址亦由本地副本回應)。對browser或直接傳入之context另包裝close()，關閉後若有違規即拋E_CDN_EXTERNAL。
 * route只攔得到「經過route處理器」之請求：放行之回送位址回3xx導向外部、使用端於routeBrowser之後註冊之route(後註冊者先執行)以continue()放走者，route攔不到；
 * 故另對context掛兩個觀察者(涵蓋全部頁面之請求含重新導向之後續請求，皆只記錄、來不及中止)：request事件——清單外且非放行者記為違規；
 * requestfinished事件——清單內之網址之請求完成而不是由本處理器供應者(請求被使用端之route以continue()放走而直達來源、自行fulfill、fetch()後轉供，或重新導向至清單內網址之後續請求)亦記為違規
 * (理由為「未由本地副本供應」；連網時頁面照常載入、測試照過，故不能只靠斷網才發現)。同一請求兩處皆看到時依Request物件去重，只記一筆。
 * 直達來源而連線失敗者發requestfailed，與使用端自己abort分不出，不記(斷網時頁面載入失敗，測試本身即紅)。
 * SharedWorker之請求、任何Worker內之WebSocket、context.request(APIRequestContext)不經route亦無request事件，攔不到(見README限制)。
 * Node端(patchFetch)：覆寫全域fetch，http(s)網址(依fetch自己之解析規則正規化：去前後空白與tab、主機小寫、預設埠省略)只回本地副本，清單外拋E_CDN_EXTERNAL並記錄，回送位址與opt.allow明列者放行，非http(s)原樣放行；回傳還原函數。
 * 只覆寫全域fetch：先於patchFetch保存之fetch參考、http／https模組、undici、全域WebSocket等其他出口不攔。清單之網址亦先正規化再比對，故不因寫法不同(大小寫主機、預設埠)而漏判。
 * 兩者不綁定w-playwright之內部接縫，只用Playwright公開之route(本模組與createDirLock、loadCdnManifest、genCdnManifest只依wsemi，不依賴w-playwright，故可獨立抽出)；isRouted(target)供使用端之啟動出口斷言「沒有漏接」。
 *
 * 啟動出口之接線(首選)：已用w-playwright(1.0.6起)者於測試共用處一行安裝：let restore = cdn.install({ wpw })(wpw為import wpw from 'w-playwright'，由呼叫端注入，本模組不匯入w-playwright；回傳還原函數，於after呼叫)。
 * install把w-playwright之啟動後鉤子(wpw.onBrowserCreated)與選配之Node端fetch補丁(opt.patchFetch)合為一次安裝，取代使用端各自手寫之「掛鉤子、選配補fetch、任一步失敗全部撤回、重複呼叫不重複掛」接線；
 * 鉤子套在「最終回傳給呼叫端之瀏覽器」上(Browser或launchChromiumPersistent之持久BrowserContext，routeBrowser皆接受)，與setBrowserTypeForTest(替換、非疊放)正交：不論各處如何啟動(含使用端自設之setBrowserTypeForTest替身內直接next())皆生效，
 * 使用端不必在各替身內自行包路由；鉤子內await routeBrowser(target, { failOnClose })後斷言已掛(isRouted)，失敗之處置與routeLaunch同一份(發'route-launch-failed'事件、把遮蔽後之原因印到stderr、原錯誤照拋；stderr前綴為createCdnLocal.install)，鉤子不關閉瀏覽器，由w-playwright先關閉該瀏覽器再reject E_LAUNCH_HOOK(固定詞彙，原錯誤只交其funLog)；
 * 鉤子套在替身之回傳值上，替身若回傳非Playwright物件(測試用假瀏覽器)，routeBrowser拋E_CDN_ARG而啟動reject E_LAUNCH_HOOK，故載入時即全域安裝者，以假物件替身驗接線之測試須先還原(或以suspendInstall暫停，或只在需要路由之describe內才安裝)。
 * mocha：cdn.useMocha({ install: () => cdn.install({ wpw }) })(useMocha之install收routeLaunch而不使用它，其回傳之還原函數於after呼叫)，無新增選項；巢狀describe可各自呼叫，沿用已完成之安裝者(外層describe或他處所裝)其after不撤回，由安裝者自己還原。
 * 不依w-playwright者(或要在單一啟動出口以斷言保證)用下列選項：routeLaunch(next)與useMocha({ install })，或啟動後自行routeBrowser。
 *
 * install(opt)同步執行，回傳還原函數：opt須為一般物件，opt.wpw必給(須為具函數onBrowserCreated之物件，無效即拋E_CDN_ARG，不靜默略過鉤子；opt非一般物件亦拋)，
 * opt.patchFetch(布林值，預設false)為true時另呼叫patchFetch()，opt.failOnClose(布林值，預設true)傳給routeBrowser，二者非布林值視為未給。先掛鉤子、後補fetch；補fetch拋錯時撤回鉤子、回到未安裝並照拋原錯誤(之後可重試)。
 * 冪等：已安裝時以相同之wpw、patchFetch與failOnClose再呼叫回傳同一個還原函數(不重複掛)，任一不同拋E_CDN_ARG且不動既有安裝(同一個還原函數，任一處呼叫即全部撤回，故自行接線者只由最先安裝處還原)；還原函數重複呼叫無作用，還原後可再install，舊之還原函數對其後之新安裝無作用。
 * 同一行程內只容許一個createCdnLocal實例處於安裝狀態(模組層狀態，否則同一瀏覽器被兩個實例各包一層而違規記到錯的實例)：另一實例已安裝時install拋E_CDN_ARG，還原或暫停時釋出。
 * 還原順序為先鉤子後fetch補丁；還原函數拋錯只把遮蔽後之原因印到stderr、不跳過其餘項目。若使用端在install({ patchFetch: true })之前已自行呼叫patchFetch()，patchFetch對同一實例冪等(同一個補丁)，install之還原亦會撤回該補丁。
 * 復裝(暫停後)之鉤子重新註冊於w-playwright之鉤子清單之末(註冊次序即執行次序)；w-playwright於啟動當下取鉤子清單之快照，暫停或還原前已開始之啟動仍依其快照。
 *
 * suspendInstall(fn)為async：於fn執行期間暫時撤回本實例之安裝(鉤子與fetch補丁)，fn結束(含拋錯)後以原選項復裝，回傳fn之結果或照拋其錯誤；
 * 用途：同一程序內改由另一實例(例如第二份清單)接管同一個瀏覽器，或要啟動一個完全不經路由之瀏覽器。未安裝、fn非函數、已在暫停中(巢狀或並行)皆拋E_CDN_ARG且不動任何狀態；暫停期間install拋E_CDN_ARG；
 * 暫停期間呼叫還原函數者fn結束後不復裝；復裝失敗(例如fn內另一實例仍安裝著)拋錯並回到未安裝，fn自身亦拋錯者以fn之錯誤為準、復裝之失敗(含code與遮蔽後之原因)印到stderr(不置於cause)。
 *
 * 本機檔來源(opt.sources)與空腳本(opt.stubs)：清單內之網址可改取自本機檔(不下載)，未釘版之外部腳本可改以0位元組之空內容供應。
 * 本機檔照清單之sha256與大小校驗後才入內容定址快取(邊讀邊算、與清單不符即拒收並清除暫存檔，E_CDN_SOURCE，不改走下載)，故不產生「清單有、檔來自他處而不校驗」之缺口；
 * 已備妥之快取不讀本機檔，快取損毀時自本機檔重補；有本機來源者離線照常補齊(不連網)，同內容(sha256相同)之多個網址只要有一個有本機來源即不下載，
 * 同內容有多個本機來源時全部逐一校驗、任一不符即拒收(不因順序擇一)；stats().sourced計自本機來源補入之內容數。
 * 空腳本併入有效清單(stats().files與stubs計入)，內容為空檔(sha256固定)，網址已在清單內者須同為空檔，否則拋錯(清單與opt.stubs不得各說各話)。
 *
 * 啟動出口之接線(不依w-playwright之選項)：routeLaunch(next, ...args)呼叫next(...args)啟動瀏覽器，啟動後掛routeBrowser並斷言已掛(isRouted)，掛失敗時先關閉已啟動之瀏覽器再拋原錯誤
 * (啟動函數之替身內拋出之錯誤常被改寫為固定訊息而隱藏原因，故失敗時先把原因經遮蔽(其內之網址只留來源與路徑)後印到stderr，並發'route-launch-failed'事件)；
 * useMocha(opt)於mocha之describe內註冊before(this.timeout對齊hookTimeoutMs並ensure)、beforeEach／afterEach(每案前取違規標記、案後斷言自標記起無新增違規)，
 * opt.install(routeLaunch)於取得之後呼叫、其回傳之函數於after還原(例如安裝w-playwright之setBrowserTypeForTest替身)，使各使用端免自寫接線。
 *
 * before之時限：useMocha之before與使用端自掛之取得點，時限為hookTimeoutMs(＝CDN_HOOK_TIMEOUT_MS，不沿用mocha全域之180秒)；其內只含cdn.ensure()，不啟動瀏覽器。
 * (hookTimeoutMs未自給budgetMs等時限者等於CDN_HOOK_TIMEOUT_MS，自給者為實例之實際值)同一個before還要啟動瀏覽器(可能遇首次瀏覽器安裝，其建議時限為w-playwright之LAUNCH_HOOK_TIMEOUT_MS，launchBrowser.mjs亦具名轉出)者：
 * 串行(先await cdn.ensure()再啟動)兩段最壞時間相加，掛this.timeout(cdn.hookTimeoutMs + LAUNCH_HOOK_TIMEOUT_MS)；Promise.all並行者取兩者較大者；分在兩個before者各掛各自之時限。mocha之時限上限為2147483647毫秒。
 *
 * 違規之判定：violationMark()於測試前取標記、assertNoViolation(mark)於測試後斷言「自標記起無新增違規」，涵蓋close()未被呼叫或其錯誤被呼叫端吞掉者；
 * 以事件(onTrace)而非延時同步。事件(凍結物件{ type, ... }，同wsemi getTrace)：'lock-acquired'(取得鎖)、'lock-wait'(首次發現鎖被占用)、'lock-poll'(每輪等候)、'lock-stale-judged'(判定鎖殘留，尚未回收，
 * 此時同步呼叫之回調可進行檔案操作以重現交錯)、'lock-stale-reclaimed'、'swept'(含n，清除之殘留項數)、'downloaded'(含url)、'sourced'(含kind、url，自本機來源補入之一個內容，kind為'file'或'empty')、'ready'、'served'(含kind、url)、'violation'(含kind、url、reason)、
 * 'route-launch-failed'(含code，routeLaunch與install之鉤子掛路由失敗，同一份處置)。
 *
 * 錯誤(皆帶code)：E_CDN_ARG(參數無效：未給manifest、cacheDir、allow、sources、stubs或loopbackPorts無效或互相矛盾、routeLaunch與useMocha之參數不符、routeBrowser與assertNoViolation之參數不符、install之wpw無效或與既有安裝之選項不同、另一實例已安裝、暫停中install、suspendInstall之未安裝／fn非函數／已暫停／復裝時另一實例已安裝)、E_CDN_MANIFEST(清單不合法，或正規化後相同之網址內容矛盾)、
 * E_CDN_OFFLINE_MISSING(離線缺檔，err.missing為[{url,sha256,size,cachePath}]，只列須連網者，訊息只含檔名)、E_CDN_ACQUIRE_TIMEOUT(下載逾預算或等候他行程逾時)、E_CDN_VERIFY(回驗仍缺)、
 * E_CDN_SOURCE(opt.sources之本機檔或空腳本無法補入快取，err.reason為'missing'、'not-file'、'unreadable'、'size-mismatch'、'sha256-mismatch'、'cache-write'(寫入快取失敗，不是來源檔之問題，原錯誤置於err.cause)，訊息只含網址不含本機路徑與sha256)、
 * E_CDN_ROUTE(routeLaunch：啟動之瀏覽器未掛路由)、E_CDN_EXTERNAL(清單外之外部請求，err.violations為違規陣列)、E_CDN_UNAVAILABLE(清單內之網址而本地副本不可用，Node端fetch)、E_CDN_DOWNLOAD(無可用之fetch等)，
 * 下載失敗沿用fsDownloadFileVerify之code(如E_HASH_MISMATCH、E_HTTP)。交給使用端之網址(錯誤之cdnUrl與missing[].url、違規紀錄、事件、快取資料夾內之下載紀錄檔)與訊息內之網址一律只留來源與路徑(不含查詢、片段與帳密段)，底層錯誤之訊息另遮該網址之查詢值與密碼(只有帳號者為其帳號)；故不能以之作為清單之鍵，同來源同路徑而查詢不同者亦無從由此分辨。
 *
 * 設定物件opt須為一般物件(原型為Object.prototype或null，只讀其自有屬性、每鍵只讀一次)，undefined、null與非一般物件(陣列、函數、類別實例等)視為未給(必給之opt.manifest缺而拋E_CDN_ARG)。
 * 安全相關之opt(影響信任範圍、檔案落點或檔案來源者：manifest、cacheDir、allow、sources、stubs、loopbackPorts)給了而無效(含存取器讀取拋錯)即拋錯(fail-closed)，不改用預設；其餘opt非預期之輸入視為未給、改用預設(不報錯；opt.debug為true時另輸出不含值之警告)。
 *
 * @param {Object} opt 輸入設定物件
 * @param {Object|String} opt.manifest 輸入清單物件，或清單JSON檔之路徑字串，必給，格式見loadCdnManifest
 * @param {String} [opt.cacheDir='test/_cache/cdn'] 輸入快取資料夾路徑字串(相對於process.cwd()解析)，多行程須用同一資料夾才能共用，於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)，預設'test/_cache/cdn'；使用端須自行將其列入.gitignore(與.npmignore)
 * @param {Boolean} [opt.offline] 輸入是否離線之布林值，未給(含非布林值)時由環境變數W_CDN_OFFLINE(1或true)決定，預設false
 * @param {Number} [opt.budgetMs=900000] 輸入下載預算毫秒數(大於0且不超過2147483647之數字或十進位數字字串)，預設900000(15分鐘)；超界或非預期之輸入視為未給
 * @param {Number} [opt.fileTimeoutMs=120000] 輸入單檔下載整體上限毫秒數(含重試；範圍同budgetMs)，預設120000(2分鐘)；超界或非預期之輸入視為未給
 * @param {Number} [opt.staleMs] 輸入殘留判定時長毫秒數(範圍同budgetMs)，預設fileTimeoutMs + 30000(超過2147483647者以2147483647計；建議大於單檔上限，使慢檔不被誤判為殘留；明確給定者不檢查)；超界或非預期之輸入視為未給
 * @param {Number} [opt.waitMs] 輸入等候他行程之上限毫秒數(範圍同budgetMs)，預設max(budgetMs + fileTimeoutMs + 30000, staleMs + 30000)(超過2147483647者以2147483647計；建議涵蓋持鎖者之最壞結束時刻並大於殘留判定時長；明確給定者不檢查)；超界或非預期之輸入視為未給
 * @param {Number} [opt.pollMs=200] 輸入等候輪詢間隔毫秒數(範圍同budgetMs)，預設200；超界或非預期之輸入視為未給
 * @param {Number} [opt.concurrency=6] 輸入並行下載數(1至32之整數或其十進位數字字串)，預設6；非預期之輸入視為未給
 * @param {Number} [opt.maxAttempts=3] 輸入單檔最多嘗試次數(1至10之整數或其十進位數字字串)，預設3；非預期之輸入視為未給
 * @param {Number} [opt.retryDelayMs=1000] 輸入單檔重試間隔基數毫秒數(0至2147483647之數字或十進位數字字串)，預設1000；超界或非預期之輸入視為未給
 * @param {Function} [opt.fetch] 輸入下載用之fetch函數(供測試以夾具伺服器驗取得流程)，預設為原生fetch(剝除本模組之補丁)；非函數視為未給
 * @param {Boolean} [opt.allowLoopback=true] 輸入是否放行回送位址之任何埠之請求(全有或全無)，預設true(測試之頁面多由本機伺服器提供)；非布林值視為未給；頁面皆為setContent、不連本機服務者建議設false(預設拒絕)；
 * 只放行指定之埠請改給opt.loopbackPorts；明確給false又給非空之loopbackPorts為矛盾，拋E_CDN_ARG
 * @param {Array} [opt.loopbackPorts] 輸入只放行之回送埠陣列(元素為1至65535之整數或其十進位數字字串，未寫埠之網址依協定之預設埠：http與ws為80、https與wss為443)，給了者以它為準(優先於allowLoopback之全放行)：
 * 只有埠在其內之回送位址請求放行，其餘回送位址之請求視為外部；[]為不放行任何回送位址；opt.allow明列者仍可另放行(聯集)；清單內之網址仍優先由本地副本回應；預設未給(沿用allowLoopback)；給了而無效即拋錯
 * @param {Object} [opt.sources] 輸入「網址 → 本機檔案路徑」之一般物件(原型為Object.prototype或null，含他realm者；路徑相對於process.cwd()解析)，使清單內之網址改取自本機檔而不下載，本機檔須與清單之sha256與大小相符(不符E_CDN_SOURCE)；
 * 網址須在清單內且不得同時列入opt.stubs，同網址正規化後不得重複；預設未給；給了而無效即拋錯
 * @param {Array} [opt.stubs] 輸入空腳本陣列(元素為http(s)網址字串，或{ url, type }，type為content-type，供副檔名無法判定類型之網址使用)，這些網址以0位元組之空內容供應並併入有效清單，
 * 供未釘版、測試不需其內容之外部腳本使用；網址已在清單內者須同為空檔；預設未給；給了而無效即拋錯
 * @param {Array} [opt.allow=[]]輸入額外放行之外部請求，元素為RegExp(比對完整網址，須自行錨定)或函數(url)=>Boolean(須恰回傳true才放行；async函數回傳Promise視為不放行，拋錯亦視為不放行)，預設[]；元素型別不符即拋錯
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，預設null；非函數視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於非安全相關之opt無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{ensure,routeBrowser,routeLaunch,useMocha,install,suspendInstall,isRouted,patchFetch,violationMark,assertNoViolation,getViolations,lookup,fileOf,stats,cacheDir,lockDir,journalFp,timeouts,hookTimeoutMs}；
 * install({wpw,patchFetch,failOnClose})同步回傳還原函數(見上述「啟動出口之接線(首選)」)；suspendInstall(fn)回傳Promise，resolve為fn之結果；
 * ensure()回傳Promise(本實例內只做一次)；routeBrowser(target,{failOnClose})回傳Promise，resolve為傳入之browser或context，傳入page者為其context；對同一目標並行呼叫者共用同一次掛接(failOnClose依先到者)，皆於掛接完成後才resolve(context已隨其browser掛接或正在掛接者，再以該context呼叫不另檢查其close()，違規由browser.close()拋出；browser掛接一開始即含其當下全部context)，掛失敗則皆reject且可重試；第二參數須為一般物件(非一般物件視為未給)，failOnClose預設true，非布林值視為未給；
 * routeLaunch(next,...args)回傳Promise，resolve為next(...args)啟動並掛好路由之browser，掛失敗時先關閉瀏覽器再reject原錯誤；
 * useMocha({hooks,ensure,guard,install})於mocha環境註冊掛鉤，無回傳(參數須為一般物件，非一般物件視為未給；hooks為{before,beforeEach,afterEach,after}，預設取globalThis之mocha全域，非物件視為未給，缺掛鉤拋E_CDN_ARG；ensure與guard預設true，非布林值視為未給；install為函數，收routeLaunch，回傳還原函數，非函數視為未給)；
 * isRouted(target)回傳該browser、context或page之context是否已經本實例routeBrowser掛接完成(掛接進行中為false)；
 * patchFetch()回傳還原函數；violationMark()回傳標記；assertNoViolation(mark)無違規無回傳、有違規拋E_CDN_EXTERNAL；
 * getViolations()回傳全部違規之複本；lookup(url)回傳清單項目{sha256,size,type?}之凍結副本或null(網址先正規化並去片段)；fileOf(url)回傳快取檔路徑(不在清單即拋E_CDN_EXTERNAL)；
 * stats()回傳{files,contents,ready,downloaded,sourced,stubs,served:{browser,fetch},violations,offline,cacheDir,routed:{calls,attached,repeated,failed},installed}之快照(sourced為自本機來源補入之內容數，stubs為空腳本網址數；
 * routed為routeBrowser之計數，calls為目標有效之呼叫數(含經install與routeLaunch者)，attached為新掛成功、repeated為對已掛之目標再呼叫、failed為掛失敗，全部完成後calls＝attached＋repeated＋failed；
 * installed為本實例是否處於install之安裝狀態，暫停期間為false)；
 * timeouts為{budgetMs,fileTimeoutMs,staleMs,waitMs,hookTimeoutMs}，hookTimeoutMs為建議之before時限
 * @example
 *
 * import wpw from 'w-playwright'
 * import createCdnLocal from 'w-package-tools-e2e/src/createCdnLocal.mjs'
 * import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'
 *
 * let cdn = createCdnLocal({ manifest: './test/tools/cdn.manifest.json' })
 * cdn.patchFetch() //Node端fetch
 *
 * describe('demo', function() {
 *     cdn.useMocha() //before取得(時限對齊下載預算)、每案前後夾violationMark／assertNoViolation(自標記起有清單外之外部請求即失敗)
 *     let restore = null
 *     before(function() {
 *         restore = cdn.install({ wpw }) //首選：一行，其後任何經w-playwright啟動之瀏覽器(含launchBrowser、使用端自設setBrowserTypeForTest之替身)皆已掛路由；要連Node端fetch一併攔則加patchFetch: true
 *     })
 *     after(function() {
 *         restore()
 *     })
 *     it('page', async function() {
 *         let browser = await launchBrowser() //經鉤子掛好routeBrowser，其newContext/newPage之頁面導向本地副本
 *         let page = await browser.newPage()
 *         await page.setContent('<script src="https://cdn.example.com/lib.js"></script>')
 *         await browser.close() //有違規則於關閉後拋E_CDN_EXTERNAL
 *     })
 * })
 *
 * //mocha接線合為一行：cdn.useMocha({ install: () => cdn.install({ wpw }) }) //before取得並安裝、after還原，每案前後夾違規斷言
 *
 * //暫停安裝(同一程序內啟動一個不經路由之瀏覽器；fn結束後自動復裝)：
 * //let raw = await cdn.suspendInstall(async () => launchBrowser())
 *
 * //不依w-playwright者：let browser = await cdn.routeLaunch(() => launchBrowser()) //啟動後掛routeBrowser並斷言已掛
 *
 */
function createCdnLocal(opt) {
    //opt: undefined、null 為未給, 非一般物件視為未給(V4); 各鍵只讀自有屬性、只讀一次(V11)
    //  給了而無效之鍵視為未給, 改用預設(K3); 例外為 manifest、stubs、sources、cacheDir、allow、loopbackPorts(信任範圍、檔案落點與來源): 給了而無效(含存取器讀取拋錯)即拋 E_CDN_ARG
    let rd = getOptReader('w-package-tools-e2e createCdnLocal', opt, {
        keys: ['manifest', 'stubs', 'sources', 'cacheDir', 'allow', 'allowLoopback', 'loopbackPorts', 'offline', 'budgetMs', 'fileTimeoutMs', 'staleMs', 'waitMs', 'pollMs', 'concurrency', 'maxAttempts', 'retryDelayMs', 'fetch', 'onTrace'],
    })
    let argErr = (msg) => mkErr('E_CDN_ARG', `createCdnLocal: ${msg}`)

    //K3 例外鍵之嚴格讀取: 未給取 def; 給了而無效(未通過 check 或存取器讀取拋錯)拋 E_CDN_ARG, 訊息為 'createCdnLocal: invalid opt.<鍵>: must be <種類>';
    //  opt 給了而非一般物件(V4)者一律已由必給之 manifest 先拒(其後才呼叫本函數, 'invalid opt: must be a readable object' 不會出現)
    let strict = (key, def, check, desc) => {
        try {
            return rd.strict(key, def, check, desc)
        }
        catch (err) {
            throw argErr(err.message)
        }
    }

    //清單(信任範圍)：必給(未給含 opt 非一般物件與存取器讀取拋錯)，無效即拋錯
    let manifestIn = rd.read('manifest')
    if (manifestIn === undefined || manifestIn === null) {
        throw argErr('invalid opt.manifest: must be a manifest object or a manifest file path')
    }
    let manifest = loadCdnManifest(manifestIn)

    //清單之鍵正規化(與請求網址之比對同一形式)；正規化後相同而內容不同者為清單矛盾，拋錯
    let files = new Map()
    for (let [u, e] of Object.entries(manifest.files)) {
        let k = canonOf(u)
        let prev = files.get(k)
        if (prev && (prev.sha256 !== e.sha256 || prev.size !== e.size || prev.type !== e.type)) {
            throw mkErr('E_CDN_MANIFEST', 'createCdnLocal: invalid opt.manifest: must be a manifest without urls that are equal once normalized but differ in content')
        }
        files.set(k, e)
    }

    //空腳本(opt.stubs)：未釘版之外部腳本改以0位元組之空內容供應，併入有效清單(內容為空檔、sha256為固定值，不經網路亦無待校驗之外部內容)；
    //  網址已在清單內者須同為空檔(type不得矛盾)，否則拋錯(清單與opt.stubs不得各說各話)；給了而無效即拋錯(影響信任範圍，fail-closed)
    let stubUrls = new Set()
    let stubList = strict('stubs', null, Array.isArray, 'an array of urls or { url, type } objects')
    if (stubList !== null) {
        for (let i = 0; i < stubList.length; i++) { //以索引走訪(稀疏陣列之空洞視為無效元素，不被略過)
            let s = stubList[i]
            let isObj = !!s && typeof s === 'object' && !Array.isArray(s)
            let url = isObj ? s.url : s
            let type = isObj && s.type !== undefined && s.type !== null ? s.type : undefined
            let one = null
            try {
                if (typeof url !== 'string') {
                    throw new Error('url')
                }
                let ent = { sha256: EMPTY_SHA256, size: 0 }
                if (type !== undefined) {
                    ent.type = type
                }
                one = loadCdnManifest({ schema: 1, files: { [url]: ent } }).files[url] //沿用清單之網址與 type 檢核
            }
            catch (err) {
                throw argErr(`invalid opt.stubs[${i}]: must be an http(s) url string or { url, type } with a printable ASCII type of 1 to 200 characters`)
            }
            let k = canonOf(url)
            let prev = files.get(k)
            if (prev) {
                if (prev.sha256 !== EMPTY_SHA256 || prev.size !== 0 || (one.type !== undefined && prev.type !== undefined && prev.type !== one.type)) {
                    throw argErr(`invalid opt.stubs[${i}]: must be a url that is not in the manifest, or whose manifest entry is an empty file of the same type`)
                }
                if (one.type !== undefined && prev.type === undefined) {
                    files.set(k, { ...prev, type: one.type }) //清單項目未給 type 而空腳本給了：採用宣告之 type(不靜默丟棄)
                }
            }
            else {
                files.set(k, one)
            }
            stubUrls.add(k)
        }
    }

    //本機檔來源(opt.sources)：清單內之網址改取自本機檔(不下載)；本機檔照清單之 sha256 與大小校驗後才入快取，不符即拒收，故不產生「清單有、檔來自他處而不校驗」之缺口
    //  網址須在清單內(不能憑空多供應網址)且非空腳本；給了而無效即拋錯(影響檔案來源，fail-closed)
    let sources = new Map()
    //只收一般物件(Map、Set、類別實例等 Object.entries 取不到項目者會被靜默忽略，須拒收)
    let sourceObj = strict('sources', null, isPlainObj, 'a plain object of url to local file path')
    if (sourceObj !== null) {
        let i = -1 //項次(從 0 起, 與 opt.stubs[i] 同; 物件之鍵為網址, 訊息不回顯)
        for (let [u, p] of Object.entries(sourceObj)) {
            i++
            let k = canonOf(u)
            if (chkPath(p, 'opt.sources') !== '') { //非空字串且不含 NUL
                throw argErr(`invalid opt.sources[${i}]: must be a non-empty file path string without NUL`)
            }
            if (k === null || !files.has(k)) {
                throw argErr(`invalid opt.sources[${i}]: must be a url listed in the manifest`)
            }
            if (stubUrls.has(k)) {
                throw argErr(`invalid opt.sources[${i}]: must be a url not listed in opt.stubs`)
            }
            if (sources.has(k)) {
                throw argErr(`invalid opt.sources[${i}]: must be a url that differs from the earlier entries once normalized`)
            }
            sources.set(k, path.resolve(p))
        }
    }

    //sha256 → 本機來源陣列(opt.sources 之檔或 opt.stubs 之空內容，依清單順序)：同內容(sha256相同)之多個網址只要有一個有本機來源即不下載；
    //  同內容有多個本機來源時全部都須與清單相符(補入時逐一校驗，任一不符即拒收)，不因順序而擇一(結果與順序無關)
    let localOf = new Map()
    for (let [k, e] of files) {
        let src = stubUrls.has(k) ? { kind: 'empty', url: k } : (sources.has(k) ? { kind: 'file', url: k, fp: sources.get(k) } : null)
        if (src) {
            if (localOf.has(e.sha256)) {
                localOf.get(e.sha256).push(src)
            }
            else {
                localOf.set(e.sha256, [src])
            }
        }
    }

    //快取資料夾(檔案落點)：未給取預設，給了須為非空字串
    let cacheDir = path.resolve('test', '_cache', 'cdn')
    let cacheDirIn = strict('cacheDir', null, (v) => chkPath(v, 'opt.cacheDir') === '', 'a non-empty string without NUL') //非空字串且不含 NUL
    if (cacheDirIn !== null) {
        //內容留給使用者自行清理: 於 Windows 另拒收其他程式無法開啟或刪除之名稱(同 runShardedE2e 之 outDir)
        let msg = chkPath(cacheDirIn, 'opt.cacheDir', { winName: true })
        if (msg !== '') {
            throw argErr(msg)
        }
        cacheDir = path.resolve(cacheDirIn)
    }

    //額外放行(擴大信任範圍)：給了須為 RegExp 或函數之陣列(取檢測當下之副本)；RegExp 另建去除 g 旗標之複本，不改動傳入之物件(含 lastIndex)；y(自開頭比對)縮小放行範圍，保留
    let allow = []
    strict('allow', null, (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        let c = v.slice()
        if (c.some((a) => !(a instanceof RegExp) && !isfun(a))) {
            return false
        }
        try {
            c = c.map((a) => (a instanceof RegExp ? new RegExp(a.source, a.flags.replace(/g/g, '')) : a))
        }
        catch (err) {
            return false
        }
        allow = c
        return true
    }, 'an array of RegExps or functions')
    let allowLoopback = rd('allowLoopback', true, isbol, 'a boolean', 'true')

    //只放行指定回送埠(opt.loopbackPorts)：給了者以它為準(只有埠在其內之回送位址請求放行，其餘回送位址視為外部)，不再看 allowLoopback 之「全放行」；
    //  明確給 allowLoopback:false 又給非空之 loopbackPorts 為互相矛盾，依「衝突收嚴＋提示」拋錯，不靜默擇一；給了而無效即拋錯(擴大信任範圍，fail-closed)
    let loopbackPorts = null
    let portList = null
    strict('loopbackPorts', null, (v) => {
        //Array.from 取一份副本(稀疏陣列之空洞成為 undefined 而視為無效元素；存取器元素於複製時讀取一次); 取副本之拋錯(陣列 Proxy 等)亦視為無效
        let list = Array.isArray(v) ? Array.from(v) : null
        if (list === null) {
            return false
        }
        //元素須為 1 至 65535 之整數或其十進位數字字串(檢測之值即使用之值: 轉為數字後才入集合, 與請求網址之埠以數字比對, K4)
        let r = chkValues(list, 'N2', 'opt.loopbackPorts', { int: true, use: 'port' })
        if (!r.ok) {
            return false
        }
        portList = r.vs
        return true
    }, 'an array of integers from 1 to 65535')
    if (portList !== null) {
        loopbackPorts = new Set(portList)
        if (allowLoopback === false && loopbackPorts.size > 0) {
            throw argErr('invalid opt.allowLoopback: must be true or omitted when opt.loopbackPorts is non-empty')
        }
    }

    let offline = rd('offline', null, isbol, 'a boolean', 'the W_CDN_OFFLINE environment variable')
    if (offline === null) {
        offline = /^(1|true)$/i.test(process.env.W_CDN_OFFLINE || '')
    }

    //數值選項合格(數字或其十進位數字字串, K4)即轉為數字使用, 其餘視為未給而取預設(K3); 計時類超過 2147483647 者視為未給(超界交給計時器會被改為 1 毫秒)
    let descMs = 'a number greater than 0 and at most 2147483647'
    let budgetMs = rd.num('budgetMs', CDN_BUDGET_MS, { gt: 0, max: MAX_TIMER_MS }, descMs)
    let fileTimeoutMs = rd.num('fileTimeoutMs', CDN_FILE_TOTAL_MS, { gt: 0, max: MAX_TIMER_MS }, descMs)
    //由其他時限相加而得之預設以計時器上限為上限: 超過者 createDirLock 視為未給而改用其預設(150 秒), 與 timeouts 所示不同, 且短於單檔上限而把下載中之鎖判為殘留
    let staleMs = rd.num('staleMs', Math.min(fileTimeoutMs + 30 * 1000, MAX_TIMER_MS), { gt: 0, max: MAX_TIMER_MS }, descMs)
    let waitMs = rd.num('waitMs', Math.min(Math.max(budgetMs + fileTimeoutMs + 30 * 1000, staleMs + 30 * 1000), MAX_TIMER_MS), { gt: 0, max: MAX_TIMER_MS }, descMs)
    let pollMs = rd.num('pollMs', 200, { gt: 0, max: MAX_TIMER_MS }, descMs)
    let concurrency = rd.int('concurrency', 6, { use: 'safe', min: 1, max: 32 }, 'an integer from 1 to 32')
    let maxAttempts = rd.int('maxAttempts', 3, { use: 'safe', min: 1, max: 10 }, 'an integer from 1 to 10')
    let retryDelayMs = rd.num('retryDelayMs', 1000, { min: 0, max: MAX_TIMER_MS }, 'a number from 0 to 2147483647')
    let hookTimeoutMs = Math.min(waitMs + budgetMs + fileTimeoutMs + 60 * 1000, MAX_TIMER_MS)
    let timeouts = Object.freeze({ budgetMs, fileTimeoutMs, staleMs, waitMs, hookTimeoutMs })

    //下載用fetch：建立當下取原生fetch(剝除本模組之補丁)，之後patchFetch覆寫全域fetch不影響下載
    let fetchFn = rd('fetch', null, isfun, 'a function', 'the native fetch') || cdnNativeFetch()

    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })
    let emit = (type, extra) => {
        if (trace) {
            trace(type, extra)
        }
    }

    let id = ++seqInst
    let lockDir = path.join(cacheDir, '.lock')
    let journalFp = path.join(cacheDir, 'downloads.jsonl')
    let verified = new Set()
    let readyP = null
    let isReady = false
    let nDownloaded = 0
    let nSourced = 0
    let served = { browser: 0, fetch: 0 }
    let violations = []

    //網址(經正規化、去片段)在清單內者回傳其項目{sha256,size,type?}，否則null(內部用，不外流)
    let entryOf = (url) => {
        let k = canonOf(url)
        return k === null ? null : (files.get(k) || null)
    }

    //對外者回凍結之副本：使用端改動不影響之後之校驗與供應
    let lookup = (url) => {
        let e = entryOf(url)
        return e ? Object.freeze({ ...e }) : null
    }

    let fileOf = (url) => {
        let e = entryOf(url)
        if (!e) {
            throw mkErr('E_CDN_EXTERNAL', `createCdnLocal: 未列入 CDN 本地對照表: ${maskUrl(url)}`)
        }
        return path.join(cacheDir, e.sha256)
    }

    //是否為放行之請求(回送位址或opt.allow明列者)，判定失敗者不放行
    let isAllowed = (u) => {
        if (allowLoopback || loopbackPorts) {
            try {
                let x = new URL(u)
                if (isLoopbackHost(x.hostname)) {
                    if (!loopbackPorts) {
                        return true
                    }
                    if (loopbackPorts.has(x.port !== '' ? Number(x.port) : (DEFAULT_PORTS[x.protocol] || 0))) { //只放行指定埠(網址未寫埠者依協定之預設埠)
                        return true
                    }
                }
            }
            catch (err) {}
        }
        for (let a of allow) {
            try {
                if (a instanceof RegExp) {
                    a.lastIndex = 0 //自建之複本(y 旗標者會前移)
                    if (a.test(u)) {
                        return true
                    }
                }
                else {
                    let r = a(u)
                    pm2resolve(() => r)() //async 函數不被等待，其 rejection 不成為未處理之拒絕
                    if (r === true) { //須恰回傳 true 才放行(async 函數回傳之 Promise、回傳 'yes' 等皆不放行)
                        return true
                    }
                }
            }
            catch (err) {}
        }
        return false
    }

    let violate = (bucket, kind, url, reason) => {
        let v = Object.freeze({ kind, url: maskUrl(url), reason })
        violations.push(v)
        if (bucket) {
            bucket.push(v)
        }
        emit('violation', { kind: v.kind, url: v.url, reason: v.reason })
        return v
    }

    let brief = (vs) => vs.slice(0, 5).map((v) => `${v.kind} ${v.url}`).join(', ')

    //未備妥(缺、大小不符、雜湊不符)之項目；已校驗者(本實例內)不重算，fresh為true時全部自磁碟重算(下載後之回驗用：下載時已校驗者亦須確認仍在、內容未變)
    async function missingList(fresh = false) {
        //以 pmMap 限制並行數 16(回呼內自行攔下錯誤而不拋, 故不受其「首個失敗即停派」之語意影響); 雜湊以 fsGetFileBasicHash(sha256; 失敗以說明字串 reject, 於下方 catch 視為未備妥)
        let rs = await pmMap([...files], async ([url, e]) => {
            if (!fresh && verified.has(e.sha256)) {
                return null
            }
            let fp = path.join(cacheDir, e.sha256)
            let ok = false
            try {
                let st = fs.statSync(fp)
                if (st.isFile() && st.size === e.size && await fsGetFileBasicHash(fp, { type: 'sha256' }) === e.sha256) {
                    ok = true
                }
            }
            catch (err) {}
            if (ok) {
                verified.add(e.sha256)
                return null
            }
            verified.delete(e.sha256)
            return [url, e]
        }, 16)
        return rs.filter((r) => r !== null)
    }

    //清除已逾殘留判定時長之殘留暫存檔(.part)與墓碑資料夾(持鎖者才呼叫：此時無他行程在下載)
    function sweepLeftovers() {
        let t = Date.now()
        let n = 0
        let ds = []
        try {
            ds = fs.readdirSync(cacheDir, { withFileTypes: true })
        }
        catch (err) {}
        for (let d of ds) {
            if (!/\.part$/.test(d.name) && !/^\.lock\.stale-/.test(d.name)) {
                continue
            }
            let fp = path.join(cacheDir, d.name)
            try {
                if (t - fs.statSync(fp).mtimeMs > staleMs) {
                    if (d.isDirectory()) {
                        //資料夾(.lock.stale-* 墓碑資料夾或被占為資料夾之 .part): 以 wsemi 之安全刪除(其內連結只移除連結本身); 本函數盡力清除, 不重試(同改版前), 失敗由外層攔下
                        chkFsResult(fsDeleteFolderSafe(fp, { retries: 0 }), 'createCdnLocal: failed to delete leftover folder')
                    }
                    else {
                        fs.rmSync(fp, { force: true }) //一般檔案(.part)或連結本身
                    }
                    n++
                }
            }
            catch (err) {}
        }
        if (n > 0) {
            emit('swept', { n })
        }
    }

    async function downloadAll(missing, holdDeadline) {
        if (!fetchFn) {
            throw mkErr('E_CDN_DOWNLOAD', 'createCdnLocal: 無可用之 fetch(需 Node 18 以上或傳入 opt.fetch)')
        }

        //同內容(sha256相同)之多個網址只取一次
        let seen = new Set()
        let queue = missing.filter(([, e]) => !seen.has(e.sha256) && seen.add(e.sha256))
        let failure = null
        let worker = async () => {
            while (queue.length && !failure) {
                if (Date.now() > holdDeadline) {
                    failure = mkErr('E_CDN_ACQUIRE_TIMEOUT', `createCdnLocal: 本地副本之下載逾預算(${budgetMs} ms)`)
                    break
                }
                let [url, e] = queue.shift()
                try {
                    let fp = path.join(cacheDir, e.sha256)
                    await fsDownloadFileVerify(url, fp, { sha256: e.sha256, size: e.size }, { fetch: fetchFn, maxAttempts, retryDelayMs, stallMs: Math.min(30000, fileTimeoutMs), totalMs: fileTimeoutMs })
                    fs.appendFileSync(journalFp, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, url: maskUrl(url), sha256: e.sha256, size: e.size }) + '\n')
                    verified.add(e.sha256)
                    nDownloaded++
                    emit('downloaded', { url: maskUrl(url) })
                }
                catch (err) {
                    failure = failure || mkErr(err && typeof err.code === 'string' ? err.code : 'E_CDN_DOWNLOAD', `createCdnLocal: 本地副本取得失敗: ${maskUrl(url)} → ${maskUrlText(getErrorMessage(err), url)}`, { cdnUrl: maskUrl(url) })
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
        if (failure) {
            throw failure
        }
    }

    //本機來源之失敗：訊息只帶網址(經遮蔽)與原因代碼，不回顯本機路徑與 sha256
    //  reason：missing(缺檔)、not-file(非一般檔案)、unreadable(無法讀取：權限、占用等)、size-mismatch／sha256-mismatch(與清單不符)、cache-write(寫入快取失敗：快取資料夾無權限、空間不足、目標被占用等，不是來源檔之問題；原錯誤置於 err.cause)
    let sourceErr = (reason, url, cause) => mkErr('E_CDN_SOURCE', `createCdnLocal: 本機來源無法供應(原因 ${reason}): ${maskUrl(url)}`, cause === undefined ? { reason, cdnUrl: maskUrl(url) } : { reason, cdnUrl: maskUrl(url), cause })

    //讀一次本機來源檔、邊讀邊算 sha256 與大小並寫入 openSink() 所開之串流(省略則只驗不寫，丟棄內容；於檢查來源檔可讀之後才開，免失敗時遺留未關之檔)，
    //  與清單不符即拋 E_CDN_SOURCE(檢查之值即使用之值，不先驗後複製)
    async function readSource(src, e, openSink) {
        let st = null
        try {
            st = await fs.promises.stat(src.fp)
        }
        catch (err) {
            throw sourceErr(err && (err.code === 'ENOENT' || err.code === 'ENOTDIR') ? 'missing' : 'unreadable', src.url, err)
        }
        if (!st.isFile()) {
            throw sourceErr('not-file', src.url)
        }
        let h = crypto.createHash('sha256')
        let n = 0
        let tap = new Transform({
            transform(chunk, enc, cb) {
                h.update(chunk)
                n += chunk.length
                cb(null, chunk)
            }
        })
        let rs = fs.createReadStream(src.fp)
        let sink = null
        if (openSink) {
            sink = openSink()
        }
        else {
            sink = new Writable({
                write(chunk, enc, cb) {
                    cb()
                }
            })
        }
        let firstFail = null //讀端失敗(來源檔之問題)與寫端失敗(快取之問題)分開歸類：以最先發出 error 者為準(pipeline 會把原錯誤再傳給另一端，其 error 較晚)
        rs.once('error', () => {
            firstFail = firstFail || 'read'
        })
        sink.once('error', () => {
            firstFail = firstFail || 'write'
        })
        try {
            await pipeline(rs, tap, sink)
        }
        catch (err) {
            throw sourceErr(firstFail === 'read' ? 'unreadable' : 'cache-write', src.url, err)
        }
        if (n !== e.size) {
            throw sourceErr('size-mismatch', src.url)
        }
        if (h.digest('hex') !== e.sha256) {
            throw sourceErr('sha256-mismatch', src.url)
        }
    }

    //自本機來源(opt.sources 之檔、opt.stubs 之空內容)補齊缺檔：先把同內容之其餘本機來源逐一校驗(只驗不寫；任一不符即拒收，不因順序而擇一)，
    //  再讀第一個來源、邊讀邊算並寫入暫存檔，與清單相符才更名入快取(內容定址)；不符即拒收並清除暫存檔；同內容(sha256相同)只取一次；不連網(離線亦可)
    async function materialize(list) {
        let seen = new Set()
        for (let [, e] of list) {
            if (seen.has(e.sha256)) {
                continue
            }
            seen.add(e.sha256)
            let srcs = localOf.get(e.sha256)
            let src = srcs[0]
            let fp = path.join(cacheDir, e.sha256)
            let part = `${fp}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.part`
            try {
                for (let extra of srcs.slice(1)) {
                    if (extra.kind === 'file') {
                        await readSource(extra, e, null)
                    }
                }
                if (src.kind === 'empty') {
                    fs.writeFileSync(part, '', { flag: 'wx' })
                }
                else {
                    await readSource(src, e, () => fs.createWriteStream(part, { flags: 'wx' }))
                }
                await fs.promises.rename(part, fp)
            }
            catch (err) {
                try {
                    fs.rmSync(part, { force: true })
                }
                catch (err2) {}

                //原生 fs 錯誤(建暫存檔、更名入快取失敗)一律包成 E_CDN_SOURCE／cache-write(訊息不含快取路徑與 sha256 檔名，原錯誤置於 cause)
                throw (err && typeof err.code === 'string' && err.code.startsWith('E_CDN_')) ? err : sourceErr('cache-write', src.url, err)
            }
            verified.add(e.sha256)
            nSourced++
            emit('sourced', { url: maskUrl(src.url), kind: src.kind })
        }
    }

    function offlineErr(missing) {
        let names = missing.slice(0, 3).map(([u]) => {
            try {
                return path.posix.basename(new URL(u).pathname) || '(root)'
            }
            catch (err) {
                return '(url)'
            }
        })
        return mkErr('E_CDN_OFFLINE_MISSING', `createCdnLocal: 本地副本缺 ${missing.length} 檔且為離線(opt.offline 或 W_CDN_OFFLINE): ${names.join(', ')}`, {
            missing: missing.map(([url, e]) => ({ url: maskUrl(url), sha256: e.sha256, size: e.size, cachePath: path.join(cacheDir, e.sha256) })),
        })
    }

    async function run() {
        fs.mkdirSync(cacheDir, { recursive: true })
        let missing = await missingList()
        if (!missing.length) {
            return
        }
        let isLocal = ([, e]) => localOf.has(e.sha256)
        if (offline) {
            let need = missing.filter((m) => !isLocal(m)) //有本機來源者不需連網，離線照常補齊
            if (need.length) {
                throw offlineErr(need)
            }
        }
        let lock = createDirLock({ lockDir, staleMs })
        let waitDeadline = Date.now() + waitMs
        let waited = false
        while (true) {
            if (lock.tryLock()) {
                emit('lock-acquired')
                try {
                    sweepLeftovers()
                    missing = await missingList() //等候期間他行程可能已補齊
                    let locals = missing.filter(isLocal)
                    let nets = missing.filter((m) => !isLocal(m))
                    if (locals.length) {
                        await materialize(locals) //本機來源先補(不連網)
                    }
                    if (nets.length) {
                        if (offline) {
                            throw offlineErr(nets)
                        }
                        await downloadAll(nets, Date.now() + budgetMs)
                    }
                    let again = await missingList(true)
                    if (again.length) {
                        throw mkErr('E_CDN_VERIFY', `createCdnLocal: 本地副本回驗仍缺 ${again.length} 檔`)
                    }
                    return
                }
                finally {
                    lock.release()
                }
            }
            if (Date.now() > waitDeadline) {
                throw mkErr('E_CDN_ACQUIRE_TIMEOUT', `createCdnLocal: 等候他行程取得本地副本逾時(${waitMs} ms)`)
            }
            let judged = lock.judge()
            if (judged) {
                emit('lock-stale-judged')
                if (lock.reclaim(judged)) {
                    emit('lock-stale-reclaimed')
                }
                else {
                    await delay(pollMs)
                }
                continue
            }
            if (!waited) {
                waited = true
                emit('lock-wait')
            }
            emit('lock-poll')
            await delay(pollMs)
            missing = await missingList()
            if (!missing.length) {
                return
            }
        }
    }

    //取得(本實例內只做一次；失敗亦記住，避免每個請求重跑整個預算)
    let ensure = () => {
        if (!readyP) {
            readyP = run().then(() => {
                isReady = true
                emit('ready')
            })
        }
        return readyP
    }

    //已記錄違規之 Playwright Request：route 處理器與 context 之 request 事件對同一個請求各看到一次(同一物件)，依物件去重，一個請求只記一筆
    let recorded = new WeakSet()

    let violateReq = (bucket, req, url, reason) => {
        if (req && typeof req === 'object') {
            if (recorded.has(req)) {
                return
            }
            recorded.add(req)
        }
        violate(bucket, 'browser', url, reason)
    }

    //已由本地副本供應(已交給 route.fulfill)之 Playwright Request：清單內之網址之請求完成(requestfinished)時，不在此集合者即未由本地副本供應
    let servedReq = new WeakSet()

    //已掛過路由之browser/context與其違規桶(掛接完成後才記入；本實例內重複呼叫routeBrowser不重複掛；不在 Playwright 物件上留屬性)
    let routedBy = new WeakMap()

    //掛接進行中之browser/context與其Promise(並行之呼叫共用同一次掛接)
    let routing = new WeakMap()

    //browser/context 之違規桶：每個目標一個，跨次掛接沿用(掛接失敗而重試者，先前已掛成之 context 仍寫入原桶)；def 為尚無桶時所用者(browser 之 context 用 browser 之桶)
    let bucketOf = new WeakMap()
    let bucketFor = (target, def = []) => {
        if (!bucketOf.has(target)) {
            bucketOf.set(target, def)
        }
        return bucketOf.get(target)
    }

    //browser 之 close() 所看之違規桶集合：每個 browser 一個，跨次掛接沿用(首次中途失敗時已列入之個別掛接者，於重試前關閉而不再列於 contexts()，其違規仍須看得到)
    let bucketsOf = new WeakMap()
    let bucketsFor = (browser, bucket) => {
        if (!bucketsOf.has(browser)) {
            bucketsOf.set(browser, new Set([bucket]))
        }
        return bucketsOf.get(browser)
    }

    //對target掛接一次：已完成者不再做；進行中者等同一次，成敗相同；fn完成後才記入routedBy，失敗則不留紀錄(可重試)
    let attachOnce = (target, bucket, fn) => {
        if (routedBy.has(target)) {
            return Promise.resolve()
        }
        if (routing.has(target)) {
            return routing.get(target)
        }
        let p = fn().then(() => {
            routedBy.set(target, bucket)
        }).finally(() => {
            routing.delete(target)
        })
        routing.set(target, p)
        return p
    }

    //把清單內之網址以本地副本回應之路由處理器；bucket為該browser/context之違規桶(供close()檢查)
    let makeHandler = (bucket) => async (route) => {
        let req = route.request()
        let u = req.url()
        if (!isNetworkUrl(u)) {
            return route.fallback().catch(() => {})
        }
        let e = entryOf(u)
        if (!e) {
            if (isAllowed(u)) {
                return route.fallback().catch(() => {})
            }
            violateReq(bucket, req, u, '未列入 CDN 本地對照表之外部請求')
            return route.abort('blockedbyclient').catch(() => {})
        }
        try {
            await ensure()
            let body = await fs.promises.readFile(fileOf(u))
            served.browser++
            if (req && typeof req === 'object') {
                servedReq.add(req) //先於 fulfill 標記(requestfinished 可能先於 fulfill 之 Promise 解決)
            }
            emit('served', { kind: 'browser', url: maskUrl(u) })
            return await route.fulfill({ status: 200, headers: { 'content-type': e.type || cdnMimeOf(u), 'access-control-allow-origin': '*' }, body })
        }
        catch (err) {
            violateReq(bucket, req, u, `本地副本不可用(code ${err && typeof err.code === 'string' ? err.code : 'unknown'})`) //不回顯錯誤訊息(可能含本機路徑)
            return route.abort('failed').catch(() => {})
        }
    }

    //context 之 request 事件(涵蓋全部頁面之請求，含重新導向之後續請求，及被使用端後註冊之 route 以 continue() 放走者)：
    //  清單外且非放行者記為違規。route 處理器攔不到之情形(放行之回送位址回 3xx 導向外部、使用端之 route 先於本處理器執行並放走)由此揭露——只能記錄，來不及中止
    //  清單內之網址不在此判定(請求發出時尚不知會由誰供應)，改由 requestfinished 之觀察者(makeFinishedObserver)核對是否由本地副本供應
    let makeObserver = (bucket) => (req) => {
        try {
            let u = req.url()
            if (!isNetworkUrl(u) || entryOf(u) || isAllowed(u)) {
                return
            }
            violateReq(bucket, req, u, req.redirectedFrom() ? '重新導向至未列入 CDN 本地對照表之外部網址' : '未列入 CDN 本地對照表之外部請求')
        }
        catch (err) {}
    }

    //context 之 requestfinished 事件：清單內之網址之請求完成而不是由本地副本供應者記為違規(清單內之網址不會被 request 觀察者記錄)。
    //  成因：使用端於 routeBrowser 之後註冊之 route(先於本處理器執行)對清單內之網址 continue()，請求直達真實來源(連網時內容照常、頁面測試照過，斷網才紅)；
    //  亦涵蓋使用端之 route 自行 fulfill 或 fetch() 後轉供，與重新導向至清單內網址之後續請求(不經 route)。只記錄，來不及中止。
    //  限制：直達來源而連線失敗者不發 requestfinished(發 requestfailed)，因分不出「使用端自己 abort」與「連線失敗」而不記
    let makeFinishedObserver = (bucket) => (req) => {
        try {
            let u = req.url()
            if (!isNetworkUrl(u) || !entryOf(u) || servedReq.has(req)) {
                return
            }
            violateReq(bucket, req, u, '清單內之網址未由本地副本供應(請求被使用端自設之 route 以 continue() 等放走，直達來源)')
        }
        catch (err) {}
    }

    let attachContextCore = async (ctx, bucket) => {
        let observer = makeObserver(bucket)
        let finished = makeFinishedObserver(bucket)
        let handler = makeHandler(bucket)
        let routed = false
        try {
            if (isfun(ctx.on)) {
                ctx.on('request', observer)
                ctx.on('requestfinished', finished)
            }
            await ctx.route('**/*', handler)
            routed = true
            if (isfun(ctx.routeWebSocket)) {

                //清單只含http(s)，故非放行之ws(s)連線皆為外部請求：關閉並記錄(放行者不攔截，原樣連線)
                await ctx.routeWebSocket((url) => !isAllowed(url.href), async (ws) => {
                    violate(bucket, 'websocket', ws.url(), '未列入 CDN 本地對照表之外部連線')
                    await ws.close({ code: 1008, reason: 'blocked' }).catch(() => {})
                })
            }
        }
        catch (err) {
            if (isfun(ctx.off)) {
                ctx.off('request', observer)
                ctx.off('requestfinished', finished)
            }
            if (routed && isfun(ctx.unroute)) {
                try {
                    await ctx.unroute('**/*', handler) //路由已掛而 routeWebSocket 失敗：移除該處理器，重試才不疊兩層
                }
                catch (err2) {}
            }
            throw err
        }
    }

    //掛接 browser 之一個 context：已有自己之桶者(先前個別掛接過)沿用該桶，並列入 browser 之 buckets，使 browser.close() 亦看得到
    let attachContext = (ctx, bucket, buckets) => {
        let b = bucketFor(ctx, bucket)
        buckets.add(b)
        return attachOnce(ctx, b, () => attachContextCore(ctx, b))
    }

    //掛接 browser 之全部既有 context：先(同步)全部登記為掛接中，使其間對這些 context 之個別呼叫併入同一次掛接(不各自包裝 close())，再逐一掛接；中途失敗者撤回未掛者之登記，併入者以同一錯誤拒絕
    let attachContexts = async (ctxs, bucket, buckets) => {
        let held = new Map()
        for (let ctx of ctxs) {
            if (!routedBy.has(ctx) && !routing.has(ctx)) {
                let pm = genPm()
                pm.catch(() => {}) //沒有併入者時不成為未處理之拒絕
                routing.set(ctx, pm)
                held.set(ctx, pm)
            }
        }
        try {
            for (let ctx of ctxs) {
                let pm = held.get(ctx)
                if (pm) {
                    held.delete(ctx)
                    routing.delete(ctx) //由 attachContext 同步換成實際之掛接
                }
                let p = attachContext(ctx, bucket, buckets)
                if (pm) {
                    p.then(pm.resolve, pm.reject)
                }
                await p
            }
        }
        catch (err) {
            for (let [ctx, pm] of held) {
                routing.delete(ctx)
                pm.reject(err)
            }
            throw err
        }
    }

    //關閉後若buckets(違規桶之集合)內有違規即拋E_CDN_EXTERNAL(包裝close)
    let wrapClose = (target, buckets) => {
        let close = target.close.bind(target)
        target.close = async (...a) => {
            let r
            let closeErr = null
            try {
                r = await close(...a)
            }
            catch (err) {
                closeErr = err
            }
            let vs = [...buckets].flatMap((b) => b.splice(0))
            if (vs.length) {
                throw mkErr('E_CDN_EXTERNAL', `createCdnLocal: 瀏覽器載入了 ${vs.length} 筆未列入 CDN 本地對照表之外部請求: ${vs.slice(0, 5).map((v) => `${v.url}(${v.reason})`).join(', ')}`, { violations: vs })
            }
            if (closeErr) {
                throw closeErr
            }
            return r
        }
    }

    //Page(有route與context()而無newPage)取其context
    let pageToContext = (target) => {
        if (target && isfun(target.route) && !isfun(target.newPage) && isfun(target.context)) {
            return target.context()
        }
        return target
    }

    //掛路由之呼叫統計(stats().routed)：calls 為目標有效之 routeBrowser 呼叫數(含經 install、routeLaunch)，attached 為新掛成功，repeated 為對已掛者(含等同一次掛接而成功)之呼叫，failed 為掛失敗(含等同一次掛接而失敗)；全部完成後 calls = attached + repeated + failed
    let routed = { calls: 0, attached: 0, repeated: 0, failed: 0 }

    //對尚未掛過之 context 或 browser 掛路由(目標已驗證，經 attachOnce 呼叫)；掛失敗拋錯
    let attachTarget = async (target, isContext, failOnClose, bucket) => {
        if (isContext) {
            await attachContextCore(target, bucket)
            if (failOnClose && isfun(target.close)) {
                wrapClose(target, new Set([bucket]))
            }
            return
        }

        //browser：先(同步)包裝 newContext／newPage，使其後建立者必掛路由，再掛已存在之 context；掛失敗則還原包裝與標記(可重試)
        let buckets = bucketsFor(target, bucket)
        let own = (k) => Object.prototype.hasOwnProperty.call(target, k)
        let saved = { newContext: target.newContext, newPage: target.newPage, hadNewContext: own('newContext'), hadNewPage: own('newPage') }
        let newContext = saved.newContext.bind(target)
        target.newContext = async (...a) => {
            let ctx = await newContext(...a)
            await attachContext(ctx, bucket, buckets)
            return ctx
        }
        let newPage = saved.newPage.bind(target)
        target.newPage = async (...a) => {
            let page = await newPage(...a)
            await attachContext(page.context(), bucket, buckets)
            return page
        }
        try {
            await attachContexts(target.contexts(), bucket, buckets)
        }
        catch (err) {
            for (let k of ['newContext', 'newPage']) {
                if (saved['had' + k[0].toUpperCase() + k.slice(1)]) {
                    target[k] = saved[k]
                }
                else {
                    delete target[k]
                }
            }
            throw err
        }
        if (failOnClose) {
            wrapClose(target, buckets)
        }
    }

    let routeBrowser = async (target, ropt) => {
        let rr = getOptReader('w-package-tools-e2e createCdnLocal.routeBrowser', ropt, { keys: ['failOnClose'] })
        let failOnClose = rr('failOnClose', true, isbol, 'a boolean', 'true')
        target = pageToContext(target)
        let isBrowser = !!target && isfun(target.newContext) && isfun(target.contexts)
        let isContext = !!target && isfun(target.route) && isfun(target.newPage)
        if (!isBrowser && !isContext) {
            throw argErr('invalid target: must be a Playwright browser, context or page')
        }
        routed.calls++
        if (routedBy.has(target)) {
            routed.repeated++
            return target
        }
        let joined = routing.has(target)
        try {
            if (joined) {
                await routing.get(target) //不於此取桶：尚未輪到之 context 由其 browser 之掛接定桶
            }
            else {
                let bucket = bucketFor(target)
                await attachOnce(target, bucket, () => attachTarget(target, isContext, failOnClose, bucket))
            }
        }
        catch (err) {
            routed.failed++
            throw err
        }
        routed[joined ? 'repeated' : 'attached']++
        return target
    }

    //browser、context 或 page(其 context)是否已經本實例之 routeBrowser 掛過路由(供使用端之啟動出口或盤點測試斷言「沒有漏接」)
    let isRouted = (target) => {
        try {
            return routedBy.has(pageToContext(target))
        }
        catch (err) {
            return false
        }
    }

    //掛路由並斷言已掛(isRouted；routeLaunch 與 install 之鉤子共用)：失敗時發 'route-launch-failed' 事件、把原因(經遮蔽)印到 stderr(啟動函數之替身內拋出之錯誤常被改寫為固定訊息而隱藏原因)，原錯誤照拋
    //  who 為呼叫端名稱('routeLaunch' 或 'install')，只用於 stderr 之前綴
    let routeChecked = async (browser, ropt, who) => {
        try {
            await routeBrowser(browser, ropt)
            if (!isRouted(browser)) {
                throw mkErr('E_CDN_ROUTE', 'createCdnLocal: 啟動之瀏覽器未掛 CDN 本地副本路由(漏接)')
            }
        }
        catch (err) {
            let code = err && typeof err.code === 'string' ? err.code : 'unknown'
            emit('route-launch-failed', { code })
            console.error(`createCdnLocal.${who}: 掛路由失敗(code ${code}): ${maskUrlText(getErrorMessage(err))}`)
            throw err
        }
    }

    //啟動出口之接線：呼叫 next(...a) 啟動瀏覽器，啟動後掛 routeBrowser 並斷言已掛(isRouted)；掛路由失敗時先關閉已啟動之瀏覽器(免 Playwright 子行程使 mocha 不結束)再拋原錯誤(處置見 routeChecked)
    let routeLaunch = async (next, ...a) => {
        if (!isfun(next)) {
            throw argErr('invalid next: must be a function')
        }
        let browser = await next(...a)
        try {
            await routeChecked(browser, undefined, 'routeLaunch')
        }
        catch (err) {
            try {
                if (browser && isfun(browser.close)) {
                    await browser.close()
                }
            }
            catch (err2) {}
            throw err
        }
        return browser
    }

    //mocha 接線：於 describe 內呼叫一次，註冊 before(取得，時限對齊下載預算，不沿用 mocha 全域之逾時)、beforeEach／afterEach(每案前取違規標記、案後斷言無新增違規)，
    //  並可於 before 取得之後安裝啟動出口(opt.install)、於 after 還原
    let useMocha = (uopt) => {
        let ru = getOptReader('w-package-tools-e2e createCdnLocal.useMocha', uopt, { keys: ['hooks', 'ensure', 'guard', 'install'] })
        let hk = ru('hooks', globalThis, (v) => v !== null && typeof v === 'object', 'an object', 'the global object')
        let doEnsure = ru('ensure', true, isbol, 'a boolean', 'true')
        let guard = ru('guard', true, isbol, 'a boolean', 'true')
        let install = ru('install', null, isfun, 'a function', 'null')
        let need = []
        if (doEnsure || install) {
            need.push('before')
        }
        if (install) {
            need.push('after')
        }
        if (guard) {
            need.push('beforeEach', 'afterEach')
        }
        for (let k of need) {
            if (!isfun(hk[k])) {
                throw argErr(`useMocha 須於 mocha 環境呼叫(找不到掛鉤 ${k})，或由 opt.hooks 提供`)
            }
        }
        let restore = null
        let mark = null
        if (doEnsure || install) {
            hk.before(async function() {
                if (this && isfun(this.timeout)) {
                    this.timeout(hookTimeoutMs) //首次需下載時之取得點，時限對齊下載預算，不沿用 mocha 全域之逾時
                }
                if (doEnsure) {
                    await ensure()
                }
                if (install) {
                    let had = cur ? cur.restore : null
                    let r = await install(routeLaunch)
                    if (isfun(r) && r !== had) { //沿用他處已完成之安裝者(巢狀 describe 之外層、橋接檔載入時)不屬於此處，after 不撤回，否則其後之啟動漏接
                        restore = r
                    }
                }
            })
        }
        if (install) {
            hk.after(function() {
                if (restore) {
                    let r = restore
                    restore = null
                    r()
                }
            })
        }
        if (guard) {
            hk.beforeEach(function() {
                mark = violationMark()
            })
            hk.afterEach(function() {
                assertNoViolation(mark)
            })
        }
    }

    let patched = null

    let patchFetch = () => {
        if (patched) {
            return patched.restore
        }
        let prev = globalThis.fetch
        let active = true
        let wrapper = async function(input, init) {
            if (!active) {
                return prev(input, init)
            }
            let u = canonOf(urlOfInput(input)) //依 fetch 自己之解析規則正規化(去前後空白與 tab、主機小寫等)，不因寫法不同而繞過判定
            if (u === null || !/^https?:\/\//i.test(u)) {
                return prev(input, init) //相對網址與非 http(s)(data:、blob: 等)交給原 fetch(相對網址由其拋錯)
            }
            let e = entryOf(u)
            if (e) {
                let body
                try {
                    await ensure()
                    body = await fs.promises.readFile(fileOf(u))
                }
                catch (err) {
                    let code = err && typeof err.code === 'string' ? err.code : 'unknown'
                    violate(null, 'fetch', u, `本地副本不可用(code ${code})`)
                    throw mkErr('E_CDN_UNAVAILABLE', `createCdnLocal: Node 端 fetch 之本地副本不可用(code ${code}): ${maskUrl(u)}`, { cause: err, violations: [violations[violations.length - 1]] })
                }
                served.fetch++
                emit('served', { kind: 'fetch', url: maskUrl(u) })
                return new Response(body, { status: 200, headers: { 'content-type': e.type || cdnMimeOf(u) } })
            }
            if (isAllowed(u)) {
                return prev(input, init)
            }
            violate(null, 'fetch', u, '未列入 CDN 本地對照表之外部請求')
            throw mkErr('E_CDN_EXTERNAL', `createCdnLocal: Node 端 fetch 之外部請求未列入 CDN 本地對照表: ${maskUrl(u)}`, { violations: [violations[violations.length - 1]] })
        }
        Object.defineProperty(wrapper, WRAPPED, { value: { prev, id } })
        globalThis.fetch = wrapper
        let me = {}
        me.restore = () => {
            active = false //被他人包在其上而無法還原時，本補丁改為直通
            if (globalThis.fetch === wrapper) {
                globalThis.fetch = prev
            }
            if (patched === me) {
                patched = null
            }
        }
        patched = me
        return me.restore
    }

    //啟動出口之一行安裝(install)：把 w-playwright 之啟動後鉤子(onBrowserCreated，掛路由並斷言已掛)與選配之 Node 端 fetch 補丁合為一次安裝，回傳還原函數；wpw 由呼叫端注入(本模組不匯入 w-playwright)。
    //  cur 為本實例目前之安裝紀錄(未安裝為 null；暫停期間仍指向該紀錄，供復裝，並使「舊 restore 是否仍有效」以 cur === 該紀錄判定)，suspending 為 suspendInstall 之 fn 是否正在執行；
    //  同一行程內只容許一個實例安裝(模組層之 installedId；否則同一瀏覽器被兩個實例各包一層，違規記到錯的實例)，restore 與暫停期間釋出
    let cur = null
    let suspending = false

    //撤回一份安裝紀錄之全部項目(先鉤子、後 fetch 補丁)；已撤回者為空操作；還原函數拋錯只印到 stderr、不拋出且不跳過其餘項目，使 restore 與暫停不因替身之錯誤而留下殘局
    let tearDown = (rec) => {
        let offs = [rec.unhook, rec.unpatch]
        rec.unhook = null
        rec.unpatch = null
        for (let off of offs) {
            if (off) {
                try {
                    off()
                }
                catch (err) {
                    console.error(`createCdnLocal.install: 還原失敗: ${maskUrlText(getErrorMessage(err))}`)
                }
            }
        }
    }

    //掛上一份安裝紀錄之全部項目：先掛鉤子、後攔 fetch(選配)；後者拋錯時撤回前者(狀態回到未掛)，原錯誤照拋
    let setUp = (rec) => {
        let unhook = rec.reg.call(rec.wpw, rec.hook)
        if (!isfun(unhook)) {
            throw argErr('invalid opt.wpw: onBrowserCreated must return a restore function')
        }
        rec.unhook = unhook
        if (rec.patchFetchOn) {
            try {
                rec.unpatch = patchFetch()
            }
            catch (err) {
                tearDown(rec)
                throw err
            }
        }
    }

    let install = (iopt) => {
        let ri = getOptReader('w-package-tools-e2e createCdnLocal.install', iopt, { keys: ['wpw', 'patchFetch', 'failOnClose'] })

        //wpw 為安全相關鍵(未掛即等於沒有保護)：必給，給了而無效(含 opt 非一般物件、存取器讀取拋錯)即拋 E_CDN_ARG，不靜默不掛；onBrowserCreated 只讀一次(檢測之值即使用之值)
        let reg = null
        let wpw = null
        try {
            wpw = ri.strict('wpw', null, (v) => {
                if (v === null || typeof v !== 'object') {
                    return false
                }
                reg = v.onBrowserCreated
                return isfun(reg)
            }, 'an object with an onBrowserCreated function')
        }
        catch (err) {
            throw argErr(err.message)
        }
        if (wpw === null) {
            throw argErr('invalid opt.wpw: must be an object with an onBrowserCreated function')
        }
        let patchFetchOn = ri('patchFetch', false, isbol, 'a boolean', 'false')
        let failOnClose = ri('failOnClose', true, isbol, 'a boolean', 'true')
        if (suspending) {
            throw argErr('install: cannot install while suspendInstall is running')
        }
        if (cur) {
            if (cur.wpw === wpw && cur.patchFetchOn === patchFetchOn && cur.failOnClose === failOnClose) {
                return cur.restore //冪等：相同選項再呼叫不重複掛
            }
            throw argErr('install: already installed with different opt (wpw, patchFetch or failOnClose); call restore() first')
        }
        if (installedId !== null) {
            throw argErr('install: another createCdnLocal instance is already installed in this process; call its restore() first')
        }
        let rec = { wpw, reg, patchFetchOn, failOnClose, hook: null, restore: null, unhook: null, unpatch: null }
        rec.hook = async (target) => {
            await routeChecked(target, { failOnClose }, 'install') //關閉瀏覽器由 w-playwright 負責(鉤子拋錯時其先關閉再 reject)，此處不關
        }
        rec.restore = () => {
            if (cur !== rec) {
                return //已還原，或已被其後之安裝取代之舊 restore：無作用
            }
            cur = null
            if (installedId === id) {
                installedId = null
            }
            tearDown(rec)
        }
        setUp(rec)
        cur = rec
        installedId = id
        return rec.restore
    }

    //於 fn 執行期間暫時撤回本實例之安裝(鉤子與 fetch 補丁)，fn 結束(含拋錯)後以原選項復裝；回傳 fn 之結果或照拋其錯誤
    //  暫停期間 restore 者 fn 結束後不復裝；復裝失敗(例如 fn 內另一實例仍安裝著)時拋錯，fn 自身亦拋錯者以 fn 之錯誤為準，復裝之失敗印到 stderr；復裝失敗後狀態為未安裝
    let suspendInstall = async (fn) => {
        if (!isfun(fn)) {
            throw argErr('invalid fn: must be a function')
        }
        if (suspending) {
            throw argErr('suspendInstall: already suspended (nested or concurrent calls are not allowed)')
        }
        if (!cur) {
            throw argErr('suspendInstall: not installed')
        }
        let rec = cur
        suspending = true
        if (installedId === id) {
            installedId = null
        }
        tearDown(rec)
        let ok = true
        let out
        try {
            out = await fn()
        }
        catch (err) {
            ok = false
            out = err
        }
        let backErr = null
        try {
            if (cur === rec) { //暫停期間被 restore 者(cur 已為 null)不復裝
                if (installedId !== null) {
                    throw argErr('suspendInstall: cannot reinstall because another createCdnLocal instance is installed')
                }
                setUp(rec)
                installedId = id
            }
        }
        catch (err) {
            cur = null
            backErr = err
        }
        suspending = false
        if (!ok) {
            if (backErr) {
                console.error(`createCdnLocal.suspendInstall: 復裝失敗(code ${typeof backErr.code === 'string' ? backErr.code : 'unknown'}): ${maskUrlText(getErrorMessage(backErr))}`)
            }
            throw out
        }
        if (backErr) {
            throw backErr
        }
        return out
    }

    let violationMark = () => Object.freeze({ id, n: violations.length })

    let assertNoViolation = (mark) => {
        let n = 0
        if (mark !== undefined && mark !== null) {
            if (typeof mark !== 'object' || mark.id !== id || !Number.isSafeInteger(mark.n) || mark.n < 0) {
                throw argErr('invalid mark: must be a value returned by violationMark() of this instance')
            }
            n = mark.n
        }
        let vs = violations.slice(n)
        if (vs.length) {
            throw mkErr('E_CDN_EXTERNAL', `createCdnLocal: 自標記起有 ${vs.length} 筆未列入 CDN 本地對照表之外部請求: ${brief(vs)}`, { violations: vs })
        }
    }

    let stats = () => ({
        files: files.size,
        contents: new Set([...files.values()].map((e) => e.sha256)).size,
        ready: isReady,
        downloaded: nDownloaded,
        sourced: nSourced,
        stubs: stubUrls.size,
        served: { ...served },
        violations: violations.length,
        offline,
        cacheDir,
        routed: { ...routed },
        installed: cur !== null && !suspending,
    })

    return {
        ensure,
        routeBrowser,
        routeLaunch,
        useMocha,
        install,
        suspendInstall,
        isRouted,
        patchFetch,
        violationMark,
        assertNoViolation,
        getViolations: () => violations.slice(),
        lookup,
        fileOf,
        stats,
        cacheDir,
        lockDir,
        journalFp,
        timeouts,
        hookTimeoutMs,
    }
}


export default createCdnLocal
