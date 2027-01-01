import fs from 'fs'
import path from 'path'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import normalizeShots from './normalizeShots.mjs'
import openCasePage from './openCasePage.mjs'
import { matchBaselineAt } from './assertBaselineMatch.mjs'
import createBaselineCollector, { activeBaselineCollector, insideEnabledCollect, runOutsideCollector, runTaggedCall } from './createBaselineCollector.mjs'
import writeBaselineIfChanged, { resolveKeepSame, writeBaselineFile } from './writeBaselineIfChanged.mjs'
import { hasMaxDiffPixels, readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'
import pathAtCall, { cwdAtCall } from './pathAtCall.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'


/**
 * 單一案例之標準圖管線：產製端(regen)與比對端(compare)呼叫同一函數，使兩端之瀏覽器取得、每案fresh、前置、執行、語意斷言與順序逐項對稱
 *
 * 順序：prepare(開瀏覽器前，例如資料庫重置) → launch → openPage → beforeRun → run → 正規化截圖 → semantic → verify →
 * 產製端：依gate逐張決定是否寫檔(全部斷言通過後才寫，任何斷言失敗則該案一張都不寫)；比對端：逐張assertBaselineMatch →
 * finally關閉瀏覽器(若run中換了瀏覽器，以ctx.browserRef.current為準)並呼叫afterCase。
 * 各掛鉤皆收到ctx物件{mode,lang,name,browser,browserRef,page,shots,result}，可依ctx.mode分流(例如只能在測試框架內執行之檢查)。
 *
 * 已知缺陷(createKnownDefect)分兩種：
 * 整案已知缺陷(錯誤不帶shots，由run或掛鉤拋出皆可)：產製端略過該案不寫圖並回傳status為'knownDefect'，比對端呼叫onKnownDefect(例如mocha之this.skip)，未給則原樣拋出；
 * 部分已知缺陷(錯誤帶shots，缺陷落在案例後段，僅能由run拋出)：缺陷之前已取得之截圖(err.shots，形狀同run之回傳，含{shots,page}換頁)照常走同一條管線——須與stages及defectStages併用，
 * 圖鍵須三向相符(多：shots有而stages沒有；重疊：shots含defectStages之鍵；少：stages有而shots與defectStages都沒有，任一成立即拋錯，一張都不寫)，
 * 之後仍先過semantic與verify(ctx.knownDefect為該錯誤、ctx.shots為前段截圖，既有掛鉤須能分流)，
 * 產製端依gate寫出前段(缺陷步之圖鍵不產，印[known-defect]與未產圖鍵，回傳status仍為'knownDefect'並帶defectStages)，
 * 比對端逐張比對前段，全部一致才呼叫onKnownDefect(任一張不符或缺檔即拋比對錯誤，不呼叫onKnownDefect，前段回歸不被pending掩蓋)。
 * 帶shots之已知缺陷僅能由run拋出，由run之前之階段或semantic/verify拋出者視同一般錯。
 * 缺陷修復後run不再拋缺陷而走完全部階段，即回到正常路徑(stages檢查仍為全部圖鍵)。
 * 有給gate時，缺陷分支自動呼叫gate.noteKnownDefect記下因缺陷未產之圖鍵，使finalize不把它們當成--names未命中
 *
 * 以下三項皆預設關閉，未設選項與環境變數時行為不變：
 * 收集模式(collect，預設依環境變數E2E_COLLECT==='1'；只用於比對端，與產製端互斥，產製端啟用即於開瀏覽器前拋錯)：整個案例(prepare至比對)包在
 * createBaselineCollector之範圍內，run內逐階段之assertBaselineMatch與案例末之逐張比對，不符皆記錄並續行(比對函數拋出之其他錯誤記為'error'並續比)，
 * 案例末(關瀏覽器與afterCase之後)有不符即拋一個固定格式之彙整錯誤(見createBaselineCollector)；語意斷言、不變式與其他錯誤照常立即拋出並以之為準
 * (已收集之不符另印[baseline-collect]一行、掛於該錯誤之baselineCollect)；已收集不符時不呼叫onKnownDefect，改於收尾之後拋彙整錯誤(不以pending掩蓋回歸；收尾另拋錯者以該錯誤為準)。
 * 外層已有收集範圍(巢狀呼叫)時：產製端拋錯(互斥)；未啟用收集之比對端遮蔽外層(本案例照常首張不符即拋)。
 * 有變更才改寫(keepSame，預設依環境變數E2E_BASELINE_KEEP_SAME==='1'；keepMaxDiff預設依E2E_BASELINE_KEEP_MAXDIFF，再預設為maxDiffPixels；只用於產製端)：
 * 寫檔經writeBaselineIfChanged，以compareBuf(比對端覆蓋)與maxDiffPixels/threshold(比對端容差)判定，相同者[keep]不改寫；transient所列之暫時狀態圖既有者不改寫；
 * 配自訂match時須明給maxDiffPixels或keepMaxDiff(套件看不到自訂match之容差；maxDiffPixels無效者視同未給)；gate之--write-mode changed之容差判定由此取代(未啟用時同步逐張寫出，時序同前版)。
 * 比對端覆蓋(compareBuf)：給定時比對端先以之處理當次截圖再交match(標準圖不存在時不呼叫)，有變更才改寫之判定亦用同一函數，使兩端覆蓋必然一致
 * 相對路徑(pendingDir、pathOf所回者)一律以呼叫當時之工作目錄解析，案例執行期間切換工作目錄不影響讀寫位置；writeFile收到者為絕對路徑(pathOf回絕對路徑者為原字串)，compareBuf與自訂match收到者為pathOf之原字串
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(未給或null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，一般之鍵視為未給而取預設，必給之鍵因此缺漏而拋錯)，只讀其自有屬性；pendingDir為證據寫入目標，給了而無效或opt非一般物件即拒絕(invalid opt.pendingDir／invalid opt: must be a readable object，先於prepare與開瀏覽器)，其餘選項給了而無效(型別不符、超出範圍)取預設、不拋錯
 * @param {String} opt.mode 輸入模式字串，'regen'或'compare'
 * @param {String} opt.lang 輸入語系字串
 * @param {String} opt.name 輸入案例鍵字串
 * @param {Function} opt.launch 輸入開瀏覽器函數，async()=>Browser
 * @param {Function} opt.run 輸入案例執行函數，async(page,lang,ctx)=>Buffer|{圖鍵:Buffer}|[{name,buf}]|{buf|shots,page}|null
 * @param {Function} opt.pathOf 輸入標準圖路徑函數，(lang,圖鍵)=>路徑字串
 * @param {Function} [opt.openPage] 輸入開頁函數，async(browser,ctx)=>Page，預設openCasePage(browser)
 * @param {Function} [opt.prepare] 輸入開瀏覽器前之前置函數，async(ctx)
 * @param {Function} [opt.beforeRun] 輸入開頁後、執行前之前置函數，async(ctx)
 * @param {Function} [opt.semantic] 輸入語意斷言函數，async(ctx)，寫檔或比對前必過；部分已知缺陷時亦執行，ctx.knownDefect為該錯誤
 * @param {Function} [opt.verify] 輸入資料庫或端到端不變式檢查函數，async(ctx)，寫檔或比對前必過；部分已知缺陷時亦執行，ctx.knownDefect為該錯誤
 * @param {Function} [opt.afterCase] 輸入收尾函數(finally，關瀏覽器之後)，async(ctx)
 * @param {Function} [opt.labelOf] 輸入比對失敗證據檔名標籤函數，(lang,圖鍵)=>字串，預設標準圖檔名
 * @param {Object} [opt.gate=null] 輸入createBaselineGate之篩選器，產製端用；null代表全寫至pathOf
 * @param {Array} [opt.stages=null] 輸入宣告之圖鍵陣列，給定時產出之圖鍵集合須與之相同(防宣告、產製、比對三處命名不同步)，預設null不檢查
 * @param {Array} [opt.defectStages=null] 輸入缺陷步之圖鍵字串陣列(須為stages之子集且須與stages併用，空陣列等同未給)，預設null；run拋帶shots之已知缺陷時，這些圖鍵不產不比，其餘stages須由shots補齊
 * @param {Boolean} [opt.compareOnly=false] 輸入是否為只比對之案例(共用他案標準圖)布林值；產製端照常執行並驗語意斷言但一張都不寫(避免共用圖被兩案重寫)，回傳status為'compareOnly'，預設false
 * @param {Boolean} [opt.allowEmpty=false] 輸入是否允許案例不產生任何截圖布林值，預設false(無截圖即拋錯，防比對端空轉假綠)
 * @param {Boolean} [opt.compareAll=false] 輸入比對端是否比完全部階段再彙總拋錯布林值，預設false(首張不符即拋)
 * @param {Function} [opt.onKnownDefect=null] 輸入比對端遇已知缺陷之處理函數，async(err)，預設null代表原樣拋出；部分已知缺陷時於前段全部比對通過後才呼叫
 * @param {Function} [opt.match=assertBaselineMatch] 輸入比對函數(buf,baselinePath,label)，預設assertBaselineMatch(有給maxDiffPixels或threshold時以之為容差)
 * @param {Function} [opt.writeFile] 輸入寫檔函數(path,buf)，path為解析後之絕對路徑，預設writeBaselineFile(以原子寫入，先寫同資料夾暫存檔再改名，上層資料夾不存在時建立，失敗以固定訊息拋錯)
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log
 * @param {Boolean} [opt.collect] 輸入比對端是否用收集模式布林值，恰為布林才採用(非布林如字串'false'視為未給)，預設依環境變數E2E_COLLECT==='1'
 * @param {String} [opt.pendingDir='./testPending'] 輸入證據目錄字串(未自訂match時傳給預設比對；收集模式之案例清單與證據同處，皆無證據時落此)；於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)，預設'./testPending'
 * @param {Boolean} [opt.keepSame] 輸入產製端是否有變更才改寫布林值，恰為布林才採用(非布林如字串'false'視為未給)，預設依環境變數E2E_BASELINE_KEEP_SAME==='1'
 * @param {Number} [opt.keepMaxDiff] 輸入有變更才改寫之保留差異上限，預設依環境變數E2E_BASELINE_KEEP_MAXDIFF，再預設為maxDiffPixels；0代表只保留RGBA完全相同者
 * @param {Array|Function} [opt.transient=null] 輸入暫時狀態圖之圖鍵陣列或判斷函數(lang,圖鍵)=>Boolean，有變更才改寫時既有者不改寫，預設null
 * @param {Function} [opt.compareBuf=null] 輸入比對端覆蓋函數async(buf,baselinePath,ctx)=>Buffer，預設null代表不覆蓋
 * @param {Number} [opt.maxDiffPixels=100] 輸入比對端容差(有變更才改寫判定用；未自訂match時亦為比對容差；不小於0之有限數字或其十進位數字字串，兩端同一讀法)，無效取預設，預設100
 * @param {Number} [opt.threshold=0.1] 輸入比對端pixelmatch色差門檻(同上)，預設0.1
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，預設process.env
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.openPage、opt.prepare、opt.beforeRun、opt.semantic、opt.verify、opt.afterCase、opt.labelOf、opt.gate、opt.allowEmpty、opt.compareAll、opt.onKnownDefect、opt.writeFile、opt.log、opt.env無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳物件{status,shots,written,kept,skipped}，status為'regen'、'compare'、'compareOnly'或'knownDefect'；部分已知缺陷時另帶defectStages(缺陷步圖鍵陣列)，shots為前段圖鍵
 * @example
 *
 * import runBaselineCase from 'w-package-tools-e2e/src/runBaselineCase.mjs'
 *
 * //比對端(mocha)
 * it(name, async function() {
 *     await runBaselineCase({ mode: 'compare', lang, name, launch: launchBrowser, run: fn, semantic, pathOf, onKnownDefect: () => this.skip() })
 * })
 * //產製端(直跑 --baseline)
 * await runBaselineCase({ mode: 'regen', lang, name, launch: launchBrowser, run: fn, semantic, pathOf, gate })
 *
 * //部分已知缺陷: 第4步走到缺陷, 前3步之標準圖照常產製與比對
 * let stages = ['E2E-018-1-a', 'E2E-018-2-b', 'E2E-018-3-c', 'E2E-018-4-d']
 * let run = async (page, lang) => {
 *     let shots = {}
 *     shots['E2E-018-1-a'] = await captureStep1(page)
 *     shots['E2E-018-2-b'] = await captureStep2(page)
 *     shots['E2E-018-3-c'] = await captureStep3(page)
 *     if (await hasDefectSymptom(page)) {
 *         throw createKnownDefect('第4步全不選後出現空白表格', { ref: 'spec/流程_xxx.md 已知落差 2026-10-20', shots })
 *     }
 *     shots['E2E-018-4-d'] = await captureStep4(page)
 *     return shots
 * }
 * await runBaselineCase({ mode: 'regen', lang, name, launch: launchBrowser, run, pathOf, gate, stages, defectStages: ['E2E-018-4-d'] })
 *
 */
function runBaselineCase(opt = {}) {
    //組態錯誤同前版以 rejected Promise 交回(不同步拋出); 預設路徑直接回傳案例本體之 Promise(不多包一層, 完成時序同 1.0.10)
    try {
        return runCase(opt)
    }
    catch (err) {
        return Promise.reject(err)
    }
}


//案例本體之組態檢查(同步)與執行
function runCase(opt) {
    let rd = getOptReader('w-package-tools-e2e runBaselineCase', opt)
    //pendingDir 為證據之寫入目標(K3 之例外): 給了而無效(非字串、空字串、含 NUL 等)或 opt 非一般物件(V4)即拒絕(先於 prepare、開瀏覽器與任何寫入)
    let pendingDir = null
    try {
        pendingDir = rd.strictPath('pendingDir', './testPending', { winName: true })
    }
    catch (err) {
        throw new Error(`runBaselineCase: ${err.message}`)
    }
    //證據目錄與 pathOf 所回之相對路徑, 一律以呼叫當時之工作目錄解析: 比對與寫檔晚於案例之執行, 其間切換工作目錄不影響讀寫位置
    //  交給 writeFile 者為絕對路徑; 交給 compareBuf 與自訂 match 者仍為 pathOf 之原字串(紀錄之 baselinePath 供 acceptPendingShots 以 root 解析)
    let cwd0 = cwdAtCall()
    let at = (p) => pathAtCall(p, cwd0)
    let mode = rd.read('mode')
    let lang = rd.read('lang')
    let name = rd.read('name')
    let launch = rd.read('launch')
    let run = rd.read('run')
    let pathOf = rd.read('pathOf')
    let openPage = rd('openPage', (browser) => openCasePage(browser), isfun, 'a function', 'openCasePage(browser)')
    let prepare = rd('prepare', null, isfun, 'a function', 'null')
    let beforeRun = rd('beforeRun', null, isfun, 'a function', 'null')
    let semantic = rd('semantic', null, isfun, 'a function', 'null')
    let verify = rd('verify', null, isfun, 'a function', 'null')
    let afterCase = rd('afterCase', null, isfun, 'a function', 'null')
    let labelOf = rd('labelOf', (lg, key) => path.basename(pathOf(lg, key), '.png'), isfun, 'a function', 'the base name of the baseline path')
    let gate = rd('gate', null, (v) => v !== null && typeof v === 'object' && !Array.isArray(v), 'an object', 'null')
    let stages = rd.read('stages') ?? null
    let defectStages = rd.read('defectStages') ?? null
    //compareOnly: 保留真值語意(truthy 即一張都不寫, 未知值不得轉成會寫檔之 false)
    let compareOnly = !!rd.read('compareOnly')
    let allowEmpty = rd('allowEmpty', false, isbol, 'a boolean', 'false')
    let compareAll = rd('compareAll', false, isbol, 'a boolean', 'false')
    let onKnownDefect = rd('onKnownDefect', null, isfun, 'a function', 'null')
    let writeFile = rd('writeFile', writeBaselineFile, isfun, 'a function', 'writeBaselineFile')
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let transient = rd.read('transient') ?? null
    let compareBuf = rd.read('compareBuf') ?? null
    let maxDiffPixels = readMaxDiffPixels(rd)
    let threshold = readThreshold(rd)
    let env = rd('env', process.env, (v) => v !== null && typeof v === 'object', 'an object', 'process.env')
    //未自訂 match 而給了容差或 pendingDir 者, 預設比對以之(與有變更才改寫之判定、收集模式之案例清單一致)
    let matchOpt = {}
    for (let k of ['maxDiffPixels', 'threshold', 'pendingDir']) {
        let v = rd.read(k)
        if (v !== undefined) {
            matchOpt[k] = v
        }
    }
    let match = rd.read('match') || ((b, p, l) => matchBaselineAt(cwd0, b, p, l, matchOpt))
    if (mode !== 'regen' && mode !== 'compare') {
        throw new Error('runBaselineCase: invalid opt.mode: must be one of regen, compare')
    }
    if (!lang || !name || !isfun(launch) || !isfun(run) || !isfun(pathOf)) {
        throw new Error('runBaselineCase: invalid opt: must be an object with non-empty lang and name, and functions launch, run and pathOf')
    }
    //收集模式(比對端)與有變更才改寫(產製端)之組態檢查(開瀏覽器前)
    //collect: 恰為布林才採用; 未給(undefined、null)或非布林(字串 'false'、數字 0 與 1 等)視為未給而依環境變數(K3; 不以 !! 轉型, 否則字串 'false' 為真而啟用收集模式)
    let collectRaw = rd.read('collect')
    let collect = typeof collectRaw === 'boolean' ? collectRaw : env.E2E_COLLECT === '1'
    let outer = activeBaselineCollector()
    if (mode === 'regen' && (collect || insideEnabledCollect())) {
        throw new Error('runBaselineCase: 收集模式(E2E_COLLECT=1、collect 或外層之收集範圍)只用於比對端，與產製模式(--baseline／E2E_REGEN)互斥')
    }
    let keepMaxDiffRaw = rd.read('keepMaxDiff')
    let keep = mode === 'regen' ? resolveKeepSame({ keepSame: rd.read('keepSame'), keepMaxDiff: keepMaxDiffRaw, maxDiffPixels, env }) : { keepSame: false, keepMaxDiff: null }
    //自訂 match 之容差與覆蓋套件看不到: 啟用有變更才改寫時須明給保留上限(maxDiffPixels 或 keepMaxDiff／E2E_BASELINE_KEEP_MAXDIFF; null 與空字串同未給, 與 resolveKeepSame 一致;
    //  maxDiffPixels 給了而無效者其容差為預設 100, 亦同未給), 免保留後比對仍失敗
    let given = (v) => v !== undefined && v !== null && String(v).trim() !== ''
    if (keep.keepSame && rd.read('match') && !hasMaxDiffPixels(rd) && !given(keepMaxDiffRaw) && !given(env.E2E_BASELINE_KEEP_MAXDIFF)) {
        throw new Error('runBaselineCase: invalid opt.keepMaxDiff: must be given as the tolerance of the custom opt.match (or give opt.maxDiffPixels or E2E_BASELINE_KEEP_MAXDIFF)')
    }
    if (transient !== null && !Array.isArray(transient) && !isfun(transient)) {
        throw new Error('runBaselineCase: invalid opt.transient: must be an array of image keys or a function')
    }
    if (compareBuf !== null && !isfun(compareBuf)) {
        throw new Error('runBaselineCase: invalid opt.compareBuf: must be a function')
    }
    let isTransient = (key) => (Array.isArray(transient) ? transient.includes(key) : (isfun(transient) ? !!transient(lang, key) : false))
    let col = collect ? createBaselineCollector({ caseKey: `${lang}-${name}`, enabled: true, pendingDir, log }) : null
    //defectStages 組態檢查(開瀏覽器前; 組態錯誤不應被當成案例失敗); 空陣列等同未給(無缺陷步可豁免, 不強制併用 stages)
    if (Array.isArray(defectStages) && defectStages.length === 0) {
        defectStages = null
    }
    if (defectStages !== null) {
        if (!Array.isArray(defectStages) || defectStages.some((k) => typeof k !== 'string' || k === '')) {
            throw new Error('runBaselineCase: invalid opt.defectStages: must be an array of non-empty strings')
        }
        if (!Array.isArray(stages)) {
            throw new Error('runBaselineCase: invalid opt.defectStages: must be used together with opt.stages')
        }
        let bad = defectStages.filter((k) => !stages.includes(k))
        if (bad.length > 0) {
            throw new Error('runBaselineCase: invalid opt.defectStages: must be an array of keys listed in opt.stages')
        }
    }
    //告知篩選器標準圖路徑函數, 供其 finalize() 做孤兒檢查(篩選器建立時已給 pathOf 者不覆寫)
    if (gate && isfun(gate.usePathOf)) {
        gate.usePathOf(pathOf)
    }
    let gateNotes = gate && isfun(gate.noteKnownDefect)

    let ctx = { mode, lang, name, browser: null, browserRef: { current: null }, page: null, shots: [], result: undefined }
    let out = { status: mode, shots: [], written: [], kept: [], skipped: [] }

    //產製端逐張寫檔(正常路徑與部分已知缺陷路徑共用同一份, 避免兩份碼分歧)
    //有變更才改寫未啟用時同步逐張寫出(回傳 undefined, 時序同 1.0.10); 啟用時經 writeBaselineIfChanged 判定(回傳 Promise)
    //啟用時 --write-mode changed 之容差判定由有變更才改寫取代(同一覆蓋、KEEP_MAXDIFF; 免 gate 之 100px 先行保留而使 KEEP_MAXDIFF=0 失效)
    let writeShots = (shots) => {
        let finish = (s, reason, r) => {
            if (!r.written) {
                out.kept.push(s.key)
                log(`  [keep] ${lang}-${s.key} (${r.reason})`)
                return
            }
            out.written.push(s.key)
            //寫出者亦印出(含 decideWrite 與有變更才改寫之原因, 如 diff=661px), 與 [keep] 對稱; 否則只能以檔案時間回推哪些圖被重產
            let why = [reason, r.reason].filter(Boolean).join('; ')
            log(`  [write] ${lang}-${s.key}${why ? ` (${why})` : ''}`)
        }
        let i = 0
        let step = () => {
            for (; i < shots.length; i++) {
                let s = shots[i]
                if (gate && !gate.shouldWrite(lang, name, s.key)) {
                    out.skipped.push(s.key)
                    log(`  [skip] ${lang}-${s.key}`)
                    continue
                }
                let base = pathOf(lang, s.key)
                let reason = ''
                if (gate) {
                    gate.noteProduced(lang, name, s.key)
                    if (keep.keepSame && gate.writeMode === 'changed') {
                        reason = 'changed→keepSame'
                    }
                    else {
                        let d = gate.decideWrite(s.buf, at(base))
                        if (!d.write) {
                            out.kept.push(s.key)
                            log(`  [keep] ${lang}-${s.key} (${d.reason})`)
                            continue
                        }
                        reason = d.reason
                    }
                }
                let target = at(gate ? gate.outPath(base) : base)
                if (!keep.keepSame) {
                    writeFile(target, s.buf)
                    finish(s, reason, { written: true, reason: '' })
                    continue
                }
                //保留上限已於開案時定案(keep): 由 maxDiffPixels 交下(可為小數, keepMaxDiff 只收整數), env 給空物件使其不再依環境變數改變
                let pm = writeBaselineIfChanged(s.buf, at(base), {
                    outPath: target,
                    keepSame: true,
                    env: {},
                    transient: isTransient(s.key),
                    toCompare: compareBuf ? (b) => compareBuf(b, base, ctx) : null,
                    maxDiffPixels: keep.keepMaxDiff,
                    threshold,
                    writeFile,
                })
                return pm.then((r) => {
                    finish(s, reason, r)
                    i++
                    return step()
                })
            }
        }
        return step()
    }

    //比對端逐張比對(正常路徑與部分已知缺陷路徑共用同一份)
    //收集模式下: 比對函數(含 pathOf／labelOf／compareBuf)拋出之錯誤記為 'error' 並續比(標籤取不到時以 <lang>-<圖鍵>);
    //自訂 match 正常回傳而未經 assertBaselineMatch 記錄者補記 'pass', 使彙整之分母為實際比對張數
    let compareShots = async (shots) => {
        let errs = []
        for (let s of shots) {
            let label = null
            try {
                let p = pathOf(lang, s.key)
                let b = compareBuf && fs.existsSync(at(p)) ? await compareBuf(s.buf, p, ctx) : s.buf
                label = labelOf(lang, s.key)
                if (col) {
                    //以單張標記判定此張是否已自行記錄(等待期間他處之紀錄不混淆)
                    let tag = {}
                    await runTaggedCall(tag, () => match(b, p, label))
                    if (!col.records.some((r) => r.callTag === tag)) {
                        col.add({ label, status: 'pass', numDiff: null, stem: null })
                    }
                }
                else {
                    await match(b, p, label)
                }
            }
            catch (err) {
                if (col) {
                    col.add({ label: label || `${lang}-${s.key}`, status: 'error', numDiff: null, message: getErrorMessage(err), stem: null })
                    continue
                }
                if (!compareAll) {
                    throw err
                }
                errs.push(err)
            }
        }
        if (errs.length > 0) {
            throw new Error(`${lang}-${name} 共 ${errs.length}/${shots.length} 張與標準圖不一致:\n${errs.map((e) => e.message).join('\n')}`)
        }
    }

    //run 回傳 {buf|shots,page}(執行中換頁)時, 其後之掛鉤與收尾改用新 page; 帶 shots 之已知缺陷其 err.shots 為同一形狀, 亦同
    let adoptPage = (result) => {
        if (result && typeof result === 'object' && !Buffer.isBuffer(result) && result.page && ('buf' in result || 'shots' in result)) {
            ctx.page = result.page
        }
    }

    //整案已知缺陷: 產製端不寫圖並記入gate, 比對端交 onKnownDefect(未給則原樣拋出)
    let settleWholeDefect = async (err) => {
        if (mode === 'regen') {
            log(`  [known-defect] ${lang}-${name}: ${err.message} — 不寫圖`)
            if (gateNotes) {
                gate.noteKnownDefect(lang, name, { message: err.message, ref: err.ref })
            }
            out.status = 'knownDefect'
            return out
        }
        //收集模式: run 內已收集不符即不呼叫 onKnownDefect(未收集時那一張早已拋錯而非 pending); 彙整延到收尾之後, 收尾另拋錯者以該錯誤為準
        if (col) {
            col.deferIfMismatch()
        }
        if (isfun(onKnownDefect)) {
            await onKnownDefect(err)
        }
        throw err
    }

    //帶 shots 之已知缺陷僅能由 run 拋出: 其他階段拋出者視同一般錯(不被誤當部分缺陷)
    let misplacedShots = (err, where) => new Error(`runBaselineCase: ${lang}-${name} 帶 shots 之已知缺陷僅能由 run 拋出(實於 ${where} 拋出): ${err.message}`, { cause: err })

    //部分已知缺陷: 前段照常經 semantic / verify, 之後 regen 依 gate 寫出、compare 逐張比對, 全部通過才交 onKnownDefect
    let settlePartialDefect = async (err) => {
        let front = normalizeShots(err.shots, name)
        let defects = defectStages || []
        if (Array.isArray(stages)) {
            let got = new Set(front.map((s) => s.key))
            let want = new Set(stages)
            let dset = new Set(defects)
            let extra = [...got].filter((k) => !want.has(k))
            let overlap = [...got].filter((k) => dset.has(k))
            let lack = stages.filter((k) => !got.has(k) && !dset.has(k))
            if (extra.length > 0 || overlap.length > 0 || lack.length > 0) {
                throw new Error(`runBaselineCase: ${lang}-${name} 已知缺陷時產出之圖鍵與宣告不符: 多 [${extra.join(', ')}] 與 defectStages 重疊 [${overlap.join(', ')}] 少 [${lack.join(', ')}]`)
            }
        }
        //前段為空: 已宣告 stages 者由上列三向核對把關(須 defectStages 涵蓋全部 stages 才合法); 未宣告者與正常路徑一致, 須 allowEmpty
        if (front.length === 0 && !allowEmpty && !Array.isArray(stages)) {
            throw new Error(`runBaselineCase: ${lang}-${name} 未產生任何截圖 (若屬設計如此請設 allowEmpty)`)
        }
        adoptPage(err.shots)
        ctx.shots = front
        ctx.knownDefect = err
        out.shots = front.map((s) => s.key)
        out.defectStages = defects.slice()
        try {
            if (semantic) {
                await semantic(ctx)
            }
            if (verify) {
                await verify(ctx)
            }
        }
        catch (e2) {
            if (e2 && e2.knownDefect) {
                if (e2.shots !== undefined && e2.shots !== null) {
                    throw misplacedShots(e2, 'semantic/verify(缺陷路徑)')
                }
                //掛鉤另拋不帶 shots 之已知缺陷: 降級為整案已知缺陷, 與正常路徑之掛鉤拋整案缺陷一致(ctx.shots 與 out.shots 仍為 run 已取得者、不寫; ctx.knownDefect 與 out.defectStages 屬部分缺陷, 移除)
                delete ctx.knownDefect
                delete out.defectStages
                return await settleWholeDefect(e2)
            }
            throw e2
        }
        if (mode === 'regen') {
            if (compareOnly) {
                out.skipped = out.shots.slice()
            }
            else {
                let w = writeShots(ctx.shots)
                if (w) {
                    await w
                }
            }
            log(`  [known-defect] ${lang}-${name}: ${err.message} — 前段 ${ctx.shots.length} 張照常處理, 未產 [${defects.join(', ')}]`)
            if (gateNotes) {
                gate.noteKnownDefect(lang, name, { keys: defects, message: err.message, ref: err.ref })
            }
            out.status = 'knownDefect'
            return out
        }
        await compareShots(ctx.shots)
        if (col) {
            col.deferIfMismatch()
        }
        if (isfun(onKnownDefect)) {
            await onKnownDefect(err)
        }
        throw err
    }

    //階段: setup(run之前) → run → after(run之後: stages檢查、掛鉤)
    let phase = 'setup'
    let exec = async () => {
        try {
            if (prepare) {
                await prepare(ctx)
            }
            ctx.browser = await launch()
            ctx.browserRef.current = ctx.browser
            ctx.page = await openPage(ctx.browser, ctx)
            if (beforeRun) {
                await beforeRun(ctx)
            }
            phase = 'run'
            let result = await run(ctx.page, lang, ctx)
            phase = 'after'
            ctx.result = result
            adoptPage(result)
            ctx.shots = normalizeShots(result, name)
            out.shots = ctx.shots.map((s) => s.key)
            if (ctx.shots.length === 0 && !allowEmpty) {
                throw new Error(`runBaselineCase: ${lang}-${name} 未產生任何截圖 (若屬設計如此請設 allowEmpty)`)
            }
            if (Array.isArray(stages)) {
                let got = new Set(out.shots)
                let want = new Set(stages)
                let extra = out.shots.filter((k) => !want.has(k))
                let lack = stages.filter((k) => !got.has(k))
                if (extra.length > 0 || lack.length > 0) {
                    throw new Error(`runBaselineCase: ${lang}-${name} 產出之圖鍵與宣告不符: 多 [${extra.join(', ')}] 少 [${lack.join(', ')}]`)
                }
            }
            //語意斷言與不變式: 全部通過才寫檔 / 比對 (C13: 寫檔前語意斷言先過)
            if (semantic) {
                await semantic(ctx)
            }
            if (verify) {
                await verify(ctx)
            }

            if (mode === 'regen' && compareOnly) {
                out.status = 'compareOnly'
                out.skipped = out.shots.slice()
                log(`  [compare-only] ${lang}-${name}: 共用他案標準圖, 不寫檔`)
                return out
            }
            if (mode === 'regen') {
                let w = writeShots(ctx.shots)
                if (w) {
                    await w
                }
                return out
            }

            //compare
            await compareShots(ctx.shots)
            return out
        }
        catch (err) {
            if (err && err.knownDefect) {
                if (err.shots !== undefined && err.shots !== null) {
                    if (phase !== 'run') {
                        throw misplacedShots(err, phase === 'setup' ? 'run 之前' : 'run 之後(semantic/verify)')
                    }
                    return await settlePartialDefect(err)
                }
                return await settleWholeDefect(err)
            }
            throw err
        }
        finally {
            let b = ctx.browserRef.current || ctx.browser
            if (b) {
                await b.close().catch(() => {})
            }
            if (ctx.browser && ctx.browser !== b) {
                await ctx.browser.close().catch(() => {})
            }
            if (afterCase) {
                await afterCase(ctx)
            }
        }
    }

    //收集模式: 整個案例在收集器範圍內執行, 正常結束後彙整(有不符即拋), 其他錯誤原樣拋出並附已收集者
    if (col) {
        return col.run(exec)
    }
    //未啟用收集而外層有收集範圍(巢狀呼叫): 遮蔽外層, 本案例照常首張不符即拋
    if (outer) {
        return runOutsideCollector(exec)
    }
    return exec()
}


export default runBaselineCase
