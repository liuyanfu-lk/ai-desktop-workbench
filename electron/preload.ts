import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Desktop } from './shared';
const call = (name: string, ...args: unknown[]) => ipcRenderer.invoke('trace:' + name, ...args);
const api: Desktop = {
    health:()=>call('health'),saveHealth:()=>call('saveHealth'),recover:()=>call('recover'),
    detach:(id,p)=>call('detach',id,p),position:(id,p)=>call('position',id,p),dock:()=>call('dock'),
    model:()=>call('model'),chat:id=>call('chat',id),ask:(id,k,q)=>call('ask',id,k,q),
    stopChat:(id,k)=>call('stopChat',id,k),clearChat:id=>call('clearChat',id),
    history: () => call('history'), inspect: id => call('inspect', id), prepare: (mode, t) => call('prepare', mode, t),
    drop: (files, t) => call('drop', files.map(f => webUtils.getPathForFile(f)), t),
    remove: (t, i) => call('remove', t, i), forget: t => call('forget', t),
    run: (t, k) => call('run', t, k), retry: (id, k) => call('retry', id, k), cancel: id => call('cancel', id),
    discard: id => call('discard', id), report: id => call('report', id), save: id => call('save', id),
    watch: (id, seq) => call('watch', id, seq),
    listen: fn => { const h = (_: unknown, e: any) => fn(e); ipcRenderer.on('trace:event', h); return () => { ipcRenderer.removeListener('trace:event', h); }; }
};
contextBridge.exposeInMainWorld('trace', api);
