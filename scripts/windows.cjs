// Integration harness: isolated live Agent test; uses built-in synthetic data.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const base = path.resolve(__dirname, '..'), out = path.join(base, 'evidence');
fs.mkdirSync(out, { recursive: true });
const log = (...vals) => fs.appendFileSync(path.join(out, 'windows.log'), vals.join(' ') + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-desktop-'));
app.commandLine.appendSwitch('user-data-dir', root);
const abort = msg => { log('FAILED', msg); app.exit(1); };
const limit = setTimeout(() => abort('timeout'), 205000);
app.on('child-process-gone', (_, info) => log('child gone', info.type, info.reason, info.exitCode));
app.on('browser-window-created', (_, w) => {
    w.show = () => { };
    if(BrowserWindow.getAllWindows().length>1){w.webContents.setBackgroundThrottling(false);return;}
    w.setContentSize(1190, 890);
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
        for (let i = 0; i < 780; i++) {
            if (await js("Boolean(" + exp + ")"))
                return;
            await wait(225);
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
    await click('#detach');
    await until('document.querySelector(".expanded")');
    const second=BrowserWindow.getAllWindows().find(x=>x!==w);
    assert.ok(second);
    const pane=code=>second.webContents.executeJavaScript(code);
    async function check(exp){
        for(let i=0;i<150;i++){
            if(await pane("Boolean("+exp+")"))return;
            await wait(90);
        }
        throw Error(exp+' '+(await pane('document.body.innerText')).slice(0,320));
    }
    await check('document.querySelector(".paneTitle")?.innerText.includes("已完成")');
    assert.ok(await pane('window.pane && !window.trace && !window.require'));
    assert.ok(second.webContents.getLastWebPreferences().sandbox);
    log('PASS detached during task, terminal state synced, restricted preload');
    await click('.event:nth-of-type(2) button');
    await check('document.querySelector("#row-5.marked")');
    await capture('08-workspace');
    fs.writeFileSync(path.join(out,'09-evidence.png'),(await second.webContents.capturePage()).toPNG());
    await pane('document.querySelector("#row-7").click()');
    await until('JSON.parse(sessionStorage.locationRef)[2]===7');
    await click('#agent-tab');
    await click('#example-0');
    await until('document.querySelector("#stop-agent")');
    wc.reload();await wait(650);
    await until('document.querySelector(".expanded .agent")');
    await check('document.querySelector("#row-7.marked")');
    await until('document.querySelector(".turn")?.dataset.status==="done"');
    assert.equal(await js('document.querySelectorAll(".turn").length'),1);
    assert.match(await js('document.querySelector(".answer").innerText'),/12\s*秒/);
    await click('[data-ref="F1:L5"]');
    await check('document.querySelector("#row-5.marked")');
    await capture('10-agent-window');
    log('PASS real Ollama tool response after main reload, one turn, citation navigated to L5');
    await pane('document.querySelector("#row-7").click()');
    await check('document.querySelector("#row-7.marked")');
    second.webContents.reload();await wait(750);
    await check('document.querySelector("#row-7.marked")');
    assert.equal(await js('window.trace.history().then(x=>x.length)'),1);
    log('PASS two-way focus, reload both windows, preserved Agent tab and source, no duplicate run');
    await pane('(()=>{const b=document.querySelector("#jump");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(b,"8");b.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await pane('document.querySelector(".jump button").click()');
    await check('document.querySelector("#row-8.marked")');
    await pane('document.querySelector("#dock").click()');
    await until('document.querySelector(".inspector #row-8.marked")');
    log('PASS line jump and dock');
    await click('#detach');
    await until('document.querySelector(".expanded")');
    await click('#retry');
    await click('#stop');
    await until("document.querySelector('.progress h2')?.innerText==='已取消'");
    const other=BrowserWindow.getAllWindows().find(x=>x!==w);
    await wait(900);
    assert.ok(await other.webContents.executeJavaScript('document.querySelector(".paneTitle")?.innerText.includes("已取消")'));
    other.close();
    await until('document.querySelector(".inspector")');
    log('PASS rebind to new task, cancellation in both windows, close and restore');
    await click('.history button:last-child');
    await until('document.querySelector(".turn")?.dataset.status==="done"');
    wc.reload();await wait(800);
    await until('document.querySelector(".turn")?.dataset.status==="done"');
    assert.equal(await js('window.trace.history().then(x=>x.length)'),2);
    log('PASS reload non-most-recent task');
    log('ALL WINDOW TESTS PASSED');
    clearTimeout(limit);w.destroy();
}
require('../dist-electron/main.js');
