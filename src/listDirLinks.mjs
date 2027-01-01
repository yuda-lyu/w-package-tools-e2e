import fs from 'fs'
import path from 'path'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//dir 之目錄列舉中名為 name 之項目(Dirent); Windows 另以不分大小寫比對; 列舉不到(8.3短名等)或 dir 不可列舉時回 null
function findDirent(dir, name) {
    let ents
    try {
        ents = fs.readdirSync(dir, { withFileTypes: true })
    }
    catch (err) {
        return null
    }
    let hit = ents.find((d) => d.name === name)
    if (!hit && process.platform === 'win32') {
        let low = name.toLowerCase()
        hit = ents.find((d) => d.name.toLowerCase() === low)
    }
    return hit || null
}


/**
 * 判斷路徑本身(不跟進)是否為連結: 符號連結、Windows目錄連結junction，及lstat回報為資料夾之掛載點型目錄連結(指向磁碟區GUID路徑者)
 *
 * lstat認得者直接為true；lstat回報為資料夾者，以其上層目錄列舉之Dirent.isSymbolicLink()判定；上層列舉不到該名稱(8.3短名等)或上層不可列舉時，改以wsemi fsIsFolder(實際位置是否在原處)判定，此退路認不出指向同一上層資料夾內他項之掛載點型目錄連結。路徑不存在時拋錯(同fs.lstatSync)
 *
 * @param {String} p 輸入路徑字串，相對路徑以當下工作目錄解析
 * @returns {Boolean} 回傳判斷布林值
 */
export function isLinkPath(p) {
    let abs = path.resolve(p)
    let st = fs.lstatSync(abs)
    if (st.isSymbolicLink()) {
        return true
    }
    let up = path.dirname(abs)
    if (!st.isDirectory() || up === abs) { //磁碟根沒有上層, 不會是連結
        return false
    }
    let ent = findDirent(up, path.basename(abs))
    return ent ? ent.isSymbolicLink() : !fsIsFolder(abs)
}


/**
 * 以不跟進連結之方式遞迴列出目錄內之全部連結(符號連結、Windows目錄連結junction、掛載點型目錄連結)
 *
 * 逐項以目錄列舉(fs.readdirSync之withFileTypes)之Dirent.isSymbolicLink()判定，是連結即記錄且不往下走，故不會列到連結目標內部之連結(dir /AL /S會穿過junction，依其清單拆除會拆到目標內之連結)。
 * 不以fs.lstatSync判定：指向磁碟區GUID路徑之掛載點型目錄連結(\\?\Volume{...}\...)，lstat回報為資料夾而非連結，只有Dirent判為連結。Windows之Dirent把其他重剖析點亦判為連結。
 * 枚舉失敗(權限、路徑過長、目錄不存在)一律拋錯，不得視為沒有連結。root本身為連結時(以isLinkPath判定)只回傳該連結(rel為空字串)，不往下走
 *
 * @param {String} root 輸入根目錄字串，相對路徑以當下工作目錄解析
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，skip視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Function} [opt.skip=null] 輸入略過判斷函數(rel, abs)=>Boolean，rel為相對root之路徑(以/分隔)，回傳true者不記錄也不往下走(供略過不複製之路徑)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Array} 回傳連結陣列，依rel排序，元素為{path,rel,target}，path為絕對路徑，target為連結內容字串(讀取失敗為null，掛載點型目錄連結即讀不出)
 * @example
 *
 * import listDirLinks from 'w-package-tools-e2e/src/listDirLinks.mjs'
 *
 * let links = listDirLinks('./tmp/e2e-shards/inst0')
 * console.log(links.map((v) => v.rel))
 * // => ['w-web-perm/node_modules', 'w-web-perm/test/pics']
 *
 */
function listDirLinks(root, opt = {}) {
    if (typeof root !== 'string' || root === '') {
        throw new Error('listDirLinks: invalid root: must be a non-empty string')
    }
    //opt 須為一般物件(undefined、null 為未給; 非一般物件視為未給, 不拋錯)且只讀自有屬性; skip 給了而非函數取預設 null
    let skip = getOptReader('w-package-tools-e2e listDirLinks', opt)('skip', null, isfun, 'a function', 'null')
    let abs = path.resolve(root)
    let readTarget = (p) => {
        try {
            return fs.readlinkSync(p)
        }
        catch (err) {
            return null
        }
    }
    let out = []
    if (isLinkPath(abs)) {
        return [{ path: abs, rel: '', target: readTarget(abs) }]
    }
    let walk = (dir) => {
        for (let ent of fs.readdirSync(dir, { withFileTypes: true })) {
            let p = path.join(dir, ent.name)
            let rel = path.relative(abs, p).replace(/\\/g, '/')
            if (skip && skip(rel, p)) {
                continue
            }
            if (ent.isSymbolicLink()) {
                out.push({ path: p, rel, target: readTarget(p) })
            }
            else if (ent.isDirectory()) {
                walk(p)
            }
        }
    }
    walk(abs)
    return out.sort((a, b) => (a.rel < b.rel ? -1 : (a.rel > b.rel ? 1 : 0)))
}


export default listDirLinks
