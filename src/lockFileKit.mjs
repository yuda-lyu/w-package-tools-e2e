import fs from 'fs'
import path from 'path'
import fsReadText from 'wsemi/src/fsReadText.mjs'
import genTmpFilePath from 'wsemi/src/genTmpFilePath.mjs'


/**
 * 鎖檔之內容是否仍為自己所寫者：檔案讀得到且內容與所給文字完全相同；已不存在、讀不到(被獨占開啟、無權限、該名稱為資料夾)或內容不同皆回傳false，不拋錯
 *
 * 本套件內部共用(runShardedE2e之鎖檔與接手守衛、reserveE2ePorts之回收守衛)，不屬對外介面；鎖檔可能已被判為殘留而由他行程接手，更新與釋放之前皆須先核對
 *
 * @param {String} fp 輸入鎖檔路徑字串
 * @param {String} text 輸入自己最後寫入之鎖檔內容字串
 * @returns {Boolean} 回傳判斷布林值
 * @example
 *
 * import fs from 'fs'
 * import { isOwnLockFile } from './lockFileKit.mjs'
 *
 * fs.writeFileSync('./a.lock', 'me')
 * isOwnLockFile('./a.lock', 'me') //true
 * isOwnLockFile('./a.lock', 'other') //false
 *
 */
export function isOwnLockFile(fp, text) {
    return fsReadText(fp).success === text
}


/**
 * 釋放鎖檔並回報結果：內容仍為自己所寫者才刪除，供須分辨「非自己之鎖」與「自己之鎖而刪除失敗」之呼叫端使用；皆不拋錯
 *
 * @param {String} fp 輸入鎖檔路徑字串
 * @param {String} text 輸入自己最後寫入之鎖檔內容字串
 * @returns {Object} 回傳物件{isOwn,removed,code}，isOwn為內容是否仍為自己所寫(同isOwnLockFile)，removed為是否由本呼叫刪除，code為刪除失敗之系統錯誤碼字串(無權限、被占用等；無錯誤碼者為'UNKNOWN')，未失敗為''
 * @example
 *
 * import fs from 'fs'
 * import { releaseOwnLockFile } from './lockFileKit.mjs'
 *
 * fs.writeFileSync('./a.lock', 'me')
 * releaseOwnLockFile('./a.lock', 'other') //{ isOwn: false, removed: false, code: '' }, 檔案仍在
 * releaseOwnLockFile('./a.lock', 'me') //{ isOwn: true, removed: true, code: '' }, 檔案已刪除
 *
 */
export function releaseOwnLockFile(fp, text) {
    if (!isOwnLockFile(fp, text)) {
        return { isOwn: false, removed: false, code: '' }
    }
    try {
        fs.rmSync(fp, { force: true })
    }
    catch (err) {
        return { isOwn: true, removed: false, code: String((err && err.code) || 'UNKNOWN') }
    }
    return { isOwn: true, removed: true, code: '' }
}


/**
 * 釋放鎖檔：內容仍為自己所寫者才刪除，其餘(已由他行程接手、讀不到、已不存在)不刪；刪不掉(被他程式開啟而不允許刪除、無權限)者留在原處，待持有者結束後依殘留判定接手。皆不拋錯
 *
 * 讀取與刪除之間仍有極短空隙：恰於其間由他行程接手者，刪到的仍是他人之鎖(檔案系統無「內容相同才刪除」之單一操作)
 *
 * @param {String} fp 輸入鎖檔路徑字串
 * @param {String} text 輸入自己最後寫入之鎖檔內容字串
 * @returns {Boolean} 回傳是否由本呼叫刪除布林值
 * @example
 *
 * import fs from 'fs'
 * import { removeOwnLockFile } from './lockFileKit.mjs'
 *
 * fs.writeFileSync('./a.lock', 'me')
 * removeOwnLockFile('./a.lock', 'other') //false, 檔案仍在
 * removeOwnLockFile('./a.lock', 'me') //true, 檔案已刪除
 *
 */
export function removeOwnLockFile(fp, text) {
    return releaseOwnLockFile(fp, text).removed
}


/**
 * 清除逾時之守衛檔：最後修改距今超過ageMs者才清除，未逾時、已不存在者不動
 *
 * 判定與清除之間，他行程可能已清掉舊守衛並建立新守衛，逕依路徑刪除會刪到新守衛而使兩個行程都以為取得；故先改名移到同資料夾之唯一暫存名，再看移走之檔是否仍為逾時者，不是者即為他行程之新守衛，以排他方式放回原處。
 * 移走與放回之間原名短暫不存在：恰於其間又有第三個行程建立守衛者，放回不成，該新守衛即遺失；持有者恰於其間釋放者，放回之守衛留待逾時後清除
 *
 * @param {String} fp 輸入守衛檔路徑字串
 * @param {Number} ageMs 輸入逾時毫秒數
 * @returns {Boolean} 回傳是否由本呼叫清除布林值；他行程先清除者、他行程之新守衛已放回者為false。取狀態、改名或刪除不成(無權限、被占用)者拋出系統錯誤，不為檔案者(資料夾)不移動而由刪除拋錯
 * @example
 *
 * import fs from 'fs'
 * import { removeExpiredLockFile } from './lockFileKit.mjs'
 *
 * fs.writeFileSync('./a.lock', 'me')
 * removeExpiredLockFile('./a.lock', 60000) //false, 未逾時, 檔案仍在
 * fs.utimesSync('./a.lock', 0, 0)
 * removeExpiredLockFile('./a.lock', 60000) //true, 檔案已刪除
 *
 */
export function removeExpiredLockFile(fp, ageMs) {
    let expiredOf = (p) => {
        let st = fs.statSync(p, { throwIfNoEntry: false })
        return st && Date.now() - st.mtimeMs > ageMs ? st : null
    }
    let st = expiredOf(fp)
    if (st === null) {
        return false
    }
    if (!st.isFile()) {
        fs.rmSync(fp, { force: true })
        return true
    }
    let fpGone = genTmpFilePath('stale', { fd: path.dirname(fp), prefix: `${path.basename(fp)}.` })
    try {
        fs.renameSync(fp, fpGone)
    }
    catch (err) {
        if (err.code === 'ENOENT') {
            return false
        }
        throw err
    }
    let isExpired = expiredOf(fpGone) !== null
    if (!isExpired) {
        try {
            fs.copyFileSync(fpGone, fp, fs.constants.COPYFILE_EXCL)
        }
        catch (err) {} //原名已由第三個行程建立: 不覆蓋
    }
    fs.rmSync(fpGone, { force: true })
    return isExpired
}
