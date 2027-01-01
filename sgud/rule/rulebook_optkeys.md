# 規則帳本:各入口選項(`opt`)逐鍵處置表(第三輪;2026-12-21,使用端之回饋 第三輪甲段)

本檔為 `sgud/rule/rulebook_input.md` §6(R-OR-10～R-OR-16)之附表:第三輪轉為 wsemi `getOptReader` 之入口,逐鍵列出種類、預設與處置.第二輪已轉之入口(`captureStableWithBox`、`composeBox`、`canvasInkRects`、`inkRect`、`writeBaselineIfChanged`、`createCdnLocal`、`genCdnManifest`、`createDirLock`、`planE2eShards`、`runShardedE2e`、`waitScrollIdle`、`waitStyleSheets`、`waitColResizeOverlay`、`waitDrawerReady`、`pollUntil`、`pidExists`、`resolveE2ePort` 等)見 `rulebook_input.md` §5.

**名詞**:「一般」＝非一般物件之 `opt`(陣列、函數、字串、類別實例、`Map`、已撤銷之 `Proxy`、僅繼承之鍵、讀取拋錯之存取器)視為未給,給了而無效之值取預設,不拋錯,`opt.debug === true` 才警告;「嚴格」＝K3 之例外鍵(寫入、刪除、下殺之對象與保護清單,及決定檢查是否執行者,見 `rulebook_input.md` R-OR-16),非一般物件之 `opt` 與給了而無效之值皆拒絕(`invalid opt: must be a readable object` 或 `invalid opt.<鍵>: must be …`,加各函數既有之前綴),先於任何寫入、刪除、下殺.`undefined`、`null` 一律為「未給」.

**計時毫秒**:`{ use: 'timer' }`,0 至 2147483647 之數字或十進位數字字串,超過上限視為未給取預設(不夾);**計數整數**:`{ use: 'safe', min: 0 }`.

| 函數 | 鍵 | 種類 | 預設 | 一般/嚴格 | 理由 |
|---|---|---|---|---|---|
| acceptPendingShots | root | 路徑(寫入目標: 標準圖落點) | 未給取 cwd 慣例; 給了須非空字串 | 嚴格(`strictPath`) | 採用即覆寫標準圖,屬寫入目標 |
| acceptPendingShots | pendingDir | 路徑(唯讀來源) | `./testPending` | 一般 | 只讀,讀錯不致寫入 |
| acceptPendingShots | pathOf、labels、since | 函數、陣列、值(原樣讀) | 無 | 一般(原樣交原檢查,原訊息不變) | 原本即「給了而無效即拋」之站點維持其訊息 |
| acceptPendingShots | log | 函數(原樣讀;未給取 `console.log`,明給非函數為不輸出) | `console.log` | 一般 | 輸出 |
| acceptPendingShots | legacy | 布林 | false | 一般 | 旗標 |
| acceptPendingShots | dryRun | 真值 | false | 一般(真值語意不變) | 維持既有判定 |
| assertBaselineMatch | pendingDir | 路徑(寫入目標: 失敗證據落點) | `./testPending` | 嚴格(`strictPath`) | 比對失敗時寫三聯組;給了而無效於比對前即拒 |
| assertBaselineMatch | maxDiffPixels、headroomRatio | 數字 ≥ 0 | 100、0.5 | 一般(`rd.num`,`Infinity` 為無效) | 容差,無效取預設 |
| assertBaselineMatch | threshold | 數字 0–1 | pixelmatch 預設 | 一般 | 同上 |
| assertBaselineMatch | warn | 函數 | console.warn | 一般 | 輸出 |
| assertBaselineMatch | regen、collect | 原樣讀 | 無 | 一般(原檢查維持) | 原訊息不變 |
| assertTextSpec | label | 字串 | '' | 一般 | 僅訊息用 |
| captureStable | maxRetries | 整數 ≥ 0 | 8 | 一般 | 次數 |
| captureStable | intervalMs、initialWaitMs、styleTimeoutMs | 計時毫秒 | 200、1500、30000 | 一般(`{use:'timer'}`) | 超過上限視為未給(不夾) |
| captureStable | strict | 布林(原樣讀) | 由 strictDefault 決定 | 一般 | 無 |
| captureStable | strictDefault、waitStylesFn、maskFn | 函數 | 內建 | 一般 | 縫 |
| captureStable | settle、beforeShots | 陣列 | [] | 一般 | |
| captureStable | freezeSvg、waitStyles、waitFonts、maskImgSmil | 布林 | true | 一般 | |
| captureStable | imgSmilFill、smilRectBasis | 列舉 | 'static'、'auto' | 一般 | |
| captureStable | shotOpts | 物件 | {} | 一般 | 交 `page.screenshot`,本體不經頁面;`captureStableWithBox` 另以其 `fullPage`、`clip` 換算座標(原樣讀,無效視為未給;`rulebook_settle.md` R-SF-1) |
| collectDomText | sep | 字串 | ' \| ' | 一般 | |
| collectDomText | maxLen | 數字 ≥ 0(含 `Infinity` 表不截斷) | 2000 | 一般(自訂檢查,非 `isenum`) | `Infinity` 於此為「不截斷」之有意義值,與 `maxDiffPixels` 不同;第三輪只改 `compareImageDirs` 系之 `maxDiffPixels`,此處保留 |
| compareImageDirs | maxDiffPixels | 數字 ≥ 0 | 100 | 一般(`ro.num`;`Infinity` 為無效,取預設;規格 §11 第 20 項) | 第三輪:原視 `Infinity` 為有效(不限差異像素) |
| compareImageDirs | sideBySideDir | 路徑(寫入目標) | null | 嚴格(`strictPath`;訊息沿用 `must be a non-empty path string`;另以 `winName` 檢核,`rulebook_input.md` R-IC-16) | 第二輪既有 |
| compareImageDirs | threshold | 數字 0–1(或十進位數字字串) | pixelmatch 預設 | 一般(`ro.num`) | 容差(`rulebook_compare.md` R-CI-13) |
| compareImageDirs | pattern、drift | `RegExp`、物件陣列(有空位即無效) | `/\.png$/i`、`[]` | 一般(給了而無效取預設,`rulebook_compare.md` R-CI-14) | 篩選與等價判定,不寫刪殺 |
| createBaselineCollector | pendingDir | 路徑(寫入目標: 證據落點) | `./testPending` | 嚴格(`strictPath` 加 `winName`,R-IC-16;`assertBaselineMatch`、`runBaselineCase` 之 `pendingDir` 與 `reviewPendingShots` 之 `cropDir` 同) | 收集模式寫證據 |
| createBaselineCollector | caseKey、env、enabled、manifest、log | 字串、物件、布林、函數 | '', process.env, 未給, true | 一般 | |
| createBaselineGate | langs、cases、argv、env、idPattern、outDirEnv、threshold、maxDiffPixels、log、pathOf | 陣列、物件、RegExp、字串、數字、函數 | 見 JSDoc | 一般(`maxDiffPixels` 之 `Infinity` 為無效) | 篩選與參數;無寫刪殺 |
| createDistGuard | projRoot、distDir、snapDir | 路徑(遞迴刪除與覆寫目標) | cwd、'dist'、'test/_tmp/dist-guard' | 嚴格(`strict` 加非空字串;`null` 亦拒;含 NUL 者維持原固定訊息) | `dist/` 之暫時覆蓋與還原,刪除對象 |
| createDistGuard | log、onStep | 函數 | console.log、null | 一般 | |
| createDistGuard.useBuild | mode | 列舉 'replace'\|'overlay' | 'replace' | 嚴格(`strictEnum`;`null` 亦拒) | 決定刪除範圍(replace 先清空 dist) |
| createKnownDefect | ref | 字串 | '' | 一般 | 僅文字 |
| createKnownDefect | shots | 原樣讀 | 無 | 一般(原檢查維持) | |
| createTempSettings | tmpDir | 路徑(寫入目標) | 必給 | 嚴格(`strictPath`) | 寫設定檔 |
| createTempSettings | forbiddenKeys | 陣列(保護清單: 不得出現之鍵) | [] | 嚴格(`strict`;於建立時複製) | 給了而非陣列不得靜默改為空清單 |
| createTempSettings | prefix | 單一檔名片段 | 'settings-e2e' | 嚴格(`strictPath` 之 `segment`;2026-12-28 前為一般) | 決定寫入與刪除之檔案 |
| createTempSettings | basePath | 字串 | 必給 | 一般 | 唯讀;內容須為物件(`rulebook_input.md` R-TS-3);讀不到或內容不合之訊息見 R-TS-5 |
| findOrphanBaselines | cases、langs、pathOf | 原樣讀 | 無 | 一般 | 唯讀盤點 |
| findOrphanBaselines | idPattern | RegExp | `/^(E2E-\d+)(?=-\|$)/` | 一般 | |
| getE2eMode | argv、env、guard | 陣列、物件、布林 | process.argv、process.env、true | 一般 | |
| gridContentBox | noRowsSel、noRowsPad | 字串、數字 | 內建、INK_PAD | 一般 | |
| itemsUnionBox | within、fit、graphics | 字串、布林 | ''、false、true | 一般 | |
| itemsUnionBox | scroll、graphicAreas | 原樣讀 | 無 | 一般(給了而無效拋原訊息) | |
| itemsUnionBox | inkPad | 原樣讀 | INK_PAD | 一般(顯式 `null` 仍拒,原訊息) | 改前 `null` 即拋 |
| killOwnTree | exec、platform、killGroup | 函數、字串、函數 | 內建 | 一般 | 只選下殺機制(測試縫);下殺對象由第一參數決定,非選項 |
| killPortListeners | port(參數) | 整數 1–65535(或十進位數字字串) | 必給 | 嚴格(拋 `killPortListeners: invalid port: must be an integer from 1 to 65535`,先於查詢與下殺) | 下殺目標 |
| killPortListeners | exclude | 陣列(PID 保護清單) | [process.pid] | 嚴格(`strict`;訊息不變) | 保護清單 |
| killPortListeners | timeout、exec、platform | 數字、函數、字串 | 10000、內建、process.platform | 一般 | 查監聽者、取行程表(判定用一次、每個目標下殺前各一次)與下殺共用 |
| launchBrowser | args、autoInstall、installDeps、lang | 陣列、布林、原樣 | []、true、true | 一般(其餘鍵原樣交 w-playwright,讀取即拋錯者照帶,`rulebook_launch.md` R-LB-4) | 啟動參數;不讀未知鍵 |
| listenerPids | port(參數) | 整數 | 必給 | **不拋**:無效 port 由 wsemi 同步查詢拋錯、本函數接住回 `null`(契約: 查詢失敗回 `null`) | 使用端之測試釘 `null`,故不與 `killPortListeners` 同改 |
| listenerPids | exec、platform、timeout、useBoth、onTrace | 函數、字串、數字、布林、函數 | 內建 | 一般 | 唯讀查詢 |
| openCasePage | contextOptions、onDialog | 物件、函數 | {}、預設處理 | 一般 | |
| probeHttp | timeoutMs、accept、identify、fetchFn | 計時、函數 | 1500、內建 | 一般 | `accept`、`identify` 之回傳值只認布林(可為 Promise),其他值拋錯(`rulebook_input.md` R-OR-18) |
| probeStuckTooltip | rootSel、createError | 字串、函數 | ''、內建 | 一般 | |
| reapShardProcesses | known、only | 陣列(識別名單: 下殺決定) | []、未給 | 嚴格(`strict`;先於任何查詢與下殺) | 決定殺誰 |
| reapShardProcesses | selfPid、parentPid | 整數 uint32(保護: 絕不殺自身與父行程) | process.pid、process.ppid | 嚴格(`strictInt`) | 保護清單 |
| listProcessTable | exec、platform、timeout | 函數、字串、計時整數(1 至 2147483647) | 內建、process.platform、60000 | 一般 | 唯讀查詢 |
| reapShardProcesses | since、extra、phase、exec、platform、log | 數字、陣列、字串、函數、字串、函數 | 見程式 | 一般 | |
| findProcessDescendants | protect | 陣列(保護清單) | [] | 嚴格(`strict`) | 保護清單 |
| registerCleanupHooks | afterTimeoutMs、teardown、signals、proc、globals | 計時、函數、物件 | 20000、null、{SIGINT:130,SIGTERM:143}、process、globalThis | 一般 | 註冊行為;不殺 |
| removeE2eInstance | instRoot、workDir | 路徑(遞迴刪除目標) | 必給 | 嚴格(`strictPath`) | 刪除目標 |
| removeE2eInstance | pendingMoves、targets | 陣列(搬移與刪除清單) | [] | 嚴格(`strict`;`targets` 之空洞亦拒,`err.step` 為 `targets`) | 決定動哪些檔 |
| removeE2eInstance | targets[].expect | 快照(一般物件,`exists` 為布林值、`entries` 為一般物件) | 未給(`undefined`、`null`)於列連結後當場取 | 逐項判定:給了而形狀不合即拒(`err.step` 為 `targets`,先於搬移;`optional` 不放行) | 回驗連結目標之基準:形狀不對即不比對或中途拋錯 |
| removeE2eInstance | targets[].optional | 布林(只認恰為 `true`) | 未給 | 逐項判定:路徑不存在而未給 `expect`,或 `expect.exists` 為 `false`(不論現在是否存在)者,無此欄即拒(`err.step` 為 `targets`) | 以「不存在」為基準之回驗必過,等同沒有保護 |
| removeE2eInstance | rmDir、log | 函數 | 內建 | 一般(`rmDir` 原樣讀,注入縫) | |
| snapshotLinkTarget | depth、meta | 整數或 `Infinity`、布林 | `Infinity`、true | 一般 | 唯讀快照;`depth` 之 `Infinity` 為「不限深」,保留 |
| listDirLinks | skip | 函數 | null | 一般 | 唯讀 |
| reserveE2ePorts | env | 物件(寫入目標: 寫 `E2E_PORT_OFFSET`) | process.env | 嚴格(`strict`;訊息無函數前綴) | 改環境變數 |
| reserveE2ePorts | root、regDir | 路徑(預約檔落點) | 專案根慣例、其預設 | 嚴格(皆 `strictPath`;`root` 另拒全為空白者,2027-01-01 起,`createE2ePortClaimer` 同);**同行程第二次呼叫(已有預約)於 `extendActive` 回傳前亦驗** | 寫預約檔(第三輪 3(d)) |
| reserveE2ePorts | noteRetryMs | 數字(計時 0–2147483647) | 1000 | 一般(`rd.num {use:'timer'}`;超過上限視為未給取預設,不夾) | 第三輪 3(a);原夾限於上限 |
| reserveE2ePorts | noteTimeoutMs | 整數(計時 1–2147483647) | PORT_QUERY_TIMEOUT_MS | 一般(`rd.int`;超過上限取預設) | 第三輪 3(a) |
| reserveE2ePorts | noteTries、portStep、maxTries、waitTimeoutMs、waitPollMs、baseOnly、applyEnv、token、log、probe、exec、exists、sleepFn、avoid、ownTokens、tableAsync、onTrace | 整數、布林、函數、陣列等 | 見程式 | 一般 | 第二輪既有,第三輪未改其處置 |
| resetAgGridScroll | settleMs | 計時 | 300 | 一般 | |
| reviewPendingShots | cropDir | 路徑(寫入目標: 裁圖) | null(不裁) | 嚴格(`strictPath`) | 寫裁切圖 |
| reviewPendingShots | pendingDir | 路徑(唯讀來源) | `./testPending` | 一般 | |
| reviewPendingShots | labels、maxDiffPixels、threshold、margin、since | 陣列、數字 | null、100、0.1、40 | 一般(`Infinity` 為無效取預設 100) | |
| rowBoxSel | scope、order | 字串、原樣 | ''、無 | 一般 | |
| runBaselineCase | pendingDir | 路徑(寫入目標: 失敗證據) | `./testPending` | 嚴格(`strictPath`) | 比對失敗寫證據 |
| runBaselineCase | 其餘(mode、lang、name、launch、run、pathOf、openPage、prepare、beforeRun、semantic、verify、afterCase、labelOf、gate、stages、defectStages、compareOnly、allowEmpty、compareAll、onKnownDefect、writeFile、log、transient、compareBuf、maxDiffPixels、threshold、env、match、collect、keepMaxDiff、keepSame) | 函數、字串、布林、原樣 | 見 JSDoc | 一般(必給者缺漏拋原訊息;`compareOnly`、`dryRun` 維持真值判定) | 寫檔經注入之 `writeFile`,路徑由 `pathOf` 決定,非 `opt` 路徑鍵 |
| runIsolatedE2e | projRoot、testDir | 字串(必給) | 無 | 一般(缺漏拋原訊息) | 讀取目錄,不寫刪 |
| runIsolatedE2e | targets | 陣列(元素為非空字串或 `{ file, grep }`) | 未給依 `pattern` 列舉 | 嚴格(`strict`;元素逐一檢測,稀疏陣列之空洞亦拒) | 決定跑哪些檔:改用預設即改跑全部 |
| runIsolatedE2e | allowEmpty | 布林 | false | 嚴格(`strict`) | 決定「一檔都沒跑」是否算通過 |
| runIsolatedE2e | fileTimeoutMs | 計時整數(1 至 2147483647) | 14400000 | 一般 | 每檔時限;逾時終止該檔之行程樹(自建之子行程) |
| checkPortFree、waitPortsFree | port、ports、timeoutMs(參數) | 整數 1–65535(或十進位數字字串)、不小於 0 之有限數字 | 必給 | 嚴格(先於任何綁定) | `rulebook_input.md` R-PF-1 |
| runIsolatedE2e | pattern、beforeEachFile、afterAll、mochaArgs、mochaBin、spawnFn、platform、log | RegExp、函數、陣列、字串 | 見程式 | 一般(`mochaBin` 給了而非字串拋原訊息) | 起 mocha 子行程;除逾時者外不殺程序 |
| snapshotBaselines | pattern、recursive | RegExp、布林 | `/\.png$/i`、true | 一般 | 唯讀 |
| stepShots | capture、before、act、after、ready、beforeOpt、afterOpt | 函數、物件(原樣讀) | null 等 | 一般(`before: null` 為有意義值,原樣讀) | |
| waitAlertGone | sel、timeout | 字串、計時 | 預設選擇器、30000 | 一般 | |
| withAlertHeld | text、count、selector、timeout | 字串(必給)、正整數、字串、計時 | 無、1、`div[id^="alt-"]`、10000 | 嚴格(皆 `strict`,先於對頁面之任何操作) | 決定「畫面上有所需之提示」之檢查:改用預設會使條件變寬而截到不對之畫面 |
| waitGridIdle | stableMs、intervalMs、timeout、scope、requireSelector、rowIndex、minCells、requireScrollLeftZero | 計時、字串、整數、布林 | 見程式 | 一般 | |
| waitUntilExist | timeout、arg、polling | 計時、原樣、原樣 | 10000、null、100 | 一般(`polling` 原樣交 wsemi `delay`,無效取 10 ms,同改前) | |
| warnDistStale | projRoot、srcDirs、distDir、ignore、log | 原樣讀 | 原預設 | 一般(給了而無效沿用原有取預設或拋原訊息) | 唯讀掃描 |
| createServiceManager | services、host、env、probe、pollMs、portReleasePollMs、ownerRetryMs、portReleaseTimeoutMs、killForeignOnRestart、sleep、onCleanup、log、exec、verifyOwner、onTrace | 陣列、字串、物件、函數、計時、布林 | 見程式 | 嚴格者(services、failureMode、killTree、killListeners、reservation)為第二輪既有;其餘一般 | 第二輪既有,第三輪僅檢視;`probe` 之**回傳值**另有檢測:布林以外即拋錯(帳本 `rulebook_input.md` R-OR-18) |
| createServiceManager.startServersOnce | only(、args、env、hookArg) | 陣列、物件 | 全部服務 | 一般 | 起服務,不殺 |
