# 規則帳本: 埠之監聽者查詢與處置(`listenerPids`、`killPortListeners`)

本檔為 `sgud/rule/rulebook.md` 之分檔(類型: port 政策原語).編列依據: 主控 opensrcOper 2026-10-30 之使用端之回饋(系統回報 TCP 連線狀態值錯誤, netstat 不可信; wsemi 1.9.32 新增 `execProcessPortPids(Sync)`; 見 `sgud/exp/experience.md`「Windows 11 26300 之 netstat 不可信」).

本檔於 2026-12-30 續拆為 `rulebook_port.md`(本檔)、`rulebook_port_reserve.md`、`rulebook_port_reserve_space.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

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
