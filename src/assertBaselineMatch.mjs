import fs from 'fs'
import path from 'path'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { activeBaselineCollector } from './createBaselineCollector.mjs'
import pathAtCall, { cwdAtCall } from './pathAtCall.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'
import { readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'


/**
 * 截圖與標準圖比對(反鋸齒感知之像素比對加容差)，不一致時保留三聯組證據後拋錯
 *
 * 比對：pixelmatch 8(OKLab HyAB色差)，選項取自pixelmatchOpt(includeAA:false自動忽略反鋸齒邊緣像素、checkerboard:true、threshold預設0.1)，真不同像素數超過maxDiffPixels(預設100)即失敗；
 * 尺寸不同必為真差異，直接失敗；標準圖不存在直接拋錯。像素層為補強，呼叫前每案仍須先有語意斷言。
 * 證據：失敗時把當次截圖、標準圖與差異圖存到pendingDir(預設'./testPending')，檔名為`<label>__<毫秒時間戳>__{capture,baseline,diff}.png`，撞名加-N(capture以排他建立保留，跨行程同毫秒亦不共用)，永不覆蓋、不自動刪除。
 * 餘裕告警：通過但真不同像素數超過maxDiffPixels之headroomRatio(預設0.5)時印告警——計數貼近上限之標準圖為零餘裕之flake源(2026-09-28 實測兩張恰為100)，應重產或查因。
 * 本函數只比對不寫檔：標準圖之寫檔一律經runBaselineCase(全部斷言通過後才寫)；原opt.regen寫檔旁路(第二條寫檔路徑、先寫圖後斷言)已於2026-09-28移除。
 * 收集模式(預設關閉)：使用之收集器啟用時(見createBaselineCollector；E2E_COLLECT=1或runBaselineCase之collect)，不一致照常存證據但不拋錯，改記一筆紀錄並回傳之；
 * 標準圖不存在亦記為'missing'並把當次截圖存為`<label>__<時間戳>__capture.png`(候選標準圖；截圖須可解碼，否則照常拋出解碼錯誤)；通過亦記一筆'pass'。
 * 使用之收集器：opt.collect為收集器物件者用之(須已啟用且即目前非同步脈絡之作用中收集器)；未給時用目前作用中之收集器(collector.run或runBaselineCase收集模式之範圍內)且須已啟用；
 * opt.collect為true時用作用中之收集器(不論enabled)；opt.collect為false、或範圍外無收集器時一律不收集(照常拋錯，防無人彙整之假綠)。
 *
 * 本函數為同步函數
 *
 * @param {Buffer} buf 輸入當次截圖PNG之Buffer
 * @param {String} baselinePath 輸入標準圖路徑字串
 * @param {String} [label=''] 輸入證據檔名用之可讀標籤字串，預設''代表使用標準圖檔名
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給)，只讀其自有屬性；非一般物件(陣列、函數、類別實例、已撤銷之Proxy等)因含嚴格鍵pendingDir而拋錯`assertBaselineMatch: invalid opt: must be a readable object`，先於任何寫入，預設{}
 * @param {Number} [opt.maxDiffPixels=100] 輸入容許之真不同像素數(不小於0之有限數字或十進位數字字串)，非預期(含Infinity)視為未給，預設100
 * @param {Number} [opt.threshold=0.1] 輸入pixelmatch之色差門檻(0至1之數字或十進位數字字串)，非預期視為未給，預設0.1
 * @param {String} [opt.pendingDir='./testPending'] 輸入失敗證據目錄字串(寫入目標，嚴格)，給了而非非空字串或含NUL即拋錯；於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)，預設'./testPending'
 * @param {Number} [opt.headroomRatio=0.5] 輸入餘裕告警比例(不小於0之有限數字)，通過但真不同像素數大於maxDiffPixels乘此比例時告警，非預期視為未給，預設0.5；設為1以上即不告警
 * @param {Function} [opt.warn=console.warn] 輸入告警輸出函數，非函數視為未給，預設console.warn
 * @param {Boolean|Object} [opt.collect] 輸入收集模式設定，未給代表依作用中收集器是否啟用、true代表用作用中收集器、false代表不收集、收集器物件代表用之，預設未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.warn、opt.headroomRatio無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {undefined|Object} 非收集時：通過無回傳、不一致拋出錯誤；收集時回傳該次紀錄物件{label,status,numDiff,...}(status為'pass'、'diff'、'size'或'missing')
 * @example
 *
 * import assertBaselineMatch from 'w-package-tools-e2e/src/assertBaselineMatch.mjs'
 *
 * assertBaselineMatch(buf, './test/pics/tokens/tokens-eng-E2E-001-list-loaded.png', 'tokens-eng-E2E-001-list-loaded')
 *
 */
function assertBaselineMatch(buf, baselinePath, label = '', opt = {}) {
    return matchBaselineAt(cwdAtCall(), buf, baselinePath, label, opt)
}


//matchBaselineAt, 比對之本體(內部): cwd 為解析 baselinePath 與 opt.pendingDir 之相對路徑之工作目錄; runBaselineCase 之預設比對晚於其呼叫(執行案例之後)才發生, 故交入其呼叫當時者
//  訊息與紀錄(baselinePath、stem)仍用原字串, 紀錄之 cwd 即解析所用者(審查與採用據以還原位置)
export function matchBaselineAt(cwd, buf, baselinePath, label = '', opt = {}) {
    let rd = getOptReader('w-package-tools-e2e assertBaselineMatch', opt)
    if (rd.read('regen') !== undefined) {
        throw new Error('assertBaselineMatch: invalid opt.regen: removed, use runBaselineCase')
    }

    //pendingDir為失敗證據之寫入目標: 給了而無效(非字串、空字串、含NUL)或opt非一般物件即拒, 先於任何寫入(不靜默改寫到預設夾)
    let pendingDir
    try {
        pendingDir = rd.strictPath('pendingDir', './testPending', { winName: true })
    }
    catch (err) {
        throw new Error(`assertBaselineMatch: ${err.message}`)
    }
    let maxDiffPixels = readMaxDiffPixels(rd)
    let threshold = readThreshold(rd)
    let headroomRatio = rd.num('headroomRatio', 0.5, { min: 0 }, 'a non-negative number')
    let warn = rd('warn', console.warn, isfun, 'a function', 'console.warn')
    let collect = rd.read('collect')

    //收集模式: 決定使用之收集器(null 代表照常拋錯); 明示之收集器須即目前脈絡之作用中收集器(其這一次 run 內), 免無人彙整或歸錯案例
    let col = null
    if (collect && typeof collect === 'object') {
        col = collect.enabled && activeBaselineCollector() === collect ? collect : null
    }
    else if (collect !== false) {
        let act = activeBaselineCollector()
        if (act && (act.enabled || collect === true)) {
            col = act
        }
    }
    let safe = (label || path.basename(baselinePath, '.png')).replace(/[^\w.-]/g, '_')

    //證據存至pendingDir(不覆蓋, 帶毫秒時間戳), 回傳檔名主幹; capture 以排他建立保留檔名主幹(跨行程同毫秒同標籤時不共用同一組)
    let at = (p) => pathAtCall(p, cwd)
    let save = (files) => {
        if (!fs.existsSync(at(pendingDir))) {
            fs.mkdirSync(at(pendingDir), { recursive: true })
        }
        let ts = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 23)
        let n = 0
        let stemOf = () => (n === 0 ? `${pendingDir}/${safe}__${ts}` : `${pendingDir}/${safe}__${ts}-${n}`)
        for (;;) {
            let stem = stemOf()
            if (fs.existsSync(at(`${stem}__capture.png`)) || fs.existsSync(at(`${stem}__baseline.png`))) {
                n += 1
                continue
            }
            let [[suffix0, getBuf0], ...rest] = files
            try {
                fs.writeFileSync(at(`${stem}__${suffix0}.png`), getBuf0(), { flag: 'wx' })
            }
            catch (err) {
                if (err.code === 'EEXIST') {
                    n += 1
                    continue
                }
                throw err
            }
            for (let [suffix, getBuf] of rest) {
                fs.writeFileSync(at(`${stem}__${suffix}.png`), getBuf())
            }
            return stem
        }
    }

    let baselineAbs = at(baselinePath)
    if (!fs.existsSync(baselineAbs)) {
        if (!col) {
            throw new Error(`標準圖不存在: ${baselinePath} (請先執行對應 e2e --baseline 產製)`)
        }
        //收集: 當次截圖即候選標準圖(須可解碼, 否則照常拋出解碼錯誤, 不存成候選)
        PNG.sync.read(buf)
        let stem = save([['capture', () => buf]])
        return col.add({ label: safe, status: 'missing', numDiff: null, maxDiffPixels, baselinePath, cwd, stem })
    }
    let baselineBuf = fs.readFileSync(baselineAbs)

    //解碼PNG為RGBA(pngjs同步, 保持本函數同步)
    let capPng = PNG.sync.read(buf)
    let basePng = PNG.sync.read(baselineBuf)
    let capSize = `${capPng.width}x${capPng.height}`
    let baseSize = `${basePng.width}x${basePng.height}`

    //失敗: 保留capture/baseline(/diff)至pendingDir; 收集時記錄並回傳該筆紀錄, 否則拋錯
    let dump = (reason, diffPng, rec) => {
        let files = [['capture', () => buf], ['baseline', () => baselineBuf]]
        if (diffPng) {
            files.push(['diff', () => PNG.sync.write(diffPng)])
        }
        let stem = save(files)
        if (col) {
            return col.add({ label: safe, maxDiffPixels, capSize, baseSize, baselinePath, cwd, stem, ...rec })
        }
        throw new Error(`截圖與標準圖不一致 (${reason}): ${safe} — capture/baseline${diffPng ? '/diff' : ''} 已存 ${stem}__*.png 供 diff`)
    }

    //尺寸不同必為真差異(版面/裁切變)
    if (capPng.width !== basePng.width || capPng.height !== basePng.height) {
        return dump(`尺寸不同 cap=${capSize} base=${baseSize}`, null, { status: 'size', numDiff: null })
    }

    //pixelmatch: 反鋸齒感知比對, 回傳真不同像素數
    let { width, height } = basePng
    let diffPng = new PNG({ width, height })
    let numDiff = pixelmatch(capPng.data, basePng.data, diffPng.data, width, height, { ...pixelmatchOpt, threshold })
    if (numDiff <= maxDiffPixels) {
        if (numDiff > maxDiffPixels * headroomRatio) {
            warn(`[baseline-headroom] ${label || path.basename(baselinePath, '.png')}: 通過但 diff=${numDiff}px 已超過 maxDiffPixels=${maxDiffPixels} 之 ${Math.round(headroomRatio * 100)}%，餘裕不足(再多 ${maxDiffPixels - numDiff + 1}px 即失敗)，應查因或重產`)
        }
        if (col) {
            return col.add({ label: safe, status: 'pass', numDiff, maxDiffPixels, capSize, baseSize, baselinePath, cwd, stem: null })
        }
        return
    }
    return dump(`diff=${numDiff}px > maxDiffPixels=${maxDiffPixels}`, diffPng, { status: 'diff', numDiff })
}


export default assertBaselineMatch
