import fs from 'fs'
import path from 'path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import foldFileName from 'wsemi/src/foldFileName.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsRealPath from 'wsemi/src/fsRealPath.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'
import { readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'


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
 * 追加(2026-12-13，輸入檢查、sizeA/sizeB、檔名配對；①與③為行為變更，改前、落差、改後與使用端須配合之處依序列於各項)：
 * ①輸入檢查(輸入參數之檢測機制K2、K3、V4)：
 *   改前：dirA、dirB不存在即視為「無檔」，兩側皆不存在時得0筆、0差異之結果；dirA、dirB為非字串(含undefined、null)時同樣視為「無檔」(fs.existsSync對無效型別回false，Node另印棄用警告)；dirA、dirB指向既有檔案時以系統之ENOTDIR中斷；opt為null時以TypeError中斷，opt為字串等非物件時取其屬性而照常執行；opt之各鍵給了無效值時，依JavaScript之隱含轉換得出非預期之結果或以TypeError中斷(例如有檔可列時pattern非正規式)。
 *   落差：呼叫端少給、給錯或尚未產生資料夾時不報錯，得出「全部相同」之空結果而無從察覺(兩側皆不存在或皆空時與真正之零差異無從區分之假綠)。
 *   改後：dirA、dirB須為非空路徑字串且為既有之可讀資料夾，否則拋錯，訊息為固定詞彙、含參數名、不回顯值與路徑：'compareImageDirs: invalid dirA: must be a non-empty path string'(非字串、空白、含NUL)、'compareImageDirs: invalid dirA: must be an existing readable directory'(不存在、不是資料夾、無法讀取)，dirB同；先檢dirA再檢dirB，先於opt與任何寫入；既有而為空之資料夾仍合法(得0筆)。
 *   opt為undefined、null視為未給，其餘須為一般物件(原型為Object.prototype或null)，否則(原始值、陣列、函數、Map、類別實例、已撤銷之Proxy)拋'compareImageDirs: invalid opt: must be a readable object'；只讀opt之自有屬性(不讀繼承之鍵)。pattern、threshold、maxDiffPixels、drift給了而無效時取預設、不拋錯(讀取拋錯之存取器亦視為未給取預設；opt.debug恰為true時，以opt.funLog或console.warn輸出不含值之警告)；sideBySideDir為寫入目標，給了而無效仍拋錯(同前)，其存取器讀取拋錯亦拋同一固定訊息(不視為未給：無從得知使用端是否要寫圖，靜默不寫即為假綠)。
 *   各鍵之有效值：pattern須為RegExp(以去除g、y旗標之副本比對，不再因lastIndex之狀態使交替之檔漏列，使用端之正規式不被改動)；threshold須為0至1之數字(2026-12-14起亦收十進位數字字串，見該日之追加)；maxDiffPixels須為不小於0之數字(當時可為Infinity，2026-12-21起Infinity為無效，見該日之追加；2026-12-14起亦收十進位數字字串，見該日之追加)；drift須為物件之陣列，其files(若有)須為RegExp，省略(undefined、null)則適用全部檔，給了而非RegExp(含''、0、false、NaN等假值)即整份drift無效而取預設[]。
 *   使用端須配合：傳入之兩個路徑須為既有資料夾——原先倚賴「不存在即空」者(例如以空結果代表尚無舊圖)改為先自行判斷存在，不存在即不呼叫；opt須為一般物件(不傳、undefined、null皆可)，不再傳類別實例或帶原型鏈之物件；原先傳字串型數字、超出範圍之threshold或maxDiffPixels者，結果改為預設(100、0.1)，須改傳有效數字。
 * ②sizeMismatch之各檔新增sizeA、sizeB：{ width, height }(各為dirA、dirB之圖之寬、高，單位為像素)，其餘各檔(位元組相同者未解碼、缺檔者無從取得)為null；既有欄位不變。
 * ③檔名配對：兩側皆以列舉所得之檔名逐字配對(區分大小寫，不論作業系統之檔案系統是否區分)，只在一側列舉到者即只在該側，同一檔不會既被比對、又被列為只在一側。
 *   改前：dirB之有無以existsSync判斷(Windows不區分大小寫)，而onlyInB以區分大小寫之集合差求得；大小寫相異之檔(dirA之Shot.png與dirB之shot.png)於Windows被比對、同時又列入onlyInB，於區分大小寫之系統則為missingInB加onlyInB，結果隨平臺而異。
 *   改後：各平臺一致——dirA之Shot.png為missingInB(亦列於onlyInA)、dirB之shot.png列於onlyInB，兩者皆不比對。理由：大小寫相異者於區分大小寫之系統即為不同檔，而檔名大小寫之變動(例如重新命名產製檔)本就是需要被看見之差異；逐字配對使結果不隨平臺而異。
 *   使用端須配合：需要「大小寫不同視為同一檔」者，須先自行統一兩側之檔名大小寫再呼叫。
 *   另：dirB內名稱符合pattern而與dirA同名之壞掉符號連結(列得到、讀不到)，改前existsSync跟隨連結得false而記為missingInB，改後已列入配對而於讀取時以系統之ENOENT中斷(罕見；使用端須先自行處理壞掉之連結)。
 *
 * 追加(2026-12-14，threshold、maxDiffPixels收十進位數字字串；為放寬，原有效輸入之行為不變)：
 *   改前：threshold、maxDiffPixels給字串型數字(如'0.2'、'50')視為無效而取預設(2026-12-13之①所定)。
 *   落差：以環境變數、命令列或設定檔取得之容差本為字串，使用端須先自行轉為數字；漏轉時靜默取預設，容差不如所設而無從察覺。
 *   改後：兩鍵之有效值同跨套件之「有效數字」(wsemi isenum)：有限之數字，或去頭尾空白後為十進位寫法(可帶正負號、小數點、科學記號)之字串，且落在上述範圍內；檢測之值即使用之值(轉為數值一次、-0為0)。'0x10'、''、純空白、'abc'、'Infinity'、'1e400'、布林、陣列、包裝物件、超出範圍者仍為無效，取預設、不拋錯，opt.debug恰為true時才警告(不含值)，與原有之無效處置相同。數字型之Infinity當時仍為maxDiffPixels之有效值(2026-12-21起無效，見該日之追加)；字串'Infinity'為無效。
 *   使用端須配合：無，原有效之輸入結果不變；原以字串型數字傳入而得預設者，改為依所傳之值比對。
 *
 * 追加(2026-12-21，maxDiffPixels之Infinity改為無效；行為變更，依跨套件之「Infinity不是有效數字」，使用端之回饋2026-10-31)：
 *   改前：數字型之Infinity為maxDiffPixels之有效值(不限制像素數)。
 *   落差：與跨套件之有效數字規則不一致(isenum只收有限數)，且Infinity使任何大小差異皆通過，傳入錯誤時無從察覺。
 *   改後：Infinity與其餘無效值同，取預設100、不拋錯，opt.debug恰為true時才警告(不含值)；有限之大數(如1e9)仍為有效。
 *   使用端須配合：原傳Infinity以不限制像素數者，改傳足夠大之有限數(如Number.MAX_SAFE_INTEGER)。
 *
 * @param {String} dirA 輸入受檢目錄字串(例如產製輸出之暫存目錄)，須為既有之可讀資料夾
 * @param {String} dirB 輸入對照目錄字串(例如現行標準圖目錄)，須為既有之可讀資料夾
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，未給(undefined、null)視為{}，預設{}
 * @param {RegExp} [opt.pattern=/\.png$/i] 輸入納入之檔名樣式，無效取預設，預設/\.png$/i
 * @param {Number|String} [opt.threshold=0.1] 輸入pixelmatch之色差門檻(0至1之數字或十進位數字字串)，無效取預設，預設0.1
 * @param {Number|String} [opt.maxDiffPixels=100] 輸入容許之真不同像素數(不小於0之有限數字或十進位數字字串；Infinity無效)，無效取預設，預設100
 * @param {Array} [opt.drift=[]] 輸入登錄漂移點陣列[{x,y,maxDelta,files}]，x,y為像素座標、maxDelta為各通道差上限、files為適用檔名之RegExp(省略則全部；帶g或y旗標者以去除該兩旗標之複本比對，不改動傳入之物件(含lastIndex))，無效(含任一元素不合、有空位)取預設，預設[]
 * @param {String} [opt.sideBySideDir] 輸入並排圖(左A、中B、右為差異遮罩)之輸出目錄字串，未給(undefined、null)則不寫任何檔；給了須為非空路徑字串且不得與dirA、dirB同一目錄，否則拋錯；於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)
 * @param {Boolean} [opt.debug=false] 輸入是否輸出無效之鍵之警告，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{files,onlyInA,onlyInB,summary}，files為各檔結果陣列[{file,status,bytesEqual,rgbaEqual,rgbaDiff,rgbaDiffBox,maxChannelDelta,equivalent,numDiff,withinTolerance,sideBySide,sizeA,sizeB}]，status為'ok'、'missingInB'或'sizeMismatch'，sizeA、sizeB為{width,height}或null(僅sizeMismatch有值)；onlyInA為只在dirA之檔名陣列、onlyInB為只在dirB之檔名陣列；summary含total、bytesEqual、rgbaEqual、equivalent、withinTolerance、exceeded、missingInB、sizeMismatch、onlyInB、onlyInA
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
function compareImageDirs(dirA, dirB, opt) {

    //dirA、dirB(必填, K2): 非空路徑字串, 且為既有之可讀資料夾(列舉一次兼驗證; 不存在、非資料夾、無法讀取同一出口); 固定詞彙、不回顯值與路徑; 先 dirA 後 dirB, 先於 opt 與任何寫入
    let readNames = (d, name) => {
        //非字串、空字串、純空白、含 NUL 皆以 chkPath 判定(wsemi 之單一實作); 其說明字串依原因而異, 此處統一為本函數文件載明之固定詞彙(含參數名、不回顯值)
        if (chkPath(d, name, { nonBlank: true }) !== '') {
            throw new Error(`compareImageDirs: invalid ${name}: must be a non-empty path string`)
        }
        try {
            return fs.readdirSync(d)
        }
        catch (err) {
            throw new Error(`compareImageDirs: invalid ${name}: must be an existing readable directory`)
        }
    }
    let namesA = readNames(dirA, 'dirA')
    let namesB = readNames(dirB, 'dirB')

    //opt: undefined、null 為未給, 須為一般物件(否則 ro.strict 拋 invalid opt); 只讀自有屬性; 非寫入目標之鍵給了而無效取預設(K3), 寫入目標 sideBySideDir 給了而無效即拋錯
    let ro = getOptReader('w-package-tools-e2e compareImageDirs', opt)
    let sideBySideDir = null
    try {
        sideBySideDir = ro.strictPath('sideBySideDir', null, { nonBlank: true })
    }
    catch (err) {
        //sideBySideDir 無效(其說明字串依原因而異)統一為本函數文件載明之固定詞彙; opt 非一般物件等其餘固定訊息照舊加前綴
        let msg = String(err && err.message)
        throw new Error(msg.startsWith('invalid opt.sideBySideDir:') ? 'compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string' : `compareImageDirs: ${msg}`)
    }
    //輸出留給使用者自行清理: 於 Windows 另拒收其他程式無法開啟或刪除之名稱(同 runShardedE2e 之 outDir, 訊息同其字樣); 其餘條件已於上方檢過
    try {
        ro.strictPath('sideBySideDir', null, { winName: true })
    }
    catch (err) {
        throw new Error(`compareImageDirs: ${err.message}`)
    }
    let patternOpt = ro('pattern', /\.png$/i, (v) => v instanceof RegExp, 'a RegExp', '/\\.png$/i')
    let pattern = new RegExp(patternOpt.source, patternOpt.flags.replace(/[gy]/g, '')) //去除 g、y 旗標之副本(有狀態之 lastIndex 會使交替之檔漏列), 不改動使用端之正規式
    //threshold、maxDiffPixels: 有效數字或十進位數字字串(去頭尾空白, 與 wsemi isenum 同一規則; 檢測之值即使用之值, ro.num 一次轉為數值), 無效取預設(K3)
    let threshold = readThreshold(ro)
    //Infinity 非有效數字(跨套件規則: 只收有限數), 與其餘無效值同取預設(2026-12-21 起; 之前數字型 Infinity 為有效, 見 JSDoc 該日之追加)
    let maxDiffPixels = readMaxDiffPixels(ro)
    let driftOpt = ro.arr('drift', [], { check: (p) => p !== null && typeof p === 'object' && (p.files === undefined || p.files === null || p.files instanceof RegExp) }, 'an array of objects', '[]')

    //並排圖輸出目錄(寫入目標路徑: 給了而無效即拋錯, 固定詞彙不回顯值, 先於讀取來源檔與任何寫入; 驗證只查路徑中繼資料)
    let sbsRoot = null
    if (sideBySideDir !== null) {
        sbsRoot = path.resolve(sideBySideDir)
        //自身或最近之既有上層為檔案(非目錄)者, 首次寫入才會以系統訊息(含路徑)失敗, 且無差異檔時全然不報; 改於此以固定詞彙先拒
        let up = sbsRoot
        while (!fs.existsSync(up) && path.dirname(up) !== up) {
            up = path.dirname(up)
        }
        if (fs.existsSync(up) && !fsIsFolder(up, { followLink: true })) { //跟進連結: 指向資料夾之連結視為資料夾; 狀態取不到(罕見)者視為非資料夾, 同以固定詞彙拒
            throw new Error('compareImageDirs: invalid opt.sideBySideDir: must be a path whose nearest existing parent is a directory')
        }
        let canon = (p) => {
            let q = path.resolve(p)
            let r = fsRealPath(q) //取真實路徑(連結、8.3 短名、大小寫); 尚不存在者取最近之既存上層之真實路徑接上其餘段, 取不到(null)者以解析後之路徑比對
            if (r !== null) {
                q = r
            }
            return process.platform === 'win32' ? foldFileName(q) : q
        }
        let cs = canon(sbsRoot)
        if ([dirA, dirB].some((d) => canon(d) === cs)) {
            throw new Error('compareImageDirs: invalid opt.sideBySideDir: must be a directory different from dirA and dirB')
        }
    }

    //files 同樣取去除 g、y 旗標之副本(登錄點不得隨檔案次序忽有忽無); 登錄點本身不複製(展開只帶自有屬性, 會失去繼承之座標與上限), 其餘各鍵由原物件讀
    let drift = driftOpt.map((p) => ({ p, files: p.files ? new RegExp(p.files.source, p.files.flags.replace(/[gy]/g, '')) : null }))

    //兩側皆以列舉所得之檔名逐字配對(區分大小寫, 不論檔案系統是否區分): 只在一側列舉到者即只在該側, 同一檔不會既被比對又被列為只在一側
    let list = (names) => names.filter((f) => pattern.test(f)).sort()
    let listA = list(namesA)
    let listB = list(namesB)
    let setA = new Set(listA)
    let setB = new Set(listB)
    let onlyInB = listB.filter((f) => !setA.has(f))

    //RGBA 相異像素數、外接框, 以及是否全數落在登錄漂移點內; maxDelta 為相異像素各通道差絕對值之最大值
    let rgbaDiffOf = (file, a, b) => {
        let w = a.width
        let pts = drift.filter((d) => d.files === null || d.files.test(file)).map((d) => d.p)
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
        if (!setB.has(file)) {
            return { file, status: 'missingInB', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null, sizeA: null, sizeB: null }
        }
        let bufA = fs.readFileSync(path.join(dirA, file))
        let bufB = fs.readFileSync(path.join(dirB, file))
        if (bufA.equals(bufB)) {
            return { file, status: 'ok', bytesEqual: true, rgbaEqual: true, rgbaDiff: 0, rgbaDiffBox: null, maxChannelDelta: 0, equivalent: true, numDiff: 0, withinTolerance: true, sideBySide: null, sizeA: null, sizeB: null }
        }
        let pngA = PNG.sync.read(bufA)
        let pngB = PNG.sync.read(bufB)
        if (pngA.width !== pngB.width || pngA.height !== pngB.height) {
            return { file, status: 'sizeMismatch', bytesEqual: false, rgbaEqual: false, rgbaDiff: null, rgbaDiffBox: null, maxChannelDelta: null, equivalent: false, numDiff: null, withinTolerance: false, sideBySide: null, sizeA: { width: pngA.width, height: pngA.height }, sizeB: { width: pngB.width, height: pngB.height } }
        }
        let rgbaEqual = pngA.data.equals(pngB.data)
        let rd = rgbaEqual ? { rgbaDiff: 0, rgbaDiffBox: null, maxDelta: 0, onlyDrift: false } : rgbaDiffOf(file, pngA, pngB)
        let numDiff = rgbaEqual ? 0 : pixelmatch(pngA.data, pngB.data, null, pngA.width, pngA.height, { ...pixelmatchOpt, threshold })
        let sideBySide = (sbsRoot !== null && !rgbaEqual) ? writeSideBySide(file, pngA, pngB) : null
        return { file, status: 'ok', bytesEqual: false, rgbaEqual, rgbaDiff: rd.rgbaDiff, rgbaDiffBox: rd.rgbaDiffBox, maxChannelDelta: rd.maxDelta, equivalent: rgbaEqual || rd.onlyDrift, numDiff, withinTolerance: numDiff <= maxDiffPixels, sideBySide, sizeA: null, sizeB: null }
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
