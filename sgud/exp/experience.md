# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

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
| 等待 | `waitUntilExist`、`pollUntil`、`waitAlertGone` | 偵測驅動等待(頁面內／測試行程端／提示浮窗消失), 取代固定秒數 |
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
7. **`restart` 不改一次性狀態; `cleanup` 重置一次性狀態**(抽提前各專案不一致, 以 sso 語意統一); 啟動失敗語意 `failureMode:'once'`(預設)或 `'sticky'`.
8. **行程查詢工具不可用時原語回 null, 由呼叫端決定**: fail-closed 與否屬專案政策, 不寫死於套件.
9. **不收**: `maskBelowY`(四專案零呼叫端)、`waitMutationSettled`(api 時間窗與 perm 最近 n 筆兩種演算法未收斂)、程序級假時鐘(契約 C15; 四專案 e2e 未用, 無可驗證之用例).**留在各專案、不抽**: DB 重置與種子(資料模型各異)、伺服器注入語系模板之還原(各專案做法實質不同).
10. **sharp 不鎖精確版本**: 2026-09-29 實測 0.35.3 與 0.35.5 之紅框合成與 SVG 靜態影格逐位元相同; 跨次版本未實測.
11. **發布範圍維持既有政策**: 無 `files`／`.npmignore`, `test/` 隨發布; `tools/` 使用端需要, 不可排除.

## 注意事項: 截圖與穩定

- `captureStable` 序列不可調換: 停滑鼠 → 初始等待(1500ms, 涵蓋 setTimeout 延遲顯示; `animations:'disabled'` 不快轉 setTimeout) → settle → 凍 inline SVG SMIL → 等樣式表(2026-11-24 起;字型宣告於樣式表內,故先於字型) → 等字型 → beforeShots → `<img>` 動畫區處理 → 連拍(8 × 200ms).
- 雙重 rAF 之表格 idle 已驗證無效(純文字簽章抓不到 1px 位移) → `waitGridIdle` 以「內容＋容器／標頭／列幾何＋捲動量」簽章連續穩定判定.
- `strict` 未給時於**每次呼叫**求值 `strictDefault()`: 若於 import 時求值, 產製端在 import 之後才設 `E2E_STRICT_CAPTURE` 會靜默失效.
- `<img>` 內 SVG SMIL 由 image pipeline 渲染、DOM 凍不到: 預設 `imgSmilFill:'static'` 貼去動畫之靜態影格(填黑會讓手冊之連線中畫面變黑方塊), 超界者退回填黑.座標須與截圖座標系一致(`smilRectBasis:'auto'`): 抽提前四專案之全頁截圖皆用視窗座標, 頁面捲動後遮罩落錯位置、動畫露出, 且 Chrome 暫停視窗外之 `<img>` 動畫 → 連拍「穩定」在不固定影格(頁高 ≤ 視窗時兩者等價, 故長期未被觀察).
- 截圖相關之等價測試: 每次截圖前重新載入頁面, 並有反向對照(拿掉掛鉤必不同); 同一頁先後截兩次會「搭便車」吃到前一次已等完之狀態, 測不出差異.
- `openCasePage` 之 viewport 等確定性參數由專案以 `contextOptions` 給定, 不給即 Playwright 預設 1280×720; 抽提期紀錄 sso 用預設、perm／api／task 用 1440×900.改此預設會動到使用端像素.
- **提示框殘留與 `probeStuckTooltip`**(2026-09-30): 游標下節點被移除替換後, 瀏覽器未對觸發區派發 mouseleave → hover 提示框殘留並被凍結進標準圖(成因、判別與處置見全域技能 role-coder-for-test-e2e 之提示框殘留列).Playwright 1.62.1 之預設啟動參數停用 `BoundaryEventDispatchTracksNodeRemoval`(使用端 `playwright-core/lib/coreBundle.js`; issue #38568), 本套件鎖檔之 1.63.0 其 `lib/` 查無此字(不再停用): 同一測試於兩版之邊界事件語意不同.`probeStuckTooltip` 以 WTooltip 內部結構辨識(`$refs.divTrigger`／`divContent`、`props.mode`、`data.valueTrans`), 元件改寫時會一律回空而不報錯; 套件測試只用模擬元件樹(`test/e2e-probeStuckTooltip.test.mjs`), 真元件另以 Vue 2.7.16＋w-component-vue 2.5.24 之 UMD 頁驗收 6/6(作法見 `sgud/proc/process.md` 之升級複驗).
- **瀏覽器之應用程式語系決定 generic 字族之字型**(2026-11-21 pte440;Windows、zh-TW 系統語系之本機實測): Chromium 156(headless shell revision 1248)之 `navigator.language` 繼承系統語系 zh-TW, Chromium 159(revision 1255)預設 en-US.`sans-serif`、未指定字族(`initial`)、`Roboto, sans-serif`(Roboto 未安裝)之拉丁字於 156 為微軟正黑體、159 為 Arial／Times New Roman(14px 行高 19 → 16、寬約 −6%); 中文字之後備字型 156 為微軟正黑體、159 為 **Microsoft YaHei**(簡體字形; `Arial, sans-serif` 亦然; 14px 高 19 不變, serif 之中文 PMingLiU 17 → 19).Playwright 版本不是變因(1.64.1／1.65.1 × 兩修訂四格同此), context 之 `locale` 選項不改字型(只改 `navigator.language`); 只有啟動參數 `--lang` 改得到: 159 加 `--lang=zh-TW` 與 156 預設之截圖逐位元相同(6 種樣本頁), 156 加 `--lang=en-US` 重現 159.明列 `'Microsoft JhengHei'` 字族之頁面兩版逐位元相同.探測取字型用 CDP `CSS.getPlatformFontsForNode`.
- **旗標組固定語系(`--lang=zh-TW`)之落地與測試**(2026-11-21 pte585): 旗標組加第七項 `--lang=zh-TW`;w-playwright 1.0.3 對語系之規則為「呼叫端 `args` 已有語系開關(`--lang=`、`-lang=`、大小寫、無值皆算)者原樣保留、不補,給兩個即兩個;`opt.lang`(語系字串或 `false`)於 `args` 已有語系開關時被忽略」,故 `launchBrowser` 若無條件把 `--lang=zh-TW` 放進 `args`,呼叫端自給之 `opt.args` 語系會變兩個、`opt.lang` 會被吞掉——本套件於呼叫端自給語系(`opt.args` 含語系開關、`opt.lang` 為 `false` 或有效字串)時去掉旗標組之 `--lang`(R-LB-6).**測試陷阱**:在 zh-TW 之 Windows 本機,w-playwright 1.0.3 自補之主機語系恰為 zh-TW,與固定之 `--lang=zh-TW` 結果相同——未模擬主機語系時,修前版本之「預設得 zh-TW」「無效 `opt.lang` 仍得 zh-TW」「真命令列恰一個 `--lang=zh-TW`」皆為綠,測試無鑑別力(首跑修前版本 7 條紅,補上以 `Intl.DateTimeFormat` 替身模擬主機語系〔`test/tools/withHostLang.mjs`;w-playwright 每次合併才讀、不快取;須涵蓋 `launchBrowser` 之整個呼叫〕後增為 10 條紅).實測(模擬主機 en-US):修前 `navigator.language` 為 en-US、sans-serif 之中文字 Microsoft YaHei、拉丁字 Arial;修後 zh-TW、皆微軟正黑體(CDP `CSS.getPlatformFontsForNode`,Windows 上家族名為在地名「微軟正黑體」,故斷言以「微軟正黑體|Microsoft JhengHei」比對);呼叫端 `--lang=en-US` 得 en-US／Arial／YaHei,`opt.lang:'ja-JP'` 得 `navigator.language` 為 `ja`(Chromium 正規化)與 Yu Gothic.本輪另獨立重驗「159＋旗標組對 156 逐位元相同」:同一 Playwright 1.65.1 以 `executablePath` 驅動本機之 156(`chromium_headless_shell-1248`)與 159,三種樣本頁(中英混排含表單控制項、表格與粗體小字、未安裝字族之後備與明列正黑體)之 640×300 全頁截圖:159＋旗標組 vs 156(`lang:false`,繼承主機 zh-TW)三頁皆 `Buffer.equals` 為 true;159 無語系旗標 vs 156 三頁皆 false.(探測腳本已隨 `./tmp` 清除;修訂資料夾隨 `playwright install` 回收而可能不存在,見回饋 2026-11-09 第 2 列.)

- **截圖就緒條件之樣式表與捲動**(2026-11-24 twe1;Chromium 159 headless shell、w-playwright 1.0.3、本機實測;規則見 `sgud/rule/rulebook_ready.md`):①`<link rel=stylesheet>` 之 `sheet`:載入中為 null;載入完成非 null;**404 與連線重設亦非 null(空表)並觸發 error**;SRI 不符則 `sheet` 留 null 並觸發 error——故「sheet 為 null」只表示「載入中或少數 null 型失敗」.Resource Timing:同源 404 之 `responseStatus` 為 404、連線重設為 0;他埠(跨來源)載入成功者亦為 0(未帶 Timing-Allow-Origin);`page.setContent`(about:blank)上之跨來源樣式表與 `file:` 頁之樣式表**皆無紀錄**——以紀錄判失敗只可用於 http(s) 同源.②Chromium 159 之 headless(headless shell 與 `channel:'chromium'` 皆然)預設**不播放程式觸發之平滑捲動動畫**:`scrollIntoView({behavior:'smooth'})`、`scrollTo({behavior:'smooth'})` 即時完成(逐 rAF 取樣首格即終點;`reducedMotion` 三種設定相同);加 `--enable-smooth-scrolling` 才有動畫(約數百 ms),`--enable-features=SmoothScrolling` 無效.使用端回報之截斷(scrollTop 254／267)發生於 Chromium 156——升 159 後該情形在預設環境不會出現,測試須以 `--enable-smooth-scrolling` 重現.③截斷之機制:Playwright `locator.scrollIntoViewIfNeeded` 先等元素 stable 再送 CDP `DOM.scrollIntoViewIfNeeded`(Chromium 以 instant、scroll sequence 執行),目標本身為完整可見之捲動容器時 stable 立即成立,其瞬間捲動中止進行中之平滑捲動(被截斷者不必是目標本身之捲動).**不可改為「完整可見即略過呼叫」**:略過會一併略過 Playwright 之 stable 等待,動畫中之目標(彈窗滑入)量框會落在中途;故改為先等捲動靜止再照常呼叫.④測紅框時之取點:按鈕中心落在文字墨跡上(取到 74,0,0 而非底色 200,0,0),取樣點避開文字.
- **`pollUntil` 之期限**(2026-11-24 twe1):`setTimeout` 之延遲超過 2^31-1 毫秒(含 Infinity)即約 1ms 觸發——以「距整體逾時之剩餘時間」為單次期限時,`timeout: Infinity` 會使每次判斷約 1ms 即被放棄(獨立複審抓到;已夾上限並以 `[PU-A8]` 守).被放棄之判斷:race 內已以 `p.then(ok, err)` 掛上處理,其後之 reject 不會成為 unhandledRejection(另加之 `p.catch` 為冗餘,對應變異為等價).不得於判斷成立後 abort 其 signal(回傳值可能是未讀完本體之 Response).
- **`createDistGuard` 之路徑**(2026-11-24 twe1):`snapDir` 與 `distDir` 皆為遞迴刪除之對象;參考之使用端實作只守 `distDir`,`snapDir:'src'` 會刪光原始碼(獨立複審抓到)——兩者皆限 `projRoot` 之內,且刪 `snapDir` 前核對其內只有本工具所建之項目.Windows 上 `fs.readdirSync(…, { withFileTypes:true })` 之 Dirent 對 junction 回 `isSymbolicLink()` 為 true、`isDirectory()` 為 false(`[DS-05]`、`[DG-07]` 實測),故「略過連結」之判斷拿掉後仍不會跟進(對應變異等價).

## 注意事項: 紅框

- **找不到目標、尺寸為 0、夾邊後過小一律拋錯**, `allowNoBox:true` 才容許無框.殷鑑: `[style*="padding:10px 15px"]` 永不命中(瀏覽器序列化為 `padding: 10px 15px;`), 靜默回無框圖, 兩張無框標準圖比對永遠通過; 有無框只能以像素掃描(`tools/auditBoxes.mjs` 之 noBox)證明, 不能以呼叫的函數名判定.
- **被蓋住檢查**: 目標中心之最上層元素非目標本身、子孫或祖先即拋錯(框了被彈窗蓋住的東西); 全量盤查時設 `E2E_COVER_CHECK=warn` 只告警.
- **捲入會製造假畫面**: 目標比其可視區大且已部分入鏡時, 捲入只會改變版面; 使用者此刻不會捲動者(切分頁後之整個檢視面板)用 `scrollTall:false` 或 `itemsUnionBox(loc, { scroll: null })`; 預設仍捲入並印 `[box-scroll]`.
- **框壓字**: 框幾何為目標 ±6(`BOX_PAD`)、5px(`BOX_STROKE`)描邊內縮, 框內緣只距目標 1px; 無可見邊界且緊貼文字之目標改用 `itemsUnionBox(目標, { fit: true })`(可見內容一律外擴 `INK_PAD`=4), canvas 矩形用 `inkRect`.**不要改全域框幾何**(牽動上千張既有圖).
- **元素矩形不是字形墨跡**(2026-09-30): 文字元素之矩形含行框於基線下方等空間, 以矩形推論「框壓字」會失真.使用端建議文件稱 `gridContentBox` 空表訊息「壓字」, 以 `tools/auditBoxes.mjs` 掃描並裁切放大實測 6 張為字形距框內緣 3–4px(未壓字, 但低於技能 §7.3-8 約 5px 之要求).處置: 空表「無資料」訊息四周外擴 `noRowsPad`(預設 `INK_PAD`=4, 同 fit 之文字外擴), 聯集後仍夾在表格框內; `noRowsPad:0` 重現舊行為.空表截圖之紅框底因此下移 4px, 有資料列之分支不變.
- **框線不蓋框外內容**: 框線置於與相鄰項目「可見範圍」之間隙正中(以含透明內距之元素框取中點, 會把框線拉回目標自身之字); 浮層(position:fixed)外之內容以命中測試找; 圖表程式庫回報之文字／圖例矩形常比字形寬約 3px, 先經 `canvasInkRects` 收斂再給 `inkRect` 之 `neighbors`, 鄰項須含被捲動窗裁掉一部分者.查因時設 `E2E_BOX_DEBUG=1`.
- **大型 svg/canvas 圖形對浮層框線之盲區(issue #6, 2026-10-20 審計 run01、修正 run02 已併入 `graphics`/`graphicAreas`,規則見 `sgud/rule/rulebook.md` §7)**: `contentAt` 以 `elementsFromPoint` 命中後沿祖先找文字或有邊界者, 祖先寬 > 480 或高 > 120 即中止, 故大型 svg 內之圖形、canvas 像素皆判無內容(`src/itemsUnionBox.mjs:201-235`); 現行版於真 Highcharts/Plotly/ECharts 掃 72 個浮層位置, 框線帶蓋到資料線者 51–56 個.**審計實測之教訓**: ①issue 建議「命中圖形且有可見 stroke/fill 即內容」之字面實作不夠——撐滿圖表之底色 rect 會使每個位置皆被當內容(66/72 無謂改框)、Highcharts 預設之透明追蹤線(`rgba(..,0.0001)` 22px 寬)擋在真線之上、Plotly 之 `.main-svg` 為 `pointer-events:none` 命中測試根本找不到; 須改以幾何判定(`getScreenCTM` 反矩陣 + `isPointInStroke/isPointInFill`, 不依賴命中測試).②沿邊取樣範圍只取內容範圍 `inner`(文字寬約 30px)而浮層寬 120px, 資料線橫貫浮層下緣右半時完全掃不到(只修 `contentAt` 殘留 33/72)——圖形須沿**框線全長**逐 px 取樣(2px 間距會漏掉落在像素格線上之 1px 垂直線).③只在框線帶(目標邊外 1 至 6px)內介入, 不沿用舊規則另留之 2px(使距外緣數 px 之淡格線使既有標準圖無謂改動; w-web-perm stainfor E2E-005-2 之下拉框外緣距 ECharts 格線僅約 3px).④角落 6x6 不掃(掃了會使平行於浮層邊之線誤退鄰邊); 但**掃描須含緊鄰矩形邊之一列/行作守距**——貼著浮層側邊、伸到浮層下方之柱(縱向內容)在角落處與框線相交, 只掃精確之框線帶會漏(外審修正後第一次真圖表掃描 Highcharts 柱狀圖 24 位置中 14 處蓋墨跡, 守距列補上後 0).⑤`getContext('2d')` 對從未繪製之 canvas 會建立 2d context 而使其後 `getContext('webgl')` 失效, 讀像素改以 `drawImage` 至離屏小畫布.⑥退入位置取間隙正中會使框縮到只剩文字範圍(浮層比文字寬時), 圖形改為「外緣退到內容前 1px、放不下 5px 描邊才取正中」.⑦**`document.elementsFromPoint` 對 HTML 方塊之命中區為 [x,x+1)×[y,y+1)**(Chromium 153 實測: 小數座標向右下延伸, 以像素中心 x+0.5 取樣會把右/下一像素之元素也算進來, 緊貼浮層左緣之柱被判成浮層蓋住); svg 圖形之命中則為精確幾何(0.6px 線在 y∈[218.2,218.8] 內命中、之外不命中). 故 HTML 層疊(浮層蓋住、底色蓋住)用整數座標, 只有 svg 細線之 clip-path 確認與 svg 遮片疊序用實際命中點.⑧外審(sol、minimax 各一, 兩者皆自行讀碼寫探測)共 17 條(sol 11 + minimax 6), 逐條自行實測核對皆屬實(2 組重疊: sol#5/mm#3 取樣界、sol#9/mm#4 測試缺口; 4 條為測試/驗證缺口: sol#9、mm#4–#6, 其餘為程式缺陷), 類別: 夾制退化撤銷 HTML 避讓; 各 canvas 共用離屏畫布(一張污染, 後續全讀不到); 遮蓋判定漏累積 opacity/svg 遮片/透明 canvas; 裁切確認點不在幾何命中點; 取樣界(首末欄、小數邊、四向起點不一致); svg 底色比對用頁面底色(黑底圖表); tspan 樣式; 現代色彩被當不透明黑; canvas 內容盒/object-fit; 粗描邊預篩; 候選範圍不含框矩形(0x0 外層包大面板). 教訓: 每個「位置×方向×內容型別」格類都要逐格實測, 不以代表格推論; 改掃描邏輯後必重跑真圖表掃描(它抓到了自己測試沒抓到之守距列回歸).修正後測試 `test/e2e-itemsUnionBoxGraphics.test.mjs` 103 條.
- **圖形內容測試之夾具幾何隨字型漂移而空轉**(2026-11-21 pte440): `e2e-itemsUnionBoxGraphics` 原把浮層下緣寫死 216(依行高 19), Chromium 159 改用 Arial 後實際下緣 210, 「下緣下方 2px 之線」落到 8px 外(框線帶外).只有 7 條轉紅(斷言恰為下緣數值或與無內容相同者), 其餘 40 餘條「退入」案照樣綠——斷言「框線外緣 ≤ 線上緣」「下緣 < 216」在不退入時亦成立.以 `graphics` 預設改 `false` 之變異體量鑑別力: 舊測試於 156 擊殺 54 條、於 159 只 15 條; 改實量下緣後兩版皆 54 條(同一組).教訓: 升瀏覽器後「仍綠」不代表仍有鑑別力; 依字型之夾具一律以頁面實量推出位置, 並以變異體之擊殺數守門(帳本 §6).
- **`rowBoxSel` 順序不中性**: `captureStableWithBox` 只把第一個目標捲入視窗, 順序決定捲動對象; 預設 sso 之 `['pinned-left','center']`, perm／task 用 `order:['center','pinned-left']`.

## 注意事項: 產製與比對

- 只能在測試框架內執行之檢查(例: 無 close 之 API client, 只能靠 api 測試層 root after 強制退出)以 `ctx.mode === 'compare'` 限定; **產製端不得以 `process.exit` 繞過**.
- 比對端多階段案例預設首張不符即拋錯, 後續階段根本沒被比對: 失敗清單少於實際受影響張數, 據以決定重產範圍會漏; 需要完整清單時用 `compareAll:true`(比完再彙總), 或以案例為單位把全部階段列入 `--names`.
- `allowEmpty` 預設 false: 案例未產生截圖即拋錯, 防比對端空轉假綠.`stages` 宣告後產出圖鍵集合須完全相符(防宣告、產製、比對三處命名不同步).
- **共用他案標準圖之案例宣告 `compareOnly`**: 否則同一張被兩案輪流重寫.其比對之共用圖鍵直接宣告為 `stages`, run 回傳 `{ 共用圖鍵: buf }`; 共用圖鍵不參與 `--names` 寫檔解析(否則會誤判為多案例共有).
- `--names` 採邊界前綴(`E2E-005` 不命中 `E2E-0051-x`); 不符任何鍵、命中只比對案例、旗標缺值或其值以 `--` 開頭一律於截圖前拋錯並列可用鍵(抽提前各檔篩選未命中一律靜默).`--langs` 完全比對.
- `E2E_BASELINE_OUT_DIR` 只涵蓋經 `runBaselineCase` 之寫檔; 參考片段(`_ref`)自舉與測試檔自行 `fs.writeFileSync` 之處不在內, 未遷移前不得以 outDir 做等價驗證(會寫進正式目錄).
- 改名後重產只寫新名、從不刪舊名 → 孤兒圖; `createBaselineGate().finalize()` 以 `findOrphanBaselines` 依宣告靜態比對目錄(與執行了哪些案例無關), 有孤兒即拋錯.
- **等價不以 pixelmatch 計數 0 判定**: threshold 0.1 下整片均勻約 23～29 級(隨明度, pixelmatch 8; 7.x 恆約 26 級)以內之亮度差不計; 以 RGBA 全等或登錄漂移點(`compareImageDirs` 之 `drift`, 須附成因與證據)判定.通過但計數逾 `maxDiffPixels` 一半即零餘裕(印 `[baseline-headroom]`), 應查因或重產.
- 失敗證據檔名 `<label 淨化>__<ISO 至毫秒>__{capture,baseline,diff}.png`, 撞名加 `-N`, 落 `./testPending/`, 永不覆蓋、不自動刪.三者分工: `test/_tmp/` 測試中介資料(測完即刪)、`./testPending/` 失敗證據(人工清理)、`./tmp/` AI 暫存區(測試禁用).
- 已知缺陷: 走到徵狀即拋 `createKnownDefect(...)` → 產製端不寫圖(回 `status:'knownDefect'`)、比對端呼叫 `onKnownDefect`(mocha 之 `this.skip()`); 壞畫面不得凍結為標準圖.
- **已知缺陷分兩種**(2026-10-20, issue #4／#5): 整案(錯誤不帶 `shots`, 行為同 1.0.8)與部分(帶 `shots`+`defectStages`, 缺陷之前的步驟照常產製與比對).技能 §7.5 本意是「跳過**該步**」, 1.0.8 實作成跳過**整案**, 缺陷落在後段時前段回歸被 pending 掩蓋(實測: 前段改色仍回 PENDING).規則帳本 `sgud/rule/rulebook.md` 表 A／表 B 為權威, 此處只記取捨:
  - 部分缺陷路徑**仍過 `semantic`／`verify`**(技能 §7.10 全部斷言通過才寫檔); 代價是既有掛鉤須以 `ctx.knownDefect` 分流.
  - 圖鍵**三向核對**(多／重疊／少)不可省: 只做「stages 扣除 defectStages」會讓拼錯鍵、壞畫面混入、缺陷早於預期被靜默吞掉.`defectStages` 必與 `stages` 併用.
  - 帶 `shots` 之已知缺陷**僅能由 run 拋出**; 掛鉤或 run 之前拋出者視同一般錯並載明位置, 否則會被誤當部分缺陷.
  - 前段比對全過才呼叫 `onKnownDefect`; 前段不符就讓測試紅, 不是 pending.
  - `runBaselineCase` **自動**通知 gate(`typeof gate.noteKnownDefect === 'function'` 守門), 使用端既有直跑迴圈只升版即可; 摘要放 `finalize`(回傳+`log`), 不放 `describe()`(跑案例前呼叫, 放不下結果).
  - 寫檔迴圈與比對迴圈各抽成閉包(`writeShots`／`compareShots`)供正常與缺陷路徑共用, 避免兩份碼; `status` 維持 `'knownDefect'`(新增狀態會破壞使用端判斷), 以 `out.defectStages` 區分.
  - 已知限制: 未宣告 `stages` 之案例整案缺陷時, ④token 無法驗證圖鍵(不拋); `semantic`／`verify` 自身拋未帶 shots 之已知缺陷維持整案.
  - 外審(2026-10-20, sol＋minimax)補出之教訓: ①**共用迴圈不夠, 進入共用迴圈前後的狀態處理也要共用**——部分缺陷路徑曾漏掉 `{shots,page}` 換頁(`adoptPage`)與掛鉤重新指定 `ctx.shots`(寫出/比對須用 `ctx.shots` 而非進場時的 `front`), 兩路徑自此共用 `adoptPage` 與 `ctx.shots`; ②降級(掛鉤另拋整案缺陷)要清掉部分缺陷專屬狀態(`ctx.knownDefect`、`out.defectStages`), 否則 `afterCase` 或自寫包裝會誤判; ③缺陷路徑也要有 `allowEmpty` 把關(前段為空而未宣告 stages), 否則缺陷發生於第一張之前會被歸為 pending 空轉; ④對外 API 的參數型別要驗(`noteKnownDefect` 的 `keys` 傳字串曾靜默擴大成整案豁免), 回傳物件要複製(`finalize` 摘要的 `keys`); ⑤測試漏洞用變異才看得見——`afterCase` 與 outDir 路徑在缺陷分支被改壞時 64 條測試仍全綠, 補斷言後變異才轉紅; ⑥token 層級(any-of)的覆蓋語意是 `noteProduced` 一向如此, 本次延伸到缺陷紀錄並明載為已知限制(表 B 的 B21), 不順手改 `finalize` 判定語意.
  - 審計時的教訓: 建議書稱「圖鍵拼錯之正常案例 finalize 照舊拋」不準——宣告 `stages` 者於 `createBaselineGate` 構造時即拋, 只有④路徑才落到 `finalize`; 建議書所指行號逐條對現行碼核實後才採納.
- 改共用層或管線時走等價驗證(README §4): 先以現行碼產到暫存目錄得對照組, 再分段(只換原語 → 換管線)各自比對, 差異才能歸因到哪一步.
- **收集模式(2026-10-28, issue #19)之取捨**(權威為 `sgud/rule/rulebook_baselineRun.md`):
  - 收集只在案例範圍(AsyncLocalStorage)內發生, `assertBaselineMatch` **不讀 `E2E_COLLECT`**: 若改成「env 一開就收集」, 不經 `runBaselineCase`／`collector.run` 之直呼點會把不符吞掉而無人彙整 → 假綠.變異 M02 即此形狀.
  - 其他錯誤(語意斷言等)**原樣拋出不改訊息**: 改訊息會破壞使用端判讀與 AssertionError 之 actual/expected; 已收集之不符改以一行日誌、`err.baselineCollect`、案例清單 `outcome:'failed'` 呈現.`failed` 案例之截圖可能是壞畫面, 採用工具拒收.
  - 收集到不符時不呼叫 `onKnownDefect`: 不收集時那一張早已拋錯(失敗), 收集後若仍 pending 即是以 pending 掩蓋回歸.
  - 與產製互斥(拋錯而非忽略): 環境變數常設在殼層, 靜默忽略會讓使用者以為產製趟也在收集.
  - 證據目錄永不自動清除 → 審查／採用須給 `since`(本趟開始時間), 否則本趟已通過之標籤之舊證據會被列為待審甚至被採用(採用之過期檢查只驗標準圖是否變過, 擋不住這種情形).
  - 採用一律「先全部驗證、再複製」: 逐一驗證逐一複製時, 第 3 個不合格前 2 個已寫入(變異 M30).
  - 外審(terra, 2026-10-28)22 條全屬實或部分屬實, 自審表漏掉之軸: ①**範圍之壽命**(run 結束後遺留之計時器仍繼承 ALS store; 範圍外傳入之收集器物件) → 收集器加 `open`;②**巢狀**(外層收集範圍內之 regen 被收集而照寫標準圖) → regen 遇外層啟用範圍即拋、未啟用收集者以 `store.run(null)` 遮蔽;③**收尾階段**(已知缺陷路徑提早 flush 後 afterCase 拋錯, 清單誤為 mismatch 而可採用) → 延後標記, 收尾後才定結局;④**副作用本身失敗**(日誌回呼或清單寫入拋錯取代原錯誤);⑤**跨目錄、跨行程**(清單只寫第一個目錄、同毫秒同標籤共用 stem) → 每目錄一份、`wx` 排他建立;⑥**採用之目的地**(兩標籤同一標準圖、相對路徑在他目錄執行、裁圖目錄與標準圖撞名).教訓: 「採用」是寫標準圖之動作, 其輸入空間要以「最終寫到哪個檔、依據之結局是否確定」為軸逐格列, 不能只列證據種類.
  - 「預設逐位元一致」之範圍外審比我寬: 參數物件之可列舉鍵、回傳物件之鍵、微工作時序都算.新增 opt-in 能力時用不可列舉屬性保持形狀; 寫檔迴圈未啟用新功能時維持同步(不 `await`); 函數外層不要為了分流多包一層 `return await`——改成同步入口直接回傳本體之 Promise(組態錯誤以 `Promise.reject` 交回), 完成時序才與前版同.
  - 複審(terra 第二輪)14 條: 第一輪之修法多是「布林旗標」, 都被找出時間上之洞——`open` 擋不住同一收集器下一次 run 期間舊計時器(改每次 run 一個序號)、遮蔽外層用 `store.run(null)` 會把祖先資訊一起抹掉而讓第三層 regen 通過(改記 `enabledAncestor`)、以 `records.length` 變化判定「這張已記錄」會被等待期間他處之紀錄干擾(改單張標記)、`null` 與 `undefined` 之判定兩處不一致即可繞過守門.教訓: 修「範圍／歸屬」類缺陷要用身分(序號、標記、檔案身分 dev:ino、真實路徑), 不用布林或字串比對.
  - 測試自身之落點也要守: 全為「比對錯誤」之案例清單落預設 `./testPending`, 測試未導至 `test/_tmp` 就在專案根產生檔案且被 `npm pack` 打進包; 於測試檔尾加「專案根 testPending 不得多檔」之守門(變異 M57 證明有效).
- **有變更才改寫(issue #19)**: `KEEP_MAXDIFF=0` 之「完全相同」以 RGBA 逐像素判定, 不以 pixelmatch 計數 0(整張亮度 +1 計數為 0); 寫出者為當次截圖本身, 比對端覆蓋只用於判定.比對端覆蓋要兩端共用就得只有一份——`runBaselineCase` 之 `compareBuf` 同時供比對端與判定; 寫在自訂 `match` 內之覆蓋判定看不到.
- 預設不變之證明: 以 `git archive HEAD` 解出 1.0.10 之 src, 與現行模組以同一組輸入差分(回傳、錯誤訊息、日誌、寫檔、證據檔名與位元組, 凍結 `Date`); 比較時路徑以 JSON 字串比對須先以 `JSON.stringify(路徑).slice(1,-1)` 取跳脫後之形式(Windows 反斜線), 否則正規化不生效.

## 注意事項: 等待與輸入

- Playwright `waitForFunction` 同步呼叫判斷函數, async 判斷回傳之 Promise 為 truthy → 第一次即放行、逾時無效(抽提時查得 20 處: sso 14、task 6).`waitUntilExist` 偵測到 async 函數即改逐次 `page.evaluate` 輪詢.
- 固定等待以「非同步來源」判, 不以秒數判: 伺服器往返、轉址、計時器、廣播、防抖之後的固定秒數是候選缺陷, 負載高時失敗.頁面內條件用 `waitUntilExist`, 瀏覽器外結果(後端計時器寫庫、背景程序產檔)用 `pollUntil`; 盤點用 `tools/auditWaits.mjs`.spec 規定之時間與負向斷言之觀察窗照留.
- 改偵測前列出原固定等待「順帶」等到的事: 例如原固定等待順帶等過提示浮窗消失, 改偵測後文字一出現就截圖, 會截到尚未消失之浮窗 → 反應目標不是浮窗時, 先等目標再 `waitAlertGone`.
- 以元件庫屬性辨識元件時, 該屬性會隨元件庫新增而被別的元件共用: `waitDrawerReady` 原以裸 `[state]` 認 WDrawer, w-component-vue 2.5.35 讓 WDialog、浮層(`.WPopperFix`)、WListExpandItem、WGroupTags、WGroupDragdrop 之根節點也帶 `state`, 其中 WDialog 與浮層值域(hidden/opening/opened)與 WDrawer 重疊 → 彈窗或提示框開啟中被當抽屜等待(Gitea #35, 2026-11-01).辨識依據一律取**實際渲染之 DOM**(以其 dist 於真 Chromium 掛載後傾印屬性), 不憑讀 `.vue` 模板推測: WDrawer 根節點無固定 class, 唯一獨有者為 `changedrawerwidth` 屬性(`:changeDrawerWidth` 綁定, 2022-04 起), 故預設選擇器 `[state][changedrawerwidth]`; 該屬性屬元件內部實作, 失效時靜默放行, 故提供 `opt.selector`(使用端可立即改傳, 不必等套件升版)並附複驗工具 `test/tools/probeWDrawerDom.mjs`(預設選擇器須只命中 1 個 `w-drawer`).套件測試的 WDrawer 夾具須帶此屬性(`e2e-browserPrimitives`、`e2e-captureEquivalence` 之舊夾具為裸 `state`, 已補); `e2e-captureEquivalence` 內 `ssoWaitDrawerReady` 為使用端現行實作之凍結複本(仍是裸 `[state]`), 不可改, 只改夾具使兩者皆命中.
- **函數 `opt` 之非預期輸入依 dspec〈輸入參數之檢測機制〉K3 處理(2026-11-01 pte35b, 以 `waitDrawerReady` 為首例)**: opt 給了而不屬該鍵種類者視為未給、改用預設, 不拋錯(報錯只用於必須參數); `opt.debug:true` 才警告(固定詞彙、不含傳入之值、同鍵同因每行程一次、出口 `opt.funLog` 否則 `console.warn`); `opt` 為 null 或非一般物件整份視為 `{}`.實測教訓: ①**交給 Playwright 的值要先檢**——`waitForFunction` 的 `timeout` 給數字字串等同未給(等 30 秒預設)、給 0 永不逾時(卡死)、給 -1 立即放行, 皆靜默; 逾時毫秒用 wsemi `isenum(v, { gt: 0, max: 2147483647 })` 判定並以 `Number(v)` 轉換後使用(K4); ②**`'[state'` 缺右括號依 CSS 規格於結尾自動補全而合法**, 測無法解析之選擇器要用 `'##bad'`、`'[[x'`、`'div >'`; ③wsemi 之 opt 解析(`_numOpt.mjs`)為內部檔不由入口匯出, 本套件暫自帶最小實作(`parseOpt`／`emit`), 待 wsemi 公開後收編; ④本套件其他函數之 opt(尤其 `timeout`)尚未依 K3 檢視, 例如 `waitColResizeOverlay` 以 `Date.now() + t` 計期限, 傳字串會變字串串接(未實測, 需實測確認).
- `typeIntoInput` 為 Pattern D: 驗焦點落在元素(防父層 `mousedown.prevent` 靜默漏字) → End＋Backspace 清空 → `insertText` 一次注入 → 驗值, 重試 3 次.已知不對稱: `typeIntoInput` 於可見後固定等 1000ms, `typeIntoNthInput` 無; 屬四專案凍結之時序, 無已觀察之失敗, 勿任意對齊.

## 注意事項: 生命週期與行程

- exit／訊號處理器內之非同步不會被等待 → `cleanup` 須同步(同步 `taskkill`).spawn 之子行程拖住事件迴圈, `exit` 事件要等迴圈清空 → 框架環境由 root after 主動收尾, 直跑則主函式末尾顯式呼叫 `cleanup()`, exit／訊號為備援.
- `registerCleanupHooks` 須於共用層模組頂層呼叫: 使 root after 排在 api 測試層強制退出之前.
- SIGINT 於 Windows 由外部送須 `AttachConsole`＋`GenerateConsoleCtrlEvent`, 且目標之 Ctrl-C 不得被繼承停用(見「注意事項: 分組多開」); 一般單元測試以注入假 process 覆蓋.
- 沿用政策之前提: 該 port 專屬本專案.沿用時無法確認對方跑的是哪份設定與版本(與開發服務共用 port 時尤其); `probeHttp` 之 `identify` 可驗專案識別, 但四專案皆尚未提供識別端點.
- 就緒判定只看 HTTP 回應; 服務遇 EADDRINUSE 不一定退出(w-web-task 實測), 沿用政策察覺不到綁定失敗(own 政策才偵測). **2026-11-05 pe312 起自建之服務於就緒後核對監聽者身分**(`judgePortOwner`): 修前真實重現 4 種位址之占用者與 portfinder 改埠, 全部被當成已就緒.
- **試綁定矩陣(2026-11-05 pe312 實測, Windows 11 26300, 證據 `bind-matrix.json`)**: 每種位址只和**同一位址**衝突: 占用者綁 `127.0.0.1` 只有 `127.0.0.1` 失敗, 綁 `0.0.0.0` 只有 `0.0.0.0` 失敗, 綁 `::`(Node 之 `listen(port)` 未指定位址即此, 雙棧)只有 `::` 失敗, 綁 `::1` 只有 `::1` 失敗. **`ipv6Only` 之 `::` 四種皆偵測不到**(pe316 起於 `checkPortFree` 加第 5 種試綁定 `{ host:'::', ipv6Only:true }`). 僅綁定未 listen 之 socket 同樣衝突, 但 wsemi 1.9.50 之查詢不列(`[]`).
- **五種占用形式 × 五種試綁定矩陣(2026-11-05 pe316 實測, Windows 11 26300, Node 24.22.1, 證據 `bind-matrix-five.log`、`probe-v6only.mjs`)**: 對角線 5 格 `EADDRINUSE`, 其餘 20 格皆可綁——**雙棧 `::` 與 `ipv6Only` 之 `::` 互不衝突**(雙棧占用者在場時 ipv6Only 試綁定可綁, 反之亦然), 所以第 3 種(雙棧)與第 5 種(ipv6Only)缺一不可; 每種試綁定只回報同形式之占用者, 沒有誤報. 前四種試綁定的選項要與舊版同形(不帶 `ipv6Only`): 帶了 `ipv6Only:false` 與不帶在 Node 等價, 但單元測試以「不帶」為判準釘住, 免日後被誤改.
- **測試替身取代 `net.createServer`**(pe316 `unit-checkPortFree`): `import net from 'net'` 之預設匯出是可寫物件, 於 `afterEach` 還原即可攔截 `checkPortFree` 內之 `net.createServer()`, 不必為測試加注入口; 必須還原(同一 mocha 行程內其他測試用真實 `net`).
- **fail-open 站點的真實暴露(2026-11-05 pe316 偶發)**: 第一次跑 demo 時(其他套件的負載試驗剛結束, 本次耗時 3 分 43 秒, 第二次同樣腳本 1 秒)出現「偵測子行程失敗, 照預約結果繼續」(位移 100 之偵測)與「占用者查詢失敗」——每個位移第一次偵測失敗之 fail-open 分支(`[PR20]`)在實務上走得到; 成因未查明(未重現; 推測為機器負載, 未證實). 見 `rulebook_port.md` §6.4.
- **TIME_WAIT 不會造成綁定失敗(2026-11-05 pe312 查實, 原回報為推測)**: 服務綁 `127.0.0.1`／`0.0.0.0`／`::`／`::1`、客端 IPv4／IPv6、伺服端先關(本地埠留 TIME_WAIT, 5 條與 500 條×3 共 1500 條)、硬殺、半關閉、真實 vue-cli＋真實 Chromium、真實 w-flow-vue e2e 跑完緊接再跑(11 條 TIME_WAIT 下第二輪仍得基準埠), 四種位址皆立即可綁. 回報之「`::` 失敗而其餘可綁」正是有 socket 占著 `::` 之簽章; 當時「占用者查詢失敗」是 1.2 萬條連線下舊查法超過 5 秒逾時, 故看不出是誰. **教訓: 查詢失敗時之推測不要當成因寫進使用端文件**; 判讀綁定結果先對矩陣.
- **`DefinePInvokeMethod` 預設把負回傳值轉為例外**(2026-11-05 pe312 測試抓到): 不設 `PreserveSig`, NTSTATUS 0xC0000004 直接拋例外, 放大重取永遠走不到, 靜默退回舊查法(結果正確只是慢, 只比對結果看不出來; 要斷言走的是哪條路徑, 故輸出帶 VIA 標記).
- **Windows 取行程表各法實測(2026-11-05 pe312, 約 300 行程, 證據 `load-bench/`)**: 無負載 Get-CimInstance 433 ms、Add-Type＋Toolhelp 410 ms(少 40% 行程: 非提權 OpenProcess 開不了系統行程)、Add-Type＋NtQuerySystemInformation 416 ms、Reflection.Emit＋NtQuerySystemInformation 331 ms; CPU 2 倍超載 33.2 秒、—、33.6 秒、5.5 秒(csc 與 WMI 都慢); CPU 4 倍超載加 2000 條連線 16.9 秒、—、8.8 秒、6.7 秒(負載高不一定較慢, 排程影響大, 看量級不看單次). 起始時間毫秒、父 PID、映像名與舊法 0 差異(PID 0 之映像名要自補 `System Idle Process`).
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

## 注意事項: 分組多開(2026-11-04 se302; 規則見 `sgud/rule/rulebook_shard.md`)

- **PID 回收與 `ParentProcessId`(2026-11-04 pe307; 收尾疑似誤殺他套件派工之成因, 未能事後證明)**: ①Windows 之 PID 會回收, 但不是立刻: 釋放後連起 2516、4199、21080 個 `ping`(每個另帶一個 conhost)才回到同一 PID, 費時 10～97 秒(`probe-taskkillT2～4.json`; 先持有 150 個行程 40 輪都等不到, 分配近似先進先出, 不要假設「剛結束就會被重用」); e2e 一輪之行程建立數足以回收多次. ②已結束之父 PID **永遠留在**子行程之 `ParentProcessId`, 系統不清除; 本機實查 372 個行程中有 71 個之父已不存在(`nohup` 起背景行程後暫態 bash 結束即是, 同列有 `tail`、`grep`, 也有 `explorer`、`msedge` 等他人之行程; `probe-orphans.json`). ③故「父已結束＋ppid 相同＋起始較晚」完全不能證明父子關係: 只要 `known` 內有已結束之 PID p, 任何「曾用過 p 之暫態行程」所留下之孤兒都符合; `known` 累積數百筆已結束 PID 時撞上之機率不低. ④**可證明之判準**: 父身分已確認且存活時, ppid 為其 PID 且起始不早於父者必為其子(父自起始持續持有該 PID); 父已結束則無從證明. ⑤`CreationDate` 同一行程每次相同(全部行程 5 次查詢 1256 筆 0 差異), 與 `Process.StartTime` 之毫秒亦相同(可讀者 186 筆 0 差異), 容差取 0; 子行程真實起始與 spawn 前 `Date.now()` 差 +2～+4 毫秒, 與 spawn 後差 -2～0 毫秒, 故舊之 `Date.now()` 根與 60 秒容差皆無必要.
- **`taskkill /T` 對假子行程不下殺(2026-11-04 實測 3 次皆然, `probe-taskkillT*.json`)**: 根為取得回收 PID 之新行程, 「ppid 恰為根而起始早於根」之行程存活, 根與真子行程(conhost)被殺; 其查詢字串不含 CreationDate(`SELECT … ParentProcessId FROM Win32_Process`), 內部如何判定未查明, 以實測為準. 故 `run.stop`、`killOwnTree`、`killPortListeners` 之 `/T` 無同類風險, 未改. 實驗前須查表確認 ppid 等於目標者除自建外沒有別人, 否則不可下 `/T`.
- **未曾被取樣之孤兒(2026-11-05 pe309 定案: 不殺)**: 命令列多半認不出(服務以 `node srv.mjs 19200` 相對路徑啟動, 不含實例路徑). pe307 曾由 PEB 讀環境區塊與工作目錄確認身分, pe309 依主控裁定拿掉(讀其他行程之環境區塊可能碰到金鑰, 又依賴未公開之 PEB 偏移, 對測試工具太重; 證據區塊 129 行), 改以縮短取樣間隔補償(30→10 秒; 單次約 0.46～0.49 秒, 閒置與全套測試中佔整機上限 0.57～0.61%; 5 秒成本加倍而窗口只再減 5 秒), 未取樣到者不殺、占埠者大聲報錯. 開跑後第一次取樣有時趕得上服務(依據 `identity`), 測試要「未曾被取樣」須以注入讓 mocha 存活期間行程表回失敗(`execNoSample`), 要「已被取樣」須等鎖檔出現該 PID(`hardkillSampled`), 否則結果不定.
- **自動換埠(2026-11-05 pe309; 規則見 `sgud/rule/rulebook_port.md` §6)**: ①`reserveE2ePorts` 為同步: 使用端於模組最上層呼叫, 其後之常數(`baseUrl`)即依實際埠組成, 綁定檢查只能非同步故走子行程 `tools/portProbe.mjs`(每次約 60～100 毫秒). ②登錄目錄放家目錄不放 `os.tmpdir()`: `TEMP` 可能依工作階段不同, 看不到彼此之預約就失去互斥. ③持有者判定用近似起始時間(`Date.now()-process.uptime()`, 容差 60 秒)以免每次開跑都叫 PowerShell; 誤判為仍在只是多換一次埠, 誤判為已死才撞埠, 故取寬; 下殺仍用真實起始時間. ④一開始多開收尾「埠未釋放者不釋放預約」, 實測害後面各案全部換槽: 預約持有者仍活著(mocha 行程)就不會被回收; 仍在監聽之埠別人的實際綁定本來就會擋下, 預約一律釋放. ⑤測試別把 `sleep` 注入成 `async()=>{}` 又給很長之 `readyTimeoutMs`: 微任務迴圈餓死計時器, mocha 逾時也觸發不了(修前副本因此掛住). ⑥`git archive` 之修前副本要跑到斷言才紅, 須放舊行為之接縫(不偵測、不預約), 否則 import 失敗只是假紅.
- **測試行程身分判定不可對舊邏輯跑真實案例**: 修前紅一律走「舊判定＋注入接縫」之副本(`tmp` 內建, 下殺走注入且不轉送), 真實子行程案(`api-shardE2e`)只在修後跑; 變異亦同, 只跑注入兩檔, 判定被變異時 `api-shardE2e` 可能傷到無關行程.
- **父行程被硬殺時只連帶殺直屬子行程**(2026-11-04 實測: 工具被 TerminateProcess 後 mocha 已不存在; `shell:true` 之服務存活, `[S-I15]`.成因應為 libuv 把非 detached 之子行程放進 KILL_ON_JOB_CLOSE 且 SILENT_BREAKAWAY 之 job, 此點依對 libuv 之理解, 未於本機原始碼查證): mocha 不會繼續跑, 服務若為 mocha 之直屬子行程也跟著死; **`shell:true` 者(`npm run serve`)之 cmd 死、其下之服務存活成孤兒且 ppid 指向已死之 cmd**, BFS 走不到. 因此: ①孤兒要趁存活時取樣 PID 寫入鎖檔才認得(`treeSampleMs`); ②未取樣者不殺(原「監聽本次埠且起始晚於開跑」不足以下殺, pe307 移除; pe307 之環境變數標記與工作目錄證據亦於 pe309 移除); ③殘留清除不以埠殺(第 0 組即正式埠, 可能已是他人之服務). 測試要造孤兒須走 `shell:true`, 直屬子行程造不出來(原測試以為 mocha 會存活, 實測不成立).
- **Ctrl-C 在代理環境被停用且會繼承**: 測試環境常以 CREATE_NEW_PROCESS_GROUP 起動, 其「忽略 Ctrl-C」屬性由子行程繼承, `GenerateConsoleCtrlEvent(CTRL_C)` 回成功但目標收不到(本輪實測 mocha 空等閘門 150 秒才發現). 要驗真實 SIGINT 須由啟動器先 `SetConsoleCtrlHandler(NULL, FALSE)` 再起行程(`[S-I14b]`); Ctrl-Break 不受此限(`[S-I14]`), 但送出者自身也會被結束(離開碼 0xC000013A), 不代表失敗. 舊記「SIGINT 於 Windows 無法由外部送 console 事件」不正確: `AttachConsole`＋`GenerateConsoleCtrlEvent` 可以.
- **mocha 會蓋掉 `process.exit` 之離開碼**: `after` 內 `setImmediate(() => process.exit(3))` 時 run end 先發生, mocha 之 exit 處理器把 `exitCode` 設回失敗數, 實際離開碼 0; 同步 `process.exit(3)` 才會保留. 同步 `process.exit` 時 run end 不會發生, 故報告器每個事件都寫檔, 工具以 `total` 判定是否跑完(sso `e2e-tokens` 之 root after 以 `setImmediate` 結束, 會發生 run end).
- **`fs.cp` 不能複製到自身之子目錄**: 實例預設在 `<專案根>/tmp/...`, `fs.cp(root, dst)` 直接 `ERR_FS_CP_EINVAL`(POC 之實例在專案外才沒遇到), 故自寫 `copyTree`(`copyFile` 由 OS 複製, 不把內容讀進 JS, `.env` 亦然).
- **Windows 下特定位址與萬用位址可並存**: 只試綁 `0.0.0.0` 會漏掉只綁 `127.0.0.1` 之占用者, 預檢五種試綁定都試(原四個位址, pe316 增 `ipv6Only` 之 `::`; `[S-I19]` 三種占用皆實測); 試綁比 `listenerPids` 快, 只有失敗才查占用者(每埠約 1 秒).
- **mocha 之統計不解析 log**: 測試自身可印「3 failing」, spec 輸出也沒有檔名, 無法得各檔耗時; 改以繼承 Spec 之報告器寫 JSON. 報告器須 `.cjs`, mocha 以 `require` 載入; `require.resolve('mocha', { paths: [cwd] })` 經 junction 解析到實際路徑, 與執行中之 mocha 同一模組.
- **log 直接寫 outDir, 不複製**: 工具被硬殺時 log 仍在, 且 mocha 持有之檔案把柄不在實例內, 不會擋實例之刪除.
- **路徑內判定之守門測試, 守門失效時須仍安全(2026-11-30 pte737)**: `workDir`＝專案根之拒收案若以實跑呼叫, 守門一旦失效(變異、回歸), `copyTree` 會把專案根複製進自己之內, 直到路徑過長(依讀碼推論, 未實跑). 作法: 拒收案用 `plan:true`(守門在 plan 返回之前); 要實跑者在 `workDir` 內放 junction 探測物——一旦未被排除, 來源樹連結檢查於複製前拋錯(`[S-D4]`、`[S-I5]`).
- **`path.relative` 之「之內」勿以字串前綴 `'..'` 判斷**: 名稱以 `..` 起首之子項(`..foo`、`...`)之 relative 亦以 `..` 起首; 前綴判定同時造成「誤拒」與「誤放」(後者使刪除對象之巢狀守門失效). 一律用 wsemi `isPathInside`; 「本身亦算」寫 `path.relative(a,b)===''` 或之(Windows 下 `relative` 本不分大小寫, 不必另做小寫化).
- **`[S-I12b]` 偶發失敗(2026-11-30 pte737b 發現、pte737c 修測試輔助; 規則 S-TH1)**:
  - 表現: 斷言「占埠之監聽者列入 killSkipped 且帶埠號」失敗, killSkipped 只有 `teardown` 階段兩筆、沒有帶埠號者.
  - 判讀: 帶埠號之紀錄只在 `teardown-port` 之查表成功時寫入; 查得到表而查不到占埠者時仍會多寫 `teardown-port` 階段之孤兒紀錄. 故「只有 teardown 兩筆」＝ `teardown-port` 那次查表拿不到表(或埠被判為已釋放). 修後之斷言訊息附工具之警告, 看「取行程表失敗(階段 teardown-port)」即知.
  - 是否為產品退化: 單案各連跑 40 次(同一指令, 兩版每 20 次一批依 A-B-B-A 交錯), 改前已提交碼 0/40、改後工作樹 0/40; 前一輪累計工作樹 2/23、改前 0/26. 收尾之查表、查埠、下殺判定三處無改動 → 判非退化.
  - 成因(**推論, 兩次實際失敗未留診斷、其後 120 次未再現**): 舊 `execNoSample` 以 `pidExists(mochaPid)` 判 mocha 仍在; mocha 結束至 `teardown-port` 查表相隔約 15 秒(等埠釋放), 其間 PID 若被他行程取得即永遠回失敗. 模擬(自第二次 `kill(pid,0)` 起回存在)舊輔助得同一失敗, 新輔助通過. 另一可能之成因(行程表查詢本身失敗)未排除: 80 次之 560 次查表無一失敗(最長 1.2 秒).
  - 作法: 判「紀錄之行程是否仍在」一律 PID＋起始時間(`test/tools/procAlive.mjs`); 依紀錄 PID 下殺前亦同判. 只看 PID 之「已結束」斷言同病, 已一併改.
  - 診斷手法: 以 `NODE_OPTIONS=--import=<預載>` 記 `process.kill(pid,0)` 之結果與 powershell 子指令之離開碼／耗時(包 `child_process.spawnSync` 後 `syncBuiltinESMExports()`), 不改測試與產品即得每次之查表序列.
- **`lstat` 認不出掛載點型目錄連結(2026-11-30 pte737 探測、pte737b 修正; 規則 S-L2)**: 指向 `\\?\Volume{GUID}\...` 之 junction, `lstatSync().isSymbolicLink()` 為 false(`isDirectory()` true)而 `readdirSync` 之 Dirent 為連結. 依 `lstat` 列舉會走進去, 實測: 拆掉指向處內之連結、把指向處之 `testPending` 檔搬走. 要點: ①子項用 `readdirSync({ withFileTypes: true })`; ②路徑本身沒有 Dirent, 要列舉上層找該名稱; wsemi `fsIsFolder` 以實際位置判定, 認不出指向同一上層內他項者, 只作退路; ③Windows 之 Dirent 把其他重剖析點也判為連結(依 libuv 行為之推論, 本機只實測掛載點型), 故「不往下走」之判定限 `lstat` 回報為資料夾者, 一般檔照舊比對; ④夾具: `mountvol <磁碟> /L` 取 GUID 路徑(不需系統管理員), 寫在 `.mjs` 內不經 Bash 引數, `rmdirSync` 只拆連結; 建立後斷言前提(lstat 非連結、Dirent 為連結), 否則案例沒有鑑別力; ⑤本機無權限建立符號連結(EPERM), 符號連結之判定以目錄列舉替身驗.

## 注意事項: 測試不連 CDN(2026-11-25 te2e632; 規則見 `sgud/rule/rulebook_cdn.md`)

- **共用化時回送位址必須放行**: 他套件之原型把「清單外」一律當外部、含回送位址,因其測試頁皆為 `setContent`／`data:`;使用端若以本機伺服器(dev server、`createServiceManager` 起之後端)提供頁面,不放行則連頁面本身都載不進.故預設放行回送位址(`new URL().hostname` 判定,`127.0.0.1.invalid`、`localhost.invalid` 等前綴相似者不算),放行用 `route.fallback()`(使用端先註冊之 `route` 才串得起來,`continue()` 會繞過),清單內者優先於放行.
- **Playwright 之 ACAO 標頭不暴露給頁面**: 跨來源 `fetch` 回應之 `access-control-allow-origin` 不在 CORS 可讀標頭內,頁面 `headers.get(...)` 為 `null`,不是沒回.驗 CORS 改驗 `res.type === 'cors'` 且本體可讀.
- **瀏覽器預載掃描使同一網址被路由兩次**: HTML 內有兩個以上 `<script src>`,解析器卡在前一個時,預載掃描會先對後一個發請求;該請求被中止後解析器到該標籤時再發一次 → 同一個外部網址記兩筆違規(單一腳本之頁面只有一筆).斷言違規一律依網址去重,不斷言筆數;違規之判定(有無)不受影響.
- **測試行程不可對「本機夾具伺服器在同一行程」之子行程用 `spawnSync`**: `spawnSync` 阻塞測試行程之事件迴圈,同行程之夾具伺服器回不了子行程之請求而死結(子行程等到 `timeout` 被殺,離開碼 `null`).一律用非同步 `spawn` 並等 `close`.
- **以 `onTrace` 之同步事件重現鎖之交錯,不另開測試後門**: `lock-stale-judged` 於「判定殘留、回收之前」同步呼叫,回調內直接以檔案操作(或另一個 `createDirLock` 實例之原語)讓「另一行程已回收並取得新鎖」,確定性地走到回收核對 token 之分支;`lock-stale-reclaimed` 於「回收後、取鎖前」同步呼叫,回調內補齊快取即可驗「取鎖後先重算缺檔」.原型之 `opt.onStaleJudged`(await 之測試鉤子)因此不需要.
- **下載後之回驗須自磁碟全部重算**: 原型在下載完成後記入「已校驗」,其後之回驗跳過已校驗者,實質為空(下載後被刪或被改不會被抓到).`missingList(true)` 忽略記錄全部重算,`[CL37]` 以「第一檔下載完成之當下於 `onTrace` 回調內刪檔」驗證.
- **被強制結束之行程之鎖**: 子行程被 `kill()`(Windows 為 TerminateProcess)時不執行任何清理,`.lock/owner.json` 殘留,其 pid 已不存在 → 下一個行程於第一次判定即回收(`[CA02]`,不需等 `staleMs`);`.part` 與墓碑資料夾則靠持鎖後之 `sweepLeftovers`(逾 `staleMs`)清除.
- **Playwright 之 request 事件與 route 之關係(2026-11-25 探測,Playwright 1.65.1／Chromium 159 headless shell)**: ①`context.on('request')` 先於 `route` 處理器觸發,且兩處之 Request 為同一物件(可用 `WeakSet` 去重)；②放行之請求回 302 導向外部,導向後之請求只有 `request` 事件(`redirectedFrom()` 非空),**不經 route**；③使用端後註冊之 `route.continue()` 使請求繞過先註冊之處理器,但 `request` 事件照發；④SharedWorker 內之 `fetch` 既無 route 亦無 `request` 事件(伺服器收得到),Worker 內之 WebSocket 亦不經 `routeWebSocket`.故「route 攔」＋「`request` 事件記」兩道並用,仍有 ④ 之缺口,README 限制③揭露.
- **鎖之判定退回路徑不可更鬆(獨立複審 F7)**: 原型與初版於 `owner.json` 暫時讀不到時改看鎖資料夾 mtime,而心跳只更新 `owner.json`,長時間持鎖之活鎖(資料夾 mtime 停在建立時刻)即被判殘留,與回收之空窗疊加可使兩行程同時持鎖.改為:`owner.json` 在即以其 mtime 判定(不論能否解析)、心跳亦更新資料夾 mtime、只有 `owner.json` 不在才看資料夾.心跳同時核對 token(被接手後停止),鎖消失(ENOENT)後停止.
- **檢查之值即使用之值(獨立複審 F1)**: 以原字串之 `^https?://` 判定外部請求,而真 fetch 依 WHATWG 規則去前後空白、去 tab 與換行才連線,`' https://x'`、`'ht\ttps://x'` 因而直通.凡「先判定、後使用」者,判定與使用須經同一個正規化(`canonOf`);清單之鍵同形式正規化.
- **全域技能 role-coder-for-test 之「測試不連外部 CDN」一節本機尚無**(`Grep` 該技能資料夾無 CDN 字樣,僅 §5.1〈跑他套件之測試〉);本輪依派工摘要之五點(取得一次、校驗、內容定址快取、跨行程只下載一次、頁面與 Node 端導向本地副本且表外一律拋錯)實作,技能同步後須對照其全文.
- **變異驗證之作法**: 鏡像根只複製檔案(`src`、`tools`、`test` 除 `_tmp`、`pics`),在 `./tmp/` 之下以 `node mocha --bail` 對鏡像內之測試檔跑,裸名匯入向上解析到本庫之 `node_modules`;錨點不唯一即報錯.一個變異之擊殺通常 1～5 秒(unit 檔優先、`--bail`).
- **未實測**: Service Worker 經手之請求(Playwright 文件註明不經 `route`)、非 Windows 平台(`createDirLock` 之 EPERM 分支只有注入測試,POSIX 之 `pidExists` 同 `kill(pid,0)`)、Playwright 低於 1.48 之 `routeWebSocket`(程式判斷有無該方法,無則只掛 HTTP 路由,`[CL31]` 以刪除方法之替身驗).

## 注意事項: 測試不連 CDN 之補強(2026-11-25 t636; 規則見 `sgud/rule/rulebook_cdn.md` R-CL-12～R-CL-15)

- **「清單內之網址被放走」測不出之成因**: `request` 觀察者(R-CL-6)開頭即 `if (… || lookup(u) || isAllowed(u)) return`——清單內之網址被預期由本處理器供應而不檢查;使用端於 `routeBrowser` 之後註冊之 route(後註冊者先執行)`continue()` 時,請求既不經本處理器、觀察者亦略過,**連網時頁面照載、測試照過,斷網才紅**(使用端 632 輪實測)。修法不是把清單內網址也納入 `request` 觀察者(發出請求時不知道誰會供應),而是以 `requestfinished` 核對「是否由本處理器 fulfill」:本處理器於 `route.fulfill` **之前**把 Request 物件記入 `WeakSet`(`requestfinished` 與 `fulfill` 之 Promise 解決之先後未規定;`[CL43]` 以「fulfill 內同步觸發完成事件」鎖定先標記),完成時不在集合者即未由本地副本供應。
- **真瀏覽器實測之事實(Playwright 1.65.1／Chromium 159 headless shell,`[CE15a]`～`[CE15f]`)**: ①`context.on('requestfinished')` 對本處理器 `fulfill` 之請求亦發(與 continue 者同形),故以集合差判定;②page 層 `route` 先於 context 層(`[CE15d]`);③先註冊(`routeBrowser` 之前)之使用端 route 之 `continue()` 不會被執行,因本處理器已 `fulfill`,使用端 route 之計數為 0(`[CE15c]`);④使用端自行 `fulfill`(內容不是清單釘選者)亦為「未由本地副本供應」(`[CE15e]`);⑤直達來源而連線失敗只發 `requestfailed`,與使用端自己 `abort` 同形,不記(斷網時頁面載入失敗,測試本身即紅)。
- **「真實來源」夾具**: 以 `launchBrowser({ args: ['--host-resolver-rules=MAP real.fixture.invalid 127.0.0.1'] })` 把假主機名稱對應到回送位址,網址 `http://real.fixture.invalid:<埠>/lib.js` 之請求實際打到本機夾具伺服器(埠不變);清單釘選之內容為 `LOCAL`、真實來源回 `REAL`,頁面讀 `window.__src` 即知請求去向,不必斷網或改本機網路設定。對照案(無使用端 route)同時證明夾具之主機對應有效。真實來源之請求計數須每案重設(各案共用一台伺服器,否則計數累計而假紅)。
- **本機檔來源之寫法**: 讀一次、邊讀邊算(`stream/promises` 之 `pipeline`＋ `Transform` 取 sha256 與長度)並寫入 `<快取檔>.<pid>.<亂數>.part`(`flags: 'wx'`),相符才 `rename`(Windows 上覆蓋既有檔可行)——不採「先驗再 `copyFile`」(檢查與使用之間檔案可被換,K4)。`sourced` 以內容計(同內容多網址只補一次);離線時有本機來源者不需網路,故離線之缺檔判定只算「無本機來源者」,取鎖之路徑與下載相同(持鎖內再算一次缺檔)。
- **同內容多個本機來源不可「取第一個」**(自查,原則 2 結果與順序無關): 兩個網址同內容(sha256 相同)而各有本機來源時,若只讀先出現者、其餘不校驗,則壞來源在後者時成功、在前者時失敗,結果隨清單／宣告順序而變。改為補入時先把其餘來源逐一「只驗不寫」(`readSource` 之 sink 為丟棄用 `Writable`),再讀第一個來源寫入,任一不符即拒收且不補入任何內容;`[CS06b]` 取四種順序組合。
- **`pipeline` 失敗時讀寫端之歸類**: 寫端先失敗(如快取資料夾被移除而建不出暫存檔)時,`pipeline` 會 `destroy(err)` 其餘串流,讀端亦隨後發 `error`——以「讀端曾 error」判定會把寫端失敗誤判為來源檔不可讀。須以「最先發出 error 者」判定(`rs`、`sink` 各掛 `once('error')` 記 `firstFail`);`[CS04c]` 於取得鎖之當下(`onTrace` 之 `lock-acquired`,同步)移除快取資料夾重現,首次實作即被它抓到。來源檔讀取失敗(權限、占用)本機無法確定性重現,該歸類以讀碼驗證(變異 M45、M46 存活)。
- **`loopbackPorts` 與 `allowLoopback` 之優先序**: 依原則 3「衝突收嚴＋提示」,明確 `allowLoopback:false` 又給非空 `loopbackPorts` 拋 `E_CDN_ARG`(不是靜默取其一);`false` 加 `[]` 一致故不拋;非布林之 `allowLoopback` 依 K3 視為未給,不與 `loopbackPorts` 矛盾。埠判定用 `new URL().port`(空字串者依協定取預設埠),`ws://127.0.0.1/` 與 `http://127.0.0.1/` 同為 80。
- **mocha 之 `afterEach` 掛鉤失敗會使該 describe 其餘案例不再執行**(mocha 規則,不是本庫行為):`useMocha` 之違規斷言放在 `afterEach`,故一個違規即結束該 describe;`[CA05]` 以三個 describe 驗「他 describe 之標記重取不受連累」。JSON reporter 之失敗項標題為 `"after each" hook for "<案名>"`,`err.code` 保留(`errorJSON` 複製自有屬性),可據以斷言。
- **w-playwright 之 `setBrowserTypeForTest` 為替換,不是疊放**(讀 `node_modules/w-playwright/src/_launchCore.mjs` 之 `overrides` 與 `setBrowserTypeForTest.mjs`: 生效者為堆疊頂,替身內 `next()` 直達真 BrowserType、不經下層替身):使用端各個自設之替身須各自經 `routeLaunch(next)` 取得瀏覽器,否則該啟動漏接(使用端 632 輪各寫一份 25 行接線之由來;可疊放之鉤子待 w-playwright 提供,報告列介面草案)。
- **`--disable-smooth-scrolling` 於本機無行為差異**(本機 Chromium 159 headless shell,2026-11-25 實測): 預設即為非平滑——plain 頁面與內部捲動容器之 Ctrl+End、Ctrl+Home、PageDown、滾輪、`scrollTo({behavior:'smooth'})`、CSS `scroll-behavior:smooth` 皆即時到位,有無旗標之位置序列相同;加 `--enable-smooth-scrolling`(附加於旗標組之後)才出現中間位置。使用端環境曾實測 Ctrl+Home 約 170ms 之動畫,可能因主機作業系統之動畫設定(無法在本機驗證;不改本機設定)。故測試只能證明「量測有鑑別力(對照組)＋旗標存在於命令列」,不宣稱旗標之修前紅。量測用 `onscroll` 事件記錄位置序列(事件同步,不以固定延時)。
- **`sharp` 之足跡**(僅評估,未搬移):本庫 `package-lock.json` 與 sharp 相關者約 746 行(`@img/*` 27 項約 660 行,其餘 `color-*`、`detect-libc`、`semver`);`src/` 有 7 個模組靜態 `import sharp`(`captureStable`、`composeBox`、`cropRegion`、`maskRegions`、`overlayImageAt`、`overlayRegions`、`reviewPendingShots`),`createCdnLocal` 系列(`createCdnLocal`、`createDirLock`、`loadCdnManifest`、`genCdnManifest`)只依 `wsemi`、不載入 playwright 與 sharp。

## 注意事項: 安裝預算與 before 時限(2026-11-26 t636e; 規則見 `sgud/rule/rulebook_launch.md` R-LB-8、`rulebook_cdn.md` R-CL-16)

- **證明「轉出常數不是複製之字面值」要用鏡像,不能只比同值**: 轉出值與 `wpw` 同值之斷言(`[LH01]`)擋不住「複製成 `900000`」(兩者目前相等).作法:把整個 `src/` 複製到 `test/_tmp/<案名>/` 之鏡像夾,其 `node_modules/w-playwright` 放一個假套件(`type: module`、`main: index.mjs`、常數為 123456、654321、`launchChromium` 記錄呼叫),以 `import(pathToFileURL(...))` 載入鏡像之 `launchBrowser.mjs` **與主檔**,轉出值須為假值;**並以一次呼叫確認假套件被呼叫**(防鏡像之裸名匯入向上解析到本庫之真 `w-playwright` 而白做);另一鏡像之假套件**不放常數**,轉出值須為 `undefined`(擋備援值 `?? 9e5`).靜態規則(兩個轉出為單行 `export const X = wpw.X`、`X` 只出現該行)只是第一道:改寫 `wpw` 為覆寫常數之副本而以計算屬性名避開靜態規則(變異 M18)、主檔把常數寫成字面值(變異 M19)皆只有鏡像擊殺.早先草稿之「禁大數字面值與 `* 1000` 乘式」規則會對日後之字串或換算誤報,且擋不住 `9e5`、`900_000`,改以「單行匯出句＋鏡像」取代(獨立複審 F2、F6).
- **before 時限之盤點守門**: 啟發式(去註解正則＋括號配對,`test/tools/srcScan.mjs`)只及 `before`(不含 `beforeEach`)內**直接**呼叫啟動者(`launchBrowser(`、`launchChromium(`、`launchChromiumPersistent(`,可帶接收者)之 hook;`this.timeout(<運算式>)`(可跨行、含巢狀括號,以 `matchParen` 取)須在第一個啟動呼叫**之前**,且運算式含識別字 `LAUNCH_HOOK_TIMEOUT_MS` 即算(相加或取較大者皆可;時限掛在啟動之後不算,因啟動已用掉全域時限).夾具測盤點器本身(`[LH05]`:未掛、掛他種時限、單獨／相加／取較大者／跨行、註解與字串、時限在啟動之後、帶接收者、`beforeEach`、屬性取用與 `relaunchBrowser(`、箭頭函數、多個 `before` 之行號),另設「至少 7 處」防空集合.`before` 須為 `function`(箭頭函數無 `this.timeout`).先天限制(獨立複審 F7,不重寫):字串內之 `before(`、含引號之正則字面值會使括號配對失準;經輔助函數間接啟動者不在範圍.`[LH04]` 之字串判準以前後為引號或路徑分隔字元為準(`w-playwright-extra` 不誤判),並走相對匯入之閉包.
- **為何不改 `beforeEach` 與 `it` 之時限**: `LAUNCH_HOOK_TIMEOUT_MS` 約 19 分鐘,放在每案重複之 hook 上,一旦啟動懸置每案各等 19 分鐘才失敗;首次安裝只落在第一個啟動者(本機已備妥時完全不發生).故只改「一個檔一次」之 `before`.
- **同一 `before` 先後做首次安裝與 CDN 取得之時限是相加,不是取較大者**: 兩段最壞時間可能先後發生(CDN 下載近預算才完成,接著首次安裝),`max` 只涵蓋一段為最壞.並行(`Promise.all`)才取較大者;分開兩個 `before` 各掛各自.`createCdnLocal` 不依賴 w-playwright,故不內建 `LAUNCH_HOOK_TIMEOUT_MS`,由 `launchBrowser.mjs` 轉出供使用端相加.
- **鉤子寫法經真 w-playwright 驗證(`[CE16c]`)**: ①`wpw.onBrowserCreated((t) => cdn.routeBrowser(t))` 對 `launchBrowser()`、自設 `setBrowserTypeForTest` 替身內直呼 `next()`(`[CE16b]` 之 `routeLaunch` 範本於此情形漏接)皆生效;②持久入口 `wpw.launchChromiumPersistent('', { headless: true })`(空字串使用暫存之使用者資料夾)之 `BrowserContext` 亦被掛(本機 headless shell 可啟動,不需完整 Chromium);③還原後不再掛(還原函數可重複呼叫).此測試於修前 src 亦綠(`src/createCdnLocal.mjs` 只改註解),屬「文件範例可用」之守門,鑑別力由 3 個變異(鉤子不掛路由、不還原、持久入口於還原後啟動)證明.鉤子為**全域清單**(同一 mocha 行程內之後續檔案亦受影響),案卡住逾時時其 `finally` 尚未執行,故另於 describe 層 `afterEach` 兜底還原(獨立複審 F8).鉤子套在替身之**回傳值**上:替身回傳假物件(如 `{ stub: true }`)時 `routeBrowser` 拋 `E_CDN_ARG`、啟動 reject `E_LAUNCH_HOOK`——載入時全域掛鉤子者須注意(README §2.13、R-CL-16).
- **`npm i <套件>@<版>` 之副作用**: 會把 `package.json` 補上檔尾換行(原檔無),並把 `package-lock.json` 之 `version` 欄同步為 `package.json` 之版本(1.0.53 → 1.0.54,先前未同步);本輪還原檔尾換行(`package.json` 只留 `w-playwright` 範圍之一行差異),lock 之 version 同步保留(與 `package.json` 一致,非本輪所改之版本).
- **修前紅之形狀**: 新增具名匯出使「import 具名匯出之測試檔」於修前 src 為 LOAD-ERROR(`does not provide an export named …`),不是個案紅;個案層級之鑑別力由變異證明(37 個全擊殺,另 2 個預期存活之對照);`[LB13]`、`[LH04]`、`[CE16c]` 於修前亦綠(`launchBrowser` 之 `...opt` 本即原樣、系列本不依賴 w-playwright、`createCdnLocal` 行為未變),屬守門測試,不宣稱為修前紅.

## 注意事項: `noteOwn` 之完成觀察點與取樣重試(2026-11-27 p674; 規則見 `sgud/rule/rulebook_port.md` R-28～R-36)

- **缺陷形狀**: 背景取樣(`noteOwn`)失敗時不寫、不重試、不告知,回傳 `undefined`——使用端既無法等「記錄已寫入」,只能輪詢預約檔並設時限(滿載時逾時),產品面亦因取樣失敗而下次開跑與 `restart` 無從依身分確認殘留.背景(fire-and-forget)工作須有完成之觀察點:回傳 Promise(帶可判讀之結果)與 `onTrace` 事件並存,二者之解開與發出次序固定(事件先、解開後).
- **以「批」建模,不用 `sampling`／`dirty` 旗標**: 舊寫法之 `dirty` 只記「有人再呼叫」,無從知道哪些呼叫被哪次取樣涵蓋.新寫法:呼叫登記入 `queued`,每輪取樣開始時整批領走(`splice(0)`),該輪之行程表於領走**之後**才查,故必涵蓋這批呼叫;進行中再呼叫者留在 `queued` 等下一輪(不併入進行中之重試,簡單且可證).前一輪失敗不牽連下一輪.
- **`ok` 指「該 child 已記入預約檔」,不是「取樣成功」**: 使用端要的是預約檔記有該行程;child 已結束、存活而不在表內、預約檔不存在或屬他人,皆不是記入,以 `reason` 區分.
- **順手發現並修: 原 `writeKnown` 不核對預約檔之持有者**: `pinned`(`E2E_PORT_OFFSET` 已指定)而該埠已被他人預約時,會把本實例之行程身分寫進他人之預約檔;現只寫屬本持有鏈者(`s.ownTokens`),其餘跳過並以 `no-reservation` 告知(`[NO08]`).
- **重試之依據**: 預設 3 次、間隔 1000 毫秒,取自同模組就緒核對之 `OWNER_TRIES`／`ownerRetryMs`(R-17、R-19);單次查詢上限取 `PORT_QUERY_TIMEOUT_MS`(R-21).用盡即 `ok:false`,不是掩蓋(規格 P6).取樣內部拋錯(`sample-error`)非暫時性,不重試.
- **測試手法**: ①`mkTableSource()`——注入之 `tableAsync` 只記回調,由測試決定何時以什麼結果完成,`reached(n)` 以事件等第 n 次嘗試發出(不以延時);②否定斷言「尚未解開」用 `isPending(p)`:讓出一輪事件迴圈(`setImmediate`)後仍未解開——邏輯上無任何東西能解開它,不受負載影響;③間隔與逾時用 `node:test` 之 `mock.timers`(只模擬 `setTimeout`):差 1 毫秒不觸發、到點觸發;注意 `tick(1)` 會把 `noteRetryMs:0` 連續排出之重試一次跑完(單一刻度內用盡),斷言要以此為準;④寫預約檔失敗以「在暫存檔路徑建目錄」模擬(寫入拋 `EISDIR`),於 `note-attempt` 事件之同步回調內移除即得「暫時性失敗後恢復」;⑤計時器上限夾值以 `process.on('warning')` 驗無 `TimeoutOverflowWarning`;⑥「不阻擋行程結束」以真實子行程驗(`test/tools/noteOwnExitChild.mjs`,兩種模式:重試計時器、逾時計時器各待命 1 小時,父行程以 `close` 事件為準、60 秒防懸置).
- **未驗**: 全機滿載之實況(本輪不自起加壓,以替身延遲／替身失敗代替);預設實作逾時時之「終止查詢指令」動作本身只做機制探測(`spawn` + `kill`,約 700 毫秒 `close` 為 `code:null`),無整合測試(`tableAsync` 非公開匯出,見 R-35 與帳本 §6.4);「不保持事件迴圈」則由 `[RA13]` 涵蓋.
- **`spawn` 之 `timeout` 選項會破壞 `unref`(獨立複審 F1,實測)**: Node 之 `spawn(..., { timeout })` 內部建一個**不 `unref`** 之計時器,直到子行程結束才清除,抵消 `cp.unref()`、`cp.stdout.unref()`:不等待之行程多留到行程表查詢結束(實測 22 毫秒 → 385 毫秒;查詢懸置時最久 60 秒).改為自建計時器 `unref` 後 `cp.kill()`.測試以 `process.getActiveResourcesInfo()` 判定(使用中資源含 `Timeout` 即保持事件迴圈;不以耗時判定,不受負載影響;變異「改回 `spawn` 之 `timeout`」顯示 `["Timeout"]`).`[RA12]` 兩種模式用注入之 `tableAsync` 看不到此缺陷——預設實作之計時器與查詢行程另需 `[RA13]`.
- **「全有或全無」之判定會誤報(複審 F2)**: 初版以 `written < total`(每個預約檔都寫成才算記入)判 `no-reservation`;`pinned` 後再宣告新埠(`extendActive` 只在 `auto` 才預約新埠)、`inherited` 宣告之埠多於上層預約者皆有「不屬本實例所預約」之埠,無檔可寫而誤報.改為「屬本持有鏈之檔一個都沒寫成才失敗」;下次開跑回收殘留預約時取各檔 `known` 之聯集,故一個寫成即足.測試補 `[NO08b]`(auto／inherited／pinned 三種 source 各一).
- **「檔案存在而讀不出」屬暫時性(複審 C 小注)**: `readHolder` 對不存在與讀不出一律回 `null`;寫入前須以 `fs.existsSync` 區分,存在而讀不出(寫到一半、被占用)計入 `write-failed` 重試,否則被當成「預約檔不存在」而不重試(`[NO09c]`).
- **`async` 之注入函數**: `tableAsync` 若為 `async (cb) => {...}` 而拋錯,回傳之 Promise 被拒絕,原先無人處理(unhandled rejection),且要等到逾時才算失敗;現附 `.then(undefined, () => finish(null))`(`[NO02e]`).
- **`unref` 之取捨**: 重試與逾時計時器皆 `unref`(不阻擋行程結束,與原本 `cp.unref()` 一致),代價是「`await noteOwn()` 而行程別無事件迴圈保持者」(如純腳本、服務行程亦已結束)時,Promise 可能永不解開而行程結束;mocha 與使用端(有服務行程、測試執行器)不受影響,JSDoc 已寫明.

## 注意事項: 日期與時間字串(2026-12-04 rwpe; 主控第 846 項; 規則見 `sgud/rule/rulebook_shard.md` S-O5)

- 日期處理優先用 wsemi 之日期函數, 不自寫曆法運算; 本套件唯一之**本機時間**格式化為 `runShardedE2e` 之預設輸出夾名(`nowms2strp` 後插分隔).
- 證據檔名(`assertBaselineMatch`、`createBaselineCollector`、`reviewPendingShots` 之 since)、日誌與行程紀錄為 **UTC** ISO(原生 `toISOString`), 刻意不改: wsemi 之 `now*` 皆為本機時間, 改用即改變時區語意, 且 since 比較與使用端已留存之證據檔名依賴 UTC.
- 驗本機時間語意之作法: node 子行程以 `env.TZ` 指定時區並斷言 `getTimezoneOffset`(Git Bash 之 `TZ=區/城` 不傳給原生程式); 假時鐘用 `Date` 子類只固定無參數之建構(dayjs 取「現在」亦經此), 期望值手算.

## 注意事項: 套件維護與驗證(2026-09-29, 移入)

- `test/e2e-captureEquivalence.test.mjs` 含 w-web-sso／w-web-perm 當時實作之凍結複本(逐位元等價之對照組)與框幾何專測, 屬行為契約, 勿因「看起來重複」刪除; 凍結區段以 `eslint-disable` 保持逐字.
- 測試暫存一律 `./test/_tmp/<受測對象>`, 於 `after` 刪除.
- 文件會隨程式改版漂移: 移入時原 README 有 6 處與程式或現況不符(4 處敘述錯, 例: `smilRectBasis` 寫預設 `'page'` 實為 `'auto'`、`<img>` 動畫區寫遮黑實為靜態影格; 1 處漏記環境變數; 1 處採用範例過時).初查漏看 1 處, 以實體帳冊(抽出文件所有反引號實體逐一 grep)＋逐句對照程式才補齊.改文件以程式為準.
- 抽提期最終版之驗證紀錄未含 lint(09-27 那輪 lint 為 0), 移入時查出 3 個移入檔有 lint 錯誤; 驗證清單須含 lint.無單元測試之 CLI(auditBoxes)做排版修正後, 以真實資料跑修正前後兩版比對輸出, 證明行為不變.
- 審查意見互相矛盾時以原始碼裁決, 不以多數決(抽提期三方審查: perm 之 restartBackend 是否無條件等 port, 原始碼證實只在 port 仍有回應時才等, 一對二).
- 全域技能 role-coder-for-test-e2e 之契約(references/e2e-setup-contract.md §0.5 模組對照與 C6–C13 片段)描述本套件之行為; 改動行為或預設值後同步更新技能, 否則技能與套件再度失真(2026-09-28 曾回頭修 8 處失真, 例: 分隔條選擇器、遮罩量測時點、`<img>` 動畫區座標系).
- 版本現況: 套件 lockfile 為 playwright 1.63.0、sharp 0.35.3; 四使用端(2026-09-28)為 playwright 1.62.1、sharp 0.35.3; 全新安裝(2026-09-29)解析 playwright 1.63.0、sharp 0.35.5.使用端切換時只升本套件, 不順手升 playwright: Chromium 改版可能使標準圖全面變動, 須另依等價驗證評估.2026-11-09(pm115)本套件之 `package.json` 升為 `playwright ^1.64.1`、lockfile 鎖 1.64.1(`npm install` 預設會解到更新之 1.65.0, 須明指 `playwright@1.64.1` 才與其他自有套件一致); 本套件無標準圖, 全套測試綠, 下游標準圖是否受 Chromium 改版影響須由使用端比對趟確認.2026-11-13(pm-pte)起本套件不再依賴 playwright, 改依 w-playwright(其精確釘 playwright-core 1.64.1), Playwright 之升版只在 w-playwright 做.
- 經 w-playwright 啟動之驗證手法(2026-11-13 pm-pte): ①要讀「實際啟動之命令列」, headless shell 下 CDP `Browser.getBrowserCommandLine` 回「--enable-automation not set」、Playwright 之 `logger` 選項收不到 `<launching>`(實測 0 行), 可行者為子行程設 `DEBUG=pw:browser`(須在載入 playwright-core 前)並攔 stderr 之 `<launching>` 紀錄(`test/tools/launchBrowserCmdline.mjs`, 同 w-playwright 之 `pwDriftProbe`).②修前紅或「不經 w-playwright」之變異要跑而不得啟動瀏覽器時: 舊路徑設 `SELENIUM_REMOTE_URL=http://127.0.0.1:9/`(playwright 改連 Selenium hub、連線拒絕即 reject, 本機不起任何瀏覽器); 直呼 playwright-core 之變異設 `PLAYWRIGHT_BROWSERS_PATH` 為空目錄(缺檔即 reject, 該路徑不自動安裝).兩法皆不可用於仍經 w-playwright 者(前者 w-playwright 直接 `E_ENV`; 後者 `autoInstall:true` 會真的下載).③替身(`setBrowserTypeForTest`)只驗合併後選項; `autoInstall`／`installDeps` 屬 w-playwright 自用鍵、合併後即刪, 要驗呼叫端送出之原始選項以 spy 包住 `wpw.launchChromium`(UMD 匯出物件可改寫, 呼叫時以屬性查找).
- 使用端視角驗收作法: `npm pack` 後安裝至 `./tmp` 下之假專案, 自 `node_modules` 深層引用實跑; 瀏覽器下載以 `PLAYWRIGHT_BROWSERS_PATH` 導至暫存目錄, 不污染全域快取.
- **發布包解開之目錄跑全套**(2026-11-24 twe1): 以 `package/` 為工作目錄跑 `test/*.test.mjs`, 裸名相依向上解析至本套件之 `node_modules`(同版本)可跑; 唯 `api-shardE2e` 之夾具以 junction 指向「套件根之 `node_modules/mocha`」(`test/api-shardE2e.test.mjs:24,180`), 解開之目錄無自身之 `node_modules` → 該檔 35 案與 after all 失敗(「找不到 …\node_modules\mocha\bin\mocha.js」).於 `package/node_modules/mocha` 放一份**複本**(不建連結; mocha 之相依照常向上解析)後該檔 40/40 通過.其餘測試不依賴 `.gitignore`、git.
- 工具陷阱: 同一行程勿同時載入兩版 sharp(原生 DLL 同名, 可能共用已載入者), 版本對照實驗分行程跑; sharp 之 `exports` 未開放 `./package.json`, 取版本改讀檔; GNU tar 把 `C:` 當遠端主機, 需 `--force-local`; Windows 版 `sha256sum` 輸出之路徑前綴 `*`.
- **使用端建議文件之主張須逐條實測**(2026-09-30): 同一份建議中事實可屬實(提示框殘留、Windows 管線、日誌不足), 定性卻可能過重(「壓字」實為 3–4px)或論據不全(只提 `|` 與括號, 實則括號無害, 而 `^` `>` 空白 `%名稱%` 會靜默改寫); 採納前以像素量測、元件與 Playwright 安裝版原始碼、最小實驗逐條查證, 處理流程見 `sgud/proc/process.md`.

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
