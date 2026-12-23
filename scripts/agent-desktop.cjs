// Integration harness: isolated live Agent test; uses built-in synthetic data.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const base = path.resolve(__dirname, '..'), out = path.join(base, 'evidence');
fs.mkdirSync(out, { recursive: true });
const log = (...vals) => fs.appendFileSync(path.join(out, 'agent-ui.log'), vals.join(' ') + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-desktop-'));
app.commandLine.appendSwitch('user-data-dir', root);
const abort = msg => { log('FAILED', msg); app.exit(1); };
const limit = setTimeout(() => abort('timeout'), 480000);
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
        for (let i = 0; i < 830; i++) {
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
    await click('#sample');
    await click('#start');
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    await click('#agent-tab');
    await until('document.querySelector("#model")?.innerText.includes("qwen3.5:4b") && !document.querySelector("#example-0").disabled');
    const type=async question=>{
        await js("(()=>{const t=document.querySelector('#question');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,"+JSON.stringify(question)+");t.dispatchEvent(new Event('input',{bubbles:true}))})()");
        await click('#ask');
    };
    const finish=async i=>{
        await until('document.querySelectorAll(".turn").length==='+i+' && document.querySelector(".turn:last-child").dataset.status!=="running"');
        const result=await js('document.querySelector(".turn:last-child").innerText');
        log(result);
        assert.equal(await js('document.querySelector(".turn:last-child").dataset.status'),'done');
        assert.ok(result.includes('query_device_events'));
        return result;
    };
    await type('ROOM-07 的字幕中断了多久？');
    assert.match(await finish(1),/12\s*秒/);
    await click('#follow');
    const second=await finish(2);
    assert.match(second,/10:03:17|1\s*次|一次/);
    assert.match(second,/不|无法|不能/);
    await click('.turn:last-child [data-ref="F1:L5"]');
    await until("document.querySelector('#row-5.marked')");
    await capture('06-agent');
    await click('#follow');
    assert.match(await finish(3),/2\s*次|两次/);
    await click('.turn:last-child [data-ref="F1:L8"]');
    await click('.turn:last-child .tool summary');
    await js('document.querySelector(".feed").scrollTop=100000');
    await capture('07-trace');
    log('PASS actual sandbox, 3 live turns, source click and tool details');
    await click('.new');
    await until('document.querySelector("#sample")');
    await click('.history button');
    await click('#agent-tab');
    await until('document.querySelectorAll(".turn").length===3');
    log('PASS reopened same task, 3 turns restored');
    await type('查一下手册的录音建议');
    await click('#stop-agent');
    await until('document.querySelector(".turn:last-child").dataset.status==="cancelled"');
    log('PASS stopped live generation');
    w.setContentSize(1080,740);
    await wait(450);
    assert.ok(await js("document.querySelector('.result').scrollWidth<=document.querySelector('.result').clientWidth && document.querySelector('#ask').getBoundingClientRect().bottom <=innerHeight"));
    log('PASS compact layout');
    await click('#retry');
    await until('document.querySelectorAll(".history button").length===2 && document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    await click('#agent-tab');
    await until('document.querySelector("#example-0")?.disabled===false');
    assert.equal(await js('document.querySelectorAll(".turn").length'),0);
    log('PASS new analysis is isolated');
    log('ALL AGENT DESKTOP TESTS PASSED');
    clearTimeout(limit);
    w.destroy();
}
log('Start', new Date().toISOString());
require('../dist-electron/main.js');
