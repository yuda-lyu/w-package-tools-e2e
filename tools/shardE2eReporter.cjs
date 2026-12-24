//tools/shardE2e.mjs(src/runShardedE2e.mjs)各組 mocha 所用之報告器: 終端輸出同內建 spec, 另把統計寫到環境變數 E2E_SHARD_RESULT 所指之 JSON
//為何不解析 log 文字: 測試自身之輸出可含「3 failing」; 各檔耗時要靠 suite 事件才量得到(spec 輸出不含檔名)
//失敗當下即把案名與錯誤訊息寫入該檔之 failures: 內建 spec 於全部跑完才印出錯誤訊息, 執行中被終止(逾時、訊號、硬殺)時 log 內只有案名
//須為 CJS: mocha 以 require 載入報告器。mocha 取自工作目錄(實例根)之 node_modules, 與執行中之 mocha 同一份
'use strict'
const fs = require('fs')
const path = require('path')
const Mocha = require(require.resolve('mocha', { paths: [process.cwd()] }))

//以 wsemi 之原子寫入取代直接覆寫: 直接覆寫先清空再寫, 恰於其間被終止者連已記下之失敗一併遺失
//  wsemi 之 src 為 ESM, 以 require 載入須 Node 22.12 以上(或 20.19 以上); 不支援者退回直接覆寫
let fsWriteTextAtomic = null
try {
    fsWriteTextAtomic = require('wsemi/src/fsWriteTextAtomic.mjs').default
}
catch (err) {}

const {
    EVENT_SUITE_BEGIN,
    EVENT_SUITE_END,
    EVENT_TEST_PASS,
    EVENT_TEST_FAIL,
    EVENT_TEST_PENDING,
    EVENT_RUN_END,
} = Mocha.Runner.constants


//錯誤訊息之字數上限: 每個事件皆重寫整個結果檔, 訊息內含整份頁面內容者不得使其無限增大
const MESSAGE_MAX = 4000


//取失敗之錯誤訊息; 取不到(讀取拋錯、非字串)為空字串
function messageOf(err) {
    try {
        let s = String((err && err.message) || err || '')
        return s.length > MESSAGE_MAX ? `${s.slice(0, MESSAGE_MAX)}…(以下略)` : s
    }
    catch (e) {
        return ''
    }
}


class ShardE2eReporter extends Mocha.reporters.Spec {

    constructor(runner, options) {
        super(runner, options)
        let fp = process.env.E2E_SHARD_RESULT || ''
        let st = {
            done: false,
            total: runner.total,
            passing: 0,
            failing: 0,
            pending: 0,
            failures: [],
            fileMs: {},
        }
        //寫檔失敗不得影響測試本身; 無此統計時工具判為未跑完
        let write = () => {
            if (!fp) {
                return
            }
            let text = JSON.stringify(st)
            let r = fsWriteTextAtomic ? fsWriteTextAtomic(fp, text) : null
            if (r && !r.error) {
                return
            }
            try {
                fs.writeFileSync(fp, text)
            }
            catch (err) {}
        }
        let starts = new Map()
        runner.on(EVENT_SUITE_BEGIN, (suite) => {
            if (suite.parent && suite.parent.root && suite.file) {
                starts.set(suite, Date.now())
            }
        })
        runner.on(EVENT_SUITE_END, (suite) => {
            if (starts.has(suite)) {
                let k = path.basename(suite.file)
                st.fileMs[k] = (st.fileMs[k] || 0) + (Date.now() - starts.get(suite))
                write()
            }
        })
        runner.on(EVENT_TEST_PASS, () => {
            st.passing++
            write()
        })
        runner.on(EVENT_TEST_PENDING, () => {
            st.pending++
            write()
        })
        runner.on(EVENT_TEST_FAIL, (test, err) => {
            st.failing++
            let file = test.file || (test.parent && test.parent.file) || ''
            st.failures.push({ title: test.fullTitle(), file: file ? path.basename(file) : '', message: messageOf(err) })
            write()
        })
        //測試層以 root after 呼叫 process.exit 時 run end 不會發生: 每個事件皆已寫檔, 工具由 total 判定是否跑完
        runner.once(EVENT_RUN_END, () => {
            st.done = true
            write()
        })
        write()
    }

}


module.exports = ShardE2eReporter
