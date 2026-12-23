const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict'),{spawn,execFileSync}=require('child_process'),crypto=require('crypto');
const wait=n=>new Promise(r=>setTimeout(r,n));
const dir=process.argv[2]||path.join(process.env.LOCALAPPDATA,'TraceDesk Workbench');
const out=path.resolve('evidence'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'声迹验收-'));
fs.mkdirSync(out,{recursive:true});
const fixture=path.join(profile,'中文会议日志.jsonl');
fs.copyFileSync('samples/events.jsonl',fixture);
const log=s=>{console.log(s);fs.appendFileSync(path.join(out,'packaged.log'),s+'\n')};
async function run(first){
 const file=path.join(profile,'DevToolsActivePort');
 const child=spawn(path.join(dir,'TraceDesk.exe'),['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--disable-gpu','--force-device-scale-factor=1'],{cwd:dir,windowsHide:true,stdio:'ignore'});
 let tab,ws,next=0;
 try{
 for(let i=0;i<180&&!tab;i++){
    await wait(120);
    if(child.exitCode!=null)throw Error('exit '+child.exitCode);
    if(!fs.existsSync(file))continue;
    const port=Number(fs.readFileSync(file,'utf8').split('\n')[0]);
    try{const t=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();tab=t.find(x=>x.type==='page'&&x.url.includes('resources/app/dist/index.html'))}catch{}
 }
 assert.ok(tab,'installed window');
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((yes,no)=>{ws.onopen=yes;ws.onerror=no});
 const pending=new Map();
 ws.onmessage=e=>{const r=JSON.parse(e.data);pending.get(r.id)?.(r);pending.delete(r.id)};
 const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++next;const timeout=setTimeout(()=>reject(Error(method)),18000);
    pending.set(id,r=>{clearTimeout(timeout);r.error?reject(Error(r.error.message)):resolve(r.result)});
    ws.send(JSON.stringify({id,method,params}));
 });
 const js=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value};
 const until=async q=>{for(let i=0;i<110;i++){if(await js('!!('+q+')'))return;await wait(100)}throw Error('waiting '+q+' '+await js('document.body.innerText.slice(0,140)'))};
 const click=async sel=>{const e='document.querySelector('+JSON.stringify(sel)+')';await until(e+' && !'+e+'.disabled');await js(e+'.click()')};
 const capture=async n=>{await wait(400);fs.writeFileSync(path.join(out,n+'.png'),Buffer.from((await send('Page.captureScreenshot')).data,'base64'))};
 await until('window.trace && document.querySelector("#health")');
 assert.equal(await js('typeof require'),'undefined');
 if(first){
    await click('#sample');await click('#start');await until('document.querySelector("#duration")?.innerText==="12 秒"');
    log('PASS installed synthetic sample, 12s');
    await click('.new');await until('document.querySelector("#sample")');
    for(const type of ['dragEnter','dragOver','drop'])await send('Input.dispatchDragEvent',{type,x:500,y:340,data:{items:[],files:[fixture],dragOperationsMask:1}});
    await click('#start');await until('document.querySelector("#duration")?.innerText==="12 秒"');
    await click('#export');await until('document.querySelector("pre")?.innerText.includes("12 秒")');
    log('PASS Chinese path drop, real offline analysis, Markdown preview');
    const report=path.join(profile,'中文复盘报告.md');
    await click('#save');
    execFileSync('powershell.exe',['-NoProfile','-File',path.resolve('scripts/save-test.ps1'),String(child.pid),report],{windowsHide:true,timeout:22000});
    await until('document.body.innerText.includes("已保存")');
    assert.match(fs.readFileSync(report,'utf8'),/12 秒/);log('PASS native save dialog, exported file contains 12s');
 }else{
    await until('document.querySelector("#duration")?.innerText==="12 秒"');
    assert.equal(await js('trace.history().then(x=>x.length)'),2);
    log('PASS reopen with 2 runs, preserved selected file snapshot');
 }
 await click('#health');
 await until('document.querySelector(".health .good")');
 const health=await js('trace.health()');
 assert.equal(health.version,'0.6.0');assert.equal(health.db,true);
 await capture('13-installed');
 log('PASS installed version '+health.version+' SQLite quick check');
 await js('setTimeout(()=>window.close(),150);true');
 for(let i=0;i<100&&child.exitCode==null;i++)await wait(100);
 assert.equal(child.exitCode,0);log('PASS normal exit');
 }finally{ws?.close();if(child.exitCode==null)child.kill()}
}
(async()=>{
 const spec=JSON.parse(fs.readFileSync('release/TraceDesk-0.6.0-x64.json'));
 for(const [k,h] of Object.entries(spec.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,k))).digest('hex'),h,k);
 log('PASS installed files '+Object.keys(spec.files).length);
 await run(true);await run(false);log('ALL PACKAGED TESTS PASSED')
})().catch(e=>{log(String(e));process.exitCode=1});