import {BrowserWindow,ipcMain,screen} from 'electron';
import path from 'node:path';
import type {Ref,Snapshot,Doc} from './shared';

export function evidenceWindow(parent:BrowserWindow,local:string,html:string){
    let child:BrowserWindow|undefined;
    let data:Snapshot|undefined;
    let focus:Ref={file:0,line:1};
    let generation=0;
    let pending:NodeJS.Timeout|undefined;

    const valid=(p:Ref)=>p&&Number.isInteger(p.file)&&Number.isInteger(p.line)&&p.line>0&&p.line<=(data?.files[p.file]?.lines??0);
    function notify(open:boolean){
        if(!parent.isDestroyed()&&parent.webContents.getURL()===local)
            parent.webContents.send('trace:event',{type:'pane',open,message:'',runId:data?.id,focus});
    }
    function update(full=false){
        if(!data||!child||child.isDestroyed()||child.webContents.getURL()!==local)return;
        child.webContents.send('pane:view',{id:data.id,title:data.title,status:data.status,seq:data.lastSeq,focus,files:full?data.files:undefined});
    }
    function bind(s:Snapshot){
        const changed=s.id!==data?.id;
        if(changed)focus={file:0,line:1};
        data=s;update(changed);
    }
    function close(){
        clearTimeout(pending);pending=undefined;
        generation++;
        child?.destroy();child=undefined;data=undefined;
    }
    function move(id:string,p:Ref){
        if(!data||data.id!==id||!valid(p))return false;
        focus={file:p.file,line:p.line};update();return !!child;
    }
    function open(id:string,p:Ref){
        if(!data||data.id!==id||!valid(p))throw Error('请重新选择当前资料');
        move(id,p);
        if(child){child.restore();child.show();child.focus();return true}
        const frame=parent.getBounds(),area=screen.getDisplayMatching(frame).workArea;
        const width=Math.min(630,area.width),height=Math.min(850,area.height);
        const win=new BrowserWindow({title:'声迹 · 证据窗口',show:false,width,height,minWidth:460,minHeight:540,
            x:area.x+area.width-width,y:area.y+Math.round((area.height-height)/2),autoHideMenuBar:true,
            webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,preload:path.join(__dirname,'pane.js')}});
        child=win;
        win.removeMenu();
        const wc=win.webContents;
        wc.setWindowOpenHandler(()=>({action:'deny'}));
        wc.on('will-navigate',e=>e.preventDefault());
        wc.on('page-title-updated',e=>e.preventDefault());
        wc.on('render-process-gone',()=>{if(!win.isDestroyed())win.destroy()});
        win.once('ready-to-show',()=>{if(!win.isDestroyed())win.show()});
        win.once('closed',()=>{if(child===win){child=undefined;notify(false)}});
        void win.loadFile(html).catch(()=>{if(!win.isDestroyed())win.destroy()});
        notify(true);return true;
    }
    ipcMain.on('pane:action',(ev,kind,id,p)=>{
        if(!child||ev.sender!==child.webContents||ev.senderFrame!==ev.sender.mainFrame||ev.senderFrame?.url!==local)return;
        if(kind==='ready')update(true);
        else if(id===data?.id){
            if(kind==='focus'&&valid(p)){move(id,p);notify(true)}
            if(kind==='dock')child.close();
        }
    });
    parent.once('closed',close);
    return {open,move,close,begin:()=>++generation,bind:(n:number,s:Snapshot)=>{if(n===generation)bind(s)},
        frame:(id:string,seq:number,status:string)=>{
            if(data&&id===data.id&&seq>data.lastSeq){data.lastSeq=seq;if(status!=='tool'&&status!=='start')data.status=status as Snapshot['status'];
                if(child&&!pending)pending=setTimeout(()=>{pending=undefined;update()},80)}
        }};
}
