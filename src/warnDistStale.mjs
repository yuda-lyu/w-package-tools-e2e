import fs from 'fs'
import path from 'path'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//遞迴取最新修改時間之一般檔案; 不跟進連結(symlink、junction), 非一般檔案略過
function newestFile(root, rel, ignore) {
    let best = null
    let walk = (relDir) => {
        let abs = path.join(root, relDir)
        for (let d of fs.readdirSync(abs, { withFileTypes: true })) {
            let r = relDir === '' ? d.name : `${relDir}/${d.name}`
            if (d.isSymbolicLink()) {
                continue
            }
            let shown = rel === '' ? r : `${rel}/${r}`
            if (ignore.some((re) => re.test(shown))) {
                continue
            }
            if (d.isDirectory()) {
                walk(r)
            }
            else if (d.isFile()) {
                let st = fs.lstatSync(path.join(root, r))
                if (!best || st.mtimeMs > best.mtimeMs) {
                    best = { file: shown, mtimeMs: st.mtimeMs }
                }
            }
        }
    }
    walk('')
    return best
}


/**
 * e2e 啟動輔助：dist/ 舊於 src/ 時印清楚之告警(不擋、不拋錯；回傳判定供呼叫端使用)
 *
 * why(使用端之回饋，2026-11-24)：以後端 serve 已建置之 dist/ 開頁之 e2e 案例讀的是 dist/，src/ 改動未建置進 dist/ 時
 * e2e 看不到改動(不會紅)，要到重建後才紅。本函數比對兩者之「最新修改時間」：src/ 內最新之一般檔案晚於 dist/ 內最新者即判 dist 過期。
 * opt 之非預期輸入(型別不符、空字串、空陣列、非 RegExp)視為未給、改用預設，不拋錯。
 * 判定只依修改時間(建置把 dist/ 寫在 src/ 之後)；git checkout／pull 同時改到兩者時兩者之時間相近、先後不定，可能誤報或漏報(告警不擋即為此)；
 * 要以內容判定者須由建置另寫戳記，不在本函數範圍。不跟進目錄連結；讀取失敗不拋錯，回傳 reason:'error' 並告警。
 * 只看修改時間，分不出 dist/ 內之檔是建置所寫或執行時所寫：執行時(例如後端啟動時填入設定而改寫 dist/index.html)產生或改寫於 dist/ 之檔須以 opt.ignore 排除，
 * 否則該檔恆為最新，src/ 改後未建置亦不告警。預設不排除任何檔(含 index.html)：只改 index.html 之範本時，有些建置只重寫該檔，一律不計入即會誤報。
 * 使用端於 e2e 啟動輔助(例如 startServersOnce 起後端之前)呼叫一次即可；本函數不建置、不改任何檔。
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，不拋錯)，只讀其自有屬性，預設{}
 * @param {String} [opt.projRoot=process.cwd()] 輸入專案根目錄字串，預設process.cwd()
 * @param {String|Array} [opt.srcDirs=['src']] 輸入原始碼目錄字串或其陣列(相對projRoot或絕對)，預設['src']，不存在者略過
 * @param {String} [opt.distDir='dist'] 輸入建置輸出目錄字串(相對projRoot或絕對)，預設'dist'
 * @param {Array} [opt.ignore=[]] 輸入不計入之路徑樣式RegExp陣列(執行時產生或改寫於dist/之檔須列入)，以「目錄參數原字串/相對路徑」(正斜線，例如'src/assets/x.png')比對；帶g或y旗標者以去除該兩旗標之複本比對(兩者會使比對自上次命中處續找而漏判)，不改動傳入之物件(含lastIndex)，預設[]
 * @param {Function} [opt.log=console.warn] 輸入告警輸出函數，預設console.warn；傳null不印
 * @param {Boolean} [opt.debug=false] 輸入是否輸出警告布林值，須恰為true才生效；本函數各鍵無效時逕用預設，目前無會輸出警告之鍵，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{stale,reason,srcNewest,distNewest}，stale為true(過期或dist不存在)、false(未過期)或null(無從判定)；reason為'stale'、'ok'、'no-dist'、'no-src'、'error'；srcNewest／distNewest為{file,mtimeMs}或null
 * @example
 *
 * import warnDistStale from 'w-package-tools-e2e/src/warnDistStale.mjs'
 *
 * //startServersOnce 起後端(serve dist/)之前
 * warnDistStale({ projRoot, srcDirs: ['src'], distDir: 'dist' })
 * //dist 舊於 src 時印: [dist-stale] dist/ 舊於 src/ …(本告警不擋測試)
 *
 * //後端啟動時改寫 dist/index.html、執行中於 dist/uploads/ 存檔者: 兩者皆不計入
 * warnDistStale({ projRoot, ignore: [/^dist\/index\.html$/, /^dist\/uploads\//] })
 *
 */
function warnDistStale(opt = {}) {
    //opt 須為一般物件(非一般物件視為未給)且只讀自有屬性; 各鍵取原值後於下列逐項檢查, 無效者改用預設
    let rd = getOptReader('w-package-tools-e2e warnDistStale', opt)
    let projRoot = rd.read('projRoot')
    let srcDirs = rd.read('srcDirs')
    let distDir = rd.read('distDir')
    let ignore = rd.read('ignore')
    let log = rd.read('log')
    //opt 之非預期輸入視為未給、改用預設(依輸入參數檢測規格 K3; 本函數不擋測試, 亦不因參數拋錯)
    if (typeof projRoot !== 'string' || projRoot.trim() === '') {
        projRoot = process.cwd()
    }
    if (typeof srcDirs === 'string') {
        srcDirs = [srcDirs]
    }
    if (!Array.isArray(srcDirs) || srcDirs.length === 0 || srcDirs.some((s) => typeof s !== 'string' || s.trim() === '')) {
        srcDirs = ['src']
    }
    if (typeof distDir !== 'string' || distDir.trim() === '') {
        distDir = 'dist'
    }
    if (!Array.isArray(ignore) || ignore.some((re) => !(re instanceof RegExp))) {
        ignore = []
    }
    if (log !== null && !isfun(log)) {
        log = console.warn
    }
    let say = (s) => {
        if (isfun(log)) {
            log(s)
        }
    }
    let norm = (s) => s.replace(/\\/g, '/').replace(/\/+$/, '')
    let fmt = (ms) => new Date(ms).toISOString()
    try {
        //g、y 旗標使 test 自 lastIndex 起找而逐檔不一致: 以去除兩者之複本比對, 傳入之物件不動(置於 try 內: 取不到 source 之仿冒物件不使本函數拋錯)
        ignore = ignore.map((re) => new RegExp(re.source, re.flags.replace(/[gy]/g, '')))
        let srcNewest = null
        for (let s of srcDirs) {
            let abs = path.resolve(projRoot, s)
            if (!fs.existsSync(abs) || !fs.lstatSync(abs).isDirectory()) {
                continue
            }
            let b = newestFile(abs, norm(s), ignore)
            if (b && (!srcNewest || b.mtimeMs > srcNewest.mtimeMs)) {
                srcNewest = b
            }
        }
        if (!srcNewest) {
            return { stale: null, reason: 'no-src', srcNewest: null, distNewest: null }
        }
        let absDist = path.resolve(projRoot, distDir)
        let distNewest = (fs.existsSync(absDist) && fs.lstatSync(absDist).isDirectory()) ? newestFile(absDist, norm(distDir), ignore) : null
        if (!distNewest) {
            say(`[dist-stale] ${norm(distDir)}/ 不存在或無檔案, 而 ${srcNewest.file} 於 ${fmt(srcNewest.mtimeMs)} 修改; 以後端 serve ${norm(distDir)}/ 開頁之 e2e 將讀不到建置, 請先建置(本告警不擋測試)`)
            return { stale: true, reason: 'no-dist', srcNewest, distNewest: null }
        }
        if (srcNewest.mtimeMs > distNewest.mtimeMs) {
            say(`[dist-stale] ${norm(distDir)}/ 舊於原始碼: ${norm(distDir)}/ 最新 ${fmt(distNewest.mtimeMs)}(${distNewest.file}) < 原始碼最新 ${fmt(srcNewest.mtimeMs)}(${srcNewest.file}); 以後端 serve ${norm(distDir)}/ 開頁之 e2e 看不到其後之原始碼改動(不會紅), 請先建置(本告警不擋測試)`)
            return { stale: true, reason: 'stale', srcNewest, distNewest }
        }
        return { stale: false, reason: 'ok', srcNewest, distNewest }
    }
    catch (err) {
        say(`[dist-stale] 無法比對 ${norm(distDir)}/ 與原始碼之修改時間: ${getErrorMessage(err)}(本告警不擋測試)`)
        return { stale: null, reason: 'error', srcNewest: null, distNewest: null }
    }
}


export default warnDistStale
