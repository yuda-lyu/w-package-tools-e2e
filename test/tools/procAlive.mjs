import { spawnSync } from 'child_process'
import pidExists from '../../src/pidExists.mjs'
import { listProcessTable } from '../../src/reapShardProcesses.mjs'
import { isTableCall, parseTableResult } from './procTableFake.mjs'


//測試輔助: 「紀錄之行程是否仍在」一律以 PID 與起始時間判定, 不只看 PID 是否存在——行程結束後其 PID 可能被他行程取得(Windows 會回收 PID),
//只看 PID 會把已結束者誤判為仍在。at 為寫紀錄之當下(Date.now()), 當時該 PID 由所記之行程持有: 表內同 PID 而起始不晚於 at 者即是它,
//起始晚於 at 者是其結束後取得同一 PID 之他行程


export function isSameProcess(table, pid, at) {
    if (!Number.isInteger(pid) || !Number.isFinite(at)) {
        throw new Error('isSameProcess: 紀錄須含 pid 與寫紀錄之時間 at')
    }
    return table.some((p) => p.pid === pid && p.startMs <= at)
}


//紀錄之行程是否已確認不在: PID 不存在, 或行程表中同 PID 者起始晚於 at。PID 存在而查不到行程表時回 false(無從確認即不視為已結束)
export function isGone(pid, at, ctx = {}) {
    if (!pidExists(pid)) {
        return true
    }
    let table = listProcessTable(ctx)
    return table !== null && !isSameProcess(table, pid, at)
}


let runDef = (prog, args, o) => spawnSync(prog, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: o.timeout, maxBuffer: o.maxBuffer, windowsHide: true })


//runShardedE2e 之 opt.exec 替身, 使孤兒「未曾被取樣」: 夾具之 mocha 仍在期間行程表一律回失敗(取樣與鎖檔都記不到), mocha 結束後給真實表;
//其餘指令(查埠、下殺)走真實。mocha 開跑後第一次取樣有時趕得上服務, 不注入則結果不定。
//records 為取夾具紀錄之函數(第一筆含 mochaPid 與 at); opt.run 供測試注入執行函數
export function execNoSample(records, opt = {}) {
    let run = opt.run || runDef
    return (prog, args, o) => {
        if (!isTableCall(prog, args, o)) {
            return run(prog, args, o)
        }
        let rec = records()[0]
        if (!rec) {
            return { status: 1, stdout: '' }
        }
        if (!pidExists(rec.mochaPid)) {
            return run(prog, args, o)
        }
        //PID 存在: 以本次取得之行程表判是否仍為該 mocha; 仍在或查不到表即回失敗
        let r = run(prog, args, o)
        let table = r && !r.error && r.status === 0 ? parseTableResult(r) : null
        return table !== null && !isSameProcess(table, rec.mochaPid, rec.at) ? r : { status: 1, stdout: '' }
    }
}
