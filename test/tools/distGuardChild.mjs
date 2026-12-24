import fs from 'fs'
import path from 'path'
import createDistGuard from '../../src/createDistGuard.mjs'
import sleepSync from '../../src/sleepSync.mjs'


//unit-distGuardLock 用: 以獨立行程持有 createDistGuard, 於指定時點停住(同步等候, 事件迴圈停住, 故其鎖之心跳亦停), 待測試放行
//  argv: <projRoot> <訊號資料夾> <mode>
//  mode: 'backup' 停在備份途中(manifest 未寫); 'started' 停在 start 完成且 dist 已被改動之後; 'free' 不停, start 後結束時不還原
//  訊號檔: 到達停點寫 'in'; 測試寫 'go' 放行; 全部完成寫 'done'; 拋錯寫 'err'(內容為訊息). 60 秒未放行即自行結束(防殘留)


let [projRoot, fdSig, mode] = process.argv.slice(2)
let put = (name, s = '') => {
    fs.writeFileSync(path.join(fdSig, `${name}.tmp`), s)
    fs.renameSync(path.join(fdSig, `${name}.tmp`), path.join(fdSig, name))
}
let hold = () => {
    put('in')
    for (let i = 0; !fs.existsSync(path.join(fdSig, 'go')); i++) {
        if (i > 3000) {
            process.exit(9)
        }
        sleepSync(20)
    }
}

try {
    let isHeldOnce = false
    let guard = createDistGuard({
        projRoot,
        log: null,
        onStep: ({ phase }) => {
            if (mode === 'backup' && phase === 'backup' && !isHeldOnce) {
                isHeldOnce = true
                hold()
            }
        },
    })
    guard.start()
    fs.writeFileSync(path.join(projRoot, 'dist', 'built.txt'), 'built')
    if (mode === 'started') {
        hold()
    }
    if (mode !== 'free') {
        guard.restore()
    }
    put('done')
}
catch (err) {
    put('err', String(err && err.message))
}
