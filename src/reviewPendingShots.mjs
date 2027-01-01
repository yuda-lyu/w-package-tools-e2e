import fs from 'fs'
import path from 'path'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import sharp from 'sharp'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import pathAtCall, { cwdAtCall } from './pathAtCall.mjs'
import pixelmatchOpt from './pixelmatchOpt.mjs'
import { readMaxDiffPixels, readThreshold } from './compareTolKit.mjs'


//證據檔名: <標籤>__<YYYY-MM-DD_hh-mm-ss-mmm>[-N]__<種類>.png / <案例鍵>__<時間戳>[-N]__collect.json
let reEvidence = /^(.+)__(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3})(?:-(\d+))?__(capture|baseline|diff)\.png$/
let reManifest = /^(.+)__(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3})(?:-(\d+))?__collect\.json$/


//時間戳與撞名序號之排序鍵(同毫秒以-N遞增)
function orderKey(ts, n) {
    return `${ts}#${String(n || 0).padStart(6, '0')}`
}


//since(Date、毫秒數或可被Date解析之字串) → 證據檔名之時間戳格式(UTC, 同assertBaselineMatch)
function sinceStamp(since) {
    if (since === null || since === undefined || since === '') {
        return null
    }
    let t = since instanceof Date ? since.getTime() : (typeof since === 'number' ? since : Date.parse(since))
    if (!Number.isFinite(t)) {
        throw new Error('reviewPendingShots: invalid opt.since: must be a Date, a number of milliseconds or a date string')
    }
    return new Date(t).toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 23)
}


/**
 * 讀取比對失敗證據目錄(./testPending)：各標籤取最新一組證據，分類並(收集模式之案例清單在時)帶出案例鍵、案例結果與正式標準圖路徑
 *
 * 分類(capture對證據中之baseline副本重算，不讀正式標準圖)：SAME(RGBA逐像素相同)、NOISE(pixelmatch真不同像素數≤maxDiffPixels)、
 * CHANGED(>maxDiffPixels，附差異外框box)、SIZE(尺寸不同)、MISSING(無baseline副本，即收集模式之缺標準圖，capture為候選標準圖)。
 * 案例清單(<案例鍵>__<時間戳>__collect.json，createBaselineCollector所寫)含該組證據者帶出caseKey、outcome('mismatch'或'failed')、baselinePath與cwd(比對時之工作目錄)；
 * outcome為'failed'(案例另因語意斷言等錯誤失敗，或有比對錯誤)者acceptable為false——該截圖可能是壞畫面，不得採用；同一證據被不同案例或結局之清單引用者conflict為true，亦不可採用。
 * 給cropDir時，CHANGED者另寫並排裁圖`<cropDir>/<標籤>__side.png`(左標準圖、右當次截圖，取差異外框外擴margin；排他建立，已存在即加-N，永不覆蓋)。
 * 證據目錄永不自動清除，前幾趟之證據會留著：給since(本趟開始時間)只看其後之證據，免把本趟已通過之標籤之舊證據當成待審(更免被採用)。
 * 本函數只讀證據(cropDir除外)，不改寫任何標準圖；採用見acceptPendingShots
 * pendingDir與cropDir之相對路徑以呼叫當時之工作目錄解析，其後切換工作目錄不影響讀寫位置；回傳之各路徑仍為所給目錄之原字串形式
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給)，只讀其自有屬性；非一般物件(陣列、函數、類別實例、已撤銷之Proxy等)因含嚴格鍵cropDir而拋錯`reviewPendingShots: invalid opt: must be a readable object`(以reject交回)，預設{}
 * @param {String} [opt.pendingDir='./testPending'] 輸入證據目錄字串(只讀)，非非空字串視為未給，預設'./testPending'
 * @param {Array} [opt.labels=null] 輸入只看之標籤陣列，非陣列視為未給，預設null代表全部
 * @param {Number} [opt.maxDiffPixels=100] 輸入NOISE之上限(同比對端容差；不小於0之有限數字)，非預期(含Infinity)視為未給，預設100
 * @param {Number} [opt.threshold=0.1] 輸入pixelmatch之色差門檻(0至1)，非預期視為未給，預設0.1
 * @param {String} [opt.cropDir=null] 輸入並排裁圖輸出目錄字串(寫入目標，嚴格)，給了而非非空字串或含NUL即拋錯；於Windows另拒收任一段以點或空白結尾、或為不含副檔名之保留裝置名之路徑(其他程式無法開啟或刪除)，預設null代表不產
 * @param {Number} [opt.margin=40] 輸入並排裁圖之外擴像素(不小於0之有限數字)，非預期視為未給，預設40
 * @param {Date|Number|String} [opt.since=null] 輸入只看此時刻(含)之後之證據，Date、毫秒數或可被Date解析之字串，給了而無法解析即拋錯，預設null代表全部
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.pendingDir、opt.labels、opt.margin無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳陣列(依標籤排序)，元素為{label,cls,numDiff,box,stem,ts,capturePath,baselineCopyPath,diffPath,caseKey,outcome,baselinePath,cwd,conflict,acceptable,sidePath}
 * @example
 *
 * import reviewPendingShots from 'w-package-tools-e2e/src/reviewPendingShots.mjs'
 *
 * let rs = await reviewPendingShots({ pendingDir: './testPending', cropDir: './testPending/_review' })
 * for (let r of rs) {
 *     console.log(r.cls, r.label, r.numDiff, r.outcome)
 * }
 *
 */
async function reviewPendingShots(opt = {}) {
    let rd = getOptReader('w-package-tools-e2e reviewPendingShots', opt)

    //cropDir為並排裁圖之寫入目標: 給了而無效或opt非一般物件即拒, 先於任何讀寫(不靜默改為不產)
    let cropDir
    try {
        cropDir = rd.strictPath('cropDir', null, { winName: true })
    }
    catch (err) {
        throw new Error(`reviewPendingShots: ${err.message}`)
    }
    let pendingDir = rd('pendingDir', './testPending', isestr, 'a non-empty string', '\'./testPending\'')
    let labels = rd('labels', null, Array.isArray, 'an array', 'null')
    let maxDiffPixels = readMaxDiffPixels(rd)
    let threshold = readThreshold(rd)
    let margin = rd.num('margin', 40, { min: 0 }, 'a non-negative number')
    let since = rd.read('since') ?? null //給了而無效者由sinceStamp拋原訊息(維持既有行為)
    let sinceTs = sinceStamp(since)
    //pendingDir、cropDir 於呼叫當時定案(先於並排裁圖之等待): 讀寫一律經 at 轉為絕對路徑, 回傳之各路徑仍為所給目錄之原字串形式
    let cwd0 = cwdAtCall()
    let at = (p) => pathAtCall(p, cwd0)
    if (!fs.existsSync(at(pendingDir))) {
        return []
    }
    let files = fs.readdirSync(at(pendingDir))

    //各標籤最新一組證據
    let latest = new Map()
    for (let f of files) {
        let m = f.match(reEvidence)
        if (!m || m[4] !== 'capture') {
            continue
        }
        let [, label, ts, n] = m
        if (Array.isArray(labels) && !labels.includes(label)) {
            continue
        }
        if (sinceTs && ts < sinceTs) {
            continue
        }
        let k = orderKey(ts, n)
        let cur = latest.get(label)
        if (!cur || k > cur.k) {
            latest.set(label, { k, ts, stem: path.join(pendingDir, f.replace(/__capture\.png$/, '')) })
        }
    }

    //案例清單之紀錄: 證據檔名主幹(basename) → 候選 [{ caseKey, outcome, baselinePath, cwd, dir }]
    //對應證據時優先取「紀錄之證據目錄(以其 cwd 解析)即本證據目錄」者(跨目錄同名不混淆); 都不符(證據目錄被搬動)才用全部候選;
    //所取候選之(案例、結局、標準圖路徑、cwd)不一致即標 conflict(跨行程撞名等), 不可採用
    let win = process.platform === 'win32'
    let normDir = (d) => (win ? path.resolve(at(d)).toLowerCase() : path.resolve(at(d)))
    let byStem = new Map()
    for (let f of files) {
        if (!reManifest.test(f)) {
            continue
        }
        let data = null
        try {
            data = chkFsResult(fsReadJson(at(path.join(pendingDir, f))), 'failed to read pending json')
        }
        catch (err) {
            continue
        }
        for (let r of (data && Array.isArray(data.records) ? data.records : [])) {
            if (r && r.stem) {
                let k = path.basename(r.stem)
                let cwd = r.cwd || data.cwd || null
                let dir = normDir(path.dirname(cwd ? path.resolve(cwd, r.stem) : at(r.stem)))
                let list = byStem.get(k) || []
                list.push({ caseKey: data.caseKey, outcome: data.outcome, baselinePath: r.baselinePath || null, cwd, dir })
                byStem.set(k, list)
            }
        }
    }
    let manifestOf = (stem) => {
        let list = byStem.get(path.basename(stem))
        if (!list) {
            return null
        }
        let here = normDir(path.dirname(stem))
        let pick = list.filter((c) => c.dir === here)
        if (pick.length === 0) {
            pick = list
        }
        let uniq = new Map(pick.map((c) => [JSON.stringify([c.caseKey, c.outcome, c.baselinePath, c.cwd]), c]))
        let c = pick[0]
        return { caseKey: c.caseKey, outcome: c.outcome, baselinePath: c.baselinePath, cwd: c.cwd, conflict: uniq.size > 1 }
    }

    let res = []
    for (let [label, { ts, stem }] of latest) {
        let capturePath = `${stem}__capture.png`
        let baselineCopyPath = fs.existsSync(at(`${stem}__baseline.png`)) ? `${stem}__baseline.png` : null
        let diffPath = fs.existsSync(at(`${stem}__diff.png`)) ? `${stem}__diff.png` : null
        let mf = manifestOf(stem)
        let r = {
            label,
            cls: '',
            numDiff: null,
            box: null,
            stem,
            ts,
            capturePath,
            baselineCopyPath,
            diffPath,
            caseKey: mf ? mf.caseKey : null,
            outcome: mf ? mf.outcome : null,
            baselinePath: mf ? mf.baselinePath : null,
            cwd: mf ? mf.cwd : null,
            conflict: mf ? mf.conflict : false,
            acceptable: false,
            sidePath: null,
        }
        r.acceptable = !!(mf && mf.baselinePath && mf.outcome !== 'failed' && !mf.conflict)
        if (!baselineCopyPath) {
            r.cls = 'MISSING'
            res.push(r)
            continue
        }
        let capBuf = fs.readFileSync(at(capturePath))
        let baseBuf = fs.readFileSync(at(baselineCopyPath))
        let a = PNG.sync.read(capBuf)
        let b = PNG.sync.read(baseBuf)
        if (a.width !== b.width || a.height !== b.height) {
            r.cls = 'SIZE'
            res.push(r)
            continue
        }
        if (a.data.equals(b.data)) {
            r.cls = 'SAME'
            r.numDiff = 0
            res.push(r)
            continue
        }
        let { width, height } = a
        let out = new PNG({ width, height })
        let n = pixelmatch(a.data, b.data, out.data, width, height, { ...pixelmatchOpt, threshold, diffMask: true })
        r.numDiff = n
        if (n <= maxDiffPixels) {
            r.cls = 'NOISE'
            res.push(r)
            continue
        }
        r.cls = 'CHANGED'
        //差異外框: diffMask 下只有真不同像素被畫上(不透明)
        let x0 = width
        let y0 = height
        let x1 = -1
        let y1 = -1
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (out.data[(y * width + x) * 4 + 3] > 0) {
                    if (x < x0) x0 = x
                    if (y < y0) y0 = y
                    if (x > x1) x1 = x
                    if (y > y1) y1 = y
                }
            }
        }
        if (x1 >= 0) {
            r.box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
        }
        if (cropDir && r.box) {
            let left = Math.max(0, r.box.x - margin)
            let top = Math.max(0, r.box.y - margin)
            let w = Math.min(width, r.box.x + r.box.w + margin) - left
            let h = Math.min(height, r.box.y + r.box.h + margin) - top
            let crop = async (buf) => await sharp(buf).extract({ left, top, width: w, height: h }).png().toBuffer()
            let gap = 8
            let side = await sharp({ create: { width: w * 2 + gap, height: h, channels: 4, background: { r: 255, g: 34, b: 102, alpha: 1 } } })
                .composite([{ input: await crop(baseBuf), left: 0, top: 0 }, { input: await crop(capBuf), left: w + gap, top: 0 }])
                .png()
                .toBuffer()
            fs.mkdirSync(at(cropDir), { recursive: true })
            //排他建立, 已存在即加 -N: 永不覆蓋任何既有檔(cropDir 誤指標準圖目錄時亦不改寫標準圖)
            for (let n = 0; ; n++) {
                let fp = path.join(cropDir, `${label}__side${n > 0 ? `-${n}` : ''}.png`)
                try {
                    fs.writeFileSync(at(fp), side, { flag: 'wx' })
                    r.sidePath = fp
                    break
                }
                catch (err) {
                    if (err.code !== 'EEXIST') {
                        throw err
                    }
                }
            }
        }
        res.push(r)
    }
    res.sort((p, q) => (p.label < q.label ? -1 : p.label > q.label ? 1 : 0))
    return res
}


export default reviewPendingShots
