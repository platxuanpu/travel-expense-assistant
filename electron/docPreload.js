const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('docWin', {
  print: (orientation) => ipcRenderer.invoke('doc:printInWindow', orientation),
  exportPdf: (orientation, name) => ipcRenderer.invoke('doc:exportCurrentWindow', orientation, name),
  close: () => ipcRenderer.invoke('doc:close'),
});

// 无内联脚本绑定预览窗工具栏按钮，消除 inline onclick 依赖
window.addEventListener('DOMContentLoaded', () => {
  const btnPrint = document.getElementById('teaBtnPrint');
  if (btnPrint) {
    btnPrint.addEventListener('click', () => {
      const orientation = btnPrint.dataset.orientation || 'portrait';
      ipcRenderer.invoke('doc:printInWindow', orientation);
    });
  }
  const btnExport = document.getElementById('teaBtnExport');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      const orientation = btnExport.dataset.orientation || 'portrait';
      const filename = btnExport.dataset.filename || '差旅报销单据.pdf';
      ipcRenderer.invoke('doc:exportCurrentWindow', orientation, filename);
    });
  }
});
