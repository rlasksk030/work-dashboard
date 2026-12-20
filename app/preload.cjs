const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dashApp', {
  isDesktop: true,
  version: () => ipcRenderer.invoke('update:state').then(s => s.currentVersion),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openFolder: p => ipcRenderer.invoke('dash:open-folder', p),
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s))
});
