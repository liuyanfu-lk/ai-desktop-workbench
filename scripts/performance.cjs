const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'trace-perf-'));
app.commandLine.appendSwitch('user-data-dir',tmp);
app.commandLine.appendSwitch('enable-precise-memory-info');
app.disableHardwareAcceleration();
fs.mkdirSync('evidence',{recursive:true});
const log=v=>fs.appendFileSync('evidence/performance.log',JSON.stringify(v)+'\n');
let row;
const info=()=>({...row,files:undefined,events:undefined});
for(const [name,fn] of Object.entries({history:()=>[info()],inspect:()=>row,watch:()=>{},cancel:()=>{row.status='cancelled';return row},sync:()=>false,position:()=>false}))
 ipcMain.handle('trace:'+name,fn);
async function run(version,dir){
 const folder=fs.mkdtempSync(path.join(tmp,version));
 fs.cpSync(dir,folder,{recursive:true});
 const file=path.join(folder,'index.html');
 fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('<title>', '<script src="./probe.js"></script><title>'));
 fs.writeFileSync(path.join(folder,'probe.js'),"window.commits=0;window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,inject:()=>1,onCommitFiberRoot(){window.commits++},onCommitFiberUnmount(){}}");
 row={id:'a'.repeat(36),title:'回放',created:Date.now(),status:'running',lastSeq:0,files:[{kind:'log',version:'123456789',name:'sample.jsonl',lines:1,text:'test',issues:[]}],events:[],result:null};
 const w=new BrowserWindow({show:false,width:1300,height:840,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false,preload:path.resolve('dist-electron/preload.js')}});
 const wc=w.webContents,js=s=>wc.executeJavaScript(s);
 await w.loadFile(file);
 async function until(s){for(let i=0;i<900;i++){if(await js('Boolean('+s+')'))return;await wait(25)}throw Error('timeout '+s+' '+await js('document.body.innerText.slice(0,150)'))}
 await until('document.querySelector("#stop")');
 await js('window.longs=[];new PerformanceObserver(l=>longs.push(...l.getEntries().map(e=>e.duration))).observe({entryTypes:["longtask"]});window.delays=[];window.peak=0;window.commits=0;window.tick=setInterval(()=>{peak=Math.max(peak,performance.memory.usedJSHeapSize)},30)');
 const start=Date.now();
 for(let i=1;i<=10000;i++){
   const e={runId:row.id,seq:i,type:'tool',message:'进度 '+i};
   row.lastSeq=i;row.events.push(e);wc.send('trace:event',e);
   if(i%500===0){
     void js('(()=>{const box=document.querySelector(".input input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(box,box.value?"":"t");box.dispatchEvent(new Event("input",{bubbles:true}));setTimeout(()=>delays.push(Date.now()-'+Date.now()+'))})()');
   }
   if(i%100===0)await wait(14);
 }
 await until('document.querySelector(".meta").innerText.includes("10000")');
 await wait(200);
 const elapsed=Date.now()-start;
 const before=await js('({commits,longs:longs.length,peakMB:Math.round(peak/1048576),inputSamples:delays.length,inputP95:delays.sort((a,b)=>a-b)[18],nodes:document.querySelectorAll(".progress p").length})');
 const cancel=Date.now();
 await js('document.querySelector("#stop").click()');
 await until('document.querySelector(".progress h2")?.textContent==="已取消"');
 log({version,elapsed,cancelMs:Date.now()-cancel,...before});
 assert.ok(before.commits>0);
 w.destroy();
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{log({electron:process.versions.electron,events:10000});for(let i=0;i<3;i++){await run('v0.4','scripts/baseline-d');await run('v0.6','dist');}app.exit(0)}).catch(e=>{log(String(e));app.exit(1)});
