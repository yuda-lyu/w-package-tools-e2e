import fs from 'fs'
import fsReadText from 'wsemi/src/fsReadText.mjs'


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
