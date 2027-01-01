import getOptReader from 'wsemi/src/getOptReader.mjs'
import isfun from 'wsemi/src/isfun.mjs'


let isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)


/**
 * 「每步兩張」之單步：操作前框住將被操作之元素整顆 → 執行操作 → 等反應就緒 → 框住有反應之內容
 *
 * 依全域技能 role-coder-for-test-e2e §7.1(每個操作步驟兩張、兩張皆須有框)與 §7.2(先決定反應是什麼再決定框什麼)。
 * 相鄰兼任(§7.3-1 相鄰兩物取聯集為一框)：前一步之反應與本步之目標相鄰時，前一步之後圖即本步之前圖——
 * 此時呼叫端傳 before:null 表示不另拍；before 不可省略(undefined 即拋錯)，強制每一步明確決定是否兼任。
 * 泛化自 w-web-perm 之 setDialogModeWithShots／openChipsAllWithShots／setChipsAllModeWithShots 與 w-web-sso tokens 之 capturePermsChangeSave。
 *
 * @param {Page} page 輸入Playwright之Page
 * @param {Object} opt 輸入設定物件，須為一般物件(非一般物件如陣列、函數、類別實例視為各鍵未給，故必給之capture等缺而拋錯)，只讀其自有屬性
 * @param {Function} opt.capture 輸入框圖截圖函數(page,target,opt)=>Promise<Buffer>，通常為專案之captureStableWithBox(已帶settle與strict組態)，必給，非函數即拋錯
 * @param {*} opt.before 輸入操作前之框選目標(選擇器、Locator、矩形或其陣列)；null代表由前一步之後圖兼任、不另拍；必給(undefined即拋錯)
 * @param {Function} opt.act 輸入執行操作之函數async()=>{}(真滑鼠／鍵盤，技能 §4)，必給，非函數即拋錯
 * @param {Function} [opt.ready=null] 輸入等待反應就緒之函數async()=>{}(偵測driven，技能 §4.4)，非函數視為未給，預設null
 * @param {*} opt.after 輸入操作後之框選目標；為函數時於ready之後呼叫取得(目標於操作後才出現者)；必給(undefined與null即拋錯)
 * @param {Object} [opt.beforeOpt={}] 輸入操作前截圖之設定物件(透傳capture)，非物件或為陣列視為未給，預設{}
 * @param {Object} [opt.afterOpt={}] 輸入操作後截圖之設定物件(透傳capture)，非物件或為陣列視為未給，預設{}
 * @param {Boolean} [opt.debug=false] 輸入是否於opt.ready、opt.beforeOpt、opt.afterOpt無效而改用預設時輸出警告布林值，須恰為true才生效(警告不含傳入之值，同一鍵同一原因於同一行程只警告一次)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Promise} 回傳Promise，resolve回傳{before,after}，before為Buffer或null(兼任)，after為Buffer
 * @example
 *
 * import stepShots from 'w-package-tools-e2e/src/stepShots.mjs'
 *
 * let s = await stepShots(page, {
 *     capture: captureStableWithBox,
 *     before: saveBtnLoc(page),
 *     act: () => saveBtnLoc(page).click(),
 *     ready: () => waitCheckYes(page),
 *     after: '.w-checkyes-panel',
 * })
 * shots['E2E-003-5-click-save'] = s.before
 * shots['E2E-003-6-save-success-modal'] = s.after
 *
 */
async function stepShots(page, opt = {}) {
    let rd = getOptReader('w-package-tools-e2e stepShots', opt)
    let capture = rd.read('capture')
    let before = rd.read('before') //null為「由前一步之後圖兼任」之有意義值, 與未給(undefined)不同, 故取原值
    let act = rd.read('act')
    let ready = rd('ready', null, isfun, 'a function', 'null')
    let after = rd.read('after')
    let beforeOpt = rd('beforeOpt', {}, isObj, 'an object', '{}')
    let afterOpt = rd('afterOpt', {}, isObj, 'an object', '{}')
    if (!isfun(capture)) {
        throw new Error('stepShots: invalid opt.capture: must be a function')
    }
    if (!isfun(act)) {
        throw new Error('stepShots: invalid opt.act: must be a function')
    }
    if (before === undefined) {
        throw new Error('stepShots: invalid opt.before: must be a target or null')
    }
    if (after === undefined || after === null) {
        throw new Error('stepShots: invalid opt.after: must be a target or a function returning a target')
    }
    let bufBefore = before === null ? null : await capture(page, before, beforeOpt)
    await act()
    if (ready) {
        await ready()
    }
    let target = isfun(after) ? await after() : after
    let bufAfter = await capture(page, target, afterOpt)
    return { before: bufBefore, after: bufAfter }
}


export default stepShots
