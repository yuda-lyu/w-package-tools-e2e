import execProcessKillPid from 'wsemi/src/execProcessKillPid.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isChildAlive from './isChildAlive.mjs'


/**
 * 同步殺自建子行程之整棵行程樹；已結束或無PID者不下殺(其PID可能已被系統回收給無關行程)
 *
 * Windows(platform為'win32')預設(未給opt.exec)以wsemi之execProcessKillPid(useSync: true、returnDetail: true)連行程樹一併殺(絕對路徑之taskkill /T /F、隱藏視窗、逾時10秒；其依實際之process.platform判定，結果一律忽略)；
 * 給了opt.exec(測試替身)者維持以該函數同步執行`taskkill /F /T /PID <pid>`，偽造之PID不致進入真實之下殺。其他平台先殺行程群組，失敗再退回child.kill('SIGKILL')。
 * 同步：exit/SIGINT/SIGTERM處理器內非同步spawn不會被等待。是否真的結束由呼叫端回驗(waitChildExit或pidExists)。
 * 移植自w-web-task test/tools/harnessProc.mjs
 *
 * @param {ChildProcess} child 輸入自建子行程
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為{}；陣列、字串、函數、類別實例、Map、已撤銷之Proxy等非一般物件，各鍵視為未給而取預設，清理路徑不拋錯)，只讀其自有屬性，預設{}
 * @param {Function} [opt.exec] 輸入同步執行指令函數(測試替身)，格式為(cmd, { stdio, timeout, windowsHide })=>any，僅platform為'win32'時使用，未給(或非函數)時以wsemi之execProcessKillPid(useSync: true)下殺
 * @param {String} [opt.platform=process.platform] 輸入作業系統字串，預設process.platform
 * @param {Function} [opt.killGroup] 輸入殺行程群組函數，預設process.kill(-pid,'SIGKILL')
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Boolean} 回傳是否有下殺
 * @example
 *
 * import killOwnTree from 'w-package-tools-e2e/src/killOwnTree.mjs'
 *
 * killOwnTree(backendChild)
 *
 */
function killOwnTree(child, opt = {}) {
    //opt 須為一般物件(undefined、null 為未給; 非一般物件各鍵視為未給取預設, 不拋錯: 本函數用於清理路徑, 不得因參數而拋錯)且只讀自有屬性; 給了而無效之鍵取預設
    let rd = getOptReader('w-package-tools-e2e killOwnTree', opt)
    let exec = rd('exec', undefined, isfun, 'a function')
    let platform = rd('platform', process.platform, isestr, 'a non-empty string', 'process.platform')
    let killGroup = rd('killGroup', (pid) => process.kill(-pid, 'SIGKILL'), isfun, 'a function', 'process.kill(-pid, SIGKILL)')
    if (!child || !child.pid || !isChildAlive(child)) return false
    if (platform === 'win32') {
        try {
            if (isfun(exec)) {
                exec(`taskkill /F /T /PID ${child.pid}`, { stdio: 'ignore', timeout: 10000, windowsHide: true })
            }
            else {
                //同步模式(useSync: true)之新形式失敗即拋錯, 以 returnDetail 取明細物件(不拋於殺程序之成敗); 結果一律忽略, 失敗與否由呼叫端回驗
                execProcessKillPid(child.pid, { timeout: 10000, returnDetail: true, useSync: true })
            }
        }
        catch (e) {} //失敗與否一律由呼叫端回驗
        return true
    }
    try {
        killGroup(child.pid)
    }
    catch (e) {
        try {
            child.kill('SIGKILL')
        }
        catch (e2) {}
    }
    return true
}


export default killOwnTree
