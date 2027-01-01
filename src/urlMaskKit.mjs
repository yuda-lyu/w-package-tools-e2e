import maskDiagHttpUrl from 'wsemi/src/maskDiagHttpUrl.mjs'
import maskDiagText from 'wsemi/src/maskDiagText.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'


//交給使用端之網址與訊息之遮蔽(內部, 清單產生、清單檢核、本地副本與截圖前樣式表未就緒之訊息共用): 網址只留來源與路徑, 訊息另遮該網址之查詢值與密碼(只有帳號者為其帳號)
//  樣式與秘密清單一律取自 wsemi, 本檔只決定怎麼組合


//含查詢、片段或帳密段者才需刪減; 路徑含 @ 者(如 /npm/pkg@1.0.0/x.js)一併進入而結果不變
let RE_EXTRA = /[?#@]/

//文字內之網址(至空白、引號或角括號為止)
let RE_URL_IN_TEXT = /(?:https?|wss?):\/\/[^\s"'<>]+/gi

let RE_WS = /^ws(?=s?:)/i


/**
 * 網址只留來源與路徑(查詢、片段與帳密段一律移除)；ws、wss 比照 http、https；沒有查詢、片段與帳密段者只經 maskDiagText，
 * 有而無法解析者回 '(invalid-url)'，其他協定者只回協定名稱(同 wsemi maskDiagHttpUrl)
 *
 * @param {String} url 輸入網址字串
 * @returns {String} 回傳可交給使用端之網址字串
 */
export function maskUrl(url) {
    let u = String(url)
    if (!RE_EXTRA.test(u)) {
        return maskDiagText(u)
    }
    if (RE_WS.test(u)) {
        return maskDiagHttpUrl(u.replace(RE_WS, 'http'), { keepPath: true }).replace(/^http/, 'ws')
    }
    return maskDiagHttpUrl(u, { keepPath: true })
}


//secretsOf, 網址之秘密清單: 全部查詢值與密碼(含各編碼變體), 不含主機、路徑與單獨之帳號; 只有帳號而沒有密碼者, 帳號即憑證(如權杖), 另列
let secretsOf = (url) => {
    let values = []
    try {
        let x = new URL(url)
        if (x.username !== '' && x.password === '') {
            values.push(x.username) //編碼形; 解碼形由 getDiagSecrets 衍生
        }
    }
    catch (err) {} //無法解析者由 getDiagSecrets 自行處置
    return getDiagSecrets({ urls: [url], values }, { queryValues: 'all', keepHttpHost: true }).reject
}


/**
 * 與某網址有關之訊息(多為底層函數所拋)：其內之網址只留來源與路徑，單獨出現之該網址之查詢值與密碼(只有帳號者為其帳號)遮蔽；主機與路徑仍可辨認
 *
 * @param {String} text 輸入訊息字串
 * @param {String} [url=''] 輸入該訊息所關之網址字串，不知何者時不給，此時只處置文字內之網址與憑證樣式，預設''
 * @returns {String} 回傳可交給使用端之訊息字串
 */
export function maskUrlText(text, url = '') {
    let t = String(text).replace(RE_URL_IN_TEXT, (u) => (RE_EXTRA.test(u) ? maskUrl(u) : u))
    return maskDiagText(t, url === '' ? [] : secretsOf(String(url)))
}
