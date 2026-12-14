const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('docWin', {
  print: () => ipcRenderer.invoke('doc:printInWindow'),
  exportPdf: (orientation, name) => ipcRenderer.invoke('doc:exportCurrentWindow', orientation, name),
  close: () => ipcRenderer.invoke('doc:close'),
});
