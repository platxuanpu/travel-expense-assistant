const { app, BrowserWindow, Menu, protocol, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const APP_NAME = '出差报销助手';
const APP_TITLE = 'TripExpense Assistant（出差报销助手）';
const APP_PACKAGE = 'QDNPC-TripExpense';
const APP_ORG = '教育技术与信息中心';
const PKG_VERSION = require('../package.json').version;
const SCHEME = 'app';
const SRC_DIR = path.resolve(path.join(__dirname, '..', 'src'));
const TEMP_PREFIXES = ['tea-pdf-', 'tea-view-', 'tea-print-', 'tea-doc-'];

app.setName(APP_NAME);

let mainWindow = null;
// S-2 安全白名单：仅允许 file:read 读取用户通过系统文件对话框显式选择过的路径
const allowedReadPaths = new Set();

// ---------- S-7：启动与退出时自动清理历史残留临时文件 ----------
function cleanupStaleTempFiles() {
  try {
    const tmpDir = app.getPath('temp');
    for (const name of fs.readdirSync(tmpDir)) {
      if (TEMP_PREFIXES.some((p) => name.startsWith(p))) {
        try { fs.unlinkSync(path.join(tmpDir, name)); } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
}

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

const LEGACY_USERDATA_NAMES = ['黔东南理工差旅报销助手'];

function hasRecordsContent(recordsDir) {
  try {
    if (!fs.existsSync(recordsDir)) return false;
    return fs.readdirSync(recordsDir).some((n) => n && n !== '.DS_Store');
  } catch {
    return false;
  }
}

// 更名兼容：一次性将旧版 userData/records/ 安全拷贝至新目录（绝不删除旧目录；写标记防清空后死灰复燃）
function migrateLegacyRecordsIfNeeded() {
  try {
    const curUserData = path.resolve(app.getPath('userData'));
    const markerPath = path.join(curUserData, '.migrated-from-legacy.json');
    if (fs.existsSync(markerPath)) return;

    const appDataDir = app.getPath('appData');
    const curRecords = path.join(curUserData, 'records');
    fs.mkdirSync(curUserData, { recursive: true });

    let migratedFrom = '';
    if (!hasRecordsContent(curRecords)) {
      for (const oldName of LEGACY_USERDATA_NAMES) {
        const oldDir = path.resolve(path.join(appDataDir, oldName));
        if (oldDir === curUserData) continue;
        const oldRecords = path.join(oldDir, 'records');
        if (!hasRecordsContent(oldRecords)) continue;
        fs.cpSync(oldRecords, curRecords, { recursive: true, force: false, errorOnExist: false });
        migratedFrom = oldDir;
        break;
      }
    }

    atomicWriteJson(markerPath, {
      from: migratedFrom,
      migrated: Boolean(migratedFrom),
      at: new Date().toISOString(),
    });
  } catch {
    // 迁移失败绝不阻断正常启动，旧目录数据保持完好
  }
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
    message: `${APP_TITLE} v${PKG_VERSION}`,
    detail: [
      `软件名称：${APP_PACKAGE}`,
      `技术开发：${APP_ORG}`,
      '政策版本：QDNST-2024.46-v2.1（依据黔东南财行〔2024〕46号，2024-09-25生效）',
      '离线运行说明：应用不发起网络请求，OCR 模型与 PDF 字体资源均内置随应用本地加载；草稿与历史记录存放于本机应用数据目录，可在历史记录面板一键彻底清除。',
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
        { label: '添加文件夹…', accelerator: 'CmdOrCtrl+Shift+O', click: () => sendMenuAction('open-folder') },
        { label: '新建报销单', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new-trip') },
        { type: 'separator' },
        { label: '保存到历史记录', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save-record') },
        { label: '打开历史记录', accelerator: 'CmdOrCtrl+H', click: () => sendMenuAction('open-history') },
        { label: '清除全部本地草稿与历史…', click: () => sendMenuAction('clear-all-data') },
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

// ---------- 主窗口（开启 sandbox: true + will-navigate 严格锁定 app:// 协议） ----------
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
      sandbox: true,
    },
  });

  mainWindow.loadURL(`${SCHEME}://bundle/index.html`);

  // S-6：禁止主窗口被拖放或链接导航至非 app:// 协议地址
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${SCHEME}://bundle/`)) {
      event.preventDefault();
    }
  });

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
    webPreferences: { offscreen: false, nodeIntegration: false, contextIsolation: true, sandbox: true },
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

function escapeAttr(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function openDocWindow(html, { landscape = false, title = '文档预览', exportName = '' } = {}) {
  const safeTitle = String(title || '文档预览');
  const rawExport = String(exportName || '').trim() || `${safeTitle}.pdf`;
  const finalExportName = sanitizeFilename(rawExport.endsWith('.pdf') ? rawExport : `${rawExport}.pdf`);
  const orientation = landscape ? 'landscape' : 'portrait';
  const pageW = landscape ? 1123 : 794;
  const pageH = landscape ? 794 : 1123;
  const padCss = landscape ? 'padding:0' : 'padding:28px 24px';
  const toolbar = `<div id="tb" style="position:fixed;right:18px;top:14px;z-index:99;display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,.96);box-shadow:0 4px 16px rgba(15,23,42,.14);border:1px solid #d7dfe8;font:13px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif">
    <button id="teaBtnZoomOut" type="button" title="缩小预览" style="padding:5px 9px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;color:#1e293b;cursor:pointer;font-weight:600">－</button>
    <span id="teaZoomVal" style="min-width:44px;text-align:center;color:#334155;font-size:12px;font-variant-numeric:tabular-nums">全貌</span>
    <button id="teaBtnZoomIn" type="button" title="放大预览" style="padding:5px 9px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;color:#1e293b;cursor:pointer;font-weight:600">＋</button>
    <button id="teaBtnZoomFit" type="button" title="缩放至完整显示整页单据" style="padding:5px 10px;border-radius:6px;border:1px solid #c9d2dc;background:#f8fafc;color:#1e293b;cursor:pointer;font-size:12px">全貌</button>
    <span style="width:1px;height:18px;background:#e2e8f0;margin:0 2px"></span>
    <button id="teaBtnPrint" type="button" data-orientation="${orientation}" style="padding:5px 13px;border-radius:6px;border:1px solid #c9d2dc;background:#fff;color:#1e293b;cursor:pointer;font-weight:500">打印</button>
    <button id="teaBtnExport" type="button" data-orientation="${orientation}" data-filename="${escapeAttr(finalExportName)}" style="padding:5px 13px;border-radius:6px;border:1px solid #1f5f99;background:#1f5f99;color:#fff;cursor:pointer;font-weight:500">导出 PDF</button>
    <style>
      body{background:#e9edf2;margin:0;padding:58px 0 24px;overflow:auto}
      #teaDocWrap{position:relative;margin:0 auto;overflow:visible}
      #teaDocStage{width:${pageW}px;transform-origin:top left;display:flex;flex-direction:column;gap:20px}
      #teaDocStage .doc{width:${pageW}px;min-height:${pageH}px;background:#fff;box-shadow:0 2px 12px rgba(15,23,42,.16);${padCss};box-sizing:border-box}
      #teaToast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:120;background:#1e293b;color:#fff;padding:9px 16px;border-radius:8px;font:12.5px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.28);display:none;align-items:center;gap:10px}
      #teaToast button{background:rgba(255,255,255,.18);color:#fff;border:none;border-radius:5px;padding:3px 9px;font-size:12px;cursor:pointer}
      #teaToast button:hover{background:rgba(255,255,255,.28)}
      @media print{
        #tb,#teaToast{display:none!important}
        body{background:#fff!important;padding:0!important;margin:0!important;overflow:visible!important}
        #teaDocWrap{width:auto!important;height:auto!important;margin:0!important}
        #teaDocStage{transform:none!important;width:auto!important;gap:0!important;display:block!important}
        #teaDocStage .doc{width:auto!important;min-height:0!important;box-shadow:none!important;padding:0!important}
      }
    </style></div><div id="teaToast"></div>`;
  const wrappedHtml = html
    .replace('<body>', `<body data-page-w="${pageW}" data-page-h="${pageH}"><div id="teaDocWrap"><div id="teaDocStage">`)
    .replace('</body>', `</div></div>${toolbar}</body>`);
  const tmpFile = makeTempHtml('tea-view', wrappedHtml);
  const expectedUrl = pathToFileURL(tmpFile).toString();
  const win = new BrowserWindow({
    width: landscape ? 1240 : 980,
    height: 900,
    title: `${safeTitle} - ${APP_NAME}`,
    backgroundColor: '#e9edf2',
    parent: mainWindow || undefined,
    modal: false,
    webPreferences: { preload: path.join(__dirname, 'docPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== expectedUrl) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  docWindows.add(win);
  docHtmlCache.set(win.webContents, html);
  win.on('closed', () => {
    docWindows.delete(win);
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  });
  win.loadFile(tmpFile);
  return win;
}

ipcMain.handle('doc:preview', (_e, html, orientation, title, exportName) => {
  const win = openDocWindow(html, { landscape: orientation === 'landscape', title: title || '单据预览', exportName: exportName || '' });
  win.show();
  return true;
});

ipcMain.handle('doc:print', async (_e, html, orientation, title) => {
  const landscape = orientation === 'landscape';
  const tmpFile = makeTempHtml('tea-print', html);
  const win = new BrowserWindow({
    show: false,
    title: title || APP_NAME,
    width: landscape ? 1200 : 900,
    height: landscape ? 900 : 1200,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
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

function resolveManagedRawPath(item) {
  if (!item) return '';
  const recordsDir = getRecordsDir();
  if (item.rawFileId) {
    const p = path.join(recordsDir, 'draft_files', `${safeId(item.rawFileId)}.bin`);
    if (fs.existsSync(p)) return p;
  }
  if (item.sourceRecordId && item.storedFileName) {
    const p = path.join(recordsDir, safeId(item.sourceRecordId), 'files', path.basename(item.storedFileName));
    if (fs.existsSync(p)) return p;
  }
  return '';
}

ipcMain.handle('doc:exportBatch', async (_e, docs, folderSuggestion, originalExports) => {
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

  // Task C1：按明细顺序无损拷贝原票归档子目录（主进程直接字节拷贝，保留国家税务总局数字签章，零额外内存）
  const archivedOriginals = [];
  if (originalExports && Array.isArray(originalExports.items) && originalExports.items.length) {
    const origDir = path.join(targetDir, sanitizeFilename(originalExports.folderName || '原票规范归档'));
    fs.mkdirSync(origDir, { recursive: true });
    for (const item of originalExports.items) {
      if (!item || !item.targetName) continue;
      const safeTarget = sanitizeFilename(item.targetName);
      const subDir = item.subDir ? path.join(origDir, sanitizeFilename(item.subDir)) : origDir;
      fs.mkdirSync(subDir, { recursive: true });
      const dst = path.join(subDir, safeTarget);
      const srcPath = resolveManagedRawPath(item);
      if (srcPath) {
        fs.copyFileSync(srcPath, dst);
        archivedOriginals.push(dst);
      } else if (item.b64) {
        fs.writeFileSync(dst, Buffer.from(item.b64, 'base64'));
        archivedOriginals.push(dst);
      }
    }
    if (originalExports.manifestText) {
      fs.writeFileSync(path.join(origDir, '归档清单说明.txt'), originalExports.manifestText, 'utf-8');
    }
  }
  return { dir: targetDir, files: exported, archivedOriginals };
});

ipcMain.handle('doc:printInWindow', (event, orientation) => {
  const landscape = orientation === 'landscape';
  event.sender.print({ silent: false, printBackground: true, landscape }, () => {});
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

// ---------- 文件选择（白名单登记）与旧版 .doc 文本提取 ----------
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
  for (const p of filePaths) {
    allowedReadPaths.add(path.resolve(p));
  }
  return filePaths;
});

const SUPPORTED_WALK_EXT = /\.(pdf|ofd|zip|jpe?g|png|bmp|webp|tiff?|docx|doc|xlsx|txt)$/i;
const MAX_FOLDER_FILES = 200;

function walkDirectoryFiles(rootDir, out, baseRoot = rootDir) {
  if (out.length >= MAX_FOLDER_FILES) return;
  let entries = [];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (out.length >= MAX_FOLDER_FILES) break;
    if (!ent.name || ent.name.startsWith('.') || ent.name === '__MACOSX' || ent.name === 'Thumbs.db') continue;
    const full = path.join(rootDir, ent.name);
    if (ent.isDirectory()) {
      walkDirectoryFiles(full, out, baseRoot);
    } else if (ent.isFile() && SUPPORTED_WALK_EXT.test(ent.name)) {
      const resolved = path.resolve(full);
      allowedReadPaths.add(resolved);
      const relDir = path.relative(baseRoot, rootDir);
      out.push({ path: resolved, relDir: relDir && relDir !== '.' ? relDir : path.basename(baseRoot) });
    }
  }
}

ipcMain.handle('file:pickFolder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow || undefined, {
    title: '选择包含差旅票据与通知的文件夹',
    properties: ['openDirectory'],
    buttonLabel: '导入整个文件夹',
  });
  if (canceled || !filePaths || !filePaths.length) return [];
  const out = [];
  walkDirectoryFiles(filePaths[0], out, filePaths[0]);
  return out;
});

ipcMain.handle('file:expandPaths', async (_e, inputPaths) => {
  const out = [];
  for (const rawP of Array.isArray(inputPaths) ? inputPaths : []) {
    if (!rawP || out.length >= MAX_FOLDER_FILES) continue;
    const resolved = path.resolve(String(rawP));
    let st;
    try { st = fs.statSync(resolved); } catch { continue; }
    if (st.isDirectory()) {
      walkDirectoryFiles(resolved, out, resolved);
    } else if (st.isFile() && SUPPORTED_WALK_EXT.test(path.basename(resolved))) {
      allowedReadPaths.add(resolved);
      out.push({ path: resolved, relDir: '' });
    }
  }
  return out;
});

ipcMain.handle('file:read', async (_e, filePath) => {
  const resolved = path.resolve(String(filePath || ''));
  if (!allowedReadPaths.has(resolved)) {
    throw new Error('拒绝访问未经用户授权的文件路径');
  }
  const buf = fs.readFileSync(resolved);
  return buf.toString('base64');
});

// Task A3：macOS 优先调系统 textutil，失败或 Windows/Linux 统一走纯 JS OLE2/CFB 解析器（零 C++ 原生编译依赖）
let docBinaryMod = null;
ipcMain.handle('file:extractDoc', async (_e, b64, name) => {
  const buf = Buffer.from(b64, 'base64');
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
      // fall through to pure JS OLE2 extractor
    } finally {
      try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
    }
  }
  try {
    if (!docBinaryMod) {
      docBinaryMod = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'docBinary.js')).href);
    }
    const res = docBinaryMod.extractDocBinary(buf);
    if (res && res.ok && res.text && res.text.trim().length > 6) {
      return { ok: true, text: res.text, method: res.method };
    }
  } catch {
    // fall through
  }
  return {
    ok: false,
    text: '',
    error: `老版 Word 文件（${name}）未能读取有效文本，建议在 Word / WPS 中另存为 .docx 或 PDF 后再拖入`,
  };
});

// ---------- 草稿与历史报销记录持久化（含原票二进制主进程托管、垃圾回收与跨单全局查重） ----------
const PREVIEW_IMG_EXT_RE = /\.(png|jpg|jpeg|webp)$/i;
const MAX_RAW_DRAFT_BYTES = 15 * 1024 * 1024;
const CLAIMABLE_VOUCHER_KINDS = new Set(['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other']);

function getDraftFilesDir() {
  const dir = path.join(getRecordsDir(), 'draft_files');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

ipcMain.handle('records:saveDraftFile', (_e, rawFileId, dataUrl) => {
  try {
    const id = safeId(rawFileId);
    const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!id || !m) return false;
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const dir = getDraftFilesDir();
    // 仅清理同 id 旧预览图扩展名，绝不误删托管原票二进制 <id>.bin
    for (const old of fs.readdirSync(dir)) {
      if (old.startsWith(`${id}.`) && PREVIEW_IMG_EXT_RE.test(old)) {
        try { fs.unlinkSync(path.join(dir, old)); } catch { /* ignore */ }
      }
    }
    fs.writeFileSync(path.join(dir, `${id}.${ext}`), Buffer.from(m[2], 'base64'));
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('records:loadDraftFile', (_e, rawFileId) => {
  try {
    const id = safeId(rawFileId);
    if (!id) return '';
    const dir = path.join(getRecordsDir(), 'draft_files');
    if (!fs.existsSync(dir)) return '';
    const match = fs.readdirSync(dir).find((f) => f.startsWith(`${id}.`) && PREVIEW_IMG_EXT_RE.test(f));
    if (!match) return '';
    const ext = path.extname(match).slice(1).toLowerCase();
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const b64 = fs.readFileSync(path.join(dir, match)).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return '';
  }
});

ipcMain.handle('records:saveDraftRaw', (_e, rawFileId, b64) => {
  try {
    const id = safeId(rawFileId);
    if (!id || !b64) return { ok: false, size: 0 };
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > MAX_RAW_DRAFT_BYTES) return { ok: false, size: buf.length };
    const dir = getDraftFilesDir();
    fs.writeFileSync(path.join(dir, `${id}.bin`), buf);
    return { ok: true, size: buf.length };
  } catch {
    return { ok: false, size: 0 };
  }
});

ipcMain.handle('records:loadDraftRaw', (_e, rawFileId) => {
  try {
    const id = safeId(rawFileId);
    if (!id) return '';
    const p = path.join(getRecordsDir(), 'draft_files', `${id}.bin`);
    if (!fs.existsSync(p)) return '';
    return fs.readFileSync(p).toString('base64');
  } catch {
    return '';
  }
});

ipcMain.handle('records:gcDraftFiles', (_e, activeIds) => {
  try {
    const dir = path.join(getRecordsDir(), 'draft_files');
    if (!fs.existsSync(dir)) return 0;
    const keep = new Set((Array.isArray(activeIds) ? activeIds : []).map(safeId).filter(Boolean));
    let removed = 0;
    for (const f of fs.readdirSync(dir)) {
      const idPart = path.basename(f, path.extname(f));
      if (!keep.has(idPart)) {
        try {
          fs.unlinkSync(path.join(dir, f));
          removed += 1;
        } catch { /* ignore */ }
      }
    }
    return removed;
  } catch {
    return 0;
  }
});

ipcMain.handle('records:clearDraftFiles', () => {
  try {
    const dir = path.join(getRecordsDir(), 'draft_files');
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
});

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

  // 读取既有记录的 storedFiles，防止原地更新时丢失此前已保存的附件映射
  let prevStored = {};
  const recPath = path.join(recDir, 'record.json');
  try {
    if (fs.existsSync(recPath)) {
      const oldRec = JSON.parse(fs.readFileSync(recPath, 'utf-8'));
      if (oldRec && oldRec.storedFiles) prevStored = oldRec.storedFiles;
    }
  } catch { prevStored = {}; }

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

  // 主进程直接按原始文件字节拷贝（避免将大文件 rawB64 常驻渲染进程内存）
  for (const f of record.state?.files || []) {
    if (!f || !f.id || storedFiles[f.id]) continue;
    const rawKey = safeId(f.rawFileId || f.id);
    const fname = `${safeId(f.id)}_${sanitizeFilename(f.name || 'file')}`;
    const dst = path.join(filesDir, fname);
    const draftBin = path.join(dir, 'draft_files', `${rawKey}.bin`);
    if (fs.existsSync(draftBin)) {
      fs.copyFileSync(draftBin, dst);
      storedFiles[f.id] = fname;
      continue;
    }
    if (f.sourceRecordId && f.storedFileName) {
      const prevPath = path.join(dir, safeId(f.sourceRecordId), 'files', path.basename(f.storedFileName));
      if (fs.existsSync(prevPath)) {
        if (path.resolve(prevPath) !== path.resolve(dst)) fs.copyFileSync(prevPath, dst);
        storedFiles[f.id] = fname;
        continue;
      }
    }
    if (prevStored[f.id]) {
      const oldPath = path.join(filesDir, path.basename(prevStored[f.id]));
      if (fs.existsSync(oldPath)) storedFiles[f.id] = prevStored[f.id];
    }
  }

  // 为每条文件记录回写 sourceRecordId / storedFileName，便于后续编辑与归档导出
  const nextState = record.state
    ? {
        ...record.state,
        files: (record.state.files || []).map((f) => ({
          ...f,
          rawB64: '',
          sourceRecordId: storedFiles[f.id] ? id : (f.sourceRecordId || ''),
          storedFileName: storedFiles[f.id] || f.storedFileName || '',
        })),
      }
    : record.state;

  const now = new Date().toISOString();
  const reimbStatus = record.reimbStatus || nextState?.reimbStatus || 'pending';
  const full = { ...record, id, reimbStatus, state: nextState, updatedAt: now, storedFiles };
  atomicWriteJson(recPath, full);

  const indexPath = path.join(dir, 'index.json');
  let index = [];
  try {
    if (fs.existsSync(indexPath)) index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  } catch { index = []; }
  const summary = {
    id,
    title: record.title || '未命名差旅单',
    travelers: [nextState?.travelers, nextState?.companions, nextState?.students].filter(Boolean).join('、'),
    destination: nextState?.destination || '',
    purpose: nextState?.purpose || '',
    fundProject: nextState?.fundProject || '',
    reimbStatus,
    returnNote: nextState?.returnNote || '',
    paidDate: nextState?.paidDate || '',
    start: nextState?.start || '',
    end: nextState?.end || '',
    total: record.total || 0,
    fileCount: (nextState?.files || []).length,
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
  const dir = getRecordsDir();
  const recDir = path.join(dir, id);
  const recPath = path.join(recDir, 'record.json');
  if (!fs.existsSync(recPath)) return null;
  const record = JSON.parse(fs.readFileSync(recPath, 'utf-8'));
  const filesDir = path.join(recDir, 'files');
  const draftDir = getDraftFilesDir();
  const restoredRawIds = {};
  // 将历史原票字节直接同步到 draft_files/<rawFileId>.bin，不将大文件 base64 塞回渲染进程内存
  for (const [fid, fname] of Object.entries(record.storedFiles || {})) {
    const src = path.join(filesDir, path.basename(fname));
    if (fs.existsSync(src)) {
      const rawKey = safeId(fid);
      try {
        fs.copyFileSync(src, path.join(draftDir, `${rawKey}.bin`));
        restoredRawIds[fid] = { rawFileId: rawKey, sourceRecordId: id, storedFileName: path.basename(fname) };
      } catch { /* ignore */ }
    }
  }
  return { record, restoredRawIds };
});

// 跨单全局已报销指纹库（严格防误杀边界：仅收录非 draft 记录中 ignored===false 且为实际计费凭证的票据；排除通知/水单/不予报销票）
ipcMain.handle('records:getClaimedFingerprints', () => {
  const out = [];
  try {
    const dir = getRecordsDir();
    if (!fs.existsSync(dir)) return out;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === 'draft_files') continue;
      const recPath = path.join(dir, ent.name, 'record.json');
      if (!fs.existsSync(recPath)) continue;
      let rec;
      try { rec = JSON.parse(fs.readFileSync(recPath, 'utf-8')); } catch { continue; }
      if (!rec || !rec.id) continue;
      const status = rec.reimbStatus || rec.state?.reimbStatus || 'pending';
      if (status === 'draft') continue;
      const files = Array.isArray(rec.state?.files) ? rec.state.files : [];
      for (const f of files) {
        if (!f || f.ignored || f.duplicateOf || f.status === 'error') continue;
        if (!CLAIMABLE_VOUCHER_KINDS.has(f.kind)) continue;
        const invoiceNo = String(f.data?.invoiceNo || '').trim();
        const hash = String(f.hash || '').trim();
        if (invoiceNo.length < 8 && hash.length < 16) continue;
        out.push({
          invoiceNo,
          hash,
          bizKey: f.bizKey || '',
          kind: f.kind,
          fileName: f.name || '',
          recordId: rec.id,
          recordTitle: rec.title || rec.id,
          start: rec.state?.start || '',
          reimbStatus: status,
        });
      }
    }
  } catch { /* ignore */ }
  return out;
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

// S-4：一键彻底清除本机所有草稿、历史记录与原票附件
ipcMain.handle('records:clearAll', () => {
  try {
    const dir = path.join(app.getPath('userData'), 'records');
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch {
    return false;
  }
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
  migrateLegacyRecordsIfNeeded();
  cleanupStaleTempFiles();
  registerProtocol();
  buildAppMenu();
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('will-quit', () => {
  cleanupStaleTempFiles();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
