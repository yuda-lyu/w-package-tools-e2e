import getOptReader from 'wsemi/src/getOptReader.mjs'
import isenum from 'wsemi/src/isenum.mjs'


//取兩位小數
//  不改用 wsemi 之 round(v, 2): 其依印出之十進位文字取捨(round(1.005, 2) 為 1.01、round(-2.675, 2) 為 -2.68), 本式依二進位乘積(Math.round(1.005 * 100) / 100 為 1、-2.675 為 -2.67),
//  半位附近之結果不同, 會改變 estMin、estimated、serialMin、wallMin 與警告文字之輸出; 另 NaN、Infinity 時 round 回 ''(本式回 NaN、Infinity)
function round2(v) {
    return Math.round(v * 100) / 100
}


//正數(數字或其十進位數字字串; 十六進位、科學記號溢位、陣列與布林等非數字不收)轉為數字, 其餘回 null
function toPos(v) {
    return isenum(v, { gt: 0 }) ? Number(v) : null
}


//讀取拋錯之鍵之代值: 非陣列, 使安全限制(officialOnly、together)於讀取拋錯時走既有之型別錯誤拋錯通道, 不被當成未給
let UNREADABLE = Object.freeze({})


//檢查檔名清單: 須為字串陣列且每項皆存在於 files(收嚴: 改名後未同步會使限制靜默失效)
//what 為訊息中之種類描述(together 之每項為檔名陣列, 其描述為檔名陣列之陣列)
function checkNames(names, set, key, what = 'an array of file names') {
    if (!Array.isArray(names)) {
        throw new Error(`planE2eShards: invalid opt.${key}: must be ${what}`)
    }
    let lack = names.filter((f) => typeof f !== 'string' || !set.has(f))
    if (lack.length > 0) {
        throw new Error(`planE2eShards: invalid opt.${key}: must be ${what} listed in opt.files`)
    }
}


/**
 * 依耗時把e2e檔分組(純函數，不碰檔案與行程)：記憶體守門決定實例數後，由大到小放入目前最輕之組
 *
 * 分組單位為「不可拆之集合」：together有交集者合併；含officialOnly之檔者固定在第0組；各集合依估計耗時由大到小(同值依檔名)放入目前最輕之組(同輕取編號小者)，結果與輸入順序無關。
 * 實例數＝min(instances, 記憶體可容納數, 不可拆之集合數)；記憶體連1個都不夠時仍回1個並於warnings警告。缺durations之檔以已知檔之平均值估算，全無已知值時每檔以1分計。
 * officialOnly、together為安全限制，型別錯誤或含不存在之檔名一律拋錯(靜默略過即可能跑到錯誤之埠)；其餘選項之非預期值改用預設。
 * opt須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、字串、類別實例亦視為未給，此時因未給files而拋錯)，只讀其自有屬性。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件
 * @param {Array} opt.files 輸入e2e檔名字串陣列，須非空，必須參數(未給或無效即拋錯)
 * @param {Number} [opt.instances=5] 輸入要求之實例數，正整數或其十進位數字字串，預設5；給了而無效者視為未給
 * @param {Array} [opt.officialOnly=[]] 輸入只能跑在位移0(第0組)之檔名陣列，預設[]；給了而非陣列或含不存在之檔名者拋錯
 * @param {Array} [opt.together=[]] 輸入必須同組之檔名陣列之陣列，預設[]；給了而非陣列、元素非陣列或含不存在之檔名者拋錯
 * @param {Object} [opt.durations={}] 輸入各檔耗時(分)物件，只用於分組，預設{}；給了而非物件(含陣列)者視為未給，各檔之值須為大於0之數字或其十進位數字字串，否則視為缺
 * @param {Number} [opt.availMemGb=null] 輸入可用記憶體(GB)，有限數字或其十進位數字字串，null為不做記憶體守門，預設null；給了而無效者視為未給
 * @param {Number} [opt.memPerInstanceGb=1.5] 輸入每實例需要之記憶體(GB)，大於0之數字或其十進位數字字串，預設1.5；給了而無效者視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.durations、opt.instances、opt.memPerInstanceGb、opt.availMemGb無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{instancesRequested,instancesUsed,reasons,warnings,groups,estimated,unknownFiles,serialMin,wallMin}，groups元素為{index,files,estMin,officialOnly}，reasons為調降實例數之原因字串陣列，estimated為各檔採用之估計值，unknownFiles為以平均值估算之檔
 * @example
 *
 * import planE2eShards from 'w-package-tools-e2e/src/planE2eShards.mjs'
 *
 * let p = planE2eShards({
 *     files: ['e2e-a.test.mjs', 'e2e-b.test.mjs', 'e2e-c.test.mjs'],
 *     instances: 2,
 *     officialOnly: ['e2e-c.test.mjs'],
 *     durations: { 'e2e-a.test.mjs': 5, 'e2e-b.test.mjs': 3, 'e2e-c.test.mjs': 1 },
 * })
 * console.log(p.groups.map((g) => g.files))
 * // => [['e2e-b.test.mjs', 'e2e-c.test.mjs'], ['e2e-a.test.mjs']]
 *
 */
function planE2eShards(opt) {
    let rd = getOptReader('w-package-tools-e2e planE2eShards', opt)

    //files: 必須參數(輸入資料), 讀取拋錯、未給與非一般物件之 opt 皆為未給而拋錯
    let files = rd.read('files')
    if (!Array.isArray(files) || files.length === 0 || files.some((f) => typeof f !== 'string' || f === '')) {
        throw new Error('planE2eShards: invalid opt.files: must be a non-empty array of non-empty strings')
    }
    let list = [...new Set(files)].sort()
    let set = new Set(list)

    //officialOnly、together: 安全限制(K3 之例外), 未給(undefined、null)為空, 給了(含讀取拋錯)而型別錯誤或含不存在之檔名即拋錯, 不得靜默略過
    let given = (key) => (rd.status(key) === 'unreadable' ? UNREADABLE : rd.read(key))
    let officialOnly = given('officialOnly')
    let together = given('together')
    officialOnly = officialOnly === undefined || officialOnly === null ? [] : officialOnly
    together = together === undefined || together === null ? [] : together
    checkNames(officialOnly, set, 'officialOnly')
    if (!Array.isArray(together)) {
        throw new Error('planE2eShards: invalid opt.together: must be an array of arrays of file names')
    }
    together.forEach((t) => checkNames(t, set, 'together', 'an array of arrays of file names'))

    //非預期值改用預設(K3); 數字字串轉換一次後使用(K4)
    let requested = rd.int('instances', 5, { use: 'count', min: 1 }, 'a positive integer')
    let memPer = rd.num('memPerInstanceGb', 1.5, { gt: 0 }, 'a number greater than 0')
    let durs = rd('durations', {}, (v) => typeof v === 'object' && !Array.isArray(v), 'an object', '{}')

    //估計耗時: 缺者以已知檔之平均值, 全無已知值時每檔 1 分
    let known = list.map((f) => toPos(durs[f])).filter((v) => v !== null)
    let avg = known.length > 0 ? known.reduce((p, v) => p + v, 0) / known.length : 1
    let estimated = {}
    let unknownFiles = []
    for (let f of list) {
        let v = toPos(durs[f])
        if (v === null) {
            unknownFiles.push(f)
        }
        estimated[f] = v === null ? round2(avg) : v
    }

    //不可拆之集合: together 有交集者合併
    let parent = new Map(list.map((f) => [f, f]))
    let find = (f) => {
        while (parent.get(f) !== f) {
            f = parent.get(f)
        }
        return f
    }
    for (let t of together) {
        for (let i = 1; i < t.length; i++) {
            let a = find(t[0])
            let b = find(t[i])
            if (a !== b) {
                parent.set(a < b ? b : a, a < b ? a : b)
            }
        }
    }
    let atomMap = new Map()
    for (let f of list) {
        let r = find(f)
        if (!atomMap.has(r)) {
            atomMap.set(r, [])
        }
        atomMap.get(r).push(f)
    }
    let officialSet = new Set(officialOnly)
    let atoms = [...atomMap.values()].map((fs) => ({
        files: fs,
        est: fs.reduce((p, f) => p + estimated[f], 0),
        pinned: fs.some((f) => officialSet.has(f)),
    }))
    let pinned = atoms.filter((a) => a.pinned)
    let free = atoms.filter((a) => !a.pinned)
        .sort((a, b) => (b.est - a.est) || (a.files[0] < b.files[0] ? -1 : 1))

    //實例數: 記憶體守門 → 不可拆之集合數
    let reasons = []
    let warnings = []
    let used = requested
    let avail = rd.num('availMemGb', null, undefined, 'a valid number')
    if (avail !== null) {
        let maxByMem = Math.floor(avail / memPer)
        if (maxByMem < 1) {
            warnings.push(`可用記憶體 ${round2(avail)} GB 不足 1 個實例(每實例 ${memPer} GB), 仍跑 1 個, 開頁逾時風險高`)
            if (used > 1) {
                reasons.push(`可用記憶體 ${round2(avail)} GB ÷ 每實例 ${memPer} GB 不足 1 個, 實例數 ${used} → 1`)
            }
            used = 1
        }
        else if (maxByMem < used) {
            reasons.push(`可用記憶體 ${round2(avail)} GB ÷ 每實例 ${memPer} GB = ${maxByMem} 個, 實例數 ${used} → ${maxByMem}`)
            used = maxByMem
        }
    }
    let maxByAtoms = free.length + (pinned.length > 0 ? 1 : 0)
    if (maxByAtoms < used) {
        reasons.push(`可分開之單元只有 ${maxByAtoms} 個(檔案 ${list.length}), 實例數 ${used} → ${maxByAtoms}`)
        used = maxByAtoms
    }

    //分組: officialOnly 所屬集合固定第 0 組, 其餘由大到小放入最輕之組
    let groups = Array.from({ length: used }, (_, index) => ({ index, files: [], est: 0 }))
    for (let a of pinned) {
        groups[0].files.push(...a.files)
        groups[0].est += a.est
    }
    for (let a of free) {
        let g = groups.reduce((p, c) => (c.est < p.est ? c : p), groups[0])
        g.files.push(...a.files)
        g.est += a.est
    }
    let out = groups.map((g) => ({
        index: g.index,
        files: g.files.slice().sort(),
        estMin: round2(g.est),
        officialOnly: g.files.filter((f) => officialSet.has(f)).sort(),
    }))
    return {
        instancesRequested: requested,
        instancesUsed: used,
        reasons,
        warnings,
        groups: out,
        estimated,
        unknownFiles,
        serialMin: round2(groups.reduce((p, g) => p + g.est, 0)),
        wallMin: round2(Math.max(...groups.map((g) => g.est))),
    }
}


export default planE2eShards
