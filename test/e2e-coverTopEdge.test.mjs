import assert from 'assert'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'


//captureStableWithBox 之被蓋住檢查加驗「上緣一帶」(帳本 sgud/rule/rulebook_cover.md R-CV-1～R-CV-8; 排程第 476 項, Gitea #151 之延伸)
//背景: 原只以目標中心點 elementFromPoint 檢查遮蔽; 目標上緣一帶被固定標題帶蓋住而中心未蓋住時照樣通過, 紅框落在標題帶上(全域技能 role-coder-for-test-e2e §7.3 第 5 條)。
//作法: 另取「上緣往下 6px 之水平中點」做同一判定(擇此而不取捲動容器之可視上緣: 後者只認得捲動容器之裁切, 認不得固定覆蓋層、黏性標題、浮出面板等任何蓋在上緣之元素;
//      且須先找到捲動容器, 與使用端之捲入輔助重複)。大於其可視區之目標(多為整個檢視面板, 上緣可能合法地位於標題帶之下; 漏報見帳本 §3)與上緣不在視窗內者不判上緣。
//頁面為 setContent 之純 HTML(無伺服器、無外連); 只啟動 headless shell。固定帶 #band 為 position:fixed、高 60px(底緣 y=60); 目標 #card 為 position:absolute


let BAND_H = 60
//上緣往下之探測距離(須與 src/captureStableWithBox.mjs 之 COVER_TOP_PROBE_PX 相同; 本測試以重疊深度之邊界案釘住該值)
let PROBE_PX = 6


//頁面: 固定標題帶(0..60) + 目標(left 100、寬 300); cardTop 為目標上緣、cardH 為高
let pageHtml = ({ cardTop = 40, cardH = 100, bandPe = '', inner = '', pre = '' } = {}) => `<!doctype html><html><body style="margin:0;font:14px sans-serif;height:3000px">
<div id="band" style="position:fixed;left:0;top:0;width:100%;height:${BAND_H}px;background:#345;color:#fff;z-index:10;${bandPe}">band</div>
${pre}<div id="card" style="position:absolute;left:100px;top:${cardTop}px;width:300px;height:${cardH}px;background:#eee">card${inner}</div>
</body></html>`


describe('captureStableWithBox 被蓋住檢查: 上緣一帶(無伺服器, 真 Chromium)', function() {
    this.timeout(120000)

    let browser = null
    let page = null
    //scrollTall:false: 不捲動(本檔之案自行安排位置); 其餘為縮短等待
    let base = { maxRetries: 2, intervalMs: 50, initialWaitMs: 0, preWaitMs: 0, scrollTimeoutMs: 500, scrollTall: false, waitScrollIdle: false }
    //固定 coverCheck:'throw': 不受環境變數 E2E_COVER_CHECK(使用端依 README §5 以 warn 盤查全套時)影響; 環境變數之行為只在 [CT04] 以 base(不帶 coverCheck)驗證
    let fast = { ...base, coverCheck: 'throw' }

    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
        browser = await launchBrowser()
    })
    after(async function() {
        if (browser) await browser.close()
    })
    beforeEach(async function() {
        let ctx = await browser.newContext({ viewport: { width: 800, height: 600 } })
        page = await ctx.newPage()
    })
    afterEach(async function() {
        if (page) await page.context().close()
    })

    //收集 console.warn(含 [box-covered])
    async function withWarns(fn) {
        let warned = []
        let orig = console.warn
        console.warn = (m) => warned.push(String(m))
        try {
            await fn()
        }
        finally {
            console.warn = orig
        }
        return warned
    }

    it('[CT01] 上緣一帶被固定標題帶蓋住、中心未蓋住(重疊 20px): 選擇器、Locator、量測型目標(itemsUnionBox 包 Locator)皆拋錯並寫明「上緣」', async function() {
        //spec 句: 技能 §7.3 第 5 條——目標須在可視範圍內; 上緣被標題帶蓋住時紅框會框到標題帶上; 蓋住即拋錯
        await page.setContent(pageHtml({ cardTop: BAND_H - 20 }))
        //前提: 中心(y=90)未被蓋住, 上緣往下 6px(y=46)被標題帶蓋住
        let hits = await page.evaluate(() => [document.elementFromPoint(250, 90).id, document.elementFromPoint(250, 46).id])
        assert.deepStrictEqual(hits, ['card', 'band'], '前提: 只有上緣被蓋住')
        let targets = [
            ['選擇器', '#card', /^captureStableWithBox: 紅框目標被其他元素蓋住.*#card 之上緣\(往下 6px\)被 div「band」 蓋住; 確屬設計者請傳 coverCheck:'off'$/],
            ['Locator', () => page.locator('#card'), /Locator 之上緣\(往下 6px\)被 div「band」 蓋住/],
            ['量測型目標', () => itemsUnionBox(page.locator('#card'), { fit: true }), /Locator 之上緣\(往下 6px\)被 div「band」 蓋住/],
        ]
        for (let [name, t, re] of targets) {
            await assert.rejects(() => captureStableWithBox(page, typeof t === 'function' ? t() : t, fast), (err) => {
                assert.match(err.message, re, `${name}: ${err.message}`)
                assert.ok(!err.message.includes('之中心被'), `${name}: 中心未被蓋住, 不得報中心`)
                return true
            }, name)
        }
    })

    it('[CT02] 重疊深度之邊界(以上緣往下 6px 為界): 重疊 0、3、6px 通過; 7、12、20px 拋錯', async function() {
        for (let k of [0, 3, 6, 7, 12, 20]) {
            await page.setContent(pageHtml({ cardTop: BAND_H - k }))
            let run = () => captureStableWithBox(page, '#card', fast)
            if (k <= PROBE_PX) {
                assert.ok(Buffer.isBuffer(await run()), `重疊 ${k}px 不應拋錯`)
            }
            else {
                await assert.rejects(run, /#card 之上緣\(往下 6px\)被 div「band」 蓋住/, `重疊 ${k}px 應拋錯`)
            }
        }
    })

    it('[CT03] 中心與上緣皆被蓋住(整頁遮罩): 只報中心一次, 訊息與改版前相同(不重複報上緣)', async function() {
        await page.setContent(pageHtml({ cardTop: 200 }) + '<div id="shield" style="position:fixed;left:0;top:0;width:100vw;height:100vh;overscroll-behavior:none;background:rgba(0,0,0,.3)"></div>')
        await assert.rejects(() => captureStableWithBox(page, '#card', fast), (err) => {
            assert.match(err.message, /#card 之中心被 div\(彈窗遮罩層內\)/)
            assert.ok(!err.message.includes('之上緣'), err.message)
            assert.strictEqual(err.message.split('#card 之').length - 1, 1, '同一目標只報一次(中心優先)')
            return true
        })
    })

    it('[CT04] coverCheck 三種模式語意不變: warn 只告警(一則, 含「上緣」)並回圖; off 不檢查; 環境變數 E2E_COVER_CHECK 亦適用', async function() {
        await page.setContent(pageHtml({ cardTop: BAND_H - 20 }))
        let buf = null
        let warned = await withWarns(async() => {
            buf = await captureStableWithBox(page, '#card', { ...fast, coverCheck: 'warn' })
        })
        assert.ok(Buffer.isBuffer(buf))
        assert.strictEqual(warned.length, 1, warned.join('\n'))
        assert.ok(warned[0].startsWith('[box-covered] ') && warned[0].includes('#card 之上緣(往下 6px)被'), warned[0])
        let warned2 = await withWarns(async() => {
            assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', { ...fast, coverCheck: 'off' })))
        })
        assert.strictEqual(warned2.length, 0, 'off 不告警')
        let prev = process.env.E2E_COVER_CHECK
        try {
            process.env.E2E_COVER_CHECK = 'warn'
            let warned3 = await withWarns(async() => {
                assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', base)))
            })
            assert.strictEqual(warned3.length, 1)
            process.env.E2E_COVER_CHECK = 'off'
            let warned4 = await withWarns(async() => {
                assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', base)))
            })
            assert.strictEqual(warned4.length, 0)
            //opt.coverCheck 優先於環境變數
            await assert.rejects(() => captureStableWithBox(page, '#card', fast), /之上緣\(往下 6px\)被/, 'opt.coverCheck 優先')
        }
        finally {
            if (prev === undefined) delete process.env.E2E_COVER_CHECK
            else process.env.E2E_COVER_CHECK = prev
        }
    })

    it('[CT05] 不算被蓋住: 標題帶未與目標重疊; 蓋在上緣者為目標之子孫; pointer-events:none 之標題帶(命中測試穿透)', async function() {
        //標題帶未重疊
        await page.setContent(pageHtml({ cardTop: BAND_H + 20 }))
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '未重疊')
        //上緣被目標自己之子元素佔住(徽章)
        await page.setContent(pageHtml({ cardTop: 200, inner: '<span id="badge" style="position:absolute;left:100px;top:0;width:60px;height:30px;background:#c33"></span>' }))
        let hit = await page.evaluate(() => document.elementFromPoint(250, 206).id)
        assert.strictEqual(hit, 'badge', '前提: 上緣探測點命中子元素')
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '子孫不算蓋住')
        //標題帶 pointer-events:none: elementFromPoint 看不到它
        await page.setContent(pageHtml({ cardTop: BAND_H - 20, bandPe: 'pointer-events:none;' }))
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), 'pointer-events:none 之帶不計(既有語意: 與中心點檢查相同)')
    })

    it('[CT06] 上緣不在視窗內不判上緣(不取視窗邊界上之點代判): 捲動後目標上緣在視窗上方、中心可見未被蓋住 → 通過', async function() {
        //目標 top 300、高 300; 頁面捲動 350 → 視窗座標 top=-50(上緣在視窗外), 中心 y=100 可見; 標題帶蓋住視窗 0..60
        await page.setContent(pageHtml({ cardTop: 300, cardH: 300 }))
        await page.evaluate(() => window.scrollTo(0, 350))
        let st = await page.evaluate(() => [window.scrollY, Math.round(document.getElementById('card').getBoundingClientRect().top), document.elementFromPoint(250, 0).id])
        assert.deepStrictEqual(st, [350, -50, 'band'], '前提: 上緣在視窗上方; 視窗最上緣一列被標題帶佔住(若以夾邊之點代判會誤報)')
        //量測型目標 scroll:null: 不再捲動
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, itemsUnionBox(page.locator('#card'), { scroll: null }), fast)))
    })

    it('[CT07] 大於其可視區之目標不判上緣(刻意: 多為整個檢視面板, 上緣可能合法地位於標題帶之下; 上緣被蓋住時漏報, 帳本 §3): 視窗內 900px 高、捲動容器內 500px 高(容器可視 300px)皆通過; 同位置之小目標拋錯', async function() {
        //視窗: 高 900 > 視窗 600, 上緣在標題帶下(top=40, 重疊 20px)
        await page.setContent(pageHtml({ cardTop: BAND_H - 20, cardH: 900 }))
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '視窗內之大目標')
        //捲動容器: top 40、高 300、overflow:auto; 目標高 500 > 容器可視 300; 標題帶蓋住容器上緣 20px
        await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif">
<div id="band" style="position:fixed;left:0;top:0;width:100%;height:${BAND_H}px;background:#345;color:#fff;z-index:10">band</div>
<div id="box" style="position:absolute;left:0;top:40px;width:800px;height:300px;overflow:auto"><div id="card" style="margin-left:100px;width:300px;height:500px;background:#eee">card</div></div>
</body></html>`)
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '捲動容器內大於其可視區之目標')
        //同位置、小目標(高 100): 判上緣 → 拋錯
        await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif">
<div id="band" style="position:fixed;left:0;top:0;width:100%;height:${BAND_H}px;background:#345;color:#fff;z-index:10">band</div>
<div id="box" style="position:absolute;left:0;top:40px;width:800px;height:300px;overflow:auto"><div id="card" style="margin-left:100px;width:300px;height:100px;background:#eee">card</div></div>
</body></html>`)
        await assert.rejects(() => captureStableWithBox(page, '#card', fast), /#card 之上緣\(往下 6px\)被 div「band」 蓋住/)
    })

    it('[CT08] 捲動容器裁切(標題帶在容器之外、目標上緣被容器裁掉一截而未被捲入輔助察覺): 上緣探測點命中標題帶 → 拋錯(Gitea #151 之形狀)', async function() {
        //標題帶高 80(固定、在容器外), 容器 top 80 高 400 可捲動; 目標高 100 於容器內捲到視窗 y=60..160(上 20px 被容器裁掉, 看到的是標題帶)
        await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif">
<div id="band" style="position:fixed;left:0;top:0;width:100%;height:80px;background:#345;color:#fff;z-index:10">band</div>
<div id="box" style="position:absolute;left:0;top:80px;width:800px;height:400px;overflow:auto"><div style="height:100px"></div><div id="card" style="margin-left:100px;width:300px;height:100px;background:#eee">card</div><div style="height:800px"></div></div>
</body></html>`)
        await page.evaluate(() => {
            document.getElementById('box').scrollTop = 120
        })
        let st = await page.evaluate(() => {
            let r = document.getElementById('card').getBoundingClientRect()
            let cx = r.left + r.width / 2
            return { top: Math.round(r.top), bottom: Math.round(r.bottom), center: document.elementFromPoint(cx, r.top + r.height / 2).id, topProbe: document.elementFromPoint(cx, r.top + 6).id }
        })
        assert.deepStrictEqual(st, { top: 60, bottom: 160, center: 'card', topProbe: 'band' }, '前提: 中心命中目標、上緣探測點命中標題帶')
        //量測型目標 scroll:null: 不經 scrollIntoViewIfNeeded(其會把目標捲到完全可見而自癒)
        await assert.rejects(() => captureStableWithBox(page, itemsUnionBox(page.locator('#card'), { scroll: null }), fast), /Locator 之上緣\(往下 6px\)被 div「band」 蓋住/)
    })

    it('[CT09] 多目標: 逐一判定, 只有被蓋住者列入訊息; 矩形目標不判', async function() {
        //#card 上緣被蓋、#ok 完好
        await page.setContent(pageHtml({ cardTop: BAND_H - 20, pre: '<div id="ok" style="position:absolute;left:500px;top:200px;width:100px;height:100px;background:#ddd">ok</div>' }))
        await assert.rejects(() => captureStableWithBox(page, ['#ok', '#card', { x: 10, y: 10, width: 20, height: 20 }], fast), (err) => {
            assert.ok(err.message.includes('#card 之上緣'), err.message)
            assert.ok(!err.message.includes('#ok'), err.message)
            return true
        })
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, ['#ok', { x: 10, y: 10, width: 20, height: 20 }], fast)), '未被蓋住之目標與矩形通過')
    })

    it('[CT10] 不探測之邊界(各以一個「若該條件失效則會拋錯」之版面釘住): 上緣在視窗外 3px(0 > top > -6)、高度恰 6px、零高、零寬、探測點在視窗最後一列之外; 高度 7px 則探測', async function() {
        //(a) 上緣在視窗上方 3px: 探測點 y=3 落在標題帶內(若不擋 top<0 則誤報); 中心(y=147)未被蓋住
        await page.setContent(pageHtml({ cardTop: -3, cardH: 300 }))
        let a = await page.evaluate(() => [Math.round(document.getElementById('card').getBoundingClientRect().top), document.elementFromPoint(250, 3).id])
        assert.deepStrictEqual(a, [-3, 'band'], '前提: 上緣在視窗上方 3px、y=3 命中標題帶')
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '上緣在視窗外不判')
        //(b) 高度恰 6px: 探測點 y=top+6 落在目標之外(命中正下方之鄰居, 若不擋即誤報); 高度 7px: 探測點在目標內最後一列, 被疊在其上之覆蓋物蓋住 → 拋錯
        let under = '<div id="under" style="position:absolute;left:100px;top:206px;width:300px;height:50px;background:#ccc;z-index:5">under</div>'
        await page.setContent(pageHtml({ cardTop: 200, cardH: 6, pre: under }))
        let b = await page.evaluate(() => [document.elementFromPoint(250, 206).id, document.elementFromPoint(250, 203).id])
        assert.deepStrictEqual(b, ['under', 'card'], '前提: 高 6px 時 y=top+6 命中鄰居、中心命中目標')
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '高度 6px 不判上緣')
        await page.setContent(pageHtml({ cardTop: 200, cardH: 7, pre: under }))
        let b7 = await page.evaluate(() => [document.elementFromPoint(250, 206).id, document.elementFromPoint(250, 203).id])
        assert.deepStrictEqual(b7, ['under', 'card'], '前提: 高 7px 時 y=top+6 為目標內最後一列、被鄰居疊住')
        await assert.rejects(() => captureStableWithBox(page, '#card', fast), /#card 之上緣\(往下 6px\)被 div「under」 蓋住/, '高度 7px 判上緣')
        //(c) 零高、零寬(須 allowNoBox 才不在量框前拋錯): 其「中心」落在覆蓋物上(若不擋零尺寸即誤報中心)
        let ov = '<div id="ov" style="position:absolute;left:90px;top:0;width:400px;height:300px;background:#ccc;z-index:20">ov</div>'
        for (let [name, style] of [['零高', 'height:0;width:300px'], ['零寬', 'height:100px;width:0']]) {
            await page.setContent(`<!doctype html><html><body style="margin:0;height:3000px">${ov}<div id="zero" style="position:absolute;left:100px;top:100px;${style}"></div></body></html>`)
            let z = await page.evaluate(() => document.elementFromPoint(100, 100).id)
            assert.strictEqual(z, 'ov', `前提(${name}): 目標左上角之點命中覆蓋物`)
            assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#zero', { ...fast, allowNoBox: true })), `${name}之目標不判`)
        }
        //(d) 探測點在視窗最後一列之外: 目標 top=597(視窗高 600)→ 探測點 y=603; elementFromPoint 於視窗外回 null, 故不誤報(本條件與 elementFromPoint 之行為等價, 此案同時記錄該前提)
        await page.setContent(pageHtml({ cardTop: 597, cardH: 100 }))
        let d = await page.evaluate(() => [document.elementFromPoint(250, 603), Math.round(document.getElementById('card').getBoundingClientRect().top)])
        assert.deepStrictEqual(d, [null, 597], '前提: 視窗外之點 elementFromPoint 為 null')
        assert.ok(Buffer.isBuffer(await captureStableWithBox(page, '#card', fast)), '探測點在視窗外不判')
    })

    //以下三案(mutcheck 補案): 釘住 inspectInPage 之幾何與簡述(視窗 800x600; 頁面 margin 0、高 3000px; 目標 #t 皆 position:absolute)
    let doc = (body) => `<!doctype html><html><body style="margin:0;font:14px sans-serif;height:3000px">${body}</body></html>`
    let abs = (style, inner = '') => `<div id="t" style="position:absolute;background:#eee;${style}">${inner}</div>`

    //判定 inspectInPage(mode:'tall'): 預設 scrollTall:true 時, 被判為「比其可視區大且已部分入鏡」者印 [box-scroll] 告警
    async function isTall(html) {
        await page.setContent(html)
        let logs = []
        let orig = console.log
        console.log = (m) => logs.push(String(m))
        try {
            await captureStableWithBox(page, '#t', { ...base, coverCheck: 'off', scrollTall: true }).catch(() => {})
        }
        finally {
            console.log = orig
        }
        return logs.some((l) => l.includes('[box-scroll]'))
    }

    it('[CT11] 「比可視區大且已部分入鏡」之判定(inspectInPage mode:tall; R-CV-7 行為不變之釘住): 高寬各含 1px 容差之邊界、與視窗四邊之相接、遠離、捲動/裁切容器之交集', async function() {
        let cases = [
            //高(視窗高 600; 容差 +1)
            ['高 602(> 600 + 1)', abs('left:100px;top:0;width:300px;height:602px'), true],
            ['高 601(容差內)', abs('left:100px;top:0;width:300px;height:601px'), false],
            ['小目標', abs('left:100px;top:10px;width:300px;height:100px'), false],
            //寬(視窗寬 800; 容差 +1)
            ['寬 802(> 800 + 1)', abs('left:0;top:10px;width:802px;height:100px'), true],
            ['寬 801(容差內)', abs('left:0;top:10px;width:801px;height:100px'), false],
            //上緣在視窗上方、下緣在視窗內(部分入鏡)
            ['高 1000 部分入鏡', abs('left:100px;top:-500px;width:300px;height:1000px'), true],
            //與視窗四邊恰相接或遠離: 皆未入鏡
            ['下緣恰在視窗上緣(bottom = 0)', abs('left:100px;top:-1000px;width:300px;height:1000px'), false],
            ['上緣恰在視窗下緣(top = 600)', abs('left:100px;top:600px;width:300px;height:1000px'), false],
            ['右緣恰在視窗左緣(right = 0)', abs('left:-300px;top:0;width:300px;height:1000px'), false],
            ['左緣恰在視窗右緣(left = 800)', abs('left:800px;top:0;width:300px;height:1000px'), false],
            ['遠離: 上方', abs('left:100px;top:-1500px;width:300px;height:1000px'), false],
            ['遠離: 下方', abs('left:100px;top:900px;width:300px;height:1000px'), false],
            ['遠離: 左側', abs('left:-1000px;top:0;width:300px;height:1000px'), false],
            ['遠離: 右側', abs('left:1000px;top:0;width:300px;height:1000px'), false],
        ]
        //容器(left 100、top 100、寬 200、高 300)內之目標
        let inBox = (child, cstyle = '') => doc(`<div id="c" style="position:absolute;left:100px;top:100px;width:200px;height:300px;overflow:hidden;${cstyle}"><div id="t" style="background:#eee;${child}">x</div></div>`)
        cases.push(
            ['容器內目標比容器寬(300 > 200; 視窗內未超出)', inBox('width:300px;height:50px'), true],
            ['容器內目標比容器寬、overflow:auto 亦裁切', inBox('width:300px;height:50px', 'overflow:auto'), true],
            ['容器內目標比容器高(500 > 300)', inBox('width:100px;height:500px'), true],
            ['容器內目標不比容器大', inBox('width:150px;height:50px'), false],
            ['容器 overflow:visible 不裁切(寬 300 < 視窗 800)', inBox('width:300px;height:50px', 'overflow:visible'), false],
            //一軸 hidden、另一軸 clip(clip 不被計算為 auto, 兩軸之值不同): 判定式須兩軸皆讀, 只讀其一則漏掉另一軸為 hidden 之裁切
            ['容器 overflow-x:hidden、overflow-y:clip 裁切', inBox('width:300px;height:50px', 'overflow-x:hidden;overflow-y:clip'), true],
            ['容器 overflow-x:clip、overflow-y:hidden 裁切', inBox('width:300px;height:50px', 'overflow-x:clip;overflow-y:hidden'), true],
        )
        let got = []
        for (let [name, html] of cases) {
            got.push([name, await isTall(html)])
        }
        assert.deepStrictEqual(got, cases.map(([name, , want]) => [name, want]))
        //前提(上兩案之鑑別力): clip 不被計算為 auto——一軸 hidden/scroll/auto、另一軸 clip 時兩軸之計算值不同(判定式須兩軸皆讀); 一軸非 visible、另一軸 visible 則後者計算為 auto
        await page.setContent(doc('<div id="a" style="overflow-x:hidden;overflow-y:clip"></div><div id="b" style="overflow-x:clip;overflow-y:hidden"></div><div id="c" style="overflow-x:hidden"></div><div id="d" style="overflow-y:scroll"></div>'))
        let ov = await page.evaluate(() => ['a', 'b', 'c', 'd'].map((id) => {
            let cs = window.getComputedStyle(document.getElementById(id))
            return [cs.overflowX, cs.overflowY]
        }))
        assert.deepStrictEqual(ov, [['hidden', 'clip'], ['clip', 'hidden'], ['hidden', 'auto'], ['auto', 'scroll']])
    })

    //只做被蓋住檢查、不捲動不量框之量測型目標(probe 為 #t): 回傳被蓋住之訊息片段或 null
    async function coverOf(html) {
        await page.setContent(html)
        let target = { scroll: null, measure: () => ({ x: 10, y: 10, width: 20, height: 20 }), label: 'm', probe: '#t' }
        try {
            await captureStableWithBox(page, target, fast)
            return null
        }
        catch (err) {
            let m = /蓋住就框蓋在上面的\): (.*); 確屬設計者請傳/.exec(err.message)
            return m ? m[1] : `其他錯誤: ${err.message.slice(0, 120)}`
        }
    }
    let ovl = (style, inner = '', attr = '') => `<div id="o" ${attr} style="position:fixed;z-index:9;background:#c33;${style}">${inner}</div>`

    it('[CT12] 被蓋住檢查之探測點與邊界: 中心點之位置與夾邊(視窗四緣)、恰相接、未入鏡者不探測; 上緣之 top 界線(0、-1)與視窗最後一列; 1px 寬高; 目標 pointer-events:none', async function() {
        let center = '#t 之中心被 div 蓋住'
        let top = '#t 之上緣(往下 6px)被 div 蓋住'
        let cases = [
            //中心點取目標之水平垂直中點(僅蓋住中心 20x20 之覆蓋層)
            ['窄覆蓋層恰在中心', abs('left:100px;top:200px;width:300px;height:100px') + ovl('left:240px;top:240px;width:20px;height:20px'), center],
            //中心落在視窗外時夾到視窗最後一列/行(右、下)與第 0 列/行(左、上): 各以 1px 細條蓋住該列/行
            ['中心在視窗右外 → 夾到最右一行(x=799)', abs('left:700px;top:100px;width:600px;height:100px') + ovl('right:0;top:0;width:1px;height:100%'), center],
            ['中心在視窗下外 → 夾到最下一列(y=599)', abs('left:100px;top:500px;width:300px;height:300px') + ovl('left:0;bottom:0;width:100%;height:1px'), center],
            ['中心在視窗左外 → 夾到第 0 行', abs('left:-300px;top:100px;width:400px;height:100px') + ovl('left:0;top:0;width:1px;height:100%'), center],
            ['中心在視窗上外 → 夾到第 0 列', abs('left:100px;top:-300px;width:300px;height:400px') + ovl('left:0;top:0;width:100%;height:1px'), center],
            //夾邊後之點恰落在目標邊上(含等號, 既有行為): 仍探測
            ['夾邊點 = 目標左緣(left 799)', abs('left:799px;top:100px;width:300px;height:100px') + ovl('right:0;top:0;width:1px;height:100%'), center],
            ['夾邊點 = 目標右緣(right 0)', abs('left:-300px;top:100px;width:300px;height:100px') + ovl('left:0;top:0;width:1px;height:100%'), center],
            ['夾邊點 = 目標上緣(top 599)', abs('left:100px;top:599px;width:300px;height:300px') + ovl('left:0;bottom:0;width:100%;height:1px'), center],
            ['夾邊點 = 目標下緣(bottom 0)', abs('left:100px;top:-300px;width:300px;height:300px') + ovl('left:0;top:0;width:100%;height:1px'), center],
            //夾邊後之點落在目標之外(目標整個在視窗某一側之外): 不探測, 視窗邊緣之覆蓋物不算
            ['目標整個在視窗左外', abs('left:-500px;top:100px;width:300px;height:100px') + ovl('left:0;top:0;width:1px;height:100%'), null],
            ['目標整個在視窗右外', abs('left:900px;top:100px;width:300px;height:100px') + ovl('right:0;top:0;width:1px;height:100%'), null],
            ['目標整個在視窗上外', abs('left:100px;top:-500px;width:300px;height:300px') + ovl('left:0;top:0;width:100%;height:1px'), null],
            ['目標整個在視窗下外', abs('left:100px;top:700px;width:300px;height:100px') + ovl('left:0;bottom:0;width:100%;height:1px'), null],
            //上緣探測: top = 0 探測、top = -1 不探測(中心皆未被蓋住; 覆蓋物為固定標題帶 y 0..60)
            ['上緣 top = 0 → 判上緣', abs('left:100px;top:0;width:300px;height:200px') + ovl('left:0;top:0;width:100%;height:60px'), top],
            ['上緣 top = -1 → 不判上緣', abs('left:100px;top:-1px;width:300px;height:200px') + ovl('left:0;top:0;width:100%;height:60px'), null],
            //探測點 = 視窗最後一列(y=599): 判; 高 7px 使中心(596.5)未被蓋住
            ['探測點在最後一列(y=599) → 判上緣', abs('left:100px;top:593px;width:300px;height:7px') + ovl('left:0;bottom:0;width:100%;height:1px'), top],
            //探測點上限為整數列索引(innerHeight-1=599): 小數探測點 y=599.25(命中測試取整為第 599 列, 覆蓋物蓋住該列)仍不判(保守; 目標高 6.75 使其底緣恰在視窗底、免被捲入而位移)
            ['探測點在最後一列之小數部分(y=599.25) → 不判上緣', abs('left:100px;top:593.25px;width:300px;height:6.75px') + ovl('left:0;bottom:0;width:100%;height:1px'), null],
            //1px 寬、1px 高之目標仍判中心
            ['寬 1px 目標之中心被蓋住', abs('left:100px;top:100px;width:1px;height:100px') + ovl('left:90px;top:140px;width:30px;height:20px'), center],
            ['高 1px 目標之中心被蓋住', abs('left:100px;top:100px;width:100px;height:1px') + ovl('left:140px;top:90px;width:20px;height:30px'), center],
            //目標自身 pointer-events:none: 命中測試穿透到其祖先(body), 祖先不算蓋住
            ['目標 pointer-events:none → 命中祖先, 不算', abs('left:100px;top:100px;width:300px;height:100px;pointer-events:none', 'card'), null],
        ]
        let got = []
        for (let [name, html] of cases) {
            got.push([name, await coverOf(doc(html))])
        }
        assert.deepStrictEqual(got, cases.map(([name, , want]) => [name, want]))
    })

    it('[CT13] 蓋住者之簡述: 標籤、前兩個 class(以 . 連接, 多餘空白略)、文字(空白折成一格、截 30 字)、無文字者不帶「」', async function() {
        //覆蓋層落在目標(left 100、top 200、300x100)之中心(250,250)
        let on = (inner, attr = '', style = '') => abs('left:100px;top:200px;width:300px;height:100px') + ovl(`left:200px;top:220px;width:100px;height:60px;${style}`, inner, attr)
        let cases = [
            ['三個 class 取前兩個、帶文字', on('hello', 'class="  bar   big extra "'), '#t 之中心被 div.bar.big「hello」 蓋住'],
            ['有 class、無文字', on('', 'class="solo"'), '#t 之中心被 div.solo 蓋住'],
            ['空白(含換行)折成一格', on('a   b\nc', '', 'white-space:pre'), '#t 之中心被 div「a b c」 蓋住'],
            ['文字截 30 字', on('0123456789'.repeat(4)), '#t 之中心被 div「012345678901234567890123456789」 蓋住'],
            ['剛好 30 字不截', on('0123456789'.repeat(3)), '#t 之中心被 div「012345678901234567890123456789」 蓋住'],
        ]
        let got = []
        for (let [name, html] of cases) {
            got.push([name, await coverOf(doc(html))])
        }
        assert.deepStrictEqual(got, cases.map(([name, , want]) => [name, want]))
    })

})
