import fs from 'fs'
import path from 'path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import sep from 'wsemi/src/sep.mjs'
import findOrphanBaselines from './findOrphanBaselines.mjs'
import pathAtCall from './pathAtCall.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'
import { readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
let isreg = (v) => Object.prototype.toString.call(v) === '[object RegExp]'


//讀取命令列旗標之值: 旗標存在時須有值且值不得為另一個旗標(防 `--names --langs cht` 把 --langs 吃成名單)
function readFlag(argv, flag) {
    let i = argv.indexOf(flag)
    if (i < 0) {
        return null
    }
    let v = argv[i + 1]
    if (v === undefined || String(v).startsWith('--')) {
        throw new Error(`invalid ${flag}: must be followed by a comma-separated list`)
    }
    let items = sep(String(v), ',')
    if (items.length === 0) {
        throw new Error(`invalid ${flag}: must be a non-empty comma-separated list`)
    }
    return items
}


/**
 * 建立標準圖產製之篩選器：解析--names、--langs、--write-mode與E2E_BASELINE_OUT_DIR，於「截圖之前」決定要跑哪些案例、寫哪些階段圖
 *
 * 案例宣告：cases為[{name,stages,compareOnly,langs}]，name為案例鍵；stages為該案產出之階段圖鍵陣列(可省略，省略時單張案例之圖鍵即name，
 * 多階段案例則於執行後以編號前綴比對)；compareOnly為true代表只比對不產圖(共用他案標準圖)；langs限定語系(預設全部)。
 *
 * --names 每項之解析順序(每項可帶`<語系>-`前綴限定語系，不帶則套用全部已選語系)：
 * ①完全等於某案例宣告之階段圖鍵 → 只寫該張(案例鍵與首張階段圖鍵同名時亦只寫該張)；
 * ②完全等於案例鍵，或為案例鍵之邊界前綴(`E2E-005`命中`E2E-005-xxx`，不命中`E2E-0051-xxx`) → 寫該案全部階段；
 * ③為已宣告階段圖鍵之邊界前綴 → 寫命中之各張；
 * ④案例未宣告stages而編號相符 → 執行該案，只寫圖鍵等於該項或以「該項-」開頭者，執行後未產出即拋錯(不靜默略過)；
 * 命中compareOnly案例、或不符任何案例與圖鍵者一律拋錯並列出可用鍵。--langs須完全等於已宣告語系。
 * 未篩選(全部案例)時casesFor含只比對案例：產製端照跑其流程與語意斷言、不寫圖(runBaselineCase於regen遇compareOnly即不寫)，
 * 與mocha REGEN型專案一致(2026-09-28前直跑型專案之產製端從不執行只比對案例)。
 * 孤兒檢查：給pathOf(或由runBaselineCase經usePathOf告知)時，finalize()以findOrphanBaselines靜態比對宣告圖鍵與標準圖目錄，有孤兒即拋錯並列出。
 * --write-mode：all(預設，全寫)、missing(只寫標準圖不存在者，追加案例用)、changed(只寫與現行標準圖差異超過容差或尺寸不同者，避免重寫已審過之圖)。
 * E2E_BASELINE_OUT_DIR：有值時寫檔改導至該目錄(等價驗證用)，比對端讀取之標準圖路徑不受影響；相對路徑以建立當時之工作目錄解析，outPath()據以回傳絕對路徑(outDir仍為原字串)；於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)。
 * 已知缺陷：runBaselineCase於已知缺陷分支自動呼叫noteKnownDefect(lang,caseName,{keys,message,ref})，記下因缺陷未產之圖鍵(keys省略或null代表整案未產)；
 * finalize()不再把這類--names項目當成未命中(整案缺陷：該案被選中之全部項目；部分缺陷：命中keys所列缺陷步圖鍵之項目)，改於有紀錄時先以log印出「已知缺陷未產」摘要並回傳{knownDefects}；
 * 前段圖鍵由noteProduced判已產，不因缺陷步而放過；案例根本未執行(沒有紀錄)者仍視為未命中。自寫包裝若不經runBaselineCase須自行呼叫noteKnownDefect
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(非一般物件如陣列、函數、類別實例視為各鍵未給，故必給之langs、cases缺而拋錯)，只讀其自有屬性
 * @param {Array} opt.langs 輸入已宣告之語系陣列，必給，非非空陣列即拋錯
 * @param {Array} opt.cases 輸入案例宣告陣列(元素為物件或案例鍵字串)，必給，非非空陣列即拋錯
 * @param {Array} [opt.argv=process.argv] 輸入命令列參數陣列，非陣列視為未給，預設process.argv
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，非物件或為陣列視為未給，預設process.env
 * @param {RegExp} [opt.idPattern=/^(E2E-\d+)(?=-|$)/] 輸入自鍵取出案例編號之樣式，非RegExp視為未給，預設/^(E2E-\d+)(?=-|$)/；帶g或y旗標者以去除該兩旗標之複本比對，不改動傳入之物件(含lastIndex)
 * @param {String} [opt.outDirEnv='E2E_BASELINE_OUT_DIR'] 輸入輸出目錄之環境變數名稱字串，非非空字串視為未給，預設'E2E_BASELINE_OUT_DIR'
 * @param {Number} [opt.threshold=0.1] 輸入write-mode為changed時pixelmatch之色差門檻(0至1)，非預期視為未給，預設0.1
 * @param {Number} [opt.maxDiffPixels=100] 輸入write-mode為changed時容許之真不同像素數(不小於0之有限數字)，非預期(含Infinity)視為未給，預設100
 * @param {Function} [opt.pathOf] 輸入標準圖路徑函數(lang,key)=>路徑字串，供孤兒檢查；非函數視為未給；省略時由runBaselineCase首次產製時經usePathOf告知，皆無則不檢查孤兒
 * @param {Function} [opt.log=console.log] 輸入輸出函數，finalize()有已知缺陷紀錄時用以印摘要，未給取console.log，給null(或非函數)代表不印
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.argv、opt.env、opt.idPattern、opt.outDirEnv、opt.pathOf無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳篩選器物件{filtered,langs,writeMode,outDir,casesFor(lang),shouldWrite(lang,caseName,stageKey),noteProduced(lang,caseName,stageKey),noteKnownDefect(lang,caseName,opt),decideWrite(buf,baselinePath),outPath(baselinePath),usePathOf(fn),orphans(),finalize(),describe()}；finalize()通過時回傳{knownDefects:[{lang,name,keys,message,ref}]}
 * @example
 *
 * import createBaselineGate from 'w-package-tools-e2e/src/createBaselineGate.mjs'
 *
 * let gate = createBaselineGate({
 *     langs: ['eng', 'cht'],
 *     cases: [
 *         { name: 'E2E-001-list-loaded' },
 *         { name: 'E2E-005-grant-perms-save-success', stages: ['E2E-005-1-click-perms', 'E2E-005-2-perms-list'] },
 *     ],
 * })
 * console.log(gate.describe())
 * for (let lang of gate.langs) {
 *     for (let c of gate.casesFor(lang)) {
 *         //...執行案例, 每張圖以 gate.shouldWrite(lang, c.name, key) 決定是否寫檔...
 *     }
 * }
 * let { knownDefects } = gate.finalize() //有已知缺陷紀錄時, 同時以 log 印出「已知缺陷未產」摘要
 *
 */
function createBaselineGate(opt = {}) {
    let rd = getOptReader('w-package-tools-e2e createBaselineGate', opt)
    let langs = rd.read('langs')
    let cases = rd.read('cases')
    let argv = rd('argv', process.argv, Array.isArray, 'an array', 'process.argv')
    let env = rd('env', process.env, isObj, 'an object', 'process.env')
    let idPatternOpt = rd('idPattern', /^(E2E-\d+)(?=-|$)/, isreg, 'a RegExp', '/^(E2E-\\d+)(?=-|$)/')
    let idPattern = new RegExp(idPatternOpt.source, idPatternOpt.flags.replace(/[gy]/g, '')) //去除 g、y 旗標之複本(g 使 match 不回傳群組, y 自 lastIndex 起比對), 不改動使用端之正則
    let outDirEnv = rd('outDirEnv', 'E2E_BASELINE_OUT_DIR', isestr, 'a non-empty string', '\'E2E_BASELINE_OUT_DIR\'')
    let threshold = readThreshold(rd)
    let maxDiffPixels = readMaxDiffPixels(rd)
    let logRaw = rd.read('log')
    let log = logRaw === undefined ? console.log : logRaw //未給取console.log; 給null(或非函數)為不印(isfun判定)
    let pathOf = rd('pathOf', null, isfun, 'a function', 'null')
    if (!Array.isArray(langs) || langs.length === 0) {
        throw new Error('createBaselineGate: invalid opt.langs: must be a non-empty array')
    }
    if (!Array.isArray(cases) || cases.length === 0) {
        throw new Error('createBaselineGate: invalid opt.cases: must be a non-empty array')
    }
    let decls = cases.map((c) => (typeof c === 'string' ? { name: c } : { ...c }))
    let seen = new Set()
    for (let c of decls) {
        if (!c.name) {
            throw new Error('createBaselineGate: invalid opt.cases: must be an array of case names or objects with a non-empty name')
        }
        if (seen.has(c.name)) {
            throw new Error('createBaselineGate: invalid opt.cases: must be an array of unique case names')
        }
        seen.add(c.name)
    }
    let idOf = (key) => {
        let m = String(key).match(idPattern)
        return m ? m[1] : null
    }
    let caseLangs = (c) => (Array.isArray(c.langs) ? c.langs : langs)
    let boundary = (key, t) => key === t || key.startsWith(`${t}-`)

    //--langs
    let langItems = readFlag(argv, '--langs')
    if (langItems) {
        for (let l of langItems) {
            if (!langs.includes(l)) {
                throw new Error(`invalid --langs: must be a comma-separated list of ${langs.join(', ')}`)
            }
        }
    }
    let selLangs = langs.filter((l) => !langItems || langItems.includes(l))

    //--write-mode
    let wm = readFlag(argv, '--write-mode')
    let writeMode = wm ? wm[0] : 'all'
    if (!['all', 'missing', 'changed'].includes(writeMode)) {
        throw new Error('invalid --write-mode: must be one of all, missing, changed')
    }

    let outDir = env[outDirEnv] ? String(env[outDirEnv]) : null
    if (outDir !== null) {
        //輸出留給使用者自行清理: 於 Windows 另拒收其他程式無法開啟或刪除之名稱(同 runShardedE2e 之 outDir); 於建立時即拒, 不待整案跑完才於寫檔時失敗
        //  環境變數名稱只在其為一般識別字時寫入訊息
        let msg = chkPath(outDir, /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(outDirEnv) ? outDirEnv : 'opt.outDirEnv', { winName: true })
        if (msg !== '') {
            throw new Error(msg)
        }
    }
    let outDirAbs = pathAtCall(outDir) //輸出目錄於建立當時定案: 寫檔晚於案例之執行, 其間切換工作目錄不影響落點; 對外之 outDir 仍為原字串

    //--names
    let tokens = readFlag(argv, '--names')
    let filtered = !!tokens
    //sel[lang][caseName] = { all, stages:Set, filters:[{fn,tokenIdx}], tokenIdxAll:[...], tokenIdxStage:Map(stage->[idx]) }
    let sel = {}
    let produced = [] //各 token 是否有產出
    let defectCovered = [] //各 token 是否因已知缺陷而依協定未產出(noteKnownDefect 所設)
    let known = [] //noteKnownDefect 之紀錄
    let pick = (lang, c) => {
        sel[lang] = sel[lang] || {}
        sel[lang][c.name] = sel[lang][c.name] || { all: false, allTokens: [], stages: new Map(), filters: [] }
        return sel[lang][c.name]
    }
    let available = () => {
        let ks = []
        for (let c of decls) {
            ks.push(`  · ${c.compareOnly ? `${c.name}(只比對)` : c.name}`)
            for (let s of (c.stages || [])) {
                if (s !== c.name) {
                    ks.push(`      ‧ ${s}`)
                }
            }
        }
        return ks.join('\n')
    }

    if (tokens) {
        tokens.forEach((t, ti) => {
            produced[ti] = false
            //語系前綴
            let scope = null
            let rest = t
            for (let l of langs) {
                if (t.startsWith(`${l}-`)) {
                    scope = [l]
                    rest = t.slice(l.length + 1)
                    break
                }
            }
            if (scope && !selLangs.includes(scope[0])) {
                throw new Error('invalid --names: must only name languages selected by --langs')
            }
            let tLangs = scope || selLangs
            let hit = false
            for (let lang of tLangs) {
                let cs = decls.filter((c) => caseLangs(c).includes(lang))
                //①完全等於已宣告之階段圖鍵: 只比對之案例宣告之是「共用他案之圖鍵」, 不參與寫檔解析(由產出該圖之案例負責);
                //只命中只比對之案例者拋錯
                let exactAll = cs.filter((c) => (c.stages || []).includes(rest))
                let exactStage = exactAll.filter((c) => !c.compareOnly)
                if (exactStage.length > 1) {
                    throw new Error('invalid --names: must be a stage key owned by exactly one case')
                }
                if (exactStage.length === 0 && exactAll.length > 0) {
                    throw new Error('invalid --names: must not select compare-only cases (they produce no images)')
                }
                if (exactStage.length === 1) {
                    let c = exactStage[0]
                    let s = pick(lang, c)
                    s.stages.set(rest, [...(s.stages.get(rest) || []), ti])
                    hit = true
                    continue
                }
                //②案例鍵(完全或邊界前綴)
                let byCase = cs.filter((c) => boundary(c.name, rest))
                if (byCase.length > 0) {
                    let co = byCase.filter((c) => c.compareOnly)
                    if (co.length > 0) {
                        throw new Error('invalid --names: must not select compare-only cases (they produce no images)')
                    }
                    for (let c of byCase) {
                        let s = pick(lang, c)
                        s.all = true
                        s.allTokens.push(ti)
                    }
                    hit = true
                    continue
                }
                //③已宣告階段圖鍵之邊界前綴(只比對之案例之共用圖鍵同①不參與; 只命中只比對之案例者拋錯)
                let prefixAll = []
                for (let c of cs) {
                    for (let st of (c.stages || [])) {
                        if (boundary(st, rest)) {
                            prefixAll.push([c, st])
                        }
                    }
                }
                let byStagePrefix = prefixAll.filter(([c]) => !c.compareOnly)
                if (byStagePrefix.length === 0 && prefixAll.length > 0) {
                    throw new Error('invalid --names: must not select compare-only cases (they produce no images)')
                }
                if (byStagePrefix.length > 0) {
                    for (let [c, st] of byStagePrefix) {
                        let s = pick(lang, c)
                        s.stages.set(st, [...(s.stages.get(st) || []), ti])
                    }
                    hit = true
                    continue
                }
                //④未宣告 stages 之案例, 以編號相符執行, 執行後驗證有產出
                let id = idOf(rest)
                let byId = id ? cs.filter((c) => !c.stages && idOf(c.name) === id) : []
                if (byId.length > 0) {
                    for (let c of byId) {
                        if (c.compareOnly) {
                            throw new Error('invalid --names: must not select compare-only cases (they produce no images)')
                        }
                        let s = pick(lang, c)
                        s.filters.push({ fn: (k) => boundary(k, rest), ti })
                    }
                    hit = true
                    continue
                }
            }
            if (!hit) {
                throw new Error(`invalid --names: must be a declared case name or stage key; available keys:\n${available()}`)
            }
        })
    }

    function casesFor(lang) {
        if (!selLangs.includes(lang)) {
            return []
        }
        if (!filtered) {
            //含只比對案例: 產製端照跑流程與語意斷言, 由 runBaselineCase 不寫圖(技能 §7.9「產製時照跑流程與語意斷言」)
            return decls.filter((c) => caseLangs(c).includes(lang))
        }
        let s = sel[lang] || {}
        return decls.filter((c) => s[c.name])
    }

    //回傳命中此圖之 token 索引陣列(未篩選時回 null 代表全寫)
    function matchTokens(lang, caseName, stageKey) {
        let s = sel[lang] && sel[lang][caseName]
        if (!s) {
            return []
        }
        let idx = []
        if (s.all) {
            idx.push(...s.allTokens)
        }
        if (s.stages.has(stageKey)) {
            idx.push(...s.stages.get(stageKey))
        }
        for (let f of s.filters) {
            if (f.fn(stageKey)) {
                idx.push(f.ti)
            }
        }
        return idx
    }

    function shouldWrite(lang, caseName, stageKey) {
        if (!selLangs.includes(lang)) {
            return false
        }
        if (!filtered) {
            return true
        }
        return matchTokens(lang, caseName, stageKey).length > 0
    }

    function noteProduced(lang, caseName, stageKey) {
        if (!filtered) {
            return
        }
        for (let ti of matchTokens(lang, caseName, stageKey)) {
            produced[ti] = true
        }
    }

    //案例被 --names 以任何方式選中之全部 token 索引(整案已知缺陷用)
    function tokensOfCase(lang, caseName) {
        let s = sel[lang] && sel[lang][caseName]
        if (!s) {
            return []
        }
        let idx = [...s.allTokens]
        for (let v of s.stages.values()) {
            idx.push(...v)
        }
        for (let f of s.filters) {
            idx.push(f.ti)
        }
        return idx
    }

    //記錄已知缺陷: keys 為本次因缺陷未產之圖鍵陣列(省略或 null 代表整案未產); 由 runBaselineCase 於缺陷分支自動呼叫
    function noteKnownDefect(lang, caseName, o = {}) {
        let rdo = getOptReader('w-package-tools-e2e createBaselineGate noteKnownDefect', o)
        let keys = rdo.read('keys') ?? null //省略或null代表整案未產; 給了而非陣列或含非空字串以外者拋錯(維持既有行為)
        let message = rdo('message', '', isstr, 'a string', '\'\'')
        let ref = rdo('ref', '', isstr, 'a string', '\'\'')
        if (keys !== null && (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string' || k === ''))) {
            throw new Error('createBaselineGate: invalid opt.keys: must be omitted, null or an array of non-empty strings')
        }
        known.push({ lang, name: caseName, keys: Array.isArray(keys) ? keys.slice() : null, message, ref })
        if (!filtered) {
            return
        }
        let idx = []
        if (Array.isArray(keys)) {
            for (let k of keys) {
                idx.push(...matchTokens(lang, caseName, k))
            }
        }
        else {
            idx = tokensOfCase(lang, caseName)
        }
        for (let ti of idx) {
            defectCovered[ti] = true
        }
    }

    //依 write-mode 決定是否寫出(比對對象為正式標準圖路徑)
    function decideWrite(buf, baselinePath) {
        if (writeMode === 'all') {
            return { write: true, reason: 'all' }
        }
        if (!fs.existsSync(baselinePath)) {
            return { write: true, reason: 'missing' }
        }
        if (writeMode === 'missing') {
            return { write: false, reason: 'exists' }
        }
        let a = PNG.sync.read(buf)
        let b = PNG.sync.read(fs.readFileSync(baselinePath))
        if (a.width !== b.width || a.height !== b.height) {
            return { write: true, reason: 'sizeChanged' }
        }
        let n = a.data.equals(b.data) ? 0 : pixelmatch(a.data, b.data, null, a.width, a.height, { ...pixelmatchOpt, threshold })
        if (n > maxDiffPixels) {
            return { write: true, reason: `diff=${n}px` }
        }
        return { write: false, reason: `withinTolerance(diff=${n}px)` }
    }

    function outPath(baselinePath) {
        return outDirAbs ? path.join(outDirAbs, path.basename(baselinePath)) : baselinePath
    }

    //由 runBaselineCase 告知標準圖路徑函數(建立篩選器時未給 pathOf 者)
    function usePathOf(fn) {
        if (!pathOf && isfun(fn)) {
            pathOf = fn
        }
    }

    //孤兒標準圖(靜態比對宣告, 見 findOrphanBaselines); 無 pathOf 時回 []
    function orphans() {
        if (!pathOf) {
            return []
        }
        return findOrphanBaselines({ cases: decls, langs, pathOf, idPattern })
    }

    //全部案例執行完後呼叫: 任何 --names 項目未產出即拋錯(不靜默略過; 因已知缺陷依協定未產者除外); 標準圖目錄有孤兒圖亦拋錯(列出供確認後刪除)
    //有已知缺陷紀錄時先印「已知缺陷未產」摘要(有問題時摘要仍在輸出中); 通過時回傳 { knownDefects }
    function finalize() {
        let problems = []
        let summary = known.map((k) => ({ ...k, keys: k.keys === null ? null : k.keys.slice() }))
        if (summary.length > 0 && isfun(log)) {
            for (let k of summary) {
                log(`[baseline-gate] 已知缺陷未產: ${k.lang}-${k.name}${k.keys ? ` → ${k.keys.length > 0 ? k.keys.join(', ') : '(部分缺陷; 未列缺陷步圖鍵)'}` : ' (整案)'}${k.ref ? ` (${k.ref})` : ''}`)
            }
        }
        if (filtered) {
            let miss = tokens.filter((t, i) => !produced[i] && !defectCovered[i])
            if (miss.length > 0) {
                problems.push(`--names 之下列項目執行後未產出任何圖(圖鍵不符或案例未執行): ${miss.join(', ')}`)
            }
        }
        let orph = orphans()
        if (orph.length > 0) {
            problems.push(`標準圖目錄有 ${orph.length} 張孤兒圖(不是任何案例之宣告圖鍵; 多為改名後之舊圖, 確認後刪除, git 追蹤檔可 git restore 復原): ${orph.join(', ')}`)
        }
        if (problems.length > 0) {
            throw new Error(problems.join('\n'))
        }
        return { knownDefects: summary }
    }

    function describe() {
        let lines = [`[baseline-gate] langs=${selLangs.join(',')} writeMode=${writeMode}${outDir ? ` outDir=${outDir}` : ''}${filtered ? '' : ' (全部案例)'}`]
        if (filtered) {
            for (let lang of selLangs) {
                for (let c of casesFor(lang)) {
                    let s = sel[lang][c.name]
                    let what = s.all ? '全部階段' : [...s.stages.keys(), ...s.filters.map(() => '(依編號前綴)')].join(', ')
                    lines.push(`  ${lang}-${c.name} → ${what}`)
                }
            }
        }
        return lines.join('\n')
    }

    return {
        filtered,
        langs: selLangs,
        writeMode,
        outDir,
        casesFor,
        shouldWrite,
        noteProduced,
        noteKnownDefect,
        decideWrite,
        outPath,
        usePathOf,
        orphans,
        finalize,
        describe,
    }
}


export default createBaselineGate
