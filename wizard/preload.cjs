'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('schoolWizard',{
 run:(mode,values)=>ipcRenderer.invoke('setup:run',mode,values),
 cancel:()=>ipcRenderer.send('setup:cancel'),
 link:key=>ipcRenderer.invoke('setup:link',key),
 onProgress:fn=>ipcRenderer.on('setup:progress',(_,value)=>fn(value))
});
