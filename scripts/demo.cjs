// Integration harness: isolate userData and intercept only OS file dialogs.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const base = path.resolve(__dirname, '..'), out = path.join(base, 'evidence');
fs.mkdirSync(out, { recursive: true });
const log = (...vals) => fs.appendFileSync(path.join(out, 'demo.log'), vals.join(' ') + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-desktop-'));
app.commandLine.appendSwitch('user-data-dir', root);
const abort = msg => { log('FAILED', msg); app.exit(1); };
const limit = setTimeout(() => abort('timeout'), 95000);
app.on('child-process-gone', (_, info) => log('child gone', info.type, info.reason, info.exitCode));
app.on('browser-window-created', (_, w) => {
    if(BrowserWindow.getAllWindows().length>1)return;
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
// Capture only this isolated window, never the user's desktop, microphone or files.
    const recorder=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
    const enc=source=>recorder.webContents.executeJavaScript(source);
    await recorder.loadURL('about:blank');
    await enc("window.c=document.createElement('canvas');c.width=1420;c.height=940;window.ctx=c.getContext('2d');window.rec=new MediaRecorder(c.captureStream(6),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3200000});window.chunks=[];rec.ondataavailable=e=>chunks.push(e.data);rec.start();true");
    const frame=async()=>{
        const data=(await wc.capturePage()).toDataURL();
        await enc("(async()=>{const i=new Image();i.src="+JSON.stringify(data)+";await i.decode();ctx.drawImage(i,0,0);return true})()");
    };
    const hold=async ms=>{const end=Date.now()+ms;do{await frame();await wait(175)}while(Date.now()<end)};
    await hold(1800);
    await click('#sample');await hold(1500);
    await click('#start');await hold(1300);
    await until('document.querySelector("#duration")?.textContent.trim()==="12 秒"');
    await hold(3000);
    await click('.event:nth-of-type(2) button');
    await until('document.querySelector("#row-5.marked")');await hold(2300);
    await click('.links .line:nth-of-type(2) button');
    await js('document.querySelector(".links").scrollIntoView({block:"center"})');
    await hold(2500);
    await click('#export');await hold(3200);
    await click('.modal button');await click('#health');
    await until('document.querySelector(".health .good")');
    await hold(2300);
    const encoded=await enc("new Promise(resolve=>{rec.onstop=()=>{let r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(new Blob(chunks,{type:'video/webm'}))};rec.stop()})");
    const video=Buffer.from(encoded,'base64');
    assert.ok(video.length>50000);
    fs.writeFileSync(path.join(out,'TraceDesk-demo.webm'),video);
    const decoded=await enc("new Promise((resolve,reject)=>{let v=document.createElement('video');v.src=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}));v.muted=true;v.playbackRate=4;v.onended=()=>resolve([v.videoWidth,v.videoHeight,v.currentTime,v.getVideoPlaybackQuality().totalVideoFrames]);v.onerror=()=>reject(Error('decode'));v.play()})");
    assert.ok(decoded[2]>12 && decoded[3]>30);log('PASS WebM playback',decoded.join(' '));
    clearTimeout(limit);recorder.destroy();w.destroy();
}
require('../dist-electron/main.js');
