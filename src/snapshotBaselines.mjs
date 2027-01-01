import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'


let isreg = (v) => Object.prototype.toString.call(v) === '[object RegExp]'


/**
 * 盤點標準圖目錄之快照：每個圖檔之相對路徑、sha256、位元組數與mtime
 *
 * 用途：重產或改動共用設施之前後各取一次，交diffBaselineSnapshots比對，機械化「產前記下既有圖mtime，產後回驗未變」
 * (已審過之圖被重產等於換掉真理，即使內容看起來一樣)。只讀檔，不改動任何檔案。
 * 相對路徑一律以/分隔(跨平台可比)；目錄不存在時回傳空物件
 *
 * @param {String} dir 輸入標準圖根目錄字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {RegExp} [opt.pattern=/\.png$/i] 輸入納入之檔名樣式，非RegExp視為未給，預設/\.png$/i；帶g或y旗標者以去除該兩旗標之複本比對，不改動傳入之物件(含lastIndex)
 * @param {Boolean} [opt.recursive=true] 輸入是否遞迴子目錄布林值，非布林視為未給，預設true
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件，鍵為相對路徑，值為{sha256,size,mtimeMs}
 * @example
 *
 * import snapshotBaselines from 'w-package-tools-e2e/src/snapshotBaselines.mjs'
 *
 * let before = snapshotBaselines('./test/pics')
 * //...重產或改動...
 * let after = snapshotBaselines('./test/pics')
 *
 */
function snapshotBaselines(dir, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e snapshotBaselines', opt)
    let patternOpt = rd('pattern', /\.png$/i, isreg, 'a RegExp', '/\\.png$/i')
    let pattern = new RegExp(patternOpt.source, patternOpt.flags.replace(/[gy]/g, '')) //去除 g、y 旗標之複本(有狀態之 lastIndex 會使交替之檔漏列), 不改動使用端之正則
    let recursive = rd('recursive', true, isbol, 'a boolean', 'true')
    let out = {}
    if (!fs.existsSync(dir)) {
        return out
    }
    let walk = (d) => {
        let ents = fs.readdirSync(d, { withFileTypes: true })
        for (let e of ents) {
            let p = path.join(d, e.name)
            if (e.isDirectory()) {
                if (recursive) {
                    walk(p)
                }
                continue
            }
            if (!pattern.test(e.name)) {
                continue
            }
            let buf = fs.readFileSync(p)
            let st = fs.statSync(p)
            let rel = path.relative(dir, p).split(path.sep).join('/')
            out[rel] = {
                sha256: crypto.createHash('sha256').update(buf).digest('hex'),
                size: st.size,
                mtimeMs: st.mtimeMs,
            }
        }
    }
    walk(dir)
    return out
}


export default snapshotBaselines
