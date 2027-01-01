import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
let isRef = (v) => v !== null && (typeof v === 'object' || typeof v === 'function')


/**
 * 註冊e2e收尾之兩條觸發來源與中斷備援：mocha root after(框架環境)、process之exit與中斷訊號
 *
 * 背景：spawn之子行程會拖住事件迴圈，process.on('exit')要等迴圈清空才觸發而形成互鎖，故框架環境須由root after主動收尾；
 * 直跑(非mocha，如--baseline產製)時globalThis.after不存在，由直跑主函式末尾顯式呼叫cleanup，exit與訊號處理器為備援。
 * 處理器內只能同步收尾(非同步spawn不會被等待)，故cleanup須為同步函數；teardown(可非同步，例如殺後回驗)只用於root after
 *
 * @param {Function} cleanup 輸入同步收尾函數
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Number} [opt.afterTimeoutMs=20000] 輸入root after之逾時毫秒數(0至2147483647)，非預期視為未給，預設20000
 * @param {Function} [opt.teardown=null] 輸入root after改呼叫之收尾函數(可回傳Promise)，非函數視為未給，預設null代表呼叫cleanup
 * @param {Object} [opt.signals={SIGINT:130,SIGTERM:143}] 輸入要處理之訊號與結束碼物件，非物件或為陣列視為未給，預設{SIGINT:130,SIGTERM:143}
 * @param {Object} [opt.proc=process] 輸入process物件(供測試注入)，非物件視為未給，預設process
 * @param {Object} [opt.globals=globalThis] 輸入全域物件(供測試注入)，非物件視為未給，預設globalThis
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{mochaAfter}，mochaAfter代表是否已註冊root after
 * @example
 *
 * import registerCleanupHooks from 'w-package-tools-e2e/src/registerCleanupHooks.mjs'
 *
 * registerCleanupHooks(cleanup, { afterTimeoutMs: 20000 })
 *
 */
function registerCleanupHooks(cleanup, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e registerCleanupHooks', opt)
    let afterTimeoutMs = rd.num('afterTimeoutMs', 20000, { use: 'timer' }, 'a number from 0 to 2147483647')
    let teardown = rd('teardown', null, isfun, 'a function', 'null')
    let signals = rd('signals', { SIGINT: 130, SIGTERM: 143 }, isObj, 'an object', '{ SIGINT: 130, SIGTERM: 143 }')
    let proc = rd('proc', process, isRef, 'an object', 'process')
    let globals = rd('globals', globalThis, isRef, 'an object', 'globalThis')

    let mochaAfter = false
    if (isfun(globals.after)) {
        globals.after(async function() {
            this.timeout(afterTimeoutMs)
            if (isfun(teardown)) {
                await teardown()
            }
            else {
                cleanup()
            }
        })
        mochaAfter = true
    }

    proc.on('exit', cleanup)
    for (let [sig, code] of Object.entries(signals)) {
        proc.on(sig, () => {
            cleanup()
            proc.exit(code)
        })
    }

    return { mochaAfter }
}


export default registerCleanupHooks
