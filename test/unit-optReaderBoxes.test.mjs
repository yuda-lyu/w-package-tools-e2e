import assert from 'assert'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import composeBox from '../src/composeBox.mjs'
import inkRect from '../src/inkRect.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//紅框類函數(composeBox、inkRect、canvasInkRects、captureStableWithBox)之 opt 讀取統一改用 wsemi getOptReader 後之行為釘死(TE7、1182④⑤):
//  V4(使用者 2026-11-30 裁示「丙」): opt 為 undefined、null 為未給; 無 K3 例外鍵之函數(composeBox、captureStableWithBox)視非一般物件(類別實例、陣列、函數、已撤銷之 Proxy 等)為未給(不讀其屬性);
//    讀 K3 例外鍵之函數(canvasInkRects 之 alpha、bg, inkRect 之 pad)遇非一般物件之 opt 即拒(invalid opt: must be a readable object, 加函數名前綴), 先於任何頁面操作; V11: 鍵之存取器拋錯視為該鍵無效(不拋原錯);
//  K3: 各鍵給了而無效取預設; K3 之例外鍵(canvasInkRects 之 alpha、bg, inkRect 之 pad: 墨跡判準與外擴量錯誤會使框錯位)給了而無效仍拋原訊息(null 為未給, 取預設);
//  K4: 數字字串轉為數字後使用(composeBox 原以 JS 隱式轉型, pad 與 margin 為數字字串時成為字串連接而不畫框);
//  1182⑤: 布林之鍵(guardSmall、allowNoBox、trimY 等)須恰為布林才採用, 字串 'false'、數字 0 與 1 皆視為未給(原以真假值判定: 'false' 與 1 使 allowNoBox 成立、0 與 null 使 guardSmall 失效);
//  debug:true 時於鍵無效處以 funLog(msg, { fn, reason, key }) 輸出固定詞彙之警告; 轉傳給 capture 之 opt 為去掉自用鍵之淺複本(只取字串鍵; 讀取即拋錯之鍵照帶為會拋固定詞彙錯誤之存取器), 不在本層檢測(V8);
//  全程以頁面替身進行, 不啟動瀏覽器, 不連網, 不寫檔


let W = 200
let H = 200
let blank = () => PNG.sync.write(new PNG({ width: W, height: H }))
let P = (name) => `[w-package-tools-e2e ${name}] `

let BOX = { left: 50, top: 40, right: 120, bottom: 90 } //一般框之目標區
let OFF = { left: 500, top: 500, right: 500, bottom: 500 } //畫面外(夾邊後寬高為負): 框過小
let BAD_NUM = [NaN, Infinity, -Infinity, '0x10', 'abc', '', true, false, null, {}, []] //數值鍵之無效值(false 與 null 亦非數字)

class Opts {
    constructor(props) {
        Object.assign(this, props)
    }
}
let revoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}
let boom = () => {
    throw new Error('getter boom')
}
//含存取器拋錯之鍵之物件(逐一加上, 不展開含拋錯存取器之基底)
let withGetters = (keys, base = {}) => {
    let o = { ...base }
    for (let k of keys) {
        Object.defineProperty(o, k, { enumerable: true, configurable: true, get: boom })
    }
    return o
}
//非一般物件之 opt(各自帶合法之 props, 其屬性不得被採用)
let nonPlain = (props) => [
    ['類別實例', new Opts(props)],
    ['陣列帶屬性', Object.assign([], props)],
    ['函數帶屬性', Object.assign(() => {}, props)],
    ['僅繼承之鍵', Object.create(props)],
    ['已撤銷之 Proxy', revoked()],
    ['null', null],
]
//K3 例外鍵之函數(inkRect 之 pad、canvasInkRects 之 alpha 與 bg)依規格(V4, 使用者 2026-11-30 裁示「丙」)拒絕之非一般物件(null 為未給, 不在其內)
let rejectedOpts = (props, extras = []) => [
    ...nonPlain(props).filter(([label]) => label !== 'null'),
    ['Map', new Map(Object.entries(props))],
    ...extras,
]

//執行 fn 並收集其間之 console.warn
async function warnsOf(fn) {
    let warns = []
    let orig = console.warn
    console.warn = (...a) => {
        warns.push(a.join(' '))
    }
    try {
        await fn()
    }
    finally {
        console.warn = orig
    }
    return warns
}


describe('紅框類函數之 opt 讀取(getOptReader)', function() {

    beforeEach(function() {
        getOptReader.resetWarned()
    })

    after(function() {
        getOptReader.resetWarned()
    })

    describe('composeBox', function() {

        let draw = async (opt, box = BOX) => await composeBox(blank(), box, opt)
        let same = async (a, b, box = BOX) => (await draw(a, box)).equals(await draw(b, box))

        it('[OB01] guardSmall(1182⑤): 恰為 false 才不守門(照畫); true、未給、\'false\'、0、1、null、{}、\'\'、NaN、[] 皆視為未給取預設 true, 框過小時不畫並回傳原 buffer 與呼叫 onSkip', async function() {
            for (let [v, skip] of [[true, true], [undefined, true], ['false', true], [0, true], [1, true], [null, true], [{}, true], ['', true], [NaN, true], [[], true], ['true', true], [false, false]]) {
                let buf = blank()
                let reasons = []
                let out = await composeBox(buf, OFF, { guardSmall: v, onSkip: (r) => reasons.push(r) })
                assert.strictEqual(out === buf, skip, `guardSmall=${JSON.stringify(v)}: 是否回傳原 buffer`)
                assert.strictEqual(reasons.length, skip ? 1 : 0, `guardSmall=${JSON.stringify(v)}: onSkip 次數`)
            }
        })

        it('[OB02] K4: pad、margin、strokeWidth、radius 為十進位數字字串者轉為數字後使用(與數字同框, 非字串連接而不畫框)', async function() {
            let bounds = { left: 10, top: 10, right: 190, bottom: 190 }
            let edge = { left: 12, top: 12, right: 80, bottom: 60 }
            assert.ok(await same({ pad: '4' }, { pad: 4 }), 'pad')
            assert.ok(await same({ margin: '5', bounds }, { margin: 5, bounds }, edge), 'margin(夾邊時與 bounds 相加)')
            assert.ok(await same({ strokeWidth: '6' }, { strokeWidth: 6 }), 'strokeWidth')
            assert.ok(await same({ radius: '9' }, { radius: 9 }), 'radius')
            assert.ok(await same({ pad: ' 4 ' }, { pad: 4 }), 'pad 含前後空白')
            //前提: 各值確實改變畫面(相等不是兩者皆為無框之巧合)
            assert.ok(!(await same({ pad: 4 }, {})), '前提: pad 4 異於預設')
            assert.ok(!(await same({ margin: 5, bounds }, { bounds }, edge)), '前提: margin 5 異於預設')
            assert.ok(!(await same({ strokeWidth: 6 }, {})), '前提: strokeWidth 6 異於預設')
            assert.ok(!(await same({ radius: 9 }, {})), '前提: radius 9 異於預設')
            assert.ok(!(await same({ pad: 4 }, { pad: 0 })), '前提: 框確實畫出')
        })

        it('[OB03] K3: pad、margin、strokeWidth、radius 為 NaN、Infinity、十六進位字串、非數字字串、空字串、布林、null、物件、陣列者取預設(與未給同框); color 非空字串以外取預設', async function() {
            let ref = await draw({})
            for (let key of ['pad', 'margin', 'strokeWidth', 'radius']) {
                for (let v of BAD_NUM) {
                    assert.ok((await draw({ [key]: v })).equals(ref), `${key}=${JSON.stringify(v)} 應取預設`)
                }
            }
            for (let v of [5, '', null, {}, [], true, false, NaN]) {
                assert.ok((await draw({ color: v })).equals(ref), `color=${JSON.stringify(v)} 應取預設`)
            }
            assert.ok(!(await draw({ color: '#00f' })).equals(ref), '前提: 合法之 color 改變畫面')
        })

        it('[OB04] V4、V11: opt 為非一般物件視為未給(其 pad、color、guardSmall、bounds、onSkip 不被採用, null 不拋 TypeError); 鍵之存取器拋錯視為該鍵無效取預設且不拋錯', async function() {
            let ref = await draw({})
            let noCall = () => {
                throw new Error('不應被呼叫')
            }
            let props = { pad: 30, color: '#00f', guardSmall: false, bounds: { left: 100, top: 100, right: 110, bottom: 110 }, onSkip: noCall }
            for (let [label, o] of nonPlain(props)) {
                assert.ok((await draw(o)).equals(ref), `opt=${label}`)
                let buf = blank()
                assert.ok((await composeBox(buf, OFF, o)) === buf, `opt=${label}: 框過小仍守門(guardSmall 取預設 true, onSkip 不被呼叫)`)
            }
            for (let key of ['pad', 'margin', 'strokeWidth', 'color', 'radius', 'guardSmall', 'bounds', 'onSkip']) {
                assert.ok((await draw(withGetters([key]))).equals(ref), `${key} 存取器拋錯應取預設`)
            }
        })

        it('[OB05] onSkip: 非函數視為未給(不拋錯, 仍回傳原 buffer); 函數時於框過小時以原因字串呼叫一次, this 為 opt', async function() {
            for (let v of ['x', 5, {}, true, null]) {
                let buf = blank()
                assert.ok((await composeBox(buf, OFF, { onSkip: v })) === buf, `onSkip=${JSON.stringify(v)}`)
            }
            let calls = []
            let opt = {
                onSkip(reason) {
                    calls.push([reason, this])
                }
            }
            await composeBox(blank(), OFF, opt)
            assert.strictEqual(calls.length, 1)
            assert.match(calls[0][0], /^框過小/)
            assert.ok(calls[0][1] === opt, 'this 為 opt')
        })

        it('[OB06] debug:true 時鍵無效以 funLog(msg, { fn, reason, key }) 輸出(固定詞彙, 不含傳入之值); debug 未給不警告', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            let FN = 'w-package-tools-e2e composeBox'
            await draw({ pad: 'SECRET', guardSmall: 'false', color: '', onSkip: 5, debug: true, funLog })
            let want = [
                [`${P('composeBox')}invalid opt.pad: must be a valid number, using default 6`, { fn: FN, reason: 'invalid', key: 'pad' }],
                [`${P('composeBox')}invalid opt.color: must be a non-empty string, using default '#f26'`, { fn: FN, reason: 'invalid', key: 'color' }],
                [`${P('composeBox')}invalid opt.guardSmall: must be a boolean, using default true`, { fn: FN, reason: 'invalid', key: 'guardSmall' }],
                [`${P('composeBox')}invalid opt.onSkip: must be a function, using default none`, { fn: FN, reason: 'invalid', key: 'onSkip' }],
            ]
            assert.deepStrictEqual(logs.slice().sort((a, b) => a[0].localeCompare(b[0])), want.slice().sort((a, b) => a[0].localeCompare(b[0])))
            assert.ok(logs.every((l) => !l[0].includes('SECRET')), '警告不含傳入之值')
            logs.length = 0
            getOptReader.resetWarned()
            await draw({ pad: 'x', guardSmall: 'false', funLog })
            assert.deepStrictEqual(logs, [], 'debug 未給不警告')
        })

    })

    describe('inkRect', function() {

        let R = { x: 10, y: 10, width: 20, height: 20 }
        let NB = { x: 32, y: 10, width: 10, height: 20 } //緊鄰 R 右側之鄰項
        let M_PAD = 'inkRect: invalid pad: must be a non-negative number'
        let M_OPT = 'inkRect: invalid opt: must be a readable object'

        it('[OB07] neighbors 給了而非陣列(null、數字、字串、物件、Set、類陣列)視為未給(同無鄰項); pad 為 null 視為未給取預設 INK_PAD', function() {
            let plain = inkRect(R)
            assert.notDeepStrictEqual(inkRect(R, { neighbors: [NB] }), plain, '前提: 有效鄰項改變結果')
            for (let v of [null, undefined, 5, 'abc', {}, new Set([NB]), { 0: NB, length: 1 }, true]) {
                assert.deepStrictEqual(inkRect(R, { neighbors: v }), plain, `neighbors=${String(v)}`)
            }
            assert.deepStrictEqual(inkRect(R, { pad: null }), plain, 'pad=null')
            assert.deepStrictEqual(inkRect(R, { pad: undefined }), plain, 'pad=undefined')
            assert.deepStrictEqual(inkRect(R, null), plain, 'opt=null')
        })

        it('[OB08] V4(讀 K3 例外鍵 pad 之函數): opt 為 undefined、null 視為未給; 給了而非一般物件(類別實例、陣列、函數、僅繼承之鍵、已撤銷之 Proxy、Map、非數字字串、布林)拒(其 pad、neighbors 不被採用), 輸入矩形與 opt 不被改動; neighbors 之存取器拋錯視為未給; pad 之存取器拋錯拋原訊息(外擴量錯誤會使框錯位)', function() {
            let plain = inkRect(R)
            assert.deepStrictEqual(inkRect(R, null), plain, 'opt=null 為未給')
            assert.deepStrictEqual(inkRect(R, undefined), plain, 'opt=undefined 為未給')
            let before = JSON.stringify(R)
            for (let [label, o] of rejectedOpts({ pad: 30, neighbors: [NB] }, [['非數字字串', 'abc'], ['布林', true]])) {
                assert.throws(() => inkRect(R, o), { message: M_OPT }, `opt=${label}`)
            }
            assert.strictEqual(JSON.stringify(R), before, '輸入矩形不被改動')
            //數字與十進位數字字串之簡寫照舊視為 { pad }
            assert.deepStrictEqual(inkRect(R, 6), inkRect(R, { pad: 6 }))
            assert.deepStrictEqual(inkRect(R, '6'), inkRect(R, { pad: 6 }))
            assert.deepStrictEqual(inkRect(R, withGetters(['neighbors'])), plain, 'neighbors 存取器拋錯')
            assert.throws(() => inkRect(R, withGetters(['pad'])), { message: M_PAD }, 'pad 存取器拋錯')
        })

        it('[OB09] pad 給了而無效(Infinity、NaN、負數、布林、十六進位字串、空字串、非數字字串)仍拋原訊息; 數字字串與數字同結果(含簡寫)', function() {
            for (let v of [Infinity, NaN, -1, true, false, '0x10', '', 'abc', {}, []]) {
                assert.throws(() => inkRect(R, { pad: v }), { message: M_PAD }, `pad=${JSON.stringify(v)}`)
            }
            assert.deepStrictEqual(inkRect(R, { pad: '6' }), inkRect(R, { pad: 6 }))
            assert.deepStrictEqual(inkRect(R, '6'), inkRect(R, 6))
            assert.deepStrictEqual(inkRect(R, 0), { x: 10, y: 10, width: 20, height: 20 }, 'pad 0 為有效值(框不外擴)')
        })

        it('[OB10] debug:true 時 neighbors 給了而非陣列以 funLog 警告(固定詞彙); pad 無效為拋錯, 不走警告', function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            inkRect(R, { neighbors: 'SECRET', debug: true, funLog })
            assert.deepStrictEqual(logs, [[`${P('inkRect')}invalid opt.neighbors: must be an array of rectangles, using default []`, { fn: 'w-package-tools-e2e inkRect', reason: 'invalid', key: 'neighbors' }]])
            logs.length = 0
            assert.throws(() => inkRect(R, { pad: -1, debug: true, funLog }), { message: M_PAD })
            assert.deepStrictEqual(logs, [], 'pad 無效不警告(拋錯)')
        })

    })

    describe('canvasInkRects', function() {

        let R = { x: 10, y: 10, width: 20, height: 20 }
        let M_ALPHA = 'canvasInkRects: invalid opt.alpha: must be a number from 0 to 255'
        let M_BG = 'canvasInkRects: invalid opt.bg: must be null or an array of 3 numbers'
        let M_OPT = 'canvasInkRects: invalid opt: must be a readable object'

        //頁面替身: evaluate 記錄傳入頁面之參數; locator 記錄選擇器(canvas 以選擇器指定時)
        let mkPage = () => {
            let seen = []
            let locs = []
            let loc = {
                first() {
                    return loc
                },
                count: async () => 1,
                elementHandle: async () => ({ dispose: async () => {} }),
            }
            return {
                seen,
                locs,
                page: {
                    locator: (s) => {
                        locs.push(s); return loc
                    },
                    evaluate: async (fn, arg) => {
                        seen.push(arg); return arg.rects.map(() => null)
                    },
                },
            }
        }
        let call = async (opt, rects = [R]) => {
            let m = mkPage()
            await canvasInkRects(m.page, rects, opt)
            return m
        }

        it('[OB11] alpha、bg 為 null 視為未給(取預設 40、null); alpha、bg 給了而無效仍拋原訊息(墨跡判準錯誤會使框收斂錯位, 不改用預設)', async function() {
            let m = await call({ alpha: null, bg: null })
            assert.strictEqual(m.seen[0].alpha, 40, 'alpha=null 取預設')
            assert.strictEqual(m.seen[0].bg, null, 'bg=null')
            let u = await call({ alpha: undefined, bg: undefined })
            assert.strictEqual(u.seen[0].alpha, 40)
            for (let v of [NaN, Infinity, '0x10', true, -1, 256, 'abc', '', {}, []]) {
                await assert.rejects(call({ alpha: v }), { message: M_ALPHA }, `alpha=${JSON.stringify(v)}`)
            }
            for (let v of [[NaN, 0, 0], [1, 2], 'abc', 5, true, {}, [], [1, 2, 3, 4]]) {
                await assert.rejects(call({ bg: v }), { message: M_BG }, `bg=${JSON.stringify(v)}`)
            }
        })

        it('[OB12] trimY(1182⑤): 恰為布林才採用; \'true\'、\'false\'、0、1、null、{}、[]、\'x\'、NaN 皆視為未給取預設 false', async function() {
            assert.strictEqual((await call({ trimY: true })).seen[0].trimY, true)
            assert.strictEqual((await call({ trimY: false })).seen[0].trimY, false)
            for (let v of ['true', 'false', 0, 1, null, undefined, {}, [], 'x', NaN, '']) {
                assert.strictEqual((await call({ trimY: v })).seen[0].trimY, false, `trimY=${JSON.stringify(v)}`)
            }
        })

        it('[OB13] V4(讀 K3 例外鍵 alpha、bg 之函數): opt 為 undefined、null 視為未給(取預設); 給了而非一般物件(類別實例、陣列、函數、僅繼承之鍵、已撤銷之 Proxy、Map、字串、數字)拒, 先於任何頁面操作(不查 canvas 定位器、不呼叫 page.evaluate); V11: canvas、trimY 之存取器拋錯取預設; alpha、bg 之存取器拋錯拋原訊息', async function() {
            for (let [label, o] of [['null', null], ['undefined', undefined]]) {
                let m = await call(o)
                assert.strictEqual(m.seen[0].alpha, 40, `opt=${label} alpha`)
                assert.strictEqual(m.seen[0].bg, null, `opt=${label} bg`)
                assert.strictEqual(m.seen[0].trimY, false, `opt=${label} trimY`)
            }
            for (let [label, o] of rejectedOpts({ alpha: 7, bg: [1, 2, 3], trimY: true, canvas: '#c' }, [['字串', 'abc'], ['數字', 5]])) {
                let m = mkPage()
                await assert.rejects(canvasInkRects(m.page, [R], o), { message: M_OPT }, `opt=${label}`)
                assert.deepStrictEqual(m.locs, [], `opt=${label} 不查 canvas 定位器`)
                assert.deepStrictEqual(m.seen, [], `opt=${label} 不呼叫 page.evaluate`)
            }
            let g = await call(withGetters(['canvas', 'trimY']))
            assert.strictEqual(g.seen[0].trimY, false)
            assert.deepStrictEqual(g.locs, [])
            await assert.rejects(call(withGetters(['alpha'])), { message: M_ALPHA })
            await assert.rejects(call(withGetters(['bg'])), { message: M_BG })
        })

        it('[OB14] 數字字串轉為數字後才交給頁面(alpha、bg 三值); canvas 為選擇器字串時以其查定位器', async function() {
            let m = await call({ alpha: '50', bg: ['1', ' 2 ', 3], canvas: '#c' })
            assert.strictEqual(m.seen[0].alpha, 50)
            assert.deepStrictEqual(m.seen[0].bg, [1, 2, 3])
            assert.deepStrictEqual(m.locs, ['#c'])
        })

        it('[OB15] debug:true 時 trimY 無效以 funLog 警告(固定詞彙); alpha 無效為拋錯, 不走警告', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            await call({ trimY: 'SECRET', debug: true, funLog })
            assert.deepStrictEqual(logs, [[`${P('canvasInkRects')}invalid opt.trimY: must be a boolean, using default false`, { fn: 'w-package-tools-e2e canvasInkRects', reason: 'invalid', key: 'trimY' }]])
            logs.length = 0
            await assert.rejects(call({ alpha: -1, debug: true, funLog }), { message: M_ALPHA })
            assert.deepStrictEqual(logs, [])
        })

        it('[OB24] alpha 之界線: 0 與 255(含其十進位數字字串)為有效值並原值交給頁面, 其外側 -1 與 256 拒(mutcheck 補案: 下界 0、上界 255 不得被收窄)', async function() {
            for (let [v, expected] of [[0, 0], [255, 255], ['0', 0], ['255', 255], [1, 1], [254, 254]]) {
                let m = await call({ alpha: v })
                assert.strictEqual(m.seen[0].alpha, expected, `alpha=${JSON.stringify(v)} 為有效值`)
            }
            for (let v of [-1, 256, '-1', '256']) {
                await assert.rejects(call({ alpha: v }), { message: M_ALPHA }, `alpha=${JSON.stringify(v)}`)
            }
        })

    })

    describe('captureStableWithBox', function() {

        let SY = Symbol('forward')
        let A = { x: 20, y: 20, width: 60, height: 40 }

        //頁面替身: evaluate 以函式內容區分——遮罩區(含 forEach)記錄其參數, 無參數者為視窗資訊, 其餘為選擇器目標(找不到)
        let mkPage = () => {
            let rec = { maskArgs: [], captureOpts: [], selectorEvals: 0 }
            let loc = {
                first() {
                    return loc
                },
                count: async () => 0,
                evaluate: async () => false,
                scrollIntoViewIfNeeded: async () => {},
            }
            let page = {
                locator: () => loc,
                $: async () => null,
                waitForTimeout: async () => {},
                screenshot: async () => blank(),
                mouse: { move: async () => {} },
                evaluate: async (fn, arg) => {
                    if (String(fn).includes('forEach')) {
                        rec.maskArgs.push(arg); return []
                    }
                    if (arg === undefined) {
                        return { vw: W, vh: H, sx: 0, sy: 0 }
                    }
                    rec.selectorEvals++
                    return null
                },
            }
            return { page, rec }
        }
        let mkStubs = (rec) => ({
            capture: async (p, o) => {
                rec.captureOpts.push(o); return blank()
            },
            waitStylesFn: async () => ({ pending: [], failed: [] }),
            waitScrollIdleFn: async () => ({ idle: true, scrolls: 0 }),
        })
        let mkOpt = (rec, extra) => ({ coverCheck: 'off', ...mkStubs(rec), ...extra })
        let go = async (target, extra) => {
            let { page, rec } = mkPage()
            let buf = await captureStableWithBox(page, target, mkOpt(rec, extra))
            return { buf, rec }
        }
        let NONE = '#none' //找不到之選擇器目標
        let SMALL = { x: 0, y: 0, width: 2, height: 2 } //夾邊後過小之矩形目標
        let M_NONE = /紅框目標皆找不到或尺寸為 0/
        let M_SMALL = /紅框未畫出/

        //取代環境變數 E2E_COVER_CHECK 執行 fn(用畢還原)
        async function withCoverEnv(value, fn) {
            let had = Object.prototype.hasOwnProperty.call(process.env, 'E2E_COVER_CHECK')
            let old = process.env.E2E_COVER_CHECK
            if (value === undefined) {
                delete process.env.E2E_COVER_CHECK
            }
            else {
                process.env.E2E_COVER_CHECK = value
            }
            try {
                return await fn()
            }
            finally {
                if (had) {
                    process.env.E2E_COVER_CHECK = old
                }
                else {
                    delete process.env.E2E_COVER_CHECK
                }
            }
        }

        it('[OB16] allowNoBox(1182⑤): 恰為 true 才容許無框(找不到目標回無框圖); \'false\'、\'true\'、0、1、null、{}、[]、\'x\'、false 皆視為未給取預設 false 而拋錯', async function() {
            let ok = await go(NONE, { allowNoBox: true })
            assert.ok(ok.buf.equals(blank()), 'allowNoBox:true 回無框圖')
            for (let v of ['false', 'true', 0, 1, null, undefined, {}, [], 'x', false, '']) {
                await assert.rejects(go(NONE, { allowNoBox: v }), M_NONE, `allowNoBox=${JSON.stringify(v)}`)
            }
        })

        it('[OB17] guardSmall(1182⑤): 恰為 false 才不守門(過小之框照畫); \'false\'、0、1、null、{}、\'\'、NaN 皆視為未給取預設 true 而於框過小時拋錯', async function() {
            let drawn = await go(SMALL, { guardSmall: false })
            assert.ok(!drawn.buf.equals(blank()), 'guardSmall:false 照畫')
            for (let v of [true, undefined, 'false', 0, 1, null, {}, '', NaN, []]) {
                await assert.rejects(go(SMALL, { guardSmall: v }), M_SMALL, `guardSmall=${JSON.stringify(v)}`)
            }
        })

        it('[OB18] V4、V11: opt 為非一般物件視為未給(其 allowNoBox 不被採用, 仍拋錯; 轉傳給 capture 者為 {}); 自用鍵之存取器拋錯取預設; 轉傳之鍵存取器拋錯者照帶, 讀之得固定詞彙之錯誤而非 undefined', async function() {
            for (let [label, o] of nonPlain({ ...mkStubs({ captureOpts: [] }), allowNoBox: true })) {
                let { page } = mkPage()
                await assert.rejects(captureStableWithBox(page, NONE, o), M_NONE, `opt=${label}`)
            }
            let { page, rec } = mkPage()
            await assert.rejects(captureStableWithBox(page, NONE, withGetters(['allowNoBox'], mkOpt(rec, {}))), M_NONE, 'allowNoBox 存取器拋錯取預設')
            let g = mkPage()
            await captureStableWithBox(g.page, A, withGetters(['zzz'], mkOpt(g.rec, {})))
            assert.throws(() => g.rec.captureOpts[0].zzz, { message: 'invalid opt.zzz: must be a readable value' }, '不含呼叫端之原文')

            //本層亦用之轉傳鍵(樣式表、截圖方式)讀取拋錯: 本層取預設而不拋錯, 照帶給 capture
            for (let k of ['waitStyles', 'shotOpts', 'styleTimeoutMs']) {
                let h = mkPage()
                let n = 0
                let base = mkOpt(h.rec, {
                    waitStylesFn: async () => {
                        n++
                        return { pending: [], failed: [] }
                    },
                })
                await captureStableWithBox(h.page, A, withGetters([k], base))
                assert.strictEqual(n, 1, `${k}: 照等樣式表`)
                assert.throws(() => h.rec.captureOpts[0][k], { message: `invalid opt.${k}: must be a readable value` })
            }

            //列舉鍵名即拋錯者轉傳 {}(自用之鍵仍逐鍵讀取)
            let q = mkPage()
            await captureStableWithBox(q.page, A, new Proxy(mkOpt(q.rec, { strict: true }), { ownKeys: boom }))
            assert.deepStrictEqual(q.rec.captureOpts, [{}])
        })

        it('[OB19] 非自用之字串鍵整批轉傳給 capture(淺複本, 含 undefined 與 null 值), 自用之鍵與 Symbol 鍵不轉傳; 自用鍵之存取器只讀一次', async function() {
            let settle = []
            let reads = 0
            let extra = { settle, strict: false, u: undefined, n: null, [SY]: 1, mask: [], clampTo: 'buffer', guardSmall: true, allowNoBox: false, coverCheck: 'off', boxOpts: {}, scrollTimeoutMs: 1, scrollTall: true, waitScrollIdle: true, scrollIdleTimeoutMs: 1, preWaitMs: 1 }
            let getTmo = () => {
                reads++
                return 1
            }
            Object.defineProperty(extra, 'scrollTimeoutMs', { enumerable: true, get: getTmo })
            let { rec } = await go(A, extra)
            assert.strictEqual(reads, 1, '自用鍵存取器只讀一次')
            assert.strictEqual(rec.captureOpts.length, 1)
            let o = rec.captureOpts[0]
            assert.deepStrictEqual(Reflect.ownKeys(o).sort(), ['n', 'settle', 'strict', 'u', 'waitStylesFn'], '不含 Symbol 鍵')
            assert.ok(o.settle === settle && o.strict === false && o.n === null && o.u === undefined)
            for (let k of ['mask', 'clampTo', 'guardSmall', 'allowNoBox', 'coverCheck', 'boxOpts', 'scrollTimeoutMs', 'scrollTall', 'waitScrollIdle', 'scrollIdleTimeoutMs', 'preWaitMs', 'waitScrollIdleFn', 'capture']) {
                assert.ok(!(k in o), `自用鍵 ${k} 不轉傳`)
            }
        })

        it('[OB20] mask: 非陣列(字串、數字、null、物件、布林、Set、類陣列)視為未給交給頁面者為 []; 陣列原樣交給頁面', async function() {
            let list = ['.a', { sel: '.b', fixedWidth: 5 }]
            assert.deepStrictEqual((await go(A, { mask: list })).rec.maskArgs, [list])
            for (let v of ['x', 5, null, {}, true, new Set(['.a']), { 0: '.a', length: 1 }, undefined]) {
                assert.deepStrictEqual((await go(A, { mask: v })).rec.maskArgs, [[]], `mask=${String(v)}`)
            }
        })

        it('[OB21] capture 非函數視為未給(改用 captureStable, 不拋 capture is not a function); boxOpts 轉傳給 composeBox(其鍵由 composeBox 檢測: pad 無效取預設)', async function() {
            let { page, rec } = mkPage()
            let err = await captureStableWithBox(page, A, { ...mkOpt(rec, {}), capture: 'x', maxRetries: 2, intervalMs: 1, initialWaitMs: 0 }).then(() => null, (e) => e)
            assert.ok(err === null || !/is not a function/.test(String(err && err.message)), String(err && err.message))
            let ref = (await go(A, {})).buf
            assert.ok((await go(A, { boxOpts: { pad: 'abc' } })).buf.equals(ref), 'boxOpts.pad 無效取預設')
            assert.ok(!(await go(A, { boxOpts: { color: '#00f' } })).buf.equals(ref), '前提: boxOpts 確實轉傳給 composeBox')
            assert.ok((await go(A, { boxOpts: null })).buf.equals(ref), 'boxOpts=null 視為未給')
        })

        it('[OB22] coverCheck 無效(\'x\'、true、5、null)視為未給取預設(環境變數 E2E_COVER_CHECK 或 \'throw\'): 環境變數為 warn 或 off 時依之', async function() {
            let { page } = mkPage()
            let covered = () => {
                let loc = {
                    first() {
                        return loc
                    },
                    boundingBox: async () => A,
                    count: async () => 1,
                    evaluate: async (fn, arg) => (arg.mode === 'tall' ? false : { kind: 'center', desc: 'div.mask' }),
                    scrollIntoViewIfNeeded: async () => {},
                }
                return loc
            }
            let run = async (cc) => {
                let { rec } = mkPage()
                return await captureStableWithBox(page, covered(), { ...mkStubs(rec), coverCheck: cc })
            }
            await withCoverEnv(undefined, async () => {
                for (let v of ['x', true, 5, null, undefined, 'throw']) {
                    await assert.rejects(run(v), /紅框目標被其他元素蓋住/, `未設環境變數 coverCheck=${String(v)}`)
                }
                assert.ok(Buffer.isBuffer(await run('off')), 'off 不檢查')
            })
            await withCoverEnv('warn', async () => {
                let warns = await warnsOf(async () => {
                    for (let v of ['x', true, 5, null, undefined, 'warn']) {
                        assert.ok(Buffer.isBuffer(await run(v)), `環境變數 warn: coverCheck=${String(v)} 應只告警`)
                    }
                })
                assert.strictEqual(warns.filter((w) => w.startsWith('[box-covered]')).length, 6)
                await assert.rejects(run('throw'), /紅框目標被其他元素蓋住/, 'opt 優先於環境變數')
            })
            await withCoverEnv('off', async () => {
                for (let v of ['x', 5, undefined]) {
                    assert.ok(Buffer.isBuffer(await run(v)), `環境變數 off: coverCheck=${String(v)}`)
                }
            })
        })

        it('[OB23] debug:true 時自用鍵無效以 funLog 警告(固定詞彙, 含預設值); debug、funLog 本身照常轉傳給 capture(本層不檢測)', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            let { rec } = await go(A, { scrollTimeoutMs: 'SECRET', allowNoBox: 'false', clampTo: 'x', debug: true, funLog })
            let FN = 'w-package-tools-e2e captureStableWithBox'
            let want = [
                [`${P('captureStableWithBox')}invalid opt.scrollTimeoutMs: must be a number from 0 to 2147483647, using default 8000`, { fn: FN, reason: 'invalid', key: 'scrollTimeoutMs' }],
                [`${P('captureStableWithBox')}invalid opt.allowNoBox: must be a boolean, using default false`, { fn: FN, reason: 'invalid', key: 'allowNoBox' }],
            ]
            assert.deepStrictEqual(logs.filter((l) => l[1].key !== 'clampTo').sort((a, b) => a[0].localeCompare(b[0])), want.sort((a, b) => a[0].localeCompare(b[0])))
            assert.ok(logs.some((l) => l[1].key === 'clampTo'), 'clampTo 無效亦警告')
            assert.ok(logs.every((l) => !l[0].includes('SECRET')), '警告不含傳入之值')
            assert.ok(rec.captureOpts[0].debug === true && rec.captureOpts[0].funLog === funLog, 'debug、funLog 轉傳給 capture')
        })

    })

})
