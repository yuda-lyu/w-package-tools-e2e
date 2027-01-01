# 規則帳本: 截圖就緒條件(樣式表、捲動、停住會自行關閉之提示)、`pollUntil` 每次判斷之期限、`timeout` 為 0 之意義、服務之收尾與次序、逐檔執行與 child_process 隱藏視窗、`dist/` 工具

2026-11-24 twe1(使用端之回饋～④;需求出處為使用端回報).API 細節見 `README.md` §1.1、§1.3、§2.3、§5 之 2026-11-24 條與各模組 JSDoc.

## 1. 規則與測試對照

| 規則 | 內容 | 擁有者 | 測試 |
|---|---|---|---|
| R-RD-1 截圖前等樣式表 | `captureStable` 於凍結 SMIL 之後、`fonts.ready` 之前呼叫 `waitStyleSheets`(預設開,`waitStyles:false` 關);逾時仍載入中或 http(s) 同源載入失敗:strict 拋錯(訊息含該樣式表之網址〔R-D3〕與「regen 拒絕寫入樣式表未載入之畫面」),否則 `console.warn('[style-not-ready] …')` 續行 | `src/captureStable.mjs` | `e2e-readyWaits` `[RS-01]`(不經替身)、`[RS-03]`(事件同步:進入等待後才放行)、`[RS-04]`、`[RS-05]`、`[RS-07]`(關閉即改版前) |
| R-RD-2 量框前等樣式表 | `captureStableWithBox` 於量框之前等樣式表(讀 `opt.waitStyles`／`styleTimeoutMs`／`waitStylesFn` 而不移除,照常透傳給 `capture`;本處不拋錯) | `src/captureStableWithBox.mjs` | `[RS-02]`(紅框涵蓋套用 CSS 後之按鈕) |
| R-RD-3 載入中／失敗之判定 | `sheet` 為 null 即載入中(Chromium 159 實測:404、連線重設者 `sheet` 非 null 且已觸發 error,`[RS-05]` 兩者皆驗);`sheet` 留為 null 之失敗(SRI 不符等):等待中收到 error,或 Resource Timing 已有紀錄而 1 秒寬限後仍 null,判失敗(不論來源)、不等逾時;`sheet` 非 null 者之失敗只判 http(s) 同源之 `responseStatus` 為 0 或 ≥ 400;不納入 disabled、rel 含 `alternate`、無 href;每 200ms 重查以涵蓋等待中新插入者 | `src/waitStyleSheets.mjs` | `[RS-05]`(404 不等逾時)、`[RS-06]`(已載入、無樣式表、跨來源 404;開關截圖逐位元相同)、`[RS-08]`、`[RS-09]`(跨來源成功而 status 0)、`[RS-10]`(`file:`)、`[RS-11]`(SRI 不符:等待前、等待中兩種) |
| R-RD-2b 量框前未就緒告警 | `captureStableWithBox` 量框前之等待仍有載入中或失敗者即印 `[style-not-ready] captureStableWithBox 量框前…`(框可能依素頁版面) | `src/captureStableWithBox.mjs` | `[RS-04]` |
| R-RD-4 捲入前等捲動結束 | `captureStableWithBox` 有捲入對象(第一個目標非矩形且有 `scroll`)時,於 tall 判定與 `scrollIntoViewIfNeeded` 之前呼叫 `waitScrollIdle`(預設開,`waitScrollIdle:false` 關);逾時(`scrollIdleTimeoutMs`,3000)印 `[box-scroll-busy]` 續行 | `src/captureStableWithBox.mjs` | `[SI-01]`(平滑捲動跑完至 600)、`[SI-02]`(關閉即被截斷)、`[SI-03]`(無捲動時開關之量框相同)、`[SI-04]`、`[SI-05]`(矩形目標不呼叫) |
| R-RD-5 捲動靜止之判定 | document 之 capture 階段監聽 scroll;連續 `quietFrames`(3)個影格無 scroll 即靜止;硬逾時回 `idle:false`;頁面隱藏(rAF 停擺)而 250ms 內無影格即判靜止,可見而影格晚到者照常等(硬逾時兜底)——不懸置 | `src/waitScrollIdle.mjs` | `[SI-03]`(開關截圖逐位元相同)、`[SI-04]` |
| R-RD-6 頁面內之計時一律 `performance.now` | 於頁面內執行之等待(傳給 `page.evaluate`、`waitForFunction` 之函數)計逾時與靜止時間者一律用 `performance.now()`,不用 `Date.now()`:後者會被 `withAlertHeld` 或測試凍結,停住期間既不逾時亦不成立而永遠等待.盤點:`Grep "Date\.now" src`,於頁面內者只有 `withAlertHeld`(停住之對象本身,非計時);已套 `waitGridIdle`、`waitColResizeOverlay`(2026-12-24 改)、`waitScrollIdle`、`waitStyleSheets`;Node 端之 `Date.now` 不在此限 | `src/waitGridIdle.mjs`、`src/waitColResizeOverlay.mjs`、`src/waitScrollIdle.mjs`、`src/waitStyleSheets.mjs` | `unit-withAlertHeld` `[WA15]`、`[WA16]`;`e2e-withAlertHeld` `[EWA6]` |
| R-PU-1 每次判斷之期限 | 每次判斷與 `min(attemptTimeout, 距整體逾時之剩餘)`(未給 `attemptTimeout` 時為剩餘)競賽;整體逾時一到即拋錯,訊息註明「最後一次判斷未於期限內完成」;單次期限先到則續輪詢;`timeout` 限於 0(只判斷一次,R-WT-1)至 2147483647、`interval` 與 `attemptTimeout` 限於大於 0 且不超過 2147483647 之數字或十進位數字字串(2026-12-21 起,`timeout` 之 0 自 2026-12-28 起;與其他等待類函數同規則〔N2、K4〕;原「`timeout` 為 Infinity 照常輪詢」為夾上限之副作用,已取消;使用端之回饋 起 Infinity 與超界等給了而無效者視為未給、取預設〔`timeout` 30000、`interval` 200〕,不拋錯,見 R-PU-3),故單次期限不再另夾上限.`timeout` 為 0 時沒有剩餘時間可比:期限即所給之 `attemptTimeout`(大於 30000 者亦照所給;2026-12-29 前與 30000 取小),只有未給者取 30000 | `src/pollUntil.mjs` | `unit-harnessHelpers` `[PU-A1]`、`[PU-A2]`、`[PU-A3]`、`[PU-A5]`、`[PU-A8]`、`[PU-A10]`～`[PU-A14]`、`unit-waitOnce` `[WO10]`、`[WO12]`、`[WO13]` |
| R-PU-2 被放棄之判斷 | 被放棄者 `ctx.signal` abort;其後完成之值忽略、其後之 reject 已攔下(不成為 unhandledRejection);期限內完成者 signal 不 abort;被放棄不清除此前之錯誤(逾時訊息兩者並列) | 同上 | `[PU-A1]`、`[PU-A3]`、`[PU-A4]`、`[PU-A9]` |
| R-PU-3 期限內完成者行為不變 | 回傳值、錯誤訊息格式、`lastErr` 之覆寫規則(拋錯〔含 reject(undefined)〕覆寫、falsy 不清除)與改版前相同;`fn` 同步呼叫(時點同改版前);`timeout`、`interval`、`attemptTimeout` 給了而無效(負數、`interval` 與 `attemptTimeout` 之 0、非數字、`Infinity`、`NaN`、超界、十六進位字串等)一律視為未給(K3,不拋錯:`timeout` 30000、`interval` 200、`attemptTimeout` 取未給;2026-12-21 使用端之回饋 起,使用端之回饋 首版曾令 `timeout`／`interval` 拋 `…must be a positive number not above 2147483647`,已取消),null／undefined 視為未給;`label`、`fn` 為必須參數,無效仍拋錯 | 同上 | 既有 `pollUntil` 6 案、`[PU-A6]`、`[PU-A7]`、`[PU-A10]`、`[PU-A13]`、`[PU-A14]`、「參數檢核」 |
| R-CP-1 child_process 隱藏視窗 | 本庫 `src/`、`tools/`、`toolg/`、`test/*.test.mjs`、`test/tools/*.mjs` 之每一處起子行程之呼叫(child_process 全家,含別名 `spawnFn = spawn`、`exec = execSync` 與命名空間 `cp.spawn`)皆帶 `windowsHide: true`;JSDoc 範例同 | 各檔 | `unit-childProcHide` `[CP-S1]`(盤點器之鑑別力)、`[CP-S2]`(全庫,防空集合:檔數 ≥ 50、呼叫數 ≥ 40、`runIsolatedE2e` 恰 2 處);`unit-harnessHelpers` `[RI-W1]`(注入,兩條路徑兩平台) |
| R-RI-1 0 檔不得回報通過 | `runIsolatedE2e` 之執行清單為 0 檔(目錄或樣式給錯、`targets: []`)即拋固定訊息,先於一切回呼與子行程;只有明給 `allowEmpty: true` 者允許(不起子行程、`afterAll` 照常、輸出不稱「通過」),給了而非布林即拒 | `src/runIsolatedE2e.mjs` | `unit-harnessHelpers` `[RI-E1]`～`[RI-E3]` |
| R-RI-5 0 個案例之檔不得回報通過 | 每檔一律附 `--fail-zero`(置於 `mochaArgs` 之後;不設選項、`mochaArgs` 之 `--no-fail-zero` 亦不能取消):一個案例都沒有登記之檔記為失敗.mocha 以已登記之案例數判定,`describe.skip`、`this.skip()` 之案例計入,故整檔依條件略過者須用此二者,不得以條件式不登記案例.限制(不另加掛勾,2026-12-24 定案):只在 mocha 跑到結束時判定,下列不在此列,沒有案例執行仍可能記為通過——行程先以 0 離開(載入測試檔時或 `before` 內呼叫 `process.exit(0)`、頂層 `await` 永不完成)、`describe.only` 指向空的 `describe`、專案另有 `.mocharc` 而其 `spec` 或 `file` 列有其他測試檔(併入同一行程,其案例計入) | 同上 | `[RI-Z1]`(真 mocha) |
| R-RI-2 `targets` 不得悄悄改跑全部 | 未給(`undefined`、`null`)才依 `pattern` 列舉;給了而非陣列、元素非空字串或 `{ file, grep }`(含稀疏陣列之空洞、讀取即拋錯)、所指不是檔案(不存在、資料夾;以 wsemi `fsIsFile` 之 `followLink` 判,指向檔案之連結可)者即拒,一檔都不跑.資料夾會使 mocha 一次跑其內全部檔案,不再是逐檔隔離.依 `pattern` 列舉者以同一判定(`isTestFile`)只取檔案:名稱相符之資料夾與指向資料夾之連結不列入,濾後為 0 檔即依 R-RI-1 拒.站點共 2 處(`targets` 之檢查、`pattern` 之列舉),皆已套;`src` 內另一處列舉測試檔者為 `runShardedE2e`(取 `e2e-*.test.mjs`),只看名稱而未濾資料夾(未套:其一組本即同一 mocha 行程執行多檔,不涉逐檔隔離) | 同上 | `[RI-T1]`～`[RI-T3]`、`[RI-P2]`、`[RI-P3]` |
| R-RI-4 樣式不得隔檔略過 | `pattern` 帶 `g` 或 `y` 者以去除該兩旗標之複本比對(兩者使 `test` 自 `lastIndex` 起找而隔檔略過,且無訊息);不改傳入之物件(含 `lastIndex`),其他旗標照用.同一作法之全部站點見 `rulebook_input.md` R-RX-1 | 同上 | `[RI-P1]` |
| R-RI-3 單檔時限 | 每檔至多 `fileTimeoutMs`(預設 14400000,同 `runShardedE2e` 之 `groupTimeoutMs`);逾時即以 wsemi `execProcessKillPid` 終止該行程及其子孫、記為失敗(`code: null`、`timedOut: true`)、續跑下一檔,`afterAll` 照常;終止後至多再等 5 秒,仍未結束者照記失敗並印「請人工確認」.不用 `spawnSync` 之 `timeout`:它只殺直接子行程,孫行程(瀏覽器、後端)留在機器上(實測).起不來之行程(`error` 事件、`spawn` 拋出帶 `syscall` 之錯誤)記為該檔失敗並續跑 | 同上 `waitFile` | `[RI-O1]`(真實行程,含 detached 之孫行程)～`[RI-O5]` |
| R-RI-6 開始執行後必收尾一次 | 已進入第一檔者,不論全部跑完、`beforeEachFile` 拋錯或 `spawnFn` 拋出不帶 `syscall` 之錯誤,`afterAll` 恰執行一次;提早結束時拋原錯誤,`afterAll` 自己之錯誤只以 `log` 輸出,`log` 自己拋錯者略過該則、不蓋過原錯誤;全部跑完者 `afterAll` 之錯誤照拋.設定無效或 0 檔而於執行前即拋錯者不執行 | 同上 | `unit-harnessGuards` `[IA01]`～`[IA05]` |
| R-SM-1 `cleanup()` 之後不再起行程 | `createServiceManager`:`startServersOnce`、`restart` 於呼叫當下記下 `cleanup()` 之次數,於起行程之前、起行程之後、每次等待(探測、睡眠、`beforeSpawn`、核對)之後各比對一次;不同即不再起行程、終止剛起之行程(已由 `cleanup()` 終止者不重複),拋 `createServiceManager: aborted because cleanup() has been called`(`code: 'E2E_CLEANED_UP'`、`service`).於 `cleanup()` 之後才呼叫者照常執行.新增任何 `await` 時其後須接 `checkGen` | `src/createServiceManager.mjs` `checkGen`、`launch` | `unit-serviceCleanup`、`api-serviceCleanup`(真實子行程,收尾後無殘留) |
| R-SM-2 同一服務依序執行 | 同一服務之啟動與重啟依呼叫次序逐一執行(`inTurn`),前一次失敗不影響後一次;沒有進行中者同步開始(時點同改版前);不同服務互不等待.故 `beforeSpawn` 內不得等待同一服務之另一次啟動或重啟(會等待自己) | 同上 `inTurn` | 同上 |
| R-SM-3 就緒失敗即收掉自建行程 | 自建之服務於就緒前失敗(逾時、`probe` 拋錯、行程先結束、核對不符)即終止本次所起之行程再拋原錯誤,不動占用者;原只有核對不符時會收.下殺拋錯者(只可能是使用端自給之 `killTree`,內建者不拋)不清紀錄(`proc`、`spawned` 保留,另記 `unkilled`),原錯誤照拋;其後之 `cleanup()`、`restart()`、首次啟動各再試一次,啟動與重啟再拋錯者照拋,不沿用、亦不另起一個.`cleanup()` 自己之下殺拋錯者清紀錄而不拋(2026-12-30).JSDoc 與 README 之範例不得示範 `killForeignOnRestart: true`:它使 `restart` 終止非自建之監聽者,須由使用端明示採用 | 同上 `launch`、`ensure` | 同上;範例為 `unit-serviceCleanup` `[SG19]`;下殺拋錯為 `[SG35]`～`[SG37]` |
| R-SM-4 收回自建行程即清回「起過」之記號 | 每個服務之 `spawned` 表示「該埠之回應可能來自本行程所起者」:起行程時設,自建行程收回時與 `proc` 一併清回(`forget`;`cleanup()`、就緒前失敗、`restart` 殺舊之後).已導入 `reserveE2ePorts` 而自動選埠者,`spawned` 為否而埠有回應即拋「於保留後被他人占用」,不沿用;記號未清回時,收尾後再啟動會沿用他人之服務.剛收回之自建行程可能片刻才放開埠:其後之首次啟動與 `restart`(含 `cleanup()` 之後者)先等埠放開(與 `restart` 殺舊之後同一輪詢,上限 `portReleaseTimeoutMs`;記號 `reaped`,只等一次),放開即起新的,仍有回應者才判為他人(啟動拋錯,`restart` 依 `killForeignOnRestart`);兩處共用內部函數 `isStillUp`,不得各寫一份.`spawn` 沒有回傳行程物件者(無從下殺)只由 `cleanup()` 清回.自建行程自行結束而未經上列三者時記號仍在,其後之啟動照舊沿用有回應者(已知限制;就緒核對見 `rulebook_port_reserve.md`) | 同上 `forget`、`isStillUp`、`ensure`、`restartOne` | `unit-serviceCleanup` `[SG30]`～`[SG34]`、`[SG38]`、`[SG39]`、`unit-reserveE2ePorts` `[PR81]` |
| R-WT-1 `timeout` 為 0 即只檢查一次 | 全套件一致:至少檢查一次,之後不等待(`captureStableWithBox` 之 `scrollTimeoutMs: 0` 而目標不可見者,連高度之量測亦不做,`[WO11]`);**不得把 0 傳給 Playwright**(其 0 為不設上限).Node 端自寫之輪詢於 0 者以「等於 0」明確離開,不靠時刻比較(系統時鐘於檢查途中往回校正時,時刻比較會再檢查一次;2026-12-30).頁面內之條件一律經 `waitInPage`(內部模組):大於 0 走 `page.waitForFunction`,0 走單次 `page.evaluate`,不成立時拋 `name` 為 `TimeoutError` 之錯誤,使各函數之逾時處理不分兩者.逾時即拋錯者:`waitUntilExist`、`waitAlertGone`、`withAlertHeld`、`pollUntil`、`waitGridIdle`、`createServiceManager` 之 `readyTimeoutMs`.逾時本不拋錯者檢查一次即返回:`waitDrawerReady`、`waitColResizeOverlay`、`waitScrollIdle`、`waitStyleSheets`、`waitChildExit`、`waitPortsFree`、`probeHttp`(回 `false`)、`portReleaseTimeoutMs`、`captureStableWithBox` 之 `scrollTimeoutMs`(目標此刻可見才捲入,捲入本身以預設值為上限).不適用者:子行程與查詢類之時限(`killPortListeners`、`listenerPids`、`listProcessTable`、`fileTimeoutMs`)只收大於 0;`registerCleanupHooks` 之 `afterTimeoutMs` 為 mocha 之時限;`launchBrowser` 原樣交 w-playwright.盤點:`Grep "waitForFunction\(" src`,只應為 `waitInPage.mjs` 與時限寫死為 3000 之 `typeIntoInput.mjs`、`typeIntoNthInput.mjs` | `src/waitInPage.mjs` 與各函數 | `unit-waitOnce`(時鐘往回校正為 `[WO14]`～`[WO16]`)、`unit-waitPageFns`(判斷內容與時限邊界)、`unit-captureBoxScroll` `[CB01]`～`[CB03]`、`e2e-waitOnce`(真 Chromium) |
| R-EH-1 句柄用畢即釋放 | 於 Node 端取得 Playwright 之 `ElementHandle` 者,於 `finally` 經 `releaseHandle`(內部模組)釋放一次;釋放失敗(頁面已關閉、已導頁)不拋錯,不蓋過原本之結果或錯誤.未釋放者其遠端物件留到導頁為止,同頁連續呼叫即累積.站點共 3 處:`typeIntoInput`(每次嘗試之焦點檢查)、`captureStableWithBox`(選擇器目標之被蓋住檢查)、`canvasInkRects`(明給 `canvas` 者);盤點 `Grep "\.elementHandle\(|elementHandles\(|evaluateHandle\(|\.\$\(|\.\$\$\(" src`(JSDoc 內之範例不計).能以 `Locator` 完成者不取句柄 | `src/releaseHandle.mjs` | `unit-elementHandleDispose` `[EH01]`～`[EH07]` |
| R-AH-1 停住會自行關閉之提示 | `withAlertHeld`:於同一次頁面檢查內確認提示(最外層符合 `selector` 者達 `count` 個,且其一含 `text`)並停住 `Date.now`,之後執行 `run`,再核對提示仍在(不足即拋錯),最後一律還原時鐘(`run` 拋錯、等待逾時、核對不足亦然);確認與停住分兩次呼叫者,其間提示可能已關閉.**同頁並行**(巢狀、交錯):頁面內只存一份 `window.__wpteAlertHeld`(原本之 `Date.now` 與持有者集合;持有者為 wsemi `genID` 之隨機值),第一個持有者存原函數並停住,最後一個釋放者才還原並移除;同一持有者重複釋放、換頁後才釋放者無作用(原各呼叫自存當時之函數並各自還原,交錯結束時頁面時鐘停在停住之函數而不再前進).只計最外層:`domAlert` 之容器與其內關閉按鈕之 id 皆以 `alt-` 開頭.只停 `Date.now`,不停 `setTimeout`、`performance.now` | `src/withAlertHeld.mjs` | `unit-withAlertHeld` `[WA1]`～`[WA14]`(並行為 `[WA7]`、`[WA10]`～`[WA14]`);`e2e-withAlertHeld` `[EWA1]`～`[EWA5]`(真 Chromium、真 wsemi `domAlert`) |
| R-DS-1 dist 過期告警 | `warnDistStale` 依最新修改時間判斷,印 `[dist-stale]`、不擋不拋;`no-dist` 亦告警;`no-src` 不告警;讀取失敗回 `reason:'error'` 並告警;不跟進目錄連結;`ignore` 之 RegExp 以去除 `g`、`y` 旗標之複本比對,不改傳入之物件(含 `lastIndex`;凍結者可用);複本之建立在讀取失敗之同一 `try` 內,仿冒之 RegExp 亦只得 `reason:'error'` 而不拋錯;執行時產生或改寫於 `dist/` 之檔由使用端以 `ignore` 排除,預設不排除任何檔(理由見 §4) | `src/warnDistStale.mjs` | `unit-distTools` `[DS-01]`～`[DS-08]` |
| R-DG-1 原位元組還原 | `restore` 清空 `dist/` 後寫回、還原修改時間,回驗檔案清單、目錄清單、逐檔 sha256 與修改時間,通過才刪備份;不符即拋錯並保留備份 | `src/createDistGuard.mjs` | `[DG-01]`、`[DG-06]`、`[DG-08]` |
| R-DG-2 崩潰自癒 | manifest 最後寫(暫存名改名);備份途中結束則下次丟棄重做;備份完成後任一時點結束則下次 `start` 先還原再重備份(含備份時 dist 不存在者) | 同上 | `[DG-02]`(建置後)、`[DG-03]`(備份途中)、`[DG-04]`(還原途中)、`[DG-13]`(原無 dist) |
| R-DG-3 連結與路徑守門 | `dist/`、`buildDir` 內有目錄連結即拋錯不處理(還原前亦檢查); `dist/`、`snapDir`、`buildDir` 本身須為實體資料夾, 連結(含 `lstat` 回報為資料夾之掛載點型目錄連結; `isRealDir` ＝資料夾且非 `isLinkPath`, 判法見 `rulebook_shard.md` S-L2)同樣拒絕;`distDir`、`snapDir` 皆須在 `projRoot` 之內且不得為 `projRoot`(`distDir` 亦不得為磁碟根或 `projRoot` 之祖先);`snapDir`／`distDir`／`buildDir` 不得相同或互為祖孫;刪 `snapDir` 前確認其內只有 `files`、`manifest.json(.tmp)` | 同上 | `[DG-07]`、`[DG-09]`、`[DG-10]`、`[DG-22]`～`[DG-24]` |
| R-DG-4 暫時覆蓋 | `useBuild` 須先 `start`;`replace` 使 `dist/` 與建置完全相同,`overlay` 只覆蓋同名檔 | 同上 | `[DG-05]` |
| R-DG-5 持有者 | 以互斥鎖(R-DG-8)判定持有者,manifest 另記持有者 PID(兩者任一顯示他行程仍存活即拒);他行程之 `start` 見持有者存活即拋錯(不自癒、不動 dist);PID 重用之誤判只會使其拒絕;被拒者同一物件之 `restore` 不動作(回 `restored:false` 並印一行)、`useBuild` 拋錯,cleanup 內照常呼叫亦不影響持有者;另建物件直接呼叫 `restore` 為明示之人工還原,不核對持有者,還原後其鎖一併清除 | 同上 | `[DG-11]`、`[DG-11b]`、`[DGL05]`、`[DGL06]` |
| R-DG-8 互斥鎖 | `start` 之第一個動作為以 `createDirLock` 取鎖(資料夾 `<snapDir>.lock`,與 `snapDir` 同層:放在其內會隨備份刪除),取不到即拋錯;`restore` 完成(回驗通過、備份已刪)後釋放;`start` 自身失敗者當場釋放;`restore` 失敗者備份與鎖皆保留.**只以持有者行程是否存在判殘留,不看心跳**(建置多為同步指令,期間心跳停住);持有者已結束者由下次 `start` 接手並自癒;沒有可讀之持有者資訊(建鎖途中被結束)者逾 150 秒才接手.同一行程之前次物件所留者可接手.鎖資料夾內有非本工具所建之項目者不接手、不刪;`dist` 不得為鎖資料夾本身或在其內 | 同上 `acquire`、`judgeLock`、`isLockOnly`、`unlock` | `unit-distGuardLock` `[DGL01]`～`[DGL09]` |
| R-K3 新 opt 之非預期輸入 | 依 `dspec/輸入參數之檢測機制.md` K3 視為未給、改用預設不拋錯:`pollUntil` 之 `timeout`／`interval`／`attemptTimeout`(`timeout`／`interval` 自 2026-12-21 使用端之回饋 起)、`captureStable` 之 `waitStylesFn`／`styleTimeoutMs`、`captureStableWithBox` 之 `waitScrollIdleFn`／`scrollIdleTimeoutMs`、`waitStyleSheets`／`waitScrollIdle` 之 opt、`warnDistStale` 之全部 opt;**例外**:`createDistGuard` 之路徑類 opt 與 `useBuild` 之 `buildDir`／`mode` 給了而無效即拋錯(遞迴刪除之對象,比照 K3 之安全例外) | 各檔 | `[PU-A6]`、`[RS-12]`、`[SI-05]`、`[DS-06]`、`[DG-09]` |
| R-D3 訊息遮罩 | `captureStable` 之 `[style-not-ready]` 告警與拋錯訊息含頁面之網址(外來值),經 `src/urlMaskKit.mjs` 之 `maskUrl` 只留來源與路徑(同 R-CL-URL;查詢參數不論名稱皆不輸出;`dspec/診斷輸出與遮罩.md` D3).訊息會帶出頁面網址之站點全集見 `rulebook_cdn.md` R-CL-URL | `src/captureStable.mjs` | `[RS-12]`(真瀏覽器)、`unit-urlMask` `[UM-11]` |
| R-DG-6 manifest 損毀 | 無法解析即拋帶路徑之錯誤,`start`／`restore`／`status` 皆然,不當成無備份、不動 dist 與備份 | 同上 | `[DG-12]` |
| R-DG-7 路徑內判定 | R-DG-3 之「之內」「祖孫」一律經 wsemi `isPathInside` 以路徑分段判定;「本身亦算」寫為 `path.relative(a,b)===''` 或 `isPathInside(a,b)`(單一擁有者 `isSameOrAncestor`,不另寫分段或字串前綴比對);名稱以 `..` 起首(`..dist`、`...`)屬內;Windows 不分大小寫;含 NUL 之路徑於建立時即拒收;只判字串,不解析連結 | 同上 `isSameOrAncestor` | `[DG-14]`～`[DG-21]` |

## 2. 輸入空間表

### 2.1 樣式表(`waitStyleSheets` × `captureStable` 之 strict)

| `<link>` 狀態 | 非 strict | strict | 測試 |
|---|---|---|---|
| 已載入(同源、跨來源) | 不等、不告警 | 同左 | `[RS-06]`、`[RS-09]` |
| 載入中,逾時內完成 | 等至載入後截 | 同左 | `[RS-01]`、`[RS-03]` |
| 載入中,逾時仍未完成 | 告警後截(素頁) | 拋錯 | `[RS-04]` |
| 同源載入失敗(404、連線重設) | 告警後截 | 拋錯 | `[RS-05]` |
| 失敗而 `sheet` 留 null(SRI 不符;等待前或等待中) | 告警後截(不等逾時) | 拋錯 | `[RS-11]` |
| 跨來源載入失敗 | 不判失敗、不告警(無從判定) | 同左 | `[RS-06]` |
| `file:` 頁之樣式表 | 不判失敗 | 同左 | `[RS-10]` |
| disabled／alternate／無 href | 不納入 | 同左 | `[RS-08]` |
| 無 `<link>` | 不等 | 同左 | `[RS-06]` |
| `waitStyles:false` | 改版前(不等) | 同左 | `[RS-07]` |

### 2.2 捲動(`captureStableWithBox` 之捲入前)

| 頁面捲動狀態 | 第一個目標 | 行為 | 測試 |
|---|---|---|---|
| 平滑捲動進行中(`--enable-smooth-scrolling`) | 選擇器(完整可見之捲動容器) | 等動畫結束後捲入,終點不被截斷 | `[SI-01]`;關閉之對照 `[SI-02]` |
| 無捲動(預設啟動,Chromium 159 之 programmatic smooth 即時完成) | 選擇器 | 約 3 影格即續行,量框與關閉時相同 | `[SI-03]` |
| 持續捲動(跑馬燈) | 選擇器 | 逾時告警 `[box-scroll-busy]` 後照常 | `[SI-04]` |
| 任意 | 矩形 | 不等(不捲入) | `[SI-05]` |

### 2.3 `pollUntil` 之判斷(× 是否給 `attemptTimeout`)

| 判斷之行為 | 結果 | 測試 |
|---|---|---|
| 期限內成立／falsy／拋錯 | 同改版前 | 既有 6 案、`[PU-A7]` |
| 卡住(永不完成) | 整體逾時拋錯、signal abort(兩種 `attemptTimeout`) | `[PU-A1]` |
| 整體逾時後才完成 | 先拋錯,遲到之值不回傳 | `[PU-A2]` |
| 單次卡住、下次成立 | 回傳下次之值;被放棄者 abort、成立者不 abort | `[PU-A3]` |
| 被放棄後才 reject | 無 unhandledRejection | `[PU-A4]` |
| 每次皆卡 | 多次判斷後整體逾時拋錯 | `[PU-A5]` |
| `timeout` 為 0 | 只判斷一次:成立即回傳其值,不成立即拋錯;該次之期限為 `attemptTimeout`,未給時 30000 | `[WO08]`、`[WO09]` |
| `timeout` 給了而無效(Infinity、NaN、負數、超界、`'0x10'`、`'abc'`、空字串、布林、`null`、陣列、物件、BigInt) | 不拋錯,取 30000(虛擬時間 29999 未逾時、30000 逾時,訊息毫秒為 30000);有效者(含數字字串)採用其值 | `[PU-A10]`、`[PU-A13]` |
| `interval` 給了而無效(同上,另含 0) | 不拋錯,取 200(虛擬時間 199 不再判斷、200 判斷第 2 次);有效者(含數字字串)採用其值 | `[PU-A10]`、`[PU-A14]` |

### 2.4 `createDistGuard` 之中止點(標記與鎖之推演,全域技能 role-coder-for-validate Step 6)

| 中止點 | 下次 `start` | 測試 |
|---|---|---|
| 備份途中(manifest 未寫) | 丟棄不完整備份重做;`dist/` 未被動 | `[DG-03]` |
| 備份後、建置中或建置後 | 先自備份還原再重備份 | `[DG-02]` |
| `useBuild` 途中 | 同上(manifest 已在) | 推論同 `[DG-02]`(未另設案) |
| `restore` 途中(已清空、只寫回部分) | 先自備份還原(manifest 保留) | `[DG-04]` |
| `start` 之自癒途中 | 同 `restore` 途中(manifest 保留至回驗通過) | 推論同 `[DG-04]`(未另設案) |
| manifest 存在而無法解析 | 拋帶路徑之錯誤,不當成無備份(不覆寫、不動 dist) | `[DG-12]` |
| 取鎖後、備份未完成即被結束 | 接手鎖,丟棄不完整備份重做 | `[DGL04]` |
| 建鎖途中(鎖資料夾內無持有者資訊) | 剛建立者拒絕,逾 150 秒者接手 | `[DGL07]` |
| 他行程持有(並行),含兩行程同時 `start` | 只有一個成功;持有者存活即拋錯,心跳再舊亦不接手 | `[DG-11]`、`[DGL02]`、`[DGL03]` |
| 持有者未還原即結束 | 接手鎖並自癒 | `[DGL03]`、`[DGL05]` |

## 3. 改動範圍 → 測試檔

| 改動範圍 | 受影響之測試檔 |
|---|---|
| `src/waitGridIdle.mjs`、`src/waitColResizeOverlay.mjs` | `unit-withAlertHeld`、`unit-waitOnce`、`unit-optReaderWaits`、`unit-optReaderWaitsDefaults`、`unit-inputChecks`、`e2e-browserPrimitives`、`e2e-withAlertHeld` |
| `src/captureStable.mjs`、`src/captureStableWithBox.mjs`、`src/waitStyleSheets.mjs`、`src/waitScrollIdle.mjs` | `e2e-readyWaits`、`e2e-captureEquivalence`(凍結複本對照,須全綠)、`e2e-browserPrimitives`、`e2e-portInImage`、`e2e-itemsUnionBoxGraphics`、`e2e-captureShotFrame`、`unit-captureShotFrame`;實質為全部 e2e 檔 |
| `src/pollUntil.mjs` | `unit-harnessHelpers`、`unit-waitOnce` |
| `src/waitInPage.mjs`、`src/waitUntilExist.mjs`、`src/waitAlertGone.mjs`、`src/waitDrawerReady.mjs` | `unit-waitOnce`、`unit-optReaderWaits`、`unit-optReaderWaitsDefaults`、`unit-withAlertHeld`、`e2e-waitOnce`、`e2e-waitDrawerReady`、`e2e-withAlertHeld`、`e2e-browserPrimitives` |
| `src/createServiceManager.mjs` | `unit-serviceCleanup`、`unit-serviceManager`、`unit-serviceOwner`、`api-serviceCleanup`、`api-serviceOwner`、`api-portOccupantKeepAlive` |
| `src/runIsolatedE2e.mjs` 與任何 child_process 呼叫 | `unit-harnessHelpers`、`unit-harnessGuards`、`unit-childProcHide` |
| `src/withAlertHeld.mjs` | `unit-withAlertHeld`、`e2e-withAlertHeld` |
| `src/warnDistStale.mjs`、`src/createDistGuard.mjs`、`src/createDirLock.mjs` | `unit-distTools`、`unit-distGuardNotFound`、`unit-distGuardLock`;改 `src/listDirLinks.mjs`(`isLinkPath`)亦跑本列 |
| 入口 `src/WPackageToolsE2e.mjs` | `unit-WPackageToolsE2e` |

## 4. 已知限制

- 樣式表:只認 `<link rel=stylesheet>`;`<style>` 內之 `@import`、JS 動態寫入之 CSSOM、`adoptedStyleSheets` 不在判定內;`sheet` 非 null 者之跨來源與 `file:` 載入失敗無從判定(Chromium 159:跨來源未帶 Timing-Allow-Origin 時 `responseStatus` 恆為 0;`file:` 資源無 Resource Timing 紀錄);Resource Timing 緩衝已滿而查無紀錄者不判為失敗;`sheet` 留為 null 而於等待開始前即失敗且無 Resource Timing 紀錄者等到逾時;同一 href 先前已載入過、新 `<link>` 自快取載入而 1 秒內未完成者會被判為失敗(寬限之代價,未實測到).
- 樣式表真卡住時,`captureStableWithBox` 量框前與 `captureStable` 各等一次(最長約 2 倍 `styleTimeoutMs`),前者只告警、後者依 strict 拋錯或告警.
- 捲動:只偵測已開始之捲動;`waitScrollIdle` 返回之後才開始之捲動(例:應用程式延遲數百 ms 才觸發)不在範圍;頁面隱藏(背景分頁)時 250ms 內判靜止.
- `waitStyleSheets`／`waitScrollIdle` 之 `page.evaluate` 不攔錯:導覽中、頁面已關閉時拋 Playwright 之原生錯誤(與既有之量框 `page.evaluate` 同).
- 本套件只驗 headless shell(Chromium 159);504 之原始現象(Chromium 156 之平滑捲動動畫)以 `--enable-smooth-scrolling` 重現,未以 156 實跑.
- `pollUntil`:被放棄之判斷若不理會 `signal`,其工作(例:`fetch`)在背景續跑至自行結束;`fn` 多收一參數,把「會用第一參數之既有函數」直接傳入者須包一層.
- `warnDistStale`:只依修改時間,git checkout／pull 同時改到 `src/` 與 `dist/` 時可能誤報或漏報(故只告警不擋);執行時改寫 `dist/` 內之檔(如後端啟動時改寫 `index.html`)而未列入 `ignore` 者,該檔恆為最新而不告警.不以預設排除 `index.html` 代替: 本函數只有修改時間,沒有建置當時之內容可比,分不出改寫者為建置或執行;只重寫 `index.html` 之建置會因此誤報,`dist/` 只有該檔者會成為 `no-dist`.
- `createDistGuard`:同一 `snapDir` 同時只能一個行程使用,以互斥鎖保證(R-DG-8);持有者之判定看 PID 是否存在,故①持有者結束後其 PID 由無關行程取得時 `start` 會一直拒絕(安全側;有備份者另建物件直接 `restore`,無備份者人工刪除鎖資料夾),②看不到對方 PID 之環境(他主機、容器)共用同一 `snapDir` 時不互斥;不同 `snapDir` 指向同一 `dist` 者亦不互斥;目錄之修改時間不還原;崩潰後若刻意改過 `dist/`,下次 `start` 仍會還原(印 `[dist-guard]`);未 fsync,斷電之可靠性未保證.
- `createDistGuard` 之路徑守門只判字串:經由連結、8.3 短名或 `\\?\` 前置而指向 `dist/` 內之路徑不會被判為巢狀(同改前).
- `runIsolatedE2e` 之逾時終止依父子關係找子孫:父行程已先結束而脫離之孫行程找不到,由 `beforeEachFile`／`afterAll` 依埠收掉.
- `withAlertHeld` 停住期間,專案自寫而以頁面 `Date.now` 計時之等待不會逾時亦不會滿足靜止時間,須於呼叫前先做完(本套件者不受影響,R-RD-6).以 `setTimeout` 計時關閉之提示不適用.
- `[CP-S2]` 之盤點以去註解後之正則與括號配對判讀,字串內含不成對括號或規則運算式內含 `//` 者可能誤讀;以檔數、呼叫數與 `runIsolatedE2e` 恰 2 處防範圍壞掉.

## 5. 變更紀錄

- 2027-01-01(pe1592):R-DS-1 補執行時改寫於 `dist/` 之檔須列入 `ignore`(只動說明與測試 `[DS-08]`,行為不變).
- 2026-12-30(fh1951):R-SM-3 補下殺拋錯者保留紀錄;R-SM-4 補 `restart`,與首次啟動共用 `isStillUp`;R-WT-1 補 0 者不靠時刻比較;R-RI-6 補 `log` 拋錯.
- 2026-12-29(pe1841):新增 R-SM-4、R-EH-1;R-PU-1 之 `timeout` 為 0 者期限改為所給之 `attemptTimeout`(原超過 30000 者仍於 30000 毫秒放棄,與 JSDoc、README 不符).
- 2026-12-28(pe1770):新增 R-RI-6、R-SM-1～3、R-WT-1;R-PU-1、R-PU-3 之 `timeout` 改收 0(原視為未給而取 30000;依「全套件一致」之裁定).
- 2026-12-24(同日第五輪):R-RI-5 補寫限制(`--fail-zero` 不涵蓋之情形),程式不變.
- 2026-12-24(同日第四輪):新增 R-RI-5;R-RI-2 增 `pattern` 之列舉只取檔案;R-DS-1 之 `ignore` 改以複本比對(與 R-RI-4 同一作法).
- 2026-12-24(同日第三輪):新增 R-RD-6、R-RI-4;R-RI-2 之 `targets` 須為檔案;R-AH-1 之同頁並行改為單一狀態與持有者集合.
- 2026-12-24:新增 R-RI-1～3、R-AH-1、R-DG-8,改寫 R-DG-5 與 §4 之 `createDistGuard` 一條(README §5 之 2026-12-24 條);測試注入鍵 `spawnSyncFn` 改為 `spawnFn`(回傳子行程).
- 2026-11-30 使用端之回饋:R-DG-3 增「`dist/`、`snapDir`、`buildDir` 本身為掛載點型目錄連結者同樣拒絕」.
- 2026-11-30 使用端之回饋:R-DG-7(路徑內判定改經 wsemi `isPathInside`;README §5 之 2026-11-30 條).
- 2026-11-24 twe1:建立本檔(R-RD-1～5、R-PU-1～3、R-CP-1、R-DS-1、R-DG-1～4).修前(HEAD 之 `src/`、`test/` 加本輪新測試)17 failing、`unit-distTools` 模組不存在;修後 `npm test` 883 passing.同輪依獨立複審(sonnet)補:R-PU-1 計時器上限、R-PU-2 不清除此前錯誤、R-RD-3 `sheet` 留 null 之失敗、R-RD-2b、R-RD-5 只於隱藏頁判無影格為靜止、R-DS-1 `lastIndex`、R-DG-3 projRoot 之內與 snapDir 內容核對、R-DG-5、R-DG-6、修改時間回驗;主責自查補 R-K3、R-D3.
- 變異(2026-11-24,`./tmp` 鏡像根逐項植入、以鏡像根為工作目錄跑對應檔):64 項,擊殺 57、存活 7——等價 3(`file:` 無 Resource Timing 紀錄而 http(s) 限定無從觸發;Dirent 之連結既非目錄亦非檔而「略過連結」拿掉仍不跟進;Windows 之 `copyFileSync` 保留修改時間而 `utimes` 拿掉仍相同〔非 Windows 未驗〕)、缺口 4(等待中之 error 記錄〔Resource Timing 寬限兜底,只縮短等待〕、寬限值〔剖析中之大樣式表〕、可見頁面無影格〔高負載〕、修改時間之回驗〔`utimes` 失敗才觸發〕;皆無可確定重現之案,記為已知).
