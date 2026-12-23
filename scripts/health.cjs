// Integration harness: isolate userData and intercept only OS file dialogs.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const base = path.resolve(__dirname, '..'), out = path.join(base, 'evidence');
fs.mkdirSync(out, { recursive: true });
const log = (...vals) => fs.appendFileSync(path.join(out, 'health.log'), vals.join(' ') + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-desktop-'));
app.commandLine.appendSwitch('user-data-dir', root);
const report = path.join(root, '样例报告.md');
dialog.showSaveDialog = async () => ({ filePath: report, canceled: false });
const sample = path.join(base, 'samples', 'events.jsonl');
const altered = path.join(root, '缺失恢复记录.jsonl');
fs.writeFileSync(altered, fs.readFileSync(sample, 'utf8').split('\n').filter(x => !x.includes('caption.up')).join('\n'));
dialog.showOpenDialog = async () => ({ filePaths: [altered], canceled: false });
const abort = msg => { log('FAILED', msg); app.exit(1); };
const limit = setTimeout(() => abort('timeout'), 85000);
app.on('child-process-gone', (_, info) => log('child gone', info.type, info.reason, info.exitCode));
app.on('browser-window-created', (_, w) => {
    w.show = () => { };
    w.setContentSize(1420, 940);
    const wc = w.webContents;
    wc.setBackgroundThrottling(false);
    wc.on('console-message', e => log('renderer:', e.message));
    wc.on('preload-error', (_, p, e) => log('preload error', e.message));
    wc.on('did-fail-load', (_, code, desc) => abort(code + ' ' + desc));
    wc.once('did-finish-load', () => test(w).catch(e => abort(e.stack)));
});
async function test(w) {
    const wc = w.webContents;
    const js = code => wc.executeJavaScript(code);
    const text = () => js('document.body.innerText');
    const until = async (exp) => {
        for (let i = 0; i < 160; i++) {
            if (await js("Boolean(" + exp + ")"))
                return;
            await wait(70);
        }
        throw Error('waiting for ' + exp + ' body: ' + (await text()).slice(0, 700));
    };
    const click = async (selector) => {
        const el = 'document.querySelector(' + JSON.stringify(selector) + ')';
        await until(el + ' && !' + el + '.disabled');
        await js(el + '.click()');
    };
    const capture = async (name) => {
        await wait(1450);
        await wc.capturePage();
        await wait(350);
        const png = (await wc.capturePage()).toPNG();
        assert.ok(png.length > 10000);
        fs.writeFileSync(path.join(out, name + '.png'), png);
        log('capture', name, png.length);
    };
    const prefs = wc.getLastWebPreferences();
    assert.ok(prefs.contextIsolation && prefs.sandbox && !prefs.nodeIntegration);
    assert.ok(!app.commandLine.hasSwitch('no-sandbox'));
    log('Electron', process.versions.electron, 'Node', process.versions.node, 'sandbox enabled');
    await until('window.trace && document.querySelector("#sample")?.disabled===false');

    await click('#sample');await click('#start');
    await until('document.querySelector("#duration")');
    const target=path.join(root,'诊断.json');
    dialog.showSaveDialog=async()=>({filePath:target,canceled:false});
    for(let i=0;i<4;i++){
        const own=app.getAppMetrics().find(m=>m.type==='Utility'&&m.name?.includes('声迹'));
        assert.ok(own&&own.pid!==process.pid);
        process.kill(own.pid);
        await wait(350);
        if(i<3)await until("document.querySelector('.local').innerText.includes('在线')");
    }
    await until("document.body.innerText.includes('服务不可用')");
    await click('#health');
    await until("document.querySelector('#recover')");
    await capture('11-recovery');
    await click('#recover');
    await until("document.querySelector('.health .good')?.innerText.includes('通过')");
    assert.equal(await js('window.trace.history().then(x=>x.length)'),1);
    log('PASS 4 utility exits, limited restarts, explicit manual recovery, one existing run');
    await click('#save-health');
    await until("document.querySelector('.health [role=status]')?.innerText.includes('已保存')");
    const raw=fs.readFileSync(target,'utf8'),data=JSON.parse(raw);
    assert.ok(data.db&&data.events.some(x=>x.endsWith('manual_retry')));
    assert.ok(!/ROOM|jsonl|Bearer|字幕|\\\\|ticket|token|question/i.test(raw));
    fs.writeFileSync(path.join(out,'health-sample.json'),raw);
    await click('#save-health');
    await until("document.querySelector('.health [role=status]')?.innerText.includes('保存失败')");
    assert.equal(raw,fs.readFileSync(target,'utf8'));
    await click('#refresh-health');
    await until("document.querySelector('.records').innerText.includes('保存失败')");
    await capture('12-health');
    log('PASS diagnostic JSON field/privacy checks and exclusive create');
    await click('#close-health');
    wc.forcefullyCrashRenderer();
    await wait(1300);
    await until('document.querySelector("#duration")');
    assert.equal(await js('window.trace.history().then(x=>x.length)'),1);
    log('PASS renderer crash recovery, no duplicate task');
    log('ALL HEALTH TESTS PASSED');
    clearTimeout(limit);w.destroy();
}
require('../dist-electron/main.js');
