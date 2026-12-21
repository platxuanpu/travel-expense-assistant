const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('docWin', {
  print: (orientation) => ipcRenderer.invoke('doc:printInWindow', orientation),
  exportPdf: (orientation, name) => ipcRenderer.invoke('doc:exportCurrentWindow', orientation, name),
  close: () => ipcRenderer.invoke('doc:close'),
});

// 无内联脚本绑定预览窗工具栏按钮与全貌自适应缩放，消除 inline onclick 依赖
window.addEventListener('DOMContentLoaded', () => {
  const wrap = document.getElementById('teaDocWrap');
  const stage = document.getElementById('teaDocStage');
  const zoomVal = document.getElementById('teaZoomVal');
  const btnOut = document.getElementById('teaBtnZoomOut');
  const btnIn = document.getElementById('teaBtnZoomIn');
  const btnFit = document.getElementById('teaBtnZoomFit');

  let zoomMode = 'fit';
  let curScale = 1;

  const computeFitScale = () => {
    const pageW = Number(document.body.dataset.pageW) || 794;
    const pageH = Number(document.body.dataset.pageH) || 1123;
    const availW = Math.max(320, window.innerWidth - 40);
    const availH = Math.max(320, window.innerHeight - 88);
    return Math.max(0.3, Math.min(availW / pageW, availH / pageH, 1));
  };

  const applyScale = (scale) => {
    if (!wrap || !stage) return;
    curScale = Math.max(0.3, Math.min(2.2, scale));
    const pageW = Number(document.body.dataset.pageW) || 794;
    stage.style.transform = `scale(${curScale})`;
    wrap.style.width = `${Math.ceil(pageW * curScale)}px`;
    const naturalH = stage.scrollHeight || Number(document.body.dataset.pageH) || 1123;
    wrap.style.height = `${Math.ceil(naturalH * curScale)}px`;
    if (zoomVal) zoomVal.textContent = `${Math.round(curScale * 100)}%`;
  };

  const syncFit = () => {
    if (zoomMode === 'fit') applyScale(computeFitScale());
    else applyScale(curScale);
  };

  if (btnOut) {
    btnOut.addEventListener('click', () => {
      zoomMode = 'manual';
      applyScale(Math.round((curScale - 0.1) * 10) / 10);
    });
  }
  if (btnIn) {
    btnIn.addEventListener('click', () => {
      zoomMode = 'manual';
      applyScale(Math.round((curScale + 0.1) * 10) / 10);
    });
  }
  if (btnFit) {
    btnFit.addEventListener('click', () => {
      zoomMode = 'fit';
      applyScale(computeFitScale());
    });
  }
  window.addEventListener('resize', () => {
    if (zoomMode === 'fit') applyScale(computeFitScale());
  });
  // 等待字体与排版稳定后计算精确初始全貌缩放
  syncFit();
  window.addEventListener('load', syncFit);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncFit);
  }
  setTimeout(syncFit, 120);

  let toastTimer = null;
  const showPopToast = (msg, outPath = '') => {
    const box = document.getElementById('teaToast');
    if (!box) return;
    box.innerHTML = '';
    const sp = document.createElement('span');
    sp.textContent = msg;
    box.appendChild(sp);
    if (outPath) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '打开所在文件夹';
      b.addEventListener('click', () => {
        box.style.display = 'none';
        ipcRenderer.invoke('shell:showItem', outPath);
      });
      box.appendChild(b);
    }
    box.style.display = 'flex';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.style.display = 'none'; }, 5500);
  };

  const btnPrint = document.getElementById('teaBtnPrint');
  if (btnPrint) {
    btnPrint.addEventListener('click', () => {
      const orientation = btnPrint.dataset.orientation || 'portrait';
      ipcRenderer.invoke('doc:printInWindow', orientation);
    });
  }
  const btnExport = document.getElementById('teaBtnExport');
  if (btnExport) {
    btnExport.addEventListener('click', async () => {
      const orientation = btnExport.dataset.orientation || 'portrait';
      const filename = btnExport.dataset.filename || '差旅报销单据.pdf';
      const outPath = await ipcRenderer.invoke('doc:exportCurrentWindow', orientation, filename);
      if (outPath) {
        showPopToast(`已导出 PDF：${filename}`, outPath);
      }
    });
  }
});
