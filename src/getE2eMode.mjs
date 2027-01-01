import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'


/**
 * 判定e2e執行模式：是否為標準圖產製(regen)、是否處於診斷環境、截圖是否採strict
 *
 * regen：命令列含`--baseline`或環境變數E2E_REGEN為'1'；diag：環境變數E2E_BARE或E2E_DIAG有值；strictCapture：環境變數E2E_STRICT_CAPTURE為'1'。
 * 診斷閘門：regen且diag時拋錯(診斷環境下絕不可寫入正式標準圖，否則把診斷態凍結為真理)，可以opt.guard=false關閉(僅供測試)
 * 收集模式閘門：regen且環境變數E2E_COLLECT為'1'時拋錯(收集模式只用於比對端，與產製互斥)，opt.guard=false同樣關閉；回傳物件不含收集模式欄位(由runBaselineCase/createBaselineCollector讀取)
 *
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(undefined、null視為未給，其餘非一般物件如陣列、函數、類別實例視為未給，不拋錯)，只讀其自有屬性，預設{}
 * @param {Array} [opt.argv=process.argv] 輸入命令列參數陣列，非陣列視為未給，預設process.argv
 * @param {Object} [opt.env=process.env] 輸入環境變數物件，非物件或為陣列視為未給，預設process.env
 * @param {Boolean} [opt.guard=true] 輸入是否啟用診斷閘門布林值，非布林視為未給(取預設true即啟用閘門)，預設true
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳模式物件{regen,diag,strictCapture}
 * @example
 *
 * import getE2eMode from 'w-package-tools-e2e/src/getE2eMode.mjs'
 *
 * let { regen } = getE2eMode()
 *
 */
function getE2eMode(opt = {}) {
    let rd = getOptReader('w-package-tools-e2e getE2eMode', opt)
    let argv = rd('argv', process.argv, Array.isArray, 'an array', 'process.argv')
    let env = rd('env', process.env, (v) => v !== null && typeof v === 'object' && !Array.isArray(v), 'an object', 'process.env')
    let guard = rd('guard', true, isbol, 'a boolean', 'true')
    let regen = argv.includes('--baseline') || env.E2E_REGEN === '1'
    let diag = !!(env.E2E_BARE || env.E2E_DIAG)
    let strictCapture = env.E2E_STRICT_CAPTURE === '1'
    if (guard && regen && diag) {
        throw new Error('拒絕在診斷 env (E2E_BARE / E2E_DIAG) 下寫入正式 baseline')
    }
    if (guard && regen && env.E2E_COLLECT === '1') {
        throw new Error('收集模式(E2E_COLLECT=1)只用於比對端，與產製模式(--baseline／E2E_REGEN)互斥')
    }
    return { regen, diag, strictCapture }
}


export default getE2eMode
