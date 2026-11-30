import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { spawnSync } from 'child_process'


//測試輔助: 掛載點型目錄連結(junction 指向磁碟區 GUID 路徑 \\?\Volume{...}\...), 不需系統管理員; 僅 Windows。
//此類連結 lstat 回報為資料夾而非連結, 只有目錄列舉之 Dirent 判為連結。建立後驗此前提(不成立即失敗, 否則案例沒有鑑別力)。
//所建之連結逐一登記, removeMountLinks() 以 rmdirSync 只拆連結本身(不依賴被測函數清理)。
let made = []


function volumeGuidPath(dir) {
    let abs = path.resolve(dir)
    let { root } = path.parse(abs)
    let r = spawnSync('mountvol', [root, '/L'], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
    let vol = String(r.stdout || '').trim()
    assert.strict.ok(vol.startsWith(String.raw`\\?\Volume{`), `取不到磁碟區 GUID 路徑(mountvol 離開碼 ${r.status})`)
    return vol + abs.slice(root.length)
}


export function makeMountLink(target, link) {
    fs.symlinkSync(volumeGuidPath(target), link, 'junction')
    made.push(link)
    let st = fs.lstatSync(link)
    let ent = fs.readdirSync(path.dirname(link), { withFileTypes: true }).find((d) => d.name === path.basename(link))
    assert.strict.deepStrictEqual([st.isSymbolicLink(), st.isDirectory(), ent.isSymbolicLink()], [false, true, true], '前提: lstat 回報為資料夾而 Dirent 判為連結')
    return link
}


//只拆仍為連結者: 已拆除、或被被測物換成實體資料夾者略過(由案例之夾具清除處理)
export function removeMountLinks() {
    for (let link of made.splice(0)) {
        let up = path.dirname(link)
        let ent = fs.existsSync(up) ? fs.readdirSync(up, { withFileTypes: true }).find((d) => d.name === path.basename(link)) : null
        if (ent && ent.isSymbolicLink()) {
            fs.rmdirSync(link)
        }
    }
}


//以替身之 readdirSync 把指定路徑之目錄項標成連結(lstat 仍回報為資料夾或檔案), 供無法建立掛載點型連結之平台驗判定;
//drop: 這些路徑自其上層之列舉中移除(模擬以 8.3 短名等列舉不到該名稱), deny: 列舉這些目錄時拋 EPERM
export function withFakeDirent({ links = [], drop = [], deny = [] }, fn) {
    let orig = fs.readdirSync
    let same = (list, p) => list.some((v) => path.resolve(v) === path.resolve(p))
    fs.readdirSync = function(p, o) {
        if (o && o.withFileTypes) {
            if (same(deny, p)) {
                throw Object.assign(new Error('EPERM: fake'), { code: 'EPERM' })
            }
            return orig.call(fs, p, o)
                .filter((d) => !same(drop, path.join(String(p), d.name)))
                .map((d) => (same(links, path.join(String(p), d.name)) ? { name: d.name, isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false } : d))
        }
        return orig.call(fs, p, o)
    }
    try {
        return fn()
    }
    finally {
        fs.readdirSync = orig
    }
}
