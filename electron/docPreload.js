const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('docWin', {
  print: () => ipcRenderer.invoke('doc:printInWindow'),
  exportPdf: (html, opts, name) => ipcRenderer.invoke('doc:exportInWindow', html, opts, name),
  close: () => ipcRenderer.invoke('doc:close'),
});
