import { recorder } from './health';
import { evidenceWindow } from './windows';
import { app, BrowserWindow, utilityProcess, ipcMain, dialog } from 'electron';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { subscribe } from './relay';
import type { Info, Signal } from './shared';
const root = path.join(__dirname, '..');
const html = path.join(root, 'dist', 'index.html');
const local = pathToFileURL(html).href;
const profile = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), 'TraceDesk-vNext');
try{mkdirSync(profile,{recursive:true})}catch{dialog.showErrorBox('声迹启动失败','无法创建数据目录。请检查当前用户的文件夹权限和磁盘空间。');app.exit(1)}
const {mark,report}=recorder(profile);
let recovering=false;
process.on('uncaughtExceptionMonitor',()=>mark('fatal'));
app.setPath('userData', profile);
app.setName('声迹工作台');
app.commandLine.appendSwitch('disable-background-networking');
let pane:ReturnType<typeof evidenceWindow>;
let windowRef: BrowserWindow | undefined, child: Electron.UtilityProcess | undefined;
let url = '', token = '', stopping = false, restarts = 0;
let stream: AbortController | undefined;
function send(e: Signal) {
    if('seq' in e) pane?.frame(e.runId,e.seq,e.type);
    if (windowRef && !windowRef.isDestroyed() && windowRef.webContents.getURL() === local)
        windowRef.webContents.send('trace:event', e);
}
function launch() {
    const secret = randomBytes(32).toString('hex');
    // No parent credentials in the worker's environment.
    const env: Record<string, string> = {};
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PATH'])
        if (process.env[key])
            env[key] = process.env[key]!;
    const c = utilityProcess.fork(path.join(__dirname, 'utility.js'), [], { env, serviceName: '声迹 · 本地分析' });
    child = c;
    c.once('message', (v: string) => {
        if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(v))
            return c.kill();
        mark('online');recovering=false;
        url = v;
        token = secret;
        send({ type: 'ready', message: '本地服务已就绪' });
    });
    c.once('exit', () => {
        stream?.abort();
        url = '';
        token = '';
        send({ type: 'offline', message: restarts >= 3 ? '服务不可用，请检查存储空间并重启' : '后台中断，正在恢复已保存的任务…' });
        child=undefined;
        if(!stopping)mark(restarts>=3?'worker_limit':'worker_exit');
        recovering=false;
        if (!stopping && restarts < 3){
            restarts++;recovering=true;
            setTimeout(() => { if (!stopping)
                launch(); }, 600 * restarts);
        }
    });
    c.postMessage({ token: secret, file: path.join(profile, 'trace.sqlite') });
}
async function request(route: string, method = 'GET', data?: unknown) {
    if (!url)
        for (let i = 0; i < 50 && !url; i++)
            await new Promise(resolve => setTimeout(resolve, 70));
    if (!url)
        throw Error('后台尚未就绪，请稍后再试');
    const res = await fetch(url + '/api/' + route, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(25000), redirect: 'error' });
    const v = await res.json() as any;
    if (!res.ok)
        throw Error(v.error || '请求失败');
    return v;
}
function register(w: BrowserWindow) {
    function handle(name: string, fn: (...args: any[]) => unknown) {
        ipcMain.handle('trace:' + name, (ev, ...args) => {
            if (ev.sender !== w.webContents || !ev.senderFrame || ev.senderFrame !== w.webContents.mainFrame || ev.senderFrame.url !== local)
                throw Error('来源不受信任');
            return fn(...args);
        });
    }
    function route(id: string) {
        if (typeof id !== 'string' || !/^([0-9a-f-]{36})$/.test(id))
            throw Error('任务编号无效');
        return 'tasks/' + id;
    }
    const diagnose=()=>report(restarts,()=>request('health'));
    handle('health',diagnose);
    handle('recover',async()=>{
        if(child||recovering)throw Error('服务仍在运行或正在恢复，请稍后重新检测');
        mark('manual_retry');restarts=0;recovering=true;launch();
    });
    handle('saveHealth',async()=>{
        const data=await diagnose();
        const r=await dialog.showSaveDialog(w,{title:'保存诊断报告',defaultPath:'TraceDesk-health.json',filters:[{name:'JSON',extensions:['json']}]});
        if(r.canceled||!r.filePath)return false;
        if(path.extname(r.filePath).toLowerCase()!=='.json'||r.filePath.startsWith('\\')||r.filePath.startsWith('//'))throw Error('请选择本地 JSON 文件');
        try{await writeFile(r.filePath,JSON.stringify(data,null,2),{flag:'wx'});return true}
        catch{mark('write_failed');throw Error('保存失败，请使用新的可写文件名')}
    });
    handle('model',()=>request('model'));
    handle('chat',id=>request(route(id)+'/chat'));
    handle('ask',(id,key,question)=>request(route(id)+'/chat','POST',{key,question}));
    handle('stopChat',(id,key)=>request(route(id)+'/chat-stop','POST',{key}));
    handle('clearChat',id=>request(route(id)+'/chat','DELETE'));
    handle('history', () => request('tasks'));
    pane=evidenceWindow(w,local,html);
    handle('inspect',async id=>{
        const key=pane.begin();
        const s=await request(route(id));
        pane.bind(key,s);
        return s;
    });
    handle('detach',(id,p)=>pane.open(id,p));
    handle('position',(id,p)=>pane.move(id,p));
    handle('dock',()=>pane.close());

    handle('discard', id => request(route(id), 'DELETE'));
    handle('prepare', async (mode, ticket) => {
        if (mode === 'sample')
            return request('stage', 'POST', { paths: ['events.jsonl', 'meeting.txt', 'guide.md'].map(n => path.join(root, 'samples', n)), sample: true });
        const r = await dialog.showOpenDialog(w, { title: '选择本次分析资料', properties: ['openFile', 'multiSelections'], filters: [{ name: '事件日志、会议转写、手册', extensions: ['txt', 'md', 'jsonl'] }] });
        return r.canceled ? null : request('stage', 'POST', { paths: r.filePaths, ticket });
    });
    handle('drop', (paths, ticket) => request('stage', 'POST', { paths, ticket }));
    handle('remove', (ticket, index) => request('stage', 'POST', { ticket, index }));
    handle('forget', ticket => request('stage', 'DELETE', { ticket }));
    handle('run', async (ticket, key) => (await request('tasks', 'POST', { ticket, key })).id);
    handle('retry', async (id, key) => { route(id); return (await request('tasks', 'POST', { retry: id, key })).id; });
    handle('cancel', id => request(route(id) + '/cancel', 'POST'));
    handle('report', id => request(route(id) + '/report'));
    handle('save', async (id) => {
        const content = await request(route(id) + '/report');
        const r = await dialog.showSaveDialog(w, { title: '另存报告，不覆盖已有文件', defaultPath: '会议复盘-' + id.slice(0, 8) + '.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
        if (r.canceled || !r.filePath)
            return null;
        if (path.extname(r.filePath).toLowerCase() !== '.md' || /^[\\/]{2}/.test(r.filePath))
            throw Error('请选择本地 .md 新文件');
        try {
            await writeFile(r.filePath, content, { flag: 'wx', encoding: 'utf8' });
        }
        catch {
            mark('write_failed');throw Error('保存失败，请选择尚不存在且可写的文件名');
        }
        return path.basename(r.filePath);
    });
    handle('watch', (id, seq) => {
        stream?.abort();
        if (!id)
            return;
        route(id);
        if (!Number.isSafeInteger(seq) || seq < 0 || !url)
            throw Error('暂时无法订阅');
        stream = new AbortController();
        void subscribe(url, token, id, seq, stream.signal, send);
    });
}
async function boot() {
    await app.whenReady();mark('boot');
    launch();
    const w = new BrowserWindow({ width: 1420, height: 912, minWidth: 1070, minHeight: 720, backgroundColor: '#f7f8fa', show: false, autoHideMenuBar: true,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, sandbox: true, contextIsolation: true, webviewTag: false } });
    windowRef = w;
    w.removeMenu();
    register(w);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    w.webContents.on('did-start-loading', () => stream?.abort());
    let crashes=0;
    w.webContents.on('render-process-gone',()=>{
        if(stopping||w.isDestroyed())return;
        mark('renderer_exit');
        if(++crashes<=2)w.reload();
        else{dialog.showErrorBox('窗口多次异常退出','请关闭程序后修复安装。已保存的记录会保留。');app.quit()}
    });
    w.once('ready-to-show', () => w.show());
    let leaving = false;
    w.on('close', e => {
        if (leaving || stopping)
            return;
        e.preventDefault();
        void (async () => {
            const busy = await request('busy').catch(()=>false);
            if (busy && dialog.showMessageBoxSync(w, { type: 'question', buttons: ['继续运行', '退出'], message: '退出将中断当前任务。下次可在历史中重试。' }) === 0)
                return;
            leaving = true;
            w.close();
        })();
    });
    await w.loadFile(html);
}
if (!app.requestSingleInstanceLock())
    app.quit();
else {
    app.on('second-instance', () => { windowRef?.restore(); windowRef?.focus(); });
    app.on('before-quit', () => { stopping = true;mark('quit'); stream?.abort(); child?.kill(); });
    app.on('window-all-closed', () => app.quit());
    void boot().catch(()=>{mark('load_failed');dialog.showErrorBox('声迹启动失败','请检查安装文件和数据目录权限，或使用安装包修复。');app.quit()});
}
