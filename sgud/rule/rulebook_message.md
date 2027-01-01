# 規則帳本:輸入無效時之失敗訊息格式(V19)與逐條舊新對照(使用端之回饋;2026-12-14 單輪,代號 使用端之回饋)

編列依據:主控跨套件規格〈輸入參數之檢測機制〉V19(失敗訊息為 `invalid <名稱>: must be <種類描述>`,英文、固定詞彙)與 V20(不回顯輸入值).README.md §5 之 2026-12-14 第二輪條目為對使用端之說明;本檔為逐條對照與判準.測試:各 `test/unit-*.test.mjs`、`test/api-*.test.mjs` 以完整訊息釘住(`assert.throws(fn, { message })`),`test/unit-inputChecks.test.mjs` 釘住 `runShardedE2e` 之 debug 警告列;`test/unit-messageFormat.test.mjs`(`[MF01]`～`[MF13]`)補釘其餘測試未逐字比對之訊息(含 `loadCdnManifest` 診斷欄位 `err.url`、`createBaselineGate` 之 compare-only 兩路、`tools/reviewPending.mjs`、`tools/shardE2e.mjs` 之命令列訊息〔以子行程取 stderr 首行與離開碼 2〕),並對每案之無效輸入夾帶可辨識值而斷言訊息不含該值(V20);`runShardedE2e` 設定檔非物件之訊息由 `test/api-shardE2e.test.mjs` `[S-I5]` 釘住,`mochaArgs`／`exclude` 之 debug 警告列由 `unit-inputChecks` `[IC09c]` 釘住.mutcheck 對 33 檔之訊息行植 `throw-del`／`arg-undef` 共 405 個變異,全數被殺(首輪存活 42 個,逐個補案後重跑被殺),為「每則訊息皆有逐字斷言」之依據.

## 1. 規則

| # | 規則 | 實作 | 測試 |
|---|---|---|---|
| R-MSG-1 | 輸入無效(參數、選項、命令列旗標之型別、範圍、形狀、互斥、不在清單內)之訊息為 `invalid <名稱>: must be <種類描述>`:名稱為參數名、`opt.<鍵>`、`opt.<鍵>[<項次>]`(項次自 0 起)或命令列旗標;可冠函數名(`fn: invalid …`);英文、固定詞彙,**不回顯輸入值**(V20;可列允許之集合:`must be one of a, b`);同一檢查多種失敗各有專屬之種類描述 | 各 `src/*.mjs` 與 `tools/*.mjs`(逐條見 §3) | 各單元與介面測試以完整訊息比對;`unit-messageFormat` `[MF01]`～`[MF13]` 補釘 |
| R-MSG-2 | 非「輸入無效」之訊息不套用 V19 而保留原詞彙:操作失敗(`刪除失敗(…)`、`掛路由失敗`)、狀態(鎖與實例之狀態)、環境(`E2E_REGEN` 等環境變數之互斥、專案內找不到測試檔)、內部錯誤、偵測到之違規(`E_CDN_EXTERNAL`)與已記載之固定步驟格式(`removeE2eInstance` 守門之 `stepError`、`runBaselineCase` 產製與收集互斥);新增訊息時先判屬哪一類,輸入無效者依 R-MSG-1 | — | — |
| R-MSG-3 | 以預設取代無效值而僅於 `opt.debug === true` 印出之警告,格式為 `[<tag>] invalid opt.<鍵>: must be <種類描述>, using default <預設>`(wsemi `getOptReader` 同格式;`runShardedE2e` 之 `[shard]` 警告列自行組出同格式,由 `noteBad` 單一實作) | `src/runShardedE2e.mjs` `noteBad`;`getOptReader` 之使用處 | `unit-inputChecks` `[IC08]`、`[IC09]`、`[IC09c]`(mochaArgs、exclude)、`[IC35]` |
| R-MSG-4 | 改訊息前先盤查下游:以訊息全文或片段比對本套件訊息之測試或程式(下游套件之 `test/` 與 `src/`);比對點為 0 者可一次全改,否則只交對照與逐點修正建議,不改.2026-12-14 盤查 18 個下游套件之 `test/`、`src/`:對 V19 適用之訊息比對點 0,故全數改為新格式;下游另有 2 處比對點,對象為 R-MSG-2 之操作與狀態訊息,未動 | `tmp` 盤查腳本(一次性,未入專案) | — |

## 2. 刻意保留中文(R-MSG-2 之已知項)

- `runShardedE2e`:`E2E_REGEN` 相關環境訊息、`<目錄> 內沒有 e2e-*.test.mjs`、鎖與實例之狀態訊息.
- `removeE2eInstance` 守門之 `stepError`(已記載之步驟格式)、`刪除失敗(…)` 之前綴.
- `runBaselineCase` 之產製與收集互斥訊息.
- `createDistGuard` 之 `取不到互斥鎖(…)`(鎖之狀態)、`runShardedE2e` 之 `[shard] 警告: 本次之鎖檔刪除失敗(…)`(操作失敗)、`acceptPendingShots` 逐標籤之拒收原因、`withAlertHeld` 之「未出現所需之提示」「提示已關閉或內容已改變」(偵測結果,不含 `text` 之值).
- `runIsolatedE2e` 之 `no test files to run (set opt.allowEmpty to true to allow an empty run)`(狀態,固定英文,2026-12-24 新增).
- `acceptPendingShots` 之「準備寫入正式標準圖 … 時失敗(…)」「只採用了部分截圖(已採用者不回復)」「取代正式標準圖 … 時失敗(…)」「暫名檔刪不掉」「舊標準圖已移開而移不回」「已採用, 但舊標準圖刪不掉」(操作失敗,2026-12-24 新增;列出標籤與檔案路徑,供人工處置).
- 回呼之回傳值無效:`createServiceManager`／`probeHttp` 之 `invalid return value of opt.<鍵>: must be true or false (or a promise of it)`(固定英文,不含收到之值,2026-12-24 新增).
- `createCdnLocal.routeLaunch` 之 `掛路由失敗(code …): <原因>`(原因部分為內層 V19 訊息).
- `createServiceManager` 之 `aborted because cleanup() has been called`(狀態,固定英文,帶 `code: 'E2E_CLEANED_UP'`、`service`;2026-12-28 新增);`runIsolatedE2e` 之 `提早結束後之 afterAll 失敗: …` 為日誌列.

## 3. 逐條舊新對照(2026-12-14;去行號)

| # | 檔 | 舊訊息 | 新訊息 |
|---|---|---|---|
| 1 | src/acceptPendingShots.mjs | acceptPendingShots: labels 須為非空之標籤字串陣列(未指定不採用任何截圖) | acceptPendingShots: invalid opt.labels: must be a non-empty array of non-empty strings |
| 2 | src/assertBaselineMatch.mjs | assertBaselineMatch: opt.regen 已移除(2026-09-28), 標準圖寫檔請經 runBaselineCase | assertBaselineMatch: invalid opt.regen: removed, use runBaselineCase |
| 3 | src/assertTextSpec.mjs | assertTextSpec: spec.mode 須為 text 或 absentText${label ? ` (${label})` : ''} | assertTextSpec: invalid spec.mode: must be one of text, absentText |
| 4 | src/canvasInkRects.mjs | canvasInkRects: rects 須為 {x,y,width,height} 之數值矩形陣列 | canvasInkRects: invalid rects: must be an array of rectangles with numeric x, y, width and height |
| 5 | src/canvasInkRects.mjs | canvasInkRects: alpha 須為 0～255 之數字 | canvasInkRects: invalid opt.alpha: must be a number from 0 to 255 |
| 6 | src/canvasInkRects.mjs | canvasInkRects: bg 須為 [r,g,b] 或 null | canvasInkRects: invalid opt.bg: must be null or an array of 3 numbers |
| 7 | src/compareImageDirs.mjs | compareImageDirs: invalid opt.sideBySideDir: path or its nearest existing parent is not a directory | compareImageDirs: invalid opt.sideBySideDir: must be a path whose nearest existing parent is a directory |
| 8 | src/compareImageDirs.mjs | compareImageDirs: invalid opt.sideBySideDir: must differ from dirA and dirB | compareImageDirs: invalid opt.sideBySideDir: must be a directory different from dirA and dirB |
| 9 | src/createBaselineGate.mjs | ${flag} 缺少值 (其後須接以逗號分隔之清單) | invalid ${flag}: must be followed by a comma-separated list |
| 10 | src/createBaselineGate.mjs | ${flag} 之值為空 | invalid ${flag}: must be a non-empty comma-separated list |
| 11 | src/createBaselineGate.mjs | createBaselineGate: langs 為必填陣列 | createBaselineGate: invalid opt.langs: must be a non-empty array |
| 12 | src/createBaselineGate.mjs | createBaselineGate: cases 為必填陣列 | createBaselineGate: invalid opt.cases: must be a non-empty array |
| 13 | src/createBaselineGate.mjs | createBaselineGate: 案例宣告缺 name | createBaselineGate: invalid opt.cases: must be an array of case names or objects with a non-empty name |
| 14 | src/createBaselineGate.mjs | createBaselineGate: 案例鍵重複 ${c.name} | createBaselineGate: invalid opt.cases: must be an array of unique case names |
| 15 | src/createBaselineGate.mjs | --langs 之「${l}」不是已宣告語系 (${langs.join(', ')}) | invalid --langs: must be a comma-separated list of ${langs.join(', ')} |
| 16 | src/createBaselineGate.mjs | --write-mode 須為 all、missing 或 changed，實得「${writeMode}」 | invalid --write-mode: must be one of all, missing, changed |
| 17 | src/createBaselineGate.mjs | --names 之「${t}」限定語系 ${scope[0]}，與 --langs 衝突 | invalid --names: must only name languages selected by --langs |
| 18 | src/createBaselineGate.mjs | --names 之「${t}」同時是多個案例之階段圖鍵: ${exactStage.map((c) => c.name).join(', ')} | invalid --names: must be a stage key owned by exactly one case |
| 19 | src/createBaselineGate.mjs | --names 之「${t}」屬只比對之案例 ${exactAll.map((c) => c.name).join(', ')}，不產圖 | invalid --names: must not select compare-only cases (they produce no images) |
| 20 | src/createBaselineGate.mjs | --names 之「${t}」命中只比對之案例 ${co.map((c) => c.name).join(', ')}，不產圖(共用他案標準圖) | invalid --names: must not select compare-only cases (they produce no images) |
| 21 | src/createBaselineGate.mjs | --names 之「${t}」屬只比對之案例 ${[...new Set(prefixAll.map(([c]) => c.name))].join(', ')}，不產圖 | invalid --names: must not select compare-only cases (they produce no images) |
| 22 | src/createBaselineGate.mjs | --names 之「${t}」屬只比對之案例 ${c.name}，不產圖 | invalid --names: must not select compare-only cases (they produce no images) |
| 23 | src/createBaselineGate.mjs | --names 之「${t}」不符合任何案例或階段圖鍵；可用之鍵:\n${available()} | invalid --names: must be a declared case name or stage key; available keys:\n${available()} |
| 24 | src/createBaselineGate.mjs | createBaselineGate: noteKnownDefect 之 keys 須省略、null(整案)或圖鍵字串陣列 | createBaselineGate: invalid opt.keys: must be omitted, null or an array of non-empty strings |
| 25 | src/createCdnLocal.mjs | createCdnLocal: 清單內有正規化後相同之網址而內容不同: ${maskUrl(u)} | createCdnLocal: invalid opt.manifest: must be a manifest without urls that are equal once normalized but differ in content |
| 26 | src/createCdnLocal.mjs | argErr('opt.manifest 須為清單物件或清單檔路徑') | argErr('invalid opt.manifest: must be a manifest object or a manifest file path') |
| 27 | src/createCdnLocal.mjs | argErr('opt.stubs 須為陣列(元素為網址字串或 { url, type })') | argErr('invalid opt.stubs: must be an array of urls or { url, type } objects') |
| 28 | src/createCdnLocal.mjs | argErr(`opt.stubs[${i}] 不合法(須為 http(s) 網址字串，或 { url, type }，type 為 1 至 200 字之可見 ASCII)`) | argErr(`invalid opt.stubs[${i}]: must be an http(s) url string or { url, type } with a printable ASCII type of 1 to 200 characters`) |
| 29 | src/createCdnLocal.mjs | argErr(`opt.stubs[${i}] 與清單矛盾(該網址在清單內，但不是空檔或 type 不同)`) | argErr(`invalid opt.stubs[${i}]: must be a url that is not in the manifest, or whose manifest entry is an empty file of the same type`) |
| 30 | src/createCdnLocal.mjs | argErr('opt.sources 須為一般物件(網址 → 本機檔案路徑)') | argErr('invalid opt.sources: must be a plain object of url to local file path') |
| 31 | src/createCdnLocal.mjs | argErr(`opt.sources 第 ${i} 項之檔案路徑須為不含 NUL 之非空字串`) | argErr(`invalid opt.sources[${i}]: must be a non-empty file path string without NUL`) |
| 32 | src/createCdnLocal.mjs | argErr(`opt.sources 第 ${i} 項之網址不在清單內(本機檔只能供應清單所列之網址)`) | argErr(`invalid opt.sources[${i}]: must be a url listed in the manifest`) |
| 33 | src/createCdnLocal.mjs | argErr(`opt.sources 第 ${i} 項之網址已列為 opt.stubs(空腳本與本機檔擇一)`) | argErr(`invalid opt.sources[${i}]: must be a url not listed in opt.stubs`) |
| 34 | src/createCdnLocal.mjs | argErr(`opt.sources 第 ${i} 項之網址與前項正規化後相同`) | argErr(`invalid opt.sources[${i}]: must be a url that differs from the earlier entries once normalized`) |
| 35 | src/createCdnLocal.mjs | argErr('opt.cacheDir 須為不含 NUL 之非空字串') | argErr('invalid opt.cacheDir: must be a non-empty string without NUL') |
| 36 | src/createCdnLocal.mjs | argErr('opt.allow 須為 RegExp 或函數之陣列') | argErr('invalid opt.allow: must be an array of RegExps or functions') |
| 37 | src/createCdnLocal.mjs | argErr('opt.loopbackPorts 須為埠號(1 至 65535 之整數)之陣列') | argErr('invalid opt.loopbackPorts: must be an array of integers from 1 to 65535') |
| 38 | src/createCdnLocal.mjs | argErr('opt.allowLoopback 為 false 與非空之 opt.loopbackPorts 互相矛盾(只放行指定埠請省略 allowLoopback，或不給 loopbackPorts)') | argErr('invalid opt.allowLoopback: must be true or omitted when opt.loopbackPorts is non-empty') |
| 39 | src/createCdnLocal.mjs | argErr('routeBrowser 之參數須為 Playwright 之 browser、context 或 page') | argErr('invalid target: must be a Playwright browser, context or page') |
| 40 | src/createCdnLocal.mjs | argErr('routeLaunch 之第一個參數須為啟動函數(next)') | argErr('invalid next: must be a function') |
| 41 | src/createCdnLocal.mjs | argErr('assertNoViolation 之參數須為本實例之 violationMark() 所回傳') | argErr('invalid mark: must be a value returned by violationMark() of this instance') |
| 42 | src/createDirLock.mjs | createDirLock: opt.lockDir 須為非空字串 | createDirLock: invalid opt.lockDir: must be a non-empty string |
| 43 | src/createDistGuard.mjs | createDistGuard: ${k} 須為非空字串 | createDistGuard: invalid opt.${k}: must be a non-empty string |
| 44 | src/createDistGuard.mjs | createDistGuard: distDir 不得為磁碟根(${fdDist}) | createDistGuard: invalid opt.distDir: must be a directory that is not a drive root |
| 45 | src/createDistGuard.mjs | createDistGuard: distDir 不得為 projRoot 或其祖先 | createDistGuard: invalid opt.distDir: must be a directory that is neither opt.projRoot nor its ancestor |
| 46 | src/createDistGuard.mjs | createDistGuard: distDir 須在 projRoot 之內 | createDistGuard: invalid opt.distDir: must be a directory inside opt.projRoot |
| 47 | src/createDistGuard.mjs | createDistGuard: snapDir 須在 projRoot 之內(且不得為 projRoot) | createDistGuard: invalid opt.snapDir: must be a directory inside opt.projRoot and not opt.projRoot itself |
| 48 | src/createDistGuard.mjs | createDistGuard: snapDir 與 distDir 不得相同或互為祖孫 | createDistGuard: invalid opt.snapDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir |
| 49 | src/createDistGuard.mjs | createDistGuard: useBuild 之 mode 須為 'replace' 或 'overlay' | createDistGuard: invalid opt.mode: must be one of replace, overlay |
| 50 | src/createDistGuard.mjs | createDistGuard: buildDir 須為非空字串 | createDistGuard: invalid buildDir: must be a non-empty string |
| 51 | src/createDistGuard.mjs | createDistGuard: buildDir 不存在或不是目錄(${fdBuild}) | createDistGuard: invalid buildDir: must be an existing directory |
| 52 | src/createDistGuard.mjs | createDistGuard: buildDir 與 distDir 不得相同或互為祖孫 | createDistGuard: invalid buildDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir |
| 53 | src/createKnownDefect.mjs | createKnownDefect: shots 須為 Buffer、物件或陣列(格式同 run 之回傳)，實得 ${typeof shots} | createKnownDefect: invalid opt.shots: must be a Buffer, an object or an array |
| 54 | src/createServiceManager.mjs | createServiceManager: services 為必填陣列 | createServiceManager: invalid opt.services: must be a non-empty array |
| 55 | src/createServiceManager.mjs | createServiceManager: failureMode 須為 once 或 sticky，實得「${failureMode}」 | createServiceManager: invalid opt.failureMode: must be one of once, sticky |
| 56 | src/createServiceManager.mjs | createServiceManager: 服務 ${s.name} 之 url 埠(${u.port \|\| '協定預設'})不等於 port ${s.port}，E2E_PORT_OFFSET 下無法位移; 請改給 url 函數 (port)=>網址 | createServiceManager: invalid opt.services: must be an array of services whose url is a function or has the same port as the service port |
| 57 | src/createServiceManager.mjs | createServiceManager: 每個服務須有 name、port、spawn | createServiceManager: invalid opt.services: must be an array of services each with name, port and spawn |
| 58 | src/createServiceManager.mjs | createServiceManager: 服務 ${s.name} 之 beforeSpawn 須為函數 | createServiceManager: invalid opt.services: must be an array of services whose beforeSpawn is a function when given |
| 59 | src/createServiceManager.mjs | createServiceManager: 服務名稱重複 ${s.name} | createServiceManager: invalid opt.services: must be an array of services with unique names |
| 60 | src/createServiceManager.mjs | createServiceManager: 無此服務 ${name} | createServiceManager: invalid name: must be the name of a declared service |
| 61 | src/createTempSettings.mjs | throw new Error('createTempSettings: basePath 與 tmpDir 為必填') | throw new Error('createTempSettings: invalid opt.basePath: must be a non-empty string') / throw new Error('createTempSettings: invalid opt.tmpDir: must be a non-empty string') |
| 62 | src/createTempSettings.mjs | genTempSettings 不可覆寫 ${k} | genTempSettings: invalid overrides: must be an object without the forbidden keys |
| 63 | src/findOrphanBaselines.mjs | findOrphanBaselines: cases 須為陣列 | findOrphanBaselines: invalid opt.cases: must be an array |
| 64 | src/findOrphanBaselines.mjs | findOrphanBaselines: langs 須為非空陣列 | findOrphanBaselines: invalid opt.langs: must be a non-empty array |
| 65 | src/findOrphanBaselines.mjs | findOrphanBaselines: pathOf 須為函數 | findOrphanBaselines: invalid opt.pathOf: must be a function |
| 66 | src/findOrphanBaselines.mjs | findOrphanBaselines: pathOf(${lang}, key) 之圖鍵須在檔名內 (實得 ${tpl}) | findOrphanBaselines: invalid opt.pathOf: must return a path whose file name contains the image key |
| 67 | src/genCdnManifest.mjs | genCdnManifest: opt.roots 須為非空之物件(鍵 → 網址)或網址陣列 | genCdnManifest: invalid opt.roots: must be a non-empty object of key to url, or an array of urls |
| 68 | src/genCdnManifest.mjs | genCdnManifest: opt.roots 之網址須為 http(s) 且不含空白與 #(鍵 ${maskDiagText(k)}) | genCdnManifest: invalid opt.roots: must contain only http(s) urls without whitespace or # |
| 69 | src/inkRect.mjs | inkRect: rect 須為 {x,y,width,height} 之數值矩形 | inkRect: invalid rect: must be a rectangle with numeric x, y, width and height |
| 70 | src/inkRect.mjs | inkRect: pad 須為非負數 | inkRect: invalid pad: must be a non-negative number |
| 71 | src/itemsUnionBox.mjs | itemsUnionBox: graphicAreas 須為非空選擇器字串或其陣列 | itemsUnionBox: invalid opt.graphicAreas: must be a non-empty selector string or an array of non-empty selector strings |
| 72 | src/itemsUnionBox.mjs | itemsUnionBox: itemSel 須為非空之選擇器字串、其陣列或 Locator | itemsUnionBox: invalid itemSel: must be a non-empty selector string, an array of selector strings or a Locator |
| 73 | src/itemsUnionBox.mjs | itemsUnionBox: inkPad 須為非負數 | itemsUnionBox: invalid opt.inkPad: must be a non-negative number |
| 74 | src/killPortListeners.mjs | killPortListeners: opt.exclude 須為 PID(整數)之陣列 | killPortListeners: invalid opt.exclude: must be an array of integer PIDs |
| 75 | src/listDirLinks.mjs | listDirLinks: root 須為非空字串 | listDirLinks: invalid root: must be a non-empty string |
| 76 | src/loadCdnManifest.mjs | loadCdnManifest: 清單路徑須為非空字串 | loadCdnManifest: invalid input: must be a non-empty manifest file path |
| 77 | src/loadCdnManifest.mjs | loadCdnManifest: 清單須為物件或清單檔路徑 | loadCdnManifest: invalid input: must be a manifest object or a manifest file path |
| 78 | src/loadCdnManifest.mjs | loadCdnManifest: 清單格式不符(schema 須為 1) | loadCdnManifest: invalid input.schema: must be 1 |
| 79 | src/loadCdnManifest.mjs | loadCdnManifest: roots 須為物件 | loadCdnManifest: invalid input.roots: must be an object |
| 80 | src/loadCdnManifest.mjs | loadCdnManifest: roots 之項目不合法(鍵 ${maskDiagText(k)}) | loadCdnManifest: invalid input.roots: must be an object of http(s) urls |
| 81 | src/loadCdnManifest.mjs | loadCdnManifest: files 須為物件(網址 → { sha256, size }) | loadCdnManifest: invalid input.files: must be an object of url to { sha256, size } |
| 82 | src/loadCdnManifest.mjs | loadCdnManifest: files 之項目不合法(網址須為 http(s)、sha256 須為 64 碼十六進位、size 須為非負整數、type 須為 1 至 200 字之可見 ASCII): ${maskDiagText(u)} | loadCdnManifest: invalid input.files: must be an object of http(s) url to { sha256 of 64 hex digits, size of a non-negative integer, optional type of 1 to 200 printable ASCII characters } |
| 83 | src/normalizeShots.mjs | normalizeShots: ${name} 第 ${i} 張缺 name/key | normalizeShots: invalid result[${i}]: must have a non-empty name or key |
| 84 | src/normalizeShots.mjs | normalizeShots: ${name} 之回傳型別不支援 (${typeof result}) | normalizeShots: invalid result: must be a Buffer, an object or an array |
| 85 | src/normalizeShots.mjs | normalizeShots: ${name} 之 ${s.key} 不是 Buffer | normalizeShots: invalid result: must contain only Buffers |
| 86 | src/normalizeShots.mjs | normalizeShots: ${name} 之圖鍵重複 ${s.key} | normalizeShots: invalid result: must contain unique keys |
| 87 | src/planE2eShards.mjs | planE2eShards: ${key} 須為檔名陣列 | planE2eShards: invalid opt.${key}: must be an array of file names |
| 88 | src/planE2eShards.mjs | planE2eShards: ${key} 含不存在之檔名: ${lack.map(String).join(', ')} | planE2eShards: invalid opt.${key}: must be an array of file names listed in opt.files |
| 89 | src/planE2eShards.mjs | planE2eShards: files 須為非空之檔名字串陣列 | planE2eShards: invalid opt.files: must be a non-empty array of non-empty strings |
| 90 | src/planE2eShards.mjs | planE2eShards: together 須為檔名陣列之陣列 | planE2eShards: invalid opt.together: must be an array of arrays of file names |
| 91 | src/pollUntil.mjs | pollUntil: label 須為非空字串 | pollUntil: invalid label: must be a non-empty string |
| 92 | src/pollUntil.mjs | pollUntil: fn 須為函數 | pollUntil: invalid fn: must be a function |
| 93 | src/pollUntil.mjs | pollUntil: timeout 須為正數 | (已移除,2026-12-21 使用端之回饋:`timeout` 給了而無效者視為未給、取 30000,不再拋錯;原 `pollUntil: invalid opt.timeout: must be a positive number`,使用端之回饋 首版曾改為 `…must be a positive number not above 2147483647`) |
| 94 | src/pollUntil.mjs | pollUntil: interval 須為正數 | (已移除,2026-12-21 使用端之回饋:`interval` 給了而無效者視為未給、取 200,不再拋錯;原 `pollUntil: invalid opt.interval: must be a positive number`,使用端之回饋 首版曾改為 `…must be a positive number not above 2147483647`) |
| 95 | src/removeE2eInstance.mjs | throw new Error('removeE2eInstance: instRoot 與 workDir 為必填字串') | throw new Error('removeE2eInstance: invalid opt.instRoot: must be a non-empty string') / throw new Error('removeE2eInstance: invalid opt.workDir: must be a non-empty string') |
| 96 | src/reserveE2ePorts.mjs | reserveE2ePorts: basePorts 須為基準埠陣列 | reserveE2ePorts: invalid basePorts: must be an array |
| 97 | src/reserveE2ePorts.mjs | reserveE2ePorts: basePorts 含不合法之埠(須為 1 至 65535 之整數) | reserveE2ePorts: invalid basePorts: must be an array of integers from 1 to 65535 |
| 98 | src/resolveE2ePort.mjs | ${name} 須為非負整數 | resolveE2ePort: invalid ${name}: must be a non-negative integer |
| 99 | src/resolveE2ePort.mjs | resolveE2ePort: 基準埠須為 1～65535 之整數 | resolveE2ePort: invalid basePort: must be an integer from 1 to 65535 |
| 100 | src/resolveE2ePort.mjs | resolveE2ePort: 基準埠加 ${name} 後超過 65535 | resolveE2ePort: invalid ${name}: must be an offset that keeps the port at most 65535 |
| 101 | src/reviewPendingShots.mjs | reviewPendingShots: since 無法解析為時間「${since}」 | reviewPendingShots: invalid opt.since: must be a Date, a number of milliseconds or a date string |
| 102 | src/rowBoxSel.mjs | rowBoxSel: order 元素須為 pinned-left 或 center，實得「${k}」 | rowBoxSel: invalid opt.order: must be an array of pinned-left or center |
| 103 | src/runBaselineCase.mjs | runBaselineCase: mode 須為 'regen' 或 'compare'，實得「${mode}」 | runBaselineCase: invalid opt.mode: must be one of regen, compare |
| 104 | src/runBaselineCase.mjs | runBaselineCase: lang、name、launch、run、pathOf 為必填 | runBaselineCase: invalid opt: must be an object with non-empty lang and name, and functions launch, run and pathOf |
| 105 | src/runBaselineCase.mjs | runBaselineCase: 有變更才改寫配自訂 match 時，須明給與該 match 相同之容差(maxDiffPixels)，或 keepMaxDiff／E2E_BASELINE_KEEP_MAXDIFF | runBaselineCase: invalid opt.keepMaxDiff: must be given as the tolerance of the custom opt.match (or give opt.maxDiffPixels or E2E_BASELINE_KEEP_MAXDIFF) |
| 106 | src/runBaselineCase.mjs | runBaselineCase: transient 須為圖鍵陣列或函數(lang,圖鍵)=>Boolean | runBaselineCase: invalid opt.transient: must be an array of image keys or a function |
| 107 | src/runBaselineCase.mjs | runBaselineCase: compareBuf 須為函數 | runBaselineCase: invalid opt.compareBuf: must be a function |
| 108 | src/runBaselineCase.mjs | runBaselineCase: defectStages 須為圖鍵字串陣列 | runBaselineCase: invalid opt.defectStages: must be an array of non-empty strings |
| 109 | src/runBaselineCase.mjs | runBaselineCase: defectStages 須與 stages 併用(部分已知缺陷須以完整宣告核對前段圖鍵) | runBaselineCase: invalid opt.defectStages: must be used together with opt.stages |
| 110 | src/runBaselineCase.mjs | runBaselineCase: ${lang}-${name} defectStages 含不在 stages 內之圖鍵 [${bad.join(', ')}] | runBaselineCase: invalid opt.defectStages: must be an array of keys listed in opt.stages |
| 111 | src/runIsolatedE2e.mjs | throw new Error('runIsolatedE2e: projRoot 與 testDir 為必填') | throw new Error('runIsolatedE2e: invalid opt.projRoot: must be a non-empty string') / throw new Error('runIsolatedE2e: invalid opt.testDir: must be a non-empty string') |
| 112 | src/runIsolatedE2e.mjs | runIsolatedE2e: targets 之檔案不存在: ${lack.join(', ')} | runIsolatedE2e: invalid opt.targets: must be an array of existing test files(2026-12-24 起另有型別與元素之訊息 runIsolatedE2e: invalid opt.targets: must be an array of non-empty file name strings or { file, grep } objects) |
| 113 | src/runIsolatedE2e.mjs | runIsolatedE2e: mochaBin 不存在: ${bin} | runIsolatedE2e: invalid opt.mochaBin: must be an existing file |
| 114 | src/runIsolatedE2e.mjs | runIsolatedE2e: 無本地 mocha, 經 npx(cmd.exe)執行時下列參數含空白或 " & \| < > ^ % 會被改寫: ${bad.join(', ')}; 請將 mocha 裝為 devDependency 或以 mochaBin 指定 | runIsolatedE2e: invalid opt: must have test file names, grep values and opt.mochaArgs free of whitespace and " & \| < > ^ % when mocha runs through npx on Windows (install mocha locally or set opt.mochaBin) |
| 115 | src/runShardedE2e.mjs | runShardedE2e: 設定檔 ${fp} 無法解析(${err.message}) | runShardedE2e: invalid config: must be a readable JSON file |
| 116 | src/runShardedE2e.mjs | runShardedE2e: 設定檔 ${fp} 須為物件 | runShardedE2e: invalid config: must be an object |
| 117 | src/runShardedE2e.mjs | runShardedE2e: 設定檔 ${fp} 含未知之鍵: ${unknown.join(', ')}(可用: ${CONFIG_KEYS.join(', ')}) | runShardedE2e: invalid config: must contain only the keys ${CONFIG_KEYS.join(', ')} |
| 118 | src/runShardedE2e.mjs | runShardedE2e: ports 須為基準埠陣列 | runShardedE2e: invalid opt.ports: must be an array |
| 119 | src/runShardedE2e.mjs | runShardedE2e: ports 含不合法之埠(須為 1 至 65535 之整數) | runShardedE2e: invalid opt.ports: must be an array of integers from 1 to 65535 |
| 120 | src/runShardedE2e.mjs | runShardedE2e: 第 ${g.index} 組之埠 ${base}+${offset}=${port} 超過 65535 | runShardedE2e: invalid opt.ports: must keep the port of every group (base port plus offset) at most 65535 |
| 121 | src/runShardedE2e.mjs | runShardedE2e: 埠 ${port} 同時為第 ${seen.get(port)} 組與第 ${g.index} 組所用, 請調整 ports 或 portStep | runShardedE2e: invalid opt.ports: must give distinct ports to all groups (adjust opt.ports or opt.portStep) |
| 122 | src/runShardedE2e.mjs | runShardedE2e: exclude 須為專案根內之相對路徑 | runShardedE2e: invalid opt.exclude: must be an array of relative paths inside the project root |
| 123 | src/runShardedE2e.mjs | runShardedE2e: root 為必填字串 | runShardedE2e: invalid opt: must be an object with a non-empty string root |
| 124 | src/runShardedE2e.mjs | runShardedE2e: root 不存在: ${root} | runShardedE2e: invalid opt.root: must be an existing directory |
| 125 | src/runShardedE2e.mjs | runShardedE2e: workDir 不可為專案根或其上層: ${workDir} | runShardedE2e: invalid opt.workDir: must be a directory that is neither the project root nor its ancestor |
| 126 | src/runShardedE2e.mjs | runShardedE2e: workDir 不可位於 node_modules、test/pics、.git 內: ${workDir} | runShardedE2e: invalid opt.workDir: must be a directory outside node_modules, test/pics and .git |
| 127 | src/runShardedE2e.mjs | runShardedE2e: 未給 ports, 無法預檢(不預檢即可能打到別人的服務而不報錯); 專案確實無服務者明寫 ports: [] | runShardedE2e: invalid opt.ports: must be given as an array of base ports (use [] when the project has no service) |
| 128 | src/runShardedE2e.mjs | runShardedE2e: mochaArgs 不可含 ${badArgs.join(', ')}(--baseline 會寫入正式標準圖; 報告器由本工具提供; 固定 --no-parallel) | runShardedE2e: invalid opt.mochaArgs: must be an array without --baseline, --reporter, -R, --parallel and -p |
| 129 | src/stepShots.mjs | stepShots: capture 須為函數(通常為專案之 captureStableWithBox) | stepShots: invalid opt.capture: must be a function |
| 130 | src/stepShots.mjs | stepShots: act 須為函數 | stepShots: invalid opt.act: must be a function |
| 131 | src/stepShots.mjs | stepShots: before 不可省略——給操作前之框選目標, 或傳 null 表示由前一步之後圖兼任(技能 §7.3-1) | stepShots: invalid opt.before: must be a target or null |
| 132 | src/stepShots.mjs | stepShots: after 為必填(操作後有反應之內容, 技能 §7.2) | stepShots: invalid opt.after: must be a target or a function returning a target |
| 133 | src/waitAlertGone.mjs | waitAlertGone: sel 須為非空之選擇器字串 | waitAlertGone: invalid opt.sel: must be a non-empty selector string |
| 134 | src/writeBaselineIfChanged.mjs | E2E_BASELINE_KEEP_MAXDIFF 須為非負整數，實得「${raw}」 | invalid E2E_BASELINE_KEEP_MAXDIFF: must be a non-negative integer |
| 135 | src/writeBaselineIfChanged.mjs | keepMaxDiff 須為非負整數，實得「${keepMaxDiff}」 | invalid opt.keepMaxDiff: must be a non-negative integer |
| 136 | src/writeBaselineIfChanged.mjs | writeBaselineIfChanged: toCompare 須回傳 PNG 之 Buffer | writeBaselineIfChanged: invalid opt.toCompare: must be a function returning a Buffer of a PNG |
| 137 | tools/genCdnManifest.mjs | bad(`${a} 缺值`) | bad(`invalid ${a}: must be followed by a value`) |
| 138 | tools/genCdnManifest.mjs | bad(`未知之參數 ${a}`) | bad('invalid argument: must be one of --roots, --out, --note, --concurrency, --url, --check') |
| 139 | tools/genCdnManifest.mjs | bad('須給 --out <manifest.json>') | bad('invalid --out: must be a manifest json path') |
| 140 | tools/genCdnManifest.mjs | bad('須給 --roots <檔> 或至少一個 --url <網址>') | bad('invalid --roots: must be given unless at least one --url is given') |
| 141 | tools/genCdnManifest.mjs | bad('--roots 與 --url 擇一') | bad('invalid --url: must be omitted when --roots is given') |
| 142 | tools/genCdnManifest.mjs | bad('--concurrency 須為 1 至 16 之整數') | bad('invalid --concurrency: must be an integer from 1 to 16') |
| 143 | tools/reviewPending.mjs | console.error(`${argv[i - 1]} 缺少值\n${usage}`) | console.error(`invalid ${argv[i - 1]}: must be followed by a value\n${usage}`) |
| 144 | tools/reviewPending.mjs | console.error(`--max-diff 須為非負整數，實得「${v}」\n${usage}`) | console.error(`invalid --max-diff: must be a non-negative integer\n${usage}`) |
| 145 | tools/reviewPending.mjs | console.error(`不明參數「${a}」\n${usage}`) | console.error(`invalid argument: must be one of --pending, --since, --root, --max-diff, --crops, --json, --accept, --dry-run\n${usage}`) |
| 146 | tools/shardE2e.mjs | fail(`${argv[i - 1]} 缺少值`) | fail(`invalid ${argv[i - 1]}: must be followed by a value`) |
| 147 | tools/shardE2e.mjs | fail(`${name} 數值不合法，實得「${s}」`) | fail(`invalid ${name}: must be ${re === reInt ? 'a positive integer' : 'a non-negative number'}`) |
| 148 | tools/shardE2e.mjs | fail(`--durations 須為 JSON 物件(${err.message})`) | fail('invalid --durations: must be a JSON object') |
| 149 | tools/shardE2e.mjs | fail(`不明參數「${a}」`) | fail('invalid argument: must be one of the options in usage') |
| 150 | src/runShardedE2e.mjs(opt.debug 為 true 之警告列) | [shard] 選項非預期: ${key} 須為 …, 改用預設 ${def} | [shard] invalid opt.${key}: must be ${desc}, using default ${def}(適用 groupTimeoutMs、progressMs、treeSampleMs、portWaitMs、portStep、portTries、memPerInstanceGb、mochaArgs、exclude;2026-12-21 起加 availMemGb,預設值寫為 `os.freemem() in GB`) |
| 151 | src/planE2eShards.mjs(opt.together 之元素) | planE2eShards: together 之元素須為檔名陣列 / 含不存在之檔名(沿用 ${key} 之詞) | planE2eShards: invalid opt.together: must be an array of arrays of file names / …: must be an array of arrays of file names listed in opt.files |
| 152 | src/createCdnLocal.mjs(opt.sources 之項次) | opt.sources 第 ${i} 項(i 自 1 起) | opt.sources[${i}](i 自 0 起,與 opt.stubs[${i}] 同) |
| 153(2026-12-21 新增) | src/runShardedE2e.mjs(opt.workDir、opt.outDir 給了而無效) | (無;原靜默改用預設) | runShardedE2e: invalid opt.workDir: must be a non-empty string / …must be a non-blank string / …must not contain a NUL character(opt.outDir 同;固定詞彙取自 wsemi `chkPath`,不回顯輸入值) |
| 154(2026-12-21 新增) | tools/genCdnManifest.mjs(--concurrency) | invalid --concurrency: must be an integer from 1 to 16 | 同(訊息不變,拒收範圍擴大至十六進位等非十進位寫法) |
| 155(2026-12-21 新增) | src/createServiceManager.mjs(failureMode 'once' 其後之呼叫) | (無;原吞錯) | 服務 ${name} 先前之啟動已失敗, failureMode 為 'once' 不重試, 其後之呼叫亦拋錯(首次錯誤: ${首次訊息}) — 狀態訊息(中文,屬操作／狀態類,帳本 §2 保留),帶 `code:'E2E_START_FAILED'`、`service`、`cause` |
| 156(2026-12-28 新增) | src/assertTextSpec.mjs、src/pageHasText.mjs | (無;原照常比對) | assertTextSpec: invalid spec.value: must be a non-empty string / pageHasText: invalid text: must be a non-empty string |
| 157(2026-12-28 新增) | src/checkPortFree.mjs | (無;原照常綁定或輪詢) | checkPortFree: invalid port: must be an integer from 1 to 65535 / waitPortsFree: invalid ports: must be an array of integers from 1 to 65535 / waitPortsFree: invalid timeoutMs: must be a non-negative number |
| 158(2026-12-28 新增) | src/createTempSettings.mjs | (無;原照常寫入或拋原生錯誤) | createTempSettings: invalid opt.prefix: …(取自 wsemi `chkPath`) / genTempSettings: invalid overrides: must be a plain object / genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object |
| 159(2026-12-28 新增) | src/cropRegion.mjs | (原由 sharp 拋錯) | cropRegion: invalid rect: must overlap the image |
| 160(2026-12-28 新增) | src/runShardedE2e.mjs(opt.outDir) | (無;原照常建立) | runShardedE2e: invalid opt.outDir: must not contain a name that is reserved on Windows or ends with a dot or space(取自 wsemi `chkPath`) |
| 161(2027-01-01) | src/createTempSettings.mjs(基底設定檔讀不到、不是 JSON5) | (原生讀檔錯誤帶完整路徑;JSON5 之錯誤帶內容之字元) | genTempSettings: failed to read the file of opt.basePath(帶 `code`) / genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object(帶 `lineNumber`、`columnNumber`) |
| 162(2027-01-01) | src/createCdnLocal.mjs(opt.cacheDir;承 #35) | invalid opt.cacheDir: must be a non-empty string without NUL | 取自 wsemi `chkPath`:createCdnLocal: invalid opt.cacheDir: must be a non-empty string / …must be a non-blank string / …must not contain a NUL character |
| 163(2027-01-01) | src/reserveE2ePorts.mjs(opt.root;含 createE2ePortClaimer) | (原只拒非字串與空字串) | 另拒全為空白者與含 NUL 者:invalid opt.root: must be a non-blank string / …must not contain a NUL character(取自 wsemi `chkPath`) |

## 4. 順帶觀察(未處理,不屬本輪範圍)

- (已於 2026-12-21 處理)`tools/genCdnManifest.mjs` 之 `--concurrency` 原以 `Number()` 轉換(接受 `'0x10'`);現只收十進位正整數(`/^[0-9]+$/` 後 1 至 16),訊息不變,`[GC03]`、`[GC04]` 釘住.
- `createBaselineGate` 之 `--names` 以「只比對案例宣告之共用圖鍵」精確比對者優先於案例名:生產案例未宣告 `stages`、而只比對案例以該生產案例之名稱為共用圖鍵時,點名該名稱被拒(`must not select compare-only cases`),不選到生產案例(宣告 `stages` 者不受影響).既有行為(HEAD 即如此),mutcheck 指出無測試釘住後以 `[MF11]` 釘住現況;是否合宜待裁示(報告〈需你決定〉).
- (已於 2026-12-21 處理)`tools/shardE2e.mjs` 之 `--durations 5`(合法 JSON 而非物件)原通過 `JSON.parse`、到 `planE2eShards` 時靜默取 `{}`;現於命令列即拒絕(非物件、陣列、`null` 皆離開碼 2,訊息同 `must be a JSON object`),`[MF13b]` 釘住.程式呼叫 `planE2eShards({ durations })` 給了非物件仍取 `{}`(函式 API 之 K3 預設,未動).
- `createServiceManager` 之 url 埠訊息不再帶 `E2E_PORT_OFFSET` 之提示(改為 R-MSG-1 之種類描述 `url is a function or has the same port as the service port`;位移之作法仍見 README 之 `createServiceManager` 範例註解:url 給函數 `(port)=>網址`,給字串時其埠須等於基準埠).
