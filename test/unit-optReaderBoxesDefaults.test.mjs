import assert from 'assert'
import { PNG } from 'pngjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import composeBox from '../src/composeBox.mjs'
import inkRect from '../src/inkRect.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//紅框類函數 opt 讀取之預設值、界線與警告詞彙之釘死(mutcheck 存活項之補案; 規則帳本 rulebook_input.md §5 R-OR-1~9):
//  captureStableWithBox: 各毫秒鍵之預設值確實交給接縫(waitStylesFn、waitScrollIdleFn、page.waitForTimeout、Locator 之 evaluate 與 scrollIntoViewIfNeeded);
//    毫秒鍵之界線(0 與 2147483647 有效, 超過或負數取預設); 接縫之回傳值須被等待後才判定(樣式表未就緒、捲動未靜止之告警); scrollTall 之判定;
//    自用鍵無效時 debug 警告之固定詞彙(含預設值描述)
//  composeBox: 鍵之預讀順序(V11)、框過小之訊息全文、無效值警告; inkRect: 有效之 neighbors 不產生警告
//  全程以頁面替身進行, 不啟動瀏覽器, 不連網, 不寫檔


let W = 200
let H = 200
let blank = () => PNG.sync.write(new PNG({ width: W, height: H }))
let P = (name) => `[w-package-tools-e2e ${name}] `
let FN = (name) => `w-package-tools-e2e ${name}`
let A = { x: 20, y: 20, width: 60, height: 40 }

//執行 fn 並收集其間之 console.warn 與 console.log
async function consoleOf(fn) {
    let warns = []
    let logs = []
    let ow = console.warn
    let ol = console.log
    console.warn = (...a) => {
        warns.push(a.join(' '))
    }
    console.log = (...a) => {
        logs.push(a.join(' '))
    }
    try {
        await fn()
    }
    finally {
        console.warn = ow
        console.log = ol
    }
    return { warns, logs }
}

//Locator 目標替身: 找得到(count 1), boundingBox 為 A; evaluate 於 mode:'tall' 回 rec.tall, 其餘回 null; 記錄各接縫之呼叫參數
let mkFound = (init = {}) => {
    let rec = { evalArgs: [], scrollArgs: [], waitMs: [], styleArgs: [], idleArgs: [], tall: false, idleRes: { idle: true, scrolls: 0 }, styleRes: { pending: [], failed: [] }, ...init }
    let loc = {
        first() {
            return loc
        },
        boundingBox: async () => A,
        count: async () => 1,
        isVisible: async () => true,
        evaluate: async (fn, arg, o) => {
            rec.evalArgs.push([arg, o])
            return arg && arg.mode === 'tall' ? rec.tall : null
        },
        scrollIntoViewIfNeeded: async (o) => {
            rec.scrollArgs.push(o)
        },
    }
    let page = {
        locator: () => loc,
        $: async () => null,
        waitForTimeout: async (ms) => {
            rec.waitMs.push(ms)
        },
        screenshot: async () => blank(),
        mouse: { move: async () => {} },
        evaluate: async (fn, arg) => {
            if (String(fn).includes('forEach')) {
                return []
            }
            if (arg === undefined) {
                return { vw: W, vh: H, sx: 0, sy: 0 }
            }
            return null
        },
    }
    let opt = (extra) => ({
        coverCheck: 'off',
        capture: async () => blank(),
        waitStylesFn: async (p, o) => {
            rec.styleArgs.push(o)
            return rec.styleRes
        },
        waitScrollIdleFn: async (p, o) => {
            rec.idleArgs.push(o)
            return rec.idleRes
        },
        ...extra,
    })
    return { page, loc, rec, opt }
}


describe('紅框類函數之預設值、界線與警告詞彙(mutcheck 補案)', function() {

    beforeEach(function() {
        getOptReader.resetWarned()
    })

    describe('captureStableWithBox', function() {

        it('[OD01] 毫秒鍵之預設值確實交給接縫: waitStylesFn 30000、waitScrollIdleFn 3000、page.waitForTimeout 300、Locator 之 evaluate 與 scrollIntoViewIfNeeded 之 timeout 8000', async function() {
            let f = mkFound()
            await captureStableWithBox(f.page, f.loc, f.opt({}))
            assert.deepStrictEqual(f.rec.styleArgs, [{ timeout: 30000 }])
            assert.deepStrictEqual(f.rec.idleArgs, [{ timeout: 3000 }])
            assert.deepStrictEqual(f.rec.waitMs, [300])
            assert.deepStrictEqual(f.rec.evalArgs.map((v) => v[1]).filter((o) => o && 'timeout' in o), [{ timeout: 8000 }])
            assert.deepStrictEqual(f.rec.scrollArgs, [{ timeout: 8000 }])
        })

        it('[OD02] 毫秒鍵之界線: 0、十進位數字字串、2147483647 有效(原值交給接縫; scrollTimeoutMs 之 0 為只檢查一次, 不把 0 交給 Playwright); 2147483648、負數、NaN、Infinity、\'0x10\' 視為未給取預設', async function() {
            let KEYS = [
                { key: 'styleTimeoutMs', def: 30000, pick: (r) => r.styleArgs[0].timeout },
                { key: 'scrollIdleTimeoutMs', def: 3000, pick: (r) => r.idleArgs[0].timeout },
                { key: 'preWaitMs', def: 300, pick: (r) => r.waitMs[0] },
                { key: 'scrollTimeoutMs', def: 8000, zero: 8000, pick: (r) => r.scrollArgs[0].timeout },
            ]
            for (let { key, def, zero = 0, pick } of KEYS) {
                for (let [v, want] of [[0, zero], ['25', 25], [2147483647, 2147483647], [2147483648, def], [-1, def], [NaN, def], [Infinity, def], ['0x10', def]]) {
                    let f = mkFound()
                    await captureStableWithBox(f.page, f.loc, f.opt({ [key]: v }))
                    assert.strictEqual(pick(f.rec), want, `${key}=${String(v)}`)
                }
            }
        })

        it('[OD03] 接縫之回傳值須被等待後才判定: 樣式表未就緒、捲動未靜止各告警一則(含數量與毫秒)', async function() {
            let f = mkFound({ styleRes: { pending: [1, 2], failed: [3] }, idleRes: { idle: false, scrolls: 7 } })
            let { warns } = await consoleOf(async () => {
                await captureStableWithBox(f.page, f.loc, f.opt({}))
            })
            assert.deepStrictEqual(warns.filter((w) => w.startsWith('[style-not-ready]')), ['[style-not-ready] captureStableWithBox 量框前樣式表未就緒(仍載入中 2 個、載入失敗 1 個), 框可能依未套用樣式表之版面'])
            assert.deepStrictEqual(warns.filter((w) => w.startsWith('[box-scroll-busy]')), ['[box-scroll-busy] 等捲動結束逾時(3000ms, 期間 scroll 事件 7 次), 照常捲入與量框'])
            let g = mkFound({ styleRes: { pending: [], failed: [] }, idleRes: { idle: true, scrolls: 0 } })
            let r = await consoleOf(async () => {
                await captureStableWithBox(g.page, g.loc, g.opt({}))
            })
            assert.deepStrictEqual(r.warns, [], '就緒且靜止時不告警')
        })

        it('[OD04] scrollTall: 目標比可視區大(tall)且 scrollTall:false 不捲動(不印 [box-scroll]); 預設(true)捲入並印之; 非 tall 時無論 scrollTall 為何皆捲入', async function() {
            let mk = async (tall, extra) => {
                let f = mkFound({ tall })
                let { logs } = await consoleOf(async () => {
                    await captureStableWithBox(f.page, f.loc, f.opt(extra))
                })
                return { scrolls: f.rec.scrollArgs.length, boxScroll: logs.filter((l) => l.startsWith('[box-scroll]')).length }
            }
            assert.deepStrictEqual(await mk(true, { scrollTall: false }), { scrolls: 0, boxScroll: 0 })
            assert.deepStrictEqual(await mk(true, {}), { scrolls: 1, boxScroll: 1 })
            assert.deepStrictEqual(await mk(true, { scrollTall: true }), { scrolls: 1, boxScroll: 1 })
            assert.deepStrictEqual(await mk(false, { scrollTall: false }), { scrolls: 1, boxScroll: 0 })
            assert.deepStrictEqual(await mk(false, {}), { scrolls: 1, boxScroll: 0 })
        })

        it('[OD05] waitScrollIdle:false 不呼叫 waitScrollIdleFn; waitStyles:false 不呼叫 waitStylesFn(轉傳給 capture 之鍵不被吞)', async function() {
            let f = mkFound()
            await captureStableWithBox(f.page, f.loc, f.opt({ waitScrollIdle: false, waitStyles: false }))
            assert.deepStrictEqual(f.rec.idleArgs, [])
            assert.deepStrictEqual(f.rec.styleArgs, [])
        })

        it('[OD06] 自用鍵無效之 debug 警告為固定詞彙(含預設值描述), 依讀取順序; 傳入之值不外洩', async function() {
            let f = mkFound()
            let logs = []
            let funLog = (m, info) => logs.push([m, info])
            let BAD = 'BAD-SECRET'
            await captureStableWithBox(f.page, f.loc, f.opt({ debug: true, funLog, mask: BAD, guardSmall: BAD, allowNoBox: BAD, coverCheck: BAD, scrollTimeoutMs: BAD, scrollTall: BAD, waitScrollIdle: BAD, scrollIdleTimeoutMs: BAD, waitScrollIdleFn: BAD, preWaitMs: BAD, styleTimeoutMs: BAD, capture: undefined })).catch(() => {})
            let p = P('captureStableWithBox')
            let bool = (k, d) => `${p}invalid opt.${k}: must be a boolean, using default ${d}`
            let num = (k, d) => `${p}invalid opt.${k}: must be a number from 0 to 2147483647, using default ${d}`
            let want = [
                `${p}invalid opt.mask: must be an array, using default []`,
                bool('guardSmall', 'true'),
                bool('allowNoBox', 'false'),
                `${p}invalid opt.coverCheck: must be one of 'throw', 'warn', 'off', using default 'throw' or the E2E_COVER_CHECK environment variable`,
                num('scrollTimeoutMs', 8000),
                bool('scrollTall', 'true'),
                bool('waitScrollIdle', 'true'),
                num('scrollIdleTimeoutMs', 3000),
                `${p}invalid opt.waitScrollIdleFn: must be a function, using default waitScrollIdle`,
                num('preWaitMs', 300),
                num('styleTimeoutMs', 30000),
            ]
            //captureStable 亦以 getOptReader 讀選項(2026-12-21 起): 與 captureStableWithBox 共用之 styleTimeoutMs(照常透傳)於其讀取時再警告一次(另一個 tag), 位於本函數之警告之後
            let wantCapture = `${P('captureStable')}invalid opt.styleTimeoutMs: must be a number from 0 to 2147483647, using default 30000`
            assert.deepStrictEqual(logs.map((l) => l[0]), [...want, wantCapture])
            assert.deepStrictEqual(logs.map((l) => l[1].reason), [...want, wantCapture].map(() => 'invalid'))
            assert.ok(logs.slice(0, want.length).every((l) => l[1].fn === FN('captureStableWithBox')))
            assert.strictEqual(logs[want.length][1].fn, FN('captureStable'))
            assert.ok(logs.every((l) => !l[0].includes('SECRET')))
        })

        it('[OD07] capture 無效之警告詞彙(預設為 captureStable)', async function() {
            let f = mkFound()
            let logs = []
            let funLog = (m, info) => logs.push([m, info.key])
            await captureStableWithBox(f.page, f.loc, f.opt({ debug: true, funLog, capture: 'x', maxRetries: 1, intervalMs: 1, initialWaitMs: 0 })).catch(() => {})
            assert.deepStrictEqual(logs.filter((l) => l[1] === 'capture').map((l) => l[0]), [`${P('captureStableWithBox')}invalid opt.capture: must be a function, using default captureStable`])
        })

    })

    describe('composeBox', function() {

        it('[OD10] 鍵依 composeBox 宣告之順序預讀(V11: pad, margin, strokeWidth, color, radius, guardSmall, bounds, onSkip), 每鍵只讀一次', async function() {
            let order = []
            let o = {}
            for (let k of ['onSkip', 'bounds', 'guardSmall', 'radius', 'color', 'strokeWidth', 'margin', 'pad']) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get() {
                        order.push(k)
                        return undefined
                    },
                })
            }
            await composeBox(blank(), { left: 50, top: 40, right: 120, bottom: 90 }, o)
            assert.deepStrictEqual(order, ['pad', 'margin', 'strokeWidth', 'color', 'radius', 'guardSmall', 'bounds', 'onSkip'])
        })

        it('[OD11] 框過小之 onSkip 訊息全文(夾邊後寬高取整、stroke 為使用之框線寬); 回傳原圖', async function() {
            let buf = blank()
            let msgs = []
            let out = await composeBox(buf, { left: 500, top: 500, right: 500, bottom: 500 }, { onSkip: (m) => msgs.push(m) })
            assert.ok(out === buf)
            assert.deepStrictEqual(msgs, ['框過小(夾邊後 -297x-297px, 不足 stroke 5px; 目標可能在畫面外或尺寸為 0)'])
            let msgs2 = []
            await composeBox(buf, { left: 100, top: 100, right: 100, bottom: 100 }, { strokeWidth: 20, pad: 2, margin: 3, onSkip: (m) => msgs2.push(m) })
            assert.deepStrictEqual(msgs2, ['框過小(夾邊後 4x4px, 不足 stroke 20px; 目標可能在畫面外或尺寸為 0)'])
        })

        it('[OD12] 數值鍵無效之警告詞彙(必為「a … number」固定詞彙, 含預設值)', async function() {
            let logs = []
            await composeBox(blank(), { left: 50, top: 40, right: 120, bottom: 90 }, { debug: true, funLog: (m) => logs.push(m), pad: 'x', margin: 'x', strokeWidth: 'x', radius: 'x' })
            assert.deepStrictEqual(logs.length, 4)
            let re = (k, d) => new RegExp(`^${P('composeBox').replace(/[[\]]/g, '\\$&')}invalid opt\\.${k}: must be a (finite|valid) number, using default ${d}$`)
            assert.match(logs[0], re('pad', 6))
            assert.match(logs[1], re('margin', 3))
            assert.match(logs[2], re('strokeWidth', 5))
            assert.match(logs[3], re('radius', 4))
        })

    })

    describe('inkRect', function() {

        it('[OD20] 有效之 neighbors 不產生警告; 非陣列才警告(詞彙固定); pad 與 neighbors 之預讀順序為 pad、neighbors', async function() {
            let logs = []
            let funLog = (m, info) => logs.push([m, info.key])
            inkRect({ x: 10, y: 10, width: 20, height: 20 }, { debug: true, funLog, neighbors: [{ x: 50, y: 10, width: 5, height: 5 }] })
            assert.deepStrictEqual(logs, [])
            inkRect({ x: 10, y: 10, width: 20, height: 20 }, { debug: true, funLog, neighbors: 'x' })
            assert.deepStrictEqual(logs, [[`${P('inkRect')}invalid opt.neighbors: must be an array of rectangles, using default []`, 'neighbors']])
            let order = []
            let o = {}
            for (let k of ['neighbors', 'pad']) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get() {
                        order.push(k)
                        return undefined
                    },
                })
            }
            inkRect({ x: 10, y: 10, width: 20, height: 20 }, o)
            assert.deepStrictEqual(order, ['pad', 'neighbors'])
        })

        it('[OD21] inkRect 之自用鍵於進入時依宣告序預讀(pad、neighbors, 其後 debug): pad 無效而拋錯前 neighbors 與 debug 已各讀一次(V11)', function() {
            let order = []
            let o = {}
            for (let [k, v] of [['debug', undefined], ['neighbors', undefined], ['pad', -1]]) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get() {
                        order.push(k)
                        return v
                    },
                })
            }
            assert.throws(() => inkRect({ x: 10, y: 10, width: 20, height: 20 }, o), { message: 'inkRect: invalid pad: must be a non-negative number' })
            assert.deepStrictEqual(order, ['pad', 'neighbors', 'debug'])
        })

    })

})
