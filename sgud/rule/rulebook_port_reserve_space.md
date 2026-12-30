# 規則帳本:自動換埠(`reserveE2ePorts`):輸入空間表、已知限制與改動範圍

本檔由 `rulebook_port.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

以下各條原在 〈§6 自動換埠〉 之下.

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
