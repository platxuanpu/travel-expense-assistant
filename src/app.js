// ============================================================
// TripExpense Assistant（出差报销助手 / QDNPC-TripExpense）· 主界面控制器
// 特性：多格式拖拽/ZIP自动解压 / 业务防呆去重 / 手填保护 / 原票并排对照 /
//       一键改类 / 草稿自动保存与历史退单秒改 / 撤销栈 / 强校验阻断
// ============================================================
import {
  processFile,
  expandZipFile,
  analyzeText,
  extractByKind,
  SUPPORTED_EXT_RE,
  KIND_LABEL,
  normalizeText,
  daysBetween,
  nightsBetween,
} from './parse.js';
import {
  compute,
  MODE_LABEL,
  extractAutoPeople,
  syncFolioDatesToLodging,
  inferAutoTripDates,
} from './compute.js';
import { collectDroppedEntries } from './folderDrop.js';
import { renderDoc, toHtml, toMergedHtml, DOC_LIST, yuan } from './forms.js';
import { buildTravelOriginalArchivePlan } from './organizer.js';
import {
  levelLabel,
  resolvePolicyTier,
  LEVEL_GUIDE,
  formatDestinationName,
  extractCleanCity,
  searchLodgingStandards,
  LODGING_SOURCE_DOC,
} from './rules.js';

const $ = (id) => document.getElementById(id);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
const safeImgSrc = (u) => (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(u || '')) ? String(u) : '');

// 将 Electron 选取的文件路径包装成真正的 File 对象（修复原版漏 await Promise.all 的致命 Bug）
async function toNativeFile(filePath) {
  const name = filePath.split(/[\\/]/).pop();
  const b64 = await window.desk.readFile(filePath);
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const f = new File([bytes.buffer], name, { type: '' });
  f._nativePath = filePath;
  return f;
}

const DEFAULT_STATE = () => ({
  recordId: '',
  docStage: 'reimburse',
  travelers: '',
  companions: '',
  students: '',
  level: 'section',
  department: '',
  purpose: '',
  basisDoc: '',
  destination: '',
  scopeOverride: 'auto',
  start: '',
  end: '',
  mealDays: null,
  transitDays: null,
  mealPersonDays: null,
  transitPersonDays: null,
  officialCar: false,
  carType: 'own',
  boardMode: 'self',
  meetingFullBoard: false,
  allowNoTicket: false,
  homeVisitDays: 0,
  filler: '',
  fillDate: today(),
  invoiceCountOverride: '',
  routeDisplayMode: 'direct',
  routeNameMode: 'city',
  pasteAmountMode: 'raw',
  pasteHighContrast: true,
  plannedModes: [],
  fundProject: '',
  reimbStatus: 'pending',
  returnNote: '',
  paidDate: '',
  exportOriginalFiles: true,
  cleanAfterExport: false,
  notes: '',
  legs: [],
  lodging: [],
  misc: [],
  files: [],
});

let state = DEFAULT_STATE();
let claimedFingerprints = []; // 跨单全局已报销指纹缓存（仅由主进程非草稿历史单构建）
let manualFields = new Set(); // 记录用户手动修改过的字段，绝不被新拖入票据静默覆盖
let touchedRequiredFields = new Set(); // P2-2：必填项“迟到标红”，仅失焦或触发校验后标红
let validationTriggered = false;
let activeTab = 'legs';
let activeDoc = 'detail';
let calc = null;
let undoStack = [];
let activeViewerFileId = null;
let viewerZoom = 100;
let viewerRotation = 0;
let docZoomMode = 'fit'; // 默认缩放模式：完整查看单据全貌
let docZoomScale = 1;
let lastDocMeta = { w: 794, h: 1123, pages: 1, gap: 22 };
let importAbortController = null;
let draftTimer = null;
let toastTimer = null;
let filesCollapsed = false;
const expandedLegIds = new Set();
let pendingExportMode = 'export';

const FIELDS = [
  'travelers', 'companions', 'students', 'level', 'department', 'purpose', 'basisDoc', 'destination',
  'scopeOverride', 'start', 'end', 'officialCar', 'boardMode', 'meetingFullBoard',
  'allowNoTicket', 'homeVisitDays', 'filler', 'fillDate', 'invoiceCountOverride',
  'routeDisplayMode', 'routeNameMode', 'pasteAmountMode', 'pasteHighContrast',
  'fundProject', 'notes', 'carType',
];
const F = {
  travelers: 'fTravelers', companions: 'fCompanions', students: 'fStudents', level: 'fLevel', department: 'fDepartment',
  purpose: 'fPurpose', basisDoc: 'fBasisDoc', destination: 'fDestination',
  scopeOverride: 'fScope', start: 'fStart', end: 'fEnd',
  officialCar: 'fOfficialCar', boardMode: 'fBoardMode', meetingFullBoard: 'fMeeting', allowNoTicket: 'fAllowNoTicket',
  homeVisitDays: 'fHomeVisit', filler: 'fFiller', fillDate: 'fFillDate',
  invoiceCountOverride: 'fInvoiceCount',
  routeDisplayMode: 'fRouteDisplayMode', routeNameMode: 'fRouteNameMode', pasteAmountMode: 'fPasteAmountMode', pasteHighContrast: 'fPasteHighContrast',
  fundProject: 'fFundProject', notes: 'fNotes', carType: 'fCarType',
};

// ---------------- 撤销栈 & 草稿自动保存 ----------------
function snapshotState() {
  return JSON.stringify({
    state: {
      ...state,
      files: state.files.map((f) => ({ ...f, rawB64: undefined })),
    },
    manualFields: [...manualFields],
  });
}

let lastUndoAt = 0;
function pushUndo(force = false) {
  const now = Date.now();
  if (!force && now - lastUndoAt < 700) return;
  const snap = snapshotState();
  if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
  undoStack.push(snap);
  if (undoStack.length > 30) undoStack.shift();
  lastUndoAt = now;
  updateUndoBtn();
}

function performUndo() {
  if (!undoStack.length) return;
  const rawB64Map = Object.fromEntries(state.files.map((f) => [f.id, f.rawB64 || '']));
  const prev = JSON.parse(undoStack.pop());
  state = { ...DEFAULT_STATE(), ...prev.state };
  for (const f of state.files) {
    if (rawB64Map[f.id]) f.rawB64 = rawB64Map[f.id];
  }
  manualFields = new Set(prev.manualFields || []);
  syncForm();
  renderFiles();
  recompute();
  updateUndoBtn();
  showToast('已撤销上一步操作');
}

function updateUndoBtn() {
  const btn = $('btnUndo');
  if (btn) btn.disabled = undoStack.length === 0;
}

function collectActiveDraftDiskIds() {
  const ids = new Set();
  for (const f of state.files || []) {
    if (!f) continue;
    if (!f.ignored && f.previewUrl && f.previewUrl.length >= 300000) ids.add(f.id);
    if (!f.ignored && f.hasDiskPreview) ids.add(f.id);
    if (f.rawFileId) ids.add(f.rawFileId);
  }
  return [...ids];
}

function gcDraftPreviews() {
  if (!window.desk?.gcDraftFiles) return;
  window.desk.gcDraftFiles(collectActiveDraftDiskIds()).catch(() => {});
}

function scheduleDraftSave() {
  if (!window.desk?.saveDraft) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(async () => {
    const slimFiles = [];
    const keptDiskIds = new Set();
    for (const f of state.files) {
      let previewUrl = f.previewUrl || '';
      let hasDiskPreview = false;
      if (previewUrl.length >= 300000 && window.desk?.saveDraftFile) {
        const ok = await window.desk.saveDraftFile(f.id, previewUrl).catch(() => false);
        if (ok) {
          hasDiskPreview = true;
          previewUrl = '';
          keptDiskIds.add(f.id);
        }
      }
      if (f.rawFileId) keptDiskIds.add(f.rawFileId);
      slimFiles.push({
        ...f,
        rawB64: '',
        previewUrl,
        hasDiskPreview,
      });
    }
    const slim = {
      state: {
        ...state,
        files: slimFiles,
      },
      manualFields: [...manualFields],
    };
    window.desk.saveDraft(slim).catch(() => {});
    if (window.desk?.gcDraftFiles) {
      window.desk.gcDraftFiles([...keptDiskIds]).catch(() => {});
    }
  }, 800);
}

// ---------------- 轻提示 Toast ----------------
function showToast(msg, actionText = '', onAction = null, duration = 3800) {
  const box = $('toast');
  box.innerHTML = `<span>${esc(msg)}</span>${actionText ? `<button type="button" id="toastAct">${esc(actionText)}</button>` : ''}`;
  box.classList.remove('hidden');
  if (actionText && onAction) {
    const btn = $('toastAct');
    if (btn) btn.onclick = () => { box.classList.add('hidden'); onAction(); };
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add('hidden'), duration);
}

function showImportNotice(lines, actionText = '', onAction = null) {
  const box = $('importNotice');
  if (!lines || !lines.length) { box.classList.add('hidden'); return; }
  box.innerHTML = `<div>${lines.map((l) => `<div>• ${esc(l)}</div>`).join('')}</div><div style="display:flex;gap:5px;flex-shrink:0">${actionText && onAction ? `<button type="button" class="mini-btn primary-lite" id="actNotice">${esc(actionText)}</button>` : ''}<button type="button" class="mini-btn" id="closeNotice">知道了</button></div>`;
  box.classList.remove('hidden');
  if (actionText && onAction && $('actNotice')) $('actNotice').onclick = () => onAction();
  $('closeNotice').onclick = () => box.classList.add('hidden');
}

// ---------------- 表单绑定（带用户手填保护与 P2-2 必填迟到标红） ----------------
const REQUIRED_FIELDS = ['travelers', 'level', 'destination', 'purpose', 'start', 'end', 'fillDate'];

function isBlankInitialState() {
  return (
    !state.files.length &&
    !state.legs.length &&
    !state.lodging.length &&
    !state.misc.length &&
    !String(state.destination || '').trim() &&
    !String(state.purpose || '').trim() &&
    !String(state.travelers || '').trim() &&
    !state.start &&
    !state.end
  );
}

function bindForm() {
  for (const k of FIELDS) {
    const el = $(F[k]);
    if (!el) continue;
    const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      pushUndo();
      const v = el.type === 'checkbox' ? el.checked : el.value;
      if (v !== '' && v !== false) manualFields.add(k);
      else if (['destination', 'start', 'end', 'purpose', 'basisDoc', 'travelers', 'companions'].includes(k)) manualFields.delete(k);
      if (REQUIRED_FIELDS.includes(k)) touchedRequiredFields.add(k);
      setField(k, v);
    });
    if (REQUIRED_FIELDS.includes(k)) {
      el.addEventListener('blur', () => {
        touchedRequiredFields.add(k);
        updateRequiredFieldHighlights();
      });
    }
  }
  for (const [id, key] of [
    ['fMealDays', 'mealDays'],
    ['fTransitDays', 'transitDays'],
    ['fMealPersonDays', 'mealPersonDays'],
    ['fTransitPersonDays', 'transitPersonDays'],
  ]) {
    const el = $(id);
    if (!el) continue;
    el.addEventListener('input', () => {
      pushUndo();
      const val = el.value;
      state[key] = val === '' ? null : Math.max(0, Number(val) || 0);
      if (val !== '') manualFields.add(key); else manualFields.delete(key);
      updateAdvDrawerBadge();
      recompute(true);
    });
  }
  document.querySelectorAll('.pm-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      pushUndo();
      const cur = new Set(Array.isArray(state.plannedModes) ? state.plannedModes : []);
      if (chk.checked) cur.add(chk.value);
      else cur.delete(chk.value);
      state.plannedModes = [...cur];
      updateAdvDrawerBadge();
      recompute(true);
    });
  });
  $('btnFillToday').onclick = () => {
    pushUndo();
    state.fillDate = today();
    manualFields.add('fillDate');
    touchedRequiredFields.add('fillDate');
    syncForm();
    recompute();
  };
}

function updateAdvDrawerBadge() {
  const badge = $('advBadge');
  if (!badge) return;
  let cnt = 0;
  if (String(state.basisDoc || '').trim()) cnt++;
  if (state.scopeOverride && state.scopeOverride !== 'auto') cnt++;
  if (String(state.filler || '').trim()) cnt++;
  if (state.invoiceCountOverride !== '' && state.invoiceCountOverride != null) cnt++;
  if (state.mealDays != null) cnt++;
  if (state.transitDays != null) cnt++;
  if (Number(state.homeVisitDays) > 0) cnt++;
  if (state.mealPersonDays != null) cnt++;
  if (state.transitPersonDays != null) cnt++;
  if (state.allowNoTicket) cnt++;
  if (String(state.fundProject || '').trim()) cnt++;
  if (String(state.notes || '').trim()) cnt++;
  if (Array.isArray(state.plannedModes) && state.plannedModes.length) cnt++;
  badge.textContent = cnt ? `已启用 ${cnt} 项` : '';
  badge.classList.toggle('hidden', cnt === 0);
}

function setField(k, v) {
  state[k] = v;
  // P1-1：日期倒挂绝不静默改回用户输入，保留输入并由即时红框与提示引导修正
  if ((k === 'start' || k === 'end') && !manualFields.has('fillDate') && state.end && (!state.start || state.end >= state.start)) {
    state.fillDate = state.end;
    $(F.fillDate).value = state.fillDate;
  }
  if (k === 'boardMode') {
    state.meetingFullBoard = v === 'full';
    state.mealDays = null;
    state.transitDays = null;
    state.mealPersonDays = null;
    state.transitPersonDays = null;
    manualFields.delete('mealDays');
    manualFields.delete('transitDays');
    syncForm();
  }
  if (k === 'meetingFullBoard') {
    state.boardMode = v ? 'full' : 'self';
    // P1-02：保持 mealDays/transitDays 为 null，交由 compute.js 纯函数按往返 2 天实时封顶
    state.mealDays = null;
    state.transitDays = null;
    manualFields.delete('mealDays');
    manualFields.delete('transitDays');
    syncForm();
  }
  if (k === 'officialCar') {
    $('carTypeWrap').classList.toggle('hidden', !v);
  }
  if (k === 'level') {
    $('levelGuide').textContent = LEVEL_GUIDE[v] || LEVEL_GUIDE[resolvePolicyTier(v)] || '';
  }
  recompute();
}

function syncForm() {
  for (const k of FIELDS) {
    const el = $(F[k]);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!state[k];
    else el.value = state[k] ?? '';
  }
  const lvEl = $(F.level);
  if (lvEl && !lvEl.value) {
    state.level = resolvePolicyTier(state.level);
    lvEl.value = state.level;
  }
  if ($('fMealDays')) $('fMealDays').value = state.mealDays ?? '';
  if ($('fTransitDays')) $('fTransitDays').value = state.transitDays ?? '';
  if ($('fMealPersonDays')) $('fMealPersonDays').value = state.mealPersonDays ?? '';
  if ($('fTransitPersonDays')) $('fTransitPersonDays').value = state.transitPersonDays ?? '';
  const pmSet = new Set(Array.isArray(state.plannedModes) ? state.plannedModes : []);
  document.querySelectorAll('.pm-chk').forEach((chk) => { chk.checked = pmSet.has(chk.value); });
  $('carTypeWrap').classList.toggle('hidden', !state.officialCar);
  $('levelGuide').textContent = LEVEL_GUIDE[state.level] || LEVEL_GUIDE[resolvePolicyTier(state.level)] || '';
  updateAdvDrawerBadge();
}

// ---------------- 智能行程聚类、起止日期、出差人与目的地推断 ----------------
function recomputeAutoMeta() {
  // 0) P0-1/P0-4：优先将酒店账单/水单（lodging-folio）的入离店日期互补回填至缺日期的住宿税票
  syncFolioDatesToLodging(state.lodging, state.files);

  // 1) 从真实行程/入住日（绝不把无晚数的开票日强压为 start === end = 0 晚）推断起止日期
  const { start: bestStart, end: bestEnd } = inferAutoTripDates(state.legs, state.lodging, state.files);
  if (!manualFields.has('start') && bestStart) state.start = bestStart;
  if (!manualFields.has('end') && bestEnd) state.end = bestEnd;
  if (!manualFields.has('start') && !manualFields.has('end') && state.start && state.end && state.end < state.start) {
    const tmp = state.start;
    state.start = state.end;
    state.end = tmp;
  }
  if (!manualFields.has('fillDate') && state.end) {
    state.fillDate = state.end;
  }

  // 2) P0-2 + 随行学生分离：从车票/机票乘车人自动回填出差人，学生优惠票归入 students 防止误发补助
  const autoPeople = extractAutoPeople(state.legs, state.files);
  if (autoPeople.staff.length) {
    if (!manualFields.has('travelers') && !String(state.travelers || '').trim()) {
      state.travelers = autoPeople.staff[0];
    }
    if (autoPeople.staff.length > 1 && !manualFields.has('companions') && !String(state.companions || '').trim()) {
      const mainName = String(state.travelers || '').trim();
      const rest = autoPeople.staff.filter((x) => x !== mainName);
      if (rest.length) state.companions = rest.join('、');
    }
  }
  if (autoPeople.students.length && !manualFields.has('students') && !String(state.students || '').trim()) {
    state.students = autoPeople.students.join('、');
  }

  // 3) 目的地加权推断（基于行政词典 + 枢纽映射清洗站名，彻底修复济南/渭南/上海虹桥等问题 D-04）
  if (!manualFields.has('destination')) {
    const scoreMap = {};
    const addVote = (raw, weight) => {
      const c = extractCleanCity(raw);
      if (!c || c.length < 2 || c === '凯里' || c === '贵州' || c === '黔东南') return;
      scoreMap[c] = (scoreMap[c] || 0) + weight;
    };
    for (const l of state.lodging) {
      const ln = Math.max(1, Number(l.nights) || 1);
      if (l.city) addVote(l.city, 3 * ln);
      else for (const c of l.cities || []) addVote(c, 3 * ln);
    }
    for (const l of state.legs) {
      addVote(l.to, 2);
      addVote(l.from, 1);
    }
    for (const f of state.files) {
      if (f.kind === 'doc' && !f.ignored && !f.duplicateOf && f.data?.place) {
        addVote(f.data.place, 2);
      }
      if (f.kind === 'lodging-folio' && !f.ignored && !f.duplicateOf && f.data?.cities?.length) {
        addVote(f.data.cities[0], 2);
      }
    }
    const winner = Object.entries(scoreMap).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (winner) state.destination = formatDestinationName(winner);
  }
}

// ---------------- 文件处理管线（ZIP 展开 + 去重 + 归并 + 取消支持） ----------------
function showProgress(name, m) {
  const box = $('progress');
  box.classList.remove('hidden');
  let pct = 0, txt = '';
  if (m.status === 'loading' || m.status === 'loading tesseract core') txt = '首次加载离线 OCR 引擎…';
  else if (m.status === 'initializing api' || m.status === 'initializing language' || m.status === 'loading language traineddata') txt = '初始化中文识别模型…';
  else if (m.status === 'recognizing text') { pct = m.progress || 0; txt = `文字识别 ${Math.round(pct * 100)}%`; }
  else if (m.status === 'page') { pct = (m.page || 1) / Math.max(1, m.total || 1); txt = `第 ${m.page}/${m.total} 页`; }
  else txt = m.status || '解析中…';
  $('progressBar').style.width = `${Math.round(pct * 100)}%`;
  $('progressText').textContent = `${name} · ${txt}`;
  $('statusText').textContent = `正在识别：${name}（${txt}）`;
}

function hideProgress() {
  $('progress').classList.add('hidden');
}

async function handleFiles(rawList) {
  const incoming = [...(rawList || [])];
  if (!incoming.length) return;

  const queue = [];
  const notices = [];

  for (const f of incoming) {
    if (!f || !f.name) continue;
    if (/\.zip$/i.test(f.name)) {
      try {
        const { extracted, skipped } = await expandZipFile(f);
        if (extracted.length) {
          queue.push(...extracted);
          notices.push(`已自动解压 ${f.name}，提取出 ${extracted.length} 个票据/文件`);
        } else {
          notices.push(`压缩包 ${f.name} 中未发现支持的票据文件`);
        }
        if (skipped.length) notices.push(`压缩包 ${f.name} 中跳过 ${skipped.length} 个不支持文件：${skipped.slice(0, 3).join('、')}`);
      } catch (e) {
        notices.push(`压缩包 ${f.name} 解压失败（可能已损坏或加密）：${e.message || e}`);
      }
    } else if (SUPPORTED_EXT_RE.test(f.name)) {
      queue.push(f);
    } else {
      notices.push(`已跳过不支持的文件：${f.name}（支持 PDF / OFD / ZIP / 图片 / DOCX / DOC / XLSX / TXT）`);
    }
  }

  if (!queue.length) {
    showImportNotice(notices.length ? notices : ['没有可识别的文件（支持 PDF / OFD / ZIP / 图片 / DOCX / DOC / XLSX / TXT）']);
    setStatus('未导入可识别文件');
    return;
  }

  pushUndo(true);
  $('drop').classList.remove('over');
  importAbortController = new AbortController();
  const signal = importAbortController.signal;
  setStatus(`准备识别 ${queue.length} 个文件…`);

  let dupCount = 0;
  let errCount = 0;
  const failedItems = [];
  for (let i = 0; i < queue.length; i++) {
    if (signal.aborted) {
      notices.push(`已手动取消，剩余 ${queue.length - i} 个文件未处理`);
      break;
    }
    const f = queue[i];
    const entry = {
      id: uid(),
      name: f.name,
      fromZip: f._fromZip || '',
      fromDir: f._fromDir || '',
      path: f._nativePath || (window.desk?.filePath ? window.desk.filePath(f) : ''),
      size: f.size,
      kind: 'pending',
      reason: '',
      hash: '',
      bizKey: '',
      bizKeyStrength: 'none',
      duplicateOf: '',
      suspectedDuplicateOf: '',
      ignored: false,
      data: {},
      text: '',
      pages: 0,
      ocr: false,
      previewUrl: '',
      rawFileId: '',
      rawB64: '',
      status: 'pending',
      error: '',
    };
    state.files.push(entry);
    renderFiles();

    const res = await processFile(f, {
      onProgress: (m) => showProgress(entry.name, m),
      signal,
    });

    // 原票二进制立即由主进程托管至 draft_files/<rawFileId>.bin，释放渲染进程内存
    let managedRawId = '';
    if (!res.error && res.rawB64 && window.desk?.saveDraftRaw) {
      const candidateRawId = entry.id;
      const savedRaw = await window.desk.saveDraftRaw(candidateRawId, res.rawB64).catch(() => ({ ok: false }));
      if (savedRaw && savedRaw.ok) managedRawId = candidateRawId;
    }

    // 辅助函数：对单个文件条目执行分级去重与入账
    const finalizeEntry = (item) => {
      if (item.error) {
        errCount += 1;
        failedItems.push(item);
        return;
      }
      const strongDup = state.files.find((other) =>
        other.id !== item.id &&
        other.status === 'done' &&
        !other.duplicateOf &&
        !other.ignored &&
        ((item.hash && other.hash === item.hash) ||
          (item.bizKey && item.bizKeyStrength === 'strong' && other.bizKey === item.bizKey))
      );
      if (strongDup) {
        item.duplicateOf = strongDup.name;
        dupCount += 1;
        notices.push(`已自动拦截重复票据：${item.name}（与“${strongDup.name}”文件或发票号完全一致）`);
      } else {
        const weakDup = item.bizKey && item.bizKeyStrength === 'weak'
          ? state.files.find((other) =>
              other.id !== item.id &&
              other.status === 'done' &&
              !other.duplicateOf &&
              !other.ignored &&
              other.bizKey === item.bizKey
            )
          : null;
        if (weakDup) {
          item.suspectedDuplicateOf = weakDup.name;
          notices.push(`疑似重复（已保留以防误杀同行人）：${item.name} 与“${weakDup.name}”车次/酒店及金额相同但未读出发票号，请核对后决定保留或忽略`);
        }
        mergeFileToEntries(item);
      }
      if (item.ocrTruncated) {
        notices.push(`${item.name} 页数较多，为防卡顿仅对前 3 页扫描件进行了文字识别`);
      }
    };

    if (!res.error && Array.isArray(res.subTickets) && res.subTickets.length >= 2) {
      // P1-03：多页合并 PDF 自动拆分为独立子票据，共享主进程托管原 PDF 引用（不丢原件且不重复占内存）
      const baseIdx = state.files.indexOf(entry);
      if (baseIdx >= 0) state.files.splice(baseIdx, 1);
      const baseName = entry.name.replace(/\.pdf$/i, '');
      res.subTickets.forEach((sub, si) => {
        const subEntry = {
          ...entry,
          id: uid(),
          name: `${baseName}_第${sub.page}页.pdf`,
          kind: sub.kind,
          subType: sub.subType || '',
          reason: sub.reason,
          hash: si === 0 ? res.hash : `${res.hash}_p${sub.page}`,
          bizKey: sub.bizKey || '',
          bizKeyStrength: sub.bizKeyStrength || 'none',
          data: sub.data || {},
          text: sub.text || '',
          pages: (sub.pages || [sub.page]).length,
          ocr: res.ocr,
          previewUrl: sub.previewUrl || '',
          rawFileId: managedRawId,
          rawB64: managedRawId ? '' : (si === 0 ? res.rawB64 : ''),
          error: '',
          status: 'done',
        };
        state.files.push(subEntry);
        finalizeEntry(subEntry);
      });
      notices.push(`已自动拆分多页合并 PDF「${entry.name}」为 ${res.subTickets.length} 张独立票据`);
    } else {
      Object.assign(entry, {
        kind: res.kind,
        subType: res.subType || '',
        reason: res.reason,
        hash: res.hash,
        bizKey: res.bizKey,
        bizKeyStrength: res.bizKeyStrength || 'none',
        data: res.data,
        text: res.text,
        pages: res.pages,
        ocr: res.ocr,
        ocrTruncated: res.ocrTruncated,
        previewUrl: res.previewUrl,
        rawFileId: managedRawId,
        rawB64: managedRawId ? '' : res.rawB64,
        error: res.error,
        status: res.error ? 'error' : 'done',
      });
      finalizeEntry(entry);
    }
    renderFiles();
    recomputeAutoMeta();
    syncForm();
    recompute();
  }

  importAbortController = null;
  hideProgress();
  // Task A1：仅拖入通知文档尚无费用票据时，自动切至《出差审批单》预览方便事前速打审批单
  const postCalc = compute({ ...state, claimedFingerprints });
  if (postCalc.docFiles.length > 0 && !postCalc.hasAnyExpenseEvidence && !state.officialCar && !state.allowNoTicket) {
    activeDoc = 'approval';
    recompute(true, false);
  }
  if (failedItems.length) {
    const names = failedItems.map((x) => `${x.name}（${x.error}）`).slice(0, 3).join('；');
    notices.unshift(`已跳过 ${failedItems.length} 个异常文件（损坏或无可读文字）：${names}${failedItems.length > 3 ? '…' : ''}`);
  }
  if (notices.length) {
    const firstFailed = failedItems[0];
    showImportNotice(
      notices,
      firstFailed ? '定位异常文件' : '',
      firstFailed ? () => {
        const card = $('fileList')?.querySelector(`.fcard[data-fid="${firstFailed.id}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        openViewer(firstFailed.id);
      } : null
    );
  }
  setStatus(`已处理 ${queue.length} 个文件${dupCount ? `，拦截 ${dupCount} 张重复票` : ''}${errCount ? `，跳过 ${errCount} 个异常文件` : ''} · 点击任意条目可并排对照原票`);
}

function mergeFileToEntries(f) {
  const d = f.data || {};
  switch (f.kind) {
    case 'train':
    case 'plane':
    case 'ship': {
      if (state.legs.some((l) => l.fileId === f.id)) break;
      state.legs.push({
        id: uid(),
        fileId: f.id,
        mode: f.kind,
        date: d.date || '',
        time: d.time || '',
        invoiceDate: d.invoiceDate || '',
        invoiceNo: d.invoiceNo || '',
        from: d.from || '',
        to: d.to || '',
        trainNo: d.trainNo || '',
        flight: d.flight || '',
        seatClass: d.seatClass || '',
        passenger: d.passenger || '',
        isStudent: Boolean(d.isStudent),
        travelerLevel: '',
        amount: d.amount || 0,
        approvedAmount: '',
        fee: d.fee || 0,
        missingFields: d.missingFields || [],
      });
      break;
    }
    case 'transport-other': {
      if (state.legs.some((l) => l.fileId === f.id)) break;
      const bus = /客车|班车|大巴|客运|快巴/.test(f.text);
      state.legs.push({
        id: uid(),
        fileId: f.id,
        mode: bus ? 'bus' : 'car',
        date: d.date || '',
        time: d.time || '',
        invoiceDate: d.invoiceDate || '',
        invoiceNo: d.invoiceNo || '',
        from: d.from || '',
        to: d.to || '',
        trainNo: '',
        flight: '',
        seatClass: '',
        passenger: '',
        travelerLevel: '',
        amount: d.amount || 0,
        fee: 0,
        missingFields: d.amount ? [] : ['amount'],
      });
      break;
    }
    case 'lodging': {
      if (state.lodging.some((l) => l.fileId === f.id)) break;
      const calcNights = d.nights || (d.checkIn && d.checkOut ? nightsBetween(d.checkIn, d.checkOut) : '');
      state.lodging.push({
        id: uid(),
        fileId: f.id,
        hotel: d.hotel || '',
        invoiceNo: d.invoiceNo || '',
        orderNo: d.orderNo || '',
        invoiceDate: d.invoiceDate || '',
        checkIn: d.checkIn || '',
        checkOut: d.checkOut || '',
        nights: calcNights,
        amount: d.amount || 0,
        city: (d.cities && d.cities[0]) || '',
        cities: d.cities || [],
        missingFields: d.missingFields || [],
      });
      break;
    }
    case 'invoice-other': {
      if (state.misc.some((m) => m.fileId === f.id)) break;
      state.misc.push({
        id: uid(),
        fileId: f.id,
        item: d.item || f.name.replace(/\.[^.]+$/, ''),
        amount: d.amount || 0,
        date: d.date || '',
        invoiceNo: d.invoiceNo || '',
      });
      break;
    }
    case 'doc': {
      if (!manualFields.has('basisDoc') && !state.basisDoc && d.title) {
        state.basisDoc = d.title;
      }
      if (!manualFields.has('purpose') && !state.purpose && d.title) {
        const cleanTitle = d.title.replace(/^(?:关于|关于印发|关于举办|关于召开)/, '').replace(/(?:的通知|的函|邀请函)$/, '').trim();
        if (cleanTitle.length >= 4) state.purpose = `参加${cleanTitle}`;
      }
      // 只有明确免费包食宿且非费用自理时才自动勾选
      if (!manualFields.has('boardMode') && !manualFields.has('meetingFullBoard') && d.fullBoard && !d.selfBoard) {
        state.boardMode = 'full';
        state.meetingFullBoard = true;
      }
      break;
    }
    default:
      // dining / reference / unknown 默认不自动入账
      break;
  }
}

// 一键切换票据类别（例如将误判的餐饮票/代订票/未知票一键转入对应明细）
function reclassifyFile(fileId, newKind) {
  const f = state.files.find((x) => x.id === fileId);
  if (!f) return;
  pushUndo(true);
  // 先移除该文件此前产生的所有明细行
  state.legs = state.legs.filter((l) => l.fileId !== f.id);
  state.lodging = state.lodging.filter((l) => l.fileId !== f.id);
  state.misc = state.misc.filter((m) => m.fileId !== f.id);

  if (newKind === 'ignored') {
    f.ignored = true;
    f.duplicateOf = '';
  } else {
    f.ignored = false;
    f.duplicateOf = '';
    f.kind = newKind;
    // P1-04：按用户指定类别强制执行目标提取器（即使此前被拦截为不予报销/红冲/未知，也保留人工兜底通道）
    const prevAmt = f.data?.amount || 0;
    const prevDate = f.data?.date || f.data?.invoiceDate || '';
    const extracted = extractByKind(newKind, f.text || '', f.name || '');
    f.data = {
      ...extracted,
      amount: extracted.amount || prevAmt,
      date: extracted.date || prevDate,
    };
    mergeFileToEntries(f);
  }
  recomputeAutoMeta();
  syncForm();
  renderFiles();
  recompute();
  showToast(`已将“${f.name}”调整为：${newKind === 'ignored' ? '忽略不计' : (KIND_LABEL[newKind] || newKind)}`);
}

function removeFile(f) {
  pushUndo(true);
  state.files = state.files.filter((x) => x.id !== f.id);
  state.legs = state.legs.filter((l) => l.fileId !== f.id);
  state.lodging = state.lodging.filter((l) => l.fileId !== f.id);
  state.misc = state.misc.filter((m) => m.fileId !== f.id);
  if (activeViewerFileId === f.id) closeViewer();
  gcDraftPreviews();
  recomputeAutoMeta();
  syncForm();
  renderFiles();
  recompute();
}

// ---------------- 文件列表渲染 ----------------
const RECLASSIFY_OPTIONS = [
  ['train', '火车票'],
  ['plane', '飞机票'],
  ['ship', '轮船票'],
  ['lodging', '住宿发票'],
  ['lodging-folio', '住宿附单(不计)'],
  ['transport-other', '长途汽车'],
  ['invoice-other', '其他费用'],
  ['doc', '出差通知'],
  ['dining', '餐费(不计)'],
  ['non-reimbursable', '不予报销(不计)'],
  ['void-red', '红冲作废(不计)'],
  ['reference', '参考(不计)'],
  ['ignored', '忽略此文件'],
];

function renderFiles() {
  const box = $('fileList');
  const bar = $('filesBar');
  const lbl = $('filesBarLabel');
  const arrow = $('filesBarArrow');
  if (!state.files.length) {
    box.innerHTML = '';
    if (bar) bar.classList.add('hidden');
    box.classList.remove('collapsed');
    return;
  }
  if (bar) {
    bar.classList.remove('hidden');
    const activeCnt = state.files.filter((f) => !f.ignored && !f.duplicateOf && f.status !== 'error').length;
    if (lbl) lbl.textContent = `已导入文件（共 ${state.files.length} 个 · 有效 ${activeCnt} 个）`;
    if (arrow) arrow.textContent = filesCollapsed ? '▸ 展开列表' : '▾ 收起列表';
    box.classList.toggle('collapsed', filesCollapsed);
  }
  box.innerHTML = '';
  for (const f of state.files) {
    const el = document.createElement('div');
    el.dataset.fid = f.id;
    const crossHit = calc?.crossDupMap?.[f.id];
    const isWarn = !f.error && !f.duplicateOf && !f.ignored && (f.kind === 'unknown' || f.kind === 'dining' || f.kind === 'non-reimbursable' || f.kind === 'void-red' || Boolean(f.suspectedDuplicateOf));
    el.className = 'fcard' + (f.status === 'error' || crossHit ? ' err' : f.duplicateOf || f.ignored ? ' dup' : isWarn ? ' warn-card' : '');

    const extLabel = /\.pdf$/i.test(f.name) ? 'PDF' : /\.ofd$/i.test(f.name) ? 'OFD' : /\.(jpe?g|png|bmp|webp|tiff?)$/i.test(f.name) ? '图' : /\.docx?$/i.test(f.name) ? 'W' : /\.xlsx?$/i.test(f.name) ? '表' : 'TXT';
    const subParts = [
      `${Math.max(1, Math.round((f.size || 0) / 1024))} KB`,
      f.pages ? `${f.pages} 页` : '',
      f.fromZip ? `来自 ${f.fromZip}` : (f.fromDir ? `文件夹 ${f.fromDir}` : ''),
      f.ocr ? 'OCR' : '',
      f.kind === 'lodging-folio' && !f.ignored ? '住宿明细附单（不重复计费）' : '',
      crossHit && !f.ignored ? `⚠️ 跨单重复：已在历史记录「${crossHit.recordTitle}」中存在（${crossHit.reason}）` : '',
      f.duplicateOf ? `重复于「${f.duplicateOf}」（已拦截）` : '',
      f.suspectedDuplicateOf && !f.ignored ? `疑似重复于「${f.suspectedDuplicateOf}」（已保留·请核对）` : '',
      f.error ? f.error : '',
    ].filter(Boolean);

    const curVal = f.ignored ? 'ignored' : (RECLASSIFY_OPTIONS.some((o) => o[0] === f.kind) ? f.kind : 'ignored');
    const selClass = f.error ? 'is-err' : (f.kind === 'non-reimbursable' || f.kind === 'void-red') ? 'is-reject' : (f.kind === 'doc' || f.kind === 'lodging-folio') ? 'is-doc' : f.kind === 'dining' ? 'is-dining' : '';

    el.innerHTML = `
      <div class="ficon">${extLabel}</div>
      <div class="fmain" title="点击并排查看原票">
        <b>${esc(f.name)}</b>
        <span>${esc(subParts.join(' · '))}</span>
      </div>
      ${f.status === 'pending'
        ? '<span class="small">识别中…</span>'
        : f.duplicateOf
          ? '<span class="small" style="color:var(--warn)">重复已拦截</span>'
          : `<select class="fkind-sel ${selClass}" title="可一键纠正票据类别">
              ${RECLASSIFY_OPTIONS.map(([k, lbl]) => `<option value="${k}" ${curVal === k ? 'selected' : ''}>${lbl}</option>`).join('')}
              ${f.kind === 'unknown' && !f.ignored ? '<option value="unknown" selected>未识别</option>' : ''}
            </select>`}
      <button type="button" class="mini-btn btn-view" title="在右侧并排查看原票图像与识别文本">原票</button>
      <button type="button" class="fx" title="移除此文件及关联明细">✕</button>`;

    el.querySelector('.fmain').onclick = () => openViewer(f.id);
    el.querySelector('.btn-view').onclick = () => openViewer(f.id);
    const sel = el.querySelector('.fkind-sel');
    if (sel) sel.onchange = (e) => reclassifyFile(f.id, e.target.value);
    el.querySelector('.fx').onclick = () => removeFile(f);
    box.appendChild(el);
  }
}

// ---------------- 原票并排对照视图 ----------------
function openViewer(fileId) {
  const f = state.files.find((x) => x.id === fileId);
  if (!f) { showToast('该明细为手动录入，未关联原始票据文件'); return; }
  activeViewerFileId = fileId;
  viewerZoom = 100;
  viewerRotation = 0;
  $('docMode').classList.add('hidden');
  $('viewerMode').classList.remove('hidden');
  $('viewerRawText').classList.add('hidden');
  $('viewerImgWrap').classList.remove('hidden');
  $('viewerTitle').textContent = f.name;
  $('viewerMeta').textContent = `${KIND_LABEL[f.kind] || '未识别'}${f.data?.invoiceNo ? ` · 发票号 ${f.data.invoiceNo}` : ''}${f.data?.amount ? ` · ¥${yuan(f.data.amount)}` : ''}`;
  $('viewerRawText').textContent = f.text ? normalizeText(f.text) : '（未能提取到文本内容）';
  renderViewerImage(f);
}

function renderViewerImage(f) {
  const wrap = $('viewerImgWrap');
  $('viewerZoom').textContent = `${viewerZoom}%`;
  const src = safeImgSrc(f.previewUrl);
  if (src) {
    wrap.innerHTML = `<img src="${src}" alt="${esc(f.name)}" style="transform:scale(${viewerZoom / 100}) rotate(${viewerRotation}deg)">`;
  } else {
    wrap.innerHTML = `<div class="viewer-no-img">该文件类型（${esc(f.ext || '文档')}）无可视化页面图像，<br>请点击右上角 <b>「识别文本」</b> 对照提取内容。</div>`;
  }
}

function closeViewer() {
  activeViewerFileId = null;
  $('viewerMode').classList.add('hidden');
  $('docMode').classList.remove('hidden');
  renderDocs();
}

// ---------------- 计算 & 界面渲染 ----------------
let _recompRAF = null, _renderRAF = null;
function recompute(renderDocsFlag = true, renderTabFlag = true) {
  if (_recompRAF) cancelAnimationFrame(_recompRAF);
  _recompRAF = requestAnimationFrame(() => { _recompRAF = null; _doRecompute(renderDocsFlag, renderTabFlag); });
}

function updateRequiredFieldHighlights() {
  const show = (k, isInvalid, force = false) => {
    const el = $(F[k]);
    if (!el) return;
    const active = Boolean(isInvalid && (force || validationTriggered || touchedRequiredFields.has(k)));
    el.classList.toggle('field-req-empty', active);
  };
  show('travelers', !String(state.travelers || '').trim());
  show('level', !String(state.level || '').trim());
  show('destination', !String(state.destination || '').trim());
  show('purpose', !String(state.purpose || '').trim());
  show('start', !state.start || Boolean(calc?.dateInverted), Boolean(calc?.dateInverted));
  show('end', !state.end || Boolean(calc?.dateInverted), Boolean(calc?.dateInverted));
  show('fillDate', !state.fillDate);
  if (!state.fillDate && (validationTriggered || touchedRequiredFields.has('fillDate'))) {
    const adv = $('advDrawer');
    if (adv) adv.open = true;
  }
  const dow = $('dateOrderWarn');
  if (dow) dow.classList.toggle('hidden', !calc?.dateInverted);
  updateAdvDrawerBadge();
}

function focusOverClassInput(legId = '') {
  activeTab = 'legs';
  renderTab();
  setTimeout(() => {
    const sel = legId ? `.card-edit[data-id="${legId}"] input[data-k="approvedAmount"]` : '.overclass-bar input[data-k="approvedAmount"]';
    const inp = $('tabBody')?.querySelector(sel);
    if (inp) {
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inp.focus();
      inp.select();
    }
  }, 20);
}

function _doRecompute(renderDocsFlag, renderTabFlag = true) {
  if (Number(state.homeVisitDays) < 0) state.homeVisitDays = 0;
  if (state.officialCar && state.carType === 'bus') state.carType = 'own';
  for (const l of state.legs) { if (Number(l.amount) < 0) l.amount = 0; if (Number(l.fee) < 0) l.fee = 0; }
  for (const l of state.lodging) { if (Number(l.amount) < 0) l.amount = 0; if (Number(l.nights) < 0) l.nights = 0; }
  for (const m of state.misc) { if (Number(m.amount) < 0) m.amount = 0; }

  calc = compute({ ...state, claimedFingerprints });
  $('fDays').value = calc.days ? `${calc.days} 天` : '';
  if ($('fMealDays')) $('fMealDays').placeholder = calc.days ? `自动 ${calc.days}` : '自动';
  if ($('fTransitDays')) $('fTransitDays').placeholder = calc.days ? `自动 ${calc.days}` : '自动';
  if ($('fInvoiceCount')) $('fInvoiceCount').placeholder = `自动 ${calc.autoInvoiceCount} 张`;

  // P1-6：手动修改单据张数与系统识别数不一致时就地黄条提醒
  const cntWarn = $('invoiceCountWarn');
  if (cntWarn) {
    const hasManualCnt = state.invoiceCountOverride !== '' && state.invoiceCountOverride != null;
    const mismatch = hasManualCnt && Number(state.invoiceCountOverride) !== calc.autoInvoiceCount;
    cntWarn.textContent = mismatch ? `系统识别到 ${calc.autoInvoiceCount} 张有效票据，当前手动填写为 ${calc.invoiceCount} 张，请核对。` : '';
    cntWarn.classList.toggle('hidden', !mismatch);
  }

  // P2-2：必填项迟到标红（冷启动空白不铺满报错红框，失焦/日期倒挂/点导出校验后标红）
  updateRequiredFieldHighlights();

  // P1-7：空白首屏将「添加票据」提升为主按钮
  const blankInit = isBlankInitialState();
  const btnOpen = $('btnOpen');
  if (btnOpen) {
    btnOpen.classList.toggle('primary', blankInit);
    btnOpen.classList.toggle('ghost', !blankInit);
  }

  // 区域判定信息卡片
  const loc = calc.loc;
  const scopeText = {
    kailiCity: '凯里市区（不报销）',
    kailiNear: '凯里市近郊（仅交通费）',
    inState: '州内（黔东南州）',
    inProvince: '州外 · 省内',
    outProvince: '州外 · 省外',
    unknown: '待判定',
  }[calc.scope] || '待判定';
  const west = calc.mRate === 120;
  const stdBadge = calc.primaryLodgingStd
    ? (calc.primaryLodgingStd.isPeak
        ? ` <span class="std-badge peak" style="padding:0 5px;font-size:10px">旺季上浮</span>`
        : (calc.primaryLodgingStd.hasPeak ? ` <span class="std-badge off" style="padding:0 5px;font-size:10px">平季</span>` : ''))
    : '';
  const stdBtn = `<button type="button" class="std-inline-btn" id="btnVerifyStdScope" title="打开46号文标准速查并自动带入当前地点、入住日期与职级">核验46号文依据</button>`;
  const displayAreaName = calc.primaryLodgingLoc?.areaName || loc.areaName;
  const multiPerDayNote = calc.n > 1 && calc.globalNightlySum
    ? `（${calc.n}人合计 <b>${calc.globalNightlySum}</b> 元/天）`
    : `（${levelLabel(calc.primaryLevel)}）`;
  const lodgingText = calc.nightly
    ? `${esc(displayAreaName)} 限额 <b>${calc.nightly}</b> 元/人/天${stdBadge}${multiPerDayNote}${calc.lodgingSourcePage ? ` · ${calc.lodgingSourcePage}` : ''}${stdBtn}`
    : `住宿限额：请填写准确的省/市名称${stdBtn}`;
  const displayNights = state.lodging.length ? calc.lodgingNights : calc.nights;
  const nightsMismatchNote = state.lodging.length && calc.nights > 0 && calc.lodgingNights !== calc.nights ? `（行程 ${calc.nights} 晚）` : '';
  $('scopeInfo').innerHTML = `区域：<b>${scopeText}</b>${state.scopeOverride !== 'auto' ? '（手动）' : ''} · 伙食 <b>${calc.mRate}</b> 元/天${west ? '（藏青新）' : ''} · 市内交通 <b>${calc.tRate}</b> 元/天${state.officialCar ? '（公务派车不报）' : ''}<br>${lodgingText} · 共 ${displayNights} 晚${nightsMismatchNote}`;
  const btnScopeStd = $('btnVerifyStdScope');
  if (btnScopeStd) {
    btnScopeStd.onclick = () => openStdLookup({
      query: state.lodging[0]?.city || state.destination || '',
      checkIn: state.lodging[0]?.checkIn || state.start || '',
      checkOut: state.lodging[0]?.checkOut || state.end || '',
      level: calc.primaryLevel,
    });
  }

  // 费用汇总表
  const rows = [
    ['城市间交通费', calc.transport],
    ['伙食补助费', calc.meal],
    ['市内交通费', calc.transit],
    ['住宿费（实报）', calc.lodgingClaim],
    ['其他杂费', calc.miscTotal],
  ];
  $('totals').innerHTML = `<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>¥ ${yuan(v)}</td></tr>`).join('')}<tr class="sum"><td>报销总额（${calc.invoiceCount} 张单据）</td><td>¥ ${yuan(calc.total)}</td></tr></table>`;

  // Tab 徽章计数
  $('nLegs').textContent = state.legs.length;
  $('nLodging').textContent = state.lodging.length;
  $('nMisc').textContent = state.misc.length;
  const warnCount = calc.warnings.filter((w) => w.level === 'error' || w.level === 'warn').length;
  const nWarnEl = $('nWarn');
  nWarnEl.textContent = warnCount;
  nWarnEl.classList.toggle('has-warn', warnCount > 0);

  // 顶部与右侧阻断状态指示（事前审批单可单独放行，事后全套报销强阻断）
  const badge = $('readyBadge');
  const banner = $('blockBanner');
  const isPreApprovalReady = !calc.canExport && calc.canExportApproval && !calc.hasAnyExpenseEvidence && !state.officialCar && !state.allowNoTicket;
  if (blankInit) {
    badge.className = 'ready-badge';
    badge.textContent = '待导入票据';
    badge.onclick = () => $('btnOpen')?.click();
    banner.classList.add('hidden');
  } else if (calc.canExport) {
    badge.className = 'ready-badge ok';
    badge.textContent = warnCount ? `可出单（${warnCount} 项提醒）` : '校验通过 · 可直接打印';
    badge.onclick = () => { activeTab = 'warnings'; renderTab(); };
    banner.classList.add('hidden');
  } else if (isPreApprovalReady) {
    badge.className = 'ready-badge pre-ok';
    badge.textContent = '可先出审批单（待补票据）';
    badge.onclick = () => { activeDoc = 'approval'; renderDocs(); };
    banner.innerHTML = `<span><b>事前审批就绪：</b>尚未导入费用票据，可先打印/导出《出差审批单》并存为待补票记录；出差归来拖入票据即可续办全套报销单。</span><div style="display:flex;gap:5px;flex-shrink:0"><button type="button" class="mini-btn primary-lite" id="btnPreApprovalExport">导出审批单并存草稿</button><button type="button" class="mini-btn" id="btnPreApprovalPrint">直接打印审批单</button></div>`;
    banner.classList.remove('hidden');
    if ($('btnPreApprovalExport')) {
      $('btnPreApprovalExport').onclick = () => exportSingleDoc('approval', { asDraft: true });
    }
    if ($('btnPreApprovalPrint')) {
      $('btnPreApprovalPrint').onclick = () => printDocs(['approval'], { asDraft: true });
    }
  } else {
    badge.className = 'ready-badge err';
    badge.textContent = `有 ${calc.blockingErrors.length} 项待补全`;
    badge.onclick = () => { activeTab = 'warnings'; renderTab(); };
    const overClassLeg = state.legs.find((l) => calc.legClaims?.[l.id]?.needsApprove);
    banner.innerHTML = `<span><b>出单前需先处理：</b>${esc(calc.blockingErrors[0].msg)}</span><div style="display:flex;gap:5px;flex-shrink:0">${overClassLeg ? `<button type="button" class="mini-btn primary-lite" id="btnFocusApprove">去填核定额</button>` : ''}<button type="button" class="mini-btn" id="btnViewErrs">查看全部(${calc.blockingErrors.length})</button></div>`;
    banner.classList.remove('hidden');
    if (overClassLeg && $('btnFocusApprove')) {
      $('btnFocusApprove').onclick = () => focusOverClassInput(overClassLeg.id);
    }
    $('btnViewErrs').onclick = () => { activeTab = 'warnings'; renderTab(); };
  }

  if (calc?.crossDupList?.length) renderFiles();
  if (renderTabFlag || activeTab === 'warnings') renderTab();
  if (renderDocsFlag && !activeViewerFileId) renderDocs();
  scheduleDraftSave();
}

// ---------------- 中间卡片式明细编辑器 ----------------
function renderTab() {
  // P1-2：卡片重建时保留当前正在编辑的输入框焦点与光标位置（避免改席别/职级丢光标）
  const activeEl = document.activeElement;
  const activeCard = activeEl?.closest?.('#tabBody .card-edit[data-id]');
  const restoreFocus = activeCard && activeEl?.dataset?.k
    ? { id: activeCard.dataset.id, k: activeEl.dataset.k, selStart: activeEl.selectionStart, selEnd: activeEl.selectionEnd }
    : null;

  document.querySelectorAll('.sub-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === activeTab));
  const box = $('tabBody');
  if (activeTab === 'legs') {
    if (!state.legs.length) {
      box.innerHTML = `<div class="empty">暂无交通行程。<br>把火车票、机票、汽车票拖入上方区域，或点击下方手动添加。</div>
        <button type="button" class="addbtn" id="addLeg">＋ 手动添加行程（火车 / 飞机 / 汽车）</button>`;
    } else {
      box.innerHTML = state.legs.map((l) => {
        const lc = calc?.legClaims?.[l.id] || {};
        const warnDate = !l.date;
        const warnAmt = !l.amount && !l.fee;
        const warnRoute = !l.from || !l.to;
        const outRange = Boolean(state.start && state.end && l.date && (daysBetween(l.date, state.start) > 4 || daysBetween(state.end, l.date) > 4));
        const needsCheck = warnDate || warnAmt || warnRoute || lc.needsApprove || outRange || lc.ambiguousMixedClass;
        const codeKey = l.mode === 'plane' ? 'flight' : 'trainNo';
        const codeVal = l.mode === 'plane' ? (l.flight || l.trainNo || '') : (l.trainNo || '');
        const overBar = lc.overClass && !state.officialCar
          ? `<div class="overclass-bar ${lc.needsApprove ? '' : 'approved'}">
              <span><b>超等级（${esc(l.seatClass)}）</b>${lc.needsApprove ? '：请填应乘席别核定报销额（必填）' : `：自理差额 ¥${yuan(lc.selfPay)}`}</span>
              <input data-k="approvedAmount" type="number" step="0.01" min="0" value="${l.approvedAmount ?? ''}" placeholder="核定报销额">
            </div>`
          : '';
        const planeOptMissing = l.mode === 'plane' ? [!codeVal && '航班号(待补)', !l.time && '起飞时刻(待补)'].filter(Boolean) : [];
        const extraBadges = [
          warnDate && '乘机/乘车日期(待补)',
          warnRoute && '起讫站',
          warnAmt && '金额',
          outRange && '日期疑属别次行程',
          lc.ambiguousMixedClass && '合单请指定乘车人/职级',
          ...planeOptMissing,
        ].filter(Boolean).join(' / ');
        const sameDayCount = l.date ? state.legs.filter((x) => x.date === l.date).length : 0;
        const autoExpandR3 = Boolean(
          (calc && calc.n > 1) ||
          lc.ambiguousMixedClass ||
          sameDayCount > 1 ||
          l.travelerLevel ||
          expandedLegIds.has(l.id)
        );
        return `<div class="card-edit ${needsCheck ? 'needs-check' : ''}" data-id="${esc(l.id)}">
          ${extraBadges && !lc.needsApprove ? `<span class="badge-check">请核对：${extraBadges}</span>` : ''}
          <div class="card-row leg-r1">
            <label class="cf"><span>乘车/乘机日期</span><input data-k="date" type="date" value="${esc(l.date || '')}" class="${warnDate || outRange ? 'field-warn' : ''}"></label>
            <label class="cf"><span>出发地</span><input data-k="from" value="${esc(l.from)}" placeholder="如：凯里南" class="${!l.from ? 'field-warn' : ''}"></label>
            <div class="arrow-sep">→</div>
            <label class="cf"><span>到达地</span><input data-k="to" value="${esc(l.to)}" placeholder="如：贵阳北" class="${!l.to ? 'field-warn' : ''}"></label>
            <div class="card-ops">
              ${l.fileId ? `<button type="button" class="mini-btn btn-orig" title="在右侧并排对照原票">原票</button>` : ''}
              <button type="button" class="fx" title="删除此行程并忽略关联票据">✕</button>
            </div>
          </div>
          <div class="card-row leg-r2">
            <label class="cf"><span>交通方式</span>
              <select data-k="mode">${['train', 'plane', 'ship', 'bus', 'car', 'other'].map((m) => `<option value="${m}" ${l.mode === m ? 'selected' : ''}>${MODE_LABEL[m]}</option>`).join('')}</select>
            </label>
            <label class="cf"><span>${l.mode === 'plane' ? '航班号' : '车次'}</span><input data-k="${codeKey}" value="${esc(codeVal)}" placeholder="${l.mode === 'plane' ? '待补 如 CA1234' : '如 G2986'}"></label>
            <label class="cf"><span>席别 / 舱位</span><input data-k="seatClass" value="${esc(l.seatClass)}" placeholder="如：二等座"></label>
            <label class="cf"><span>票价 (元)</span><input data-k="amount" type="number" step="0.01" value="${l.amount || ''}" class="${warnAmt ? 'field-warn' : ''}"></label>
            <label class="cf"><span>机建/附加</span><input data-k="fee" type="number" step="0.01" value="${l.fee || ''}" placeholder="0"></label>
          </div>
          ${!autoExpandR3 ? `<button type="button" class="leg-more-toggle" data-leg-more="${esc(l.id)}">更多字段（乘车人 / 职级 / 时刻）▾</button>` : ''}
          <div class="card-row leg-r3 ${autoExpandR3 ? '' : 'collapsed'}">
            <label class="cf"><span>乘车人（合单选填）</span><input data-k="passenger" value="${esc(l.passenger || '')}" placeholder="自动匹配职级"></label>
            <label class="cf"><span>适用职级</span>
              <select data-k="travelerLevel">
                <option value="" ${!l.travelerLevel ? 'selected' : ''}>自动匹配</option>
                <option value="county" ${l.travelerLevel === 'county' ? 'selected' : ''}>县级及以下</option>
                <option value="prefecture" ${l.travelerLevel === 'prefecture' ? 'selected' : ''}>州级及相当职务</option>
                <option value="provincial" ${l.travelerLevel === 'provincial' ? 'selected' : ''}>省级及相当职务</option>
              </select>
            </label>
            <label class="cf"><span>发车/起飞时刻</span><input data-k="time" type="time" value="${esc(l.time || '')}"></label>
          </div>
          ${overBar}
        </div>`;
      }).join('') +
        `<button type="button" class="addbtn" id="addLeg">＋ 添加行程（火车 / 飞机 / 汽车）</button>
         ${state.officialCar ? '<div class="small" style="margin-top:6px">已勾选公务派车：城市间交通费不计入报销总额，仅作审批单行程记录。</div>' : ''}`;
    }
    bindCardRows(state.legs, '#addLeg', { mode: 'train', from: '凯里', to: '', trainNo: '', flight: '', seatClass: '二等座', amount: 0, approvedAmount: '', fee: 0 });
    box.querySelectorAll('.leg-more-toggle').forEach((btn) => {
      btn.onclick = () => {
        const lid = btn.dataset.legMore;
        if (lid) expandedLegIds.add(lid);
        renderTab();
      };
    });
  } else if (activeTab === 'lodging') {
    if (!state.lodging.length) {
      box.innerHTML = `<div class="empty">暂无住宿发票。<br>拖入酒店或携程/同程代订住宿发票后自动识别金额与入住晚数。</div>
        <button type="button" class="addbtn" id="addLodging">＋ 手动添加住宿发票</button>`;
    } else {
      const dupIds = new Set(calc?.suspectedDupLodgingIds || []);
      const detailMap = new Map((calc?.lodgingDetails || []).map((d) => [d.id, d]));
      box.innerHTML = state.lodging.map((l) => {
        const ld = detailMap.get(l.id);
        const warnNights = !(Number(l.nights) > 0);
        const warnDatesMissing = !l.checkIn || !l.checkOut;
        const warnAmt = !(Number(l.amount) > 0);
        const cardDailyCap = ld?.nightlySum || calc?.globalNightlySum || calc?.nightly || 0;
        const exceedOneNight = Boolean(warnNights && cardDailyCap > 0 && Number(l.amount) > cardDailyCap);
        const isDupLodge = dupIds.has(l.id);
        const needsCheck = warnNights || warnAmt || isDupLodge || warnDatesMissing;
        const checkReasons = [
          exceedOneNight ? '晚数待确认（金额高于单晚标准，请核填晚数以免误判超标）' : (warnNights && '晚数待确认（影响限额！）'),
          !warnNights && warnDatesMissing && '入离店日期待确认',
          warnAmt && '发票金额',
        ].filter(Boolean).join(' / ');
        const cardStdLine = ld && ld.nightlyRate != null
          ? `<div class="small" style="margin-bottom:4px;color:var(--muted)">46号文标准：<b>${esc(ld.areaName)}</b> · <b>${ld.nightlySum != null && calc.n > 1 ? `${ld.nightlySum} 元/天（${calc.n}人）` : `${ld.nightlyRate} 元/人/天`}</b>${ld.isPeak ? ' <span class="std-badge peak" style="padding:0 5px;font-size:10px">旺季上浮</span>' : (ld.hasPeak ? ' <span class="std-badge off" style="padding:0 5px;font-size:10px">平季</span>' : '')}${ld.sourcePage ? ` · ${esc(ld.sourcePage)}` : ''}</div>`
          : '';
        return `<div class="card-edit ${needsCheck ? 'needs-check' : ''}" data-id="${esc(l.id)}">
          ${checkReasons ? `<span class="badge-check">请核对：${checkReasons}</span>` : ''}
          ${l._datesFromFolio ? `<div class="small" style="color:var(--ok)">✓ 入离店日期已自动从酒店附单「${esc(l._datesFromFolio)}」互补回填</div>` : ''}
          ${cardStdLine}
          ${isDupLodge ? `<div class="dup-lodge-bar"><span>疑似与同次住宿发票重复（区间及金额相近）</span><button type="button" class="mini-btn danger btn-ignore-dup">一键忽略重复票</button></div>` : ''}
          <div class="card-row lodge-r1">
            <label class="cf"><span>酒店 / 宾馆名称</span><input data-k="hotel" value="${esc(l.hotel)}" placeholder="酒店名称"></label>
            <label class="cf"><span>住宿晚数</span><input data-k="nights" type="number" min="1" value="${l.nights || ''}" placeholder="待确认" class="${warnNights ? 'field-warn' : ''}"></label>
            <label class="cf"><span>发票金额 (元)</span><input data-k="amount" type="number" step="0.01" value="${l.amount || ''}" class="${warnAmt ? 'field-warn' : ''}"></label>
            <div class="card-ops">
              <button type="button" class="mini-btn btn-std-check" title="带入本条住宿城市与入住日期核验46号文标准">查依据</button>
              ${l.fileId ? `<button type="button" class="mini-btn btn-orig" title="在右侧并排对照原票核对备注栏">原票</button>` : ''}
              <button type="button" class="fx" title="删除此住宿记录">✕</button>
            </div>
          </div>
          <div class="card-row lodge-r2">
            <label class="cf"><span>入住日期</span><input data-k="checkIn" type="date" value="${esc(l.checkIn || '')}" class="${warnDatesMissing ? 'field-warn' : ''}"></label>
            <label class="cf"><span>离店日期</span><input data-k="checkOut" type="date" value="${esc(l.checkOut || '')}" class="${warnDatesMissing ? 'field-warn' : ''}"></label>
            <label class="cf"><span>开票日期</span><input data-k="invoiceDate" type="date" value="${esc(l.invoiceDate || '')}"></label>
            <label class="cf"><span>住宿城市</span><input data-k="city" value="${esc(l.city || '')}" placeholder="多城可填"></label>
          </div>
        </div>`;
      }).join('') +
        `<button type="button" class="addbtn" id="addLodging">＋ 添加住宿发票</button>
         ${calc.lodgingLimit ? `<div class="small" style="margin-top:6px">住宿总限额：<b>${yuan(calc.lodgingLimit)} 元</b>（按 ${calc.lodgingNights} 晚核算）${calc.lodgingCrossSeason ? '（跨淡/旺季逐晚拆算）' : calc.lodgingHasPeak ? '（含旺季上浮）' : ''}${calc.isMultiCityLodging ? '（多城分段核算）' : ''}${calc.lodgingBreakdownText ? `<br>${esc(calc.lodgingBreakdownText)}` : ''} ${calc.hasUnconfirmedNightsOverLimit ? '；存在未确认晚数的住宿票，请先补填准确晚数后再核定是否超标' : (calc.lodgingTotal > calc.lodgingLimit ? `；发票 ${yuan(calc.lodgingTotal)} 元超出 ${yuan(calc.lodgingTotal - calc.lodgingLimit)} 元自理` : '（限额内据实报销）')} <button type="button" class="std-inline-btn" id="btnVerifyStdTab">核验46号文依据</button></div>` : ''}`;
      const btnTabStd = $('btnVerifyStdTab');
      if (btnTabStd) {
        btnTabStd.onclick = () => openStdLookup({
          query: state.lodging[0]?.city || state.destination || '',
          checkIn: state.lodging[0]?.checkIn || state.start || '',
          checkOut: state.lodging[0]?.checkOut || state.end || '',
          level: calc.primaryLevel,
        });
      }
    }
    bindCardRows(state.lodging, '#addLodging', { hotel: '', checkIn: state.start || '', checkOut: state.end || '', nights: calc.nights || 1, invoiceDate: state.end || '', city: '', amount: 0, cities: [] });
  } else if (activeTab === 'misc') {
    if (!state.misc.length) {
      box.innerHTML = `<div class="empty">暂无其他费用。<br>会务注册费、培训费等合规差旅杂费可在此填报。<br><span class="small">说明：退改签费、订票费、交通意外保险费及市内打车票按学院规定不予报销。</span></div>
        <button type="button" class="addbtn" id="addMisc">＋ 添加其他费用</button>`;
    } else {
      box.innerHTML = state.misc.map((m) => `<div class="card-edit" data-id="${esc(m.id)}">
        <div class="card-row misc-r1">
          <label class="cf"><span>费用项目名称</span><input data-k="item" value="${esc(m.item)}" placeholder="如：会务注册费 / 培训费"></label>
          <label class="cf"><span>金额 (元)</span><input data-k="amount" type="number" step="0.01" value="${m.amount || ''}"></label>
          <label class="cf"><span>发生日期</span><input data-k="date" type="date" value="${esc(m.date || '')}"></label>
          <div class="card-ops">
            ${m.fileId ? `<button type="button" class="mini-btn btn-orig" title="对照原票">原票</button>` : ''}
            <button type="button" class="fx" title="删除">✕</button>
          </div>
        </div>
      </div>`).join('') +
        `<button type="button" class="addbtn" id="addMisc">＋ 添加其他费用</button>
         <div class="small" style="margin-top:6px">提示：伙食补助与市内交通已按天包干，个人餐饮、市内打车、退改签及保险费不计入报销范围。</div>`;
    }
    bindCardRows(state.misc, '#addMisc', { item: '', amount: 0, date: state.start || '' });
  } else {
    box.innerHTML = calc.warnings.length
      ? calc.warnings.map((w) => {
          const isLodgingWarn = /住宿|午休房|限额/.test(w.msg);
          const isOverClassWarn = /超等级|核定报销额/.test(w.msg);
          const btn = isLodgingWarn
            ? ' <button type="button" class="std-inline-btn btn-warn-std">核验46号文依据</button>'
            : isOverClassWarn
              ? ' <button type="button" class="std-inline-btn btn-warn-approve">去填核定额</button>'
              : '';
          return `<div class="warn ${w.level}"><b>${w.blocking ? '[阻断] ' : ''}</b>${esc(w.msg)}${btn}${w.cite ? `<span class="cite">政策依据：${esc(w.cite)}</span>` : ''}</div>`;
        }).join('')
      : '<div class="empty">全部校验通过，暂无异常提示。</div>';
    box.querySelectorAll('.btn-warn-std').forEach((btn) => {
      btn.onclick = () => openStdLookup({
        query: state.lodging[0]?.city || state.destination || '',
        checkIn: state.lodging[0]?.checkIn || state.start || '',
        checkOut: state.lodging[0]?.checkOut || state.end || '',
        level: calc?.primaryLevel || state.level,
      });
    });
    box.querySelectorAll('.btn-warn-approve').forEach((btn) => {
      btn.onclick = () => focusOverClassInput();
    });
  }

  if (restoreFocus) {
    const target = $('tabBody')?.querySelector(`.card-edit[data-id="${restoreFocus.id}"] [data-k="${restoreFocus.k}"]`);
    if (target) {
      target.focus();
      if (typeof restoreFocus.selStart === 'number' && target.setSelectionRange) {
        try { target.setSelectionRange(restoreFocus.selStart, restoreFocus.selEnd); } catch { /* ignore */ }
      }
    }
  }
}

function bindCardRows(arr, addSel, blank) {
  $('tabBody').querySelectorAll('.card-edit[data-id]').forEach((card) => {
    const item = arr.find((x) => x.id === card.dataset.id);
    if (!item) return;
    card.querySelectorAll('[data-k]').forEach((inp) => {
      const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        pushUndo();
        const k = inp.dataset.k;
        item[k] = inp.type === 'number' ? (inp.value === '' ? '' : Number(inp.value)) : inp.value;
        if ((k === 'checkIn' || k === 'checkOut') && item.checkIn && item.checkOut) {
          const diff = nightsBetween(item.checkIn, item.checkOut);
          if (diff > 0) {
            item.nights = diff;
            const nInp = card.querySelector('[data-k="nights"]');
            if (nInp) nInp.value = diff;
          }
        }
        // 切换交通席别/适用职级或修改住宿日期/晚数/城市时即时同步重建卡片，实时刷新核定额与46号文单晚标准（且已保留光标）
        recompute(true, k === 'mode' || k === 'seatClass' || k === 'travelerLevel' || k === 'approvedAmount' || k === 'checkIn' || k === 'checkOut' || k === 'nights' || k === 'city');
      });
    });
    const ignoreDupBtn = card.querySelector('.btn-ignore-dup');
    if (ignoreDupBtn) {
      ignoreDupBtn.onclick = () => card.querySelector('.fx')?.click();
    }
    const stdBtn = card.querySelector('.btn-std-check');
    if (stdBtn) {
      stdBtn.onclick = () => openStdLookup({
        query: item.city || state.destination || '',
        checkIn: item.checkIn || state.start || '',
        checkOut: item.checkOut || state.end || '',
        level: calc?.primaryLevel || state.level,
      });
    }
    const origBtn = card.querySelector('.btn-orig');
    if (origBtn) origBtn.onclick = () => openViewer(item.fileId);
    card.querySelector('.fx').onclick = () => {
      pushUndo(true);
      const removedFileId = item.fileId || '';
      const i = arr.indexOf(item);
      if (i >= 0) arr.splice(i, 1);
      // P1-01：若该明细关联的原文件已无其他明细引用，同步标记忽略并重算元数据与清理草稿缓存图
      if (removedFileId) {
        const stillUsed =
          state.legs.some((l) => l.fileId === removedFileId) ||
          state.lodging.some((l) => l.fileId === removedFileId) ||
          state.misc.some((m) => m.fileId === removedFileId);
        if (!stillUsed) {
          const rf = state.files.find((f) => f.id === removedFileId);
          if (rf) rf.ignored = true;
        }
      }
      gcDraftPreviews();
      recomputeAutoMeta();
      syncForm();
      renderFiles();
      recompute(true);
    };
  });
  const add = $(addSel.slice(1));
  if (add) {
    add.onclick = () => {
      pushUndo(true);
      arr.push({ id: uid(), ...blank, date: blank.date ?? state.start ?? '' });
      recompute(true);
    };
  }
}

// ---------------- 右侧单据预览（默认全貌缩放 + 手动缩放控制 + 消除双滚动条 P1-9） ----------------
const PAPER = { portrait: [794, 1123], landscape: [1123, 794] };
function computeDocFitScale(w, h) {
  const wrap = $('previewWrap');
  // 留出容器 padding(24px) 与纵向滚动条余量(16px)，防止触发多余横向滚动条
  const availW = Math.max(240, (wrap?.clientWidth || 640) - 40);
  const availH = Math.max(240, (wrap?.clientHeight || 720) - 28);
  return Math.max(0.3, Math.min(availW / w, availH / h, 1));
}

function applyDocZoom() {
  const fr = $('preview');
  const sizer = $('previewSizer');
  const wrap = $('previewWrap');
  if (!fr || !sizer || !wrap || sizer.classList.contains('hidden')) return;
  const { w, h, pages, gap } = lastDocMeta;
  const scale = docZoomMode === 'fit' ? computeDocFitScale(w, h) : Math.max(0.3, Math.min(2.2, docZoomScale));
  docZoomScale = scale;
  const naturalH = h * pages + gap * (pages - 1);
  fr.style.width = `${w}px`;
  fr.style.height = `${naturalH}px`;
  fr.style.transform = `scale(${scale})`;
  sizer.style.width = `${Math.floor(w * scale)}px`;
  sizer.style.height = `${Math.floor(naturalH * scale)}px`;
  const zoomLabel = $('docZoomVal');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

function renderDocs() {
  if (_renderRAF) cancelAnimationFrame(_renderRAF);
  _renderRAF = requestAnimationFrame(() => { _renderRAF = null; _doRenderDocs(); });
}

function _doRenderDocs() {
  const tabs = $('docTabs');
  if (!tabs.children.length) {
    tabs.innerHTML = DOC_LIST.map((d) => `<button type="button" data-doc="${d.id}" title="${esc(d.name)}">${esc(d.shortName || d.name)}</button>`).join('');
  }
  [...tabs.children].forEach((b) => b.classList.toggle('on', b.dataset.doc === activeDoc));
  const doc = DOC_LIST.find((d) => d.id === activeDoc);
  const sizer = $('previewSizer');
  const fr = $('preview');
  if (isBlankInitialState()) {
    $('emptyDoc').classList.remove('hidden');
    if (sizer) sizer.classList.add('hidden');
    $('docHint').textContent = '拖入票据即可预览';
    return;
  }
  const rendered = renderDoc(activeDoc, state);
  const pages = rendered.bodies.length;
  if (!pages) {
    $('emptyDoc').classList.remove('hidden');
    if (sizer) sizer.classList.add('hidden');
    return;
  }
  if (sizer) sizer.classList.remove('hidden');
  $('emptyDoc').classList.add('hidden');
  const [w, h] = PAPER[doc.orientation];
  const land = doc.orientation === 'landscape';
  const [pad, padX] = doc.pad || (land ? [32, 32] : [36, 40]);
  const gap = 22;
  lastDocMeta = { w, h, pages, gap };
  applyDocZoom();
  const html = toHtml(rendered).replace(
    '</head>',
    `<style>html,body{margin:0;padding:0;overflow:hidden;background:#e3e8ef}body{display:flex;flex-direction:column;gap:${gap}px}.doc{width:${w}px;min-height:${h}px;background:#fff;box-shadow:0 2px 10px rgba(15,23,42,.16);padding:${pad}px ${padX}px}</style></head>`
  );
  fr.srcdoc = html;
  $('docHint').textContent = `${pages} 页 · A4${land ? '横' : '纵'}`;
}

// ---------------- 46号文差旅住宿标准速查与页码溯源弹窗 ----------------
function openStdLookup({ query = '', checkIn = '', checkOut = '', level = '' } = {}) {
  const overlay = $('stdOverlay');
  if (!overlay) return;
  $('stdSearch').value = query;
  $('stdCheckIn').value = checkIn;
  $('stdCheckOut').value = checkOut;
  $('stdLevel').value = resolvePolicyTier(level || calc?.primaryLevel || state.level || 'county');
  overlay.classList.remove('hidden');
  renderStdResults();
  setTimeout(() => $('stdSearch').focus(), 40);
}

function renderStdResults() {
  const box = $('stdResults');
  if (!box) return;
  const q = $('stdSearch').value.trim();
  const checkIn = $('stdCheckIn').value;
  const checkOut = $('stdCheckOut').value;
  const level = $('stdLevel').value || 'county';
  const levelIdx = { provincial: 0, prefecture: 1, county: 2 }[level] ?? 2;
  const lvName = { provincial: '省级（部级）', prefecture: '州级（厅局级）', county: '县级及以下（其他人员）' }[level];
  const rows = searchLodgingStandards(q, { checkIn, checkOut, level });

  if (!rows.length) {
    box.innerHTML = `<div class="empty">未找到与「${esc(q)}」匹配的 46 号文地区条目。<br>可尝试输入省份、地级市或常见机场名（如：海口、三亚、洛阳、咸阳机场、克州、海拉尔）。</div>`;
    return;
  }

  const isKailiQuery = /凯里|大十字|洗马河|城西|西门|湾溪|白果井|开怀|鸭塘|白午|三棵树|高新区|下司/.test(q);
  const kailiBanner = isKailiQuery
    ? `<div class="std-kaili-warn"><b>学院本地例外规则（46号文第二十七条 · 原PDF第8页）：</b>驻凯里市区单位工作人员在凯里市区（大十字、洗马河、城西、西门、湾溪、白果井、开怀、鸭塘、白午等 9 个街道）执行公务<b>不报销差旅费及住宿费</b>；到三棵树镇、黔东南高新区、下司镇执行公务仅凭据报销交通费。</div>`
    : '';

  box.innerHTML = kailiBanner + rows.slice(0, 40).map((r, idx) => {
    const a = r.active;
    const bd = r.breakdown;
    const isCross = Boolean(bd?.isCrossSeason);
    const aliasHtml = r.matchedAlias ? `<span class="std-alias-tag">匹配：${esc(r.matchedAlias)}</span>` : '';
    const badgeHtml = !checkIn
      ? (r.peak ? `<span class="std-badge peak">有旺季上浮：${esc(r.peak.label)}</span>` : '<span class="std-badge off">全年统一标准</span>')
      : isCross
        ? `<span class="std-badge cross">跨淡旺季（逐晚拆算）</span>`
        : a.isPeak
          ? `<span class="std-badge peak">旺季上浮（${esc(r.peak.label)}）</span>`
          : `<span class="std-badge off">${r.peak ? '平季标准' : '全年统一标准'}</span>`;
    const activeRateHtml = isCross
      ? `<span class="std-rate-big">${esc(bd.segments.map((s) => s.unitSum).join(' / '))} <small>元/人·天（分月）</small></span>`
      : `<span class="std-rate-big">${a.rate} <small>元/人·天 · ${esc(lvName)}</small></span>`;
    const peakRowHtml = r.peak
      ? `<tr class="peak-row"><td>旺季（${esc(r.peak.label)}）</td><td>${r.peak.std[0]}</td><td>${r.peak.std[1]}</td><td>${r.peak.std[2]}</td></tr>`
      : '';
    const calcHtml = bd && checkIn
      ? `<div class="std-calc-bar"><b>${esc(checkIn)}${checkOut && checkOut > checkIn ? ` 至 ${esc(checkOut)}（共 ${r.stayDates.length} 晚）` : '（单晚参考）'}：</b>${esc(bd.formulaText)}</div>`
      : '';
    const noteHtml = r.note ? `<div class="small" style="color:#92400e">说明：${esc(r.note)}</div>` : '';

    return `<div class="std-card ${q && idx === 0 ? 'is-hit' : ''}">
      <div class="std-card-top">
        <span class="std-card-title">${esc(r.province)} · ${esc(r.name)}${aliasHtml}</span>
        <div class="std-badges">${badgeHtml}${activeRateHtml}</div>
      </div>
      <table class="std-tbl">
        <thead><tr><th>执行时段</th><th>省级 / 部级</th><th>州级 / 厅（局）级</th><th>县级及以下 / 其他人员</th></tr></thead>
        <tbody>
          <tr><td>${r.peak ? '平季（其余时段）' : '全年统一'}</td><td style="${levelIdx === 0 ? 'font-weight:700;color:var(--primary)' : ''}">${r.std[0]}</td><td style="${levelIdx === 1 ? 'font-weight:700;color:var(--primary)' : ''}">${r.std[1]}</td><td style="${levelIdx === 2 ? 'font-weight:700;color:var(--primary)' : ''}">${r.std[2]}</td></tr>
          ${peakRowHtml}
        </tbody>
      </table>
      ${calcHtml}
      ${noteHtml}
      <div class="std-src"><b>权威依据：</b>《黔东南州州级党政机关差旅费管理办法》（${esc(LODGING_SOURCE_DOC)}）<b>${esc(r.sourcePage)}</b> · ${esc(r.sourceTable)}（原表条目：${esc(r.entryName)}）</div>
    </div>`;
  }).join('') + (rows.length > 40 ? `<div class="small center" style="padding:4px">共匹配 ${rows.length} 条，已显示前 40 条，请输入更具体的城市名缩小范围。</div>` : '');
}

// ---------------- 打印与导出（事前审批单分级放行 + 事后报销强阻断 + 导出自动归档） ----------------
function isApprovalOnlyTargets(targetDocIds) {
  return Array.isArray(targetDocIds) && targetDocIds.length > 0 && targetDocIds.every((id) => id === 'approval');
}

function ensureCanExport(targetDocIds = null) {
  validationTriggered = true;
  updateRequiredFieldHighlights();
  const approvalOnly = isApprovalOnlyTargets(targetDocIds);
  const ok = approvalOnly ? Boolean(calc?.canExportApproval) : Boolean(calc?.canExport);
  const errs = approvalOnly ? (calc?.approvalBlockingErrors || []) : (calc?.blockingErrors || []);
  if (!calc || !ok) {
    const overClassLeg = !approvalOnly ? state.legs.find((l) => calc?.legClaims?.[l.id]?.needsApprove) : null;
    const reasons = errs.map((e, i) => `${i + 1}. ${e.msg}`).join('\n');
    alert(`当前${approvalOnly ? '出差审批单' : '报销单'}存在关键问题，暂无法打印或导出：\n\n${reasons}\n\n请按提示补全后再出单。`);
    if (overClassLeg && errs.length === 1) {
      focusOverClassInput(overClassLeg.id);
    } else {
      activeTab = 'warnings';
      renderTab();
    }
    return false;
  }
  // P1-6：手动修改单据张数与系统识别数不一致时，导出前做一次轻确认（仅审批单无需确认票据张数）
  if (!approvalOnly && state.invoiceCountOverride !== '' && state.invoiceCountOverride != null && Number(state.invoiceCountOverride) !== calc.autoInvoiceCount) {
    if (!confirm(`系统识别到 ${calc.autoInvoiceCount} 张有效票据，当前手动填写单据张数为 ${calc.invoiceCount} 张。\n\n确定按 ${calc.invoiceCount} 张打印/导出吗？`)) {
      $('fInvoiceCount')?.focus();
      return false;
    }
  }
  return true;
}

function fileBase(name) {
  const who = state.travelers.split(/[,，、;；\s]+/)[0] || '差旅';
  const dest = (state.destination || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 8);
  return `${who}_${state.start || today()}${dest ? '_' + dest : ''}_${name}`;
}

function getExportableDocs(includeCollage = true) {
  return DOC_LIST.filter((d) => {
    if (d.id === 'collage') {
      if (!includeCollage) return false;
      return state.files.some((f) => !f.duplicateOf && !f.ignored && ['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind));
    }
    return true;
  });
}

async function refreshClaimedFingerprints() {
  if (!window.desk?.getClaimedFingerprints) return;
  try {
    claimedFingerprints = (await window.desk.getClaimedFingerprints()) || [];
  } catch {
    claimedFingerprints = [];
  }
}

async function finalizeAfterExportOrPrint({ asDraft = false, actionLabel = '导出' } = {}) {
  const autoStatus = asDraft ? 'draft' : (state.reimbStatus === 'draft' ? 'pending' : (state.reimbStatus || 'pending'));
  if (state.cleanAfterExport) {
    performReset({ keepProfile: false });
    showToast(`已完成${actionLabel}，公用电脑无痕模式已清空本机草稿痕迹`, '', null, 5500);
    return;
  }
  if (window.desk?.saveRecord) {
    await saveCurrentRecord({ silent: true, autoStatus });
  }
}

async function printDocs(ids, { asDraft = false } = {}) {
  const targetIds = (ids || []).filter((id) => DOC_LIST.some((d) => d.id === id));
  if (!targetIds.length) { showToast('请至少勾选一份要打印的单据'); return; }
  if (!ensureCanExport(targetIds)) return;
  const approvalOnly = isApprovalOnlyTargets(targetIds);
  setStatus('正在准备合并打印…');

  const portraitDocs = [];
  const landscapeDocs = [];
  for (const id of targetIds) {
    const meta = DOC_LIST.find((d) => d.id === id);
    if (!meta) continue;
    const entry = { id, meta, doc: renderDoc(id, state) };
    if (meta.orientation === 'landscape') landscapeDocs.push(entry);
    else portraitDocs.push(entry);
  }

  // 纵向单据通过严格 CSS 作用域隔离合并为 1 次系统打印作业，横向粘贴单单独 1 次，最多 2 次弹窗
  if (portraitDocs.length) {
    const mergedHtml = portraitDocs.length === 1
      ? toHtml(portraitDocs[0].doc)
      : toMergedHtml(portraitDocs.map((x) => ({ id: x.id, doc: x.doc })), 'portrait');
    const jobTitle = portraitDocs.length === 1
      ? portraitDocs[0].meta.name
      : `纵向报销单据合集（${portraitDocs.map((x) => x.meta.shortName).join('、')}）`;
    await window.desk.print(mergedHtml, 'portrait', jobTitle);
  }
  if (landscapeDocs.length) {
    const mergedLand = landscapeDocs.length === 1
      ? toHtml(landscapeDocs[0].doc)
      : toMergedHtml(landscapeDocs.map((x) => ({ id: x.id, doc: x.doc })), 'landscape');
    const landTitle = landscapeDocs.map((x) => x.meta.name).join('、');
    await window.desk.print(mergedLand, 'landscape', landTitle);
  }

  await finalizeAfterExportOrPrint({ asDraft: asDraft || approvalOnly, actionLabel: '打印' });
  setStatus('打印指令已发送，已自动归档至历史记录');
  if (!state.cleanAfterExport) {
    showToast(asDraft || approvalOnly ? '审批单已送印并存为待补票记录' : '打印已送出并自动归档至历史记录（退单可随时重开秒改）');
  }
}

async function exportSingleDoc(id, { asDraft = false } = {}) {
  if (!ensureCanExport([id])) return;
  const approvalOnly = id === 'approval';
  const doc = DOC_LIST.find((d) => d.id === id);
  const html = toHtml(renderDoc(id, state));
  const exportLabel = id === 'list' ? '差旅费报销清单(核算辅助说明)' : doc.name;
  setStatus(`正在生成 ${doc.name} PDF…`);
  const out = await window.desk.toPdf(html, doc.orientation, `${fileBase(exportLabel)}.pdf`);
  if (out) {
    await finalizeAfterExportOrPrint({ asDraft: asDraft || approvalOnly, actionLabel: `导出 ${doc.name}` });
    setStatus(`已导出：${out}`);
    if (!state.cleanAfterExport) {
      showToast(
        asDraft || approvalOnly ? `已导出 ${doc.name} 并存为待补票记录` : `已导出 ${doc.name} 并自动归档至历史记录`,
        '打开所在文件夹',
        () => window.desk.showItem(out)
      );
    }
  } else {
    setStatus('已取消导出');
  }
}

async function exportAllDocs(selectedIds = null, includeOriginals = true) {
  const allTargets = getExportableDocs(true);
  const targets = Array.isArray(selectedIds) && selectedIds.length
    ? allTargets.filter((d) => selectedIds.includes(d.id))
    : allTargets;
  if (!targets.length) { showToast('请至少勾选一份要导出的单据'); return; }
  const targetIds = targets.map((d) => d.id);
  if (!ensureCanExport(targetIds)) return;
  const approvalOnly = isApprovalOnlyTargets(targetIds);

  const docsPayload = targets.map((d, idx) => {
    const label = d.id === 'list' ? '差旅费报销清单(核算辅助说明)' : d.name;
    return {
      id: d.id,
      name: d.name,
      orientation: d.orientation,
      fileName: `${String(idx + 1).padStart(2, '0')}_${fileBase(label)}.pdf`,
      html: toHtml(renderDoc(d.id, state)),
    };
  });

  // Task C1：按明细顺序同步生成规范重命名的原票归档方案（主进程直接字节拷贝，保留电子签章）
  let originalExports = null;
  if (includeOriginals && state.files.length) {
    const plan = buildTravelOriginalArchivePlan(state, calc);
    if (plan.items.length || plan.skipped.length) {
      originalExports = {
        folderName: plan.subDir,
        items: plan.items,
        manifestText: plan.manifestText,
      };
    }
  }

  const folderName = fileBase(approvalOnly ? '出差审批单' : '全套报销单据');
  setStatus(`正在批量生成 ${docsPayload.length} 份 PDF${originalExports ? ' 及原票规范归档' : ''}…`);
  const res = await window.desk.exportBatch(docsPayload, folderName, originalExports);
  if (res && res.dir) {
    await finalizeAfterExportOrPrint({ asDraft: approvalOnly, actionLabel: '批量导出' });
    const origCnt = res.archivedOriginals?.length || 0;
    const msg = `已导出 ${res.files.length} 份 PDF${origCnt ? ` 及 ${origCnt} 份规范原票` : ''}`;
    setStatus(`${msg} 到：${res.dir}`);
    if (!state.cleanAfterExport) {
      showToast(`${msg}，并已自动归档至历史记录`, '打开文件夹', () => window.desk.openPath(res.dir), 6500);
    }
  } else {
    setStatus('已取消批量导出');
  }
}

// ---------------- 打印 / 导出前勾选确认 + 去财务处交单前 5 秒自检弹窗 ----------------
function buildExportChecklistItems() {
  const items = [];
  const total = calc?.total || 0;
  if (total >= 5000) {
    items.push({
      cls: 'chk-urgent',
      text: `⚠️ 本单总额 ¥${yuan(total)}（满 0.5 万元）：须经部门负责人签字后，加找分管院领导审批签字！`,
    });
  } else {
    items.push({
      cls: 'chk-ok',
      text: `✓ 审批权限：金额 ¥${yuan(total)}（0.5 万元以下），由经办人、部门负责人审核签字即可。`,
    });
  }
  const ofdCount = (state.files || []).filter((f) => !f.ignored && !f.duplicateOf && (/\.ofd$/i.test(f.name || '') || f.ext === 'ofd')).length;
  if (ofdCount > 0) {
    items.push({
      cls: 'chk-warn',
      text: `⚠️ 含 ${ofdCount} 张 OFD 原件：拼版仅打印占位框，请务必用 OFD 阅读器单独打印原件附在单据后！`,
    });
  }
  const hasDoc = (state.files || []).some((f) => f.kind === 'doc' && !f.ignored && !f.duplicateOf);
  if (!hasDoc && !String(state.basisDoc || '').trim()) {
    items.push({
      cls: 'chk-warn',
      text: 'ℹ️ 尚未附出差通知/邀请函：请确认随单附上纸质审批文件或通知复印件。',
    });
  }
  if (calc?.studentCount > 0) {
    items.push({
      cls: 'chk-warn',
      text: `ℹ️ 本单含 ${calc.studentCount} 名随行学生：已按规定仅报城市间交通与住宿，不发伙食与市内交通包干补助。`,
    });
  }
  items.push({ cls: '', text: '✓ 每张原始车票/发票背面或空白处均需经办人用蓝黑/黑色签字笔手写签字。' });
  items.push({ cls: '', text: '✓ 粘贴单装订线左侧留白不粘票，右侧合计金额与《报销明细表》单据张数保持一致。' });
  return items;
}

function openExportModal(mode = 'export') {
  pendingExportMode = mode === 'print' ? 'print' : 'export';
  const overlay = $('exportOverlay');
  if (!overlay) {
    if (pendingExportMode === 'print') printDocs(getExportableDocs(false).map((d) => d.id));
    else exportAllDocs();
    return;
  }
  const isPrint = pendingExportMode === 'print';
  const isPreApprovalOnly = Boolean(calc && !calc.canExport && calc.canExportApproval && !calc.hasAnyExpenseEvidence && !state.officialCar && !state.allowNoTicket);
  const hasVouchers = state.files.some((f) => !f.duplicateOf && !f.ignored && ['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind));

  $('exportModalTitle').textContent = isPrint ? '打印报销单据确认（纵向自动合并为 1 次打印）' : '批量导出 PDF 与原票归档确认';
  $('btnConfirmExport').textContent = isPrint ? '确认开始打印' : '选择文件夹并导出';

  const docRows = DOC_LIST.map((d) => {
    const disabled = (d.id === 'collage' && !hasVouchers) || (isPreApprovalOnly && d.id !== 'approval');
    let checked = !disabled;
    if (d.id === 'collage' && isPrint && !hasVouchers) checked = false;
    const tag = d.id === 'list' ? '选交 · 核算说明'
      : d.id === 'collage' ? (hasVouchers ? '2合1高清可扫码' : '暂无可拼版发票')
      : d.orientation === 'landscape' ? '横向 A4' : '纵向 A4';
    return `<label class="chk" style="${disabled ? 'opacity:.5' : ''}">
      <input type="checkbox" class="exp-doc-chk" value="${d.id}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
      <span>${esc(d.name)}</span><span class="doc-tag">(${tag})</span>
    </label>`;
  }).join('');
  $('exportDocChecks').innerHTML = docRows;

  const wrapOrig = $('wrapExportOrig');
  const chkOrig = $('chkExportOrig');
  if (wrapOrig) wrapOrig.classList.toggle('hidden', isPrint);
  if (chkOrig) chkOrig.checked = state.exportOriginalFiles !== false && state.files.length > 0;
  const chkClean = $('chkCleanAfterExport');
  if (chkClean) chkClean.checked = Boolean(state.cleanAfterExport);

  const checklist = buildExportChecklistItems();
  $('exportChecklist').innerHTML = checklist.map((it) => `<li class="${it.cls}">${esc(it.text)}</li>`).join('');
  $('exportFootNote').textContent = isPrint
    ? '提示：纵向单据将自动合并为 1 次打印，横向粘贴单 1 次打印（按 Enter 确认）'
    : '提示：将同时自动保存至历史记录，财务退单可随时重开秒改（按 Enter 确认）';

  overlay.classList.remove('hidden');
}

function confirmExportModal() {
  const overlay = $('exportOverlay');
  const selectedIds = [...document.querySelectorAll('.exp-doc-chk:checked')].map((el) => el.value);
  const includeOriginals = Boolean($('chkExportOrig')?.checked);
  const cleanAfter = Boolean($('chkCleanAfterExport')?.checked);
  state.exportOriginalFiles = includeOriginals;
  state.cleanAfterExport = cleanAfter;
  overlay?.classList.add('hidden');
  if (!selectedIds.length) {
    showToast('请至少勾选一份单据');
    return;
  }
  if (pendingExportMode === 'print') {
    printDocs(selectedIds);
  } else {
    exportAllDocs(selectedIds, includeOriginals);
  }
}

// ---------------- 历史记录（财务退单秒改重出 + 原票主进程托管拷贝） ----------------
async function refreshHistoryCount() {
  if (!window.desk?.listRecords) return [];
  const list = await window.desk.listRecords();
  const badge = $('nHistory');
  badge.textContent = list.length;
  badge.classList.toggle('hidden', list.length === 0);
  return list;
}

async function saveCurrentRecord({ silent = false, autoStatus = '' } = {}) {
  if (!window.desk?.saveRecord) return null;
  if (autoStatus) state.reimbStatus = autoStatus;
  const who = state.travelers.split(/[,，、;；\s]+/)[0] || '未填姓名';
  const title = `${who} · ${state.destination || '未填目的地'} · ${state.start || today()}`;
  const attachments = state.files
    .filter((f) => f.rawB64)
    .map((f) => ({ fileId: f.id, name: f.name, b64: f.rawB64 }));
  const record = {
    id: state.recordId || '',
    title,
    reimbStatus: state.reimbStatus || 'pending',
    total: calc ? calc.total : 0,
    manualFields: [...manualFields],
    state: {
      ...state,
      files: state.files.map((f) => ({ ...f, rawB64: '' })),
    },
  };
  const summary = await window.desk.saveRecord(record, attachments);
  if (summary) {
    state.recordId = summary.id;
    await refreshHistoryCount();
    await refreshClaimedFingerprints();
    if (!silent) {
      showToast(`已保存到历史记录：${summary.title}`);
      setStatus(`已保存记录（${summary.title}）`);
    }
  }
  return summary;
}

async function openHistoryDrawer() {
  const list = await refreshHistoryCount();
  const body = $('historyList');
  if (!list.length) {
    body.innerHTML = '<div class="empty">还没有保存的历史报销记录。<br>点击顶部 <b>「保存记录」</b> 归档后，若财务退单可随时在此一键重新打开修改重出。</div>';
  } else {
    body.innerHTML = list.map((r) => `<div class="hist-card" data-id="${esc(r.id)}">
      <div class="hist-top"><b>${esc(r.title)}</b><span class="hist-amt">¥ ${yuan(r.total)}</span></div>
      <div class="hist-meta">${esc(r.travelers || '未填人')} · ${esc(r.start || '?')} 至 ${esc(r.end || '?')} · ${r.fileCount || 0} 个票据</div>
      <div class="hist-meta">保存于 ${esc((r.updatedAt || '').replace('T', ' ').slice(0, 16))}</div>
      <div class="hist-ops">
        <button type="button" class="mini-btn primary-lite btn-load-rec">打开修改</button>
        <button type="button" class="mini-btn danger btn-del-rec">删除</button>
      </div>
    </div>`).join('');
    body.querySelectorAll('.hist-card').forEach((card) => {
      const id = card.dataset.id;
      card.querySelector('.btn-load-rec').onclick = () => loadHistoryRecord(id);
      card.querySelector('.btn-del-rec').onclick = async () => {
        if (!confirm('确定删除这条历史报销记录及其保存的原票附件吗？')) return;
        await window.desk.deleteRecord(id);
        await refreshClaimedFingerprints();
        if (state.recordId === id) {
          state.recordId = '';
          gcDraftPreviews();
        }
        recompute();
        openHistoryDrawer();
      };
    });
  }
  $('historyOverlay').classList.remove('hidden');
}

async function loadHistoryRecord(id) {
  const res = await window.desk.loadRecord(id);
  if (!res || !res.record) { showToast('记录加载失败'); return; }
  pushUndo();
  const loadedState = { ...DEFAULT_STATE(), ...res.record.state, recordId: res.record.id };
  if (loadedState.meetingFullBoard && !res.record.state?.boardMode) loadedState.boardMode = 'full';
  state = loadedState;
  const restored = res.restoredRawIds || {};
  const att = res.attachments || {};
  for (const f of state.files) {
    if (restored[f.id]) {
      f.rawFileId = restored[f.id].rawFileId;
      f.sourceRecordId = restored[f.id].sourceRecordId;
      f.storedFileName = restored[f.id].storedFileName;
      f.rawB64 = '';
    } else if (att[f.id]) {
      f.rawB64 = att[f.id];
    }
  }
  manualFields = new Set(res.record.manualFields || ['destination', 'start', 'end', 'purpose', 'basisDoc']);
  $('historyOverlay').classList.add('hidden');
  closeViewer();
  await refreshClaimedFingerprints();
  syncForm();
  renderFiles();
  recompute();
  showToast(`已载入历史记录：${res.record.title}`);
  setStatus(`正在编辑历史记录：${res.record.title}`);
}

// ---------------- 常用信息 / 示例 / 新建 ----------------
function setStatus(t) { $('statusText').textContent = t; }

function saveProfile() {
  const p = { travelers: state.travelers, level: state.level, department: state.department, filler: state.filler };
  try {
    localStorage.setItem('tea.profile', JSON.stringify(p));
    showToast('已记住常用出差人信息，下次打开将自动带出');
  } catch {
    showToast('保存失败：本地存储空间不足');
  }
}

function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem('tea.profile') || 'null');
    if (p) Object.assign(state, p);
  } catch { /* ignore */ }
}

function loadDemo() {
  pushUndo();
  const s = DEFAULT_STATE();
  Object.assign(s, {
    travelers: '张明',
    level: 'lecturer',
    department: '教务处',
    purpose: '参加贵州省职业教育教学改革专题培训',
    basisDoc: '关于举办全省职业教育教学改革专题培训班的通知',
    destination: '贵州省贵阳市观山湖区',
    start: '2025-11-20',
    end: '2025-11-22',
    filler: '张明',
    fillDate: '2025-11-22',
  });
  const mk = (kind, name, data, text) => ({
    id: uid(), kind, name, ext: name.split('.').pop(), size: 42000, hash: uid(), bizKey: '',
    data, text: text || '', status: 'done', error: '', path: '', pages: 1, ocr: false, previewUrl: '', rawB64: '',
  });
  s.files.push(mk('train', '去程电子客票_G2986.pdf', { date: '2025-11-20', trainNo: 'G2986', seatClass: '二等座', from: '凯里南', to: '贵阳北', amount: 63, invoiceNo: '25520000000010000001' }, '凯里南站 G2986 贵阳北站 2025年11月20日 08:30开 二等座 票价 ¥63.00'));
  s.files.push(mk('train', '返程电子客票_G2987.pdf', { date: '2025-11-22', trainNo: 'G2987', seatClass: '二等座', from: '贵阳北', to: '凯里南', amount: 63, invoiceNo: '25520000000010000002' }, '贵阳北站 G2987 凯里南站 2025年11月22日 16:40开 二等座 票价 ¥63.00'));
  s.files.push(mk('lodging', '贵阳示例酒店住宿发票.pdf', { hotel: '贵阳观山湖示例酒店', invoiceNo: '25520000000020000001', invoiceDate: '2025-11-22', checkIn: '2025-11-20', checkOut: '2025-11-22', nights: 2, amount: 680, cities: ['贵阳'] }, '住宿服务 价税合计 ¥680.00 入离店日期：2025-11-20至2025-11-22 共2晚'));
  s.files.push(mk('doc', '培训通知.docx', { title: '关于举办全省职业教育教学改革专题培训班的通知', start: '2025-11-20', end: '2025-11-22', place: '贵阳', fullBoard: false, selfBoard: true, isMeeting: true }, '关于举办全省职业教育教学改革专题培训班的通知 费用自理'));
  state = s;
  manualFields = new Set(['destination', 'start', 'end', 'purpose', 'basisDoc', 'fillDate']);
  for (const f of state.files) mergeFileToEntries(f);
  closeViewer();
  showImportNotice([]);
  syncForm();
  renderFiles();
  recompute();
  showToast('已载入示例报销数据，可切换右侧各单据查看效果');
}

async function clearAllLocalData() {
  if (!confirm('确定彻底清除本机保存的全部草稿、历史报销记录、原票附件及常用个人信息吗？此操作不可恢复。')) return;
  if (window.desk?.clearAllData) await window.desk.clearAllData();
  try { localStorage.removeItem('tea.profile'); } catch { /* ignore */ }
  state = DEFAULT_STATE();
  manualFields = new Set();
  undoStack = [];
  updateUndoBtn();
  $('historyOverlay').classList.add('hidden');
  closeViewer();
  showImportNotice([]);
  syncForm();
  renderFiles();
  refreshHistoryCount();
  recompute();
  showToast('已彻底清除全部本地数据');
  setStatus('已清空本机所有草稿、历史记录与常用信息');
}

function performReset({ keepProfile = false } = {}) {
  pushUndo();
  const p = keepProfile
    ? { travelers: state.travelers, level: state.level, department: state.department, filler: state.filler }
    : {};
  state = DEFAULT_STATE();
  Object.assign(state, p);
  manualFields = new Set();
  touchedRequiredFields = new Set();
  validationTriggered = false;
  docZoomMode = 'fit';
  if (window.desk?.clearDraftFiles) window.desk.clearDraftFiles().catch(() => {});
  $('resetOverlay')?.classList.add('hidden');
  closeViewer();
  showImportNotice([]);
  syncForm();
  renderFiles();
  recompute();
  setStatus(keepProfile ? '已新建空白报销单（已保留常用出差人信息）' : '已新建空白报销单（全部信息已清空）');
}

function resetAll(skipConfirm = false) {
  const hasAny =
    state.files.length ||
    state.legs.length ||
    state.lodging.length ||
    state.misc.length ||
    String(state.travelers || '').trim() ||
    String(state.purpose || '').trim() ||
    String(state.destination || '').trim();
  if (skipConfirm || !hasAny) {
    performReset({ keepProfile: false });
    return;
  }
  const chk = $('chkKeepProfile');
  if (chk) chk.checked = false; // 默认不残留上单姓名（P1-5）
  $('resetOverlay')?.classList.remove('hidden');
}

// ---------------- 初始化与全局事件 ----------------
async function init() {
  bindForm();
  loadProfile();

  const info = window.desk ? await window.desk.info() : null;
  if (info) {
    $('ver').textContent = `v${info.version}`;
    if (info.platform === 'darwin') document.body.classList.add('platform-mac');
    else document.body.classList.add('platform-win');
  }

  $('policyNote').textContent = '依据：黔东南财行〔2024〕46号 · 州内伙食80/市内交通30 · 州外100/80';

  // 自动恢复上次未完成的草稿
  if (window.desk?.loadDraft) {
    const draft = await window.desk.loadDraft();
    if (draft && draft.data && draft.data.state) {
      const ds = draft.data.state;
      const hasWork = (ds.files && ds.files.length) || (ds.legs && ds.legs.length) || (ds.lodging && ds.lodging.length) || ds.destination || ds.purpose;
      if (hasWork) {
        const restoredState = { ...DEFAULT_STATE(), ...ds };
        if (restoredState.meetingFullBoard && !ds.boardMode) restoredState.boardMode = 'full';
        state = restoredState;
        manualFields = new Set(draft.data.manualFields || []);
        // P1-06：恢复落盘在 records/draft_files/ 中的高清预览图
        if (window.desk?.loadDraftFile) {
          for (const f of state.files || []) {
            if (f && f.hasDiskPreview && !f.previewUrl) {
              const url = await window.desk.loadDraftFile(f.id).catch(() => '');
              if (url) f.previewUrl = url;
            }
          }
        }
        setStatus('已自动恢复上次未完成的报销草稿');
        const restoredFiles = (state.files || []).filter((f) => !f.ignored && !f.duplicateOf).length;
        showToast(
          `已恢复上次未完成的草稿${restoredFiles ? `（含 ${restoredFiles} 个票据/文件）` : ''}`,
          '清空草稿',
          () => performReset({ keepProfile: false }),
          6500
        );
      }
    }
  }
  await refreshClaimedFingerprints();
  syncForm();
  renderFiles();
  refreshHistoryCount();

  // 拖放（支持整个文件夹多层子目录递归直拖）& 剪贴板粘贴截图友好提示
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const { files, truncated } = await collectDroppedEntries(e.dataTransfer);
    if (truncated) showToast('单次最多导入 200 个文件，已截取前 200 个进行识别', '', null, 5000);
    if (files.length) handleFiles(files);
  });
  window.addEventListener('paste', (e) => {
    const fs = e.clipboardData?.files;
    if (fs && fs.length) {
      e.preventDefault();
      handleFiles(fs);
      return;
    }
    // 仅当焦点不在文本输入框中时，给出清晰的粘贴文件指引
    const tag = (document.activeElement?.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !document.activeElement?.isContentEditable) {
      showToast('剪贴板中未检测到截图数据；如需导入本地 PDF/OFD 文件或整个文件夹，请直接拖入窗口或按 Ctrl/Cmd+O 选择', '', null, 5000);
    }
  });

  // 修复异步文件选择（await Promise.all）+ 新增文件夹整夹导入
  const openFilesDialog = async () => {
    if (!window.desk) return;
    const paths = await window.desk.pickFiles();
    if (paths && paths.length) {
      const files = await Promise.all(paths.map((p) => toNativeFile(p)));
      handleFiles(files);
    }
  };
  const openFolderDialog = async () => {
    if (!window.desk?.pickFolder) return;
    const entries = await window.desk.pickFolder();
    if (entries && entries.length) {
      const files = await Promise.all(entries.map(async (ent) => {
        const f = await toNativeFile(ent.path);
        if (ent.relDir) f._fromDir = ent.relDir;
        return f;
      }));
      handleFiles(files);
    }
  };

  $('btnOpen').onclick = openFilesDialog;
  if ($('btnOpenFolder')) $('btnOpenFolder').onclick = openFolderDialog;
  if ($('btnToggleFiles')) {
    $('btnToggleFiles').onclick = () => {
      filesCollapsed = !filesCollapsed;
      renderFiles();
    };
  }
  const btnLayoutMenu = $('btnLayoutMenu');
  const layoutPopover = $('layoutPopover');
  if (btnLayoutMenu && layoutPopover) {
    const positionLayoutPopover = () => {
      const rect = btnLayoutMenu.getBoundingClientRect();
      const popW = layoutPopover.offsetWidth || 248;
      const popH = layoutPopover.offsetHeight || 190;
      const margin = 8;
      const left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.right - popW));
      const top = Math.max(margin, Math.min(window.innerHeight - popH - margin, rect.bottom + 6));
      layoutPopover.style.left = `${Math.round(left)}px`;
      layoutPopover.style.top = `${Math.round(top)}px`;
    };
    btnLayoutMenu.onclick = (e) => {
      e.stopPropagation();
      const willOpen = layoutPopover.classList.contains('hidden');
      layoutPopover.classList.toggle('hidden');
      if (willOpen) positionLayoutPopover();
    };
    layoutPopover.onclick = (e) => e.stopPropagation();
    document.addEventListener('click', () => layoutPopover.classList.add('hidden'));
    window.addEventListener('resize', () => {
      if (!layoutPopover.classList.contains('hidden')) positionLayoutPopover();
    });
  }
  if ($('btnCancelExport')) $('btnCancelExport').onclick = () => $('exportOverlay')?.classList.add('hidden');
  if ($('btnCancelExportX')) $('btnCancelExportX').onclick = () => $('exportOverlay')?.classList.add('hidden');
  if ($('exportOverlay')) $('exportOverlay').onclick = (e) => { if (e.target === $('exportOverlay')) $('exportOverlay').classList.add('hidden'); };
  if ($('btnConfirmExport')) $('btnConfirmExport').onclick = confirmExportModal;
  window.addEventListener('keydown', (e) => {
    const expOv = $('exportOverlay');
    if (expOv && !expOv.classList.contains('hidden')) {
      if (e.key === 'Escape') { expOv.classList.add('hidden'); return; }
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        confirmExportModal();
      }
      return;
    }
    if (e.key === 'Escape' && layoutPopover && !layoutPopover.classList.contains('hidden')) {
      layoutPopover.classList.add('hidden');
    }
  });
  if ($('btnOnboardOpen')) $('btnOnboardOpen').onclick = openFilesDialog;
  if ($('btnOnboardDemo')) $('btnOnboardDemo').onclick = loadDemo;
  $('btnCancelImport').onclick = () => { if (importAbortController) importAbortController.abort(); };
  if ($('btnCancelReset')) $('btnCancelReset').onclick = () => $('resetOverlay')?.classList.add('hidden');
  if ($('btnCancelResetX')) $('btnCancelResetX').onclick = () => $('resetOverlay')?.classList.add('hidden');
  if ($('resetOverlay')) $('resetOverlay').onclick = (e) => { if (e.target === $('resetOverlay')) $('resetOverlay').classList.add('hidden'); };
  if ($('btnConfirmReset')) $('btnConfirmReset').onclick = () => performReset({ keepProfile: Boolean($('chkKeepProfile')?.checked) });
  $('btnStdLookup').onclick = () => openStdLookup({
    query: state.lodging[0]?.city || state.destination || '',
    checkIn: state.lodging[0]?.checkIn || state.start || '',
    checkOut: state.lodging[0]?.checkOut || state.end || '',
    level: calc?.primaryLevel || state.level || 'county',
  });
  $('btnCloseStd').onclick = () => $('stdOverlay').classList.add('hidden');
  $('stdOverlay').onclick = (e) => { if (e.target === $('stdOverlay')) $('stdOverlay').classList.add('hidden'); };
  ['stdSearch', 'stdCheckIn', 'stdCheckOut', 'stdLevel'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener(el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input', renderStdResults);
  });
  $('btnHistory').onclick = openHistoryDrawer;
  $('btnClearAllData').onclick = clearAllLocalData;
  $('btnCloseHistory').onclick = () => $('historyOverlay').classList.add('hidden');
  $('historyOverlay').onclick = (e) => { if (e.target === $('historyOverlay')) $('historyOverlay').classList.add('hidden'); };
  $('btnSaveRec').onclick = saveCurrentRecord;
  $('btnUndo').onclick = performUndo;
  $('btnDemo').onclick = loadDemo;
  $('btnReset').onclick = resetAll;
  $('btnSaveProfile').onclick = saveProfile;

  document.querySelectorAll('.sub-tabs button').forEach((b) => {
    b.onclick = () => { activeTab = b.dataset.tab; renderTab(); };
  });
  $('docTabs').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) { activeDoc = b.dataset.doc; renderDocs(); }
  };

  $('btnDocZoomOut').onclick = () => {
    docZoomMode = 'manual';
    docZoomScale = Math.max(0.3, Math.round((docZoomScale - 0.1) * 10) / 10);
    applyDocZoom();
  };
  $('btnDocZoomIn').onclick = () => {
    docZoomMode = 'manual';
    docZoomScale = Math.min(2.2, Math.round((docZoomScale + 0.1) * 10) / 10);
    applyDocZoom();
  };
  $('btnDocZoomFit').onclick = () => {
    docZoomMode = 'fit';
    applyDocZoom();
  };
  $('btnPrintDoc').onclick = () => printDocs([activeDoc]);
  $('btnExportDoc').onclick = () => exportSingleDoc(activeDoc);
  $('btnOpenDoc').onclick = () => {
    if (!ensureCanExport([activeDoc])) return;
    const doc = DOC_LIST.find((d) => d.id === activeDoc);
    window.desk?.preview(toHtml(renderDoc(activeDoc, state)), doc.orientation, doc.name, `${fileBase(doc.name)}.pdf`);
  };
  $('btnPrintAll').onclick = () => openExportModal('print');
  $('btnExportAll').onclick = () => openExportModal('export');

  // 原票并排对照视图控制
  $('btnBackDoc').onclick = closeViewer;
  $('btnZoomIn').onclick = () => {
    viewerZoom = Math.min(240, viewerZoom + 20);
    const f = state.files.find((x) => x.id === activeViewerFileId);
    if (f) renderViewerImage(f);
  };
  $('btnZoomOut').onclick = () => {
    viewerZoom = Math.max(40, viewerZoom - 20);
    const f = state.files.find((x) => x.id === activeViewerFileId);
    if (f) renderViewerImage(f);
  };
  $('btnRotate').onclick = () => {
    viewerRotation = (viewerRotation + 90) % 360;
    const f = state.files.find((x) => x.id === activeViewerFileId);
    if (f) renderViewerImage(f);
  };
  $('btnToggleRawText').onclick = () => {
    const raw = $('viewerRawText');
    const img = $('viewerImgWrap');
    const showRaw = raw.classList.contains('hidden');
    raw.classList.toggle('hidden', !showRaw);
    img.classList.toggle('hidden', showRaw);
  };

  // 原生菜单快捷键绑定
  if (window.desk?.onMenuAction) {
    window.desk.onMenuAction((action) => {
      if (action === 'open-files') openFilesDialog();
      else if (action === 'open-folder') openFolderDialog();
      else if (action === 'new-trip') resetAll();
      else if (action === 'save-record') saveCurrentRecord();
      else if (action === 'open-history') openHistoryDrawer();
      else if (action === 'print-all') openExportModal('print');
      else if (action === 'export-all') openExportModal('export');
      else if (action === 'undo') performUndo();
      else if (action === 'load-demo') loadDemo();
      else if (action === 'clear-all-data') clearAllLocalData();
    });
  }

  new ResizeObserver(() => {
    clearTimeout(window.__rzTO);
    window.__rzTO = setTimeout(() => {
      if (!activeViewerFileId) applyDocZoom();
    }, 80);
  }).observe($('previewWrap'));

  recompute();
}

init();
