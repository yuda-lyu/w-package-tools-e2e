import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import pidExists from './pidExists.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//建鎖失敗之暫時性占用錯誤(Windows 上刪除或建立進行中)
let codesBusy = ['EPERM', 'EBUSY', 'EACCES']

//建鎖連續被拒(鎖資料夾不在而被拒，多為權限不足等永久性錯誤)達此次數即拋出，不空轉
let DENIED_MAX = 100

//刪除鎖資料夾或墓碑資料夾(占用類錯誤有上限重試; 結果物件之 error 以 chkFsResult 轉為拋錯, 呼叫處皆自行攔下)
//retries 取 7: 其總等待 25*7*8=1400ms, 對齊改版前 fs.rmSync(maxRetries 5、retryDelay 100)之線性退避總等待 1500ms
//標的不存在視為成功(同改版前之 force); 標的存在而非實體資料夾者(一般檔案、連結)不刪並拋錯, 由呼叫處攔下而留待殘留判定
let rm = (fp) => {
    chkFsResult(fsDeleteFolderSafe(fp, { retries: 7 }), 'createDirLock: failed to delete folder')
}

//讀取 owner.json(失敗即拋錯, 呼叫處皆自行攔下; 檔首 BOM 由 fsReadJson 移除後解析)
let readOwner = (fp) => {
    return chkFsResult(fsReadJson(fp), 'createDirLock: failed to read owner json')
}


/**
 * 跨行程之資料夾鎖：以mkdir之原子性互斥，持有者以owner.json(pid、token)與心跳(owner.json之修改時間)表明存活
 *
 * 供createCdnLocal保證「多個行程(例如mocha --parallel之多個worker)同時首次取得時，只由一個行程下載」，亦可獨立使用。
 * 本函數不等候也不輪詢(等候迴圈由呼叫端依自己之時限寫)，只提供四個原語：
 * tryLock(建鎖，成功即開始心跳)、release(核對token後才刪鎖)、judge(判定鎖是否殘留)、reclaim(原子回收殘留鎖)；另有isHeld(當場核對鎖是否仍為自己所持有)。
 *
 * 心跳：每次先核對owner.json之token仍是自己(被他行程接手後停止，不刷新他人之鎖；鎖被搬走或刪除亦停止)，再更新owner.json與鎖資料夾之修改時間。
 * 殘留判定：持有者行程已不存在(isAlive恰回傳false)，或心跳逾staleMs；isAlive回傳其他值(undefined、null、0、Promise等)或拋錯者無從確認行程已不存在，一律視為仍在，只由心跳是否逾staleMs判定(2026-12-24起；原以真假值判定，漏寫return者會奪走仍在使用之鎖)；owner.json在但無法解析(寫到一半、暫時讀不到)者，仍以owner.json之修改時間判定而不取其中之pid與token(免把長時間持有之活鎖誤判為殘留)；owner.json不在(剛建立而尚未寫入)者，改以鎖資料夾之修改時間判定。
 * 回收：先以renameSync(原子，同一個鎖資料夾只有一個回收者成功)搬成墓碑資料夾再刪除；改名後核對搬走者之token即判定當下之持有者，
 * 不符(判定與改名之間，他人已回收並建立新鎖，搬走的是他人之新鎖)則盡力改回；已有更新之鎖而改回失敗者，只能刪除所搬走者
 * (判定與改名之間仍有極小之空窗，其後果至多為持有新鎖者失去鎖而重複下載，不會損及已校驗之內容)。
 * 持有者釋放時核對token，不刪他人(已接手者)之鎖；心跳計時器unref，不阻擋行程結束。
 * isHeld：每次呼叫皆當場讀owner.json並核對token，不看心跳計時器是否仍在(被接手至下一次心跳之間，心跳仍在而鎖已屬他人)；尚未取得、已釋放、已被他行程接手、鎖已消失，與owner.json讀不到(無從確認)者皆為false。
 * 只反映呼叫當下：長時間持有而期間未能心跳(事件迴圈被同步工作占住逾staleMs)者，於寫入共用資源之前呼叫以確認未被接手。
 * 建鎖遇EPERM、EBUSY、EACCES(Windows刪除或建立進行中)而鎖資料夾仍在者視為占用(回傳false)；鎖資料夾不在而連續被拒100次者拋出原錯誤(中間遇鎖資料夾存在即重新計數)。
 * 建了鎖資料夾卻寫不出owner.json者不遺留無主之鎖(他行程須等殘留判定時長才能回收)，刪除後回傳false。
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(原型為Object.prototype或null，只讀其自有屬性)；非一般物件(陣列、函數、類別實例等)視為未給，因必給之opt.lockDir缺而拋錯
 * @param {String} opt.lockDir 輸入鎖資料夾路徑字串(其上層資料夾須已存在)，相對路徑以建立當時之工作目錄解析，必給(建立與刪除之目標)，未給或非非空字串即拋錯(invalid opt.lockDir: must be a non-empty string)，存取器讀取拋錯者同
 * @param {Number} [opt.staleMs=150000] 輸入殘留判定時長毫秒數(大於0且不超過2147483647之數字或十進位數字字串)，非預期之輸入(含超過上限者)視為未給，預設150000；心跳間隔為其1/3(10毫秒至2秒)，故持有者之心跳必在被判殘留前更新
 * @param {Function} [opt.isAlive] 輸入判斷pid是否存在之函數(同步)，格式為(pid)=>Boolean，只有恰回傳false才視為該行程已不存在而可回收，預設pidExists；非函數視為未給
 * @param {Function} [opt.now=Date.now] 輸入取得現在時刻毫秒數之函數，預設Date.now；非函數視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{tryLock,release,judge,reclaim,isHeld,lockDir,ownerFp}；tryLock()回傳是否取得；isHeld()回傳呼叫當下鎖是否仍為本實例所持有；release()無回傳；judge()回傳null(非殘留或鎖已消失)或{token}(判定當下之持有者token，無owner檔者為空字串)；reclaim(judged)回傳是否由本呼叫回收成功
 * @example
 *
 * import createDirLock from 'w-package-tools-e2e/src/createDirLock.mjs'
 *
 * let lock = createDirLock({ lockDir: './tmp/cache/.lock', staleMs: 30000 })
 * if (lock.tryLock()) {
 *     try {
 *         //...只有一個行程會進到這裡...
 *         console.log(lock.isHeld())
 *         // => true
 *     }
 *     finally {
 *         lock.release()
 *     }
 * }
 * else {
 *     let judged = lock.judge()
 *     if (judged) {
 *         lock.reclaim(judged)
 *     }
 * }
 *
 */
function createDirLock(opt) {
    //opt: undefined、null 為未給, 非一般物件視為未給(V4); 各鍵只讀自有屬性、只讀一次(V11)
    //  lockDir 為建立與刪除之目標(K3 例外): 必給, 未給(含 opt 非一般物件、存取器讀取拋錯)或非非空字串即拋錯; 其餘鍵給了而無效視為未給取預設(K3)
    let rd = getOptReader('w-package-tools-e2e createDirLock', opt, { keys: ['lockDir', 'staleMs', 'isAlive', 'now'] })
    let lockDirIn = rd.read('lockDir')
    if (typeof lockDirIn !== 'string' || lockDirIn === '') {
        throw new Error('createDirLock: invalid opt.lockDir: must be a non-empty string')
    }
    //鎖之位置於建立當時定案: 取鎖後切換工作目錄者, 心跳、核對、釋放與回收仍對原處; 對外之 lockDir、ownerFp 仍為所給之原字串形式
    let lockDir = path.resolve(lockDirIn)
    //staleMs: 大於 0 且不超過 2147483647 之數字或其十進位數字字串(轉換一次, K4); 其餘視為未給(K3)
    //  上限同計時器: 心跳間隔由它推得, 超界值屬非預期輸入(亦非有意義之「永不殘留」設定, 該情形由持有者行程存活判定保障)
    let staleMs = rd.num('staleMs', 150000, { gt: 0, max: 2147483647 }, 'a number greater than 0 and at most 2147483647')
    let isAlive = rd('isAlive', null, isfun, 'a function', 'pidExists') || ((pid) => pidExists(pid))
    let now = rd('now', Date.now, isfun, 'a function', 'Date.now')
    let ownerFp = path.join(lockDir, 'owner.json')
    let token = ''
    let beat = null
    let denied = 0
    let isTaken = false //本實例是否取得過而尚未釋放(釋放而刪不掉者, 鎖資料夾仍在且 token 相符, 但已不屬持有)

    let stopBeat = () => {
        if (beat) {
            clearInterval(beat)
        }
        beat = null
    }

    let tryLock = () => {
        try {
            fs.mkdirSync(lockDir)
        }
        catch (err) {
            if (err && err.code === 'EEXIST') {
                denied = 0 //鎖資料夾存在(被他人持有)：「鎖資料夾不在而被拒」之連續計數中斷
                return false
            }
            if (err && codesBusy.includes(err.code)) {
                if (fs.existsSync(lockDir)) {
                    return false
                }
                denied++
                if (denied >= DENIED_MAX) {
                    throw err
                }
                return false
            }
            throw err
        }
        denied = 0
        token = crypto.randomBytes(8).toString('hex')
        try {
            fs.writeFileSync(ownerFp, JSON.stringify({ pid: process.pid, token, t: now() }))
        }
        catch (err) {
            try {
                rm(lockDir)
            }
            catch (e) {}
            return false
        }
        isTaken = true
        stopBeat() //本實例先前之鎖若已被移除(例如被他行程視為殘留而回收)後再取得，先前之心跳不得留下
        beat = setInterval(() => {
            try {

                //每次心跳先核對 owner 仍是自己(被他行程接手後不再刷新他人之鎖)，再更新 owner.json 與鎖資料夾之修改時間(後者供 owner.json 暫時讀不到時之判定)
                let o = readOwner(ownerFp)
                if (o.token !== token) {
                    stopBeat()
                    return
                }
                let d = new Date()
                fs.utimesSync(ownerFp, d, d)
                fs.utimesSync(lockDir, d, d)
            }
            catch (err) {
                if (err && err.code === 'ENOENT') {
                    stopBeat() //鎖已被搬走或刪除
                }
            }
        }, Math.max(10, Math.min(2000, Math.floor(staleMs / 3))))
        beat.unref()
        return true
    }

    let release = () => {
        stopBeat()
        isTaken = false
        try {
            let o = readOwner(ownerFp)
            if (o.token !== token) {
                return //已被視為殘留而由他行程接手，不刪他人之鎖
            }
        }
        catch (err) {
            return
        }
        try {
            rm(lockDir)
        }
        catch (err) {} //刪不掉者留待殘留判定(行程結束或心跳逾時)，不遮蔽呼叫端自己之結果
    }

    let isHeld = () => {
        if (!isTaken) {
            return false
        }
        try {
            return readOwner(ownerFp).token === token
        }
        catch (err) {
            return false //鎖已消失或暫時讀不到: 無從確認即不視為持有
        }
    }

    //持有者行程是否確認已不存在: 只認明確之 false(此值決定是否奪走他人之鎖, 不以猜測放行); 其他值與拋錯皆視為仍在, 由心跳逾時判定
    let isDead = (pid) => {
        try {
            return isAlive(pid) === false
        }
        catch (err) {
            return false
        }
    }

    let judge = () => {
        try {
            let t
            let pid = 0
            let tok = ''
            try {
                let o = readOwner(ownerFp)
                pid = Number.isSafeInteger(o.pid) && o.pid > 0 ? o.pid : 0
                tok = typeof o.token === 'string' ? o.token : ''
            }
            catch (err) {} //owner尚未寫入、寫到一半或暫時讀不到：不取其中之pid與token
            try {
                t = fs.statSync(ownerFp).mtimeMs //owner檔在(含無法解析者)即以其修改時間(心跳)判定，免把長時間持有之活鎖誤判為殘留
            }
            catch (err) {
                t = fs.statSync(lockDir).mtimeMs //owner檔不在(剛建立而尚未寫入)：以鎖資料夾之修改時間判定；鎖已消失時拋錯，由外層回傳null
            }
            if ((pid && isDead(pid)) || now() - t > staleMs) {
                return { token: tok }
            }
            return null
        }
        catch (err) {
            return null //鎖已消失，由呼叫端之迴圈重試取鎖
        }
    }

    let reclaim = (judged) => {
        let tomb = `${lockDir}.stale-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
        try {
            fs.renameSync(lockDir, tomb)
        }
        catch (err) {
            return false //他人已回收或釋放，或Windows上暫時被占用：由呼叫端之迴圈重試
        }
        let tok = ''
        try {
            let o = readOwner(path.join(tomb, 'owner.json'))
            tok = typeof o.token === 'string' ? o.token : ''
        }
        catch (err) {}
        let want = judged && typeof judged.token === 'string' ? judged.token : ''
        if (tok !== want) {
            try {
                fs.renameSync(tomb, lockDir)
                return false
            }
            catch (err) {} //已有更新之鎖：放棄改回，刪除所搬走者
        }
        try {
            rm(tomb)
        }
        catch (err) {}
        return true
    }

    return { tryLock, release, judge, reclaim, isHeld, lockDir: lockDirIn, ownerFp: path.join(lockDirIn, 'owner.json') }
}


export default createDirLock
