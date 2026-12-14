const { app, BrowserWindow, protocol, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const SCHEME = 'app';
const SRC_DIR = path.join(__dirname, '..', 'src');

let mainWindow = null;

// ---------- 自定义协议：让页面以标准安全源加载，允许 Web Worker（OCR） ----------
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

function registerProtocol() {
  protocol.handle(SCHEME, (request) => {
    try {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const file = path.normalize(path.join(SRC_DIR, rel));
      if (!file.startsWith(SRC_DIR)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    } catch (e) {
      return new Response('Not Found', { status: 404 });
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: '差旅报销助手',
    backgroundColor: '#f3f5f8',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.loadURL(`${SCHEME}://bundle/index.html` + (process.env.TEA_DEMO ? '#demo' : ''));
  if (process.env.TEA_SHOT || process.env.TEA_OCR || process.env.TEA_FILE) {
    mainWindow.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, Number(process.env.TEA_SHOT_WAIT || 3500)));
      if (process.env.TEA_OCR || process.env.TEA_FILE) {
        try {
          if (process.env.TEA_FILE) { for (const p of process.env.TEA_FILE.split(',')) { const b64 = fs.readFileSync(p).toString('base64'); const res = await mainWindow.webContents.executeJavaScript(`window.__testFile(${JSON.stringify(require('path').basename(p))}, ${JSON.stringify(b64)})`, true); fs.writeFileSync(p + '.out.json', JSON.stringify(res, null, 2)); } }
        for (const p of (process.env.TEA_OCR || '').split(',').filter(Boolean)) { const res = await mainWindow.webContents.executeJavaScript(`window.__testOcr(${fs.readFileSync(p, 'utf8')}, ${process.env.TEA_MERGE ? 'true' : 'false'})`, true); fs.writeFileSync(p + '.out.json', JSON.stringify(res, null, 2)); }
        } catch (e) { console.error('TEA_OCR failed', e); }
      }
      if (process.env.TEA_SHOT) {
      const img = await mainWindow.webContents.capturePage();
      fs.writeFileSync(process.env.TEA_SHOT, img.toPNG());
      if (process.env.TEA_PDF) {
        try {
          const docs = JSON.parse(await mainWindow.webContents.executeJavaScript('window.__docsJson()'));
          if (docs.error) throw new Error(docs.error);
          for (const d of docs) { const pdf = await renderHtmlToPdf(d.html, { landscape: d.o === 'landscape' }); fs.writeFileSync(`${process.env.TEA_PDF}/${d.id}.pdf`, pdf); }
        } catch (e) { console.error('TEA_PDF failed', e); }
      }
      }
      if (!process.env.TEA_KEEP) app.quit();
    });
  }
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------- 文档窗口：预览 / 打印 / 导出 PDF ----------
const docWindows = new Set();

async function renderHtmlToPdf(html, { landscape = false } = {}) {
  const tmpFile = path.join(app.getPath('temp'), `tea-pdf-${Date.now()}.html`);
  fs.writeFileSync(tmpFile, html, 'utf-8');
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { offscreen: false } });
  try {
    await win.loadFile(tmpFile);
    await new Promise((r) => setTimeout(r, 400));
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      landscape,
      printBackground: true,
      margins: { top: 0.5, bottom: 0.5, left: 0.4, right: 0.4 },
      preferCSSPageSize: true,
    });
    return pdf;
  } finally {
    win.destroy();
    try { fs.unlinkSync(tmpFile); } catch (e) { /* ignore */ }
  }
}

function openDocWindow(html, { landscape = false, title = '文档预览' } = {}) {
  const toolbar = `<div id="tb" style="position:fixed;right:16px;top:12px;z-index:9;display:flex;gap:8px;font:13px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif">
    <button onclick="docWin.print()" style="padding:6px 12px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;cursor:pointer">🖨 打印</button>
    <button onclick="docWin.exportPdf(document.documentElement.outerHTML,'${landscape ? 'landscape' : 'portrait'}',${JSON.stringify(title)}.pdf)" style="padding:6px 12px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;cursor:pointer">⬇ 导出 PDF</button>
    <style>@media print{#tb{display:none}} body{background:#e9edf2}</style></div>`;
  const tmpFile = path.join(app.getPath('temp'), `tea-view-${Date.now()}.html`);
  fs.writeFileSync(tmpFile, html.replace('</body>', toolbar + '</body>'), 'utf-8');
  const win = new BrowserWindow({
    width: 1200,
    height: 920,
    title,
    backgroundColor: '#e9edf2',
    parent: mainWindow || undefined,
    modal: false,
    webPreferences: { preload: path.join(__dirname, 'docPreload.js'), contextIsolation: true, nodeIntegration: false },
  });
  docWindows.add(win);
  win.on('closed', () => { docWindows.delete(win); try { fs.unlinkSync(tmpFile); } catch (e) { /* ignore */ } });
  win.loadFile(tmpFile);
  return win;
}

ipcMain.handle('doc:preview', (_e, html, orientation, title) => {
  const win = openDocWindow(html, { landscape: orientation === 'landscape', title });
  win.show();
  return true;
});

ipcMain.handle('doc:print', async (_e, html, orientation) => {
  const win = openDocWindow(html, { landscape: orientation === 'landscape' });
  await new Promise((resolve) => {
    win.webContents.once('did-finish-load', resolve);
  });
  win.show();
  win.webContents.print({ silent: false, printBackground: true }, () => {});
  return true;
});

ipcMain.handle('doc:toPdf', async (_e, html, orientation, defaultName) => {
  const pdf = await renderHtmlToPdf(html, { landscape: orientation === 'landscape' });
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(app.getPath('documents'), defaultName || '差旅报销单据.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, pdf);
  return filePath;
});

ipcMain.handle('doc:printInWindow', (event) => {
  const wc = event.sender;
  wc.print({ silent: false, printBackground: true }, () => {});
});

ipcMain.handle('doc:exportInWindow', async (event, html, orientation, defaultName) => {
  const pdf = await renderHtmlToPdf(html, { landscape: orientation === 'landscape' });
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(app.getPath('documents'), defaultName || '差旅报销单据.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, pdf);
  return filePath;
});

ipcMain.handle('doc:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.close();
});

// ---------- 文件 ----------
ipcMain.handle('file:pick', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '票据与文件', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff', 'docx', 'doc', 'txt'] },
    ],
  });
  if (canceled) return [];
  return filePaths;
});

ipcMain.handle('file:read', async (_e, filePath) => {
  const buf = fs.readFileSync(filePath);
  return buf.toString('base64');
});

ipcMain.handle('shell:showItem', (_e, p) => {
  if (p) shell.showItemInFolder(p);
});

ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, documents: app.getPath('documents') }));

app.whenReady().then(() => {
  registerProtocol();
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
