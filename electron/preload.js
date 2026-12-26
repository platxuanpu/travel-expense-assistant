const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  pickFiles: () => ipcRenderer.invoke('file:pick'),
  pickFolder: () => ipcRenderer.invoke('file:pickFolder'),
  expandPaths: (paths) => ipcRenderer.invoke('file:expandPaths', paths),
  filePath: (file) => {
    try { return webUtils.getPathForFile(file) || ''; } catch { return ''; }
  },
  readFile: (p) => ipcRenderer.invoke('file:read', p),
  extractDocText: (b64, name) => ipcRenderer.invoke('file:extractDoc', b64, name),

  preview: (html, orientation, title, exportName) => ipcRenderer.invoke('doc:preview', html, orientation, title, exportName),
  print: (html, orientation, title) => ipcRenderer.invoke('doc:print', html, orientation, title),
  toPdf: (html, orientation, name) => ipcRenderer.invoke('doc:toPdf', html, orientation, name),
  exportBatch: (docs, folderSuggestion, originalExports) => ipcRenderer.invoke('doc:exportBatch', docs, folderSuggestion, originalExports),

  showItem: (p) => ipcRenderer.invoke('shell:showItem', p),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  info: () => ipcRenderer.invoke('app:info'),

  // 草稿与历史记录本地持久化（含原票二进制主进程托管、草稿回收与跨单全局查重）
  loadDraft: () => ipcRenderer.invoke('records:loadDraft'),
  saveDraft: (payload) => ipcRenderer.invoke('records:saveDraft', payload),
  saveDraftFile: (fileId, dataUrl) => ipcRenderer.invoke('records:saveDraftFile', fileId, dataUrl),
  loadDraftFile: (fileId) => ipcRenderer.invoke('records:loadDraftFile', fileId),
  saveDraftRaw: (rawFileId, b64) => ipcRenderer.invoke('records:saveDraftRaw', rawFileId, b64),
  loadDraftRaw: (rawFileId) => ipcRenderer.invoke('records:loadDraftRaw', rawFileId),
  gcDraftFiles: (activeIds) => ipcRenderer.invoke('records:gcDraftFiles', activeIds),
  clearDraftFiles: () => ipcRenderer.invoke('records:clearDraftFiles'),
  listRecords: () => ipcRenderer.invoke('records:list'),
  saveRecord: (record, attachments) => ipcRenderer.invoke('records:save', record, attachments),
  loadRecord: (id) => ipcRenderer.invoke('records:load', id),
  deleteRecord: (id) => ipcRenderer.invoke('records:delete', id),
  getClaimedFingerprints: () => ipcRenderer.invoke('records:getClaimedFingerprints'),
  clearAllData: () => ipcRenderer.invoke('records:clearAll'),

  // 原生菜单动作监听
  onMenuAction: (cb) => {
    const handler = (_e, action) => cb(action);
    ipcRenderer.on('menu:action', handler);
    return () => ipcRenderer.removeListener('menu:action', handler);
  },
});
