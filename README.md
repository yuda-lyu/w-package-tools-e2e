# w-package-tools-e2e
Shared tools for Playwright e2e tests and pixel-baseline screenshots.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-package-tools-e2e.svg?style=flat)](https://npmjs.org/package/w-package-tools-e2e) 
[![license](https://img.shields.io/npm/l/w-package-tools-e2e.svg?style=flat)](https://npmjs.org/package/w-package-tools-e2e) 
[![npm download](https://img.shields.io/npm/dt/w-package-tools-e2e.svg)](https://npmjs.org/package/w-package-tools-e2e) 
[![npmdownload](https://img.shields.io/npm/dm/w-package-tools-e2e.svg)](https://npmjs.org/package/w-package-tools-e2e) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-package-tools-e2e.svg)](https://www.jsdelivr.com/package/npm/w-package-tools-e2e)

## 定位

Playwright之e2e測試與標準圖比對共用工具

## 何時用 / 不適用

- 適用:以 Playwright 寫 e2e 測試,需要穩定之截圖、紅框、遮罩與貼圖覆蓋,以及依規格之文字斷言
- 適用:標準圖(pixel baseline)之產製與比對走同一案例管線,含反鋸齒感知之像素比對、篩選與孤兒檢查
- 適用:e2e 之服務啟停、固定埠與換埠、殘留行程清理、分組多開
- 適用:測試期間以本地副本供應外部資源,不連 CDN
- 不適用:只要啟動或安裝 Chromium 做網頁自動化或擷取,請用 w-playwright
- 不適用:套件之打包與發布前處理,請用 w-package-tools
- 不適用:產製報告用之功能指引圖(紅框、引線與功能文字),請用 w-guidechart

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WPackageToolsE2e.chromiumLaunchArgs |  | 確定性渲染之Chromium啟動旗標(六旗標＋語系旗標＋關閉平滑捲動旗標，共八項)，供像素比對之截圖使用 |
| WPackageToolsE2e.launchBrowser | [opt], [opt.headless], [opt.args], [opt.lang], [opt.autoInstall], [opt.installDeps], [opt.installTimeout], [opt.debug], [opt.funLog] | 以確定性渲染旗標啟動無頭Chromium，為e2e測試端、標準圖產製端與探測腳本之唯一啟動出口 |
| WPackageToolsE2e.captureStable | page, [opt], [opt.maxRetries], [opt.intervalMs], [opt.initialWaitMs], [opt.strict], [opt.strictDefault], [opt.settle], [opt.beforeShots], [opt.freezeSvg], [opt.waitStyles], [opt.styleTimeoutMs], [opt.waitStylesFn], [opt.waitFonts], [opt.maskImgSmil], [opt.imgSmilFill], [opt.smilRectBasis], [opt.shotOpts], [opt.maskFn], [opt.debug], [opt.funLog] | 標準圖截圖之唯一入口：先排除「還沒穩定」與「穩定到錯的狀態」兩類成因，再連拍至相鄰兩張完全相同才回傳 |
| WPackageToolsE2e.captureStableWithBox | page, target, [opt], [opt.mask], [opt.clampTo], [opt.guardSmall], [opt.allowNoBox], [opt.coverCheck], [opt.boxOpts], [opt.scrollTimeoutMs], [opt.scrollTall], [opt.waitScrollIdle], [opt.scrollIdleTimeoutMs], [opt.waitScrollIdleFn], [opt.preWaitMs], [opt.capture], [opt.shotOpts], [opt.styleTimeoutMs] | 全頁穩定截圖並以紅框標注本張之觀看或操作區(截圖後以sharp合成，不注入DOM)，可另遮黑非決定性區域 |
| WPackageToolsE2e.itemsUnionBox | itemSel, [opt], [opt.within], [opt.scroll], [opt.fit], [opt.inkPad], [opt.graphics], [opt.graphicAreas], [opt.debug], [opt.funLog] | 紅框「可見項目之聯集」之量測型目標：清單、樹、選單、訊息時間軸、工具列上之項目、一行訊息文字等，框實際有內容之項目而非整欄/整區 |
| WPackageToolsE2e.waitAlertGone | page, [opt], [opt.sel], [opt.timeout], [opt.debug], [opt.funLog] | 等提示浮窗(wsemi domAlert，即 w-component-vue WAlert／vo.$alert；元素 id 以 alt- 開頭)全部消失 |
| WPackageToolsE2e.withAlertHeld | page, opt, opt.text, [opt.count], [opt.selector], [opt.timeout], [opt.debug], [opt.funLog], run | 停住會自行關閉之提示(wsemi domAlert，即w-component-vue WAlert／vo.$alert)後執行截圖，截圖後還原 |
| WPackageToolsE2e.canvasInkRects | page, rects, [opt], [opt.canvas], [opt.alpha], [opt.bg], [opt.trimY], [opt.debug], [opt.funLog] | 畫布(canvas)目標之實際墨跡範圍：逐矩形讀其所在 canvas 之像素，回傳矩形內實際有墨跡之最小外接矩形(視窗座標) |
| WPackageToolsE2e.stepShots | page, opt, opt.capture, opt.before, opt.act, [opt.ready], opt.after, [opt.beforeOpt], [opt.afterOpt], [opt.debug], [opt.funLog] | 「每步兩張」之單步：操作前框住將被操作之元素整顆 → 執行操作 → 等反應就緒 → 框住有反應之內容 |
| WPackageToolsE2e.maskRegions | buf, rects, [color] | 對截圖buffer之指定矩形填色(截圖後以sharp合成，不改動被測頁DOM) |
| WPackageToolsE2e.overlayRegions | buf, rects, refBuf | 以參考圖refBuf同座標之內容覆蓋截圖buffer之指定矩形(貼圖覆蓋，取代填黑) |
| WPackageToolsE2e.overlayImageAt | buf, overlayBuf, left, top | 把一張已裁切成區域尺寸之小圖overlayBuf貼到截圖buffer之(left,top)，超出buffer邊界之部分自動裁切(left或top為負者，小圖之左緣或上緣被裁掉，其餘部分位置不變) |
| WPackageToolsE2e.cropRegion | buf, rect | 自截圖buffer裁切指定矩形落在圖內之部分，供把動態區域存成參考小圖 |
| WPackageToolsE2e.pixelmatchOpt |  | 比對端pixelmatch之判定選項(凍結物件)，為本套件所有以pixelmatch計差異像素之處之唯一預設來源 |
| WPackageToolsE2e.assertBaselineMatch | buf, baselinePath, [label], [opt], [opt.maxDiffPixels], [opt.threshold], [opt.pendingDir], [opt.headroomRatio], [opt.warn], [opt.collect], [opt.debug], [opt.funLog] | 截圖與標準圖比對(反鋸齒感知之像素比對加容差)，不一致時保留三聯組證據後拋錯 |
| WPackageToolsE2e.typeIntoInput | page, locator, value | 以真人鍵盤輸入文字至輸入框(Pattern D)，供Vue v-model等受控輸入框 |
| WPackageToolsE2e.typeIntoNthInput | page, idx, value | 以真人鍵盤輸入文字至頁面第idx個input(Pattern D，與typeIntoInput同機制)，供無穩定選擇器之表單 |
| WPackageToolsE2e.waitUntilExist | page, label, fn, [opt], [opt.timeout], [opt.arg], [opt.polling], [opt.debug], [opt.funLog] | 偵測驅動之等待：每步驟先偵測對象存在或就緒再進下一步，逾時即拋錯(代表真實異常，而非固定等待不夠) |
| WPackageToolsE2e.pollUntil | label, fn, [opt], [opt.timeout], [opt.interval], [opt.attemptTimeout], [opt.debug], [opt.funLog] | 測試行程端之偵測驅動等待：反覆執行判斷函數直到回傳truthy，逾時即拋錯(代表真實異常，而非固定等待不夠) |
| WPackageToolsE2e.waitStyleSheets | page, [opt], [opt.timeout], [opt.debug], [opt.funLog] | 截圖就緒條件之一：等頁面上之樣式表(&lt;link rel=stylesheet>)載入完成，並回報仍未載入與載入失敗者(本函數不拋錯，由呼叫端決定) |
| WPackageToolsE2e.waitScrollIdle | page, [opt], [opt.timeout], [opt.quietFrames], [opt.debug], [opt.funLog] | 等頁面上進行中之捲動(平滑捲動動畫、JS逐格捲動)結束：連續quietFrames個動畫影格內任何元素(含文件本身)皆無scroll事件即視為靜止；本函數不拋錯 |
| WPackageToolsE2e.collectDomText | page, [opt], [opt.sep], [opt.maxLen], [opt.debug], [opt.funLog] | 收集頁面DOM之文字節點內容(略過SCRIPT、STYLE、NOSCRIPT)，以分隔字串串接，供語意斷言失敗時印出頁面內容 |
| WPackageToolsE2e.pageHasText | page, text | 判斷頁面DOM是否有某個文字節點含指定字串(略過SCRIPT、STYLE、NOSCRIPT) |
| WPackageToolsE2e.assertTextSpec | page, spec, [opt], [opt.label], [opt.debug], [opt.funLog] | 以spec衍生之期望文字斷言頁面：mode為'text'時頁面須含value，'absentText'時頁面不得含value；不符即拋出斷言錯誤並附頁面文字供診斷 |
| WPackageToolsE2e.waitColResizeOverlay | page, [opt], [opt.timeout], [opt.debug], [opt.funLog] | 【w-component-vue】等WDrawer拖曳分隔條(cursor:col-resize)之覆蓋層opacity變為1 |
| WPackageToolsE2e.waitDrawerReady | page, [opt], [opt.timeout], [opt.selector], [opt.debug], [opt.funLog] | 【w-component-vue】等WDrawer抽屜到達穩定態(opened或hidden)，且抽屜內執行中之過場結束才放行 |
| WPackageToolsE2e.probeStuckTooltip | page, [opt], [opt.rootSel], [opt.createError], [opt.debug], [opt.funLog] | 【w-component-vue】截圖前偵測提示框殘留(captureStable之beforeShots掛鉤)：captureStable已將游標移至(0,0)並初始等待後，仍顯示之hover型提示框(w-component-vue WTooltip mode='tooltip')必為殘留， |
| WPackageToolsE2e.resetAgGridScroll | page, [opt], [opt.settleMs], [opt.debug], [opt.funLog] | 【ag-grid】把表格水平捲動歸零並稍候，使欄位重排(例如切換編輯模式)後之視圖確定 |
| WPackageToolsE2e.rowBoxSel | rowIndex, [opt], [opt.scope], [opt.order], [opt.debug], [opt.funLog] | 【ag-grid】框「整列」用之選擇器陣列：一列跨pinned-left與center兩容器(勾選框欄在pinned-left)， |
| WPackageToolsE2e.gridContentBox | gridSel, [opt], [opt.noRowsSel], [opt.noRowsPad], [opt.debug], [opt.funLog] | 【ag-grid】紅框「表格內容」之量測型目標：標頭(含浮動篩選列) ∪ 可見資料列，夾在表格框內；無資料列時改取標頭 ∪「無資料」訊息(外擴 INK_PAD) |
| WPackageToolsE2e.waitGridIdle | page, [opt], [opt.stableMs], [opt.intervalMs], [opt.timeout], [opt.scope], [opt.requireSelector], [opt.rowIndex], [opt.minCells], [opt.requireScrollLeftZero], [opt.debug], [opt.funLog] | 【ag-grid】等表格靜止：以「內容簽章＋版面幾何」每intervalMs取樣一次，連續stableMs毫秒完全相同才放行 |
| WPackageToolsE2e.getE2eMode | [opt], [opt.argv], [opt.env], [opt.guard], [opt.debug], [opt.funLog] | 判定e2e執行模式：是否為標準圖產製(regen)、是否處於診斷環境、截圖是否採strict |
| WPackageToolsE2e.createBaselineGate | opt, opt.langs, opt.cases, [opt.argv], [opt.env], [opt.idPattern], [opt.outDirEnv], [opt.threshold], [opt.maxDiffPixels], [opt.pathOf], [opt.log], [opt.debug], [opt.funLog] | 建立標準圖產製之篩選器：解析--names、--langs、--write-mode與E2E_BASELINE_OUT_DIR，於「截圖之前」決定要跑哪些案例、寫哪些階段圖 |
| WPackageToolsE2e.findOrphanBaselines | opt, opt.cases, opt.langs, opt.pathOf, [opt.idPattern], [opt.debug], [opt.funLog] | 依案例宣告找出標準圖目錄中之孤兒圖(靜態比對宣告，與實際執行了哪些案例無關) |
| WPackageToolsE2e.runBaselineCase | opt, opt.mode, opt.lang, opt.name, opt.launch, opt.run, opt.pathOf, [opt.openPage], [opt.prepare], [opt.beforeRun], [opt.semantic], [opt.verify], [opt.afterCase], [opt.labelOf], [opt.gate], [opt.stages], [opt.defectStages], [opt.compareOnly], [opt.allowEmpty], [opt.compareAll], [opt.onKnownDefect], [opt.match], [opt.writeFile], [opt.log], [opt.collect], [opt.pendingDir], [opt.keepSame], [opt.keepMaxDiff], [opt.transient], [opt.compareBuf], [opt.maxDiffPixels], [opt.threshold], [opt.env], [opt.debug], [opt.funLog] | 單一案例之標準圖管線：產製端(regen)與比對端(compare)呼叫同一函數，使兩端之瀏覽器取得、每案fresh、前置、執行、語意斷言與順序逐項對稱 |
| WPackageToolsE2e.normalizeShots | result, name | 把案例執行函數之各種回傳形狀正規化為截圖陣列[{key,buf}] |
| WPackageToolsE2e.openCasePage | browser, [opt], [opt.contextOptions], [opt.onDialog], [opt.debug], [opt.funLog] | 為單一案例開新的瀏覽器context與頁面，並掛上對話框(alert/confirm/prompt)處理器 |
| WPackageToolsE2e.createKnownDefect | message, [opt], [opt.ref], [opt.shots], [opt.debug], [opt.funLog] | 建立「已知缺陷」錯誤：案例走到已登錄於spec〈已知落差〉之產品缺陷徵狀時拋出， |
| WPackageToolsE2e.createBaselineCollector | [opt], [opt.caseKey], [opt.enabled], [opt.env], [opt.pendingDir], [opt.manifest], [opt.log], [opt.debug], [opt.funLog] | 建立以案例為單位之標準圖比對收集器(收集模式)：比對不符時記錄並續拍，案例末才拋一個固定格式之彙整錯誤 |
| WPackageToolsE2e.writeBaselineIfChanged | buf, baselinePath, [opt], [opt.outPath], [opt.keepSame], [opt.keepMaxDiff], [opt.transient], [opt.toCompare], [opt.maxDiffPixels], [opt.threshold], [opt.env], [opt.writeFile], [opt.debug], [opt.funLog] | 標準圖寫檔入口：「有變更才改寫」啟用時，與現行標準圖相同者保留原檔(不寫、mtime不變)，有變更才寫出當次截圖 |
| WPackageToolsE2e.createServiceManager | opt, opt.services, [opt.host], [opt.env], [opt.probe], [opt.pollMs], [opt.failureMode], [opt.killForeignOnRestart], [opt.portReleaseTimeoutMs], [opt.portReleasePollMs], [opt.killTree], [opt.killListeners], [opt.sleep], [opt.reservation], [opt.exec], [opt.ownerRetryMs], [opt.verifyOwner], [opt.onTrace], [opt.onCleanup], [opt.log], [opt.debug], [opt.funLog] | 建立e2e服務生命週期管理器(沿用政策reuse)：port已有服務即沿用(不spawn也不負責關)，沒有才spawn並等就緒；只殺自己spawn的 |
| WPackageToolsE2e.resolveE2ePort | basePort, [opt], [opt.env], [opt.offsetEnv], [opt.debug], [opt.funLog] | 依環境變數E2E_PORT_OFFSET把基準埠位移為本實例之實際埠(多開臨時實例與自動換埠共用；自動換埠由reserveE2ePorts寫入位移) |
| WPackageToolsE2e.reserveE2ePorts | basePorts, [opt], [opt.portStep], [opt.maxTries], [opt.avoid], [opt.baseOnly], [opt.waitTimeoutMs], [opt.waitPollMs], [opt.applyEnv], [opt.root], [opt.regDir], [opt.env], [opt.probe], [opt.exec], [opt.exists], [opt.sleepFn], [opt.log], [opt.tableAsync], [opt.noteTries], [opt.noteRetryMs], [opt.noteTimeoutMs], [opt.onTrace], [opt.debug], [opt.funLog] | 依基準埠自動選定本實例之一組埠：沒有占用時即基準埠(行為同未導入)；被占用時整組一起移位，把位移寫入環境變數E2E_PORT_OFFSET，其後resolveE2ePort、createServiceManager與子行程一律取得同一組實際埠 |
| WPackageToolsE2e.assertE2eBasePort | [flow], [opt], [opt.env], [opt.debug], [opt.funLog] | 確認目前跑在基準埠：畫面含埠之流程於開頭呼叫，位移非0即拋錯(比對端未覆蓋時，位移後之標準圖差異可能低於容差而假綠) |
| WPackageToolsE2e.checkPortFree | port | 以實際綁定檢查埠是否可用：逐一試127.0.0.1、0.0.0.0、::(雙棧)、::1、::(ipv6Only)，綁定後立即釋放 |
| WPackageToolsE2e.reapShardProcesses | opt, [opt.known], [opt.since], [opt.extra], [opt.only], [opt.phase], [opt.exec], [opt.platform], [opt.selfPid], [opt.parentPid], [opt.log], [opt.debug], [opt.funLog] | 清理一次執行留下之行程：只殺身分已正面確認者，每筆留紀錄 |
| WPackageToolsE2e.registerCleanupHooks | cleanup, [opt], [opt.afterTimeoutMs], [opt.teardown], [opt.signals], [opt.proc], [opt.globals], [opt.debug], [opt.funLog] | 註冊e2e收尾之兩條觸發來源與中斷備援：mocha root after(框架環境)、process之exit與中斷訊號 |
| WPackageToolsE2e.probeHttp | url, [opt], [opt.timeoutMs], [opt.accept], [opt.identify], [opt.fetchFn], [opt.debug], [opt.funLog] | 探測HTTP服務是否有回應(用於「port已有服務則沿用、否則啟動」之判斷) |
| WPackageToolsE2e.createTempSettings | opt, opt.basePath, opt.tmpDir, [opt.forbiddenKeys], [opt.prefix], [opt.debug], [opt.funLog] | 建立臨時設定檔之產生器：以基底設定(JSON5)淺合併overrides後寫出純JSON，供e2e以不同設定重啟後端 |
| WPackageToolsE2e.warnDistStale | [opt], [opt.projRoot], [opt.srcDirs], [opt.distDir], [opt.ignore], [opt.log], [opt.debug], [opt.funLog] | e2e 啟動輔助：dist/ 舊於 src/ 時印清楚之告警(不擋、不拋錯；回傳判定供呼叫端使用) |
| WPackageToolsE2e.createDistGuard | [opt], [opt.projRoot], [opt.distDir], [opt.snapDir], [opt.log], [opt.onStep], [opt.debug], [opt.funLog] | dist/ 之暫時覆蓋與原位元組還原：測前備份 dist/(逐檔原位元組＋sha256)，測試期間可由建置或 useBuild 覆蓋， |
| WPackageToolsE2e.runIsolatedE2e | opt, opt.projRoot, opt.testDir, [opt.pattern], [opt.targets], [opt.allowEmpty], [opt.fileTimeoutMs], [opt.beforeEachFile], [opt.afterAll], [opt.mochaArgs], [opt.mochaBin], [opt.spawnFn], [opt.platform], [opt.log], [opt.debug], [opt.funLog] | 逐檔隔離執行e2e：每個e2e檔以獨立之mocha行程執行，檔與檔之間由beforeEachFile換新後端等狀態 |
| WPackageToolsE2e.runShardedE2e | opt, opt.root, [opt.configPath], [opt.ports], [opt.instances], [opt.officialOnly], [opt.together], [opt.durations], [opt.exclude], [opt.portStep], [opt.portTries], [opt.portWaitMs], [opt.portRegDir], [opt.memPerInstanceGb], [opt.availMemGb], [opt.testDir], [opt.workDir], [opt.outDir], [opt.mochaArgs], [opt.groupTimeoutMs], [opt.progressMs], [opt.treeSampleMs], [opt.exec], [opt.plan], [opt.updateDurations], [opt.debug], [opt.funLog], [opt.log], [opt.proc] | 把一個專案之e2e檔分組，各組放進以埠位移之臨時實例同時跑，彙整結果後移除實例(只跑比對，不寫標準圖) |
| WPackageToolsE2e.planE2eShards | opt, opt.files, [opt.instances], [opt.officialOnly], [opt.together], [opt.durations], [opt.availMemGb], [opt.memPerInstanceGb], [opt.debug], [opt.funLog] | 依耗時把e2e檔分組(純函數，不碰檔案與行程)：記憶體守門決定實例數後，由大到小放入目前最輕之組 |
| WPackageToolsE2e.listDirLinks | root, [opt], [opt.skip], [opt.debug], [opt.funLog] | 以不跟進連結之方式遞迴列出目錄內之全部連結(符號連結、Windows目錄連結junction、掛載點型目錄連結) |
| WPackageToolsE2e.removeE2eInstance | opt, opt.instRoot, opt.workDir, [opt.pendingMoves], [opt.targets], [opt.rmDir], [opt.log], [opt.debug], [opt.funLog] | 移除一個臨時實例：先搬回失敗證據、以不跟進連結之方式列出並逐一拆除連結、回驗清單為空且連結目標完好，才遞迴刪除並確認已不存在 |
| WPackageToolsE2e.killOwnTree | child, [opt], [opt.exec], [opt.platform], [opt.killGroup], [opt.debug], [opt.funLog] | 同步殺自建子行程之整棵行程樹；已結束或無PID者不下殺(其PID可能已被系統回收給無關行程) |
| WPackageToolsE2e.isChildAlive | child | 判斷子行程是否仍存活('exit'事件尚未發生) |
| WPackageToolsE2e.waitChildExit | child, timeoutMs | 等子行程真正結束('exit'事件)，逾時回傳false；以事件判定，不受PID回收影響，逾時亦不留監聽器 |
| WPackageToolsE2e.pidExists | pid, [opt], [opt.kill], [opt.debug], [opt.funLog] | 同步判斷PID是否存在(exit/signal處理器內使用：事件迴圈不再推進，isChildAlive不會更新) |
| WPackageToolsE2e.sleepSync | ms | 同步睡眠(exit/signal處理器內回驗用；該處不能使用setTimeout) |
| WPackageToolsE2e.killPortListeners | port, [opt], [opt.exec], [opt.platform], [opt.timeout], [opt.exclude], [opt.debug], [opt.funLog] | 殺監聽指定port之全部行程(含其行程樹；同步) |
| WPackageToolsE2e.listenerPids | port, [opt], [opt.exec], [opt.platform], [opt.timeout], [opt.useBoth], [opt.onTrace], [opt.debug], [opt.funLog] | 查詢監聽指定port之PID(同步) |
| WPackageToolsE2e.createCdnLocal | opt, opt.manifest, [opt.cacheDir], [opt.offline], [opt.budgetMs], [opt.fileTimeoutMs], [opt.staleMs], [opt.waitMs], [opt.pollMs], [opt.concurrency], [opt.maxAttempts], [opt.retryDelayMs], [opt.fetch], [opt.allowLoopback], [opt.loopbackPorts], [opt.sources], [opt.stubs], [opt.allow], [opt.onTrace], [opt.debug], [opt.funLog] | 建立測試用之CDN本地副本：依清單取得外部函式庫一次(校驗、內容定址快取、跨行程只下載一次)，並把測試開啟之頁面與Node端fetch之外部網址導到本地副本，清單以外之外部請求一律拋錯 |
| WPackageToolsE2e.genCdnManifest | opt, opt.roots, [opt.fetch], [opt.maxAttempts], [opt.retryDelayMs], [opt.concurrency], [opt.esm], [opt.note], [opt.debug], [opt.funLog] | 依根網址清單產生CDN本地副本清單(manifest)：下載根網址，求「相對匯入之閉包」，逐檔算sha256與大小 |
| WPackageToolsE2e.diffCdnManifest | a, b | 比對兩份CDN本地副本清單之差異(供重新產生後審視、或--check判定清單是否仍與線上內容一致) |
| WPackageToolsE2e.loadCdnManifest | input | 讀取並檢核CDN本地副本清單(manifest)，回傳已正規化之新物件(不與輸入共用參照) |
| WPackageToolsE2e.createDirLock | opt, opt.lockDir, [opt.staleMs], [opt.isAlive], [opt.now], [opt.debug], [opt.funLog] | 跨行程之資料夾鎖：以mkdir之原子性互斥，持有者以owner.json(pid、token)與心跳(owner.json之修改時間)表明存活 |
| WPackageToolsE2e.snapshotBaselines | dir, [opt], [opt.pattern], [opt.recursive], [opt.debug], [opt.funLog] | 盤點標準圖目錄之快照：每個圖檔之相對路徑、sha256、位元組數與mtime |
| WPackageToolsE2e.diffBaselineSnapshots | before, after | 比對兩次snapshotBaselines之結果，列出新增、刪除、內容改變、內容相同但被重寫(mtime改變)之檔案 |
| WPackageToolsE2e.compareImageDirs | dirA, dirB, [opt], [opt.pattern], [opt.threshold], [opt.maxDiffPixels], [opt.drift], [opt.sideBySideDir], [opt.debug], [opt.funLog] | 逐檔比對兩個目錄內同名之PNG：位元組是否相同、解碼後RGBA是否相同、反鋸齒感知之像素差異數 |
| WPackageToolsE2e.reviewPendingShots | [opt], [opt.pendingDir], [opt.labels], [opt.maxDiffPixels], [opt.threshold], [opt.cropDir], [opt.margin], [opt.since], [opt.debug], [opt.funLog] | 讀取比對失敗證據目錄(./testPending)：各標籤取最新一組證據，分類並(收集模式之案例清單在時)帶出案例鍵、案例結果與正式標準圖路徑 |
| WPackageToolsE2e.acceptPendingShots | opt, opt.labels, [opt.pendingDir], [opt.root], [opt.pathOf], [opt.legacy], [opt.dryRun], [opt.since], [opt.log], [opt.debug], [opt.funLog] | 採用比對失敗證據：把指定標籤之最新當次截圖(capture)複製為正式標準圖(收集模式之單趟執行後，審過差異才採用) |
| waitPortsFree | ports, timeoutMs | 等多個埠皆可綁定，回傳逾時後仍不可綁定者 |
| readMaxDiffPixels | rd | 讀取比對容差maxDiffPixels(容許之真不同像素數)：不小於0之有限數字或其十進位數字字串，轉為數字回傳；未給或無效(負數、NaN、Infinity、非數字字串、布林、陣列等)為預設100 |
| hasMaxDiffPixels | rd | 是否確有給定可用之maxDiffPixels：判準同readMaxDiffPixels(未給與給了而無效者皆為否，兩者之容差皆為預設) |
| readThreshold | rd | 讀取pixelmatch之色差門檻threshold：0至1之數字或其十進位數字字串，轉為數字回傳；未給或無效為pixelmatchOpt.threshold |
| activeBaselineCollector |  | 取得目前作用中之案例收集器(collector.run或runBaselineCase收集模式之範圍內，且為該收集器目前這一次run)，否則回傳null |
| insideEnabledCollect |  | 目前是否位於啟用之收集範圍內(含被runOutsideCollector遮蔽之祖先範圍)；產製端據以判定互斥 |
| runOutsideCollector | fn | 於任何收集器範圍之外執行fn(遮蔽外層收集器；runBaselineCase未啟用收集時用以避免巢狀案例被外層收集)；仍記住祖先有啟用之收集範圍，供產製端互斥判定 |
| runTaggedCall | tag, fn | 在目前範圍內加上單張比對之標記執行fn(runBaselineCase用以判定該張比對是否已自行記錄) |
| cdnMimeOf | url | 依網址之副檔名回傳content-type字串(未知者為application/octet-stream)，供路由與Node端fetch補丁回應本地副本使用 |
| cdnNativeFetch |  | 取得下載用之原生fetch：剝除createCdnLocal所裝之全域fetch補丁(補丁內再連網會被自己攔下)，不剝除他人之補丁；取不到fetch函數回傳null |
| isLinkPath | p | 判斷路徑本身(不跟進)是否為連結: 符號連結、Windows目錄連結junction，及lstat回報為資料夾之掛載點型目錄連結(指向磁碟區GUID路徑者) |
| isOwnLockFile | fp, text | 鎖檔之內容是否仍為自己所寫者：檔案讀得到且內容與所給文字完全相同；已不存在、讀不到(被獨占開啟、無權限、該名稱為資料夾)或內容不同皆回傳false，不拋錯 |
| releaseOwnLockFile | fp, text | 釋放鎖檔並回報結果：內容仍為自己所寫者才刪除，供須分辨「非自己之鎖」與「自己之鎖而刪除失敗」之呼叫端使用；皆不拋錯 |
| removeOwnLockFile | fp, text | 釋放鎖檔：內容仍為自己所寫者才刪除，其餘(已由他行程接手、讀不到、已不存在)不刪；刪不掉(被他程式開啟而不允許刪除、無權限)者留在原處，待持有者結束後依殘留判定接手。皆不拋錯 |
| removeExpiredLockFile | fp, ageMs | 清除逾時之守衛檔：最後修改距今超過ageMs者才清除，未逾時、已不存在者不動 |
| describePortOwners | port, [ctx], [ctx.exec] | 列出埠之占用者字串：PID與映像名稱，不取命令列(命令列可能含憑證) |
| killIfSame | target, kill, [ctx] | 依PID下殺之共用出口：當場重取行程表，PID仍在且起始時間與先前取得者完全相同才下殺；不符、已不在或無從確認(行程表查詢失敗、起始時間不明)皆不下殺 |
| listProcessTable | [opt], [opt.exec], [opt.platform], [opt.timeout], [opt.debug], [opt.funLog] | 取行程表：PID、父PID、起始時間與映像名，不取命令列(命令列可能含憑證) |
| judgePortOwner | port, [rootPid], [ctx], [ctx.exec], [ctx.platform] | 判定埠之監聽者是否全為指定行程或其存活子孫，只查詢、不下殺 |
| findProcessDescendants | table, roots, [opt], [opt.protect] | 由行程表找出身分已確認且仍存活之根行程，及沿存活父子鏈走到之全部子孫 |
| sampleShardKnown | table, known | 取樣：依行程表更新已確認身分之行程清單 |
| isRect | r | 是否為數值矩形：物件且x、y、width、height四個鍵皆為有限數字(數字或其十進位數字字串；NaN、Infinity、十六進位字串不是) |
| toRect | r | 數值矩形轉為四個鍵皆為數字之新物件(須先經isRect判定為true) |
| clipRect | r, imgW, imgH | 矩形與圖片(左上角為原點)之交集：四值先各自四捨五入，再取落在圖內之部分；左緣或上緣在圖外時，被裁掉多少寬高就減多少 |
| hasArea | c | clipRect之結果是否確有交集：寬與高皆大於0才是(NaN與任何數比較皆為false，故以「大於0」判定；以「不大於0即沒有」判定時NaN會被當成有) |
| shotFrame | [shotOpts] | 由page.screenshot之參數取得截圖之座標系：全頁截圖以頁面左上角為原點、視窗截圖以視窗左上角為原點，給clip者再以clip左上角為原點 |
| releaseHandle | h | 釋放Playwright之ElementHandle(或JSHandle)：未釋放者其遠端物件留在頁面內直到導頁，同一頁連續呼叫即累積 |
| snapshotLinkTarget | dir, [opt], [opt.depth], [opt.meta], [opt.debug], [opt.funLog] | 取連結目標之快照(不跟進連結)，供拆除前後比對目標是否完好 |
| diffLinkTarget | before, after | 比對連結目標之兩份快照 |
| createE2ePortClaimer | [opt], [opt.root], [opt.regDir], [opt.env], [opt.token], [opt.ownTokens], [opt.probe], [opt.exec], [opt.exists], [opt.log], [opt.debug], [opt.funLog] | 建立跨行程之埠預約器(reserveE2ePorts與runShardedE2e共用)：tryOffset把一組基準埠於某位移下預約並以實際綁定驗證，全部通過才算取得 |
| getActiveE2ePortReservation |  | 取得本行程寫入環境變數之保留，沒有回傳null(createServiceManager據以判斷是否已導入) |
| maskUrl | url | 網址只留來源與路徑(查詢、片段與帳密段一律移除)；ws、wss 比照 http、https；沒有查詢、片段與帳密段者只經 maskDiagText， |
| maskUrlText | text, [url] | 與某網址有關之訊息(多為底層函數所拋)：其內之網址只留來源與路徑，單獨出現之該網址之查詢值與密碼(只有帳號者為其帳號)遮蔽；主機與路徑仍可辨認 |
| waitInPage | page, fn, arg, opt | 於頁面等待判斷函數成立，timeout為0時只檢查一次 |
| resolveKeepSame | [opt], [opt.keepSame], [opt.keepMaxDiff], [opt.maxDiffPixels], [opt.env], [opt.debug], [opt.funLog] | 解析「有變更才改寫」之設定：keepSame未給時依環境變數E2E_BASELINE_KEEP_SAME==='1'；keepMaxDiff未給時依E2E_BASELINE_KEEP_MAXDIFF(非負整數字串)，皆未給為maxDiffPixels |
| writeBaselineFile | p, buf | 原子寫出標準圖：先寫入同資料夾之暫存檔再改名取代目標檔(寫到一半被中止時目標檔仍為原內容或完整新內容，不留半份圖)，上層資料夾不存在時建立 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias

npm i w-package-tools-e2e

//launchBrowser: e2e測試端、標準圖產製端與探測腳本之唯一啟動出口(經w-playwright啟動無頭Chromium＋確定性渲染旗標組〔六旗標＋--lang=zh-TW＋--disable-smooth-scrolling，共八項〕; 瀏覽器缺檔時先安裝一次)
import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'
let browser = await launchBrowser()

//mocha 之 before 內啟動瀏覽器(可能遇首次瀏覽器安裝): 時限不沿用全域之 180 秒; 兩常數自 w-playwright 轉出(本套件不另定義), 見下〈瀏覽器之取得與啟動〉第 7 點
import { INSTALL_BUDGET_MS, LAUNCH_HOOK_TIMEOUT_MS } from 'w-package-tools-e2e/src/launchBrowser.mjs'
before(async function() {
    this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
    browser = await launchBrowser()
})

//其餘模組同樣以深層引用使用: w-package-tools-e2e/src/<模組名>.mjs, 模組清單見下
import captureStableWithBox from 'w-package-tools-e2e/src/captureStableWithBox.mjs'
import assertBaselineMatch from 'w-package-tools-e2e/src/assertBaselineMatch.mjs'

//或經共用入口 WPackageToolsE2e 取用全部模組(會一併載入全部模組與其依賴)
import wpte from 'w-package-tools-e2e/src/WPackageToolsE2e.mjs'
let browser2 = await wpte.launchBrowser()

```

### 瀏覽器之取得與啟動(經 w-playwright)

本套件一律經自有套件 [w-playwright](https://github.com/yuda-lyu/w-playwright) 啟動瀏覽器(`launchBrowser`),不直接依賴 `playwright`／`playwright-core`。

1. **安裝即帶入**:本套件之 `dependencies` 為 `w-playwright ^1.0.15`(2026-11-26 起為 `^1.0.6`;1.0.6 含啟動後鉤子 `onBrowserCreated`、安裝預算 `INSTALL_BUDGET_MS`／`LAUNCH_HOOK_TIMEOUT_MS` 與 `installTimeout`,見下第 7 點與 §5 之 2026-11-26 條;1.0.3 起含啟動語系之處理——呼叫端 `args` 或 `opt.lang` 自給語系者以其為準,見 §5 之 2026-11-21 條),其精確釘定 `playwright-core 1.65.1`(Chromium headless shell revision 1255)。本套件與使用端皆不需、也不應另裝 `playwright` 或 `playwright-core`;使用端之測試若須自行啟動瀏覽器,一律 `import wpw from 'w-playwright'`。
2. **受管瀏覽器之取得**:`launchBrowser` 預設啟動 Playwright 受管之 headless shell 並帶 `autoInstall: true`——缺檔時由 w-playwright 以其所依之 playwright-core 安裝一次再啟動一次(安裝子行程隱藏視窗)。要預先備妥(如 CI、首次執行前)者:`import wpw from 'w-playwright'; await wpw.ensureChromium()`(有頭或 `channel: 'chromium'` 用之完整 Chromium 另執行 `await wpw.ensureChromium({ kind: 'chromium' })`)。**不要用 `npx playwright install`**(依賴樹中他版 playwright 被提升時會下載到不同版本之瀏覽器)。使用端程式直接 `import wpw from 'w-playwright'` 者,須在自己之 `package.json` 宣告 `w-playwright`(傳遞依賴不保證可由使用端解析)。Linux 缺系統相依時 `launchBrowser` 帶 `installDeps: true`,由 w-playwright 執行 `install-deps chromium`(可能需 sudo);其安裝子行程不接主控台輸入(stdin 忽略、非 Windows 以 detached 起),須互動輸入密碼之 sudo 無法提示而以 `E_INSTALL` 失敗——Linux 宜預先以 root 執行一次 `ensureChromium({ installDeps: true })` 或以系統套件管理員備妥相依(依讀碼推論,Linux 未實測)。**多個行程同時安裝系統相依會互相干擾**(系統套件管理員同時只容一個執行者,兩者皆可能失敗):平行測試、分組多開、CI 之多個工作共用一台機器者,開跑前先由單一行程執行一次 `await wpw.ensureChromium({ installDeps: true })`。安裝逾時者以 `E_INSTALL` 失敗,訊息為 `system dependencies installation timed out`;經 sudo 安裝者其安裝可能仍在背景進行,等它結束再試。
3. **離線**:於可連網之機器以同版 w-playwright 執行 `ensureChromium()`,把 Playwright 之瀏覽器資料夾(Windows 預設 `%LOCALAPPDATA%\ms-playwright` 內之 `chromium_headless_shell-1255` 等)複製至目標機,並以環境變數 `PLAYWRIGHT_BROWSERS_PATH` 指向該資料夾。**此變數須在載入本套件前設定**(Playwright 於模組載入時決定瀏覽器目錄,執行期改動不生效)。
4. **用真 Chrome 或 Edge 者**(呼叫端給 `channel: 'chrome'`／`'msedge'`):須自行安裝 Google Chrome／Microsoft Edge,此時不自動安裝。標準圖之產製與比對一律用預設之 headless shell(真 Chrome 隨自動更新換版,像素不可固定)。
5. **一律加入之守門參數與原因**:Windows 上 Chromium 153 起,每啟動一個新的瀏覽器根行程,即以無效密碼替目前使用者呼叫一次 `LogonUser`(錯誤密碼次數 +1;本機原則 10 分鐘內 10 次即鎖定帳號);停用 Chromium 功能 `AutofillAiWalletPrivatePasses` 即不再發生。Chromium 對兩個 `--disable-features` 只取最後一個,故 w-playwright 於每次啟動之命令列**恰給一個** `--disable-features`(Playwright 預設清單＋`AutofillAiWalletPrivatePasses`＋呼叫端自給者,置於 args 之末),並以 `ignoreDefaultArgs` 去掉 Playwright 預設之那一串;不提供停用之選項。headless shell 本不觸發,守門照加。上述現象與停用之效果以 w-playwright README〈驗證狀態〉所列之組合為已證(Windows 11、無頭之 Chrome 157、Edge 157、Chromium 156 等);有頭、其他通道、持久設定檔之 `chrome://flags`、企業原則與其他作業系統未驗。
6. **不支援之環境變數**:`PWDEBUG` 為 inspector 模式之值(`console`、`0`、`false` 不受限;亦讀 npm 設定之別名,且 Playwright 於載入時快取)、`SELENIUM_REMOTE_URL` 有值時拒絕啟動(`E_ENV`),因其會使守門失效。另環境變數 `W_PLAYWRIGHT_LOGON_GUARD` 開啟時,啟動非 headless shell 之瀏覽器(真 Chrome、Edge、完整 Chromium、自訂執行檔)前先讀錯誤密碼次數,**≥1、帳號已鎖定或讀不到即拒絕**(`E_LOGON_GUARD`;非 Windows 一律讀不到而拒絕,只應在 Windows 開啟;預設之 headless shell 不讀)。細節見 w-playwright 之 README。
7. **安裝預算與 `before` 時限**(2026-11-26 起,`w-playwright ^1.0.6`):
   - **安裝有真實上限**:`launchBrowser` 之 `autoInstall`(預設 `true`)之安裝受 `opt.installTimeout`(毫秒;預設 `INSTALL_BUDGET_MS`,目前 15 分鐘;**`0` 表不限,須明確給**;受管瀏覽器與 Linux 系統相依兩次安裝共用一個預算)限制,逾時即結束安裝子行程樹並以 `E_INSTALL`(`browser installation timed out`)reject。`installTimeout` 與其他鍵同樣**原樣交給 `wpw.launchChromium`**(本函數不解讀、不補預設,無效值由 w-playwright 改用預設;`api-launchBrowserWiring` `[LB13]`)。多行程同時首次安裝時,後到者等 Playwright 安裝目錄鎖之時間亦在此上限內(該鎖之等候上限實測約 7.8 分鐘,有效上限為兩者較小者,見 w-playwright README)。慢線(下載逾 15 分鐘)者給較大之 `installTimeout`,或先 `await wpw.ensureChromium({ timeout })` 備妥。
   - **兩個常數自 w-playwright 轉出**:`launchBrowser.mjs`(及入口 `WPackageToolsE2e`)具名匯出 `INSTALL_BUDGET_MS`、`LAUNCH_HOOK_TIMEOUT_MS`——**取值自 `wpw`,本套件不另定義第二份**(`unit-launchBudget` `[LH01]`～`[LH03]`:同值;並以鏡像證明——把 `launchBrowser.mjs` 複製到暫存夾、其 `node_modules` 放常數為不同值之假 w-playwright,轉出值隨之改變)。
   - **`before` 時限**:使用端 mocha 之 `before`(內含 `launchBrowser`,可能遇首次安裝)請 `this.timeout(LAUNCH_HOOK_TIMEOUT_MS)`,不沿用全域之 180 秒。`LAUNCH_HOOK_TIMEOUT_MS` ＝ `INSTALL_BUDGET_MS` ＋ 結束安裝子行程樹之等待上限 10 秒 ＋ 啟動逾時預設 3 分鐘 ＋ 餘裕 1 分鐘(目前約 19.2 分鐘;推導見 w-playwright README);呼叫端另給 `installTimeout` 者以差額調整:`LAUNCH_HOOK_TIMEOUT_MS − INSTALL_BUDGET_MS ＋ installTimeout`(給 `0` 即不限,此時無有限之建議時限);另給 `timeout`(Playwright 之啟動逾時,預設 3 分鐘)者,同理再加上 `timeout` 與 3 分鐘之差額。
   - **與 `createCdnLocal` 之時限合用(兩常數之關係)**:`cdn.hookTimeoutMs`(未自給 `budgetMs` 等時限者＝ `CDN_HOOK_TIMEOUT_MS`,目前 35.5 分鐘;自給者以實例之 `cdn.hookTimeoutMs` 實際值為準)為「`cdn.ensure()` 最壞時間」之建議時限,`LAUNCH_HOOK_TIMEOUT_MS` 為「啟動(含首次安裝)最壞時間」之建議時限,各涵蓋各自之最壞時間。**同一個 `before` 先 `await cdn.ensure()` 再 `await launchBrowser()`(串行)者,兩段最壞時間相加,掛 `this.timeout(cdn.hookTimeoutMs + LAUNCH_HOOK_TIMEOUT_MS)`**(目前約 54.7 分鐘;只取兩者較大者不足以涵蓋「兩段皆最壞」);以 `Promise.all` 並行者取兩者較大者;分在兩個 `before` 者各掛各自之時限(`useMocha` 之 `before` 已掛 `cdn.hookTimeoutMs`,其內只含 `ensure()`、不啟動瀏覽器)。mocha 之時限上限為 2147483647 毫秒。本套件測試中於 `before` 直接啟動瀏覽器者(7 處)皆掛 `this.timeout(LAUNCH_HOOK_TIMEOUT_MS)`(`unit-launchBudget` `[LH06]` 盤點守門;經輔助函數間接啟動者不在盤點範圍)。

## 用法


啟動無頭瀏覽器、對目標穩定截圖並加紅框(首次使用缺瀏覽器時會自動安裝,見〈瀏覽器之取得與啟動〉):

```js
import fs from 'fs'
import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'
import captureStableWithBox from 'w-package-tools-e2e/src/captureStableWithBox.mjs'

async function test() {

    let browser = await launchBrowser()
    try {
        let page = await browser.newPage()
        await page.setContent('<button id="btn" style="margin:40px">送出</button>')

        //連拍至相鄰兩張相同即取用(重試用盡則取最後一張), 並於目標外圍合成紅框
        let buf = await captureStableWithBox(page, '#btn')
        fs.writeFileSync('./demo-btn.png', buf)
        console.log('png', buf.subarray(1, 4).toString(), buf.length > 0)
    }
    finally {
        await browser.close()
    }

}
test()
    .catch((err) => {
        console.log(err)
    })
```

## 概述

本套件提供 e2e 測試與標準圖（pixel baseline）之共用設施：確定性截圖、截圖後合成之紅框、遮罩與貼圖覆蓋、反鋸齒感知之像素比對、產製端與比對端共用之單一案例管線、截圖前篩選與孤兒檢查、服務生命週期與行程原語、盤點 CLI、外部資源之本地副本（測試不連 CDN，§2.13）。內容自 w-web-sso、w-web-perm、w-web-api、w-web-task 四專案之 e2e 基礎設施抽提（2026-09-27～28 暫存於 w-web-sso 之 `srcPack/`，四專案經各自 `test/tools/e2eLib.mjs` 橋接實跑驗證），2026-09-29 移入本套件。規格基準為全域技能 role-coder-for-test-e2e（SKILL.md §3 契約 C1–C15、§7、§8、§9 與 references/e2e-setup-contract.md）。

- 每檔一個 default export，繁中 JSDoc 附 `@example`；以深層引用使用（`w-package-tools-e2e/src/<名稱>.mjs`；本套件無 `main`／`exports`）。另有具名匯出：`composeBox.mjs` 之 `BOX_PAD`／`BOX_STROKE`、`inkRect.mjs` 之 `INK_PAD`、`launchBrowser.mjs` 之 `INSTALL_BUDGET_MS`／`LAUNCH_HOOK_TIMEOUT_MS`（自 w-playwright 轉出之安裝預算與 `before` 時限常數）、`createCdnLocal.mjs` 之 `CDN_BUDGET_MS`／`CDN_FILE_TOTAL_MS`／`CDN_LOCK_STALE_MS`／`CDN_WAIT_MS`／`CDN_HOOK_TIMEOUT_MS`（時限常數）與 `cdnMimeOf`、`cdnNativeFetch`、`genCdnManifest.mjs` 之 `diffCdnManifest`。
- 共用入口 `src/WPackageToolsE2e.mjs`：匯入 `src/` 內其他全部模組，default export 為含全部模組與常數（框幾何 `BOX_PAD`／`BOX_STROKE`／`INK_PAD`、啟動時限 `INSTALL_BUDGET_MS`／`LAUNCH_HOOK_TIMEOUT_MS`、CDN 時限五個）之物件（依 §1 之分組排列）；引用它會一併載入全部模組與其依賴（w-playwright、sharp 等），只用少數函數者宜深層引用。`tools/` 之 CLI 為可執行腳本，不經入口匯入。
- 依賴只用本套件已列者：w-playwright（經 `launchBrowser`；2026-11-13 起取代直接依賴 playwright，見〈Installation〉之〈瀏覽器之取得與啟動〉）、pixelmatch、pngjs、sharp、json5，以及 wsemi（2026-10-30 起，`listenerPids`／`killPortListeners` 深層引用其 `wsemi/src/execProcessPortPids.mjs` 查埠之監聽者〔2026-12-21 第三輪起以 `useSync: true` 同步模式呼叫；同步之下殺、行程表查詢、檔案雜湊與睡眠亦同，改用 `execProcessKillPid`、`execProcessList`、`fsGetFileHash`、`delay` 之 `useSync` 模式，不再引用舊 `*Sync` 同名函數〕；2026-11-24 起 `captureStable` 深層引用 `wsemi/src/maskDiagText.mjs` 遮罩訊息中之網址；2026-11-25 起 `createCdnLocal` 深層引用 `wsemi/src/fsDownloadFileVerify.mjs`、`getTrace.mjs`、`maskDiagText.mjs`、`maskDiagHttpUrl.mjs`、`getDiagSecrets.mjs`；2026-12-04 起 `runShardedE2e` 深層引用 `wsemi/src/nowms2strp.mjs` 產生預設輸出夾名之本機時間字串；皆不經 wsemi 主入口）；不引入 lodash。
- 外部副作用（exec、spawn、fetch、process、globalThis、寫檔函數或落點）皆可由 opt 注入，供單元測試。
- 各函數之預設值即 w-web-sso 現行組態所用者；其他專案之差異以選項重現。

## 1. 模組清單

狀態欄照錄抽提期（2026-09-27～28）之驗證紀錄：**sso 實跑**＝已由 w-web-sso 之 e2e／api 全套經此函數實跑；**瀏覽器**＝以 `page.setContent` 之無伺服器測試驗證（含與當時實作凍結複本逐位元比對）；**單元**＝單元測試（注入假物件）。

### 1.1 截圖與影像

| 檔 | 用途 | 狀態 |
|---|---|---|
| `chromiumLaunchArgs` | 確定性渲染旗標組：六旗標＋語系旗標 `--lang=zh-TW`＋`--disable-smooth-scrolling`（共八項，凍結陣列，C1；語系旗標 2026-11-21 起、關閉平滑捲動 2026-11-25 起，見 §5） | sso 實跑；`api-launchBrowserWiring`（`[LB00]`）、`e2e-launchBrowserLang`、`e2e-launchBrowserScroll` |
| `launchBrowser(opt)` | 唯一 launch 出口（2026-11-13 起經 w-playwright）：`wpw.launchChromium({ headless:true, autoInstall:true, installDeps:true, ...opt, args:[...旗標組, ...opt.args] })`（`opt.autoInstall`／`installDeps` 非布林值時用預設 true）；**語系（2026-11-21 起）**：預設命令列恰一個 `--lang=zh-TW`；呼叫端自給語系者（`opt.args` 含語系開關，如 `--lang=en-US`、`-lang=en-US`、`--LANG=en-US`、`--lang`；或 `opt.lang` 為語系字串或 `false`）以呼叫端為準，不帶旗標組之 `--lang`，最終命令列之語系開關恰為呼叫端所給者（`opt.args` 與 `opt.lang` 並存時以 `opt.args` 為準；`opt.lang:false` 則不帶任何 `--lang`；`opt.lang` 無效值視為未給）；w-playwright 於 args 之末合併唯一之 `--disable-features`（Playwright 預設＋守門功能 `AutofillAiWalletPrivatePasses`＋呼叫端自給者），受管瀏覽器缺檔時安裝一次再啟動（**安裝有整體上限 `opt.installTimeout`，預設 `INSTALL_BUDGET_MS`〔2026-11-26 起〕，原樣交 w-playwright；具名轉出 `INSTALL_BUDGET_MS`、`LAUNCH_HOOK_TIMEOUT_MS`〔自 w-playwright 取值〕，使用端 `before` 掛 `this.timeout(LAUNCH_HOOK_TIMEOUT_MS)`**，見〈Installation〉第 7 點）；錯誤為帶 `code` 之固定詞彙錯誤（見〈Installation〉與 §5 之 2026-11-13 條） | sso 實跑、接線（`api-launchBrowserWiring`：替身與 `next()` 真啟動；`[LB13]` `installTimeout`）、`unit-launchBudget` |
| `captureStable(page, opt)` | 標準圖截圖唯一入口（C6），序列見 §2.3；**2026-11-24 起**截圖前等 `<link rel=stylesheet>` 載入（`waitStyles`，預設開；逾時仍載入中或同源載入失敗時 strict 拋錯、否則印 `[style-not-ready]`；見 §5 之 2026-11-24 條） | sso 實跑、瀏覽器、`e2e-readyWaits` |
| `waitStyleSheets(page, { timeout })` | 截圖就緒條件之一（使用端之回饋）：等 `<link rel=stylesheet>` 載入完成（`sheet` 為 null 即載入中；不含 disabled、`alternate`、無 href 者），回傳 `{ pending, failed, waitedMs }`、不拋錯；`failed`：`sheet` 留為 null 之失敗（SRI 不符等：等待中收到 error，或取回已結束而 1 秒寬限後仍 null）不論來源，`sheet` 非 null 者只判 http(s) 同源（Resource Timing 之 `responseStatus` 為 0 或 ≥ 400），跨來源與 `file:` 無從判定；已載入之頁面只多一次 `page.evaluate` | 瀏覽器（2026-11-24 新增，`e2e-readyWaits` `[RS-*]`） |
| `waitScrollIdle(page, { timeout, quietFrames })` | 等進行中之捲動結束（使用端之回饋）：連續 `quietFrames`（3）個影格內任何元素（含文件）皆無 scroll 事件即靜止；逾時（預設 3000ms）回 `idle:false`、不拋錯；頁面不產生影格時 250ms 內判靜止（不懸置）；回傳 `{ idle, scrolls, frames, waitedMs }` | 瀏覽器（2026-11-24 新增，`e2e-readyWaits` `[SI-*]`） |
| `captureStableWithBox(page, target, opt)` | 全頁穩定截圖＋紅框（C7）＋遮罩（C8）；**目標找不到／尺寸為 0／夾邊後過小即拋錯**（2026-09-28；原為靜默回無框圖），`allowNoBox:true` 才容許無框；target 另接受**量測型目標** `{scroll, measure(page), label, probe}`（捲入與等待之後才量）；**被蓋住檢查**：選擇器／Locator 目標（與量測型目標之 `probe`）中心點、**及（2026-12-12 起）上緣往下 6px 之水平中點**之最上層元素若為無關元素（彈窗遮罩、固定標題帶、浮出面板等）即拋錯（SKILL §7.3-4、§7.3-5；上緣之判準、不判之情形與變嚴之影響見 §5〈2026-12-12〉），`coverCheck:'warn'\|'off'` 或環境變數 `E2E_COVER_CHECK` 調整；**捲入**：目標比其可視區（視窗與各層捲動容器之交集）大且已部分入鏡時，捲入只會改變版面（使用者不會捲動＝假畫面），`scrollTall:false` 不捲、框可見部分，預設沿用捲入並印 `[box-scroll]` 告警；逐案判斷使用者此刻會不會捲動：切分頁後之整個檢視面板不會 → `itemsUnionBox(loc, { scroll: null })` 或 `scrollTall:false`（w-web-api display E2E-007 殷鑑），送出請求後出現在下方之回應卡會 → 照常捲入（w-web-api apitest E2E-001-3）；**量框前之就緒（2026-11-24 起）**：①先等樣式表載入（與 `captureStable` 同一組選項 `waitStyles`／`styleTimeoutMs`／`waitStylesFn`，照常透傳；本處不拋錯）；②有捲入對象時，捲入前先等進行中之捲動結束（`waitScrollIdle`，預設開；`scrollIdleTimeoutMs` 預設 3000，逾時印 `[box-scroll-busy]` 後照常；Playwright 之 `scrollIntoViewIfNeeded` 底層為瞬間捲動，平滑捲動進行中呼叫會把動畫截斷於中途，使用端實測 scrollTop 停 254 而非 267），`waitScrollIdle:false` 為改版前之行為 | sso 實跑、瀏覽器、`e2e-readyWaits` |
| `itemsUnionBox(itemSel, {within, scroll, fit, inkPad, graphics, graphicAreas})` | 量測型目標：可見項目之聯集夾在範圍容器內（清單／樹／選單／時間軸／工具列項目；SKILL §7.2 清單列、§7.3-2 不框整區空白）；`itemSel` 可為選擇器、其陣列或 **Locator**（同一頁內量測函式；Locator 者輸出 `probe` 供被蓋住檢查）；`fit:true` 依**元素自身有無可見邊界**決定量法：有（底色異於背後、邊框、陰影、背景圖、圖片類替換元素與瀏覽器原生繪製之勾選框/單選鈕/滑桿/色盤）量元素本身，無（透明容器、整行文字、開關與其標籤、勾選列、無內距之欄位列、連結樣式之按鈕、無框之輸入欄）改量**可見內容**（按鈕、輸入欄、下拉、多行欄與一般元素同以樣式判定，Gitea issue #368，見 §5）（有邊界之子元素框與文字行框之聯集，透明內距不計）並**一律外擴 `inkPad`（預設 `INK_PAD`=4）**——勾選框、開關軌道、圖示與文字同留白，免紅框壓字；可見內容恰為單一有邊界元素（透明外層包著之面板、按鈕）時視同框該元素、不外擴；`fit` 另使**框線不蓋框外內容**：框線中心置於與相鄰項目（自元素往上至多 4 層之緊鄰兄弟，四向各取最近一層）**可見範圍**之間隙正中——可見範圍為有邊界者之元素框、無邊界者之子元素與文字聯集（不取含透明內距之元素框，免把框線拉回目標自身文字）；空白間隔不算鄰項；`position:fixed` 浮層（下拉清單、浮出面板；全畫面者除外）之外的頁面內容以命中測試找（文字、晶片／按鈕／觸發區級之有邊界元件、圖示與表單元件；大容器底色、整張圖表、遮罩後之背景不算），框線置於「目標內容」與「浮層外最近內容」之間隙正中——目標涵蓋整個浮層時（浮層本身、其透明外層包裝或撐滿之面板）以面板內容計（撐滿面板寬或高之標頭列、清單底色屬結構，改看其內文字與元件）、框線可退入面板內距，四周無內容照常外擴；**圖形內容**（Gitea issue #6）：浮層疊在大型 svg/canvas 圖表上時，框線不蓋其下之資料線——`graphics`（預設 `true`）自動判定 svg 圖形（幾何判定，不靠命中測試）與可讀 2d canvas 之像素為框外內容，`graphicAreas`（選擇器字串或陣列）宣告 img/video/WebGL/跨域污染 canvas/地圖等無從自動判定者整區視為內容；規則、受影響者、逃生口與已知限制見 §2.7；環境變數 `E2E_BOX_DEBUG` 有值時印出量測細節（含各邊命中之圖形） | 瀏覽器（2026-10-20 加 graphics、graphicAreas；2026-09-28 新增；同日加 Locator、可見邊界判準（邊框須 ≥ 3 邊）、inkPad、相鄰與浮層夾邊、鄰項改以可見範圍計、浮層改以命中測試取間隙正中、可見內容一律外擴、透明外層之面板） |
| `inkRect(rect, { pad, neighbors })`、`INK_PAD` | 無 DOM 之緊貼墨跡矩形（canvas 圖例列、翻頁箭頭、圖例項等圖表程式庫回報之視窗矩形）外擴 `INK_PAD`（4），交 `captureStableWithBox` 作矩形目標；`neighbors` 為鄰項之可見矩形，框線不越過與鄰項間隙之正中；與 `itemsUnionBox` 之 `fit` 共用同一常數。**目標與鄰項皆須為實際墨跡**（先經 `canvasInkRects`），鄰項須含畫面上有墨跡之全部項目（含被捲動窗裁掉一部分者） | 單元（2026-09-28 新增） |
| `waitAlertGone(page, { sel, timeout })` | 等提示浮窗（wsemi `domAlert`＝w-component-vue `WAlert`／`vo.$alert`，id 以 `alt-` 開頭）全部消失；反應目標不是浮窗本身（例：同一訊息之行內紅字）時，浮窗在不在畫面上取決於時序，先等反應目標就緒再等浮窗消失才截圖，取代「固定等 N 秒」順帶等過浮窗之寫法；逾時拋錯含仍在之浮窗數；`timeout: 0` 為只檢查一次（見 §2.3〈`timeout` 為 0〉） | 瀏覽器（2026-09-28 自 w-web-sso login E2E-016 抽出） |
| `withAlertHeld(page, { text, count, selector, timeout }, run)` | 截到會自行關閉之提示（wsemi `domAlert`，約 4 秒後關閉）：於「提示已出現」之同一次頁面檢查內停住頁面之 `Date.now`，執行 `run`（截圖），之後核對提示仍在（不足即拋錯，不讓已關閉之畫面進入比對或成為標準圖），最後一律還原時鐘。`text` 必給（同時顯示之提示中須有一個含此文字），`count` 預設 1、只計最外層符合 `selector` 者，`selector` 預設 `div[id^="alt-"]`，`timeout` 預設 10000。**只停 `Date.now`**：以 `setTimeout` 計時關閉之元件不適用；本套件之等待類函數不以 `Date.now` 計時，於 `run` 內照常成立與逾時；專案自寫而以頁面 `Date.now` 計時之等待須於呼叫前先做完。同一頁可巢狀或並行呼叫：第一個停住者使時刻停住，最後一個結束者才還原。與 `waitAlertGone` 相反：反應目標就是提示本身時用本函數，不是提示時用 `waitAlertGone` | 單元（2026-12-24 新增，`unit-withAlertHeld`）、瀏覽器（`e2e-withAlertHeld`） |
| `canvasInkRects(page, rects, { canvas, alpha, bg, trimY })` | 讀 canvas 像素，把圖表程式庫回報之寬鬆矩形收斂到實際墨跡（左右；`trimY` 亦收上下），無墨跡回 `null`；canvas 預設以矩形中心點命中測試取得，亦可指定；未繪製處須透明（背景不透明者給 `bg` 改以色差判定）；支援高 DPI。用途：echarts／zrender 回報之文字與圖例項矩形比字形寬約 3px，直接交 `inkRect` 取鄰項中點會偏、框線貼到鄰項；被捲動窗裁掉一部分之項目只回可見部分，可作鄰項 | 瀏覽器（2026-09-28 自 w-web-perm 統計圖例抽出） |
| `composeBox` 之 `BOX_PAD`／`BOX_STROKE` | 框幾何預設值（外擴 6、線寬 5）集中匯出，量測端（`itemsUnionBox`、`inkRect`）據以把框線中心置於間隙正中（目標邊 ± 3.5） | 2026-09-28 |
| `composeBox(buf, box, opt)` | 截圖後以 sharp 合成紅框 #f26 / 5px / 圓角 4、外擴 6、夾邊留 3；過小不畫時呼叫 `opt.onSkip(reason)` | sso 實跑、單元 |
| `stepShots(page, opt)` | 「每步兩張」單步：框操作目標 → 操作 → 等反應 → 框反應；`before:null` 表示由前一步之後圖兼任（SKILL §7.3-1），`before` 省略即拋錯 | 單元（2026-09-28 新增，泛化自 perm `*WithShots` 與 sso `capturePermsChangeSave`） |
| `maskRegions` / `overlayRegions` | 截圖後填黑 / 以參考圖同座標貼回；矩形只取落在圖內之部分（左緣或上緣為負者亦同），完全在圖外者略過 | sso 實跑、單元 |
| `overlayImageAt` / `cropRegion` | 以裁切參考圖貼回；`overlayImageAt` 之 `left`、`top` 為負時裁掉小圖之左緣、上緣，其餘部分位置不變；`cropRegion` 只回落在圖內之部分，沒有交集時 reject（矩形部分在圖外者，貼回時給 `Math.max(0, x)`、`Math.max(0, y)`） | 單元（sso 無呼叫端） |
| `pixelmatchOpt` | 比對端 pixelmatch 之判定選項（凍結物件 `{ threshold: 0.1, includeAA: false, checkerboard: true }`），本套件所有以 pixelmatch 計差異像素之處（`assertBaselineMatch`、`runBaselineCase`、`createBaselineGate` changed 模式、`writeBaselineIfChanged`、`compareImageDirs`、`reviewPendingShots`）之唯一預設來源，一律展開之；2026-11-09 起色差度量為 pixelmatch 8（OKLab HyAB），參數與理由見 §5〈pixelmatch 8 之比對度量〉 | 單元（`unit-compareMetric`） |
| `assertBaselineMatch(buf, path, label, opt)` | pixelmatch 8（OKLab HyAB；選項取自 `pixelmatchOpt`：`includeAA:false`、`checkerboard:true`、threshold 0.1）、maxDiffPixels 100；尺寸不同即敗；testPending 三聯組永不覆蓋（C9）；**只比對不寫檔**（原 `regen` 寫檔旁路 2026-09-28 移除，傳入即拋錯）；通過但計數超過上限 `headroomRatio`（預設 0.5）時印 `[baseline-headroom]` 告警；**收集模式**（`opt.collect`，預設關閉，§2.8）：案例範圍內之收集器啟用時不符照存證據但不拋錯、記錄並回傳該筆，缺標準圖亦收集（capture 為候選標準圖） | sso 實跑、單元 |
| `typeIntoInput` / `typeIntoNthInput` | Pattern D 真人輸入（C10） | sso 實跑、瀏覽器 |
| `waitUntilExist(page, label, fn, opt)` | 偵測驅動等待（C11），預設 10000ms；`fn` 為 async 函數時改逐次 `page.evaluate` 輪詢（`waitForFunction` 會把 Promise 當 truthy 立即放行）；`timeout: 0` 為只檢查一次（§2.3） | sso 實跑、瀏覽器 |
| `pollUntil(label, fn, { timeout, interval })` | 測試行程端之偵測驅動等待：反覆執行 `fn`（可 async、可用閉包；拋錯視為未成立）直到回 truthy，回傳該值；逾時拋錯含判斷次數與最後一次錯誤。用於瀏覽器外之非同步結果——後端週期計時器寫入資料庫（封鎖、補登記）、背景程序產檔——取代「固定等 N 秒再讀」（計時器於負載高時延遲）；頁面內條件仍用 `waitUntilExist`。預設 30000／200ms；**每次判斷之期限（2026-11-24 起，使用端之回饋）**：每次判斷與「距整體逾時之剩餘時間」競賽（另給 `attemptTimeout` 時取兩者之小），判斷卡住時不再等它——整體逾時一到即拋錯（訊息註明「最後一次判斷未於期限內完成」）、單次期限先到則該次視為未成立並續輪詢；`fn` 收到 `ctx = { signal, attempt }`，被放棄之判斷其 `signal` 即 abort（`fetch(url, { signal: ctx.signal })` 可據以中止），其後才完成之結果忽略、其後才拋之錯誤已攔下；期限內完成者 `signal` 不 abort；被放棄不清除此前之錯誤（逾時訊息並列）；`timeout` 為 0（只判斷一次，該次之期限為 `attemptTimeout`，未給時 30000）至 2147483647，`interval`、`attemptTimeout` 為大於 0 且不超過 2147483647 之數字或十進位數字字串（2026-12-21 起；`Infinity`、`NaN`、負數、`interval` 與 `attemptTimeout` 之 0、超界、`'0x10'` 等給了而無效者一律視為未給、不拋錯：`timeout` 取 30000、`interval` 取 200、`attemptTimeout` 取未給；`label`、`fn` 為必須參數，無效仍拋錯）；`fn` 多收一參數，把「第一參數有他用」之既有函數直接傳入者須包一層 | 單元（2026-09-28 自 w-web-sso autoblock 抽出；2026-11-24 加期限，`unit-harnessHelpers` `[PU-A*]`） |
| `collectDomText` / `pageHasText` / `assertTextSpec` | 以 spec 衍生之期望文字做語意斷言（走訪 DOM 文字節點，不判可見性）；`spec.value`、`text` 須為非空字串，否則於讀取頁面前拋錯 | sso 實跑（tokens）、瀏覽器 |
| 【w-component-vue】`waitColResizeOverlay` / `waitDrawerReady(page, {timeout, selector})` | WDrawer 拖曳分隔條 opacity=1 / **只認 WDrawer 根節點**之 `state` 終態，且各抽屜根節點（含其內元素）沒有執行中之 CSS 過場（佔版切換之寬度過場於 `state` 已為終態時仍在進行；沒有過場者不多等，兩者合計受 `timeout` 限制）（C12；預設選擇器 `[state][changedrawerwidth]`，w-component-vue 2.5.35 起 WDialog、浮層 `.WPopperFix`、WListExpandItem、WGroupTags、WGroupDragdrop 之根節點亦帶 `state`，不再影響判定；`opt.selector` 可取代預設，傳 `'[state]'` 即還原 2.5.35 前之行為；`opt` 之非預期輸入〔`selector` 非字串／空白字串／無法解析、`timeout` 非 0 至 2147483647 之有效數字〔0 為只檢查一次即放行〕、`opt` 非一般物件〕一律視為未給、改用預設而不拋錯，`opt.debug:true` 才警告（出口 `opt.funLog` 或 `console.warn`，固定詞彙、不含傳入之值、同鍵同因每行程一次）；元件改版後以 `node test/tools/probeWDrawerDom.mjs <w-component-vue 根目錄>` 複驗，Gitea #35） | sso 實跑、瀏覽器 |
| 【w-component-vue】`probeStuckTooltip(page, {rootSel, createError})` | 截圖前掛鉤（`captureStable` 之 `beforeShots`）：游標已移開後仍顯示之 hover 型提示框（WTooltip `mode='tooltip'`，文字不限）即拋錯，殘留畫面不凍結為標準圖；點開型浮層（`mode='popup'`：WPopup、下拉清單）不在此列。成因為點擊時游標下之節點被移除替換，而 Playwright ≤1.62 預設停用 `BoundaryEventDispatchTracksNodeRemoval`，mouseleave 未送達觸發區（w-component-vue 2.5.24 已修正 WButtonCircle 之成因，本函數為回歸守門）。以 WTooltip 內部結構辨識（`$refs.divTrigger`／`divContent`、`props.mode`、`data.valueTrans`），元件改寫時會靜默失效，升級 w-component-vue 須以真元件頁複驗 | 瀏覽器（2026-09-30 新增，收斂四專案各自手寫之同一實作） |
| 【ag-grid】`resetAgGridScroll` / `rowBoxSel` | 截圖前水平捲動歸零 / 整列框選兩選擇器（`order` 決定捲動對象） | perm / task 實跑、瀏覽器、單元（sso 未用） |
| 【ag-grid】`gridContentBox(gridSel, {noRowsSel, noRowsPad})` | 量測型目標：標頭 ∪ 可見資料列（空表為標頭 ∪「無資料」訊息），夾在表格框內；取代直接框 `.ag-root-wrapper`（列少時框進大片空白，SKILL §7.2 表格列）；欄位未撐滿表格寬、右側空白 ≥ 200px 且 ≥ 框寬 30% 時右緣收在最後一欄（撐滿者右側僅捲軸槽，不收）；空表之「無資料」訊息為無可見邊界之文字，外擴 `noRowsPad`（預設 `INK_PAD`=4）後再取聯集，與 `itemsUnionBox` 之 `fit`、`inkRect` 同一條文字留白規則（`noRowsPad:0` 為舊行為） | 瀏覽器（2026-09-28 新增；同日加欄寬收邊；2026-09-30 加空表訊息外擴） |
| 【ag-grid】`waitGridIdle(page, opt)` | 表格靜止：列內容＋容器 / 標頭 / 列幾何＋捲動量簽章連續 `stableMs` 相同；`minCells>0` 時表格未出現亦視為未就緒；`timeout: 0` 為只取樣一次：沒有表格者放行，有表格者無從判定靜止而拋錯；取代雙重 rAF（SKILL §8.1 列為無效手法） | 瀏覽器（sso 5 檔 26 處替換中） |

### 1.2 產製與比對管線

| 檔 | 用途 | 狀態 |
|---|---|---|
| `getE2eMode(opt)` | `{ regen, diag, strictCapture }`；regen 且診斷 env 時拋錯（C13 閘門） | sso 實跑、單元 |
| `createBaselineGate(opt)` | `--names` / `--langs` / `--write-mode` / `E2E_BASELINE_OUT_DIR` 之解析與截圖前篩選（§2.2）；`finalize()` 另做孤兒檢查，並依 `noteKnownDefect` 之紀錄不把「因已知缺陷未產」當未命中、回傳 `{ knownDefects }` | sso 實跑（tokens）、單元 |
| `findOrphanBaselines(opt)` | 依案例宣告靜態比對標準圖目錄，列出不是任何案例宣告圖鍵之孤兒圖（與執行了哪些案例無關） | 單元（2026-09-28 新增；PERM 12 張孤兒殷鑑） |
| `runBaselineCase(opt)` | 單一案例管線，產製端與比對端呼叫同一函數（§2.1）；`collect`（比對端收集模式，§2.8）、`keepSame`／`keepMaxDiff`／`transient`（產製端有變更才改寫，§2.9）、`compareBuf`（比對端覆蓋兩端共用）皆預設關閉 | sso 實跑（tokens）、單元 |
| `createBaselineCollector(opt)` | 以案例為單位之比對收集器（§2.8）：`run(fn)` 以 AsyncLocalStorage 界定範圍，範圍內 `assertBaselineMatch` 之不符記錄並續行，正常結束時有不符即拋固定格式之彙整錯誤；預設依 `E2E_COLLECT==='1'` 啟用 | 單元（2026-10-28 新增，Gitea issue #19） |
| `writeBaselineIfChanged(buf, path, opt)` | 標準圖寫檔入口（§2.9）：`E2E_BASELINE_KEEP_SAME=1` 時以比對端同一覆蓋與容差判定，相同者不改寫（mtime 不變）；未啟用時直接寫出、不讀標準圖 | 單元（2026-10-28 新增，Gitea issue #19） |
| `normalizeShots(result, name)` | Buffer / 物件 / 陣列 / `{buf\|shots,page}` / null → `[{key,buf}]` | 單元 |
| `openCasePage(browser, opt)` | 每案新 context＋頁面＋對話框處理器 | sso 實跑（tokens）、瀏覽器 |
| `createKnownDefect(message, opt)` | 已知缺陷錯誤（SKILL §7.5）：整案缺陷產製端不寫圖、比對端 pending；帶 `shots` 者為部分缺陷，缺陷之前的圖照常產製與比對（§2.1） | 單元 |

### 1.3 生命週期與行程

| 檔 | 用途 | 狀態 |
|---|---|---|
| `createServiceManager(opt)` | 沿用政策（reuse）之啟動 / 重啟 / 收尾（C2 / C3，§2.4）；`services[].port` 為基準埠，探測、url、spawn 收到之 `port`、殺監聽者皆用 `E2E_PORT_OFFSET` 位移後之實際埠（§2.10），`portOf(name)` 回實際埠；自建之服務就緒後核對監聽者身分（`E2E_PORT_NOT_OWN`、`E2E_PORT_OWNER_UNKNOWN`），`restart` 查不到監聽者即拋錯；自訂 `probe` 須回傳布林值，恰為 `true` 才算就緒，回傳布林以外者即拋錯（2026-12-24 起，§5）；`cleanup()` 之後不再起任何行程、同一服務依序執行、就緒失敗即收掉自建行程（2026-12-28 起，§2.4） | sso 實跑、單元、`api-serviceCleanup`、`api-serviceOwner`（真實行程，2026-11-05） |
| `resolveE2ePort(basePort, opt)` | 基準埠＋`E2E_PORT_OFFSET`（未設、空或 0 原樣回傳）；專案組 baseUrl、設定檔之埠、`killPortListeners` 之對象皆經此（§2.10） | 單元、子行程實跑（2026-10-28 新增，Gitea issue #19） |
| `reserveE2ePorts(basePorts, opt)` | 自動換埠：沒有占用時即基準埠；被占用時整組移位並寫入 `E2E_PORT_OFFSET`；跨行程預約，同時開跑不會選到同一組（§2.12）；具名匯出 `assertE2eBasePort`（畫面含埠之流程確認跑在基準埠）、`createE2ePortClaimer`、`getActiveE2ePortReservation` | 單元、真實監聽行程（2026-11-05 新增） |
| `checkPortFree(port)` | 以實際綁定檢查埠（五種試綁定：`127.0.0.1`、`0.0.0.0`、`::`〔雙棧〕、`::1`、`::`〔`ipv6Only`；失敗時 `host` 記為 `'::(ipv6Only)'`〕）；具名匯出 `waitPortsFree(ports, timeoutMs)`；埠須為 1 至 65535 之整數或其十進位數字字串（0 不收）、`timeoutMs` 必給且為不小於 0 之有限數字（0 為只檢查一次），不合者於任何綁定之前拋錯；空陣列回空陣列 | `runShardedE2e`、`reserveE2ePorts` 共用（2026-11-05 自 `runShardedE2e` 抽出） |
| `reapShardProcesses(opt)` | 只殺身分已正面確認之行程並留紀錄（§2.11〈行程身分〉）；具名匯出 `listProcessTable`（由 wsemi `execProcessList`（`useSync: true`）查詢：Windows 優先作業系統 API，退回 `Get-CimInstance`，其他平台 `ps`；2026-12-21 第二輪起不再自備查詢腳本，§5）、`sampleShardKnown`、`findProcessDescendants`、`describePortOwners`、`judgePortOwner`（埠之監聽者是否全屬某行程或其存活子孫，只查詢不下殺；`runShardedE2e` 亦轉出 `reapShardProcesses`、`listProcessTable`、`sampleShardKnown`、`findProcessDescendants`） | `api-shardKillIdentity`、`unit-shardProcIdentity`、`api-procTable`、`unit-serviceOwner`（2026-11-05 自 `runShardedE2e` 抽出） |
| `registerCleanupHooks(cleanup, opt)` | root after＋exit / SIGINT / SIGTERM；**須於模組頂層呼叫** | sso 實跑、單元 |
| `probeHttp(url, opt)` | 任何 HTTP 回應即 true；`accept` / `identify` 可收緊，可為 async 函數，**須回傳布林值**：其他值（漏寫 `return`、物件、字串等）即拋錯；兩者自身拋錯、或連同其執行時間逾 `timeoutMs` 者為 false（2026-12-24 起，§5） | sso 實跑、單元 |
| `createTempSettings(opt)` | 臨時設定檔（JSON5 基底淺合併、`tmpDir` 必填、`forbiddenKeys`〔於建立時複製〕）；`prefix` 須為單一檔名片段，`genTempSettings` 之 `overrides` 與基底設定檔之內容須為一般物件，不合者於寫入之前拋錯；基底設定檔讀不到或內容不合者之訊息為固定詞彙，不含路徑與內容（讀不到者帶系統錯誤之 `code`，不是 JSON5 者帶 `lineNumber`、`columnNumber`）；檔名之序號由同一行程內之全部產生器共用，並以獨占方式建立（同名檔已存在者不覆寫，取下一號），故多個產生器可共用同一個 `tmpDir`，`cleanupTempSettings` 只刪自己所建者 | sso 實跑、單元 |
| `warnDistStale(opt)` | e2e 啟動輔助（使用端之回饋）：`dist/`（`distDir`）內最新之一般檔案早於 `srcDirs`（預設 `['src']`）內最新者時印 `[dist-stale]` 告警（含兩者之最新檔與時間，**不擋、不拋錯**），回傳 `{ stale, reason, srcNewest, distNewest }`（`reason`：`stale`／`ok`／`no-dist`／`no-src`／`error`）；只依修改時間（git checkout 同時改到兩者時可能誤報或漏報），**執行時產生或改寫於 `dist/` 之檔須以 `ignore` 排除**（例：後端啟動時改寫 `dist/index.html` 者給 `ignore: [/^dist\/index\.html$/]`；未排除者該檔恆為最新而不告警。預設不排除任何檔：只重寫 `index.html` 之建置會因此誤報）；不跟進目錄連結；`ignore` 為 RegExp 陣列（`g`、`y` 旗標不影響比對，不改動傳入之物件；2026-12-24 起）。用於以後端 serve 已建置之 `dist/` 開頁之 e2e（`src/` 改動未建置進 `dist/` 時 e2e 不會紅）；於起後端前呼叫一次 | 單元（2026-11-24 新增，`unit-distTools` `[DS-*]`） |
| `createDistGuard(opt)` | `dist/` 之暫時覆蓋與原位元組還原（使用端之回饋）：`start()` 備份（逐檔原位元組＋sha256＋修改時間，manifest 最後才寫）→ 建置或 `useBuild(buildDir, { mode:'replace'\|'overlay' })` 覆蓋 → `restore()` 清空並寫回、逐檔 sha256 回驗、確認無多餘檔與目錄、還原修改時間，回驗通過才刪備份；**崩潰自癒**：前次未還原（被強制結束）者下次 `start()` 先還原再重新備份（印 `[dist-guard]`）；`status()` 列多餘／缺少／內容不同；一律同步 fs（`restore` 可於 exit／signal 備援內呼叫）；`dist/` 內有目錄連結即拋錯不處理；`dist/`、`snapDir`、`buildDir` 本身為連結（含掛載點型目錄連結）者同樣拒絕；路徑守門（`distDir`、`snapDir` 皆須在 `projRoot` 之內且不得為 `projRoot`，`distDir` 亦不得為磁碟根或其祖先；三者〔含 `buildDir`〕不得相同或互為祖孫；刪 `snapDir` 前確認其內只有本工具所建之項目，誤指到既有目錄者拋錯不刪）；預設 `distDir:'dist'`、`snapDir:'test/_tmp/dist-guard'`；**同一 `snapDir` 同時只能一個行程用**：`start` 一開始即取互斥鎖（資料夾 `<snapDir>.lock`，與 `snapDir` 同層；兩行程同時 `start` 者只有一個成功，2026-12-24 起），`restore` 完成後釋放；持有者行程已結束者由下次 `start` 接手並自癒，只以行程是否存在判定、不看心跳（同步建置期間心跳停住）；他行程持有而仍存活者 `start` 拋錯，同一物件其後之 `restore` 不動作（`restored:false`）、`useBuild` 拋錯（確定持有者非本工具而要強制還原者，另建物件直接呼叫 `restore`，其鎖一併清除）；自訂 `snapDir` 者 `.gitignore` 須一併涵蓋 `<snapDir>.lock`；manifest 損毀即拋錯（不當成無備份）；修改時間亦回驗 | 單元（2026-11-24 新增，`unit-distTools` `[DG-*]`，含備份途中、建置後、還原途中、原無 dist 四種中途結束之自癒；互斥見 `unit-distGuardLock` `[DGL*]`） |
| `runIsolatedE2e(opt)` | 逐檔獨立 mocha 行程（殺 port 以回呼注入）；**執行清單為 0 檔即拋錯**、不回報通過（確實允許者明給 `allowEmpty: true`；2026-12-24 起，§5）；**每檔一律附 `--fail-zero`**：一個案例都沒有登記之檔記為失敗（整檔依條件略過者改用 `describe.skip` 或 `this.skip()`；2026-12-24 起。**限制**：由 mocha 於跑到結束時判定，故行程先以 0 離開〔載入測試檔時或 `before` 內呼叫 `process.exit(0)`、頂層 `await` 永不完成〕、`describe.only` 指向空的 `describe`、專案另有 `.mocharc` 而其 `spec` 或 `file` 列有其他測試檔者不在此列，沒有案例執行仍可能記為通過）；依 `pattern` 只列舉檔案（名稱相符之資料夾不列入）；**每檔時限** `fileTimeoutMs`（預設 4 小時）：逾時即終止該檔之 mocha 行程及其子孫、記為失敗（`timedOut: true`）並續跑下一檔，`afterAll` 照常；`beforeEachFile` 或 `spawnFn` 拋錯而提早結束者亦先執行一次 `afterAll` 再拋出原錯誤（`afterAll` 自己之錯誤只印出；2026-12-28 起）；`targets`（給了而非陣列、元素非 `檔名`／`{ file, grep }`、或所指不是檔案〔不存在、資料夾〕即拋錯，不改跑全部）逐檔指定檔案與 `--grep`（依差異範圍只重跑受影響案例，每檔仍換新後端；grep 對不到任何案例即失敗）；有 mocha 執行檔（`mochaBin`，預設 `node_modules/mocha/bin/mocha.js`，以 `projRoot` 解析）時以 node 直接執行、不經 shell，否則沿用 `npx`（Windows 下經 cmd.exe 重新解析參數：`\|` `&` 切出另一指令、`<` `>` 轉向、`^` `"` 被吃掉、空白拆開、`%名稱%` 展開；故此時參數含空白或 `"` `&` `\|` `<` `>` `^` `%` 即於執行前拋錯；括號與 `[ ]` 不受影響）；明確給定之 `mochaBin` 不存在即拋錯；**起子行程一律帶 `windowsHide: true`**（2026-11-24 起；由無主控台之背景行程呼叫時不再為每個 mocha 行程開新視窗，前景呼叫之輸出不變） | sso 實跑、單元（2026-09-30 加 `targets`、node 直接執行、npx 退路之參數守門；2026-11-24 `[RI-W1]`；2026-12-24 `[RI-E*]`、`[RI-T*]`、`[RI-O*]`、`[RI-P*]`、`[RI-Z1]`） |
| `runShardedE2e(opt)` | 把專案之 e2e 檔分組，各組放進以埠位移之臨時實例同時跑、彙整後移除實例，只跑比對（§2.11）；`tools/shardE2e.mjs` 為其 CLI | 單元、真實小專案整合（2026-11-04 新增） |
| `planE2eShards(opt)` | 分組與記憶體守門之純函數：由大到小放入最輕之組、`officialOnly` 固定第 0 組、`together` 不拆開（§2.11） | 單元（2026-11-04 新增） |
| `listDirLinks(root, opt)` | 以不跟進連結之方式列出目錄內之連結（symlink、junction，及指向磁碟區 GUID 路徑、`lstat` 回報為資料夾之掛載點型目錄連結；以目錄列舉之 Dirent 判定）；枚舉失敗拋錯，不視為沒有連結；具名匯出 `isLinkPath(p)`（路徑本身是否為連結） | 單元（2026-11-04 新增） |
| `removeE2eInstance(opt)` | 移除一個臨時實例：確認 `targets`（連結目標）之 `expect` 為快照（`snapshotLinkTarget` 之回傳；其他形狀即拋錯，陣列之空洞亦同）、路徑存在（不存在而未給 `expect`，或 `expect` 取自不存在之路徑者〔不論現在是否存在〕拋錯；允許不存在者於該項明給 `optional: true`），不合者一項都不搬、不刪（2026-12-24 起）→ 搬回證據（不覆蓋）→ 拆連結 → 回驗清單為空且目標完好 → 遞迴刪除 → 確認不存在；任一步失敗拋錯（`err.step`）不做後續（§2.11） | 單元、真實小專案整合（2026-11-04 新增） |
| 所有權原語 `killOwnTree` / `isChildAlive` / `waitChildExit` / `pidExists` / `sleepSync` | 只殺自建且仍存活之子行程樹（同步）與回驗 | killOwnTree sso 實跑；其餘單元（移植自 w-web-task 並帶其測試） |
| port 政策原語 `killPortListeners(port, opt)` | 殺監聽某 port 之行程（含行程樹）——**只可用於專案專屬且已於映射表明文登錄之 port**；查詢固定傳 `useBoth: true`（殺行程須完整集合）；預設以 wsemi `execProcessKillPid`（`useSync: true`，以明細之 `ok` 判定成敗）殺整棵行程樹（Windows `taskkill /T /F`，POSIX 先列子孫再由深至淺 SIGKILL；2026-12-21 起，POSIX 原只殺監聽者本身）；**查得監聽者時一併取其起始時間，每個目標於下殺前再取一次行程表，PID 仍在且起始時間完全相同才殺**（2026-12-24 起；不符、已不在、無從確認者不殺、不列入 `killed`，每次查行程表於 Windows 約 1 秒）；`opt.exec` 為 spawnSync 形之測試替身，查詢、行程表與下殺共用，給了即維持單一指令之下殺（§5 Breaking changes）；監聽者或行程表查詢失敗回 `{ pids: null, killed: [] }` 不下殺；`port` 為必填，須為 1 至 65535 之整數（或其十進位數字字串），否則先於查詢與下殺拋 `killPortListeners: invalid port: must be an integer from 1 to 65535`（2026-12-21 第三輪起，§5）；`opt.exclude`（保護清單）為下殺決定，給了而非 PID 陣列、或 `opt` 非一般物件即拋 `killPortListeners: invalid opt: must be a readable object` 或 `killPortListeners: invalid opt.exclude: must be an array of integer PIDs`，不查不殺 | sso 實跑（舊版）、單元、本機真實子程序（2026-10-30） |
| `listenerPids(port, opt)` | 查監聽某 port 之 PID（字串陣列、去重排序）：委由 wsemi `execProcessPortPids`（`useSync: true`），判定不依狀態欄；Windows 先 `netstat -ano`、查無或失敗再 `Get-NetTCPConnection -LocalPort` 確認（本機 Windows 11 26300 之 netstat 會漏列新起之監聽、並把對外連線之狀態錯置為 LISTENING），其他平台 `lsof`；`[]` 只代表已確認無人，查詢失敗回 `null`（不可當成無人）；透傳 `timeout`／`useBoth`／`onTrace`／`exec`／`platform`；**耗時**（`useBoth:true`，wsemi ≥ 1.9.50 之作業系統 API 路徑，實測）：無負載約 0.4 秒；1.2 萬條 TCP 連線約 0.8～1 秒（不隨連線數增加）；CPU 2 倍超載約 12.5 秒；CPU 4 倍超載加 2000 條連線約 20 秒、最長 25.5 秒；退回 `Get-NetTCPConnection`（受限語言模式）時隨連線數增加，1.2 萬條約 13 秒；本套件自身之查詢一律用 `PORT_QUERY_TIMEOUT_MS`（60 秒，具名匯出；太短會把系統忙碌當成查詢失敗），只有 exit／signal 處理器內（行程要儘快結束）才傳較短 `timeout`；**身分確認（「監聽者恰為我的子程序」）請傳 `useBoth: true`** | sso 實跑（舊版）、單元、本機真實監聽（2026-10-30） |

### 1.4 驗證工具

| 檔 | 用途 | 狀態 |
|---|---|---|
| `snapshotBaselines(dir)` / `diffBaselineSnapshots(a, b)` | 標準圖 sha256＋mtime 快照與比對；「內容相同但被重寫」亦列出；`opt.pattern` 帶 `g` 或 `y` 旗標者以去除該兩旗標之複本比對 | sso 實跑、單元 |
| `compareImageDirs(dirA, dirB, opt)` | 兩目錄同名 PNG 逐檔比對：位元組相同 ⊂ RGBA 相同 ⊂ 容差內；另報 `rgbaDiff`／`rgbaDiffBox`，`equivalent`＝RGBA 相同或相異像素全在 `opt.drift` 登錄漂移點內（**不以 pixelmatch 計數 0 為等價**：threshold 0.1 下均勻約 23～29 級〔隨明度，近黑較敏感、近白較寬〕以內之亮度差不計）；**2026-12-12 起（皆為加法，既有欄位與預設行為不變）**另報 `maxChannelDelta`（RGBA 相異像素各通道差之最大值）、`onlyInA`／`summary.onlyInA`（只在 dirA 之檔名），`opt.sideBySideDir` 給了才對「RGBA 不相同且尺寸相同」之檔寫並排圖（左 A、中 B、右差異遮罩；用法與無效值之處置見 §2.14）；**2026-12-13 起（行為變更，見 §5 Breaking changes 與 §2.14）**：`dirA`、`dirB` 須為既有之可讀資料夾（不存在即拋錯，不再視為空）、`opt` 須為一般物件（無效之 `pattern`／`threshold`／`maxDiffPixels`／`drift` 取預設），`sizeMismatch` 之各檔另報 `sizeA`／`sizeB`，兩側依檔名逐字配對（大小寫相異者為 `missingInB` 加 `onlyInB`，不比對） | sso 實跑、單元（`unit-baselineTools`、`unit-compareImageDirsExt`） |
| `reviewPendingShots(opt)` / `acceptPendingShots(opt)` | 收集模式單趟執行後之審查與採用（§2.8）：前者讀 `./testPending` 各標籤最新一組證據，分類 SAME／NOISE／CHANGED（附差異外框、可產並排裁圖）／SIZE／MISSING 並帶出所屬案例與結果，只讀；後者只把 `labels` 明列者之 capture 複製為正式標準圖：先全部檢查（無證據、所屬案例另因錯誤失敗、證據過期、無標準圖路徑、路徑不能使用、標準圖唯讀等皆整批拒收），再全部備妥為同資料夾之暫名檔，最後才逐一就位 | 單元（2026-10-28 新增，Gitea issue #19） |
| `tools/shardE2e.mjs`（CLI） | `node node_modules/w-package-tools-e2e/tools/shardE2e.mjs [--plan] [--ports <埠,...>] [--instances <N>] …`：`runShardedE2e` 之命令列（§2.11）；離開碼 0 全部通過、1 有失敗／未跑完／收尾失敗／開跑前之問題、2 參數錯誤、128＋訊號值 收到終止訊號 | 真實小專案整合（spawn 實跑） |
| `tools/reviewPending.mjs`（CLI） | `node node_modules/w-package-tools-e2e/tools/reviewPending.mjs [--pending <dir>] [--since <時間>] [--max-diff <N>] [--crops <dir>] [--json <out>] [--accept <標籤,...>] [--root <dir>] [--dry-run]`：未給 `--accept` 只審查、不改寫任何標準圖（裁圖排他建立、不覆蓋）；`--accept` 任一標籤不合格即全部不採用並以離開碼 1 結束；參數錯誤離開碼 2 | 單元（spawnSync 實跑） |
| `tools/auditWaits.mjs`（CLI） | 固定等待盤點：`node node_modules/w-package-tools-e2e/tools/auditWaits.mjs [--only C,E,R] [--json <out>] <專案根目錄...>`；掃 `test/*.test.mjs` 與 `test/tools/*.mjs` 之每個 `waitForTimeout`，依前後語句分七類——A 偵測後之 settle、B 緩衝後接偵測、L 輪詢間隔、R 隨即離開函式（看呼叫端）、C 後接截圖／讀取／斷言（「固定秒數為唯一同步」候選）、D 後接操作、E 其他。旗標僅為候選：C／E／R 逐一判讀前一動作到預期狀態之間有無非同步來源（伺服器往返、轉址、計時器、廣播、防抖），有則改偵測（頁面內 `waitUntilExist`、瀏覽器外 `pollUntil`）；spec 規定之時間與負向斷言之觀察窗照留 | 單元（2026-09-28 自 w-web-sso 盤點腳本定稿；該日盤出 SSO 251／PERM 67／API 8／TASK 26 處） |
| `tools/auditBoxes.mjs`（CLI） | 標準圖紅框盤點：`node node_modules/w-package-tools-e2e/tools/auditBoxes.mjs [--out <json>] <pics目錄...>`（遞迴、略過 `_` 參考片）；六類候選——`noBox` 無框（#f26 長段 < 20px，SKILL §7.6-3）、`fullFrame` 整張一框、`blank` 框內大片空白（底部 ≥ 120px 且 ≥ 30%，或右側 ≥ 200px 且 ≥ 30%，§7.3-2）、`black` 框內遮黑方塊（§8.2）、`touch` 紅框壓字（§7.3-8）、`cut` 框線外緣緊貼框外字形（框線壓到相鄰內容，§7.3-9）。旗標僅為候選，缺陷與否逐類裁框目視（彈窗／抽屜面板內留白、整列框、元素邊界貼框、有遮罩彈窗之框外背景屬合規） | 2026-09-28 自 w-web-sso 五支掃描器合併；四專案 1024 張與五支舊掃描器逐類計數相同（6/12/105/12/189）；同日加 `cut` |

### 1.5 外部資源之本地副本（測試不連 CDN；2026-11-25）

| 檔 | 用途 | 狀態 |
|---|---|---|
| `createCdnLocal(opt)` | 依清單（網址 → `{ sha256, size }`）取得外部函式庫一次、校驗、內容定址快取、跨行程只下載一次；`routeBrowser(browser\|context\|page)` 把頁面之外部網址導到本地副本、`patchFetch()` 把 Node 端 `fetch` 導到本地副本，清單以外之外部請求一律中止並記錄、`assertNoViolation(mark)` 斷言自標記起無違規；啟動出口接線首選 `wpw.onBrowserCreated((t) => cdn.routeBrowser(t))`（w-playwright 1.0.6 起，一行，自設替身亦生效；本系列不依賴 w-playwright，只改文件與範例）、不依 w-playwright 者用 `routeLaunch(next)`、`useMocha()` mocha 接線、`opt.sources` 本機檔來源、`opt.stubs` 空腳本、`opt.loopbackPorts` 只放行指定回送埠（2026-11-25，§2.13）；具名匯出時限常數 `CDN_BUDGET_MS`、`CDN_FILE_TOTAL_MS`、`CDN_LOCK_STALE_MS`、`CDN_WAIT_MS`、`CDN_HOOK_TIMEOUT_MS`、`cdnMimeOf`、`cdnNativeFetch` | 單元、真實多行程、真瀏覽器（2026-11-25 新增） |
| `loadCdnManifest(input)` | 讀取並檢核清單（物件或 JSON 檔路徑），回傳正規化之新物件；不合法即拋 `E_CDN_MANIFEST`（fail-closed） | 單元（2026-11-25 新增） |
| `genCdnManifest(opt)`／`diffCdnManifest(a, b)` | 依根網址清單下載並求「相對匯入之閉包」（ESM 之 `import`／`export from`／`import()`；CSS 之 `@import`／`url()`），算 sha256 與大小產生清單；`diffCdnManifest` 比對兩份清單（`--check` 用） | 單元（夾具伺服器）、真實子行程（2026-11-25 新增） |
| `tools/genCdnManifest.mjs`（CLI） | `node node_modules/w-package-tools-e2e/tools/genCdnManifest.mjs --roots <roots.json\|.mjs> --out <manifest.json> [--check]`（亦可重複給 `--url <網址>`）：產生清單；`--check` 重新下載並與現行清單比對，不同則列出並以離開碼 1 結束（不寫檔）；參數錯誤離開碼 2（§2.13） | 真實子行程（2026-11-25 新增） |
| `createDirLock(opt)` | 跨行程之資料夾鎖原語：`tryLock`（`mkdir` 原子互斥）、`release`（核對 token）、`judge`（殘留判定：持有者行程不存在〔`isAlive` 恰回傳 `false`；其他值與拋錯皆視為仍在〕或心跳逾 `staleMs`）、`reclaim`（原子改名回收並核對 token）、`isHeld`（當場讀 `owner.json` 核對 token，不只看心跳是否仍在；2026-12-24 新增）；`createCdnLocal` 之取得鎖用，亦可獨立使用 | 單元（2026-11-25 新增） |

## 2. 通用規格

### 2.1 產製與比對同管線（C13、SKILL §7.10）

`runBaselineCase({ mode:'regen'|'compare', lang, name, launch, run, pathOf, ... })`：

```
prepare(ctx) → launch() → openPage(browser) → beforeRun(ctx) → run(page, lang, ctx) → normalizeShots
  → semantic(ctx) → verify(ctx)
  → regen：逐張 gate.shouldWrite → gate.decideWrite(write-mode) → writeBaselineIfChanged（有變更才改寫，§2.9；未啟用即直接寫）→ 寫入 gate.outPath(pathOf())
    （逐張印日誌：未點名 [skip]、保留 [keep] (原因)、寫出 [write] (原因，如 diff=661px)）
    compare：逐張 [compareBuf(buf, pathOf(), ctx)] → match(…, pathOf(), labelOf())（預設首張不符即拋；compareAll 則比完彙總；收集模式則全部記錄，§2.8）
  → finally：關瀏覽器（含 run 中換的 ctx.browserRef.current）→ afterCase(ctx)
  → 收集模式：以上全程在收集器範圍內；正常結束後有不符即拋彙整錯誤
```

- **全部斷言通過才寫檔**：任一 semantic / verify 失敗，該案一張都不寫。
- 掛鉤收 `ctx = { mode, lang, name, browser, browserRef, page, shots, result }`。只能在測試框架內執行之檢查（例如無法關閉之第三方 API client，SKILL §9.1 只准 api 測試層 root after 強制退出）以 `ctx.mode === 'compare'` 限定，並於測試檔註明依據——**產製端不得以 process.exit 繞過**。
- describe / it、標題、群組、額外之手寫 it 留在測試檔；測試檔之 regen 迴圈與 mocha 之 it 皆呼叫同一個 `runBaselineCase` 與同一組掛鉤。
- `allowEmpty` 預設 false：案例未產生截圖即拋錯（防比對端空轉假綠）。
- `compareOnly`（共用他案標準圖之案例，SKILL §7.8 ①）：產製端照跑流程與全部斷言、一張都不寫，回傳 `status:'compareOnly'`（避免同一張被兩案輪流重寫，w-web-api edit E2E-005 殷鑑）；比對端照常比對。案例直接宣告其比對之共用圖鍵為 `stages`，run 回傳 `{ 共用圖鍵: buf }`（裸 Buffer 以案例鍵命名，會與宣告不符）；fail-dump 標籤宜帶案例名以分辨哪一案失敗。
- `gate` 給定時，`runBaselineCase` 以 `gate.usePathOf(pathOf)` 告知標準圖路徑函數，供 `finalize()` 之孤兒檢查。
- `stages`：給定時產出圖鍵集合須與宣告相同，否則拋「多 [...] 少 [...]」（防宣告、產製、比對三處命名不同步）。
- 已知缺陷（整案）：run 中拋 `createKnownDefect(...)`（不帶 `shots`）→ 產製端不寫圖、回傳 `status:'knownDefect'`、有給 `gate` 時自動 `gate.noteKnownDefect(...)`；比對端呼叫 `onKnownDefect`（mocha：`() => this.skip()`），之前不比對任何一張。
- 已知缺陷（部分，缺陷落在案例後段）：run 中拋 `createKnownDefect(msg, { ref, shots })`，`shots` 為缺陷**之前**已取得之截圖（格式同 run 之回傳），並給 `stages` 與 `defectStages`（缺陷步之圖鍵，須為 `stages` 之子集且須與 `stages` 併用，組態錯誤於開瀏覽器前拋錯）：
  1. 圖鍵三向核對（`shots` 圖鍵 K、`stages` S、`defectStages` D）：多＝K−S（拼錯）、重疊＝K∩D（壞畫面混入）、少＝S−K−D（缺陷早於預期），任一非空即拋「已知缺陷時產出之圖鍵與宣告不符」，一張不寫、不呼叫 `onKnownDefect`；`stages` 已宣告而未給 `defectStages` 時 D 視為空（K 須等於 S）；`stages` 未宣告則不核對。
  2. 前段仍先過 `semantic`、`verify`（`ctx.knownDefect` 為該錯誤、`ctx.shots` 為正規化後之前段截圖 `[{key,buf}]`，既有掛鉤須能以 `ctx.knownDefect` 分流；`ctx.knownDefect.shots` 為使用者原始形狀，掛鉤一律以 `ctx.shots` 為準）；掛鉤重新指定 `ctx.shots` 者，其後寫出／比對的是替換後之內容（與正常路徑一致）；`err.shots` 為 `{shots,page}` 形狀時，其後掛鉤與 `afterCase` 收到新 page（同正常路徑）；掛鉤拋一般錯則一張不寫；掛鉤另拋不帶 `shots` 之已知缺陷則降級為整案（`out.shots`／`ctx.shots` 仍為 run 已取得者且不寫，`out.defectStages` 與 `ctx.knownDefect` 移除）。前段為空而未宣告 `stages` 時與正常路徑一致須 `allowEmpty`；`defectStages` 給空陣列等同未給。
  3. 產製端：前段走與正常路徑同一個寫檔迴圈（`gate` 篩選、`--write-mode`、`E2E_BASELINE_OUT_DIR` 皆同），印 `[known-defect] … 前段 N 張照常處理, 未產 [D]`，回傳 `status:'knownDefect'` 並帶 `defectStages`（該欄存在，含空陣列，即為部分缺陷；整案缺陷無此欄）；`compareOnly` 則只列 `skipped`、不寫。缺陷步之既有凍結標準圖保留、不再比對、不算孤兒，修復後首次比對若失敗，依全域技能 §7.9 判定是否重產。
  4. 比對端：前段逐張比對（`compareAll` 同），**全部一致才呼叫 `onKnownDefect`**；任一張不符或標準圖缺檔即拋比對錯誤、不呼叫 `onKnownDefect`（前段回歸不被 pending 掩蓋）。
  5. 帶 `shots` 之已知缺陷**僅能由 run 拋出**；由 run 之前（prepare／launch／openPage／beforeRun）或 `semantic`／`verify` 拋出者視同一般錯並載明原因。缺陷修復後 run 走完全部階段即回到正常路徑（`stages` 檢查仍為全部圖鍵）。
  6. 未帶 `shots`、未給 `defectStages` 者，`runBaselineCase` 之行為（日誌、回傳欄位、`status`、`onKnownDefect` 時序）與 1.0.8 完全相同；與 `gate` 併用時 `gate.finalize()` 之變更見 §2.2。1.0.8 對 `createKnownDefect` 之 `shots` 為靜默忽略，此後生效。

### 2.2 篩選語法（`createBaselineGate`）

- 案例宣告：`cases: [{ name, stages?, compareOnly?, langs? }]`。多階段案例宜宣告 `stages`（使篩選於截圖前即可驗證）；`compareOnly` 為共用他案標準圖之案例（SKILL §7.8 ①）。
- `--names a,b,...`：每項可帶 `<語系>-` 前綴（限該語系），不帶則套用全部已選語系。解析順序：
  1. 完全等於已宣告之階段圖鍵 → 只寫該張（案例鍵＝首張階段圖鍵者亦只寫該張）；
  2. 完全等於案例鍵，或為案例鍵之**邊界前綴**（`E2E-005` 命中 `E2E-005-x`，不命中 `E2E-0051-x`）→ 寫該案全部階段；
  3. 為已宣告階段圖鍵之邊界前綴 → 寫命中之各張；
  4. 案例未宣告 stages 而編號相符 → 執行該案、只寫相符者；執行後未產出由 `finalize()` 拋錯；
  5. 命中 compareOnly 案例、或不符任何鍵 → **拋錯並列出可用鍵**（不靜默略過）。compareOnly 案例宣告之共用圖鍵不參與寫檔解析（`--names <共用圖鍵>` 只選產圖之案例）。
- 未篩選（全部案例）時 `casesFor` **含 compareOnly 案例**（產製端照跑其流程與語意斷言、不寫圖；2026-09-28 前直跑型專案之產製端從不執行只比對案例，與 mocha REGEN 型不一致）。
- 孤兒檢查：`createBaselineGate({ ..., pathOf })` 或由 `runBaselineCase` 告知後，`finalize()` 以 `findOrphanBaselines` 靜態比對「全部案例（含 compareOnly）× 案例語系 × 宣告 stages」與標準圖目錄（`<flow>-<lang>-` 前綴；`_` 開頭之參考片段自然排除；未宣告 stages 之案例以編號前綴為其所有），有孤兒即拋錯列出。不依賴執行紀錄，故 `--grep`／`--names` 局部執行、案例失敗、knownDefect 皆不致誤報。
- `--langs` 須完全等於已宣告語系；與 `--names` 之語系前綴衝突即拋錯。旗標缺值或其值以 `--` 開頭即拋錯（防 `--names --langs cht`）。
- `--write-mode all|missing|changed`：all（預設）全寫；missing 只寫標準圖不存在者（追加案例，SKILL §7.9）；changed 只寫與現行標準圖差異超過容差或尺寸不同者（不重寫已審過之圖）。
- `E2E_BASELINE_OUT_DIR`：寫檔改導至該目錄（等價驗證用）；比對端讀取之標準圖路徑不受影響。於 Windows，任一段以點或空白結尾、或為保留裝置名之路徑於建立篩選器時即拒收。**只涵蓋經 `runBaselineCase` 之寫檔**；參考片段自舉、測試檔自行 `fs.writeFileSync` 之處未遷移前不得用 outDir 做等價驗證。
- 已知缺陷之紀錄：`gate.noteKnownDefect(lang, caseName, { keys, message, ref })` 由 `runBaselineCase` 於缺陷分支自動呼叫（自寫包裝若不經 `runBaselineCase` 須自行呼叫）；`keys` 省略或 `null` 代表整案未產，陣列則為本次因缺陷未產之圖鍵（`defectStages`）。`finalize()` 之 `--names` 未命中改為「未產出且未被已知缺陷涵蓋」：
  - 整案缺陷：該案被 `--names` 選中之全部項目（案例鍵、邊界前綴、階段圖鍵）依協定不產圖，不再拋錯；
  - 部分缺陷：命中缺陷步圖鍵之項目豁免，命中前段圖鍵之項目仍須由 `noteProduced` 判已產（`--write-mode` 之 keep 亦算）；
  - 案例根本未被執行（沒有紀錄）、圖鍵拼錯之正常案例（宣告 `stages` 者於構造時即拋；未宣告 `stages` 之④路徑者由 `finalize` 拋）照舊拋錯；缺陷已修復則 run 走完、缺陷步照常寫出，無缺陷紀錄；
  - 已知限制：①未宣告 `stages` 之案例整案缺陷時，④前綴項目（含拼錯者）無法驗證圖鍵、不拋，摘要仍列該案；部分缺陷而未宣告 `stages` 時缺陷步無從豁免（點名缺陷步圖鍵者由 `finalize` 以未產出拋），摘要註明「未列缺陷步圖鍵」——缺陷案例請宣告 `stages` 與 `defectStages`。②`produced` 與缺陷涵蓋皆以 `--names` 項目為單位（any-of）：無語系前綴之項目選中多語系／多案例時，任一目標已產出或記缺陷即視為命中，其餘目標若根本未被執行不會被個別追蹤（`noteProduced` 一向如此）；要逐目標嚴格請帶 `<語系>-` 前綴逐案點名。③`noteKnownDefect` 僅由產製端（`mode:'regen'`）通知，`keys` 須省略／`null`（整案）或圖鍵字串陣列（含空陣列），其餘型別拋錯。④`finalize()` 回傳為獨立快照，無冪等保證（每次呼叫皆重印摘要）。
- 產製前印 `gate.describe()`（跑案例前呼叫，不含缺陷紀錄）；全部案例跑完呼叫 `gate.finalize()`：有缺陷紀錄時先以 `log`（`createBaselineGate` 選項，預設 `console.log`，給 `null` 不印）印出「已知缺陷未產」摘要，再判未命中與孤兒；通過時回傳 `{ knownDefects: [{ lang, name, keys, message, ref }] }`。

### 2.3 截圖穩定化序列（`captureStable`，C6）

停滑鼠 (0,0) → `initialWaitMs`（1500）→ `settle[]`（元件狀態機優先，如 WDrawer）→ 凍結 inline SVG SMIL → 等樣式表載入（`waitStyles`，2026-11-24 起；見 §5）→ `document.fonts.ready` → `beforeShots[]`（如 ag-grid 歸零）→ 偵測 `<img>` 內含 `<animate>` 之 SVG 區域 → 連拍：每張先處理該區、再與前一張逐位元比對（8 × 200ms），相同即回傳；用盡時 strict 拋錯、否則回傳最後一張交比對揭露 flake。

- `<img>` 動畫區之處理 `imgSmilFill`：`'static'`（**預設**）以區外左側像素色填底，再貼上以 sharp 算繪之「去掉動畫元素之 SVG」靜態影格——手冊用圖看得到真實圖示，且輸入固定故輸出決定；區域超出截圖邊界者退回填黑。`'black'` 為一律填黑之舊行為（2026-09-28 前），僅供等價對照。
- `strict`：布林時依之；未給（或 null）時呼叫 `strictDefault()`，**每次呼叫時求值**（預設讀 `E2E_STRICT_CAPTURE==='1'`；mocha REGEN 專案傳 `() => REGEN`）。
- `shotOpts` 與 `{ fullPage:true, animations:'disabled' }` 淺合併（SKILL §8.5 之 `fullPage:false`、clip）。
- `smilRectBasis`：`'auto'`（**預設**：全頁截圖用 `'page'`、視窗截圖用 `'viewport'`）、`'page'`（視窗座標加捲動量＝全頁截圖之座標系）或 `'viewport'`；給 `shotOpts.clip` 時一律再減去 clip 原點。**已修正之潛在缺陷**：2026-09-28 前四專案之全頁截圖皆用視窗座標（今以 `'viewport'` 重現，只供等價對照），頁面已捲動時遮罩落錯位置、動畫露出，且 Chrome 暫停視窗外之 `<img>` 動畫 → 連拍「穩定」但停在不固定影格；頁高不超過視窗者兩者等價（`test/e2e-captureEquivalence.test.mjs` 實證舊行為之缺陷與新預設之正確性）。
- 紅框與遮罩之座標依 `shotOpts` 換算（2026-12-28 起）：全頁（預設）加捲動量、`{ fullPage: false }` 為視窗座標、給 `clip` 者再減去 `clip` 左上角（負值以 0 計）。自訂之 `capture` 若自行改變截圖範圍，須把同一參數一併給於 `opt.shotOpts`。
- **`timeout` 為 0**（2026-12-28 起，全套件一致）：只檢查一次，不等待，也不把 0 傳給 Playwright（其 0 為不設上限）。
  - 不成立即拋錯：`waitUntilExist`、`waitAlertGone`、`withAlertHeld`、`pollUntil`、`waitGridIdle`，以及 `createServiceManager` 各服務之 `readyTimeoutMs`。
  - 逾時本不拋錯者，檢查一次即返回：`waitDrawerReady`、`waitColResizeOverlay`、`waitScrollIdle`、`waitStyleSheets`、`waitChildExit`、`waitPortsFree`（回傳仍被占用者）、`probeHttp`（回 `false`）、`createServiceManager` 之 `portReleaseTimeoutMs`、`captureStableWithBox` 之 `scrollTimeoutMs`（目標此刻可見才捲入）。
  - 要等很久者給 2147483647（約 24.8 天）；`Infinity` 不是有效值。
- 紅框目標須與截圖範圍有交集：以目標本身（未外擴）判定，`clampTo: 'viewport'` 者以視窗為範圍；沒有交集者視為紅框未畫出而拋錯，`allowNoBox: true` 者回傳無框之圖。
- 紅框（`captureStableWithBox`）：等樣式表載入（2026-11-24 起）→ 等進行中之捲動結束（有捲入對象時，2026-11-24 起）→ 第一個非矩形目標先捲入視窗 → 300ms、停滑鼠 → **截圖前**量目標、遮罩與捲動量 → capture → 遮罩 → 紅框（框永遠可見）。`clampTo:'buffer'|'viewport'`、`guardSmall`、`boxOpts`。
- 量測型目標（2026-09-28）：框之對象由頁面內容決定時（表格有幾列、清單有幾項），直接框容器會把空白一起框進去（四專案掃描 1018 張中 128 張框內底部或右側空白帶 ≥ 30%，今為 `tools/auditBoxes.mjs` 之 blank）。`gridContentBox`／`itemsUnionBox` 回傳 `{scroll, measure}`：捲入 `scroll` → 等待 → `measure(page)` 於頁內量聯集 → 與其他目標再取聯集；量不到回 `null` 即依無框防護拋錯。
- 紅框壓字（2026-09-28）：框幾何為目標 ±6、5px 描邊內縮 → 框內緣距目標矩形 1px；目標自帶內距或可見邊界時觀感正常，目標為「無可見邊界且緊貼文字」之元素時框即壓字（實測 login E2E-006、stainfor E2E-002 距 0px；四專案掃描今為 `tools/auditBoxes.mjs` 之 touch）。對策不改全域框幾何（會牽動上千張既有圖），而於量測端處理：DOM 目標經 `itemsUnionBox(..., {fit:true})`，canvas 矩形經 `inkRect`，可見內容（文字與勾選框、開關軌道、圖示等子元素）一律外擴 4px（框內留白約 5px）。

### 2.4 服務生命週期（`createServiceManager`，C2 / C3、SKILL §9）

- **沿用政策（reuse，v1 唯一支援）**：port 有回應即沿用（不 spawn、不負責關），否則 spawn 並等就緒；只殺自建。前提：該 port 專屬本專案（沿用時無法確認對方跑的是哪份設定與版本，SKILL §9.1 規定 health 回專案識別才沿用——`probeHttp` 之 `identify` 可用，四專案皆尚未提供識別端點）。
- 每服務一個一次性狀態，進行中之呼叫共用同一 promise；`failureMode:'once'`（預設：不重試——首次拋原錯，其後與並發之呼叫亦拋 `code:'E2E_START_FAILED'` 之錯誤〔`service`、`cause` 為原錯〕，不吞錯，2026-12-21 起）或 `'sticky'`（之後持續拋同一錯誤至 cleanup）。
- `restart(name, { args, env, hookArg })`：有自建 → 同步殺樹並等 port 釋放（上限 `portReleaseTimeoutMs`）；殺後仍被佔（另有同專案實例，例如手動啟動者）或無自建而 port 被佔 → `killForeignOnRestart:true` 才殺監聽者（無自建時預設 false 拋錯；殺自建後仍被佔且未允許者只記錄並繼續，由其後之就緒核對把關）；**監聽者查不到（`null`、行程表查不到）時重試，共 3 次仍查不到即拋錯，不續行**——續行的話新服務因埠被占而結束，就緒探測卻由占用者回應；env 與 process.env 淺合併且只作用於本次；**restart 不改一次性狀態**。
- **收尾與次序（2026-12-28 起）**：
  - `cleanup()` 之後，先前進行中或排隊中之 `startServersOnce`、`restart` 不再起任何行程：起行程之前、之後與每次等待之後各檢查一次，剛起者即予終止，該呼叫拋 `createServiceManager: aborted because cleanup() has been called`（`code: 'E2E_CLEANED_UP'`、`service`）。`cleanup()` 之後才呼叫者照常執行。
  - 同一服務之啟動與重啟依呼叫次序逐一執行，前一次失敗不影響後一次；不同服務互不等待。故 `beforeSpawn` 內不得等待同一服務之另一次啟動或重啟。
  - 自建之服務於就緒前失敗（逾時、`probe` 拋錯、核對不符）即終止該行程再拋錯，不留待 `cleanup()`。自訂之 `killTree` 於此時拋錯者，仍拋就緒失敗之原錯誤，該行程之紀錄保留（`state(name)` 仍列其 `pid`），由其後之 `cleanup()`、`restart()` 或首次之 `startServersOnce()` 再終止一次；`cleanup()` 自己終止時拋錯者不拋出，紀錄清除。
  - 剛終止之自建行程可能片刻才放開埠：其後之 `startServersOnce()`（以 `reserveE2ePorts` 自動選埠者）與 `restart()` 先等一次（上限 `portReleaseTimeoutMs`），仍有回應者才視為他人之服務。
- **自訂 `probe` 須回傳布林值**（或其 Promise）：恰為 `true` 才算有服務回應。回傳布林以外者（漏寫 `return` 之 `undefined`、回應物件、字串、數字）即拋 `createServiceManager: invalid return value of opt.probe: must be true or false (or a promise of it)`，四個使用處（判斷沿用、等就緒、等埠釋放、`restart`）相同；以真假值推定時，回傳回應物件者連錯誤頁都會被當成就緒。
- **就緒核對**（自建之服務：`startServersOnce` 確定要 spawn 者與 `restart`）：就緒探測只知道埠有回應，不知道是誰回應。探測通過後確認該埠之**每個**監聽者都是 spawn 回傳之行程或其存活子孫（Windows 允許不同位址同時監聽同一埠，有他人在場連線就可能落到對方）：

  | 結果 | 處置 | `err.code` |
  |---|---|---|
  | 全屬本服務 | 放行，之後才 `noteOwn` | — |
  | 其中有他人（偵測與綁定之間被占走、服務靜默改埠） | 重試共 3 次（他人之 portfinder 試綁定、舊實例結束中皆片刻即離開），仍有他人即拋錯，寫明埠與占用者；**不下殺占用者**，只收掉自建之服務 | `E2E_PORT_NOT_OWN` |
  | 探測有回應而查無監聽者 | 同上 | `E2E_PORT_NOT_OWN` |
  | 查詢失敗（監聽者或行程表回 `null`） | 重試共 3 次，仍查不到**不當成自己人**：拋錯，收掉自建之服務，不下殺；多因系統負載過高，可重跑 | `E2E_PORT_OWNER_UNKNOWN` |

  沿用既有服務（port 已有回應而未 spawn；含 `E2E_PORT_OFFSET=0` 手動鎖埠）**不核對**，語意照舊。**launcher 先結束、真正服務由孫行程接手之寫法無法判定**（中間行程已死即斷鏈，`E2E_PORT_NOT_OWN`）：請直接 spawn 服務；`shell:true`、`npm run serve` 這類 launcher 全程存活者可以判定。確實無法以行程鏈判定之服務（例如容器）以 `opt.verifyOwner(svc, child)` 自行確認身分。測試之假 child 同樣以 `verifyOwner` 略過。重試間隔 `opt.ownerRetryMs`（預設 1000）；查詢之執行函數 `opt.exec`；觀察回調 `opt.onTrace`（事件 `owner-check`：`service`、`port`、`attempt`、`result`、`owners`；`restart-query`：`service`、`port`、`attempt`、`ok`；已導入 `reserveE2ePorts` 時另有 `own-noted`：服務就緒後之 `noteOwn` 取樣完成〔不阻塞就緒，事件於其後非同步發出〕，`service`、`port`、`pid`、`ok`、`attempts`、`reason`，見 §2.12〈記錄完成之觀察點〉）。
- 服務之 `beforeSpawn({ phase, args, env, hookArg })`：每次 spawn 前呼叫並等待，`phase` 為 `'start'`（startServersOnce 確定要 spawn 時；沿用時不呼叫）或 `'restart'`（`hookArg` 取自 restart 之 opt）——供「服務啟動前必須完成」之前置：w-web-api 首次啟動前 `npm run build`、w-web-perm 首次啟動前重建資料庫與 `restart(…, { hookArg:{ reseed:true } })` 之重新播種。
- `cleanup()`：同步（exit / 訊號處理器內非同步不會被等待）、依 services 反序殺自建、重置一次性狀態、呼叫 `onCleanup`。觸發來源兩條：`registerCleanupHooks`（root after＋exit / 訊號備援）與直跑主函式末尾顯式呼叫。
- **own 政策 v1 不支援**（只用自建、port 被佔即報錯、綁定失敗字樣偵測、監聽者回驗、跨行程互斥）；參考實作為 w-web-task `test/tools/harnessLifecycle.mjs`。
- 埠位移（`E2E_PORT_OFFSET`）：`services[].port` 為基準埠，管理器內部一律用實際埠，見 §2.10。

### 2.5 路徑與暫存

標準圖、`./testPending/` 以 cwd（專案根）相對；臨時設定與測試中介資料落 `test/_tmp/`（`createTempSettings` 之 tmpDir 必填，由專案給定），測完即刪；`./tmp/` 為 AI 暫存區，測試禁用。

相對路徑以呼叫當時（回傳物件之函數為建立當時）之工作目錄解析，其後 `process.chdir` 不影響讀寫位置。回傳值、屬性與訊息維持所給之原字串；交給使用端函數者（`runBaselineCase` 與 `writeBaselineIfChanged` 之 `writeFile`、`toCompare`，`runIsolatedE2e` 之 `spawnFn` 之 `cwd`，已設 `E2E_BASELINE_OUT_DIR` 時 `createBaselineGate` 之 `outPath()`）為解析後之絕對路徑。例外：`runBaselineCase` 之 `compareBuf` 與自訂 `match` 收到 `pathOf` 所回之原字串。

### 2.6 環境變數與命令列旗標

| 名稱 | 讀取之模組 | 作用 |
|---|---|---|
| `--baseline`、`E2E_REGEN=1` | `getE2eMode` | 標準圖產製模式（`regen:true`） |
| `E2E_BARE`、`E2E_DIAG` | `getE2eMode` | 診斷環境（`diag:true`）；與 regen 併用即拋錯，不在診斷態寫入正式標準圖 |
| `E2E_STRICT_CAPTURE=1` | `captureStable`（`strictDefault` 之預設）、`getE2eMode` | `strict` 未給時連拍用盡仍未穩定即拋錯 |
| `E2E_COVER_CHECK` | `captureStableWithBox` | 被蓋住檢查模式（中心點與 2026-12-12 起之上緣皆適用）：未設為 `throw`，可設 `warn`（只印 `[box-covered]`，全量盤查用）或 `off`；`opt.coverCheck` 優先 |
| `E2E_BASELINE_OUT_DIR` | `createBaselineGate`（`outDirEnv` 可改名） | 產製寫檔改導至該目錄（等價驗證用），比對端讀取之標準圖路徑不受影響 |
| `E2E_BOX_DEBUG` | `itemsUnionBox` | 有值時印出各元素之可見範圍、浮層矩形、浮層外最近內容（`near`）、命中之圖形（`graphic`：邊 → 描述@視窗座標）與夾邊前後（審圖查因用） |
| `--names`、`--langs`、`--write-mode` | `createBaselineGate` | 產製篩選，見 §2.2 |
| `E2E_COLLECT=1` | `runBaselineCase`（`collect` 之預設）、`createBaselineCollector`（`enabled` 之預設）、`getE2eMode`（互斥閘門） | 比對端收集模式（§2.8）；未設時不變；與產製模式互斥（`--baseline`／`E2E_REGEN=1` 併用即拋錯）。`assertBaselineMatch` 本身不讀它（範圍外照常拋錯） |
| `E2E_BASELINE_KEEP_SAME=1` | `writeBaselineIfChanged`、`runBaselineCase`（產製端） | 有變更才改寫（§2.9）；未設時不變 |
| `E2E_BASELINE_KEEP_MAXDIFF` | 同上（僅 `KEEP_SAME=1` 時讀取並驗格式） | 保留之差異上限（非負整數；未設＝比對端容差 `maxDiffPixels`，預設 100；`0`＝只保留 RGBA 逐像素相同者） |
| `E2E_PORT_OFFSET` | `resolveE2ePort`、`createServiceManager` | 加到各基準埠（非負整數；未設、空或 `0` 不變），§2.10；`runShardedE2e` 依組序設定 |
| `E2E_SHARD_RESULT` | `tools/shardE2eReporter.cjs` | 各組統計 JSON 之路徑（`runShardedE2e` 設定，使用端不必理會） |
| `E2E_PORT_HOLD` | `reserveE2ePorts`、`runShardedE2e` | 上層已保留埠之識別碼，子行程繼承即沿用上層之位移、不再換埠（§2.12；使用端不必理會） |
| `E2E_PORT_REG_DIR` | `reserveE2ePorts`、`runShardedE2e` | 埠預約之登錄目錄；未設為 `<家目錄>/.w-package-tools-e2e/port-reservations`（§2.12；同一台機器之行程須看到同一目錄才互斥，只有測試才改） |

### 2.7 `itemsUnionBox` 之圖形內容（`graphics`、`graphicAreas`；Gitea issue #6）

**問題**：`fit:true` 之浮層規則（`position:fixed` 下拉清單、浮出面板）原以命中測試找浮層四周之內容，遇祖先寬 > 480 或高 > 120 即中止，大型 svg 內之圖形與 canvas 像素因此判為無內容，框線外擴蓋到其下之資料波形（以真 Highcharts／Plotly／ECharts 實測，浮層疊在圖表上時 360 個位置中 265 處框線帶蓋到資料線）。

**作法**：
- `graphics`（預設 `true`）：svg 圖形（`path/line/polyline/polygon/rect/circle/ellipse/text`）以 `getScreenCTM` 反矩陣與 `isPointInStroke/isPointInFill` 幾何判定（`pointer-events:none` 之 Plotly、全透明追蹤線之 Highcharts 皆正確；含 viewBox、CSS 縮放/旋轉）；可見性含累積 opacity、stroke/fill 透明度（含 `color(display-p3 …)`、`oklch()`、`lab()` 之 alpha）、漸層色標、祖先 overflow 裁切、clip-path、被有底色或不透明之層蓋住、svg 文字逐 `tspan` 判可見；撐滿圖表之 `rect` 與填色同圖表底色者（圖表背景，黑底圖表亦同）不算內容。2d canvas 以 `drawImage` 分塊讀像素（不對來源呼叫 `getContext`；位圖只畫在內容盒，已扣 border/padding 並依 `object-fit` 換算），與其所在 16×16 小格之背景色有對比者為墨跡（**均勻大色塊視為背景**）。
- `graphicAreas`：選擇器字串或其陣列，命中元素之矩形整區視為內容（位於浮層內、被遮罩蓋住者不算）；用於 img、video、WebGL 與跨域污染之 canvas、地圖、熱圖，以及含旋轉/翻轉變換之 canvas。例：`itemsUnionBox('.WPopperFix:visible', { fit: true, graphicAreas: '#map canvas' })`。
- **只增不減、最小介入**：舊規則回非 null 之點結果不變；圖形只在框線帶（量測矩形邊外 1 至 6px，另含緊鄰矩形邊之一列/行作守距）內有墨跡時才介入，沿矩形邊全長逐 px 取樣、四向同一算法；矩形內（含 `inkPad` 區）之內容框線蓋不到，不介入；框線外緣退到內容前 1px（剛好不蓋；不似 HTML 鄰項取間隙正中），框內緣不越過文字，放不下 5px 描邊時退回間隙正中。寬與高皆不大於 480×120 之小 svg/canvas（圖示、迷你圖）舊規則已以整個元素框為內容，不重複判定。
- **`graphics:false` 停用圖形判定**（圖形判定部分逐位元同 1.0.9；按鈕與表單控制項之可見邊界判定不受此旗標影響，見 §5 之 2026-12-20）；`fit:false` 不受影響。

**受影響者（發版說明）**：`position:fixed` 非全畫面浮層之 `fit:true` 量框，且框線帶內有 svg 圖形／可讀 2d canvas 之墨跡／宣告區者，框線改退入浮層內距；其餘（無圖形、圖形距框線帶外、小 svg/canvas、`fit:false`）不變，以隨機差分（現行 vs 新版量框逐位元相同）與既有等價測試證明。使用端升版後跑一次比對，失敗者即為受影響之圖，取得授權後以 `--write-mode changed` 重產並逐張審（全域技能 role-coder-for-test-e2e §7.9）；使用端以逐點補丁（如只收下緣之 `insetBox`）處理者可改用本規則並刪除補丁。不想改動者逐處給 `graphics:false`。

**已知限制**（不在本版處理；以 `graphicAreas` 可改以宣告處理者另註）：

| # | 限制 | 方向 | `graphicAreas` |
|---|---|---|---|
| L1 | 框線四角 6×6 小方格內之孤立圖形（完全落在角落、與四邊之掃描帶及緊鄰守距列皆不相交者） | 漏蓋（至多數 px²） | 否 |
| L2 | shadow DOM 內之 svg/canvas | 漏蓋 | 否 |
| L3 | svg 之 `<use>` 引用、`<image>`、`marker`（含 `marker-mid` 圓點） | 漏蓋 | `<image>` 可 |
| L4 | `mask`、`filter`、CSS `filter` 使圖形不可見者仍視為可見 | 多退 | — |
| L5 | 漸層填色之透明段整體視為可見 | 多退 | — |
| L6 | 巢狀 svg 之視埠裁切 | 多退 | — |
| L7 | 被 `pointer-events:none` 之不透明元素蓋住之圖形 | 多退 | — |
| L8 | 含旋轉/翻轉 CSS 變換之 canvas、`object-position` 非置中之 object-fit canvas（不自動判定） | 漏蓋 | 可 |
| L9 | WebGL canvas（僅 `preserveDrawingBuffer:true` 者讀得到像素，其餘讀得空白）／跨域污染 canvas、`<img>`、`<video>`（不自動判定）；位於圖形上方之不可讀 canvas 保守視為蓋住其下之圖形 | 漏蓋 | 可 |
| L10 | 面積 ≥ 50% 之 `rect` 一律視為底色（含有色者）；canvas 之均勻大色塊（地圖多邊形內部、熱圖大色格）視為背景 | 漏蓋 | 可 |
| L11 | `position:absolute` 浮層（浮層規則本就只對 `position:fixed`，舊限制） | 漏蓋 | — |
| L12 | iframe 內之圖表 | 漏蓋 | — |

### 2.8 收集模式（`E2E_COLLECT=1`；Gitea issue #19 第 1 項）

**用途**：全量比對時不因第一張不符而中止案例，一趟拍完每個案例之全部階段，事後統一審差異與採用，省掉「重產趟」。**預設關閉**；未設 `E2E_COLLECT`、未給 `collect` 時行為與 1.0.10 相同（首張不符即拋）。

**啟用與歸案**：
- 收集只發生在**案例範圍內**：`runBaselineCase` 之比對端（`collect` 預設依 `E2E_COLLECT==='1'`）把整個案例（prepare 至案例末比對）包在收集器範圍內；不經 `runBaselineCase`、於 `it` 內逐階段呼叫 `assertBaselineMatch` 者，以 `createBaselineCollector({ caseKey }).run(async () => { … })` 包住案例本體（收集器預設依 `E2E_COLLECT` 啟用，未設即照常首張不符即拋，可常駐包著）。
- 範圍以 `AsyncLocalStorage` 界定（同一行程內並行之案例互不混入），且只在**該次** `run` 執行期間有效：每次 `run` 有自己的序號，`run` 結束後（即使同一收集器已開始下一次 `run`）遺留之非同步工作（未等待之計時器、事件回呼）不再收集，其比對照常立即拋錯；同一收集器之 `run` 不可重疊。**範圍外即使 `E2E_COLLECT=1` 仍照常立即拋錯**——`assertBaselineMatch` 不讀環境變數，避免「記了卻沒人彙整」之假綠。
- `assertBaselineMatch` 之 `opt.collect`：未給＝作用中收集器已啟用才收集；`true`＝用作用中收集器（不論啟用與否）；`false`＝不收集；收集器物件＝收集至該物件（**須已啟用且即目前非同步脈絡之作用中收集器**；範圍外、或自他案例之脈絡傳入，皆照常拋錯）。
- 巢狀：位於啟用之收集範圍內（含中間隔著未啟用收集之比對端，任意層數）呼叫 `runBaselineCase` 產製端即拋錯（互斥）；未啟用收集之比對端遮蔽外層範圍，該案例照常首張不符即拋。
- 測試框架之略過訊號（mocha `this.skip()` 拋出之 `Pending`，以建構函數名辨識）於已收集不符時**不掩蓋**：`run` 內、`onKnownDefect`、`afterCase` 任一處 skip 而已有不符者，改拋彙整錯誤（失敗優先）；無不符者 skip 照常。
- 收集時：不符（超過容差、尺寸不同）照常存三聯組於 `pendingDir`；**缺標準圖記為「缺標準圖」並把 capture 存成 `<標籤>__<時間戳>__capture.png`（候選標準圖；須可解碼，否則照常拋解碼錯誤）**；通過亦記一筆（每一階段之狀態完整，含餘裕告警照印）。`runBaselineCase` 之案例末比對：比對函數（含 `pathOf`、`labelOf`、`compareBuf`）拋出之其他錯誤記為「比對錯誤」並續比其餘各張（標籤取不到時以 `<lang>-<圖鍵>`）；自訂 `match` 正常回傳而未經 `assertBaselineMatch` 記錄者補記通過（以單張比對之標記判定，等待期間同案例他處之紀錄不混淆）；未自訂 `match` 時 `runBaselineCase` 之 `pendingDir` 即證據目錄。
- 證據檔名之 capture 以排他建立保留（跨行程同毫秒同標籤時改用 `-N`，不共用同一組）。

**彙整錯誤之固定格式**（案例正常結束、關瀏覽器與 `afterCase` 之後才拋）：

```
截圖與標準圖不一致 ×<不符張數>/<比對張數> [<案例鍵>]: <標籤>(<狀態>), <標籤>(<狀態>), ...
  - <標籤>: <明細> → <證據檔>
  ...
  (案例清單 <pendingDir>/<案例鍵>__<時間戳>__collect.json)
```

- 狀態為 `<N>px`（真不同像素數）、`尺寸不同`、`缺標準圖`、`比對錯誤`；標籤同證據檔名（只含 `[\w.-]`），案例鍵於 `runBaselineCase` 為 `<lang>-<name>`。解析首行：`/^截圖與標準圖不一致 ×(\d+)\/(\d+) \[([^\]]*)\]: (.*)$/`，項目 `/([\w.-]+)\(([^)]*)\)/g`；未列出之已比對階段即通過。
- 錯誤物件另帶 `baselineCollect: { caseKey, records }`，`records` 含通過者，每筆 `{ label, status:'pass'|'diff'|'size'|'missing'|'error', numDiff, maxDiffPixels, capSize, baseSize, baselinePath, stem, message }`。
- 有不符時另寫案例清單 JSON（`{ caseKey, outcome:'mismatch'|'failed', error, cwd, records }`），**寫入每個有證據之目錄**（各目錄各自嘗試、一個失敗不影響其餘；檔名排他建立），供審查與採用工具辨識所屬案例、結局與正式標準圖路徑；**有「比對錯誤」者 `outcome` 為 `failed`**（該案比對未能完成，其餘證據亦不可採用）。清單或日誌本身寫入失敗不取代原錯誤（記於 `baselineCollect.sideErrors`；彙整時註明「案例清單寫入失敗」）；寫不出清單之目錄內之證據無清單，採用工具即拒收（見下）。

**與其他錯誤、已知缺陷、產製模式**：
- **語意斷言、不變式、操作逾時等其他錯誤照常立即拋出，且以該錯誤為準原樣拋出（同一物件、訊息不變）**；已收集之不符另印一行 `[baseline-collect] 截圖與標準圖不一致 ×n/m [案例鍵]: … (案例另因錯誤失敗, 以該錯誤為準)`、掛於該錯誤之 `baselineCollect`、案例清單 `outcome:'failed'`。`runBaselineCase` 之語意斷言失敗後不做案例末比對（同預設）。**`failed` 案例之截圖不得採用**（可能是壞畫面）；修好後重跑該案。
- 已知缺陷：收集到不符時**不呼叫 `onKnownDefect`**、於收尾（關瀏覽器、`afterCase`）之後拋彙整錯誤（不收集時那一張早已拋錯而非 pending，回歸不被 pending 掩蓋）；收尾另拋錯者以該錯誤為準、清單 `failed`；無不符才照常 `onKnownDefect`。
- 比對錯誤之分流：案例末之比對錯誤（含當次截圖解碼失敗）記錄並續比；`run` 內逐階段直呼 `assertBaselineMatch` 遇解碼失敗等非像素錯誤則同其他錯誤立即中止（`run` 本身已拋出）。
- **與產製模式互斥**：`runBaselineCase` 之產製端遇 `collect`／`E2E_COLLECT=1` 於開瀏覽器前拋錯；`getE2eMode` 於 `--baseline`／`E2E_REGEN=1` 且 `E2E_COLLECT=1` 時拋錯（`guard:false` 可關，僅供測試）。
- strict settle：`captureStable` 之 `strict`（產製端或 `E2E_STRICT_CAPTURE=1`）未 settle 即拋錯——屬截圖失敗而非像素不符，**不被收集**、照常中止；非 strict 時未 settle 回最後一張，比對不符即被收集。
- 遮罩：在截圖時套用（`captureStableWithBox`），收集之 capture 即遮罩後之圖（同預設證據）。
- 比對端覆蓋（`compareBuf` 或自訂 `match` 內之覆蓋）：證據之 capture 為**覆蓋後**之影像；採用時覆蓋區之內容取自舊標準圖（覆蓋區本不參與比對；覆蓋區須為真實內容者改以產製模式產該張）。

**單趟流程**：①記下本趟開始時間 T，`E2E_COLLECT=1` 跑全量比對 → ②`node node_modules/w-package-tools-e2e/tools/reviewPending.mjs --since <T> --crops ./testPending/_review` 分類（SAME／NOISE／CHANGED 附差異外框與並排裁圖／SIZE／MISSING，並列所屬案例與 `failed`）→ ③逐張審差異（全域技能 role-coder-for-test-e2e §7.9 之差異分流：只落在不可固定之值者補遮蔽、不採用）→ ④`--since <T> --accept <標籤,...>` 採用（先 `--dry-run`）→ ⑤只重跑「另因錯誤失敗」之案例；純像素不符而採用者，其通過與否由採用本身決定（capture 即新標準圖），不必整趟重跑。
- `--since`：證據目錄永不自動清除，不給即含前幾趟之殘留——本趟已通過之標籤若有舊證據，會被列為待審甚至被採用，故一律給本趟開始時間。
- 採用前之驗證：所屬案例 `outcome:'failed'` 拒收；同一證據被不同案例或結局之清單引用（清單衝突）拒收；證據過期拒收（正式標準圖已與證據中之副本不同，或缺標準圖之證據而正式圖已出現）；capture 須為可解碼之 PNG；多個標籤指向同一正式標準圖拒收（以檔案身分判定，標準圖尚不存在者以實際位置判定：junction、符號連結〔含目標尚不存在之懸空連結〕、硬連結、大小寫別名皆視為同一）；標準圖所在資料夾不存在且無法建立（其路徑經目標不存在之連結、經檔案而非資料夾、磁碟不存在）拒收；標準圖路徑含不能使用之名稱（作業系統不允許之字元、過長；於 Windows 另含保留名與尾端為點或空白者）、既有標準圖唯讀、無寫入權限（於 Windows 另含以 ACL 拒絕寫入或刪除）或正被他程式以不共用寫入或不共用刪除之方式開著、同批中一張之檔案為另一張之上層資料夾者拒收；**無案例清單之證據無法證實其案例結局，預設拒收**——確為非收集模式之舊證據者，API 明給 `legacy:true` 並以 `pathOf` 給路徑（CLI 不提供）；任一標籤不合格即全部不採用。
- 採用之寫入分兩步（2026-12-24 起）：全部檢查通過後，先建立資料夾並把全部截圖複製為標準圖同資料夾之暫名檔（`accept-*.tmp`），此時失敗（無權限建立、磁碟已滿、資料夾准許建立而拒絕刪除等）者刪除本次所建之暫名檔與空資料夾（資料夾拒絕刪除時刪不掉，其路徑列於訊息），既有標準圖一個位元組都不變；全部備妥後才逐一以改名取代。缺標準圖者不取代既有檔：輪到該張時其位置已有檔案者不蓋掉，該張列為未採用。標準圖正被他程式以共用方式（准許他人刪除，如 Node.js 之讀取）開著者照常完成：先把舊標準圖移開（同資料夾之 `<標準圖檔名>.*.tmp`）、新圖就位、再刪除移開者；舊圖刪不掉時仍視為已採用，另印其路徑。**限制**：標準圖於檢查之後才被不准許他人刪除或改名之程式開著、缺標準圖之位置於檢查之後才出現同名檔、或同批兩個缺標準圖之標籤以檢查看不出之寫法（如本機路徑與網路分享路徑）指向同一位置者，輪到該張時失敗：已取代者不回復，訊息列出已採用與未採用之標籤，排除原因後只以未採用之標籤重跑（缺標準圖之位置已有檔案者為證據過期，須先重跑比對）。缺標準圖者之資料夾拒絕刪除時，`--dry-run` 看不出（無檔可測），實際採用於複製暫名檔時整批拒收。採用途中行程被強制結束而留下 `<標準圖檔名>.*.tmp` 者，該檔為舊標準圖，標準圖已不在時改回原名即可。`--dry-run` 只做檢查，不建立任何檔案或資料夾。
- 清單紀錄與證據之對應：以紀錄之完整證據路徑（依其 `cwd` 解析）對應本證據目錄，跨目錄同名（同標籤同毫秒）不混淆；證據目錄被整個搬動時退回以檔名主幹對應，候選不一致即標衝突。
- 相對標準圖路徑之根：預設為案例清單所記比對時之工作目錄（自他目錄執行亦寫回原處）；`--root`（API 之 `root`）明給者以之——多開實例之證據要採用回主樹時給主樹根。
- `--crops` 之並排裁圖排他建立（已存在加 `-N`），永不覆蓋任何既有檔。
- 已知限制：①`--since` 以證據檔名之毫秒時間戳含等號比較——T 須於前一趟結束後才取（前後兩趟重疊時，同一毫秒之舊證據仍會列入）；②證據檔名之保留只排他建立 capture，只剩孤立之 `__diff.png`／`__baseline.png`（證據被部分清除）而同標籤同毫秒再失敗時，該檔會被改寫（1.0.10 即如此，為維持預設行為不變未改）。

### 2.9 有變更才改寫（`E2E_BASELINE_KEEP_SAME=1`；Gitea issue #19 第 2 項）

**預設關閉**；未設時產製端一律寫出、不讀標準圖（同 1.0.10）。啟用時 `runBaselineCase` 之每張寫檔經 `writeBaselineIfChanged`（不經 `runBaselineCase` 之專案可直接呼叫），依序判定：

1. 標準圖不存在 → 寫（`missing`）。
2. **暫時狀態圖**且標準圖已存在 → 不改寫（`transient`）。暫時狀態圖＝畫面只停留短暫、截到之影格取決於時序之狀態（提示訊息滑入中、載入中轉圈、進度條），由專案以 `runBaselineCase({ transient: [圖鍵,...] })` 或 `(lang, 圖鍵) => Boolean` 宣告；要刻意重產者以不設 `KEEP_SAME` 之產製模式配 `--names` 產該張。
3. 以 `compareBuf(當次截圖, 標準圖路徑, ctx)`（比對端覆蓋；未給即當次截圖）與標準圖比：尺寸不同 → 寫（`sizeChanged`）；RGBA 逐像素相同 → 保留（`same`）。
4. `E2E_BASELINE_KEEP_MAXDIFF` 為保留之差異上限：未設＝比對端容差（`runBaselineCase` 之 `maxDiffPixels`，預設 100）；`0`＝只保留 RGBA 逐像素相同者（pixelmatch 計數 0 而 RGBA 不同者照寫，原因 `rgbaDiff(diff=0px)`——threshold 0.1 下均勻之小亮度差不計入計數）；`N`＝pixelmatch（`includeAA:false`，threshold 同比對端）真不同像素數 ≤ N 保留（`same(diff=Npx≤N)`），否則寫（`diff=Npx`）。格式非非負整數即於開瀏覽器前拋錯；`KEEP_SAME` 未設時不讀、不驗。
- 寫出者一律為**當次截圖本身**（不是覆蓋後之影像）；判定一律對正式標準圖路徑，寫出落點仍依 `E2E_BASELINE_OUT_DIR`。
- 與 `createBaselineGate` 併用：`--names` 篩選與 `--write-mode all|missing` 先決，決定要寫者再經本判定；**`--write-mode changed` 之容差判定由本判定取代**（同一覆蓋與 `KEEP_MAXDIFF`；否則 gate 之 100px 會先行保留，使 `KEEP_MAXDIFF=0` 失效），日誌原因為 `changed→keepSame; …`；日誌原因合併（`[write] eng-x (all; diff=150px)`）；保留者印 `[keep] … (same)` 並計入 `out.kept`，亦算已產出（`finalize` 不報未命中）。正常路徑與部分已知缺陷之前段共用同一寫檔迴圈；`compareOnly` 不寫（不經此判定）。
- **兩端同一覆蓋與容差**：比對端覆蓋請改給 `runBaselineCase` 之 `compareBuf`（比對端先以之處理再交 `match`，標準圖不存在時不呼叫），判定即自動同一覆蓋；仍寫在自訂 `match` 內者，判定看不到該覆蓋（會多寫）。`maxDiffPixels`／`threshold` 給定時同為預設 `match` 之容差。**配自訂 `match` 時須明給與之相同之 `maxDiffPixels`（或 `keepMaxDiff`／`E2E_BASELINE_KEEP_MAXDIFF`）**，否則於開瀏覽器前拋錯——套件看不到自訂 `match` 之容差，以預設 100 保留之圖可能在比對端仍失敗。
- 未啟用時同步逐張寫出（不 `await`），寫檔與日誌之時序同 1.0.10。
- 比對端不讀 `KEEP_*`。

### 2.10 埠位移（`E2E_PORT_OFFSET`；Gitea issue #19 第 3 項）

**預設 0**（未設、空字串或 `0` 皆原樣，不驗證、不轉型）。實際埠＝基準埠＋位移（非負整數；格式錯誤、結果超過 65535 即拋錯，不靜默沿用基準埠——沿用即會連到他實例之服務）。

**套件內之組埠處**（全數改讀位移）：`createServiceManager` 之探測 url（預設 `http://<host>:<實際埠>/`）、`probe(svc)` 之 `svc.port`、就緒逾時與日誌、`restart` 之 `killListeners(實際埠)`、`spawn({ args, env, port })` 與 `beforeSpawn({ …, port })` 之 `port`、`portOf(name)`。`port` 與 `portOf` 為**不可列舉屬性**（以解構或 `o.port` 取用；`Object.keys`、JSON、展開皆不含），參數物件與管理器回傳物件之鍵集合與鍵序同 1.0.10。字串 url 之協定預設埠（`http` 80、`https` 443，明寫或省略皆同）視為該埠。`probeHttp(url)`、`killPortListeners(port)`、`listenerPids(port)` 收完整網址／埠，**不另位移**（呼叫端以 `resolveE2ePort` 組成，免重複相加）。

**專案端 setup 須如此宣告基準埠才能受益**：

```js
import createServiceManager from 'w-package-tools-e2e/src/createServiceManager.mjs'
import resolveE2ePort from 'w-package-tools-e2e/src/resolveE2ePort.mjs'

let sm = createServiceManager({
    services: [
        //port 寫基準埠; 服務以收到之 port(實際埠)啟動——命令列參數或環境變數, 不可在服務端寫死
        { name: 'backend', port: 11007, spawn: ({ args, env, port }) => spawn('node', ['srv.mjs', '--port', String(port), ...args], { stdio: 'ignore', env, windowsHide: true }) },
        { name: 'frontend', port: 8080, spawn: ({ port }) => spawn('npx', ['vue-cli-service', 'serve', '--port', String(port)], { stdio: 'ignore', shell: true, windowsHide: true }) },
        //自訂探測網址: 給函數 (port)=>網址; 給字串時其埠須等於基準埠(位移時改為實際埠, 不等即拋錯)
        //{ name: 'api', port: 11005, url: (port) => `http://127.0.0.1:${port}/api/ping`, spawn: ... },
    ],
})
let baseUrl = `http://127.0.0.1:${resolveE2ePort(8080)}` //前端網址、後端網址、設定檔內之埠、killPortListeners(resolveE2ePort(11007)) 一律經此
```

- 設定檔（JSON5 等）內寫死之埠：以 `createTempSettings` 之 overrides 寫入 `resolveE2ePort(基準埠)`；前端 dev server 之 proxy 目標同。
- 實例仍須各自一份資料庫、上傳檔與 `test/_tmp/`（多開臨時實例時整樹複製或另指資料目錄），但不必改任何原始碼。
- 位移後之埠須仍 ≥ 8000 且與他專案錯開（全域技能 role-coder-for-test §5）；位移值由多開之調度方指定（例：100、200），或由自動換埠選定（§2.12）。

### 2.11 分組多開（`runShardedE2e`、`tools/shardE2e.mjs`；2026-11-04）

把一個專案之 e2e 檔分組，各組放進臨時實例同時跑，彙整結果後移除實例。**只跑比對，不寫標準圖**（`E2E_REGEN=1`、`mochaArgs` 含 `--baseline` 即拋錯；`test/pics` 為指回正式專案之 junction）。**專案不使用本工具時一切照舊**；未設 `E2E_PORT_OFFSET` 時既有 API 行為不變。

**前提**：專案已依 §2.10 宣告基準埠（否則多於 1 組即拋錯：未接線時各組都用基準埠，依沿用政策互打而不報錯）。

**設定** `test/tools/e2eShard.json`（可不存在，CLI 參數或 `opt` 覆寫同名欄位；未知之鍵即拋錯）：

| 欄位 | 意思 | 預設 |
|---|---|---|
| `ports` | 基準埠陣列，預檢用。**實跑時必給**；專案確實無服務者明寫 `[]` | — |
| `instances` | 實例數 | 5 |
| `officialOnly` | 只能跑在位移 0 之檔名（畫面或期望值含主機、埠者）；含不存在之檔名即拋錯 | `[]` |
| `together` | 必須同組之檔名陣列之陣列；有交集者合併 | `[]` |
| `durations` | 各檔耗時（分），只用於分組；缺者以已知檔之平均值估算 | `{}` |
| `exclude` | 額外不複製之路徑（相對專案根） | `[]` |
| `portStep` | 各組埠位移間距，沒有占用時第 i 組位移＝i×portStep | 100 |
| `portTries` | 每組最多試幾個位移槽；給 1 即只試組序對應之槽，被占用即拋錯 | 20 |
| `portWaitMs` | 含 `officialOnly` 之第 0 組等待基準埠之上限（毫秒） | 1800000 |

```json
{
    "ports": [11006, 8090],
    "instances": 5,
    "officialOnly": ["e2e-apitest.test.mjs"],
    "exclude": ["user_data"],
    "durations": { "e2e-users.test.mjs": 12.5 }
}
```

**CLI**（於專案根）：`node node_modules/w-package-tools-e2e/tools/shardE2e.mjs [選項]`；選項 `--root`、`--config`、`--plan`、`--ports a,b`、`--instances N`、`--official-only a,b`、`--together "a,b;c,d"`、`--durations <JSON>`、`--exclude a,b`、`--port-step N`、`--port-tries N`、`--port-wait-min 分`、`--mem-per-instance GB`、`--work-dir`、`--out-dir`、`--mocha-args "--timeout 300000"`、`--group-timeout-min`、`--progress-min`、`--tree-sample-ms`、`--update-durations`、`--debug`。`--plan` 只印分組與預估，不取鎖、不建立任何東西、不執行。

**流程與保證**：

1. **分組**（`planE2eShards`）：以 `/^e2e-.*\.test\.mjs$/` 列舉，不靠寫死清單；由大到小放入目前最輕之組；`officialOnly` 固定第 0 組；`together` 不拆開；實例數不超過可分開之單元數。
2. **記憶體守門**：依可用記憶體（`os.freemem()`，每實例預設 1.5 GB）調降並印原因；連 1 個都不夠時仍跑 1 個並警告。
3. **鎖**：`<workDir>/shard.lock` 擋第二個同時執行者；持有者 PID 已死、或 PID 存在而起始時間與鎖檔不完全相同（PID 回收）之鎖可接手；鎖檔沒有真實起始時間（舊格式、或當時取不到行程表）而 PID 存在者視為仍在。更新與釋放只及內容仍為自己所寫之鎖檔：執行中已換為他人之鎖、讀不到或已不存在者，收尾時不刪亦不使流程失敗；仍為自己之鎖而刪不掉（無權限、被占用）者照常回傳結果、不改離開碼，印 `[shard] 警告: 本次之鎖檔刪除失敗(<錯誤碼>)` 與鎖檔路徑，本行程結束後可手動刪除或由下次執行接手；其餘鎖檔仍在者印一行 `[shard] 鎖檔未刪除`，兩者皆保留 `workDir`（核對與刪除之間仍有極短空隙）。執行中暫時寫不成之更新於下次取樣補寫。
4. **清殘留**：接手死鎖時只殺身分已確認之殘留（見下方〈行程身分〉；舊格式鎖檔一律不殺並記警告），再依第 8 點移除上次留下之 `inst<N>`。
5. **配發埠**：每組之每個埠先預約（§2.12，跨行程排他，持有至收尾）再以五種試綁定（`127.0.0.1`、`0.0.0.0`、`::`〔雙棧〕、`::1`、`::`〔`ipv6Only`〕，§2.12）檢查，**不沿用**。沒有占用時第 i 組位移＝i×portStep（同未支援換埠前）；該組之埠被占用或被他人預約時**不殺占用者**，改用下一個空的位移槽（至多 `portTries` 個）並印原因；含 `officialOnly` 之第 0 組畫面含埠，只用位移 0，被占用時等待（至多 `portWaitMs`）。皆未過於建立實例前拋錯並列出占用者（PID 與映像名稱）。
6. **建立實例**：`<專案根>/tmp/e2e-shards/inst<N>/<專案名>`（可改 `workDir`；`workDir`、`outDir` 之相對路徑以專案根解析）。排除 `node_modules`、`.git`、`docs`、`tmp`、`testPending`、`logs`、`sgud`、`test/pics`、`test/_tmp` 與 `exclude`（皆相對專案根）；`node_modules`、`test/pics` 以 junction 指回；來源樹（不含排除項）內另有連結即拋錯列出；實例內建空 `logs`。**`.env` 等只由 OS 複製，工具不讀內容、不印出，隨實例刪除**——`workDir` 請留在 gitignore 範圍內。
7. **執行**：各實例 `E2E_PORT_OFFSET=<配發之位移>`（並帶 `E2E_PORT_HOLD`，組內呼叫 `reserveE2ePorts` 時沿用、不再換埠），`cwd` 為實例根，`node node_modules/mocha/bin/mocha.js --no-parallel <該組檔案> --timeout 180000 --reporter <本套件報告器>`（`mochaArgs` 可調，不可含 `--reporter`、`--parallel`）；隱藏視窗；輸出分寫 `<outDir>/group<i>.log`（執行中直接寫，行程被硬殺仍在）；報告器之輸出同內建 spec，另寫統計 `group<i>.result.json`（每個事件即寫；其 `failures` 於案例失敗當下即含案名、檔名與錯誤訊息 `message`〔至多 4000 字元〕，執行中被中止時仍留有已失敗案例之原因，彙整與 `summary.json` 之格式不含 `message`）；每 5 分印一行進度；每組逾 4 小時（`groupTimeoutMs`）終止。
8. **收尾**（成功、失敗、例外、SIGINT、SIGTERM、SIGBREAK、SIGHUP 皆執行）：樹狀終止存活之子行程、下殺身分已確認之孤兒（〈行程身分〉） → 回驗本次各埠已釋放 → 各實例 `testPending` 搬回正式專案（不覆蓋，撞名加 `-N`）→ 以不跟進連結之方式列出連結、逐一拆除、回驗清單為空且目標完好 → 遞迴刪除並確認已不存在。任一步失敗大聲報錯、不繼續刪除該實例、離開碼非 0。**Windows 之 `taskkill /F`、`child.kill()` 為 TerminateProcess，處理器來不及執行，由下次開跑清除**；真實訊號只有主控台事件。
9. **彙整**：逐組印耗時、通過、失敗、pending 與檔案；最後印 mocha 同格式之 `N passing`、`M failing`、`P pending` 與失敗案例標題。有失敗、未跑完、某組沒有統計、0 案例、mocha 離開碼與統計不符或收尾失敗，`exitCode` 即非 0；收到訊號為 128＋訊號值。回傳值含各組結果與實際耗時。另印可貼回之 `durations`；`--update-durations` 才寫回，預設不改檔。

**行程身分**（不變式：**未經正面確認身分之行程一律不殺**；取樣、收尾、鎖檔殘留清除、仍占埠之監聽者皆同）。Windows 之 PID 會回收（本機實測連起 2516～21080 個短命行程即回收，10～97 秒），已結束之父 PID 仍留在子行程之 `ParentProcessId`，故「父已結束＋ppid 相同＋起始較晚」、「監聽本次埠＋起始晚於開跑」都不足以下殺。可下殺者與紀錄之 `basis`：

| `basis` | 判定 | 為何可信 |
|---|---|---|
| `own-child-handle` | 根：持有之 `child` 尚未 exit，走 `killOwnTree`（`taskkill /F /T`） | 未 exit 前 PID 不會被回收 |
| `identity` | PID 與起始時間皆與存活時之紀錄**完全相同**（容差 0；`CreationDate` 同一行程每次相同） | 同一行程；紀錄只來自行程表，不用 `Date.now()` |
| `chain:<父PID>` | 由身分已確認之存活行程，沿存活父子鏈走到，且起始不早於其父 | 父自起始至今持續持有該 PID，此期間建立且 ppid 為該 PID 者必為其子 |

本行程與其祖先鏈永不下殺，也不經其往下走。取不到行程表一律不殺並記警告。除根以外之下殺不帶 `/T`（子孫已自行走訪、逐筆留紀錄）；Windows 先取 handle 釘住行程、在同一 handle 上比對起始時間才終止，比對與下殺之間 PID 不可能被回收；其他平台逐筆於下殺前重取行程表比對（與 `killPortListeners` 共用同一核對，2026-12-24 起），不符者 `mismatch`、已不在者 `gone`，皆不殺。**不讀其他行程之環境區塊與工作目錄**（可能碰到憑證，又依賴未公開之 PEB 配置），也不取命令列。身分靠取樣：開跑後立即取樣一次，之後每 `treeSampleMs`（預設 10 秒，單次約 0.5 秒）沿存活父子鏈記下子孫。

**紀錄**：每次下殺印一列 `[shard] 下殺 PID <pid> <映像名> 起始 <ISO> 依據 <basis> 階段 <phase> 結果 <result>`，並寫入回傳值與 `summary.json` 之 `kills`（`{pid,image,startMs,start,basis,phase,result}`；`phase` 為 `stop`、`teardown`、`teardown-port`、`stale-lock`；`result` 為 `killed`、`pending`、`gone`、`mismatch`、`error`、`exec-failed`、`tree-kill-requested`）；未下殺者入 `killSkipped`（`reason`：`no-evidence`、`protected`，占埠者帶 `port`；其中多為他人之行程）；`knownCount` 為 `{current,total}`。開跑前之例外若已有下殺，例外帶 `err.kills`，並寫入 `outDir` 之 `summary.json`。

**代價**：未曾被取樣之孤兒（服務起來後、下一次取樣前，其父鏈就斷了）殺不到——占埠者收尾大聲報錯（埠未釋放，列出占用者）、該實例保留、離開碼非 0，手動停掉後重跑工具清除；不占埠也不鎖實例者留在機器上，只有 `killSkipped` 有紀錄。POSIX 路徑只有注入測試，未實機跑過。

**不得多開之流程**（SKILL §1.5）：畫面或期望值含主機與埠者列 `officialOnly`；共用同一真實收件匣者不要在兩個實例同時跑（放在同一組）；未通過首次等價驗證之專案不得以實例結果當標準圖依據（本工具本來就不寫標準圖）。

**切勿**直接遞迴刪除或以 robocopy 鏡像清除 `workDir`：實例內尚有 junction 時會穿過連結刪到正式專案；工具留下之殘留一律重跑工具清除。

### 2.12 自動換埠（`reserveE2ePorts`；2026-11-05）

單開 e2e 被占用時自動換埠，使不同套件可同時跑。**沒有占用時即基準埠，位移環境變數維持未設，埠、行為與標準圖皆與未導入相同。** 不是第二套解析：只把選定之位移寫入 `E2E_PORT_OFFSET`，`resolveE2ePort`、`createServiceManager`、前端 proxy 與子行程照舊由它取得實際埠（§2.10）。

**導入**（`test/tools/e2e-setup.mjs` 最上層，在任何 `resolveE2ePort`、`createServiceManager` 之前；一次宣告本實例全部基準埠）：

```js
import reserveE2ePorts from 'w-package-tools-e2e/src/reserveE2ePorts.mjs'
import resolveE2ePort from 'w-package-tools-e2e/src/resolveE2ePort.mjs'

reserveE2ePorts([11007, 8080]) //被占用時印 [e2e-port] 基準埠 [11007, 8080] → 實際埠 [11107, 8180](位移 100), 並列出占用者
let baseUrl = `http://127.0.0.1:${resolveE2ePort(8080)}`
```

**選定流程**：位移 0、`portStep`、2×`portStep`…逐一試（至多 `maxTries`，預設 20）：①預約該位移之每個埠（登錄目錄內每埠一檔，排他建立，由小到大取）→ ②實際綁定驗證（五種試綁定：`127.0.0.1`、`0.0.0.0`、`::`〔雙棧〕、`::1`、`::`〔`ipv6Only`〕）→ 全部通過才採用，預約持有至行程結束；任一埠被占用或被他人預約即撤回已取得者、換下一個位移。用盡即拋錯（`err.code` 為 `E2E_PORT_EXHAUSTED`，訊息與 `err.blocked` 列出每個埠之占用者）。`opt.avoid` 列專案其他測試寫死之埠（如 `api-` 測試之固定埠），落在其上之位移直接跳過、不計次數。

**試綁定之判讀**（Windows 11 實測，真實行程）：每種占用形式只和**同一形式**之試綁定衝突（占用者綁 `::` 時只有 `::` 失敗，其餘可綁；Node 之 `listen(port)` 未指定位址即綁雙棧 `::`）；雙棧 `::` 與 `ipv6Only` 之 `::`（`listen({ port, host: '::', ipv6Only: true })`）是**兩種形式，互不衝突**（2026-11-05 使用端之回饋 實測：占用者各綁一種，五種試綁定中恰好只有同形式者 `EADDRINUSE`，其餘四種可綁，另一形式亦然），故須**五種**都試：`127.0.0.1`、`0.0.0.0`、`::`（雙棧）、`::1`、`::`（`ipv6Only`）。因此「某一種失敗而其餘可綁」代表確有 socket 占著該形式，不是假占用；`ipv6Only` 之 `::` 失敗時 `err.blocked` 與訊息之位址記為 `::(ipv6Only)`。僅綁定未 `listen` 之 socket 同樣衝突，但查不到監聽者（訊息為「查無監聽者」）。**連線殘留 TIME_WAIT 不影響綁定**：服務結束後留下 1500 條 TIME_WAIT（服務綁 `127.0.0.1`、`::`，客端 IPv4、IPv6）各種位址皆立即可綁，不需等待。本機無 IPv6（`EAFNOSUPPORT`、`EADDRNOTAVAIL`）者，`::`、`::1`、`ipv6Only` 之 `::` 三種不算占用。**殺殘留後等待釋放時偵測失敗**（偵測子行程回傳 `null`）視為**仍忙**，不當成全部可用：保留最後一次成功偵測之結果，等滿 5 秒仍失敗即換下一個位移，訊息寫明「偵測子行程失敗」（`err.blocked` 之 `code` 為 `PROBE_FAILED`）。每個位移之第一次偵測即失敗（殺殘留前，或沒有殘留可殺；如偵測工具壞掉）則照舊警告後照預約結果繼續。

**競爭**：同時開跑者以預約檔排他，不會選到同一組；被預約之埠不做實際綁定（不干擾持有者）。**預約殘留**：持有者已死（PID 不存在，或 PID 存在而起始時間差逾 60 秒＝PID 回收；行程表取不到時視為仍在）即回收；不可讀之預約檔 60 秒內視為仍在。正常結束與 `process.exit` 時自動釋放；`taskkill /F` 者由下次開跑回收。

**占用者一律不殺**（E4）。唯一例外：同一專案（`root` 相同，預設 `process.cwd()`）之殘留預約記有已確認身分之行程時，只依 `identity`、`chain` 下殺這些行程（階段 `stale-reservation`，每筆印 `[e2e-port] 下殺…`），之後回到基準埠。身分由 `createServiceManager` 於服務就緒後背景取樣（`noteOwn`；未用管理器者自行呼叫 `reservation.noteOwn(child)`），寫入預約檔；未曾被取樣者不殺。

**記錄完成之觀察點（`noteOwn` 之回傳；2026-11-27）**：`reservation.noteOwn(child)` 仍於背景取行程表、不阻塞服務就緒，但現回傳 `Promise<{ ok, attempts, reason }>`，於**涵蓋該 child 之那次取樣已寫入預約檔之後**才解開——使用端要確知「記錄已寫入」時 `await` 它，不必輪詢預約檔並設時限。**永不 reject、不同步拋錯**（既有不等待之寫法完全不受影響）。結果：

| `ok` | `reason` | 意義 |
|---|---|---|
| `true` | `recorded` | child 存活，其身分（PID、真實起始時間）與子孫已寫入預約檔（屬本持有鏈之預約檔至少一個寫成；下次開跑回收殘留預約時取各檔 `known` 之聯集）。`basePorts` 為空時無預約檔可寫，只記於記憶體（`killOwnListeners` 仍依它），亦回 `recorded` |
| `false` | `invalid-child` | child 無效（`null`、無 `pid`…），未取樣（`attempts` 為 0），回傳已解開之 Promise |
| `false` | `child-exited` | 取樣時 child 已結束，不記 |
| `false` | `not-in-table` | child 存活而行程表無其列（剛結束或剛起），不記 |
| `false` | `no-reservation` | 屬本持有鏈之預約檔一個都沒寫成：已 `release`（檔不存在）或不屬本持有鏈（`pinned` 而埠被他人預約）；不寫入、不重建、不動他人之檔 |
| `false` | `table-failed`／`table-timeout`／`write-failed`／`sample-error` | 前三者為暫時性、重試用盡仍失敗：行程表查詢回 `null`（或拋錯、回非陣列、`async` 函數拒絕）／單次查詢逾 `noteTimeoutMs`／寫預約檔失敗（寫入拋錯，如防毒掃描占用；或預約檔存在而讀不出）；`sample-error` 為取樣內部拋錯（非暫時性，不重試）。行程表查不到、逾時、解析不出時預約檔一字不動；多埠時 `write-failed` 前已寫成之檔不回復 |

**有界重試**：行程表查不到、逾時、寫檔失敗屬暫時性（系統忙碌），`noteOwn` 每輪最多嘗試 `noteTries` 次（預設 3，同就緒核對之 `OWNER_TRIES`），失敗後隔 `noteRetryMs`（預設 1000，同 `ownerRetryMs`）再試；單次查詢上限 `noteTimeoutMs`（預設 `PORT_QUERY_TIMEOUT_MS`＝60000；預設實作逾時即終止其查詢指令）；用盡即 `ok:false` 如實告知，**不是掩蓋**——最壞情形約需 `noteTries×noteTimeoutMs＋(noteTries-1)×noteRetryMs`；三者皆為 `reserveE2ePorts` 之選項（K3：非預期值改用預設；`noteRetryMs` 可為 0）。**合併取樣**：取樣進行中再呼叫者排入下一輪（不重疊；重試期間才呼叫者亦排入下一輪，其等待上限自下一輪起算），其 Promise 須等涵蓋自己之那次取樣寫入後才解開，不被較早開始之取樣提前了結。Promise 之計時器與背景查詢（含預設實作之逾時計時器與查詢行程）皆不阻擋行程結束（行程若無其他事物保持事件迴圈，等待中之 Promise 不會使行程留著；`test/api-reserveE2ePorts.test.mjs` `[RA12]`、`[RA13]`）。

**觀察回調**（`opt.onTrace`，同步、凍結、拋錯忽略）：`note-attempt`（取樣一次；`attempt`、`ok`、`reason`〔失敗原因或 `null`〕、`count`〔本輪涵蓋之呼叫數〕）、`noted`（`pid`、`attempts`）、`note-failed`（`pid`、`attempts`、`reason`）。每個 `noteOwn` 呼叫恰有一個 `noted` 或 `note-failed`，於其 Promise 解開之前同步發出。`createServiceManager` 於服務就緒後不等待取樣，完成時以其 `onTrace` 之 `own-noted`（`service`、`port`、`pid`、`ok`、`attempts`、`reason`）告知。測試以 `opt.tableAsync`（`(cb, ctx) => void`，`cb(table|null)`，`ctx` 為 `{ timeoutMs }`；同 `opt.probe`、`opt.exec` 為正式注入點）注入行程表，不碰真實行程表。

**與 `E2E_PORT_OFFSET`、多開之關係**：

| 情形 | 行為 | 回傳之 `source` |
|---|---|---|
| 未設 | 自動選定，寫入 `E2E_PORT_HOLD` 與（位移非 0 時）`E2E_PORT_OFFSET` | `auto` |
| 已設（手動；含 `E2E_PORT_OFFSET=0`） | **不換埠**，只預約與告警；`0` 即明確要求基準埠與沿用政策之逃生口（開發中之服務沿用即用此） | `pinned` |
| 上層已保留（`E2E_PORT_HOLD`；逐檔 runner 之子行程、`runShardedE2e` 之各組） | 沿用上層之位移，不偵測、不預約 | `inherited` |

多開由工具指定位移，工具配發時走同一套預約（§2.11 第 5 點），故單開選不到多開之埠，多開也避開單開已保留之埠；多開未持有之 `ports` 外之埠不受此保護（§2.11〈ports 須列全〉）。

**綁定被搶走**（偵測與綁定之間被未導入者占走）：`createServiceManager` 發現保留後埠已有回應且尚未啟動過，拋錯寫明占用者，**不沿用、不下殺**（重跑即重選）；spawn 之後才被占走者由就緒核對擋下（§2.4）；服務於就緒前結束立即拋錯，不等到逾時。

**vue-cli 靜默改埠**：`vue-cli-service serve --port N` 之 `--port` 只是 portfinder 之起點，埠被占走會靜默改用下一個，不報錯；帶 `--port` 擋不住，修前管理器還會把占用者之回應當成已就緒。現由就緒核對擋下（`E2E_PORT_NOT_OWN`），使用端不必再自行以輸出核對實際埠。

**行程內自行監聽者**（靜態站、假伺服器）：**優先 `listen(0)`**，由作業系統配發，不必保留也不會撞；只有埠不能任意（畫面或設定含埠、對外約定之埠）才用 `applyEnv:false` 取獨立保留，綁定遇 `EADDRINUSE` 呼叫 `reselect()` 換下一個位移：

```js
let r = reserveE2ePorts([8136], { applyEnv: false })
while (true) {
    try {
        await listen(r.portOf(8136))
        break
    }
    catch (err) {
        if (err.code !== 'EADDRINUSE') throw err
        r.reselect('EADDRINUSE') //次數與選定共用上限, 用盡即拋錯(訊息與 err.trigger 含觸發本次重選之埠與占用者, 不必自行補)
    }
}
```

`applyEnv:true`（預設）之位移已被常數取用後不可重選（常數已過期）；管理器因此不自動重選。

**已導入時 `createServiceManager` 之差異**：①保留後被占用不沿用；②`restart` 要殺非自建之監聽者時（`killForeignOnRestart`），改走 `reservation.killOwnListeners(port)`，只殺身分已確認屬本實例者，其餘拋錯寫明占用者；③服務就緒前結束即拋錯；④就緒逾時之訊息寫明該埠之占用者（非 HTTP 之占用者使探測一直不通時查得到是誰）。就緒核對與 `restart` 查不到即拋錯不分是否導入（§2.4）。

**畫面含埠之流程**（規格 E7；全綠不能證明畫面不含埠：差異可能低於容差，實測見 `test/e2e-portInImage.test.mjs` `[PI1]`）。使用端依下表擇一：

| 作法 | 怎麼做 | 何時選 |
|---|---|---|
| **比對端覆蓋**（首選） | `runBaselineCase` 之 `compareBuf` 以 `overlayRegions` 把含埠之矩形換成標準圖同座標內容（與截圖同一畫面狀態下量，涵蓋到行尾），被覆蓋之值另以語意斷言驗為實際埠；標準圖不動 | 含埠之處是畫面一小段、位置固定，且該流程要能併行 |
| **只能在基準埠跑** | `reserveE2ePorts(ports, { baseOnly: true })`：被占用時**等待**（至多 `waitTimeoutMs`，預設 30 分）不換埠，逾時拋 `E2E_PORT_BASE_BUSY`；多開時列 `officialOnly`；流程開頭 `assertE2eBasePort('流程名')` 防止跑到位移實例 | 含埠之處多或散、難以量測，或期望值含埠而不便改；代價是同機同基準埠者要排隊 |

```js
//比對端覆蓋
await runBaselineCase({
    //…
    compareBuf: async (buf, baselinePath) => {
        let box = await page.locator('#url').boundingBox()
        return overlayRegions(buf, [{ x: box.x - 3, y: box.y - 3, w: box.width + 40, h: box.height + 6 }], fs.readFileSync(baselinePath))
    },
})
assert.strictEqual(await page.textContent('#url'), `http://127.0.0.1:${resolveE2ePort(8080)}/?view=user`) //被覆蓋之值另以語意斷言驗
```

**各套件要改哪裡**：

1. `test/tools/e2e-setup.mjs` 最上層呼叫 `reserveE2ePorts(本實例全部基準埠)`；`opt.avoid` 列同套件 `api-`、`unit-` 測試寫死之埠。
2. 前端、後端、redirect、CORS、種子內網址、設定檔之埠一律由 `resolveE2ePort` 衍生；`Grep "localhost:|127\.0\.0\.1:" test/` 逐筆確認（§2.10）。`vue-cli-service serve` 要帶 `--port <實際埠>`（只是起點，被占走時之靜默改埠由就緒核對擋下，§2.4）。
3. 逐檔 runner（`run-e2e-isolated.mjs`）於最上層先呼叫一次，子行程之 mocha 繼承保留；其 `killPortListeners(埠)` 改為 `reservation.killOwnListeners(埠)`（回傳形狀相容 `{pids,killed}`，多 `skipped`）。
4. 不用 `createServiceManager` 者：自建之服務就緒後呼叫 `reservation.noteOwn(child)`（需確知記錄已寫入時 `await` 其回傳，見上〈記錄完成之觀察點〉）；被占用即拋錯之檢查可移除。
5. 畫面含埠者依上表處理；`test/tools/e2eShard.json` 之 `officialOnly` 改為覆蓋者可移出。
6. 實測（規格 §3）：①人為占用基準埠，e2e 全綠且占用者無恙；②兩個套件同時跑全綠；③沒有占用時，標準圖比對結果與導入前相同。

**限制**：只防已導入者之間互撞與偵測當下之占用者；未導入者（含非 e2e 測試寫死之埠）在保留之後才綁定者，由管理器大聲報錯（§2.4 就緒核對），不自動處理（規格 E8 另案）。登錄目錄在使用者家目錄（不是暫存目錄：`TEMP` 可能因工作階段不同而不同，就看不到彼此之預約）；持有者 PID 判定只用於回收預約，不用於下殺。同一行程內多個管理器管同一埠時，第二個會把第一個啟動之服務當成他人（一個實例一個管理器）。POSIX 只有注入測試。

### 2.13 測試不連 CDN（`createCdnLocal`；2026-11-25）

測試載入之外部函式庫（CDN 之 script、stylesheet、ESM chunk）與 Node 端 `fetch` 之外部網址，改由本地副本供應；清單以外之外部請求一律中止並使測試失敗。對應全域技能 role-coder-for-test 之「測試不連外部 CDN」要求（外網不穩時測試大量轉紅，且測到之內容隨 CDN 改版而飄）。**不改產品程式**（`src/`），產品之預設行為與輸出不變；使用端只在測試端接線。需求出處：使用端（Gitea 另案）。

| 要求 | 實作 |
|---|---|
| 依清單取得外部函式庫一次 | 清單 `{ schema: 1, files: { 網址: { sha256, size, type? } } }`（`loadCdnManifest`；網址可含查詢、不含 `#`；`type` 為選填之 content-type，供副檔名無法判定內容類型之網址〔無副檔名、僅有查詢〕使用，由產生器依伺服器回應記下，未給時依副檔名判定）；清單之鍵與請求網址一律先依 WHATWG URL 正規化再比對（大小寫主機、預設埠、前後空白不影響）；`ensure()` 缺什麼取什麼；同內容（sha256 相同）之多個網址只取一次 |
| 校驗 | wsemi `fsDownloadFileVerify`（暫存檔、sha256 與大小校驗、原子更名）；不符即拒收（`E_HASH_MISMATCH`），不留未驗證之檔；快取內之檔每次就緒前重算 sha256，損毀者只重取該檔；下載後之回驗自磁碟全部重算（`E_CDN_VERIFY`） |
| 內容定址快取 | `<cacheDir>/<sha256>`（預設 `test/_cache/cdn`，相對 `process.cwd()`；**使用端須自行列入 `.gitignore` 與 `.npmignore`**）；每次下載追加一列到 `<cacheDir>/downloads.jsonl`（只下載一次之證據） |
| 跨行程只下載一次 | `<cacheDir>/.lock` 資料夾鎖（`createDirLock`）：多個 worker 同時首次取得時只有一個行程下載，其餘輪詢等候後直接採用其成果；殘留鎖（確認持有者行程不存在，或心跳逾 `staleMs`）由等候者原子回收並核對 token；持鎖後先清除逾 `staleMs` 之殘留暫存檔（`.part`）與墓碑資料夾 |
| 頁面導到本地副本 | `routeBrowser(browser)`：其 `newContext`／`newPage` 建立之 context 與已存在之 context 皆掛涵蓋全部網址之路由；清單內之網址以本地副本回應（`content-type`、CORS），清單外之 http(s) 中止（`blockedbyclient`）並記錄，ws(s) 以 `routeWebSocket` 關閉並記錄；也可直接傳 context 或 page（回傳其 context）；掛失敗者還原包裝與標記，可重試；對同一目標並行呼叫者共用同一次掛接、成敗相同；`isRouted(target)` 供使用端之啟動出口斷言「沒有漏接」，於掛接完成後才為 `true`；`lookup(url)` 回傳清單項目之凍結副本 |
| Node 端 `fetch` | `patchFetch()` 覆寫全域 `fetch`：http(s) 網址（依 fetch 自己之規則正規化：`' https://…'`、`'ht\ttps://…'`、主機大小寫皆不能繞過判定）只回本地副本，清單外拋 `E_CDN_EXTERNAL` 並記錄，清單內而本地副本不可用拋 `E_CDN_UNAVAILABLE`；回傳還原函數（可重複呼叫；被他人包在其上而無法還原時改為直通） |
| 表外一律拋錯 | 違規記錄於實例；`browser.close()`（`routeBrowser(browser)`）與直接傳入之 `context.close()` 於關閉後有違規即拋 `E_CDN_EXTERNAL`（`failOnClose:false` 可關）；`violationMark()` 於測試前取標記、`assertNoViolation(mark)` 於測試後斷言「自標記起無新增違規」（涵蓋 `close()` 未被呼叫或其錯誤被呼叫端吞掉者）；**route 攔不到者另由 context 之兩個事件觀察者揭露**——`request`：清單外且非放行者（放行之回送位址回 3xx 導向外部、使用端於 `routeBrowser` 之後才註冊之 `route` 以 `continue()` 放走者）；`requestfinished`（2026-11-25 起）：**清單內之網址**之請求完成而不是由本地副本供應者（被使用端之 `route` `continue()` 放走而直達來源、自行 `fulfill` 或 `fetch()` 後轉供、重新導向至清單內網址之後續請求），理由為「未由本地副本供應」——連網時頁面照常載入、測試照過，過去只有斷網才紅——只記錄、來不及中止，測試仍因違規而失敗 |
| 本機檔來源與空腳本 | `opt.sources`（`{ 網址: 本機檔路徑 }`）：清單內之網址改取自本機檔而不下載；**本機檔照清單之 sha256 與大小校驗後才入快取**（邊讀邊算，不符即拒收並清暫存檔，`E_CDN_SOURCE`，`err.reason` 為 `missing`〔缺檔〕、`not-file`、`unreadable`〔無法讀取：權限、占用〕、`size-mismatch`、`sha256-mismatch`、`cache-write`〔寫入快取失敗，不是來源檔之問題，原錯誤置於 `err.cause`〕；不改走下載、訊息不含路徑與 sha256）；快取已備妥者不讀本機檔，快取損毀時自本機檔重補；有本機來源者離線照常補齊；`stats().sourced` 計入。`opt.stubs`（網址字串或 `{ url, type }` 之陣列）：未釘版、測試不需其內容之外部腳本以 0 位元組之空內容供應並併入有效清單（`stats().files`、`stubs` 計入；網址已在清單內者須同為空檔，否則拋錯）——不必再預置快取檔並手補清單 |
| 啟動出口接線 | **首選（w-playwright 1.0.6 起）：`cdn.install({ wpw })`**——一行安裝（`wpw` 為 `import wpw from 'w-playwright'`，由呼叫端注入；回傳還原函數，於 `after` 呼叫；選項與冪等、暫停見下一列〈安裝輔助〉）；其底層即 w-playwright 之啟動後鉤子，手寫形式 `wpw.onBrowserCreated((t) => cdn.routeBrowser(t))` 仍可用（只掛鉤子、不含補 fetch、失敗撤回與重複呼叫之處理）。鉤子套在「最終回傳給呼叫端之瀏覽器」上（`Browser` 或 `launchChromiumPersistent` 之持久 `BrowserContext`，`routeBrowser` 皆接受），與 `setBrowserTypeForTest`（替換、非疊放）**正交**：不論各處如何啟動，**含使用端自設之 `setBrowserTypeForTest` 替身內直接 `next()`**，皆已掛路由，不必再於各替身內包 `routeLaunch`（經真瀏覽器：`[CE16c]`）；鉤子失敗（`routeBrowser` 拋錯）時 w-playwright 先關閉該瀏覽器再 reject `E_LAUNCH_HOOK`（固定詞彙，原錯誤只交其 `funLog`）。**注意**：鉤子套在替身之**回傳值**上，替身若回傳非 Playwright 物件（測試用假瀏覽器，如驗啟動接線之 `{ stub: true }`），`routeBrowser` 拋 `E_CDN_ARG`、啟動 reject `E_LAUNCH_HOOK`——於載入時即全域掛鉤子者，以假物件替身驗接線之測試須先還原鉤子（或只在需要路由之 `describe` 內才掛）。**不依 w-playwright 之選項**（`createCdnLocal` 系列只依 wsemi、不依賴 w-playwright，故可獨立抽出；`unit-launchBudget` `[LH04]`）：`routeLaunch(next, ...args)`：呼叫 `next(...args)` 啟動瀏覽器，啟動後掛 `routeBrowser` 並以 `isRouted` 斷言已掛，**掛失敗時先關閉已啟動之瀏覽器再拋原錯誤**（啟動函數之替身內拋出之錯誤常被改寫為固定訊息而隱藏原因，故失敗時先把原因〔經遮蔽〕印到 stderr）；`useMocha({ install })`：於 `describe` 內註冊 `before`（`this.timeout(hookTimeoutMs)` ＋ `ensure()`，並於取得之後呼叫 `install(routeLaunch)`，其回傳之函數於 `after` 還原）、`beforeEach`／`afterEach`（每案前取標記、案後斷言無新增違規） |
| 安裝輔助（`install`、`suspendInstall`、`stats().routed`；第三輪新增，純加法） | **`install(opt)`**（同步，回傳還原函數）：`opt.wpw` 必給——具函數 `onBrowserCreated` 之物件（`import wpw from 'w-playwright'`；本模組不匯入 w-playwright，故仍只依 wsemi、可獨立抽出），無效（缺、非物件、`onBrowserCreated` 非函數、存取器拋錯）或 `opt` 非一般物件即拋 `E_CDN_ARG`，不靜默略過鉤子；`opt.patchFetch`（布林，預設 `false`）為 `true` 時另呼叫 `patchFetch()`；`opt.failOnClose`（布林，預設 `true`）傳給 `routeBrowser`；二者非布林值視為未給。先掛鉤子、後補 fetch；補 fetch 拋錯時撤回鉤子、回到未安裝並照拋原錯誤（可重試）。鉤子內 `await routeBrowser(target, { failOnClose })` 後以 `isRouted` 斷言，失敗之處置與 `routeLaunch` 同一份（發 `route-launch-failed` 事件、遮蔽後之原因印到 stderr〔前綴 `createCdnLocal.install`〕、原錯誤照拋），鉤子不關閉瀏覽器（由 w-playwright 先關再 reject `E_LAUNCH_HOOK`）。**冪等**：已安裝時以相同之 `wpw`、`patchFetch`、`failOnClose` 再呼叫回傳同一個還原函數，任一不同拋 `E_CDN_ARG` 且不動既有安裝；還原函數重複呼叫無作用，還原後可再 `install`，舊還原函數對其後之新安裝無作用。**同一行程內只容許一個 `createCdnLocal` 實例處於安裝狀態**（模組層狀態；否則同一瀏覽器被兩個實例各包一層，違規記到錯的實例）：另一實例已安裝時 `install` 拋 `E_CDN_ARG`，還原或暫停時釋出。**`suspendInstall(fn)`**（async）：於 `fn` 執行期間撤回本實例之安裝（鉤子與 fetch 補丁），`fn` 結束（含拋錯）後以原選項復裝，回傳 `fn` 之結果或照拋其錯誤；未安裝、`fn` 非函數、已在暫停中（巢狀或並行）拋 `E_CDN_ARG` 且不動任何狀態；暫停期間 `install` 拋 `E_CDN_ARG`；暫停期間呼叫還原函數者 `fn` 結束後不復裝；復裝失敗（例如 `fn` 內另一實例仍安裝著）拋錯並回到未安裝，`fn` 自身亦拋錯者以 `fn` 之錯誤為準，復裝之失敗印到 stderr（不置於 `cause`）。**`stats()`** 增 `routed: { calls, attached, repeated, failed }`（`calls` 為目標有效之 `routeBrowser` 呼叫數，含經 `install` 與 `routeLaunch` 者；`attached` 新掛成功、`repeated` 對已掛之目標再呼叫、`failed` 掛失敗；全部完成後 `calls ＝ attached ＋ repeated ＋ failed`）與 `installed`（本實例是否處於安裝狀態，暫停期間為 `false`）。mocha：`cdn.useMocha({ install: () => cdn.install({ wpw }) })`（`useMocha` 之 `install` 收 `routeLaunch` 而不使用它；無新增選項）；巢狀 `describe` 可各自呼叫：沿用已完成之安裝者（外層 `describe` 或他處所裝）其 `after` 不撤回，由安裝者自己還原（`[IN37]`）；自行以 `before`／`after` 接線者，因相同選項取得的是同一個還原函數、任一處呼叫即全部撤回，只由最先安裝處還原。經真 w-playwright 與真瀏覽器：`[CE19]`；假瀏覽器：`[IN34]`；全部規則 `[IN01]`～`[IN37]`、狀態組合表 `[IN31]` |
| 時限對齊 | 預設下載預算 15 分鐘（`budgetMs`）、單檔 120 秒（`fileTimeoutMs`）、殘留判定 150 秒、等候上限 17.5 分鐘（預算 ＋ 單檔上限 ＋ 30 秒收尾餘裕）；`before` 取得點須掛 `this.timeout(cdn.hookTimeoutMs)`（預設 35.5 分鐘 ＝ 等候上限 ＋ 接手為持鎖者之預算 ＋ 單檔上限 ＋ 1 分鐘），不沿用 mocha 全域之 180 秒；常數具名匯出。**同一個 `before` 還要啟動瀏覽器（可能遇首次瀏覽器安裝）者**：啟動之建議時限為 `LAUNCH_HOOK_TIMEOUT_MS`（自 w-playwright 轉出，`launchBrowser.mjs` 具名匯出，目前約 19.2 分鐘）；串行（先 `await cdn.ensure()` 再啟動）兩段最壞時間相加，掛 `this.timeout(cdn.hookTimeoutMs + LAUNCH_HOOK_TIMEOUT_MS)`（約 54.7 分鐘），`Promise.all` 並行者取較大者，分在兩個 `before` 者各掛各自之時限（細節見〈Installation〉之〈瀏覽器之取得與啟動〉第 7 點）；`createCdnLocal` 本身不依賴 w-playwright，故不內建此常數 |

**放行**：回送位址（`localhost`、`*.localhost`、`127.x.x.x`、`[::1]`）之請求不屬外部請求，原樣放行（`route.fallback()`，故使用端先註冊之 `route` 照常生效；頁面多由本機伺服器提供，不放行則連頁面本身都載不進）；`allow` 明列額外放行者（RegExp，須自行錨定完整網址；或函數，**須恰回傳 `true` 才放行**——async 函數回傳之 Promise、回傳 `'yes'` 等真值、拋錯皆不放行）。`data:`、`blob:`、`file:`、`about:` 等非網路請求不處理。**清單內者優先於放行**（清單列了回送位址之網址時由本地副本回應）。

**`allowLoopback`（選用；預設放行任何回送位址之任何埠）**：預設放行是為了「頁面由本機伺服器提供」之常見情形，代價是頁面誤連本機其他服務時不會被記違規。依「預設拒絕」之原則，**頁面皆為 `setContent`、不連本機服務者請設 `allowLoopback:false`**（回送位址亦視為外部；需要者以 `allow` 明列）；**頁面由本機伺服器提供者請改給 `loopbackPorts: [埠…]` 只放行該些埠**（HTTP 與 ws 同一判定；網址未寫埠者依協定之預設埠：http、ws 為 80，https、wss 為 443；其餘回送位址之請求視為外部）。兩者同時給時：**`loopbackPorts` 優先**（給了者以它為準，不再看 `allowLoopback` 之「全放行」；`[]` 即不放行任何回送位址；`allow` 明列者仍另放行，取聯集）；明確給 `allowLoopback:false` 又給非空之 `loopbackPorts` 為互相矛盾，拋 `E_CDN_ARG`（不靜默擇一）；給 `allowLoopback:true` 與 `loopbackPorts` 不矛盾（仍只放行列入之埠）。`loopbackPorts` 須於啟動測試伺服器、確知埠之後才建立實例（埠自動換位之專案，其基準埠經 `reserveE2ePorts` 保留後之實際埠，見 §2.12）。

**警示：本套件之 `launchBrowser` 不掛本地副本之路由。** `launchBrowser`（及 `launchChromium` 之後繼者）只負責以確定性旗標組啟動瀏覽器，不認得 `createCdnLocal`；直接用它開出來之瀏覽器**其外部請求不被攔也不被記錄**（等於漏接，限制⑥）。須於每個啟動瀏覽器之處掛路由：**首選於測試共用處一行 `cdn.install({ wpw })`**（涵蓋全部經 w-playwright 啟動者，含 `launchBrowser`；見下〈用法〉）；不依 w-playwright 者改走 `cdn.routeLaunch(() => launchBrowser())`（或啟動後自行 `cdn.routeBrowser(browser)`）；皆以 `cdn.isRouted(browser)` 斷言。

**用法**：

```js
import wpw from 'w-playwright'
import createCdnLocal from 'w-package-tools-e2e/src/createCdnLocal.mjs'
import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'

let cdn = createCdnLocal({ manifest: './test/tools/cdn.manifest.json' }) //cacheDir 預設 test/_cache/cdn
cdn.patchFetch() //Node 端 fetch(測試檔載入時一次)

describe('demo', function() {
    cdn.useMocha() //before 取得(時限對齊下載預算)、每案前後夾 violationMark／assertNoViolation(自標記起有清單外之外部請求即失敗)
    let restore = null
    before(function() {
        restore = cdn.install({ wpw }) //首選: 一行; 其後任何經 w-playwright 啟動之瀏覽器(launchBrowser、使用端自設 setBrowserTypeForTest 之替身亦然)皆已掛路由; Node 端 fetch 一併攔則加 patchFetch: true
    })
    after(function() {
        restore() //撤回這一次安裝; 重複呼叫無作用
    })
    it('page', async function() {
        let browser = await launchBrowser() //已經鉤子掛路由(可 assert.ok(cdn.isRouted(browser)))
        let page = await browser.newPage()
        await page.setContent('<script src="https://cdn.example.com/lib@1.0.0/lib.min.js"></script>')
        await browser.close() //有違規則於關閉後拋 E_CDN_EXTERNAL
    })
})

//mocha 合為一行(取得、安裝、還原、每案前後之違規斷言): 無新增選項, install 回呼收 routeLaunch 而不使用它
describe('demo (mocha form)', function() {
    cdn.useMocha({ install: () => cdn.install({ wpw }) }) //before: ensure 後安裝; after: 還原(巢狀 describe 可各自呼叫, 內層不撤回外層之安裝)
    it('page', async function() {
        let browser = await launchBrowser()
        await browser.close()
    })
})

//不依 w-playwright 之鉤子者(createCdnLocal 系列只依 wsemi): 改以 routeLaunch 取代上列 before／after 與 launchBrowser() 之直接呼叫
//    let browser = await cdn.routeLaunch(() => launchBrowser()) //啟動後掛路由並斷言已掛; 掛失敗時先關閉瀏覽器再拋
```

**不啟動 Chrome 驗證「鉤子已掛」（假瀏覽器）**：`routeBrowser` 只認 Playwright 之 browser（有函數 `newContext` 與 `contexts`）或 context（有函數 `route` 與 `newPage`），故驗接線時以只有 `newContext`、`newPage`、`contexts`、`close` 四個成員之假物件經 `wpw.setBrowserTypeForTest` 之替身回傳即可（經真 w-playwright 之接縫，本庫 `[IN34]`）。**注意時機**：鉤子套在「最終回傳給呼叫端之瀏覽器」上，替身內（含替身內 `next()` 之結果）取得之瀏覽器**此刻尚未掛**，只在啟動函數（`launchBrowser()`）回傳之後才斷言 `isRouted`——在替身內斷言會把「尚未套鉤子」誤判為漏接。

```js
import assert from 'assert'
import wpw from 'w-playwright'
import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'

let fake = { newContext: async () => ({}), newPage: async () => ({}), contexts: () => [], close: async () => {} }
let restoreFake = wpw.setBrowserTypeForTest({ launch: () => fake }) //替身回傳假瀏覽器, 不啟動 Chrome(替身內 cdn.isRouted(fake) 尚為 false)
let restore = cdn.install({ wpw })
try {
    let browser = await launchBrowser() //回傳之前鉤子已套上
    assert.strictEqual(cdn.isRouted(browser), true) //啟動函數回傳之後才斷言
    assert.strictEqual(cdn.stats().routed.attached, 1)
}
finally {
    restore()
    restoreFake()
}
```

**暫停安裝（`suspendInstall`）**：同一行程只容許一個實例處於安裝狀態（模組層狀態），而下列兩種需求須在安裝期間暫時讓出——①由**第二個實例**接管同一個程序內之瀏覽器（例如驗另一份清單、負向對照之獨立實例）；②啟動一個**完全不經路由**之瀏覽器（例如驗產品本身之外部請求行為）。`suspendInstall(fn)` 於 `fn` 執行期間撤回本實例之鉤子與 fetch 補丁，`fn` 結束（含拋錯）後以原選項復裝：

```js
let restore = cdn.install({ wpw, patchFetch: true })

//①第二個實例接管（fn 內裝、fn 結束前須還原，否則復裝時因另一實例仍安裝而拋 E_CDN_ARG）
await cdn.suspendInstall(async () => {
    let other = createCdnLocal({ manifest: './test/tools/other.manifest.json' })
    let restoreOther = other.install({ wpw })
    try {
        let browser = await launchBrowser() //只經 other 掛路由
        await browser.close()
    }
    finally {
        restoreOther()
    }
})

//②暫時啟動一個不經路由之瀏覽器
let raw = await cdn.suspendInstall(async () => launchBrowser()) //暫停期間之啟動者未掛, 回傳 fn 之結果
assert.strictEqual(cdn.isRouted(raw), false)
assert.strictEqual(cdn.stats().installed, true) //fn 結束後已復裝
```

暫停期間 `stats().installed` 為 `false`、`install` 拋 `E_CDN_ARG`；不可巢狀或並行（拋 `E_CDN_ARG`）。復裝時鉤子重新註冊於 w-playwright 鉤子清單之末（註冊次序即執行次序）；w-playwright 於啟動當下取鉤子清單之快照，暫停或還原**前已開始**之啟動仍依其快照。若使用端在 `install({ patchFetch: true })` 之前已自行呼叫 `patchFetch()`，`patchFetch` 對同一實例冪等（同一個補丁），`install` 之還原亦會撤回該補丁。

**由手寫接線改用 `install`（四個使用端之接線，去識別）**：下列四種手寫接線各約 25 行（掛鉤子、選配補 fetch、任一步失敗全部撤回、重複呼叫不重複掛、可還原、可暫時移除、自建啟動計數），皆可由 `install`、`suspendInstall` 與 `stats()` 取代；其中使用端甲需 `patchFetch: true`（Node 端 `fetch` 亦須攔），使用端丁需 `failOnClose: false`（違規改由每案之 `assertNoViolation` 斷言，不於 `browser.close()` 時拋出）。

| 使用端 | 手寫（約 25 行） | 改後 |
|---|---|---|
| 甲：測試共用橋接檔之 `installCdn()`（行程內只裝一次、可還原後重裝） | 自存 `installed`、`restoreAll` 旗標；`const restoreHook = wpw.onBrowserCreated((t) => cdn.routeBrowser(t))`；`try { restoreFetch = cdn.patchFetch() } catch { restoreHook(); throw }`；自寫 `restore`（核對 `restoreAll !== restore` 才作用）與「兩者皆成功才設旗標」（25 行） | `export const installCdn = () => cdn.install({ wpw, patchFetch: true })`（重複呼叫回傳同一還原函數；還原後再呼叫即重裝；補 fetch 失敗自動撤回鉤子）；**`patchFetch: true` 之唯一使用端** |
| 乙：單一啟動出口之鉤子 ＋ 自建計數 ＋ 暫時移除（44 行：`routeCreated`、`installHook`、`hookInstalled`、`withoutHook`、`launchCount`） | 鉤子函數內 `try { await cdn.routeBrowser(t); assert.ok(cdn.isRouted(t)) } catch { console.error(…); throw }`；`nLaunch++` 計數；`withoutHook(fn)` 自寫還原、置 `null`、`finally` 復掛，且不可巢狀（內層以斷言擋） | `cdn.install({ wpw })`；`const launchCount = () => cdn.stats().routed.attached`；`const hookInstalled = () => cdn.stats().installed`；`const withoutHook = (fn) => cdn.suspendInstall(fn)`（巢狀、並行、未安裝皆拋 `E_CDN_ARG`，不動狀態；獨立實例案於 `fn` 內自行安裝並還原） |
| 丙：mocha 共用層之 `useCdnLocal(opt)` | `before`（`ensure` 後註冊鉤子）、`after`（還原並置 `null`）、`guard` 之 `beforeEach`／`afterEach`（24 行） | `const useCdnLocal = (opt) => cdn.useMocha({ guard: !(opt && opt.guard === false), install: () => cdn.install({ wpw }) })` |
| 丁：e2e 橋接檔之啟動後鉤子（模組頂層註冊、不還原） | 鉤子函數 `routeCreatedBrowser(target) { seedStubs(); return cdn.routeBrowser(target, { failOnClose: false }) }` ＋ `wpw.onBrowserCreated(routeCreatedBrowser)`（約 12 行含註解） | `seedStubs()` 改於載入時先呼叫一次（或改用既有之 `opt.stubs`，連同自建清單之空腳本項目一併可刪）；`cdn.install({ wpw, failOnClose: false })`；**`failOnClose: false` 之唯一使用端** |

合計約 105 行手寫接線可由約 10 行取代（暫停範例①之第二實例接管見 `[IN36]`）；四個使用端之測試皆只讀 `stats()` 之個別鍵（`served.browser`、`served.fetch`、`files`、`ready`），**無人對整個 `stats()` 做 `deepStrictEqual`**，故 `stats()` 增鍵不影響它們。

**橋接檔範本**（放 `test/tools/cdn.mjs`，測試檔只 `import { cdn } from './tools/cdn.mjs'`；**首選為 `cdn.install({ wpw })`**（底層為啟動後鉤子 `wpw.onBrowserCreated`），經真 w-playwright 與真瀏覽器驗證，本庫 `[CE19]`（手寫鉤子形式為 `[CE16c]`）；不依鉤子者改用 `setBrowserTypeForTest` 之替身加 `routeLaunch`，其接線與「替換而非疊放」經真 w-playwright 接縫驗證，本庫 `[CE16b]`）：

```js
import path from 'path'
import { fileURLToPath } from 'url'
import wpw from 'w-playwright'
import createCdnLocal from 'w-package-tools-e2e/src/createCdnLocal.mjs'

const __dir = path.dirname(fileURLToPath(import.meta.url))

export const cdn = createCdnLocal({
    manifest: path.join(__dir, 'cdn.manifest.json'), //由 tools/genCdnManifest.mjs 產生並入版控
    cacheDir: path.join(__dir, '../_cache/cdn'), //以檔案位置定位(不隨工作目錄)，各 worker 共用同一個快取與鎖；列入 .gitignore 與 .npmignore
    allowLoopback: false, //頁面皆為 setContent 者建議關閉；頁面由本機伺服器提供者改給 loopbackPorts: [埠]
    // sources: { '<清單內之網址>': '<本機檔路徑>' }, //該網址改取自本機檔(照清單之 sha256 校驗)
    // stubs: ['<未釘版之外部腳本網址>'], //以空腳本供應
})

//單一啟動出口（首選，w-playwright 1.0.6 起）：載入時一行，之後任何經 w-playwright 啟動之瀏覽器（wpw.launchChromium、wpw.launchChromiumPersistent、本套件之 launchBrowser）皆已掛路由。
//  啟動後鉤子套在最終回傳給呼叫端之瀏覽器上，與 setBrowserTypeForTest 正交：測試內另設之替身（含直接 next() 者）亦生效，不必各自包 routeLaunch；
//  鉤子為疊放（多個皆生效，依註冊順序串行）；回傳之還原函數撤回這一次安裝，重複呼叫無作用。
//  產品或測試有 Node 端對外 fetch 者加 patchFetch: true；違規改由每案之 assertNoViolation 斷言、不要於 browser.close() 時拋出者加 failOnClose: false
export const restore = cdn.install({ wpw })

//不依 w-playwright 之鉤子者（或要於啟動出口以 routeLaunch 斷言「已掛」）改用下列之替身（擇一，勿與上列並用）：
//  注意 setBrowserTypeForTest 為「替換」而非疊放(w-playwright 之替身堆疊以堆疊頂生效)：生效者為最後設定之替身，其內之 next() 直達真正之 BrowserType、不經先前之替身；
//  故測試內另設之替身須各自以 cdn.routeLaunch(next) 取得瀏覽器（取代直接 next()），否則該啟動不經路由（漏接）。
// export const restoreLaunch = wpw.setBrowserTypeForTest({ launch: (o, next) => cdn.routeLaunch(next) })
```

```js
// 測試檔: describe 內一行即得 before 取得(時限對齊下載預算)、每案前後之違規斷言
import { cdn } from './tools/cdn.mjs'
describe('xxx', function() {
    cdn.useMocha()
    it('…', async function() { /* 任何 wpw.launchChromium() 之瀏覽器皆已掛路由 */ })
})
// 不依 w-playwright 之鉤子、又不想於載入時設全域替身者: cdn.useMocha({ install: (routeLaunch) => wpw.setBrowserTypeForTest({ launch: (o, next) => routeLaunch(next) }) })
```

（`useMocha` 之 `before` 只含 `cdn.ensure()`，時限為 `cdn.hookTimeoutMs`；測試之 `before` 另啟動瀏覽器者之時限依〈Installation〉之〈瀏覽器之取得與啟動〉第 7 點。`routeLaunch(next, ...args)` 把後續引數原樣交給 `next`——替身內以 `next(o2)` 啟動者寫 `routeLaunch(next, o2)`；漏接之盤點可在單一啟動出口以 `cdn.isRouted(browser)` 斷言，並以接線測試掃描「各測試檔之啟動替身皆經 `routeLaunch`」；改用鉤子者，其「各測試檔不得自設繞過之替身」之盤點可改為斷言啟動出口處 `cdn.isRouted(browser)`。）

**清單之產生**（需連網，不屬 `npm test`）：

```
node node_modules/w-package-tools-e2e/tools/genCdnManifest.mjs --roots test/tools/cdn.roots.json --out test/tools/cdn.manifest.json
node node_modules/w-package-tools-e2e/tools/genCdnManifest.mjs --roots test/tools/cdn.roots.json --out test/tools/cdn.manifest.json --check
```

`cdn.roots.json` 為 `{ "dagre": "https://cdn.jsdelivr.net/npm/dagre@0.8.5/dist/dagre.min.js", … }`（或網址陣列；亦可用 `.mjs` 之 `default`／具名匯出 `roots`，讓產品之 CDN 網址表成為單一事實來源）。產生器對 `.mjs` 之根網址求相對匯入之閉包（chunk 式 ESM 常有上百檔）、對 `.css` 求 `@import` 與 `url()` 之相對引用；**絕對網址與協定相對網址（`//host/x`）之匯入不自動納入**（未列入 roots 即拋 `E_CDN_GEN`，請把它列入 roots）；經典（UMD）`.js` 內動態載入之資源不解析，測試時由違規紀錄揭露後補列 roots；副檔名無法判定內容類型之網址（如 `…/css2?family=…`）另記伺服器回應之 content-type 於 `type` 欄。sha256 為首次取得時之釘選值，其後之下載一律以其校驗；網址或版本改變後須重新產生並審視差異（`--check` 不寫檔）。建議使用端另寫一案核對「產品之 CDN 網址表 ＝ 清單之 roots」，使產品改版而清單未更新時測試轉紅。

**選項**（K3：非預期之輸入視為未給、改用預設；**`manifest`、`cacheDir`、`allow`、`sources`、`stubs`、`loopbackPorts` 為安全相關（影響信任範圍、檔案落點或檔案來源），給了而無效即拋錯**：清單不合法 `E_CDN_MANIFEST`，其餘無效或未給 `manifest` 為 `E_CDN_ARG`）：`manifest`（必給，物件或路徑）、`cacheDir`、`sources`、`stubs`、`loopbackPorts`、`offline`（未給時看環境變數 `W_CDN_OFFLINE`＝`1`／`true`；離線缺檔不連網，直接拋 `E_CDN_OFFLINE_MISSING`，`err.missing` 為 `[{ url, sha256, size, cachePath }]`，訊息只含檔名）、`budgetMs`、`fileTimeoutMs`、`staleMs`、`waitMs`、`pollMs`、`concurrency`、`maxAttempts`、`retryDelayMs`、`fetch`（下載用，供測試以夾具伺服器驗取得流程）、`allowLoopback`、`allow`、`onTrace`（凍結之事件物件 `{ type, … }`：`lock-acquired`、`lock-wait`、`lock-poll`、`lock-stale-judged`〔判定殘留、尚未回收；同步呼叫之回調可於此重現交錯〕、`lock-stale-reclaimed`、`swept`、`downloaded`、`sourced`〔自本機來源補入一個內容，`kind` 為 `file` 或 `empty`〕、`ready`、`served`、`violation`、`route-launch-failed`〔`routeLaunch` 與 `install` 之鉤子掛路由失敗，含 `code`〕，規格同 wsemi `getTrace`）。`stats()` 另含 `sourced`（自本機來源補入之內容數）、`stubs`（空腳本網址數）、`routed`（`{ calls, attached, repeated, failed }`）與 `installed`（見〈安裝輔助〉）。錯誤（訊息、`cdnUrl`、`missing[].url`）、違規紀錄、事件與快取資料夾內之下載紀錄檔所載之網址只留來源與路徑，不含查詢、片段與帳密；只差查詢之兩個網址在此看起來相同，要比對清單者以來源與路徑比。

**限制**（攔不到或只能記錄者；標有測試編號者為本庫之真瀏覽器測試，其餘為獨立審查者以真瀏覽器與本機伺服器之實測或讀碼）：
①取得（`ensure`）於實例內只做一次，失敗亦記住（不讓每個請求重跑整個預算）。
②**只記錄、來不及中止**：放行之回送位址回 3xx 導向外部（`[CE12]`）、使用端於 `routeBrowser` 之後才註冊之 `route` 以 `continue()` 放走者（清單外之網址 `[CE13]`；**清單內之網址 `[CE15a]`、page 層 `route` `[CE15d]`、自行 `fulfill` `[CE15e]`**，2026-11-25 起由 `requestfinished` 之觀察者記為「未由本地副本供應」）——請求本身已送出，測試因違規而失敗；使用端自己之 **context 層** `route` 請在 `routeBrowser` 之前註冊（先註冊者晚執行，本處理器先 `fulfill`、其 `continue()` 不會被執行，`[CE15c]`；於其後註冊者須 `fallback()` 才串得起來，`[CE15b]`、`[CE10]`）；**page 層** `page.route` 恆先於 context 層（不論註冊先後），對清單內之網址只能 `fallback()`（`continue()` 即直達來源，`[CE15d]`）。直達來源而連線失敗者（斷網）只發 `requestfailed`，分不出「使用端自己 abort」，不記（頁面載入失敗，測試本身即紅）。
②之一 **故障模擬不誤報**：使用端為驗證載入失敗之處理而對清單內之腳本 `abort()`、或 `fulfill` HTTP 錯誤狀態（404、503 等，含自訂標頭）時，Chromium 對 `<script>`／`<link>` 子資源發 `requestfailed`（非完成），不記違規（`[CE15g]`，Playwright 1.65.1／Chromium 159 之實測）；`fulfill` 200 之自有內容與 `route.fetch()` 後轉供（`[CE15e]`、`[CE15h]`）會被記——前者讀到之內容不是清單釘選者，後者實際連了來源。對 `fetch()`／XHR 發出、被 `fulfill` 錯誤狀態之請求，Chromium 視為完成（非失敗），**會被記**（`[CE15i]`；故障模擬若走 `fetch`／XHR，於該 `describe` 以 `useMocha({ guard: false })` 暫不夾斷言，自行承擔）。
②之二 **違規於請求完成時才記**（`requestfinished` 型）：`request` 型違規於請求發出時即記，`requestfinished` 型須待該請求完成；測試於 `page.goto`、`setContent`（`waitUntil: 'load'`）返回時，載入階段之 `<script>`／`<link>` 子資源已完成，但 `evaluate` 中未 `await` 之 `fetch()`、圖片等非阻塞請求之完成事件可能晚於 `assertNoViolation`（`useMocha` 之 `afterEach` 同）——須驗證此類請求者，測試內先等該請求完成（例如 `page.waitForResponse`）再斷言；`browser.close()` 時尚未完成者亦不記。
③**攔不到亦無事件**：SharedWorker 之請求、任何 Worker 內之 WebSocket（頁面自己之 WebSocket 會被攔，`[CE07]`）、`context.request`（`APIRequestContext`）之請求；專用 Worker 之 HTTP 請求會被攔（`[CE11]`）。頁面會用到者請使用端自行避免或以 `allow` 外之方式驗證。
④Service Worker 處理之請求：Playwright 文件註明不經 `route`；獨立審查者於 Playwright 1.65 實測 Service Worker 內之 `fetch` 仍被攔下、`serviceWorkers: 'block'` 有效（本庫無測試）；不作保證，頁面會註冊 Service Worker 者建 context 時傳 `serviceWorkers: 'block'`。
⑤**Node 端只覆寫全域 `fetch`**：先於 `patchFetch()` 保存之 `fetch` 參考、`http`／`https` 模組、`undici`、全域 `WebSocket`／`EventSource` 等其他出口不攔；放行之回送位址回 3xx 導向外部時，其後續請求由 undici 內部處理，不經補丁（瀏覽器端有 `request` 事件觀察者，Node 端沒有）。
⑥**漏接**：`routeBrowser` 須於每個啟動瀏覽器之處呼叫，漏接者其外部請求不被攔也不被記錄；首選以 `cdn.install({ wpw })` 一行涵蓋全部經 w-playwright 啟動者（含各處自設之 `setBrowserTypeForTest` 替身）；不用鉤子者建議在使用端之單一啟動出口（如包裝 `launchBrowser` 之輔助函數）呼叫，並以 `isRouted(target)` 斷言。經 w-playwright 以外之路徑（直接 `chromium.launch` 等）啟動者，鉤子不涵蓋，仍屬漏接。
⑦ws(s) 之攔截需 Playwright 之 `routeWebSocket`（較舊之版本只掛 HTTP 路由）。
⑧判定回收鎖與改名之間有極小空窗，其後果至多為持有新鎖者失去鎖而重複下載（內容仍經 sha256 校驗與原子更名，不會損檔）；以持有者行程（PID）與心跳判定殘留：PID 重用者只會使判定偏向「仍存活」，心跳逾時後仍會被回收；PID 命名空間不同者（WSL、容器共用快取資料夾）可能把活鎖判為已結束（未測）。
⑨快取資料夾須各行程相同才能共用（預設相對 `process.cwd()`，測試一律以專案根為 cwd 執行）。
⑩`allowLoopback` 預設放行代表本機伺服器之回應不受清單約束（任何埠）；只放行自己之服務者改給 `loopbackPorts`，需要連本機服務也禁止者設 `allowLoopback:false` 並以 `allow` 明列（優先序與矛盾之處置見上〈`allowLoopback`〉）。
⑪`opt.sources` 之本機檔只在「快取缺或損毀」時才讀（快取已備妥者不讀，故本機檔其後被改不影響測試，亦不會被偵測）；同內容（sha256 相同）有多個本機來源者，補入時**全部逐一校驗**、任一不符即拒收（不因宣告順序擇一，`[CS06b]`）；`routeLaunch` 只管「經它啟動者」，未經它啟動者仍屬漏接（限制⑥）。

**升版視覺比對（離線、固定本機副本；2026-12-12 補範例）**：升級前端依賴（圖表、3D 渲染等函式庫）時，把升版前、升版後兩版之函式庫各固定為一份本機檔，兩版各拍一輪截圖，再以 `compareImageDirs` 逐像素比對。兩版之外部網址皆由本地副本供應（不連網、不隨 CDN 改版而飄），清單外之外部請求一律記為違規。下列範例已實跑一次（2026-12-12；Windows 11、受管 Chromium 159.0.8154.6 headless shell、`offline:true`、`allowLoopback:false`，約 10 秒；以本倉 `src/` 之相對匯入執行，除匯入路徑外與下列原文相同；夾具之兩版函式庫僅背景色差 1 級）：

```js
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import createCdnLocal from 'w-package-tools-e2e/src/createCdnLocal.mjs'
import launchBrowser from 'w-package-tools-e2e/src/launchBrowser.mjs'
import captureStable from 'w-package-tools-e2e/src/captureStable.mjs'
import compareImageDirs from 'w-package-tools-e2e/src/compareImageDirs.mjs'

//固定之本機副本：升版前、升版後各一份(入版控或放內網共用夾，不隨 CDN 改版而飄)
let vendor = {
    before: { url: 'https://cdn.example.com/lib@1.0.0/lib.min.js', file: './test/vendor/lib-1.0.0.min.js' },
    after: { url: 'https://cdn.example.com/lib@1.1.0/lib.min.js', file: './test/vendor/lib-1.1.0.min.js' },
}
let sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
let files = {}
let sources = {}
for (let v of Object.values(vendor)) {
    files[v.url] = { sha256: sha256(v.file), size: fs.statSync(v.file).size }
    sources[v.url] = v.file
}
let cdn = createCdnLocal({
    manifest: { schema: 1, files }, //清單：網址 → sha256 與大小(本機副本照它校驗後才入快取)
    sources, //清單內之網址改取自本機檔，不下載
    cacheDir: './test/_cache/cdn', //須列入 .gitignore 與 .npmignore
    offline: true, //缺檔即拋 E_CDN_OFFLINE_MISSING，不連網
    allowLoopback: false, //頁面皆為 setContent；頁面由本機伺服器提供者改給 loopbackPorts: [埠]
})
await cdn.ensure()

//兩版共用之頁面；以 setContent 載入，內容隨版本之網址變動
let pages = {
    home: (url) => `<!doctype html><meta charset="utf-8"><body><div id="app"></div><script src="${url}"></script><script>window.libRender(document.getElementById('app'))</script>`,
    about: () => '<!doctype html><meta charset="utf-8"><body><h1>about</h1>',
}

let browser = await launchBrowser()
await cdn.routeBrowser(browser) //掛路由：清單外之外部請求一律中止並記為違規，browser.close() 時拋 E_CDN_EXTERNAL
let shoot = async (v, dir) => {
    fs.mkdirSync(dir, { recursive: true })
    let page = await browser.newPage({ viewport: { width: 800, height: 400 } })
    for (let [name, html] of Object.entries(pages)) {
        await page.setContent(html(v.url), { waitUntil: 'load' })
        fs.writeFileSync(path.join(dir, `${name}.png`), await captureStable(page))
    }
    await page.close()
}
await shoot(vendor.before, './test/_tmp/shots-before')
await shoot(vendor.after, './test/_tmp/shots-after')
await browser.close()

//dirA 給升版前、dirB 給升版後：並排圖左為升版前、中為升版後、右為差異遮罩
let r = compareImageDirs('./test/_tmp/shots-before', './test/_tmp/shots-after', { sideBySideDir: './test/_tmp/shots-diff' })
console.log(r.summary, 'onlyInA(升版後不見)=', r.onlyInA, 'onlyInB(升版後新增)=', r.onlyInB)
for (let f of r.files.filter((x) => x.status === 'ok' && !x.rgbaEqual)) {
    console.log(f.file, 'rgbaDiff=', f.rgbaDiff, 'maxChannelDelta=', f.maxChannelDelta, 'equivalent=', f.equivalent, '並排圖=', f.sideBySide)
}
```

實跑輸出（節錄）：`summary` 為 `total: 2, bytesEqual: 1, rgbaEqual: 1, equivalent: 1, withinTolerance: 2, exceeded: 0, missingInB: 0, sizeMismatch: 0, onlyInB: 0, onlyInA: 0`；差異檔一列 `home.png rgbaDiff= 35946 maxChannelDelta= 1 equivalent= false 並排圖= <絕對路徑>\home.png`（`about.png` 位元組相同，不寫並排圖；`rgbaDiff` 為此夾具之像素數，不可類推）。**判讀**：整片均勻 1 級之差異，pixelmatch 之容差層算「在容差內」（`withinTolerance:true`、`exceeded:0`），只有 `rgbaEqual:false` 與 `maxChannelDelta:1` 看得到——升版比對請以 `rgbaEqual`／`maxChannelDelta` 為判準，不只看 `exceeded`（理由見 §1.4）。`onlyInA`＝升版前有、升版後不見之畫面，`onlyInB`＝升版後新增之畫面；兩版尺寸不同者為 `sizeMismatch`（不產並排圖，須另行目視）。建議先以同一版連拍兩輪互比一次、確認為 0 差異（`rgbaEqual` 全為 `true`），再據以判讀升版差異（本範例未含此對照）。頁面由本機伺服器提供者，把 `setContent` 換成 `page.goto`，並於 `createCdnLocal` 改給 `loopbackPorts`。

### 2.14 `compareImageDirs` 之通道差、只在 A 之檔與並排圖（2026-12-12，皆為加法）

2026-12-12 之三項新增為加法：既有欄位、簽章與預設行為不變（未給 `sideBySideDir` 時不寫任何檔、不建任何資料夾）；2026-12-13 起之輸入檢查與檔名配對為行為變更，見本節之後段與 §5 之 Breaking changes。三項新增：

| 項目 | 內容 |
|---|---|
| `files[].maxChannelDelta` | RGBA 相異像素之各通道（R、G、B、A）差絕對值之最大值；RGBA 逐像素相同者為 `0`，`status` 為 `missingInB`／`sizeMismatch` 者為 `null`。與等價層（`equivalent`）、容差層（`withinTolerance`）無關——登錄漂移點內之相異像素亦計入；用於判斷「差異有多大」（整片均勻小差異之 pixelmatch 計數為 0，此值不為 0） |
| `onlyInA`、`summary.onlyInA` | 只存在於 `dirA` 之檔名（已排序）與其筆數，與 `status:'missingInB'` 之各檔為同一集合；與既有之 `onlyInB` 對稱 |
| `opt.sideBySideDir` | 給了才寫並排圖：只對「RGBA 不相同、尺寸相同」之檔（`status:'ok'` 且 `rgbaEqual:false`）各寫一張同名 PNG，**寬為來源之 3 倍、高同**——左為 A、中為 B、右為差異遮罩（相異像素為紅 `(255,0,0)`，相同像素以 A 之灰階淡化為 `(g,g,g)`，`g = round((R+G+B)/3 × 0.25 + 191)`）。位元組相同、RGBA 相同、`missingInB`、`sizeMismatch` 者不寫（尺寸不同無從逐像素對應，由呼叫端另處理）。各檔以 `sideBySide` 欄報寫出之絕對路徑，未寫者為 `null`；輸出目錄不存在時於首次要寫時遞迴建立，同名檔覆寫，目錄內其他檔不動 |

**無效值**（K3 之例外）：`sideBySideDir` 為寫入目標路徑，**給了而無效即拋錯**，不退回預設——非字串、空白字串、含 NUL、與 `dirA` 或 `dirB` 為同一目錄（含連結、大小寫之別名；8.3 短名依讀碼推論亦同，未另測）、自身或最近之既有上層為檔案而非目錄，皆拋 `compareImageDirs: invalid opt.sideBySideDir: must be a non-empty path string`、`…: must be a directory different from dirA and dirB` 或 `…: must be a path whose nearest existing parent is a directory`；於 Windows 另拒收任一段以點或空白結尾、或為保留裝置名者（`…: must not contain a name that is reserved on Windows or ends with a dot or space`）（固定詞彙、不回顯值），且先於讀取來源檔與任何寫入（驗證只查路徑中繼資料）；`undefined`、`null` 視為未給。輸出目錄請勿設為 `dirA`、`dirB` 之直接子項且名稱符合 `opt.pattern`（例如 `dirA/out.png`）：列舉不篩檔案類型（與未給此選項時同），該目錄下次執行會被當成輸入檔列出。

**與自寫之逐像素比對腳本之差異**（改用本函數前核對）：①方向——並排圖固定「左 A、中 B」，升版前後比對請 `dirA` 給升版前、`dirB` 給升版後；②「全同者」不寫並排圖（自寫腳本若有「全同者仍產圖」之選項，本函數無此選項）；③並排圖之檔名與來源同名（不加前綴）；④尺寸不同者標 `sizeMismatch`，不產並排圖，兩邊之寬高見 `sizeA`／`sizeB`（2026-12-13 起，見下節）；⑤回傳為物件（`files`、`onlyInA`、`onlyInB`、`summary`），不寫 `summary.json`；⑥另有 `numDiff`／`withinTolerance`（pixelmatch 容差層）與 `equivalent`（含漂移點登錄），自寫腳本之「任一通道不同即計」對應 `rgbaDiff`，各通道最大差對應 `maxChannelDelta`，差異外接框對應 `rgbaDiffBox`。範例見 §2.13 之〈升版視覺比對〉。

**輸入檢查、`sizeA`／`sizeB` 與檔名配對（2026-12-13，其中輸入檢查與檔名配對為行為變更，改前／落差／改後／使用端須配合之處見 §5 之 Breaking changes）**：

| 項目 | 內容 |
|---|---|
| `dirA`、`dirB`（必填，K2） | 須為非空路徑字串且為**既有之可讀資料夾**，否則拋固定詞彙之錯（含參數名、不回顯值與路徑）：`compareImageDirs: invalid dirA: must be a non-empty path string`（非字串、空白、含 NUL）、`compareImageDirs: invalid dirA: must be an existing readable directory`（不存在、不是資料夾、無法讀取），`dirB` 同；先檢 `dirA` 再檢 `dirB`，先於 `opt` 與任何寫入。**不存在者一律拋錯，不再視為空**（改前兩側皆不存在時得 0 筆、0 差異之結果，無從與「真的全相同」區分）；既有而為空之資料夾仍合法（0 筆） |
| `opt`（V4） | `undefined`、`null` 視為未給；須為一般物件（原型為 `Object.prototype` 或 `null`），其他（原始值、陣列、函數、`Map`、類別實例、已撤銷之 `Proxy`）拋 `compareImageDirs: invalid opt: must be a readable object`；只讀自有屬性，不讀繼承之鍵；讀取拋錯之存取器，一般之鍵視為未給取預設，`sideBySideDir`（寫入目標）則拋其固定訊息 |
| `opt.pattern`、`opt.threshold`、`opt.maxDiffPixels`、`opt.drift`（K3） | 給了而無效取預設、不拋錯：`pattern` 須為 `RegExp`（以去除 `g`、`y` 旗標之副本比對，不再因 `lastIndex` 之狀態使交替之檔漏列，使用端之正規式不被改動）；`threshold` 須為 0 至 1 之數字；`maxDiffPixels` 須為不小於 0 之有限數字（2026-12-21 第三輪起 `Infinity` 與其他非有限數字一樣為無效、取預設 100，§5）；兩鍵之數字皆可寫成十進位數字字串（2026-12-14 起：去頭尾空白後轉為數值一次，與 wsemi `isenum` 同規則，如 `'0.2'`、`'50'`；`''`、`'0x10'`、`'abc'`、字串 `'Infinity'` 仍為無效取預設 0.1 或 100）；`drift` 須為物件之陣列且各項之 `files`（若有）為 `RegExp`——省略（`undefined`、`null`）為適用全部檔，給了而非 `RegExp`（含 `''`、`0`、`false`）即整份 `drift` 無效取預設 `[]`。`opt.debug` 恰為 `true` 時，無效之鍵各以 `opt.funLog`（未給則 `console.warn`）輸出一則不含值之警告。`sideBySideDir` 為寫入目標，仍是給了而無效即拋錯（同上節） |
| `files[].sizeA`、`files[].sizeB` | `status` 為 `sizeMismatch` 之檔各為 `{ width, height }`（`dirA`、`dirB` 之圖之寬、高，像素）；其餘各檔（`ok`、位元組相同者未解碼、`missingInB` 無從取得）為 `null`。既有欄位與 `summary` 之鍵不變 |
| 檔名配對（大小寫） | 兩側皆以列舉所得之檔名**逐字配對**（區分大小寫，不論作業系統之檔案系統是否區分）：只在一側列舉到者即只在該側，同一檔不會既被比對、又被列為只在一側。大小寫相異之檔（`dirA` 之 `Shot.png`、`dirB` 之 `shot.png`）各平臺一致為 `Shot.png` 之 `missingInB`（亦列於 `onlyInA`）加 `shot.png` 之 `onlyInB`，皆不比對。改前於 Windows 被比對（`existsSync` 不分大小寫）同時又列入 `onlyInB`，於區分大小寫之系統則為 `missingInB` 加 `onlyInB`。**理由**：區分大小寫之系統上大小寫相異即為不同檔；檔名大小寫之變動（例如重新命名產製檔）本就是應被看見之差異；逐字配對使結果不隨平臺而異。需「大小寫不同視為同一檔」者，須先自行統一兩側之檔名大小寫再呼叫 |

### 2.15 WebGL 頁（three.js 等）於無頭 Chromium 之啟動旗標（2026-12-12）

**結論：用本套件之 `launchBrowser()` 啟動，WebGL 與 WebGL2 照常可用，不必另加旗標。** 旗標組（`chromiumLaunchArgs` 八項，含 `--disable-gpu`）關的是 GPU 光柵化，不是 WebGL：受管之 headless shell 於 `--disable-gpu` 下仍以軟體渲染提供 WebGL（ANGLE → Vulkan → SwiftShader），`getContext('webgl')`、`getContext('webgl2')` 皆非 `null`，`readPixels`（於繪製後同一段腳本內讀取）與截圖之像素皆正確。

一次性探測（2026-12-12，Windows 11、受管 Chromium 159.0.8154.6 headless shell〔版次由 w-playwright `^1.0.15` 所依之 playwright-core 決定〕、`launchBrowser()`，頁面為 `setContent`、不連網；`readPixels` 為繪製後於同一段腳本內讀取；下表逐列未入 `npm test`，入測試者為預設旗標組與後備三旗標，見本節最末項）：

| 旗標組 | `webgl` | `webgl2` | `readPixels` | renderer |
|---|---|---|---|---|
| 預設（旗標組八項） | 可 | 可 | 正確 | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) …), SwiftShader driver)` |
| 另加 `--enable-unsafe-swiftshader` | 可 | 可 | 正確 | 同上 |
| 另加 `--use-angle=swiftshader` | 可 | 可 | 正確 | 同上 |
| 另加 `--use-angle=swiftshader --enable-unsafe-swiftshader` | 可 | 可 | 正確 | 同上 |
| 另加 `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | 可 | 可 | 正確 | 同上 |
| 另加 `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` | 可 | 可 | 正確 | 同上 |
| 另加 `--ignore-gpu-blocklist` | 可 | 可 | 正確 | 同上 |
| 另加 `--enable-webgl --ignore-gpu-blocklist` | 可 | 可 | 正確 | 同上 |

- **截圖**：WebGL 畫布以 `captureStable` 截圖，像素正確（畫布預設 `preserveDrawingBuffer:false` 亦然，截圖走合成器，不靠 `readPixels`）；同一場景之連拍、兩次獨立啟動各拍之 PNG 皆逐位元相同，可作標準圖（以上為同一台機器之結果，**跨機器、跨 Chromium 版本之 SwiftShader 像素是否相同未驗證**，改版後以全量比對為準，見 §5）。
- **後備旗標**：若你的環境 `getContext('webgl')` 回 `null`（例如缺少 Vulkan 之 Linux、無頭 CI；本機無此情形，**未驗證其必要性**），經 `opt.args` 加入 `--use-angle=swiftshader`、`--enable-unsafe-swiftshader`、`--ignore-gpu-blocklist`（旗標組之凍結陣列不改）：`await launchBrowser({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })`。本機實測加入後仍走 SwiftShader、截圖與預設旗標逐位元相同（不改變既有標準圖），故對本機為無害；各旗標於其他 Chromium 版本之作用以該版為準，加入前先以下列探測確認確有必要。
- **使用端實測之資料點（2026-12-13，使用端實測，本倉未重現）**：預設旗標下，three.js 0.187.0 與 vtk.js 38.2.2 之頁面所拍之截圖共 53 張，與另加 SwiftShader 旗標後所拍者逐像素相同。
- **探測**：`let r = await page.evaluate(() => { let gl = document.createElement('canvas').getContext('webgl'); let ext = gl ? gl.getExtension('WEBGL_debug_renderer_info') : null; return { webgl: !!gl, webgl2: !!document.createElement('canvas').getContext('webgl2'), renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '' } })`；`renderer` 含 `SwiftShader` 即軟體渲染。
- **不適用**：有頭模式、系統安裝之 Chrome／Edge、指定 `executablePath`（本套件預設〔無頭、未給 `channel` 與 `executablePath`〕經 w-playwright 啟動受管 headless shell，見〈Installation〉；給 `channel:'chrome'`／`'msedge'`、`executablePath` 或 `headless:false` 時走該瀏覽器，本節未驗）；要用實體 GPU 加速者不在本套件用途內（GPU 光柵化之輸出隨顯示卡與驅動而異，與標準圖之確定性相悖）。
- 入測試者：`test/e2e-webglLaunch.test.mjs`（`[WG01]`～`[WG04]`）於真瀏覽器核對旗標組為八項且含 `--disable-gpu`、預設旗標組下 WebGL／WebGL2 可用且走 SwiftShader、`readPixels` 與截圖像素正確、連拍與跨啟動逐位元相同、後備三旗標（`--use-angle=swiftshader`、`--enable-unsafe-swiftshader`、`--ignore-gpu-blocklist`）不改變截圖；其餘（上表之其他旗標列、有頭與系統瀏覽器、非 Windows）為一次性探測或未驗。該組測試以執行機器之預設啟動可得軟體 WebGL 為前提，於無此能力之環境會轉紅（不 skip）：即表示本節之結論在該環境不成立，改依上列後備旗標處理。`sgud/feedback/feedback.md` 無與此相悖之既有記載。

## 3. 採用步驟（以 w-web-sso 為例）

1. **單一橋接檔**（`test/tools/e2eLib.mjs`）轉出本套件模組；共用層與測試檔一律自橋接檔 import，套件路徑只寫在這一檔（原經 w-web-sso 之 `srcPack/` 橋接者，只需把前綴改為 `'w-package-tools-e2e/src/'`；切換時只升本套件，使用端不另裝 playwright（Playwright 之版本由本套件所依之 w-playwright 精確釘定，Chromium 改版可能使標準圖全面變動，見 §5）：

```js
export { default as createServiceManager } from 'w-package-tools-e2e/src/createServiceManager.mjs'
export { default as registerCleanupHooks } from 'w-package-tools-e2e/src/registerCleanupHooks.mjs'
export { default as captureStable } from 'w-package-tools-e2e/src/captureStable.mjs'
export { default as captureStableWithBox } from 'w-package-tools-e2e/src/captureStableWithBox.mjs'
export { default as inkRect, INK_PAD } from 'w-package-tools-e2e/src/inkRect.mjs'
//...其餘模組同形
```

2. **共用層**（`test/tools/e2e-setup.mjs`）改為組裝橋接檔轉出之模組，**匯出名稱與簽章不變**（測試檔不必改 import）：

```js
import { createServiceManager, registerCleanupHooks, captureStable as pkgCaptureStable, captureStableWithBox as pkgCaptureStableWithBox, waitColResizeOverlay, waitDrawerReady } from './e2eLib.mjs'

let sm = createServiceManager({
    services: [
        { name: 'backend', port: 11007, readyTimeoutMs: 30000, spawn: ({ args, env }) => spawn('node', ['srv.mjs', ...args], { stdio: 'ignore', env }) },
        { name: 'frontend', port: 8080, readyTimeoutMs: 90000, startNote: 'first compile ~15-30s', spawn: () => spawn('npm', ['run', 'serve'], { stdio: 'ignore', shell: true }) },
    ],
    onCleanup: () => cleanupTempSettings(),
})
let startServersOnce = () => sm.startServersOnce()
let restartBackend = (pathSettings = './settings.json', envOverride = null) => sm.restart('backend', { args: [pathSettings], env: envOverride })
let cleanup = () => sm.cleanup()
registerCleanupHooks(cleanup, { afterTimeoutMs: 20000 }) //模組頂層: root after 排在 api-setup 強制退出之前

let captureStable = (page, opts = {}) => pkgCaptureStable(page, { settle: [waitColResizeOverlay, waitDrawerReady], ...opts })
let captureStableWithBox = (page, target, opts = {}) => pkgCaptureStableWithBox(page, target, { ...opts, capture: captureStable })
```

3. **測試檔**（以 tokens 為例）：宣告 `cases`（含 `stages`）→ 產製端 `createBaselineGate` ＋ 逐語系逐案 `runBaselineCase({ mode:'regen', gate, ... })` → `gate.finalize()` → `cleanup()`；比對端每個 `it` 呼叫 `runBaselineCase({ mode:'compare', ... })`，兩端共用同一組 `prepare / beforeRun / run / semantic / verify / afterCase`。
4. **runner**：`runIsolatedE2e({ projRoot, testDir, beforeEachFile: 殺專屬後端 port＋等待, afterAll })`；沒有任何測試檔可執行時 reject（此時不執行 `afterAll`；開始執行之後不論如何結束都執行一次），呼叫端以頂層 `await` 或自行 `catch` 後以非 0 結束，不得吞掉。

## 4. 等價驗證協定（專案遷移時證明「零標準圖變動」）

1. 遷移前 `snapshotBaselines('./test/pics')` 存檔；
2. 以**現行碼**產到暫存目錄（`E2E_BASELINE_OUT_DIR=./test/_tmp/eqv-0`）→ `compareImageDirs` 對標準圖目錄，得現況之重現度（對照組）；
3. 只換原語（管線未改）再產一次（eqv-1）；換管線後再產一次（eqv-2）；各與標準圖及前一段比對，差異可歸因到哪一步；判準「`equivalent`」（RGBA 全等，或相異像素全在登錄漂移點內——漂移點須附成因與證據登錄於專案帳本，例：2026-09-22 之後 eng 後台頁首 (60,47) 單點、通道差 ≤ 9），否則逐張說明；**不以 pixelmatch 計數 0 為等價**；另逐張看 `numDiff`，計數逾上限一半者即使通過亦須處置（2026-09-28 實測兩張恰為 100＝零餘裕）；`onlyInB` 去掉 `_` 開頭者須為 0（孤兒）；
4. 以 `--write-mode changed` 實跑一次，須零寫出；
5. mocha 全跑＋`--grep` 單跑；逐檔 runner 全跑；
6. 結束後 `diffBaselineSnapshots` 須 unchanged（added / removed / changed / touched 皆空）且 `git status --porcelain -- test/pics` 為空。

## 5. 改版須知：哪些變更會動到使用端之標準圖

### Breaking changes (after 1.0.108, `waitDrawerReady` also waits for the transitions inside a drawer; messages of `createTempSettings` no longer contain a path or file content; option keys that throw when read are reported instead of skipped; `allow` and `drift` reject empty slots)

No name, option, default or signature changes, and no pixel of a screenshot, a box or a comparison result changes for the same page state.

- **`waitDrawerReady`**: after the `state` of every drawer is `opened` or `hidden`, it also waits until no CSS transition is running on a drawer root or on an element inside it. A drawer that switches between docked and floating is `opened` for the whole width transition (about 0.3 seconds). Both waits share the one `timeout`, and a timeout still resolves. Nothing is added when no transition is running. A drawer whose content starts transitions over and over is waited for until the timeout. CSS animations, shadow roots and frames are not looked at.
- **`createTempSettings`**: when the file of `basePath` cannot be read, `genTempSettings` throws `genTempSettings: failed to read the file of opt.basePath` with the system error code in `err.code`. When its content is not JSON5, or is not an object, the message is `genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object`; `err.lineNumber` and `err.columnNumber` give the position of a syntax error. Code that looked for the path or for the text of the parser in the message has to use these properties.
- **`launchBrowser`** passes a key that throws when it is read on to `w-playwright`, which ignores it and, with `debug: true`, warns about it. An `opt` whose keys cannot be listed starts the default browser instead of rejecting with the error of the caller.
- **`captureStableWithBox`** passes such a key on to `captureStable` (or `opt.capture`) as a key that throws `invalid opt.<key>: must be a readable value`. Keys that are symbols are not passed on.
- **`createCdnLocal`**: `allow` rejects a list with an empty slot. An invalid `cacheDir` is reported as `must be a non-empty string` or `must not contain a NUL character`. A line added to the download log always starts on a line of its own. `err.cause` is no longer enumerable, as in native errors, so it is not part of `Object.keys(err)` or `JSON.stringify(err)`; the same holds for `genCdnManifest`.
- **`compareImageDirs`**: a `drift` list with an empty slot is treated as not given, like any other invalid list.
- **`reserveE2ePorts`** and **`createE2ePortClaimer`** reject a `root` that is blank (`invalid opt.root: must be a non-blank string`) or has a NUL character (`must not contain a NUL character`), before any port is checked.
- **`acceptPendingShots`** on Windows treats two baseline names that differ in case only as one file for every letter, including the Greek sigma at the end of a word (`ΑΣ_x.png` and `ασ_x.png`), and rejects the whole batch.
- **Failure text** taken from a thrown value that is not an `Error`, or from an `Error` without a message, is its text or `unknown error`. This is the "首次錯誤" part of `createServiceManager` with `failureMode: 'once'` and the last part of `genCdnManifest: 下載失敗 …`.
- **`runShardedE2e`** and **`reserveE2ePorts`** remove an expired `.takeover` guard only when the file is still the expired one; a guard that another process has just created stays, and the port or the lock counts as being taken over by that process.
- **`runShardedE2e`** starts PowerShell by its full path when it ends leftover processes on Windows. A stand-in `exec` has to recognise this call by `src: 'kill'`, not by the program name.

### Breaking changes (after 1.0.107, relative paths are resolved when a function is called, so a hook that is given a path gets an absolute one; `captureStable` and the functions for local CDN copies report a URL without its query, fragment, user name and password)

No name, option, default or signature changes. For code that never changes the working directory, every file is read from and written to the same place as before.

- **Relative paths** are resolved against the working directory at the time of the call, or at the time of creation for a function that returns an object. A later `process.chdir` no longer moves a read or a write. This covers `runBaselineCase` (`pendingDir` and what `pathOf` returns), `writeBaselineIfChanged`, `createBaselineGate` (`E2E_BASELINE_OUT_DIR`), `createBaselineCollector`, `reviewPendingShots`, `acceptPendingShots`, `createTempSettings`, `createDirLock`, the `buildDir` of `createDistGuard().useBuild` (resolved against the project root as it was at creation) and the `projRoot` of `runIsolatedE2e`. Returned paths, properties and messages keep the string that was given.
- **What a hook is given** is therefore an absolute path when the path was relative: `writeFile` of `runBaselineCase` and `writeBaselineIfChanged`, `toCompare` of `writeBaselineIfChanged`, `cwd` in the options of `spawnFn` of `runIsolatedE2e`, and the return value of `outPath()` of `createBaselineGate` when `E2E_BASELINE_OUT_DIR` is set. An absolute path is handed over as it was given. A hook that only opens the file needs no change; one that compares the path with a relative string has to resolve that string first. `compareBuf` and `match` of `runBaselineCase` still get the string that `pathOf` returned.
- **URLs in what `createCdnLocal`, `genCdnManifest` and `loadCdnManifest` report** keep the origin and the path only. This covers error messages, `err.url`, `err.urls`, `err.cdnUrl`, `err.missing[].url`, `getViolations()`, the events of `onTrace` and the download log in the cache folder. The message of a failed download no longer repeats a query value, a user name or a password of its URL. Only the values of parameters with a known name used to be replaced. Two URLs that differ in their query only look the same in a report, and a reported URL is not always a key of the manifest: compare the origin and the path. The manifest itself, `lookup(url)` and the requests are not affected.
- **`captureStable`** names a style sheet that is not ready by its origin and path only, both in the error it throws and in the `[style-not-ready]` warning. The return value of `waitStyleSheets` still has the full `href`.

### Breaking changes (after 1.0.106, `captureStableWithBox` rejects a target that is outside the screenshot even when the margin of its box reaches into it; `restart` of `createServiceManager` waits for its own stopped process to let go of the port; a process that could not be stopped stays on record)

No name, option or signature changes, and the output for a target that is at least partly inside the screenshot is byte for byte the same as before.

- **`captureStableWithBox`**: the target itself must overlap the screenshot, or the viewport with `clampTo: 'viewport'`. The box is drawn outside the target (`boxOpts.pad`, 6 pixels by default), so a target just beyond an edge used to get a box around blank space. It now rejects with `captureStableWithBox: 紅框未畫出——目標完全在截圖(或視窗)範圍外, 只有外擴之部分落入; …`. Scroll the target into view, or take a screenshot that contains it. With `allowNoBox: true` the screenshot is returned without a box.
- **`createServiceManager` `restart()`** after `cleanup()`, or after a start that failed and whose process was stopped: it waits up to `portReleaseTimeoutMs` for that process to let go of the port, as `startServersOnce()` does. It used to take its own process for a stranger's and reject with `port <port> 被非本行程建立之服務佔用…`, or, with `killForeignOnRestart: true`, look for listeners to stop. A service that still answers after the wait is handled as before.
- **`createServiceManager` with a `killTree` that throws** while a service that did not get ready is being stopped: the call still rejects with the error of the start, but the process stays on record. `cleanup()`, `restart()` and the first `startServersOnce()` try to stop it again; the last two reject when `killTree` throws again. The record used to be dropped, and the process kept running with nothing left to stop it. The built-in `killTree` does not throw.
- **`createCdnLocal` `routeBrowser(browser)`** covers every context that is open when it is called, from the first moment. `routeBrowser(context)` for one of them, called before its turn, now joins this attachment, and its requests outside the list are reported by `browser.close()` as documented; they used to be reported by the `close()` of the context.
- **`compareImageDirs` `drift`**: an entry with `files` is read as it is given, also when its position or limit comes from its prototype. Such an entry was copied, and lost these values.
- **`timeout: 0`** means one check also when the system clock is set back during that check: `waitUntilExist`, `pollUntil`, `waitPortsFree`, and `readyTimeoutMs` and `portReleaseTimeoutMs` of `createServiceManager`.
- **A `log` function that throws** no longer replaces the error of `runIsolatedE2e` when `afterAll` fails too, and no longer stops `runShardedE2e` from ending its processes and removing its instances. The message is skipped. Progress messages are not covered.

### Breaking changes (after 1.0.105, `browser.close()` also reports a context that was closed before a retried `routeBrowser`; `captureStableWithBox` with `scrollTimeoutMs: 0` does not measure a target that is not visible)

No name, option or signature changes, and the output for valid input is the same as before.

- **`createCdnLocal` `routeBrowser(browser)`** that failed part of the way and was called again: requests outside the list from a context that was attached on its own before, was still open at the first call, and was closed before the second call, now also make `browser.close()` reject with `E_CDN_EXTERNAL`. They were only visible in `getViolations()`. A context that was already closed at the first call does not count: its own `close()` reported its requests.
- **`captureStableWithBox` with `scrollTimeoutMs: 0`**: for a target that is not visible at that moment, its height is no longer measured. The measurement could wait up to 8000 ms and print a `[box-scroll]` notice for a scroll that does not take place.
- Not a change: a context that is attached together with its browser reports its requests when the browser closes, not in its own `close()`, also when `routeBrowser(context)` is called while the browser is being attached. This is now stated in the JSDoc.

### Breaking changes (2026-12-29, output folders with a name that Windows cannot delete are rejected by every function that writes one; `maxDiffPixels` is read the same way everywhere; `createServiceManager` no longer reuses a stranger's service after `cleanup()`; `createCdnLocal` reports external requests of every context on `browser.close()`; `createTempSettings` generators can share a `tmpDir`; `pollUntil` with `timeout: 0` follows `attemptTimeout`; image functions skip a `NaN` position; `resolveE2ePort` records a port only when it returns one)

No name, option or signature changes. This package holds no baseline images, and the output for valid input is the same as before.

- **Output folders on Windows**: a path with a part that is a reserved device name or ends with a dot or a space is rejected before anything is written, as `runShardedE2e` `outDir` has done since 2026-12-28. This now also covers `pendingDir` of `assertBaselineMatch`, `runBaselineCase` and `createBaselineCollector`, `cropDir` of `reviewPendingShots`, `sideBySideDir` of `compareImageDirs`, `cacheDir` of `createCdnLocal` (`err.code` is `'E_CDN_ARG'`) and the folder in `E2E_BASELINE_OUT_DIR` (checked in `createBaselineGate`). The message is `<function>: invalid opt.<key>: must not contain a name that is reserved on Windows or ends with a dot or space`; for the environment variable it is `invalid E2E_BASELINE_OUT_DIR: …`. Such a folder can be made but not deleted with ordinary tools. Use another name. Other systems are not affected.
- **`maxDiffPixels`** is a finite number not below 0, or its decimal string, in every function. `writeBaselineIfChanged`, `resolveKeepSame` and the producing side of `runBaselineCase` used to accept only an integer and fall back to 100 for `1.5`, while the comparing side used 1.5: with `E2E_BASELINE_KEEP_SAME=1` a baseline could be kept that the comparison then rejected. Both sides now use the same value, so `keepMaxDiff` in the result of `resolveKeepSame` can be a fraction when it comes from `maxDiffPixels`. `keepMaxDiff` and `E2E_BASELINE_KEEP_MAXDIFF` still take only a non-negative integer.
- **`runBaselineCase` with a custom `match`** and `E2E_BASELINE_KEEP_SAME=1` needs a usable tolerance. An invalid `maxDiffPixels` (such as `'abc'` or `-1`) used to count as given; it now rejects with the existing message `runBaselineCase: invalid opt.keepMaxDiff: must be given as the tolerance of the custom opt.match (or give opt.maxDiffPixels or E2E_BASELINE_KEEP_MAXDIFF)`. Give the tolerance that `match` uses.
- **`createServiceManager` with `reserveE2ePorts`**: after `cleanup()`, and after a start or `restart` that failed and whose process was stopped, the next `startServersOnce` no longer reuses what answers on the port. It waits up to `portReleaseTimeoutMs` for its own stopped process to let go of the port, as `restart` does, and starts a new one. A service that still answers then is a stranger's, and the call rejects with the existing message (`服務 <name> 之埠 <port> 於保留後被他人占用…`); it used to reuse that service, so the tests could run against the wrong one. Run again to get another port. Without `reserveE2ePorts`, a running service is reused as before.
- **`createCdnLocal` `routeBrowser(browser)`** that failed part of the way and was called again: requests outside the list from a context that was attached the first time now make `browser.close()` reject with `E_CDN_EXTERNAL`. They were only visible in `getViolations()`. The same holds for a context that was attached on its own before its browser. Each request is reported once. A test that fails here did load something from outside: add it to the list, or allow it.
- **`createCdnLocal` `staleMs` and `waitMs`**: a default that is computed from `fileTimeoutMs` or `budgetMs` stops at 2147483647. With a very large `fileTimeoutMs` the lock used 150 seconds instead of the value shown in `timeouts`, and could take over the lock of a download that was still running.
- **`createTempSettings`**: the number in `settings-e2e-<pid>-<number>.json` now counts across all generators of the process, and a file that exists is never overwritten. Two generators with the same `tmpDir` used to write to the same file and delete each other's. A test that expects the name to end with `-0.json` must use the returned path instead.
- **`pollUntil` `timeout: 0`** gives the one call exactly `attemptTimeout`, also above 30000; it used to be given up after 30000 ms. Without `attemptTimeout` the limit is 30000 ms as before.
- **`cropRegion`, `overlayRegions` and `overlayImageAt` with `NaN`** in the position or size: treated as a rectangle outside the image, as `maskRegions` does. `cropRegion` rejects with `cropRegion: invalid rect: must overlap the image`, the other two return the original buffer. They used to fail with an error of the image library.
- **`resolveE2ePort`** records a base port as "already used" only when it returns a port. After it threw for a wrong `E2E_PORT_OFFSET`, a corrected call of `reserveE2ePorts` in the same process was still rejected.
- **Not breaking**: `typeIntoInput` and `captureStableWithBox` release the element handles they take. `acceptPendingShots` checks many labels faster (800 labels took 3.4 seconds for one of the checks); its result and messages are the same.

### Breaking changes (2026-12-28, a `timeout` of `0` means one check everywhere; `assertTextSpec` and `pageHasText` reject an empty text; `checkPortFree` and `waitPortsFree` check their arguments; `createServiceManager` starts nothing after `cleanup()`, restarts one service at a time and stops a service that does not get ready; `createTempSettings` checks `prefix` and `overrides`; `runShardedE2e` rejects an `outDir` that Windows cannot delete; `captureStableWithBox` places boxes and masks by `shotOpts`; image rectangles with a negative position are clipped correctly; expressions with the `g` or `y` flag no longer skip items; `createCdnLocal` shares one attachment between parallel calls; `runIsolatedE2e` always runs `afterAll`)

No name or signature changes. This package holds no baseline images. The output for a rectangle inside the image, and for a full-page screenshot, is byte for byte the same as before.

- **A `timeout` of `0` means "check once"** in every waiting function (the full list is in §2.3). Nothing passes `0` to Playwright, where it means "no limit". To wait for a very long time, pass `2147483647`.
  - `waitUntilExist` (with a synchronous `fn`), `waitAlertGone` and `withAlertHeld` used to wait forever; they now check once and reject when the condition is not met. `waitUntilExist` with an async `fn` used to reject without checking; it now checks once.
  - `pollUntil` and `waitDrawerReady` used to treat `0` as "not given" (30000 and 10000 ms). `pollUntil` now calls `fn` once (that call may take up to `attemptTimeout`, or 30000 ms) and rejects when it is not met; `waitDrawerReady` checks once and returns, because its timeout never rejects.
  - `waitGridIdle` used to reject without looking at the page; it now takes one sample, so a page without a grid passes.
  - `captureStableWithBox` `scrollTimeoutMs: 0` used to wait without limit for the target to be ready for scrolling; it now scrolls only a target that is visible at that moment.
  - `createServiceManager` `readyTimeoutMs: 0` and `portReleaseTimeoutMs: 0` used to skip the probe; they now probe once.
- **`assertTextSpec` and `pageHasText` need a non-empty string.** `assertTextSpec` throws `assertTextSpec: invalid spec.value: must be a non-empty string` and `pageHasText` throws `pageHasText: invalid text: must be a non-empty string`, before reading the page. An empty string was always "found", and a missing value was searched for as the text `undefined`, so such an assertion checked nothing. A test that now fails here never tested its text: give it the text from the spec, or remove the assertion.
- **`checkPortFree(port)` and `waitPortsFree(ports, timeoutMs)`** check their arguments before binding anything. A port must be an integer from 1 to 65535 or its decimal string, otherwise they throw `checkPortFree: invalid port: must be an integer from 1 to 65535` or `waitPortsFree: invalid ports: must be an array of integers from 1 to 65535`. Port `0` used to be reported as free. `timeoutMs` is required and must be a finite number not below 0, otherwise `waitPortsFree: invalid timeoutMs: must be a non-negative number`; a missing value, `NaN` or `Infinity` used to poll forever while a port was in use. An empty array returns an empty array.
- **`createServiceManager` starts nothing after `cleanup()`.** A `startServersOnce` or `restart` that was still running or waiting when `cleanup()` was called now stops: it starts no process, ends the one it has just started, and rejects with `createServiceManager: aborted because cleanup() has been called` (`err.code` is `'E2E_CLEANED_UP'`, `err.service` is the name). It used to go on and could leave a process behind. A call made after `cleanup()` works as before. Code that calls `cleanup()` without waiting for a running start should expect this rejection.
- **`createServiceManager` runs the starts and restarts of one service one after another**, in the order of the calls. Parallel `restart` calls used to start several processes on the same port, and only the last one was tracked. Do not wait for another start or restart of the same service inside its `beforeSpawn`: it would wait for itself.
- **`createServiceManager` stops a service that does not get ready.** When the ready check times out or `probe` throws, the process that was started is killed before the error is thrown. It used to stay until `cleanup()`. To look at such a process, use its own log.
- **`createTempSettings` `prefix`** must be a single file name part (no path separator; the `segment` rule of `wsemi` `chkPath`). Anything else that is given throws `createTempSettings: invalid opt.prefix: …`; a `prefix` with a path used to write and delete files outside `tmpDir`, and a value that is not a string used to fall back to the default. Put the folder in `tmpDir`.
- **`genTempSettings(overrides)`** accepts only a plain object (or nothing). `null`, a string, an array or a class instance throws `genTempSettings: invalid overrides: must be a plain object` before anything is written; a string used to be split into one field per character. The settings file at `basePath` must also contain an object. `forbiddenKeys` is copied when the generator is created, and only own keys count: `toString` in the list no longer rejects every call.
- **`runShardedE2e` `outDir`** (on Windows): a path with a part that is a reserved device name or ends with a dot or a space throws `runShardedE2e: invalid opt.outDir: must not contain a name that is reserved on Windows or ends with a dot or space` before anything is created. Such a folder can be made but not deleted with ordinary tools. Use another name.
- **`captureStableWithBox` follows `shotOpts`**: the red box and the masks are placed by the way the screenshot is taken. With `{ fullPage: false }` they no longer get the scroll offset added, and with `clip` the corner of `clip` is subtracted. They used to be placed as if the screenshot were always a full page, so they were in the wrong place on a scrolled page, and a target outside the image could give an error or no box. **Baselines taken with `shotOpts` through this function on a scrolled page, or with `clip`, were wrong and have to be produced again.** Full-page screenshots, and viewport screenshots of a page that is not scrolled, do not change. A custom `capture` that changes the area by itself must get the same values in `opt.shotOpts`. A `clip` with a negative corner counts as starting at 0, also for the masks that `captureStable` puts on animated `<img>` SVGs.
- **`maskRegions`, `overlayRegions`, `overlayImageAt` and `cropRegion` with a negative position**: only the part inside the image is used. The left or top edge used to be moved to 0 without making the rectangle smaller, so a mask covered too much, a pasted image was shifted, and a crop was too large. A rectangle inside the image gives the same bytes as before. `cropRegion` now rejects with `cropRegion: invalid rect: must overlap the image` when nothing is left. When a clipped crop is pasted back, use `Math.max(0, x)` and `Math.max(0, y)` as the position.
- **Expressions with the `g` or `y` flag** no longer skip items: `snapshotBaselines` `pattern`, `findOrphanBaselines` and `createBaselineGate` `idPattern`, `compareImageDirs` `drift[].files` and `genCdnManifest` `esm` are used without these two flags, and `createCdnLocal` `allow` without `g`. The objects that were passed in, `lastIndex` included, are not changed. A snapshot taken with such a `pattern` was incomplete: take it again. An expression with the `y` flag now matches anywhere, so start it with `^` when the position matters (`allow` keeps `y`, because dropping it would allow more).
- **`createCdnLocal` `routeBrowser`**: parallel calls for the same browser or context share one attachment; all of them resolve when it is complete, or all reject and it can be tried again. The second call used to resolve at once. `isRouted(target)` is `true` only after the attachment is complete. In `stats().routed`, a call that waited for the attachment of another call counts as `repeated`, or as `failed` when that attachment failed.
- **`createCdnLocal` `lookup(url)`** returns a frozen copy. Changing the returned object used to change what was verified and served; it now has no effect (in a module, assigning to it throws). Copy it first: `{ ...cdn.lookup(url) }`.
- **`runIsolatedE2e` always runs `afterAll` once the files have started.** When `beforeEachFile` throws, or `spawnFn` throws something other than a system error, `afterAll` now runs before the error is passed on; an error of `afterAll` itself is only printed in that case. An `afterAll` that assumes that all files were run should check for it.

### Breaking changes (2026-12-24, `runIsolatedE2e` rejects an empty run, fails a file that registers no test, limits the time of each file and starts its children asynchronously; `createDistGuard` takes a mutual-exclusion lock and leaves `dist` alone after a refused `start()`; `removeE2eInstance` rejects a link target that does not exist and an `expect` that is not a snapshot; a custom `probe` and the `accept` and `identify` of `probeHttp` must return a boolean; `createDirLock` takes over a lock only when `isAlive` returns exactly `false`; `killPortListeners` compares the start time before every kill; `acceptPendingShots` changes no baseline until every label has passed the checks and every file is ready; `runShardedE2e` and `reserveE2ePorts` leave a lock file alone when it is no longer their own; new `withAlertHeld`)

One option is renamed: `runIsolatedE2e` `spawnSyncFn` is now `spawnFn`, with a different contract (below). Added: the function `withAlertHeld`, `createDirLock().isHeld()`, `runIsolatedE2e` `allowEmpty` and `fileTimeoutMs`, `removeE2eInstance` `targets[].optional` and `listProcessTable` `timeout`. No other name, option or signature changes. This package holds no baseline images, and no red-box geometry changes.

- **`runIsolatedE2e` rejects an empty run.** When there is no test file to run (a wrong `testDir`, a `pattern` that matches nothing, `targets: []`), it throws `runIsolatedE2e: no test files to run (set opt.allowEmpty to true to allow an empty run)` before any callback or child process. It used to print "all passed" and return `failed: 0`. Pass `allowEmpty: true` when an empty run is really acceptable: `afterAll` still runs and `results` is `[]`. `allowEmpty` that is given but is not a boolean is rejected.
- **`runIsolatedE2e` fails a file that registers no test.** Every file now runs with `--fail-zero`, not only a target with a `grep`. A file without a single registered test (an empty file, a helper that matches `pattern`, a file that registers its tests only under a condition that is not met) is recorded as failed (`{ file, code: 1 }`); mocha used to exit with 0 and the file was reported as passed. Skipped tests are registered tests, so a file that is skipped as a whole must use `describe.skip` or `this.skip()` instead of leaving its tests out. The option goes after `mochaArgs`, and `--no-fail-zero` in `mochaArgs` does not switch it off. **Limit**: mocha applies it only when it reaches the end of a run. A file can still be reported as passed without a single test having run when the process exits with 0 before that (`process.exit(0)` while the file is loaded or in a `before` hook, or a top-level `await` that never settles), when `describe.only` points to an empty `describe`, or when the project has a `.mocharc` whose `spec` or `file` names other test files (they run in the same process and their tests are counted).
- **`runIsolatedE2e` `pattern` lists files only.** A folder in `testDir` whose name matches `pattern` used to be passed to mocha, which ran every file in it in one process. It is now left out, and so is a link to a folder; a link to a file is still listed. When nothing else matches, the run is empty and is rejected (above).
- **`runIsolatedE2e` `targets` is checked strictly.** `undefined` and `null` still mean "not given". Anything else that is not an array (a string, a `Set`, an object) throws `runIsolatedE2e: invalid opt.targets: must be an array of non-empty file name strings or { file, grep } objects`; it used to be ignored, so **every** test file was run. Each element must be a non-empty string or a `{ file, grep }` object (`grep` may be left out); an element of any other form is rejected with the same message. An element that names a folder (for example `'.'`) is rejected like a file that does not exist (`must be an array of existing test files`); mocha used to run every file of that folder in one process and the run was reported as passed.
- **`runIsolatedE2e` `pattern` with the `g` or `y` flag** no longer skips files. These flags make `test` start at the `lastIndex` left by the previous match, so about every second file was left out without a message. The pattern is now used without these two flags; the object that was passed in, `lastIndex` included, is not changed. A runner that used such a pattern now runs more files.
- **`runIsolatedE2e` limits the time of each file**: `fileTimeoutMs` (milliseconds, default 14400000 = 4 hours, the same as `groupTimeoutMs` of `runShardedE2e`). At the limit the mocha process of that file is killed **together with its descendants** (browser, back end), the file is recorded as failed (`{ file, code: null, timedOut: true }`), the next file runs, and `afterAll` runs as usual. A file that hung used to stop the whole run for good. A descendant whose parent has already exited cannot be found this way; close it by port in `beforeEachFile` / `afterAll`, as before.
- **`runIsolatedE2e` starts its children with `spawn` instead of `spawnSync`**: the `timeout` of `spawnSync` only kills the direct child. The test hook `spawnSyncFn` is replaced by **`spawnFn`**, called with the same arguments; it must return a child process (`pid`, `exitCode`, `signalCode`, the `exit` event) instead of `{ status }`. `spawnSyncFn` is no longer read. While a file runs, the event loop of the calling process is no longer blocked, so its timers, servers and signal handlers keep working. The returned `results` and `failed` are the same as before, except for the added `timedOut`.
- **`createDistGuard` takes a real lock**: `start()` first takes a folder lock (`<snapDir>.lock`, next to `snapDir`, made with `createDirLock`) and throws when another running process holds it; `restore()` releases it after the backup is put back and verified. Two processes that called `start()` at the same moment used to pass the check together, and one of them could back up the half-built `dist` of the other. A lock whose holder has exited (killed before `restore()`) is taken over by the next `start()`, which then restores first, as before; only the existence of the holder process is checked, because a synchronous build stops the heartbeat. A second guard object in the same process is not blocked.
- **`removeE2eInstance` `targets`**: an item whose `path` does not exist, and that has no `expect` or an `expect` that was itself taken from a missing path (`expect.exists` is `false`), is now rejected (`err.step` is `'targets'`) before anything is moved, unlinked or deleted. Its baseline used to be "nothing there", so the check after the removal always passed and a mistyped path meant no protection. An `expect` taken from a missing path is rejected even when the path exists by now: comparing with "nothing there" protects nothing, and together with `allowAdded` a target that had been emptied was reported as intact. Give that item `optional: true` when the path may really be missing (only exactly `true` counts). An `expect` that is given must be a snapshot, as `snapshotLinkTarget` returns it: a plain object with a boolean `exists` and a plain object `entries`. Anything else is rejected in the same step, with `optional: true` as well; it used to fail only after the links had been removed, or was ignored so that the files of the target were not compared at all. A hole in `targets` (a sparse array) is rejected in this step too; it used to be skipped without a message. `undefined` and `null` still mean "not given"; other falsy values (`false`, `0`, `''`) no longer do.
- **`createServiceManager` `probe`**: a custom probe must return `true` or `false` (or a promise of it). Anything else throws `createServiceManager: invalid return value of opt.probe: must be true or false (or a promise of it)`. Its result used to be judged as truthy or falsy, so a probe that returned the response object treated an error page as ready, and a probe without a `return` waited until the timeout.
- **`probeHttp` `accept` and `identify`**: both may now be async, and both must return `true` or `false` (or a promise of it). Anything else throws `probeHttp: invalid return value of opt.accept: must be true or false (or a promise of it)` (or `opt.identify`). The result used to be judged as truthy or falsy without waiting, so an async `identify` always passed and the service of another project was reused. A callback that throws or rejects still gives `false`, and so does one that has not finished within `timeoutMs` (counted from the request).
- **`createDirLock` `isAlive`**: the lock of another process is taken over because "the process is gone" only when `isAlive` returns exactly `false`. Any other value (`undefined` from a missing `return`, `null`, `0`, a promise) and an `isAlive` that throws now count as "still running", and such a lock is taken over only after its heartbeat is older than `staleMs`. A falsy value used to be enough to take a lock that was still in use, and with an `isAlive` that threw the lock was never judged as left over. The default (`pidExists`) returns a boolean and behaves as before.
- **`killPortListeners` compares the start time before every kill.** The start time of each listener is read together with its PID, and the process table is read again right before each kill; a listener is killed only when the PID is still there with exactly the same start time. A PID that now belongs to another process, that is gone, or that cannot be confirmed is not killed and is not listed in `killed`. When there is a listener but the process table cannot be read, the result is `{ pids: null, killed: [] }` (query failed) and nothing is killed. An injected `exec` now also receives the process-table calls (`src` is `'powershell'` on Windows, `'ps'` elsewhere). On Windows each read takes about one second. The non-Windows branch of `reapShardProcesses` uses the same check and can now report `gone` and `mismatch`; its Windows branch already compared the start time on the same process handle.
- **`acceptPendingShots` accepts the whole batch or nothing.** It now works in three steps. (1) Check, also with `dryRun: true` and without creating anything: besides the existing rules, the batch is rejected when a baseline folder does not exist and cannot be created (its path goes through a link whose target does not exist, through a file, or to a missing drive), when a name in the path cannot be used (characters that the system does not allow, too long; on Windows also reserved names and names that end with a dot or a space), when an existing baseline cannot be written or replaced, and when the file of one baseline is a parent folder of another one. "Cannot be written or replaced" means read-only, no write permission (on Windows this includes an ACL that denies writing or deleting), or held open by a program that does not share writing or deleting; it is tested by opening the file for writing and closing it at once, and by renaming it to its own name, which changes neither its content, nor its modification time, nor its name. A baseline that was protected by an ACL used to be replaced, and the ACL was lost with the old file. (2) Prepare: all folders are created and all screenshots are copied to temporary files (`accept-*.tmp`) next to their baselines; when this fails (no permission, disk full), the temporary files and the new empty folders are removed and no baseline is changed. Each temporary file is also renamed to its own name once, so a folder that lets files be created but not deleted (an ACL) fails here and not in step 3; the temporary files that cannot be deleted are listed in the message. Without a baseline there is no file to test in step 1, so `dryRun` does not see this case. (3) Only then is each baseline replaced by a rename. These cases used to fail while writing, after the labels before them had been replaced. A baseline that another program holds open in a shared way (one that lets others delete the file, as Node.js does) no longer stops the batch: the old baseline is moved aside (`<baseline file name>.*.tmp` in the same folder), the new one takes its place and the old one is deleted. When the old one cannot be deleted, the label still counts as accepted and its path is printed through `log`. A label whose baseline is missing never replaces a file: when there is a file at its place by the time of its turn, that file is kept and the label is not accepted. **Limit**: when a rename fails in step 3, the baselines already replaced are kept; the message lists the accepted and the not accepted labels, and only the latter need another run. This happens when the situation changes after step 1 (a program opens the baseline without letting others delete or rename it, or a file appears at the place of a missing baseline), or when two missing baselines are the same place written in a way that step 1 does not recognize (for example a local path and a network share path). A label whose place is now taken has outdated evidence and needs a new comparison first. If an old baseline that was moved aside cannot be put back, the message gives its path. A baseline that has another hard link is now replaced under its own path only, and the `[accept]` lines are printed after all renames.

- **`acceptPendingShots`**: two labels whose baselines do not exist yet are now compared by the real location of the file (`wsemi` `fsRealPath`), which also follows a **dangling** junction or symbolic link (one whose target folder does not exist yet). Such a pair used to pass the duplicate check, and the second screenshot silently replaced the first one. It is now rejected before anything is written, with the existing message (`… 指向同一標準圖 …，請只採用其一`), also with `dryRun: true`. Baselines that already exist are still compared by file identity (hard links included), and names are still compared without regard to case on Windows.
- **`runShardedE2e` lock file** (`<workDir>/shard.lock`): it is updated during the run and deleted at the end only while its content is still what this run wrote. A lock that was replaced by another run, that cannot be read or deleted, or that is already gone is left alone, and the run still returns its normal result and exit code. It used to be overwritten and deleted without a check, and a lock that could not be read or deleted made the whole call reject. When the lock file is still there at the end, `workDir` is kept as well and one line with its path is printed: `[shard] 警告: 本次之鎖檔刪除失敗(<code>)…` with the system error code when it is still the lock of this run but cannot be deleted, `[shard] 鎖檔未刪除…` otherwise. An update that fails for the moment is written at the next sample. A very short gap remains between the check and the deletion.
- **Takeover guards** (`shard.lock.takeover`, and `p<port>.json.takeover` of `reserveE2ePorts`): released under the same rule, so a guard that expired and was recreated by another process is no longer deleted, and a guard that cannot be deleted no longer makes the call fail.
- **`warnDistStale` `ignore`** (a small change): the expressions are now used without the `g` and `y` flags, and the objects that were passed in are not changed. Their `lastIndex` used to be set to 0 for every file name, which failed for a frozen object. An expression with the `y` flag used to match only at the start of the path; it now matches anywhere, so start it with `^` when the position matters.
- **`createDistGuard` after a refused `start()`**: when `start()` is refused because another running process holds the lock or the backup, `restore()` of the same guard does nothing (`{ restored: false, nFiles: 0 }`, one printed line) and `useBuild()` throws. `restore()` in a cleanup hook used to put back `dist` and delete the backup under the running process. To force a restore (the process id was reused by an unrelated program), create a new guard and call `restore()` directly.
- **`createCdnLocal` `opt.sources`** (accepts more, not breaking): a plain object from another realm (for example one made in a `vm` context) is now accepted. A `Map`, an array, a class instance and a `Proxy` that throws while being inspected are still rejected with the same message.
- **`runShardedE2e` keeps failure messages as they happen** (added, not breaking): each item of `failures` in `<outDir>/group<N>.result.json` now also has `message` (at most 4000 characters), written at the moment the test fails and with an atomic write. When a group is stopped before it ends, the reason of every failure so far is still there; mocha prints the messages only at the end of a run. The returned value, `summary.json` and the printed summary keep their format.
- **`createDirLock().isHeld()`** (added): reads `owner.json` and compares the token on every call, instead of only looking at whether the heartbeat is still running. It is `false` when the lock was never taken, was released, was taken over, is gone or cannot be read.
- **`withAlertHeld(page, { text, count, selector, timeout }, run)`** (added): for a screenshot of an alert that closes by itself (`wsemi` `domAlert`, about 4 seconds). In the same page check that finds the alert it freezes the page's `Date.now`, then it runs `run` (the screenshot), checks that the alert is still there (it throws when it is not), and always restores the clock. Only `Date.now` is frozen, so it does not work for a component that closes with `setTimeout`. The waits of this package work inside `run`; a wait of your own that measures time with the page's `Date.now` must finish before the call. Calls on the same page may be nested or overlap: the clock is restored when the last one ends.
- **`waitGridIdle` and `waitColResizeOverlay`** measure time with the page's `performance.now()` instead of `Date.now()` (not breaking). While `Date.now` is frozen (inside `withAlertHeld`, or by a test that fixes the clock) they used to wait forever.
- **What installers must adapt**: a runner that calls `runIsolatedE2e` must let the rejection end the process with a non-zero exit code (a top-level `await` does), or pass `allowEmpty: true`; a test that injects `spawnSyncFn` must inject `spawnFn`; a `probe`, an `accept` or an `identify` that returns something other than a boolean must convert it; an `isAlive` must return exactly `false` for a process that is gone; an e2e file that leaves out all of its tests under a condition must use `describe.skip` or `this.skip()`; a `targets` item of `removeE2eInstance` that may be missing needs `optional: true`, and its `expect` must come from `snapshotLinkTarget`; a test that injects `exec` into `killPortListeners` must answer the process-table call; a project that gives `createDistGuard` its own `snapDir` must also keep `<snapDir>.lock` out of version control; a script that accepts two labels that point to one baseline through a dangling link must accept only one of them; a script that calls `acceptPendingShots` must clear the read-only attribute, or the ACL that denies writing or deleting, of a baseline first. A scan of the root scripts and the test folders of the 16 packages that use this package found none that needs a change for these points.

### Breaking changes (2026-12-21, third round: `wsemi` `useSync` replaces the `*Sync` helpers; every remaining entry point reads its option bag through `getOptReader`; `maxDiffPixels: Infinity` is no longer valid; timer keys above 2147483647 ms are treated as not given; `killPortListeners` validates its `port`; `createCdnLocal` gains `install`, `suspendInstall` and `stats().routed` / `stats().installed`)

No name, signature or return shape of the package entry (`WPackageToolsE2e`, the default export of every module) changes. The only additions to the public API are the two methods and the extra `stats()` keys of `createCdnLocal` (last bullet below). Valid inputs give the same results as before. This package holds no baseline images, and no red-box geometry changes. What changes is how **invalid, hostile or edge-case input** is handled. The package now needs **`wsemi` 1.9.121 or later**, the first version that has the `useSync` option; with 1.9.120 the six call sites below get a `Promise` where they expect a value.

- **`wsemi` `useSync`**: the five synchronous helpers that `wsemi` removes in its next version (`execProcessListSync`, `execProcessKillPidSync`, `execProcessPortPidsSync`, `fsGetFileHashSync`, and the `Atomics.wait` based sleep) are no longer used. The calls are `execProcessList({ useSync: true })` (`reapShardProcesses`, `listProcessTable`, `describePortOwners`; a failed query still gives `null`), `execProcessPortPids(…, { useSync: true })` (`listenerPids`; a failed query still gives `null`), `execProcessKillPid(pid, { timeout, returnDetail: true, useSync: true })` (`killOwnTree`, `killPortListeners`; never throws, `killPortListeners` judges success by the detail's `ok`), `fsGetFileHash(fp, { type: 'sha256', useSync: true })` (`createDistGuard`) and `delay(ms, { useSync: true })` (`sleepSync`). Every public result is the same as before. **One edge case differs**: `sleepSync` with an unusable `ms` (not given, `NaN`, negative, `Infinity`, above 2147483647, not a number) sleeps 10 ms; it used to wait forever when `ms` was not given or `NaN`.
- **Option bag (`opt`) in the remaining entry points** (`acceptPendingShots`, `assertBaselineMatch`, `assertTextSpec`, `captureStable`, `collectDomText`, `createBaselineCollector`, `createBaselineGate`, `createDistGuard` and its `useBuild`, `createKnownDefect`, `createTempSettings`, `findOrphanBaselines`, `getE2eMode`, `gridContentBox`, `itemsUnionBox`, `killOwnTree`, `launchBrowser`, `listenerPids`, `openCasePage`, `pollUntil`, `probeHttp`, `probeStuckTooltip`, `reapShardProcesses` with `findProcessDescendants`, `listProcessTable`, `describePortOwners` and `judgePortOwner`, `registerCleanupHooks`, `removeE2eInstance` and `snapshotLinkTarget`, `resetAgGridScroll`, `reviewPendingShots`, `rowBoxSel`, `runBaselineCase`, `runIsolatedE2e`, `snapshotBaselines`, `stepShots`, `waitAlertGone`, `waitGridIdle`, `waitUntilExist`, `warnDistStale`): the same rule as the second round now holds for all of them. `undefined` and `null` mean "not given" (the functions that destructured `opt` used to throw a `TypeError` for `null`); an `opt` that is not a plain object (array, string, function, class instance, `Map`, revoked `Proxy`, inherited keys) is treated as `{}` for general keys (the default is used, no property is read, no throw), and a general key that is given but invalid takes its default (`opt.debug === true` prints a warning without the value). Several of these functions used to use such values as they were (for example `assertBaselineMatch` `threshold: 7`, `captureStable` `maxRetries: -1`, `waitUntilExist` timers). A key whose getter throws is handled the same way. The per-key classification is in `sgud/rule/rulebook_optkeys.md`.
- **Keys that decide a write, a delete or a kill (and the protection lists) reject** an `opt` that is not a plain object, and a value that is given but invalid, with `invalid opt: must be a readable object` / `invalid opt.<key>: must be …` (each function's own prefix is kept), **before anything is written, deleted or killed**; they no longer fall back to a default. `acceptPendingShots` `root`; `assertBaselineMatch`, `createBaselineCollector`, `runBaselineCase` `pendingDir` (checked before the comparison, not only when it fails); `reviewPendingShots` `cropDir`; `createTempSettings` `tmpDir` and `forbiddenKeys` (a non-array used to fail later, in the loop that checks the keys, or to be iterated as it was); `createDistGuard` `projRoot` / `distDir` / `snapDir` (`null` is rejected as before) and `useBuild` `mode`; `removeE2eInstance` `instRoot` / `workDir` / `pendingMoves` / `targets`; `reapShardProcesses` `known` / `only` / `selfPid` / `parentPid` and `findProcessDescendants` `protect`; `compareImageDirs` `sideBySideDir`, `writeBaselineIfChanged` `outPath`, `inkRect` `pad`, `canvasInkRects` `alpha` / `bg` (second round, now covered by the same shared test matrix). `killOwnTree` and `killPortListeners` (other than `exclude`) keep general keys: the target of a kill is an argument, not an option.
- **`maxDiffPixels: Infinity` is no longer valid** (`compareImageDirs`, `assertBaselineMatch`, `createBaselineGate`, `reviewPendingShots`): it is not an expected value and takes the default 100 (it used to mean "no limit on different pixels", so any difference passed). Pass a large finite number (for example `Number.MAX_SAFE_INTEGER`) if you really want that. A scan of 19 downstream folders found no caller that passes `Infinity`.
- **`reserveE2ePorts` `noteRetryMs` / `noteTimeoutMs` above 2147483647** are treated as not given and take their defaults (1000, 60000); they used to be clamped to 2147483647. A value of exactly 2147483647 is still valid. A second call of `reserveE2ePorts` in the same process (an existing reservation is extended) now also rejects an invalid `root` or `regDir` before it returns; it used to skip the check.
- **`killPortListeners(port)` validates `port`**: anything but an integer from 1 to 65535 (or a decimal numeric string of one) throws `killPortListeners: invalid port: must be an integer from 1 to 65535` before any query or kill. **`listenerPids(port)` is deliberately unchanged**: an invalid `port` still gives `null` (the "query failed" result), because a downstream test pins that value.
- **Added to `createCdnLocal` (a new feature, no breaking change; opt in by calling it)**: `cdn.install({ wpw, patchFetch, failOnClose })` is a synchronous, idempotent install that returns a restore function. It registers the w-playwright post-launch hook (`wpw` is injected by the caller; `createCdnLocal` still does not import w-playwright), optionally also calls `patchFetch()` (`patchFetch: true`), undoes the hook if the fetch step throws, and rolls back on `restore()`. `cdn.suspendInstall(fn)` (async) removes this instance's install while `fn` runs and reinstalls with the same options afterwards, also when `fn` throws. Only one `createCdnLocal` instance per process can be installed at a time (module-level state); a second `install` throws `E_CDN_ARG`. `stats()` gains `routed: { calls, attached, repeated, failed }` and `installed`. Mocha: `cdn.useMocha({ install: () => cdn.install({ wpw }) })` (no new option); nested `describe` blocks may each call it, and an inner `after` never undoes an install made by an outer block or elsewhere. Nothing changes for code that does not call the new methods. Four downstream wiring files of about 25 lines each (hook registration, optional fetch patch, rollback on a failed second step, no double hooking, restore, temporary removal, a hand-kept launch counter) can shrink to one call each; none of the four compares the whole `stats()` object. A hand-written `wpw.onBrowserCreated((t) => cdn.routeBrowser(t))` keeps working and is not counted by `installed`.
- **What installers must adapt**: **a test that compares the whole object returned by `cdn.stats()` with `deepStrictEqual` must add the two new keys `routed` and `installed`** (the one such case in this package's own tests, `[CL05]`, was updated; the other keys and their values are unchanged); install `wsemi` 1.9.121 or later; code that passed `maxDiffPixels: Infinity`; code that passed an invalid value to one of the write, delete and kill keys above (such a value used to be used as it was or to fail later with a raw error; it now throws at the entry, before anything is touched); code that handed these functions an `opt` that is not a plain object (a class instance, an array) and relied on its properties being read; callers of `killPortListeners` that passed a non-port such as `'abc'` or `0`.

### Breaking changes (2026-12-21, second round: `wsemi` replaces the hand-written process-table query, option reading, atomic file writes, port-array checks and the CDN manifest retry loop; an option bag that is not a plain object is treated as not given, except in the functions whose keys decide a write, a delete or a kill, which reject it; a key that is given but invalid falls back to its default)

No name, signature or return shape of the package entry (`WPackageToolsE2e`, the default export of every module) changes, and there is no new public API (the shared rectangle helpers moved into the internal module `src/rectKit.mjs`, which the package entry does not export). Named exports reached by a deep import change in two modules: `src/reapShardProcesses.mjs` no longer exports `processTableCommand` and `parseProcessTable` (the query and its parsing now belong to `wsemi`; the new export `toProcessTable(rows)` turns the `wsemi` rows into this package's row shape; no downstream package imports the removed names), and `src/writeBaselineIfChanged.mjs` gains `writeBaselineFile(path, buf)` (below). Valid inputs give the same results as before. This package holds no baseline images; the red-box geometry is unchanged (`rectKit` replaces three identical copies of `isRect` / `toRect`). What changes is how **invalid, hostile or edge-case input** is handled, and a few write and kill paths; each change below was measured old against new on the same input.

- **Option bag (`opt`)**: `undefined` and `null` mean "not given" everywhere. An option bag that is given but is not a plain object (array, string, number, function, class instance, `Map`, revoked `Proxy`; a prototype other than `Object.prototype` or `null`; inherited keys are never read) is handled by what the function reads from it:
  - **Functions without a key that decides a write, a delete or a kill treat it as `{}`** (no throw, no property of it is read). It used to throw a `TypeError` (revoked `Proxy`) or to have its properties read (class instance, array, function, inherited key). Affected: `pollUntil(label, fn, null)` (no longer throws), `composeBox`, `captureStableWithBox`, `waitScrollIdle`, `waitStyleSheets`, `waitColResizeOverlay`, `waitDrawerReady`, `planE2eShards` (the missing `files` message follows), `assertE2eBasePort`, `createDirLock`, `genCdnManifest`, `createCdnLocal` and `createServiceManager` (a non-object `opt` rejects with the standard `invalid opt.services` / required-key message instead of a destructuring `TypeError`), `runShardedE2e` (rejects with the `root` message).
  - **Functions that read a key deciding a write, a delete or a kill reject it** with `invalid opt: must be a readable object` (the prefix each function already uses is kept: `killPortListeners: …`, `canvasInkRects: …`, `inkRect: …`; the others carry no prefix), before anything is queried, killed, written, created or changed: `killPortListeners` (`exclude`: no query, no kill), `reserveE2ePorts` (`env`) and `createE2ePortClaimer` (`root`, `regDir`: no registry folder is created, `process.env` is not touched, no reservation is left), `canvasInkRects` (`alpha`, `bg`: before the page is touched), `inkRect` (`pad`; a number or a decimal numeric string is still taken as `{ pad }`), `writeBaselineIfChanged` (`outPath`: no file is written, the baseline is not touched) and `resolveKeepSame` (`keepMaxDiff`, read only when the keep-same mode is on, so a non-object `opt` with the mode off is still not read). These functions used to read its properties (a class instance or an array carrying `outPath`, `regDir`, `exclude` or `env` was honoured), or threw a `TypeError` for a revoked `Proxy`. `compareImageDirs` is unchanged (it already rejected such input).
- **A key whose getter throws**: a general key takes its default (it used to propagate the thrown error); a key that decides what is written, deleted or killed is still rejected, now with the fixed message `invalid opt.<key>: must be …` (`killPortListeners` `exclude`, `reserveE2ePorts` `root` / `regDir` / `env`, `writeBaselineIfChanged` `outPath` / `keepMaxDiff`, `runShardedE2e` `ports` / `workDir` / `outDir` / `officialOnly` / `together`, `createCdnLocal` `manifest` / `stubs` / `sources` / `cacheDir` / `allow` / `loopbackPorts`, `createServiceManager` `services` / `failureMode`).
- **A general key that is given but invalid takes its default** (it used to throw a raw error, be used as it was, or be coerced): `composeBox` `pad` / `margin` / `strokeWidth` / `radius` / `color` / `guardSmall` (`pad: null` was 0, `Infinity` was used as it was); `captureStableWithBox` `mask` that is not an array (a `Set` used to work through `forEach`; it is now ignored), `capture` that is not a function (used to throw a `TypeError`), `coverCheck` that is not a known mode (falls back to the environment variable or `'throw'`); `writeBaselineIfChanged` `maxDiffPixels` (used to throw the `keepMaxDiff` message), `threshold` outside 0 to 1 (was passed to `pixelmatch`: `7` made every difference vanish), `transient`, `writeFile`, `toCompare`; `createServiceManager` `host` (`null`, `''`, a number was put into the URL: `http://null:port/`), `probe` and `log` that are not functions; `killOwnTree` `exec` that is not a function (used to be called, fail and kill nothing); `killPortListeners` `platform` that is not a non-empty string (the query used the default platform while the kill went through `sh kill -9`; both now use `process.platform`); `reserveE2ePorts` claimer `token` that is not a string (`5`, `true`, `{}` used to be turned into a token string, now a random UUID); `canvasInkRects` `alpha: null` and `inkRect` `pad: null` / `neighbors: null` count as not given (`alpha: null` used to be rejected; it now draws with the default 40).
- **Numeric strings and `-0`**: keys read as numbers accept decimal numeric strings and convert them once. `composeBox` used to concatenate a numeric string (`box.right + '4'` gave `'1204'`, the frame was silently missing or misplaced); it now computes. `writeBaselineIfChanged` `keepMaxDiff: '7'` is accepted, and a value of 2^53 or more is rejected with the same `invalid opt.keepMaxDiff` message (it used to be used as it was). `-0` and `'-0'` become `0`.
- **Boolean keys accept real booleans only** (`isbol`; `'false'`, `0`, `1`, `null`, `{}` count as not given and take the default): `captureStableWithBox` `allowNoBox` (was true for `'false'`, `1`, `{}`, `'true'`: those now throw as the default does) and `guardSmall`, `composeBox` `guardSmall` (`0`, `null`, `''`, `NaN` used to switch the guard off; they now keep it on), `canvasInkRects` `trimY`, `createServiceManager` `killForeignOnRestart` (the string `'false'` used to kill the foreign listener; the value now means `false`), `writeBaselineIfChanged` `transient` (`1` used to mean "do not rewrite").
- **Timer keys** (`timeout`, `quietFrames`, `staleMs`, `retryDelayMs`, …) keep their bounds (above 0 / at most 2147483647) and their numeric-string handling; only the way they are read changed.
- **`waitDrawerReady` warnings** (printed with `debug: true`): the `funLog` info is now `{ fn: 'w-package-tools-e2e waitDrawerReady', reason: 'invalid' | 'unreadable' | 'unknown', key }` (it was `fn: 'waitDrawerReady'` with the reasons `selector` / `timeout` / `read` / `unknown` / `selector-syntax`), the warnings follow the order the keys are read, and a getter that throws is reported as `must be …, using default …`. A warning is printed once per tag and key per process.
- **New rejections for keys that decide a kill or a write**: `createServiceManager` `killTree` / `killListeners` that are given but not functions (and `reservation` that is given but not an object, so `false`, `0`, `''` too) throw at construction with `invalid opt.<key>: must be a function` (`…an object`); they used to be swallowed by `cleanup` and `verifyReady` (nothing was killed) or fail with a `TypeError` in `restart`. `reserveE2ePorts` / `createE2ePortClaimer` `root` and `regDir` that are given but not a non-empty string (`''`, `0`, `false`, a non-string) are rejected (`invalid opt.root` / `invalid opt.regDir: must be a non-empty string`; a `regDir` containing a NUL character: `must not contain a NUL character`; they used to fall back to the default, throw a raw `TypeError`, or, for NUL, continue silently without a reservation); `reserveE2ePorts` `env` that is given but not an object throws `invalid opt.env: must be an object` (it used to throw a `TypeError` at the first write, or fall back to `process.env` for `0`, `''`, `false`); `writeBaselineIfChanged` `outPath` that is given but not a non-empty string without a NUL character (`5`, `true`, `false`, `0`, `''`, `{}`, `[]`, a function, a `Symbol`) is rejected at the entry with `invalid opt.outPath: must be a non-empty string` (`…must not contain a NUL character`), before anything is read or written; it used to be handed to the write function as it was, with the type check left to that function. `null` and a key that is not given still mean the baseline path.
- **Port arrays** (`basePorts`, `ports`, `loopbackPorts`) are checked with `wsemi` `chkValues` (`int`, `use: 'port'`); the messages are unchanged. The only input that is judged differently is an array element that is an accessor (it used to be read and accepted, it is now rejected).
- **Process table** (`listProcessTable`, `describePortOwners`, `reapShardProcesses`, `reserveE2ePorts`): the query now comes from `wsemi` `execProcessListSync` / `execProcessList` instead of this package's own scripts. Fields and meaning are the same (measured on a live machine: 282 common PIDs, 0 field differences; Windows PowerShell 32-bit now goes through `Get-CimInstance`). Changes: rows are ordered by PID; the process name of a PID in `describePortOwners` comes from the same table query (the extra `tasklist` / `ps -o comm=` call is gone); on POSIX the start time is parsed as GMT with second resolution (it was local time); a macOS `comm` is reduced to its base name; a row that cannot be parsed makes the whole result `null` (an unparseable row used to be skipped); an `opt.exec` that is given but not a function falls back to the default; an injected `opt.exec` keeps the shape `(prog, args, { src, timeout, maxBuffer }) => { status, stdout, error }` but `src` is now `'powershell'` (Windows) or `'ps'` (other platforms) instead of `'table'`, and `stdout` is the table text that `wsemi` `execProcessListSync` defines (a test stub can recognise the table call by the `WSEMI-PROCLIST` marker in the PowerShell command). Downstream test helpers that read `.image` keep working (`name` is mapped to `image`).
- **Atomic writes** (`wsemi` `fsWriteBufferAtomic` / `fsWriteTextAtomic`): the default `writeFile` of `writeBaselineIfChanged` and `runBaselineCase` (new named export `writeBaselineFile`), the `summary.json` of `runShardedE2e` and the config write-back of `runShardedE2e` write a temporary file in the same folder and rename it, so an interrupted run leaves the old or the complete new file. Differences: a default `writeFile` accepts a `Buffer` or `Uint8Array` only (a string used to be written); failures throw a fixed message without path or system text (`writeBaselineFile: failed to write baseline image`, `runShardedE2e: 寫回設定檔失敗(...)`) and keep the system code in `err.code`; the written file has the default mode (it used to keep the mode of the existing file) and a link at the target is rejected with `invalid fp: must be a file or not exist` (it is neither written through nor replaced); on Windows a target that another process holds open now makes the rename retry a few times and then fail (an in-place overwrite used to succeed); an `outPath` with a trailing separator is rejected. `writeBaselineIfChanged` with `keepSame` treats a **folder** at `baselinePath` as missing and writes (to `outPath`) instead of throwing `EISDIR` while reading it; `fsIsFile(…, { followLink: true })` still sees a link to a file.
- **`killOwnTree`** on Windows without `opt.exec` now kills the tree through `wsemi` `execProcessKillPidSync` (absolute `taskkill.exe`, `/T /F`, hidden window, 10 s limit). An injected `opt.exec` keeps the single command `taskkill /F /T /PID <pid>` (as `killPortListeners` does), so a fake PID never reaches a real kill. The POSIX process-group branch is unchanged.
- **`genCdnManifest`** retries through `wsemi` `pmRetry`: the sequence of fetches and waits (linear back-off, no wait after the last attempt) and the final message are identical for every measured case (12 failure shapes × 2 URLs × `maxAttempts` {1, 2, 3, 5} × `retryDelayMs` {0, 7, 1000, 2147483647}).
- **`compareImageDirs`**: the folder check and the real-path comparison use `fsIsFolder` / `fsRealPath`; measured on 660 `sideBySideDir` cases and 23 `opt` shapes, no case is judged differently. `createDistGuard` decides "real folder, not a link" with `fsGetEntryKind` (32 cases, no difference; a path that does not exist now throws `createDistGuard: path not found` with `code: 'ENOENT'`, which every caller guards against first).
- **Deliberately not switched (measured, not equivalent)**: `createCdnLocal` keeps `err.code` (`getDiagBriefErr` turns every `E_*` code, such as `E_HASH_MISMATCH`, `E_HTTP`, `E_CDN_*`, into `unknown`, and callers and tests compare these codes); `planE2eShards` keeps its own two-decimal rounding (`round(v, 2)` differs from `Math.round(v * 100) / 100` on 16 of 47 values, for example `1.005`, `-2.675`, `-0.005`, and returns `''` for `NaN` / `Infinity`); `listDirLinks` and `removeE2eInstance` keep their `Dirent` link tests and the pruning walk (`fsGetEntryKind` and `fsTreeFolder` do not see a faked `Dirent`, `fsTreeFolder` lists the whole tree before returning and throws for a link used as the root); `warnDistStale` and the user-string sites of `runShardedE2e` (`exclude`, `testDir`) keep `.replace(/\\/g, '/')` (`getClearPathName` also collapses repeated separators and drops a trailing one: 7 of 59 and 8 of 50 user strings are judged differently); `writeBaselineIfChanged` keeps `fs.readFileSync` for the PNG bytes (`wsemi` has no binary reader; `fsReadText` is UTF-8 text). The two `path.relative` sites of `runShardedE2e` use `getClearPathName(…, { sep: '/' })`: identical on Windows; on POSIX a file name with a backslash next to a separator is now treated as a separator (the stricter side: such a path is excluded or rejected).
- **What installers must adapt**: code that relied on a non-object `opt` throwing, on a wrong-typed value being coerced or passed through (`composeBox` `pad: null`, `writeBaselineIfChanged` `threshold: 7`, `createServiceManager` `host: null`, `captureStableWithBox` `allowNoBox: 'false'`, `killForeignOnRestart: 'false'`, a `killTree` that is not a function); a `reserveE2ePorts` caller that passes `root: ''` or `regDir: ''` to mean "default" (leave the key out); a caller that hands `killPortListeners`, `reserveE2ePorts`, `createE2ePortClaimer`, `canvasInkRects`, `inkRect`, `writeBaselineIfChanged` or `resolveKeepSame` an `opt` that is not a plain object (an array, a class instance, a Playwright object) and relied on its properties being read, or a `writeBaselineIfChanged` caller that passes an invalid `outPath` such as `''` to mean "default" (pass `undefined` or `null`, or leave the key out); a default `writeFile` that was handed a string; tests that injected `opt.exec` into `listProcessTable` / `reapShardProcesses` and matched `src === 'table'` (see the shape above); tests that read the old `waitDrawerReady` `funLog` reasons.

### Breaking changes (2026-12-21, defect-fix round: `createServiceManager` `failureMode: 'once'` no longer swallows later failures; `captureStableWithBox` leaves zero-size targets out of the red-box union; `runShardedE2e` rejects a file as `root` and invalid `workDir` / `outDir`, and ignores a non-positive `availMemGb`; `killPortListeners` kills the whole process tree by default; `pollUntil` timers follow the package timer rule; `genCdnManifest --concurrency` and `shardE2e --durations` are checked strictly)

No name, signature or return shape changes. Valid inputs give the same results as before, except the first item (the second and later calls after a failed start) and the zero-size edge case of the second. No baseline image changes unless a red-box target list contained a zero-size target (second item).

- **`createServiceManager`, `failureMode: 'once'` (the default)**: after a service failed to start, the first `startServersOnce()` call still rejects with the original error, but the later calls (and calls made while the first is still running) used to resolve normally, as if the service were up. They now reject too, with an `Error` whose `code` is `'E2E_START_FAILED'`, `service` is the service name, `cause` is the original error and whose message contains the original message. `'once'` still does not retry, and a later call does not start the services listed after the failed one; `only: [...]` naming another service still starts that one; `cleanup()` resets everything. `'sticky'` is unchanged (every later call rejects with the same error). A wrapper that called `startServersOnce()` again after a failure and relied on it returning now has to handle the rejection (or fix the start failure, which it used to hide).
- **`captureStableWithBox`, zero-size targets**: a target whose width or height is 0 (`display: none`, a detached box, an empty rectangle) no longer takes part in the union frame. `['#a', '#h']` with `#h` hidden used to stretch the frame towards the page origin; it now frames `#a` only, like `'#a'`. The cover check already skipped such targets. When every target has no size, the default is unchanged (it throws before the screenshot); with `allowNoBox: true` the picture is now returned without a frame (it used to carry a point-sized frame at the zero-size position). `itemsUnionBox` and `gridContentBox` already left zero-size content out.
- **`runShardedE2e`**:
  - `opt.root` must be a directory (a link is followed to its target); a path to a file used to pass the existence check and fail later with another message. The message is still `runShardedE2e: invalid opt.root: must be an existing directory`.
  - `opt.workDir` and `opt.outDir` are write and delete targets: when given (not `undefined` / `null`) they must be a non-empty, non-blank string without a NUL character, otherwise it throws `runShardedE2e: invalid opt.workDir: must be a non-empty string` (or `…must be a non-blank string`, `…must not contain a NUL character`; the same for `opt.outDir`), before anything is created. They used to fall back to the default silently (for example `workDir: 5`, `''`).
  - `opt.availMemGb` must be a finite number above 0 or a decimal numeric string. `NaN`, `Infinity`, `0`, a negative number and non-numeric values are now treated as not given and `os.freemem()` (in GB) is used; with `debug: true` one line `[shard] invalid opt.availMemGb: must be a positive number, using default os.freemem() in GB` is printed. They used to reach the memory guard as they were (`Infinity` / `NaN` switched the guard off, a negative or zero value forced one instance).
- **`killPortListeners`**: the JSDoc already promised the process tree; the POSIX branch only sent `kill -9` to the listener. Without `opt.exec` it now uses `wsemi` `execProcessKillPidSync` for every listener: Windows `taskkill /T /F` (absolute path, hidden window), other platforms list the descendants with `ps` and send `SIGKILL` from the deepest to the listener (only the listener when `ps` fails). The process decides by the real `process.platform`; `opt.platform` still selects the listener query. An injected `opt.exec` (test stub) keeps the single-command form (`taskkill /F /T /PID` or `kill -9`), so fake PIDs never reach a real kill. A child that outlives its listener on POSIX is now killed with it.
- **`pollUntil`**: `timeout`, `interval` and `attemptTimeout` follow the rule of the other wait functions: a number or a decimal numeric string, above 0 and not above 2147483647 (the `setTimeout` limit), converted once; a value that is given but not valid (`Infinity`, `NaN`, `0`, a negative number, a number above the limit, `'0x10'`, `'abc'`, `''`, a boolean, `null`, an array, an object) is treated as not given, and the default is used: `timeout` 30000, `interval` 200, `attemptTimeout` none (the per-check limit stays the time left before `timeout`). Nothing throws for these three keys (`pollUntil: invalid opt.timeout` / `opt.interval` is gone; a bad `label` or `fn` still throws, they are required). Numeric strings such as `'200'` are now accepted (they used to throw). `timeout: Infinity` (an accident of the 2026-11 clamp, no known user) no longer waits "for ever": it is now treated as not given, so the wait ends after 30000 ms; give 2147483647 (about 24.8 days) for a very long wait.
- **`genCdnManifest --concurrency`**: only a decimal positive integer is accepted (`/^[0-9]+$/`, then 1 to 16). `0x10`, `0b11`, `1e1`, `2.0`, `+4`, ` 4 ` and the like used to be accepted through `Number()` or rejected for the wrong reason; they now exit with code 2 and `genCdnManifest: invalid --concurrency: must be an integer from 1 to 16`.
- **`shardE2e --durations`**: the value must be a JSON object. A valid JSON value that is not an object (`5`, `"x"`, `[1]`, `null`, `true`) used to pass and was treated as `{}` by the planner; it now exits with code 2 and `invalid --durations: must be a JSON object` (the message for text that is not JSON is unchanged). The option takes JSON text only; a file path was never supported.
- **What installers must adapt**: tests that expect `startServersOnce()` to resolve after a failed start; callers that pass `workDir` / `outDir` / `availMemGb` in one of the forms above; callers that pass `pollUntil` `timeout: Infinity` (it now means the default 30000 ms) or rely on an invalid `timeout` / `interval` throwing; scripts that pass `--concurrency` or `--durations` in one of the rejected forms.

### Breaking changes (2026-12-20, `itemsUnionBox` with `fit: true`: buttons and form fields are judged by their computed style; Gitea issue #368)

A link-styled `<button>` (no border, no background, no padding) was always framed by its element box, so the inner edge of the red frame touched the text, while a `<span>` with the same look was outset by `inkPad`. Both now frame the same way. No name, signature or option changes; the measured frame changes, so baseline images can change.

- `<button>`, `<input>`, `<select>` and `<textarea>` have a visible boundary only when their computed style shows one (background colour that differs from the backdrop, at least three border sides, box shadow or background image): the rule ordinary elements already follow. The browser's default control styles have a background or a border, so unstyled controls keep their frame.
- Always bounded, as before: `img`, `svg`, `canvas`, `video`, and now stated per type `<input type="image">` and natively drawn checkboxes, radios, range sliders and colour swatches (computed `appearance` other than `none`).
- A borderless control still counts as visible content (its value and option text are not DOM nodes): `input` `button` / `submit` / `reset` use the content box (like the text of a `<button>`), all others the element box (native decorations such as the arrow of a select are painted in the padding). It is outset by `inkPad` like any other borderless element.
- **Which frames change**:
  1. the target is a borderless button: its text or icon ±`inkPad` (an icon button whose only content is one `svg` child: exactly that `svg`, no outset, as for a transparent wrapper);
  2. the target is a borderless input, select, textarea or file input: element box ±`inkPad` (input buttons: content box ±`inkPad`);
  3. an unbounded container that holds a borderless button (the content shrinks from the button box to its text or icon), or whose only visible content is one borderless field (now outset);
  4. a neighbour of the target (sibling clamping and the popup hit test) is a borderless button: its text or icon counts, not its transparent padding, so the frame usually gains room; if the button sits inside a small bounded wrapper, a hit on the padding now detects the wrapper. `::before` / `::after` icons inside a button are still detected.
- `graphics: false` does not restore the old judgement.
- **What installers must adapt**: run the baseline comparison after upgrading; images that frame a borderless button or field, a container of one, or a target next to one may change. Regenerate them only with authorisation and review each image. A downstream workaround that replaced `itemsUnionBox` with `inkRect` for link-styled buttons can be removed.

### Breaking changes (2026-12-14, second round: invalid-input error messages follow one fixed English format; `compareImageDirs` accepts decimal numeric strings for `threshold` and `maxDiffPixels`; the Node-side `typeof x === 'function'` checks use `wsemi` `isfun`)

What does not change: every exported name, signature and return shape; what a valid call returns; which inputs are rejected and which fall back to a default (the rules of the entry below stand); `package.json` version; existing baseline images. What changes is the wording of the messages for **invalid input** and, for `compareImageDirs`, the two numeric keys named below.

- **Message format.** Every message that reports an invalid argument or option is now `invalid <name>: must be <description>` (English, fixed wording, never echoing the value; `<name>` is the parameter, `opt.<key>`, `opt.<key>[<index>]` with 0-based indexes, or a command-line flag), usually with the function name in front (`resolveE2ePort: invalid basePort: must be an integer from 1 to 65535`, `planE2eShards: invalid opt.files: must be a non-empty array of non-empty strings`, `createCdnLocal: invalid opt.sources[0]: must be a url listed in the manifest`). The messages of the command-line tools `tools/genCdnManifest.mjs`, `tools/reviewPending.mjs` and `tools/shardE2e.mjs` follow the same format (for a flag with a fixed set of values or names the message lists the allowed ones, for example `invalid argument: must be one of --pending, --since, ...`, and it no longer repeats the unknown word). Messages that report an operation, a state, the environment or an internal fault (lock held by another process, instance folder in use, a failed step, `E2E_REGEN` conflicts, "no `e2e-*.test.mjs` found" and the like) are not invalid-input messages and keep their wording. Changed in `acceptPendingShots`, `assertBaselineMatch`, `assertTextSpec`, `canvasInkRects`, `compareImageDirs` (the two `sideBySideDir` path messages), `createBaselineGate` (and the `--langs`, `--names`, `--write-mode` flag messages), `createCdnLocal`, `createDirLock`, `createDistGuard`, `createKnownDefect`, `createServiceManager`, `createTempSettings`, `findOrphanBaselines`, `genCdnManifest`, `inkRect`, `itemsUnionBox`, `killPortListeners`, `listDirLinks`, `loadCdnManifest`, `normalizeShots`, `planE2eShards`, `pollUntil`, `removeE2eInstance`, `reserveE2ePorts`, `resolveE2ePort`, `reviewPendingShots`, `rowBoxSel`, `runBaselineCase`, `runIsolatedE2e`, `runShardedE2e`, `stepShots`, `waitAlertGone`, `writeBaselineIfChanged`. The per-message list (old and new wording) is in `sgud/rule/rulebook_message.md` (§3), and `test/unit-*.test.mjs` pins each new message.
- **Debug warnings of `runShardedE2e`** (printed only when `opt.debug` is `true`): the line for an option that was replaced by its default is now `[shard] invalid opt.<key>: must be <description>, using default <default>` (it used to be `[shard] 選項非預期: <key> 須為 …, 改用預設 …`).
- **`createCdnLocal` indexes.** In the messages about `opt.sources[<index>]` the index counts from 0 (as `opt.stubs[<index>]` always did); it used to count from 1.
- **`compareImageDirs` `threshold` and `maxDiffPixels`** accept a decimal numeric string (leading and trailing whitespace removed, converted once; the same rule as `wsemi` `isenum`): `'0.2'` is 0.2 and `'50'` is 50. Numbers behave as before. `''`, whitespace only, `'0x10'`, `'abc'`, the string `'Infinity'`, `'1e400'`, booleans, arrays and wrapper objects are still invalid and fall back to the default (0.1 and 100) without throwing; the number `Infinity` is still valid for `maxDiffPixels`; a warning is printed only when `opt.debug` is `true`. A value outside the range (`threshold` outside 0 to 1, a negative `maxDiffPixels`) is invalid in string form too.
- **Internal.** The Node-side `typeof x === 'function'` and `typeof x !== 'function'` checks in `src/` now use `wsemi` `isfun` (the checks inside functions that are serialized and run in the page, such as the bodies given to `page.evaluate`, keep `typeof`). The results are the same.
- **What installers must adapt**: usually nothing. Look for code or tests that compare an error message of this package with the old Chinese or earlier English wording (match on the new wording, or on `invalid <name>:`), and for a script that reads the `[shard] 選項非預期` debug line.

### Breaking changes (2026-12-14, one rule for numeric, port, PID and boolean options: decimal numeric strings are accepted, other invalid values are rejected or ignored; timers above 2147483647 ms are treated as not given; `killPortListeners` validates `opt.exclude`; JSON files with a BOM are read)

Valid numeric input is unchanged: a call that passes real numbers in range, or leaves the option out, behaves as before. What changes is the handling of values that used to slip through. Details per item follow; the rules are tested in `test/unit-inputChecks.test.mjs` (`[IC01]` to `[IC48]`, plus `[IC09b]` and `[IC44b]`) and recorded in `sgud/rule/rulebook_input.md`.

- **Timer options (milliseconds)** (`createDirLock` `staleMs`, `createServiceManager` `pollMs`, `portReleasePollMs`, `ownerRetryMs`, `genCdnManifest` `retryDelayMs`, `createCdnLocal` `pollMs`, `killPortListeners` `timeout`, `reserveE2ePorts` `waitPollMs` (its `waitTimeoutMs` is a deadline compared with the clock, not a timer delay, so it accepts any positive safe integer), `runShardedE2e` `groupTimeoutMs`, `progressMs`, `treeSampleMs`, `portWaitMs`, `waitScrollIdle`, `waitStyleSheets`, `waitColResizeOverlay`, `captureStableWithBox` `scrollTimeoutMs`, `scrollIdleTimeoutMs`, `preWaitMs`, `styleTimeoutMs`): a number or a decimal numeric string in the documented range (1 to 2147483647, or 0 to 2147483647 where 0 is meaningful) is used; everything else is treated as not given and the documented default applies (a warning only when the function has an `opt.debug`). **Before**, a value above 2147483647 was used as given, and Node fires a timer with such a delay after about 1 ms (with a `TimeoutOverflowWarning`), so a "very long" timeout ended at once and a poll loop became a busy loop; a numeric string was ignored or rejected depending on the option; `NaN`, `Infinity` and hexadecimal strings were used or rejected depending on the option. The Node-side sleeps of this package now use `wsemi` `delay`, which takes 10 ms for an invalid value (this is how `waitUntilExist` treats an invalid `polling`: it used to poll about every 1 ms, now every 10 ms; a valid `polling` is used as given).
- **Ports** (`resolveE2ePort` `basePort`, `runShardedE2e` `ports`, `reserveE2ePorts` `basePorts`, `createCdnLocal` `loopbackPorts`): an integer from 1 to 65535 or its decimal numeric string. A decimal string is now accepted (and converted once); a hexadecimal string, a fraction, a boolean, an array or a `BigInt` is rejected with a fixed message that does not echo the value (`resolveE2ePort: invalid basePort: must be an integer from 1 to 65535`, `runShardedE2e: invalid opt.ports: must be an array of integers from 1 to 65535`, `reserveE2ePorts: invalid basePorts: must be an array of integers from 1 to 65535`). `reserveE2ePorts` ignores an invalid element of `avoid` instead of using it.
- **`pidExists(pid)`**: only an integer from 1 to 2147483647 (or its decimal string) is probed; `0`, negative numbers, fractions, hexadecimal strings, `null`, booleans, arrays and objects return `false` without reaching `process.kill` (`kill(0, 0)` and negative values address process groups on POSIX).
- **`killPortListeners(port, opt)`**: `opt.exclude` must be an array of PIDs (integers or decimal strings); anything else throws `killPortListeners: invalid opt.exclude: must be an array of integer PIDs` **before any process is queried or killed** (a protection list is not silently replaced by the default `[process.pid]`; `undefined` and `null` still mean the default). `opt.timeout` follows the timer rule above.
- **Geometry and counts** (`captureStableWithBox` rectangle targets, `canvasInkRects` `rects`, `alpha`, `bg`, `inkRect` `pad`, `itemsUnionBox` `inkPad`, `planE2eShards` `instances`, `availMemGb`, `waitScrollIdle` `quietFrames`): finite numbers or decimal numeric strings are used (strings are converted once); `NaN`, `Infinity`, hexadecimal strings and booleans are rejected with the message the function already had (or, for the wait functions, treated as not given).
- **Boolean options** (`keepSame` of `writeBaselineIfChanged` and `runBaselineCase`, `collect` of `runBaselineCase`): only a real boolean is honoured. **Before**, a string such as `'false'` was truthy and turned the mode on; now a non-boolean value is treated as not given and the environment variable (`E2E_BASELINE_KEEP_SAME`, `E2E_COLLECT`) decides.
- **JSON files** (`loadCdnManifest` file path, the shard config, the lock `owner.json`, the port registry files, the shard result files, `reviewPendingShots` evidence files): read with `wsemi` `fsReadJson`, so a leading UTF-8 BOM is removed before parsing (a file saved by a Windows editor with a BOM used to fail as "cannot be parsed"; for `owner.json` a BOM made the lock look half-written and judged by time only). The `code` in the `loadCdnManifest` message is still `ENOENT` and similar for read errors and `PARSE` for content errors. The text after `無法解析(` in the `runShardedE2e` config error is now a fixed phrase instead of the `JSON.parse` message.
- **Folder removal** (`createDirLock`, `createDistGuard`, the default `rmDir` of `removeE2eInstance`, the leftover sweep of `createCdnLocal`): done by `wsemi` `fsDeleteFolderSafe`. A target that is not a real folder (a regular file, a symbolic link, a junction) is not removed and the call fails (the sites that swallowed errors keep swallowing); links inside a folder are removed as links only. The retry budget is kept at about the former total wait. The failure message of `removeE2eInstance` after `刪除失敗(` is now `failed to delete instance folder` plus the code.
- **Error text** (`pollUntil`, `createBaselineCollector`, `runBaselineCase`, `warnDistStale`, `createCdnLocal`): taken with `wsemi` `getErrorMessage`. An `Error` with an empty message gives an empty string (it used to give `Error`), a thrown value whose `message` cannot be read (a revoked `Proxy`) no longer makes `pollUntil` throw a `TypeError` instead of its timeout error.
- `compareImageDirs`: the checks of `dirA`, `dirB` and `opt.sideBySideDir` now use `wsemi` `chkPath`; the messages are the ones documented on 2026-12-13. `threshold` and `maxDiffPixels` now accept decimal numeric strings (2026-12-14, see below).
- **What installers must adapt**: usually nothing. Look for (1) code that passed a string such as `'false'` or `0` as `keepSame` or `collect` and relied on the old truthiness; (2) tests that match the old wording of the messages listed above (a copy of the new wording is in `unit-inputChecks`); (3) a timer option above 2147483647 ms that "worked" because it fired at once. Existing baseline images are not changed; no dependency is added (`wsemi` modules `chkFsResult`, `fsDeleteFolderSafe`, `fsReadJson`, `getErrorMessage`, `isenum`, `iseint`, `delay`, `pmMap`, `sep`, `fsGetFileBasicHash`, `isPidAlive` are part of the declared range, checked against the installed 1.9.113).

### Breaking changes (2026-12-13, `compareImageDirs` validates `dirA`, `dirB` and `opt`: a missing directory throws; file names are paired exactly; `sizeA` and `sizeB` are added)

Details and the full list of accepted values are in §2.14. The comparison itself (the layers `bytesEqual` ⊂ `rgbaEqual` ⊂ `withinTolerance`, `equivalent` and the drift points, `rgbaDiff`, `rgbaDiffBox`, `maxChannelDelta`), the default tolerance (`threshold` 0.1, `maxDiffPixels` 100), the side-by-side image and every other function are unchanged. A call that passes two existing directories and a plain-object `opt` (or none) gets the same result as before, plus the two new fields `sizeA` and `sizeB` on every entry of `files`, except in the cases listed under "Calls that change" below (a `pattern` with the `g` or `y` flag, an invalid `pattern`, `threshold`, `maxDiffPixels` or `drift`, names that differ only in case, a broken symbolic link in `dirB`).

- **Before**: a directory that did not exist was treated as holding no files, so `compareImageDirs('./typo', './also-typo')` returned zero files and zero differences; a non-string `dirA` or `dirB` (`undefined`, `null`, a number) was treated the same way (`fs.existsSync` answers `false` for an invalid type and Node prints a deprecation warning); a path that named an existing file stopped with the system `ENOTDIR`; `opt: null` stopped with a `TypeError` and an `opt` that was not an object (a string, say) was read as if it were one; an invalid value for `pattern`, `threshold`, `maxDiffPixels` or `drift` was used as given (a `TypeError` for a non-RegExp `pattern`, implicit conversion for the numbers). `dirB` was tested with `existsSync` (not case-sensitive on Windows) while `onlyInB` was a case-sensitive set difference, so on Windows a file whose name differed only in case (`Shot.png` in `dirA`, `shot.png` in `dirB`) was compared and also listed in `onlyInB`.
- **Gap**: a wrong or not yet created directory produced a result that looked like "everything is identical" (when both sides were missing or empty, nothing told it from a real zero-difference run; when only one side was missing the other side's files showed up as `onlyInA` or `onlyInB`); and the result for case-only names depended on the platform.
- **Now**: `dirA` and `dirB` must be non-empty path strings naming an existing, readable directory, otherwise the call throws a fixed message that names the parameter and never echoes the value or the path (`compareImageDirs: invalid dirA: must be a non-empty path string`, `compareImageDirs: invalid dirA: must be an existing readable directory`, and the same for `dirB`; `dirA` is checked first, both before `opt` and before anything is written). An existing empty directory is still valid. `opt` may be `undefined` or `null` (unset) or a plain object (prototype `Object.prototype` or `null`; own properties only); anything else (a primitive, an array, a function, a `Map`, a class instance, a revoked `Proxy`) throws `compareImageDirs: invalid opt: must be a readable object`. A bad `pattern`, `threshold` (outside 0 to 1), `maxDiffPixels` (negative, `NaN`, not a number) or `drift` falls back to its default without throwing (a warning goes to `opt.funLog` or `console.warn` only when `opt.debug` is `true`); `sideBySideDir` is a write target and still throws when given and invalid. Names are paired exactly as listed, on every platform: `Shot.png` in `dirA` and `shot.png` in `dirB` are two files, the first is `missingInB` (and in `onlyInA`), the second is in `onlyInB`, and neither is compared. A `pattern` with the `g` or `y` flag is applied through a copy without those flags (it used to skip every other file because of `lastIndex`), and the caller's RegExp is not touched. Each entry of `files` carries `sizeA` and `sizeB`, `{ width, height }` for `status: 'sizeMismatch'` and `null` otherwise.
- **Calls that change from a result to a throw or to another result**: a missing or non-directory `dirA` or `dirB` (a result of zero files, or only `onlyInB`, becomes a throw); `opt: null` or `opt` as a primitive, array, function, class instance or `Map` (a `TypeError` or an ignored value becomes a throw or, for `null`, an unset `opt`); a string such as `'50'` for `maxDiffPixels` or a `threshold` outside 0 to 1 (used as given before, the default now); a `pattern` that is not a RegExp (a `TypeError` before, the default now); names that differ only in case on Windows (compared before, `missingInB` plus `onlyInB` now); a broken symbolic link in `dirB` whose name matches `pattern` and exists in `dirA` (`missingInB` before, because `existsSync` follows the link; the link is now paired by name and reading it stops with the system `ENOENT`); a `pattern` with the `g` or `y` flag (every other file was skipped before, all files are listed now); a `drift` entry whose `files` is given but not a RegExp (`''`, `0`, `false`: treated as unset before, the whole `drift` is invalid now and falls back to `[]`). The reason for pairing by exact name: on a case-sensitive file system the two names are two files, a rename that only changes case is a difference worth seeing, and one rule gives the same result everywhere.
- **What installers must adapt**: (1) give two existing directories; where an empty result used to mean "no old pictures yet", test for the directory first and skip the call when it is missing; (2) pass `opt` as a plain object, or leave it out; (3) pass numbers in range for `threshold` and `maxDiffPixels` (decimal numeric strings are accepted from 2026-12-14); (4) where a comparison must treat names that differ only in case as one file, unify the case on both sides before the call; (5) a test that compares a whole `files[]` entry or the whole return value with `assert.deepStrictEqual` needs the two new keys `sizeA` and `sizeB` on every entry (the entries of this package's own `unit-compareImageDirsExt` needed this); a `summary` object is unchanged (no new key).
- Existing baseline images are not changed by this release; the check runs before any file is read or written. No new dependency (`wsemi` is already one; `getOptReader` is part of 1.9.112, the lowest version in the declared range).

### Breaking changes (2026-12-12, the cover check of `captureStableWithBox` also probes the top edge of the target)

The cover check (`opt.coverCheck`, default `'throw'`; environment variable `E2E_COVER_CHECK`) used to probe only the centre of a selector or Locator target (and of the `probe` of a measure-type target). It now probes a second point: the horizontal middle of the target, 6 px below its top edge. If the topmost element at that point is neither the target, a descendant of it nor an ancestor of it, the target is reported as covered (`<name> 之上緣(往下 6px)被 <element> 蓋住`) and the default mode throws. The three modes keep their meaning (`'throw'` throws, `'warn'` only prints `[box-covered]`, `'off'` skips the check) and the default is unchanged. The centre probe and its message are unchanged; when both points are covered only the centre is reported, with the message of before.

- **Layouts that change from pass to throw** (all of these must hold): the target is a selector or Locator target (or a measure-type target with a `probe`); its centre is not covered (otherwise it threw before); it is taller than 6 px and not taller than its visible area (the viewport intersected with every scrolling or clipping ancestor); its top edge is inside the viewport (`top >= 0`); and the point 6 px below the top edge is hit by another element, that is, the other element covers more than 6 px of the top edge. Examples: a fixed or sticky title band or toolbar that overlaps the first rows of a list or table after the target was scrolled into view; a sticky table header over the first data row; a floating panel, dropdown or toast that overlaps the upper part of the target while the centre stays visible; a card whose upper part is below a fixed header.
- **Layouts that still pass**: a cover of 6 px or less at the top edge; covers with `pointer-events: none` (not hit by `elementFromPoint`); the target's own descendants or ancestors on top; targets taller than their visible area (left out on purpose: such a target is usually a whole panel or page whose top edge may legitimately sit under a header, so a covered top edge of it is not detected, see the known gaps below; the `scrollTall` handling is unchanged); targets whose top edge is already above the viewport (`top < 0`) or within the last 6 px of it; targets 6 px high or less; rectangle targets; `coverCheck: 'warn'` and `'off'`.
- **Why**: a target whose top is covered gets a red box that lies on the covering element in the picture (SKILL §7.3-5: the target must be fully inside the visible range), yet it passed the centre-only check. The top edge was chosen instead of "the visible top of the scrolling container", which only knows clipping by scroll containers, not fixed or floating layers, and needs the container to be found first.
- **Known gaps** (top edge covered but still passing; stated by the 2026-12-12 external review and kept as limits, see `sgud/rule/rulebook_cover.md` §3): a target taller than its visible area whose top edge is inside the viewport and covered; a target whose top is cut off by its own scrolling container with no other element over it (the probe point lands outside the container, on an ancestor of the target); only the first element of a measure-type union (`itemsUnionBox` of several elements) is probed; `overflow: clip` ancestors are not counted as clipping; a target inside a shadow root is reported as covered by its host (this is the behaviour of the centre probe before this change, not new).
- **Upgrade**: run the suite once with `E2E_COVER_CHECK=warn` and search the output for `之上緣(往下 6px)`; each hit is a picture whose box sits on the covering element, normally fixed by changing how the target is brought into view (scroll offset, closing the floating layer), and only an intended overlap gets `coverCheck: 'off'` for that call. `'warn'` and `'off'` can also be kept until the survey is done.
- Existing baseline images are not changed by this release (the check runs before the capture); a case that now throws fails before any comparison or write, in compare mode and in regeneration alike. No new dependency.

### 新增（2026-12-12，`compareImageDirs` 之 `maxChannelDelta`、`onlyInA`、`opt.sideBySideDir`；文件補〈升版視覺比對〉範例與〈WebGL 頁之啟動旗標〉）

- `compareImageDirs`（§2.14）：各檔新增 `maxChannelDelta`；回傳與 `summary` 新增 `onlyInA`；`opt.sideBySideDir` 給了才對差異檔寫並排圖（左 A、中 B、右差異遮罩）。皆為加法：既有欄位、簽章與預設行為不變，未給 `sideBySideDir` 時不寫任何檔；唯一新增之拋錯為 `sideBySideDir` 給了而無效（先於讀取來源檔與任何寫入）。**使用端若以 `assert.deepStrictEqual` 比對整個 `summary` 物件，須補 `onlyInA` 鍵**（本庫 `unit-baselineTools` 即因此補 `onlyInA: 1`）；**若比對整筆 `files[]` 元素或整個回傳物件，另須補 `files[]` 每筆新增之 `maxChannelDelta`、`sideBySide` 兩鍵與回傳之 `onlyInA`**，或改以逐欄位比對。
- README：§2.13 補〈升版視覺比對（離線、固定本機副本）〉可執行範例（已實跑一次）；§2.15 補 WebGL 頁於無頭 Chromium 之啟動旗標（結論：旗標組下 WebGL／WebGL2 已可用，不必另加旗標；後備旗標為經 `opt.args` 附加，本機驗證無害、未驗證必要）。`src/` 之 `launchBrowser`、`chromiumLaunchArgs` 不變，標準圖不受影響。

### Breaking changes (2026-11-30, mount-point directory junctions are treated as links)

A Windows junction that points to a volume GUID path (`\\?\Volume{...}\...`) is reported by `lstat` as an ordinary folder; only the directory listing (`Dirent.isSymbolicLink()`) reports it as a link. Link detection before removing or cleaning now follows the directory listing.

- **`listDirLinks`**: such a junction is now listed (its `target` is `null`) and not walked into, also when it is the root itself (previously not listed, and the folder it points to was walked, so links inside that folder were listed). On Windows other reparse points that the directory listing reports as links are listed as well. New named export `isLinkPath(p)`.
- **`removeE2eInstance`** (and the clean-up of `runShardedE2e`): such a junction is removed as a link only; nothing in the folder it points to is removed or moved (previously links inside that folder were removed, and files under such a junction in `testPending` were moved out). `runShardedE2e` now rejects a source tree containing one before creating any instance (previously failed while copying).
- **`snapshotLinkTarget`**: such a junction is recorded as a link (previously the folder it points to was included in the snapshot).
- **`createDistGuard`**: a `distDir`, `snapDir` or `buildDir` that is itself such a junction is now refused, with the same message as for an ordinary junction (previously accepted).
- Ordinary folders, files and junctions behave as before. Baseline images are unaffected; no new dependency.

### Breaking changes (2026-11-30, path containment in `createDistGuard` and `runShardedE2e`)

Whether one path is inside another is now decided segment by segment (wsemi `isPathInside`) instead of by testing for a leading `..` string. A name that merely begins with `..` (`..dist`, `..work`, `...`) is a normal child of its parent.

- **`createDistGuard`**:
  - A `distDir` or `snapDir` inside `projRoot` whose path below it begins with such a name is now accepted (previously rejected as outside `projRoot`).
  - Nesting of `snapDir` and `distDir`, and of `buildDir` and `distDir` in `useBuild`, is now rejected also when the nested part begins with such a name (previously accepted, so `restore` or `useBuild` could delete the backup or the build folder).
  - When `distDir` is an ancestor of `projRoot` through such a name, the error now reports it as `projRoot` or its ancestor (previously "must be inside `projRoot`").
  - A path containing a NUL character is rejected when the guard is created (previously creation succeeded and a later call failed).
- **`runShardedE2e`**:
  - A `workDir` that is an ancestor of `root` through such a name (for example a project folder named `..proj`) is now rejected (previously accepted).
  - A `workDir` or `outDir` inside `root` whose relative path begins with such a name is now left out of the instance copy (previously copied; for `workDir` that copies the work folder into the instance created within it).
- All other inputs behave as before. Both checks stay purely lexical (symbolic links and junctions are not resolved). Baseline images are unaffected; no new dependency.

### 行為變更（2026-11-27，`reserveE2ePorts` 之 `noteOwn` 提供完成之觀察點：回傳 Promise、`onTrace` 事件、取樣失敗有界重試；`opt.tableAsync` 文件化為正式注入點）

- **新增**：`noteOwn(child)` 回傳 `Promise<{ ok, attempts, reason }>`（原回傳 `undefined`），於涵蓋該 child 之那次取樣已寫入預約檔後解開；永不 reject、不同步拋錯；child 無效亦回傳已解開之 Promise。`opt.onTrace` 增 `note-attempt`、`noted`、`note-failed` 三事件；`createServiceManager` 之 `onTrace` 增 `own-noted`；選項 `noteTries`（3）、`noteRetryMs`（1000）、`noteTimeoutMs`（60000）。細節見 §2.12〈記錄完成之觀察點〉。
- **行為變更（取樣失敗改為有界重試）**：行程表查詢回 `null`（或逾時、拋錯）原本**不寫、不重試、不告知**，預約檔無該服務之身分，下次開跑與 `restart` 無從依身分確認殘留；現每輪最多嘗試 3 次（間隔 1 秒），用盡以 `ok:false` 告知。**不等待之使用端行為不變**（回傳值被忽略、重試在背景進行、計時器與查詢行程不阻擋行程結束，`[RA12]`、`[RA13]`）；差別只在：①原本一次失敗即放棄之取樣，現多試 2 次；②單次查詢逾 `noteTimeoutMs`（預設 60 秒）即終止該行程表查詢指令（原無上限，懸置之 PowerShell 會一直留著）；③取樣內部拋錯、`tableAsync` 同步拋錯或回非陣列，原會使 `noteOwn` 同步拋錯或於背景回調中成為未捕捉例外（即 `createServiceManager` 之服務啟動因此失敗或測試行程崩潰），現一律收斂為結果（`sample-error`、`table-failed`）。
- **行為變更（寫預約檔只寫本持有鏈之檔）**：`noteOwn` 之取樣原會把本實例之行程寫進該埠之預約檔，**不核對該檔是否屬本持有鏈**；現只寫屬本持有鏈（`token`、`E2E_PORT_HOLD`）者，預約檔不存在或屬他人者跳過；屬本持有鏈之檔一個都沒寫成才以 `no-reservation` 告知。正常使用（預約檔為本實例所建）不受影響；影響只在 `pinned`（`E2E_PORT_OFFSET` 已指定）而該埠已被他人預約之情形——原會把本實例之身分寫進他人之預約檔。
- **`opt.tableAsync`（正式注入點）**：`(cb, ctx) => void`，每次取樣嘗試呼叫一次，取得後 `cb(table)`（`table` 為 `{ pid, ppid, startMs, image }` 陣列），查詢失敗 `cb(null)`；`ctx` 為 `{ timeoutMs }`（本次查詢之上限即 `noteTimeoutMs`，供實作逾時時終止查詢，可忽略）；非陣列視同 `null`、`cb` 只取第一次、同步拋錯、回傳之 Promise 被拒絕（`async` 函數拋錯）或逾 `noteTimeoutMs` 不回調皆視為該次失敗。原為未文件化之接縫（使用端借用以在測試取得事件），現寫入 JSDoc；`(cb)` 之舊簽名相容（`ctx` 為新增之第二參數）。
- **使用端改法（建議）**：原以輪詢預約檔並設時限（如 120 秒）等「記有服務行程」者，改為 `await reservation.noteOwn(child)`，再讀一次預約檔斷言（`r.ok` 為 `false` 時 `r.reason` 寫明原因；全機滿載時取樣可能用盡重試，此時如實失敗而非等到逾時）；借用 `opt.tableAsync` 取事件者改用 `opt.onTrace` 之 `noted`／`note-failed`。
- **對標準圖之影響：0**（不碰截圖與比對）。**新增依賴**：無。

### 行為變更（2026-11-26，`w-playwright` 升 `^1.0.6`：`launchBrowser` 之安裝有真實上限、轉出 `INSTALL_BUDGET_MS`／`LAUNCH_HOOK_TIMEOUT_MS`；`createCdnLocal` 之接線文件改以啟動後鉤子為首選）

- **行為變更（安裝變為有限時）**：`launchBrowser` 預設帶 `autoInstall: true`，受管瀏覽器缺檔時之安裝，過去**無時限**（子行程懸置即永遠等）；現受 `opt.installTimeout` 限制，預設 `INSTALL_BUDGET_MS`（目前 15 分鐘，取自 w-playwright），逾時結束安裝子行程樹並以 `E_INSTALL`（`browser installation timed out`）reject。**受影響者**：首次安裝需時逾 15 分鐘之極慢線路（改給較大之 `installTimeout`、或先 `await wpw.ensureChromium({ timeout })` 備妥）；瀏覽器已備妥者（CI 預先 `ensureChromium`、本機已裝）完全不受影響。`installTimeout` 與其他鍵同樣原樣交 w-playwright（`[LB13]`）。另 **w-playwright 之 `ensureChromium` 之 `timeout` 預設由 0（不限）改為 15 分鐘**（破壞性，屬 w-playwright；使用端依賴「不限時」者須明確給 `{ timeout: 0 }`）。
- **新增（不改既有行為）**：`launchBrowser.mjs` 與入口 `WPackageToolsE2e` 具名轉出 `INSTALL_BUDGET_MS`、`LAUNCH_HOOK_TIMEOUT_MS`（取自 w-playwright，本套件不另定義；入口之鍵於 `launchBrowser` 之後增 2 個，以固定下標取入口鍵者須留意）。使用端 `before`（內含 `launchBrowser`，可能遇首次安裝）請 `this.timeout(LAUNCH_HOOK_TIMEOUT_MS)`；與 `cdn.ensure()` 同一 `before` 者之建議值見〈Installation〉之〈瀏覽器之取得與啟動〉第 7 點。
- **文件（`createCdnLocal` 之接線）**：啟動出口之接線首選 `wpw.onBrowserCreated((t) => cdn.routeBrowser(t))`（一行；自設 `setBrowserTypeForTest` 替身亦生效，見 §2.13、`[CE16c]`）；`routeLaunch(next)`／`useMocha({ install })` 保留為不依 w-playwright 之選項。**`createCdnLocal` 系列仍只依 wsemi，未新增對 w-playwright 之依賴**（`[LH04]`）。
- **使用端改法（建議）**：①`package.json` 之 `w-playwright` 範圍升至 `^1.0.6`；②刪除各自約 25 行之 `setBrowserTypeForTest` 接線（含各測試替身內之 `routeLaunch(next)` 包裝與「替身不得直呼 `next()`」之靜態守門），改於測試共用處 `wpw.onBrowserCreated((t) => cdn.routeBrowser(t))`，`after` 呼叫其還原函數；③啟動瀏覽器之 `before` 時限改 `LAUNCH_HOOK_TIMEOUT_MS`（自 `w-playwright` 或本套件取），不再沿用 mocha 全域之 180 秒或自刻 `PW_INSTALL_BUDGET_MS`。
- **本庫測試**：7 處 `before` 啟動瀏覽器者改掛 `this.timeout(LAUNCH_HOOK_TIMEOUT_MS)`（`unit-launchBudget` `[LH06]` 盤點守門）；新增 `[LB13]`、`[LH01]`～`[LH06]`、`[CE16c]`；盤點輔助 `stripComments`／`matchParen` 移至 `test/tools/srcScan.mjs`（與 `unit-childProcHide` 共用）。
- **對標準圖之影響：0**（只改時限、轉出常數與文件；旗標組、截圖與比對不變）。**新增依賴**：無（`w-playwright` 範圍 `^1.0.5` → `^1.0.6`）。

### 行為變更（2026-11-25，`createCdnLocal` 偵測清單內網址被使用端 route 放走；`opt.sources`、`opt.stubs`、`opt.loopbackPorts`、`routeLaunch`、`useMocha`；旗標組加 `--disable-smooth-scrolling`）

- **破壞性（偵測變嚴；原通過之使用端可能轉紅）**：`createCdnLocal` 之觀察者過去只記「清單外」之外部請求，**清單內之網址被使用端自設之 `route` 以 `continue()` 放走**（請求直達真實來源；連網時頁面照常載入、測試照過，斷網才紅）不被偵測。現於請求完成時（`requestfinished`）核對：清單內之網址之請求若不是由本地副本供應，記為違規（理由「清單內之網址未由本地副本供應」），`assertNoViolation` 與 `close()` 照常拋 `E_CDN_EXTERNAL`。**受影響者**：使用端之 `route`（context 層或 page 層）對清單內之網址 `continue()`、自行 `fulfill`、或 `fetch()` 後轉供者——改為 `fallback()`（交還本處理器）；context 層之 `route` 亦可於 `routeBrowser` 之前註冊（後註冊者先執行，先註冊者看不到已被本處理器 `fulfill` 之請求），page 層 `page.route` 恆先於 context 層、只能 `fallback()`。**不受影響**：未自設 `route`、其 `route` 不涵蓋清單內網址、對清單內之腳本／樣式表 `abort()` 或 `fulfill` HTTP 錯誤狀態之故障模擬（Chromium 發 `requestfailed`，見 §2.13 限制②之一）。偵測方式：搜測試端之 `route(` 處理器中之 `.continue(`、`.fulfill(`（200 之自有內容）、`.fetch(`。不提供關閉之選項（不做向後相容）；確須對清單內網址 `continue()` 者，改於測試內以 `fallback()` 並以 `opt.sources`／`opt.stubs` 供應所需內容，或在該 describe 以 `useMocha({ guard: false })` 暫不夾斷言（自行承擔）。
- **新增（不改既有行為）**：`createCdnLocal` 之 `opt.sources`（清單內之網址取自本機檔，照清單校驗）、`opt.stubs`（空腳本）、`opt.loopbackPorts`（只放行指定回送埠；與 `allowLoopback` 之優先序見 §2.13）、實例方法 `routeLaunch(next, ...args)`、`useMocha(opt)`；`stats()` 增 `sourced`、`stubs` 兩鍵（以 `deepStrictEqual` 比對整個 `stats()` 者須增列）。`E_CDN_SOURCE`、`E_CDN_ROUTE` 兩個錯誤碼。純新增者不接線即與改版前相同。
- **旗標組**：`chromiumLaunchArgs` 由七項增為八項，末尾加 `--disable-smooth-scrolling`（前七項與順序不變；`launchBrowser` 呼叫端自給語系時送出之 `args` 為「前六旗標＋`--disable-smooth-scrolling`＋呼叫端 `args`」，即旗標組去語系後之七項）。**對標準圖之影響：預期 0**——本機 Chromium 159 之 headless shell 預設已為非平滑（同一鍵盤捲動之位置序列於旗標有無下逐位相同，`e2e-launchBrowserScroll`；加 `--enable-smooth-scrolling` 才出現中間位置），截圖皆於捲動靜止後取得；旗標之作用是使「鍵盤與滾輪之捲動即時到位」不依賴預設值與主機作業系統之動畫設定（動畫進行中之按鍵可能被吞，測試讀到目標位置後立即按鍵會時序競賽）。確屬需要平滑捲動者於 `opt.args` 給 `--enable-smooth-scrolling`（附加於旗標組之後，實測可開啟）。使用端有以固定下標取 `chromiumLaunchArgs`（如 `args[6]`）者不受影響（前七項不變）。
- **新增依賴**：無（`package.json` 之 `version` 與 `dependencies` 未動）。

### 新增（2026-11-25，測試不連 CDN：`createCdnLocal`、`genCdnManifest`、`loadCdnManifest`、`createDirLock`、`tools/genCdnManifest.mjs`）

- **純新增**：不改既有公開函式與行為，不改 `package.json` 之依賴（沿用 wsemi `fsDownloadFileVerify`、`getTrace`、`maskDiagText`）；使用端不接線即與改版前完全相同。**對標準圖無影響**（只改測試端取得外部資源之來源；清單依 sha256 釘選，頁面載入之位元組與 CDN 現行檔相同）。
- **使用端接線**（逐項，見 §2.13）：①以 `tools/genCdnManifest.mjs` 依產品之 CDN 網址表產生清單並入版控；②於測試端單一啟動出口呼叫 `routeBrowser`、載入時呼叫 `patchFetch()`、`before` 呼叫 `ensure()`（掛 `this.timeout(cdn.hookTimeoutMs)`）、前後以 `violationMark()`／`assertNoViolation()` 夾住；③快取資料夾（預設 `test/_cache/cdn`）列入 `.gitignore` 與 `.npmignore`；④首次執行須能連 CDN 下載（之後離線可跑，`W_CDN_OFFLINE=1` 可強制離線）。
- 錯誤之型別為帶 `code` 之 `Error`（`E_CDN_EXTERNAL` 等），不是 `TypeError`；依 `instanceof TypeError` 判斷「網路失敗」之使用端程式碼須留意。

### 行為變更（2026-11-24，截圖就緒條件補樣式表與捲動；`pollUntil` 每次判斷之期限；`runIsolatedE2e` 隱藏視窗；新增 `warnDistStale`、`createDistGuard`）

- **背景**：使用端回報（使用端之回饋）——①高負載下截到 CSS 未載入之素頁（截圖之就緒條件不含「樣式表已載入」，素頁本身穩定、連拍相同即被回傳）；②`captureStableWithBox` 於平滑捲動進行中呼叫 Playwright `scrollIntoViewIfNeeded`（底層為 CDP 之瞬間捲動），進行中之動畫被截斷於中途（實測 scrollTop 停 254 而非 267），即使目標本已完整可見；③`pollUntil` 只在兩次判斷之間檢查逾時，判斷卡住（對被壓垮之後端 `fetch`）時超過 `opt.timeout`；④`runIsolatedE2e` 起子行程未帶 `windowsHide`，背景執行時每個 mocha 行程彈一個視窗；⑤以後端 serve 已建置之 `dist/` 開頁之 e2e，`src/` 改動未建置進 `dist/` 時看不到紅；暫時以新建置覆蓋 `dist/` 再還原之工具各使用端各自手寫。
- **變更**：
  - `captureStable`：凍結 SMIL 之後、`fonts.ready` 之前等 `<link rel=stylesheet>` 載入（`waitStyles`，預設 `true`；`styleTimeoutMs` 預設 30000）。逾時仍載入中、或 http(s) 同源者載入失敗（404、連線重設）時：strict 拋錯（產製端不寫素頁），否則印 `[style-not-ready]` 後續行（交由比對揭露）。`waitStyles:false` 為改版前之行為。
  - `captureStableWithBox`：量框前先等樣式表（同一組選項，照常透傳，本處不拋錯）；有捲入對象時，捲入前先等進行中之捲動結束（`waitScrollIdle`，預設 `true`；`scrollIdleTimeoutMs` 預設 3000，逾時印 `[box-scroll-busy]` 後照常）。`waitScrollIdle:false` 為改版前之行為。新增模組 `waitStyleSheets`、`waitScrollIdle`（§1.1）。
  - `pollUntil`：每次判斷與距整體逾時之剩餘時間競賽（夾在 2^31-1 毫秒內），新增 `opt.attemptTimeout`；`fn` 收到 `ctx = { signal, attempt }`（被放棄者 abort）。**期限內完成之判斷，回傳值、錯誤訊息、最後一次錯誤之覆寫規則與改版前相同**；不同處只有：最後一次判斷跨過整體逾時者不再等（改版前會等其完成、其成立仍回傳成功），以及 `fn` 多收一個參數（使用端盤點：全部呼叫皆為無參數之行內箭頭函數，不受影響；把「會用第一參數之既有函數」直接當 `fn` 傳入者須包一層）。
  - `runIsolatedE2e`：兩條啟動路徑皆帶 `windowsHide: true`；前景（有主控台）呼叫時子行程沿用該主控台，輸出不變。本庫 `src/`、`tools/`、`toolg/`、`test/` 之全部 child_process 呼叫皆已帶之（`test/unit-childProcHide.test.mjs` 守門）。
  - 新增 `warnDistStale`、`createDistGuard`（§1.3），不改既有行為；使用端改用與否由各自決定。
  - 新增之選項之非預期輸入（型別不符、非正數、非函數）視為未給、改用預設，不拋錯；`createDistGuard` 之路徑類選項與 `useBuild` 之 `buildDir`／`mode` 例外（遞迴刪除之對象，給了而無效即拋錯）。`[style-not-ready]` 之告警與拋錯訊息中之網址只留來源與路徑（晚於 1.0.107；此前只遮憑證樣式之查詢值）。
- **對標準圖之影響**：**正常頁面不變**——樣式表已載入者不等待（多一次 `page.evaluate`）；無捲動進行者只多等約 3 個影格，量框與截圖不變（`e2e-readyWaits` `[SI-03]`：開與關之量框相同；`e2e-captureEquivalence` 之凍結複本對照照常全綠）。會改變截圖時點者只有兩種「原本截到未就緒畫面」之情形：截圖時樣式表仍載入中（改版前截到素頁）、平滑捲動進行中（改版前截在動畫中途）——兩者原本即屬時序造成之不穩定，既有標準圖若恰為該等畫面則與正常產製者不同。另：Chromium 159 之 headless（w-playwright 1.0.3 所帶）預設不播放程式觸發之平滑捲動動畫（實測 `behavior:'smooth'` 即時完成，加 `--enable-smooth-scrolling` 才有動畫），故現行預設環境下第②種情形不會發生。升版後以全量比對確認（全域技能 role-coder-for-test-e2e §7.11 之單趟收集），差異逐張依 §7.9 判。
- **行為改變（非像素）**：strict（產製端、`E2E_STRICT_CAPTURE=1`）下，頁面有逾時仍載入中或同源載入失敗之樣式表即拋錯——頁面本就引用不存在之同源樣式表者須修正頁面或傳 `waitStyles:false`；`pollUntil` 之判斷耗時接近 `timeout` 者，最後一次判斷跨過逾時即失敗（改版前可能「遲到而成功」）。
- **新增依賴**：無。

### 行為變更（2026-11-21，旗標組加 `--lang=zh-TW`；`w-playwright` 升 `^1.0.3`）

- **背景**：Chromium 159（headless shell revision 1255，即 `playwright-core 1.65.1`）不再繼承主機系統語系，應用程式語系預設 en-US（156、revision 1248 繼承主機）。generic 字族（`sans-serif` 與未指定字族）與 CJK 後備字型隨該語系而定：Windows 繁中主機上，拉丁字由微軟正黑體變 Arial、中文字由微軟正黑體變 Microsoft YaHei（簡體字形），行高亦變（14px 時 19 → 16）。Playwright context 之 `locale` 只改 `navigator.language`、不改字型，故無法以 context 選項補回。語系未固定時，標準圖之字型隨「執行機器之系統語系」與「Chromium 修訂」而變。
- **變更**：`chromiumLaunchArgs` 由六旗標增為七項，末尾加 `--lang=zh-TW`（其餘六旗標與順序不變）。`launchBrowser` 預設之命令列恰一個 `--lang=zh-TW`，**不隨執行機器之系統語系而變**。`w-playwright` 1.0.3 起於呼叫端 `args` 無語系開關時另補主機系統語系；旗標組已自帶語系開關，故其視為呼叫端明給而不補（`launchBrowser` 之接線測試於模擬之主機語系 en-US、ja-JP、de-DE 下驗證命令列仍恰一個 `--lang=zh-TW`）。
- **呼叫端自給語系**（`opt.args` 含語系開關——`--lang=…`、`-lang=…`、`--LANG=…`、`--lang`、`--lang=` 皆算；或 `opt.lang` 為語系字串〔2～3 字母語言碼加以 `-` 相接之子標籤，至多 35 字元〕或 `false`）：`launchBrowser` 不帶旗標組之 `--lang`，**最終命令列之語系開關恰為呼叫端所給者**；`opt.args` 與 `opt.lang` 並存時以 `opt.args` 為準（`opt.lang` 被 w-playwright 忽略）；`opt.lang:false` 不帶任何 `--lang`（回到 Chromium 159 之 en-US）；`opt.lang` 為無效值視為未給，仍用 `zh-TW`。`opt.args` 內自給兩個語系開關者原樣保留兩個（w-playwright 之規則，呼叫端自負）。`opt.lang`（w-playwright 之自用鍵）本就原樣交給 `wpw.launchChromium`，其行為不變。
- **注意**：`opt.args` 任一元素無效而使整個 `args` 被捨棄時（見下 2026-11-13 條），`--lang=zh-TW` 隨旗標組一併失去，w-playwright 改補主機系統語系——截圖失去確定性；呼叫端只給合法旗標。
- **對標準圖之影響**：①對 156 時代產製之標準圖（156 繼承 zh-TW 主機）：159 加本旗標於 6 種樣本頁之截圖與 156 **逐位元相同**（本套件 2026-11-21 前一輪調查之實測），故預期多數不必重產。②對於 Chromium 159 且**未固定語系**時產製之標準圖（字型為 Arial、Microsoft YaHei）：本旗標使字型改回微軟正黑體，該等圖會變，須重產。③「旗標組改動即全部標準圖須重產」之既有警語於本次之意義：受影響範圍理論上為全部（命令列變了），實際是否變動取決於標準圖產製時之瀏覽器修訂與語系，**以升版後之全量比對為準**（全域技能 role-coder-for-test-e2e §7.11 之單趟收集：`E2E_COLLECT=1` 比對、審差異、`--accept` 採用）；差異逐張依 §7.9 判，只落在有效內容改變者才採用。④未驗：真 Chrome、Edge、完整 Chromium、有頭模式與非 Windows（本套件只驗 headless shell；字型斷言限 Windows）。

### Breaking changes（2026-11-13，改經 w-playwright 啟動；移除 `launchChromium`、`launchChromiumCore`）

**預期不影響標準圖像素**（推測，下游須實測確認）：適用於預設呼叫（`launchBrowser()` 或只附加非功能開關之旗標，未給 `ignoreDefaultArgs`）——Playwright 版本相同（playwright-core 1.64.1，headless shell revision 1248；w-playwright 於實裝版本不符時拒絕啟動，故能啟動即為此版）、六旗標相同；命令列只多停用一個功能 `AutofillAiWalletPrivatePasses`（Chromium 之自動填入功能），Playwright 之預設停用清單不變——`[LB07]` 以 Playwright 之 `<launching>` 紀錄（`DEBUG=pw:browser`）讀實際命令列：恰一個 `--disable-features`，其集合＝Playwright 預設∪守門功能，六旗標皆在。呼叫端自給功能開關或 `ignoreDefaultArgs` 者，合併結果與舊路徑不同（見下），像素可能改變。新舊兩路徑未做同頁截圖之直接比對（舊路徑屬未經 w-playwright 之啟動，本輪不執行）；本套件無標準圖，內部之像素測試（`e2e-captureEquivalence` 等）於新路徑全綠；使用端升版後跑一次比對，若有差異即停下回報，不得逕自重產。

- **移除 `launchChromium`、`launchChromiumCore`**（模組 `src/launchChromium.mjs`、`src/launchChromiumCore.mjs` 與 `WPackageToolsE2e` 入口之兩鍵），不保留相容層。深層引用 `w-package-tools-e2e/src/launchChromium.mjs` 者改為 `import wpw from 'w-playwright'` 並呼叫 `wpw.launchChromium({ ...原選項, autoInstall: true, installDeps: true })`（`autoInstall` 維持缺檔自動安裝；`installDeps` 維持舊版於 Linux 缺系統相依時之 install-deps，限制見〈Installation〉第 2 點；不改用 `launchBrowser`，以免多六旗標而改變像素），`devDependencies` 加 `w-playwright`。其單元與全新環境下載之測試移由 w-playwright 涵蓋（`unit-ensureChromium`、`api-autoInstall`）；差異：舊之並發案以下載輸出計「三行程合計只下載一次」，w-playwright 之並發案斷言「各行程至多安裝一次、全部啟動成功」，合計下載次數未再斷言。
- **`launchBrowser` 改呼叫 `wpw.launchChromium({ headless: true, autoInstall: true, installDeps: true, ...opt, args: [...六旗標, ...opt.args] })`**（原經本套件之 `launchChromium` 直呼 playwright 之 `chromium.launch`）；`opt.autoInstall`、`opt.installDeps` 非布林值（含 `undefined`、`null`）時改用本函數之預設 `true`（不交由 w-playwright 之預設 `false`）。呼叫端可見之差異：
  - 命令列之 `--disable-features` 由 Playwright 預設串改為 w-playwright 合併之一串（預設＋`AutofillAiWalletPrivatePasses`＋呼叫端自給者），恆為 `args` 之最後一個元素；呼叫端於 `opt.args` 自給之 `--disable-features` 吸收進此串（原為兩串並存，Chromium 只取最後一串，使 Playwright 預設串失效）。呼叫端自給之 `--enable-features` 另合併為唯一之一串（Playwright 預設啟用項＋呼叫端項），其中屬守門功能、或同時被呼叫端停用之項目剔除。
  - **`opt.args` 任一元素無效**（非字串、前後有空白、不以 `-` 開頭、等於 `--`、`--single-argument`、含控制字元、功能項非 ASCII 等，全表見 w-playwright README），或連同旗標組之元素數逾 10000（改版當時旗標組為六項，附加逾 9994 項；2026-11-25 起旗標組為八項，附加逾 9992 項，呼叫端自給語系時為去語系之七項，附加逾 9993 項）時，**整個 `args`（含旗標組）視為 `[]`**，只留守門之一串而照常啟動（原為 Playwright 拋錯或原樣傳入）——截圖將失去確定性旗標；呼叫端只給合法旗標。`ignoreDefaultArgs: true` 不支援（視為 `[]`）。`headless`、`channel`、`executablePath`、`ignoreDefaultArgs` 由 w-playwright 檢測，非預期之值視為未給（`debug: true` 時提示）。
  - **錯誤改為 w-playwright 之固定詞彙錯誤**（帶 `code`：`E_LAUNCH`、`E_LAUNCH_TIMEOUT`、`E_BROWSER_MISSING`、`E_INSTALL`、`E_ENV`、`E_PW_VERSION`、`E_LOGON_GUARD`），不附 Playwright 原錯誤（原錯誤只交呼叫端自給之 `opt.funLog('launch-error', …)`）；依 Playwright 訊息文字判讀者改判 `err.code`。
  - 環境變數 `PWDEBUG` 為 inspector 模式之值、`SELENIUM_REMOTE_URL` 有值時拒絕啟動（`E_ENV`；細節見〈Installation〉第 6 點）；`W_PLAYWRIGHT_LOGON_GUARD` 開啟時，非 headless shell 之啟動先讀錯誤密碼次數，≥1、帳號已鎖定或讀不到即 `E_LOGON_GUARD`（非 Windows 一律拒絕）；依賴樹之 playwright-core 非 1.64.1（如以 overrides 換版）即拒絕（`E_PW_VERSION`）。
  - 自動安裝：原以 playwright 之 `cli.js install --only-shell|--no-shell chromium` 安裝（輸出繼承主控台、未隱藏視窗、安裝失敗訊息只含離開碼），改由 w-playwright 安裝（隱藏視窗、`--no-remove`；安裝輸出交 `opt.funLog`，不再印到主控台；失敗為 `E_INSTALL`）；安裝種類同前（無頭且未給通道為 headless shell，其餘受管者為完整 Chromium），`channel: 'chrome-for-testing'` 亦列為受管。Linux 之 install-deps 原可於主控台互動輸入 sudo 密碼，現不接主控台輸入（見〈Installation〉第 2 點）。
  - `opt` 可另給 w-playwright 之自用鍵 `debug`、`funLog`、`onTrace`；`autoInstall`、`installDeps` 可由 `opt` 以布林值覆寫。`opt` 本身須為物件（`null` 於讀 `opt.args` 時即拋原生 `TypeError`，與改版前相同，非 w-playwright 之固定詞彙錯誤）。
- **依賴**：`dependencies` 移除 `playwright`，新增 `w-playwright ^1.0.1`。接線測試 `test/api-launchBrowserWiring.test.mjs` 以 `wpw.setBrowserTypeForTest` 驗證本套件之啟動經 w-playwright。

### 行為變更（2026-11-09，pixelmatch 8 之比對度量；使用端既有標準圖之比對結果可能改變）

**會動到比對結果**（不動標準圖像素本身）。本套件之比對依賴由 `pixelmatch ^7.2.0` 升為 `^8.0.0`；介面（函數名、參數、回傳）不變，新增 `pixelmatchOpt` 匯出。

- **度量改變，無選項可還原**：7.x 以 YIQ 平方距離判定（`> 35215·threshold²`，灰階〔三通道同差〕恆約差 27 級即判為差異）；8 起以 OKLab 之 toe 校正明度 Lr 與色度 a、b 計 HyAB 距離（`|ΔLr| + √(Δa²+Δb²)`），距離大於 `threshold` 即判為差異。同一 `threshold: 0.1` 下，不透明灰階之臨界為 23～29 級（近黑較敏感：黑對 24 級灰判為差異；近白較寬：白對 227 判為相同）；色度差亦不同（`#ff0000` 對 `#ff2020` 7.x 判為差異、8 判為相同）。灰階全表（65536 對）8@0.1 與 7.2.0@0.1 判定一致 98.96%。反鋸齒偵測之邏輯於不透明圖兩版相同。
- **半透明像素**：`checkerboard`（半透明像素混色之背景）7.2.0 即有且預設 true，但圖樣不同（7.2.0 以位元組偏移取模，紅通道背景恆為 48；8 以像素索引之雜湊），兩版對半透明像素之判定僅約 83～88% 一致；`checkerboard:false`（疊白底）不是 7.2.0 之預設，亦不能還原。
- **所選參數**（集中於 `src/pixelmatchOpt.mjs`，各比對處一律展開，下游自行呼叫 pixelmatch 者沿用同值）：`threshold: 0.1`、`includeAA: false`、`checkerboard: true`。維持 0.1 之理由（量測：330 張真實標準圖之取樣 110 張＋17 種擾動；真實 Chromium 跨版本渲染差異對；灰階全表）：①雜訊類擾動（亮度 ±8／±16、單點雜訊 ±12／±20、模糊 σ0.5）皆通過，與 7.x 相同，0.08 以下即開始誤報；②真實跨版本渲染差異對之計數與 7.2.0 相同或相近（比值 0.77～1.18）；③文字、色塊、邊框、陰影、1px 平移、亮度 ±40 之真實改變皆被抓到，與 7.x 相同，0.16 以上開始漏掉亮度 ±40；④灰階判定與 7.2.0@0.1 之一致率於 0.1 最高。不放大 `threshold` 或 `maxDiffPixels` 以吸收差異。
- **8 比 7.x 更敏感之處**（屬度量本身，非參數所致）：近黑區之 16～31 級明度差（整張亮度 +24 時深色區被計入，7.x 為 0）、飽和色之 16～31 級色偏（2000 個單點各自隨機色偏 ±28 時，7.x 平均計 1.0 像素、8@0.1 平均計 91.3 像素）。**已知限制**：疊在有色塊上之半透明遮罩 alpha 改變（.3→.45）7.2.0 與 8@true 皆偵測不到，僅 `checkerboard:false` 可；低對比之主色微調（#1976d2→#1e88e5 等，每通道差 ≤ 約 19 級）兩版皆偵測不到。
- **使用端既有標準圖之處置**：升版後比對失敗者，不得以放寬 `maxDiffPixels`／`threshold`、整批重產吸收。逐張判定「是否只因度量而失敗」：以 7.2.0 與 8.0.0 對**同一對**（標準圖、當次截圖）各算一次差異像素數（`npm i --no-save pixelmatch7@npm:pixelmatch@7.2.0` 暫裝舊版對照、不寫入 package.json，兩者以同一組選項 `{ threshold: 0.1, includeAA: false }` 呼叫，8 另加 `checkerboard: true`）；7.2.0 之計數 ≤ `maxDiffPixels` 而 8 之計數 > `maxDiffPixels`，且差異圖（`testPending` 三聯組之 `diff`）顯示差異落在近黑區明度、飽和色色偏、半透明邊緣等 8 較敏感之處、**目視確認畫面內容確實未改變**者，才屬「只因度量而失敗」，只重產這些張（定點重產，逐張列入回報）；兩版計數皆 > 容差者依一般流程查成因（真實改變、不穩定、不可固定之值）；兩版皆通過者無須處理。全量執行之使用端以收集模式（`E2E_COLLECT=1`）取得全部不符證據後依上述逐張判定，再 `reviewPending.mjs --accept` 採用。
- **守門**：`unit-compareMetric` 固定 8 之判定與所選參數——回到 7.x 之判定、改 `threshold` 預設、拿掉 `checkerboard`、改 `includeAA`、或任一 `pixelmatch(` 呼叫不展開 `pixelmatchOpt` 皆會失敗（變異驗證 8 個變異體全數擊殺）。

### 行為變更（2026-11-05，試綁定增第 5 種；殺殘留後偵測失敗不當成可用）

不影響標準圖像素；**沒有占用時埠與行為不變**，只在占用或偵測失敗時才走到：

- **`checkPortFree` 增第 5 種試綁定 `{ host: '::', ipv6Only: true }`**（§2.12）：`ipv6Only` 之 `::` 占用者原本四種皆偵測不到，不會換埠，服務與之並存時就緒核對拋 `E2E_PORT_NOT_OWN` 而重跑仍選同一埠；現在被占用就換埠（`reserveE2ePorts`、`runShardedE2e` 皆然），訊息之位址記為 `::(ipv6Only)`。前四種之選項與順序不變。直接使用 `checkPortFree` 的回傳值者：不可用時 `host` 可能為 `'::(ipv6Only)'`（原只有四個位址字串）。
- **殺殘留後等待釋放時偵測失敗（`null`）視為仍忙**（原被當成全部可用而取得該埠）：等滿 5 秒仍失敗即換下一個位移，`err.blocked` 之 `code` 為 `PROBE_FAILED`，訊息寫明偵測子行程失敗。只在同專案殘留預約被回收、殺殘留行程後、偵測子行程又失敗時才遇到。

### 行為變更（2026-11-05，就緒核對監聽者身分；`restart` 查不到不續行）

不影響標準圖像素；沒有占用時埠與行為不變。**使用端之正常服務不必改**（`shell:true`、`npm run serve` 皆可判定）；收嚴之處（本套件不做舊版相容）：

- **`createServiceManager` 就緒後核對監聽者身分**（§2.4）：探測通過而監聽者不是自建行程或其存活子孫即拋 `E2E_PORT_NOT_OWN`，查不到拋 `E2E_PORT_OWNER_UNKNOWN`。不分是否導入 `reserveE2ePorts`。**會受影響者**：launcher 先結束、服務由孫行程接手者（改為直接 spawn，或給 `opt.verifyOwner`）；單元測試以假 child（`{ pid: 1 }`）與假 probe 使用管理器者（給 `verifyOwner: async () => {}`）。
- **`restart` 查不到監聽者即拋錯**（原為只記錄就續行）；無論是否導入。
- **`reselect` 用盡**：訊息多一段觸發本次重選之埠與占用者，`err.trigger` 為 `[{ port, owners }]`；行程內監聽者自行補占用者之程式可移除。
- **`killOwnListeners` 回傳多 `tableOk`**：`false` 表示身分未知（監聽者或行程表查不到），此時 `skipped` 不代表他人占用。
- **`describePortOwners`「查無監聽者」改字**：寫明可能為僅綁定未監聽之 socket 或保留埠；比對該字串者須調整。
- **查埠逾時 5 秒改 60 秒**（`PORT_QUERY_TIMEOUT_MS`；`describePortOwners`、`killOwnListeners`、`runShardedE2e` 收尾；`listProcessTable` 由 30 秒改同值）：只影響查詢真的失敗時多久才回報。
- **`listProcessTable` 改走作業系統 API**（`NtQuerySystemInformation`，不編譯 C#，無暫存檔；輸出欄位與語意不變；不可用或自我核對不符時退回 `Get-CimInstance`）：實測與舊法 PID、父 PID、起始時間（毫秒）、映像名逐筆相同；約 300 行程時無負載 0.33 秒對 0.43 秒、CPU 2 倍超載 5.5 秒對 33 秒。下殺之身分判準不變。

### 行為變更（2026-11-05，自動換埠；拿掉讀其他行程環境區塊之證據）

不影響標準圖像素；沒有占用時埠與行為不變。新增 `reserveE2ePorts`（opt-in，§2.12），未呼叫者行為不變。

- **`runShardedE2e` 之埠被占用時**：原為預檢失敗即拋錯，現改用下一個空的位移槽（至多 `portTries`）並持有預約；要維持舊行為給 `portTries: 1`。含 `officialOnly` 之第 0 組改為等待基準埠（至多 `portWaitMs`）。回傳值之 `groups[].offset` 為實際位移。沒有占用時第 i 組仍為 i×portStep。
- **移除 `env-marker`、`instance-cwd` 兩種下殺依據**：`readProcessEvidence` 匯出、`reapShardProcesses` 之 `marker`／`dirs`／`procRoot` 選項、`killSkipped` 之 `evidence-unreadable`、環境變數 `E2E_SHARD_RUN`、鎖檔之 `runId` 一併移除（舊鎖檔之 `runId` 忽略；`known` 照用）。下殺依據只留 `identity`、`chain:<父PID>`、`own-child-handle`。未曾被取樣之孤兒不再殺得到：占埠者收尾大聲報錯、實例保留、離開碼非 0（§2.11〈代價〉）。
- **`treeSampleMs` 預設由 30 秒改 10 秒**，以縮短未被取樣之窗口。
- **模組搬移**：`listProcessTable`、`sampleShardKnown`、`findProcessDescendants`、`reapShardProcesses` 移至 `src/reapShardProcesses.mjs`，`src/runShardedE2e.mjs` 照舊轉出；埠之綁定檢查移至 `src/checkPortFree.mjs`。入口多 `reserveE2ePorts`、`assertE2eBasePort`、`checkPortFree`、`reapShardProcesses`。

### 行為變更（2026-11-04，分組多開之下殺須正面確認身分）

不影響標準圖像素與分組、埠位移、實例、彙整；變更只在 `runShardedE2e` 之行程清理（§2.11〈行程身分〉）：

- **`findProcessDescendants` 語意收緊**：已結束之根不再往下走（原依 `ppid` 找子孫）；根之起始時間須完全相同（原容許 60 秒），`opt.slackMs` 移除、新增 `opt.protect`；子孫之起始不得早於其父（原容許 2 秒）。回傳形狀不變。
- **鎖檔格式改變**：`groups`、`procStartMs` 改為 `known`、`procCreateMs`（行程表之真實起始時間），另增 `runId`。舊格式鎖檔不做相容：持有者 PID 已死時可接手，但其紀錄**一律不下殺**並記警告；PID 存在則視為仍在（確認該行程不是工具後刪除鎖檔再跑，或待該 PID 結束）。
- **孤兒之清理範圍**：以環境變數標記與實例目錄確認身分，取代「監聽本次埠＋起始晚於開跑」；未占埠之未取樣孤兒現在也清得到，但環境變數與工作目錄皆無證據者不再清除（見〈代價〉）。
- **回傳值與 `summary.json` 多 `kills`、`killSkipped`、`knownCount`**；`opt.exec` 為新增之測試注入點；`src/runShardedE2e.mjs` 新增具名匯出 `listProcessTable`、`sampleShardKnown`、`readProcessEvidence`、`reapShardProcesses`（未列入 `WPackageToolsE2e` 入口）。

### 行為變更（2026-11-01，Gitea #35：`waitDrawerReady` 只認 WDrawer 根節點）

不影響標準圖像素與既有 API 形狀（簽名、預設逾時 10000ms、逾時不拋錯皆不變）；變更在**認哪些元素**：

- 原以裸 `[state]` 取全部帶 `state` 之元素再篩 `hidden|opening|opened|hiding`；w-component-vue 2.5.35 起 WDialog、WTooltip／WPopup／WTextSelect 之浮層（`.WPopperFix`）亦帶 `state`（WListExpandItem、WGroupTags、WGroupDragdrop 之值域不重疊，不受影響），開啟中之彈窗或提示框會被誤當抽屜而等待。現改以 `[state][changedrawerwidth]` 只認 WDrawer 根節點（依據：2.5.35 實際渲染之 DOM，其他元件之根節點皆無該屬性；詳見 `src/waitDrawerReady.mjs` JSDoc）。
- **使用端影響**：①用 w-component-vue 之 WDrawer 者無須改動；②`captureStable` 之 `settle: [waitDrawerReady]` 不再順帶等待 WDialog、浮層過場落定——截圖仍受連拍穩定兜底；要等者另寫等待或以 `opt.selector` 傳入；③不用 w-component-vue 之 WDrawer、自家元件以裸 `state` 屬性表示過場者，須傳 `{ selector: '[state]' }`（或其元素之選擇器）才會被等待，否則視為「無抽屜」立即放行；④新增選項 `opt.selector`、`opt.debug`、`opt.funLog`；`opt` 之非預期輸入依 dspec〈輸入參數之檢測機制〉K3 視為未給、改用預設而**不拋錯**（`selector` 非字串、空白字串或無法解析之選擇器 → 預設選擇器；`timeout` 非大於 0 且不超過 2147483647 之有效數字〔數字或數字字串，轉換後使用〕→ 10000；`opt` 為 `null` 或非一般物件 → 整份視為 `{}`），`opt.debug:true` 時才以 `opt.funLog`（未給則 `console.warn`）說明哪個鍵因何改用預設；逾時不拋錯之語意不變。**與 pte35 版之差異（實測，修前版本跑新測試）**：`timeout` 給數字字串（如 `'700'`）舊版等了 Playwright 預設之 30000ms（實測 30009ms）、給 `0` 永不逾時（實測卡死）、給 `-1` 於 1.2 秒內即放行，現一律改用預設 10000 或轉換後使用；`opt=null` 舊版拋 TypeError，現視為 `{}`；`selector` 非預期者舊版（pte35 完成時）拋錯，現改用預設。
- `changedrawerwidth` 屬元件內部屬性（WDrawer.vue 之 `:changeDrawerWidth` 綁定，2022-04 起），元件改版或改寫時預設選擇器會選不到抽屜（視為無 WDrawer 而放行，靜默）；升級 w-component-vue 後以 `node test/tools/probeWDrawerDom.mjs <w-component-vue 根目錄>` 複驗（預設選擇器須只命中 1 個 `w-drawer`，否則離開碼 1）。

### Breaking changes（2026-10-30，查埠之監聽者改委由 wsemi 1.9.32）

不影響標準圖像素；破壞性在 `listenerPids`／`killPortListeners`／`parseListenerPids` 之介面（本套件不做舊版相容）：

- **`opt.exec` 形狀改變**：原為 execSync 形 `(指令字串, 選項) => stdout`（以字串比對 `'netstat -ano'`、`'taskkill /F /T /PID …'` 分派）；現為 **spawnSync 形** `(prog, args, { src, timeout, maxBuffer }) => { status, stdout, error }`，以 `src` 分派固定輸出（`listenerPids`：`'netstat'`／`'powershell'`／`'lsof'`；`killPortListeners` 之 `exec` **查詢與下殺共用**，另有 `'taskkill'`（Windows）、`'kill'`（其他平台，經 `sh -c 'kill -9 "$1"'`））。注入之函數拋錯、回傳非物件、`status` 非 0 或帶 `error` 皆視為該子指令失敗。替身寫法範例見 `test/tools/portPidsFake.mjs`、`test/unit-procPrimitives.test.mjs`；使用端既有的 execSync 形替身（如 w-web-task `test/unit-harnessProc.test.mjs`）須改寫。`killOwnTree` 之 `opt.exec` **未改**（仍為 execSync 形：`(指令字串, 選項) => stdout`）。
- **移除 `parseListenerPids`**（模組 `src/parseListenerPids.mjs`、`WPackageToolsE2e` 入口之鍵一併移除）：該解析器含「狀態為 LISTENING」之或條件，在本機類（Windows 11 26300＋KB5127936）系統上，對外連線被錯置為 LISTENING 時會誤判為監聽、`killPortListeners` 因而誤殺不相干之行程；且 netstat 在該類系統上會整列漏列，單靠解析 netstat 文字本就無法回答「誰在監聽」。使用端不應再自行解析 netstat，一律改用 `listenerPids`；引用 `parseListenerPids` 之測試須刪除或改測 `listenerPids`（以 `opt.exec` 注入固定輸出）。
- **回傳語意收緊（契約形狀不變）**：`listenerPids` 仍回 PID **字串**陣列／`[]`／`null`，但 `[]` 現只代表「已確認無人」（Windows 為 netstat 與 `Get-NetTCPConnection` 皆查無），`null` 涵蓋更多失敗（指令不存在、逾時、非預期離開碼、輸出無法解析、port 不合法）；`killPortListeners` 查詢失敗仍回 `{ pids: null, killed: [] }` 且不下殺。
- **新增選項**：`listenerPids` 透傳 `timeout`（每個子指令之逾時毫秒，預設 10000）、`useBoth`（Windows 下 netstat 有查到仍再查 `Get-NetTCPConnection` 取聯集，身分確認用，預設 false）、`onTrace`（觀察回調；失敗訊息為 `settle` 事件之 `msg`）；`killPortListeners` 新增 `timeout`（查詢與下殺共用），其查詢固定傳 `useBoth: true`，不可關。
- **耗時**：在 netstat 漏列之系統上，新起之監聽與無人之 port 一律走 PowerShell，Windows 最久約 2 倍 `timeout`；輪詢迴圈之單輪因而變長。實測數字見 §1 `listenerPids`（wsemi 1.9.50 起改走作業系統 API，不再隨連線數增加）。
- **新增依賴**：`wsemi`（`dependencies`）。

### 標準圖相關

- **框幾何**（`composeBox` 之 `BOX_PAD`／`BOX_STROKE`／圓角、`itemsUnionBox` 之 `fit` 規則與 `inkPad`、`inkRect`、`gridContentBox`、`canvasInkRects` 之墨跡判定）、**截圖序列**（`captureStable` 之 settle、`<img>` 動畫區之靜態影格、遮罩）與**啟動旗標**（`chromiumLaunchArgs`，改動即全量重產；2026-11-21 加 `--lang=zh-TW`，影響範圍與判讀見上〈行為變更（2026-11-21，旗標組加 `--lang=zh-TW`…）〉）決定各專案標準圖之像素；變更後使用端須重產受影響之圖並逐張審（全域技能 role-coder-for-test-e2e §7.9），發版說明請明列。
- **`itemsUnionBox` 之圖形內容（2026-10-20，Gitea issue #6）**：`graphics` 預設開啟，屬會動使用端標準圖之框幾何類變更——**受影響者：`position:fixed` 浮層之框線帶（量測矩形邊外 1–6px）內有 svg 圖形、可讀 2d canvas 墨跡或 `graphicAreas` 宣告區者，框線改退入浮層內距**；其餘不變（隨機差分與既有等價測試證明）。逃生口 `graphics:false`（停用圖形判定）；詳見 §2.7。使用端升版後跑一次比對、重產受影響者並逐張審，發版說明須列明。
- 新增函數、新增選項（預設值維持原行為）不影響既有標準圖；一向以「預設值取 w-web-sso 現行行為、其他專案以選項重現」擴充。
- 已知缺陷之部分截圖與 `--names`（Gitea issue #4、#5）：新增 opt-in（`createKnownDefect` 之 `shots`、`runBaselineCase` 之 `defectStages`、`gate.noteKnownDefect`、`createBaselineGate` 之 `log`），**不影響既有標準圖**，使用端不需重產。唯一語意變更：`createKnownDefect(msg, { shots })` 於 1.0.8 靜默忽略 `shots`，此後生效；`gate.finalize()` 回傳值由 undefined 改為 `{ knownDefects }`，有缺陷紀錄時多印摘要；整案缺陷 + `--names` 只命中它時，`finalize` 不再拋錯（離開碼 1 → 0）。部分缺陷路徑會呼叫 `semantic`／`verify`（`ctx.knownDefect` 為該錯誤），自寫包裝遷移時掛鉤須能分流。
- 收集模式、有變更才改寫、埠位移（2026-10-28，Gitea issue #19；§2.8～§2.10）：三項皆預設關閉，**不影響既有標準圖與預設行為**（以 1.0.10 與現行模組之差分 34 組全同——含回傳、錯誤訊息、日誌、寫檔、證據檔名與位元組、服務物件與參數物件之可列舉鍵、`runBaselineCase` 回傳 Promise 之完成微工作時序——與既有測試全綠證明；差分為抽樣，未涵蓋之觀察方式如反射不可列舉屬性另見下列）。新增而不改既有可列舉形狀者：`createServiceManager` 之 `spawn`／`beforeSpawn` 參數之 `port` 與回傳之 `portOf`（皆不可列舉）；共用入口多五個鍵（新增模組 `createBaselineCollector`、`writeBaselineIfChanged`、`resolveE2ePort`、`reviewPendingShots`、`acceptPendingShots`）與 CLI `tools/reviewPending.mjs`；`assertBaselineMatch` 之證據 capture 改以排他建立（非併發時檔名與內容不變，跨行程同毫秒撞名時改用 `-N`）。開啟收集模式者 `it()` 之失敗訊息格式改為 §2.8 之彙整格式，報告判讀程式須配合。
- 依賴升版（w-playwright 所釘之 playwright-core 帶入之 Chromium、sharp 之 SVG 光柵化）亦可能改變截圖或紅框像素（推測，需實測確認）；升版後使用端依 §4 等價驗證。
- 首次收錄（2026-09-29）之 `src/` 與四專案 2026-09-28 22:52 起實跑之版本行為相同：51 檔中 48 檔逐位元相同，其餘 3 檔只改註解或等值字面（`compareImageDirs`、`runBaselineCase` 之 JSDoc，`itemsUnionBox` 之字串字面）。
- 2026-09-30（1.0.2 之下一版）：`gridContentBox` 空表之「無資料」訊息改為外擴 `INK_PAD` 後再取聯集，**空表截圖之紅框底下移 4px**（原字形墨跡距框內緣僅 3–4px，低於技能要求之約 5px）。只影響「無資料列」之截圖（有資料列之分支未改）；使用端升版後跑一次比對，失敗者即為全部受影響之圖，取得授權後以 `--write-mode changed` 重產並逐張審；`noRowsPad:0` 可重現舊行為供等價對照。同版其餘變更（`probeStuckTooltip`、`runBaselineCase` 之 `[write]` 日誌、`runIsolatedE2e` 之 `targets` 與啟動方式）不影響截圖像素。

## 6. 開發與測試

- `npm test`：mocha 執行 `test/*.test.mjs`——單元測試（注入假物件）、以 `page.setContent` 之無伺服器瀏覽器測試（經 `launchBrowser` 啟動 headless shell；首次由 w-playwright 安裝對應版本之瀏覽器）、`launchBrowser` 經 w-playwright 之接線測試（`api-launchBrowserWiring`，`[LB*]`：替身與 spy 驗送出之選項，`[LB04]` 以 `next()` 真啟動 headless shell，`[LB07]`、`[LB07c]` 以子行程不掛替身真啟動並讀 Playwright 之 `<launching>` 紀錄驗實際命令列〔含語系開關恰一個〕，`[LB09]`～`[LB12]` 驗語系旗標與呼叫端自給語系之合併；`e2e-launchBrowserLang`：以 `Intl.DateTimeFormat` 替身模擬主機系統語系，真啟動後讀 `navigator.language` 與 CDP `CSS.getPlatformFontsForNode` 之 `sans-serif` 字型，字型斷言限 Windows）；全套只啟動 headless shell，不啟動真 Chrome、Edge、完整 Chromium；原 `launchChromium` 之全新環境下載測試已移入 w-playwright（`api-autoInstall`、`unit-ensureChromium`）；不需外部伺服器（`unit-portOffset` 之 `[P05]` 自行起一個本機子行程服務於 127.0.0.1:19030＝基準埠 18930＋位移 100，測完關閉並回驗埠釋放；兩埠須空閒，否則該條失敗並註明）。
- 測試以 cwd 為根，中介檔落 `./test/_tmp/<名>`（gitignore）並於各測試 `after` 刪除。
- `test/e2e-captureEquivalence.test.mjs` 含 w-web-sso／w-web-perm 當時實作之凍結複本（逐位元等價之對照組）與框幾何之專測，屬行為契約，勿因「看起來重複」刪除；凍結複本區段以 `eslint-disable` 註明保持逐字。
- `test/e2e-itemsUnionBoxGraphics.test.mjs`：`itemsUnionBox` 圖形內容（svg 圖形、2d canvas、`graphicAreas`）之真 Chromium 語意/幾何測試，標題前綴 `[ID]` 對應 `CLAUDE_rulebook.md` 表 C；斷言以「無圖形內容時之量框」與「框線外緣不越過內容」為準，無標準圖。
- `test/e2e-itemsUnionBoxBoundary.test.mjs`（`[BX*]`，2026-12-20，Gitea issue #368）：`itemsUnionBox` 之 `fit` 可見邊界判定（按鈕、輸入欄、下拉、多行欄、原生繪製之控制項、浮層與相鄰項之無框按鈕），真 Chromium 幾何測試，無標準圖；對應 `sgud/rule/rulebook_boundary.md`。
- `test/unit-baselineCollect.test.mjs`（`[C*]`）、`test/unit-keepSame.test.mjs`（`[K*]`）、`test/unit-portOffset.test.mjs`（`[P*]`，含以真實子行程服務於 18930＋100 之實跑）、`test/unit-reviewPending.test.mjs`（`[R*]`，含 CLI 實跑）：Gitea issue #19 三項之開關行為、預設不變、彙整錯誤格式、mtime 不變、位移後之 baseUrl；標題前綴對應 `sgud/rule/rulebook_baselineRun.md` §8.4。
- `test/unit-planE2eShards.test.mjs`（`[S-G*]`、`[S-M*]`，注入值）、`test/unit-removeE2eInstance.test.mjs`（`[S-R*]`、`[S-L*]`、`[S-T*]`，連結目標內放哨兵檔、以會跟進連結之刪除注入）、`test/api-shardE2e.test.mjs`（`[S-I*]`，`test/_tmp/shardE2e/` 下建小專案：真 mocha、真 HTTP 服務、真 junction、真殺**自建**行程與主控台事件；固定埠 19200、19210、19300、19310、19400 須空閒）、`test/unit-shardProcIdentity.test.mjs`（`[S-P*]`、`[S-V*]`，注入行程表與下殺之純判定）、`test/api-shardKillIdentity.test.mjs`（`[S-W*]`，真 mocha 與真鎖檔、行程表疊加夾具列、下殺一律攔下不轉送；固定埠 19500）：分組多開，標題前綴對應 `sgud/rule/rulebook_shard.md`。**後二檔不會對真實行程下殺，變異測試只跑這兩檔**。
- `test/api-shardE2ePaths.test.mjs`（`[S-D*]`，`runShardedE2e` 之路徑內判定：`workDir` 守門〔`plan:true`〕與 `workDir`／`outDir` 之複製排除〔`test/_tmp/shardPaths/` 下之小專案實跑，無服務、不用固定埠；`workDir` 之案於其內放探測連結，守門失效時於複製前拋錯〕；對應 `sgud/rule/rulebook_shard.md` S-D1）、`test/unit-distTools.test.mjs` 之 `[DG-14]`～`[DG-21]`（`createDistGuard` 之路徑內判定）。掛載點型目錄連結：`test/unit-removeE2eInstance.test.mjs` 之 `[S-L5]`～`[S-L7]`、`[S-R11]`～`[S-R13]`、`[S-T3]`、`[S-T4]`，`unit-distTools` `[DG-22]`～`[DG-24]`，`api-shardE2ePaths` `[S-D9]`；夾具輔助 `test/tools/mountLink.mjs`（以 `mountvol` 取磁碟區 GUID 路徑建立，限 Windows；其他平台以目錄列舉之替身驗判定）。
- `test/api-shardProcAlive.test.mjs`（`[S-TH*]`，分組多開測試輔助 `test/tools/procAlive.mjs`：夾具行程是否仍在以 PID＋起始時間判；真實子行程與行程表）。
- `test/unit-procPrimitives.test.mjs`：行程原語。`listenerPids`／`killPortListeners` 之案以 spawnSync 形替身（`test/tools/portPidsFake.mjs`）驗判定（對外連線錯置為 LISTENING 不得誤判、netstat 漏列由 `Get-NetTCPConnection` 補、查詢失敗回 null 非 `[]`、`useBoth`／`timeout`／`onTrace` 透傳），標題前綴 `[LP*]`（`listenerPids`）／`[KP*]`（`killPortListeners`）；`[RP*]` 為本機真實案：起真實監聽（固定埠 19050）查得到自己、真實子程序監聽（固定埠 19051）被 `killPortListeners` 殺掉並回驗；兩埠須空閒，否則該條失敗並註明。
- `test/e2e-readyWaits.test.mjs`（`[RS-*]` 樣式表載入、`[SI-*]` 捲入前等捲動結束；真 Chromium，夾具為本機 HTTP 服務〔作業系統配發之埠〕，`[SI-01]`、`[SI-02]` 以 `--enable-smooth-scrolling` 重現平滑捲動動畫）、`test/unit-distTools.test.mjs`（`[DS-*]` `warnDistStale`、`[DG-*]` `createDistGuard`，含備份途中、建置後、還原途中被結束之自癒與目錄連結）、`test/unit-childProcHide.test.mjs`（`[CP-*]`：盤點 `src/`、`tools/`、`toolg/`、`test/` 之 child_process 呼叫皆帶 `windowsHide: true`，含盤點器之鑑別力自測與防空集合）、`test/unit-harnessHelpers.test.mjs` 之 `[PU-A*]`（`pollUntil` 每次判斷之期限）與 `[RI-W1]`：2026-11-24，標題前綴對應 `sgud/rule/rulebook_ready.md`。
- `test/unit-createDirLock.test.mjs`（`[DL*]`，資料夾鎖原語：互斥、殘留判定、確定性重現兩個回收者之交錯、心跳與接手、`EPERM`／`EBUSY` 之處置）、`test/unit-createCdnLocal.test.mjs`（`[CL*]`，本機夾具伺服器：取得、鎖之交錯〔以 `onTrace` 之同步事件重現〕、離線、`fetch` 補丁、路由處理器各分支〔替身〕）、`test/unit-genCdnManifest.test.mjs`（`[GM*]`）、`test/api-createCdnLocal.test.mjs`（`[CA*]`，真實多行程：4 行程同時首次取得只下載一次、持鎖行程被強制結束後接手、跨行程心跳、離線）、`test/api-genCdnManifest.test.mjs`（`[GC*]`，CLI 子行程）、`test/e2e-createCdnLocal.test.mjs`（`[CE*]`，真 Chromium 對本機頁面與夾具：路由、ws、Worker、重新導向、與使用端 route 並存）：2026-11-25，標題前綴對應 `sgud/rule/rulebook_cdn.md`；夾具為 `test/tools/cdnLocalFixture.mjs`（「外部網址」為不可解析之 `cdn.fixture.invalid`，下載時以 `opt.fetch` 改接本機伺服器，不連外網）與子行程 `test/tools/cdnAcquireChild.mjs`。
- `test/unit-inputChecks.test.mjs`（`[IC*]`，輸入參數之檢測：PID、計時毫秒上限 2147483647、埠、個數、`killPortListeners.exclude`、幾何數值、布林、`compareImageDirs` 路徑，及改用 wsemi 既有函數之行為〔JSON 檔檔首 BOM、錯誤訊息、`delay` 之無效毫秒〕；計時類以包住全域 `setTimeout` 記錄傳入之毫秒引數、等候類以虛擬時鐘斷言，不靠經過時間；規則見 `sgud/rule/rulebook_input.md`）。
- `test/unit-messageFormat.test.mjs`（`[MF*]`，2026-12-14：輸入無效之失敗訊息逐字釘住〔`invalid <名稱>: must be <種類描述>`，不回顯輸入值〕；補足其他單元測試只以錯誤碼或正則比對、未逐字比對之訊息，含 `tools/reviewPending.mjs`、`tools/shardE2e.mjs` 之命令列訊息〔子行程，離開碼 2〕；逐則對照見 `sgud/rule/rulebook_message.md` §3）。
- 2026-12-21 缺陷修正輪新增之測試：`test/unit-boxZeroSize.test.mjs`（`[BZ*]`，`captureStableWithBox` 紅框聯集排除寬或高為 0 之目標；頁面替身，逐像素比對框之位置與全無尺寸時之處置）、`test/e2e-boxZeroSize.test.mjs`（`[BZE*]`，真 Chromium：`display:none` 與零寬目標混入陣列時之框，與單給有效目標逐位元相同）、`test/unit-shardInputs.test.mjs`（`[SN*]`，`runShardedE2e` 之 `availMemGb`、`root` 須為資料夾、`workDir`／`outDir` 無效即拋錯；以 `plan:true` 與專屬根目錄執行，`os.freemem` 以替身注入並於 `finally` 還原）；既有檔之補案：`test/unit-serviceManager.test.mjs` 與 `test/unit-serviceOwner.test.mjs`（`failureMode:'once'` 其後之呼叫亦拋錯、並發、cleanup 後重置）、`test/unit-procPrimitives.test.mjs` 之 `[KP10]`～`[KP14]`（`killPortListeners` 預設下殺含行程樹：以替身改寫 `process.platform`、`child_process.spawnSync`、`process.kill` 後驗 POSIX 與 win32 兩支，並於 `finally` 還原）、`test/unit-harnessHelpers.test.mjs` 之 `[PU-A10]`～`[PU-A12]`（`pollUntil` 計時參數）、`test/api-genCdnManifest.test.mjs` 之 `[GC03]`、`[GC04]`（`--concurrency`）與 `test/unit-messageFormat.test.mjs` 之 `[MF13b]`（`--durations`）。
- 2026-12-22 第三輪（乙部）新增之測試：`test/unit-cdnInstall.test.mjs`（`[IN01]`～`[IN37]`，`createCdnLocal` 之 `install`、`suspendInstall`、`stats().routed` 與 `installed`；以替身 wpw 與 Playwright 替身驗證，不起瀏覽器、不連網；含 4 狀態 × 5 動作 ＝ 20 格之狀態組合表 `[IN31-*]`、經真 w-playwright 之假瀏覽器接縫 `[IN34]`、`[IN35]`；每案後探測模組層之單一安裝名額已釋出）、`test/e2e-createCdnLocal.test.mjs` 之 `[CE19]`（真 w-playwright 與真瀏覽器：安裝後啟動者已掛、還原後未掛、暫停期間未掛而其後又掛）；對應 `sgud/rule/rulebook_cdn_wire.md` R-CL-17。
- 2026-12-24 新增之測試：`test/unit-lockFileKit.test.mjs`（`[LF*]`，鎖檔內容仍為自己所寫者才刪除；真檔案，含獨占開啟、資料夾同名與刪不掉者）；既有檔之補案：`test/unit-reviewPending.test.mjs` `[R14b]`（既有標準圖互為硬連結）、`[R15]`～`[R15c]`（懸空連結之別名）、`test/unit-createCdnSources.test.mjs` `[CS01b]`（他 realm 之 `opt.sources`）、`test/api-shardKillIdentity.test.mjs` `[S-W13]`～`[S-W16]`（鎖檔與接手守衛於執行中被換掉、暫時寫不成後補寫）、`test/unit-distTools.test.mjs` `[DG-11]`、`[DG-11b]`（`start` 被拒後之 `restore`、`useBuild`）、`test/unit-reserveE2ePorts.test.mjs` `[PR17b]`（回收守衛被換掉）。
- 2026-12-24 同日續增：`test/unit-distGuardLock.test.mjs`（`[DGL*]`，`createDistGuard` 之互斥鎖：真實子行程〔`test/tools/distGuardChild.mjs`〕持有、被強制結束後接手、同時 `start` 只有一個成功、誤指到既有目錄不刪）、`test/unit-withAlertHeld.test.mjs`（`[WA*]`，頁面替身）與 `test/e2e-withAlertHeld.test.mjs`（`[EWA*]`，真 Chromium 與真 wsemi `domAlert`）、`test/api-shardReporter.test.mjs`（`[SR*]`，真 mocha：失敗當下即寫出訊息、被強制結束後結果檔仍完整）；既有檔之補案：`test/unit-harnessHelpers.test.mjs` `[RI-E*]`（0 檔、`allowEmpty`）、`[RI-T*]`（`targets`）、`[RI-O*]`（單檔時限：真實子行程，孫行程一併結束）、`test/unit-removeE2eInstance.test.mjs` `[S-R14]`、`[S-R15]`（連結目標不存在、`optional`）、`test/unit-serviceManager.test.mjs` `[SM-PB*]`（`probe` 之回傳）、`test/unit-createDirLock.test.mjs` `[DL17]`～`[DL19]`（`isHeld`）、`test/unit-procPrimitives.test.mjs` `[KP16]`～`[KP19]` 與 `test/unit-shardProcIdentity.test.mjs` `[S-V14d]`（下殺前核對起始時間）、`test/unit-reviewPending.test.mjs` `[R16]`（資料夾無法建立）、`test/unit-lockFileKit.test.mjs` `[LF06]`（刪除失敗之錯誤碼）。
- 2026-12-24 第三次續增：`test/unit-reviewPending.test.mjs` `[R17]`～`[R21]`（採用之整批性：各種不合者整批拒收而既有標準圖之內容與修改時間不變、`dryRun` 不建立任何東西、準備途中與就位途中失敗、標準圖為連結）、`test/unit-withAlertHeld.test.mjs` `[WA10]`～`[WA14]`（交錯並行、重複釋放、換頁）與 `[WA15]`、`[WA16]`（停住期間之等待）、`test/e2e-withAlertHeld.test.mjs` `[EWA5]`、`[EWA6]`（同上，真 Chromium）、`test/unit-harnessHelpers.test.mjs` `[RI-P1]`（`pattern` 之旗標）、`[RI-T3]`（`targets` 指向資料夾）、`[PH-B1]`～`[PH-B4]`（`accept`、`identify` 之回傳）、`test/unit-createDirLock.test.mjs` `[DL20]`（`isAlive` 之回傳）。
- 2026-12-24 第四次續增：`test/unit-reviewPending.test.mjs` `[R17]`（增經連結之別名互為檔與資料夾、以 ACL 拒絕寫入）、`[R17b]`（他程式不共用寫入）、`[R19b]`（資料夾由他程式先建立者不計為自己所建）、`[R22]`（另一行程以共用方式開著時整批完成，真實子行程）、`[R23]`、`[R23b]`（移開之舊標準圖刪不掉、移不回）、`test/unit-harnessHelpers.test.mjs` `[RI-P2]`、`[RI-P3]`（`pattern` 只列舉檔案）、`[RI-Z1]`（0 個案例之檔記為失敗、只有略過者照過，真 mocha）、`test/unit-removeE2eInstance.test.mjs` `[S-R14]`（`expect` 之形狀、取自不存在之路徑而現已存在）、`test/unit-distTools.test.mjs` `[DS-07]`（`ignore` 之旗標與不改動傳入物件）、`test/unit-createDirLock.test.mjs` `[DL07]`（改以心跳次數判定，不再依賴真實時間之長短）。
- 2026-12-24 第五次續增：`test/unit-reviewPending.test.mjs` `[R17c]`（正被准許讀寫而不准許刪除之程式開著，真實子行程）、`[R17d]`（資料夾以 ACL 拒絕刪除）、`[R17e]`（實測不改變磁碟上檔名之大小寫）、`[R19c]`（缺標準圖者之資料夾拒絕刪除，於準備時整批拒收）、`[R20c]`、`[R20d]`（缺標準圖之位置於檢查之後才有檔案、兩標籤指向同一位置者不蓋掉）；`[R20]`、`[R20b]`、`[R23]`、`[R23b]` 之替身改以路徑決定何時失敗；`test/unit-removeE2eInstance.test.mjs` `[S-R14]`（`targets` 之空洞）。
- 2026-12-29 新增之測試：`test/unit-outDirWinName.test.mjs`（`[ON*]`，留給使用者自行清理之輸出資料夾於 Windows 之名稱檢核，逐站；各站之輸入皆為即使未拒絕亦不寫入者）、`test/unit-elementHandleDispose.test.mjs`（`[EH*]`，取得 ElementHandle 之三處用畢即釋放；頁面替身）；既有檔之補案：`unit-waitOnce` `[WO12]`、`[WO13]`、`unit-imageRectClip` `[RC12]`、`[RC13]`、`unit-harnessGuards` `[TG07]`～`[TG10]`、`unit-serviceCleanup` `[SG30]`～`[SG34]`、`unit-reserveE2ePorts` `[PR81]`（改寫）、`unit-cdnRouteOnce` `[RO09]`～`[RO13]`、`unit-createCdnLocal` `[CL48]`～`[CL50]`、`unit-maxDiffPixels` `[MD-C]`～`[MD-E]`、`unit-baselineCollect` `[C36]`、`unit-reviewPending` `[R17g]`、`[R17h]`、`unit-inputChecks` `[IC50]`。
- lint：`npx eslint --ext .mjs src tools test`。

## 7. 後續候選（未納入）

own 政策（w-web-task 自有 harnessLifecycle；OS 原語已由本套件提供）、`ensureRefImage`（參考片段自舉兩種變體，須連帶涵蓋 outDir）、`waitMutationSettled`（api 時間窗／perm 最近 n 筆兩種演算法待收斂）、openApp／setLang、typeIntoCell、SVG path 定位、遮罩遮擋判定（SKILL §8.2）、跨行程互斥列 v2、echarts 圖例讀取器（w-web-perm `readStaLegend`：讀 zrender 顯示列表取圖例項／翻頁鈕矩形；目前僅 perm 使用）。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-package-tools-e2e/global.html#addVersion).
