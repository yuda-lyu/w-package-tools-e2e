import crypto from 'crypto'
import genErr from 'wsemi/src/genErr.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import pmMap from 'wsemi/src/pmMap.mjs'
import pmRetry from 'wsemi/src/pmRetry.mjs'
import loadCdnManifest from './loadCdnManifest.mjs'
import { cdnNativeFetch, cdnMimeOf } from './createCdnLocal.mjs'
import { maskUrl, maskUrlText } from './urlMaskKit.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'


let RE_URL = /^https?:\/\/[^\s#]+$/

//setTimeout 之上限(超過會立即以 1 毫秒觸發; wsemi delay 對超界值改用預設 10 毫秒, 皆非預期之等待時間)
let TIMER_MAX = 2147483647


//ESM之匯入指定詞(靜態from/import與動態import())
function esmSpecs(text) {
    let out = []
    let re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g
    let m
    while ((m = re.exec(text))) {
        out.push(m[1])
    }
    return out
}


//CSS之@import與url()之指定詞(略過註解、data:與#片段)
function cssSpecs(text) {
    let t = text.replace(/\/\*[\s\S]*?\*\//g, '')
    let out = []
    let re1 = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi
    let re2 = /url\(\s*["']?([^"')]+?)["']?\s*\)/gi
    let m
    while ((m = re1.exec(t))) {
        out.push(m[1])
    }
    while ((m = re2.exec(t))) {
        out.push(m[1])
    }
    return out.filter((s) => !/^(data:|#)/i.test(s))
}


/**
 * 依根網址清單產生CDN本地副本清單(manifest)：下載根網址，求「相對匯入之閉包」，逐檔算sha256與大小
 *
 * 閉包：副檔名符合opt.esm(預設.mjs)之檔，解析其靜態from、import與動態import()之相對指定詞(./、../、/開頭)；副檔名為.css之檔，解析@import與url()之相對指定詞(略過data:)；
 * 依檔案之網址解析成完整網址後納入，遞迴至無新增。絕對網址(http(s)://)與協定相對網址(//host/x)之指定詞不自動納入——須已在根網址清單或閉包內，否則拋錯(E_CDN_GEN)，請把它列入roots
 * (閉包求不到者不得靜默略過：漏列之外部請求會在測試時被判為違規)；裸指定詞(如'lodash')屬套件解析，不處理。經典(UMD)之.js檔不解析(其內動態載入之資源，由測試時之違規紀錄揭露後補列roots)。
 * 副檔名無法判定內容類型之網址(無副檔名、僅有查詢者，如字型樣式表之css2?family=…)，另記伺服器回應之content-type於清單之type欄，供測試時以同一類型供應。
 * 下載失敗(含HTTP非2xx)重試至多共maxAttempts次嘗試(含首次，重試前等待retryDelayMs * 第幾次，最後一次失敗後不等待)，仍失敗即拋錯；產生之清單再經loadCdnManifest檢核。
 * 錯誤(E_CDN_GEN)之訊息、url(下載失敗者)與urls(未列入roots之絕對網址)內之網址只留來源與路徑(不含查詢、片段與帳密段)，底層錯誤之訊息另遮該網址之查詢值與密碼(只有帳號者為其帳號)。
 * sha256為首次取得時之釘選值：之後之下載一律以其校驗(不符即拒收)；內容隨CDN改版而變者，須重新產生並審視差異(diffCdnManifest)。
 * 需連網，不屬npm test之一部分(使用端之測試只讀清單)。命令列版見tools/genCdnManifest.mjs(含--check重新下載並比對)。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(原型為Object.prototype或null，只讀其自有屬性)；非一般物件(陣列、函數、類別實例等)視為未給，因必給之opt.roots缺而拋錯
 * @param {Object|Array} opt.roots 輸入根網址：物件(鍵為使用端自訂之名稱、值為網址)或網址陣列(鍵取網址本身)，必給且不得為空(決定納入清單之網址，K3例外)，未給、無效或存取器讀取拋錯即拋錯(E_CDN_GEN)
 * @param {Function} [opt.fetch] 輸入fetch函數，預設為原生fetch；非函數視為未給
 * @param {Number} [opt.maxAttempts=3] 輸入單檔最多嘗試次數(含首次，1至10之整數或其十進位數字字串)，預設3；非預期之輸入視為未給
 * @param {Number} [opt.retryDelayMs=1000] 輸入重試間隔基數毫秒數(0至2147483647之數字或十進位數字字串)，超界或非預期之輸入視為未給，預設1000；實際等待為基數乘以第幾次(夾在2147483647內)
 * @param {Number} [opt.concurrency=4] 輸入並行下載數(1至16之整數或其十進位數字字串)，預設4；非預期之輸入視為未給
 * @param {RegExp} [opt.esm=/\.mjs$/] 輸入判定為ESM之網址(去查詢與片段後之路徑)樣式，預設/\.mjs$/；非RegExp視為未給；帶g或y旗標者以去除該兩旗標之複本比對，不改動傳入之物件(含lastIndex)
 * @param {String} [opt.note] 輸入寫入清單之note字串，預設為固定說明；非字串視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve為清單物件{ schema, note, roots, files }(files依網址排序)
 * @example
 *
 * import genCdnManifest from 'w-package-tools-e2e/src/genCdnManifest.mjs'
 *
 * let m = await genCdnManifest({
 *     roots: {
 *         dagre: 'https://cdn.jsdelivr.net/npm/dagre@0.8.5/dist/dagre.min.js',
 *         mermaid: 'https://cdn.jsdelivr.net/npm/mermaid@11.16.0/dist/mermaid.esm.min.mjs', //其相對匯入之chunk一併納入
 *     },
 * })
 * console.log(Object.keys(m.files).length)
 * // => 100以上
 *
 */
async function genCdnManifest(opt) {
    //opt: undefined、null 為未給, 非一般物件視為未給(V4); 各鍵只讀自有屬性、只讀一次(V11)
    //  roots 決定納入清單之網址(K3 例外): 必給, 未給(含 opt 非一般物件、存取器讀取拋錯)或無效即拋錯; 其餘鍵給了而無效視為未給取預設(K3)
    let rd = getOptReader('w-package-tools-e2e genCdnManifest', opt, { keys: ['roots', 'fetch', 'maxAttempts', 'retryDelayMs', 'concurrency', 'esm', 'note'] })
    let roots = rd.read('roots')
    if (Array.isArray(roots)) {
        roots = Object.fromEntries(roots.map((u) => [u, u]))
    }
    if (!roots || typeof roots !== 'object' || Object.keys(roots).length === 0) {
        throw genErr('E_CDN_GEN', 'genCdnManifest: invalid opt.roots: must be a non-empty object of key to url, or an array of urls')
    }
    for (let u of Object.values(roots)) {
        if (typeof u !== 'string' || !RE_URL.test(u)) {
            throw genErr('E_CDN_GEN', 'genCdnManifest: invalid opt.roots: must contain only http(s) urls without whitespace or #')
        }
    }
    let fetchFn = rd('fetch', null, isfun, 'a function', 'the native fetch') || cdnNativeFetch()
    if (!fetchFn) {
        throw genErr('E_CDN_GEN', 'genCdnManifest: 無可用之 fetch(需 Node 18 以上或傳入 opt.fetch)')
    }
    //數值選項合格(整數或其十進位數字字串, K4)即轉為數字使用, 其餘視為未給取預設(K3); 重試間隔須在計時器上限內(超界者視為未給)
    let maxAttempts = rd.int('maxAttempts', 3, { use: 'safe', min: 1, max: 10 }, 'an integer from 1 to 10')
    let retryDelayMs = rd.num('retryDelayMs', 1000, { min: 0, max: TIMER_MAX }, 'a number from 0 to 2147483647')
    let concurrency = rd.int('concurrency', 4, { use: 'safe', min: 1, max: 16 }, 'an integer from 1 to 16')
    let esmOpt = rd('esm', /\.mjs$/, (v) => v instanceof RegExp, 'a RegExp', '/\\.mjs$/')
    let reEsm = new RegExp(esmOpt.source, esmOpt.flags.replace(/[gy]/g, '')) //去除 g、y 旗標之複本(有狀態之 lastIndex 會使交替之網址漏判), 不改動使用端之正則
    let note = rd('note', '由 genCdnManifest 依根網址產生; 網址或版本改變後須重新產生; sha256 為首次取得時之釘選值', isstr, 'a string', 'the built-in note')

    //單檔下載: 最多共 maxAttempts 次嘗試(含首次), 失敗且非末次才於 retryDelayMs × 第幾次(夾在計時器上限內)後重試, 末次失敗後不等待; 訊息帶最後一次之錯誤
    let get = async (url) => {
        try {
            return await pmRetry(async () => {
                let res = await fetchFn(url)
                if (!res.ok) {
                    throw new Error('HTTP ' + res.status)
                }
                let type = ''
                try {
                    type = String(res.headers.get('content-type') || '').trim()
                }
                catch (err) {}
                return { buf: Buffer.from(await res.arrayBuffer()), type }
            }, { maxAttempts, delayMs: (n) => Math.min(retryDelayMs * n, TIMER_MAX) }) //乘上次數後可能超過計時器上限, 夾在上限內
        }
        catch (last) {
            throw genErr('E_CDN_GEN', `genCdnManifest: 下載失敗 ${maskUrl(url)}: ${maskUrlText(getErrorMessage(last) || 'unknown error', url)}`, { url: maskUrl(url) })
        }
    }

    let files = {}
    let absolutes = new Set()
    let seen = new Set(Object.values(roots))
    let queue = [...seen]
    while (queue.length) {
        let batch = queue.splice(0)
        await pmMap(batch, async (url) => {
            let { buf, type } = await get(url)
            files[url] = { sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: buf.length }

            //副檔名無法判定內容類型者(無副檔名、僅有查詢)，記下伺服器回應之 content-type，供測試時以同一類型供應(否則 stylesheet、ESM 會因類型不符而靜默壞掉)
            if (type && cdnMimeOf(url) === 'application/octet-stream' && /^[\x20-\x7e]{1,200}$/.test(type)) {
                files[url].type = type
            }
            let p = new URL(url).pathname
            let specs = []
            if (reEsm.test(p)) {
                specs = esmSpecs(buf.toString('utf8'))
            }
            else if (/\.css$/i.test(p)) {
                specs = cssSpecs(buf.toString('utf8'))
            }
            for (let spec of specs) {
                try {
                    if (/^https?:\/\//i.test(spec) || /^\/\//.test(spec)) {

                        //絕對網址與協定相對網址(//host/x，依檔案之網址補協定)：不自動納入，須已在清單內
                        absolutes.add(new URL(spec, url).href.split('#')[0])
                    }
                    else if (/^(\.{1,2}\/|\/(?!\/))/.test(spec)) {
                        let t = new URL(spec, url)
                        t.hash = ''
                        if (!seen.has(t.href)) {
                            seen.add(t.href)
                            queue.push(t.href)
                        }
                    }
                }
                catch (err) {} //無法解析為網址之指定詞(瀏覽器亦無法載入)，不納入
            }
        }, concurrency)
    }
    let have = new Set(Object.keys(files).map((u) => new URL(u).href))
    let lost = [...absolutes].filter((u) => !have.has(u))
    if (lost.length) {
        throw genErr('E_CDN_GEN', `genCdnManifest: 有未列入 roots 之絕對網址匯入(請把它列入 roots): ${lost.slice(0, 5).map((u) => maskUrl(u)).join(', ')}`, { urls: lost.map((u) => maskUrl(u)) })
    }
    let sorted = {}
    for (let u of Object.keys(files).sort()) {
        sorted[u] = files[u]
    }
    return loadCdnManifest({ schema: 1, note, roots, files: sorted })
}


/**
 * 比對兩份CDN本地副本清單之差異(供重新產生後審視、或--check判定清單是否仍與線上內容一致)
 *
 * 逐網址比對sha256與大小：只在新清單者為added、只在舊清單者為removed、內容不同者為changed；roots(鍵 → 網址，不計順序)不同者另列一筆type為roots。兩者皆經loadCdnManifest檢核與正規化。
 *
 * @param {Object|String} a 輸入舊清單(物件或JSON檔路徑)
 * @param {Object|String} b 輸入新清單(物件或JSON檔路徑)
 * @returns {Array} 回傳差異陣列[{ type, url }]，type為'added'、'removed'、'changed'或'roots'(roots者無url)；無差異回傳空陣列
 * @example
 *
 * import { diffCdnManifest } from 'w-package-tools-e2e/src/genCdnManifest.mjs'
 *
 * let a = { schema: 1, files: { 'https://x.example/a.js': { sha256: 'a'.repeat(64), size: 1 } } }
 * let b = { schema: 1, files: { 'https://x.example/a.js': { sha256: 'b'.repeat(64), size: 1 } } }
 * console.log(diffCdnManifest(a, b))
 * // => [{ type: 'changed', url: 'https://x.example/a.js' }]
 *
 */
export function diffCdnManifest(a, b) {
    let ma = loadCdnManifest(a)
    let mb = loadCdnManifest(b)
    let out = []
    let urls = [...new Set([...Object.keys(ma.files), ...Object.keys(mb.files)])].sort()
    for (let url of urls) {
        let x = ma.files[url]
        let y = mb.files[url]
        if (!x) {
            out.push({ type: 'added', url })
        }
        else if (!y) {
            out.push({ type: 'removed', url })
        }
        else if (x.sha256 !== y.sha256 || x.size !== y.size || x.type !== y.type) {
            out.push({ type: 'changed', url })
        }
    }
    let norm = (r) => JSON.stringify(Object.entries(r).sort(([k1], [k2]) => (k1 < k2 ? -1 : k1 > k2 ? 1 : 0)))
    if (norm(ma.roots) !== norm(mb.roots)) {
        out.push({ type: 'roots' })
    }
    return out
}


export default genCdnManifest
