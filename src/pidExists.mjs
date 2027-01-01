import getOptReader from 'wsemi/src/getOptReader.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isPidAlive from 'wsemi/src/isPidAlive.mjs'


/**
 * 同步判斷PID是否存在(exit/signal處理器內使用：事件迴圈不再推進，isChildAlive不會更新)
 *
 * 以kill(pid,0)探測：成功為存在、ESRCH為不存在、EPERM(無權限)與其他無法判定不存在之錯誤保守視為存在(不把活著之持有者誤判為已死而搶鎖)。PID回收只會造成誤報存在，不會誤殺。
 * pid須為1至2147483647之整數(或其十進位數字字串，去頭尾空白後轉為數值使用)，其餘(0、負數、小數、超出範圍、'0x10'、null、undefined、布林、陣列、物件、包裝物件、BigInt等)一律回傳false且不探測：
 * POSIX之kill(0, 0)作用於本行程群組、負值作用於行程群組，不得以Number()轉型放行。判定同wsemi之isPidAlive(未給opt.kill時即以它探測)。
 *
 * @param {Number|String} pid 輸入PID，須為1至2147483647之整數或其十進位數字字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件視為{})，預設{}
 * @param {Function} [opt.kill] 輸入kill函數(測試接縫)，格式為(pid, signal)=>any，非函數視為未給，預設process.kill
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否存在
 * @example
 *
 * import pidExists from 'w-package-tools-e2e/src/pidExists.mjs'
 *
 * console.log(pidExists(process.pid))
 * // => true
 *
 * console.log(pidExists(0), pidExists(null), pidExists(''))
 * // => false false false
 *
 */
function pidExists(pid, opt) {
    let rd = getOptReader('w-package-tools-e2e pidExists', opt)
    let kill = rd('kill', null, isfun, 'a function', 'process.kill')

    //未給kill: 交wsemi之isPidAlive(無效pid回傳false且不探測)
    if (kill === null) {
        return isPidAlive(pid)
    }

    //注入之kill: pid之有效判定與isPidAlive相同, 檢測之值即使用之值(K4)
    if (!iseint(pid, { use: 'int32', min: 1 })) {
        return false
    }
    try {
        kill(Number(pid), 0)
        return true
    }
    catch (err) {
        let code = null
        try {
            code = err.code
        }
        catch (e) {}
        return code !== 'ESRCH'
    }
}


export default pidExists
