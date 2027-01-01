# 規則帳本:自動換埠(`reserveE2ePorts`):模組與規則

本檔由 `rulebook_port.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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
| R-09 | 預約殘留: PID 不存在、或 PID 存在而起始時間差逾 60 秒(PID 回收)為已死, 回收在守衛內; 行程表取不到視為仍在; 不可讀 60 秒內視為仍在; 守衛(`.takeover`)之釋放只刪內容仍為自己所寫者(停頓逾 60 秒而被他行程換掉者不刪; 核對與刪除之間之極短空隙同 `rulebook_shard.md` §4); 逾 60 秒之守衛以 `removeExpiredLockFile` 清除, 判定後已由他行程重建者原樣放回、視為他行程回收中而換埠(`rulebook_shard.md` S-K3); 清除時得 `EPERM`、`EBUSY`、`EACCES`(Windows 上數個行程同時清除同一守衛)者亦視為他行程回收中而換埠, 不拋錯; 其他系統錯誤照樣拋出 | `holderAlive`、`judgeHolder`、`reclaim`、`lockFileKit` 之 `removeOwnLockFile`、`removeExpiredLockFile` | `[PR14]`、`[PR14b]`、`[PR16]`、`[PR17]`、`[PR17b]`、`[PR17c]`、`[PR17d]`、`[RA4]`、`[S-A7]` |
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
