import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn, spawnSync } from 'child_process'
import { randomUUID } from 'crypto'
import { fileURLToPath } from 'url'
import getTrace from 'wsemi/src/getTrace.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import chkValues from 'wsemi/src/chkValues.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import resolveE2ePort, { resolvedBasePorts } from './resolveE2ePort.mjs'
import pidExists from './pidExists.mjs'
import sleepSync from './sleepSync.mjs'
import isChildAlive from './isChildAlive.mjs'
import { removeOwnLockFile } from './lockFileKit.mjs'
import listenerPids, { PORT_QUERY_TIMEOUT_MS } from './listenerPids.mjs'
import reapShardProcesses, { describePortOwners, keyOf, listProcessTable, sampleShardKnown, toProcessTable } from './reapShardProcesses.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import execProcessList from 'wsemi/src/execProcessList.mjs'


let OFFSET_ENV = 'E2E_PORT_OFFSET'
let HOLD_ENV = 'E2E_PORT_HOLD'
let REG_ENV = 'E2E_PORT_REG_DIR'
//偵測工具位於本套件 tools/(模組自身位置, 全域 §7.1 場景 B)
let PROBE_TOOL = fileURLToPath(new URL('../tools/portProbe.mjs', import.meta.url))
//持有者起始時間之容差: 只用於判斷預約是否殘留(PID 回收), 不用於下殺; 誤判為仍在只是多換一次埠, 誤判為已死才會撞埠, 故取寬
let START_TOLERANCE_MS = 60000
//內容不可讀之預約檔(剛建立尚未寫完)視為仍在之時限
let UNREADABLE_GRACE_MS = 60000
let KNOWN_LIMIT = 200
//noteOwn 取樣失敗(行程表查不到、逾時、寫預約檔失敗)之有界重試: 暫時性失敗(系統忙碌)之容錯, 用盡即如實告知, 不無限等
//次數與間隔取 createServiceManager 之就緒核對先例(OWNER_TRIES 共 3 次、ownerRetryMs 1000 毫秒); 單次查詢之上限同 R-21 取 PORT_QUERY_TIMEOUT_MS
let NOTE_TRIES = 3
let NOTE_RETRY_MS = 1000
//setTimeout 之上限(超過會立即觸發)
let MAX_TIMER_MS = 2147483647

//寫入環境變數之保留(一個行程一份: 位移為行程層級, 子行程繼承)
let active = null
//行程內尚未釋放之保留, 行程結束時釋放
let live = new Set()
let exitHooked = false


let isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
//環境變數容器: 沿用既有之寬度(任何物件或函數皆可承載屬性), 不因改用 rd 而收窄
let isEnvBox = (v) => !!v && (typeof v === 'object' || typeof v === 'function')
//讀不到(取描述子或 getter 拋錯)之鍵轉給下游嚴格檢測之占位值(非字串、非物件容器, 下游必拒), 使讀不到亦屬給了而無效
let UNREADABLE = Object.freeze({})


//數值選項(rd.int 讀取): 合格(依 spec 之整數或其十進位數字字串, K4)即轉為數字使用, 其餘視為未給而取預設(K3)
//  計時類(waitPollMs)以 timer 界線 1..2147483647 檢測, 避免超界值交給計時器而被改為 1 毫秒(TE3)
let COUNT_SPEC = { use: 'count', min: 1 }
let TIMER_SPEC = { use: 'timer', min: 1 }
let TIMER_NUM_SPEC = { use: 'timer' } //0 至 2147483647 之數字(rd.num 讀取)
let SAFE_SPEC = { use: 'safe', min: 1 }


//目前之位移(以環境變數之副本解析: 此處不算「已取過實際埠」)
function offsetOf(env, base) {
    return resolveE2ePort(base, { env: { [OFFSET_ENV]: env[OFFSET_ENV] } }) - base
}


function checkBases(basePorts) {
    if (!Array.isArray(basePorts)) {
        throw new Error('reserveE2ePorts: invalid basePorts: must be an array')
    }
    //元素須為 1 至 65535 之整數或其十進位數字字串(檢測之值即使用之值: 轉換一次, K4); 訊息為固定詞彙, 不回顯輸入值(K9)
    //  由 chkValues 逐元素判定並轉換(稀疏陣列之空洞視為 undefined 而無效; 存取器元素無效); 其訊息(帶索引)不採用, 維持本函數既有之固定訊息
    let r = chkValues(basePorts, 'N2', 'basePorts', { int: true, use: 'port' })
    if (!r.ok) {
        throw new Error('reserveE2ePorts: invalid basePorts: must be an array of integers from 1 to 65535')
    }
    return [...new Set(r.vs)]
}


//登錄目錄: 呼叫端給之 regDir(已由 rd.strictPath 檢測為非空字串; 未給為 undefined) → 環境變數 → 預設
function regDirOf(regDir, env) {
    return path.resolve(regDir || env[REG_ENV] || path.join(os.homedir(), '.w-package-tools-e2e', 'port-reservations'))
}


let fileOf = (regDir, port) => path.join(regDir, `p${port}.json`)
let isBusyFsError = (err) => ['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(err && err.code)
let sameRoot = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b)


function readHolder(fp) {
    try {
        let o = chkFsResult(fsReadJson(fp), 'failed to read holder json')
        return isObj(o) ? o : null
    }
    catch (err) {
        return null
    }
}


//預約之持有者是否仍在: PID 不存在即已死; PID 存在而起始時間差超過容差為 PID 回收; 查不到行程表時視為仍在(收嚴)
function holderAlive(info, c) {
    if (!Number.isInteger(info.pid) || !c.exists(info.pid)) {
        return false
    }
    if (!Number.isFinite(info.startApproxMs)) {
        return true
    }
    let table = c.table()
    let cur = table ? table.find((p) => p.pid === info.pid) : null
    if (!cur) {
        return true
    }
    return Math.abs(cur.startMs - info.startApproxMs) <= START_TOLERANCE_MS
}


//judge: gone 為檔案已不存在
function judgeHolder(fp, c) {
    let cur = readHolder(fp)
    if (cur) {
        return { cur, alive: holderAlive(cur, c), gone: false }
    }
    let st = fs.statSync(fp, { throwIfNoEntry: false })
    if (!st) {
        return { cur: null, alive: false, gone: true }
    }
    return { cur: null, alive: Date.now() - st.mtimeMs < UNREADABLE_GRACE_MS, gone: false }
}


//回收殘留之預約: 在接手守衛(.takeover)內再判一次, 免兩個回收者都以為取得
function reclaim(fp, write, c) {
    let fpGuard = `${fp}.takeover`
    let stGuard = fs.statSync(fpGuard, { throwIfNoEntry: false })
    if (stGuard && Date.now() - stGuard.mtimeMs > UNREADABLE_GRACE_MS) {
        fs.rmSync(fpGuard, { force: true })
    }
    let textGuard = String(process.pid)
    try {
        fs.writeFileSync(fpGuard, textGuard, { flag: 'wx' })
    }
    catch (err) {
        if (isBusyFsError(err)) {
            return { ok: false, holder: null, note: '另一行程正在回收' }
        }
        throw err
    }
    try {
        let j = judgeHolder(fp, c)
        if (j.alive) {
            return { ok: false, holder: j.cur }
        }
        fs.rmSync(fp, { force: true })
        write()
        return { ok: true, stale: j.cur }
    }
    catch (err) {
        if (isBusyFsError(err)) {
            return { ok: false, holder: null, note: `預約檔忙碌(${err.code})` }
        }
        throw err
    }
    finally {
        removeOwnLockFile(fpGuard, textGuard) //守衛逾時者會被他行程換掉, 不刪他人之守衛
    }
}


//預約一個埠: 排他建立; 已屬本持有鏈者視為已持有; 持有者仍在即失敗; 持有者已死則回收
function claimPort(regDir, port, info, c) {
    let fp = fileOf(regDir, port)
    let write = () => fs.writeFileSync(fp, JSON.stringify({ ...info, port }), { flag: 'wx' })
    for (let i = 0; i < 3; i++) {
        try {
            write()
            return { ok: true }
        }
        catch (err) {
            if (!isBusyFsError(err)) {
                throw err
            }
            if (err.code !== 'EEXIST') {
                //刪除中之檔(Windows 之 delete pending)或防毒掃描: 稍後重試, 屢試不成才視為忙碌
                sleepSync(20)
                continue
            }
        }
        let j = judgeHolder(fp, c)
        if (j.gone) {
            continue
        }
        if (j.cur && c.ownTokens.includes(j.cur.token)) {
            return { ok: true, already: true }
        }
        if (j.alive) {
            return { ok: false, holder: j.cur }
        }
        return reclaim(fp, write, c)
    }
    return { ok: false, holder: null, note: '預約檔忙碌' }
}


//只刪除屬於本持有者之預約檔
function dropClaims(regDir, ports, token) {
    for (let p of ports) {
        let fp = fileOf(regDir, p)
        let cur = readHolder(fp)
        if (cur && cur.token === token) {
            try {
                fs.rmSync(fp, { force: true })
            }
            catch (err) {}
        }
    }
}


//預設偵測: 子行程以實際綁定檢查; 子行程本身失敗回 null
function probeDef(ports) {
    let r = spawnSync(process.execPath, [PROBE_TOOL, ...ports.map(String)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000, windowsHide: true })
    if (r.error || r.status !== 0) {
        return null
    }
    try {
        return JSON.parse(r.stdout)
    }
    catch (err) {
        return null
    }
}


/**
 * 建立跨行程之埠預約器(reserveE2ePorts與runShardedE2e共用)：tryOffset把一組基準埠於某位移下預約並以實際綁定驗證，全部通過才算取得
 *
 * 預約：登錄目錄(預設<家目錄>/.w-package-tools-e2e/port-reservations，opt.regDir或環境變數E2E_PORT_REG_DIR可改)內每埠一個檔，以排他建立取得，由小到大取以免互相卡住。
 * 持有者已死(PID不存在，或PID存在而起始時間差逾60秒＝PID回收)之預約可回收；同一專案(root相同)之殘留預約記有已確認身分之行程時，依identity與chain下殺其殘留(只殺這些)，其餘占用者一律不動。
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給)，只讀其自有屬性，預設{}；給了而非一般物件(陣列、函數、數字、字串、類別實例、Map、已撤銷之Proxy)者，於任何預約與下殺前拋錯(invalid opt: must be a readable object)，因root、regDir決定下殺範圍與預約檔位置，不得靜默改用預設
 * @param {String} [opt.root=process.cwd()] 輸入專案根目錄字串(非空字串)，判定殘留是否屬本專案(決定下殺範圍)，預設process.cwd()；給了而非非空字串者拋錯(invalid opt.root: must be a non-empty string)
 * @param {String} [opt.regDir] 輸入登錄目錄字串(預約檔之寫入與刪除位置)，預設取環境變數E2E_PORT_REG_DIR，再預設<家目錄>/.w-package-tools-e2e/port-reservations；給了而非非空字串者拋錯(invalid opt.regDir: must be a non-empty string)，含NUL字元者拋錯(invalid opt.regDir: must not contain a NUL character)
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，預設process.env；給了而非物件者視為未給
 * @param {String} [opt.token] 輸入本持有者之識別碼字串(非空字串)，預設隨機UUID；給了而非非空字串者視為未給
 * @param {Array} [opt.ownTokens=[]] 輸入視同本持有鏈之識別碼陣列，預設[]；給了而非陣列者視為未給
 * @param {Function} [opt.probe] 輸入偵測函數(ports)=>元素為{port,free,host,code}之陣列或null，預設以子行程實際綁定；非函數視為未給
 * @param {Function} [opt.exec] 輸入同步執行子指令函數(與child_process.spawnSync同形)，預設為不經shell、隱藏視窗之spawnSync；非函數視為未給
 * @param {Function} [opt.exists=pidExists] 輸入判斷PID存在之函數，預設pidExists；非函數視為未給
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log；非函數視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{token,root,regDir,tryOffset(bases,offset),release(ports),releaseAll(),held()}，tryOffset回傳{ok,ports,kills,blocked}，blocked元素為{base,offset,port,code,host,owners}；殺殘留後等待釋放時偵測失敗(probe回傳null)視為仍忙(無法確認已釋放)，用盡仍失敗即不可用，該元素code為'PROBE_FAILED'、owners寫明偵測失敗
 * @example
 *
 * import { createE2ePortClaimer } from 'w-package-tools-e2e/src/reserveE2ePorts.mjs'
 *
 * let c = createE2ePortClaimer({ root: process.cwd() })
 * let r = c.tryOffset([8080, 11007], 100)
 * console.log(r.ok, r.ports)
 * // => true [8180, 11107]
 * c.releaseAll()
 *
 */
export function createE2ePortClaimer(opt) {
    let rd = getOptReader('w-package-tools-e2e createE2ePortClaimer', opt)
    let env = rd('env', process.env, isEnvBox, 'an object', 'process.env')
    let token = rd('token', null, isestr, 'a non-empty string', 'a random UUID') || randomUUID()
    //root(決定殘留是否屬本專案而下殺)、regDir(預約檔之寫入與刪除位置)為 K3 之例外鍵: 未給取預設, 給了而無效即拋錯; opt 給了而非一般物件(V4)者同拒(invalid opt: must be a readable object), 先於任何預約與下殺
    let rootGiven = rd.strict('root', undefined, isestr, 'a non-empty string')
    let regDirGiven = rd.strictPath('regDir', undefined)
    let root = path.resolve(rootGiven === undefined ? process.cwd() : rootGiven)
    let regDir = regDirOf(regDirGiven, env)
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let probe = rd('probe', probeDef, isfun, 'a function', 'the built-in probe')
    let exec = rd('exec', undefined, isfun, 'a function')
    let exists = rd('exists', pidExists, isfun, 'a function', 'pidExists')
    //ownTokens: 取檢測當下之副本
    let extraTokens = []
    rd('ownTokens', null, (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        extraTokens = [...v]
        return true
    }, 'an array', '[]')
    let ownTokens = [token, ...extraTokens]
    let held = new Set()
    let tableCache
    let c = {
        exists,
        ownTokens,
        table: () => {
            if (tableCache === undefined) {
                tableCache = listProcessTable({ exec })
            }
            return tableCache
        },
    }
    let regOk = true
    try {
        fs.mkdirSync(regDir, { recursive: true })
    }
    catch (err) {
        regOk = false
        log(`[e2e-port] 警告: 無法建立預約目錄 ${regDir}(${err.code || err.message}), 不預約, 只以實際綁定偵測; 同時開跑之行程可能選到同一組埠`)
    }
    let warnedProbe = false

    function tryOffset(bases, offset, meta = {}) {
        //行程表只快取一輪判定: 持有者可能隨時結束
        tableCache = undefined
        let ports = bases.map((b) => b + offset)
        let info = { token, pid: process.pid, startApproxMs: Date.now() - process.uptime() * 1000, root, offset, t: Date.now(), known: [], ...meta }
        let got = []
        let staleList = []
        if (regOk) {
            //由小到大取: 同時開跑者先搶同一個最小之埠, 不會各持一部分而互相讓開
            let order = bases.map((b) => ({ base: b, port: b + offset })).sort((a, b) => a.port - b.port)
            for (let t of order) {
                let r = claimPort(regDir, t.port, info, c)
                if (!r.ok) {
                    dropClaims(regDir, got, token)
                    let who = r.holder ? `已被預約: PID ${r.holder.pid}${r.holder.root ? ` ${r.holder.root}` : ''}` : (r.note || '預約檔忙碌')
                    return { ok: false, ports, kills: [], blocked: [{ base: t.base, offset, port: t.port, code: 'RESERVED', host: '', owners: who }] }
                }
                if (!r.already) {
                    got.push(t.port)
                }
                if (r.stale) {
                    staleList.push(r.stale)
                }
            }
        }
        //本專案之殘留預約: 只殺其記下之身分已確認行程
        let kills = []
        let residue = staleList.filter((s) => sameRoot(s.root, root) && Array.isArray(s.known) && s.known.length > 0)
        if (residue.length > 0) {
            let map = new Map()
            residue.flatMap((s) => s.known).forEach((k) => map.set(keyOf(k), k))
            log(`[e2e-port] 回收本專案之殘留預約(持有者 PID ${[...new Set(residue.map((s) => s.pid))].join(', ')} 已結束): 依身分終止其記下之 ${map.size} 個行程`)
            kills = reapShardProcesses({ known: [...map.values()], phase: 'stale-reservation', exec, log: (s) => log(s.replace(/^\[shard\]/, '[e2e-port]')) }).kills
        }
        let res = probe(ports)
        if (res === null) {
            if (!warnedProbe) {
                warnedProbe = true
                log('[e2e-port] 警告: 偵測子行程失敗, 無法確認埠是否可用, 照預約結果繼續')
            }
            got.forEach((p) => held.add(p))
            return { ok: true, ports, kills, blocked: [] }
        }
        let busy = res.filter((r) => !r.free)
        //等待釋放時偵測失敗(null)不是「全部可用」: 無法確認已釋放, 視為仍忙(保留上次成功偵測之結果), 用盡仍失敗即換下一個位移
        let probeLost = false
        //剛殺掉殘留時埠可能還要片刻才釋放
        if (busy.length > 0 && kills.length > 0) {
            for (let i = 0; i < 25 && busy.length > 0; i++) {
                sleepSync(200)
                let again = probe(ports)
                probeLost = again === null
                if (!probeLost) {
                    busy = again.filter((r) => !r.free)
                }
            }
        }
        if (busy.length > 0) {
            dropClaims(regDir, got, token)
            let blocked = busy.map((b) => ({
                base: bases[ports.indexOf(b.port)],
                offset,
                port: b.port,
                code: probeLost ? 'PROBE_FAILED' : b.code,
                host: b.host,
                owners: `${probeLost ? `偵測子行程失敗, 無法確認殺殘留後已釋放(最後一次成功偵測: ${b.code}@${b.host}); ` : ''}${describePortOwners(b.port, { exec })}`,
            }))
            return { ok: false, ports, kills, blocked }
        }
        got.forEach((p) => held.add(p))
        return { ok: true, ports, kills, blocked: [] }
    }

    function release(ports) {
        dropClaims(regDir, ports, token)
        ports.forEach((p) => held.delete(p))
    }

    function releaseAll() {
        release([...held])
    }

    return { token, root, regDir, tryOffset, release, releaseAll, held: () => [...held], read: (port) => readHolder(fileOf(regDir, port)) }
}


function fmtBlocked(b) {
    return `埠 ${b.port}(基準 ${b.base}+${b.offset}): ${b.code}${b.host ? `@${b.host}` : ''}; ${b.owners}`
}


//把已確認身分之行程併入預約檔(整檔換掉, 讀者不會讀到半份); 失敗不影響測試
//只寫屬本持有鏈(ownTokens)之預約檔: 預約檔已不存在(已釋放)或屬他人者跳過, 不把本實例之行程寫進他人之預約
//回傳{written,total,errors}: written為寫入成功之檔數, total為應寫之埠數, errors為暫時性失敗之檔數(可重試): 寫入拋錯, 或檔案存在而讀不出(寫到一半、被占用); 檔不存在或屬他人不算
function writeKnown(regDir, ports, known, ownTokens) {
    let written = 0
    let errors = 0
    for (let p of ports) {
        let fp = fileOf(regDir, p)
        let cur = readHolder(fp)
        if (!cur) {
            if (fs.existsSync(fp)) {
                errors++
            }
            continue
        }
        if (!ownTokens.includes(cur.token)) {
            continue
        }
        let map = new Map((Array.isArray(cur.known) ? cur.known : []).map((k) => [keyOf(k), k]))
        known.forEach((k) => map.set(keyOf(k), k))
        cur.known = [...map.values()].slice(-KNOWN_LIMIT)
        let tmp = `${fp}.${process.pid}.tmp`
        try {
            fs.writeFileSync(tmp, JSON.stringify(cur))
            fs.renameSync(tmp, fp)
            written++
        }
        catch (err) {
            errors++
            try {
                fs.rmSync(tmp, { force: true })
            }
            catch (err2) {}
        }
    }
    return { written, total: ports.length, errors }
}


//wsemi execProcessList 之注入執行函數(非同步, 回傳 spawnSync 形之 { status, stdout, error }): 子行程、其 stdout 與逾時計時器皆 unref, 不阻擋本行程結束
//  (wsemi 內建之執行函數其計時器與子行程不 unref, 會使行程留著直到查詢結束; 本處為服務就緒後之背景取樣, 不得拖住行程)
//  逾時或輸出逾 o.maxBuffer 即終止子行程並回報失敗(error.code 為 ETIMEDOUT、ENOBUFS)
function execUnref(prog, args, o) {
    return new Promise((resolve) => {
        let done = false
        let timer = null
        let cp = null
        let chunks = []
        let size = 0
        let fin = (r) => {
            if (!done) {
                done = true
                if (timer) {
                    clearTimeout(timer)
                }
                resolve(r)
            }
        }
        let kill = () => {
            try {
                cp.kill()
            }
            catch (err) {}
        }
        try {
            cp = spawn(prog, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        }
        catch (err) {
            fin({ status: null, stdout: '', error: err })
            return
        }
        cp.stdout.on('data', (d) => {
            size += d.length
            if (size > o.maxBuffer) {
                fin({ status: null, stdout: '', error: Object.assign(new Error('maxBuffer exceeded'), { code: 'ENOBUFS' }) })
                kill()
                return
            }
            chunks.push(d)
        })
        cp.once('error', (err) => fin({ status: null, stdout: '', error: err }))
        cp.once('close', (code) => fin({ status: typeof code === 'number' ? code : null, stdout: Buffer.concat(chunks).toString('utf8'), error: null }))
        timer = setTimeout(() => {
            //逾時: 先回報失敗再終止查詢(終止後 close 事件之回報被忽略)
            fin({ status: null, stdout: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) })
            kill()
        }, o.timeout)
        timer.unref()
        cp.unref()
        cp.stdout.unref()
    })
}


//非同步取行程表(服務已就緒後背景取樣, 不阻塞測試): 查詢由 wsemi 之 execProcessList 執行(經上列 unref 之執行函數); 單次查詢逾 ctx.timeoutMs(預設 PORT_QUERY_TIMEOUT_MS)即終止該查詢並回 null(取樣之重試與告知見 makeHandle)
function tableAsync(cb, ctx = {}) {
    let timeoutMs = Number.isFinite(ctx.timeoutMs) && ctx.timeoutMs > 0 ? Math.min(ctx.timeoutMs, MAX_TIMER_MS) : PORT_QUERY_TIMEOUT_MS
    execProcessList({ timeout: timeoutMs, exec: execUnref })
        .then((rows) => cb(toProcessTable(rows)), () => cb(null))
}


//取行程表一次(取樣之一次嘗試): 回調恰好一次, cb(table|null, timedOut)
//注入之tableAsync同步拋錯、回調多次、逾 noteTimeoutMs 仍不回調(懸置)皆收斂為恰好一次: 拋錯與逾時為失敗(null), 多次回調只取第一次; 非陣列視為失敗
function queryTableOnce(s, cb) {
    let done = false
    let timer = null
    let finish = (table, timedOut) => {
        if (done) {
            return
        }
        done = true
        if (timer) {
            clearTimeout(timer)
        }
        cb(Array.isArray(table) ? table : null, timedOut === true)
    }
    timer = setTimeout(() => finish(null, true), s.noteTimeoutMs)
    //不阻擋本行程結束
    if (timer && isfun(timer.unref)) {
        timer.unref()
    }
    try {
        //第二參數告知單次查詢之上限, 使預設實作於逾時時真的終止查詢(不留下多個並行查詢); 注入者可忽略
        let r = s.tableAsync((table) => finish(table, false), { timeoutMs: s.noteTimeoutMs })
        //async 函數之 reject 視為該次查詢失敗(不等到逾時), 並攔下其 rejection
        if (r && isfun(r.then)) {
            r.then(undefined, () => finish(null, false))
        }
    }
    catch (err) {
        finish(null, false)
    }
}


function makeHandle(s) {
    let exec = s.exec
    let trace = s.trace || null
    let children = new Set()
    let known = []
    //尚未被任何一次取樣涵蓋之noteOwn呼叫: 每次取樣開始時整批領走, 該次取樣之行程表於領走後才查詢, 故必涵蓋這些呼叫之child
    let queued = []
    let running = false

    //一次取樣之內容: 以行程表更新本實例已確認身分之行程並寫入預約檔
    function sampleInto(table) {
        let seeds = [...known]
        for (let child of children) {
            if (isChildAlive(child)) {
                let row = table.find((p) => p.pid === child.pid)
                if (row) {
                    seeds.push({ pid: row.pid, startMs: row.startMs, image: row.image || '' })
                }
            }
            else {
                children.delete(child)
            }
        }
        known = sampleShardKnown(table, seeds).known
        return s.regDir ? writeKnown(s.regDir, h.ports, known, s.ownTokens) : { written: 0, total: 0, errors: 0 }
    }

    //某次呼叫之結果: 取樣已成功; 依該呼叫之child判定是否已記入
    function judge(w, table, wr, attempts) {
        if (!isChildAlive(w.child)) {
            return { ok: false, attempts, reason: 'child-exited' }
        }
        if (!table.some((p) => p && p.pid === w.child.pid)) {
            return { ok: false, attempts, reason: 'not-in-table' }
        }
        //屬本持有鏈之預約檔一個都沒寫成(已釋放、屬他人): 未記入。只要有一個寫成即算記入(下次開跑回收殘留預約時, 取各檔 known 之聯集)
        if (wr.total > 0 && wr.written === 0) {
            return { ok: false, attempts, reason: 'no-reservation' }
        }
        return { ok: true, attempts, reason: 'recorded' }
    }

    //先發事件(同步), 再解開Promise: 以事件同步者必於Promise解開之前收到
    function settle(w, result) {
        if (trace) {
            if (result.ok) {
                trace('noted', { pid: w.pid, attempts: result.attempts })
            }
            else {
                trace('note-failed', { pid: w.pid, attempts: result.attempts, reason: result.reason })
            }
        }
        w.resolve(result)
    }

    //取樣一輪(batch為本輪涵蓋之呼叫); 失敗且未用盡次數時隔 noteRetryMs 重試, 用盡即對本輪全部呼叫如實告知
    function attempt(batch, n) {
        queryTableOnce(s, (table, timedOut) => {
            let fail = null
            let wr = null
            if (!table) {
                fail = timedOut ? 'table-timeout' : 'table-failed'
            }
            else {
                try {
                    wr = sampleInto(table)
                    if (wr.errors > 0) {
                        fail = 'write-failed'
                    }
                }
                catch (err) {
                    //取樣內部拋錯非暫時性, 不重試
                    fail = 'sample-error'
                }
            }
            if (trace) {
                trace('note-attempt', { attempt: n, ok: fail === null, reason: fail, count: batch.length })
            }
            if (fail !== null && fail !== 'sample-error' && n < s.noteTries) {
                let t = setTimeout(() => attempt(batch, n + 1), s.noteRetryMs)
                //不阻擋本行程結束
                if (t && isfun(t.unref)) {
                    t.unref()
                }
                return
            }
            for (let w of batch) {
                settle(w, fail !== null ? { ok: false, attempts: n, reason: fail } : judge(w, table, wr, n))
            }
            running = false
            runNext()
        })
    }

    //領走全部待涵蓋之呼叫並取樣: 同一時間只有一輪(不重疊), 進行中再呼叫者排入下一輪
    function runNext() {
        if (running || queued.length === 0) {
            return
        }
        running = true
        attempt(queued.splice(0), 1)
    }

    let h = {
        source: s.source,
        token: s.token,
        offset: s.offset,
        shifted: s.offset !== 0,
        basePorts: s.bases,
        ports: s.bases.map((b) => b + s.offset),
        portOf: (base) => Number(base) + h.offset,
        //記下本實例之服務行程: 背景取其真實起始時間與子孫, 寫入預約檔; 供下次開跑與restart依身分確認殘留
        //回傳Promise: 涵蓋該child之那次取樣已寫入預約檔後解開{ok,attempts,reason}; 取樣最終失敗亦解開(ok為false), 永不拒絕、不同步拋錯; child無效回傳已解開之Promise
        noteOwn: (child) => {
            if (!child || !child.pid) {
                let w = { child: null, pid: null, resolve: () => {} }
                let result = { ok: false, attempts: 0, reason: 'invalid-child' }
                settle(w, result)
                return Promise.resolve(result)
            }
            children.add(child)
            return new Promise((resolve) => {
                queued.push({ child, pid: child.pid, resolve })
                runNext()
            })
        },
        //只殺身分已確認屬本實例之監聽者(identity、chain); 其餘占用者留在skipped; 回傳形狀相容killPortListeners之{pids,killed}; pids為null或tableOk為false即查詢失敗, 身分未知
        killOwnListeners: (port) => {
            let pids = listenerPids(port, { useBoth: true, timeout: PORT_QUERY_TIMEOUT_MS, exec })
            if (pids === null || pids.length === 0) {
                return { pids, killed: [], skipped: [], tableOk: pids !== null }
            }
            let map = new Map(known.map((k) => [keyOf(k), k]))
            if (s.regDir) {
                let cur = readHolder(fileOf(s.regDir, port))
                if (cur && Array.isArray(cur.known) && s.ownTokens.includes(cur.token)) {
                    cur.known.forEach((k) => map.set(keyOf(k), k))
                }
            }
            let r = reapShardProcesses({ known: [...map.values()], only: pids.map(Number), phase: 'own-listener', exec, log: (t) => s.log(t.replace(/^\[shard\]/, '[e2e-port]')) })
            let killed = r.kills.filter((v) => v.result === 'killed').map((v) => String(v.pid))
            return { pids, killed, skipped: pids.filter((p) => !killed.includes(p)), kills: r.kills, tableOk: r.tableOk }
        },
        reselect: (reason = '') => s.reselect(h, reason),
        release: () => s.release(h),
    }
    return h
}


//行程結束時釋放預約(正常結束、process.exit; TerminateProcess 者由下次開跑回收)
function hookExit() {
    if (exitHooked) {
        return
    }
    exitHooked = true
    process.once('exit', () => {
        for (let fn of live) {
            try {
                fn()
            }
            catch (err) {}
        }
    })
}


/**
 * 依基準埠自動選定本實例之一組埠：沒有占用時即基準埠(行為同未導入)；被占用時整組一起移位，把位移寫入環境變數E2E_PORT_OFFSET，其後resolveE2ePort、createServiceManager與子行程一律取得同一組實際埠
 *
 * 須於任何resolveE2ePort與createServiceManager之前呼叫(通常在e2e-setup模組最上層)，一次宣告本實例全部基準埠。絕不下殺占用者。
 * 選定流程：位移0、portStep、2×portStep…逐一試(至多maxTries個)：預約該位移之每個埠(跨行程排他，同時開跑者不會選到同一組)→以實際綁定驗證→全部通過才採用，預約持有至本行程結束。
 * 任一埠被占用或被他人預約即換下一個位移；用盡即拋錯(err.code為'E2E_PORT_EXHAUSTED'，err.blocked列出每個埠之占用者)。實際埠印入輸出([e2e-port])。
 * 環境變數E2E_PORT_OFFSET已指定(多開工具或手動；手動指定0即明確要求基準埠與沿用政策)：不換埠，只預約與告警；上層已保留(環境變數E2E_PORT_HOLD)：沿用上層之位移。
 * baseOnly用於畫面含埠之流程：只用基準埠，被占用時等待(至多waitTimeoutMs)，不換埠；位移已被指定為非0即拋錯。
 * applyEnv為false時不寫環境變數，由回傳值之portOf取實際埠：供一個行程內多組彼此獨立、由行程內自行監聽之服務，綁定遇EADDRINUSE可呼叫reselect換下一個位移。
 * 基準埠(basePorts)為必須參數：非陣列或含不合法之埠拋錯。opt須為一般物件(undefined、null視為未給；給了而非一般物件如陣列、函數、數字、字串、類別實例、Map、已撤銷之Proxy者，於任何預約與環境變數寫入前拋錯invalid opt: must be a readable object)，只讀其自有屬性；
 * 各選項給了而無效者視為未給、改用預設(K3)，例外為root、regDir、env(決定下殺範圍、預約檔之寫入刪除位置、位移與持有識別碼之寫入目標)：給了而無效即拋錯。
 *
 * @param {Array} basePorts 輸入本實例全部基準埠之陣列，元素須為1至65535之整數或其十進位數字字串(轉換一次後使用，重複者去重)，必須參數
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Number} [opt.portStep=100] 輸入位移間距(1至65535之整數或其十進位數字字串)，預設100；給了而無效者視為未給
 * @param {Number} [opt.maxTries=20] 輸入最多試幾個位移(正整數或其十進位數字字串)，預設20；給了而無效者視為未給
 * @param {Array} [opt.avoid=[]] 輸入不可使用之實際埠陣列(專案其他測試寫死之埠)，落在其上之位移直接跳過且不計次數，預設[]；元素只收1至65535之整數或其十進位數字字串，其餘元素略過；給了而非陣列者視為未給
 * @param {Boolean} [opt.baseOnly=false] 輸入是否只能用基準埠布林值，預設false；給了而非布林者視為未給
 * @param {Number} [opt.waitTimeoutMs=1800000] 輸入baseOnly時等待上限毫秒數(正整數或其十進位數字字串)，預設1800000(30分)；給了而無效者視為未給
 * @param {Number} [opt.waitPollMs=1000] 輸入baseOnly時輪詢間隔毫秒數(1至2147483647之整數或其十進位數字字串)，預設1000；給了而無效者視為未給
 * @param {Boolean} [opt.applyEnv=true] 輸入是否寫入環境變數布林值，預設true；給了而非布林者視為未給
 * @param {String} [opt.root=process.cwd()] 輸入專案根目錄字串(非空字串)，判定殘留預約是否屬本專案，預設process.cwd()；給了而非非空字串者拋錯(invalid opt.root: must be a non-empty string)
 * @param {String} [opt.regDir] 輸入登錄目錄字串(預約檔之寫入與刪除位置)，預設取環境變數E2E_PORT_REG_DIR，再預設<家目錄>/.w-package-tools-e2e/port-reservations；給了而非非空字串者拋錯(invalid opt.regDir: must be a non-empty string)，含NUL字元者拋錯(invalid opt.regDir: must not contain a NUL character)
 * @param {Object} [opt.env=process.env] 輸入環境變數物件(位移與持有識別碼之寫入目標)，預設process.env；給了而非物件者拋錯(invalid opt.env: must be an object)，不改寫到process.env
 * @param {Function} [opt.probe] 輸入偵測函數(ports)=>元素為{port,free,host,code}之陣列或null，預設以子行程實際綁定；非函數視為未給
 * @param {Function} [opt.exec] 輸入同步執行子指令函數(與child_process.spawnSync同形)，預設為不經shell、隱藏視窗之spawnSync；非函數視為未給
 * @param {Function} [opt.exists=pidExists] 輸入判斷PID存在之函數，預設pidExists；非函數視為未給
 * @param {Function} [opt.sleepFn=sleepSync] 輸入同步等待函數(ms)，預設sleepSync；非函數視為未給
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log；非函數視為未給
 * @param {Function} [opt.tableAsync] 輸入非同步取行程表函數(cb, ctx)=>void(非函數視為未給)，每次取樣嘗試呼叫一次：取得後呼叫cb(table)，table為元素{pid,ppid,startMs,image}之陣列；查詢失敗呼叫cb(null)；ctx為{timeoutMs}(本次查詢之上限，即noteTimeoutMs，供實作逾時時終止查詢，可忽略)；非陣列視同null，cb多次呼叫只取第一次，同步拋錯、回傳之Promise被拒絕(async函數拋錯)或逾noteTimeoutMs仍不呼叫cb皆視為該次查詢失敗。供測試注入替身(同opt.probe、opt.exec為正式注入點)，預設為背景起行程表查詢指令(不經shell、隱藏視窗、逾ctx.timeoutMs即終止該指令；Windows為PowerShell、其他平台為ps)；該查詢與其逾時計時器皆不阻擋行程結束
 * @param {Number} [opt.noteTries=3] 輸入noteOwn每次取樣之最多嘗試次數(含第一次)正整數或其十進位數字字串，預設3(同createServiceManager就緒核對之OWNER_TRIES)；給了而無效者視為未給；查詢失敗、逾時或寫預約檔失敗時重試，用盡即noteOwn之Promise以ok為false解開
 * @param {Number} [opt.noteRetryMs=1000] 輸入noteOwn取樣失敗後重試之間隔毫秒數(0至2147483647之數字或其十進位數字字串，超過2147483647者視為未給)，預設1000(同createServiceManager之ownerRetryMs)；給了而無效者視為未給
 * @param {Number} [opt.noteTimeoutMs=60000] 輸入noteOwn單次取行程表之等待上限毫秒數(1至2147483647之整數或其十進位數字字串，超過2147483647者視為未給)，預設PORT_QUERY_TIMEOUT_MS(60000)；給了而無效者視為未給；逾時視為該次查詢失敗，已解開之結果不受其後才回調之查詢影響。最壞情形noteOwn約需noteTries×noteTimeoutMs＋(noteTries-1)×noteRetryMs才解開
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，傳入凍結之事件物件{ type, ... }，type為'try'(試某位移；offset)、'blocked'(該位移不可用；offset、ports、codes)、'wait'(baseOnly等待中；offset)、'selected'(已選定；offset、ports、source)、'exhausted'(重選用盡；tries)、'note-attempt'(noteOwn取樣一次；attempt為第幾次、ok、reason為失敗原因'table-failed'|'table-timeout'|'write-failed'|'sample-error'或null、count為本輪涵蓋之noteOwn呼叫數)、'noted'(noteOwn之child已記入預約檔；pid、attempts)、'note-failed'(noteOwn未記入；pid、attempts、reason)，每個noteOwn呼叫恰有一個'noted'或'note-failed'，於其Promise解開之前同步發出，預設null；非函數視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{source,token,offset,shifted,basePorts,ports,portOf(base),noteOwn(child),killOwnListeners(port),reselect(reason),release()}，source為'auto'(本行程選定)、'pinned'(環境變數已指定)、'inherited'(上層已保留)；noteOwn(child)背景取樣後把child與其子孫之真實起始時間寫入預約檔，回傳Promise<{ok,attempts,reason}>：涵蓋該child之那次取樣已寫入預約檔後解開(合併取樣時各呼叫各等涵蓋自己之那次，不被較早開始之取樣提前解開)；ok為true且reason為'recorded'表示child已記入預約檔(屬本持有鏈之預約檔至少一個寫成；下次開跑回收殘留預約時取各檔known之聯集；basePorts為空時無預約檔可寫，只記於記憶體亦回'recorded')，ok為false時reason為'invalid-child'(child無效，attempts為0)、'child-exited'(取樣時child已結束)、'not-in-table'(child存活而行程表無其列)、'no-reservation'(屬本持有鏈之預約檔一個都沒寫成：已release或屬他人)、'table-failed'|'table-timeout'|'write-failed'(暫時性失敗，重試用盡仍失敗；write-failed含寫入拋錯與預約檔存在而讀不出，多埠時已寫成之檔不回復)、'sample-error'(取樣內部拋錯，非暫時性，不重試)；行程表查不到、逾時、解析不出時預約檔一字不動；永不拒絕(不重新拋出任何錯)、不同步拋錯，故不等待者(fire-and-forget)行為不受影響；Promise之計時器與背景查詢皆不阻擋行程結束，行程若無其他事物保持事件迴圈，等待中之Promise不會使行程留著；重試期間才呼叫者排入下一輪(不併入進行中之重試)，其等待上限另自下一輪起算
 * @example
 *
 * import reserveE2ePorts from 'w-package-tools-e2e/src/reserveE2ePorts.mjs'
 * import resolveE2ePort from 'w-package-tools-e2e/src/resolveE2ePort.mjs'
 *
 * let reservation = reserveE2ePorts([11007, 8080])
 * //8080被占用時印出 [e2e-port] 基準埠 [11007, 8080] → 實際埠 [11107, 8180] (位移 100) ...
 * let baseUrl = `http://127.0.0.1:${resolveE2ePort(8080)}` //http://127.0.0.1:8180
 *
 * //服務就緒後記下其行程; 需知道記錄是否已寫入時才等待(不等待者不受影響)
 * let r = await reservation.noteOwn(child)
 * console.log(r)
 * // => { ok: true, attempts: 1, reason: 'recorded' }
 *
 */
function reserveE2ePorts(basePorts, opt = {}) {
    //opt: undefined、null 為未給; 給了而非一般物件者拒(讀 env 時, V4); 各鍵給了而無效者取預設(K3), 例外為 env(寫入目標)與 root、regDir(交 createE2ePortClaimer 嚴格讀取)
    let rd = getOptReader('w-package-tools-e2e reserveE2ePorts', opt)
    let bases = checkBases(basePorts)
    //env 為位移與持有識別碼之寫入目標: 給了而無效不改寫到 process.env, 一律拋錯(K3 例外鍵); opt 給了而非一般物件(V4)者同拒(invalid opt: must be a readable object), 先於任何預約與環境變數之寫入
    let env = rd.strict('env', process.env, isEnvBox, 'an object')
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })
    let portStep = rd.int('portStep', 100, { use: 'port' }, 'an integer from 1 to 65535')
    let maxTries = rd.int('maxTries', 20, COUNT_SPEC, 'a positive integer')
    let waitTimeoutMs = rd.int('waitTimeoutMs', 1800000, SAFE_SPEC, 'a positive integer')
    let waitPollMs = rd.int('waitPollMs', 1000, TIMER_SPEC, 'an integer from 1 to 2147483647')
    let sleepFn = rd('sleepFn', sleepSync, isfun, 'a function', 'sleepSync')
    //avoid: 只收合格之埠(整數或其十進位數字字串), 其餘元素略過(原 map(Number) 會把 '0x50'、true、[80]、'' 轉成可誤避開之數字); 取檢測當下之副本
    let avoidPorts = []
    rd('avoid', null, (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        avoidPorts = Array.from(v).filter((p) => iseint(p, { use: 'port' })).map(Number)
        return true
    }, 'an array of ports', '[]')
    let avoid = new Set(avoidPorts)
    let baseOnly = rd('baseOnly', false, isbol, 'a boolean', 'false')
    let applyEnv = rd('applyEnv', true, isbol, 'a boolean', 'true')
    let exec = rd('exec', undefined, isfun, 'a function')

    //E2E_PORT_OFFSET 之合法性同 resolveE2ePort(不合法即拋錯)
    let rawOffset = env[OFFSET_ENV]
    let hasOffset = !(rawOffset === undefined || rawOffset === null || String(rawOffset).trim() === '')
    let curOffset = offsetOf(env, bases.length > 0 ? bases[0] : 1)
    let hold = env[HOLD_ENV] ? String(env[HOLD_ENV]) : ''

    if (baseOnly && curOffset !== 0) {
        throw new Error(`reserveE2ePorts: 本實例之畫面含埠(baseOnly), 只能在基準埠跑; ${OFFSET_ENV}=${rawOffset} 已指定非 0 位移`)
    }

    //同一行程再次呼叫: 位移已定, 只補預約新增之埠
    if (applyEnv && active && active.env === env) {
        //root、regDir 於再次呼叫時亦須檢測(K3 之例外鍵: 給了而無效即拋錯, 與首次呼叫由 createE2ePortClaimer 檢測者同一讀法與訊息), 不因此處先返回而漏檢; 先於補預約
        rd.strict('root', undefined, isestr, 'a non-empty string')
        rd.strictPath('regDir', undefined)
        return extendActive(active, bases, log)
    }

    //root、regDir 原樣交 createE2ePortClaimer 嚴格檢測(時點同原先建立 claimer 處); 讀不到者以占位值交下去而被拒
    let given = (key) => (rd.status(key) === 'unreadable' ? UNREADABLE : rd.read(key))
    let claimer = createE2ePortClaimer({ root: given('root'), regDir: given('regDir'), env, ownTokens: hold ? [hold] : [], probe: rd('probe', undefined, isfun, 'a function'), exec, exists: rd('exists', undefined, isfun, 'a function'), log })

    let s = {
        bases,
        env,
        log,
        exec,
        token: claimer.token,
        regDir: claimer.regDir,
        ownTokens: [claimer.token, ...(hold ? [hold] : [])],
        tableAsync: rd('tableAsync', tableAsync, isfun, 'a function', 'the built-in process table query'),
        trace,
        noteTries: rd.int('noteTries', NOTE_TRIES, COUNT_SPEC, 'a positive integer'),
        //noteRetryMs/noteTimeoutMs 為計時器毫秒: 超過計時器上限 2147483647 者視為未給取預設([NO13b], 不夾至上限); 數字字串亦收(K4)
        noteRetryMs: rd.num('noteRetryMs', NOTE_RETRY_MS, TIMER_NUM_SPEC, 'a number from 0 to 2147483647'),
        noteTimeoutMs: rd.int('noteTimeoutMs', PORT_QUERY_TIMEOUT_MS, TIMER_SPEC, 'an integer from 1 to 2147483647'),
        offset: curOffset,
        source: 'auto',
        reselect: null,
        release: null,
    }

    let finish = (handle, saved) => {
        if (trace) {
            trace('selected', { offset: handle.offset, ports: [...handle.ports], source: handle.source })
        }
        let released = false
        s.release = (h) => {
            if (released) {
                return
            }
            released = true
            live.delete(s.releaseNow)
            claimer.releaseAll()
            if (saved) {
                for (let [k, v] of Object.entries(saved)) {
                    if (v === undefined) {
                        delete env[k]
                    }
                    else {
                        env[k] = v
                    }
                }
            }
            if (active && active.handle === h) {
                active = null
            }
        }
        s.releaseNow = () => s.release(handle)
        live.add(s.releaseNow)
        hookExit()
        if (applyEnv) {
            active = { handle, env, s, claimer }
        }
        return handle
    }
    let notSelectable = (source) => () => {
        throw new Error(`reserveE2ePorts: 位移由${source === 'inherited' ? '上層保留' : ` ${OFFSET_ENV} 指定`}, 不可重選`)
    }

    //上層已保留: 沿用其位移, 不預約、不偵測
    if (hold && applyEnv) {
        s.source = 'inherited'
        s.reselect = notSelectable('inherited')
        log(`[e2e-port] 沿用上層保留: 埠 [${bases.map((b) => b + curOffset).join(', ')}](位移 ${curOffset})`)
        s.ownTokens = [hold]
        return finish(makeHandle(s), null)
    }

    //環境變數已指定位移: 不換埠(多開工具或手動), 只預約與告警
    if (hasOffset && applyEnv) {
        s.source = 'pinned'
        s.reselect = notSelectable('pinned')
        let r = claimer.tryOffset(bases, curOffset, { basePorts: bases })
        if (!r.ok) {
            log(`[e2e-port] 警告: ${OFFSET_ENV}=${rawOffset} 已指定, 不換埠, 但下列埠不可用:\n${r.blocked.map((b) => `  ${fmtBlocked(b)}`).join('\n')}`)
        }
        log(`[e2e-port] 依 ${OFFSET_ENV}=${rawOffset}: 埠 [${r.ports.join(', ')}]`)
        let saved = { [HOLD_ENV]: env[HOLD_ENV] }
        env[HOLD_ENV] = claimer.token
        return finish(makeHandle(s), saved)
    }

    //保留前已取過實際埠: 其後換埠時那些常數會過期, 服務之間就連不上
    if (applyEnv && env === process.env) {
        let early = bases.filter((b) => resolvedBasePorts.has(b))
        if (early.length > 0) {
            throw new Error(`reserveE2ePorts: resolveE2ePort(${early.join(', ')}) 或 createServiceManager 已於保留前呼叫; 請把 reserveE2ePorts 移到最前面, 否則換埠時先前之值會過期`)
        }
    }

    let select = (startOffset, used) => {
        let blocked = []
        let tries = used
        let off = startOffset
        while (tries < maxTries) {
            let ports = bases.map((b) => b + off)
            if (ports.some((p) => p > 65535)) {
                blocked.push({ base: bases[0], offset: off, port: Math.max(...ports), code: 'OVERFLOW', host: '', owners: '位移後超過 65535' })
                break
            }
            if (ports.some((p) => avoid.has(p))) {
                off += portStep
                continue
            }
            tries++
            if (trace) {
                trace('try', { offset: off })
            }
            let r = claimer.tryOffset(bases, off, { basePorts: bases })
            if (r.ok) {
                return { offset: off, tries, blocked }
            }
            if (trace) {
                trace('blocked', { offset: off, ports: r.blocked.map((b) => b.port), codes: r.blocked.map((b) => b.code) })
            }
            blocked.push(...r.blocked)
            off += portStep
        }
        if (trace) {
            trace('exhausted', { tries })
        }
        let err = new Error(`reserveE2ePorts: 試了 ${tries} 個位移皆不可用(基準埠 [${bases.join(', ')}]; 未下殺任何占用者):\n${blocked.map((b) => `  ${fmtBlocked(b)}`).join('\n')}`)
        err.code = 'E2E_PORT_EXHAUSTED'
        err.blocked = blocked
        throw err
    }

    let saved = applyEnv ? { [OFFSET_ENV]: env[OFFSET_ENV], [HOLD_ENV]: env[HOLD_ENV] } : null
    let applyOffset = (off) => {
        if (!applyEnv) {
            return
        }
        env[HOLD_ENV] = claimer.token
        if (off !== 0) {
            env[OFFSET_ENV] = String(off)
        }
        else {
            delete env[OFFSET_ENV]
        }
    }

    let printOutcome = (off, blocked, verb = '') => {
        let ports = bases.map((b) => b + off)
        if (off === curOffset && blocked.length === 0) {
            log(`[e2e-port] ${verb}埠 [${ports.join(', ')}](${off === 0 ? '基準埠' : `位移 ${off}`})`)
            return
        }
        log(`[e2e-port] ${verb}基準埠 [${bases.join(', ')}] → 實際埠 [${ports.join(', ')}](位移 ${off})`)
        blocked.forEach((b) => log(`[e2e-port]   略過 ${fmtBlocked(b)}`))
    }

    if (baseOnly) {
        //畫面含埠: 只用基準埠, 被占用時等待
        let t0 = Date.now()
        let tLog = 0
        let last = null
        while (true) {
            let r = claimer.tryOffset(bases, 0, { basePorts: bases, baseOnly: true })
            if (r.ok) {
                break
            }
            last = r
            if (Date.now() - t0 >= waitTimeoutMs) {
                let err = new Error(`reserveE2ePorts: 基準埠等待 ${Math.round(waitTimeoutMs / 1000)} 秒仍被占用(baseOnly, 不換埠, 未下殺任何占用者):\n${r.blocked.map((b) => `  ${fmtBlocked(b)}`).join('\n')}`)
                err.code = 'E2E_PORT_BASE_BUSY'
                err.blocked = r.blocked
                throw err
            }
            if (Date.now() - tLog >= 30000) {
                tLog = Date.now()
                log(`[e2e-port] 基準埠被占用, 等待中(baseOnly, 不換埠): ${r.blocked.map(fmtBlocked).join(' | ')}`)
            }
            if (trace) {
                trace('wait', { offset: 0 })
            }
            sleepFn(waitPollMs)
        }
        if (last) {
            log('[e2e-port] 基準埠已釋放')
        }
        s.offset = 0
        s.reselect = () => {
            throw new Error('reserveE2ePorts: baseOnly 只能用基準埠, 不可重選')
        }
        applyOffset(0)
        printOutcome(0, [])
        return finish(makeHandle(s), saved)
    }

    let startOffset = curOffset
    let picked = select(startOffset, 0)
    s.offset = picked.offset
    let triesUsed = picked.tries
    applyOffset(picked.offset)
    printOutcome(picked.offset, picked.blocked)
    s.reselect = (h, reason) => {
        let prev = h.offset
        let prevPorts = [...h.ports]
        claimer.release(h.ports)
        let r
        try {
            r = select(prev + portStep, triesUsed)
        }
        catch (err) {
            //用盡: 補上觸發本次重選之埠與占用者(不知是組內哪一埠觸發, 全部列出; blocked 只含其後試過之位移)
            if (err.code === 'E2E_PORT_EXHAUSTED') {
                err.trigger = prevPorts.map((port) => ({ port, owners: describePortOwners(port, { exec }) }))
                err.message = `${err.message.trimEnd()}\n觸發本次重選(${reason || '綁定失敗'}):\n${err.trigger.map((t) => `  埠 ${t.port}: ${t.owners}`).join('\n')}`
            }
            throw err
        }
        triesUsed = r.tries
        h.offset = r.offset
        h.shifted = r.offset !== 0
        h.ports = bases.map((b) => b + r.offset)
        applyOffset(r.offset)
        if (trace) {
            trace('selected', { offset: r.offset, ports: [...h.ports], source: h.source })
        }
        log(`[e2e-port] 重選(${reason || '綁定失敗'}): 位移 ${prev} → ${r.offset}; 埠 [${h.ports.join(', ')}]`)
        r.blocked.forEach((b) => log(`[e2e-port]   略過 ${fmtBlocked(b)}`))
        return h
    }
    return finish(makeHandle(s), saved)
}


//同一行程再次呼叫: 位移已定且已被使用, 不可再變; 新增之埠只能在同一位移下預約
function extendActive(a, bases, log) {
    let h = a.handle
    let extra = bases.filter((b) => !h.basePorts.includes(b))
    if (extra.length === 0) {
        return h
    }
    if (h.source === 'auto') {
        let r = a.claimer.tryOffset(extra, h.offset, { basePorts: extra })
        if (!r.ok) {
            throw new Error(`reserveE2ePorts: 本行程已選定位移 ${h.offset}, 新增之埠在此位移不可用(請一次宣告全部基準埠, 或各組以 applyEnv:false 分開保留):\n${r.blocked.map((b) => `  ${fmtBlocked(b)}`).join('\n')}`)
        }
    }
    h.basePorts = [...h.basePorts, ...extra]
    h.ports = h.basePorts.map((b) => b + h.offset)
    log(`[e2e-port] 新增埠 [${extra.map((b) => b + h.offset).join(', ')}](位移 ${h.offset})`)
    return h
}


/**
 * 取得本行程寫入環境變數之保留，沒有回傳null(createServiceManager據以判斷是否已導入)
 *
 * @returns {Object|null} 回傳reserveE2ePorts之回傳物件或null
 * @example
 *
 * import { getActiveE2ePortReservation } from 'w-package-tools-e2e/src/reserveE2ePorts.mjs'
 *
 * console.log(getActiveE2ePortReservation())
 * // => null
 *
 */
export function getActiveE2ePortReservation() {
    return active ? active.handle : null
}


/**
 * 確認目前跑在基準埠：畫面含埠之流程於開頭呼叫，位移非0即拋錯(比對端未覆蓋時，位移後之標準圖差異可能低於容差而假綠)
 *
 * @param {String} [flow=''] 輸入流程名稱字串，寫入錯誤訊息，預設''
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件亦視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，預設process.env；給了而非物件者視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {undefined} 無回傳
 * @example
 *
 * import { assertE2eBasePort } from 'w-package-tools-e2e/src/reserveE2ePorts.mjs'
 *
 * assertE2eBasePort('e2e-apitest')
 *
 */
export function assertE2eBasePort(flow = '', opt) {
    let rd = getOptReader('w-package-tools-e2e assertE2eBasePort', opt)
    let env = rd('env', process.env, isEnvBox, 'an object', 'process.env')
    let offset = offsetOf(env, 1)
    if (offset !== 0) {
        throw new Error(`流程${flow ? ` ${flow} ` : ''}之畫面含埠, 只能在基準埠跑(目前 ${OFFSET_ENV}=${offset}); 請以 reserveE2ePorts 之 baseOnly 或多開之 officialOnly 排在基準埠`)
    }
}


export default reserveE2ePorts
