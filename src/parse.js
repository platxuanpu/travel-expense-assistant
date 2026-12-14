// ============================================================
// 票据识别：PDF 文本层提取 / 图片 OCR / 正则字段抽取 / 分类
// ============================================================
import { PROVINCES, QDN_COUNTIES, GUIZHOU_CITIES, KAILI_CITY } from './rules.js';

// ---------- 文本规范化 ----------
export function normalizeText(t) {
  if (!t) return '';
  return t
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[￥]/g, '¥')
    .replace(/[：]/g, ':')
    .replace(/([\u4e00-\u9fa5])[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/[，,]/g, ',')
    .replace(/\u3000/g, ' ');
}

const DATE_RE = /(20[12]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/g;

export function extractDates(text) {
  const out = [];
  const push = (y, mo, d, raw) => { if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.push({ y, m: mo, d, iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, raw }); };
  for (const m of (text || '').matchAll(DATE_RE)) push(+m[1], +m[2], +m[3], m[0]);
  // 省略年份的范围："2025年11月20日至11月22日" / "11月20-22日"
  const t = normalizeText(text);
  for (const m of t.matchAll(/(20[12]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:同一年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) push(+m[1], +m[4], +m[5], m[0]);
  for (const m of t.matchAll(/(20[12]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[-–—~]\s*(\d{1,2})\s*日/g)) push(+m[1], +m[2], +m[3] === +m[4] ? +m[4] : +m[4], m[0]);
  // 去重
  const seen = new Set();
  return out.filter((d) => !seen.has(d.iso) && seen.add(d.iso));
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${y}年${+m}月${+d}日`;
}
export function fmtDateCN(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${y} 年 ${+m} 月 ${+d} 日`;
}
export function toISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function daysBetween(a, b) {
  const ms = new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00');
  return Math.round(ms / 86400000) + 1;
}

// ---------- 金额 ----------
export function extractAmounts(text) {
  const t = normalizeText(text);
  const amounts = [];
  const labeled = /(价税合计|合计金额|小写|合\s*计|票\s*价|总\s*计|金\s*额|实收|应收|退款|退票费|民航发展基金|燃油附加费|保险费|订票费)[^\d¥]{0,14}(¥)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(labeled)) {
    const v = parseFloat(m[3].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: m[1].replace(/\s/g, ''), value: v });
  }
  const plain = /¥\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(plain)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '¥', value: v });
  }
  const yuan = /([0-9][0-9,]*(?:\.\d{1,2})?)\s*元/g;
  for (const m of t.matchAll(yuan)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '元', value: v });
  }
  return amounts;
}

function pickAmount(amounts, labels) {
  for (const l of labels) {
    const hit = amounts.find((a) => a.label.includes(l));
    if (hit) return hit.value;
  }
  const cand = amounts.filter((a) => a.label === '¥' || a.label === '元' || a.label === '票价');
  if (cand.length) return Math.max(...cand.map((a) => a.value));
  return amounts.length ? Math.max(...amounts.map((a) => a.value)) : null;
}

// ---------- 分类 ----------
const KEYS = {
  train: ['乘车日期', '车次', '座位类型', '二等座', '一等座', '商务座', '硬卧', '硬座', '开车', '铁路电子客票', '铁路', '到达站', '出发站', '售'],
  plane: ['电子客票', '航班', '舱位', '民航发展基金', '燃油附加费', '承运人', '乘机', '登机', '航空运输', '航空', '行程单'],
  lodging: ['住宿服务', '住宿费', '客房', '入住', '离店', '酒店', '宾馆', '旅馆', '住宿'],
  transportOther: ['出租车', '客运', '汽车票', '班车', '网约车', '打车', '市内交通', '公交', '地铁', '旅客运输', '运输服务', '出行'],
  doc: ['通知', '邀请函', '培训', '会议', '关于', '方案', '活动', '日程', '议程', '报到', '函', '文件', '特此通知', '附件'],
  invoice: ['增值税电子发票', '发票', '发票号码', '开票日期', '购买方', '销售方', '纳税人识别号', '查验', '价税合计'],
};

function score(text, keys) {
  let s = 0;
  for (const k of keys) if (text.includes(k)) s += 1;
  return s;
}

export function classify(text, fileName = '') {
  const t = normalizeText(text);
  const fn = fileName || '';
  const s = { train: score(t, KEYS.train), plane: score(t, KEYS.plane), lodging: score(t, KEYS.lodging), transportOther: score(t, KEYS.transportOther), doc: score(t, KEYS.doc), invoice: score(t, KEYS.invoice) };
  const hasAmount = /¥\s*\d|\d\s*元|(?:价税合计|合计|票价|金额|基金|附加费)[^\d¥]{0,14}\d/.test(t);

  if (/\.(docx?|txt)$/i.test(fn) || /通知|邀请函|培训|会议/.test(fn)) return { kind: 'doc', scores: s };
  // 火车票：优先车次 + 铁路特征
  if (s.train >= 3 && s.train >= s.plane) return { kind: 'train', scores: s };
  // 机票：航空/航班特征优先，防止发票关键词干扰
  if (s.plane >= 3 && s.plane > s.train && (s.plane > s.invoice || /航班|航空|乘机|行程单/.test(t))) return { kind: 'plane', scores: s };
  // 住宿发票：住宿 + 发票双重确认
  if (s.lodging >= 2 && (s.invoice >= 2 || /住宿/.test(t))) return { kind: 'lodging', scores: s };
  if (s.transportOther >= 1 && hasAmount) return { kind: 'transport-other', scores: s };
  if (s.invoice >= 2 && hasAmount) return { kind: 'invoice-other', scores: s };
  if (s.doc >= 2 && !hasAmount) return { kind: 'doc', scores: s };
  if (hasAmount) return { kind: 'invoice-other', scores: s };
  return { kind: 'unknown', scores: s };
}

export const KIND_LABEL = {
  train: '火车票', plane: '飞机票/行程单', lodging: '住宿发票', 'transport-other': '市内/汽车交通票据', 'invoice-other': '其他发票',
  doc: '出差文件/通知/邀请函', unknown: '未识别',
};

// ---------- 站点/城市识别 ----------
const CITY_WORDS = ['北京', '上海', '广州', '深圳', '杭州', '南京', '成都', '重庆', '武汉', '长沙', '郑州', '西安', '昆明', '贵阳', '遵义', '都匀', '兴义', '凯里', '南宁', '桂林', '厦门', '福州', '青岛', '济南', '天津', '合肥', '南昌', '海口', '三亚', '兰州', '银川', '西宁', '拉萨', '乌鲁木齐', '呼和浩特', '哈尔滨', '长春', '沈阳', '大连', '石家庄', '太原', '香港', '澳门', '台北',
  ...QDN_COUNTIES, '镇远', '黎平', '从江', '榕江', '天柱', '锦屏', '三穗', '岑巩', '施秉', '黄平', '丹寨', '麻江', '雷山', '台江', '剑河'];

export function findCities(text) {
  const t = normalizeText(text);
  const found = [];
  for (const c of CITY_WORDS) {
    if (t.includes(c) && !found.includes(c)) found.push(c);
  }
  return found;
}

// ---------- 各类票据字段抽取 ----------
const SEAT_CLASSES = ['商务座', '特等座', '一等座', '二等座', '一等软座', '二等软座', '软卧', '动卧', '硬卧', '软座', '硬座', '无座'];
const PLANE_CLASSES = ['头等舱', '公务舱', '商务舱', '超级经济舱', '经济舱'];

function firstMatch(text, re, group = 1) {
  const m = text.match(re);
  return m ? m[group] : null;
}

export function extractTrain(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const dates = extractDates(t);
  const seat = SEAT_CLASSES.find((s) => t.includes(s)) || '';
  let tn = firstMatch(t, /车次[:：]?\s*([A-Z]?\d{1,4})/);
  if (!tn) { const m = t.match(/([GDCTKYZL])\s*(\d{1,4})\s*次/); if (m) tn = m[1] + m[2]; }
  if (!tn) { const m = t.match(/\b([GDCTKYZL])(\d{3,4})\b/); if (m) tn = m[1] + m[2]; }
  const cities = findCities(t);
  // 出发/到达：优先取"XX站 -> XX站"或"XX - XX"
  let from = null, to = null;
  const route = t.match(/([\u4e00-\u9fa5]{2,5}?(?:站|机场)?)\s*(?:->|—|－|-|→|至|到)\s*([\u4e00-\u9fa5]{2,5}?(?:站|机场)?)/);
  if (route && !/乘车|到达|出发/.test(route[1])) {
    from = route[1]; to = route[2];
    // 终点后紧跟的方位/站名并入（如"贵阳北二等座"→贵阳北）
    const tail = t.slice(route.index + route[0].length);
    const suf = tail.match(/^(?:站|机场|[南北东西](?!(?:\u4e00-\u9fa5){0,2}(?:等|座|舱)))/);
    if (suf) to += suf[0];
  }
  else if (cities.length >= 2) { from = cities[0]; to = cities[1]; }
  else if (cities.length === 1) { to = cities[0]; from = '凯里'; }
  return {
    date: dates.length ? dates[0].iso : '',
    trainNo: tn || '',
    seatClass: seat,
    from, to,
    amount: pickAmount(amounts, ['票价', '合计', '小写', '价税合计']),
    fee: null,
    cities,
  };
}

export function extractPlane(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const dates = extractDates(t);
  const cls = PLANE_CLASSES.find((s) => t.includes(s)) || '经济舱';
  let flight = firstMatch(t, /航班号?[:：]?\s*([A-Z0-9]{2}\s*\d{3,4})/);
  if (!flight) flight = firstMatch(t, /\b([A-Z]{2}\d{3,4})\b/);
  const fund = amounts.find((a) => a.label.includes('民航'))?.value || null;
  const fuel = amounts.find((a) => a.label.includes('燃油'))?.value || null;
  const cities = findCities(t);
  let from = null, to = null;
  const route = t.match(/([\u4e00-\u9fa5]{2,4})\s*(?:机场)?\s*(?:->|—|－|-|→|至|到)\s*([\u4e00-\u9fa5]{2,4})\s*(?:机场)?/);
  if (route) { from = route[1]; to = route[2]; }
  else if (cities.length >= 2) { from = cities[0]; to = cities[1]; }
  else if (cities.length === 1) { to = cities[0]; from = '凯里'; }
  // 乘机日期优先
  let date = '';
  const md = t.match(/(?:乘机日期|乘机日|航班日期|出发日期)[:：]?\s*(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
  if (md) date = `${md[1]}-${String(+md[2]).padStart(2, '0')}-${String(+md[3]).padStart(2, '0')}`;
  else if (dates.length) date = dates[0].iso;
  return {
    date,
    flight: flight ? flight.replace(/\s/g, '') : '',
    seatClass: cls,
    from, to,
    amount: pickAmount(amounts, ['票价', '合计', '小写']),
    fee: [fund, fuel].filter((x) => x).reduce((a, b) => a + b, 0) || null,
    fund, fuel,
    cities,
  };
}

export function extractLodging(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const dates = extractDates(t);
  const hotel = firstMatch(t, /([\u4e00-\u9fa5A-Za-z0-9·]{2,24}?(?:酒店|宾馆|旅馆|客栈|民宿|度假村|饭店|公寓|大厦))/);
  const isoOf = (m) => (m ? `${m[1]}-${String(+m[2]).padStart(2, '0')}-${String(+m[3]).padStart(2, '0')}` : '');
  let checkIn = isoOf(t.match(/(?:入住日期|入住时间|入住)[:：]?\s*(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/));
  let checkOut = isoOf(t.match(/(?:离店日期|离店时间|离店|退房)[:：]?\s*(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/));
  let invoiceDate = '';
  const id = t.match(/开票日期[:：]?\s*(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
  if (id) invoiceDate = `${id[1]}-${String(+id[2]).padStart(2, '0')}-${String(+id[3]).padStart(2, '0')}`;
  const invoiceNo = firstMatch(t, /发票号码[:：]?\s*([0-9]{8,20})/);
  const nightsMatch = t.match(/(?:住宿天数|间夜|晚数|天数)[:：]?\s*(\d{1,2})/);
  return {
    hotel: hotel || '',
    amount: pickAmount(amounts, ['价税合计', '合计', '小写', '金额']),
    checkIn: checkIn || '',
    checkOut: checkOut || '',
    invoiceDate,
    invoiceNo: invoiceNo || '',
    nights: nightsMatch ? +nightsMatch[1] : null,
    cities: findCities(t),
  };
}

export function extractDoc(text) {
  const t = normalizeText(text);
  const lines = t.split(/\n+/).map((s) => s.trim()).filter((s) => s.length > 3);
  let title = '';
  for (const l of lines) {
    if (/关于.{2,60}(通知|函|批复|决定|方案)$/.test(l) || /邀请函|通知书|会议|培训/.test(l)) { title = l; break; }
  }
  if (!title) title = lines.find((l) => l.length > 6) || '';
  const dates = extractDates(t);
  const cities = findCities(t).filter((c) => !['凯里'].includes(c));
  const place = firstMatch(t, /(?:在|赴|到|于)([\u4e00-\u9fa5]{2,10}?(?:市|州|县|区|大学|学院|学校|中心|酒店|宾馆))(?:举办|召开|开展|举行|参加|培训|学习|进行|报到)/);
  const fullBoard = /统一安排食宿|食宿统一|统一安排住宿|安排食宿|食宿由[^，。]{0,10}统一/.test(t);
  const selfBoard = /食宿自理|费用自理|自理/.test(t);
  const isMeeting = /会议|培训|研讨|论坛|研修|学习班|培训班/.test(t);
  return {
    title: title.replace(/\s+/g, ' ').split(/[:：，,。]/)[0].slice(0, 60),
    dates,
    start: dates.length ? dates.map((d) => d.iso).sort()[0] : '',
    end: dates.length ? dates.map((d) => d.iso).sort().slice(-1)[0] : '',
    place: place || (cities[0] || ''),
    cities,
    fullBoard, selfBoard, isMeeting,
  };
}

export function extractGeneric(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const dates = extractDates(t);
  return {
    amount: pickAmount(amounts, ['价税合计', '合计', '小写', '金额']),
    date: dates.length ? dates[0].iso : '',
    cities: findCities(t),
    invoiceNo: firstMatch(t, /发票号码[:：]?\s*([0-9]{8,20})/) || '',
    item: firstMatch(t, /\*([^*]{2,20})\*/) || firstMatch(t, /项目名称?[:：]?\s*([^\n]{2,20})/) || '',
  };
}

// ---------- 单文件解析 ----------
export function analyzeText(text, fileName) {
  const cls = classify(text, fileName);
  let data = {};
  if (cls.kind === 'train') data = extractTrain(text);
  else if (cls.kind === 'plane') data = extractPlane(text);
  else if (cls.kind === 'lodging') data = extractLodging(text);
  else if (cls.kind === 'doc') data = extractDoc(text);
  else data = extractGeneric(text);
  return { kind: cls.kind, data, textLen: (text || '').length };
}

// ---------- OCR 引擎（Tesseract.js WASM） ----------
let workerPromise = null;
export function getOCR(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const T = window.Tesseract;
      const base = new URL('vendor/tesseract/', location.href).href;
      const w = await T.createWorker('chi_sim', 1, {
        workerPath: `${base}worker.min.js`,
        corePath: base,
        langPath: base,
        gzip: true,
        logger: (m) => { if (onProgress) onProgress(m); },
      });
      return w;
    })();
  }
  return workerPromise;
}

async function scaleImage(bitmap, maxSide = 2600, minSide = 1400) {
  let { width, height } = bitmap;
  let scale = Math.min(maxSide / Math.max(width, height), 1);
  if (Math.max(width, height) * scale < minSide) scale = Math.min(minSide / Math.max(width, height), 2.2);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  // 灰度 + 对比度增强，提高 OCR 识别率
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = g > 215 ? 255 : g < 60 ? 0 : g;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const cjkCount = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;
function rotateCanvas(canvas, deg) {
  const c = document.createElement('canvas');
  const land = deg === 90 || deg === 270;
  c.width = land ? canvas.height : canvas.width; c.height = land ? canvas.width : canvas.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2); ctx.rotate((deg * Math.PI) / 180); ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}
export async function ocrImage(blob, onProgress) {
  const bitmap = await createImageBitmap(blob);
  let canvas = await scaleImage(bitmap);
  const worker = await getOCR(onProgress);
  let text = (await worker.recognize(canvas)).data.text || '';
  // 识别结果中文很少（可能是横置/倒置的扫描件）：尝试旋转后重识别，取中文最多者
  if (cjkCount(text) < 8 && text.replace(/\s/g, '').length > 10) {
    let best = text, bestCjk = cjkCount(text), bestCanvas = canvas;
    for (const deg of [90, 270, 180]) {
      const rc = rotateCanvas(canvas, deg);
      const t = (await worker.recognize(rc)).data.text || '';
      const c = cjkCount(t);
      if (c > bestCjk) { bestCjk = c; best = t; bestCanvas = rc; }
    }
    text = best; canvas = bestCanvas;
  }
  return text;
}

let pdfjs = null;
export async function extractPdfText(bytes, { onProgress } = {}) {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  }
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const txt = tc.items.map((it) => it.str).join(' ');
    pages.push({ page: i, text: txt, needsOcr: txt.replace(/\s/g, '').length < 15 });
  }
  return { pdf, pages };
}

export async function renderPdfPage(pdf, pageNo, scale = 2.2) {
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  scale = Math.min(scale, 3000 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width; canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return blob;
}

export async function docxText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  // 收集 document.xml 和可能的内嵌文本
  let txt = '';
  for (const [name, data] of Object.entries(files)) {
    if (name === 'word/document.xml' || (name.startsWith('word/') && name.endsWith('.xml'))) {
      txt += strFromU8(data) + '\n';
    }
  }
  if (!txt) txt = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : '';
  return txt
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

// ---------- 主入口：解析一个文件 ----------
export async function processFile(file, { onProgress } = {}) {
  const name = file.name;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const result = { name, path: file.path || '', size: file.size, kind: 'unknown', data: {}, text: '', pages: 0, ocr: false, error: '' };
  try {
    if (ext === 'pdf') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { pdf, pages } = await extractPdfText(bytes, { onProgress });
      result.pages = pdf.numPages;
      const texts = [];
      for (const p of pages) {
        if (p.needsOcr) {
          const blob = await renderPdfPage(pdf, p.page);
          const t = await ocrImage(blob, onProgress);
          texts.push(t); result.ocr = true;
        } else texts.push(p.text);
        onProgress && onProgress({ status: 'page', page: p.page, total: pdf.numPages });
      }
      result.text = texts.join('\n');
    } else if (['jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff'].includes(ext)) {
      result.text = await ocrImage(file, onProgress);
      result.ocr = true;
    } else if (ext === 'docx') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      result.text = await docxText(bytes);
    } else if (ext === 'txt') {
      result.text = await file.text();
    } else {
      result.error = '不支持的文件类型';
    }
    if (!result.error && result.text.trim()) {
      Object.assign(result, analyzeText(result.text, name));
    } else if (!result.error) {
      result.error = '未能识别到文字内容';
    }
  } catch (e) {
    console.error('processFile error:', e, 'file:', name);
    result.error = '解析失败：' + (e && e.message ? e.message : String(e));
  }
  return result;
}
