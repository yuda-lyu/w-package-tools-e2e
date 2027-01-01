# 狀態

本檔只記現況(各功能做到哪裡、對應帳本與測試、已知缺口與待辦、最近一次驗證);過程寫入 `sgud/exp/experience.md`.

## 版本與最近驗證

### 2027-01-01(抽屜過場之等待、讀取即拋錯之鍵與訊息不帶原文;晚於 1.0.108)

- `waitDrawerReady`:`state` 穩定後再等抽屜根節點及其子孫執行中之 CSS 過場結束,兩段共用同一時限,沒有過場者不多等;帳本 `rulebook_settle.md` R6.
- `launchBrowser`、`captureStableWithBox`:讀取即拋錯之鍵照帶(不當成未給),呼叫端之原文不進錯誤;帳本 R-LB-4、R-OR-19.陣列類之鍵與 `root` 之檢測集中於 wsemi 之讀取器(空位、空白、NUL 即拒或取預設);帳本 R-OR-20、R-09.
- `createTempSettings`:讀基底設定檔失敗之訊息不含路徑與內容,只帶 `code` 或行列;帳本 R-TS-5.
- 過期之 `.takeover` 守衛與無法判讀之鎖檔:刪除前核對仍為同一檔(`lockFileKit.mjs` 之 `removeExpiredLockFile`);Windows 下殺以完整路徑起 PowerShell;帳本 S-K1、S-K3、S-V7.
- `createCdnLocal` 之下載紀錄逐列獨立成行、暫存檔名由 wsemi 產生;帳本 R-CL-2、R-CL-7.
- 已知不改:`warnDistStale` 預設不排除 `index.html`(只有修改時間可判,無從分辨執行時改寫與重新建置),以 `ignore` 排除;`listDirLinks` 之連結判定不改用 wsemi 之同類函數(上層資料夾不可列舉時結果不同).
- 驗證(2027-01-01):最後一次改動後全套 `npm test` 0 failing、eslint 0;改動行之變異檢查,存活者皆已補案或證明等價;截圖、紅框與比對輸出對拍 0 處不同.
- `package.json` 之 `dotenv` 本套件未使用,現由使用端之測試經本套件取得(`import 'dotenv/config'`);使用端改用 Node 內建之 `process.loadEnvFile` 後移除.

### fw2095(2027-01-01,對外之網址與相對路徑之定案;晚於 1.0.107)

- `createCdnLocal`、`genCdnManifest`、`loadCdnManifest` 交給使用端之網址只留來源與路徑,底層錯誤內單獨出現之查詢值與密碼(只有帳號者為其帳號)遮蔽;`captureStable` 樣式表未就緒之訊息同一規則;帳本 R-CL-URL、R-D3.
- 相對路徑於呼叫當時(回傳物件者為建立當時)依工作目錄定案,其後改變工作目錄不影響讀寫;交給使用端函數之路徑因此為絕對路徑(`runBaselineCase` 之 `compareBuf` 與自訂 `match` 仍為 `pathOf` 之原字串);帳本 R-PATH-AT-CALL.
- 驗證:全套 2,703 passing、0 failing(2027-01-01 10:05,發布前).此前分批:非瀏覽器之測試檔整批 2,364 passing(07:00);其後只增修五個測試檔(`src` 未改),該五檔與另五個相關檔重跑 253 passing(09:15).瀏覽器之測試檔整批 336 passing(06:32,晚於最後一次 `src` 改動,其檔案其後未改);mutcheck 改動行 255 個變異,存活 23 個中 20 個補案後全殺、3 個等價.

### fh1951(2026-12-30,外審發現之修正;晚於 1.0.106)

- `createCdnLocal`:掛接 browser 之起始即登記其當下全部 context,其間之個別呼叫併入;帳本 R-CL-18.
- `createServiceManager`:就緒失敗而下殺拋錯者保留紀錄、其後再試;`restart` 與首次啟動共用「剛收回者先等埠放開」;帳本 R-SM-3、R-SM-4.
- `captureStableWithBox`:目標(未外擴)與有效範圍沒有交集者視為紅框未畫出;帳本 R-SF-1.
- `timeout` 為 0 者不靠時刻比較(R-WT-1);`compareImageDirs` 之 `drift` 不複製使用端物件(R-RX-1);收尾途中 `log` 拋錯不蓋原錯誤、不中斷收尾(R-RI-6、S-X4).
- 驗證:全套 2,672 passing、0 failing(2026-12-31 01:31);改前版 16 案轉紅,14 項改回舊寫法各自轉紅;改動行之機械變異 293 項,存活與逾時者已補案,或證為等價(10 項).
- 已知:`runShardedE2e` 定時之進度輸出拋錯者成未攔截之例外(S-X4),未改.

### 外審發現之修正(2026-12-29;晚於 1.0.105)

- `createCdnLocal`:同一 browser 掛接中途失敗而重試者,`close()` 所看之違規桶集合沿用同一個,故重試前已關閉之 context,其違規仍會回報;帳本 R-CL-18.
- `captureStableWithBox`:`scrollTimeoutMs: 0`(只檢查一次)而目標存在但不可見者,不再為量高度而等候;帳本 R-WT-1.
- 驗證:全套 2,646 passing、0 failing(2026-12-29 14:27);兩項各自改回皆轉紅.

### pe1841(2026-12-29,外審發現之修正;晚於 1.0.104)

- `createServiceManager`:自建行程收回(`cleanup()`、就緒前失敗、`restart` 殺舊)即清回「起過」之記號;其後首次啟動先等埠放開,仍有回應者視為他人而拋錯;帳本 R-SM-4.
- `createCdnLocal`:每個 browser／context 各一個違規桶,跨次掛接沿用;衍生之 `staleMs`、`waitMs` 以計時器上限為上限;帳本 R-CL-5、R-CL-18.
- `maxDiffPixels`、`threshold` 全套件同一讀法(內部模組 `src/compareTolKit.mjs`);帳本 R-OR-14.留給使用者自行清理之輸出資料夾共 8 處檢核 Windows 名稱;帳本 R-IC-16.
- `createTempSettings` 之序號由同行程全部產生器共用、獨占建立(R-TS-4);`resolveE2ePort` 只在取值成功時登記(R-11);`pollUntil` 之 `timeout` 為 0 時期限即 `attemptTimeout`(R-PU-1);影像四函數以 `hasArea` 判定交集(R-IMG-1);句柄用畢即釋放(R-EH-1);`acceptPendingShots` 之上下層判定改為查表.
- 驗證:全套 2,645 passing、0 failing;有效輸入新舊對拍 773 案無差異;改動行之機械變異 364 項,存活 55 項已補案 37、證為等價 18.
- 已知:行程樹走訪之耗時依行程數平方成長,8,000 列約 88 毫秒,不改(`rulebook_shard.md` §4);自建行程自行結束而未經收回者,其後之啟動仍沿用有回應者(R-SM-4).

### pe1770(2026-12-28,外審發現之修正;晚於 1.0.103)

- 矩形超出圖片者取交集(四函數共用 `src/rectKit.mjs` 之 `clipRect`);`captureStableWithBox` 之框與遮罩依整頁、視窗、`clip` 換算;帳本 R-IMG-1、R-SF-1.
- `createServiceManager` 收尾後不再起行程、同名服務之 `restart` 依序、就緒失敗者收回自己所起之行程;帳本 R-SM-1～R-SM-3.
- 收 `timeout` 之等待函數,0 一律為只檢查一次(頁內條件共用內部模組 `src/waitInPage.mjs`,不把 0 傳給 Playwright);帳本 R-WT-1.
- `createCdnLocal` 並行掛接共用一次、`lookup` 回凍結副本;收正則之選項以去除 `g`、`y` 之複本比對;`runIsolatedE2e` 任何離開路徑都執行一次 `afterAll`;帳本 R-CL-18、R-CL-19、R-RX-1、R-RI-6.
- 輸入檢核收嚴:`createTempSettings`、`waitPortsFree`、`checkPortFree`、`pageHasText`、`assertTextSpec`、`runShardedE2e` 之 `outDir`;帳本 `rulebook_input.md` §5、S-O6;逐項之改前改後見 README §5 之 2026-12-28 條.
- 驗證:全套 2,562 passing、0 failing;有效輸入新舊對拍 19 案無差異;改動行之機械變異 789 項,存活者皆已補案或證為等價.
- 已知:`runShardedE2e` 之 `workDir` 不檢檔名片段(帳本 S-D1 允許以點組成之名稱).

### 2026-12-24 第二輪(0 檔不得通過、單檔時限、互斥與下殺核對;晚於 1.0.100)

- `runIsolatedE2e`:0 檔即拒(`allowEmpty: true` 者允許)、每檔一律附 `--fail-zero`(0 個案例之檔記為失敗;不涵蓋之情形見 R-RI-5)、`targets` 嚴格檢測(元素須為檔案)、依 `pattern` 只列舉檔案、`pattern` 之 `g`／`y` 旗標不致略過檔案、每檔 `fileTimeoutMs`(預設 4 小時,逾時連同子孫終止、記為失敗並續跑);改用非同步起行程,測試注入鍵 `spawnSyncFn` 改為 `spawnFn`;帳本 `rulebook_ready.md` R-RI-1～5.
- `createDistGuard`:`start` 一開始以 `createDirLock` 取互斥鎖(`<snapDir>.lock`),`restore` 後釋放;帳本 R-DG-5、R-DG-8.`createDirLock` 增 `isHeld()`;`isAlive` 只有恰回傳 `false` 才視為持有者已死;帳本 R-CL-4、R-OR-18.
- `removeE2eInstance`:`targets` 之 `expect` 不是快照(一般物件、`exists` 為布林值、`entries` 為一般物件)者拒;路徑不存在而未給 `expect`,或 `expect` 取自不存在之路徑(不論現在是否存在)者拒(允許者明給 `optional: true`);陣列之空洞亦拒;皆先於搬移與刪除;帳本 S-R1.
- `warnDistStale`:`ignore` 以去除 `g`、`y` 旗標之複本比對,不改傳入之物件;帳本 R-DS-1.
- `createServiceManager` 之自訂 `probe`、`probeHttp` 之 `accept` 與 `identify`:先等待再只認布林值,其他值拋錯;帳本 R-OR-18.
- `killPortListeners` 與 `reapShardProcesses` 之非 Windows 分支:下殺前以同一函數 `killIfSame` 比對起始時間;帳本 P-12、S-V7.
- 分組多開:結果檔之失敗含錯誤訊息並於失敗當下寫出(S-O4);自己之鎖刪不掉時印警告而結果照常回傳(S-K2).
- `acceptPendingShots`:採用分檢查、準備(全部備妥為同資料夾之暫名檔)、就位三段,前兩段任一不合即整批拒收且既有標準圖不變;可寫與否以實際開啟判定、能否取代以改名為自己判定(皆含 ACL 與他程式占用);標準圖正被他程式以共用方式開著者照常完成;缺標準圖者不取代既有檔;檢查之後情況才改變者於就位途中失敗而已就位者不回復;帳本 `rulebook_baselineRun.md` 規則 25、29.
- 新增 `withAlertHeld`(停住會自行關閉之提示後截圖;同頁可巢狀或交錯並行);帳本 R-AH-1.
- `waitGridIdle`、`waitColResizeOverlay` 改以頁面之 `performance.now` 計時,`Date.now` 停住期間照常成立與逾時;帳本 R-RD-6.
- 驗證:只跑受影響之測試檔,皆 0 failing;各項改回去皆轉紅(前三次 40、50、35 個變異,其中 1 個為等價:採用前之可寫檢查只留 `r+` 實測時,唯讀檔仍由其擋下;最近一次〔能否取代之實測、缺標準圖者不取代既有檔、`targets` 之空洞〕7 個皆轉紅).`unit-createDirLock` 單檔連跑 20 次無失敗.`e2e-withAlertHeld` 6 案以真瀏覽器實跑通過(2026-12-24);全套於發布前執行.
- 已知:`acceptPendingShots` 之缺標準圖者,其資料夾准許建立而拒絕刪除時 `dryRun` 看不出(實際採用於準備段整批拒收);既有標準圖於檢查之後、就位之前被他程式改寫者照樣被取代;`runShardedE2e` 之測試檔清單只看名稱而未濾資料夾.
- 使用端:16 個套件之測試工具與根目錄腳本皆不須改(呼叫 `runIsolatedE2e` 者共 3 個,其 39 個 e2e 檔皆至少登記一個案例).

### 2026-12-24(缺陷修正三項;晚於 1.0.99)

- `acceptPendingShots`:標準圖尚不存在者改以 wsemi `fsRealPath` 之實際位置判重,經懸空連結指到同一處之標籤拒收;帳本 `rulebook_baselineRun.md` 規則 25.
- `createCdnLocal`:`opt.sources` 之一般物件判定改 wsemi `isPlainObj`,他 realm 之一般物件亦收;帳本 R-CL-13、R-OR-17.
- `runShardedE2e`、`reserveE2ePorts`:鎖檔、接手守衛、回收守衛只更新與刪除內容仍為自己所寫者(內部模組 `src/lockFileKit.mjs`),讀不到、刪不掉、暫時寫不成皆不使流程失敗;`createDistGuard` 之 `start` 被拒後,同一物件之 `restore`、`useBuild` 不動持有者之備份與 `dist`;帳本 S-K2、R-09、R-DG-5;已知限制(核對與刪除間之極短空隙、守衛逾時)見 `rulebook_shard.md` §4.
- 測試:`unit-reviewPending` `[R14b]`、`[R15]`～`[R15c]`、`unit-createCdnSources` `[CS01b]`、`unit-lockFileKit` `[LF01]`～`[LF05]`、`api-shardKillIdentity` `[S-W13]`～`[S-W16]`、`unit-distTools` `[DG-11]`、`[DG-11b]`、`unit-reserveE2ePorts` `[PR17b]`;全套於發布前執行.
- 公開函數之名稱、選項、回傳格式不變.

### te0653(2026-12-22,使用端之回饋 第三輪乙段;晚於 1.0.97)

- `createCdnLocal` 新增 `install(opt)`／`suspendInstall(fn)` 與 `stats().routed`(`calls`、`attached`、`repeated`、`failed`)、`stats().installed`;`wpw` 以參數注入,`createCdnLocal.mjs` 不 import w-playwright;帳本 R-CL-17(I1～I10),README §2.13;`useMocha({ install: () => cdn.install({ wpw }) })` 無新選項;既有公開方法不變,`stats()` 只增兩鍵(`[CL05]` 整物件比對已補).
- 測試:`unit-cdnInstall`(`[IN01]`～`[IN37]`,59 案,含 4 狀態 × 5 動作之 20 格 `[IN31-*]`,`[IN32]` 守門格數)、`e2e-createCdnLocal` `[CE19]`(真 w-playwright、真 headless shell);對改前 `src/` 除表守門 `[IN32]` 外全紅.
- 驗證:全套循序 `npm test` 2266 passing、0 failing、14m(wsemi 1.9.121;主控複審後重跑);`createCdnLocal.mjs` 改動行 218 個變異不抽樣,首輪殺 204、存活 14(8 補案 `[IN02c]`／`[IN02d]` 後轉殺,6 等價有可重跑之自訂變異證據);eslint 0、JSDoc 無錯誤、`readme-lint` 通過、`private-guard` CLEAN.
- 主控複審(2026-12-22):`useMocha` 之 `after` 改為只撤回自己所裝者(`[IN37]`,原先內層會撤掉外層之安裝).三項維持現行為定案:診斷前綴帶呼叫端名稱;先自行 `patchFetch()` 者 `install` 之 `restore` 亦撤回;復裝後鉤子排於清單之末(不向 w-playwright 提擴充,無使用端依賴次序).

### te1123(2026-12-21,使用端之回饋 第三輪甲段;晚於 1.0.97)

- 六處同步呼叫改 wsemi `useSync: true`(`createDistGuard` 之 `fsGetFileHash`、`listenerPids` 之 `execProcessPortPids`、`reapShardProcesses` 之 `execProcessList`、`killOwnTree`／`killPortListeners` 之 `execProcessKillPid`、`sleepSync` 之 `delay`);`src/` 已無舊 `*Sync` 名與 `Atomics.wait`;守門 `unit-useSyncSites` US01～US12(各站拿掉 `useSync` 即紅).
- 其餘入口全改 `getOptReader`(`src/` 無 `} = opt`):非一般物件之 `opt` 對一般鍵取預設、對 K3 例外鍵(寫入／刪除／下殺／保護清單)拒 `invalid opt: must be a readable object`;逐鍵表見 `sgud/rule/rulebook_input.md` §6;敵意輸入矩陣 `unit-optReaderHostile`、`unit-optReaderHostileStrict`.
- 收尾:`noteRetryMs`／`noteTimeoutMs` 超過 2147483647 視為未給;`killPortListeners` 埠為必給(`invalid port: must be an integer from 1 to 65535`);`maxDiffPixels: Infinity` 視為非預期、取預設(`compareImageDirs`、`assertBaselineMatch`、`createBaselineGate`、`reviewPendingShots`;守門 `unit-maxDiffPixels`);`reserveE2ePorts` 同行程第二次呼叫亦先驗 `root`／`regDir`.
- 驗證:全套循序 `mocha --no-parallel`(解析重導至 wsemi 1.9.121,見待辦①)2206 passing、0 failing、14m32s;新增或改寫之測試對改前 `src/` 轉紅 438 案(敵意矩陣一般鍵 227、嚴格鍵 179、其餘 32),`useSync` 六站逐站變異皆轉紅;eslint 0、JSDoc 無錯誤、`readme-lint` 通過;變異驗證取樣 130/1526(首輪殺 86、存活 44;補案 `unit-maxDiffPixels`、`[NO13c]`、`unit-listenerPidsOpt` 後轉殺 40,餘 4 個等價有可重跑之證據),其餘約 1396 個候選未變異,僅由敵意矩陣保護;下游唯讀掃描 19 個目錄,僅一處須保留 `listenerPids` 無效埠回 `null`.
- 待辦:①~~`package.json` 之 wsemi 範圍~~已完成(範圍 `^1.9.121`,已安裝 1.9.121,測試不再需要解析重導);②~~`listenerPids` 埠無效回 `null`~~已裁示維持(下游一套件之測試釘住此值,與 `killPortListeners` 之拒絕並存);③~~`collectDomText.maxLen`、`snapshotLinkTarget.depth` 收 `Infinity`~~已裁示維持(語意為不截斷／不限深);④POSIX 路徑、符號連結、Windows 改名重試僅以替身驗證(承前,系統安裝之 Chrome／Edge 全程未啟動).

- 較早之歷輪紀錄(前 20 段與第三輪甲段再移出之 11 段)已移至 `sgud/state/state_rounds_20261221.md`(只搬移、未改寫;需要某輪之細節時以代號或日期 Grep 該檔,不必整份讀入).
- 版本:本檔所列各項,除第三輪乙段、第三輪甲段與前四列(使用端之回饋 第二輪晚於 1.0.96;使用端之回饋 晚於 1.0.95;使用端之回饋 晚於 1.0.93)外,皆已含於 2026-12-15 發布之版本(1.0.89 起);依賴 wsemi:`useSync` 自 1.9.121 起(`package.json` 範圍 `^1.9.121`);使用端之回饋 之自動換埠首見於 1.0.22;發布由使用者／主控之自動化流程處理.

## 功能現況

| 功能 | 狀態 | 帳本 | 測試 | 已知缺口／待辦 |
|---|---|---|---|---|
| 輸入參數之檢測統一與改用 wsemi 既有函數(PID、計時毫秒上限 2147483647、埠、個數、`exclude`、幾何數值、布林、`compareImageDirs` 路徑;`fsReadJson`／`getErrorMessage`／`delay`／`pmMap`／`fsDeleteFolderSafe` 等;使用端之回饋,2026-12-14) | 完成(含未做項)(行為變更限原無效輸入之處置,README §5 之 2026-12-14 條) | `sgud/rule/rulebook_input.md` R-IC-01～13 | `unit-inputChecks`(50 案)、`unit-baselineCollect` `[C22]`、`unit-distTools`、`unit-createDirLock` `[DL11]` | `runShardedE2e` 之 `summary.json` 與設定檔原子寫入、`allowNoBox`／`guardSmall`、V4／V11／O1 之完整套用未做(帳本 §3);兩項 Windows 專屬測試缺口;原列未做之 TE1(`isfun`)、`threshold`／`maxDiffPixels` 之數字字串、V19 訊息格式已於 使用端之回饋 完成(見下一列與本檔首列) |
| `isfun` 全面替換、`compareImageDirs` 數字字串、失敗訊息格式 V19／V20(使用端之回饋,2026-12-14) | 完成(行為變更限原無效輸入之訊息文字與 `threshold`／`maxDiffPixels` 收數字字串,README §5 之 2026-12-14 second round) | `sgud/rule/rulebook_message.md` R-MSG-1～4(含 152 則逐條舊新對照)、`rulebook_input.md` R-IC-14／15、`rulebook_compare.md` R-CI-8／13 | `unit-messageFormat`(`[MF01]`～`[MF13]`)、`unit-inputChecks` `[IC09c]`、`unit-compareImageDirsExt` `[CI23]`,及 22 個既有測試檔之整句比對 | 豁免之中文訊息見帳本 §2;`createBaselineGate` 生產案例未宣告 `stages` 時點名其名稱被拒(既有,`[MF11]` 釘住現況,待裁示);`tools/` 不在 mutcheck 範圍 |
| 改用 wsemi 並收斂(使用端之回饋 第二輪,2026-12-21,不新增功能):行程表 `execProcessList`(`useSync: true`)、原子寫入 `fsWriteBufferAtomic`／`fsWriteTextAtomic`、`killOwnTree` Windows 預設 `execProcessKillPid`(`useSync: true`)、`compareImageDirs`／`createDistGuard` 之檔案判定、`chkValues` 埠陣列、`pmRetry`、`isbol`、`getOptReader`(21 檔 27 站;給了而非一般物件之 `opt`:無 K3 例外鍵者視為 `{}`、讀 K3 例外鍵者拒,見下一列)、內部模組 `rectKit` | 完成(行為變更入 README §5 之 2026-12-21 second round 條;維持原寫法之項附實測證據) | `sgud/rule/rulebook_input.md` §5 R-OR-1～9、`rulebook_port_reserve.md` R-23、`rulebook_shard.md` | `api-procTable`、`api-serviceOwner`、`api-shardE2e`、`api-shardKillIdentity`、`api-shardSummaryWrites`、`api-shardClaimerArgs`、`unit-baselineWrite`／`Defaults`、`unit-killOwnTree`／`Defaults`、`unit-optReader*`(Boxes／Cdn／PortShard／Shard／Waits 及各 `Defaults`)、`unit-rectKit`、`unit-describePortOwners`、`unit-reserveUnrefQuery`、`unit-distGuardNotFound`、`unit-inputChecks` | ①~~約 33 個入口仍以解構取 `opt`~~已由第三輪甲段完成(`src/` 無 `} = opt`,見本檔首段);②~~V4 規格與派工書之衝突~~已由下一列(使用端之回饋)依規格改正;③mutcheck 只跑抽樣 523 個變異(實跑殺 350／存活 172／逾時 1,補案後存活皆轉殺或判等價並附可重跑證據);④~~V19 警告字樣 `a finite number` 未改~~已由下一列改為 `a valid number` |
| V4 依規格改正(使用端之回饋,2026-12-21,單輪):K3 例外鍵之函數對給了而非一般物件之 `opt` 拒(`killPortListeners` `exclude`、`reserveE2ePorts`／`createE2ePortClaimer` `env`／`root`／`regDir`、`canvasInkRects` `alpha`／`bg`、`inkRect` `pad`、`writeBaselineIfChanged` `outPath`、`resolveKeepSame` `keepMaxDiff`〔啟用時才讀〕),`undefined`／`null` 仍視為未給;`writeBaselineIfChanged` `outPath` 給了而無效於入口拒;`composeBox`／`planE2eShards` 警告詞彙 `a finite number`→`a valid number`;README「取代連結」更正為「拒絕(`invalid fp: must be a file or not exist`)」 | 完成(README §5 之 2026-12-21 second round 條已同步;`src/` 5 檔改 `rd.strict*` 直讀,`createCdnLocal`／`createServiceManager` 刪不可達分支,`composeBox`／`planE2eShards` 改詞彙) | `sgud/rule/rulebook_input.md` §5 R-OR-1、R-OR-2、R-OR-5、R-IC-05 | `unit-optReaderPortShard` `[OP04]`／`[OP15]`／`[OP18]`、`unit-optReaderBoxes` `[OB06]`／`[OB08]`／`[OB13]`、`unit-baselineWrite` `[BW11]`／`[BW12]`／`[BW19]`、`unit-baselineWriteDefaults` `[BD07]`、`unit-optReaderShardDefaults` `[SD06]` | 無新增缺口;依規格 V4,無 K3 例外鍵之函數(`pollUntil`、`composeBox`、`wait*`、`planE2eShards` 等)對非一般物件 `opt` 視為 `{}` 不拋錯 |
| 缺陷修正八項(使用端之回饋,2026-12-21):`createServiceManager` `failureMode:'once'` 其後呼叫拋 `E2E_START_FAILED`;`captureStableWithBox` 聯集排除零尺寸目標;`runShardedE2e` 之 `availMemGb`／`root`／`workDir`／`outDir`;`killPortListeners` 預設下殺整棵行程樹;`pollUntil` 計時參數收正數且不大於 2147483647(無效者取預設不拋錯,使用端之回饋 更正);`tools/genCdnManifest.mjs --concurrency` 十進位正整數;`tools/shardE2e.mjs --durations` 須為 JSON 物件 | 完成(行為變更:原靜默取預設或吞錯者改拋錯,`pollUntil` 之 `Infinity` 不再表示不限時〔無效者取預設,使用端之回饋〕,POSIX 下殺及子孫;README §5 之 2026-12-21 條) | `rulebook_input.md` §4 R-DF-1～8、`rulebook_shard.md` S-O5 | `unit-boxZeroSize` `[BZ01]`～`[BZ09]`、`e2e-boxZeroSize` `[BZE01]`／`[BZE02]`、`unit-shardInputs` `[SN01]`～`[SN09]`、`unit-serviceManager`、`unit-procPrimitives` `[KP10]`～`[KP15]`、`unit-harnessHelpers` `[PU-A6]`／`[PU-A8]`／`[PU-A10]`～`[PU-A14]`、`api-genCdnManifest` `[GC03]`／`[GC04]`、`unit-shardOutDirStamp` `[S-O5]` | `shardE2e --durations` 不支援檔案路徑(待裁示);~~`pollUntil` 之 `opt` 為 `null` 時拋 `TypeError`~~已由第三輪視為未給(`unit-optReaderHostile` 之 `pollUntil(interval)` 矩陣,含 `opt` 為 `null`);`killPortListeners` 之 POSIX 行程樹下殺只有替身測試;`tools/` 兩個命令列不在 mutcheck 範圍 |
| 截圖與影像(captureStable、captureStableWithBox、composeBox、遮罩與覆蓋、輸入與等待) | 完成(四專案實跑);矩形取交集、框之座標依截圖方式、`timeout` 為 0 只檢查一次(2026-12-28);`NaN` 座標視為無交集、句柄用畢即釋放(2026-12-29) | README §1.1、§2.3;`rulebook_input.md` R-IMG-1、`rulebook_settle.md` R-SF-1、`rulebook_ready.md` R-WT-1、R-EH-1 | `e2e-browserPrimitives`、`e2e-captureEquivalence`、`e2e-captureShotFrame`、`unit-captureBoxScroll`、`unit-waitPageFns`、`e2e-waitOnce`、`unit-imageOps`、`unit-imageRectClip`、`unit-captureShotFrame`、`unit-waitOnce`、`unit-adapters`、`unit-elementHandleDispose` | — |
| 瀏覽器之啟動經 w-playwright(`launchBrowser` 唯一出口;不直接依賴 playwright;使用端之回饋,2026-11-13;旗標組加 `--lang=zh-TW`,使用端之回饋,2026-11-21;旗標組再加 `--disable-smooth-scrolling` 為八項,使用端之回饋,2026-11-25,R-LB-7) | 完成(破壞性:移除 `launchChromium`／`launchChromiumCore`;錯誤改帶 `code`;無效 `args` 使旗標組〔含 `--lang=zh-TW`〕一併失去;README §5;2026-11-21:旗標組七項、呼叫端自給語系以呼叫端為準) | `rulebook_launch.md` R-LB-1～6 | `api-launchBrowserWiring` `[LB00]`～`[LB12]`;`e2e-launchBrowserLang` `[LL01]`～`[LL04]`;全部 e2e 檔經新路徑 | 下游 4 個直接深層引用 `launchChromium` 之套件須同輪改用 `wpw.launchChromium`(主控另派);下游標準圖不變為推測,由全庫連動之比對確認;本套件只驗 headless shell |
| itemsUnionBox 圖形內容(issue #6) | 完成;Chromium 156、159 皆驗(使用端之回饋,2026-11-21) | `rulebook.md` §7、§6(夾具幾何與鑑別力之自檢) | `e2e-itemsUnionBoxGraphics`(103 條;夾具下緣由頁面實量) | 限制 L1～L12(README §2.7);瀏覽器語系已由旗標組固定為 zh-TW(使用端之回饋,2026-11-21;R-LB-6) |
| itemsUnionBox 可見邊界判定(issue #368;按鈕與表單控制項依計算後樣式,同外觀同框法) | 完成(行為改變,晚於 1.0.93) | `rulebook_boundary.md` R-BD-1～8 | `e2e-itemsUnionBoxBoundary` `[BX01]`～`[BX14]` | 帳本 §3 之限制;`graphics:false` 不回復舊判定 |
| 產製與比對管線(runBaselineCase、createBaselineGate、孤兒檢查) | 完成 | `rulebook.md` §1～§6 | `unit-runBaselineCase`、`unit-baselineGate` | — |
| 已知缺陷分流(整案／部分;issue #4、#5) | 完成 | `rulebook.md` 表 A、表 B | 同上 `[A..]`／`[B..]` | 限制 B15、B21、B22 |
| 收集模式(issue #19-1;`E2E_COLLECT`、createBaselineCollector) | 完成 | `rulebook_baselineRun.md` §8 | `unit-baselineCollect` `[C..]` | 使用端之報告判讀程式須依新格式調整(提出方自理) |
| 審查與採用(issue #19-1-3;reviewPendingShots、acceptPendingShots、`tools/reviewPending.mjs`) | 完成;採用為整批(檢查、準備、就位三段,2026-12-24) | 同上 | `unit-reviewPending` `[R..]` | 限制見 §8.6(since 同毫秒、孤立 diff 改寫、legacy 須明示) |
| 有變更才改寫(issue #19-2;`E2E_BASELINE_KEEP_SAME`／`KEEP_MAXDIFF`、writeBaselineIfChanged、compareBuf、transient) | 完成 | 同上 | `unit-keepSame` `[K..]` | 使用端須把自訂 `match` 內之覆蓋移到 `compareBuf` 才能「同一覆蓋」 |
| 埠位移(issue #19-3;`E2E_PORT_OFFSET`、resolveE2ePort、createServiceManager) | 完成 | 同上 | `unit-portOffset` `[P..]` | 使用端 setup 須改由 spawn 收到之 `port` 啟動服務、baseUrl 經 `resolveE2ePort` |
| 生命週期與行程(createServiceManager、registerCleanupHooks、所有權與 port 原語、runIsolatedE2e) | 完成(own 政策未提供);收尾後不起行程、`restart` 依序(2026-12-28);收回後不沿用他人之服務(2026-12-29) | README §2.4、`rulebook_ready.md` R-RI-1～6、R-SM-1～4、`rulebook_input.md` R-TS-4 | `unit-serviceManager`、`unit-serviceCleanup`、`api-serviceCleanup`、`unit-procPrimitives`、`unit-harnessHelpers`、`unit-harnessGuards` | own 政策(README §7) |
| 埠之監聽者查詢與處置(`listenerPids`、`killPortListeners`;使用端之回饋,2026-10-30) | 完成(破壞性: `opt.exec` 改 spawnSync 形、移除 `parseListenerPids`、新增依賴 `wsemi`) | `rulebook_port.md`、README §5 Breaking changes | `unit-procPrimitives` `[LP*]`／`[KP*]`／`[RP*]`(含本機真實監聽與真實子程序) | 下游(w-web-task 等)須改替身形狀並刪 `parseListenerPids` 案、身分確認傳 `useBoth:true`(`rulebook_port.md` §4);lsof 路徑真機未跑;`killOwnTree` 之 `opt.exec` 仍 execSync 形 |
| settle 掛鉤之元件辨識(`waitDrawerReady` 只認 WDrawer 根節點,預設選擇器 `[state][changedrawerwidth]`、新增 `opt.selector`／`opt.debug`／`opt.funLog`,`opt` 非預期輸入依 K3 改用預設不拋錯;Gitea #35,2026-11-01) | 完成(行為變更: 自家以裸 `state` 表示過場之元件須傳 `selector`;`timeout` 數字字串／0／負數、`opt=null` 之行為改變;README §5) | `rulebook_settle.md` | `e2e-waitDrawerReady`(78 條)、`e2e-browserPrimitives`、`e2e-captureEquivalence` | 預設選擇器依元件內部屬性 `changedrawerwidth`,元件改版須以 `node test/tools/probeWDrawerDom.mjs <w-component-vue 根目錄>` 複驗;不再順帶等 WDialog／浮層過場(2.5.35 前本就未等) |
| e2e 分組多開(`runShardedE2e`、`planE2eShards`、`listDirLinks`、`removeE2eInstance`、`tools/shardE2e.mjs`、`tools/shardE2eReporter.cjs`;使用端之回饋,2026-11-04) | 完成;共用工具已就緒,三個使用端之導入由主控另派(清單見主控於 2026-11-04 之該輪修正報告) | `rulebook_shard.md`(S-D1 路徑內判定、S-L2 掛載點型目錄連結) | `unit-planE2eShards`、`unit-removeE2eInstance`(`[S-L5]`～`[S-L7]`、`[S-R11]`～`[S-R13]`、`[S-T3]`、`[S-T4]`)、`api-shardE2e`、`api-shardE2ePaths` `[S-D1]`～`[S-D9]`、`api-shardProcAlive` `[S-TH1]`～`[S-TH5]`、`unit-shardOutDirStamp` `[S-O5]` | POSIX 路徑未實測;Windows 之 TerminateProcess 由下次開跑清除;`isLinkPath` 之退路(上層列舉不到該名稱時)認不出指向同一上層內他項之掛載點型連結;真符號連結本機無權限建立,以替身驗;`[S-I12b]` 偶發之成因未直接觀察(修後未再現;再現時看斷言訊息所附之工具警告,見 `sgud/exp`) |
| 分組多開之下殺判定(未經正面確認身分之行程一律不殺;每次下殺留紀錄;鎖檔 `known`／`procCreateMs`;使用端之回饋,2026-11-04;使用端之回饋 拿掉環境區塊與工作目錄證據) | 使用端之回饋 已發布於 1.0.21;使用端之回饋 之改動其後亦已發布;修前已知之「多開收尾疑似誤殺他套件派工」未能事後證明 | `rulebook_shard.md` S-V*、S-K1、S-S1、S-X3、S-F2;README §2.11〈行程身分〉、§5 | `unit-shardProcIdentity`、`api-shardKillIdentity`(注入,變異只跑此二檔)、`api-shardE2e`(真實自建行程) | 未曾被取樣之孤兒殺不到(占埠者大聲報錯、實例保留,其餘只入 `killSkipped`;取樣間隔 10 秒);POSIX 只有注入測試 |
| 自動換埠(`reserveE2ePorts`、`assertE2eBasePort`、`createE2ePortClaimer`、`checkPortFree`、`tools/portProbe.mjs`;多開配發埠走同一預約;使用端之回饋,2026-11-05) | 完成,1.0.22 已發布;已導入 9 個使用端,其餘導入由主控另派(清單與優先序見 `主控任務資料夾 agent-out/使用端之回饋-修正報告.md`) | `rulebook_port_reserve.md` §6、`rulebook_shard.md` S-P1～S-P4;README §2.12、§5;跨套件規格 `主控規格庫 dspec/e2e埠與多套件同跑.md` | `unit-reserveE2ePorts`(注入)、`api-reserveE2ePorts`(真實監聽行程)、`e2e-portInImage`(真 Chromium)、`api-shardE2e` `[S-A*]` | 未導入者於保留後才綁定者只報錯不重選;`applyEnv:true` 之位移被常數取用後不可重選;一個實例一個管理器;POSIX 只有注入測試;規格 E8(非 e2e 撞埠)另案 |
| 盤點 CLI(auditBoxes、auditWaits) | 完成 | `sgud/proc/process.md` | `unit-auditWaits`(auditBoxes 無單元測試) | — |
| 截圖就緒條件:樣式表(`waitStyleSheets`;`captureStable` 之 `waitStyles`、`captureStableWithBox` 量框前)與捲入前等捲動結束(`waitScrollIdle`);twe1,2026-11-24 | 完成(預設開;正常頁面開關截圖逐位元相同;strict 下樣式表逾時或同源失敗即拋錯;README §5) | `rulebook_ready.md` R-RD-1～5 | `e2e-readyWaits` `[RS-01]`～`[RS-11]`、`[SI-01]`～`[SI-05]`;`e2e-captureEquivalence` | 504 之平滑捲動動畫於 Chromium 159 headless 預設不播放,以 `--enable-smooth-scrolling` 重現;使用端標準圖不變為推測(依盤點),由發布後全量比對確認 |
| `pollUntil` 每次判斷之期限(`attemptTimeout`、`ctx.signal`);twe1,2026-11-24 | 完成(最後一次判斷跨過逾時不再等;`fn` 多收一參數) | `rulebook_ready.md` R-PU-1～3 | `unit-harnessHelpers` `[PU-A1]`～`[PU-A9]` | 被放棄而不理會 signal 之工作在背景續跑 |
| child_process 隱藏視窗(`runIsolatedE2e` 與全庫);twe1,2026-11-24 | 完成 | `rulebook_ready.md` R-CP-1 | `unit-childProcHide`、`[RI-W1]` | 盤點為啟發式(去註解正則＋括號配對) |
| `dist/` 過期告警(`warnDistStale`)與暫時覆蓋還原(`createDistGuard`);twe1,2026-11-24 | 完成(新增;使用端改用與否由主控排定) | `rulebook_ready.md` R-DS-1、R-DG-1～8 | `unit-distTools` `[DS-01]`～`[DS-08]`、`[DG-01]`～`[DG-24]`、`unit-distGuardLock` `[DGL01]`～`[DGL09]` | 互斥鎖之持有者以 PID 是否存在判定(PID 由無關行程取得時一直拒絕,須人工處理);只依修改時間判過期;路徑守門只判字串(不解析連結) |
| 測試不連 CDN(`createCdnLocal`、`createDirLock`、`loadCdnManifest`、`genCdnManifest`／`diffCdnManifest`、`tools/genCdnManifest.mjs`;使用端之回饋,2026-11-25) | 完成(純新增;使用端改用由主控另派:各自產生清單、於單一啟動出口呼叫 `routeBrowser`、載入時 `patchFetch()`、`before` 掛 `this.timeout(cdn.hookTimeoutMs)` 呼叫 `ensure()`、快取資料夾列入 `.gitignore`／`.npmignore`、既有自寫攔截移除;README §2.13、§5) | `rulebook_cdn.md`、`rulebook_cdn_wire.md` R-CL-1～R-CL-15(R-CL-12～R-CL-15 為 使用端之回饋:清單內網址被放走之偵測〔破壞性〕、`opt.sources`／`opt.stubs`、`routeLaunch`／`useMocha`、`opt.loopbackPorts`) | `unit-createCdnSources` `[CS*]`(使用端之回饋)、`unit-createDirLock` `[DL*]`、`unit-createCdnLocal` `[CL*]`、`unit-genCdnManifest` `[GM*]`、`api-genCdnManifest` `[GC*]`、`api-createCdnLocal` `[CA*]`、`e2e-createCdnLocal` `[CE*]` | 只記錄不中止(放行之回送位址回 3xx 導向外部、使用端 route 對清單內外網址 `continue()`／自行 `fulfill`／`route.fetch` 轉供〔R-CL-12,使用端之回饋〕);違規於請求完成時才記(非阻塞請求須先等完成再斷言);`fetch`／XHR 之故障模擬〔`fulfill` 錯誤狀態〕會被記;`opt.sources` 之來源檔讀取失敗之歸類(`unreadable`)無法確定性重現而未證;攔不到亦無事件(SharedWorker、Worker 內 WebSocket、`APIRequestContext`、Node 端 `http`／`https`／`undici`／全域 `WebSocket`、先保存之 fetch 參考);`routeBrowser` 須於每個啟動瀏覽器之處呼叫(`isRouted` 供斷言);本機技能 role-coder-for-test 尚無「測試不連外部 CDN」一節,技能同步後須對照(`sgud/feedback/feedback.md`);POSIX 與 Playwright < 1.48 之 `routeWebSocket` 只有注入測試 |
| `launchBrowser` 之安裝預算與 `before` 時限(具名轉出 `INSTALL_BUDGET_MS`、`LAUNCH_HOOK_TIMEOUT_MS`〔取值自 w-playwright,不另定義〕;`installTimeout` 原樣傳遞;本庫 `before` 啟動瀏覽器者之時限;使用端之回饋,2026-11-26) | 完成(行為變更:`autoInstall` 之安裝有 15 分鐘上限;新增 2 個具名匯出與入口 2 鍵;README §5 之 2026-11-26 條) | `rulebook_launch.md` R-LB-8 | `unit-launchBudget` `[LH01]`～`[LH06]`、`api-launchBrowserWiring` `[LB13]`、`unit-WPackageToolsE2e` | `[LH06]` 只及 `before` 內直接啟動者(`beforeEach`、`it` 與經輔助函數之啟動沿用 describe 層時限);真實安裝上限之行為由 w-playwright 測試涵蓋,本庫不實際下載;使用端改用 `LAUNCH_HOOK_TIMEOUT_MS` 由主控另派 |
| `createCdnLocal` 之接線文件首選啟動後鉤子、系列不依賴 w-playwright、`before` 時限合用之建議值(使用端之回饋,2026-11-26) | 完成(只改文件與範例,不改行為) | `rulebook_cdn_wire.md` R-CL-16 | `e2e-createCdnLocal` `[CE16c]`、`unit-launchBudget` `[LH04]` | 使用端(已接 `createCdnLocal` 者)改用 `wpw.onBrowserCreated` 並刪各自之替身接線由主控另派;鉤子套在替身之回傳值上,以假物件替身驗接線之測試須先還原鉤子 |
| `createCdnLocal` 之安裝輔助(`install(opt)`、`suspendInstall(fn)`、`stats().routed`／`stats().installed`;使用端之回饋 第三輪乙段,2026-12-22) | 完成(純加法,既有方法簽章與行為不變;`stats()` 只增兩鍵,整物件深比對者須補;`wpw` 以參數注入、不新增對 w-playwright 之 `import`;README §2.13、§5) | `rulebook_cdn_wire.md` R-CL-17(I1～I10) | `unit-cdnInstall` `[IN01]`～`[IN37]`(含 20 格狀態組合表 `[IN31-*]`)、`unit-createCdnLocal` `[CL05]`、`e2e-createCdnLocal` `[CE19]`(真 w-playwright 與真瀏覽器) | 同一行程只容許一個實例安裝;復裝失敗之錯誤於 `fn` 亦拋錯時印 stderr、不掛 `cause`;鉤子重新註冊後排在 w-playwright 鉤子清單之末;使用端改用 `install` 並刪各自之接線由主控另派 |
| `noteOwn` 之完成觀察點與取樣重試(回傳 Promise、`onTrace` 之 `note-attempt`／`noted`／`note-failed`、管理器之 `own-noted`、`opt.tableAsync` 正式注入點、`noteTries`／`noteRetryMs`／`noteTimeoutMs`;使用端之回饋,2026-11-27) | 完成(破壞性:回傳值由 `undefined` 改為 Promise;失敗改為有界重試後告知;`writeKnown` 只寫本持有鏈之檔;README §2.12、§5) | `rulebook_port_reserve.md`、`rulebook_port_reserve_space.md` R-28～R-36 與 §6.3 `noteOwn` 結果輸入空間表 | `unit-reserveE2ePorts` `[NO01]`～`[NO15c]`、`[PR71]`;`api-reserveE2ePorts` `[RA11]`～`[RA13]` | 使用端(2 個)改用 `await noteOwn`／`own-noted` 取代輪詢預約檔由主控另派;預設實作逾時時「終止查詢指令」之動作本身無整合測試(R-35、§6.4);最壞等待約 3 分 2 秒(預設);`await noteOwn` 而行程別無事件迴圈保持者時 Promise 可能不解開(`unref` 之取捨,JSDoc 已寫);`[NO12]`、`[NO13]` 依賴 `node:test` 之 `mock.timers`(Node ≥ 20.4) |
| 驗證工具(snapshotBaselines、diffBaselineSnapshots、compareImageDirs) | 完成;`pattern`、`drift[].files` 不受 `g`、`y` 旗標影響(2026-12-28);`sideBySideDir` 檢核 Windows 名稱(2026-12-29) | README §4、`rulebook_input.md` R-RX-1、R-IC-16 | `unit-baselineTools`、`unit-regexFlags`、`unit-outDirWinName` | — |
| `compareImageDirs` 之通道差與並排圖(`files[].maxChannelDelta`、`onlyInA`／`summary.onlyInA`、`opt.sideBySideDir`;2026-12-12)與輸入檢查、`sizeA`／`sizeB`、檔名逐字配對(2026-12-13)、`threshold`／`maxDiffPixels` 收十進位數字字串(2026-12-14 使用端之回饋,`[CI23]`) | 完成(2026-12-12 部分為純加法;2026-12-13 之輸入檢查與檔名配對為行為變更,README §2.14、§5 Breaking changes) | `rulebook_compare.md` R-CI-1～17 | `unit-compareImageDirsExt` `[CI01]`～`[CI22]`、`unit-baselineTools`(`onlyInA`) | 並排圖之輸出夾勿設為 `dirA`／`dirB` 之直接子項(列舉不篩檔案類型);尺寸不同者不寫並排圖(只標 `sizeMismatch`,兩邊寬高見 `sizeA`／`sizeB`);無法讀取之資料夾(`EACCES`)與 dirB 內壞掉之符號連結未測(後者讀取時以 `ENOENT` 中斷,已文件化);`[CI22]` 於區分大小寫之檔案系統無修前紅;升版視覺比對之範例已實跑一次(README §2.13) |
| `captureStableWithBox` 之被蓋住檢查加驗上緣(`inspectInPage`:`mode:'tall'`／`'cover'` 共用一份幾何;`COVER_TOP_PROBE_PX` 6;使用端之回饋,2026-12-12) | 完成(**行為變嚴**:預設 `'throw'` 下,中心未被蓋住、上緣往下 6px 之點被無關元素蓋住者由通過改為拋錯;`'warn'`／`'off'`、`E2E_COVER_CHECK` 語意不變;標準圖 0 改變;README §1.1、§2.6、§5) | `rulebook_cover.md` R-CV-1～9 | `e2e-coverTopEdge` `[CT01]`～`[CT13]`;既有 `e2e-captureEquivalence`〈被蓋住檢查〉案 | 不判高於其可視區之目標、上緣不在視窗內者、`overflow:clip` 兩軸皆 clip 之裁切、shadow DOM、iframe 外層覆蓋(`rulebook_cover.md` §3,漏報);升版建議先以 `E2E_COVER_CHECK=warn` 全套盤點;是否擴大至高目標由主控裁示 |
| WebGL(three.js 等)頁於無頭 Chromium 之啟動旗標(README §2.15;使用端之回饋,2026-12-12) | 完成(只改文件與測試,不改行為):`launchBrowser()` 不必另加旗標;後備三旗標僅驗證無害 | `rulebook_launch.md` R-LB-9 | `e2e-webglLaunch` `[WG01]`～`[WG04]` | 只驗 Windows 本機之受管 headless shell;有頭、系統瀏覽器、他版 Chromium、非 Windows 未驗;SwiftShader 像素跨機器是否相同未驗;該測試於無軟體 WebGL 之環境轉紅(不 skip) |
| 測試端占用者之回驗與就緒輪詢不經全域連線池(R-37;`test/tools/httpGetJson.mjs`;使用端之回饋,2026-12-12) | 完成(只改測試與測試輔助,`src/` 未動;修前 30 輪 18 紅、修後 0 紅) | `rulebook_port_reserve.md`、`rulebook_port_reserve_space.md` R-37、§6.5 站點全表 | `api-portOccupantKeepAlive` `[PK01]`～`[PK03]`(以測試內注入之阻塞重現)、`api-serviceOwner`、`api-shardE2e` | 站點表以外之自有套件有無同型(池化 `fetch` 讀占用者)未盤點,列主控 |

| 就緒核對與查詢失敗之處置(`createServiceManager` 之 `verifyDef`、`judgePortOwner`; `restart` 查不到不續行; `reselect` 用盡之訊息; `PORT_QUERY_TIMEOUT_MS`; `listProcessTable` 改 OS API; 使用端之回饋,2026-11-05) | 完成(行為收嚴,使用端之正常服務不必改,README §5) | `rulebook_port_reserve.md` R-15～R-24 | `unit-serviceOwner`(注入)、`api-serviceOwner`(真實監聽與真實占用者,四種位址)、`api-procTable`(真實行程表) | launcher 先結束者無法判定;真實 vue-cli 只在報告證據跑,不入 `npm test`(本套件無 vue-cli 依賴);使用端可移除自寫之核對(選做) |
| 試綁定增第 5 種(`checkPortFree` 之 `{ host:'::', ipv6Only:true }`,失敗時 `host` 為 `'::(ipv6Only)'`)與殺殘留後偵測失敗不當成可用(`tryOffset` 之等待迴圈;`PROBE_FAILED`);使用端之回饋,2026-11-05 | 完成(沒有占用時埠與行為不變,只在占用與偵測失敗時才走到;README §5) | `rulebook_port_reserve.md`、`rulebook_port_reserve_space.md` R-26、R-27、§6.3 兩張輸入空間表 | `unit-checkPortFree`(替身)、`api-checkPortFree`(真實占用者 × 五種形式)、`unit-reserveE2ePorts` `[PR15d]`～`[PR15f]` | 每個位移第一次偵測失敗(`[PR20]`)仍 fail-open,與 R-27 同族,使用端之回饋 報告列需裁示;`src/` 其餘 `\|\| []` 站點已逐處判定(僅 `reserveE2ePorts.mjs:322` 同型) |

| 比對之色差度量為 pixelmatch 8 與集中選項 `pixelmatchOpt`(pm115b,2026-11-09;規則 27、28) | 完成(行為變更:度量改變,下游既有標準圖之比對結果可能改變,README §5);下游自呼叫 pixelmatch 之三個套件(w-flowchart、w-ganttchart、w-infographic)須各自升 `^8.0.0` 並沿用同選項,由主控另派 | `rulebook_baselineRun.md` §8.2 規則 27、28 | `unit-compareMetric` `[M01]`～`[M10]`(7.2.0 下 M01、M02、M03、M05、M10 紅;8.0.0 全綠) | 已知限制:疊在有色塊上之半透明遮罩 alpha 改變、低對比主色微調(每通道差 ≤ 約 19 級)偵測不到;缺真實「標準圖 vs 當次截圖」配對,下游影響面只有合成與真實 Chromium 渲染對之估計 |

## 文件整理待辦

- `sgud/exp/experience.md`(約 136KB)、`sgud/feedback/feedback.md`(約 69KB)、`sgud/rule/rulebook.md`(約 46KB)、`rulebook_input.md`(約 45KB)、`rulebook_port.md`(約 40KB)、`rulebook_message.md`(約 35KB)、`rulebook_cdn.md`(約 33KB)已逾 30KB(2026-12-21 實量;本檔已降至約 27KB,低於 30KB;`rulebook_port.md`、`rulebook_cdn.md` 已於 2026-12-30 分冊):帳本新章節已改依類型分檔(§8 → `rulebook_baselineRun.md`),§1～§7 之分檔、經驗檔之抽出、回饋檔已有處置列之舊列抽出均尚未做(整理須只搬移、逐行驗證).
