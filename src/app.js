// ============================================================
// 主界面逻辑：拖入票据 → OCR/解析 → 自动填表 → 实时生成单据
// ============================================================
import { processFile, fmtDateCN, KIND_LABEL, normalizeText } from './parse.js';
import { compute, MODE_LABEL } from './compute.js';
import { renderDoc, toHtml, DOC_LIST, yuan } from './forms.js';
import { RULES, locate, mealRate, transitRate, isWestThree, levelLabel, GUIZHOU_CITIES, QDN_COUNTIES } from './rules.js';

const $ = (id) => document.getElementById(id);
const today = () => new Date().toISOString().slice(0, 10);
const uid = () => Math.random().toString(36).slice(2, 9);

// 将 Electron 对话框选取的文件路径包装成真正的 File 对象，兼容 OCR（createImageBitmap）
async function toNativeFile(filePath) {
  const name = filePath.split(/[\\/]/).pop();
  const b64 = await window.desk.readFile(filePath);
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return new File([bytes.buffer], name, { type: '' });
}

const DEFAULT_STATE = () => ({
  travelers: '', level: 'county', department: '', purpose: '', basisDoc: '', destination: '', scopeOverride: 'auto',
  start: '', end: '', mealDays: null, transitDays: null, officialCar: false, carType: 'own',
  legs: [], lodging: [], misc: [], files: [], meetingFullBoard: false, homeVisitDays: 0, filler: '', fillDate: today(), notes: '',
});
let state = DEFAULT_STATE();
let activeTab = 'legs', activeDoc = 'detail';
let calc = null;
window.__state = state;
// 测试钩子：用 canvas 生成中文票面图片走完整 OCR 流程
let process_merge = false;
window.__testOcr = async (lines, merge) => { process_merge = !!merge;
  const cv = document.createElement('canvas'); cv.width = 1400; cv.height = 200 + lines.length * 90;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.fillStyle = '#000'; ctx.font = '44px "Songti SC","SimSun",serif';
  lines.forEach((t, i) => ctx.fillText(t, 60, 120 + i * 90));
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const file = new File([blob], 'test.png', { type: 'image/png' });
  const f = await processFile(file);
  if (process_merge) { handleFiles([file]); await new Promise((r) => setTimeout(r, 800)); return { kind: f.kind, state: { legs: state.legs, lodging: state.lodging, misc: state.misc, start: state.start, end: state.end, destination: state.destination, purpose: state.purpose, basisDoc: state.basisDoc, files: state.files.map((x) => [x.name, x.kind]) } }; }
  return { kind: f.kind, data: f.data, text: f.text, error: f.error };
};
window.__testFile = async (name, b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const f = await processFile(new File([bytes], name, { type: 'application/octet-stream' }));
  return { kind: f.kind, data: f.data, text: (f.text || '').slice(0, 600), pages: f.pages, error: f.error };
};
window.__docsJson = () => { try { return JSON.stringify(DOC_LIST.map((d) => ({ id: d.id, o: d.orientation, html: toHtml(renderDoc(d.id, state)) }))); } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); } };

const FIELDS = ['travelers', 'level', 'department', 'purpose', 'basisDoc', 'destination', 'scopeOverride', 'start', 'end', 'officialCar', 'meetingFullBoard', 'homeVisitDays', 'filler', 'fillDate', 'notes', 'carType'];
const F = { travelers: 'fTravelers', level: 'fLevel', department: 'fDepartment', purpose: 'fPurpose', basisDoc: 'fBasisDoc', destination: 'fDestination', scopeOverride: 'fScope', start: 'fStart', end: 'fEnd', officialCar: 'fOfficialCar', meetingFullBoard: 'fMeeting', homeVisitDays: 'fHomeVisit', filler: 'fFiller', fillDate: 'fFillDate', notes: 'fNotes', carType: 'fCarType' };

// ---------------- 表单绑定 ----------------
function bindForm() {
  for (const k of FIELDS) {
    const el = $(F[k]);
    if (!el) continue;
    const ev = el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const v = el.type === 'checkbox' ? el.checked : el.value;
      setField(k, v);
    });
  }
  for (const [id, key] of [['fMealDays', 'mealDays'], ['fTransitDays', 'transitDays']]) {
    $(id).addEventListener('input', () => { state[key] = $(id).value === '' ? null : Math.max(0, Number($(id).value) || 0); recompute(false); });
  }
}
function setField(k, v) {
  state[k] = v;
  // 自动修正：结束日期不早于开始日期
  if (k === 'start' || k === 'end') {
    if (k === 'end' && state.start && state.end && state.end < state.start) state.start = state.end, $(F.start).value = state.end;
    if (k === 'start' && state.start && state.end && state.end < state.start) state.end = state.start, $(F.end).value = state.start;
    recompute();
  }
  if (k === 'meetingFullBoard') {
    const d = calc ? calc.days : 0;
    if (v && d > 0) { state.mealDays = Math.min(2, d); state.transitDays = Math.min(2, d); }
    else { state.mealDays = null; state.transitDays = null; }
    recompute();
  }
  recompute();
}
function syncForm() {
  window.__state = state;
  for (const k of FIELDS) { const el = $(F[k]); if (!el) continue; if (el.type === 'checkbox') el.checked = !!state[k]; else el.value = state[k] ?? ''; }
  $('fMealDays').value = state.mealDays ?? '';
  $('fTransitDays').value = state.transitDays ?? '';
  $('carTypeWrap').classList.toggle('hidden', !state.officialCar);
}

// ---------------- 文件处理 ----------------
function showProgress(entry, m) {
  const box = $('progress');
  box.classList.remove('hidden');
  let pct = 0, txt = '';
  if (m.status === 'loading') txt = '加载识别引擎…';
  else if (m.status === 'initializing api' || m.status === 'initializing language') txt = '初始化…';
  else if (m.status === 'recognizing text') { pct = m.progress || 0; txt = `文字识别 ${Math.round(pct * 100)}%`; }
  else if (m.status === 'page') { pct = 1; txt = `第 ${m.page}/${m.total} 页完成`; }
  $('progressBar').style.width = `${Math.round(pct * 100)}%`;
  $('progressText').textContent = `${entry ? entry.name : ''}：${txt}`;
  $('statusText').textContent = $('progressText').textContent;
}
function hideProgress() { $('progress').classList.add('hidden'); }

async function handleFiles(list) {
  const files = [...list].filter((f) => /\.(pdf|jpe?g|png|bmp|webp|tiff?|docx|txt)$/i.test(f.name));
  if (!files.length) { setStatus('没有可识别的文件（支持 PDF/JPG/PNG/DOCX/TXT）'); return; }
  $('drop').classList.remove('over');
  setStatus(`正在处理 ${files.length} 个文件…`);
  for (const f of files) {
    const entry = { id: uid(), name: f.name, path: window.desk?.filePath ? window.desk.filePath(f) : '', size: f.size, kind: 'pending', data: {}, status: 'waiting', error: '', text: '' };
    state.files.push(entry);
    renderFiles();
    const res = await processFile(f, { onProgress: (m) => showProgress(entry, m) });
    Object.assign(entry, { kind: res.kind, data: res.data, text: res.text, pages: res.pages, ocr: res.ocr, error: res.error, status: res.error ? 'error' : 'done' });
    if (!entry.error) mergeFile(entry);
    renderFiles();
    recompute();
  }
  hideProgress();
  setStatus(`已处理 ${files.length} 个文件，请核对左侧出差信息与中间票据明细`);
}

// 自动推断目的地：取住宿/行程中出现最多的非凯里城市，贵州城市加省名
function pickDestination() {
  if (state.destination) return;
  const clean = (s) => String(s || '').replace(/凯里.*/, '').replace(/(站|机场|南站|北站|东站|西站)$/, '').replace(/[南北东西]$/, '');
  const counts = {};
  for (const l of state.lodging) for (const c of l.cities || []) if (!/凯里/.test(c)) counts[clean(c)] = (counts[clean(c)] || 0) + 2;
  for (const l of state.legs) { const c = clean(l.to); if (c) counts[c] = (counts[c] || 0) + 1; }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1]).map((x) => x[0]).find(Boolean);
  if (!best) return;
  const core = GUIZHOU_CITIES.find((c) => best.startsWith(c)) || QDN_COUNTIES.find((c) => best.startsWith(c));
  state.destination = core ? `贵州省${core}${best.slice(core.length)}` : best;
}
function mergeFile(f) {
  mergeFileInner(f);
  pickDestination();
}
function mergeFileInner(f) {
  const d = f.data || {};
  const firstDate = d.date || d.checkIn || d.invoiceDate || '';
  if (firstDate) { if (!state.start) state.start = firstDate; if (!state.end || state.end < firstDate) state.end = firstDate; }
  switch (f.kind) {
    case 'train':
    case 'plane': {
      if (state.legs.some((l) => l.fileId === f.id)) break;
      state.legs.push({ id: uid(), fileId: f.id, mode: f.kind, date: d.date || state.start, from: d.from || '', to: d.to || '', trainNo: d.trainNo || '', flight: d.flight || '', seatClass: d.seatClass || '', amount: d.amount || 0, fee: d.fee || 0 });
      break;
    }
    case 'transport-other': {
      if (state.legs.some((l) => l.fileId === f.id)) break;
      const bus = /客车|班车|大巴|客运|快巴/.test(f.text);
      state.legs.push({ id: uid(), fileId: f.id, mode: bus ? 'bus' : 'car', date: d.date || state.start, from: d.from || '', to: d.to || '', trainNo: '', flight: '', seatClass: '', amount: d.amount || 0, fee: 0 });
      break;
    }
    case 'lodging': {
      if (state.lodging.some((l) => l.fileId === f.id)) break;
      state.lodging.push({ id: uid(), fileId: f.id, hotel: d.hotel || '', invoiceNo: d.invoiceNo || '', invoiceDate: d.invoiceDate || '', checkIn: d.checkIn || '', checkOut: d.checkOut || '', nights: d.nights || (d.checkIn && d.checkOut ? Math.round((new Date(d.checkOut) - new Date(d.checkIn)) / 86400000) : ''), amount: d.amount || 0, cities: d.cities || [] });
      if (d.checkOut && (!state.end || d.checkOut > state.end)) state.end = d.checkOut;
      break;
    }
    case 'invoice-other': {
      if (state.misc.some((m) => m.fileId === f.id)) break;
      state.misc.push({ id: uid(), fileId: f.id, item: d.item || f.name.replace(/\.[^.]+$/, ''), amount: d.amount || 0, date: d.date || '' });
      break;
    }
    case 'doc': {
      if (!state.basisDoc) state.basisDoc = d.title || f.name.replace(/\.[^.]+$/, '');
      if (!state.purpose && (d.isMeeting || d.title)) state.purpose = d.title ? `参加${d.title.replace(/^(关于|关于印发)/, '').replace(/的通知$|的函$/, '')}` : '';
      if (d.start && !state.start) state.start = d.start;
      if (d.end && (!state.end || d.end < state.end)) state.end = d.end;
      if (d.fullBoard) state.meetingFullBoard = true;
      if (d.place && !state.destination) state.destination = d.place;
      break;
    }
  }
  syncForm();
}

function renderFiles() {
  const box = $('fileList');
  box.innerHTML = '';
  for (const f of state.files) {
    const el = document.createElement('div');
    el.className = 'fcard' + (f.status === 'error' ? ' err' : '');
    const icon = /\.pdf$/i.test(f.name) ? 'PDF' : /\.(jpe?g|png|bmp|webp|tiff?)$/i.test(f.name) ? '🖼' : /\.docx?$/i.test(f.name) ? 'W' : 'TXT';
    const tag = f.status === 'pending' ? '处理中…' : f.status === 'waiting' ? '等待' : f.error ? '失败' : KIND_LABEL[f.kind] || '未识别';
    el.innerHTML = `<div class="ficon">${icon}</div>
      <div class="fmain"><b title="${esc(f.name)}">${esc(f.name)}</b><span>${(f.size / 1024).toFixed(0)} KB${f.pages ? ` · ${f.pages} 页` : ''}${f.ocr ? ' · 已OCR' : ''}${f.error ? ' · ' + esc(f.error) : ''}</span></div>
      <span class="ftag ${f.kind === 'doc' ? 'doc' : ''} ${f.error ? 'err' : ''}">${tag}</span>
      <button class="fx" title="查看识别文字 / 移除">✕</button>`;
    el.querySelector('.fmain').onclick = () => toggleText(el, f);
    el.querySelector('.fx').onclick = () => { removeFile(f); };
    box.appendChild(el);
  }
}
function toggleText(el, f) {
  let pre = el.querySelector('pre');
  if (pre) { pre.remove(); return; }
  pre = document.createElement('pre');
  pre.style.cssText = 'grid-column:1/-1;white-space:pre-wrap;font-size:11px;max-height:160px;overflow:auto;background:#f6f8fa;padding:6px;border-radius:6px;margin:0';
  pre.textContent = f.text ? normalizeText(f.text).slice(0, 3000) : '（无识别文本）';
  el.appendChild(pre);
}
function removeFile(f) {
  state.files = state.files.filter((x) => x.id !== f.id);
  state.legs = state.legs.filter((l) => l.fileId !== f.id);
  state.lodging = state.lodging.filter((l) => l.fileId !== f.id);
  state.misc = state.misc.filter((m) => m.fileId !== f.id);
  renderFiles(); recompute();
}

// ---------------- 计算 & 渲染 ----------------
let _recompRAF = null, _renderRAF = null;
function recompute(renderDocsFlag = true) {
  // 防止同一帧内多次重算
  if (_recompRAF) cancelAnimationFrame(_recompRAF);
  _recompRAF = requestAnimationFrame(() => { _recompRAF = null; _doRecompute(renderDocsFlag); });
}
function _doRecompute(renderDocsFlag) {
  // 输入校验：修正非法值
  if (Number(state.homeVisitDays) < 0) state.homeVisitDays = 0;
  if (state.officialCar && state.carType === 'bus') state.carType = 'own'; // 公务派车和长途客车互斥
  for (const l of state.legs) { if (Number(l.amount) < 0) l.amount = 0; if (Number(l.fee) < 0) l.fee = 0; }
  for (const l of state.lodging) { if (Number(l.amount) < 0) l.amount = 0; if (Number(l.nights) < 0) l.nights = 0; }
  for (const m of state.misc) { if (Number(m.amount) < 0) m.amount = 0; }
  calc = compute(state);
  $('fDays').value = calc.days || '';
  $('fMealDays').placeholder = calc.days ? `自动：${calc.days} 天` : '';
  $('fTransitDays').placeholder = calc.days ? `自动：${calc.days} 天` : '';
  // 区域判定
  const loc = calc.loc;
  const scopeText = { kailiCity: '凯里市区', inState: '州内（黔东南州）', inProvince: '州外 · 省内', outProvince: '州外 · 省外', unknown: '无法判定' }[calc.scope] || '';
  const west = calc.mRate === 120;
  const lodgingText = calc.nightly ? `${loc.areaName} 住宿限额 <b>${calc.nightly}</b> 元/人/天（${levelLabel(state.level)}）` : '住宿限额：无法判定目的地，请补全目的地名称';
  $('scopeInfo').innerHTML = `目的地判定：<b>${scopeText}</b>${state.scopeOverride !== 'auto' ? '（手动指定）' : ''}　伙食补助 <b>${calc.mRate}</b> 元/天${west ? '（西藏/青海/新疆）' : ''}　市内交通费 <b>${calc.tRate}</b> 元/天${state.officialCar ? '（公务派车：交通费与市内交通费不报销）' : ''}<br>${lodgingText}　住宿天数 ${calc.nights} 晚`;
  // 合计
  const rows = [['城市间交通费', calc.transport], ['伙食补助费', calc.meal], ['市内交通费', calc.transit], ['住宿费', calc.lodgingClaim], ['杂费', calc.miscTotal]];
  $('totals').innerHTML = `<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${yuan(v)}</td></tr>`).join('')}<tr class="sum"><td>报销总额</td><td>${yuan(calc.total)}</td></tr></table>`;
  // 计数
  $('nLegs').textContent = state.legs.length; $('nLodging').textContent = state.lodging.length; $('nMisc').textContent = state.misc.length;
  $('nWarn').textContent = calc.warnings.filter((w) => w.level === 'error' || w.level === 'warn').length;
  renderTab();
  if (renderDocsFlag) renderDocs();
}

function renderTab() {
  document.querySelectorAll('.sub-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === activeTab));
  const box = $('tabBody');
  if (activeTab === 'legs') {
    box.innerHTML = `<div class="leg head"><div>日期</div><div>出发</div><div>到达</div><div>方式</div><div>车次/航班</div><div>席别</div><div>金额（含费）</div><div></div></div>` +
      state.legs.map((l) => `<div class="leg" data-id="${l.id}">
        <input data-k="date" type="date" value="${l.date}"><input data-k="from" value="${esc(l.from)}"><input data-k="to" value="${esc(l.to)}">
        <select data-k="mode">${['train', 'plane', 'ship', 'bus', 'car', 'other'].map((m) => `<option value="${m}" ${l.mode === m ? 'selected' : ''}>${MODE_LABEL[m]}</option>`).join('')}</select>
        <input data-k="trainNo" value="${esc(l.trainNo)}" placeholder="车次/航班"><input data-k="seatClass" value="${esc(l.seatClass)}" placeholder="席别">
        <input data-k="amount" type="number" step="0.01" value="${l.amount || ''}" title="票价"><button class="fx">✕</button></div>`).join('') +
      `<button class="addbtn" id="addLeg">＋ 添加行程（火车 / 飞机 / 汽车）</button>
       ${state.officialCar ? '<div class="small" style="margin-top:6px">已勾选公务派车：城市间交通费不计入报销金额，仅作行程记录。</div>' : ''}`;
    bindRows(state.legs, '#addLeg', { mode: 'train', trainNo: '', flight: '', seatClass: '', amount: 0, fee: 0 });
  } else if (activeTab === 'lodging') {
    box.innerHTML = `<div class="leg leg-2 head"><div>酒店</div><div>入住</div><div>离店</div><div>晚数</div><div>金额</div><div>发票日期</div><div></div></div>` +
      state.lodging.map((l) => `<div class="leg leg-2" data-id="${l.id}">
        <input data-k="hotel" value="${esc(l.hotel)}"><input data-k="checkIn" type="date" value="${l.checkIn}"><input data-k="checkOut" type="date" value="${l.checkOut}">
        <input data-k="nights" type="number" value="${l.nights}"><input data-k="amount" type="number" step="0.01" value="${l.amount || ''}"><input data-k="invoiceDate" type="date" value="${l.invoiceDate}"><button class="fx">✕</button></div>`).join('') +
      `<button class="addbtn" id="addLodging">＋ 添加住宿发票</button>
       ${calc.lodgingLimit ? `<div class="small" style="margin-top:6px">住宿限额：${calc.nightly} 元/人/天 × ${Math.max(calc.lodgingNights, calc.nights)} 晚 × ${calc.n} 人 = ${yuan(calc.lodgingLimit)} 元${calc.lodgingTotal > calc.lodgingLimit ? `，发票 ${yuan(calc.lodgingTotal)} 元超出 ${yuan(calc.lodgingTotal - calc.lodgingLimit)} 元（自理）` : ''}</div>` : ''}`;
    bindRows(state.lodging, '#addLodging', { hotel: '', checkIn: '', checkOut: '', nights: '', invoiceDate: '', amount: 0 });
  } else if (activeTab === 'misc') {
    box.innerHTML = `<div class="leg leg-3 head"><div>项目（如：订票费、保险费）</div><div>金额</div><div>日期</div><div></div><div></div></div>` +
      state.misc.map((m) => `<div class="leg leg-3" data-id="${m.id}"><input data-k="item" value="${esc(m.item)}"><input data-k="amount" type="number" step="0.01" value="${m.amount || ''}"><input data-k="date" type="date" value="${m.date}"><span></span><button class="fx">✕</button></div>`).join('') +
      `<button class="addbtn" id="addMisc">＋ 添加其他费用</button><div class="small" style="margin-top:6px">订票费、签转或退票费、交通意外保险费（每人次一份）等凭据报销。</div>`;
    bindRows(state.misc, '#addMisc', { item: '', amount: 0, date: '' });
  } else {
    box.innerHTML = calc.warnings.length ? calc.warnings.map((w) => `<div class="warn ${w.level}">${esc(w.msg)}${w.cite ? `<span class="cite">依据：${esc(w.cite)}</span>` : ''}</div>`).join('') : '<div class="empty">没有核对提示</div>';
  }
  box.onscroll = null;
}
function bindRows(arr, addSel, blank) {
  $('tabBody').querySelectorAll('.leg[data-id]').forEach((row) => {
    const item = arr.find((x) => x.id === row.dataset.id);
    row.querySelectorAll('[data-k]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const k = inp.dataset.k;
        item[k] = inp.type === 'number' ? (inp.value === '' ? '' : Number(inp.value)) : inp.value;
        if (k === 'checkOut' && item.checkOut && (!state.end || item.checkOut > state.end)) { state.end = item.checkOut; syncForm(); }
        recompute(false);
      });
    });
    row.querySelector('.fx').onclick = () => { const i = arr.indexOf(item); if (i >= 0) arr.splice(i, 1); recompute(); };
  });
  const add = $(addSel.slice(1));
  if (add) add.onclick = () => { arr.push({ id: uid(), ...blank, date: blank.date ?? state.start }); recompute(); };
}

// MODE_LABEL 统一从 compute.js 导入，不再在本地重复定义

const PAPER = { portrait: [794, 1123], landscape: [1123, 794] };
function renderDocs() {
  // 防抖：避免短时间内多次重建 iframe
  if (_renderRAF) cancelAnimationFrame(_renderRAF);
  _renderRAF = requestAnimationFrame(() => { _renderRAF = null; _doRenderDocs(); });
}
function _doRenderDocs() {
  const tabs = $('docTabs');
  if (!tabs.children.length) tabs.innerHTML = DOC_LIST.map((d) => `<button data-doc="${d.id}">${d.name}</button>`).join('');
  [...tabs.children].forEach((b) => b.classList.toggle('on', b.dataset.doc === activeDoc));
  const doc = DOC_LIST.find((d) => d.id === activeDoc);
  const pages = renderDoc(activeDoc, state).bodies.length;
  const fr = $('preview');
  if (!pages) { $('emptyDoc').classList.remove('hidden'); fr.classList.add('hidden'); return; }
  fr.classList.remove('hidden'); $('emptyDoc').classList.add('hidden');
  const [w, h] = PAPER[doc.orientation];
  const land = doc.orientation === 'landscape';
  const [pad, padX] = doc.pad || (land ? [38, 38] : [45, 53]);
  const scale = Math.min(1, ($('previewWrap').clientWidth - 24) / w);
  const gap = 24;
  fr.style.width = `${w}px`; fr.style.height = `${h * pages + gap * (pages - 1)}px`;
  fr.style.transformOrigin = '0 0'; fr.style.transform = `scale(${scale})`;
  fr.style.left = '12px'; fr.style.top = '12px';
  const html = toHtml(renderDoc(activeDoc, state)).replace('</head>', `<style>body{margin:0;background:#e6e9ee;display:flex;flex-direction:column;gap:${gap}px;padding:${pad}px ${padX}px}.doc{width:${w - padX * 2}px;min-height:${h - pad * 2}px;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.2);padding:0}</style></head>`);
  fr.srcdoc = html;
  $('docHint').textContent = `${doc.name} · ${pages} 页 · A4 ${land ? '横向' : '纵向'}`;
}

function fileBase(name) {
  const who = state.travelers.split(/[,，、;；\s]+/)[0] || '出差';
  return `${who}_${state.start || today()}_${name}`;
}
async function printDocs(ids) {
  for (const id of ids) {
    const doc = DOC_LIST.find((d) => d.id === id);
    const html = toHtml(renderDoc(id, state));
    await window.desk.print(html, doc.orientation);
  }
  setStatus('已发送到打印机');
}
async function exportDocs(ids) {
  for (const id of ids) {
    const doc = DOC_LIST.find((d) => d.id === id);
    const html = toHtml(renderDoc(id, state));
    const r = await window.desk.toPdf(html, doc.orientation, fileBase(doc.name) + '.pdf');
    if (r) setStatus(`已导出：${r}`); else setStatus('已取消导出');
  }
}

// ---------------- 其它 ----------------
function setStatus(t) { $('statusText').textContent = t; }
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function saveProfile() {
  const p = { travelers: state.travelers, level: state.level, department: state.department, filler: state.filler };
  try { localStorage.setItem('tea.profile', JSON.stringify(p)); setStatus('已记住出差人信息'); } catch (e) { setStatus('记住信息失败：存储空间不足'); }
}
function loadProfile() {
  try { const p = JSON.parse(localStorage.getItem('tea.profile') || 'null'); if (p) Object.assign(state, p); } catch (e) { /* ignore */ }
}

function loadDemo() {
  const s = DEFAULT_STATE();
  Object.assign(s, {
    travelers: '张三', level: 'county', department: '教务处', purpose: '参加贵州省职业教育教学改革培训', basisDoc: '关于举办全省职业教育教学改革培训班的通知',
    destination: '贵州省贵阳市观山湖区', start: '2025-11-20', end: '2025-11-22', filler: '张三', fillDate: '2025-11-24',
  });
  const mk = (kind, name, data, text) => ({ id: uid(), kind, name, size: 0, data, text: text || '', status: 'done', error: '', path: '', pages: 1, ocr: false });
  s.files.push(mk('train', '去程火车票.jpg', { date: '2025-11-20', trainNo: 'G2986', seatClass: '二等座', from: '凯里南', to: '贵阳北', amount: 63 }, '凯里南 → 贵阳北 G2986 二等座 票价 ¥63.0 2025-11-20'));
  s.files.push(mk('train', '返程火车票.jpg', { date: '2025-11-22', trainNo: 'G2987', seatClass: '二等座', from: '贵阳北', to: '凯里南', amount: 63 }, '贵阳北 → 凯里南 G2987 二等座 票价 ¥63.0 2025-11-22'));
  s.files.push(mk('lodging', '住宿发票.pdf', { hotel: '贵阳××酒店', invoiceNo: '12345678', invoiceDate: '2025-11-22', checkIn: '2025-11-20', checkOut: '2025-11-22', nights: 2, amount: 700 }, '住宿费 700.00 2025-11-20 至 2025-11-22'));
  s.files.push(mk('doc', '培训通知.docx', { title: '关于举办全省职业教育教学改革培训班的通知', start: '2025-11-20', end: '2025-11-22', place: '贵阳', fullBoard: false, isMeeting: true }, ''));
  for (const f of s.files) mergeFileInto(s, f);
  state = s;
  syncForm(); renderFiles(); recompute();
  setStatus('已载入示例数据，可切换右侧标签查看各单据');
}
function mergeFileInto(s, f) { const keep = state; state = s; mergeFile(f); state = keep; }

function resetAll() {
  if (state.files.length && !confirm('确定清空全部票据和出差信息吗？')) return;
  const p = { travelers: state.travelers, level: state.level, department: state.department, filler: state.filler };
  state = DEFAULT_STATE(); Object.assign(state, p);
  syncForm(); renderFiles(); recompute(); setStatus('已清空');
}

async function init() {
  bindForm(); loadProfile(); syncForm();
  const info = window.desk ? await window.desk.info() : null;
  $('ver').textContent = info ? `v${info.version}` : '';
  $('policyNote').textContent = '依据：黔东南财行〔2024〕46号《黔东南州州级党政机关差旅费管理办法》· 州内伙食补助80元/天 市内交通30元/天 · 州外100元/天 80元/天';
  // 拖放
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files); });
  window.addEventListener('paste', (e) => { const fs = e.clipboardData?.files; if (fs && fs.length) { e.preventDefault(); handleFiles(fs); } });
  $('btnOpen').onclick = async () => { const r = window.desk ? await window.desk.pickFiles() : null; if (r && r.length) handleFiles(r.map((p) => toNativeFile(p))); };
  document.querySelectorAll('.sub-tabs button').forEach((b) => b.onclick = () => { activeTab = b.dataset.tab; renderTab(); });
  $('docTabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { activeDoc = b.dataset.doc; renderDocs(); } };
  $('btnPrintDoc').onclick = () => printDocs([activeDoc]);
  $('btnExportDoc').onclick = () => exportDocs([activeDoc]);
  $('btnOpenDoc').onclick = () => window.desk?.preview(toHtml(renderDoc(activeDoc, state)), DOC_LIST.find((d) => d.id === activeDoc).orientation, DOC_LIST.find((d) => d.id === activeDoc).name);
  $('btnPrintAll').onclick = () => printDocs(DOC_LIST.map((d) => d.id));
  $('btnExportAll').onclick = () => exportDocs(DOC_LIST.map((d) => d.id));
  $('btnDemo').onclick = loadDemo;
  $('btnReset').onclick = resetAll;
  $('btnSaveProfile').onclick = saveProfile;
  new ResizeObserver(() => { clearTimeout(window.__rzTO); window.__rzTO = setTimeout(renderDocs, 120); }).observe($('previewWrap'));
  recompute();
  if (location.hash === '#demo') loadDemo();
}
init();
