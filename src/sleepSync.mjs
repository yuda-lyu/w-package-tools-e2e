import delay from 'wsemi/src/delay.mjs'


/**
 * 同步睡眠(exit/signal處理器內回驗用；該處不能使用setTimeout)
 *
 * 實際睡眠委由wsemi之delay(ms, { useSync: true })(同步模式，期間阻塞事件迴圈)；本函數之名稱與簽章不變，供既有呼叫端沿用。
 *
 * @param {Number} ms 輸入毫秒數，須為0至2147483647之數字(可帶小數)；非預期(未給、NaN、負數、Infinity、超過2147483647、非數字)視為未給而睡10毫秒，不報錯(改版前未給或NaN時會無限等待)
 * @returns {undefined} 無回傳
 * @example
 *
 * import sleepSync from 'w-package-tools-e2e/src/sleepSync.mjs'
 *
 * sleepSync(100)
 *
 */
function sleepSync(ms) {
    delay(ms, { useSync: true })
}


export default sleepSync
