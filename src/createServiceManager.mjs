import delay from 'wsemi/src/delay.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getTrace from 'wsemi/src/getTrace.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import probeHttp from './probeHttp.mjs'
import killOwnTree from './killOwnTree.mjs'
import killPortListeners from './killPortListeners.mjs'
import resolveE2ePort from './resolveE2ePort.mjs'
import isChildAlive from './isChildAlive.mjs'
import { getActiveE2ePortReservation } from './reserveE2ePorts.mjs'
import { describePortOwners, judgePortOwner } from './reapShardProcesses.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//就緒後核對與 restart 查監聽者: 查詢失敗或對方片刻後就離開(他人之 portfinder 試綁定、舊實例結束中)時先重試
let OWNER_TRIES = 3

//setTimeout 之上限(超過會立即以 1 毫秒觸發)
let TIMER_MAX = 2147483647

//注入接縫 opt.sleep 之預設(測試以假之等待函數替換): wsemi delay(超過計時上限或非數字之毫秒數取 10 毫秒, 不被計時器改為 1 毫秒)
let defaultSleep = (ms) => delay(ms)

//物件型值(非 null 且 typeof 為 object; env 之判定同 resolveE2ePort, reservation 為 reserveE2ePorts 回傳之物件)
let isObj = (v) => v !== null && typeof v === 'object'


//加不可列舉屬性(以 o.x 或解構取用; Object.keys、JSON、展開皆不含, 物件形狀同 1.0.10)
function withHidden(o, key, value) {
    Object.defineProperty(o, key, { value, enumerable: false, writable: true, configurable: true })
    return o
}


//spawn／beforeSpawn 之參數物件附實際埠(不可列舉)
function withPort(o, port) {
    return withHidden(o, 'port', port)
}


/**
 * 建立e2e服務生命週期管理器(沿用政策reuse)：port已有服務即沿用(不spawn也不負責關)，沒有才spawn並等就緒；只殺自己spawn的
 *
 * startServersOnce：依services順序逐一處理；每個服務各自一個一次性狀態(進行中之呼叫共用同一個promise)。
 * 失敗語意failureMode：'once'(預設，不重試：首次呼叫拋出原錯，其後與並發之呼叫亦拋錯——err.code為'E2E_START_FAILED'、err.service為服務名、err.cause為首次之原錯，訊息含首次錯誤之訊息，不吞錯、不補起其後之服務)或'sticky'(之後之呼叫持續拋出同一錯誤，直到cleanup)。兩者皆於cleanup後重置；only指定之他服務不受已失敗者影響。
 * restart：有自建行程者先同步殺整棵樹並等port釋放(有上限)；等不到釋放、或無自建行程而port被佔用者，killForeignOnRestart為true才以killPortListeners殺監聽者
 * (只可用於該port專屬本專案且已於專案映射表明文登錄之情形)，否則拋錯(自建殺後仍被佔者只記錄並繼續，由其後之就緒核對把關)；監聽者查詢失敗時先重試，仍查不到即拋錯，不續行；之後以args與env(與process.env淺合併，只作用於本次)spawn並等就緒。restart不改變一次性狀態。
 * 就緒核對：自建之服務(startServersOnce確定要spawn者與restart)於就緒探測通過後，確認該埠之監聽者全為spawn回傳之行程或其存活子孫；就緒探測只知道埠有回應，不知道是誰回應(偵測與綁定之間被占走、vue-cli之--port只是起點而靜默改埠，都會把占用者當成已就緒)。
 * 不符即終止自建之服務並拋錯(err.code為'E2E_PORT_NOT_OWN')，寫明埠與占用者，不下殺占用者；查詢失敗先重試，仍查不到同樣拋錯(err.code為'E2E_PORT_OWNER_UNKNOWN')，不當成自己人。沿用既有服務(port已有回應而未spawn)不核對。launcher先結束、真正服務由孫行程接手之寫法無法判定，須改為直接spawn服務，或以opt.verifyOwner自行確認。
 * 服務可給beforeSpawn掛鉤(async({phase,args,env,hookArg}))：每次spawn之前呼叫並等待，phase為'start'(startServersOnce確定要spawn時)或'restart'，
 * hookArg為restart之opt.hookArg(例如{reseed:true})；用於須在服務啟動前完成之前置(例如資料庫須在後端開啟前重建)。
 * cleanup：同步(exit與訊號處理器內非同步不會被等待)；依services反序殺自建行程、重置所有一次性狀態(使之後之startServersOnce重新偵測)、呼叫onCleanup。
 * cleanup之後，先前進行中(含排隊中)之startServersOnce與restart不再起任何行程：起行程前後與每次等待後各檢查一次，已收尾者結束剛起之行程並拋錯(err.code為'E2E_CLEANED_UP'、err.service為服務名)；cleanup之後才呼叫者照常執行。
 * 同一服務之啟動與重啟依呼叫順序逐一執行(並發之restart不會同時各起一個行程)，前一次失敗不影響後一次；故beforeSpawn內不得等待同一服務之另一次啟動或重啟。
 * 自建之服務於就緒前失敗(就緒逾時、探測拋錯、核對不符)即終止該行程再拋錯，不留待cleanup；自給之killTree於此時拋錯者保留該行程之紀錄(仍拋就緒失敗之原錯)，由其後之cleanup、restart或首次之startServersOnce再終止一次。
 * 剛終止之自建行程可能片刻才放開埠：無自建行程而port有回應者，restart(及已導入reserveE2ePorts之startServersOnce)先等一次(上限portReleaseTimeoutMs)，仍有回應才視為被佔用。
 * 另有政策own(只用自建實例、port被佔即報錯、跨行程互斥)未於本版提供，參考w-web-task之test/tools/harnessLifecycle.mjs
 * 埠位移(多開臨時實例)：services[].port為基準埠，實際埠＝resolveE2ePort(基準埠)(環境變數E2E_PORT_OFFSET，未設為0即原值)；
 * 探測、就緒逾時與日誌、killListeners皆用實際埠；spawn與beforeSpawn之參數物件另帶port(實際埠；不可列舉屬性，以解構或o.port取用，物件之鍵集合同前版)，專案以之啟動服務(命令列參數或環境變數)；
 * url給字串者其埠(含協定預設埠80/443)須等於基準埠(位移時改為實際埠，不等即拋錯，免探測到他實例)，給函數(port)=>網址者以實際埠呼叫；portOf(name)回傳實際埠(不可列舉屬性)
 * 已導入reserveE2ePorts(本行程有保留)時另有：①埠於保留後被他人占用不沿用，拋錯寫明占用者(本行程所起而剛收回者，先等其放開埠，上限portReleaseTimeoutMs，仍有回應者才視為他人)；②restart要殺非自建之監聽者時，只殺身分已確認屬本實例者(reservation.killOwnListeners)，其餘拋錯寫明占用者；③服務於就緒前結束即拋錯，不等到逾時；④就緒逾時之訊息寫明該埠之占用者。就緒後把服務行程記入預約(noteOwn)，供下次開跑依身分清除殘留
 *
 * 設定物件opt須為一般物件(原型為Object.prototype或null，只讀其自有屬性、每鍵只讀一次)；非一般物件(陣列、函數、類別實例等)視為未給，因必給之opt.services缺而拋錯。
 * 各鍵給了而無效者視為未給、改用預設(不報錯；opt.debug為true時另輸出不含值之警告)，例外為services、failureMode、killTree、killListeners、reservation(決定失敗語意與下殺之執行者、範圍)：給了而無效(含存取器讀取拋錯)即拋錯，訊息為createServiceManager: invalid opt.<鍵>: must be <種類>。
 *
 * @param {Object} opt 輸入設定物件
 * @param {Array} opt.services 輸入服務陣列，每個為{name,port,spawn({args,env,port})=>ChildProcess,readyTimeoutMs,url,startNote,beforeSpawn}，port為基準埠，readyTimeoutMs預設30000(0為只探測一次，不通即拋錯)，url預設http://<host>:<實際埠>/(可為字串或函數(port)=>網址)，beforeSpawn可省略；必給且須為非空陣列
 * @param {String} [opt.host='127.0.0.1'] 輸入主機字串，預設'127.0.0.1'；非非空字串視為未給
 * @param {Object} [opt.env=process.env] 輸入讀取埠位移(E2E_PORT_OFFSET)之環境變數物件，預設process.env；spawn之env仍為process.env；非物件視為未給
 * @param {Function} [opt.probe] 輸入就緒探測函數async(svc)=>Boolean，預設probeHttp(svc.url,{timeoutMs:1500})(任何HTTP回應即就緒)；非函數視為未給。須回傳布林值(或其Promise)：恰為true才視為有服務回應，回傳布林以外者(漏寫return之undefined、回應物件、字串、數字等)即拋錯，不以真假值推定
 * @param {Number} [opt.pollMs=500] 輸入就緒輪詢間隔毫秒數(1至2147483647之數字或十進位數字字串)，超界或非預期之輸入視為未給，預設500
 * @param {String} [opt.failureMode='once'] 輸入啟動失敗後之語意字串，'once'或'sticky'，預設'once'；給了而非此二值即拋錯
 * @param {Boolean} [opt.killForeignOnRestart=false] 輸入restart時可否殺非自建之port監聽者布林值，預設false；非布林值視為未給(不殺)
 * @param {Number} [opt.portReleaseTimeoutMs=5000] 輸入等待port釋放之上限毫秒數(0以上之數字或十進位數字字串，0為只探測一次)，預設5000；非預期之輸入視為未給
 * @param {Number} [opt.portReleasePollMs=200] 輸入等待port釋放之輪詢間隔毫秒數(1至2147483647)，超界或非預期之輸入視為未給，預設200
 * @param {Function} [opt.killTree=killOwnTree] 輸入同步殺自建行程樹函數(child)，預設killOwnTree；給了而非函數即拋錯
 * @param {Function} [opt.killListeners=killPortListeners] 輸入同步殺port監聽者函數(port)=>{pids,killed}，預設killPortListeners；給了而非函數即拋錯
 * @param {Function} [opt.sleep] 輸入等待函數async(ms)，預設setTimeout；非函數視為未給
 * @param {Object} [opt.reservation] 輸入reserveE2ePorts之回傳物件，預設本行程寫入環境變數之保留(沒有即視同未導入)；給了而非物件即拋錯
 * @param {Function} [opt.exec] 輸入同步執行子指令函數(與child_process.spawnSync同形)，用於就緒核對與查占用者，預設為不經shell、隱藏視窗之spawnSync；非函數視為未給
 * @param {Number} [opt.ownerRetryMs=1000] 輸入就緒核對與restart查監聽者之重試間隔毫秒數(0至2147483647)，超界或非預期之輸入視為未給，預設1000(共試3次)
 * @param {Function} [opt.verifyOwner] 輸入就緒核對函數async(svc,child)，確認不符時自行拋錯，預設為核對監聽者行程鏈；只用於單元測試之假行程，或確實無法以行程鏈判定之服務(須自行確認身分)；非函數視為未給
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，傳入凍結之事件物件{ type, ... }，type為'owner-check'(就緒核對一次；service、port、attempt、result、owners)、'restart-query'(restart查監聽者一次；service、port、attempt、ok)、'own-noted'(已導入reserveE2ePorts時，服務就緒後之noteOwn取樣完成，ok為該服務行程是否已記入預約檔；service、port、pid、ok、attempts、reason，reason同reservation.noteOwn之結果；不阻塞服務就緒，事件於其後非同步發出)，預設null；非函數視為未給
 * @param {Function} [opt.onCleanup=null] 輸入cleanup末尾之同步回呼(例如刪臨時設定檔)，預設null；非函數視為未給
 * @param {Function} [opt.log=console.log] 輸入輸出函數，預設console.log；非函數視為未給
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵無效時輸出警告布林值，須恰為true才生效(警告不含傳入之值)，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數(msg, { fn, reason, key })=>{}，未給則用console.warn，預設null
 * @returns {Object} 回傳物件{startServersOnce({only}),restart(name,{args,env,hookArg}),cleanup(),state(name),portOf(name)}
 * @example
 *
 * import { spawn } from 'child_process'
 * import createServiceManager from 'w-package-tools-e2e/src/createServiceManager.mjs'
 *
 * let sm = createServiceManager({
 *     services: [
 *         { name: 'backend', port: 11007, readyTimeoutMs: 30000, spawn: ({ args, env }) => spawn('node', ['srv.mjs', ...args], { stdio: 'ignore', env, windowsHide: true }) },
 *         { name: 'frontend', port: 8080, readyTimeoutMs: 90000, spawn: () => spawn('npm', ['run', 'serve'], { stdio: 'ignore', shell: true, windowsHide: true }) },
 *     ],
 * })
 * await sm.startServersOnce()
 * await sm.restart('backend', { args: ['./test/_tmp/settings-e2e.json'] })
 * sm.cleanup()
 *
 */
function createServiceManager(opt = {}) {
    //opt: undefined、null 為未給, 非一般物件視為未給(V4); 各鍵只讀自有屬性、只讀一次(V11)
    //  給了而無效之鍵視為未給, 改用預設(K3); 例外為 services(必給)、failureMode(決定失敗語意)、killTree、killListeners、reservation(決定下殺之執行者與範圍): 給了而無效即拋錯
    let rd = getOptReader('w-package-tools-e2e createServiceManager', opt, {
        keys: ['services', 'host', 'env', 'probe', 'pollMs', 'failureMode', 'killForeignOnRestart', 'portReleaseTimeoutMs', 'portReleasePollMs', 'killTree', 'killListeners', 'sleep', 'onCleanup', 'log', 'reservation', 'exec', 'ownerRetryMs', 'verifyOwner', 'onTrace'],
    })
    //K3 例外鍵之嚴格讀取: 給了而無效(含存取器讀取拋錯)拋 'createServiceManager: invalid opt.<鍵>: must be <種類>';
    //  opt 給了而非一般物件(V4)者一律已由必給之 services 先拒(其後才呼叫本函數, 'invalid opt: must be a readable object' 不會出現)
    let strict = (key, def, check, desc) => {
        try {
            return rd.strict(key, def, check, desc)
        }
        catch (err) {
            throw new Error(`createServiceManager: ${err.message}`)
        }
    }
    let services = rd.read('services')
    let host = rd('host', '127.0.0.1', isestr, 'a non-empty string', '127.0.0.1')
    let env = rd('env', process.env, isObj, 'an object', 'process.env')
    let probe = rd('probe', null, isfun, 'a function', 'probeHttp')
    //計時毫秒: 數字或其十進位數字字串(轉換一次, K4), 不超過 2147483647(超過者交給計時器會被改為 1 毫秒而空轉); 超界、非數字者視為未給
    let pollMs = rd.num('pollMs', 500, { min: 1, max: TIMER_MAX }, 'a number from 1 to 2147483647')
    let portReleasePollMs = rd.num('portReleasePollMs', 200, { min: 1, max: TIMER_MAX }, 'a number from 1 to 2147483647')
    let ownerRetryMs = rd.num('ownerRetryMs', 1000, { min: 0, max: TIMER_MAX }, 'a number from 0 to 2147483647')
    //等待上限毫秒(與現在時刻相減比較, 非計時器): 非負數字或其十進位數字字串
    let portReleaseTimeoutMs = rd.num('portReleaseTimeoutMs', 5000, { min: 0 }, 'a non-negative number')
    let killForeignOnRestart = rd('killForeignOnRestart', false, isbol, 'a boolean', 'false')
    let sleep = rd('sleep', defaultSleep, isfun, 'a function', 'the built-in sleep')
    let onCleanup = rd('onCleanup', null, isfun, 'a function', 'null')
    let log = rd('log', console.log, isfun, 'a function', 'console.log')
    let exec = rd('exec', undefined, isfun, 'a function', 'the built-in spawnSync')
    let verifyOwner = rd('verifyOwner', null, isfun, 'a function', 'the built-in owner check')
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })
    if (!Array.isArray(services) || services.length === 0) {
        throw new Error('createServiceManager: invalid opt.services: must be a non-empty array')
    }
    let failureMode = strict('failureMode', 'once', (v) => v === 'once' || v === 'sticky', 'one of once, sticky')
    let killTree = strict('killTree', killOwnTree, isfun, 'a function')
    let killListeners = strict('killListeners', killPortListeners, isfun, 'a function')
    let reservation = strict('reservation', null, isObj, 'an object')
    let resOf = () => reservation || getActiveE2ePortReservation()
    let ownersOf = (port) => describePortOwners(port, { exec })
    //埠位移: port 改為實際埠(未位移時原值); url 依實際埠組成(給字串者只在位移時改埠)
    let svcs = services.map((s) => {
        let port = s.port ? resolveE2ePort(s.port, { env }) : s.port
        let url = `http://${host}:${port}/`
        if (Object.prototype.hasOwnProperty.call(s, 'url')) {
            url = s.url
            if (isfun(url)) {
                url = url(port)
            }
            else if (port !== s.port && typeof url === 'string') {
                let u = new URL(url)
                //協定預設埠(http 80、https 443)於 URL 物件為空字串
                let uPort = u.port || (u.protocol === 'http:' ? '80' : (u.protocol === 'https:' ? '443' : ''))
                if (Number(uPort) !== Number(s.port) || uPort === '') {
                    throw new Error('createServiceManager: invalid opt.services: must be an array of services whose url is a function or has the same port as the service port')
                }
                u.port = String(port)
                url = u.toString()
            }
        }
        //鍵序同未支援位移前({readyTimeoutMs,url,...s})
        let o = { readyTimeoutMs: 30000, url, ...s }
        o.url = url
        o.port = port
        return o
    })
    let names = new Set()
    for (let s of svcs) {
        if (!s.name || !s.port || !isfun(s.spawn)) {
            throw new Error('createServiceManager: invalid opt.services: must be an array of services each with name, port and spawn')
        }
        if (s.beforeSpawn !== undefined && s.beforeSpawn !== null && !isfun(s.beforeSpawn)) {
            throw new Error('createServiceManager: invalid opt.services: must be an array of services whose beforeSpawn is a function when given')
        }
        if (names.has(s.name)) {
            throw new Error('createServiceManager: invalid opt.services: must be an array of services with unique names')
        }
        names.add(s.name)
    }
    //自訂探測只認布林值: 以真假值推定時, 回傳回應物件或字串者(含 404、錯誤訊息)一律被當成就緒, 漏寫 return 者則等到逾時; 四個使用處(ensure、waitReady、waitReleased、restart)共用本函數
    let probeFn = async (svc) => {
        if (probe === null) {
            return probeHttp(svc.url, { timeoutMs: 1500 })
        }
        let r = await probe(svc)
        if (typeof r !== 'boolean') {
            throw new Error('createServiceManager: invalid return value of opt.probe: must be true or false (or a promise of it)')
        }
        return r
    }
    //各服務之狀態: proc 為自建而尚未收回之行程; spawned 為「埠之回應可能來自本行程所起者」(起行程時設, 收回時清, 不隨 proc 推定: spawn 可能沒有回傳行程物件);
    //  reaped 為曾收回自建行程而尚未等過其放開埠; unkilled 為就緒前失敗而下殺拋錯、行程可能仍在(proc 即該行程); pm 為 startServersOnce 之啟動(只試一次), busy 為進行中之啟動或重啟
    let states = {}
    for (let s of svcs) {
        states[s.name] = { proc: null, spawned: false, reaped: false, unkilled: false, pm: null, busy: null }
    }
    //自建行程已收回(結束或放棄): 其後該埠有回應者不是本行程所起, 或為片刻才結束之舊實例
    let forget = (st) => {
        st.reaped = st.reaped || st.spawned
        st.proc = null
        st.spawned = false
        st.unkilled = false
    }
    let byName = (name) => {
        let s = svcs.find((x) => x.name === name)
        if (!s) {
            throw new Error('createServiceManager: invalid name: must be the name of a declared service')
        }
        return s
    }

    //cleanup 之次數: 啟動與重啟於呼叫時記下(g), 其後不同即 cleanup 已執行, 不得再起行程
    let gen = 0
    function checkGen(svc, g) {
        if (g !== gen) {
            let err = new Error('createServiceManager: aborted because cleanup() has been called')
            err.code = 'E2E_CLEANED_UP'
            err.service = svc.name
            throw err
        }
    }

    //同一服務之啟動與重啟依序執行: 沒有進行中者立即(同步)開始, 否則接在前一個之後(不論其成敗)
    function inTurn(st, fn) {
        let p = st.busy ? st.busy.then(fn) : fn()
        let tail = p.catch(() => {}).then(() => {
            if (st.busy === tail) {
                st.busy = null
            }
        })
        st.busy = tail
        return p
    }

    async function waitReady(svc, child, g) {
        let start = Date.now()
        do {
            let up = await probeFn(svc)
            checkGen(svc, g)
            if (up) {
                return
            }
            //已導入自動換埠: 服務就緒前結束多半是綁定失敗(偵測與綁定之間被未導入者占走), 不等到逾時
            if (resOf() && child && child.pid && !isChildAlive(child)) {
                throw new Error(`服務 ${svc.name} 於就緒前結束(離開碼 ${child.exitCode}); 埠 ${svc.port}: ${ownersOf(svc.port)}`)
            }
            //時限為 0 者只探測一次, 不靠時刻比較(系統時鐘可能往回校正; waitReleased 同)
            if (!(svc.readyTimeoutMs > 0) || !(Date.now() - start < svc.readyTimeoutMs)) {
                break
            }
            await sleep(pollMs)
            checkGen(svc, g)
        } while (Date.now() - start < svc.readyTimeoutMs)
        //已導入自動換埠: 非 HTTP 之占用者使探測一直不通時(服務可能已靜默改埠), 訊息要查得到是誰
        throw new Error(`server not ready on port ${svc.port} after ${svc.readyTimeoutMs / 1000}s${resOf() ? `; 埠 ${svc.port}: ${ownersOf(svc.port)}` : ''}`)
    }

    //就緒後核對: 就緒探測只知道埠有回應, 不知道是誰回應. 不符或查不到都不放行; 只終止自建之服務, 不動占用者
    async function verifyDef(svc, child, g) {
        let r = null
        for (let i = 0; i < OWNER_TRIES; i++) {
            if (i > 0) {
                await sleep(ownerRetryMs)
                checkGen(svc, g)
            }
            let alive = !!child && !!child.pid && isChildAlive(child)
            r = judgePortOwner(svc.port, alive ? child.pid : null, { exec })
            if (trace) {
                trace('owner-check', { service: svc.name, port: svc.port, attempt: i + 1, result: r.result, owners: r.owners })
            }
            if (r.result === 'own') {
                return
            }
        }
        let self = child && child.pid ? `自建 PID ${child.pid}${isChildAlive(child) ? '' : `, 已結束(離開碼 ${child.exitCode})`}` : '自建行程未啟動'
        let err
        if (r.result === 'query-failed') {
            err = new Error(`服務 ${svc.name} 之埠 ${svc.port} 就緒探測有回應, 但無法確認監聽者身分(${r.owners}; 試了 ${OWNER_TRIES} 次; ${self}), 不視為就緒、不下殺; 查詢失敗多因系統負載過高, 可重跑`)
            err.code = 'E2E_PORT_OWNER_UNKNOWN'
        }
        else {
            let what = r.result === 'none' ? r.owners : `占用者 ${r.owners}`
            err = new Error(`服務 ${svc.name} 之埠 ${svc.port} 就緒探測有回應, 但監聽者不是本服務(${what}; ${self}), 不沿用、不下殺; 可能於綁定前被占走、或服務已靜默改用其他埠(例如 vue-cli 之 --port 只是起點); 重跑即重選埠`)
            err.code = 'E2E_PORT_NOT_OWN'
        }
        err.port = svc.port
        throw err
    }

    //起行程、等就緒、核對(啟動與重啟共用). 就緒前失敗或途中已 cleanup 者收掉自己所起之行程(占用者不動), 免留下無人使用之行程
    async function launch(svc, { phase, args, env, hookArg }, g) {
        let st = states[svc.name]
        if (svc.beforeSpawn) {
            await svc.beforeSpawn(withPort({ phase, args, env, hookArg }, svc.port))
        }
        checkGen(svc, g)
        let child = svc.spawn(withPort({ args, env }, svc.port))
        st.proc = child
        st.spawned = true
        try {
            //spawn 內已同步執行 cleanup 者(當時尚無行程可殺)
            checkGen(svc, g)
            await waitReady(svc, child, g)
            await (verifyOwner ? verifyOwner(svc, child) : verifyDef(svc, child, g))
            checkGen(svc, g)
        }
        catch (err) {
            //st.proc 已非本次所起者: cleanup 已殺並清掉, 或其後另起了新的, 不重複殺
            if (child && st.proc === child) {
                let killed = true
                try {
                    killTree(child)
                }
                catch (e2) {
                    killed = false
                }
                if (killed) {
                    forget(st)
                }
                else {
                    st.unkilled = true //紀錄(proc、spawned)保留: 該行程可能仍在, 由其後之 cleanup、restart 或啟動再試一次
                }
            }
            checkGen(svc, g)
            throw err
        }
        noteOwn(st, svc)
    }

    async function waitReleased(svc, g, say = log) {
        let start = Date.now()
        do {
            let up = await probeFn(svc)
            checkGen(svc, g)
            if (!up) {
                return true
            }
            if (portReleaseTimeoutMs === 0 || !(Date.now() - start < portReleaseTimeoutMs)) {
                break
            }
            await sleep(portReleasePollMs)
            checkGen(svc, g)
        } while (Date.now() - start < portReleaseTimeoutMs)
        say(`[e2e-setup] port ${svc.port} 於 ${portReleaseTimeoutMs}ms 內仍有回應, 照常繼續`)
        return false
    }

    //沒有自建行程而埠有回應者, 是否仍視為他人(啟動與重啟共用): 剛收回之自建行程可能片刻才放開埠, 先等一次(同 restart 殺舊之後), 仍有回應者才是
    async function isStillUp(svc, g) {
        let st = states[svc.name]
        if (!st.reaped) {
            return true
        }
        let released = await waitReleased(svc, g, () => {})
        st.reaped = false
        return !released
    }

    async function ensure(svc, g) {
        let st = states[svc.name]
        checkGen(svc, g)
        if (st.unkilled) {
            //前次就緒失敗而未收掉之行程: 同 restart 再試一次(拋錯者照拋), 不沿用, 亦不另起一個而失去其紀錄
            killTree(st.proc)
            await waitReleased(svc, g)
            forget(st)
        }
        let up = await probeFn(svc)
        checkGen(svc, g)
        let res = resOf()
        //本行程保留時已驗證此埠可綁定, 且沒有自己所起而尚未收回之服務(未起過, 或已由 cleanup、啟動失敗、restart 收回): 有回應者為他人, 沿用就是打到別人的服務
        let foreign = !!res && res.source === 'auto' && !st.spawned
        if (up && foreign) {
            up = await isStillUp(svc, g)
        }
        if (up) {
            if (foreign) {
                throw new Error(`服務 ${svc.name} 之埠 ${svc.port} 於保留後被他人占用(${ownersOf(svc.port)}), 不沿用、不下殺; 重跑即重選埠`)
            }
            log(`[e2e-setup] ${svc.name} already running on ${svc.port}, reusing`)
            return
        }
        log(`[e2e-setup] starting ${svc.name} (port ${svc.port})${svc.startNote ? `, ${svc.startNote}` : ''}...`)
        await launch(svc, { phase: 'start', args: [], env: process.env, hookArg: null }, g)
        log(`[e2e-setup] ${svc.name} ready`)
    }

    //已導入自動換埠: 記下本實例之服務行程, 供下次開跑與 restart 依身分確認殘留
    //不等待取樣(不阻塞服務就緒); 取樣完成之結果以 onTrace 之 'own-noted' 事件告知(res.noteOwn 回傳 Promise 者; 假保留回傳他物者略過)
    function noteOwn(st, svc) {
        let res = resOf()
        if (res && st.proc) {
            let pid = st.proc.pid
            let p = res.noteOwn(st.proc)
            if (p && isfun(p.then)) {
                //回調內之任何拋錯與 rejection 一律吞掉(只是告知, 不得影響服務就緒或產生 unhandled rejection)
                p.then((r) => {
                    if (trace) {
                        let o = r && typeof r === 'object' ? r : {}
                        trace('own-noted', { service: svc.name, port: svc.port, pid: pid === undefined ? null : pid, ok: o.ok === true, attempts: Number.isFinite(o.attempts) ? o.attempts : null, reason: typeof o.reason === 'string' ? o.reason : null })
                    }
                }).catch(() => {})
            }
        }
    }

    async function startServersOnce(o = {}) {
        //o 須為一般物件(undefined、null 為未給; 非一般物件視為未給, 不拋錯)且只讀自有屬性; only 給了而非陣列取預設 null(全部服務)
        let only = getOptReader('w-package-tools-e2e createServiceManager.startServersOnce', o)('only', null, Array.isArray, 'an array', 'null')
        let list = only ? svcs.filter((s) => only.includes(s.name)) : svcs
        let g = gen
        for (let svc of list) {
            checkGen(svc, g)
            let st = states[svc.name]
            if (st.pm) {
                if (failureMode === 'sticky') {
                    await st.pm
                }
                else {
                    //once: 首次(建立者)拋原錯; 其後與並發之呼叫亦須失敗(不吞錯、不假裝就緒), 以明確之包裝錯誤告知先前之啟動已失敗, 原錯置於cause
                    try {
                        await st.pm
                    }
                    catch (err) {
                        checkGen(svc, g)
                        let msg = getErrorMessage(err) || 'unknown error' //拋出值可為任何值(含轉不成字串者)
                        let e = new Error(`服務 ${svc.name} 先前之啟動已失敗, failureMode 為 'once' 不重試, 其後之呼叫亦拋錯(首次錯誤: ${msg})`)
                        e.code = 'E2E_START_FAILED'
                        e.service = svc.name
                        e.cause = err
                        throw e
                    }
                }
                continue
            }
            st.pm = inTurn(st, () => ensure(svc, g))
            await st.pm
        }
    }

    //restart 要清掉非自建之監聽者. 查不到監聽者不得續行: 新服務會因埠被占而結束, 其後之就緒探測卻由占用者回應
    async function killForeign(svc, g) {
        //已導入自動換埠: 只殺身分已確認屬本實例者; 其餘占用者可能是別的套件正在跑之測試
        let res = resOf()
        for (let i = 0; i < OWNER_TRIES; i++) {
            if (i > 0) {
                await sleep(ownerRetryMs)
                checkGen(svc, g)
            }
            let r = res ? res.killOwnListeners(svc.port) : killListeners(svc.port)
            let ok = !!r && r.pids !== null && r.tableOk !== false
            if (trace) {
                trace('restart-query', { service: svc.name, port: svc.port, attempt: i + 1, ok })
            }
            if (ok) {
                if (r.skipped && r.skipped.length > 0) {
                    throw new Error(`restart ${svc.name}: port ${svc.port} 被非本實例之行程占用(${ownersOf(svc.port)}), 不下殺`)
                }
                return
            }
        }
        throw new Error(`restart ${svc.name}: 查不到 port ${svc.port} 之監聽者(查詢失敗, 試了 ${OWNER_TRIES} 次), 未下殺、不續行; 查詢失敗多因系統負載過高, 可重跑`)
    }

    async function restart(name, o = {}) {
        //o 須為一般物件(undefined、null 為未給; 非一般物件各鍵視為未給, 不拋錯)且只讀自有屬性; args、env 給了而型別不符取預設
        let ro = getOptReader('w-package-tools-e2e createServiceManager.restart', o)
        let args = ro('args', [], Array.isArray, 'an array', '[]')
        let env = ro('env', null, (v) => v !== null && typeof v === 'object' && !Array.isArray(v), 'an object', 'null')
        let hookArg = ro.read('hookArg') ?? null
        let svc = byName(name)
        let g = gen
        await inTurn(states[name], () => restartOne(svc, { args, env, hookArg }, g))
    }

    async function restartOne(svc, { args, env, hookArg }, g) {
        let st = states[svc.name]
        checkGen(svc, g)
        if (st.proc) {
            killTree(st.proc)
            let released = await waitReleased(svc, g)
            //自建已殺而 port 仍有回應: 另有同專案實例佔用 (例如手動啟動者); 允許時殺其監聽者, 否則沿前版只記錄並繼續
            if (!released && killForeignOnRestart) {
                await killForeign(svc, g)
                await waitReleased(svc, g)
            }
        }
        else {
            let up = await probeFn(svc)
            checkGen(svc, g)
            if (up && await isStillUp(svc, g)) {
                if (!killForeignOnRestart) {
                    throw new Error(`restart ${svc.name}: port ${svc.port} 被非本行程建立之服務佔用, 且未允許殺外部行程 (killForeignOnRestart=false)`)
                }
                await killForeign(svc, g)
                await waitReleased(svc, g)
            }
        }
        forget(st) //其後之 beforeSpawn、spawn 拋錯者亦不留「起過」之記號
        await launch(svc, { phase: 'restart', args, env: env ? { ...process.env, ...env } : process.env, hookArg }, g)
    }

    function cleanup() {
        gen++
        for (let svc of [...svcs].reverse()) {
            let st = states[svc.name]
            if (st.proc) {
                try {
                    killTree(st.proc)
                }
                catch (err) {}
            }
            forget(st)
            st.pm = null
            st.busy = null
        }
        if (isfun(onCleanup)) {
            onCleanup()
        }
    }

    function state(name) {
        let st = states[byName(name).name]
        return { owned: !!st.proc, pid: st.proc ? st.proc.pid : null, attempted: !!st.pm }
    }

    //實際埠(已套用 E2E_PORT_OFFSET)
    function portOf(name) {
        return byName(name).port
    }

    //portOf 為不可列舉屬性: 回傳物件之鍵集合與鍵序同 1.0.10
    return withHidden({ startServersOnce, restart, cleanup, state }, 'portOf', portOf)
}


export default createServiceManager
