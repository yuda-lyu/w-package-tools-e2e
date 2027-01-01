import assert from 'assert/strict'
import sharp from 'sharp'
import captureStable from '../src/captureStable.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'


//量框前捲入目標之各步(時限、次序、查詢失敗時續行), 與 shotOpts、動畫圖片區之座標(帳本 sgud/rule/rulebook_ready.md R-WT-1、rulebook_settle.md R-SF-1); 頁面與截圖皆為替身


let white = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer()

//紅框左緣與上緣(無框回 null)
async function boxAt(buf) {
    let { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    let left = Infinity
    let top = Infinity
    for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
            let i = (y * info.width + x) * 3
            if (data[i] === 255 && data[i + 1] === 34 && data[i + 2] === 102) {
                left = Math.min(left, x)
                top = Math.min(top, y)
            }
        }
    }
    return left === Infinity ? null : [left, top]
}

//目標替身: 視窗座標 (60,50) 之 40x20; fail 內之名稱其操作一律失敗
let mkLoc = (log, { count = 1, visible = true, tall = false, fail = [] } = {}) => {
    let act = async (name, info, value) => {
        log.push([name, ...info])
        await new Promise((resolve) => setImmediate(resolve))
        if (fail.includes(name)) {
            throw new Error(`${name} failed`)
        }
        log.push([`${name}-end`])
        return value
    }
    let loc = {
        first: () => loc,
        count: async () => count,
        isVisible: () => act('isVisible', [], visible),
        evaluate: (fn, arg, o) => act('tall', [typeof fn, arg.mode, o.timeout], tall),
        scrollIntoViewIfNeeded: (o) => act('scroll', [o.timeout]),
        boundingBox: async () => ({ x: 60, y: 50, width: 40, height: 20 }),
    }
    return loc
}

let shoot = async (loc, opt, log = []) => {
    let page = {
        waitForTimeout: async () => {
            log.push(['wait'])
        },
        mouse: { move: async () => {} },
        evaluate: async (fn, arg) => (arg === undefined ? { vw: 200, vh: 150, sx: 30, sy: 40 } : []),
    }
    let buf = await captureStableWithBox(page, loc, { preWaitMs: 0, waitStyles: false, waitScrollIdle: false, coverCheck: 'off', capture: async () => white(260, 220), ...opt })
    return await boxAt(buf)
}


describe('量框前之捲入與截圖座標(替身)', function() {

    it('[CB01] 捲入之時限大於 0(含 1)者照原值交出且不查可見性; 依序為量高度、捲入、完成後才等待與量框', async function() {
        let log = []
        assert.deepEqual(await shoot(mkLoc(log), { scrollTimeoutMs: 1 }, log), [84, 84])
        assert.deepEqual(log, [['tall', 'function', 'tall', 1], ['tall-end'], ['scroll', 1], ['scroll-end'], ['wait']])
    })

    it('[CB02] 目標不存在時不量高度', async function() {
        let log = []
        await shoot(mkLoc(log, { count: 0 }), {}, log)
        assert.deepEqual(log.filter((v) => v[0] === 'tall'), [])
        assert.deepEqual(log.filter((v) => v[0] === 'scroll'), [['scroll', 8000]])
    })

    it('[CB03] 量高度失敗者當成不比可視區大(照常捲入), 捲入失敗與查可見性失敗者續行, 皆照常出圖', async function() {
        let log = []
        assert.deepEqual(await shoot(mkLoc(log, { fail: ['tall'] }), { scrollTall: false }, log), [84, 84])
        assert.equal(log.filter((v) => v[0] === 'scroll-end').length, 1)
        assert.deepEqual(await shoot(mkLoc([], { fail: ['scroll'] }), {}), [84, 84])
        log = []
        assert.deepEqual(await shoot(mkLoc(log, { fail: ['isVisible'] }), { scrollTimeoutMs: 0 }, log), [84, 84])
        assert.equal(log.filter((v) => v[0] === 'scroll').length, 0)
        //對照: 比可視區大而 scrollTall:false 者不捲入
        log = []
        await shoot(mkLoc(log, { tall: true }), { scrollTall: false }, log)
        assert.equal(log.filter((v) => v[0] === 'scroll').length, 0)
    })

    it('[CB04] shotOpts 為陣列或函數者視為未給(全頁截圖之座標), 縱使其上有 fullPage 鍵', async function() {
        let rect = { x: 60, y: 50, width: 40, height: 20 }
        assert.deepEqual(await shoot(rect, { shotOpts: { fullPage: false } }), [54, 44])
        assert.deepEqual(await shoot(rect, { shotOpts: Object.assign([], { fullPage: false }) }), [84, 84])
        assert.deepEqual(await shoot(rect, { shotOpts: Object.assign(() => {}, { fullPage: false }) }), [84, 84])
        assert.deepEqual(await shoot(rect, { shotOpts: null }), [84, 84])
    })

    it('[CB06] waitStyles 為 false 者量框前不等樣式表; 未給或為 true 者恰等一次', async function() {
        let rect = { x: 60, y: 50, width: 40, height: 20 }
        let times = async (opt) => {
            let n = 0
            let waitStylesFn = async () => {
                n++
                return { pending: [], failed: [] }
            }
            await shoot(rect, { waitStylesFn, ...opt })
            return n
        }
        assert.equal(await times({ waitStyles: false }), 0)
        assert.equal(await times({ waitStyles: undefined }), 1)
        assert.equal(await times({ waitStyles: true }), 1)
    })

    it('[CB07] 不可列舉之鍵不轉交給 capture, 本層亦不採用: 框依全頁截圖之座標, 照等樣式表', async function() {
        let rect = { x: 60, y: 50, width: 40, height: 20 }
        let n = 0
        let got = null
        let opt = {
            preWaitMs: 0,
            waitScrollIdle: false,
            coverCheck: 'off',
            waitStylesFn: async () => {
                n++
                return { pending: [], failed: [] }
            },
            capture: async (page, o) => {
                got = Object.keys(o)
                return white(260, 220)
            },
        }
        Object.defineProperty(opt, 'shotOpts', { enumerable: false, value: { fullPage: false } })
        Object.defineProperty(opt, 'waitStyles', { enumerable: false, value: false })
        let page = {
            waitForTimeout: async () => {},
            mouse: { move: async () => {} },
            evaluate: async (fn, arg) => (arg === undefined ? { vw: 200, vh: 150, sx: 30, sy: 40 } : []),
        }
        assert.deepEqual(await boxAt(await captureStableWithBox(page, rect, opt)), [84, 84])
        assert.deepEqual([n, got], [1, ['waitStylesFn']])
    })

    it('[CB05] captureStable: 只取含動畫之 SVG 圖片, 其區域依截圖方式換算後交給遮罩函數', async function() {
        let img = (src, left) => ({ src, getBoundingClientRect: () => ({ left, top: 7, width: 20, height: 10 }) })
        let moving = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><animate/></svg>')
        let still = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')
        let g = {
            window: { scrollX: 30, scrollY: 40 },
            document: { querySelectorAll: () => [img(still, 1), img(moving, 5), img('http://127.0.0.1/a.png', 9)] },
        }
        let run = async (shotOpts) => {
            let got = []
            let page = {
                mouse: { move: async () => {} },
                waitForTimeout: async () => {},
                evaluate: async (fn, arg) => {
                    if (!(arg && typeof arg === 'object' && 'basis' in arg)) {
                        return []
                    }
                    let prev = { window: globalThis.window, document: globalThis.document }
                    Object.assign(globalThis, g)
                    try {
                        return fn(arg)
                    }
                    finally {
                        for (let k of Object.keys(prev)) {
                            if (prev[k] === undefined) {
                                delete globalThis[k]
                            }
                            else {
                                globalThis[k] = prev[k]
                            }
                        }
                    }
                },
                screenshot: async () => white(100, 100),
            }
            await captureStable(page, {
                shotOpts,
                waitStyles: false,
                waitFonts: false,
                freezeSvg: false,
                initialWaitMs: 0,
                intervalMs: 0,
                imgSmilFill: 'black',
                maskFn: async (buf, rects) => {
                    got.push(rects.map((r) => [r.x, r.y, r.w, r.h]))
                    return buf
                },
            })
            return got[0]
        }
        assert.deepEqual(await run({}), [[35, 47, 20, 10]])
        assert.deepEqual(await run({ fullPage: false }), [[5, 7, 20, 10]])
        assert.deepEqual(await run({ clip: { x: 10, y: 20, width: 50, height: 50 } }), [[25, 27, 20, 10]])
    })

})
