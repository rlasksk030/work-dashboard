const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dashApp', {
  isDesktop: true,
  account: ipcRenderer.sendSync('school:state'),
  login: restore => ipcRenderer.invoke('school:login', restore === true),
  desktopSettings: () => ipcRenderer.invoke('school:desktop-settings'),
  cancelLogin: () => ipcRenderer.send('school:cancel'),
  logout: () => ipcRenderer.invoke('school:logout'),
  neis: refresh => ipcRenderer.invoke('school:neis',refresh===true),
  notify: count => ipcRenderer.invoke('school:notify',count),
  onBell: cb => ipcRenderer.on('school:bell',()=>cb()),
  team: (op,input) => ipcRenderer.invoke('school:team',op,input),
  onTeamChange: cb => ipcRenderer.on('school:changed',()=>cb()),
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
