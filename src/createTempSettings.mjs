import fs from 'fs'
import path from 'path'
import JSON5 from 'json5'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsReadText from 'wsemi/src/fsReadText.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'


let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)


//檔名之序號: 同一行程內全部產生器共用(各自自 0 起算時, 共用 tmpDir 與 prefix 之兩個產生器會得到同名檔)
let seq = 0


//讀基底設定檔; 訊息皆固定, 不含路徑與檔案內容(原生讀檔錯誤帶完整路徑, JSON5 之錯誤帶內容之字元): 讀不到者帶原錯誤之 code, 不是 JSON5 者帶其列與欄
function readBase(fp) {
    let text = chkFsResult(fsReadText(fp), 'genTempSettings: failed to read the file of opt.basePath')
    let base
    let pos = {}
    try {
        base = JSON5.parse(text)
    }
    catch (err) {
        pos = { lineNumber: err.lineNumber, columnNumber: err.columnNumber }
    }
    if (!isPlainObj(base)) {
        throw Object.assign(new Error('genTempSettings: invalid opt.basePath: must be a JSON5 file containing an object'), pos)
    }
    return base
}


/**
 * 建立臨時設定檔之產生器：以基底設定(JSON5)淺合併overrides後寫出純JSON，供e2e以不同設定重啟後端
 *
 * 落點須為測試中介資料目錄(例如test/_tmp，gitignore)，絕不可為AI暫存區./tmp(隨時被整個清除，後端讀不到設定即假失敗)。
 * 檔名為`settings-e2e-<pid>-<序號>.json`，序號由同一行程內之全部產生器共用，並以獨占方式建立(同名檔已存在者不覆寫，取下一號)，故多個產生器可共用同一個tmpDir；
 * cleanupTempSettings逐一刪除本產生器建立之檔案(不動其他產生器與他人之檔)，目錄空了再刪目錄。
 * forbiddenKeys內之鍵不可覆寫(例如測試實例固定之port與log目錄)，覆寫即拋錯；陣列於建立時複製，其後改動傳入之陣列不影響保護
 * genTempSettings(overrides)之overrides須為一般物件(未給為{})，其他(null、字串、陣列、類別實例等)拋錯；只看其自有屬性。基底設定檔之內容亦須為物件，否則拋錯。皆先於任何寫入。
 * 基底設定檔讀不到(不存在、被占用等)或內容不合者以固定訊息拋錯，不含路徑與檔案內容：前者帶原錯誤之code(如ENOENT、EBUSY)，不是JSON5者帶lineNumber與columnNumber
 *
 * @param {Object} opt 輸入設定物件，須為一般物件(只讀其自有屬性)；非一般物件(含陣列、函數、類別實例、已撤銷之Proxy)因含嚴格鍵而拋錯`createTempSettings: invalid opt: must be a readable object`，先於任何寫入或刪除
 * @param {String} opt.basePath 輸入基底設定檔路徑字串(JSON5)，於每次產生時讀取；相對路徑以建立當時之工作目錄解析；必給，缺或非非空字串即拋錯
 * @param {String} opt.tmpDir 輸入臨時設定檔目錄字串，為寫入與刪除目標，相對路徑以建立當時之工作目錄解析(回傳之檔案路徑仍為所給目錄之原字串形式)，必給；缺即拋錯，給了而非非空字串或含NUL即拋錯(嚴格)
 * @param {Array} [opt.forbiddenKeys=[]] 輸入不可覆寫之鍵陣列(保護清單)，給了而非陣列即拋錯(嚴格，不得靜默退為不保護)，預設[]
 * @param {String} [opt.prefix='settings-e2e'] 輸入檔名前綴字串，須為單一檔名片段(不含路徑分隔字元等，同wsemi之chkPath之segment)，給了而無效即拋錯(嚴格，決定寫入與刪除之檔案)，預設'settings-e2e'
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{genTempSettings(overrides),cleanupTempSettings(),files()}
 * @example
 *
 * import createTempSettings from 'w-package-tools-e2e/src/createTempSettings.mjs'
 *
 * let { genTempSettings, cleanupTempSettings } = createTempSettings({ basePath: './settings.json', tmpDir: './test/_tmp' })
 * let p = genTempSettings({ allowUserRegistration: false })
 * //...以p重啟後端...
 * cleanupTempSettings()
 *
 */
function createTempSettings(opt = {}) {
    let rd = getOptReader('w-package-tools-e2e createTempSettings', opt)

    //嚴格鍵先讀: tmpDir、prefix決定寫入與刪除之檔案(給了而無效即拒), forbiddenKeys為保護清單(給了而無效即拒, 不得靜默退為不保護; 取複本); 非一般物件之opt亦拒, 先於任何寫入
    let tmpDir
    let forbiddenKeys
    let prefix
    try {
        tmpDir = rd.strictPath('tmpDir', undefined)
        forbiddenKeys = rd.strictArr('forbiddenKeys', [])
        prefix = rd.strictPath('prefix', 'settings-e2e', { segment: true })
    }
    catch (err) {
        throw new Error(`createTempSettings: ${err.message}`)
    }

    let basePath = rd('basePath', undefined, isestr, 'a non-empty string')
    if (!isestr(basePath)) {
        throw new Error('createTempSettings: invalid opt.basePath: must be a non-empty string')
    }
    if (!isestr(tmpDir)) {
        throw new Error('createTempSettings: invalid opt.tmpDir: must be a non-empty string')
    }
    //兩個路徑於建立當時定案: 其後切換工作目錄再產生或清除者, 仍讀寫原處; 回傳之路徑仍為所給目錄之原字串形式
    let baseAbs = path.resolve(basePath)
    let tmpAbs = path.resolve(tmpDir)
    let files = [] //檔名(位於 tmpDir)

    function genTempSettings(overrides = {}) {
        if (!isPlainObj(overrides)) {
            throw new Error('genTempSettings: invalid overrides: must be a plain object')
        }
        let ov = { ...overrides } //檢查與合併用同一份複本(自有可列舉鍵)
        if (forbiddenKeys.some((k) => hasOwn(ov, k))) {
            throw new Error('genTempSettings: invalid overrides: must be an object without the forbidden keys')
        }
        let base = readBase(baseAbs)
        let merged = { ...base, ...ov }
        if (!fs.existsSync(tmpAbs)) {
            fs.mkdirSync(tmpAbs, { recursive: true })
        }
        let text = JSON.stringify(merged, null, 2)
        for (;;) {
            let fn = `${prefix}-${process.pid}-${seq++}.json`
            try {
                fs.writeFileSync(path.join(tmpAbs, fn), text, { flag: 'wx' })
            }
            catch (err) {
                //同名檔已存在(前一個同 PID 之行程所留, 或本套件之另一份副本所寫): 不覆寫, 取下一號
                if (err.code === 'EEXIST') {
                    continue
                }
                throw err
            }
            files.push(fn)
            return path.join(tmpDir, fn)
        }
    }

    function cleanupTempSettings() {
        for (let fn of files) {
            try {
                fs.rmSync(path.join(tmpAbs, fn), { force: true })
            }
            catch (err) {}
        }
        files = []
        try {
            if (fs.existsSync(tmpAbs) && fs.readdirSync(tmpAbs).length === 0) {
                fs.rmdirSync(tmpAbs)
            }
        }
        catch (err) {}
    }

    return {
        genTempSettings,
        cleanupTempSettings,
        files: () => files.map((fn) => path.join(tmpDir, fn)),
    }
}


export default createTempSettings
