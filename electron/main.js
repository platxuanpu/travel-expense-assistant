const { app, BrowserWindow, Menu, protocol, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const APP_NAME = '黔东南理工差旅报销助手';
const APP_ORG = '教育技术与信息中心';
const PKG_VERSION = require('../package.json').version;
const SCHEME = 'app';
const SRC_DIR = path.resolve(path.join(__dirname, '..', 'src'));

app.setName(APP_NAME);

let mainWindow = null;

// ---------- 自定义协议：让页面以标准安全源加载，允许 Web Worker（OCR / PDF.js） ----------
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
      const file = path.resolve(path.join(SRC_DIR, rel));
      const relative = path.relative(SRC_DIR, file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return new Response('Forbidden', { status: 403 });
      }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(file).toString());
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

// ---------- 本地持久化目录（草稿与历史报销记录） ----------
function getRecordsDir() {
  const dir = path.join(app.getPath('userData'), 'records');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function atomicWriteJson(filePath, data) {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

function safeId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function sanitizeFilename(name) {
  return String(name || '未命名')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100) || '未命名';
}

// ---------- 原生应用菜单（macOS / Windows 一致体验） ----------
function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send('menu:action', action);
  }
}

function showAboutDialog() {
  dialog.showMessageBox(mainWindow || undefined, {
    type: 'info',
    title: `关于 ${APP_NAME}`,
    message: `${APP_NAME} v${PKG_VERSION}`,
    detail: [
      `技术开发：${APP_ORG}`,
      '政策依据：《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号）及学院财务报账管理规定',
      '隐私承诺：票据解析、文字识别（OCR）与单据生成均在本地离线完成，绝不上传任何个人票据与隐私信息。',
    ].join('\n\n'),
    buttons: ['确定'],
  });
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{
      label: APP_NAME,
      submenu: [
        { label: `关于 ${APP_NAME}`, click: showAboutDialog },
        { type: 'separator' },
        { label: '隐藏', role: 'hide' },
        { label: '隐藏其他', role: 'hideOthers' },
        { label: '全部显示', role: 'unhide' },
        { type: 'separator' },
        { label: `退出 ${APP_NAME}`, role: 'quit' },
      ],
    }] : []),
    {
      label: '文件',
      submenu: [
        { label: '添加票据文件…', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open-files') },
        { label: '新建报销单', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new-trip') },
        { type: 'separator' },
        { label: '保存到历史记录', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save-record') },
        { label: '打开历史记录', accelerator: 'CmdOrCtrl+H', click: () => sendMenuAction('open-history') },
        { type: 'separator' },
        { label: '打印全部单据', accelerator: 'CmdOrCtrl+P', click: () => sendMenuAction('print-all') },
        { label: '批量导出 PDF…', accelerator: 'CmdOrCtrl+Shift+E', click: () => sendMenuAction('export-all') },
        ...(!isMac ? [{ type: 'separator' }, { label: '退出', role: 'quit' }] : []),
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销（表单状态）', accelerator: 'CmdOrCtrl+Shift+Z', click: () => sendMenuAction('undo') },
        { type: 'separator' },
        { label: '撤销输入', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' },
        { type: 'separator' },
        { label: '切换全屏', role: 'togglefullscreen' },
        ...(!app.isPackaged ? [{ type: 'separator' }, { label: '开发者工具', role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '载入示例数据', click: () => sendMenuAction('load-demo') },
        { type: 'separator' },
        { label: `关于 ${APP_NAME}`, click: showAboutDialog },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- 主窗口 ----------
function createMainWindow() {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: APP_NAME,
    backgroundColor: '#f4f6f9',
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 15 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadURL(`${SCHEME}://bundle/index.html`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------- 文档窗口：预览 / 打印 / 导出 PDF ----------
const docWindows = new Set();
const docHtmlCache = new WeakMap();

async function waitPageReady(webContents) {
  try {
    await webContents.executeJavaScript(`(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const imgs = [...document.images].filter((i) => !i.complete);
      await Promise.all(imgs.map((i) => new Promise((res) => { i.onload = i.onerror = res; })));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`, true);
  } catch {
    await new Promise((r) => setTimeout(r, 300));
  }
}

function makeTempHtml(prefix, html) {
  const tmpFile = path.join(app.getPath('temp'), `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.html`);
  fs.writeFileSync(tmpFile, html, 'utf-8');
  return tmpFile;
}

async function renderHtmlToPdf(html, { landscape = false } = {}) {
  const tmpFile = makeTempHtml('tea-pdf', html);
  const win = new BrowserWindow({
    show: false,
    width: landscape ? 1200 : 900,
    height: landscape ? 900 : 1200,
    webPreferences: { offscreen: false, nodeIntegration: false, contextIsolation: true },
  });
  try {
    await win.loadFile(tmpFile);
    await waitPageReady(win.webContents);
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      landscape,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      preferCSSPageSize: true,
    });
    return pdf;
  } finally {
    if (!win.isDestroyed()) win.destroy();
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}

function openDocWindow(html, { landscape = false, title = '文档预览' } = {}) {
  const safeTitle = String(title || '文档预览');
  const exportName = sanitizeFilename(safeTitle) + '.pdf';
  const toolbar = `<div id="tb" style="position:fixed;right:18px;top:14px;z-index:99;display:flex;gap:8px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,.94);box-shadow:0 4px 16px rgba(15,23,42,.14);border:1px solid #d7dfe8;font:13px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif">
    <button onclick="docWin.print()" style="padding:6px 14px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;color:#1e293b;cursor:pointer;font-weight:500">打印</button>
    <button onclick="docWin.exportPdf(${JSON.stringify(landscape ? 'landscape' : 'portrait')},${JSON.stringify(exportName)})" style="padding:6px 14px;border-radius:6px;border:1px solid #1f5f99;background:#1f5f99;color:#fff;cursor:pointer;font-weight:500">导出 PDF</button>
    <style>@media print{#tb{display:none!important}} body{background:#e9edf2;margin:0;padding:24px 0}</style></div>`;
  const tmpFile = makeTempHtml('tea-view', html.replace('</body>', toolbar + '</body>'));
  const win = new BrowserWindow({
    width: landscape ? 1240 : 980,
    height: 900,
    title: `${safeTitle} - ${APP_NAME}`,
    backgroundColor: '#e9edf2',
    parent: mainWindow || undefined,
    modal: false,
    webPreferences: { preload: path.join(__dirname, 'docPreload.js'), contextIsolation: true, nodeIntegration: false },
  });
  docWindows.add(win);
  docHtmlCache.set(win.webContents, html);
  win.on('closed', () => {
    docWindows.delete(win);
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  });
  win.loadFile(tmpFile);
  return win;
}

ipcMain.handle('doc:preview', (_e, html, orientation, title) => {
  const win = openDocWindow(html, { landscape: orientation === 'landscape', title: title || '单据预览' });
  win.show();
  return true;
});

ipcMain.handle('doc:print', async (_e, html, orientation) => {
  const landscape = orientation === 'landscape';
  const tmpFile = makeTempHtml('tea-print', html);
  const win = new BrowserWindow({
    show: false,
    width: landscape ? 1200 : 900,
    height: landscape ? 900 : 1200,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  try {
    await win.loadFile(tmpFile);
    await waitPageReady(win.webContents);
    const printed = await new Promise((resolve) => {
      win.webContents.print({ silent: false, printBackground: true, landscape }, (success, failureReason) => {
        resolve({ success, reason: failureReason || '' });
      });
    });
    return printed;
  } finally {
    if (!win.isDestroyed()) win.destroy();
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
});

ipcMain.handle('doc:toPdf', async (_e, html, orientation, defaultName) => {
  const safeName = sanitizeFilename(defaultName || '差旅报销单据.pdf');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow || undefined, {
    defaultPath: path.join(app.getPath('documents'), safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`),
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return null;
  const pdf = await renderHtmlToPdf(html, { landscape: orientation === 'landscape' });
  fs.writeFileSync(filePath, pdf);
  return filePath;
});

ipcMain.handle('doc:exportBatch', async (_e, docs, folderSuggestion) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow || undefined, {
    title: '选择导出 PDF 的保存文件夹',
    defaultPath: app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: '导出到此文件夹',
  });
  if (canceled || !filePaths || !filePaths.length) return null;
  const baseDir = filePaths[0];
  const subName = sanitizeFilename(folderSuggestion || '差旅报销单据');
  const targetDir = path.join(baseDir, subName);
  fs.mkdirSync(targetDir, { recursive: true });

  const exported = [];
  for (const d of docs || []) {
    const pdf = await renderHtmlToPdf(d.html, { landscape: d.orientation === 'landscape' });
    const fileName = sanitizeFilename(d.fileName || `${d.name}.pdf`);
    const outPath = path.join(targetDir, fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
    fs.writeFileSync(outPath, pdf);
    exported.push(outPath);
  }
  return { dir: targetDir, files: exported };
});

ipcMain.handle('doc:printInWindow', (event) => {
  event.sender.print({ silent: false, printBackground: true }, () => {});
});

ipcMain.handle('doc:exportCurrentWindow', async (event, orientation, defaultName) => {
  const html = docHtmlCache.get(event.sender);
  if (!html) return null;
  const win = BrowserWindow.fromWebContents(event.sender);
  const safeName = sanitizeFilename(defaultName || '差旅报销单据.pdf');
  const { canceled, filePath } = await dialog.showSaveDialog(win || mainWindow || undefined, {
    defaultPath: path.join(app.getPath('documents'), safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`),
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return null;
  const pdf = await renderHtmlToPdf(html, { landscape: orientation === 'landscape' });
  fs.writeFileSync(filePath, pdf);
  return filePath;
});

ipcMain.handle('doc:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.close();
});

// ---------- 文件与旧版 .doc 文本提取 ----------
ipcMain.handle('file:pick', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow || undefined, {
    title: '选择票据与出差文件',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: '全部支持的文件',
        extensions: ['pdf', 'ofd', 'zip', 'jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff', 'docx', 'doc', 'xlsx', 'txt'],
      },
      { name: '电子发票与压缩包', extensions: ['pdf', 'ofd', 'zip'] },
      { name: '图片与截图', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff'] },
      { name: '通知与文档', extensions: ['docx', 'doc', 'xlsx', 'txt'] },
    ],
  });
  if (canceled) return [];
  return filePaths;
});

ipcMain.handle('file:read', async (_e, filePath) => {
  const buf = fs.readFileSync(filePath);
  return buf.toString('base64');
});

ipcMain.handle('file:extractDoc', async (_e, b64, name) => {
  const buf = Buffer.from(b64, 'base64');
  // 1) macOS 上优先用系统自带 textutil 离线提取 .doc 纯文本
  if (process.platform === 'darwin') {
    const tmpFile = path.join(app.getPath('temp'), `tea-doc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.doc`);
    try {
      fs.writeFileSync(tmpFile, buf);
      const text = await new Promise((resolve, reject) => {
        execFile('/usr/bin/textutil', ['-convert', 'txt', '-stdout', tmpFile], { maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout || '');
        });
      });
      if (text && text.trim().length > 10) return { ok: true, text };
    } catch {
      // 回退到跨平台二进制 UTF-16LE/GBK 可读文本抽取
    } finally {
      try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
    }
  }
  // 2) 跨平台兜底：从 Word 97-2003 二进制流中提取连续 UTF-16LE 中文与 ASCII 文本段
  try {
    const u16 = buf.toString('utf16le');
    const chunks = u16.match(/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef0-9A-Za-z\-/:：，。、（ ）()《》【】\s]{6,}/g) || [];
    const cleaned = chunks
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => /[\u4e00-\u9fa5]{2,}/.test(s) && !/Microsoft Word|Normal\.dot|Times New Roman|Root Entry/i.test(s));
    if (cleaned.length) {
      return { ok: true, text: cleaned.join('\n') };
    }
  } catch { /* ignore */ }
  return { ok: false, text: '', error: `老版 Word 文件（${name}）暂无法在当前系统直接解析，建议另存为 .docx 或 PDF 后拖入` };
});

// ---------- 草稿与历史报销记录持久化 ----------
ipcMain.handle('records:loadDraft', () => {
  try {
    const draftPath = path.join(getRecordsDir(), 'draft.json');
    if (!fs.existsSync(draftPath)) return null;
    return JSON.parse(fs.readFileSync(draftPath, 'utf-8'));
  } catch {
    return null;
  }
});

ipcMain.handle('records:saveDraft', (_e, payload) => {
  try {
    const draftPath = path.join(getRecordsDir(), 'draft.json');
    atomicWriteJson(draftPath, { savedAt: new Date().toISOString(), data: payload });
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('records:list', () => {
  try {
    const indexPath = path.join(getRecordsDir(), 'index.json');
    if (!fs.existsSync(indexPath)) return [];
    const list = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    return Array.isArray(list) ? list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')) : [];
  } catch {
    return [];
  }
});

ipcMain.handle('records:save', (_e, record, attachments) => {
  const dir = getRecordsDir();
  const id = safeId(record.id) || `rec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const recDir = path.join(dir, id);
  const filesDir = path.join(recDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  // 持久化原始票据二进制，方便财务退单打开时仍可并排查看原票与拼版打印
  const storedFiles = {};
  if (Array.isArray(attachments)) {
    for (const att of attachments) {
      if (!att || !att.fileId || !att.b64) continue;
      const fname = `${safeId(att.fileId)}_${sanitizeFilename(att.name || 'file')}`;
      const dst = path.join(filesDir, fname);
      fs.writeFileSync(dst, Buffer.from(att.b64, 'base64'));
      storedFiles[att.fileId] = fname;
    }
  }

  const now = new Date().toISOString();
  const full = { ...record, id, updatedAt: now, storedFiles };
  atomicWriteJson(path.join(recDir, 'record.json'), full);

  const indexPath = path.join(dir, 'index.json');
  let index = [];
  try {
    if (fs.existsSync(indexPath)) index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  } catch { index = []; }
  const summary = {
    id,
    title: record.title || '未命名差旅单',
    travelers: record.state?.travelers || '',
    destination: record.state?.destination || '',
    start: record.state?.start || '',
    end: record.state?.end || '',
    total: record.total || 0,
    fileCount: (record.state?.files || []).length,
    updatedAt: now,
  };
  const pos = index.findIndex((x) => x.id === id);
  if (pos >= 0) index[pos] = summary;
  else index.unshift(summary);
  atomicWriteJson(indexPath, index);
  return summary;
});

ipcMain.handle('records:load', (_e, rawId) => {
  const id = safeId(rawId);
  if (!id) return null;
  const recDir = path.join(getRecordsDir(), id);
  const recPath = path.join(recDir, 'record.json');
  if (!fs.existsSync(recPath)) return null;
  const record = JSON.parse(fs.readFileSync(recPath, 'utf-8'));
  const attachments = {};
  const filesDir = path.join(recDir, 'files');
  for (const [fid, fname] of Object.entries(record.storedFiles || {})) {
    const p = path.join(filesDir, fname);
    if (fs.existsSync(p)) {
      attachments[fid] = fs.readFileSync(p).toString('base64');
    }
  }
  return { record, attachments };
});

ipcMain.handle('records:delete', (_e, rawId) => {
  const id = safeId(rawId);
  if (!id) return false;
  const dir = getRecordsDir();
  const recDir = path.join(dir, id);
  if (fs.existsSync(recDir)) fs.rmSync(recDir, { recursive: true, force: true });
  const indexPath = path.join(dir, 'index.json');
  if (fs.existsSync(indexPath)) {
    try {
      const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8')).filter((x) => x.id !== id);
      atomicWriteJson(indexPath, index);
    } catch { /* ignore */ }
  }
  return true;
});

// ---------- 系统工具 ----------
ipcMain.handle('shell:showItem', (_e, p) => {
  if (p) shell.showItemInFolder(p);
});

ipcMain.handle('shell:openPath', (_e, p) => {
  if (p) return shell.openPath(p);
  return '';
});

ipcMain.handle('app:info', () => ({
  name: APP_NAME,
  org: APP_ORG,
  version: PKG_VERSION,
  platform: process.platform,
  documents: app.getPath('documents'),
}));

// ---------- 生命周期 ----------
app.whenReady().then(() => {
  registerProtocol();
  buildAppMenu();
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
