# 規則帳本: e2e 分組多開(`runShardedE2e`、`tools/shardE2e.mjs`)

本檔為 `sgud/rule/rulebook.md` 之分檔(類型: 全量執行之多開工具).編列依據: 主控 opensrcOper 2026-11-04 之使用端之回饋(全套測試中 e2e 佔絕大多數時間; 主控實測埠位移之臨時實例多開全綠,要正式導入;實測腳本在主控任務資料夾).規範來源: 全域技能 role-coder-for-test-e2e `references/full-run-and-instances.md` §5.API 細節見 `README.md` §2.11 與各檔 JSDoc;取捨與實測事實見 `sgud/exp/experience.md`「注意事項: 分組多開」.

## 1. 模組與單一擁有者

| 事項 | 唯一擁有者 |
|---|---|
| 分組與記憶體守門(純函數) | `src/planE2eShards.mjs` |
| 不跟進連結之列舉 | `src/listDirLinks.mjs` |
| 實例之移除(§5.5 順序與回驗)、連結目標快照與比對 | `src/removeE2eInstance.mjs`(具名匯出 `snapshotLinkTarget`、`diffLinkTarget`) |
| 流程編排(設定、鎖、配發埠、建立實例、執行、收尾、彙整) | `src/runShardedE2e.mjs` |
| 埠之預約與綁定驗證 | `createE2ePortClaimer`(`src/reserveE2ePorts.mjs`; 與單開共用, `rulebook_port.md` §6) |
| 行程身分與下殺(行程表、身分比對、紀錄; 全部下殺路徑之唯一出口) | `src/reapShardProcesses.mjs` 之 `reapShardProcesses`(另有 `listProcessTable`〔2026-12-21 第二輪起由 wsemi `execProcessList`(`useSync: true`) 提供資料, 本套件只轉欄名與濾列〕、`findProcessDescendants`、`sampleShardKnown`; `runShardedE2e.mjs` 轉出); 根之樹狀終止為 `run.stop` → `killOwnTree`(Windows 預設經 wsemi `execProcessKillPid`(`useSync: true`), 給了 `opt.exec` 者維持單一指令) |
| 各組統計(通過、失敗、pending、失敗標題、各檔耗時) | `tools/shardE2eReporter.cjs`(寫 `E2E_SHARD_RESULT`) |
| 命令列 | `tools/shardE2e.mjs` |

## 2. 規則與測試對照

測試檔: `test/unit-planE2eShards.test.mjs`(S-G*、S-M*)、`test/unit-removeE2eInstance.test.mjs`(S-R*、S-L*、S-T*)、`test/api-shardE2e.test.mjs`(S-I*、S-A*)、`test/api-shardE2ePaths.test.mjs`(S-D*)、`test/unit-shardProcIdentity.test.mjs`(S-P*、S-V*)、`test/api-shardKillIdentity.test.mjs`(S-W*)、`test/api-shardProcAlive.test.mjs`(S-TH*, 測試輔助)、`test/unit-shardOutDirStamp.test.mjs`(S-O5; 時區以 node 子行程 `test/tools/shardStampChild.mjs` 之 `env.TZ` 指定並斷言 `getTimezoneOffset`, 假時鐘只固定無參數之 `new Date()`).

| 編號 | 規則 | 實作 | 測試 |
|---|---|---|---|
| S-G1 | 以 `/^e2e-.*\.test\.mjs$/` 列舉 `test/`; 由大到小放入目前最輕之組; 同值依檔名、同輕取編號小者; 結果與輸入順序無關 | `planE2eShards` | `[S-G1]` |
| S-G2 | `officialOnly` 固定第 0 組(位移 0); 含不存在之檔名或型別錯誤即拋錯 | 同上 | `[S-G2]` |
| S-G3 | `together` 不拆開, 有交集者合併(遞移) | 同上 | `[S-G3]` |
| S-G4 | 缺 `durations` 以已知檔之平均值估算; 全無已知值每檔 1 分; 值非正數視同未知; 只用於分組 | 同上 | `[S-G4]` |
| S-G5 | 實例數不超過可分開之單元數(檔案數,扣 `together`、`officialOnly` 合併) | 同上 | `[S-G5]` |
| S-M1 | 依可用記憶體(預設每實例 1.5 GB)調降並印原因; 連 1 個都不夠仍回 1 個並警告 | 同上 | `[S-M1]`、`[S-I4]` |
| S-C1 | 設定讀 `test/tools/e2eShard.json`(可不存在), opt/CLI 覆寫同名欄位; 未知之鍵、壞 JSON 拋錯; `ports` 實跑時必給(無服務者明寫 `[]`) | `runShardedE2e` | `[S-I2]`、`[S-I5]` |
| S-C2 | 跨組撞埠、位移後超過 65535 於動手前拋錯 | `buildPortTable` | `[S-I5]` |
| S-C3 | 只跑比對: `E2E_REGEN=1`、`mochaArgs` 含 `--baseline` 拋錯; 另不得含 `--reporter`、`--parallel` | `runShardedE2e` | `[S-I6]` |
| S-C4 | 多於 1 組且有 `ports` 時, 專案 `test/`、`test/tools/` 之 `.mjs` 須提及 `resolveE2ePort`、`reserveE2ePorts` 或 `E2E_PORT_OFFSET`, 否則拋錯(未接線時各組都用基準埠, 依沿用政策互打而不報錯) | `isPortOffsetAdopted` | `[S-I6]` |
| S-K1 | `workDir` 內之鎖檔以排他建立擋第二個同時執行者; 持有者 PID 已死或起始時間與鎖檔不完全相同(PID 回收)之鎖可接手; 鎖檔無 `procCreateMs`(舊格式、當時取不到行程表)而 PID 存在者視為仍在; 接手在 `.takeover` 守衛內; 內容不可讀者 60 秒內視為仍在 | `acquireLock`、`lockHolderAlive` | `[S-I15]`、`[S-I17]`、`[S-I18]`、`[S-W7]`、`[S-W12]` |
| S-S1 | 開跑前先清殘留: 接手死鎖時先依 S-V1 殺鎖檔之殘留(階段 `stale-lock`; 鎖檔可能已存放數日, 同樣逐筆比對), 舊格式鎖檔不下殺並記警告, 再依 S-R 程序移除 `inst<N>` | `runShardedE2e` | `[S-I15]`、`[S-I16]`、`[S-W5]`、`[S-W6]`、`[S-W7]`、`[S-W9]` |
| S-P1 | 配發埠: 每組每埠先預約再以五種試綁定(`127.0.0.1`、`0.0.0.0`、`::`〔雙棧〕、`::1`、`::`〔`ipv6Only`〕; Windows 下特定位址與萬用位址可並存、雙棧與 `ipv6Only` 之 `::` 亦可並存, 只試一種會漏; 見 `rulebook_port.md` R-26) 檢查; 不沿用; 皆未過即拋錯、列出占用者(PID 與映像名稱, 不取命令列)、未建立任何實例 | `createE2ePortClaimer`、`checkPortFree`、`describePortOwners` | `[S-I19]`、`[S-I24]`(`portTries:1`) |
| S-P2 | 沒有占用時第 i 組位移＝i×portStep(同 2026-11-04 之使用端之回饋); 被占用或被他人預約時不殺占用者, 改用下一個空槽(至多 `portTries`), 跨組不重疊, 印原因 | `runShardedE2e` | `[S-I1]`、`[S-A1]`、`[S-A2]` |
| S-P3 | 含 `officialOnly` 之第 0 組只用位移 0, 被占用時等待(至多 `portWaitMs`), 收到訊號即停; 逾時同 S-P1 拋錯 | 同上 | `[S-A3]`、`[S-A3b]` |
| S-P4 | 預約持有至收尾(含例外路徑)後釋放; 各組以 `E2E_PORT_HOLD` 繼承, 組內 `reserveE2ePorts` 沿用不換埠; 工具被硬殺時預約由下次回收 | 同上 | `[S-A1]`、`[S-A3b]`、`[S-A4]`、`[S-A5]`、`[S-A6]`、`[S-A7]` |
| S-L1 | 複製前以不跟進連結之方式列出來源樹(不含排除項)之連結, 有即拋錯列出; 建立後回驗實例內之連結恰為 `node_modules`、`test/pics` | `listDirLinks`、`runShardedE2e` | `[S-I20]`、`[S-L*]` |
| S-L2 | 刪除、清除前之連結判定以目錄列舉之 Dirent 為準, 不只看 `lstat`: 指向磁碟區 GUID 路徑之掛載點型目錄連結 `lstat` 回報為資料夾. `listDirLinks` 逐項以 `Dirent.isSymbolicLink()` 判定、判為連結即不往下走; 路徑本身以 `isLinkPath`(`lstat` 認得者, 否則上層列舉之 Dirent; 列舉不到該名稱或上層不可列舉時退用 wsemi `fsIsFolder`); `snapshotLinkTarget` 與搬回證據: `lstat` 認得之連結, 或 Dirent 判為連結而 `lstat` 回報為資料夾者, 不往下走、不搬(Dirent 判為連結而實為一般檔者照一般檔) | `listDirLinks`(`isLinkPath` 之唯一擁有者)、`removeE2eInstance` 之 `isLinkEntry` | `[S-L5]`～`[S-L7]`、`[S-R11]`～`[S-R13]`、`[S-T3]`、`[S-T4]`、`[S-D9]`、`[DG-22]`～`[DG-24]` |
| S-E1 | 排除 `node_modules .git docs tmp testPending logs sgud test/pics test/_tmp` 與 `exclude`(皆相對專案根, 同名子夾不受影響); `workDir`、`outDir` 在專案樹內時亦不複製; 實例內建空 `logs`; `.env` 等只以 OS 複製, 不讀內容 | `copyTree` | `[S-I22]`、`[S-I1]` |
| S-D1 | 路徑內判定一律經 wsemi `isPathInside`(「本身亦算」寫為 `path.relative(a,b)===''` 或之): `workDir` 為專案根本身或其上層即拒收; `workDir`、`outDir` 嚴格位於專案樹內時不複製; 名稱以 `..` 起首(`..work`、`..proj`)屬內; Windows 不分大小寫; 只判字串. 排除清單之相對路徑比對(S-E1 之 `makeExcluded`)與 `exclude` 之格式核對(分段拒 `..`)不屬此判定 | `runShardedE2e` | `[S-D1]`～`[S-D8]` |
| S-X1 | 各組以 `E2E_PORT_OFFSET=<配發之位移>`(`E2E_PORT_HOLD`)、cwd 為實例根執行 `node node_modules/mocha/bin/mocha.js --no-parallel <檔> <mochaArgs> --reporter <本套件報告器>`; 隱藏視窗; log 分寫 | `runGroup` | `[S-I1]` |
| S-X2 | 每 `progressMs`(預設 5 分)印一行進度; 每組逾 `groupTimeoutMs`(預設 4 小時)樹狀終止並判未跑完 | 同上 | `[S-I23]`、`[S-I11]` |
| S-X3 | 開跑後立即取樣一次, 之後每 `treeSampleMs`(預設 10 秒; 使用端之回饋 由 30 秒縮短, 單次約 0.46～0.49 秒, 佔整機上限 0.57～0.61%; 實測見 使用端之回饋 報告)取樣: 根以持有之 `child` 尚未 exit 為證, 取行程表之真實起始時間(不用 `Date.now()`); 其餘只沿存活父子鏈走(S-V2), 已結束者移出 `known`, 誤認不會入 `known` 與鎖檔 | `sampleNow`、`sampleShardKnown` | `[S-I15]`、`[S-V3]`～`[S-V3d]`、`[S-W2]`、`[S-W3]` |
| S-F1 | 收尾於成功、失敗、例外、SIGINT、SIGTERM、SIGBREAK、SIGHUP 皆執行; 重複訊號不中斷收尾 | `runShardedE2e` | `[S-I7]`、`[S-I13]`、`[S-I14]`、`[S-I14b]`、`[S-I25]` |
| S-F2 | 順序: 樹狀終止存活之根(`run.stop`, 行為不變) → 依 S-V1 下殺孤兒(階段 `teardown`) → 回驗本次各埠已釋放; 仍占埠者把監聽者列入 S-V1 之候選再查一次(階段 `teardown-port`, 身分未確認不殺) → 標準圖未動 → 逐實例搬回 testPending、拆連結、回驗、刪除 → 釋放埠預約 | 同上 | `[S-I12]`、`[S-I12b]`、`[S-I13]`、`[S-I27]`、`[S-W1]`、`[S-W11]` |
| S-F3 | 埠未釋放或 `test/pics` 被改動: 大聲報錯、該實例不刪、離開碼非 0; 一個實例失敗不影響其他實例之清除 | 同上 | `[S-I21]` |
| S-R1 | 移除順序不可調: 守門 → 搬回證據 → 列連結(不跟進)→ 取目標基準 → 逐一只拆連結 → 回驗清單為空 → 回驗目標完好 → 遞迴刪除 → 確認不存在 → 再驗目標; 任一步失敗拋錯(`err.step`)且不做後續 | `removeE2eInstance` | `[S-R1]`～`[S-R10]` |
| S-R2 | 遞迴刪除之對象只能是 `workDir` 直屬之 `inst<N>` | 同上 | `[S-R8]` |
| S-R3 | testPending 搬回不覆蓋: 排他複製, 撞名時證據檔之 `-N` 加在時間戳後(同 `assertBaselineMatch`, `reviewPendingShots` 認得), 其餘加在副檔名前; 複製成功才刪來源 | `moveFilesNoOverwrite` | `[S-R3]`、`[S-R3b]`、`[S-R4]`、`[S-I7]` |
| S-O1 | 有失敗、未跑完、某組無統計、空跑、mocha 離開碼與統計不符、收尾失敗 → `exitCode` 非 0; 收到訊號為 128＋訊號值; 開跑前之問題 reject | `runShardedE2e` | `[S-I7]`～`[S-I10]`、`[S-I13]` |
| S-O2 | 印 mocha 同格式之 `N passing`、`M failing`、`P pending`(一律印三行)與失敗標題; 回傳含各組結果與實際耗時 | 同上 | `[S-I1]`、`[S-I7]` |
| S-O3 | 印可貼回之 `durations`(分); `updateDurations` 才寫回, 只改 `durations` 內實測到之鍵 | 同上 | `[S-I1]`、`[S-I2]` |
| S-O4 | 測試層以 root after 呼叫 `process.exit` 時 run end 不發生: 報告器每個事件皆寫檔, 工具以 `total` 判定是否跑完 | `shardE2eReporter`、`runShardedE2e` | `[S-I8]` |
| S-O5 | 未給 `outDir`(`undefined`、`null`;2026-12-21 起給了而非非空字串者拋錯、不再視為未給,見 `rulebook_input.md` R-DF-5)時為 `<root>/tmp/e2e-shards-out/<時間>`; `<時間>` 為**執行主機之本機時間** `YYYYMMDD-HHmmss-SSS`(供人對照主機時鐘找輸出夾; 本機時間為刻意, 非固定時區), 由 wsemi `nowms2strp` 產生後插入分隔, 本套件不自寫曆法格式化(主控 2026-12-03 使用端之回饋; 年份 0000～0999 補足四位, 實際「現在」不會發生) | `stamp`、`runShardedE2e` | `[S-O5]` |
| S-CLI | `--plan` 不取鎖、不建立任何東西; 參數錯誤離開碼 2; 開跑前之問題離開碼 1 | `tools/shardE2e.mjs` | `[S-I3]` |
| S-V1 | **不變式: 未經正面確認身分之行程一律不殺**(取樣、收尾、鎖檔殘留、占埠監聽者皆同). 可下殺: `identity`(PID 與起始時間完全相同, 容差 0)、`chain:<父>`(S-V2); 根為 `own-child-handle` | `reapShardProcesses` | `[S-V1]`、`[S-V1b]`、`[S-V2]`、`[S-V4]`、`[S-V5]`、`[S-W1]` |
| S-V2 | 只沿存活父子鏈走: 父身分已確認且存活, 子之起始不早於父. 已結束之父不走其下(ParentProcessId 不清除且 PID 會回收); 起始早於存活之父者為假關係 | `walkLiveTree`、`findProcessDescendants` | `[S-P1]`～`[S-P4]`、`[S-V5]` |
| S-V3 | 未曾被取樣之孤兒: 無從辨識, 一律不殺; 父已結束(父不存在、父起始晚於子; 非 Windows 另含 ppid=1)且起始不早於該次開跑者只記入 `killSkipped`(`no-evidence`), 多為他人之行程. 不讀其他行程之環境區塊與工作目錄(使用端之回饋 拿掉: 可能碰到憑證、依賴未公開之 PEB 偏移), 不取命令列 | `reapShardProcesses` | `[S-V9]`、`[S-V9c]`、`[S-V10]`、`[S-V14c]`、`[S-V17]`、`[S-V17b]`、`[S-I12b]`、`[S-I27]` |
| S-V4 | 仍占本次埠之監聽者不因「起始晚於開跑」下殺(可能是他人接手該埠), 身分未確認者記警告, 由 S-F3 大聲報錯 | `reapShardProcesses` 之 `extra` | `[S-V10]`、`[S-V10c]`、`[S-W11]`、`[S-I12b]`、`[S-I27]` |
| S-V5 | 本行程與祖先鏈(祖先起始不晚於其子, 遇假關係即止; 另含 `process.ppid`)永不下殺, 也不經其往下走; 記 `protected` | `protectedPids` | `[S-V6]`、`[S-V6b]`、`[S-P5]`、`[S-W9]` |
| S-V6 | 取不到行程表: 不下殺、記警告, 由回驗埠與刪實例把關; 不改用其他方式重殺 | `reapShardProcesses` | `[S-V8]`、`[S-V13]`、`[S-W8]` |
| S-V7 | 下殺不帶 `/T`(子孫已走訪、逐筆留紀錄); Windows 取 handle 釘住後於同一 handle 比對起始時間才終止, 不符回 `mismatch` | `killIdentified` | `[S-V14]`、`[S-V14b]`、`[S-I29]` |
| S-V8 | 每次下殺留紀錄: PID、映像名、起始時間、判定依據、階段、結果; 寫 `[shard]` 輸出、回傳值、`summary.json`(例外路徑有下殺時亦寫), 並記 `knownCount`. `run.stop` 之樹狀終止以當下行程表逐筆列出 | `mkKillRecord`、`recordStop`、`runShardedE2e` | `[S-V12]`、`[S-W1]`、`[S-W4]`、`[S-W10]`、`[S-I12]`、`[S-I13]`、`[S-I15]` |
| S-V9 | 鎖檔: `procCreateMs` 為行程表之真實起始時間; `known` 只含身分已確認者; 舊格式(`groups`、`procStartMs`)不相容; 2026-11-04 起之使用端之回饋 之 `runId` 忽略 | `runShardedE2e` | `[S-W3]`、`[S-W7]` |
| S-V10 | `only`: 身分已確認者中只殺所列(restart、自動換埠只動該埠之監聽者) | `reapShardProcesses` | `[S-V19]`、`[PR73b]` |
| S-TH1 | 測試輔助: 夾具行程(mocha、服務)是否仍在一律以「PID＋起始時間」判, 不只看 PID 是否存在(PID 會回收): 夾具紀錄含 `at`(寫紀錄之當下), 行程表內同 PID 且起始不晚於 `at` 者即該行程; PID 存在而查不到行程表時不視為已結束. `execNoSample`(使孤兒未曾被取樣之 `exec` 替身)同判; 依紀錄 PID 下殺前先確認仍是該行程 | `test/tools/procAlive.mjs`(`isSameProcess`、`isGone`、`execNoSample`) | `[S-TH1]`～`[S-TH5]` |

## 3. 輸入空間表(收尾)

軸: 結束方式 × 實例狀態; 每格之應然皆為「實例移除、目標完好」, 例外者註明.

| 結束方式 | 全部 mocha 正常 | 一組失敗 | 孤兒服務(父子鏈斷) | 測試改動 test/pics |
|---|---|---|---|---|
| 正常跑完 | `[S-I1]` | `[S-I7]` | `[S-I12]`(mocha 硬殺) | `[S-I21]`(大聲報錯、實例保留) |
| 例外(實例已建立) | `[S-I25]` | 不適用(例外發生於開跑前) | 不適用 | 不適用 |
| SIGTERM(處理器; EventEmitter 注入、真子行程) | `[S-I13]` | 同正常收尾路徑 | 同正常收尾路徑 | 同正常收尾路徑 |
| Ctrl-Break 真實主控台事件 | `[S-I14]` | 同上 | 同上 | 同上 |
| Ctrl-C 真實主控台事件 | `[S-I14b]` | 同上 | 同上 | 同上 |
| TerminateProcess(`taskkill /F`、`child.kill`) | 下次開跑清除 `[S-I15]`(含孤兒) | 同左 | 同左 | 下次開跑視為殘留清除(不比對執行前快照) |
| 逾時 | `[S-I11]` | 不適用 | 同正常收尾路徑 | 同正常收尾路徑 |

## 4. 已知限制

- **Windows 之 SIGTERM 無法由外部送達**: `taskkill /F`、`child.kill()`、`process.kill(pid)` 皆為 TerminateProcess, 處理器來不及執行; 此時由下次開跑清除. 真實訊號只有主控台事件(Ctrl-C→SIGINT、Ctrl-Break→SIGBREAK、關主控台→SIGHUP).
- **孤兒之辨識有界(刻意之取捨)**: 未曾被取樣之孤兒(服務起來後、下一次取樣前父鏈就斷)殺不到: 占埠者收尾大聲報錯、實例保留、離開碼非 0, 手動停掉後重跑清除(`[S-I12b]`、`[S-I27]`); 不占埠也不鎖實例者留在機器上, 只有 `killSkipped` 有紀錄. 寧可殺不到也不誤殺. 取樣間隔 10 秒(使用端之回饋 由 30 秒縮短).
- **`run.stop` 之 `taskkill /T` 未自行走訪**: 實測對「ppid 恰為根而起始早於根」之假子行程不下殺(`experience.md`), 維持原行為; 根已結束時 `run.stop` 不動作.
- **殘留清除不以埠殺行程**: 上一次之埠上之監聽者可能已是他人之服務(第 0 組即正式埠), 故只依 S-V1; 其餘由配發埠避開或擋下並列出.
- **ports 須列全**: 未列入之埠不受預檢; 專案若另開固定埠(如 w-web-api 之 echo 11077), 跨實例自撞, 須以 `officialOnly` 或 `together` 排開.
- **接線檢查是文字掃描**(S-C4): 只證明有提及, 不證明接線正確; 正確性由專案導入時之首次等價驗證負責(全域技能 §5.2 第 7 點).
- POSIX 路徑(`ps`、`kill -9`)只有注入測試, 未實機跑過; 本機為 Windows.
- `durations` 不含 mocha 載入檔案之時間與 root 層 hook.
- 輸出夾名(S-O5)經共用 dayjs 之格式化: 同一行程之 dayjs 若被擴充 `preParsePostFormat` 且全域語系設為 `ar` 等非 ASCII 數字之語系, 夾名成為該語系數字且不插分隔(實測; 只設語系不影響). 屬 wsemi `now*2strp` 之行為, 已列回饋.

## 5. 改動範圍 → e2e 檔

本工具不碰瀏覽器, 無對應之 e2e 檔; 改動後跑 `test/unit-planE2eShards.test.mjs`、`test/unit-removeE2eInstance.test.mjs`、`test/unit-shardProcIdentity.test.mjs`、`test/api-shardKillIdentity.test.mjs`、`test/api-shardE2e.test.mjs`、`test/api-shardE2ePaths.test.mjs`(不用固定埠)、`test/unit-WPackageToolsE2e.test.mjs`; 改 `test/tools/procAlive.mjs` 跑 `test/api-shardProcAlive.test.mjs`、`test/api-shardE2e.test.mjs`; 改 `src/listDirLinks.mjs` 另跑 `test/unit-distTools.test.mjs`(`createDistGuard` 引用 `isLinkPath`); 改輸出夾名(S-O5, `stamp`)或升 wsemi 跑 `test/unit-shardOutDirStamp.test.mjs`.固定埠: 19200、19210、19300、19310、19400、19500(須空閒); 埠被占用改下一槽之案會用到 19500、19600 以內.

**變異測試只跑 `unit-shardProcIdentity`、`api-shardKillIdentity`**: 這兩檔之下殺一律走注入、不轉送; `api-shardE2e` 為真實下殺, 判定被變異時可能傷到無關行程, 只有不動判定之變異(如只移除紀錄、只減少下殺)才可跑; 使孤兒存活之變異另須於每項之後收掉本批次起之夾具服務(PID 於服務啟動時記下, 且起始晚於該項開始者).**路徑內判定(S-D1)之變異只跑 `api-shardE2ePaths`**: 其守門拒收案皆 `plan:true`、實跑案之 `workDir` 內有探測連結; 守門或排除失效時不會複製專案根進自己之內.`api-shardE2e` `[S-I5]` 之 `workDir`＝專案根案亦有探測連結, 但該檔仍屬上句之限制.

## 6. 變更紀錄

- 2026-12-04(rwpe): S-O5(預設輸出夾名之時間字串改由 wsemi `nowms2strp` 產生, 刪除自寫格式化; 格式與本機時間語意不變, 唯一差異為年份小於 1000 時補足四位〔實際「現在」不會發生〕; wsemi 依賴 `^1.9.97`).
- 2026-11-30(使用端之回饋): S-TH1(測試輔助改以 PID＋起始時間判行程是否仍在; 只改測試).
- 2026-11-30(使用端之回饋): S-L2(掛載點型目錄連結視為連結; README §5 之 2026-11-30 條).
- 2026-11-30(使用端之回饋): S-D1(`workDir` 守門與 `workDir`／`outDir` 之排除改經 wsemi `isPathInside`; README §5 之 2026-11-30 條).
- 2026-11-04(使用端之回饋): 新增 `runShardedE2e`、`planE2eShards`、`listDirLinks`、`removeE2eInstance`、`tools/shardE2e.mjs`、`tools/shardE2eReporter.cjs`.既有 API 之行為與簽章未變; 共用入口多四個鍵.
- 2026-11-04(使用端之回饋): 新增 S-V*、S-W*; 改 S-K1、S-S1、S-X3、S-F2; 鎖檔格式改變; `findProcessDescendants` 語意收緊(README §5).
- 2026-11-05(使用端之回饋): 拿掉環境區塊與工作目錄證據(S-V3、S-V4、S-V6、S-V9 改寫; `[S-V9b]`、`[S-V10b]`、`[S-I26]` 刪除, `[S-I12b]`、`[S-I28]`、`[S-V17*]`、`[S-W6]` 改寫); `treeSampleMs` 30→10 秒; 新增 S-P2～S-P4(被占用改下一個空槽、officialOnly 等待、預約)與 S-V10; 行程身分搬至 `src/reapShardProcesses.mjs`(README §5).
