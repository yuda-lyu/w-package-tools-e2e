import fs from 'fs'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsWriteBufferAtomic from 'wsemi/src/fsWriteBufferAtomic.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import pathAtCall from './pathAtCall.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'
import { readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'


//以讀取器rd解析「有變更才改寫」之設定(resolveKeepSame與writeBaselineIfChanged共用同一個讀取器: 每鍵只讀一次、debug警告不重複)
function resolveWith(rd) {
    //env: 物件才採用, 非物件(含null)視為未給
    let env = rd('env', process.env, (v) => typeof v === 'object' && v !== null, 'an object', 'process.env')
    //keepSame: 恰為布林才採用; 未給(undefined、null)或非布林(字串 'false'、數字 0 與 1 等)視為未給而依環境變數(K3; 不以 !! 轉型, 否則字串 'false' 為真而啟用)
    let keepSame = rd('keepSame', null, isbol, 'a boolean', 'the environment variable E2E_BASELINE_KEEP_SAME')
    if (keepSame === null) {
        keepSame = env.E2E_BASELINE_KEEP_SAME === '1'
    }
    if (!keepSame) {
        return { keepSame, keepMaxDiff: null }
    }
    //keepMaxDiff 決定是否改寫標準圖檔(K3 之例外): 給了而無效(含讀取拋錯)即拋錯, 訊息為 invalid opt.keepMaxDiff: must be a non-negative integer, 不改用預設;
    //  只在啟用(keepSame 為 true)時才讀(未啟用即與未支援前一致, 上方已回傳); opt 給了而非一般物件(V4)者同拒: invalid opt: must be a readable object
    let keepMaxDiff = rd.strictInt('keepMaxDiff', null, { min: 0 }, 'a non-negative integer')
    if (keepMaxDiff === null) {
        let raw = env.E2E_BASELINE_KEEP_MAXDIFF
        if (raw === undefined || raw === null || String(raw).trim() === '') {
            //以比對端容差為上限: 與比對端同一讀法(不小於 0 之有限數字, 含小數; 無效取預設 100)
            keepMaxDiff = readMaxDiffPixels(rd)
        }
        else {
            let s = String(raw).trim()
            if (!/^\d+$/.test(s)) {
                throw new Error('invalid E2E_BASELINE_KEEP_MAXDIFF: must be a non-negative integer')
            }
            keepMaxDiff = Number(s)
            if (!Number.isInteger(keepMaxDiff)) { //位數過多而溢位為Infinity者
                throw new Error('invalid opt.keepMaxDiff: must be a non-negative integer')
            }
        }
    }
    return { keepSame, keepMaxDiff }
}


/**
 * 解析「有變更才改寫」之設定：keepSame未給時依環境變數E2E_BASELINE_KEEP_SAME==='1'；keepMaxDiff未給時依E2E_BASELINE_KEEP_MAXDIFF(非負整數字串)，皆未給為maxDiffPixels
 *
 * keepSame為false時不讀、不驗keepMaxDiff(未啟用即與未支援前一致)；E2E_BASELINE_KEEP_MAXDIFF格式錯誤即拋錯。
 * opt須為一般物件，未給(undefined、null)視為{}，只讀自有屬性；一般之鍵給了而無效(型別不符、超出範圍)時取預設、不拋錯，
 * keepMaxDiff決定是否改寫標準圖檔，給了而無效仍拋錯(不改用預設)；opt給了而非一般物件(陣列、字串、數字、函數、類別實例、Map、已撤銷之Proxy)者，
 * 於讀keepMaxDiff時(即啟用時)拋錯(invalid opt: must be a readable object)，未啟用時不讀、不拋錯。
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給；給了而非一般物件者於啟用時拋錯)，預設{}
 * @param {Boolean} [opt.keepSame] 輸入是否啟用布林值，恰為布林才採用，未給或非布林(如字串'false'、數字0)視為未給，預設依環境變數
 * @param {Number} [opt.keepMaxDiff] 輸入保留之差異上限(真不同像素數，非負整數或其十進位數字字串)，預設依環境變數，再預設為maxDiffPixels；給了而無效即拋錯
 * @param {Number} [opt.maxDiffPixels=100] 輸入比對端容差(不小於0之有限數字或其十進位數字字串，同assertBaselineMatch)，無效取預設，預設100
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，非物件視為未給，預設process.env
 * @param {Boolean} [opt.debug=false] 輸入是否輸出無效之鍵之警告，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳{keepSame,keepMaxDiff}，keepMaxDiff取自maxDiffPixels者可為小數
 */
export function resolveKeepSame(opt) {
    return resolveWith(getOptReader('w-package-tools-e2e resolveKeepSame', opt))
}


/**
 * 原子寫出標準圖：先寫入同資料夾之暫存檔再改名取代目標檔(寫到一半被中止時目標檔仍為原內容或完整新內容，不留半份圖)，上層資料夾不存在時建立
 *
 * 為writeBaselineIfChanged與runBaselineCase之預設寫檔函數。buf須為Buffer或Uint8Array；目標為資料夾、連結或特殊項目、buf無效、無法寫入(含目標被他行程開著而改名重試用盡)時以固定訊息拋錯(不帶路徑與系統訊息)，錯誤碼(如EPERM、EBUSY)設於err.code
 *
 * @param {String} p 輸入寫出路徑字串
 * @param {Buffer} buf 輸入PNG之Buffer
 * @returns {undefined} 無回傳值，失敗時拋錯
 */
export function writeBaselineFile(p, buf) {
    chkFsResult(fsWriteBufferAtomic(p, buf), 'writeBaselineFile: failed to write baseline image')
}


/**
 * 標準圖寫檔入口：「有變更才改寫」啟用時，與現行標準圖相同者保留原檔(不寫、mtime不變)，有變更才寫出當次截圖
 *
 * 未啟用(預設；E2E_BASELINE_KEEP_SAME未設)：直接寫出，不讀標準圖(與未支援前一致)。
 * 啟用時之判定(依序)：標準圖不存在 → 寫(missing)；transient為true(暫時狀態圖) → 不改寫(transient)；
 * 以toCompare(當次截圖,標準圖路徑)取得比對端覆蓋後之影像(未給即當次截圖；須與比對端用同一覆蓋)，尺寸不同 → 寫(sizeChanged)；
 * RGBA逐像素相同 → 保留(same)；keepMaxDiff為0 → 寫(只保留完全相同者；不以pixelmatch計數0為相同)；
 * 否則以pixelmatch(選項取自pixelmatchOpt、threshold同比對端)計真不同像素數，≤keepMaxDiff → 保留，> → 寫。
 * 寫出者一律為當次截圖本身(不是覆蓋後之影像)；判定一律對正式標準圖路徑，寫出落點為outPath(E2E_BASELINE_OUT_DIR等)
 * baselinePath與opt.outPath之相對路徑以呼叫當時之工作目錄解析，其後切換工作目錄不影響讀寫位置；故toCompare與writeFile收到者為絕對路徑(給絕對路徑者為原字串)
 *
 * @param {Buffer} buf 輸入當次截圖PNG之Buffer
 * @param {String} baselinePath 輸入正式標準圖路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(只讀自有屬性)，未給(undefined、null)視為{}，預設{}；給了而非一般物件(陣列、字串、數字、函數、類別實例、Map、已撤銷之Proxy)者於入口拋錯(invalid opt: must be a readable object)，先於任何讀取與寫出；一般之鍵給了而無效(型別不符、超出範圍)時取預設、不拋錯，opt.outPath與opt.keepMaxDiff為寫出落點與是否改寫標準圖之依據，不改用預設(見各鍵)
 * @param {String} [opt.outPath=baselinePath] 輸入寫出路徑字串(非空字串且不含NUL字元)，給了而無效(非字串、空字串、含NUL、讀取拋錯之存取器)者於入口拋錯(invalid opt.outPath: must be a non-empty string 等，先於任何讀取與寫出，不改寫到baselinePath)，未給(undefined、null)為baselinePath，預設baselinePath
 * @param {Boolean} [opt.keepSame] 輸入是否啟用有變更才改寫布林值，恰為布林才採用(非布林如字串'false'視為未給)，預設依環境變數E2E_BASELINE_KEEP_SAME==='1'
 * @param {Number} [opt.keepMaxDiff] 輸入保留之差異上限(非負整數或其十進位數字字串)，預設依環境變數E2E_BASELINE_KEEP_MAXDIFF，再預設為maxDiffPixels；0代表只保留RGBA完全相同者；啟用時給了而無效即拋錯'invalid opt.keepMaxDiff: must be a non-negative integer'
 * @param {Boolean} [opt.transient=false] 輸入是否為暫時狀態圖布林值(啟用時既有者不改寫)，恰為布林才採用，無效取預設，預設false
 * @param {Function} [opt.toCompare=null] 輸入比對端覆蓋函數async(buf,baselinePath)=>Buffer，baselinePath為解析後之絕對路徑，非函數視為未給，預設null代表不覆蓋
 * @param {Number} [opt.maxDiffPixels=100] 輸入比對端容差(keepMaxDiff之預設；不小於0之有限數字或其十進位數字字串，同assertBaselineMatch)，無效取預設，預設100
 * @param {Number} [opt.threshold=0.1] 輸入pixelmatch之色差門檻(須同比對端；0至1之數字或十進位數字字串)，無效取預設，預設0.1
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，非物件視為未給，預設process.env
 * @param {Function} [opt.writeFile] 輸入寫檔函數(path,buf)，path為解析後之絕對路徑，非函數視為未給，預設writeBaselineFile(以原子寫入，先寫同資料夾暫存檔再改名，上層資料夾不存在時建立，失敗以固定訊息拋錯)
 * @param {Boolean} [opt.debug=false] 輸入是否輸出無效之鍵之警告，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳{written,reason,numDiff}，reason於未啟用時為''，啟用時為'missing'、'transient'、'sizeChanged'、'same'、'same(diff=Npx≤M)'、'rgbaDiff(diff=0px)'或'diff=Npx'
 * @example
 *
 * import writeBaselineIfChanged from 'w-package-tools-e2e/src/writeBaselineIfChanged.mjs'
 *
 * //E2E_BASELINE_KEEP_SAME=1 E2E_BASELINE_KEEP_MAXDIFF=0 時: 與現行標準圖RGBA相同者不改寫
 * let r = await writeBaselineIfChanged(buf, './test/pics/x/x-eng-E2E-001-a.png', { toCompare: overlayLikeCompare })
 * console.log(r) //{ written: false, reason: 'same', numDiff: 0 }
 *
 */
async function writeBaselineIfChanged(buf, baselinePath, opt) {
    let rd = getOptReader('w-package-tools-e2e writeBaselineIfChanged', opt)
    //outPath: 寫出落點(寫入目標, K3 之例外鍵): 未給(undefined、null)為標準圖路徑; 給了而無效(非字串、空字串、含 NUL、讀取拋錯)於入口即拒, 不得靜默改寫到正式標準圖路徑;
    //  opt 給了而非一般物件(V4)者同拒(invalid opt: must be a readable object); 拒絕先於任何讀取與寫出
    let outPath = rd.strictPath('outPath', baselinePath)
    let transient = rd('transient', false, isbol, 'a boolean', 'false')
    let toCompare = rd('toCompare', null, isfun, 'a function', 'null')
    let threshold = readThreshold(rd)
    let writeFile = rd('writeFile', writeBaselineFile, isfun, 'a function', 'writeBaselineFile')
    let { keepSame, keepMaxDiff } = resolveWith(rd)
    //兩個路徑皆於呼叫當時定案(先於 toCompare 之等待), 其後之讀寫與交給 toCompare、writeFile 者只用定案後之值
    outPath = pathAtCall(outPath)
    baselinePath = pathAtCall(baselinePath)
    let write = (reason, numDiff = null) => {
        writeFile(outPath, buf)
        return { written: true, reason, numDiff }
    }
    if (!keepSame) {
        return write('')
    }
    //標準圖是否存在: 跟進連結(指向一般檔案之連結視為存在, 懸空連結視為不存在); 為資料夾者視為不存在而走 missing(舊為 existsSync 為真後讀檔以 EISDIR 拋錯)
    if (!fsIsFile(baselinePath, { followLink: true })) {
        return write('missing')
    }
    if (transient) {
        return { written: false, reason: 'transient', numDiff: null }
    }
    //讀標準圖位元組: wsemi 無讀取二進位 Buffer 之函數(fsReadText 為 utf-8 文字, 會破壞 PNG 位元組), 故維持 fs.readFileSync
    let baseBuf = fs.readFileSync(baselinePath)
    let cmpBuf = toCompare !== null ? await toCompare(buf, baselinePath) : buf
    if (!Buffer.isBuffer(cmpBuf)) {
        throw new Error('writeBaselineIfChanged: invalid opt.toCompare: must be a function returning a Buffer of a PNG')
    }
    let a = PNG.sync.read(cmpBuf)
    let b = PNG.sync.read(baseBuf)
    if (a.width !== b.width || a.height !== b.height) {
        return write('sizeChanged')
    }
    if (a.data.equals(b.data)) {
        return { written: false, reason: 'same', numDiff: 0 }
    }
    let n = pixelmatch(a.data, b.data, null, a.width, a.height, { ...pixelmatchOpt, threshold })
    if (keepMaxDiff > 0 && n <= keepMaxDiff) {
        return { written: false, reason: `same(diff=${n}px≤${keepMaxDiff})`, numDiff: n }
    }
    //keepMaxDiff 為 0 時 RGBA 不同即寫, 計數 0 者另標(threshold 下之均勻小差不計入 pixelmatch)
    return write(n === 0 ? 'rgbaDiff(diff=0px)' : `diff=${n}px`, n)
}


export default writeBaselineIfChanged
