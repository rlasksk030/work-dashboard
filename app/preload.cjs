const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dashApp', {
  isDesktop: true,
  version: () => ipcRenderer.invoke('update:state').then(s => s.currentVersion),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openFolder: p => ipcRenderer.invoke('dash:open-folder', p),
  openAI: url => ipcRenderer.invoke('dash:open-ai', url),
  saveFile: (name, text) => ipcRenderer.invoke('dash:save-file', name, text),
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s))
});
