const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  pickFiles: () => ipcRenderer.invoke('file:pick'),
  filePath: (file) => webUtils.getPathForFile(file),
  readFile: (p) => ipcRenderer.invoke('file:read', p),
  preview: (html, opts) => ipcRenderer.invoke('doc:preview', html, opts),
  print: (html, opts) => ipcRenderer.invoke('doc:print', html, opts),
  toPdf: (html, opts, name) => ipcRenderer.invoke('doc:toPdf', html, opts, name),
  showItem: (p) => ipcRenderer.invoke('shell:showItem', p),
  info: () => ipcRenderer.invoke('app:info'),
});
