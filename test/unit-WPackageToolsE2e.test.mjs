import fs from 'fs'
import assert from 'assert'
import { fileURLToPath } from 'url'
import wpte from '../src/WPackageToolsE2e.mjs'
import chromiumLaunchArgs from '../src/chromiumLaunchArgs.mjs'
import launchBrowser, { INSTALL_BUDGET_MS, LAUNCH_HOOK_TIMEOUT_MS } from '../src/launchBrowser.mjs'
import captureStable from '../src/captureStable.mjs'
import captureStableWithBox from '../src/captureStableWithBox.mjs'
import itemsUnionBox from '../src/itemsUnionBox.mjs'
import inkRect, { INK_PAD } from '../src/inkRect.mjs'
import waitAlertGone from '../src/waitAlertGone.mjs'
import withAlertHeld from '../src/withAlertHeld.mjs'
import canvasInkRects from '../src/canvasInkRects.mjs'
import composeBox, { BOX_PAD, BOX_STROKE } from '../src/composeBox.mjs'
import stepShots from '../src/stepShots.mjs'
import maskRegions from '../src/maskRegions.mjs'
import overlayRegions from '../src/overlayRegions.mjs'
import overlayImageAt from '../src/overlayImageAt.mjs'
import cropRegion from '../src/cropRegion.mjs'
import pixelmatchOpt from '../src/pixelmatchOpt.mjs'
import assertBaselineMatch from '../src/assertBaselineMatch.mjs'
import typeIntoInput from '../src/typeIntoInput.mjs'
import typeIntoNthInput from '../src/typeIntoNthInput.mjs'
import waitUntilExist from '../src/waitUntilExist.mjs'
import pollUntil from '../src/pollUntil.mjs'
import waitStyleSheets from '../src/waitStyleSheets.mjs'
import waitScrollIdle from '../src/waitScrollIdle.mjs'
import collectDomText from '../src/collectDomText.mjs'
import pageHasText from '../src/pageHasText.mjs'
import assertTextSpec from '../src/assertTextSpec.mjs'
import waitColResizeOverlay from '../src/waitColResizeOverlay.mjs'
import waitDrawerReady from '../src/waitDrawerReady.mjs'
import probeStuckTooltip from '../src/probeStuckTooltip.mjs'
import resetAgGridScroll from '../src/resetAgGridScroll.mjs'
import rowBoxSel from '../src/rowBoxSel.mjs'
import gridContentBox from '../src/gridContentBox.mjs'
import waitGridIdle from '../src/waitGridIdle.mjs'
import getE2eMode from '../src/getE2eMode.mjs'
import createBaselineGate from '../src/createBaselineGate.mjs'
import findOrphanBaselines from '../src/findOrphanBaselines.mjs'
import runBaselineCase from '../src/runBaselineCase.mjs'
import normalizeShots from '../src/normalizeShots.mjs'
import openCasePage from '../src/openCasePage.mjs'
import createKnownDefect from '../src/createKnownDefect.mjs'
import createBaselineCollector from '../src/createBaselineCollector.mjs'
import writeBaselineIfChanged from '../src/writeBaselineIfChanged.mjs'
import createServiceManager from '../src/createServiceManager.mjs'
import resolveE2ePort from '../src/resolveE2ePort.mjs'
import reserveE2ePorts, { assertE2eBasePort } from '../src/reserveE2ePorts.mjs'
import checkPortFree from '../src/checkPortFree.mjs'
import reapShardProcesses from '../src/reapShardProcesses.mjs'
import registerCleanupHooks from '../src/registerCleanupHooks.mjs'
import probeHttp from '../src/probeHttp.mjs'
import createTempSettings from '../src/createTempSettings.mjs'
import warnDistStale from '../src/warnDistStale.mjs'
import createDistGuard from '../src/createDistGuard.mjs'
import runIsolatedE2e from '../src/runIsolatedE2e.mjs'
import runShardedE2e from '../src/runShardedE2e.mjs'
import planE2eShards from '../src/planE2eShards.mjs'
import listDirLinks from '../src/listDirLinks.mjs'
import removeE2eInstance from '../src/removeE2eInstance.mjs'
import killOwnTree from '../src/killOwnTree.mjs'
import isChildAlive from '../src/isChildAlive.mjs'
import waitChildExit from '../src/waitChildExit.mjs'
import pidExists from '../src/pidExists.mjs'
import sleepSync from '../src/sleepSync.mjs'
import killPortListeners from '../src/killPortListeners.mjs'
import listenerPids from '../src/listenerPids.mjs'
import createCdnLocal, { CDN_BUDGET_MS, CDN_FILE_TOTAL_MS, CDN_LOCK_STALE_MS, CDN_WAIT_MS, CDN_HOOK_TIMEOUT_MS } from '../src/createCdnLocal.mjs'
import genCdnManifest, { diffCdnManifest } from '../src/genCdnManifest.mjs'
import loadCdnManifest from '../src/loadCdnManifest.mjs'
import createDirLock from '../src/createDirLock.mjs'
import snapshotBaselines from '../src/snapshotBaselines.mjs'
import diffBaselineSnapshots from '../src/diffBaselineSnapshots.mjs'
import compareImageDirs from '../src/compareImageDirs.mjs'
import reviewPendingShots from '../src/reviewPendingShots.mjs'
import acceptPendingShots from '../src/acceptPendingShots.mjs'


//共用入口之單元測試: 鍵名與順序、型別、即各模組之匯出、src 內其他模組皆已登錄、可經入口呼叫


//src 目錄(模組自身位置, 全域 §11.1 場景 B)
let fdSrc = fileURLToPath(new URL('../src/', import.meta.url))


describe('WPackageToolsE2e', function() {

    it('對外提供全部模組與框幾何常數(依截圖與影像、產製與比對管線、生命週期與行程、驗證工具排列)', function() {
        let r = Object.keys(wpte)
        let rr = [
            'chromiumLaunchArgs',
            'launchBrowser',
            'INSTALL_BUDGET_MS',
            'LAUNCH_HOOK_TIMEOUT_MS',
            'captureStable',
            'captureStableWithBox',
            'itemsUnionBox',
            'inkRect',
            'INK_PAD',
            'waitAlertGone',
            'withAlertHeld',
            'canvasInkRects',
            'composeBox',
            'BOX_PAD',
            'BOX_STROKE',
            'stepShots',
            'maskRegions',
            'overlayRegions',
            'overlayImageAt',
            'cropRegion',
            'pixelmatchOpt',
            'assertBaselineMatch',
            'typeIntoInput',
            'typeIntoNthInput',
            'waitUntilExist',
            'pollUntil',
            'waitStyleSheets',
            'waitScrollIdle',
            'collectDomText',
            'pageHasText',
            'assertTextSpec',
            'waitColResizeOverlay',
            'waitDrawerReady',
            'probeStuckTooltip',
            'resetAgGridScroll',
            'rowBoxSel',
            'gridContentBox',
            'waitGridIdle',
            'getE2eMode',
            'createBaselineGate',
            'findOrphanBaselines',
            'runBaselineCase',
            'normalizeShots',
            'openCasePage',
            'createKnownDefect',
            'createBaselineCollector',
            'writeBaselineIfChanged',
            'createServiceManager',
            'resolveE2ePort',
            'reserveE2ePorts',
            'assertE2eBasePort',
            'checkPortFree',
            'reapShardProcesses',
            'registerCleanupHooks',
            'probeHttp',
            'createTempSettings',
            'warnDistStale',
            'createDistGuard',
            'runIsolatedE2e',
            'runShardedE2e',
            'planE2eShards',
            'listDirLinks',
            'removeE2eInstance',
            'killOwnTree',
            'isChildAlive',
            'waitChildExit',
            'pidExists',
            'sleepSync',
            'killPortListeners',
            'listenerPids',
            'createCdnLocal',
            'CDN_BUDGET_MS',
            'CDN_FILE_TOTAL_MS',
            'CDN_LOCK_STALE_MS',
            'CDN_WAIT_MS',
            'CDN_HOOK_TIMEOUT_MS',
            'genCdnManifest',
            'diffCdnManifest',
            'loadCdnManifest',
            'createDirLock',
            'snapshotBaselines',
            'diffBaselineSnapshots',
            'compareImageDirs',
            'reviewPendingShots',
            'acceptPendingShots',
        ]
        assert.strict.deepEqual(r, rr)
    })

    //套件內部共用模組(不屬公開介面, 不登錄於入口; rectKit 收斂三份 isRect/toRect 與矩形之裁切, lockFileKit 為鎖檔之核對與釋放, waitInPage 為頁面內等待之逾時處置, releaseHandle 為 ElementHandle 之釋放, compareTolKit 為比對容差之讀取, pathAtCall 為相對路徑於呼叫當時之定案, urlMaskKit 為交給使用端之網址之遮蔽), 新增者須明列於此
    let internalMods = ['rectKit', 'lockFileKit', 'waitInPage', 'releaseHandle', 'compareTolKit', 'pathAtCall', 'urlMaskKit']

    it('src 內其他模組皆已匯入(新增模組未登錄於入口即失敗; 內部共用模組須明列於 internalMods)', function() {
        let r = fs.readdirSync(fdSrc)
            .filter((f) => f.endsWith('.mjs') && f !== 'WPackageToolsE2e.mjs')
            .map((f) => f.replace(/\.mjs$/, ''))
            .filter((k) => !internalMods.includes(k))
            .filter((k) => !(k in wpte))
        let rr = []
        assert.strict.deepEqual(r, rr)
    })

    it('內部共用模組確實存在於 src 且不在入口匯出內(名單不得過時或誤藏公開模組)', function() {
        let r = internalMods.map((k) => [k, fs.existsSync(`${fdSrc}/${k}.mjs`), k in wpte])
        let rr = internalMods.map((k) => [k, true, false])
        assert.strict.deepEqual(r, rr)
    })

    it('各鍵值型別正確(chromiumLaunchArgs為凍結陣列, pixelmatchOpt為凍結物件, 三個框幾何常數、兩個啟動時限常數與五個CDN時限常數為數字, 其餘為函數)', function() {
        let r = Object.keys(wpte).filter((k) => typeof wpte[k] !== 'function').map((k) => [k, Array.isArray(wpte[k]) ? 'array' : typeof wpte[k]])
        let rr = [['chromiumLaunchArgs', 'array'], ['INSTALL_BUDGET_MS', 'number'], ['LAUNCH_HOOK_TIMEOUT_MS', 'number'], ['INK_PAD', 'number'], ['BOX_PAD', 'number'], ['BOX_STROKE', 'number'], ['pixelmatchOpt', 'object'], ['CDN_BUDGET_MS', 'number'], ['CDN_FILE_TOTAL_MS', 'number'], ['CDN_LOCK_STALE_MS', 'number'], ['CDN_WAIT_MS', 'number'], ['CDN_HOOK_TIMEOUT_MS', 'number']]
        assert.strict.deepEqual(r, rr)
        assert.strict.equal(Object.isFrozen(wpte.chromiumLaunchArgs), true)
        assert.strict.equal(Object.isFrozen(wpte.pixelmatchOpt), true)
    })

    it('各鍵值即為對應模組之匯出', function() {
        let mods = {
            chromiumLaunchArgs,
            launchBrowser,
            INSTALL_BUDGET_MS,
            LAUNCH_HOOK_TIMEOUT_MS,
            captureStable,
            captureStableWithBox,
            itemsUnionBox,
            inkRect,
            INK_PAD,
            waitAlertGone,
            withAlertHeld,
            canvasInkRects,
            composeBox,
            BOX_PAD,
            BOX_STROKE,
            stepShots,
            maskRegions,
            overlayRegions,
            overlayImageAt,
            cropRegion,
            pixelmatchOpt,
            assertBaselineMatch,
            typeIntoInput,
            typeIntoNthInput,
            waitUntilExist,
            pollUntil,
            waitStyleSheets,
            waitScrollIdle,
            collectDomText,
            pageHasText,
            assertTextSpec,
            waitColResizeOverlay,
            waitDrawerReady,
            probeStuckTooltip,
            resetAgGridScroll,
            rowBoxSel,
            gridContentBox,
            waitGridIdle,
            getE2eMode,
            createBaselineGate,
            findOrphanBaselines,
            runBaselineCase,
            normalizeShots,
            openCasePage,
            createKnownDefect,
            createBaselineCollector,
            writeBaselineIfChanged,
            createServiceManager,
            resolveE2ePort,
            reserveE2ePorts,
            assertE2eBasePort,
            checkPortFree,
            reapShardProcesses,
            registerCleanupHooks,
            probeHttp,
            createTempSettings,
            warnDistStale,
            createDistGuard,
            runIsolatedE2e,
            runShardedE2e,
            planE2eShards,
            listDirLinks,
            removeE2eInstance,
            killOwnTree,
            isChildAlive,
            waitChildExit,
            pidExists,
            sleepSync,
            killPortListeners,
            listenerPids,
            createCdnLocal,
            CDN_BUDGET_MS,
            CDN_FILE_TOTAL_MS,
            CDN_LOCK_STALE_MS,
            CDN_WAIT_MS,
            CDN_HOOK_TIMEOUT_MS,
            genCdnManifest,
            diffCdnManifest,
            loadCdnManifest,
            createDirLock,
            snapshotBaselines,
            diffBaselineSnapshots,
            compareImageDirs,
            reviewPendingShots,
            acceptPendingShots,
        }
        let r = Object.keys(mods).filter((k) => wpte[k] !== mods[k])
        let rr = []
        assert.strict.deepEqual(r, rr)
        assert.strict.deepEqual([wpte.BOX_PAD, wpte.BOX_STROKE, wpte.INK_PAD], [6, 5, 4])
    })

    it('可由WPackageToolsE2e呼叫各函數(純函數抽樣)', function() {
        let buf = Buffer.from('x')
        let r = [
            wpte.rowBoxSel(3),
            wpte.normalizeShots(buf, 'E2E-001-a').map((s) => s.key),
            wpte.inkRect({ x: 10, y: 20, width: 30, height: 40 }),
            wpte.listenerPids(0), //port不合法(須1~65535)即回null, 不起任何子指令
            wpte.getE2eMode({ argv: ['node', 'x.mjs', '--baseline'], env: {} }),
            wpte.createKnownDefect('徵狀', { ref: 'spec' }).knownDefect,
        ]
        let rr = [
            ['.ag-pinned-left-cols-container .ag-row[row-index="3"]', '.ag-center-cols-container .ag-row[row-index="3"]'],
            ['E2E-001-a'],
            { x: 6, y: 16, width: 38, height: 48 },
            null,
            { regen: true, diag: false, strictCapture: false },
            true,
        ]
        assert.strict.deepEqual(r, rr)
    })

})
