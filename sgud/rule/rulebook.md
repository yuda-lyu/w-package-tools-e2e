# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

編列依據:Gitea issue #4(runBaselineCase 遇已知缺陷時保留並比對其前各步之截圖)、#5(createBaselineGate.finalize 把已知缺陷案例之未產圖當成 --names 未命中)之審計(`agent-out/run01-審計回應.md`)與修正(2026-10-20);issue #6(itemsUnionBox 不認 svg/canvas 圖形為框外內容)之審計與修正(2026-10-20,見 §7);issue #19(收集模式、有變更才改寫、埠位移;2026-10-28)見分檔 §8.API 細節見 `README.md` §2.1、§2.2 與三檔 JSDoc;取捨緣由見 `sgud/exp/experience.md`「注意事項: 產製與比對」.

**分檔索引**(本檔逾 30KB,新章節起改依類型分檔):§1～§7 在本檔;§8 全量執行之共用層支援(收集模式、有變更才改寫、埠位移、審查與採用)→ `sgud/rule/rulebook_baselineRun.md`;埠之監聽者查詢與處置(`listenerPids`、`killPortListeners`;2026-10-30 使用端之回饋)、自動換埠(`reserveE2ePorts`;2026-11-05 使用端之回饋)、就緒核對監聽者身分與查詢失敗之處置、行程表取法(2026-11-05 使用端之回饋)、依 PID 下殺前比對起始時間(P-12,2026-12-24)、試綁定五種與殺殘留後偵測失敗之處置(2026-11-05 使用端之回饋,R-26、R-27)→ `sgud/rule/rulebook_port.md`(自動換埠 R-01～R-37 見 `sgud/rule/rulebook_port_reserve.md`);settle 掛鉤之元件辨識(`waitDrawerReady` 只認 WDrawer 根節點;2026-11-01 Gitea #35)→ `sgud/rule/rulebook_settle.md`;e2e 分組多開(`runShardedE2e`、`tools/shardE2e.mjs`;2026-11-04 使用端之回饋)→ `sgud/rule/rulebook_shard.md`;瀏覽器之啟動經 w-playwright(`launchBrowser` 唯一出口、不直接依賴 playwright、接線測試、改動範圍 → 測試檔;2026-11-13 使用端之回饋;旗標組語系旗標 `--lang=zh-TW` 與呼叫端自給語系之合併 R-LB-6,2026-11-21 使用端之回饋)→ `sgud/rule/rulebook_launch.md`;截圖就緒條件(樣式表、捲入前等捲動結束)、`pollUntil` 每次判斷之期限、child_process 隱藏視窗、`dist/` 過期告警與暫時覆蓋還原(2026-11-24 twe1;互斥鎖 R-DG-8,2026-12-24)、逐檔執行之空清單與單檔時限(`runIsolatedE2e`,R-RI-1～3,2026-12-24)、停住會自行關閉之提示(`withAlertHeld`,R-AH-1,2026-12-24)→ `sgud/rule/rulebook_ready.md`;測試不連 CDN(`createCdnLocal`、`genCdnManifest`、`loadCdnManifest`、`createDirLock`、`tools/genCdnManifest.mjs`:依清單取得一次、校驗、內容定址快取、跨行程只下載一次、頁面與 Node 端 `fetch` 導向本地副本、表外一律拋錯;2026-11-25 使用端之回饋;清單內網址被使用端 route 放走之偵測 R-CL-12、本機檔來源與空腳本 R-CL-13、`routeLaunch`／`useMocha` R-CL-14、只放行指定回送埠 R-CL-15;2026-11-25 使用端之回饋)→ `sgud/rule/rulebook_cdn.md`(R-CL-12～R-CL-19 見 `sgud/rule/rulebook_cdn_wire.md`);旗標組加 `--disable-smooth-scrolling`(R-LB-7;2026-11-25 使用端之回饋)→ `sgud/rule/rulebook_launch.md`;測試端占用者回驗不經全域連線池(R-37,`[SA21]` 負載下 `ECONNRESET`;2026-12-12 使用端之回饋)→ `sgud/rule/rulebook_port_reserve.md`;`compareImageDirs` 之 `maxChannelDelta`、`onlyInA`、`opt.sideBySideDir`(R-CI-1～8;2026-12-12 使用端之回饋)→ `sgud/rule/rulebook_compare.md`;`captureStableWithBox` 被蓋住檢查加驗上緣一帶(R-CV-1～8;2026-12-12 使用端之回饋)→ `sgud/rule/rulebook_cover.md`;WebGL 頁於無頭 Chromium 不必另加旗標(R-LB-9;2026-12-12 使用端之回饋)→ `sgud/rule/rulebook_launch.md`;輸入參數之檢測(PID、計時毫秒之 2147483647 上限、埠、個數、`exclude`、幾何數值、布林、`compareImageDirs` 路徑)與改用 wsemi 既有函數(`fsReadJson`、`fsDeleteFolderSafe`、`getErrorMessage`、`delay`、`pmMap`、`sep` 等;R-IC-01～13,保留現狀之 TE6、TE8、TE18 附理由;2026-12-14 使用端之回饋;`compareImageDirs` 之 `threshold`、`maxDiffPixels` 收十進位數字字串、`typeof 'function'` 改 `isfun`,R-IC-14、R-IC-15;2026-12-14 使用端之回饋)→ `sgud/rule/rulebook_input.md`;輸入無效時之失敗訊息統一為 `invalid <名稱>: must be <種類描述>`(V19,全部逐條舊新對照;R-MSG-1～R-MSG-4;2026-12-14 使用端之回饋)→ `sgud/rule/rulebook_message.md`;`itemsUnionBox` 之 `fit` 可見邊界判定(按鈕與表單控制項依計算後樣式;R-BD-1～R-BD-8;2026-12-20 Gitea #368)→ `sgud/rule/rulebook_boundary.md`;第三輪(2026-12-21 使用端之回饋):wsemi `useSync` 六處、其餘入口全面改 `getOptReader`、敵意 `opt` 矩陣與覆蓋盤點、`maxDiffPixels` 之 `Infinity`、計時鍵上限、`killPortListeners` 埠檢測(R-OR-10～R-OR-16)→ `sgud/rule/rulebook_input.md` §6;各入口之逐鍵處置表(種類、預設、一般或嚴格與理由)→ `sgud/rule/rulebook_optkeys.md`;外審發現之修正(2026-12-28 pe1770):服務收尾後不起行程與 `restart` 依序(R-SM-1～3)、`timeout` 為 0 只檢查一次(R-WT-1)、`afterAll` 必執行一次(R-RI-6)→ `sgud/rule/rulebook_ready.md`;矩形取交集(R-IMG-1)、收正則之選項(R-RX-1)、臨時設定、期望文字、埠與路徑之檢核(R-TS-1～3、R-TX-1、R-PF-1、R-PL-1)→ `sgud/rule/rulebook_input.md` §5;紅框與遮罩依截圖方式換算(R-SF-1)→ `sgud/rule/rulebook_settle.md` §5;並行掛接與 `lookup` 之副本(R-CL-18、R-CL-19)→ `sgud/rule/rulebook_cdn_wire.md`;`outDir` 之名稱(S-O6)→ `sgud/rule/rulebook_shard.md`.

## 分冊索引

2026-12-26 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 相對路徑於呼叫當時定案、已知缺陷分流、gate 之已知缺陷紀錄、單一擁有者、已知限制、對標、破壞性變更、測試與指令;其餘類型之分冊見上列〈分檔索引〉 | §1.1 軸、§1.2 缺陷分流表、§1.3 規則、§2.1 token 覆蓋表、§2.2 規則、§3 單一擁有者、§4 已知限制、§4b 對標、§5 破壞性變更紀錄、§6 對應測試與指令、R-PATH-AT-CALL |
| `rulebook_itemsunionbox.md` | itemsUnionBox 之圖形內容(§7 全節) | §7 itemsUnionBox 圖形內容、§7.1 軸與縮減、§7.2 表 C、§7.3 規則、§7.4 已知限制、§7.5 變更紀錄 |
| `rulebook_input_wsemi.md` | 輸入參數之檢測第二輪(改用 wsemi 並收斂)與第三輪(`useSync`、`getOptReader`) | `rulebook_input.md` 原 §5、§6(R-OR-1～R-OR-16);R-OR-17～R-OR-20 |
| `rulebook_port_reserve.md` | 自動換埠 `reserveE2ePorts` 之模組與單一擁有者、規則與測試對照:預約、位移重選、就緒核對、行程表取法、試綁定五種、殺殘留後偵測失敗、`noteOwn`、測試端占用者之回驗 | `rulebook_port.md` 原 §6、§6.1、§6.2,R-01～R-37 |
| `rulebook_port_reserve_space.md` | 自動換埠之輸入空間表、已知限制、改動範圍 → e2e 檔與 R-37 站點全表 | `rulebook_port.md` 原 §6.3、§6.4、§6.5 |
| `rulebook_cdn_wire.md` | 測試不連 CDN 之接線:清單內網址被使用端 route 放走之偵測、本機檔來源與空腳本、`routeLaunch`／`useMocha`、只放行指定回送埠、啟動後鉤子與 `before` 時限、安裝輔助 `install`／`suspendInstall`、並行掛接、`lookup` 之副本 | R-CL-12～R-CL-19 |
| `rulebook_cdn.md` | 測試不連 CDN 之清單、取得、路由、違規與清單產生;對外網址只留來源與路徑 | R-CL-1～R-CL-11、R-CL-URL |

## R-PATH-AT-CALL 相對路徑於呼叫當時定案

- 收路徑之公開函數,相對路徑於檢測之後、任何等待之前轉為絕對路徑,其後之讀寫、方法、計時器、子行程之 `cwd` 與交給使用端函數者只用該值;回傳物件之函數以建立當時為準.唯一實作 `src/pathAtCall.mjs`(`cwdAtCall` 取一次工作目錄,`pathAtCall(p, cwd)` 轉換);全程同步或建立時即以 `path.resolve` 存下者不必改用.
- 先檢測再轉:`path.resolve('')` 即工作目錄,會使空字串變成有效輸入;故 `pathAtCall` 對非字串與空字串原樣交回.已為完整之絕對路徑者原字串交回,交給使用端函數時分隔字元不變.
- 回傳值、對外屬性、訊息與紀錄維持所給之原字串.紀錄另記解析所用之工作目錄(`cwd`),審查與採用據以還原位置.
- 交給使用端函數者為絕對路徑:`writeFile`(`runBaselineCase`、`writeBaselineIfChanged`)、`toCompare`、`spawnFn` 之 `cwd`、`gate.outPath()`(有輸出目錄時).`runBaselineCase` 之 `compareBuf` 與自訂 `match` 例外,收 `pathOf` 之原字串:自訂 `match` 所寫之紀錄須可由 `acceptPendingShots` 之 `root` 重新解析.
- 測試:`unit-pathAtCall` `[PC-01]`～`[PC-17]`,以子行程(`test/tools/pathAtCallChild.mjs`)於甲夾呼叫後立即切到放同名項目之乙夾,斷言結果在甲夾而乙夾不變.

| 站點 | 路徑 | 定案時點 | 等待之來源 |
|---|---|---|---|
| `writeBaselineIfChanged` | `baselinePath`、`outPath` | 呼叫 | `toCompare`、`writeFile` |
| `runBaselineCase` | `pendingDir`、`pathOf` 所回者 | 呼叫 | 案例全程 |
| `assertBaselineMatch` | `baselinePath`、`pendingDir` | 呼叫 | 無(同步);本體 `matchBaselineAt` 收 `runBaselineCase` 呼叫當時之工作目錄 |
| `createBaselineGate` | `E2E_BASELINE_OUT_DIR` | 建立 | 建立至寫檔 |
| `createBaselineCollector` | `pendingDir` | 建立 | 建立至案例末 |
| `reviewPendingShots` | `pendingDir`、`cropDir` | 呼叫 | 並排圖之合成 |
| `acceptPendingShots` | `root`、`pendingDir` | 呼叫 | 審查 |
| `createTempSettings` | `basePath`、`tmpDir` | 建立 | 各方法 |
| `createDirLock` | `lockDir` | 建立 | 各方法、心跳 |
| `createDistGuard` | `root`、`useBuild` 之 `buildDir`(以專案根解析) | 建立 | 各方法 |
| `runIsolatedE2e` | `projRoot`(子行程之 `cwd`) | 呼叫 | `beforeEachFile`、各檔 |
| `createCdnLocal` | `cacheDir`、`manifest`、`sources` | 建立 | 取得、路由 |
| `runShardedE2e`、`reserveE2ePorts`、`createE2ePortClaimer`、`removeE2eInstance` | 各路徑 | 呼叫 | 全程 |
| `compareImageDirs`、`snapshotBaselines`、`findOrphanBaselines`、`diffBaselineSnapshots`、`warnDistStale`、`listDirLinks`、`loadCdnManifest`、`writeBaselineFile` | 各路徑 | 呼叫 | 首次等待前已讀畢,或只收內容 |

其餘公開函數不收路徑.新增收路徑之函數時補本表;`createBaselineGate().finalize()` 之孤兒檢查以 `finalize` 呼叫當時讀 `pathOf`,屬該次呼叫之同步讀取.

## 1. 已知缺陷分流(`src/runBaselineCase.mjs`、`src/createKnownDefect.mjs`)

### 1.1 軸

| 軸 | 取值 |
|---|---|
| mode | `regen`(產製端)、`compare`(比對端) |
| run 結局 | 正常完成;拋 knownDefect 無 shots(整案);拋 knownDefect 帶 shots(部分,合法/多/重疊/少/空/形狀);拋一般錯 |
| 組態 | `stages` 未宣告;宣告無 `defectStages`;宣告且有 `defectStages`;`defectStages` 非法 |
| 掛鉤 | `semantic`/`verify` 通過;拋一般錯;拋不帶 shots 之 knownDefect;拋帶 shots 之 knownDefect |
| 前段比對(compare) | 一致;不符;標準圖缺檔;`compareAll` 彙總 |
| gate | 無;`--names` 篩選;`--write-mode`;`E2E_BASELINE_OUT_DIR` |
| 收尾 | `afterCase` 與關瀏覽器(成功/各種失敗路徑皆恰一次,見 A05b) |
| lang(gate 記錄粒度) | 豁免與產出皆以 token 為單位,不區分語系/案例(any-of,見 B21) |

非完整笛卡兒積,依可達性縮減為下表 A01–A22(regen 無「前段比對」軸;非法 `defectStages` 與 mode 無關;`compareOnly` 另列).

### 1.2 缺陷分流表(表 A)

觸發條件:`run` 拋 `err.knownDefect` 且 `err.shots != null` → 部分已知缺陷;`err.shots` 缺省 → 整案(行為同 1.0.8).

| # | mode | 情境 | 規則 | 測試 |
|---|---|---|---|---|
| A01 | regen | 正常完成(K=S) | 全寫;`defectStages` 不放寬正常路徑之 stages 檢查 | `[A01/A02]` |
| A02 | compare | 正常完成 | 全比 | `[A01/A02]` |
| A03 | regen | 整案缺陷(無 shots) | 不寫、`status:'knownDefect'`、`out.shots=[]`;通知 gate(整案) | `[A03/A04]` |
| A04 | compare | 整案缺陷 | 0 張比對,`onKnownDefect` 後 throw | `[A03/A04]` |
| A05 | regen | 部分缺陷,shots 合法(K∪D=S 且 K∩D=∅) | 前段經 `semantic`/`verify` 後走同一寫檔迴圈;印 `[known-defect] … 未產 [D]`;`status:'knownDefect'`;`out.defectStages=D`;通知 gate(keys=D) | `[A05]` |
| A06 | compare | 同 A05,前段全一致 | 逐張比對全過 → `onKnownDefect` → throw | `[A06]` |
| A07 | compare | 前段一張不符 | 拋比對錯誤(`compareAll` 彙總「共 n/m 張」),**不**呼叫 `onKnownDefect` | `[A07/A08]` |
| A08 | compare | 前段標準圖缺檔 | 拋「標準圖不存在」,不呼叫 `onKnownDefect` | `[A07/A08]` |
| A09 | 兩者 | shots 含 stages 外鍵(多) | 拋圖鍵不符,零寫入,仍關瀏覽器 | `[A09-A13]` |
| A10 | 兩者 | shots∩D≠∅(重疊,壞畫面混入) | 拋圖鍵不符(**不**靜默丟棄) | `[A09-A13]` |
| A11 | 兩者 | S−K−D≠∅(少,缺陷早於預期) | 拋圖鍵不符 | `[A09-A13]` |
| A12 | 兩者 | shots 為空且 D=S | 合法,零寫入,`status:'knownDefect'`(compare:0 張比對後交 `onKnownDefect`) | `[A12]` |
| A12b | 兩者 | shots 為空且未宣告 stages | 與正常路徑一致須 `allowEmpty`,否則拋「未產生任何截圖」(防缺陷發生於第一張之前而被歸為 pending 空轉);已宣告 stages 者由三向核對把關(D 須涵蓋全部 stages) | `[A12b]` |
| A13 | 兩者 | shots 為空且 D⊊S | 拋「少」 | `[A09-A13]` |
| A14 | 兩者 | 帶 shots、stages 未宣告 | 不核對,前段照常處理(compare:前段比對後原樣拋出/交 `onKnownDefect`);`out.defectStages=[]`;接 gate 時缺陷步圖鍵無從豁免(見 B22) | `[A14/A15]` |
| A15 | 兩者 | 帶 shots、stages 已宣告無 D | D=∅ 核對:K 須=S(缺陷於全部截圖後才偵測到),否則拋「少」 | `[A14/A15]` |
| A16 | — | `defectStages` 無 stages/含外鍵/非陣列/含空字串 | 開瀏覽器前拋(launch 呼叫數 0) | `[A16]` |
| A16b | — | `defectStages` 為空陣列 | 等同未給(無缺陷步可豁免,不強制併用 stages) | `[A16b]` |
| A17 | 兩者 | 缺陷路徑中 `semantic`/`verify` 拋一般錯 | 原樣拋,regen 零寫入;`ctx.knownDefect`、`ctx.shots`(前段,正規化後陣列)可供掛鉤分流;`ctx.knownDefect.shots` 為使用者原始形狀,掛鉤一律以 `ctx.shots` 為準 | `[A17]` |
| A17b | 兩者 | 掛鉤重新指定 `ctx.shots` | 與正常路徑一致:其後寫出/比對的是替換後之內容 | `[A17b]` |
| A18 | 兩者 | 缺陷路徑中掛鉤拋**不帶** shots 之 knownDefect | 降級整案,與正常路徑之掛鉤拋整案缺陷一致:不寫;`out.shots`/`ctx.shots` 仍為 run 已取得者;移除部分缺陷專屬之 `out.defectStages`、`ctx.knownDefect` | `[A18]` |
| A18b | 兩者 | 掛鉤(缺陷路徑或正常路徑)或 run 之前階段拋**帶** shots 之 knownDefect | 視同一般錯,訊息載明「帶 shots 之已知缺陷僅能由 run 拋出」與拋出位置(不被誤當部分缺陷) | `[A18b]` |
| A19 | regen | `compareOnly`+部分缺陷 | 照跑掛鉤不寫;`skipped`=前段 | `[A19]` |
| A20 | 兩者 | run 拋一般錯 | 原樣拋 | `[A20]` |
| A21 | regen | gate 篩選/`--write-mode` | 與正常路徑共用 `writeShots`:`--names` 只寫命中者;`missing`/`changed` 之 keep/write 同正常 | `[A21]` |
| A22 | 兩者 | shots 形狀 | 同 run 回傳:`{鍵:Buffer}`、`[{name\|key,buf}]`、單一 Buffer(鍵=案例名)、`{shots,page}`(換頁:其後 `semantic`/`verify`/`afterCase` 收到新 page,與正常路徑一致);非 Buffer 由 `normalizeShots` 拋 | `[A22]` |
| A05b | 兩者 | 收尾軸 | `afterCase` 於部分缺陷之成功/掛鉤失敗/前段不符/`onKnownDefect` 拋出/圖鍵不符皆恰執行一次且在關瀏覽器之後 | `[A05b]` |

### 1.3 規則

- 部分缺陷路徑**只**由 `run` 拋出;`run` 之前(prepare/launch/openPage/beforeRun)、`run` 之後(stages 檢查/`semantic`/`verify`)拋帶 shots 之 knownDefect 一律視同一般錯.
- 三向核對(`stages` 已宣告時):多=K−S、重疊=K∩D、少=S−K−D,任一非空即拋;訊息格式 `已知缺陷時產出之圖鍵與宣告不符: 多 […] 與 defectStages 重疊 […] 少 […]`.
- `defectStages` 必與 `stages` 併用(部分缺陷須以完整宣告核對前段),每鍵 ∈ `stages`,於開瀏覽器前檢查.
- 缺陷路徑與正常路徑共用同一個寫檔迴圈(`writeShots`)與比對迴圈(`compareShots`);**兩份碼即為缺陷**.
- `status` 維持 `'knownDefect'`(不新增狀態,以免破壞使用端 `status==='knownDefect'` 判斷);部分缺陷以 `out.defectStages` 區分——該欄**存在(含空陣列)即部分缺陷**,整案無此欄.
- 部分缺陷路徑與正常路徑之 `page`、`ctx.shots` 處理一致(`adoptPage`;掛鉤後以 `ctx.shots` 為準),不另立一套.

## 2. gate 之已知缺陷紀錄與 token 覆蓋(`src/createBaselineGate.mjs`)

### 2.1 token 覆蓋表(表 B)

`finalize()` 之未命中 = `!produced[ti] && !defectCovered[ti]`;`noteKnownDefect(lang, caseName, {keys, message, ref})` 由 `runBaselineCase` 於缺陷分支自動呼叫(`typeof gate.noteKnownDefect === 'function'` 守門;**僅產製端 `mode:'regen'`**,gate 本為產製端用,compare 端不通知).

| # | `--names` 命中 / run 結局 | 規則 | 測試 |
|---|---|---|---|
| B01 | 無 `--names`(全跑) | 只記錄、印摘要,不影響判定 | `[B01]` |
| B02 | 正常案例,正常產出 | 通過(不變) | 既有+`[B13]` |
| B03 | ④(未宣告 stages)案例,圖鍵拼錯 | 仍由 `finalize` 拋,同批有缺陷案例亦然 | `[B03/B04]` |
| B04 | 宣告 stages 案例,圖鍵拼錯 | 構造時拋(不變) | `[B03/B04]` |
| B05 | 整案缺陷案例鍵/邊界前綴 | `keys=null` 覆蓋該案被選中之全部 token → 通過;摘要「整案」 | `[B05/B06]` |
| B06 | 整案缺陷案例之階段圖鍵 | 同上 | `[B05/B06]` |
| B07 | 部分缺陷案例鍵 | 前段已產 → 通過;摘要列缺陷步 | `[B07-B09]` |
| B08 | 部分缺陷案例之前段圖鍵 | 前段已產 → 通過 | `[B07-B09]` |
| B09 | 部分缺陷案例之缺陷步圖鍵 | `keys=D` 以 `matchTokens` 覆蓋命中該鍵之 token → 通過;摘要列該鍵 | `[B07-B09]` |
| B10 | 前段 token 本身未被產出 | 仍列為未命中(缺陷步豁免不及於前段) | `[B10]` |
| B11 | 缺陷已修復,點名缺陷步圖鍵 | run 走完 → 正常寫出;無缺陷紀錄、無摘要 | `[B11]` |
| B12 | token 選中缺陷案例但案例未執行 | 仍拋(只有實際記下缺陷者才豁免) | `[B12]` |
| B13 | 混合:缺陷案例 token+正常案例 token | 缺陷 token 豁免;正常案例未產 → 只列正常那個 | `[B13]` |
| B14 | 命中 compareOnly 案例 | 構造時拋(不變) | 既有 |
| B15 | ④token 且該案整案缺陷(未宣告 stages) | **已知限制**:不拋,摘要仍列該案 | `[B15]` |
| B16 | 孤兒圖與缺陷紀錄並存 | 孤兒仍拋,摘要先印;缺陷步舊凍結圖屬宣告 stages,不算孤兒 | `[B16]` |
| B17 | `--langs` 限縮 | 與缺陷紀錄無交集(語系過濾在構造期) | 既有語系測試 |
| B18 | 前段 token 配 `--write-mode missing`,檔已存在 | keep 仍算已產出(`noteProduced` 在 `decideWrite` 之前) | `[B18]` |
| B19 | `noteKnownDefect` 之 `keys` 型別 | 僅省略/`undefined`/`null`(整案)或圖鍵字串陣列(含空陣列)合法;其餘拋錯且不留紀錄(不把部分豁免擴大成整案) | `[B19]` |
| B20 | `finalize` 回傳 | 為獨立快照(`keys` 亦複製);輸入端 `keys` 亦於記錄時複製 | `[B20]` |
| B21 | 無語系前綴之 token 選中多語系/多案例 | **已知限制**:豁免與產出皆以 token 為單位(any-of),任一目標已產出或記缺陷即視為命中;帶語系前綴者各自獨立.與既有 `noteProduced` 同語意,非本次引入 | `[B21]` |
| B22 | 部分缺陷 + 未宣告 stages(經 `runBaselineCase`) | 前段 token 已產出而通過;點名缺陷步圖鍵(④)無法判定為缺陷,仍由 `finalize` 以未產出拋(與 B15 整案缺陷之寬鬆不同:前段已產出,缺漏的 token 較可能是拼錯);摘要註明「未列缺陷步圖鍵」 | `[B22]` |

### 2.2 規則

- `noteKnownDefect`:`keys` 三態——省略≡`null`(整案未產,豁免該案被選中之全部 token)、`[]`(部分缺陷但無缺陷步圖鍵可豁免,不覆蓋任何 token)、`[k…]`(僅豁免命中該鍵之 token);其餘型別拋錯.`filtered` 為假時只記錄.
- `finalize()`:有紀錄時先以 `log`(預設 `console.log`,傳 `null` 靜默)印摘要,再判未命中/孤兒;回傳 `{ knownDefects: [{lang,name,keys,message,ref}] }`(獨立快照;有問題時拋錯,不回傳).無冪等保證:每次呼叫皆重印摘要(設計如此,`finalize` 本只在全部案例跑完後呼叫一次).
- `describe()` 於跑案例前呼叫,不含缺陷紀錄;摘要一律在 `finalize`.

## 3. 單一擁有者

| 事項 | 唯一擁有者 | 說明 |
|---|---|---|
| 產製端寫檔迴圈(`shouldWrite → noteProduced → decideWrite → outPath → writeFile`、`[skip]/[keep]/[write]` 日誌) | `runBaselineCase` 之 `writeShots` | 正常與缺陷路徑共用 |
| 比對端逐張比對(含 `compareAll` 彙總) | `runBaselineCase` 之 `compareShots` | 同上 |
| 缺陷步圖鍵之宣告 | `runBaselineCase` 之 `defectStages`(對照 `stages`) | gate 的 `cases` 不另宣告缺陷步(缺陷是執行期性質) |
| 「哪些圖鍵因已知缺陷未產」之紀錄 | `gate.noteKnownDefect` | 由 `runBaselineCase` 自動呼叫;自寫包裝須自行呼叫 |
| 圖鍵三向核對 | `runBaselineCase`(部分缺陷路徑) | 正常路徑之 stages 檢查維持 K=S |
| 浮層框線外之圖形內容判定(svg 圖形、canvas 像素、宣告區) | `itemsUnionBox` 之頁內 `graphicAt`(及 `nearestOutside` 內之圖形掃描) | 舊規則 `legacyContentAt` 不動;兩者逐邊取較近者,退入規則兩套(見 §7.3) |

## 4. 已知限制

- B15:未宣告 `stages` 之案例整案缺陷時,④前綴 token(含拼錯者)無法驗證圖鍵,不拋;缺陷案例一律宣告 `stages`.
- B21:`produced`／`defectCovered` 皆為 token 層級(any-of):無語系前綴之 token 選中多語系/多案例時,任一目標已產出或記缺陷即視為命中,**其餘目標若根本未被執行不會被個別追蹤**(1.0.8 起 `noteProduced` 即如此,本次延伸至缺陷紀錄).要逐目標嚴格者,`--names` 項目帶 `<語系>-` 前綴並逐案點名;若日後要改為逐目標追蹤,屬 `finalize` 判定語意變更,須另案評估對既有使用者之影響.
- B22:部分缺陷 + 未宣告 `stages` 時缺陷步無從豁免(`out.defectStages=[]`,摘要註明未列缺陷步圖鍵);要豁免請宣告 `stages` 與 `defectStages`.
- 缺陷步之既有凍結標準圖(缺陷引入前產出者)保留於目錄、不再比對、不算孤兒(屬宣告 stages),修復後首次比對若失敗,依技能 §7.9 以差異範圍判定是否重產;套件不對其給提示.
- 缺陷為執行期動態判定、無到期日:缺陷清單(spec〈已知落差〉)須人工追蹤,套件只負責「修好後自動回到正常路徑」(B11).
- gate 的缺陷紀錄僅 `mode:'regen'` 由 `runBaselineCase` 通知;compare 端不傳 gate(gate 為產製端用).
- `defectStages` 必與 `stages` 併用;未宣告 `stages` 之案例不支援缺陷步豁免(整案缺陷不受影響).
- `semantic`/`verify` 自身拋未帶 shots 之 knownDefect 維持整案(不使用 `ctx.shots`).
- 提出方(使用端)自寫包裝 `runCase` 未核對(審計時無法讀取);其遷移須改用套件並刪除包裝,掛鉤須以 `ctx.knownDefect` 分流.
- `itemsUnionBox` 圖形內容之已知限制 L1–L12 見 §7.4(框線四角 6×6、shadow DOM、`<use>`/`<image>`/marker、mask/filter、漸層透明段、巢狀 svg 視埠、pointer-events:none 之遮蓋、含旋轉翻轉變換之 canvas、WebGL/跨域/img/video、均勻大色塊、absolute 浮層、iframe).

## 4b. 對標(同類工具對「部分失敗保留已通過步驟」之慣例)

- Playwright Test：`test.skip()`／`test.fixme()` 為靜態宣告或執行中整測試停止、`step.skip()` 僅停止該步驟、soft assertion 繼續執行但先前失敗仍使測試失敗；jest-image-snapshot 於每次 matcher 呼叫時當下處理圖像並計數 added／updated／matched／unmatched.二者皆無「因已知缺陷未產圖」之分類或 gate 豁免(本審查者所引官方文件，未另行實測).
- 本設計取捨：①缺陷為執行期動態判定(修好即自動回正常路徑，優於靜態 skip；代價是無到期日)；②先收集 shots、過 `semantic`/`verify` 後才逐張處理(與逐步即時斷言時機不同；沿用本管線「全部斷言通過才寫檔」)；③前段不符就讓測試紅(不以 pending 掩蓋)，與 soft assertion 之「先前失敗仍使測試失敗」同向.

## 5. 破壞性變更紀錄

- **2026-12-20(issue #368)`itemsUnionBox` 可見邊界**:無 API 不相容變更;無框之按鈕與表單控制項改量可見內容,屬會動使用端標準圖像素之框幾何類變更.見 `sgud/rule/rulebook_boundary.md` §5.
- **2026-10-30(使用端之回饋,埠之監聽者查詢改委由 wsemi 1.9.32)**:不動標準圖像素.①`listenerPids`／`killPortListeners` 之 `opt.exec` 由 execSync 形改為 spawnSync 形 `(prog, args, { src, timeout, maxBuffer })=>{status,stdout,error}`(`killPortListeners` 之 `exec` 查詢與下殺共用);②移除 `parseListenerPids`(模組、入口鍵、測試); ③`[]` 語意收緊為「已確認無人」,`null` 涵蓋更多失敗; ④新增選項 `listenerPids` 之 `timeout`／`useBoth`／`onTrace`、`killPortListeners` 之 `timeout`(查詢固定 `useBoth:true`); ⑤新增依賴 `wsemi`.規則與測試對照見 `sgud/rule/rulebook_port.md`;README §5 Breaking changes.
- **2026-10-20(issue #6)`itemsUnionBox` 圖形內容**:無 API 不相容變更;`graphics` 預設開啟屬會動使用端標準圖像素之框幾何類變更(§7.5),`graphics:false` 為逃生口.本節以下三點為 issue #4/#5 之紀錄.
- 無破壞性變更.**唯一語意變更**:`createKnownDefect(msg, { shots })` 於 1.0.8 靜默忽略 `shots`,此後生效(帶 shots 而無 `defectStages` 時,`stages` 已宣告者以 D=∅ 核對,不完整即大聲失敗).
- 行為補充(非破壞):`gate.finalize()` 回傳值由 undefined 改為 `{ knownDefects }`;有缺陷紀錄時多印摘要;`createBaselineGate` 新選項 `log`;整案缺陷 + `--names` 之離開碼由 1 改 0.
- 未帶新參數者:`runBaselineCase` 之日誌、`out` 欄位集合、`status`、`onKnownDefect` 時序不變.不動標準圖像素、框幾何、截圖序列、launch 旗標,使用端不需重產.

## 6. 對應測試與指令

- `test/unit-runBaselineCase.test.mjs` 之 `describe('runBaselineCase 部分已知缺陷…')`:表 A(測試標題前綴 `[A..]` 對應列號).
- `test/unit-baselineGate.test.mjs` 之 `describe('createBaselineGate 已知缺陷紀錄…')`:表 B(前綴 `[B..]`).
- `test/e2e-itemsUnionBoxGraphics.test.mjs`:表 C(§7.2;前綴 `[ID]`,真 Chromium,語意/幾何斷言,無標準圖).單檔自編 `npx mocha test/e2e-itemsUnionBoxGraphics.test.mjs --no-parallel --timeout 180000`;既有 `test/e2e-captureEquivalence.test.mjs` 之 `itemsUnionBox` 7 條為舊規則之契約,須維持全綠.
  - **夾具幾何不寫死字型相依之值**(2026-11-21 使用端之回饋):浮層之高由文字行高(`line-height:normal`)決定,行高依瀏覽器為 generic 字族所選之字型而定,該字型又隨瀏覽器之應用程式語系(`navigator.language`)而變——Chromium 156 於 zh-TW 之 Windows 繼承系統語系(微軟正黑體,浮層下緣 216),Chromium 159 之 headless shell 預設 en-US(Arial,下緣 210).故浮層下緣 `POP_BOTTOM` 於 `before` 以頁面實量取得(前提斷言:整數像素),凡與下緣相關之位置一律寫 `POP_BOTTOM ± 間距`;另含文字之結構(`[H01]`、`[J02]` 之面板)以前提斷言其下緣 = `POP_BOTTOM`,`[K14]` 之面板底自量.寫死者在字型改變時多數**不轉紅而空轉**(線落到框線帶外,「退入」之斷言照樣成立),只有少數轉紅.
  - **鑑別力之自檢**:以 `git archive` 取 `src` 至 `./tmp/`,把 `itemsUnionBox` 之 `graphics` 預設改 `false`,對該副本跑本檔——須有 54 條轉紅(即表 C 之「紅」格類;2026-11-21 於 Chromium 156、159 皆 54 條,同一組).少於此數即有格類空轉,先查夾具幾何.
- 改動範圍 → e2e 檔:`src/itemsUnionBox.mjs` → `e2e-itemsUnionBoxGraphics`、`e2e-captureEquivalence`、`e2e-itemsUnionBoxBoundary`(`sgud/rule/rulebook_boundary.md`);本檔之夾具或 `src/launchBrowser.mjs`／`src/chromiumLaunchArgs.mjs`(影響字型與版面)→ 同上兩檔＋全部 e2e 檔.
- 全套:經主控之安靜執行器 `quiet-run`(加 `--lock`)執行 `npm test`(`mocha --no-parallel "test/*.test.mjs" --timeout 180000`);單檔自編 `npx mocha test/unit-runBaselineCase.test.mjs test/unit-baselineGate.test.mjs --no-parallel --timeout 60000`.
- lint:`npx eslint --ext .mjs src tools test` 須 0 error.
- `test/unit-procPrimitives.test.mjs` 之 `listenerPids`／`killPortListeners`(前綴 `[LP*]`、`[KP*]`、`[RP*]`)對應 `sgud/rule/rulebook_port.md`;單檔自編(經 `quiet-run --lock`)`npx mocha --no-parallel test/unit-procPrimitives.test.mjs --timeout 180000`(`[R*]` 用固定埠 19050、19051,須空閒).
- 使用端視角:`npm pack` 後安裝至 `./tmp` 假專案深層引用實跑(見 `sgud/proc/process.md`「改動 src/ 之驗證範圍」).
