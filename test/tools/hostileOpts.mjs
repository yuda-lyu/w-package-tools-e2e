//敵意 opt 之共用產生器(unit-optReaderHostile*.test.mjs 共用; 輔助工具, 不帶 .test.)
//  hostileOpts(key, val, extra): 各種「非一般物件」或「讀取即拋錯」之 opt, 每個皆於 key 帶 val(自有屬性或繼承鍵), 使「誤讀了該 opt」可被觀察到
//    extra 為同載體上之其他鍵(如替身函數), 以便證明「被拒時替身未被呼叫」
//  observe(fn): 呼叫 fn(可同步可非同步), 回傳 { ok:true, r } 或 { ok:false, msg }

class ProbeInstance {
    constructor(props) {
        Object.assign(this, props)
    }
}

//回傳 [[名稱, opt]...]; 名稱供斷言訊息. 'null' 為未給之等價形(一般鍵取預設), 嚴格鍵之測試自行略過
function hostileOpts(key, val, extra = {}) {
    let props = { ...extra, [key]: val }
    let revoked = Proxy.revocable({ ...props }, {})
    revoked.revoke()
    let thrower = { ...extra }
    Object.defineProperty(thrower, key, {
        enumerable: true,
        get() {
            throw new Error('boom: accessor must not escape')
        },
    })
    let named = []
    named.push(['null', null])
    named.push(['array', Object.assign([], props)])
    //函數之 name、length 為唯讀(Object.assign 會拋錯), 以 defineProperty 帶入(extra 可能含 name 鍵)
    let fn = () => {}
    for (let [k, v] of Object.entries(props)) {
        Object.defineProperty(fn, k, { value: v, enumerable: true, writable: true, configurable: true })
    }
    named.push(['function', fn])
    named.push(['string', 'abc'])
    named.push(['class instance', new ProbeInstance(props)])
    named.push(['Map', Object.assign(new Map(), props)])
    named.push(['revoked Proxy', revoked.proxy])
    named.push(['inherited key', Object.create(props)])
    named.push(['throwing accessor', thrower])
    return named
}

//呼叫 fn(可同步可非同步), 回傳 { ok:true, r } 或 { ok:false, msg }; msg 為拋錯訊息(非 Error 者為其字串)
async function observe(fn) {
    try {
        let r = await fn()
        return { ok: true, r }
    }
    catch (err) {
        return { ok: false, msg: String(err && err.message !== undefined ? err.message : err) }
    }
}


export { hostileOpts, observe }
