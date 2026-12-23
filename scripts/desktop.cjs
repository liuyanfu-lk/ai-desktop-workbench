// Integration harness: isolate userData and intercept only OS file dialogs.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const base = path.resolve(__dirname, '..'), out = path.join(base, 'evidence');
fs.mkdirSync(out, { recursive: true });
const log = (...vals) => fs.appendFileSync(path.join(out, 'desktop.log'), vals.join(' ') + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-desktop-'));
app.commandLine.appendSwitch('user-data-dir', root);
const report = path.join(root, '样例报告.md');
dialog.showSaveDialog = async () => ({ filePath: report, canceled: false });
const sample = path.join(base, 'samples', 'events.jsonl');
const altered = path.join(root, '缺失恢复记录.jsonl');
fs.writeFileSync(altered, fs.readFileSync(sample, 'utf8').split('\n').filter(x => !x.includes('caption.up')).join('\n'));
dialog.showOpenDialog = async () => ({ filePaths: [altered], canceled: false });
const abort = msg => { log('FAILED', msg); app.exit(1); };
const limit = setTimeout(() => abort('timeout'), 60000);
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
    await capture('01-start');
    const debuggerClient = wc.debugger;
    debuggerClient.attach('1.3');
    try {
        const data = { items: [], files: [sample], dragOperationsMask: 1 };
        for (const type of ['dragEnter', 'dragOver', 'drop'])
            await debuggerClient.sendCommand('Input.dispatchDragEvent', { type, x: 520, y: 330, data });
        await until("document.querySelector('.fileline')?.innerText.includes('events.jsonl')");
        await click('.fileline button');
        await until("document.querySelector('#start')?.disabled===true");
        await click('.actions button');
        log('PASS native Chromium file drop with test path, remove grant');
    }
    finally {
        debuggerClient.detach();
    }
    await click('#sample');
    await until('document.querySelectorAll(".fileline").length===3');
    await click('#start');
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    assert.equal(await js("document.querySelectorAll('.event').length"), 3);
    assert.ok(app.getAppMetrics().some(m => m.type === 'Utility' && m.name?.includes('声迹')));
    log('PASS actual utility process, 12 seconds, three evidence rows');
    await capture('02-analysis');
    await click('.event:nth-of-type(2) button');
    await until('document.querySelector("#row-5.marked")');
    await click('.links .line:nth-of-type(2) button');
    await until('document.querySelector(".chosen b")?.textContent==="meeting.txt"');
    await capture('03-source');
    await js(`(()=>{const box=document.querySelector('.input input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(box,'听见');box.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await until("document.querySelectorAll('.lines button').length===1 && document.querySelector('.lines button').id==='row-2'");
    log('PASS search transcript and match L2');
    await click('.input button');
    await click('#export');
    await until("document.querySelector('pre')?.textContent.includes('12 秒')");
    await capture('04-preview');
    await click('#save');
    await until("document.body.innerText.includes('已保存')");
    const contents = fs.readFileSync(report, 'utf8');
    assert.ok(contents.includes('12 秒') && contents.includes('F1 · L7'));
    fs.writeFileSync(path.join(out, 'sample-report.md'), contents);
    await click('#export');
    await click('#save');
    await until("document.body.innerText.includes('保存失败')");
    assert.equal(contents, fs.readFileSync(report, 'utf8'));
    log('PASS cite, preview, export, existing target preserved');
    await click('.modal button');
    await click('#retry');
    await click('#stop');
    await until("document.querySelector('.progress h2')?.innerText==='已取消'");
    log('PASS confirmed cancellation');
    await click('#retry');
    await until("document.querySelector('#stop')");
    wc.reload();
    await wait(350);
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    assert.equal(await js('window.trace.history().then(x=>x.length)'), 3);
    log('PASS reload without duplicate creation');
    await click('.new');
    await click('#pick');
    await click('#start');
    await until("document.querySelector('#duration')?.innerText==='未知'");
    await capture('05-unknown');
    await click('.history button:last-child');
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    log('PASS modified local JSONL and previous snapshot, picker/save paths supplied by test');
    for (let n = 0; n < 2; n++) {
        await click('.history button:first-child');
        await until("document.querySelector('#duration')?.innerText==='未知'");
        await click('.history button:last-child');
        await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
        assert.equal(await js('document.querySelectorAll(".result").length'), 1);
        assert.equal(await js('document.querySelectorAll(".inspector").length'), 1);
    }
    log('PASS repeated history switch single result and inspector');
    await click('#retry');
    await until('document.querySelector("#stop")');
    const own = app.getAppMetrics().find(m => m.type === 'Utility' && m.name?.includes('声迹'));
    assert.ok(own && own.pid !== process.pid);
    process.kill(own.pid);
    await until("document.querySelector('.progress h2')?.innerText==='已中断'");
    await click('#retry');
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    log('PASS killed own UtilityProcess, recovered interrupted run and retried');
    w.setContentSize(1080, 740);
    await wait(300);
    assert.ok(await js("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.result').scrollWidth<=document.querySelector('.result').clientWidth"));
    log('PASS compact viewport', await js('[innerWidth,innerHeight].join("x")'));
    log('ALL DESKTOP TESTS PASSED');
    clearTimeout(limit);
    w.destroy();
}
log('Start', new Date().toISOString());
require('../dist-electron/main.js');
