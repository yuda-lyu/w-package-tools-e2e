import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import warnDistStale from '../src/warnDistStale.mjs'
import createDistGuard from '../src/createDistGuard.mjs'
import { makeMountLink, removeMountLinks } from './tools/mountLink.mjs'


//使用端之回饋(dist 舊於 src 之告警)、④(dist 暫時覆蓋與原位元組還原); 中介資料落 ./test/_tmp/distTools(gitignore), 測完刪除
let fdTmp = path.resolve('./test/_tmp/distTools')

let write = (fp, s, mtimeSec = null) => {
    fs.mkdirSync(path.dirname(fp), { recursive: true })
    fs.writeFileSync(fp, s)
    if (mtimeSec !== null) {
        fs.utimesSync(fp, mtimeSec, mtimeSec)
    }
}
let sha = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex')

//V19 訊息(固定詞彙, 不回顯路徑): createDistGuard 之路徑守門
let M_DG_DIST_ROOT = 'createDistGuard: invalid opt.distDir: must be a directory that is not a drive root'
let M_DG_DIST_ANCESTOR = 'createDistGuard: invalid opt.distDir: must be a directory that is neither opt.projRoot nor its ancestor'
let M_DG_DIST_INSIDE = 'createDistGuard: invalid opt.distDir: must be a directory inside opt.projRoot'
let M_DG_SNAP_INSIDE = 'createDistGuard: invalid opt.snapDir: must be a directory inside opt.projRoot and not opt.projRoot itself'
let M_DG_SNAP_KIN = 'createDistGuard: invalid opt.snapDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir'
let M_DG_BUILD_KIN = 'createDistGuard: invalid buildDir: must be a directory that is not the same as, nor an ancestor or descendant of, opt.distDir'
let M_DG_BUILD_EXISTS = 'createDistGuard: invalid buildDir: must be an existing directory'

//以相對路徑列出目錄樹之 { 檔: sha256 } 與目錄清單(不跟進連結)
let snap = (dir) => {
    if (!fs.existsSync(dir)) {
        return null
    }
    let files = {}
    let dirs = []
    let walk = (rel) => {
        for (let d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
            let r = rel ? `${rel}/${d.name}` : d.name
            if (d.isDirectory()) {
                dirs.push(r)
                walk(r)
            }
            else {
                files[r] = { sha: sha(path.join(dir, r)), mtimeMs: Math.round(fs.statSync(path.join(dir, r)).mtimeMs) }
            }
        }
    }
    walk('')
    return { files, dirs: dirs.sort() }
}


describe('warnDistStale(使用端之回饋)', function() {

    let proj = null
    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        proj = path.join(fdTmp, 'stale')
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //各檔時間逐筆相異(看值即知哪一檔), 最新者不在第一個檔
    let T = 1800000000

    it('[DS-01] src 之最新檔晚於 dist 之最新檔: stale:true、reason:stale, 告警含兩者之最新檔與時間、且註明不擋測試', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 10)
        write(path.join(proj, 'src', 'sub', 'b.vue'), 'b', T + 30)
        write(path.join(proj, 'dist', 'js', 'app.js'), 'x', T + 20)
        write(path.join(proj, 'dist', 'index.html'), 'y', T + 5)
        let logs = []
        let r = warnDistStale({ projRoot: proj, log: (s) => logs.push(s) })
        assert.strict.equal(r.stale, true)
        assert.strict.equal(r.reason, 'stale')
        assert.strict.deepStrictEqual([r.srcNewest.file, r.distNewest.file], ['src/sub/b.vue', 'dist/js/app.js'])
        assert.strict.equal(logs.length, 1)
        assert.strict.ok(logs[0].startsWith('[dist-stale] dist/ 舊於原始碼'), logs[0])
        for (let s of ['src/sub/b.vue', 'dist/js/app.js', new Date((T + 30) * 1000).toISOString(), new Date((T + 20) * 1000).toISOString(), '本告警不擋測試']) {
            assert.strict.ok(logs[0].includes(s), `告警應含 ${s}: ${logs[0]}`)
        }
    })

    it('[DS-02] dist 之最新檔不早於 src 之最新檔: stale:false、不告警(含時間相等)', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 10)
        write(path.join(proj, 'dist', 'a.js'), 'x', T + 11)
        let logs = []
        assert.strict.deepStrictEqual(warnDistStale({ projRoot: proj, log: (s) => logs.push(s) }).stale, false)
        fs.utimesSync(path.join(proj, 'dist', 'a.js'), T + 10, T + 10)
        assert.strict.deepStrictEqual(warnDistStale({ projRoot: proj, log: (s) => logs.push(s) }).reason, 'ok')
        assert.strict.deepStrictEqual(logs, [])
    })

    it('[DS-03] dist 不存在或為空目錄: stale:true、reason:no-dist 並告警; src 不存在: stale:null、reason:no-src、不告警', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T)
        let logs = []
        let r1 = warnDistStale({ projRoot: proj, log: (s) => logs.push(s) })
        fs.mkdirSync(path.join(proj, 'dist'))
        let r2 = warnDistStale({ projRoot: proj, log: (s) => logs.push(s) })
        assert.strict.deepStrictEqual([r1.stale, r1.reason, r2.stale, r2.reason], [true, 'no-dist', true, 'no-dist'])
        assert.strict.equal(logs.length, 2)
        assert.strict.ok(logs.every((s) => s.startsWith('[dist-stale] dist/ 不存在或無檔案')))
        let logs2 = []
        let r3 = warnDistStale({ projRoot: path.join(fdTmp, 'none'), log: (s) => logs2.push(s) })
        assert.strict.deepStrictEqual([r3.stale, r3.reason, logs2], [null, 'no-src', []])
    })

    it('[DS-04] 多個 srcDirs 取最新者(不存在者略過); ignore 命中之檔不計; distDir 可指定', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 1)
        write(path.join(proj, 'public', 'index.html'), 'p', T + 9)
        write(path.join(proj, 'src', 'assets', 'big.png'), 'g', T + 50)
        write(path.join(proj, 'build', 'x.js'), 'x', T + 5)
        let logs = []
        let r = warnDistStale({ projRoot: proj, srcDirs: ['src', 'public', 'nope'], distDir: 'build', ignore: [/^src\/assets\//], log: (s) => logs.push(s) })
        assert.strict.deepStrictEqual([r.stale, r.srcNewest.file, r.distNewest.file], [true, 'public/index.html', 'build/x.js'])
        let r2 = warnDistStale({ projRoot: proj, srcDirs: 'src', distDir: 'build', log: null })
        assert.strict.deepStrictEqual([r2.stale, r2.srcNewest.file], [true, 'src/assets/big.png'])
    })

    it('[DS-05] 不跟進目錄連結(連結目標內之較新檔不計)', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 1)
        write(path.join(proj, 'dist', 'a.js'), 'x', T + 5)
        write(path.join(fdTmp, 'elsewhere', 'new.mjs'), 'n', T + 99)
        fs.symlinkSync(path.join(fdTmp, 'elsewhere'), path.join(proj, 'src', 'lnk'), 'junction')
        try {
            let r = warnDistStale({ projRoot: proj, log: null })
            assert.strict.deepStrictEqual([r.stale, r.srcNewest.file], [false, 'src/a.mjs'])
        }
        finally {
            fs.rmdirSync(path.join(proj, 'src', 'lnk'))
        }
        assert.strict.ok(fs.existsSync(path.join(fdTmp, 'elsewhere', 'new.mjs')), '連結目標完好')
    })

    it('[DS-07] ignore 帶 g、y 旗標之 RegExp 亦逐檔一致, 且不改動傳入之物件(含 lastIndex); 其他旗標照用', function() {
        write(path.join(proj, 'src', 'a.png'), 'a', T + 50)
        write(path.join(proj, 'src', 'b.png'), 'b', T + 60)
        write(path.join(proj, 'src', 'c.mjs'), 'c', T + 1)
        write(path.join(proj, 'dist', 'x.js'), 'x', T + 5)
        for (let flags of ['', 'g', 'y', 'gy']) {
            for (let lastIndex of [0, 3]) {
                let re = new RegExp('\\.png$', flags)
                re.lastIndex = lastIndex
                let r = warnDistStale({ projRoot: proj, ignore: [re], log: null })
                assert.strict.deepStrictEqual([r.stale, r.srcNewest.file], [false, 'src/c.mjs'], `flags=${flags}, lastIndex=${lastIndex}`)
                assert.strict.deepStrictEqual([re.lastIndex, re.flags], [lastIndex, flags], '傳入之物件不變')
            }
        }
        assert.strict.equal(warnDistStale({ projRoot: proj, ignore: [Object.freeze(/\.PNG$/gi)], log: null }).srcNewest.file, 'src/c.mjs', 'i 旗標照用; 凍結之物件亦可')
        assert.strict.equal(warnDistStale({ projRoot: proj, ignore: [/\.PNG$/g], log: null }).srcNewest.file, 'src/b.png')
    })

    it('[DS-08] 執行時改寫於 dist 之檔(index.html)較 src 新: 未列入 ignore 者不告警, 列入者照常告警; 只重寫 index.html 之建置, 預設仍計入該檔而不誤報', function() {
        write(path.join(proj, 'dist', 'app.js'), 'a', T)
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 10)
        write(path.join(proj, 'dist', 'index.html'), 'h', T + 20)
        let logs = []
        let log = (s) => logs.push(s)
        assert.strict.deepStrictEqual([warnDistStale({ projRoot: proj, log }).reason, logs.length], ['ok', 0])
        let r = warnDistStale({ projRoot: proj, ignore: [/^dist\/index\.html$/], log })
        assert.strict.deepStrictEqual([r.stale, r.reason, r.srcNewest.file, r.distNewest.file, logs.length], [true, 'stale', 'src/a.mjs', 'dist/app.js', 1])
    })

    it('[DS-06] opt 之非預期輸入視為未給、改用預設(K3, 不拋錯); 讀取失敗不拋錯(reason:error 並告警)', function() {
        write(path.join(proj, 'src', 'a.mjs'), 'a', T + 9)
        write(path.join(proj, 'src', 'b.png'), 'b', T + 1)
        write(path.join(proj, 'dist', 'a.js'), 'x', T + 5)
        //srcDirs 空陣列 → ['src']; distDir 數字 → 'dist'; ignore 含非 RegExp → [](不忽略); log 非函數 → console.warn
        let warns = []
        let orig = console.warn
        console.warn = (s) => warns.push(String(s))
        let r0
        try {
            r0 = warnDistStale({ projRoot: proj, srcDirs: [], distDir: 1, ignore: ['x'], log: 'x' })
        }
        finally {
            console.warn = orig
        }
        assert.strict.deepStrictEqual([r0.stale, r0.reason, r0.srcNewest.file, r0.distNewest.file], [true, 'stale', 'src/a.mjs', 'dist/a.js'])
        assert.strict.ok(warns.length === 1 && warns[0].startsWith('[dist-stale]'), warns.join('|'))
        //projRoot 空字串 → process.cwd()(本套件根: 有 src、無 dist)
        let r1 = warnDistStale({ projRoot: '', log: null })
        assert.strict.deepStrictEqual([r1.reason, r1.srcNewest && r1.srcNewest.file.startsWith('src/')], ['no-dist', true])
        fs.utimesSync(path.join(proj, 'src', 'a.mjs'), T, T)
        fs.utimesSync(path.join(proj, 'src', 'b.png'), T, T)
        fs.utimesSync(path.join(proj, 'dist', 'a.js'), T, T)
        let logs = []
        //讀取途中失敗(替身: 列舉 src 時拋錯)
        let readdirSync = fs.readdirSync
        let r
        fs.readdirSync = () => {
            throw new Error('boom')
        }
        try {
            r = warnDistStale({ projRoot: proj, log: (s) => logs.push(s) })
        }
        finally {
            fs.readdirSync = readdirSync
        }
        assert.strict.deepStrictEqual([r.stale, r.reason], [null, 'error'])
        assert.strict.ok(logs.length === 1 && logs[0].includes('無法比對 dist/ 與原始碼之修改時間: boom(') && logs[0].includes('boom'), logs.join('|')) //訊息含目錄名(dist/)與原因(getErrorMessage)
        //仿冒之 RegExp(原型為 RegExp.prototype 而非正規式, 讀 source 即拋錯)亦不使本函數拋錯
        let fake = Object.create(RegExp.prototype)
        Object.defineProperty(fake, 'source', {
            get: () => {
                throw new Error('x')
            },
        })
        let r2 = warnDistStale({ projRoot: proj, ignore: [fake], log: null })
        assert.strict.deepStrictEqual([r2.stale, r2.reason], [null, 'error'])
    })

})


describe('createDistGuard(使用端之回饋)', function() {

    let proj = null
    let fdDist = null
    let fdSnap = null
    let T = 1800000000
    //原 dist: 逐檔內容與時間相異; 含巢狀目錄與空目錄
    let mkOrig = () => {
        write(path.join(fdDist, 'index.tmp'), 'idx-0', T + 1)
        write(path.join(fdDist, 'js', 'app.1111.js'), 'app-1', T + 2)
        write(path.join(fdDist, 'js', 'chunk.2222.js'), 'chunk-2', T + 3)
        write(path.join(fdDist, 'css', 'app.3333.css'), 'css-3', T + 4)
        fs.mkdirSync(path.join(fdDist, 'empty'), { recursive: true })
    }
    //模擬建置: 刪一檔、改一檔、多一檔與一目錄
    let mutate = () => {
        fs.rmSync(path.join(fdDist, 'js', 'chunk.2222.js'))
        write(path.join(fdDist, 'index.tmp'), 'idx-NEW')
        write(path.join(fdDist, 'js', 'app.9999.js'), 'app-9')
        write(path.join(fdDist, 'newdir', 'x.txt'), 'x')
    }
    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        proj = path.join(fdTmp, 'guard')
        fdDist = path.join(proj, 'dist')
        fdSnap = path.join(proj, 'test', '_tmp', 'dist-guard')
        fs.mkdirSync(proj, { recursive: true })
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('[DG-01] start → 建置改動(刪、改、增檔與目錄) → restore: 位元組、修改時間、檔案與目錄清單皆回到原狀, 備份刪除', function() {
        mkOrig()
        let before = snap(fdDist)
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.strict.deepStrictEqual(g.start(), { staleRestored: false, existed: true, nFiles: 4 })
        mutate()
        let st = g.status()
        assert.strict.deepStrictEqual([st.backedUp, st.same, st.extra, st.missing, st.changed, st.extraDirs], [true, false, ['js/app.9999.js', 'newdir/x.txt'], ['js/chunk.2222.js'], ['index.tmp'], ['newdir']])
        assert.strict.deepStrictEqual(g.restore(), { restored: true, nFiles: 4 })
        assert.strict.deepStrictEqual(snap(fdDist), before)
        assert.strict.equal(fs.existsSync(fdSnap), false, '還原回驗通過後刪除備份')
        assert.strict.deepStrictEqual(g.restore(), { restored: false, nFiles: 0 }, '無備份時不動作')
    })

    it('[DG-02] 崩潰自癒: 建置後未 restore(被強制結束) → 下次 start 先還原再重新備份, 最終 dist 回到第一次備份時之位元組', function() {
        mkOrig()
        let before = snap(fdDist)
        createDistGuard({ projRoot: proj, log: null }).start()
        mutate()
        //(行程被結束: 不呼叫 restore)
        let logs = []
        let g2 = createDistGuard({ projRoot: proj, log: (s) => logs.push(s) })
        assert.strict.deepStrictEqual(g2.start(), { staleRestored: true, existed: true, nFiles: 4 })
        assert.strict.deepStrictEqual(snap(fdDist), before, '自癒後 dist 已回原狀')
        assert.strict.ok(logs.some((s) => s.startsWith('[dist-guard] 前次未還原')), logs.join('|'))
        mutate()
        g2.restore()
        assert.strict.deepStrictEqual(snap(fdDist), before)
    })

    it('[DG-03] 崩潰於備份途中(manifest 未寫): dist 未被動; 下次 start 丟棄不完整備份重做, 之後之還原完整', function() {
        mkOrig()
        let before = snap(fdDist)
        let n = 0
        let g = createDistGuard({
            projRoot: proj,
            log: null,
            onStep: ({ phase }) => {
                if (phase === 'backup' && ++n === 2) {
                    throw new Error('模擬被結束')
                }
            },
        })
        assert.throws(() => g.start(), /模擬被結束/)
        assert.strict.equal(fs.existsSync(path.join(fdSnap, 'manifest.json')), false, '備份途中不得已有 manifest')
        assert.strict.deepStrictEqual(snap(fdDist), before)
        let g2 = createDistGuard({ projRoot: proj, log: null })
        assert.strict.deepStrictEqual(g2.start(), { staleRestored: false, existed: true, nFiles: 4 })
        mutate()
        g2.restore()
        assert.strict.deepStrictEqual(snap(fdDist), before)
    })

    it('[DG-04] 崩潰於還原途中(dist 已清空、只寫回部分): 備份與 manifest 保留, 下次 start 自癒為原狀', function() {
        mkOrig()
        let before = snap(fdDist)
        let n = 0
        let g = createDistGuard({
            projRoot: proj,
            log: null,
            onStep: ({ phase }) => {
                if (phase === 'restore' && ++n === 2) {
                    throw new Error('模擬被結束')
                }
            },
        })
        g.start()
        mutate()
        assert.throws(() => g.restore(), /模擬被結束/)
        assert.strict.ok(fs.existsSync(path.join(fdSnap, 'manifest.json')), '還原未完成時保留 manifest')
        assert.strict.notDeepStrictEqual(snap(fdDist), before, '前提: 中途結束時 dist 為不完整狀態')
        let g2 = createDistGuard({ projRoot: proj, log: null })
        assert.strict.equal(g2.start().staleRestored, true)
        assert.strict.deepStrictEqual(snap(fdDist), before)
        g2.restore()
        assert.strict.deepStrictEqual(snap(fdDist), before)
    })

    it('[DG-05] useBuild: replace 使 dist 與建置目錄完全相同、overlay 只覆蓋同名檔; 兩者皆可原位元組還原; 未 start 即拋錯', function() {
        mkOrig()
        let before = snap(fdDist)
        let fdBuild = path.join(proj, 'tmp', 'build')
        write(path.join(fdBuild, 'index.html'), 'new-index')
        write(path.join(fdBuild, 'js', 'app.1111.js'), 'app-NEW')
        write(path.join(fdBuild, 'js', 'app.7777.js'), 'app-7')
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.throws(() => g.useBuild(fdBuild), /useBuild 前須先 start/)
        g.start()
        assert.strict.deepStrictEqual(g.useBuild(fdBuild), { nFiles: 3 })
        assert.strict.deepStrictEqual(Object.keys(snap(fdDist).files).sort(), ['index.html', 'js/app.1111.js', 'js/app.7777.js'])
        assert.strict.equal(fs.readFileSync(path.join(fdDist, 'js', 'app.1111.js'), 'utf8'), 'app-NEW')
        g.restore()
        assert.strict.deepStrictEqual(snap(fdDist), before)
        g.start()
        g.useBuild(fdBuild, { mode: 'overlay' })
        let s = snap(fdDist)
        assert.strict.deepStrictEqual(Object.keys(s.files).sort(), ['css/app.3333.css', 'index.html', 'index.tmp', 'js/app.1111.js', 'js/app.7777.js', 'js/chunk.2222.js'])
        assert.strict.equal(fs.readFileSync(path.join(fdDist, 'js', 'app.1111.js'), 'utf8'), 'app-NEW')
        g.restore()
        assert.strict.deepStrictEqual(snap(fdDist), before)
        assert.throws(() => createDistGuard({ projRoot: proj, log: null }).useBuild(fdBuild, { mode: 'merge' }), { message: 'createDistGuard: invalid opt.mode: must be one of replace, overlay' })
    })

    it('[DG-06] 備份時 dist 不存在: 建置產生之 dist 於還原時移除; status 列出多餘', function() {
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.strict.deepStrictEqual(g.start(), { staleRestored: false, existed: false, nFiles: 0 })
        write(path.join(fdDist, 'js', 'a.js'), 'a')
        let st = g.status()
        assert.strict.deepStrictEqual([st.same, st.extra, st.extraDirs], [false, ['js/a.js'], ['.', 'js']])
        g.restore()
        assert.strict.equal(fs.existsSync(fdDist), false)
    })

    it('[DG-07] dist 內有目錄連結: start 拋錯且未建立備份、連結與其目標皆未被動; 建置後才出現之連結: restore 拋錯不刪、備份保留', function() {
        mkOrig()
        let fdTarget = path.join(fdTmp, 'linkTarget')
        write(path.join(fdTarget, 'keep.txt'), 'keep')
        let lnk = path.join(fdDist, 'lnk')
        fs.symlinkSync(fdTarget, lnk, 'junction')
        try {
            let g = createDistGuard({ projRoot: proj, log: null })
            assert.throws(() => g.start(), /為目錄連結或符號連結/)
            assert.strict.equal(fs.existsSync(path.join(fdSnap, 'manifest.json')), false)
        }
        finally {
            fs.rmdirSync(lnk)
        }
        let g = createDistGuard({ projRoot: proj, log: null })
        g.start()
        fs.symlinkSync(fdTarget, lnk, 'junction')
        try {
            assert.throws(() => g.restore(), /為目錄連結或符號連結/)
            assert.strict.ok(fs.existsSync(path.join(fdSnap, 'manifest.json')), '備份保留')
            assert.strict.ok(fs.existsSync(path.join(fdDist, 'js', 'app.1111.js')), 'dist 未被刪')
        }
        finally {
            fs.rmdirSync(lnk)
        }
        assert.strict.equal(fs.readFileSync(path.join(fdTarget, 'keep.txt'), 'utf8'), 'keep', '連結目標完好')
        g.restore()
    })

    it('[DG-08] 還原後回驗: 備份檔被竄改時拋錯且保留備份(不宣告成功)', function() {
        mkOrig()
        let g = createDistGuard({ projRoot: proj, log: null })
        g.start()
        mutate()
        fs.writeFileSync(path.join(fdSnap, 'files', 'css', 'app.3333.css'), 'tampered')
        assert.throws(() => g.restore(), /還原後與備份不符\(多 0、缺 0、內容不同 1/)
        assert.strict.ok(fs.existsSync(path.join(fdSnap, 'manifest.json')), '回驗不符時保留備份')
    })

    it('[DG-09] 路徑守門: distDir 為磁碟根、projRoot 或其祖先, snapDir 與 distDir 相同或互為祖孫, 空字串, 皆於建立時拋錯(未動任何檔)', function() {
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: path.parse(proj).root }), { message: M_DG_DIST_ROOT })
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: '.' }), { message: M_DG_DIST_ANCESTOR })
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: '..' }), { message: M_DG_DIST_ANCESTOR })
        assert.throws(() => createDistGuard({ projRoot: proj, snapDir: 'dist' }), { message: M_DG_SNAP_KIN })
        assert.throws(() => createDistGuard({ projRoot: proj, snapDir: 'dist/bak' }), { message: M_DG_SNAP_KIN })
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: 'tmp/x/dist', snapDir: 'tmp' }), { message: M_DG_SNAP_KIN })
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: '' }), { message: 'createDistGuard: invalid opt.distDir: must be a non-empty string' })
        //兩者皆為遞迴刪除之對象: 須在 projRoot 之內且不得為 projRoot
        assert.throws(() => createDistGuard({ projRoot: proj, distDir: '../other' }), { message: M_DG_DIST_INSIDE })
        assert.throws(() => createDistGuard({ projRoot: proj, snapDir: '../bak' }), { message: M_DG_SNAP_INSIDE })
        assert.throws(() => createDistGuard({ projRoot: proj, snapDir: '.' }), { message: M_DG_SNAP_INSIDE })
        assert.strict.deepStrictEqual(fs.readdirSync(proj), [])
    })

    it('[DG-10] snapDir 誤指到既有目錄(內有非本工具之檔): start 拋錯且不刪該目錄、不動 dist', function() {
        mkOrig()
        let before = snap(fdDist)
        write(path.join(proj, 'src', 'main.mjs'), 'keep-src')
        let g = createDistGuard({ projRoot: proj, snapDir: 'src', log: null })
        assert.throws(() => g.start(), /snapDir 內有非本工具所建之項目\(main\.mjs\), 不刪除/)
        assert.strict.equal(fs.readFileSync(path.join(proj, 'src', 'main.mjs'), 'utf8'), 'keep-src')
        assert.strict.deepStrictEqual(snap(fdDist), before)
    })

    it('[DG-11] 持有者行程仍存活: 他行程之 start 拋錯、不自癒不動 dist; 持有者結束後 start 照常自癒', async function() {
        mkOrig()
        let before = snap(fdDist)
        createDistGuard({ projRoot: proj, log: null }).start()
        mutate()
        let mid = snap(fdDist)
        //以一個存活之子行程代表「持有者」: 把 manifest 之 pid 改為其 PID
        let { spawn } = await import('child_process')
        let child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
        try {
            await new Promise((resolve) => child.once('spawn', resolve))
            let fpM = path.join(fdSnap, 'manifest.json')
            let m = JSON.parse(fs.readFileSync(fpM, 'utf8'))
            assert.strict.equal(m.pid, process.pid, 'manifest 記錄持有者 PID')
            //manifest 各檔之 sha256 欄為 SHA-256(64 位十六進位; wsemi 之預設為 sha512 之 128 位)且等於備份檔內容之雜湊
            assert.strict.ok(m.files.length === 4 && m.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256) && f.sha256 === sha(path.join(fdSnap, 'files', f.rel))), JSON.stringify(m.files))
            fs.writeFileSync(fpM, JSON.stringify({ ...m, pid: child.pid }))
            let logs = []
            let g = createDistGuard({ projRoot: proj, log: (s) => logs.push(s) })
            assert.throws(() => g.start(), new RegExp(`備份由仍在執行之行程 ${child.pid} 持有`))
            assert.strict.deepStrictEqual(snap(fdDist), mid, '持有者存活時不動 dist')
            //start 被拒後, cleanup 內照常呼叫之 restore 與 useBuild 皆不動持有者之 dist 與備份
            let snapBefore = snap(fdSnap)
            fs.mkdirSync(path.join(proj, 'build'), { recursive: true })
            assert.strict.deepStrictEqual(g.restore(), { restored: false, nFiles: 0 })
            assert.strict.ok(logs.length === 1 && logs[0].startsWith('[dist-guard] start() 因他行程持有備份而被拒, 不還原'), logs.join('|'))
            assert.throws(() => g.useBuild('build'), /useBuild 前須先 start/)
            assert.strict.deepStrictEqual([snap(fdDist), snap(fdSnap)], [mid, snapBefore])
        }
        finally {
            child.kill()
            await new Promise((resolve) => child.once('exit', resolve))
        }
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.strict.equal(g.start().staleRestored, true)
        assert.strict.deepStrictEqual(snap(fdDist), before)
        g.restore()
    })

    it('[DG-11b] start 被拒後: 另建物件直接呼叫 restore 為明示之人工還原(PID 重用時用), 照常還原; 其後原物件之 start、restore 恢復作用', function() {
        mkOrig()
        let before = snap(fdDist)
        createDistGuard({ projRoot: proj, log: null }).start()
        mutate()
        //以父行程之 PID 代表仍存活之他行程
        let fpM = path.join(fdSnap, 'manifest.json')
        let m = JSON.parse(fs.readFileSync(fpM, 'utf8'))
        fs.writeFileSync(fpM, JSON.stringify({ ...m, pid: process.ppid }))
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.throws(() => g.start(), /持有/)
        assert.strict.deepStrictEqual(createDistGuard({ projRoot: proj, log: null }).restore(), { restored: true, nFiles: 4 })
        assert.strict.deepStrictEqual(snap(fdDist), before)
        assert.strict.deepStrictEqual(g.start(), { staleRestored: false, existed: true, nFiles: 4 })
        mutate()
        assert.strict.deepStrictEqual(g.restore(), { restored: true, nFiles: 4 })
        assert.strict.deepStrictEqual(snap(fdDist), before)
    })

    it('[DG-12] manifest 損毀: start／restore／status 皆拋錯(含 manifest 字樣), 不當成無備份、不動 dist 與備份', function() {
        mkOrig()
        let g = createDistGuard({ projRoot: proj, log: null })
        g.start()
        mutate()
        let mid = snap(fdDist)
        fs.writeFileSync(path.join(fdSnap, 'manifest.json'), '{bad json')
        //訊息含 manifest 之路徑與原因(getErrorMessage(fsReadJson 之 error)), 並提示備份保留
        let msg = `createDistGuard: manifest 無法讀取或解析(${path.resolve(fdSnap, 'manifest.json')}): invalid json: must be a valid JSON text; 備份保留, 請人工確認 dist 後處置`
        for (let fn of [() => createDistGuard({ projRoot: proj, log: null }).start(), () => g.restore(), () => g.status()]) {
            assert.throws(fn, { message: msg })
        }
        assert.strict.deepStrictEqual(snap(fdDist), mid)
        assert.strict.ok(fs.existsSync(path.join(fdSnap, 'files', 'index.tmp')), '備份保留')
    })

    it('[DG-13] 備份時 dist 不存在而建置後被結束: 下次 start 自癒(移除建置產生之 dist)', function() {
        createDistGuard({ projRoot: proj, log: null }).start()
        write(path.join(fdDist, 'js', 'a.js'), 'a')
        let g = createDistGuard({ projRoot: proj, log: null })
        assert.strict.deepStrictEqual(g.start(), { staleRestored: true, existed: false, nFiles: 0 })
        assert.strict.equal(fs.existsSync(fdDist), false)
        g.restore()
    })

})


//R-DG-3 之路徑內判定(使用端之回饋; sgud/rule/rulebook_ready.md): 以路徑分段判定, 名稱以 '..' 起首之子項(..foo、...)在內;
//每列 [輸入, 預期], 預期為 'ok'(useBuild 為 'ok:<檔數>')或固定訊息全文
describe('createDistGuard 之路徑內判定(使用端之回饋)', function() {

    let E_ANC = M_DG_DIST_ANCESTOR
    let E_DIN = M_DG_DIST_INSIDE
    let E_SIN = M_DG_SNAP_INSIDE
    let E_NEST = M_DG_SNAP_KIN
    let E_BNEST = M_DG_BUILD_KIN
    let isWin = process.platform === 'win32'

    let base = path.join(fdTmp, 'pi', 'base')
    let proj = path.join(base, 'proj')

    let tryNew = (opt) => {
        try {
            createDistGuard({ projRoot: proj, log: null, ...opt })
            return 'ok'
        }
        catch (err) {
            return err.message
        }
    }
    //rows: [[opt, 預期], ...]; 一次比對整張表, 失敗時列出哪幾列不符
    let check = (rows) => assert.strict.deepStrictEqual(rows.map(([o]) => [o, tryNew(o)]), rows)

    beforeEach(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })
    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    it('[DG-14] distDir: projRoot 本身與其祖先拒收、之外拒收、之內(含 ..foo、...、..a/b、a/..b)接受; 建立時不動任何檔', function() {
        check([
            [{ distDir: '.' }, E_ANC],
            [{ distDir: proj }, E_ANC],
            [{ distDir: 'dist/..' }, E_ANC],
            [{ distDir: '..' }, E_ANC],
            [{ distDir: 'x/../..' }, E_ANC],
            [{ distDir: base }, E_ANC],
            [{ distDir: '../x' }, E_DIN],
            [{ distDir: '../..x' }, E_DIN],
            [{ distDir: path.join(base, 'other') }, E_DIN],
            [{ distDir: `${proj}2` }, E_DIN],
            [{ distDir: 'dist' }, 'ok'],
            [{ distDir: 'sub/dist' }, 'ok'],
            [{ distDir: path.join(proj, 'dist') }, 'ok'],
            [{ distDir: '..dist' }, 'ok'],
            [{ distDir: '...' }, 'ok'],
            [{ distDir: '..a/b' }, 'ok'],
            [{ distDir: 'a/..b' }, 'ok'],
            //祖先之下一層名稱以 '..' 起首: 仍是祖先(訊息為「祖先」而非「須在之內」)
            [{ projRoot: path.join(base, '..up', 'proj'), distDir: base }, E_ANC],
            [{ projRoot: path.join(base, '..proj'), distDir: base }, E_ANC],
            [{ projRoot: path.join(base, '..proj'), distDir: 'dist' }, 'ok'],
        ])
        assert.strict.equal(fs.existsSync(fdTmp), false, '建立時不動任何檔')
    })

    it('[DG-15] snapDir: projRoot 本身與其外拒收、之內(含 ..bak、...、..a/g)接受', function() {
        check([
            [{ snapDir: '.' }, E_SIN],
            [{ snapDir: proj }, E_SIN],
            [{ snapDir: '..' }, E_SIN],
            [{ snapDir: base }, E_SIN],
            [{ snapDir: '../bak' }, E_SIN],
            [{ snapDir: '../..bak' }, E_SIN],
            [{ snapDir: path.join(base, 'bak') }, E_SIN],
            [{ snapDir: `${proj}2` }, E_SIN],
            [{ snapDir: 'bak' }, 'ok'],
            [{ snapDir: 'test/_tmp/g' }, 'ok'],
            [{ snapDir: path.join(proj, 'bak') }, 'ok'],
            [{ snapDir: '..bak' }, 'ok'],
            [{ snapDir: '...' }, 'ok'],
            [{ snapDir: '..a/g' }, 'ok'],
            [{ snapDir: '..dist' }, 'ok'],
            [{ projRoot: path.join(base, '..up', 'proj'), snapDir: base }, E_SIN],
            [{ projRoot: path.join(base, '..proj'), snapDir: base }, E_SIN],
        ])
    })

    it('[DG-16] snapDir 與 distDir 相同或互為祖孫即拒收(含中間名稱以 .. 起首者); 同層之相似名稱接受', function() {
        check([
            [{ distDir: 'dist', snapDir: 'dist' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist/bak' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist/..bak' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist/..bak/x' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist/...' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist/a/..b' }, E_NEST],
            [{ distDir: 'bak/dist', snapDir: 'bak' }, E_NEST],
            [{ distDir: 'bak/..d', snapDir: 'bak' }, E_NEST],
            [{ distDir: 'bak/..d/e', snapDir: 'bak' }, E_NEST],
            [{ distDir: '..d', snapDir: '..d/s' }, E_NEST],
            [{ distDir: '..d', snapDir: '..d' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'dist2' }, 'ok'],
            [{ distDir: 'dist', snapDir: '..dist' }, 'ok'],
            [{ distDir: 'dist', snapDir: 'dist/../bak2' }, 'ok'],
            [{ distDir: '..d', snapDir: '..d2' }, 'ok'],
        ])
    })

    it('[DG-17] Windows: 大小寫不分(祖先、之內、巢狀)、另一磁碟與 UNC 在外', function() {
        if (!isWin) {
            this.skip()
        }
        let up = (s) => s.toUpperCase()
        check([
            [{ distDir: up(proj) }, E_ANC],
            [{ distDir: up(base) }, E_ANC],
            [{ distDir: path.join(up(proj), 'dist') }, 'ok'],
            [{ distDir: path.join(up(proj), '..Dist') }, 'ok'],
            [{ projRoot: up(proj), distDir: path.join(proj.toLowerCase(), 'dist') }, 'ok'],
            [{ snapDir: up(proj) }, E_SIN],
            [{ snapDir: up(base) }, E_SIN],
            [{ distDir: 'DIST', snapDir: 'dist/x' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'DIST' }, E_NEST],
            [{ distDir: 'dist', snapDir: 'DIST/..bak' }, E_NEST],
            [{ distDir: 'Bak/..D', snapDir: 'bak' }, E_NEST],
            [{ distDir: 'Z:\\dist' }, E_DIN],
            [{ distDir: 'Z:\\..dist' }, E_DIN],
            [{ distDir: '\\\\server\\share\\dist' }, E_DIN],
            [{ snapDir: 'Z:\\bak' }, E_SIN],
            [{ snapDir: '\\\\server\\share\\bak' }, E_SIN],
        ])
    })

    it('[DG-18] 含 NUL 之路徑(任何檔案操作皆不可用): 建立時即拒收, 不動任何檔', function() {
        let nul = '\u0000'
        check([
            [{ distDir: `di${nul}st` }, E_DIN],
            [{ snapDir: `ba${nul}k` }, E_SIN],
            [{ projRoot: `${proj}${nul}x` }, E_DIN],
        ])
        assert.strict.equal(fs.existsSync(fdTmp), false)
    })

    //useBuild: buildDir 與 distDir 之巢狀判定; 拒收者 dist 與建置目錄皆不得被動(舊判定放行 dist/..build 時會刪掉建置目錄)
    let mkBuildFx = () => {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        write(path.join(proj, 'dist', 'index.html'), 'orig-index')
        write(path.join(proj, 'dist', 'js', 'a.js'), 'orig-a')
        write(path.join(proj, 'dist', 'sub', 's.txt'), 'in-dist-sub')
        write(path.join(proj, 'dist', '..build', 'b.txt'), 'in-dist-dotdot')
        write(path.join(proj, 'dist2', 'd2.txt'), 'sibling-prefix')
        write(path.join(proj, '..build', 'c.txt'), 'sibling-dotdot')
        write(path.join(proj, 'b3', 'f.txt'), 'normalized')
        write(path.join(base, 'bsib', 'e.txt'), 'outside-proj')
    }
    let tryBuild = (buildDir, distDir = 'dist', pre = () => {}) => {
        mkBuildFx()
        pre()
        let g = createDistGuard({ projRoot: proj, distDir, log: null })
        g.start()
        let fdD = path.resolve(proj, distDir)
        let before = snap(fdD)
        let r = ''
        try {
            r = `ok:${g.useBuild(buildDir).nFiles}`
        }
        catch (err) {
            r = err.message
        }
        if (!r.startsWith('ok:')) {
            assert.strict.deepStrictEqual(snap(fdD), before, `拒收後 dist 不得被動: ${buildDir}`)
            assert.strict.ok(fs.existsSync(path.resolve(proj, buildDir)), `拒收後建置目錄不得被刪: ${buildDir}`)
        }
        try {
            g.restore()
        }
        catch (err) {}
        return r
    }

    it('[DG-19] useBuild: buildDir 為 dist 本身、祖先或其內(含 dist/..build)拒收且皆不被動; 同層、他處與正規化後在外者接受', function() {
        let rows = [
            ['dist', E_BNEST],
            ['.', E_BNEST],
            ['..', E_BNEST],
            [proj, E_BNEST],
            ['dist/sub', E_BNEST],
            ['dist/..build', E_BNEST],
            ['dist2', 'ok:1'],
            ['..build', 'ok:1'],
            ['../bsib', 'ok:1'],
            [path.join(base, 'bsib'), 'ok:1'],
            ['dist/../b3', 'ok:1'],
        ]
        assert.strict.deepStrictEqual(rows.map(([b]) => [b, tryBuild(b)]), rows)
    })

    it('[DG-20] useBuild: distDir 位於 buildDir 內(含中間名稱以 .. 起首)拒收且皆不被動', function() {
        let pre = () => {
            write(path.join(proj, 'bb', '..d', 'x.txt'), 'dist-in-build')
            write(path.join(proj, 'bb', 'y.txt'), 'build-file')
        }
        let pre2 = () => {
            write(path.join(proj, '..d', 'o.txt'), 'dist-dotdot')
            write(path.join(proj, '..d', '..e', 'p.txt'), 'build-in-dist')
        }
        assert.strict.deepStrictEqual([tryBuild('bb', 'bb/..d', pre), tryBuild('..d/..e', '..d', pre2), tryBuild('..d', '..d', pre2)], [E_BNEST, E_BNEST, E_BNEST])
    })

    it('[DG-21] useBuild(Windows): 大小寫不分之巢狀拒收; 另一根(\\\\?\\ 前置)之他處目錄接受', function() {
        if (!isWin) {
            this.skip()
        }
        let rows = [
            ['DIST', E_BNEST],
            ['Dist/..BUILD', E_BNEST],
            [proj.toUpperCase(), E_BNEST],
            [`\\\\?\\${path.join(base, 'bsib')}`, 'ok:1'],
        ]
        assert.strict.deepStrictEqual(rows.map(([b]) => [b, tryBuild(b)]), rows)
    })

})


//R-DG-3 之連結守門(sgud/rule/rulebook_ready.md): distDir、snapDir、buildDir 本身為掛載點型目錄連結(lstat 回報為資料夾)者, 與一般 junction 同樣拒絕, 指向處不被動
describe('createDistGuard 之掛載點型目錄連結', function() {

    this.timeout(30000)

    let base = path.join(fdTmp, 'mnt')
    let proj = path.join(base, 'proj')
    let fdDist = path.join(proj, 'dist')
    let ext = path.join(base, 'ext')
    let clear = () => {
        removeMountLinks()
        for (let p of [fdDist, path.join(proj, 'snap'), path.join(proj, 'bld')]) {
            if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) {
                fs.rmdirSync(p)
            }
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
    }
    let msg = (fn) => {
        try {
            fn()
            return 'ok'
        }
        catch (err) {
            return err.message.replace(/\(.*$/s, '')
        }
    }
    beforeEach(function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        clear()
        write(path.join(proj, 'tmp', 'build', 'index.html'), 'build')
        fs.mkdirSync(ext, { recursive: true })
    })
    after(clear)

    it('[DG-22] dist 本身: start 拒絕且未備份; start 後 dist 被換成連結者 restore 拒絕、備份保留; 兩種連結同訊息, 指向處不變', function() {
        write(path.join(ext, 'keep.txt'), 'keep-ext')
        let before = snap(ext)
        let fpM = path.join(proj, 'test', '_tmp', 'dist-guard', 'manifest.json')
        let E = 'createDistGuard: dist 不是目錄, 不處理'
        for (let kind of ['junction', 'mount']) {
            let mk = () => (kind === 'mount' ? makeMountLink(ext, fdDist) : fs.symlinkSync(ext, fdDist, 'junction'))
            mk()
            let g = createDistGuard({ projRoot: proj, log: null })
            assert.strict.deepStrictEqual([kind, msg(() => g.start()), fs.existsSync(fpM)], [kind, E, false])
            fs.rmdirSync(fdDist)
            write(path.join(fdDist, 'a.js'), 'orig')
            g.start()
            fs.rmSync(fdDist, { recursive: true, force: true })
            mk()
            assert.strict.deepStrictEqual([kind, msg(() => g.restore()), fs.existsSync(fpM)], [kind, E, true])
            fs.rmdirSync(fdDist)
            assert.strict.deepStrictEqual([kind, msg(() => g.restore()), fs.readFileSync(path.join(fdDist, 'a.js'), 'utf8')], [kind, 'ok', 'orig'])
            fs.rmSync(fdDist, { recursive: true, force: true })
        }
        assert.strict.deepStrictEqual(snap(ext), before)
    })

    it('[DG-23] snapDir 與 buildDir 本身: start 拒絕該 snapDir、useBuild 拒絕該 buildDir(dist 不被動); 兩種連結同訊息, 指向處不變', function() {
        let extBuild = path.join(base, 'extBuild')
        write(path.join(extBuild, 'foreign.js'), 'foreign')
        for (let kind of ['junction', 'mount']) {
            let mk = (target, link) => (kind === 'mount' ? makeMountLink(target, link) : fs.symlinkSync(target, link, 'junction'))
            write(path.join(fdDist, 'a.js'), 'orig')
            let snapDir = path.join(proj, 'snap')
            mk(ext, snapDir)
            let m1 = msg(() => createDistGuard({ projRoot: proj, snapDir, log: null }).start())
            let linkKept = fs.readdirSync(proj, { withFileTypes: true }).some((d) => d.name === 'snap' && d.isSymbolicLink())
            assert.strict.deepStrictEqual([kind, m1, linkKept, fs.readdirSync(ext)], [kind, 'createDistGuard: snapDir 不是目錄, 不處理', true, []])
            fs.rmdirSync(snapDir)
            let bld = path.join(proj, 'bld')
            mk(extBuild, bld)
            let g = createDistGuard({ projRoot: proj, log: null })
            g.start()
            assert.strict.deepStrictEqual([kind, msg(() => g.useBuild(bld)), fs.readdirSync(fdDist)], [kind, M_DG_BUILD_EXISTS, ['a.js']])
            g.restore()
            fs.rmdirSync(bld)
        }
        assert.strict.deepStrictEqual(Object.keys(snap(extBuild).files), ['foreign.js'])
    })

    it('[DG-24] dist 內之掛載點型連結: start 照舊拒絕, 未建立備份, 指向處不變', function() {
        write(path.join(ext, 'keep.txt'), 'keep-ext')
        write(path.join(fdDist, 'a.js'), 'orig')
        makeMountLink(ext, path.join(fdDist, 'mnt'))
        assert.throws(() => createDistGuard({ projRoot: proj, log: null }).start(), /dist 內之 mnt 為目錄連結或符號連結/)
        assert.strict.equal(fs.existsSync(path.join(proj, 'test', '_tmp', 'dist-guard', 'manifest.json')), false)
        assert.strict.equal(fs.readFileSync(path.join(ext, 'keep.txt'), 'utf8'), 'keep-ext')
    })

})
