import { contextBridge, ipcRenderer } from 'electron'

// 最小暴露面：只给渲染进程信息查询，不暴露 Node / ipcRenderer
contextBridge.exposeInMainWorld('workbench', {
  getInfo: () => ipcRenderer.invoke('app:info'),
})
