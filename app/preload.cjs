const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dashApp', {
  isDesktop: true,
  account: ipcRenderer.sendSync('school:state'),
  login: restore => ipcRenderer.invoke('school:login', restore === true),
  cancelLogin: () => ipcRenderer.send('school:cancel'),
  logout: () => ipcRenderer.invoke('school:logout'),
  sheets: (op, input) => ipcRenderer.invoke('school:sheets', op, input),
  roles: (op, target, expected) => ipcRenderer.invoke('school:roles', op, target, expected),
  lock: (op, row) => ipcRenderer.invoke('school:lock', op, row),
  version: () => ipcRenderer.invoke('update:state').then(s => s.currentVersion),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openFolder: p => ipcRenderer.invoke('dash:open-folder', p),
  openAI: url => ipcRenderer.invoke('dash:open-ai', url),
  saveFile: (name, text) => ipcRenderer.invoke('dash:save-file', name, text),
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s))
});
