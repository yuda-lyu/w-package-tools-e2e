# 規則帳本:`compareImageDirs` 之通道差、只在 A 之檔與並排圖

編列依據:使用端「升版視覺比對」之回饋(2026-12-12;自寫之逐像素比對腳本與本函數之差異);dspec〈輸入參數之檢測機制〉K3(含「寫入目標選項給了而無效須拒絕」之例外).API 見 `README.md` §1.4、§2.14(以及 §2.13 之〈升版視覺比對〉範例)與 `src/compareImageDirs.mjs` JSDoc.R-CI-1～R-CI-9(2026-12-12)**皆為加法**:既有欄位、簽章與預設行為不變;未給 `sideBySideDir` 時不寫任何檔、不建任何資料夾.

R-CI-10～R-CI-17(2026-12-13)為輸入檢查(dspec〈輸入參數之檢測機制〉K2、K3、V4、V17、K9)、`sizeA`／`sizeB`、檔名逐字配對:其中**輸入檢查與檔名配對為行為變更**(改前／落差／改後／使用端須配合之處見 `README.md` §5 之 Breaking changes 與 `src/compareImageDirs.mjs` JSDoc),`sizeA`／`sizeB` 為加法;比對演算法、預設容差、並排圖與其他欄位之語意不變.

## 1. 規則

| # | 規則 | 唯一實作 | 測試 |
|---|---|---|---|
| R-CI-1 | `files[].maxChannelDelta`:RGBA 相異像素各通道(R、G、B、A)差絕對值之最大值(取各通道、各像素之最大);RGBA 逐像素相同者 `0`;`status` 為 `missingInB`、`sizeMismatch` 者 `null` | `rgbaDiffOf`、`files` 組裝 | `unit-compareImageDirsExt` `[CI01]` |
| R-CI-2 | `maxChannelDelta` 與等價層(`equivalent`)、容差層(`withinTolerance`)無關:登錄漂移點內之相異像素與 pixelmatch 容差內之相異像素亦計入(用於判斷整片均勻小差異:pixelmatch 計數為 0 而此值不為 0) | 同上 | `[CI02]` |
| R-CI-3 | `onlyInA`(回傳與 `summary.onlyInA`):只存在於 `dirA` 之檔名(已排序)與其筆數,與 `status:'missingInB'` 之各檔為同一集合;與既有 `onlyInB` 對稱;其餘 `summary` 鍵與值不變 | `onlyInA`、`summary` | `[CI03]`;既有 `unit-baselineTools` 之 `summary` 全等比對補 `onlyInA: 1`(同改版) |
| R-CI-4 | 未給 `sideBySideDir`(含 `undefined`、`null`):不寫任何檔、不建任何夾,各檔 `sideBySide` 為 `null` | `sbsRoot === null` 分支 | `[CI04]` |
| R-CI-5 | 並排圖只對「RGBA 不相同、尺寸相同(`status:'ok'`)」之檔寫一張同名 PNG,寬為來源之 3 倍、高同;位元組相同、RGBA 相同(編碼不同)、`missingInB`、`sizeMismatch` 者不寫;輸出夾無其他檔;尺寸不同者不產生(無從逐像素對應,由呼叫端另處理) | `writeSideBySide`、`files` 組裝 | `[CI05]` |
| R-CI-6 | 並排圖內容:左段＝A 逐像素、中段＝B 逐像素、右段＝差異遮罩(相異像素紅 `(255,0,0,255)`,相同像素以 A 之灰階淡化為 `(g,g,g,255)`,`g = round((R+G+B)/3 × 0.25 + 191)`);互換 A、B 則左中互換 | `writeSideBySide` | `[CI06]` |
| R-CI-7 | 判準為「非 RGBA 相同」而非「非等價」:登錄漂移點內(`equivalent:true`)之相異檔亦寫並排圖;並排圖之有無不影響其餘回傳欄位 | `files` 組裝 | `[CI07]` |
| R-CI-8 | 輸出夾:不存在則(含多層)遞迴建立,首次要寫時才建;相對路徑依工作目錄;同名檔覆寫、夾內其他檔不動;`sideBySide` 欄為寫出之絕對路徑。**無效值(K3 之例外:寫入目標路徑給了而無效須拒絕,不退回預設)**:非字串、空白字串、含 NUL、與 `dirA` 或 `dirB` 為同一目錄(絕對、相對、結尾斜線、含未正規化之 `.`／`..`、目錄連結別名、Windows 大小寫別名)、自身或最近之既有上層為檔案而非目錄,即拋 `compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string`、`…: must be a directory different from dirA and dirB` 或 `…: must be a path whose nearest existing parent is a directory`(固定詞彙、不回顯值;後兩則之措辭於 2026-12-14 使用端之回饋 改為 V19 之種類描述,原為 `must differ from dirA and dirB`、`path or its nearest existing parent is not a directory`),先於讀取來源檔與任何寫入(驗證只查路徑中繼資料;來源夾內不多出檔、來源圖不被覆寫);`undefined`、`null` 視為未給;`dirA` 之子夾為合法輸出夾。無應寫之檔(全相同、只缺檔、只尺寸不同)時不建輸出夾 | `sbsRoot` 驗證與 `canon` | `[CI08]`、`[CI09]`、`[CI10]`、`[CI10b]`(比對鍵相同而磁碟上可並存者亦拒)、`[CI11]`、`[CI12]`(驗證之上溯迴圈於全新子行程內不懸置;置於檔首,使迴圈變成無窮時先於會同步懸置之其餘案例以紅案現形)、`[CI14]`(原為「來源夾不存在時 `sideBySideDir` 與之大小寫同一性」;來源夾不存在已一律拋錯〔R-CI-11〕,該前提不再可達,改釘「來源夾之檢查先於同一性比對」之順序) |
| R-CI-9 | **既有欄位之逐欄釘住**(mutcheck 補案,行為不變):缺檔、尺寸不同、位元組相同、RGBA 相同而編碼不同、RGBA 相異各一檔,回傳物件之全部欄位逐欄全等(含 `rgbaDiff`、`rgbaDiffBox`、`numDiff`、`equivalent`、`withinTolerance`、`sideBySide`);`withinTolerance` 以 `numDiff <= maxDiffPixels` 判(預設 100,含等號) | `files` 組裝 | `[CI13]`(2026-12-13 起各筆另含 `sizeA`、`sizeB`,見 R-CI-16) |
| R-CI-10 | `dirA`、`dirB` 為必填路徑字串(K2):非字串、空字串、空白、含 NUL(含包裝物件、函數、陣列、`undefined`、`null`)拋固定訊息 `compareImageDirs: invalid dirA: must be a non-empty path string`(`dirB` 同),含參數名、不回顯值;先檢 `dirA` 再檢 `dirB`(兩者皆無效報 `dirA`),先於 `opt` 之檢查與任何寫入(V17:有效之 `sideBySideDir` 亦不建夾) | `readNames`(字串檢查) | `[CI15]` |
| R-CI-11 | `dirA`、`dirB` 須為既有之可讀資料夾:**不存在、不是資料夾、無法讀取一律拋錯**(不再視為空;改前兩側皆不存在得 0 筆、0 差異之假綠),固定訊息 `compareImageDirs: invalid dirA: must be an existing readable directory`(`dirB` 同)、不回顯路徑;兩者皆無效報 `dirA`;先於 `sideBySideDir` 之同一性比對與任何寫入;既有而為空之資料夾仍合法(0 筆)。以單次 `readdirSync` 兼驗證與列舉(同一出口:不存在、非資料夾〔含上層為檔案〕、權限不足) | `readNames`(`try/catch`) | `[CI16]`、`[CI14]`、`[CI03]`(空資料夾之 0 筆) |
| R-CI-12 | `opt` 本身(V4):`undefined`、`null` 視為未給;須為一般物件(原型為 `Object.prototype` 或 `null`),否則(原始值〔含 `0`、`false`、空字串〕、陣列、函數、`Map`、類別實例、帶繼承鍵者、已撤銷之 `Proxy`)拋 `compareImageDirs: invalid opt: must be a readable object`,先於寫入;只讀自有屬性。實作:`getOptReader` 之 `strict` 讀 `sideBySideDir`(寫入目標為 K3 之例外鍵,故 opt 無效時必拋),訊息加 `compareImageDirs: ` 前綴 | `getOptReader`、`ro.strict` | `[CI17]` |
| R-CI-13 | `threshold`(0 至 1 之數字)、`maxDiffPixels`(不小於 0 之有限數字;**2026-12-21 第三輪起 `Infinity` 為非預期值而取預設 100**〔dspec §11 第 20 項;原視數字型 `Infinity` 為「不限差異像素」,下游 0 站傳入〕)給了而無效取預設(`pixelmatchOpt.threshold`、100)、不拋錯(K3);有效值含邊界(0、1;`maxDiffPixels` 0、非整數)照用;預設 100 之界線:恰 100 個不同像素在容差內、101 個超出(取預設與明給 100 同結果).**2026-12-14(使用端之回饋)起兩鍵亦收十進位數字字串**(去頭尾空白,同 wsemi `isenum`,K4;檢測之值即使用之值,轉數字一次):`'0.2'`、`' 50 '`、`'1e1'` 之結果與同值之數字相同;`'0x10'`、`''`、純空白、`'abc'`、字串 `'Infinity'`、`'1e400'`、布林、陣列、包裝物件、超出範圍者仍無效取預設;原「字串型數字視為無效」之 2026-12-13 規則作廢(原有效輸入之結果不變,為放寬).實作:`ro.num('threshold', …, { min: 0, max: 1 }, …)`;`maxDiffPixels` 為 `ro.num('maxDiffPixels', 100, { min: 0 }, …)`(第三輪前另以 `ro.read('maxDiffPixels') === Infinity` 先判數字型 `Infinity`,已刪) | `ro.num('threshold')`、`ro.num('maxDiffPixels')` | `[CI18]`、`[CI23]` |
| R-CI-14 | `pattern`(`RegExp`)、`drift`(物件之陣列,各項 `files` 若有須為 `RegExp`:省略即 `undefined`、`null` 為適用全部檔,給了而非 `RegExp`〔含 `''`、`0`、`false`、`NaN`〕即整份無效;不以真值判斷,否則假值被當成未給而使差異誤判為等價;清單有空位者亦整份無效)給了而無效取預設(`/\.png$/i`、`[]`)、不拋錯;`pattern` 以去除 `g`、`y` 旗標之副本比對(有狀態之 `lastIndex` 使 A、B 兩側之列舉交替漏檔,而產生假之只在一側),使用端之正規式不被改動;`i` 旗標保留(預設 `/\.png$/i` 納入大寫副檔名,自給之 `/i`、`/gi` 去 `g` 後仍不分大小寫) | `ro('pattern')`、`ro('drift')` | `[CI19]` |
| R-CI-15 | `opt` 之鍵讀取拋錯(存取器)視為未給取預設,訊息不外洩;`sideBySideDir` 之存取器拋錯拋固定訊息(寫入目標,依 getOptReader 之 `strict` 規則:無從得知使用端是否要寫圖,視為未給即靜默不寫,故不採「視為未給」;JSDoc 與 README §2.14 已明載此例外);`opt.debug` 恰為 `true` 時,無效之鍵各以 `opt.funLog`(未給則 `console.warn`)輸出一則不含值之警告(`[w-package-tools-e2e compareImageDirs] invalid opt.<鍵>: must be <描述>, using default <預設>`),否則不輸出 | `getOptReader`(tag 與各鍵描述字串) | `[CI20]` |
| R-CI-16 | `files[].sizeA`、`sizeB`:`status` 為 `sizeMismatch` 者為 `{ width, height }`(各為 A、B 之圖;寬高不得對調、A 與 B 不得對調),其餘各筆(`ok`、位元組相同者未解碼、`missingInB`)為 `null`;回傳之鍵與 `summary` 之鍵不變 | `files` 組裝 | `[CI21]`、`[CI13]` |
| R-CI-17 | 檔名逐字配對(區分大小寫,與平臺之檔案系統無關):兩側皆以列舉所得之檔名配對,`dirB` 之有無改以列舉之集合判(不再 `existsSync`);大小寫相異者為 A 側 `missingInB`(亦在 `onlyInA`)加 B 側 `onlyInB`,皆不比對、不寫並排圖;同一檔不會既被比對又被列為只在一側。政策與理由見 README §2.14、§5 | `list`、`setB`、`files` 組裝 | `[CI22]` |

## 2. 與使用端自寫之比對腳本、截圖腳本之對照(回饋來源之兩支腳本,只讀,不改使用端;使用端之專案名稱與檔名見修正報告,不入本庫)

「自寫比對腳本」＝使用端之逐像素比對腳本;「自寫截圖腳本」＝其升版前後截圖腳本.

| 自寫腳本 | 本套件對應 | 差異與處置 |
|---|---|---|
| 自寫比對腳本之「任一通道不同即計」之 `diffPixels` | `files[].rgbaDiff` | 同義(RGBA 任一通道不同) |
| `maxChannelDelta`(`maxD`) | `files[].maxChannelDelta`(新增) | 同定義;RGBA 相同為 `0`(自寫腳本亦為 `maxD=0`);缺檔、尺寸不同為 `null` |
| `bbox [x0,y0,x1,y1]` | `files[].rgbaDiffBox { x0, y0, x1, y1 }` | 形狀不同(陣列對物件),內容同;RGBA 相同者本套件為 `null`(自寫腳本無 `bbox`) |
| `onlyA`、`onlyB` | `onlyInA`(新增)、`onlyInB` | 同義,且 `summary.onlyInA`、`summary.onlyInB` 為筆數;檔名排序同 |
| `sizeDiff:[aw,ah,bw,bh]` | `status:'sizeMismatch'` 加 `sizeA`、`sizeB`(2026-12-13 起,`{ width, height }`) | 2026-12-12 時本套件不報兩邊之寬高;2026-12-13 起 `sizeMismatch` 之各檔報 `sizeA`、`sizeB`(形狀不同:兩個物件對一個四元陣列,內容同);兩邊皆不產並排圖 |
| 並排圖 `A | B | 差異遮罩`,檔名 `sbs-<檔名>`,寫入 `<outDir>` | `opt.sideBySideDir`,檔名同來源(不加前綴),`sideBySide` 欄報絕對路徑 | 版面與遮罩配色相同(紅 `255,0,0`、灰 `round(平均×0.25+191)`);**自寫腳本差異者必產、全同者僅於第 5 參數(檔名正則)符合時產**——本套件無「全同者仍產圖」選項(RGBA 相同者不寫);寫入目標驗證為本套件新增(自寫腳本無) |
| `summary.json`(`nA`、`nB`、`nCompared`、`nIdentical`、`nDiffer`、`totalDiffPixels`、`differ`) | 回傳物件 `{ files, onlyInA, onlyInB, summary }` | 本套件不寫 `summary.json`;`summary` 之鍵不同(`total`、`bytesEqual`、`rgbaEqual`、`equivalent`、`withinTolerance`、`exceeded`、`missingInB`、`sizeMismatch`、`onlyInB`、`onlyInA`);自寫腳本之 `nDiffer`≈`total − rgbaEqual`(含尺寸不同者另計 `sizeMismatch`)、`totalDiffPixels`＝各檔 `rgbaDiff` 加總(須呼叫端自加) |
| 檔名樣式 `endsWith('.png')` | `opt.pattern`(預設 `/\.png$/i`) | 本套件不分大小寫;可改樣式 |
| 無(僅 `rgbaDiff` 層) | `numDiff`、`withinTolerance`(pixelmatch 容差層)、`equivalent`(含 `opt.drift` 登錄漂移點) | 升版比對請以 `rgbaEqual`／`maxChannelDelta` 為準:均勻 1 級差異之 `withinTolerance` 為 `true`(README §2.13 範例實跑) |
| 方向:`dirA`＝升版前(`before`)、`dirB`＝升版後(`after`) | 並排圖左為 A、中為 B | 呼叫端須自行約定方向;`onlyInA`＝升版後不見之畫面,`onlyInB`＝升版後新增之畫面 |
| 自寫截圖腳本:自寫之 `settle`(連續三張、間隔 400ms 位元相同視為穩定)、`page.route` 之 CDN 對照與空 CSS／JS、`launchBrowser({ args: [SwiftShader 四旗標] })`、以模型檔請求完成數為載入同步點 | `captureStable`(連拍至穩定,`strict`)、`createCdnLocal`(`sources`、`stubs`、清單外一律拋錯)、`launchBrowser`(README §2.15:WebGL 不必另加旗標);「以請求完成數為載入同步點」無本套件對應(使用端自行 `waitForResponse`／`pollUntil`) | 本輪**不改**使用端之腳本(只對照);搬移與否由使用端裁量 |

## 3. 已知限制

- 並排圖於記憶體中組裝(寬 3 倍),極大截圖(數千萬像素)之記憶體隨之增加;與既有之 PNG 解碼相同量級。
- 並排圖之差異遮罩只標「RGBA 相異」,不標 pixelmatch 容差內外之分(`numDiff`、`withinTolerance` 另欄)。
- 目錄連結別名之偵測用 `fs.realpathSync.native`(存在之路徑);不存在之輸出夾以解析後之路徑比對,別名無從偵測(不存在即無別名可言)。
- 8.3 短檔名之別名未另測(`realpathSync.native` 回長名,讀碼推論,本庫無測試;README §2.14 之措辭同此)。
- 列舉(`list`)沿用既有行為,只以 `opt.pattern` 篩名稱、不篩檔案類型:`sideBySideDir` 若設為 `dirA`／`dirB` 之直接子項且名稱符合 `pattern`(如 `dirA/out.png`),下次執行該目錄會被當成輸入檔(`dirB` 無同名則歸 `missingInB`/`onlyInA`,有同名檔則讀目錄而 `EISDIR`)。不改列舉(未給新選項之行為須不變),不另加此類拒絕(超出 K3 之寫入目標規則);已寫入 README §2.14 供使用者避開。2026-12-12 外審(R5)提出。
- 無效判定之「最近之既有上層為檔案」只查自身與最近之既有上層;更上層為檔案時,其下之路徑必不存在、最近之既有上層即為該檔案本身,故已涵蓋。權限不足(唯讀目錄)等寫入期失敗不在驗證範圍,仍以系統錯誤訊息拋出。
- (2026-12-13)`dirA`、`dirB` 之「無法讀取」(權限不足 `EACCES` 等)與「不存在、不是資料夾」走同一個 `catch`、同一訊息;`EACCES` 於 Windows 難以造出,**未另測**,覆蓋依據為「不存在」與「檔案當資料夾」兩案經同一 `catch`。
- (2026-12-13)`canon` 函數之「不存在者以解析後之路徑比對」分支,於 `dirA`、`dirB` 一律為既有資料夾後,只對尚未建立之 `sideBySideDir` 可達(與既有來源夾比對,不存在者不可能同一夾);`canon` 與該分支之各行**本輪未動**(僅移除外層因來源夾必為有效字串而成孤兒之 `typeof` 守衛),不以變異驗證。
- (2026-12-13)列舉出之名稱若為壞掉之符號連結(列得到、讀不到),讀取時拋系統之 `ENOENT`(改前以 `existsSync` 判為缺檔而列 `missingInB`);罕見,未另處理。列舉不篩檔案類型之既有限制不變(名稱符合 `pattern` 之資料夾仍於讀取時 `EISDIR`)。
- (2026-12-13)`opt.drift` 之各項於檢測時驗為物件且 `files` 為 `RegExp`、`undefined` 或 `null`,但不複製(比對為同步執行,檢測與使用之間無讓出之機會);以存取器或 `Proxy` 為各項、使每次讀取回不同值者不在保證內。`drift[].files` 帶 `g`、`y` 旗標時仍有 `lastIndex` 之狀態(既有行為,本輪只處理 `opt.pattern`)。
- (2026-12-13)大小寫配對案 `[CI22]` 之「修前紅」只於 Windows(不分大小寫之檔案系統)成立;於區分大小寫之系統,改前之結果本就與改後相同(`missingInB` 加 `onlyInB`),該案為綠。

## 4. 改動範圍 → 測試檔

改 `src/compareImageDirs.mjs`:跑 `unit-compareImageDirsExt`(`[CI01]`～`[CI22]`)、`unit-baselineTools`(`summary` 全等比對)、`unit-compareMetric`、`unit-WPackageToolsE2e`(入口之鍵);同時核對 README §2.14、§5 之 Breaking changes 與 JSDoc 之敘述一致(三處皆寫輸入檢查、`sizeA`／`sizeB`、檔名配對之改前／改後);改 README §2.13 之〈升版視覺比對〉範例:範例原文須以「匯入路徑換為相對路徑」之方式實跑一次(2026-12-12 已跑,原文與實跑檔逐字核對相同;該驗證腳本屬一次性,不入庫)。
