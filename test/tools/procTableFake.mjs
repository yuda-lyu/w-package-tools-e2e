import { Buffer } from 'buffer'
import execProcessList from 'wsemi/src/execProcessList.mjs'
import { toProcessTable } from '../../src/reapShardProcesses.mjs'


//測試輔助: 行程表查詢(wsemi execProcessList, 同步模式為 opt.useSync: true)之替身輸出與辨識。
//取行程表由 wsemi 執行, 注入之 opt.exec 收到 src 為 'powershell'(win32)或 'ps'(其他平台), 須回 wsemi 所定之輸出格式:
//  Windows: 'WSEMI-PROCLIST-BEGIN api' 起、'WSEMI-PROCLIST-END <筆數>' 止, 其間每列 '<pid> <ppid> <起始FILETIME> <工作集> <CPU> <映像名之UTF-16碼元逗號分隔>'
//  其他:   ps -A -o pid= -o ppid= -o rss= -o time= -o lstart= -o comm= 之輸出(lstart 以 UTC, 只到秒)
//listenerPids 於 Windows 之 'powershell' 亦為同一 src, 故以腳本內容辨識(isTableCall), 不單看 src


let FT_EPOCH = 116444736000000000n
let DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
let MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']


//是否為取行程表之呼叫(prog、args、o 為 opt.exec 收到之三個引數)
export function isTableCall(prog, args, o) {
    if (!o) {
        return false
    }
    if (o.src === 'ps') {
        return true
    }
    if (o.src === 'powershell' && Array.isArray(args)) {
        let i = args.indexOf('-EncodedCommand')
        return i >= 0 && Buffer.from(String(args[i + 1]), 'base64').toString('utf16le').includes('WSEMI-PROCLIST')
    }
    return false
}


//是否為取行程表之 child_process.spawnSync 呼叫(未注入 exec 而暫換 cp.spawnSync 之測試用; 無 src 可看): 其他平台為 env …… ps, Windows 為內含標記之 PowerShell 腳本
export function isTableSpawn(prog, args) {
    if (prog === 'env') {
        return args.includes('ps')
    }
    return /powershell/i.test(prog) && isTableCall(prog, args, { src: 'powershell' })
}


//行程列(元素為{pid,ppid,startMs,image})轉為 wsemi 所定之行程表輸出; image 未給取 'x.exe'
export function procTableStdout(rows, platform = process.platform) {
    if (platform === 'win32') {
        let lines = rows.map((r) => {
            let ft = Number.isFinite(r.startMs) ? (BigInt(r.startMs) * 10000n + FT_EPOCH).toString() : '0'
            let codes = [...(r.image || 'x.exe')].map((c) => c.charCodeAt(0)).join(',')
            return `${r.pid} ${r.ppid} ${ft} 1048576 10000 ${codes}`
        })
        return ['WSEMI-PROCLIST-BEGIN api', ...lines, `WSEMI-PROCLIST-END ${rows.length}`].join('\r\n')
    }
    return rows.map((r) => {
        let d = new Date(r.startMs)
        let p2 = (n) => String(n).padStart(2, '0')
        let lstart = `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())} ${d.getUTCFullYear()}`
        return `${r.pid} ${r.ppid} 1024 00:00:01 ${lstart} ${r.image || 'x.exe'}`
    }).join('\n')
}


//行程表查詢之成功結果(spawnSync 形)
export function procTableOk(rows, platform = process.platform) {
    return { status: 0, stdout: procTableStdout(rows, platform) }
}


//行程表查詢之失敗結果(spawnSync 形; 離開碼非 0)
export function procTableFail() {
    return { status: 1, stdout: '' }
}


//把 opt.exec 回傳之行程表查詢結果(spawnSync 形)解析為本套件之行程表{pid,ppid,startMs,image}; 失敗或查無回傳 null(與 listProcessTable 同判定)
export function parseTableResult(r, platform = process.platform) {
    let rows
    try {
        rows = execProcessList({ exec: () => r, platform, useSync: true })
    }
    catch (err) {
        rows = null //同步模式查詢失敗拋錯(與 listProcessTable 之失敗回 null 同判定)
    }
    return rows === null ? null : toProcessTable(rows)
}
