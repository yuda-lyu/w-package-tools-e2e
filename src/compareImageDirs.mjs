import fs from 'fs'
import path from 'path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'


/**
 * 逐檔比對兩個目錄內同名之PNG：位元組是否相同、解碼後RGBA是否相同、反鋸齒感知之像素差異數
 *
 * 用途：行為等價證明——把新管線之產製輸出導到暫存目錄(dirA)，與現行標準圖目錄(dirB)逐檔比對，不動標準圖本身。
 * 判準分層：bytesEqual(檔案位元組相同，受PNG編碼器與版本影響) ⊂ rgbaEqual(像素完全相同) ⊂ withinTolerance(pixelmatch差異數≤maxDiffPixels)。
 * 等價層(2026-09-28)：equivalent＝rgbaEqual，或RGBA相異之像素全數落在opt.drift登錄之漂移點(座標＋各通道差上限)內——
 * 不以「pixelmatch計數0」為等價：threshold 0.1時整片均勻亮度差在約23～29級(隨明度)以內之像素一律不計，會掩蓋肉眼可見之全域變化。
 * 各檔另報rgbaDiff(RGBA相異像素數)與rgbaDiffBox(其外接框)，供歸因。
 * 以dirA之檔案為準逐一比對；只存在於dirB者列於onlyInB(部分產製時屬正常，由呼叫端判斷)
 *
 * 追加(2026-12-12，皆為加法，既有欄位、簽章與預設行為不變)：
 * ①maxChannelDelta：RGBA相異像素中各通道(R、G、B、A)差絕對值之最大值，RGBA逐像素相同者為0，missingInB與sizeMismatch為null；
 *   與等價層、容差層無關(登錄漂移點內之相異像素亦計入)，供判斷「差異有多大」(整片均勻小差異pixelmatch計數為0，但maxChannelDelta不為0)。
 * ②onlyInA與summary.onlyInA：只存在於dirA之檔名(已排序)與其筆數，與status為'missingInB'之各檔為同一集合(供新增畫面之盤點，不必自行由files濾出)。
 * ③opt.sideBySideDir：給了才於該目錄寫「並排圖」，只對「RGBA不相同、尺寸相同」之檔(bytesEqual、rgbaEqual、missingInB、sizeMismatch者不寫)各寫一張同名PNG，
 *   寬為來源之3倍、高同：左為A、中為B、右為差異遮罩(相異像素為紅(255,0,0)、相同像素以A之灰階淡化為(g,g,g)，g＝round(R、G、B平均×0.25＋191))；
 *   尺寸不同者不產生(無從逐像素對應；status為'sizeMismatch'，由呼叫端另處理)。各檔以sideBySide欄報寫出之絕對路徑，未寫者為null；
 *   未給此選項時不寫任何檔、不建任何資料夾。輸出目錄不存在時遞迴建立(首次要寫時才建)，同名檔覆寫，目錄內其他檔不動。
 *   此選項為寫入目標路徑：給了而無效(非字串、空白字串、含NUL、與dirA或dirB為同一目錄、自身或最近之既有上層為檔案而非目錄)即拋錯，訊息為固定詞彙、不回顯值，先於讀取來源檔與任何寫入(驗證只查路徑中繼資料)；undefined、null視為未給。
 *   輸出目錄請勿設為dirA或dirB之直接子項且名稱符合opt.pattern(例如dirA/out.png)：該目錄會於下次執行被當成輸入檔列出(列舉不篩檔案類型，與未給此選項時同)。
 *
 * @param {String} dirA 輸入受檢目錄字串(例如產製輸出之暫存目錄)
 * @param {String} dirB 輸入對照目錄字串(例如現行標準圖目錄)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {RegExp} [opt.pattern=/\.png$/i] 輸入納入之檔名樣式，預設/\.png$/i
 * @param {Number} [opt.threshold=0.1] 輸入pixelmatch之色差門檻，預設0.1
 * @param {Number} [opt.maxDiffPixels=100] 輸入容許之真不同像素數，預設100
 * @param {Array} [opt.drift=[]] 輸入登錄漂移點陣列[{x,y,maxDelta,files}]，x,y為像素座標、maxDelta為各通道差上限、files為適用檔名之RegExp(省略則全部)，預設[]
 * @param {String} [opt.sideBySideDir] 輸入並排圖(左A、中B、右為差異遮罩)之輸出目錄字串，未給(undefined、null)則不寫任何檔；給了須為非空路徑字串且不得與dirA、dirB同一目錄，否則拋錯
 * @returns {Object} 回傳物件{files,onlyInA,onlyInB,summary}，files為各檔結果陣列[{file,status,bytesEqual,rgbaEqual,rgbaDiff,rgbaDiffBox,maxChannelDelta,equivalent,numDiff,withinTolerance,sideBySide}]，status為'ok'、'missingInB'或'sizeMismatch'；onlyInA為只在dirA之檔名陣列、onlyInB為只在dirB之檔名陣列；summary含total、bytesEqual、rgbaEqual、equivalent、withinTolerance、exceeded、missingInB、sizeMismatch、onlyInB、onlyInA
 * @example
 *
 * import compareImageDirs from 'w-package-tools-e2e/src/compareImageDirs.mjs'
 *
 * let r = compareImageDirs('./test/_tmp/regen-out', './test/pics/tokens')
 * console.log(r.summary)
 * // => { total: 50, bytesEqual: 50, rgbaEqual: 50, equivalent: 50, withinTolerance: 50, exceeded: 0, missingInB: 0, sizeMismatch: 0, onlyInB: 0, onlyInA: 0 }
 *
 * //升版前後截圖逐檔比對：dirA 給升版前、dirB 給升版後，差異檔另寫並排圖(左：升版前、中：升版後、右：差異遮罩)供目視；
 * //onlyInA＝升版後不見之畫面、onlyInB＝升版後新增之畫面
 * let r2 = compareImageDirs('./test/_tmp/shots-before', './test/_tmp/shots-after', { sideBySideDir: './test/_tmp/shots-diff' })
 * console.log(r2.onlyInA, r2.files.filter((f) => !f.rgbaEqual && f.status === 'ok').map((f) => [f.file, f.maxChannelDelta, f.sideBySide]))
 *
 */
function compareImageDirs(dirA, dirB, opt = {}) {
    let { pattern = /\.png$/i, threshold = pixelmatchOpt.threshold, maxDiffPixels = 100, drift = [], sideBySideDir = null } = opt

    //並排圖輸出目錄(寫入目標路徑: 給了而無效即拋錯, 固定詞彙不回顯值, 先於讀取來源檔與任何寫入; 驗證只查路徑中繼資料)
    let sbsRoot = null
    if (sideBySideDir !== null) {
        if (typeof sideBySideDir !== 'string' || sideBySideDir.trim() === '' || sideBySideDir.includes('\0')) {
            throw new Error('compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string')
        }
        sbsRoot = path.resolve(sideBySideDir)
        //自身或最近之既有上層為檔案(非目錄)者, 首次寫入才會以系統訊息(含路徑)失敗, 且無差異檔時全然不報; 改於此以固定詞彙先拒
        let up = sbsRoot
        while (!fs.existsSync(up) && path.dirname(up) !== up) {
            up = path.dirname(up)
        }
        if (fs.existsSync(up) && !fs.statSync(up).isDirectory()) {
            throw new Error('compareImageDirs: invalid opt.sideBySideDir: path or its nearest existing parent is not a directory')
        }
        let canon = (p) => {
            let q = path.resolve(p)
            if (fs.existsSync(q)) { //存在者取真實路徑(連結、8.3 短名、大小寫); 不存在者以解析後之路徑比對
                q = fs.realpathSync.native(q)
            }
            return process.platform === 'win32' ? q.toLowerCase() : q
        }
        let cs = canon(sbsRoot)
        if ([dirA, dirB].some((d) => typeof d === 'string' && d !== '' && canon(d) === cs)) {
            throw new Error('compareImageDirs: invalid opt.sideBySideDir: must differ from dirA and dirB')
        }
    }

    let list = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => pattern.test(f)).sort() : [])
    let listA = list(dirA)
    let setA = new Set(listA)
    let onlyInB = list(dirB).filter((f) => !setA.has(f))

    //RGBA 相異像素數、外接框, 以及是否全數落在登錄漂移點內; maxDelta 為相異像素各通道差絕對值之最大值
    let rgbaDiffOf = (file, a, b) => {
        let w = a.width
        let pts = drift.filter((p) => !p.files || p.files.test(file))
        let n = 0
        let maxDelta = 0
        let unexplained = 0
        let x0 = Infinity
        let y0 = Infinity
        let x1 = -1
        let y1 = -1
        for (let i = 0; i < a.data.length; i += 4) {
            if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]) {
                continue
            }
            n++
            let px = (i / 4) % w
            let py = Math.floor(i / 4 / w)
            x0 = Math.min(x0, px)
            y0 = Math.min(y0, py)
            x1 = Math.max(x1, px)
            y1 = Math.max(y1, py)
            let d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]), Math.abs(a.data[i + 3] - b.data[i + 3]))
            maxDelta = Math.max(maxDelta, d)
            if (!pts.some((p) => p.x === px && p.y === py && d <= p.maxDelta)) {
                unexplained++
            }
        }
        return { rgbaDiff: n, rgbaDiffBox: n > 0 ? { x0, y0, x1, y1 } : null, maxDelta, onlyDrift: n > 0 && unexplained === 0 }
    }

    //並排圖: 左 A、中 B、右為差異遮罩(相異像素紅, 相同像素以 A 之灰階淡化); 回傳寫出之絕對路徑
    let writeSideBySide = (file, a, b) => {
        let w = a.width
        let h = a.height
        let out = new PNG({ width: w * 3, height: h })
        PNG.bitblt(a, out, 0, 0, w, h, 0, 0)
        PNG.bitblt(b, out, 0, 0, w, h, w, 0)
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let i = (y * w + x) * 4
                let o = (y * w * 3 + 2 * w + x) * 4
                let same = a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]
                if (same) {
                    let g = Math.round((a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3 * 0.25 + 191)
                    out.data[o] = g
                    out.data[o + 1] = g
                    out.data[o + 2] = g
                }
                else {
                    out.data[o] = 255
                    out.data[o + 1] = 0
                    out.data[o + 2] = 0
                }
                out.data[o + 3] = 255
            }
        }
        fs.mkdirSync(sbsRoot, { recursive: true })
        let fp = path.join(sbsRoot, file)
        fs.writeFileSync(fp, PNG.sync.write(out))
        return fp
    }

    let files = listA.map((file) => {
        let pb = path.join(dirB, file)
        if (!fs.existsSync(pb)) {
            return { file, status: 'missingInB', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null }
        }
        let bufA = fs.readFileSync(path.join(dirA, file))
        let bufB = fs.readFileSync(pb)
        if (bufA.equals(bufB)) {
            return { file, status: 'ok', bytesEqual: true, rgbaEqual: true, rgbaDiff: 0, rgbaDiffBox: null, maxChannelDelta: 0, equivalent: true, numDiff: 0, withinTolerance: true, sideBySide: null }
        }
        let pngA = PNG.sync.read(bufA)
        let pngB = PNG.sync.read(bufB)
        if (pngA.width !== pngB.width || pngA.height !== pngB.height) {
            return { file, status: 'sizeMismatch', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null }
        }
        let rgbaEqual = pngA.data.equals(pngB.data)
        let rd = rgbaEqual ? { rgbaDiff: 0, rgbaDiffBox: null, maxDelta: 0, onlyDrift: false } : rgbaDiffOf(file, pngA, pngB)
        let numDiff = rgbaEqual ? 0 : pixelmatch(pngA.data, pngB.data, null, pngA.width, pngA.height, { ...pixelmatchOpt, threshold })
        let sideBySide = (sbsRoot !== null && !rgbaEqual) ? writeSideBySide(file, pngA, pngB) : null
        return { file, status: 'ok', bytesEqual: false, rgbaEqual, rgbaDiff: rd.rgbaDiff, rgbaDiffBox: rd.rgbaDiffBox, maxChannelDelta: rd.maxDelta, equivalent: rgbaEqual || rd.onlyDrift, numDiff, withinTolerance: numDiff <= maxDiffPixels, sideBySide }
    })
    let onlyInA = files.filter((r) => r.status === 'missingInB').map((r) => r.file)

    let count = (fn) => files.filter(fn).length
    let summary = {
        total: files.length,
        bytesEqual: count((r) => r.bytesEqual),
        rgbaEqual: count((r) => r.rgbaEqual),
        equivalent: count((r) => r.equivalent),
        withinTolerance: count((r) => r.withinTolerance),
        exceeded: count((r) => r.status === 'ok' && !r.withinTolerance),
        missingInB: count((r) => r.status === 'missingInB'),
        sizeMismatch: count((r) => r.status === 'sizeMismatch'),
        onlyInB: onlyInB.length,
        onlyInA: onlyInA.length,
    }
    return { files, onlyInA, onlyInB, summary }
}


export default compareImageDirs
