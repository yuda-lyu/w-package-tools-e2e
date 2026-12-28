# 規則帳本: 埠之監聽者查詢與處置(`listenerPids`、`killPortListeners`)

本檔為 `sgud/rule/rulebook.md` 之分檔(類型: port 政策原語).編列依據: 主控 opensrcOper 2026-10-30 之使用端之回饋(系統回報 TCP 連線狀態值錯誤, netstat 不可信; wsemi 1.9.32 新增 `execProcessPortPids(Sync)`; 見 `sgud/exp/experience.md`「Windows 11 26300 之 netstat 不可信」).

## 1. 規則

| 編號 | 規則 | 實作 | 測試 |
|---|---|---|---|
| P-01 | `listenerPids` 委由 wsemi `execProcessPortPids`(`useSync: true`) 查詢, 本套件不自行解析 netstat／lsof 文字; 判定不依狀態欄 | `src/listenerPids.mjs` | `[LP01]`～`[LP05]` |
| P-02 | 回傳契約: PID **字串**陣列(去重、由小到大); `[]` 只代表已確認無人; 查詢失敗(含 port 不合法)回 `null`, 絕不以 `[]` 表失敗 | 同上 | `[LP07]`、`[LP08]`、`[LP14]`、`[LP15]` |
| P-03 | Windows: netstat 漏列時由 `Get-NetTCPConnection -LocalPort` 確認; netstat 失敗亦轉查 | wsemi | `[LP06]`、`[LP09]`(夾具) + `[RP01]`(本機真實) |
| P-04 | 對外連線之狀態被錯置為 LISTENING 不得判為監聽; 監聽列之狀態被錯置(FIN_WAIT_1)仍判為監聽 | wsemi | `[LP04]`、`[LP05]`、`[KP05]` |
| P-05 | `useBoth`／`timeout`／`onTrace`／`exec`／`platform` 逐項透傳至 wsemi; 未傳 `useBoth` 時 netstat 有列即不再查 PowerShell | `src/listenerPids.mjs` | `[LP10]`～`[LP13]`(M03～M07 變異) |
| P-06 | `killPortListeners` 查詢固定傳 `useBoth: true`(殺行程要完整集合), 不可由呼叫端關閉 | `src/killPortListeners.mjs` | `[KP01]`、`[KP02]`(M08、M09 變異) |
| P-07 | 查詢失敗(`pids === null`)一律不下殺, 回 `{ pids: null, killed: [] }`; 無人不下殺; `exclude`(預設本行程)內之 PID 不殺 | 同上 | `[KP03]`、`[KP04]`、`[KP06]` |
| P-08 | 下殺成功之判準: 執行函數回傳物件、無 `error`、`status === 0`; 其餘(含拋錯、非物件、`status≠0`)不列 `killed` 且不拋錯, 是否釋放由呼叫端回驗(下殺前之核對見 P-12) | 同上 | `[KP08]`(M11、M17、M18 變異) |
| P-09 | `opt.exec` 為 spawnSync 形 `(prog, args, { src, timeout, maxBuffer }) => { status, stdout, error }`, `killPortListeners` 之 `exec` 查詢、取行程表(`src` 為 `powershell` 或 `ps`)與下殺共用; 預設執行函數不經 shell、隱藏視窗、stdin 不開、帶逾時 | 同上 | `[KP07]`、`[KP08]`、`[RP04]`(攔截 `spawnSync` 驗選項; M19～M21 變異) |
| P-10 | `timeout`: 非正數／非數字為 10000, 小數進位(spawnSync 之 `timeout` 須為整數), 同時用於查詢與下殺 | 同上 | `[KP09]`(M22、M23 變異) |
| P-11 | 本套件不匯出 netstat／lsof 文字解析器(`parseListenerPids` 已於 2026-10-30 移除), 下游不得再自行解析 | — | `unit-WPackageToolsE2e`(入口目錄列舉守門) |
| P-12 | **依 PID 下殺前比對起始時間**(2026-12-24): `killPortListeners` 查得監聽者後即取行程表記下各 PID 之起始時間(起始晚於查詢開始時刻者視為已換人); 每個目標於下殺前再取一次行程表, PID 仍在且起始時間完全相同才殺. 不符、已不在、起始時間不明、核對當下查不到者不殺、不列入 `killed`; 判定用之行程表取不到者視同查詢失敗(`{ pids: null, killed: [] }`). 無人監聽或全在 `exclude` 內者不查行程表. 核對之唯一實作為 `killIfSame`, `reapShardProcesses` 之非 Windows 分支共用. 盤點(以 PID 下殺之站點, `Grep "execProcessKillPid\|kill -9\|killIfSame" src`): 已套上列二處; `killOwnTree`、`runIsolatedE2e` 之逾時終止為刻意不套(持有之子行程尚未 exit, 其 PID 不會被回收); `reapShardProcesses` 之 Windows 分支於同一 handle 上比對(`rulebook_shard.md` S-V7) | `src/killPortListeners.mjs`、`src/reapShardProcesses.mjs` 之 `killIfSame` | `[KP16]`～`[KP19]`、`[S-V14d]`、`[RP04]`(真實子程序) |

## 2. 輸入空間表(Windows 路徑)

軸: netstat 結果 × PowerShell 結果 × `useBoth`; 每格之預期與測試.

| netstat | PowerShell | useBoth | 預期 | 測試 |
|---|---|---|---|---|
| 有列 | (不查) | false | 回 netstat 之 PID | `[LP01]`、`[LP03]`、`[LP04]`、`[LP10]` |
| 有列 | 有列(他 PID) | true | 聯集 | `[LP10]`、`[KP02]` |
| 有列 | 查無 | true | 保留 netstat 之列 | wsemi D20(本套件未重複) |
| 有列 | 失敗 | true | `null` | `[LP11]`、`[KP06]` |
| 查無／整列缺漏／對外連線錯置 | 有列 | 任 | 回 PowerShell 之 PID | `[LP06]`、`[RP01]` |
| 查無／整列缺漏／對外連線錯置 | 查無 | 任 | `[]` | `[LP05]`、`[LP07]`、`[KP04]`、`[KP05]` |
| 查無／整列缺漏 | 失敗(ENOENT／逾時／離開碼非 0／無標記／拋錯／非物件) | 任 | `null` | `[LP08]` |
| 失敗(ENOENT／逾時／拋錯) | 有列 | 任 | 回 PowerShell 之 PID | `[LP09]` |
| 失敗 | 失敗 | 任 | `null` | `[LP08]`、`[KP06]` |
| 空輸出 | 查無 | 任 | `[]`(空輸出視為無法解析而轉查, 由 PowerShell 確認) | `[LP07]` |

非 Windows: lsof 有輸出／離開碼 1／離開碼其他／ENOENT／拋錯 → `[LP15]`、`[KP07]`.

## 3. 已知限制

- Linux／macOS 之 lsof 非 root 時看不到他人帳號之程序, 此時 `[]` 不代表他人帳號無人監聽(wsemi Q1, 待主控裁示); 本機為 Windows, lsof 路徑只以注入夾具驗證, 真機未跑.
- 本機真實案(`[RP01]`～`[RP04]`)只在 Windows 保證必過; 非 Windows 且 lsof 不可用時 `this.skip()`.
- PowerShell 固定輸出之格式屬 wsemi 內部(`test/tools/portPidsFake.mjs`), wsemi 改版時須同步.
- `killOwnTree` 之 `opt.exec` 仍為 execSync 形, 與 `killPortListeners` 不一致(本輪未改, 可另案統一).
- P-12 之核對與下殺為兩個操作, 其間仍有極短空隙(wsemi `execProcessKillPid` 只收 PID, 不核對起始時間; 已列回饋); Linux 之 `ps` 起始時間只到秒, 同一秒內換人者分不出. Windows 每次取行程表約 1 秒, 每個目標多一次查詢. 沒有 `ps` 之環境一律視同查詢失敗, 不下殺.
- 變異 M24(下殺不用注入之 `exec`)刻意不做, 見 `sgud/exp/experience.md`.

## 4. 下游(依 wsemi 報告 `run01-修正報告.md` §6)

| 站點 | 須做 |
|---|---|
| w-web-task `test/tools/harnessProc.mjs`(經 `e2eLib.mjs` 轉出本套件) | 升版後生效; `spawnOwn` 之 `isOwnedBy(listenerPids(port), child.pid)` 宜改傳 `{ useBoth: true }` |
| w-web-task `test/unit-harnessProc.test.mjs` | 刪除 `parseListenerPids` 之案; `listenerPids`／`killPortListeners` 之替身改 spawnSync 形 |
| w-web-api、w-web-perm、w-web-sso `test/tools/e2eLib.mjs` | 若轉出 `parseListenerPids` 須移除該行 |

## 5. 變更紀錄

- 2026-12-29(pe1841): R-11 之登記改於取值成功時; 保留後被他人占用之守門於收回自建行程後仍有效, 見 `rulebook_ready.md` R-SM-4.
- 2026-12-28(pe1770): `checkPortFree`、`waitPortsFree` 之參數檢核見 `rulebook_input.md` R-PF-1; `createServiceManager` 之收尾與次序見 `rulebook_ready.md` R-SM-1～R-SM-3.
- 2026-12-24: 新增 P-12(下殺前比對起始時間); 對應 README §5 之 2026-12-24 條.
- 2026-10-30(使用端之回饋): 初編; 對應 README §5 Breaking changes.
- 2026-11-05(使用端之回饋): 新增 §6 自動換埠(`reserveE2ePorts`); 對應 README §2.12、§5.
- 2026-11-05(使用端之回饋): §6 新增 R-15～R-24(就緒核對、`restart` 查不到不續行、`reselect` 用盡之訊息、查埠逾時、行程表改 OS API、查無監聽者之訊息); 對應 README §2.4、§2.12、§5.
- 2026-11-05(使用端之回饋): §6 新增 R-26(試綁定第 5 種, `ipv6Only` 之 `::`)、R-27(殺殘留後等待釋放時偵測失敗不當成可用)及其兩張輸入空間表; 移除「`ipv6Only` 之 `::` 偵測不到」之限制; 新增首次偵測失敗仍 fail-open 之限制; 對應 README §2.12、§5.
- 2026-11-27(使用端之回饋): §6 新增 R-28～R-36(`noteOwn` 之完成觀察點: 回傳 Promise、結果理由、取樣失敗有界重試、合併取樣、`onTrace` 事件、`opt.tableAsync` 文件化為正式注入點、寫預約檔只寫本持有鏈、不阻擋行程結束、`createServiceManager` 之 `own-noted`)與 `noteOwn` 結果之輸入空間表; 修訂 R-13、PR71; 對應 README §2.12、§5.
- 2026-12-12(使用端之回饋): §6 新增 R-37(測試端占用者之回驗與就緒輪詢不經全域連線池: `test/tools/httpGetJson.mjs`; `[SA21]` 負載下 `ECONNRESET` 之根因證明與修正)與 §6.5 站點全表; 只動測試輔助與測試, `src/` 與 README 無對應變更(測試內部事項).

## 6. 自動換埠(`reserveE2ePorts`; 2026-11-05 使用端之回饋)

編列依據: 跨套件規格〈e2e埠與多套件同跑〉(主控規格庫, E1～E8)、主控 使用端之回饋 派工. 測試: `test/unit-reserveE2ePorts.test.mjs`(注入; `[PR*]`)、`test/api-reserveE2ePorts.test.mjs`(真實監聽行程; `[RA*]`)、`test/e2e-portInImage.test.mjs`(真 Chromium; `[PI*]`)、`test/api-shardE2e.test.mjs`(與多開; `[S-A*]`).

### 6.1 模組與單一擁有者

| 事項 | 唯一擁有者 |
|---|---|
| 埠解析(基準埠＋位移) | `resolveE2ePort`(不重造); 自動換埠只寫 `E2E_PORT_OFFSET`、`E2E_PORT_HOLD` |
| 預約與實際綁定驗證(單開、多開共用) | `createE2ePortClaimer`(`src/reserveE2ePorts.mjs`) |
| 選定位移、重選、baseOnly 等待 | `reserveE2ePorts` |
| 實際綁定檢查(4 個位址) | `checkPortFree`(`src/checkPortFree.mjs`; 同步呼叫走子行程 `tools/portProbe.mjs`) |
| 下殺判定 | `reapShardProcesses`(`src/reapShardProcesses.mjs`; 只 `identity`、`chain`) |

### 6.2 規則與測試對照

| 編號 | 規則(規格句) | 實作 | 測試 |
|---|---|---|---|
| R-01 | E1: 沒有占用時為基準埠, `E2E_PORT_OFFSET` 維持未設, 只偵測一次 | `reserveE2ePorts` | `[PR01]`、`[PR01b]`、`[RA3]` |
| R-02 | E2、E3: 任一埠被占用即整組移位, 對應關係不變, 寫入位移供 `resolveE2ePort`、子行程取得 | 同上 | `[PR02]`、`[PR03]`、`[RA1]` ×3 位址 |
| R-03 | E4: 占用者一律不殺; 例外只有同一專案之殘留預約所記、身分完全相符者 | `tryOffset`、`reapShardProcesses` | `[PR06]`、`[PR14]`、`[PR15]`、`[PR15c]`、`[RA1]`、`[RA4]`、`[RA4b]`、`[RA6]` |
| R-04 | E5: 重選上限內失敗即停, 訊息寫明誰占用(PID 與映像名, 不取命令列); 不留預約、不改環境變數 | `select` | `[PR04]`、`[PR04b]`、`[RA6]` |
| R-05 | E5: 保留後被未導入者占走: 管理器拋錯, 不沿用、不下殺; 行程內自行監聽者以 `reselect` 重選 | `createServiceManager.ensure`、`reselect` | `[PR80]`、`[PR81]`、`[PR40]`、`[PR41]`、`[RA8]` |
| R-06 | E6: 實際埠印入輸出(`[e2e-port]`), 略過之埠列出占用者 | `printOutcome` | `[PR01]`、`[PR02]`、`[RA1]` |
| R-07 | E7: `baseOnly` 只用基準埠, 被占用時等待不換埠; 逾時拋 `E2E_PORT_BASE_BUSY`; `assertE2eBasePort` 擋位移實例; 比對端覆蓋有實測 | `reserveE2ePorts`、`assertE2eBasePort` | `[PR50]`～`[PR54]`、`[RA7]`、`[RA7b]`、`[PI1]`～`[PI4]` |
| R-08 | 競爭: 每埠一檔, 排他建立, 由小到大取; 被預約之埠不做實際綁定; 取不齊全部撤回 | `claimPort`、`tryOffset` | `[PR10]`～`[PR13]`、`[RA2]`、`[RA2b]`、evidence `stress-*.json` |
| R-09 | 預約殘留: PID 不存在、或 PID 存在而起始時間差逾 60 秒(PID 回收)為已死, 回收在守衛內; 行程表取不到視為仍在; 不可讀 60 秒內視為仍在; 守衛(`.takeover`)之釋放只刪內容仍為自己所寫者(停頓逾 60 秒而被他行程換掉者不刪; 核對與刪除之間之極短空隙同 `rulebook_shard.md` §4) | `holderAlive`、`judgeHolder`、`reclaim`、`lockFileKit` 之 `removeOwnLockFile` | `[PR14]`、`[PR14b]`、`[PR16]`、`[PR17]`、`[PR17b]`、`[RA4]`、`[S-A7]` |
| R-10 | 與多開: 已設 `E2E_PORT_OFFSET` 不換埠(`pinned`); `E2E_PORT_HOLD` 沿用(`inherited`); 多開配發走同一預約, 互相避開 | `reserveE2ePorts`、`runShardedE2e` | `[PR30]`～`[PR33]`、`[RA9]`、`[S-A4]`、`[S-A5]`、`[S-A6]` |
| R-11 | 誤用即拋錯: 保留前已呼叫 `resolveE2ePort`／`createServiceManager`(否則換埠時常數過期); 不合法之基準埠或位移. `resolveE2ePort` 只在回傳實際埠時登記為已取值(單一出口 `done`), 拋錯者不登記: 修正環境變數後仍可保留(2026-12-29) | `reserveE2ePorts`、`resolveE2ePort` | `[RA5]`、`[PR32]`、`[PR60]`; `unit-inputChecks` `[IC34]`、`[IC50]` |
| R-12 | 已導入時管理器: restart 只殺身分已確認之監聽者, 其餘拋錯; 服務就緒前結束立即拋錯; 就緒後記入預約. 未導入者完全不變 | `createServiceManager` | `[PR82]`～`[PR84]`、`unit-serviceManager`(不動) |
| R-13 | `noteOwn` 背景取樣不阻塞測試、不重疊, 只記存活者與其子孫之真實起始時間; `killOwnListeners` 只殺該埠之監聽者(完成之觀察點與重試見 R-28～R-35) | `makeHandle` | `[PR70]`～`[PR74]`、`[PR73b]` |
| R-14 | 選項非預期值用預設(K3); 登錄目錄不可建立時警告並只靠實際綁定; 偵測子行程失敗時警告並照預約繼續 | `reserveE2ePorts`、`createE2ePortClaimer` | `[PR62]`、`[PR19]`、`[PR20]` |
| R-15 | 就緒核對: 自建之服務(`ensure` 之 spawn 與 `restart`)於就緒探測通過後, 該埠之**每個**監聽者須為 spawn 回傳之行程或其存活子孫才放行, 之後才 `noteOwn`; 不分是否導入 `reserveE2ePorts` | `verifyDef`、`verifyReady`(`src/createServiceManager.mjs`)、`judgePortOwner`(`src/reapShardProcesses.mjs`) | `[SU01]`～`[SU13]`、`[SU20]`、`[SU29]`、`[SA4]`～`[SA7]` |
| R-16 | 核對不符(他人、查無監聽者): 重試共 3 次仍不符即拋 `E2E_PORT_NOT_OWN`, 寫明埠與占用者, 只收自建, **不下殺占用者**; 涵蓋「偵測與綁定之間被搶走」與靜默改埠 | 同上 | `[SU21]`、`[SU22]`、`[SU22b]`、`[SU25]`～`[SU27]`、`[SU30]`、`[SU31]`、`[SA1]` ×4 位址、`[SA2]`、`[SA10]`; 真實 vue-cli 見 使用端之回饋 報告 |
| R-17 | 核對查詢失敗(`null`): 重試共 3 次仍查不到拋 `E2E_PORT_OWNER_UNKNOWN`, 不當成無人或自己人, 只收自建 | 同上 | `[SU10]`、`[SU11]`、`[SU23]`、`[SU24]`、`[SU24b]`、`[SA11]`、`[SA12]` |
| R-18 | 沿用既有服務(未 spawn)不核對: `pinned`、`inherited`、未導入者之語意照舊 | `ensure` | `[SU28]`、`[SA9]` |
| R-19 | `restart` 查不到監聽者(`pids:null`、`tableOk:false`)時重試共 3 次, 仍查不到即拋錯不續行, 不 spawn; 查得到且為他人則立即拋錯不重試; `tableOk:false` 不得說成他人占用 | `killForeign`(`src/createServiceManager.mjs`)、`killOwnListeners`(`src/reserveE2ePorts.mjs`) | `[SU40]`～`[SU45]`、`[SU54]`、`[SA20]`、`[SA21]` ×4 位址 |
| R-20 | `reselect` 用盡: 訊息與 `err.trigger` 含觸發本次重選之埠(組內全部)與占用者、原因; 重選成功不多查一次 | `s.reselect` | `[SU50]`～`[SU53]`、`[SA30]` ×4 位址 |
| R-21 | 查埠逾時: 查埠一律用 `PORT_QUERY_TIMEOUT_MS`(`src/listenerPids.mjs`), 不寫死字面值 | `describePortOwners`、`judgePortOwner`、`killOwnListeners`、`runShardedE2e` | `[SU12]`、`[SU14]`、`[SU15]`、`[SU54]` |
| R-22 | 就緒逾時: 已導入者之訊息寫明該埠占用者(非 HTTP 占用者使探測一直不通時查得到是誰) | `waitReady` | `[SU33]`、`[SA3]` |
| R-23 | 行程表: 一律委由 wsemi `execProcessList`(同步形帶 `useSync: true`, 非同步者不帶; 2026-12-21 第二輪 使用端之回饋 起, 本套件不再自備查詢腳本——原 `PS_TABLE` 已移除): Windows 優先 `NtQuerySystemInformation`(Reflection.Emit, 不編譯 C#), 不可用或自我核對(本行程之映像名與起始時間)不符退回 `Get-CimInstance`(32 位元 PowerShell 一律走 CIM), 其他平台 `ps`; 本套件只改欄名(`name`→`image`)、濾除起始時間不明之列、空表回 `null`、任一列無法解析整體回 `null`; 列依 PID 由小到大; 輸出欄位與語意不變: 實機 285 列(舊 284)共同 282 個 PID、欄位 0 差異; 下殺判準不變. 差異: POSIX 起始時間以 GMT 解析(秒級; 舊為本地時間)、macOS `comm` 取基底名、`opt.exec` 非函數退回預設、注入形之 `src` 由 `'table'` 改為 `'powershell'`／`'ps'`(測試以 PowerShell 命令內之 `WSEMI-PROCLIST` 記號辨識取表呼叫, `test/tools/procTableFake.mjs` 之 `isTableCall`); 非同步取表(`reserveE2ePorts.tableAsync`)用自備之 unref 計時器版 exec(wsemi 預設計時器未 unref, 會使行程無法結束) | `queryProcessRows`、`toProcessTable`、`listProcessTable`(`src/reapShardProcesses.mjs`)、`tableAsync`(`src/reserveE2ePorts.mjs`) | `[PT1]`～`[PT8]`(`api-procTable`: 真實行程表與獨立舊查法 Get-CimInstance 對照; 退回路徑與 x86 以假 exec 注入; `[PT6b]`)、`unit-shardProcIdentity`、`unit-serviceOwner`、`unit-reserveE2ePorts` |
| R-24 | 「查無監聽者」之訊息寫實際成因(僅綁定未監聽之 socket、保留埠), 不寫 TIME_WAIT 為成因; 判定不放寬 | `MSG_NO_LISTENER` | `[SU09]`、`[SA31]` |
| R-25 | 新選項依 K3: `verifyOwner`、`exec` 非函數、`ownerRetryMs` 非有效非負數視為未給; 重試迴圈提供 `onTrace`(`owner-check`、`restart-query`; 同步、凍結、拋錯忽略; 規格〈計時器相關函數之觀察回調與測試〉) | `createServiceManager` | `[SU37]`、`[SU38]`、`[SU41b]` |
| R-26 | 試綁定五種, 依序 `127.0.0.1`、`0.0.0.0`、`::`(雙棧)、`::1`、`{ host:'::', ipv6Only:true }`: 每種占用形式只和同形式之試綁定衝突(雙棧 `::` 與 `ipv6Only` 之 `::` 互不衝突, 使用端之回饋 實測), 少一種就有占用者偵測不到; 前四種不帶 `ipv6Only` 選項(與舊版同形); 失敗時 `host` 為 `'::(ipv6Only)'`; 本機無 IPv6(`EAFNOSUPPORT`、`EADDRNOTAVAIL`)之含 `:` 位址(含第 5 種)不算占用; 被占用即換埠、不動占用者 | `BIND_TRIES`、`checkPortFree`(`src/checkPortFree.mjs`) | `[CU1]`～`[CU7]`、`[CF1]`～`[CF5]`(×5 種占用形式; 占用者 PID 不變且仍回應) |
| R-27 | 殺殘留後等待釋放時偵測失敗(`probe` 回 `null`)不是「全部可用」: 視為仍忙, 保留最後一次成功偵測之結果, 等滿 25 次仍失敗即不可用並換下一個位移, `blocked` 之 `code` 為 `PROBE_FAILED`、`owners` 寫明偵測子行程失敗與最後一次成功偵測之結果; 等待中途失敗後恢復則繼續等到偵測回報可用。**每個位移之第一次偵測失敗**(殺殘留前, 或沒有殘留可殺; 如偵測工具壞掉)不在此列: 警告後照預約結果繼續(`[PR20]` 既定, 見 §6.4) | `tryOffset`(`src/reserveE2ePorts.mjs`) | `[PR15d]`、`[PR15e]`、`[PR15f]`、`[PR15g]`、`[PR20]` |
| R-28 | 完成之觀察點(使用端之回饋; 規格〈計時器相關函數之觀察回調與測試〉P1、P3): `noteOwn(child)` 回傳 `Promise<{ ok, attempts, reason }>`, 於**涵蓋該 child 之那次取樣已寫入預約檔之後**才解開; 取樣最終失敗亦解開(`ok:false`), **永不 reject、不同步拋錯**(不等待之既有寫法不受影響, 無 unhandled rejection); `child` 無效回傳已解開之 Promise(`invalid-child`, `attempts:0`) | `makeHandle`(`noteOwn`、`settle`、`judge`) | `[NO01]`、`[NO03]`、`[NO06]`、`[NO10]`、`[NO14]`、`[RA11]` |
| R-29 | 結果理由(`reason`): `recorded`(存活且在行程表且屬本持有鏈之預約檔至少一個寫成; `basePorts` 為空時無檔可寫亦回此; `ok:true`)、`invalid-child`、`child-exited`(取樣時已結束)、`not-in-table`(存活而行程表無其列)、`no-reservation`(屬本持有鏈之預約檔一個都沒寫成: 已 `release` 或屬他人)、`table-failed`／`table-timeout`／`write-failed`(暫時性, 重試用盡; `write-failed` 含寫入拋錯與預約檔存在而讀不出)、`sample-error`(取樣內部拋錯, 非暫時性, 不重試); 行程表查不到、逾時時預約檔一字不動; 多埠 `write-failed` 時已寫成之檔不回復(複審 F2、F6: 「全有或全無」會使 inherited 宣告之埠多於上層預約者、pinned 再宣告新埠誤報 `no-reservation`) | `judge`、`attempt`、`writeKnown` | `[NO02a]`～`[NO02e]`、`[NO03]`、`[NO07]`、`[NO08]`、`[NO08b]`、`[NO08c]`、`[NO09]`、`[NO09b]`、`[NO09c]`、`[NO10]`、`[NO11]`、`[PR71]` |
| R-30 | 取樣失敗(行程表查詢回 `null`、非陣列、`tableAsync` 同步拋錯、逾 `noteTimeoutMs`、寫預約檔拋錯)為**有界重試**: 每輪最多 `noteTries` 次(預設 3, 同就緒核對 `OWNER_TRIES`)、間隔 `noteRetryMs`(預設 1000, 同 `ownerRetryMs`; 0 有效)、單次查詢上限 `noteTimeoutMs`(預設 `PORT_QUERY_TIMEOUT_MS`, R-21); 用盡即 `ok:false` 如實告知, 不掩蓋(規格 P6); 三者依 K3(非預期值改用預設; `noteRetryMs`、`noteTimeoutMs` 超過計時器上限 2^31-1 者視為未給而取預設, **不夾至上限**——2026-12-21 第三輪起, 原為夾限; 恰為上限者有效; `rulebook_input.md` R-OR-13) | `attempt`、`queryTableOnce`、`reserveE2ePorts`(選項) | `[NO02*]`、`[NO03]`、`[NO11]`、`[NO12]`、`[NO13]`、`[NO13b]` |
| R-31 | 合併取樣: 取樣進行中再呼叫者排入下一輪(不重疊), 下一輪之行程表於領走之後才查詢, 其 Promise 須等涵蓋自己之那次取樣寫入後才解開, 不被較早開始之取樣提前了結; 前一輪失敗不牽連下一輪 | `queued`、`runNext` | `[NO04]`、`[NO04b]`、`[NO04c]`、`[PR72]` |
| R-32 | `opt.onTrace` 增 `note-attempt`(`attempt`、`ok`、`reason`、`count`)、`noted`(`pid`、`attempts`)、`note-failed`(`pid`、`attempts`、`reason`); 每個 `noteOwn` 呼叫恰有一個 `noted` 或 `note-failed`, 於 Promise 解開之前同步發出; 事件凍結、回調拋錯忽略(wsemi `getTrace`) | `settle`、`attempt` | `[NO01]`、`[NO04c]`、`[NO05]`、`[NO06]` |
| R-33 | `opt.tableAsync` 為正式注入點(同 `opt.probe`、`opt.exec`; 簽名 `(cb, ctx) => void`, `cb(table|null)`, `ctx` 為 `{ timeoutMs }` 可忽略; 非陣列視同 `null`、`cb` 只取第一次、同步拋錯、回傳之 Promise 被拒絕(`async` 函數)或逾時不回調視為該次失敗; 複審 F3), JSDoc 已寫明; 依 L0e: 不移除(既有測試與使用端借用), 文件化以免成為不明接縫; `(cb)` 舊簽名相容 | `queryTableOnce` | `[NO02*]`、`[NO02e]`、`[NO11]`、`[PR70]`～`[PR74]` |
| R-34 | 寫預約檔(`writeKnown`)只寫屬本持有鏈(`token`、`E2E_PORT_HOLD`)之檔: 預約檔不存在(已 `release`)或屬他人者跳過、不重建、不動他人之檔(全部跳過才 `no-reservation`); 寫入拋錯、預約檔存在而讀不出(寫到一半、被占用)皆計入 `write-failed` 重試, 不當成預約檔不存在 | `writeKnown` | `[NO08]`、`[NO08b]`(auto／inherited／pinned 三種 source)、`[NO09]`、`[NO09b]`、`[NO09c]` |
| R-35 | 不阻擋行程結束: 重試計時器、逾時計時器、預設實作之查詢行程與其逾時計時器皆 `unref`, 行程若無其他事物保持事件迴圈, 不等待之使用端行程於工作結束後自行結束; 預設實作逾 `ctx.timeoutMs`(預設 `PORT_QUERY_TIMEOUT_MS`)即終止其查詢指令: **逾時計時器自建並 `unref`, 不用 `spawn` 之 `timeout` 選項**(其內部計時器不 `unref`, 實測使不等待之行程多留至查詢結束, 複審 F1) | `queryTableOnce`、`attempt`、`tableAsync` | `[RA12]`(兩種計時器各一)、`[RA13]`(預設實作: 使用中資源不含 `Timeout`、行程)、`[RA11]`(真實行程表) |
| R-36 | `createServiceManager` 之 `noteOwn(st, svc)` 維持不阻塞服務就緒(不 await); 取樣完成後以其 `onTrace` 之 `own-noted`(`service`、`port`、`pid`、`ok`、`attempts`、`reason`)告知(`startServersOnce` 與 `restart` 皆然); 保留之 `noteOwn` 不回 Promise(假保留)時不發事件、不拋錯, 回傳被拒絕之 Promise 時不產生 unhandled rejection(含未傳 `onTrace`; 複審 F4); `state(name)` 之鍵集合不變 | `noteOwn`(`src/createServiceManager.mjs`) | `[NO15]`、`[NO15b]`、`[NO15c]`、`[PR82]` |
| R-37 | **測試端占用者之回驗與就緒輪詢不經全域連線池**(使用端之回饋; `api-serviceOwner` `[SA21]` 於負載下偶發 `ECONNRESET`, 被驗之占用者並未異常): 占用者(`http.createServer`, `keepAliveTimeout` 預設 5 秒)之閒置連線於伺服端逾時即被關閉; `fetch`(undici 全域池)之用戶端以計時器於逾時前淘汰該連線, 但事件迴圈被擋住(`spawnSync`、同步等待, 如 `sm.restart` 內之查詢與起行程)逾該時限時, 計時器與關閉事件皆未被處理, 其後之 `fetch` 取到已被關閉之連線即 `ECONNRESET`。規則: 測試中以 HTTP 讀占用者(或夾具伺服器)之回應者一律經 `test/tools/httpGetJson.mjs`(`http.get`、`agent:false`、`Connection: close`, 每次新連線, 總時限預設 10 秒〔非閒置時限, 慢速滴流亦逾時〕, 不檢查 HTTP 狀態碼〔同改前之 `fetch(...).json()`〕), 不用 `fetch`(例外: `[PK02]` 於擋住前刻意以 `fetch` 種下池內連線); 占用者夾具記錄各請求之 `connection` 標頭與用戶端埠並經 `/__conns` 供查(取 `/__conns` 本身不記); `spawnOccupant` 之 `opt.keepAliveMs`(環境 `PF_KEEPALIVE_MS`)縮短其 `keepAliveTimeout`, 供測試內注入延遲。**根因以注入延遲證明, 不加壓**(重現程序見 `sgud/exp/experience.md`「占用者回驗之連線池、…」節: 擋住時間約為占用者時限 + 1 秒最易重現; 修前 18／30 次紅、修後 0／30 次紅; 對照組: 不擋、擋住後不讓出事件迴圈、擋住短於時限者皆 0 次紅) | `test/tools/httpGetJson.mjs`、`test/tools/portOccupant.mjs`(`spawnOccupant`、`assertOccupantIntact`)、`test/tools/portFixtureSrv.mjs`(占用者)、`test/tools/portFixtureRun.mjs`; 站點全表見 §6.5 | `api-portOccupantKeepAlive` `[PK01]`(確定性: 占用者端記錄之請求皆 `close` 且各用新連線)、`[PK02]`(注入延遲: 擋住前以 `fetch` 種下池內連線、占用者時限 3.2 秒、擋住 4.2 秒、連做 6 次)、`[PK03]`(`getJson` 之逾時為總時限); 回歸: `api-serviceOwner` `[SA21]`、`api-shardE2e`、`api-reserveE2ePorts`、`api-checkPortFree` |

### 6.3 輸入空間表

軸: 基準埠狀態 × 環境變數 × 模式; 每格之應然與測試(「—」為該組合不可達).

| 基準埠狀態 | 未設位移 | 已設位移(手動/多開外) | 上層保留(HOLD) | baseOnly |
|---|---|---|---|---|
| 空閒 | 基準埠 `[PR01]` | 依指定 `[PR30]` | 沿用 `[PR31]` | 基準埠 `[PR50]` |
| 部分或全部被占用 | 整組移位 `[PR02]`、`[RA1]` | 不換埠, 告警 `[PR30]`、`[PR30b]` | 沿用, 不偵測 `[PR31]` | 等待 `[PR51]`、`[RA7]` |
| 全部位移皆被占用 | 拋 EXHAUSTED `[PR04]`、`[RA6]` | 同上 | 同上 | 逾時拋 BASE_BUSY `[PR52]`、`[RA7b]` |
| 被他人預約(存活) | 換埠 `[PR10]`、`[RA2]` | 告警 `[PR30]` | 沿用 | 等待(同上) |
| 他人預約已死、本專案、有 known | 依身分殺, 回基準埠 `[PR15]`、`[RA4]` | 同左(`tryOffset` 共用) | 不處理 | 同左 |
| 他人預約已死、他專案 | 只回收預約; 占用者在即換埠 `[PR14]`、`[RA4b]` | 同左 | 不處理 | 等待 |
| 保留後才被占走 | 管理器拋錯 `[PR80]`、`[RA8]`; 自行監聽者 `reselect` `[PR40]` | 沿用政策(不變) | 沿用政策(不變) | 同未設 |

試綁定(R-26)之輸入空間表: 軸為占用形式(5) × 試綁定(5) = 25 格; 對角線 5 格為 `EADDRINUSE`(偵測到), 其餘 20 格為可綁(互不衝突; 實測 `bind-matrix-five.log`); 另「無占用」1 列。每格之應然: 對角線被偵測並回該形式之 `host`、其餘不誤報; 無占用全可綁.

| 占用形式 \ 試綁定 | `127.0.0.1` | `0.0.0.0` | `::`(雙棧) | `::1` | `::`(ipv6Only) |
|---|---|---|---|---|---|
| `127.0.0.1` | 衝突 `[CF1]` | 可綁 | 可綁 | 可綁 | 可綁 |
| `0.0.0.0` | 可綁 | 衝突 `[CF1]` | 可綁 | 可綁 | 可綁 |
| `::`(雙棧) | 可綁 | 可綁 | 衝突 `[CF1]` | 可綁 | 可綁 |
| `::1` | 可綁 | 可綁 | 可綁 | 衝突 `[CF1]` | 可綁 |
| `::`(ipv6Only) | 可綁 | 可綁 | 可綁 | 可綁 | 衝突 `[CF1]`(使用端之回饋 新增) |
| 無占用 | 可綁 `[CF3]` | 可綁 | 可綁 | 可綁 | 可綁 |

「可綁」之 20 格由實測矩陣(`bind-matrix-five.log`)證明, 測試以「只有同形式衝突、host 為自身形式」間接涵蓋(`[CF1]` 五種各回自己之 `host`, 不得回其他形式; `[CF5]` 兩種同時存在回第一個). 注入層: `[CU1]`～`[CU7]`.

殺殘留後等待釋放(R-27)之輸入空間表: 軸為偵測結果序列(殺前一次, 殺後至多 25 次); 每格之應然與測試.

| 殺前偵測 | 殺後偵測序列 | 應然 | 測試 |
|---|---|---|---|
| 占用 | 立即可用 | 取得基準埠, 只偵測 1 次(殺殘留後之偵測即為第 1 次, 不進等待) | `[PR15f]`、`[PR15]` |
| 占用 | 占用, 占用, 可用 | 取得基準埠(等待釋放) | `[PR15b]` |
| 占用 | `null`, `null`, 占用, 可用 | 取得基準埠; `null` 不提早放行, 繼續等 | `[PR15e]` |
| 占用 | 一直 `null` | 換下一個位移; `code` 為 `PROBE_FAILED`; 訊息寫明偵測失敗與最後一次成功偵測之結果; 撤回預約 | `[PR15d]` |
| 占用 | `null`, 其後一直占用 | 換下一個位移; 以最後一次成功偵測為準: `code` 為偵測所回(非 `PROBE_FAILED`), 訊息不寫偵測失敗 | `[PR15g]` |
| 占用 | 一直占用 | 換下一個位移(原行為, `code` 為偵測所回) | `[PR15c]`(無 known)、`[PR02]` |
| 占用(無殘留可殺) | — | 不等待, 直接換埠 | `[PR15f]` |
| `null`(首次) | — | 警告後照預約結果繼續(既定) | `[PR20]` |

`noteOwn` 之結果(R-28～R-31)之輸入空間表: 軸為 child 狀態 × 行程表查詢 × 預約檔狀態 × 並發; 每格之應然(`ok`／`reason`／`attempts`)與測試.

| child | 行程表查詢 | 預約檔 | 並發 | 應然 | 測試 |
|---|---|---|---|---|---|
| 無效(`null`、無 `pid`、非物件) | — | — | — | 已解開之 Promise: `false`／`invalid-child`／0; 不取樣; `note-failed` | `[NO06]` |
| 存活且在表內 | 成功 | 全為本持有鏈 | 單一呼叫 | `true`／`recorded`／1; 解開時預約檔已記有; 事件先於解開 | `[NO01]`、`[RA11]` |
| 存活且在表內 | 延遲(解開須等其完成) | 同上 | 單一呼叫 | 查詢完成前不解開、預約檔無該行程 | `[NO01]` |
| 存活且在表內 | 失敗 N 次後成功(`null`／拋錯／非陣列／非同步 `null`／`async` 拒絕) | 同上 | — | `true`／`recorded`／N+1; 重試事件依序; 拒絕不等到逾時、無 unhandled rejection | `[NO02a]`～`[NO02e]` |
| 存活且在表內 | 一直失敗 | 同上 | — | `false`／`table-failed`／`noteTries`; 預約檔一字不動; 不 reject; 其後呼叫仍可取樣 | `[NO03]`、`[PR71]` |
| 存活 | 懸置(不回調) | 同上 | — | `false`／`table-timeout`; 逾時後才回調者忽略 | `[NO11]`、`[NO12]` |
| 存活 | 成功但取樣內部拋錯 | 同上 | — | `false`／`sample-error`／1; 不重試 | `[NO10]` |
| 已結束 | 成功 | 同上 | — | `false`／`child-exited`; 其餘仍寫入 | `[NO07]`、`[NO04c]` |
| 存活但不在表內 | 成功 | 同上 | — | `false`／`not-in-table` | `[NO07]`、`[NO04c]` |
| 存活且在表內 | 成功 | 寫檔暫時失敗後可寫 | — | `true`／`recorded`／2 | `[NO09]` |
| 存活且在表內 | 成功 | 寫檔一直失敗(單埠) | — | `false`／`write-failed`; 預約檔一字不動 | `[NO09]` |
| 存活且在表內 | 成功 | 多埠, 其中一個一直寫不成 | — | `false`／`write-failed`; 已寫成之檔不回復 | `[NO09b]` |
| 存活且在表內 | 成功 | 存在而讀不出(寫到一半、被占用) | — | 恢復後 `true`／`recorded`／2; 一直讀不出 `false`／`write-failed`, 不改寫該檔 | `[NO09c]` |
| 存活且在表內 | 成功 | 全部已 `release` 或全屬他人 | — | `false`／`no-reservation`; 不重建、不動他人之檔 | `[NO08]` |
| 存活且在表內 | 成功 | 部分屬他人(多埠) | — | `true`／`recorded`; 他人之檔不動 | `[NO08]` |
| 存活且在表內 | 成功 | inherited(上層之 token, 宣告之埠多於已預約者)、pinned(再宣告新埠)、auto | — | `true`／`recorded`; 已預約之檔寫入、未預約之埠不建檔 | `[NO08b]` |
| 存活且在表內 | 成功 | `basePorts` 為空 | — | `true`／`recorded`; 無檔 | `[NO08c]` |
| 兩個 child, 後者於前一輪取樣進行中呼叫 | 第 1 輪之表無後者 | 同上 | 合併 | 後者等第 2 輪; 不被第 1 輪提前解開 | `[NO04]` |
| 同上 | 第 1 輪一直失敗 | 同上 | 合併 | 前者 `false`; 後者依第 2 輪之結果 | `[NO04b]` |
| 同一輪涵蓋多個呼叫 | 成功 | 同上 | 合併 | 各依自己之 child 判定; 事件依呼叫順序、`count` 為本輪呼叫數 | `[NO04c]` |
| 不等待(fire-and-forget) | 失敗、拋錯 | — | — | 不拋錯、無 unhandled rejection、行程可自行結束 | `[NO14]`、`[RA12]` |
| 不等待(預設實作, 真實行程表查詢) | 真實 | — | — | 逾時計時器與查詢行程不保持事件迴圈 | `[RA13]` |
| 管理器 `startServersOnce`／`restart` | 成功／失敗 | — | — | 不阻塞就緒; `own-noted` 告知; 假保留不回 Promise 不發事件; 回傳拒絕之 Promise 無 unhandled rejection | `[NO15]`、`[NO15b]`、`[NO15c]` |

就緒核對(R-15～R-18)之輸入空間表: 軸為監聽者查詢 × 行程表查詢 × 自建行程狀態 × 占用者位址; 每格之應然與測試(占用者位址 `127.0.0.1`、`0.0.0.0`、`::`、`::1` 皆跑 `[SA1]`、`[SA20]`、`[SA21]`、`[SA30]`; `ipv6Only` 之 `::` 於 使用端之回饋 起由試綁定偵測而換埠, 不再走到核對).

| 監聽者查詢 | 行程表 | 自建行程 | 應然 | 測試 |
|---|---|---|---|---|
| 全屬本服務(本身、子孫) | 正常 | 存活 | 放行 | `[SU01]`、`[SU02]`、`[SA4]`～`[SA7]` |
| 有他人(單獨或並存) | 正常 | 存活 | 重試後拋 `E2E_PORT_NOT_OWN`, 只列他人 | `[SU03]`、`[SU04]`、`[SU21]`、`[SA1]`(`0.0.0.0`、`::`、`::1`) |
| 有他人 | 正常 | 已結束(`EADDRINUSE`) | 同上, 訊息含離開碼 | `[SU26]`、`[SA1]`(`127.0.0.1`) |
| 他人片刻即離開 | 正常 | 存活 | 重試後放行 | `[SU22]`、`[SU22b]`、`[SA10]` |
| 監聽者為已斷鏈之孫行程 | 正常 | 已結束或中間行程已結束 | `E2E_PORT_NOT_OWN`(已知限制) | `[SU06]`、`[SA8]` |
| 監聽者不在行程表 | 正常 | 存活 | `E2E_PORT_NOT_OWN`, 訊息寫明 | `[SU13]` |
| `[]` | — | 存活 | 重試後 `E2E_PORT_NOT_OWN`(查無監聽者) | `[SU09]`、`[SU25]` |
| `null`(一直) | — | 存活 | `E2E_PORT_OWNER_UNKNOWN` | `[SU10]`、`[SU24]`、`[SA11]` |
| 有 | `null`(一直) | 存活 | `E2E_PORT_OWNER_UNKNOWN` | `[SU11]`、`[SU24b]` |
| `null` 後恢復 | 正常 | 存活 | 重試後放行 | `[SU23]`、`[SA12]` |
| 不查(未 spawn, 沿用) | — | — | 不核對 | `[SU28]`、`[SA9]` |
| 不查(`opt.verifyOwner`) | — | — | 由呼叫端確認; 拋錯走同一收尾 | `[SU32]` |

### 6.4 已知限制

- 只防已導入者互撞與偵測當下之占用者; 未導入者於保留後才綁定, 由管理器大聲報錯, 不自動處理; 非 e2e 測試之撞埠(E8)另案.
- 就緒核對: launcher 先結束、服務由孫行程接手者無法判定(`E2E_PORT_NOT_OWN`; 使用端現無此寫法, 2026-11-05 盤點 4 套件); 容器等無法以行程鏈判定者用 `opt.verifyOwner`.
- 就緒核對於探測通過後做一次: 放行之後才被占走者不再偵測(服務已綁定者, 他人只能並存於別的位址).
- 偵測子行程於選埠時失敗(回 `null`; 指每個位移之第一次偵測, 即殺殘留前或沒有殘留可殺時)警告後照預約結果繼續(`[PR20]` 既定: 不因偵測工具壞掉而換埠或中止): 該埠是否被占用未經確認. 使用端之回饋 實跑曾走到此分支一次(位移 100 之偵測失敗, 證據 `demo-v6only-first-run-slow.log`; 成因未查明, 同腳本重跑 1 秒內正常), 與 R-27 同族但取捨不同(fail-open 以免偵測工具壞掉時所有 e2e 無法開跑), 未改, 列需裁示.
- 試綁定只涵蓋上列五種形式(實測矩陣為此五種占用形式 × 五種試綁定); 綁定在其他位址(如本機網卡位址)之占用者未實測, 不保證偵測到.
- 占用者綁 `::1`、vue-cli `--host 127.0.0.1` 時 portfinder 改埠, 而 `127.0.0.1` 之探測一直不通: 由就緒逾時擋下(等滿 `readyTimeoutMs`), 訊息寫明占用者; 不提早判定(占用者與服務本可並存, 無法分辨服務是尚未就緒或已改埠).
- `reselect` 用盡後預約已釋放而 `h.ports`、`h.offset` 仍為舊值(既有語意: 不留預約、不改環境變數); 呼叫端應中止, 不再使用該 handle.
- `killOwnListeners` 之 `skipped` 含下殺未成者(`gone`、`pending`、`exec-failed`; 既有), 此時 `restart` 之訊息仍說「非本實例」: 失敗方向安全(拋錯不續行), 訊息偶爾不準.
- 登錄目錄在使用者家目錄(刻意不用 `os.tmpdir()`: `TEMP` 可能依工作階段不同, 看不到彼此之預約就失去互斥); 跨使用者帳號不互斥(各帳號仍受實際綁定檢查).
- 預約之持有者判定用近似起始時間(容差 60 秒), 只用於回收預約; 下殺一律依行程表之真實起始時間(容差 0).
- `applyEnv:true` 之位移被常數取用後不可重選(常數已過期), 管理器因此只報錯、不重選.
- 一個實例一個管理器: 同一行程內第二個管理器會把第一個啟動之服務當成他人.
- POSIX 只有注入測試.
- `noteOwn` 最壞等待約 `noteTries×noteTimeoutMs＋(noteTries-1)×noteRetryMs`(預設約 3 分 2 秒; 全機滿載且查詢一再逾時時); 使用端 `await` 者須以其自身之案時限容納, 或調小 `noteTimeoutMs`／`noteTries`(使用端之回饋).
- 預設實作之「逾時即終止查詢指令」(自建 `unref` 計時器後 `cp.kill()`)之**終止動作本身**無整合測試(變異 M43「不終止」預期存活): `tableAsync` 非公開匯出且依平台起 PowerShell／ps, 無法在不改 PATH 之下注入長時間指令; 其「不保持事件迴圈」由 `[RA13]` 涵蓋、逾時後之結果收斂(失敗、重試、用盡告知)由 `queryTableOnce` 之 `noteTimeoutMs` 以注入之懸置來源涵蓋(`[NO11]`、`[NO12]`); 終止動作之機制以 `spawn` + `kill` 之探測證明(`close` 事件 `code:null`, 約 700 毫秒).
- `noteTimeoutMs` 較預設小者, 預設實作會依 `ctx.timeoutMs` 終止其查詢(不留下並行查詢); 注入之 `tableAsync` 忽略 `ctx` 者, 逾時後只放棄等待, 其查詢自行結束.
- `noteOwn` 之重試以「同一輪」為單位: 重試期間才呼叫者排入下一輪(不併入進行中之重試), 結果之 `attempts` 為該輪之嘗試次數; 保留之 `release` 後尚在重試者終將以 `no-reservation` 解開(不取消).

### 6.5 改動範圍 → e2e 檔

**R-37 站點全表**(2026-12-12 盤點 `test/` 內所有 HTTP 讀取與 `portOccupant.mjs` 之使用者; 「改」＝經 `httpGetJson`):

| 站點 | 用途 | 處置 |
|---|---|---|
| `test/tools/portOccupant.mjs` `spawnOccupant`(就緒輪詢) | 等占用者回應 | 改(輪詢不留可被其後回驗重用之閒置連線) |
| `test/tools/portOccupant.mjs` `assertOccupantIntact` | 占用者回驗(`api-serviceOwner`、`api-reserveE2ePorts`、`api-checkPortFree`、`api-portOccupantKeepAlive` 經此) | 改 |
| `test/tools/portFixtureRun.mjs`(前端基準埠之兩處回應) | 單開 e2e 啟動夾具, `restart` 前後各問一次 | 改 |
| `test/api-serviceOwner.test.mjs` `answerOf` | `restart` 前後問服務 | 改 |
| `test/api-shardE2e.test.mjs` 三處(占用者就緒輪詢、`assertIntact`、`[S-A5]` 回驗) | 分組多開期間事件迴圈被擋住 | 改 |
| `test/api-shardE2e.test.mjs` 內之夾具模板(`startSvc` 就緒輪詢與 `hit()`; 在被測之子 mocha 行程內) | 讀該行程自己剛起之服務; `reserve` 案於兩者之間呼叫同步之 `reserveE2ePorts`(外審 R6) | 改(外審後; 兩者皆經 `httpGetJson`, 消除殘餘風險) |
| `test/tools/portFixtureSrv.mjs`(`front` 讀 `back`、`launcher` 就緒) | 夾具伺服器行程內部之 `fetch` | 不改(行程之事件迴圈不被擋住) |
| `test/api-serviceOwner.test.mjs:154` | `assert.rejects(fetch(port+1))`, 期待連線被拒 | 不適用(負向斷言, 該埠無既有連線) |
| `test/unit-portOffset.test.mjs:219` | 單次 `fetch` 剛起之服務 | 不改(`sm.startServersOnce()` 之就緒探測 `probeHttp` 已以全域 `fetch` 對同一來源建立過閒置連線〔外審 R4 更正〕, 但其後立即請求、其間無同步擋住; 日後若於其間加入阻塞須改經 `httpGetJson`) |
| `api-procTable` | 只用 `stopChild` | 不適用(無 HTTP) |
| `e2e-createCdnLocal`、`unit-createCdnLocal` 等之 `fetch` | CDN 夾具之攔截測試 | 不適用(非占用者驗證) |

改 `reserveE2ePorts`、`checkPortFree`、`resolveE2ePort`: 跑 `unit-reserveE2ePorts`、`api-reserveE2ePorts`、`unit-portOffset`、`api-shardE2e`(`[S-A*]`);改 `checkPortFree`(試綁定)另跑 `unit-checkPortFree`、`unit-harnessGuards`、`api-checkPortFree`; 改 `createServiceManager`、`judgePortOwner`: 另跑 `unit-serviceOwner`、`api-serviceOwner`、`unit-serviceManager`; 改 `PS_TABLE`、`listProcessTable`: 另跑 `api-procTable`、`unit-shardProcIdentity`、`api-shardKillIdentity`、`api-shardE2e`; 改畫面含埠之指引: `e2e-portInImage`. 固定埠: 19620、19630(`api-reserveE2ePorts`, 位移 100 起)、19580、19581、19582(`api-reserveE2ePorts` `[RA11]` 占用者與預約、`[RA12]` 子行程, 使用端之回饋; 預約用獨立登錄目錄)、19731～19734(`unit-reserveE2ePorts` `[NO15]`、`[NO15b]`, 注入, 不監聽)、19640(`e2e-portInImage`, 不監聽)、19650 起(`api-serviceOwner`, 每案遞增)、19800、19801(`unit-serviceOwner`, 注入, 不監聽)、19960 起(`api-checkPortFree`, 每案遞增, 位移 100 後為 20060 起)、19961～19967(`unit-checkPortFree`, 替身, 不監聽). 測試一律以 `E2E_PORT_REG_DIR` 或 `regDir` 另指登錄目錄.
