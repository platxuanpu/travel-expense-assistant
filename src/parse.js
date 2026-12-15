// ============================================================
// 票据解析引擎：PDF（坐标行重组 + CMap）/ OFD / ZIP / DOCX / XLSX / DOC / 图片 OCR
// 导出纯文本解析函数（无 DOM 依赖，便于自动化测试）与浏览器端文件处理入口
// ============================================================
import { ALL_KNOWN_CITIES, QDN_COUNTIES, GUIZHOU_CITIES } from './rules.js';

// ---------- 文本规范化 ----------
export function normalizeText(t) {
  if (!t) return '';
  return String(t)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[￥]/g, '¥')
    .replace(/[：]/g, ':')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/([\u4e00-\u9fa5])[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/[，]/g, ',')
    .replace(/\u3000/g, ' ');
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isValidYMD(y, m, d) {
  if (y < 2015 || y > 2035 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function mkIso(y, m, d) {
  if (!isValidYMD(+y, +m, +d)) return '';
  return `${+y}-${pad2(+m)}-${pad2(+d)}`;
}

export function fmtDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${y}年${+m}月${+d}日`;
}

export function fmtDateCN(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${y} 年 ${+m} 月 ${+d} 日`;
}

export function toISO(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function addDays(iso, n) {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function daysBetween(a, b) {
  if (!a || !b) return 0;
  const ms = new Date(b.slice(0, 10) + 'T00:00:00') - new Date(a.slice(0, 10) + 'T00:00:00');
  return Math.round(ms / 86400000) + 1;
}

export function nightsBetween(a, b) {
  if (!a || !b) return 0;
  const ms = new Date(b.slice(0, 10) + 'T00:00:00') - new Date(a.slice(0, 10) + 'T00:00:00');
  const n = Math.round(ms / 86400000);
  return n > 0 ? n : 0;
}

// ---------- 日期提取 ----------
const DATE_RE = /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/g;

export function extractDates(text) {
  const t = normalizeText(text);
  const out = [];
  const push = (y, mo, d, raw, index) => {
    const iso = mkIso(y, mo, d);
    if (iso) out.push({ y: +y, m: +mo, d: +d, iso, raw, index });
  };
  for (const m of t.matchAll(DATE_RE)) push(m[1], m[2], m[3], m[0], m.index);
  // 省略年份的范围："2025年11月20日至11月22日" / "2025年11月20-22日"
  for (const m of t.matchAll(/(20[123]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    push(m[1], m[4], m[5], m[0], m.index);
  }
  for (const m of t.matchAll(/(20[123]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(\d{1,2})\s*日/g)) {
    push(m[1], m[2], m[4], m[0], m.index);
  }
  const seen = new Set();
  return out.filter((d) => !seen.has(d.iso) && seen.add(d.iso));
}

// ---------- 金额提取 ----------
export function extractAmounts(text) {
  const t = normalizeText(text);
  const amounts = [];
  const labeled = /(价税合计|合计金额|小写|合\s*计|票\s*价|总\s*计|金\s*额|实付|实收|应收|退款|退票费|民航发展基金|燃油附加费|保险费|订票费)[^\d¥\n]{0,18}(¥)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(labeled)) {
    const v = parseFloat(m[3].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: m[1].replace(/\s/g, ''), value: v, index: m.index });
  }
  const plain = /¥\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(plain)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '¥', value: v, index: m.index });
  }
  const cny = /CNY\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi;
  for (const m of t.matchAll(cny)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: 'CNY', value: v, index: m.index });
  }
  const yuan = /([0-9][0-9,]*(?:\.\d{1,2})?)\s*元/g;
  for (const m of t.matchAll(yuan)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '元', value: v, index: m.index });
  }
  return amounts;
}

function pickAmount(amounts, labels) {
  for (const l of labels) {
    const hits = amounts.filter((a) => a.label.includes(l));
    if (hits.length) {
      // 价税合计/小写一般取最后一个或最大值，避免误取单价/税额
      return hits[hits.length - 1].value;
    }
  }
  const cand = amounts.filter((a) => a.label === '¥' || a.label === 'CNY' || a.label === '元' || a.label === '票价');
  if (cand.length) return Math.max(...cand.map((a) => a.value));
  return amounts.length ? Math.max(...amounts.map((a) => a.value)) : null;
}

// ---------- 按文本出现先后顺序提取城市（彻底修复词典序颠倒问题） ----------
const SORTED_CITY_WORDS = Array.from(new Set(ALL_KNOWN_CITIES)).sort((a, b) => b.length - a.length);

export function findCities(text) {
  const t = normalizeText(text);
  const hits = [];
  for (const c of SORTED_CITY_WORDS) {
    let pos = t.indexOf(c);
    while (pos !== -1) {
      hits.push({ city: c, pos, len: c.length });
      pos = t.indexOf(c, pos + c.length);
    }
  }
  // 按出现位置升序；同位置取更长词
  hits.sort((a, b) => a.pos - b.pos || b.len - a.len);
  const found = [];
  for (const h of hits) {
    if (!found.includes(h.city)) found.push(h.city);
  }
  return found;
}

// 剔除购买方/单位抬头/税务局段落，避免“黔东南理工职业学院”中的“黔东南/凯里”污染目的地识别
function stripBuyerBoilerplate(text) {
  return normalizeText(text)
    .replace(/购\s*买?\s*方[^\n销]{0,60}/g, ' ')
    .replace(/购\s*名\s*称[:：]?[^\n销]{0,36}/g, ' ')
    .replace(/黔东南理工职业学院|黔东南州工业学校|黔东南技师学院/g, ' ')
    .replace(/国家税务总局[\u4e00-\u9fa5]{0,12}税务局/g, ' ');
}

// 剔除 OTA / 平台开票主体（携程/美团/同程等常注册在上海/天津武清/苏州），防止平台注册地抢占实际出差城市
function stripOtaSeller(text) {
  return normalizeText(text)
    .replace(/[\u4e00-\u9fa5]{2,12}(?:携程|同程|艺龙|美团|去哪儿|飞猪|三快|途牛|马蜂窝)[\u4e00-\u9fa5]{0,16}(?:有限公司|旅行社)?/g, ' ')
    .replace(/[\u4e00-\u9fa5]{2,8}(?:电子商务|网络科技|信息技术|商旅服务|票务代理)有限公司/g, ' ');
}

// 判断 PDF 单页文本层是否需要触发 OCR 兜底（覆盖扫描件、缺 CMap 仅剩 ASCII 字母、空壳模板税票）
export function pdfPageNeedsOcr(text) {
  const t = normalizeText(text);
  const compact = t.replace(/\s/g, '');
  if (compact.length < 15) return true;
  const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (cjk < 4) return true;
  const looksLikeVatTemplate = /电子发票|增值税|价税合计|项目名称/.test(t);
  const hasAmount = /¥\s*\d|CNY\s*\d|\d(?:\.\d{1,2})?\s*元|(?:价税合计|合计|票价|金额)[^\d¥\n]{0,16}\d/.test(t);
  if (looksLikeVatTemplate && !hasAmount) return true;
  return false;
}

// ---------- 高精度票据分类 ----------
export const KIND_LABEL = {
  train: '火车票',
  plane: '飞机票/行程单',
  lodging: '住宿发票',
  'transport-other': '汽车/市内交通票',
  'invoice-other': '其他发票',
  dining: '餐费发票（不计差旅）',
  doc: '出差文件/通知/邀请函',
  reference: '参考单据（不计入费用）',
  unknown: '未识别',
};

const KEYS = {
  train: ['铁路电子客票', '电子发票(铁路电子客票)', '中国铁路', '乘车日期', '车次', '座位类型', '二等座', '一等座', '商务座', '硬卧', '软卧', '硬座', '开车', '到达站', '出发站', '检票口', '电子客票号'],
  plane: ['航空运输电子客票行程单', '电子客票行程单', '航班号', '航班', '舱位', '民航发展基金', '燃油附加费', '承运人', '乘机人', '登机', '航空运输', '客票级别'],
  lodging: ['住宿服务', '住宿费', '代订住宿', '代订房费', '客房费', '房费', '入住', '离店', '退房', '酒店', '宾馆', '旅馆', '饭店', '间夜'],
  dining: ['餐饮服务', '餐饮费', '餐费', '用餐费', '就餐费', '外卖', '饮食服务', '中餐', '晚餐', '早餐'],
  transportOther: ['旅客运输服务', '客运服务', '出租车', '客运', '汽车票', '长途汽车', '班车', '网约车', '滴滴', '高德打车', '过路费', '通行费', '公路客运'],
  doc: ['通知', '邀请函', '培训班', '研讨会', '论坛', '关于举办', '关于召开', '关于开展', '方案', '会议日程', '会议议程', '报到时间', '报到地点', '参会回执', '主办单位', '承办单位', '特此通知', '公函'],
  invoiceStrong: ['发票号码', '电子发票', '增值税电子普通发票', '增值税普通发票', '增值税专用发票', '纳税人识别号', '国家税务总局', '价税合计', '开票日期', '校验码', '机器编号', '财政电子票据', '非税收入'],
  oldForm: ['旅差费报销明细表', '国内公务差旅审批单', '原始单据粘贴单', '差旅费报销清单', '在途伙食津贴', '住勤费'],
};

function score(text, keys) {
  let s = 0;
  for (const k of keys) if (text.includes(k)) s += 1;
  return s;
}

export function classify(text, fileName = '') {
  const t = normalizeText(text);
  const fn = fileName || '';
  const s = {
    train: score(t, KEYS.train),
    plane: score(t, KEYS.plane),
    lodging: score(t, KEYS.lodging),
    dining: score(t, KEYS.dining),
    transportOther: score(t, KEYS.transportOther),
    doc: score(t, KEYS.doc),
    invoiceStrong: score(t, KEYS.invoiceStrong),
    oldForm: score(t, KEYS.oldForm),
  };

  const hasAmount = /¥\s*\d|CNY\s*\d|\d(?:\.\d{1,2})?\s*元|(?:价税合计|合计|票价|金额|基金|附加费)[^\d¥\n]{0,16}\d/.test(t);
  const isTaxInvoice = s.invoiceStrong >= 2 || /发票号码[:：]?\s*\d{8,20}/.test(t) || /电子发票\(铁路电子客票\)/.test(t);
  const hasTrainNo = /\b[GDCTKYZL]\d{1,4}\b|[GDCTKYZL]\d{1,4}次/.test(t);
  const hasStationPair = /[\u4e00-\u9fa5]{2,5}站/.test(t);

  // 1. 旧报销单 / 审批表：防止把历史填好的报销单误当票据
  if (s.oldForm >= 2 || /报销明细表|差旅审批单|粘贴单/.test(fn)) {
    return { kind: 'reference', scores: s, reason: '识别为已有报销表格/审批单，不重复计入费用' };
  }

  // 2. 火车票 / 铁路电子客票（最高优先，避免被普通电子发票或通知抢走）
  if (
    /铁路电子客票|中国铁路/.test(t) ||
    (s.train >= 3 && s.train >= s.plane) ||
    (hasTrainNo && hasStationPair && (s.train >= 2 || hasAmount))
  ) {
    return { kind: 'train', scores: s, reason: '铁路电子客票/火车票特征匹配' };
  }

  // 3. 飞机票 / 航空行程单
  if (
    /航空运输电子客票行程单|民航发展基金|燃油附加费/.test(t) ||
    (s.plane >= 3 && s.plane > s.train)
  ) {
    return { kind: 'plane', scores: s, reason: '航空电子客票/行程单特征匹配' };
  }

  // 4. 明确文档格式（.docx/.doc/.txt/.xlsx）且无强发票特征 → 出差通知/文件
  if (/\.(docx?|txt|xlsx?)$/i.test(fn) && !isTaxInvoice) {
    if (s.oldForm >= 1) return { kind: 'reference', scores: s, reason: '表格类旧单据，不计入费用' };
    return { kind: 'doc', scores: s, reason: '文档类出差依据文件' };
  }

  // 5. 会议通知 / 邀请函 / 会议日程（即便正文写了"注册费800元/人"，没有税票特征也绝不当发票！）
  const strongDocSignal =
    s.doc >= 2 ||
    /关于.{2,40}(?:通知|函|邀请)/.test(t) ||
    /通知|邀请函|议程|日程|回执|培训|研讨|论坛|年会|教育部/.test(fn);
  if (strongDocSignal && !isTaxInvoice) {
    return { kind: 'doc', scores: s, reason: '会议通知/邀请函/日程文件（不含发票凭据特征）' };
  }

  // 6. 住宿发票（含 OTA 携程/同程 "*旅游服务*代订住宿费"）
  const hasOtaLodging = /代订住宿|代订房费|旅游服务\*.*住宿|住宿服务/.test(t);
  if (hasOtaLodging || (s.lodging >= 2 && (isTaxInvoice || /住宿/.test(t)) && !/\*餐饮服务\*/.test(t))) {
    return { kind: 'lodging', scores: s, reason: hasOtaLodging ? '住宿/代订住宿费发票' : '住宿费发票' };
  }

  // 7. 餐饮发票（单独拦截，避免混入差旅杂费）
  if ((s.dining >= 1 || /吃饭|餐费|餐饮/.test(fn)) && (isTaxInvoice || hasAmount) && s.lodging < 2) {
    return { kind: 'dining', scores: s, reason: '餐饮消费发票（差旅已发放伙食补助，默认不计入杂费）' };
  }

  // 8. 其他交通票（长途客车/出租车/网约车/通行费）
  if (s.transportOther >= 1 && (isTaxInvoice || hasAmount) && s.doc < 3) {
    return { kind: 'transport-other', scores: s, reason: '公路/市内交通票据' };
  }

  // 9. 其他合法发票（必须具备真实税票或收据特征 + 金额，拒绝把网页截图/无票文档当发票）
  const hasReceiptWord = /会务费|培训费|注册费|退票费|保险费|订票费|收据|财政票据/.test(t);
  if ((isTaxInvoice || (hasReceiptWord && /盖章|收款|电子票据|统一社会信用代码|发票/.test(t))) && hasAmount) {
    return { kind: 'invoice-other', scores: s, reason: '其他凭据发票' };
  }

  // 10. 兜底通知文档
  if (s.doc >= 1) {
    return { kind: 'doc', scores: s, reason: '出差依据文件' };
  }

  return { kind: 'unknown', scores: s, reason: '未能识别有效票据或通知特征' };
}

// ---------- 各类票据字段精准抽取 ----------
const SEAT_CLASSES = ['商务座', '特等座', '一等座', '二等座', '一等软座', '二等软座', '软卧', '动卧', '硬卧', '软座', '硬座', '无座'];
const PLANE_CLASSES = ['头等舱', '公务舱', '商务舱', '超级经济舱', '经济舱'];
const BAD_STATION_WORDS = /^(?:出发|到达|始发|终到|火车|汽车|高铁|铁路|售票|检票|候车|本|次|发|到|进|出|客运|动车|城际)$/;

function firstMatch(text, re, group = 1) {
  const m = text.match(re);
  return m ? m[group] : null;
}

function cleanStation(s) {
  if (!s) return '';
  let x = s.replace(/\s+/g, '').replace(/(?:站|机场)$/, '');
  if (BAD_STATION_WORDS.test(x) || x.length < 2) return '';
  return x;
}

function extractInvoiceNo(text) {
  const t = normalizeText(text);
  // 20位全电/铁路电子客票发票号码优先
  const m1 = t.match(/发票号码[:：]?\s*([0-9]{8,20})/);
  if (m1) return m1[1];
  const m2 = t.match(/(?:电子客票号|客票号码|票号)[:：]?\s*([A-Z0-9]{10,24})/);
  if (m2) return m2[1];
  const m3 = t.match(/\b(2[0-9]{19})\b/);
  if (m3) return m3[1];
  return '';
}

function extractInvoiceDate(text) {
  const t = normalizeText(text);
  const m = t.match(/开票日期[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
  return m ? mkIso(m[1], m[2], m[3]) : '';
}

export function extractTrain(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceNo = extractInvoiceNo(t);
  const invoiceDate = extractInvoiceDate(t);
  const seat = SEAT_CLASSES.find((s) => t.includes(s)) || '';

  // 车次
  let tn = firstMatch(t, /车次[:：]?\s*([GDCTKYZLS]?\d{1,4})/);
  if (!tn) { const m = t.match(/([GDCTKYZLS])\s*(\d{1,4})\s*次/); if (m) tn = m[1] + m[2]; }
  if (!tn) { const m = t.match(/\b([GDCTKYZL])(\d{1,4})\b/); if (m) tn = m[1] + m[2]; }

  // 乘车日期（绝不误取开票日期！）
  let date = '';
  const ridePatterns = [
    /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*\d{1,2}[:：]\d{2}\s*开/,
    /(?:乘车日期|开车日期|出发日期|乘车时间)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/,
    /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s+\d{1,2}[:：]\d{2}/,
  ];
  for (const re of ridePatterns) {
    const m = t.match(re);
    if (m) { date = mkIso(m[1], m[2], m[3]); if (date) break; }
  }
  if (!date) {
    const allDates = extractDates(t).filter((d) => d.iso !== invoiceDate);
    if (allDates.length) date = allDates[0].iso;
    else if (invoiceDate) date = invoiceDate;
  }

  // 起讫站：优先从去除税务抬头后的文本中提取真实站点对
  const cleanT = stripBuyerBoilerplate(t);
  let from = '', to = '';

  // 方式1：显式 "XX站 ... YY站"（坐标行重组后 12306 铁路发票直接呈 "凯里南站 G2986 贵阳北站"）
  const stPairRe = /([\u4e00-\u9fa5]{2,6}站)[^\n]{0,28}?([\u4e00-\u9fa5]{2,6}站)/g;
  for (const m of cleanT.matchAll(stPairRe)) {
    const s1 = cleanStation(m[1]);
    const s2 = cleanStation(m[2]);
    if (s1 && s2 && s1 !== s2) { from = s1; to = s2; break; }
  }

  // 方式2：显式标签 "出发站 / 到达站"
  if (!from || !to) {
    const f1 = firstMatch(cleanT, /(?:出发站|始发站)[:：]?\s*([\u4e00-\u9fa5]{2,6})/);
    const t1 = firstMatch(cleanT, /(?:到达站|终到站)[:：]?\s*([\u4e00-\u9fa5]{2,6})/);
    if (f1 && t1) { from = cleanStation(f1); to = cleanStation(t1); }
  }

  // 方式3：显式箭头 "凯里南 → 贵阳北"
  if (!from || !to) {
    const route = cleanT.match(/([\u4e00-\u9fa5]{2,6}?(?:站)?)\s*(?:->|→|—|－|至)\s*([\u4e00-\u9fa5]{2,6}?(?:站)?)/);
    if (route) {
      const s1 = cleanStation(route[1]);
      const s2 = cleanStation(route[2]);
      if (s1 && s2 && s1 !== s2) { from = s1; to = s2; }
    }
  }

  // 方式4：按票面出现顺序的城市兜底（已按字符位置排序，不会反写）
  const cities = findCities(cleanT);
  if (!from || !to) {
    if (cities.length >= 2) { from = cities[0]; to = cities[1]; }
    else if (cities.length === 1) { to = cities[0]; from = '凯里'; }
  }

  // 座位号与乘车人（辅助多人合单去重消歧，避免同行人同车次同价撞键）
  const seatNo = firstMatch(t, /(\d{1,2}车\d{1,3}[A-Fa-f]?号)/) || '';
  const passenger =
    firstMatch(t, /\d{6}\*+\d{4}\s*([\u4e00-\u9fa5]{2,4})/) ||
    firstMatch(t, /(?:乘车人|旅客姓名|姓名)[:：]?\s*([\u4e00-\u9fa5]{2,4})/) ||
    '';

  // 票价：优先取 "票价" 标签或 ¥ 金额
  const amount = pickAmount(amounts, ['票价', '价税合计', '小写', '合计']);
  const missing = [];
  if (!date) missing.push('date');
  if (!amount) missing.push('amount');
  if (!from || !to) missing.push('route');

  return {
    date,
    invoiceDate,
    invoiceNo,
    trainNo: tn || '',
    seatClass: seat,
    seatNo,
    passenger,
    from,
    to,
    amount,
    fee: null,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractPlane(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceNo = extractInvoiceNo(t);
  const invoiceDate = extractInvoiceDate(t);
  const cls = PLANE_CLASSES.find((s) => t.includes(s)) || '经济舱';

  let flight = firstMatch(t, /航班号?[:：]?\s*([A-Z0-9]{2}\s*\d{3,4})/);
  if (!flight) flight = firstMatch(t, /\b([A-Z]{2}\d{3,4})\b/);

  const fund = amounts.find((a) => a.label.includes('民航'))?.value || null;
  const fuel = amounts.find((a) => a.label.includes('燃油'))?.value || null;

  let date = '';
  const md = t.match(/(?:乘机日期|乘机日|航班日期|出发日期|日期)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
  if (md) date = mkIso(md[1], md[2], md[3]);
  if (!date) {
    const allDates = extractDates(t).filter((d) => d.iso !== invoiceDate);
    date = allDates.length ? allDates[0].iso : invoiceDate;
  }

  const cleanT = stripBuyerBoilerplate(t);
  let from = '', to = '';
  const route = cleanT.match(/([\u4e00-\u9fa5]{2,6})\s*(?:机场|国际机场)?\s*(?:->|→|—|－|-|至|到)\s*([\u4e00-\u9fa5]{2,6})\s*(?:机场|国际机场)?/);
  if (route) { from = cleanStation(route[1]); to = cleanStation(route[2]); }
  const cities = findCities(cleanT);
  if ((!from || !to) && cities.length >= 2) { from = cities[0]; to = cities[1]; }
  else if ((!from || !to) && cities.length === 1) { to = cities[0]; from = '凯里'; }

  // 若有合计（含机建燃油）且同时抽到了票价与基金燃油，避免重复相加
  const totalAmt = pickAmount(amounts, ['合计', '价税合计', '小写']);
  const fareOnly = amounts.find((a) => a.label === '票价')?.value || null;
  const feeSum = [fund, fuel].filter(Boolean).reduce((a, b) => a + b, 0) || null;
  let amount = fareOnly || totalAmt;
  let fee = feeSum;
  if (!fareOnly && totalAmt && feeSum && totalAmt > feeSum) {
    // 合计已包含民航基金与燃油附加费，拆分回票价 + 附加费防止重复计总
    amount = Math.round((totalAmt - feeSum) * 100) / 100;
  }

  const missing = [];
  if (!date) missing.push('date');
  if (!amount) missing.push('amount');
  if (!from || !to) missing.push('route');

  return {
    date,
    invoiceDate,
    invoiceNo,
    flight: flight ? flight.replace(/\s/g, '') : '',
    seatClass: cls,
    from,
    to,
    amount,
    fee,
    fund,
    fuel,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractLodging(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceDate = extractInvoiceDate(t);
  const invoiceNo = extractInvoiceNo(t);
  const anchorYear = invoiceDate ? +invoiceDate.slice(0, 4) : (extractDates(t)[0]?.y || new Date().getFullYear());
  const anchorMonth = invoiceDate ? +invoiceDate.slice(5, 7) : (extractDates(t)[0]?.m || 1);

  // 酒店名称：避开购买方（学院），优先从销售方名称或带酒店/宾馆/饭店后缀词抓取
  const cleanT = stripBuyerBoilerplate(t);
  let hotel = firstMatch(cleanT, /销(?:售)?方[^\n]{0,12}?名称[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9()（）·]{2,36})/);
  if (!hotel || !/酒店|宾馆|旅馆|饭店|民宿|公寓|大厦|度假|旅游|携程|同程|艺龙/.test(hotel)) {
    hotel = firstMatch(cleanT, /([\u4e00-\u9fa5A-Za-z0-9·]{2,26}?(?:大酒店|酒店|宾馆|旅馆|客栈|民宿|度假村|大饭店|饭店|公寓|招待所))/) || hotel || '';
  }
  hotel = hotel.replace(/^名\s*称[:：]?/, '').replace(/有限(?:责任)?公司.*$/, '').trim();

  // 入住/离店/晚数（全面覆盖真实发票备注栏的 6 种常见写法）
  let checkIn = '', checkOut = '', nights = null;

  // 写法1：完整年月日范围 "入离店日期: 2026-08-09至2026-08-11" / "2026年8月9日-11日"
  const fullRange = t.match(/(?:入离店|入住|住宿|订单|入店|住店|房费|期间|日期)?[^\n]{0,12}?(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:入住)?\s*(?:至|到|[-–—~])\s*(?:(20[123]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
  if (fullRange) {
    const y1 = +fullRange[1], m1 = +fullRange[2], d1 = +fullRange[3];
    const y2 = fullRange[4] ? +fullRange[4] : y1;
    const m2 = fullRange[5] ? +fullRange[5] : m1;
    const d2 = +fullRange[6];
    const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
    if (a && b && b >= a && nightsBetween(a, b) <= 60) {
      checkIn = a; checkOut = b;
    }
  }

  // 写法2：分项标注 "入住日期：2026-08-09" + "离店日期：2026-08-11"
  if (!checkIn) {
    const mIn = t.match(/(?:入住日期|入住时间|入住|入店)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
    if (mIn) checkIn = mkIso(mIn[1], mIn[2], mIn[3]);
  }
  if (!checkOut) {
    const mOut = t.match(/(?:离店日期|离店时间|离店|退房)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
    if (mOut) checkOut = mkIso(mOut[1], mOut[2], mOut[3]);
  }

  // 写法3：省略年份的月日范围 "订单日期:6-5至6-6" / "8月9日至8月11日" / "08.09-08.11" / "6月5日-6日"
  if (!checkIn || !checkOut) {
    const mdRange = t.match(/(?:入离店|入住|住宿|订单|入店|住店|期间|日期)[^\n]{0,16}?(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
    if (mdRange) {
      const m1 = +mdRange[1], d1 = +mdRange[2];
      const m2 = mdRange[3] ? +mdRange[3] : m1;
      const d2 = +mdRange[4];
      const y1 = m1 > anchorMonth + 2 ? anchorYear - 1 : anchorYear;
      const y2 = m2 < m1 ? y1 + 1 : y1;
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a && nightsBetween(a, b) <= 60) {
        checkIn = a; checkOut = b;
      }
    }
  }

  // 写法4：仅有"几日"简写 "13日入住-19日离店" / "9日入住至11日离店" / "13号入住19号退房"
  if (!checkIn || !checkOut) {
    const dayRange = t.match(/(\d{1,2})\s*[日号]\s*(?:入住|入店)\s*(?:至|到|[-–—~])?\s*(\d{1,2})\s*[日号]\s*(?:离店|退房)/);
    if (dayRange) {
      const d1 = +dayRange[1], d2 = +dayRange[2];
      let y1 = anchorYear, m1 = anchorMonth, y2 = anchorYear, m2 = anchorMonth;
      if (d1 > d2) {
        // 跨月入住（例如 28日入住-2日离店）
        m1 -= 1;
        if (m1 < 1) { m1 = 12; y1 -= 1; }
      }
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a) { checkIn = a; checkOut = b; }
    }
  }

  // 显式晚数提取："共2晚" / "间夜:4" / "住宿天数:3" / "4晚"
  const explicitNights =
    t.match(/(?:共|计|合计|住|入住)\s*(\d{1,2})\s*(?:晚|夜|间夜|房晚)/) ||
    t.match(/(?:住宿天数|间夜数?|晚数|房晚)[:：]?\s*(\d{1,2})/) ||
    t.match(/\b(\d{1,2})\s*(?:晚|间夜)\b/);
  if (explicitNights) {
    const n = +explicitNights[1];
    if (n >= 1 && n <= 60) nights = n;
  }

  if (checkIn && checkOut) {
    const diff = nightsBetween(checkIn, checkOut);
    if (diff > 0) nights = diff;
  }

  // 写法5：备注无入离店日期时，从税票明细行“*住宿服务* ... [单位] 数量 单价 金额”精确核验推算晚数/间夜数
  if (!nights) {
    const qtyRe = /\*\s*(?:住宿服务|旅游服务)[^\n*]*\*[^\n]{0,28}?(?:间夜|房晚|间|晚|天|夜|次)?\s+(\d{1,2})\s+(\d{2,5}(?:\.\d+)?)\s+(\d{2,6}(?:\.\d+)?)/g;
    for (const m of t.matchAll(qtyRe)) {
      const qty = +m[1], unitPrice = parseFloat(m[2]), lineAmt = parseFloat(m[3]);
      if (qty >= 1 && qty <= 45 && unitPrice >= 30 && Math.abs(qty * unitPrice - lineAmt) <= Math.max(2, lineAmt * 0.02)) {
        nights = qty;
        break;
      }
    }
  }

  const amount = pickAmount(amounts, ['价税合计', '小写', '合计', '金额']);
  // 城市提取：优先取价税合计之后的备注栏中实际入住酒店所在城市（避开顶部 OTA 平台异地开票主体），再回退到销售方名称
  const tailIdx = t.lastIndexOf('价税合计');
  const remarkSlice = tailIdx >= 0 ? t.slice(tailIdx) : '';
  const remarkCities = remarkSlice ? findCities(stripOtaSeller(remarkSlice)).filter((c) => c !== '凯里' || /凯里/.test(hotel)) : [];
  const citySource = stripOtaSeller(cleanT);
  const sellerCities = findCities(citySource).filter((c) => c !== '凯里' || /凯里/.test(hotel));
  const cities = remarkCities.length ? remarkCities : sellerCities;

  const missing = [];
  if (!amount) missing.push('amount');
  if (!nights && (!checkIn || !checkOut)) missing.push('nights');
  if (!hotel) missing.push('hotel');

  return {
    hotel,
    amount,
    checkIn,
    checkOut,
    invoiceDate,
    invoiceNo,
    nights,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractDoc(text) {
  const t = normalizeText(text);
  const lines = t.split(/\n+/).map((s) => s.trim()).filter((s) => s.length >= 4);

  // 清洗后提取干净的标题（拒绝 "附 " / OCR 碎片）
  let title = '';
  const isCleanTitle = (s) => {
    const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
    return cjk >= 5 && !/^附\s*件?\s*\d*$/.test(s);
  };
  for (const l of lines) {
    if (/关于.{3,60}(?:通知|函|批复|决定|方案|邀请)/.test(l) && isCleanTitle(l)) { title = l; break; }
  }
  if (!title) {
    for (const l of lines) {
      if (/(?:邀请函|通知书|研讨会|培训班|年会|论坛|交流会)/.test(l) && isCleanTitle(l)) { title = l; break; }
    }
  }
  if (title) {
    title = title
      .replace(/^[\d一二三四五六七八九十]+[.、．\s]+/, '')
      .replace(/\s+/g, ' ')
      .split(/[:：。]/)[0]
      .trim()
      .slice(0, 60);
    if (!isCleanTitle(title)) title = '';
  }

  // 智能提取会议/活动日期范围（严格过滤发文落款日期、截止日期与历史引用年份如 2019）
  let start = '', end = '';
  // 1) 优先匹配带“会议时间/培训时间/活动时间/时间/日期”上下文的显式范围
  const ctxRange = t.match(/(?:会议时间|培训时间|活动时间|举办时间|报到及会议时间|时间|日期)[^\n]{0,18}?(20[23]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(20[23]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
  if (ctxRange) {
    const y1 = +ctxRange[1], m1 = +ctxRange[2], d1 = +ctxRange[3];
    const y2 = ctxRange[4] ? +ctxRange[4] : y1;
    const m2 = ctxRange[5] ? +ctxRange[5] : m1;
    const d2 = +ctxRange[6];
    const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
    if (a && b && b >= a && daysBetween(a, b) <= 21) { start = a; end = b; }
  }
  // 2) 次选任意显式日期范围（如 "2025年10月23日-25日"、"8月11日至15日"）
  if (!start) {
    const anyRange = t.match(/(20[23]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(20[23]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
    if (anyRange) {
      const y1 = +anyRange[1], m1 = +anyRange[2], d1 = +anyRange[3];
      const y2 = anyRange[4] ? +anyRange[4] : y1;
      const m2 = anyRange[5] ? +anyRange[5] : m1;
      const d2 = +anyRange[6];
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a && daysBetween(a, b) <= 21) { start = a; end = b; }
    }
  }
  // 3) 过滤落款/截止/旧年份后的日期兜底（避免 2019 历史文件年份或落款日期污染）
  const allDates = extractDates(t).filter((d) => {
    const before = t.slice(Math.max(0, d.index - 16), d.index);
    const after = t.slice(d.index + d.raw.length, d.index + d.raw.length + 12);
    if (/印发|发文|成文|截止|前报|号|〔|\[/.test(before) || /前报|截止|印发|发文/.test(after)) return false;
    return true;
  });
  if (!start && allDates.length) {
    const sorted = allDates.map((d) => d.iso).sort();
    const newest = sorted[sorted.length - 1];
    const recent = sorted.filter((iso) => Math.abs(daysBetween(iso, newest)) <= 21);
    if (recent.length) {
      start = recent[0];
      end = recent[recent.length - 1];
    }
  }

  // 地点优先从显式“地点/地址/在XX举办”提取，避免被主办方所在城市（如北京）抢走
  const explicitPlaceCtx =
    firstMatch(t, /(?:会议地点|培训地点|活动地点|报到地点|举办地点|地点|地址)[:：]?\s*([^\n]{2,40})/) ||
    firstMatch(t, /(?:在|赴|于)([\u4e00-\u9fa5]{2,14}?(?:市|州|县|区|大学|学院|中心|酒店|宾馆))(?:举办|召开|开展|举行|参加|培训|学习|报到)/) ||
    '';
  const placeCities = findCities(explicitPlaceCtx).filter((c) => c !== '凯里');
  const docCities = findCities(stripBuyerBoilerplate(t)).filter((c) => c !== '凯里');
  const place = placeCities[0] || (explicitPlaceCtx ? explicitPlaceCtx.replace(/[。，,；;].*$/, '').trim().slice(0, 20) : '') || docCities[0] || '';

  // 严格区分“统一安排食宿（免费/由举办方承担）”与“统一安排，费用自理”
  const rawFullBoard = /统一安排食宿|食宿统一|统一安排住宿|食宿由(?:举办|主办|承办|会务)[^，。]{0,12}(?:统一安排|承担|负责)/.test(t);
  const selfBoard = /费用自理|食宿自理|住宿自理|食宿费用自理|交通及?食宿(?:费)?自理|差旅费自理|自理费用|费用由所在单位报销|费用回原单位报销/.test(t);
  const fullBoard = rawFullBoard && !selfBoard;
  const isMeeting = /会议|培训|研讨|论坛|研修|学习班|培训班|年会|交流会/.test(t);

  return {
    title,
    dates: allDates,
    start,
    end,
    place,
    cities: placeCities.length ? placeCities : docCities,
    fullBoard,
    selfBoard,
    rawFullBoard,
    isMeeting,
  };
}

export function extractGeneric(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceDate = extractInvoiceDate(t);
  const dates = extractDates(t);
  const cleanT = stripBuyerBoilerplate(t);
  return {
    amount: pickAmount(amounts, ['价税合计', '小写', '合计', '金额']),
    date: invoiceDate || (dates.length ? dates[0].iso : ''),
    invoiceDate,
    cities: findCities(cleanT),
    invoiceNo: extractInvoiceNo(t),
    item: firstMatch(t, /\*([^*]{2,24})\*/) || firstMatch(t, /(?:货物或应税劳务|项目名称?)[:：]?\s*([^\n]{2,24})/) || '',
  };
}

// ---------- 业务级去重主键分级（D-03：强键自动拦截，弱键仅疑似提醒，绝不误杀同行人票据） ----------
export function makeBusinessKeyInfo(kind, data) {
  const d = data || {};
  // 1) 强键：存在 8~20 位发票号码/电子客票号 → 确定唯一票据，可自动拦截
  if (d.invoiceNo && d.invoiceNo.length >= 8) {
    return { key: `inv:${d.invoiceNo}`, strength: 'strong' };
  }
  const amt = d.amount ? Number(d.amount).toFixed(2) : '';
  // 2) 弱键（火车票）：并入座位号与乘车人消歧；无发票号时标为 weak，仅提示确认而不静默拦截
  if (kind === 'train' && d.date && d.trainNo && amt) {
    const disambig = [d.seatNo, d.passenger].filter(Boolean).join(':');
    return {
      key: `train:${d.date}:${d.trainNo.toUpperCase()}:${amt}${disambig ? ':' + disambig : ''}`,
      strength: 'weak',
    };
  }
  // 3) 弱键（机票）：日期 + 航班 + 金额
  if (kind === 'plane' && d.date && d.flight && amt) {
    return { key: `plane:${d.date}:${d.flight.toUpperCase()}:${amt}`, strength: 'weak' };
  }
  // 4) 弱键（住宿票）：酒店名 + 日期 + 金额（同行人同酒店同价不静默误杀）
  if (kind === 'lodging' && amt && (d.hotel || d.invoiceDate || d.checkIn)) {
    const h = (d.hotel || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 10);
    const dt = d.invoiceDate || d.checkIn || '';
    if (h && dt) return { key: `lodging:${h}:${dt}:${amt}`, strength: 'weak' };
    if (h) return { key: `lodging:${h}:${amt}`, strength: 'weak' };
  }
  return { key: '', strength: 'none' };
}

export function makeBusinessKey(kind, data) {
  return makeBusinessKeyInfo(kind, data).key;
}

// ---------- 单文件纯文本分析入口 ----------
export function analyzeText(text, fileName = '') {
  const cls = classify(text, fileName);
  let data = {};
  if (cls.kind === 'train') data = extractTrain(text);
  else if (cls.kind === 'plane') data = extractPlane(text);
  else if (cls.kind === 'lodging') data = extractLodging(text);
  else if (cls.kind === 'doc') data = extractDoc(text);
  else data = extractGeneric(text);
  const keyInfo = ['train', 'plane', 'lodging', 'transport-other', 'invoice-other'].includes(cls.kind)
    ? makeBusinessKeyInfo(cls.kind, data)
    : { key: '', strength: 'none' };
  return {
    kind: cls.kind,
    reason: cls.reason,
    data,
    bizKey: keyInfo.key,
    bizKeyStrength: keyInfo.strength,
    textLen: (text || '').length,
  };
}

// ---------- PDF 文本项按视觉坐标 (Y, X) 重组为自然行 ----------
export function reconstructPdfLines(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const rows = [];
  const Y_TOL = 4.5;
  for (const it of items) {
    const str = (it && it.str) || '';
    if (!str.trim()) continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const x = tr[4] || 0;
    const y = tr[5] || 0;
    let row = rows.find((r) => Math.abs(r.y - y) <= Y_TOL);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, str });
  }
  // PDF 坐标系 Y 轴向上：降序为从上到下，每行内按 X 升序为从左到右
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => {
      r.parts.sort((a, b) => a.x - b.x);
      return r.parts.map((p) => p.str).join(' ');
    })
    .join('\n');
}

// ---------- OFD 纯离线 XML 文本解析（铁路/数电发票官方格式） ----------
export function parseOfdXmlEntries(entries) {
  const lines = [];
  const xmlTextOf = (xml) => {
    // 优先抽取 <ofd:TextCode ...>text</ofd:TextCode> 及其外层 <ofd:TextObject Boundary="x y w h">
    const positioned = [];
    const objRe = /<(?:[\w-]+:)?TextObject[^>]*Boundary="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextObject>/g;
    for (const m of xml.matchAll(objRe)) {
      const [x, y] = m[1].trim().split(/\s+/).map(Number);
      const codes = [...m[2].matchAll(/<(?:[\w-]+:)?TextCode[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextCode>/g)]
        .map((c) => decodeXmlEntities(c[1]))
        .join('');
      if (codes.trim()) positioned.push({ x: x || 0, y: y || 0, str: codes });
    }
    if (positioned.length) {
      // OFD 坐标系 Y 轴向下：升序为从上到下，同行 X 升序为从左到右
      const rows = [];
      for (const p of positioned) {
        let row = rows.find((r) => Math.abs(r.y - p.y) <= 2.2);
        if (!row) { row = { y: p.y, parts: [] }; rows.push(row); }
        row.parts.push(p);
      }
      rows.sort((a, b) => a.y - b.y);
      return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' ')).join('\n');
    }
    // 兜底：直接抽取所有 TextCode
    const rawCodes = [...xml.matchAll(/<(?:[\w-]+:)?TextCode[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextCode>/g)]
      .map((c) => decodeXmlEntities(c[1]))
      .filter((s) => s.trim());
    if (rawCodes.length) return rawCodes.join(' ');
    // 附带结构化发票 XML（如 original_invoice.xml）
    const plain = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return decodeXmlEntities(plain);
  };

  // 先取页面 Content.xml，再取发票结构化附件 XML
  const pageKeys = Object.keys(entries).filter((k) => /Pages\/Page_\d+\/Content\.xml$/i.test(k)).sort();
  for (const k of pageKeys) {
    const t = xmlTextOf(entries[k]);
    if (t) lines.push(t);
  }
  const extraKeys = Object.keys(entries).filter((k) => /(?:invoice|custom|tag).*\.xml$/i.test(k) && !pageKeys.includes(k));
  for (const k of extraKeys) {
    const t = xmlTextOf(entries[k]);
    if (t) lines.push(t);
  }
  return lines.join('\n');
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function ofdText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  const entries = {};
  for (const [name, data] of Object.entries(files)) {
    if (name.toLowerCase().endsWith('.xml')) {
      entries[name] = strFromU8(data);
    }
  }
  return parseOfdXmlEntries(entries);
}

// ---------- DOCX / XLSX 纯离线解析 ----------
export function docxText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  let txt = '';
  const ordered = ['word/document.xml', ...Object.keys(files).filter((k) => k.startsWith('word/') && k.endsWith('.xml') && k !== 'word/document.xml')];
  for (const name of ordered) {
    if (!files[name]) continue;
    txt += strFromU8(files[name]) + '\n';
  }
  return decodeXmlEntities(
    txt
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<[^>]+>/g, '')
  );
}

export function xlsxText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const xml = strFromU8(files['xl/sharedStrings.xml']);
    for (const si of xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) {
      const t = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1])).join('');
      shared.push(t);
    }
  }
  const out = [];
  const sheets = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort();
  for (const sh of sheets) {
    const xml = strFromU8(files[sh]);
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const isShared = /t="s"/.test(c[1]);
        const vMatch = c[2].match(/<v>([\s\S]*?)<\/v>/);
        const tMatch = c[2].match(/<t[^>]*>([\s\S]*?)<\/t>/);
        if (isShared && vMatch) cells.push(shared[+vMatch[1]] || '');
        else if (tMatch) cells.push(decodeXmlEntities(tMatch[1]));
        else if (vMatch) cells.push(vMatch[1]);
      }
      const line = cells.filter(Boolean).join(' ');
      if (line.trim()) out.push(line);
    }
  }
  return out.join('\n');
}

// ---------- TXT 编码自动识别（先严格 UTF-8，失败自动回退 GB18030/GBK，修复 D-06） ----------
export function decodeTextBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

// ---------- ZIP 压缩包自动展开（含防压缩炸弹安全限流与禁嵌套，修复 D-10） ----------
export const SUPPORTED_EXT_RE = /\.(pdf|ofd|jpe?g|png|bmp|webp|tiff?|docx?|xlsx|txt)$/i;
export const ZIP_LIMITS = {
  maxArchiveBytes: 50 * 1024 * 1024, // 单个压缩包不超过 50MB
  maxEntries: 60,                     // 最多展开 60 个文件
  maxFileBytes: 20 * 1024 * 1024,     // 单文件解压不超过 20MB
  maxTotalBytes: 80 * 1024 * 1024,    // 总解压大小不超过 80MB
};

export async function expandZipFile(zipFile) {
  if (zipFile.size > ZIP_LIMITS.maxArchiveBytes) {
    throw new Error(`压缩包体积超过 ${(ZIP_LIMITS.maxArchiveBytes / 1048576).toFixed(0)}MB 安全限制，请手动解压后分批导入`);
  }
  const { unzipSync } = window.fflate;
  const bytes = new Uint8Array(await zipFile.arrayBuffer());
  let entryCount = 0;
  let totalBytes = 0;
  const skipped = [];

  const files = unzipSync(bytes, {
    filter(file) {
      const name = file.name || '';
      if (name.endsWith('/') || name.startsWith('__MACOSX/') || /(^|\/)\._/.test(name)) return false;
      const baseName = name.split('/').pop();
      if (!baseName || baseName.startsWith('.')) return false;
      if (/\.zip$/i.test(baseName)) {
        skipped.push(`${baseName}（不支持嵌套压缩包）`);
        return false;
      }
      if (!SUPPORTED_EXT_RE.test(baseName)) {
        skipped.push(baseName);
        return false;
      }
      if (file.originalSize > ZIP_LIMITS.maxFileBytes) {
        skipped.push(`${baseName}（单文件超过 20MB 限制）`);
        return false;
      }
      if (entryCount >= ZIP_LIMITS.maxEntries) {
        skipped.push(`${baseName}（超过单包 60 文件上限）`);
        return false;
      }
      if (totalBytes + file.originalSize > ZIP_LIMITS.maxTotalBytes) {
        skipped.push(`${baseName}（超过总解压 80MB 上限）`);
        return false;
      }
      entryCount += 1;
      totalBytes += file.originalSize;
      return true;
    },
  });

  const extracted = [];
  for (const [entryName, data] of Object.entries(files)) {
    const baseName = entryName.split('/').pop();
    if (!baseName || !data || !data.length) continue;
    const f = new File([data], baseName, { type: '' });
    f._fromZip = zipFile.name;
    extracted.push(f);
  }
  return { extracted, skipped };
}

// ---------- 文件哈希（用于快速去重） ----------
export async function computeFileHash(bytes) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // 兜底轻量哈希
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

// ---------- OCR 引擎（Tesseract.js WASM 离线识别） ----------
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
  const { width, height } = bitmap;
  let scale = Math.min(maxSide / Math.max(width, height), 1);
  if (Math.max(width, height) * scale < minSide) scale = Math.min(minSide / Math.max(width, height), 2.2);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  // 柔和自适应对比度拉伸（保护红章盖字与浅色字迹，避免硬二值化截断笔画）
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let minL = 255, maxL = 0;
  for (let i = 0; i < d.length; i += 16) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (g < minL) minL = g;
    if (g > maxL) maxL = g;
  }
  const span = Math.max(40, maxL - minL);
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let v = ((g - minL) / span) * 255;
    v = v > 235 ? 255 : v < 25 ? 0 : Math.round(v);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const cjkCount = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;

function rotateCanvas(canvas, deg) {
  const c = document.createElement('canvas');
  const land = deg === 90 || deg === 270;
  c.width = land ? canvas.height : canvas.width;
  c.height = land ? canvas.width : canvas.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}

async function blobToDataUrl(blob, maxSide = 1400) {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    return c.toDataURL('image/jpeg', 0.88);
  } catch {
    return '';
  }
}

export async function ocrImage(blob, onProgress) {
  const bitmap = await createImageBitmap(blob);
  const canvas = await scaleImage(bitmap);
  if (bitmap.close) bitmap.close();
  const worker = await getOCR(onProgress);
  const r0 = await worker.recognize(canvas);
  let text = r0.data.text || '';
  const conf0 = r0.data.confidence || 0;
  // 若中文稀少或置信度过低（疑似横置/倒置照片），自动试转 90/270/180 度取最优
  const needsRotate = (cjkCount(text) < 10 || conf0 < 45) && text.replace(/\s/g, '').length > 6;
  if (needsRotate) {
    let best = text;
    let bestScore = cjkCount(text) * (0.5 + conf0 / 100);
    for (const deg of [90, 270, 180]) {
      const rc = rotateCanvas(canvas, deg);
      const r = await worker.recognize(rc);
      const t = r.data.text || '';
      const sc = cjkCount(t) * (0.5 + (r.data.confidence || 0) / 100);
      if (sc > bestScore) { bestScore = sc; best = t; }
    }
    text = best;
  }
  return text;
}

let pdfjs = null;
export async function extractPdfText(bytes) {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  }
  const pdf = await pdfjs.getDocument({
    data: bytes,
    cMapUrl: new URL('vendor/pdfjs/cmaps/', location.href).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', location.href).href,
    useSystemFonts: true,
  }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const txt = reconstructPdfLines(tc.items);
    pages.push({ page: i, text: txt, needsOcr: pdfPageNeedsOcr(txt) });
  }
  return { pdf, pages };
}

export async function renderPdfPage(pdf, pageNo, scale = 2.0) {
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  scale = Math.min(scale, 2400 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width; canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return blob;
}

function uint8ToBase64(u8) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// ---------- 主入口：解析单个文件并生成原票预览图 ----------
const MAX_OCR_PDF_PAGES = 3;

export async function processFile(file, { onProgress, signal } = {}) {
  const name = file.name;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const result = {
    name,
    ext,
    path: file.path || '',
    fromZip: file._fromZip || '',
    size: file.size,
    hash: '',
    kind: 'unknown',
    reason: '',
    bizKey: '',
    bizKeyStrength: 'none',
    data: {},
    text: '',
    pages: 0,
    ocr: false,
    ocrTruncated: false,
    previewUrl: '',
    rawB64: '',
    error: '',
  };

  try {
    if (signal?.aborted) throw new Error('已取消处理');
    const bytes = new Uint8Array(await file.arrayBuffer());
    result.hash = await computeFileHash(bytes);
    // 保存原始文件（限 12MB 内）以支持历史记录归档后重新查看原票
    if (bytes.length <= 12 * 1024 * 1024) {
      result.rawB64 = uint8ToBase64(bytes);
    }

    if (ext === 'pdf') {
      const { pdf, pages } = await extractPdfText(bytes);
      result.pages = pdf.numPages;
      const texts = [];
      let ocrPagesDone = 0;
      // 始终渲染第 1 页用于原票并排对照与发票拼版附件
      try {
        const p1Blob = await renderPdfPage(pdf, 1, 1.8);
        result.previewUrl = await blobToDataUrl(p1Blob, 1400);
        if (pages[0] && pages[0].needsOcr) {
          if (signal?.aborted) throw new Error('已取消处理');
          const t = await ocrImage(p1Blob, onProgress);
          texts.push(pages[0].text ? `${pages[0].text}\n${t}` : t);
          result.ocr = true;
          ocrPagesDone += 1;
        } else if (pages[0]) {
          texts.push(pages[0].text);
        }
        onProgress && onProgress({ status: 'page', page: 1, total: pdf.numPages });
      } catch (e) {
        if (signal?.aborted) throw e;
        if (pages[0]) texts.push(pages[0].text);
      }

      for (let i = 1; i < pages.length; i++) {
        if (signal?.aborted) throw new Error('已取消处理');
        const p = pages[i];
        if (p.needsOcr) {
          if (ocrPagesDone >= MAX_OCR_PDF_PAGES) {
            result.ocrTruncated = true;
            continue;
          }
          const blob = await renderPdfPage(pdf, p.page, 1.8);
          const t = await ocrImage(blob, onProgress);
          texts.push(p.text ? `${p.text}\n${t}` : t);
          result.ocr = true;
          ocrPagesDone += 1;
        } else {
          texts.push(p.text);
        }
        onProgress && onProgress({ status: 'page', page: p.page, total: pdf.numPages });
      }
      result.text = texts.join('\n');
    } else if (ext === 'ofd') {
      result.text = ofdText(bytes);
      result.pages = 1;
    } else if (['jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff'].includes(ext)) {
      result.pages = 1;
      result.previewUrl = await blobToDataUrl(file, 1400);
      if (signal?.aborted) throw new Error('已取消处理');
      result.text = await ocrImage(file, onProgress);
      result.ocr = true;
    } else if (ext === 'docx') {
      result.text = docxText(bytes);
    } else if (ext === 'xlsx') {
      result.text = xlsxText(bytes);
    } else if (ext === 'doc') {
      if (typeof window !== 'undefined' && window.desk && window.desk.extractDocText) {
        const r = await window.desk.extractDocText(uint8ToBase64(bytes), name);
        if (r && r.ok) result.text = r.text;
        else result.error = (r && r.error) || '老版 .doc 文件暂无法直接读取，建议另存为 .docx 或 PDF 后导入';
      } else {
        result.error = '老版 .doc 文件需另存为 .docx 或 PDF 后导入';
      }
    } else if (ext === 'txt') {
      result.text = decodeTextBytes(bytes);
    } else {
      result.error = `不支持的文件格式（.${ext || '未知'}），请转为 PDF / 图片 / DOCX 后导入`;
    }

    if (!result.error && result.text.trim()) {
      Object.assign(result, analyzeText(result.text, name));
    } else if (!result.error) {
      result.error = '文件中未能提取到可读文字（可能是加密 PDF、空白页或过模糊图片）';
    }
  } catch (e) {
    result.error = e && e.message === '已取消处理'
      ? '已手动取消识别'
      : `文件解析失败（${e && e.message ? e.message : '文件可能已损坏或受密码保护'}）`;
  }
  return result;
}
