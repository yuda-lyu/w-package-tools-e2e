import assert from 'assert'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'


//itemsUnionBox 之 fit：「元素自身有無可見邊界」之判定(Gitea issue #368)。按鈕、輸入欄、下拉、多行欄與一般元素同以計算後樣式判定(同一外觀同一框法)；
//替換元素與瀏覽器原生繪製之控制項維持元素本身；無邊框之表單控制項仍算可見內容。setContent 不連網；斷言為幾何語意(框距元素、框距文字)，無標準圖
describe('itemsUnionBox fit 之可見邊界判定: 按鈕與表單控制項', function() {
    this.timeout(120000)

    let browser = null
    let page = null

    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS) //啟動可能遇首次瀏覽器安裝, 不沿用 describe 層之 120 秒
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

    //量框: 回傳 [左, 上, 右, 下]
    let frameOf = async (sel) => {
        let r = await itemsUnionBox(sel, { fit: true, scroll: null }).measure(page)
        return [r.x, r.y, r.x + r.width, r.y + r.height]
    }
    let elOf = (id) => page.evaluate((i) => {
        let r = document.getElementById(i).getBoundingClientRect()
        return [r.left, r.top, r.right, r.bottom]
    }, id)
    let textOf = (id) => page.evaluate((i) => {
        let rg = document.createRange()
        rg.selectNodeContents(document.getElementById(i))
        let r = rg.getBoundingClientRect()
        return [r.left, r.top, r.right, r.bottom]
    }, id)
    let grow = ([l, t, r, b], p) => [l - p, t - p, r + p, b + p]
    let same = (act, exp, msg) => {
        assert.ok(act.every((v, k) => Math.abs(v - exp[k]) < 0.01), `${msg}: 實得 ${JSON.stringify(act)}, 應 ${JSON.stringify(exp)}`)
    }
    //各項獨立擺放(直向間距大於框線所需, 相鄰項目夾制不作用)
    let setItems = (items, css = '') => page.setContent(`<style>body{margin:0;font:16px sans-serif}${css}</style>${items.map((h, k) => `<div style="position:absolute;left:100px;top:${20 + k * 62}px">${h}</div>`).join('')}`)
    //無邊框無底色之共同樣式
    let BARE = 'border:0;background:transparent;font:inherit;margin:0'
    //偽元素呈現之圖示(icon font 之形)
    let ICON = '.ic::before{content:"\\25A0";font-size:20px}'
    //浮層外包 4 層: 其外之元素不在「自元素往上至多 4 層之緊鄰兄弟」之列, 僅能由浮層之命中測試找到
    let wrap = (h) => `<div><div><div><div>${h}</div></div></div></div>`

    it('[BX01] 連結樣式按鈕(無框無底無內距)與同樣式之 span 同框法: 文字墨跡外擴 4(改前按鈕框距字 0)', async function() {
        await setItems([
            `<button id="a" style="${BARE};padding:0;text-decoration:underline">立即重試</button>`,
            `<span id="b" style="${BARE};padding:0;text-decoration:underline">立即重試</span>`,
        ])
        let a = await frameOf('#a')
        let b = await frameOf('#b')
        same(a, grow(await textOf('a'), 4), '按鈕: 文字墨跡 ±4')
        same(b, grow(await textOf('b'), 4), 'span: 文字墨跡 ±4')
        same([a[2] - a[0], a[3] - a[1], 0, 0], [b[2] - b[0], b[3] - b[1], 0, 0], '兩者框寬高相同')
        //有內距之無框按鈕: 透明內距不計(同一般元素)
        await setItems([`<button id="p" style="${BARE};padding:8px 14px">重試</button>`])
        same(await frameOf('#p'), grow(await textOf('p'), 4), '有內距: 仍以文字墨跡 ±4')
    })

    it('[BX02] 有可見邊界之按鈕量元素本身(不變): 邊框、瀏覽器預設樣式、底色異於背後、陰影、背景圖、三邊邊框', async function() {
        await setItems([
            '<button id="c" style="border:1px solid #888;background:#fff;padding:4px 10px;font:inherit">重試</button>',
            '<button id="d">預設樣式</button>',
            `<button id="e" style="${BARE};background:#1565c0;padding:6px 8px">底色</button>`,
            `<button id="f" style="${BARE};box-shadow:0 1px 4px rgba(0,0,0,.4);padding:6px 8px">陰影</button>`,
            `<button id="g" style="${BARE};background-image:linear-gradient(#eee,#ccc);padding:6px 8px">漸層</button>`,
            `<button id="h" style="${BARE};border-top:1px solid #888;border-right:1px solid #888;border-bottom:1px solid #888;padding:6px 8px">三邊</button>`,
        ])
        for (let id of ['c', 'd', 'e', 'f', 'g', 'h']) {
            same(await frameOf(`#${id}`), await elOf(id), `#${id}: 元素本身`)
        }
    })

    it('[BX03] 無可見邊界之按鈕量文字墨跡 ±4: 透明框線(連結樣式常見寫法)、白底於白頁、只有底線', async function() {
        await setItems([
            '<button id="i" style="border:1px solid transparent;background:transparent;font:inherit;padding:6px 8px">透明框線</button>',
            '<button id="j" style="border:0;background:#fff;font:inherit;padding:6px 8px">白底於白頁</button>',
            `<button id="k" style="${BARE};border-bottom:1px solid #888;padding:6px 8px">只有底線</button>`,
        ])
        for (let id of ['i', 'j', 'k']) {
            same(await frameOf(`#${id}`), grow(await textOf(id), 4), `#${id}: 文字墨跡 ±4`)
        }
    })

    it('[BX04] 無框之圖示鈕以圖示之可見範圍框: svg 圖示量圖示本身、偽元素圖示外擴 4; 透明內距不計', async function() {
        await setItems([
            `<button id="s" style="${BARE};padding:12px"><svg id="sv" width="18" height="18"><rect width="18" height="18" fill="#555"/></svg></button>`,
            `<button id="g" style="${BARE};padding:12px"><i id="gi" class="ic" style="display:inline-block;width:20px;height:20px"></i></button>`,
            `<button id="o" class="ic" style="${BARE};padding:12px"></button>`,
        ], ICON)
        same(await frameOf('#s'), await elOf('sv'), 'svg 圖示: 可見內容恰為單一有邊界之子元素, 量圖示本身(同透明 span 包圖示)')
        same(await frameOf('#g'), grow(await elOf('gi'), 4), '子元素偽元素圖示: 其框 ±4')
        same(await frameOf('#o'), grow(await elOf('o'), 4), '按鈕自身偽元素圖示: 元素框 ±4')
    })

    it('[BX05] 輸入欄、下拉、多行欄: 有框(瀏覽器預設)量元素本身; 無框無底者量元素框外擴 4(值與選項文字非 DOM 節點, 下拉箭頭等原生裝飾在元素框內)', async function() {
        await setItems([
            '<input id="t1" value="abc">',
            '<select id="s1"><option>abc</option></select>',
            '<textarea id="a1" rows="1">abc</textarea>',
            `<input id="t2" value="abc" style="${BARE};padding:0">`,
            `<input id="t3" value="abc" style="${BARE};padding:8px 12px">`,
            `<select id="s2" style="${BARE};padding:6px 10px"><option>abc</option></select>`,
            `<textarea id="a2" rows="1" style="${BARE};padding:5px 7px;resize:none">abc</textarea>`,
            '<input id="t4" type="date" style="border:0;background:transparent">',
        ])
        for (let id of ['t1', 's1', 'a1']) {
            same(await frameOf(`#${id}`), await elOf(id), `#${id} 有框: 元素本身`)
        }
        for (let id of ['t2', 't3', 's2', 'a2', 't4']) {
            same(await frameOf(`#${id}`), grow(await elOf(id), 4), `#${id} 無框: 元素框 ±4`)
        }
    })

    it('[BX06] 瀏覽器原生繪製之控制項(勾選框、單選鈕、滑桿、色盤)與 input type=image 量元素本身(樣式上無框無底仍畫出)', async function() {
        let GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='
        await setItems([
            '<input id="cb" type="checkbox" style="border:0;background:transparent">',
            '<input id="rd" type="radio" style="border:0;background:transparent">',
            '<input id="rg" type="range" style="border:0;background:transparent">',
            '<input id="cl" type="color" style="border:0;background:transparent">',
            `<input id="im" type="image" src="${GIF}" style="width:40px;height:20px;border:0">`,
            `<img id="ig" src="${GIF}" style="width:40px;height:20px">`,
            '<canvas id="cv" width="40" height="20"></canvas>',
            '<svg id="sg" width="40" height="20"></svg>',
            '<video id="vd" style="width:40px;height:20px"></video>',
        ])
        for (let id of ['cb', 'rd', 'rg', 'cl', 'im', 'ig', 'cv', 'sg', 'vd']) {
            same(await frameOf(`#${id}`), await elOf(id), `#${id}: 元素本身`)
        }
    })

    it('[BX07] 去除原生外觀之勾選框/單選鈕/滑桿/色盤(appearance:none 無框無底)與檔案欄改依樣式判定: 元素框外擴 4', async function() {
        await setItems([
            '<input id="cb" type="checkbox" style="appearance:none;width:16px;height:16px;margin:0">',
            '<input id="rd" type="radio" style="appearance:none;width:16px;height:16px;margin:0">',
            '<input id="rg" type="range" style="appearance:none;width:80px;height:16px;margin:0;background:transparent">',
            '<input id="cl" type="color" style="appearance:none;width:30px;height:20px;border:0;background:transparent">',
            '<input id="fl" type="file">',
        ])
        for (let id of ['cb', 'rd', 'rg', 'cl', 'fl']) {
            same(await frameOf(`#${id}`), grow(await elOf(id), 4), `#${id}: 元素框 ±4`)
        }
    })

    it('[BX08] 無框之 input 按鈕(button/submit/reset)量內容盒(值即內容, 同樣式之 button 同框法)外擴 4; 有框者量元素本身; 內容盒為空者量元素框', async function() {
        //非對稱之邊框寬與內距: 釘住內容盒四邊各自扣除(左 4+11、上 1+5、右 2+7、下 3+9)
        let PAD = `${BARE};border-style:solid;border-color:transparent;border-width:1px 2px 3px 4px;padding:5px 7px 9px 11px`
        await setItems([
            `<input id="bt" type="button" value="重試" style="${PAD}">`,
            `<input id="sb" type="submit" value="重試" style="${PAD}">`,
            `<input id="rs" type="reset" value="重試" style="${PAD}">`,
            '<input id="df" type="submit" value="重試">',
            `<input id="z1" type="button" value="" style="${BARE};width:0;padding:6px 9px">`,
            `<input id="z2" type="button" value="" style="${BARE};height:0;padding:6px 9px;width:40px">`,
            `<button id="bn" style="${BARE};padding:5px 7px">重試</button>`,
        ])
        for (let id of ['bt', 'sb', 'rs']) {
            let [l, t, r, b] = await elOf(id)
            same(await frameOf(`#${id}`), grow([l + 15, t + 6, r - 9, b - 12], 4), `#${id}: 內容盒 ±4`)
        }
        same(await frameOf('#df'), await elOf('df'), '有框(預設樣式): 元素本身')
        same(await frameOf('#z1'), await elOf('z1'), '內容盒寬 0: 元素框(不外擴)')
        same(await frameOf('#z2'), await elOf('z2'), '內容盒高 0: 元素框(不外擴)')
        //同樣式(內距 0)之 input submit 與 button: 框寬高相同(容差 1px, 兩者行高/基線之差)
        await setItems([
            `<input id="s0" type="submit" value="立即重試" style="${BARE};padding:0">`,
            `<button id="b0" style="${BARE};padding:0">立即重試</button>`,
        ])
        let s0 = await frameOf('#s0')
        let b0 = await frameOf('#b0')
        assert.ok(Math.abs((s0[2] - s0[0]) - (b0[2] - b0[0])) <= 1 && Math.abs((s0[3] - s0[1]) - (b0[3] - b0[1])) <= 1, `input 按鈕與 button 框同大: ${JSON.stringify([s0, b0])}`)
    })

    it('[BX09] 無框控制項仍算容器之可見內容: 標籤與欄位之聯集含欄位框; 只含欄位之透明容器外擴 4(同直接框欄位)', async function() {
        await setItems([
            `<div id="f1" style="display:flex;align-items:center;width:400px"><span id="lb">名稱</span><input id="in" value="abc" style="${BARE};padding:0;width:150px;margin-left:30px"></div>`,
            `<div id="f2" style="width:400px"><input id="only" value="abc" style="${BARE};padding:0;width:150px"></div>`,
        ])
        let lb = await textOf('lb')
        let inp = await elOf('in')
        same(await frameOf('#f1'), [lb[0] - 4, Math.min(lb[1], inp[1]) - 4, inp[2] + 4, Math.max(lb[3], inp[3]) + 4], '標籤與欄位聯集 ±4')
        same(await frameOf('#f2'), grow(await elOf('only'), 4), '只含欄位: 欄位框 ±4')
    })

    it('[BX10] 浮層內撐滿面板寬之無框輸入欄為結構性元素, 不計入內容範圍(框線仍退到文字與鄰項之間隙正中)', async function() {
        await page.setContent(`<style>body{margin:0;font:16px sans-serif}</style>
            <div id="chip" style="position:absolute;left:421px;top:105px;width:40px;height:60px;background:#eee;border:1px solid #bbb;box-sizing:border-box"></div>
            <div id="pop" style="position:fixed;left:200px;top:100px;width:200px;padding:8px;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">
              <input id="q" value="q" style="${BARE};display:block;width:100%;box-sizing:border-box;padding:0"><div id="it" style="width:40px">Item</div></div>`)
        let it = await textOf('it')
        let r = await frameOf('#pop')
        assert.ok(Math.abs(r[2] + 3.5 - (it[2] + 421) / 2) < 0.01, `右: 框線中心在項目文字右緣與晶片左緣之間隙正中(實得 ${r[2] + 3.5}, 應 ${(it[2] + 421) / 2})`)
    })

    it('[BX11] 浮層外緊鄰之無框輸入欄仍算框外內容(框線退到其左緣與浮層文字之間隙正中)', async function() {
        let pop = wrap('<div id="pop" style="position:fixed;left:200px;top:150px;width:120px;padding:7px 3px;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">AND</div>')
        await page.setContent(`<style>body{margin:0;font:14px sans-serif}</style>${pop}
            <input id="nb" value="x" style="${BARE};position:absolute;left:327px;top:150px;width:90px;height:30px;padding:0">`)
        let txt = await textOf('pop')
        let r = await frameOf('#pop')
        assert.ok(Math.abs(r[2] + 3.5 - (txt[2] + 327) / 2) < 0.01, `右: 框線中心在文字右緣與欄位左緣之間隙正中(實得 ${r[2] + 3.5}, 應 ${(txt[2] + 327) / 2})`)
    })

    it('[BX12] 浮層外緊鄰之無框按鈕以其可見內容計: 偽元素圖示鈕以圖示、文字鈕以文字; 按鈕外之偽元素圖示不計(不變)', async function() {
        //浮層右緣 326; 鄰項自 327 起, 其左 6px 內為透明內距、333 起為圖示或文字
        let pop = wrap('<div id="pop" style="position:fixed;left:200px;top:150px;width:120px;padding:7px 3px;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">AND</div>')
        let glyph = '<i id="gi" class="ic" style="position:absolute;left:6px;top:5px;width:10px;height:20px;overflow:hidden"></i>'
        let at = `${BARE};position:absolute;left:327px;top:150px;width:40px;height:30px;padding:0`
        let load = (nb) => page.setContent(`<style>body{margin:0;font:14px sans-serif}${ICON}</style>${pop}${nb}`)
        let rightCenter = async () => (await frameOf('#pop'))[2] + 3.5

        //①按鈕內之圖示字型: 以圖示(按鈕左緣 + 6)計, 非整顆按鈕
        await load(`<button style="${at}">${glyph}</button>`)
        let txt = await textOf('pop')
        let got = await rightCenter()
        assert.ok(Math.abs(got - (txt[2] + 333) / 2) < 0.01, `圖示鈕: 實得 ${got}, 應 ${(txt[2] + 333) / 2}`)
        //②同一圖示不在按鈕內: 浮層外之偽元素圖示本不計(改前亦然), 框照常外擴
        await load(`<div style="position:absolute;left:327px;top:150px;width:40px;height:30px">${glyph}</div>`)
        let pr = await elOf('pop')
        same(await frameOf('#pop'), pr, '按鈕外之偽元素圖示: 不作用')
        //③文字按鈕: 以文字行框計(非整顆按鈕)
        await load(`<button id="tb" style="${at};text-align:left;padding-left:6px">ok</button>`)
        let t = await textOf('tb')
        got = await rightCenter()
        assert.ok(t[0] > 327 + 4 && Math.abs(got - (txt[2] + t[0]) / 2) < 0.6, `文字鈕: 實得 ${got}, 應約 ${(txt[2] + t[0]) / 2}(文字左緣 ${t[0]})`)
    })

    it('[BX13] 相鄰之無框圖示鈕以圖示之可見範圍計, 鈕之透明內距不把框線拉進目標文字', async function() {
        await page.setContent(`<style>body{margin:0;font:16px sans-serif}</style>
            <div style="position:absolute;left:100px;top:100px;display:flex;align-items:center">
              <span id="tg">Target</span><button id="bt" style="${BARE};padding:12px;display:inline-flex"><svg id="ico" width="18" height="18"><rect width="18" height="18" fill="#555"/></svg></button></div>`)
        let tg = await textOf('tg')
        let ico = await elOf('ico')
        let r = await frameOf('#tg')
        assert.ok(Math.abs(r[2] + 3.5 - (tg[2] + ico[0]) / 2) < 0.01, `框線中心在文字右緣與圖示左緣之間隙正中(實得 ${r[2] + 3.5}, 應 ${(tg[2] + ico[0]) / 2})`)
    })

    it('[BX14] 偽元素圖示須有寬有高才算可見內容(1px 即算, 0 不算); 無偽元素內容之空元素不算(不變)', async function() {
        let el = (s, cls = 'ic') => `<i class="${cls}" style="position:absolute;display:block;overflow:hidden;${s}"></i>`
        let load = (kids) => setItems([`<div id="c" style="position:relative;width:300px;height:30px"><span id="tx">ab</span>${kids.join('')}</div>`], ICON)

        //寬 0、高 0 之偽元素圖示, 及有寬高但無偽元素之空元素: 皆不撐大框
        await load([el('left:200px;top:0;width:0;height:20px'), el('left:0;top:50px;width:20px;height:0'), el('left:240px;top:0;width:20px;height:20px', '')])
        same(await frameOf('#c'), grow(await textOf('tx'), 4), '僅文字 ±4')

        //寬 1px、高 1px 者計入
        await load([el('left:200px;top:0;width:1px;height:20px'), el('left:0;top:50px;width:20px;height:1px')])
        let t = await textOf('tx')
        let [cl, ct] = await elOf('c')
        same(await frameOf('#c'), [cl - 4, Math.min(t[1], ct) - 4, cl + 201 + 4, ct + 51 + 4], '文字與兩個 1px 圖示之聯集 ±4')
    })

})
