import assert from 'assert'
import { PNG } from 'pngjs'
import launchBrowser, { LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import chromiumLaunchArgs from '../src/chromiumLaunchArgs.mjs'
import captureStable from '../src/captureStable.mjs'


//WebGL 頁(three.js 等)於無頭 Chromium 之啟動(README〈WebGL 頁之啟動旗標〉; 排程第 385 項之本套件部分; 帳本 sgud/rule/rulebook_launch.md R-LB-9)
//  本檔核對 README 之三項主張, 皆經 launchBrowser 啟動受管 headless shell(無頭; 不啟動安裝版或有頭瀏覽器; 頁面為 setContent, 不連網):
//  ①旗標組(八項, 含 --disable-gpu)下 WebGL、WebGL2 照常可用, 走軟體(SwiftShader), 不必另加旗標;
//  ②WebGL 畫布之截圖(captureStable)取得之像素正確(預設 preserveDrawingBuffer:false 亦然, 截圖走合成器、不靠 readPixels);
//  ③同一場景連拍與跨瀏覽器啟動之截圖逐位元相同(可作標準圖); README 建議之後備旗標(--use-angle=swiftshader 等)加入後截圖與預設逐位元相同(不改變既有標準圖)
//  前提: 執行機器之預設啟動可得軟體 WebGL; 於無此能力之環境本檔轉紅(不 skip: 缺能力即靜默略過會使 README 之結論無人核對), 紅燈即表示 README §2.15 之結論在該環境不成立, 改依其後備旗標處理


let fast = { maxRetries: 2, intervalMs: 50, initialWaitMs: 0 }
//三角形(紅)置於 64×64 畫布, 畫布置於 (20,20); 預設 antialias:true、preserveDrawingBuffer:false(同 three.js 之預設)
let SCENE = `<!doctype html><body style="margin:0;background:#fff"><canvas id="c" width="64" height="64" style="position:absolute;left:20px;top:20px"></canvas>
<script>
let gl = document.getElementById('c').getContext('webgl')
let vs = gl.createShader(gl.VERTEX_SHADER)
gl.shaderSource(vs, 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }')
gl.compileShader(vs)
let fs = gl.createShader(gl.FRAGMENT_SHADER)
gl.shaderSource(fs, 'precision mediump float; void main(){ gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }')
gl.compileShader(fs)
let prog = gl.createProgram()
gl.attachShader(prog, vs)
gl.attachShader(prog, fs)
gl.linkProgram(prog)
gl.useProgram(prog)
let buf = gl.createBuffer()
gl.bindBuffer(gl.ARRAY_BUFFER, buf)
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
let loc = gl.getAttribLocation(prog, 'p')
gl.enableVertexAttribArray(loc)
gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
gl.clearColor(0, 0, 1, 1)
gl.clear(gl.COLOR_BUFFER_BIT)
gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3) //左下三角: 紅; 其餘為藍底
//繪製後於同一段腳本內 readPixels(GL 座標原點在左下): 左下角附近(10,10)為紅、右上角附近(54,54)為藍
let o1 = new Uint8Array(4)
let o2 = new Uint8Array(4)
gl.readPixels(10, 10, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, o1)
gl.readPixels(54, 54, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, o2)
window.__rp = { ll: Array.from(o1), ur: Array.from(o2) }
</script></body>`
let px = (png, x, y) => {
    let i = (y * png.width + x) * 4
    return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]]
}


describe('e2e-webglLaunch: WebGL 頁於無頭 Chromium', function() {
    this.timeout(120000)

    //首次啟動可能需安裝受管瀏覽器(上限 INSTALL_BUDGET_MS): 於 before 以建議時限先啟動一次, 其後各案命中已安裝者(各案之 describe 層時限不含安裝)
    before(async function() {
        this.timeout(LAUNCH_HOOK_TIMEOUT_MS)
        let b = await launchBrowser()
        await b.close()
    })

    let browsers = []
    let open = async(opt) => {
        let b = await launchBrowser(opt)
        browsers.push(b)
        let page = await b.newPage({ viewport: { width: 200, height: 160 } })
        return { b, page }
    }
    afterEach(async function() {
        for (let b of browsers.splice(0)) {
            await b.close().catch(() => {})
        }
    })

    let probe = () => {
        let gl = document.createElement('canvas').getContext('webgl')
        let ext = gl ? gl.getExtension('WEBGL_debug_renderer_info') : null
        return { webgl: !!gl, webgl2: !!document.createElement('canvas').getContext('webgl2'), renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : '') }
    }

    it('[WG01] 預設旗標組(八項, 含 --disable-gpu)下 WebGL 與 WebGL2 皆可建立 context, 走軟體(SwiftShader), 不必另加旗標', async function() {
        assert.ok(chromiumLaunchArgs.includes('--disable-gpu'), '前提: 旗標組含 --disable-gpu(README 之說明據此)')
        assert.strictEqual(chromiumLaunchArgs.length, 8, 'README §2.15 稱旗標組八項; 增刪旗標時須同步更新 README 與帳本 R-LB-9')
        let { page } = await open()
        let r = await page.evaluate(probe)
        assert.strictEqual(r.webgl, true, JSON.stringify(r))
        assert.strictEqual(r.webgl2, true, JSON.stringify(r))
        assert.match(r.renderer, /SwiftShader/i, `README 稱走 SwiftShader 軟體渲染: ${r.renderer}`)
    })

    it('[WG02] WebGL 畫布之截圖(captureStable)像素正確: 左下三角為紅、右上為藍底(preserveDrawingBuffer 預設 false 亦然), 畫布外為白', async function() {
        let { page } = await open()
        await page.setContent(SCENE)
        let png = PNG.sync.read(await captureStable(page, fast))
        //畫布 (20,20)～(83,83); 三角形 (-1,-1),(1,-1),(-1,1): 左下半為紅, 右上半為藍
        assert.deepStrictEqual(px(png, 30, 72), [255, 0, 0, 255], '左下(紅)')
        assert.deepStrictEqual(px(png, 72, 30), [0, 0, 255, 255], '右上(藍)')
        assert.deepStrictEqual(px(png, 5, 5), [255, 255, 255, 255], '畫布外(白)')
        //README 之 readPixels 主張: 繪製後同一段腳本內讀取, 像素正確(其後之任務讀取於 preserveDrawingBuffer:false 時為空白, 同 §2.7 L9, 不在主張內)
        assert.deepStrictEqual(await page.evaluate(() => window.__rp), { ll: [255, 0, 0, 255], ur: [0, 0, 255, 255] }, 'readPixels(同一段腳本內)')
    })

    it('[WG03] 同一場景之截圖可作標準圖: 同一瀏覽器連拍、兩次獨立啟動各拍之 PNG 皆逐位元相同', async function() {
        let shots = []
        for (let i = 0; i < 2; i++) {
            let { b, page } = await open()
            await page.setContent(SCENE)
            shots.push(await captureStable(page, fast))
            shots.push(await captureStable(page, fast))
            await b.close()
        }
        assert.ok(shots[0].equals(shots[1]), '同一瀏覽器連拍')
        assert.ok(shots[0].equals(shots[2]), '第二次啟動之第 1 張')
        assert.ok(shots[0].equals(shots[3]), '第二次啟動之第 2 張')
    })

    it('[WG04] README 建議之後備旗標(--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist)經 opt.args 加入: 仍走 SwiftShader, 截圖與預設旗標逐位元相同(不改變既有標準圖)', async function() {
        let a = await open()
        await a.page.setContent(SCENE)
        let base = await captureStable(a.page, fast)
        let b = await open({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
        let r = await b.page.evaluate(probe)
        assert.strictEqual(r.webgl, true, JSON.stringify(r))
        assert.match(r.renderer, /SwiftShader/i, r.renderer)
        await b.page.setContent(SCENE)
        assert.ok((await captureStable(b.page, fast)).equals(base), '後備旗標不改變截圖')
    })

})
