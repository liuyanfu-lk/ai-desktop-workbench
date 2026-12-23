import {contextBridge,ipcRenderer} from 'electron';
contextBridge.exposeInMainWorld('pane',{
    listen:(fn:(data:unknown)=>void)=>{
        const cb=(_:unknown,data:unknown)=>fn(data);
        ipcRenderer.on('pane:view',cb);
        ipcRenderer.send('pane:action','ready');
        return ()=>ipcRenderer.removeListener('pane:view',cb);
    },
    select:(id:string,p:unknown)=>ipcRenderer.send('pane:action','focus',id,p),
    dock:(id:string)=>ipcRenderer.send('pane:action','dock',id)
});