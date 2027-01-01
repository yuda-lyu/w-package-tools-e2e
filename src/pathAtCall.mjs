import path from 'path'


//相對路徑於呼叫當時定案(內部): 收下之路徑於檢測之後、任何等待之前轉為絕對路徑, 其後之讀寫(含方法、計時器、交給使用端函數與子行程者)只用該值, 呼叫端其後切換工作目錄不影響結果
//  回傳值與訊息仍用使用端所給之原字串, 只有實際存取用本值


//已為完整之絕對路徑者(Windows 須含磁碟代號或為 UNC; '/x' 仍依當下之磁碟, 不算)
let RE_FULL = process.platform === 'win32' ? /^(?:[A-Za-z]:[\\/]|[\\/]{2})/ : /^\//


//cwdAtCall, 呼叫當時之工作目錄; 取不到(工作目錄已被刪除)者為 undefined, 使只給絕對路徑者照常執行
export function cwdAtCall() {
    try {
        return process.cwd()
    }
    catch (err) {
        return undefined
    }
}


//pathAtCall, 相對路徑以 cwd(未給為當下之工作目錄)轉為絕對路徑; 已為完整絕對路徑者原字串交回(交給使用端函數時分隔字元不變);
//  非字串與空字串原樣交回(path.resolve('') 即工作目錄, 會使無效輸入變成有效), 由其後之讀寫照常失敗
function pathAtCall(p, cwd = cwdAtCall()) {
    if (typeof p !== 'string' || p === '' || RE_FULL.test(p)) {
        return p
    }
    return cwd === undefined ? path.resolve(p) : path.resolve(cwd, p)
}


export default pathAtCall
