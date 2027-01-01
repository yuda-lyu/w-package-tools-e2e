# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

較早之章節於 2026-12-26 抽出至下列各檔(只搬移,標題與內容不變;檔名之日期為所含最後一則之日期),需要時以項次或代號 Grep:

| 檔 | 內容 |
|---|---|
| `experience_20261121.md` | 2026-09-29 至 2026-11-21:套件維護與驗證;產製與比對;等待與輸入;分組多開;紅框 |
| `experience_20261213.md` | 2026-11-25 至 2026-12-13:測試不連 CDN;測試不連 CDN 之補強;安裝預算與 before 時限;noteOwn 之完成觀察點與取樣重試;日期與時間字串;占用者回驗之連線池、compareImageDirs 並排圖、cov;compareImageDirs 之輸入檢查、sizeA／sizeB |
| `experience_20261222.md` | 2026-12-14 至 2026-12-22:輸入參數之檢測與改用 wsemi 既有函數;isfun 全面替換、數字字串容差與失敗訊息格式 V19;itemsUnionBox 之可見邊界判定;截圖與穩定;非一般物件之 opt 與 K3 例外鍵;useSync、其餘入口之 getOptReader 與敵意輸入矩陣;createCdnLocal 之 install／suspendIn |

## 套件身分與相容紀律(最高優先)

- 本套件是 w-web-sso、w-web-perm、w-web-api、w-web-task 四專案 e2e 共用設施之發佈源.使用端一律經各自 `test/tools/e2eLib.mjs` 單一橋接引用(`export { default as X } from 'w-package-tools-e2e/src/X.mjs'`), 共用層與測試檔只自橋接 import.
- 各函數預設值即 w-web-sso 現行組態, 其他專案之差異以選項重現.新增函數或選項一律維持原預設行為(opt-in), 才不動到使用端既有標準圖.
- 會改變使用端標準圖像素之變更: 框幾何(`BOX_PAD`／`BOX_STROKE`／圓角、`itemsUnionBox` 之 fit 與 inkPad、`inkRect`、`gridContentBox`、`canvasInkRects`)、截圖序列(`captureStable` 之 settle、靜態影格、遮罩)、啟動旗標(`chromiumLaunchArgs`, 改動即全量重產)、依賴升版(w-playwright 所釘之 playwright-core 帶入之 Chromium, 2026-11-13 起本套件不直接依賴 playwright; pixelmatch 主版號之色差度量與 `src/pixelmatchOpt.mjs` 之任一選項, 2026-11-09 起為 pixelmatch 8, 見「pixelmatch 8 之比對參數」).改之前先評估, 發版說明明列, 使用端須重產受影響之圖並逐張審.
- 深層引用 `w-package-tools-e2e/src/<名>.mjs`, 無 `main`／`exports`: 任何檔都可被引用; 套件內不能以套件名引用自己, 測試一律以 `../src/` 相對引用.
- 共用入口 `src/WPackageToolsE2e.mjs`(2026-09-29, 仿 w-dispatch-ai 之 `WDispatchAi.mjs`): 匯入 `src/` 內其他全部模組並加 `BOX_PAD`／`BOX_STROKE`／`INK_PAD`, 依 README §1 分組排列; 引用它會一併載入全部模組與依賴(w-playwright、sharp).`tools/*.mjs` 為可執行腳本(引用即解析 argv, 無參數時 `process.exit(2)`), 絕不可匯入入口.`test/unit-WPackageToolsE2e.test.mjs` 以目錄列舉守門: `src/` 新增模組未登錄於入口即失敗(已以暫放未登錄之探針模組驗證會擋).
- 依賴只用 w-playwright(經 `launchBrowser`; 2026-11-13 起取代 playwright, 規則見 `sgud/rule/rulebook_launch.md`)、pixelmatch、pngjs、sharp、json5, 以及 wsemi(2026-10-30 起; 深層引用 `wsemi/src/<名>.mjs`, 清單見 `README.md` 之依賴說明, 不經 wsemi 主入口之 dist 全包; dayjs 由 wsemi 提供, `package.json` 不宣告); 不引入 lodash.外部副作用(exec、spawn、fetch、process、globalThis、寫檔函數或落點)皆可由 opt 注入, 行程類原語因此能以假物件單元測試.

## 功能與目的(2026-09-30 現況)

| 類 | 模組 | 目的 |
|---|---|---|
| 啟動 | `chromiumLaunchArgs`、`launchBrowser` | 確定性渲染六旗標(凍結陣列)與唯一 launch 出口; headless 預設之 GPU 光柵化與次像素字形使像素比對不確定.2026-11-13 起 `launchBrowser` 經 w-playwright(`wpw.launchChromium`, `autoInstall`／`installDeps` 為 true; 守門 `--disable-features` 由 w-playwright 合併); 原 `launchChromium`／`launchChromiumCore` 移除, 其下載與安裝之職責移入 w-playwright |
| 截圖 | `captureStable` | 標準圖截圖唯一入口: 排除「還沒穩定」與「穩定到錯的狀態」後連拍至相鄰兩張相同 |
| 截圖 | `waitColResizeOverlay`、`waitDrawerReady`(w-component-vue); `resetAgGridScroll`、`waitGridIdle`(ag-grid) | 技術棧就緒訊號: 元件狀態機優先於幾何輪詢 |
| 截圖 | `probeStuckTooltip`(w-component-vue) | 截圖前守門: 游標已移開而 hover 型提示框(WTooltip `mode='tooltip'`)仍顯示即拋錯, 防殘留凍結進標準圖; 置於 `beforeShots` 首位 |
| 紅框 | `captureStableWithBox`、`composeBox` | 截圖後以 sharp 合成紅框(不注入 DOM); 標準圖兼作操作手冊用圖 |
| 紅框 | `itemsUnionBox`、`gridContentBox` | 量測型目標: 框實際有內容之項目聯集, 不框整區空白 |
| 紅框 | `inkRect`、`canvasInkRects` | canvas(圖表)等無 DOM 目標: 收斂到實際墨跡再外擴留白 |
| 紅框 | `rowBoxSel`、`stepShots` | ag-grid 整列框選; 「每步兩張」(框目標 → 操作 → 等反應 → 框反應) |
| 遮罩 | `maskRegions`、`overlayRegions`、`overlayImageAt`、`cropRegion` | 凍不到之動態區: 填黑或以參考圖貼回 |
| 比對 | `assertBaselineMatch` | 反鋸齒感知像素比對加容差, 失敗留三聯組證據; 只比對不寫檔 |
| 產製管線 | `runBaselineCase`、`createBaselineGate`、`findOrphanBaselines`、`normalizeShots`、`openCasePage`、`createKnownDefect`、`getE2eMode` | 產製端與比對端呼叫同一案例函數; 截圖前篩選; 孤兒檢查; 已知缺陷分流 |
| 等待 | `waitUntilExist`、`pollUntil`、`waitAlertGone`、`withAlertHeld` | 偵測驅動等待(頁面內／測試行程端／提示浮窗消失), 取代固定秒數; `withAlertHeld` 停住會自行關閉之提示後截圖 |
| 輸入與斷言 | `typeIntoInput`、`typeIntoNthInput`、`collectDomText`、`pageHasText`、`assertTextSpec` | 受控輸入框之真人輸入(Pattern D); spec 衍生文字之語意斷言 |
| 生命週期 | `createServiceManager`、`registerCleanupHooks`、`probeHttp`、`createTempSettings`、`runIsolatedE2e` | 服務沿用或啟動、同步收尾、臨時設定、逐檔獨立 mocha 行程(`targets` 可點名檔案與 `--grep`) |
| 行程原語 | 所有權: `killOwnTree`、`isChildAlive`、`waitChildExit`、`pidExists`、`sleepSync`; port 政策: `killPortListeners`、`listenerPids`(`parseListenerPids` 已於 2026-10-30 移除) | 只殺自建行程樹並回驗; 專屬 port 之監聽者處置 |
| 驗證工具 | `snapshotBaselines`、`diffBaselineSnapshots`、`compareImageDirs` | 證明「零標準圖變動」之快照與等價比對 |
| CLI | `tools/auditBoxes.mjs`、`tools/auditWaits.mjs` | 標準圖紅框六類盤點; 固定等待七類盤點(旗標只是候選, 須逐項判讀; 用法見 `sgud/proc/process.md`) |

## 為何自建而不用現成方案(對標 Playwright Test／jest-image-snapshot／BackstopJS)

- 標準圖兼作業主審閱之操作手冊: 紅框截圖後合成、檔名 `<flow>-<lang>-E2E-NNN-<序>-<kebab>.png` 可讀、該讓讀者看到之畫面不填黑.三者皆無紅框.
- 審圖制: 重產須授權並逐張審, 故以 `--names`／`--langs` 截圖前篩選與 `--write-mode missing|changed` 取代整批 `--update-snapshots`.
- 失敗證據永不覆蓋、不自動刪(Playwright 每次覆蓋): 偶發 flake 之當次證據常隔天才分析.
- 每案全新瀏覽器行程(確定性優先), 非每 worker 共用.
- 否決改用 @playwright/test 或 CLI 化: 與「scripts 只留 test」及審圖制衝突.
- 比對參數刻意較嚴: pixelmatch `includeAA:false`、threshold 0.1(Playwright 預設 0.2)、maxDiffPixels 100; 尺寸不同直接失敗.
- **pixelmatch 8 之比對參數(pm115b, 2026-11-09; 使用者裁示「有新版且沒問題就升, 破壞性更新連動更新」, 已升 `^8.0.0`)**: 選項集中於 `src/pixelmatchOpt.mjs`(`threshold:0.1`、`includeAA:false`、`checkerboard:true`), 各比對處展開之; **維持 0.1**, 理由(量測: 330 張真實標準圖取樣 110 張＋17 種擾動、真實 Chromium 1243→1254 跨版本渲染差異對、灰階全表): ①灰階判定與 7.2.0@0.1 一致率於 0.1 最高(98.96%; 0.09 為 97.74%, 0.11 為 98.54%, 0.12 為 96.89%且 8 在 0.12 起於中間調比 7 更寬鬆=放大容差); ②雜訊類(亮度 ±8／±16、單點 ±12／±20、模糊 σ0.5)110/110 通過同 7.x, 0.08 以下起誤報(亮度 +16 在 0.06 為 0/110 通過、0.08 為 106/110); ③改變類(文字塊、色塊、1px 平移、單點全對比、亮度 ±40)與 7.x 逐案相同, 0.16 以上漏掉亮度 ±40(0.2 為 110/110 通過=全漏); ④真實跨版本渲染差異對計數比(8@0.1／7@0.1)0.77～1.18, 平均 |ln 比| 於 0.08 與 0.1 並列最小(0.069)、0.12 為 0.111.**8 較 7 敏感處(度量本身, 不是參數)**: 近黑區 16～31 級明度差(整張亮度 +24: 7 為 0、8 平均 9826 px)、飽和色 16～31 級色偏(R+32 B−32: 7 為 0、8 平均 2237 px); 這些使下游既有標準圖可能比對失敗, 處置見 README §5(雙算後只重產「7 ≤ 容差 < 8 且目視畫面未改變」者).**`checkerboard` 保持預設 true 之理由**: 透明背景下半透明內容之真實改變, 7.2.0 偵測不到(卡片 opacity .8→1 計 0、半透明邊框 alpha .3→.6 計 0), 8@true 偵測得到(9955、1821 px), 8@false 更敏感(19908、2080); 噪聲面兩者在真實跨版本渲染對計數幾乎相同(260／260、713／739); 疊在有色塊上之遮罩 alpha 改變(.3→.45)則 7.2.0 與 8@true 皆 0、僅 8@false 為 8400, 為已知限制, 不為此偏離函式庫預設.**變異驗證**: 守門 `unit-compareMetric` 對 8 個變異體(threshold 0.09／0.11／預設 0.2、checkerboard false、includeAA true、三處呼叫不經 `pixelmatchOpt`)全數擊殺.證據見任務報告 pm115b.
- **pixelmatch 7→8 之色差度量不同, 無選項可還原(pm115, 2026-11-09 實測; 後經 pm115b 裁示升 8, 以下為升版前之差異記錄)**: 8.0.0 把色差由 YIQ(平方距離 `> 35215·t²`)改為 OKLab HyAB(距離 `> t`; 7.2.0 `index.js:56-70,214-249` vs 8.0.0 `index.js:364-534`), release notes 明載「計數會變、依賴確切計數或調過 threshold 者須重驗」.threshold 數值不能換算(灰階全表 98.96% 一致, 其餘兩向皆有: 黑與 24 級灰 7 判相同、8 判差異; 白與白減 28 級 7 判差異、8 判相同; `#ff0000` 與 `#ff2020` 7 判差異、8 判相同); 不透明圖之反鋸齒偵測兩版邏輯相同, 差異只在逐像素判定.**`checkerboard` 不是 8 才有**: 7.2.0 已有且預設 true(`index.js:28`), 但其圖樣以位元組偏移 `k` 取模(`k` 為 4 之倍數, 故紅通道背景恆為 48), 8 改以像素索引之雜湊, 而 8 之 `checkerboard:false`(白底)也不是 7.2.0 之預設, 兩版半透明判定 88% 一致、任何選項組合都不能重現; 勿再以「加 `checkerboard:false` 即等價」為前提.升 8 須先在各使用端以雙算(同一對圖各算 7 與 8)取得真實標準圖與當次截圖對之計數差, 不以放寬容差或重產標準圖吸收(使用者 2026-11-09 裁示改為升級並調適, 不再以「既有標準圖 0 張改變」為停下條件, 但仍不以放寬容差吸收).證據見任務報告 pm115.

## 已定之取捨(除非出現新證據, 勿重議)

1. **單一案例管線, 不做套件級產生器**: `runBaselineCase` 讓兩端「呼叫同一函數」, describe／it 留測試檔.否決 `defineBaselineSuite`: 四專案之流程拓撲、瀏覽器粒度、設定切換層級、多 describe、只比對案例、回傳形狀皆異構, 產生器須先吞下全部變體.`runBaselineCase` 與 mode 無關, 直跑 `--baseline` 與 mocha REGEN 兩種產製入口皆可用.
2. **全部斷言通過才寫檔**: 任一 semantic／verify 失敗該案一張都不寫.抽提前四專案之產製端幾乎都不跑語意斷言即寫檔(sso 14/14、perm 10/10、task 1/1; api 先寫圖後斷言), 這是本管線要消除之主因.
3. **`assertBaselineMatch` 只比對不寫檔**: 原 `regen` 旁路(第二條寫檔路徑、先寫圖後斷言)已移除, 傳入即拋錯.
4. **紅框截圖後合成、不注入 DOM**: 插入後又移除之暫時 DOM 偶發使整頁光柵化偏 1px.夾邊 `clampTo:'buffer'|'viewport'` 兩者皆提供(頁高 ≤ 視窗時等價).
5. **目標、遮罩、捲動量於截圖前同一時點量**.
6. **服務生命週期 v1 只有沿用政策(reuse)**: port 有回應即沿用、否則 spawn、只殺自建.own 政策(只用自建、佔用即拋錯、綁定失敗偵測、跨行程互斥)未入, 參考 w-web-task `test/tools/harnessLifecycle.mjs`.
7. **`restart` 不改一次性狀態; `cleanup` 重置一次性狀態**(抽提前各專案不一致, 以 sso 語意統一); 啟動失敗語意 `failureMode:'once'`(預設)或 `'sticky'`;**`'once'` 為「不重試」而非「吞錯」**(2026-12-21 起:首次拋原錯,其後與並發之呼叫拋 `E2E_START_FAILED`,原錯在 `cause`;原版其後之呼叫以 `st.pm.catch(() => {})` 吞錯而正常返回,使用端之包裝在首次失敗後再呼叫即誤以為服務已起——沿用自使用端之語意本身即缺陷).
8. **行程查詢工具不可用時原語回 null, 由呼叫端決定**: fail-closed 與否屬專案政策, 不寫死於套件.
9. **不收**: `maskBelowY`(四專案零呼叫端)、`waitMutationSettled`(api 時間窗與 perm 最近 n 筆兩種演算法未收斂)、程序級假時鐘(契約 C15; 四專案 e2e 未用, 無可驗證之用例).**留在各專案、不抽**: DB 重置與種子(資料模型各異)、伺服器注入語系模板之還原(各專案做法實質不同).
10. **sharp 不鎖精確版本**: 2026-09-29 實測 0.35.3 與 0.35.5 之紅框合成與 SVG 靜態影格逐位元相同; 跨次版本未實測.
11. **發布範圍維持既有政策**: 無 `files`／`.npmignore`, `test/` 隨發布; `tools/` 使用端需要, 不可排除.

## 注意事項: 生命週期與行程

- **`spawnSync` 之 `timeout` 只殺直接子行程**(2026-12-24 實測): 測試檔所起之瀏覽器、後端(`detached` 者)仍在.要連同子孫終止須以非同步 `spawn` 起行程, 逾時時以 wsemi `execProcessKillPid` 殺整棵樹; 父行程已先結束者之子孫找不到.
- **Windows 判斷檔案能否被取代**(2026-12-24 實測): `accessSync(W_OK)` 只看唯讀屬性、不看 ACL, 以 `r+` 開啟後立即關閉(不寫入, 內容與修改時間不變)才看得出 ACL 拒寫與他程式不共用寫入. 目標正被開著時之改名取代恆為 `EPERM`(重試無用); 開啟者准許他人刪除(Node.js 之 `fs.open` 即是)者可先移開舊檔再就位, 開啟者不准許他人刪除(許多以 C 執行階段函式庫開檔之程式即是, 如 Python 之 `open`)者連移開都是 `EBUSY`, 而 `r+` 仍開得成, 故只以 `r+` 檢查看不出.
- **mocha 之 `--fail-zero` 以已登記之案例數判定**(2026-12-24, mocha 12.0.3 實測): `describe.skip`、`this.skip()`(含 `before` 內)之案例計入而不算 0 個; 空檔、空 `describe`、整檔包在不成立之條件內者為 0 個而離開碼 1; 重複給或另給 `--no-fail-zero` 皆不能取消.
- **長時間持鎖而期間有同步工作者(如建置), 不可以心跳判殘留**: 事件迴圈被占住時 `createDirLock` 之心跳停住, 逾 `staleMs` 即被他行程接手.`createDistGuard` 把 `staleMs` 設為上限而只看持有者行程是否存在; 另以較短之 `staleMs` 之第二個實例只處理「鎖內沒有持有者資訊」(建鎖途中被結束)者.
- **驗「事件當下即寫檔」之案, 該事件須為最後一個事件**: 失敗之後另有通過之案時, 其寫入會順帶寫出先前之失敗, 拿掉失敗當下之寫檔仍通過(首版 `[SR1]` 之變異存活); 其後須緊接卡住之案.
- exit／訊號處理器內之非同步不會被等待 → `cleanup` 須同步(同步 `taskkill`).spawn 之子行程拖住事件迴圈, `exit` 事件要等迴圈清空 → 框架環境由 root after 主動收尾, 直跑則主函式末尾顯式呼叫 `cleanup()`, exit／訊號為備援.
- `registerCleanupHooks` 須於共用層模組頂層呼叫: 使 root after 排在 api 測試層強制退出之前.
- SIGINT 於 Windows 由外部送須 `AttachConsole`＋`GenerateConsoleCtrlEvent`, 且目標之 Ctrl-C 不得被繼承停用(見「注意事項: 分組多開」); 一般單元測試以注入假 process 覆蓋.
- 沿用政策之前提: 該 port 專屬本專案.沿用時無法確認對方跑的是哪份設定與版本(與開發服務共用 port 時尤其); `probeHttp` 之 `identify` 可驗專案識別, 但四專案皆尚未提供識別端點.
- 就緒判定只看 HTTP 回應; 服務遇 EADDRINUSE 不一定退出(w-web-task 實測), 沿用政策察覺不到綁定失敗(own 政策才偵測). **2026-11-05 pe312 起自建之服務於就緒後核對監聽者身分**(`judgePortOwner`): 修前真實重現 4 種位址之占用者與 portfinder 改埠, 全部被當成已就緒.
- **試綁定矩陣(2026-11-05 pe312 實測, Windows 11 26300, 證據 `bind-matrix.json`)**: 每種位址只和**同一位址**衝突: 占用者綁 `127.0.0.1` 只有 `127.0.0.1` 失敗, 綁 `0.0.0.0` 只有 `0.0.0.0` 失敗, 綁 `::`(Node 之 `listen(port)` 未指定位址即此, 雙棧)只有 `::` 失敗, 綁 `::1` 只有 `::1` 失敗. **`ipv6Only` 之 `::` 四種皆偵測不到**(pe316 起於 `checkPortFree` 加第 5 種試綁定 `{ host:'::', ipv6Only:true }`). 僅綁定未 listen 之 socket 同樣衝突, 但 wsemi 1.9.50 之查詢不列(`[]`).
- **五種占用形式 × 五種試綁定矩陣(2026-11-05 pe316 實測, Windows 11 26300, Node 24.22.1, 證據 `bind-matrix-five.log`、`probe-v6only.mjs`)**: 對角線 5 格 `EADDRINUSE`, 其餘 20 格皆可綁——**雙棧 `::` 與 `ipv6Only` 之 `::` 互不衝突**(雙棧占用者在場時 ipv6Only 試綁定可綁, 反之亦然), 所以第 3 種(雙棧)與第 5 種(ipv6Only)缺一不可; 每種試綁定只回報同形式之占用者, 沒有誤報. 前四種試綁定的選項要與舊版同形(不帶 `ipv6Only`): 帶了 `ipv6Only:false` 與不帶在 Node 等價, 但單元測試以「不帶」為判準釘住, 免日後被誤改.
- **測試替身取代 `net.createServer`**(pe316 `unit-checkPortFree`): `import net from 'net'` 之預設匯出是可寫物件, 於 `afterEach` 還原即可攔截 `checkPortFree` 內之 `net.createServer()`, 不必為測試加注入口; 必須還原(同一 mocha 行程內其他測試用真實 `net`).
- **fail-open 站點的真實暴露(2026-11-05 pe316 偶發)**: 第一次跑 demo 時(其他套件的負載試驗剛結束, 本次耗時 3 分 43 秒, 第二次同樣腳本 1 秒)出現「偵測子行程失敗, 照預約結果繼續」(位移 100 之偵測)與「占用者查詢失敗」——每個位移第一次偵測失敗之 fail-open 分支(`[PR20]`)在實務上走得到; 成因未查明(未重現; 推測為機器負載, 未證實). 見 `rulebook_port_reserve_space.md` §6.4.
- **TIME_WAIT 不會造成綁定失敗(2026-11-05 pe312 查實, 原回報為推測)**: 服務綁 `127.0.0.1`／`0.0.0.0`／`::`／`::1`、客端 IPv4／IPv6、伺服端先關(本地埠留 TIME_WAIT, 5 條與 500 條×3 共 1500 條)、硬殺、半關閉、真實 vue-cli＋真實 Chromium、真實 w-flow-vue e2e 跑完緊接再跑(11 條 TIME_WAIT 下第二輪仍得基準埠), 四種位址皆立即可綁. 回報之「`::` 失敗而其餘可綁」正是有 socket 占著 `::` 之簽章; 當時「占用者查詢失敗」是 1.2 萬條連線下舊查法超過 5 秒逾時, 故看不出是誰. **教訓: 查詢失敗時之推測不要當成因寫進使用端文件**; 判讀綁定結果先對矩陣.
- **`DefinePInvokeMethod` 預設把負回傳值轉為例外**(2026-11-05 pe312 測試抓到): 不設 `PreserveSig`, NTSTATUS 0xC0000004 直接拋例外, 放大重取永遠走不到, 靜默退回舊查法(結果正確只是慢, 只比對結果看不出來; 要斷言走的是哪條路徑, 故輸出帶 VIA 標記).
- **Windows 取行程表各法實測(2026-11-05 pe312, 約 300 行程, 證據 `load-bench/`)**: 無負載 Get-CimInstance 433 ms、Add-Type＋Toolhelp 410 ms(少 40% 行程: 非提權 OpenProcess 開不了系統行程)、Add-Type＋NtQuerySystemInformation 416 ms、Reflection.Emit＋NtQuerySystemInformation 331 ms; CPU 2 倍超載 33.2 秒、—、33.6 秒、5.5 秒(csc 與 WMI 都慢); CPU 4 倍超載加 2000 條連線 16.9 秒、—、8.8 秒、6.7 秒(負載高不一定較慢, 排程影響大, 看量級不看單次). 起始時間毫秒、父 PID、映像名與舊法 0 差異(PID 0 之映像名要自補 `System Idle Process`).**2026-12-21 第二輪(te1182)後自備查詢已移除, 改 wsemi `execProcessListSync`(同法 Reflection.Emit＋`NtQuerySystemInformation`, 退回 CIM); 本段實測保留作選法依據.**
- **netstat 之 `127.0.0.1:P  127.0.0.1:0  LISTENING  0` 不是監聽者**(2026-11-05 pe312 實測, 證據 `ghost-listen.json`): 服務結束後常見, PID 0、遠端 `127.0.0.1:0`, 四種位址照樣可綁、查埠回 `[]`; 同機之狀態欄錯置, 不是占用.
- **覆蓋使用端 `node_modules` 實跑時**(2026-11-05 pe312): 跑前記 `git status`, 跑後再比: w-web-perm 之非 e2e 測試會改寫受版控之 `db/wperm/*.mdb`(與本套件無關, 開跑前乾淨、跑後 8 檔異動); 以 `git cat-file blob` 取內容寫回並以 `git hash-object --no-filters` 回驗, 不用 restore/checkout. `git status` 空白才算還原完成; `node_modules` 則以雜湊清單回驗.
- **`spawn` 之主控台程式帶一個 `conhost.exe` 子行程**(`windowsHide` 亦然): 依身分走樹時會以 `chain` 帶到; 寫測試不要斷言「只殺一個」.
- `restart` 殺自建後等 port 釋放(上限 `portReleaseTimeoutMs`)再 spawn; 殺後仍被佔或無自建而被佔時, `killForeignOnRestart:true` 才殺監聽者——**只可用於專案專屬且於映射表明文登錄之 port**.
- 所有權原語與 port 政策原語分區: 所有權規則「絕不以 port 監聽者比對殺行程」, 只殺自建且仍存活者(已結束者之 PID 可能已被回收給無關行程); port 政策原語才殺監聽者.
- `netstat -ano` 不可加 `-p TCP`(只列 IPv4, 漏掉以 `::` 雙堆疊監聽者); 部分語系之 Windows 在地化狀態字, 故判監聽不依狀態欄(以外部位址為萬用位址判); POSIX `lsof` 以 exit 1 表示無人; 查詢工具不可用回 null, 呼叫端不得當成無人.**(2026-10-30 起此判定與解析全部委由 wsemi `execProcessPortPidsSync`, 見下條.)**
- **Windows 11 26300(＋KB5127936)之 netstat 不可信(2026-10-30 e2e01)**: 系統回報 TCP 狀態值錯誤——`netstat -ano` 會整列漏列新起之監聽(本機自起之 0.0.0.0 監聽 0/10 次列出; 修前碼 `listenerPids` 連續 5 次查詢前 3 次回 `[]`, 之後才查到)、對外連線之狀態反列 LISTENING(修前碼 `parseListenerPids` 因「狀態為 LISTENING」之或條件把它判為監聽, `killPortListeners` 照殺不相干之 PID)、系統監聽(135)之狀態字錯為 FIN_WAIT_1.故「誰在監聽某埠」不可單靠 netstat 文字: 一律用 `listenerPids`(wsemi: Windows 先 netstat, 查無或失敗再 `Get-NetTCPConnection -LocalPort`, 其查無才判無人), `[]` 只代表已確認無人, `null` 為失敗; 殺行程與身分確認要完整集合, 傳 `useBoth: true`(`killPortListeners` 內建).代價: 新起之監聽與無人之埠每次約 1 秒(走 PowerShell), exit／signal 處理器內傳較短 `timeout`.
- **`listenerPids`／`killPortListeners` 之 `opt.exec` 為 spawnSync 形(2026-10-30)**: `(prog, args, { src, timeout, maxBuffer }) => { status, stdout, error }`, 以 `src` 分派固定輸出; `killPortListeners` 之 `exec` 查詢與下殺共用(`src`: netstat／powershell／lsof／taskkill／kill, 非 Windows 之下殺為 `sh -c 'kill -9 "$1"'`, 因 `kill` 指令檔不一定存在而內建指令一定在).PowerShell 固定輸出之格式屬 wsemi 內部(標記行與 `R <埠> <遠端位址> <遠端埠> <PID>` 列), 集中於 `test/tools/portPidsFake.mjs` 一處, wsemi 改版時只改該處.`killOwnTree` 之 `opt.exec` 仍為 execSync 形(未改).
- **變異測試不可讓夾具之假 PID 走到真實下殺**: 夾具用 15816、16000、321 等假 PID, 若變異讓 `killPortListeners` 不用注入之 `exec`(用預設 `spawnSync`), 會以真實 `taskkill` 殺本機上恰好同號之行程; 此類變異不做(變異腳本檔內註明).預設執行函數之選項改以「真實子程序案 + 透傳攔截 `cp.spawnSync`(`syncBuiltinESMExports()` 使具名匯入看到替換)」驗, 不靠假 PID.
- 真實案之固定埠: `unit-procPrimitives` 用 19050(真實監聽)與 19051(真實子程序監聽), `unit-portOffset` 用 19030/18930; 新增真實案避開這些埠.
- `beforeSpawn` 做「服務啟動前必須完成」之前置(api 首次 build、perm 重建資料庫與 reseed); 沿用時不呼叫.
- 臨時設定落 `test/_tmp/`(`createTempSettings` 之 tmpDir 必填), 絕不可落 `./tmp`(AI 暫存區隨時被清, 後端讀不到設定即假失敗); `forbiddenKeys` 防覆寫測試實例固定之 port 與 log 目錄.
- **Windows 經 shell 之 spawn 會重新解析參數**(2026-09-30 實測, cmd.exe＋.cmd 批次檔兩層, 同 npx): `|` `&` 切出另一指令(`'E2E-0(0[2-9]|1[0-5])-'` → exit 255「'1[0-5])-' 不是內部或外部命令」)、`<` `>` 轉向(`>` 把輸出寫成 cwd 下之檔案且 exit 0)、`^` 與 `"` 被吃掉、空白拆成多個參數、已定義之 `%名稱%` 展開(皆 exit 0, 靜默改變篩選); 括號、`[ ]`、`!` `,` `;` `=` `*` `?` `\`、中文原樣傳遞; Node 24 另警告 DEP0190.`runIsolatedE2e` 因此於有本地 mocha 時以 `process.execPath` 直接執行 `mocha.js`(`shell:false`), npx 退路於 Windows 遇上述字元即於執行前拋錯.先前文件稱 `(` `)` 也會被當成語法, 實測不成立, 已更正.
- **spawn 之路徑以 `path.resolve(projRoot, …)` 組**: spawn 之 cwd 為 projRoot, `path.join(projRoot, 相對)` 在 projRoot 本身為相對路徑時仍是相對路徑, 子行程內會再疊一次.
- **明確給定之選項若會無效或被改寫, 拋錯而不靜默退回**: `mochaBin` 給了卻不存在時若默默改用 npx, 使用者以為用的是指定版本; npx 退路之參數改寫同理.
- **埠位移(2026-10-28, issue #19)**: 套件內組埠處只有 `createServiceManager`(盤點: `Grep "port|url|baseUrl" src`); `probeHttp`／`killPortListeners`／`listenerPids` 收完整網址或埠, 在其內再加位移會與呼叫端以 `resolveE2ePort` 組成者重複相加, 故不加.字串 url 之埠不等於基準埠時拋錯——不位移就會探測到他實例而「沿用」之.未位移時 `resolveE2ePort` 原樣回傳(不轉型), `createServiceManager` 之服務物件鍵序維持 `{readyTimeoutMs,url,...s}`(先建物件再指定 `url`/`port`), 自訂 probe 收到之物件與 1.0.10 逐位元相同.

## 注意事項: 收尾函數拋錯、時限與替身(2026-12-30)

- **下殺函數拋錯不等於行程已結束**: 紀錄先清再下殺者, 拋錯後該行程無人再收, 其後之啟動又把它當成可沿用之服務.次序為下殺成功才清紀錄; 只有 `cleanup`(已無下一次機會)照舊清掉.
- **「收掉後等埠放開」之測試, 替身不可於下殺當下即把埠設為無回應**: 那樣等待刪掉仍全綠(變異存活).改為下殺後再經 N 次等待才無回應, 並斷言起新行程時已等了 N 次.
- **時限之邊界要讓探測本身用掉時間**: 時鐘只由 `sleep` 推進者, 「經過時間恰為上限」只會出現在睡之後, 判斷睡或不睡之 `<` 與 `<=` 分不出來.探測替身內推進假時鐘 N 與 N-1 毫秒各一案.
- **`timeout` 為 0 而以「到期即停」之迴圈實作者, 檢查次數取決於機器快慢**(第一次檢查不足 1 毫秒時再多跑一次): 0 要另寫成明確之單次分支.
- **記錄用之函數(`log`)於收尾路徑拋錯會蓋掉原錯誤**: 收尾路徑之 `log` 一律隔離; 測試以「原錯誤仍在、其後之清理仍執行」為斷言, 不只看不拋.
- **同一時刻之多個對象須先一次登記再逐一等待**: 逐一「登記後等待」者, 等第一個時其餘尚未受保護.測試以第一個之登記掛住為前提, 檢查其餘之請求.

## 注意事項: 過場、讀取即拋錯之鍵與逾時守衛(2027-01-01, pe1592)

- **元件之狀態屬性只標記它自己那一段過場**: 抽屜之 `state` 只管平移, 佔版切換之寬度過場進行中它全程為終態. 以狀態屬性判靜止者, 另以 `getAnimations({ subtree: true })` 看執行中之過場; 只認 `CSSTransition`, 否則循環播放之載入圖示會使等待永遠等滿時限.
- **過場於下一次樣式計算才出現在 `getAnimations`**: 測試於改寫樣式後立即呼叫被測函數即可重現半途, 不必另造時序; 以「放行當下之寬度等於終值」為斷言, 不以經過之毫秒數.
- **`{ ...opt }` 與逐鍵 `try`／`catch` 都會吃掉讀取即拋錯之鍵**: 前者把呼叫端之原文帶出來, 後者使該鍵變成未給. 轉傳用 `rd.rest`, 合成新物件用屬性描述(`Object.defineProperties`), 因 `Object.assign` 與展開會再讀一次值.
- **轉交下層而本層亦要用之鍵, 兩處須為同一份**: 本層自原選項讀、下層自整批轉交之物件讀, 遇不可列舉之鍵即不一致(本層以視窗截圖算框之座標, 下層卻拍全頁). 本層改自轉交之物件取值, 或以所讀之值明給下層; 對拍之輸入須含可列舉、不可列舉、存取器、繼承、無原型各形.
- **「逾時即刪」之守衛檔有兩個動作之間隙**: 判定逾時後到刪除之間, 他行程可能已換成新守衛. 先改名移走、再看移走者是否仍逾時, 才不會刪到新的. 測試以替換 `fs.statSync` 於判定後換檔重現; 替身之持有者須為「已不存在」, 否則走不到守衛這一段而得到假紅.
- **取代自寫判定前先逐值對拍, 並看替身有沒有走到「實際採用」那一步**: 替身形狀不合者兩版都走預設, 差異 0 沒有意義. 每鍵每原因每行程只警告一次, 同一行程內先跑改前再跑改後時, 後者少一則警告是假差異.
- **同一判定換成共用函數時, 差異超出事先所列者即停在該站**: 例: 連結判定改用共用函數後, 上層資料夾不可列舉之掛載點由「是連結」變為拋錯, 這一格事先未列, 故不改.
- **測試間之警告去重會形成次序相依**: 以 `debug` 警告為斷言之案, 開頭先 `getOptReader.resetWarned()`; 只在全套次序下通過者, 挑檔執行(如變異檢查)時即紅.

## 注意事項: 對外之網址與相對路徑(2027-01-01)

- **網址之遮蔽不以參數名判斷**: 名單必有遺漏(自訂簽章、識別碼), 改為查詢參數一律不輸出; 主機與路徑保留, 仍看得出是哪一個檔.
- **底層錯誤會把網址拆開印**: 帳號、某個參數值可單獨出現在 `fetch` 或 `URL` 之錯誤內, 且可能已百分比編碼. 除處置文字內之網址外, 另以該次網址之查詢值與帳密作清單遮蔽; 只有帳號而沒有密碼者, 帳號即憑證.
- **盤點以「交給使用端之每一個欄位」為單位, 不搜遮蔽函數之呼叫處**: 從未呼叫它之欄位(下載紀錄檔、`missing[].url`、告警)在後者看不見.
- **驗遮蔽須含不可列舉之屬性與 `cause`**: 只看 `message` 會漏掉錯誤物件所附之原錯誤; 以 `util.inspect(err, { depth: 8, showHidden: true })`、`JSON.stringify`、`message`、`stack` 四形查原字串與百分比編碼(`test/tools/leakForms.mjs`).
- **相對路徑在非同步函數內何時定案**: 第一個 `await` 之後才 `path.resolve` 者, 其間工作目錄一改即讀寫到別處, 而沒有任何訊息. 一律於進入函數、第一個 `await` 之前定案; 回傳物件者於建立當時定案, 其方法不再重算.
- **定案後交給使用端函數之值會變**: 改在開頭轉成絕對路徑, 則鉤子(`writeFile`、`toCompare`、`spawnFn` 之 `cwd`)收到之相對路徑也成為絕對路徑, 屬破壞性變更, 須寫入 README; 訊息內之路徑則維持使用端原本所給之寫法.

## 注意事項: 狀態記號、容差與檔名序號(2026-12-29)

- **狀態記號要逐一列出每個離開路徑之值**:`createServiceManager` 之「起過」記號只有設、沒有清,收尾後再啟動便把他人之服務當成自己的.盤點法:列出狀態物件各欄,對「起成功、就緒前失敗、起行程即拋錯、重啟、收尾」各填一格,空白或沿用舊值者即為缺口.
- **清掉記號之後,還要想到舊行程片刻才結束**:一有回應即判為他人,會把自己正在結束之舊實例誤判.`restart` 本來就先等埠放開,啟動亦須如此.
- **改行為前先以函數名搜既有測試之標題與斷言**:`[PR81]` 釘住「收尾後照舊沿用」,與裁定相反,到全部單元檔一起跑才轉紅.先搜 `cleanup()` 之後再呼叫者即可先看到.
- **同一個選項由兩端各自讀取者,兩端必須是同一個函數**:產製端只收整數而退回 100、比對端收小數,兩端各自之測試都綠,只有同一輸入走完兩端才看得出(`unit-maxDiffPixels` `[MD-C]`).
- **反向之邊界判定擋不住 `NaN`**:「寬不大於 0 即略過」對 `NaN` 不成立.判定寫成正向(`寬 > 0 && 高 > 0` 才處理),並只寫一份.
- **`Math.min(A, B)` 之兩端都要問「哪個是使用端給的」**:`pollUntil` 以內建預設夾住使用端明給之期限,文件寫的是照給定值.
- **檔名序號以實例計數者,同行程兩個實例會撞名**:計數放模組層,並以 `flag: 'wx'` 建立;只改計數,遇到前一個同 PID 行程所留之檔仍會覆寫.
- **會留下鎖夾之測試檔,`before` 要先清自己之暫存夾**:一次執行被強制終止後,同名資料夾內之 `.lock` 使下一次之各案一直等待.機械變異時表現為「某一項逾時之後,每一項都逾時」,其後之結果全部不可信,須清掉殘留後整組重跑.
- **驗「有等它完成」之替身,要到下一輪事件迴圈才完成並記下**:替身於呼叫當下即記錄者,拿掉 `await` 仍然全綠(`unit-elementHandleDispose` 之 `dispose`).
- **對拍腳本之「皆相同」先查有沒有走到被測處**:兩邊都因鍵名寫錯而在入口拒絕,結果也是相同.列出錯誤訊息之分佈,並確認每一處植入之差異都驗得出.

## 注意事項: 收尾、並行與座標(2026-12-28)

- **先記「已完成」再等待,並行呼叫即提早放行**:`routeBrowser` 原於掛接前記錄目標,第二個呼叫者看到記錄就返回而攔截尚未生效.記的應是進行中之 Promise,完成後才成為「已掛接」,失敗則清掉記錄;同類寫法以「`await` 之前寫入旗標或 Map」搜尋.
- **收尾與進行中之非同步流程並存時,每個 `await` 之後都要重新確認仍可繼續**:只在入口檢查一次,收尾落在等埠、等前置、等就緒期間者仍會起行程.以世代編號(收尾時加一)核對,較布林值可靠.
- **Playwright 之 `timeout: 0` 是不逾時**,與多數自訂函數之「立即」相反;把使用端之值原樣轉交前須先處理 0.`page.waitForFunction` 給很小之正值亦可能一次都未判定就逾時,只檢查一次者改以 `page.evaluate` 判定.
- **座標夾邊要連寬高一起算**:左上角夾到 0 而寬高不減,遮罩會多蓋右側而少蓋不到左側,圖上看似正常.先取兩端再相減,四個函數共用一份.
- **截圖座標換算之測試不用被測函數自己之座標**:目標塗純色,自輸出圖找其像素範圍,框與遮罩須與之相符;且斷言已捲動,未捲動時各座標系相同,驗不出差別.
- **量框之替身須依引數形狀分派**:`page.evaluate` 一律回 `null` 之替身,使遮罩量測得空而案例照過.
- **機械變異分組跑**:一次給全部測試檔時,會起子行程之測試使單一行程模式退回逐行程,每個存活者約 27 秒;依原始檔分組、只配直接相關且不起子行程之測試檔後降為 0.1 至 0.5 秒,存活者再以其餘測試檔重跑.
- **收尾之測試逐一事件中止**:先釘住完整流程之事件次序(探測、等待、掛鉤、起行程、核對),再於第 n 個事件之內執行收尾,斷言其後沒有任何事件(`unit-serviceCleanup` `[SG20]`).只驗「以固定訊息拒絕、沒有存活行程」者,拿掉大半之中途檢查仍會通過,因為最後一道檢查會補上.
- **斷言失敗訊息不帶系統錯誤碼**:變異工具把訊息含 `EADDRINUSE` 等字樣之紅案視為環境占用而不計為被殺.比對埠之查詢結果時比長度或 `free` 欄,不把整個結果物件交給 `deepEqual`.

## 注意事項: 耗時上限之斷言(2026-12-24)

- 整機滿載時,起一個 `cmd` 可逾 20 秒,一次本機連線探測可逾 400 毫秒,全套因此紅 3 案而程式無誤.
- 「不等待」「每 N 毫秒一次」看交給計時器之毫秒數(`unit-inputChecks` 之 `timerLog`)或以假時鐘推進,不看實際耗時.
- 只能看耗時者(真瀏覽器),把「錯誤行為」之耗時拉到 60 秒以上(明給 `timeout`),上限取其一半;不以 500 毫秒或 1 秒為上限.

## 使用端依賴之選項(改預設值前須顧及; 2026-09-28 紀錄, beforeShots 列 2026-09-30 複驗, 其餘未逐專案複驗)

| 面向 | sso | perm | api | task |
|---|---|---|---|---|
| settle | `[waitColResizeOverlay, waitDrawerReady]` | 同 | 同 | 同 |
| beforeShots | `[probeStuckTooltip]` | `[probeStuckTooltip, resetAgGridScroll]` | `[probeStuckTooltip]` | `[probeStuckTooltip, resetAgGridScroll]` |
| strict 來源 | `E2E_STRICT_CAPTURE` | 同 | `strictDefault: () => REGEN` | `E2E_STRICT_CAPTURE` |
| 紅框夾邊 | 預設(buffer、有過小守門) | `clampTo:'viewport'`、`guardSmall:false` | 同 sso | 同 perm |
| rowBoxSel | 預設 | `order:['center','pinned-left']` | — | 同 perm |
| waitUntilExist 逾時 | 預設 10000 | 15000 | 15000 | 15000 |
| 產製入口 | 直跑 `--baseline` | 直跑 | mocha REGEN | 直跑 |
| 生命週期 | reuse、`killForeignOnRestart` | reuse、`beforeSpawn` 種子／reseed、探測 status<500 | reuse、`beforeSpawn` 首次 build | 專案自有 own(行程原語改用本套件) |

註: beforeShots 列之 `probeStuckTooltip` 目前為各專案 e2e-setup 之本地版(1.0.2 無此函數), 由 captureStable 包裝恆置首位; 呼叫端給 `beforeShots` 時只取代其後之預設.

## 待辦與後續

- **使用端切換(已完成; 2026-09-30 複驗)**: 四專案 `test/tools/e2eLib.mjs` 前綴皆為 `'w-package-tools-e2e/src/'`(安裝 1.0.2); w-web-sso 之 `srcPack/` 已移除; 四專案內 `srcPack` 字樣只剩沿革註解與 sso ADR-071／072 之歷史紀錄, 無可執行之 `srcPack/tools` 指令; 全域技能已無 srcPack 字樣.原步驟④(以 `snapshotBaselines`／`diffBaselineSnapshots` 確認標準圖不變)之實跑紀錄在各專案, 未於本套件端複驗.
- **1.0.3 發布後之使用端步驟**(該批變更自 1.0.3 起, 2026-09-30 發布; 2026-10-01 以 npm tarball 查證 1.0.3／1.0.4／1.0.5 皆含、1.0.2 無; npm latest 1.0.5): ①升本套件並確認實裝版本, 不連帶升 playwright——**已完成**(2026-10-01 查: 四專案安裝與宣告皆 1.0.3) ②`e2eLib.mjs` 加匯出 `probeStuckTooltip`, e2e-setup 本地版改為委派套件版(經 `createError` 帶專案訊息)——**已完成**(四專案 e2eLib 皆已匯出, e2e-setup 之同名函數改呼叫 `pkgProbeStuckTooltip`) ③跑比對端: 預期只有空表截圖失敗(建議文件列 sso adduser E2E-009-2、deleteuser E2E-005-2、perm targets E2E-009-2, 各兩語系共 6 張; 以實跑之失敗清單為準, 多階段案例以 `compareAll:true` 才列得全), 取得授權後以 `--write-mode changed` 重產並逐張審, 其餘圖須不變——未於本套件端查證 ④`run-e2e-isolated` 可改用 `targets` 只重跑受影響案例; api 自寫之 runner 可改用套件版——未查證 ⑤全域技能同步——**已完成**(SKILL.md 提示框殘留列與 contract §0.5 之 C6／C7／C13／驗證列於 2026-09-30 12:39 已改為 1.0.3 起; 2026-10-01 補: SKILL.md §7.4 量測型目標之空表訊息外擴、§9.2 逐檔 runner 之 `targets`、contract C7 原留白 3–4px 之更正、驗證列之 npx 退路守門與 `mochaBin`).
- **後續候選(未納入)**: own 政策、`ensureRefImage`(參考片段自舉, 須連帶涵蓋 outDir)、`waitMutationSettled`、openApp／setLang、typeIntoCell、SVG path 定位、遮罩遮擋判定(SKILL §8.2)、跨行程互斥、echarts 圖例讀取器(perm `readStaLegend`).
- **已知缺口(未修)**: `README.md` 既有之 Documentation 連結(github.io)回 404.(原列之 `src/WPackageToolsE2e.mjs` 範本檔 lint 錯誤, 已於 2026-09-29 補齊共用入口時一併消除.)

## 抽提與移入紀錄(摘要)

- 2026-09-27～28: 四專案 e2e 共用層各一份(sso 848 行、perm 1081、api 711、task 522＋harness 736), 同一契約之四個變體已漂移(啟動旗標、strict、紅框畫法、cleanup 同步性、篩選語意、產製端斷言各異), 抽提至 w-web-sso 之 `srcPack/`; 經三方審查定案, 四專案經各自橋接實跑全綠(srcPack 167/167、sso 276/276、perm 162/162、api 71/71、task 26/26), `./testPending/` 零新增.
- 2026-09-29: 移入本套件——`src/` 51 模組(48 檔逐位元相同, 3 檔只改註解或同值字面)、`tools/` 2、`test/` 13(刪轉接檔 1 案); 移入後 `npm test` 184 passing, 使用端(tarball)驗收 14/14.同日三份設計文件抽提至本檔後刪除.
- 2026-10-20: 依 Gitea issue #4／#5(使用端提出)增已知缺陷之部分截圖(`createKnownDefect` 之 `shots`、`runBaselineCase` 之 `defectStages`)與 gate 之 `noteKnownDefect`／`finalize` 摘要(細節見上與 `sgud/rule/rulebook.md`).
- 2026-09-30: 依使用端建議文件(`建議w-package-tools-e2e調整.md`)增 `probeStuckTooltip`、`gridContentBox` 之 `noRowsPad`、`runBaselineCase` 之 `[write]` 日誌、`runIsolatedE2e` 之 `targets`／node 直接執行／`mochaBin`; 另補 `mochaBin` 路徑解析與拋錯、npx 退路之參數守門.`npm test` 201 passing、lint 0; `probeStuckTooltip` 真元件驗收 6/6; `runIsolatedE2e` 以相對 projRoot 與含 `|` 之 grep 實跑(命中 2 案 exit 0; 對不到任何案例時經 `--fail-zero` 判失敗).
