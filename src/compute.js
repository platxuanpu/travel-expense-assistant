// ============================================================
// 差旅计算与强防呆校验引擎：
// 支持：整数分(cents)精准核算、超席别核定金额与自理差额(D-01)、
//       多城分段住宿限额与日历区间去重封顶(P0-04)、多职级合单与乘车人绑定、
//       强弱去重提示(D-03)、提交日期口径两年有效期校验、清单严格平账
// ============================================================
import {
  MEAL,
  TRANSIT,
  RULES,
  TRANSPORT_LEVEL,
  locate,
  resolveLodgingLocation,
  levelLabel,
  resolvePolicyTier,
  policyTierIndex,
  isWestThree,
  extractCleanCity,
  getLodgingStandardForDate,
  summarizeLodgingForDates,
} from './rules.js';
import { daysBetween, nightsBetween, addDays, fmtDate } from './parse.js';

const BAD_PASSENGER_RE = /(?:姓名|旅客|乘车人|乘机人|电子|有效|身份|证件|发票|购买方|销售方|承运人|签注|客票|航班|经济舱|公务舱|商务舱|二等座|一等座|未知|^无$)/;
const STUDENT_TAG_RE = /^(?:学生|随行学生|参赛学生|实习学生|在校学生|本科生|专科生|高职生|中职生|研究生)$/;
export const CLAIMABLE_VOUCHER_KINDS = new Set(['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other']);

/**
 * 从交通行程与已解析票据中提取去重后的教职工与随行学生姓名（自动识别铁路学生票“学/学生优惠”，防止误回填为教职工错发补助）
 */
export function extractAutoPeople(legs = [], files = []) {
  const staff = [];
  const students = [];
  const tryAdd = (raw, isStudent = false) => {
    const s = String(raw || '').replace(/\s+/g, '').trim();
    if (!s || /[*＊\dA-Za-z]/.test(s)) return;
    if (!/^[\u4e00-\u9fa5·]{2,6}$/.test(s)) return;
    if (BAD_PASSENGER_RE.test(s)) return;
    if (isStudent) {
      const idx = staff.indexOf(s);
      if (idx >= 0) staff.splice(idx, 1);
      if (!students.includes(s)) students.push(s);
    } else if (!students.includes(s) && !staff.includes(s)) {
      staff.push(s);
    }
  };
  for (const l of legs || []) if (l?.passenger) tryAdd(l.passenger, Boolean(l.isStudent));
  for (const f of files || []) {
    if (!f || f.ignored || f.duplicateOf || f.status === 'error') continue;
    if (['train', 'plane', 'ship'].includes(f.kind) && f.data?.passenger) {
      tryAdd(f.data.passenger, Boolean(f.data.isStudent));
    }
  }
  return { staff, students };
}

/**
 * 从交通行程与已解析票据中提取去重后的规范中文姓名列表（兼容旧调用方）
 */
export function extractAutoTravelers(legs = [], files = []) {
  const { staff, students } = extractAutoPeople(legs, files);
  return [...staff, ...students];
}

/**
 * 跨历史单据全局发票查重（严格限定仅比对历史中非草稿、非忽略、实际计费凭证强键，绝不误拦通知/水单/自身重开单）
 */
export function checkCrossRecordDuplicates(files = [], claimedFingerprints = [], currentRecordId = '') {
  const map = {};
  const list = [];
  if (!Array.isArray(files) || !files.length || !Array.isArray(claimedFingerprints) || !claimedFingerprints.length) {
    return { map, list };
  }
  const byInvNo = new Map();
  const byHash = new Map();
  for (const fp of claimedFingerprints) {
    if (!fp || !fp.recordId) continue;
    if (currentRecordId && fp.recordId === currentRecordId) continue;
    if (fp.reimbStatus === 'draft' || fp.ignored) continue;
    if (fp.kind && !CLAIMABLE_VOUCHER_KINDS.has(fp.kind)) continue;
    const inv = String(fp.invoiceNo || '').trim();
    if (inv.length >= 8 && !byInvNo.has(inv)) byInvNo.set(inv, fp);
    const h = String(fp.hash || '').trim();
    if (h.length >= 16 && !byHash.has(h)) byHash.set(h, fp);
  }
  for (const f of files) {
    if (!f || f.ignored || f.duplicateOf || f.status === 'error') continue;
    if (!CLAIMABLE_VOUCHER_KINDS.has(f.kind)) continue;
    const inv = String(f.data?.invoiceNo || '').trim();
    const h = String(f.hash || '').trim();
    let hit = null;
    let reason = '';
    if (inv.length >= 8 && byInvNo.has(inv)) {
      hit = byInvNo.get(inv);
      reason = `同发票号 ${inv}`;
    } else if (h.length >= 16 && byHash.has(h)) {
      hit = byHash.get(h);
      reason = '同文件哈希';
    }
    if (hit) {
      const info = {
        fileId: f.id,
        fileName: f.name || '',
        recordId: hit.recordId,
        recordTitle: hit.recordTitle || hit.recordId,
        start: hit.start || '',
        reimbStatus: hit.reimbStatus || 'pending',
        invoiceNo: inv,
        reason,
      };
      map[f.id] = info;
      list.push(info);
    }
  }
  return { map, list };
}

const GENERIC_OTA_NAME_RE = /^(?:携程|同程|美团|飞猪|艺龙|去哪儿|途牛|马蜂窝|商旅|旅游|代订|平台|住宿|酒店|宾馆|旅馆|民宿|饭店)$/;

function normalizeHotelCore(raw) {
  return String(raw || '')
    .replace(/\s+/g, '')
    .replace(/[（(][^）)]{0,10}(?:分?店|门店|总店|旗舰店)[）)]/g, '')
    .replace(/[()（）·\-_.,，。]/g, '')
    .replace(/\*?住宿服务\*?|代订住宿费?|代订房费?|住宿费|房费|客房费?/g, '')
    .replace(/(?:股份)?有限(?:责任)?公司.*$/, '')
    .replace(/(?:酒店管理|管理|餐饮|旅游|服务|商务|文化)?(?:分公司|分店|门店|营业部)?$/, '')
    .replace(/(?:国际)?(?:大酒店|酒店|宾馆|旅馆|大饭店|饭店|民宿|客栈|度假村|招待所|公寓|旅社|山庄)$/, '')
    .trim();
}

function normalizeHotelGroupCore(raw) {
  const c = normalizeHotelCore(raw);
  if (!c || c.length < 2 || GENERIC_OTA_NAME_RE.test(c)) return '';
  return c;
}

function isHotelNameMatched(a, b) {
  const s1 = String(a || '').replace(/\s+/g, '');
  const s2 = String(b || '').replace(/\s+/g, '');
  if (!s1 || !s2) return false;
  const c1 = normalizeHotelCore(s1);
  const c2 = normalizeHotelCore(s2);
  if (!c1 || !c2 || c1.length < 2 || c2.length < 2) return false;
  if (GENERIC_OTA_NAME_RE.test(c1) || GENERIC_OTA_NAME_RE.test(c2)) return false;
  if (c1 === c2 || c1.includes(c2) || c2.includes(c1)) return true;
  // 剥离前导省/市名再比对核心字号（如 "成都锦江星耀" vs "锦江星耀"）
  const stripCity = (s) => s.replace(/^[\u4e00-\u9fa5]{2,3}(?:省|市|州)/, '');
  const k1 = stripCity(c1), k2 = stripCity(c2);
  if (k1.length >= 2 && k2.length >= 2 && !GENERIC_OTA_NAME_RE.test(k1) && !GENERIC_OTA_NAME_RE.test(k2)) {
    return k1 === k2 || k1.includes(k2) || k2.includes(k1);
  }
  return false;
}

function folioStayNightDates(checkIn, checkOut, nights) {
  if (!checkIn || !/^\d{4}-\d{2}-\d{2}/.test(checkIn)) return [];
  const start = checkIn.slice(0, 10);
  let count = 0;
  if (checkOut && /^\d{4}-\d{2}-\d{2}/.test(checkOut)) {
    count = nightsBetween(start, checkOut.slice(0, 10));
  }
  if (!(count > 0)) count = Math.max(0, Number(nights) || 0);
  const out = [];
  let cur = start;
  for (let i = 0; i < Math.min(count, 60); i++) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

/**
 * 酒店账单/水单（lodging-folio）与无入离店日期的住宿税票严格配对互补（1 对 1 绑定 + 严禁无条件广播 + 防日期重叠）
 */
export function syncFolioDatesToLodging(lodgingList = [], files = []) {
  const folios = (files || []).filter(
    (f) => f && !f.ignored && !f.duplicateOf && f.status !== 'error' && f.kind === 'lodging-folio' && f.data && (f.data.checkIn || f.data.checkOut || f.data.nights)
  );
  if (!folios.length || !(lodgingList || []).length) return false;

  // 先登记已有明确入住日期的住宿票占用区间，避免回填引发重叠冲突
  const occupiedNights = new Set();
  for (const l of lodgingList) {
    if (!l || !l.checkIn) continue;
    for (const d of folioStayNightDates(l.checkIn, l.checkOut, l.nights)) {
      occupiedNights.add(d);
    }
  }

  // 构建所有满足严格门槛（①订单号一致 ②金额差 ≤ max(5元, 3%) ③酒店核心名匹配）的候选对并按吻合度排序
  const candidates = [];
  for (let li = 0; li < lodgingList.length; li++) {
    const l = lodgingList[li];
    if (!l || (l.checkIn && l.checkOut && Number(l.nights) > 0)) continue;
    const lAmt = Number(l.amount) || 0;
    const lOrder = String(l.orderNo || '').trim().toUpperCase();
    for (let fi = 0; fi < folios.length; fi++) {
      const f = folios[fi];
      const fd = f.data || {};
      const fAmt = Number(fd.amount) || 0;
      const fOrder = String(fd.orderNo || '').trim().toUpperCase();

      const orderMatch = Boolean(lOrder && fOrder && lOrder === fOrder);
      const amtDiff = lAmt > 0 && fAmt > 0 ? Math.abs(fAmt - lAmt) : Infinity;
      const amtTol = lAmt > 0 ? Math.max(5, lAmt * 0.03) : 0;
      const amtMatch = Boolean(lAmt > 0 && fAmt > 0 && amtDiff <= amtTol);
      const hotelMatch = isHotelNameMatched(l.hotel, fd.hotel);

      if (!orderMatch && !amtMatch && !hotelMatch) continue;

      let score = 0;
      if (orderMatch) score += 1000;
      if (amtMatch) score += 300 - Math.min(100, (amtDiff / Math.max(1, amtTol)) * 100);
      if (hotelMatch) score += 200;
      candidates.push({ li, fi, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const usedFolios = new Set();
  const usedLodgings = new Set();
  let changed = false;

  for (const { li, fi } of candidates) {
    if (usedLodgings.has(li) || usedFolios.has(fi)) continue;
    const l = lodgingList[li];
    const f = folios[fi];
    const fd = f.data || {};
    const candDates = folioStayNightDates(fd.checkIn, fd.checkOut, fd.nights);
    // 防重叠：若该账单日期区间与已有其他住宿票冲突，放弃回填
    if (candDates.length && candDates.some((d) => occupiedNights.has(d))) continue;

    let itemChanged = false;
    if (!l.checkIn && fd.checkIn) { l.checkIn = fd.checkIn; itemChanged = true; }
    if (!l.checkOut && fd.checkOut) { l.checkOut = fd.checkOut; itemChanged = true; }
    if (!(Number(l.nights) > 0)) {
      const n = (l.checkIn && l.checkOut ? nightsBetween(l.checkIn, l.checkOut) : 0) || fd.nights || 0;
      if (n > 0) { l.nights = n; itemChanged = true; }
    }
    if (!l.city && fd.cities?.length) { l.city = fd.cities[0]; itemChanged = true; }
    if (itemChanged) {
      l._datesFromFolio = f.name || '酒店附单';
      usedFolios.add(fi);
      usedLodgings.add(li);
      for (const d of candDates) occupiedNights.add(d);
      changed = true;
    }
  }
  return changed;
}

/**
 * 推断行程起止日期（修复 P0-4：绝不允许无入住日期的开票日 invoiceDate 强压成 start === end = 0 晚）
 */
export function inferAutoTripDates(legs = [], lodging = [], files = []) {
  const strongDates = [];
  for (const l of legs || []) if (l?.date) strongDates.push(l.date);
  for (const l of lodging || []) {
    if (l?.checkIn) strongDates.push(l.checkIn);
    if (l?.checkOut) strongDates.push(l.checkOut);
  }
  for (const f of files || []) {
    if (f && !f.ignored && !f.duplicateOf && f.kind === 'lodging-folio' && f.data) {
      if (f.data.checkIn) strongDates.push(f.data.checkIn);
      if (f.data.checkOut) strongDates.push(f.data.checkOut);
    }
  }

  if (strongDates.length) {
    const sorted = [...strongDates].sort();
    let bestCluster = [sorted[0]];
    for (let i = 0; i < sorted.length; i++) {
      const cluster = [];
      for (let j = i; j < sorted.length; j++) {
        if (daysBetween(sorted[i], sorted[j]) <= 25) cluster.push(sorted[j]);
      }
      if (cluster.length > bestCluster.length || (cluster.length === bestCluster.length && cluster[cluster.length - 1] > bestCluster[bestCluster.length - 1])) {
        bestCluster = cluster;
      }
    }
    return { start: bestCluster[0], end: bestCluster[bestCluster.length - 1] };
  }

  // 次优先：出差通知中的会议起止日
  const doc = (files || []).find((f) => f && f.kind === 'doc' && !f.ignored && !f.duplicateOf && f.data?.start);
  if (doc) {
    return { start: doc.data.start, end: doc.data.end || doc.data.start };
  }

  // 弱参考：仅在住宿发票明确具备晚数（nights >= 1）和开票日时按 [invoiceDate - nights, invoiceDate] 推算；
  // 绝不把缺失入住日和晚数的开票日强压成 start === end（0晚）！
  const withNights = (lodging || []).find((l) => l && l.invoiceDate && Number(l.nights) >= 1);
  if (withNights) {
    const n = Math.min(30, Math.max(1, Number(withNights.nights)));
    return { start: addDays(withNights.invoiceDate, -n), end: withNights.invoiceDate };
  }

  return { start: '', end: '' };
}

// ---------- 整数分（cents）货币运算工具（彻底杜绝 IEEE-754 浮点误差） ----------
export function toCents(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + (n >= 0 ? 1e-8 : -1e-8));
}

export function fromCents(c) {
  const n = Number(c);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

export const round2 = (v) => fromCents(toCents(v));

export function sumCents(arr) {
  let s = 0;
  for (const x of arr || []) s += Math.round(Number(x) || 0);
  return s;
}

/**
 * 按权重将 totalCents 按整数分比例分摊，末项配平确保总和严格等于 totalCents
 */
export function allocateCents(totalCents, weights) {
  const n = (weights || []).length;
  if (n === 0) return [];
  const total = Math.max(0, Math.round(Number(totalCents) || 0));
  if (n === 1) return [total];
  const wSum = weights.reduce((a, w) => a + Math.max(0, Number(w) || 0), 0);
  if (wSum <= 0) return weights.map(() => 0);
  const out = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      out.push(Math.max(0, total - acc));
    } else {
      const part = Math.round((total * Math.max(0, Number(weights[i]) || 0)) / wSum);
      out.push(part);
      acc += part;
    }
  }
  return out;
}

/**
 * 解析出差人及可选独立职级/师生角色（统一走 rules.js 的唯一权威函数 resolvePolicyTier）
 * 支持 "王某(州级) 李某(县级)"、"王老师, 李小华(学生), 赵敏(学生)"、以及独立随行学生字段 studentsRaw
 */
export function parseTravelers(raw, defaultLevel = 'county', studentsRaw = '') {
  const defTier = resolvePolicyTier(defaultLevel, 'county');
  const out = [];
  const byName = new Map();
  const pushOne = (name, level, role) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (byName.has(clean)) {
      const prev = byName.get(clean);
      if (role === 'student') {
        prev.role = 'student';
        prev.level = 'county';
      }
      return;
    }
    const obj = role === 'student'
      ? { name: clean, level: 'county', role: 'student' }
      : { name: clean, level };
    byName.set(clean, obj);
    out.push(obj);
  };

  const s = String(raw || '').trim();
  const re = /([^\s,，、;；\n（()）]+)\s*(?:[（(]([^）)]*)[）)])?/g;
  if (s) {
    let m;
    while ((m = re.exec(s)) !== null) {
      const name = m[1].trim();
      if (!name) continue;
      const lvTxt = (m[2] || '').trim().replace(/\s+/g, '');
      if (lvTxt && STUDENT_TAG_RE.test(lvTxt)) {
        pushOne(name, 'county', 'student');
      } else {
        pushOne(name, lvTxt ? resolvePolicyTier(lvTxt, defTier) : defTier, 'staff');
      }
    }
  }

  const st = String(studentsRaw || '').trim();
  if (st) {
    const reS = /([^\s,，、;；\n（()）]+)\s*(?:[（(]([^）)]*)[）)])?/g;
    let m;
    while ((m = reS.exec(st)) !== null) {
      const name = m[1].trim();
      if (name) pushOne(name, 'county', 'student');
    }
  }
  return out;
}

/**
 * 将票面乘车人姓名与出差人列表匹配（支持完全匹配及唯一脱敏匹配如 "王*明"）
 */
export function matchTravelerByPassenger(passenger, travelerObjs) {
  const p = String(passenger || '').replace(/\s+/g, '').trim();
  if (!p || !Array.isArray(travelerObjs) || !travelerObjs.length) return null;
  const exact = travelerObjs.find((t) => t.name && t.name.replace(/\s+/g, '') === p);
  if (exact) return exact;
  if (/[*＊]/.test(p)) {
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*|＊/g, '.+');
    const re = new RegExp(`^${escaped}$`);
    const hits = travelerObjs.filter((t) => t.name && re.test(t.name.replace(/\s+/g, '')));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

function isoAddLocal(iso, n) {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function itemCalendarSpan(item, fallbackNights, tripNights) {
  const hasInOut = item.checkIn && item.checkOut && /^\d{4}-\d{2}-\d{2}/.test(item.checkIn) && /^\d{4}-\d{2}-\d{2}/.test(item.checkOut);
  if (hasInOut) {
    const diff = nightsBetween(item.checkIn, item.checkOut);
    if (diff > 0) return diff;
  }
  const n = Math.max(1, Number(fallbackNights) || 1);
  return tripNights > 0 ? Math.min(n, tripNights) : n;
}

export function combinedTravelersText(state) {
  return [state?.travelers, state?.companions].map((s) => String(s || '').trim()).filter(Boolean).join(',');
}

export function travelersList(state) {
  return parseTravelers(combinedTravelersText(state), resolvePolicyTier(state.level, 'county'), state?.students || '').map((t) => t.name);
}

export function tripDays(state) {
  if (!state.start || !state.end) return 0;
  const n = daysBetween(state.start, state.end);
  return n > 0 ? n : 0;
}

export function levelIndex(level) {
  return policyTierIndex(level);
}

/**
 * 判定单条交通行程是否超出允许乘坐等级（D-01）
 */
export function isLegOverClass(leg, level = 'county') {
  if (!leg) return false;
  const cls = (leg.seatClass || '').trim();
  if (!cls) return false;
  const allowedRank = TRANSPORT_LEVEL.levelRank[resolvePolicyTier(level, 'county')] ?? 3;
  if (leg.mode === 'train') {
    const rank = TRANSPORT_LEVEL.trainClassRank[cls];
    return Boolean(rank && rank < allowedRank);
  }
  if (leg.mode === 'plane') {
    const rank = TRANSPORT_LEVEL.planeClassRank[cls];
    return Boolean(rank && rank < allowedRank);
  }
  return false;
}

export const MODE_LABEL = {
  train: '火车',
  highspeed: '高铁/动车',
  plane: '飞机',
  ship: '轮船',
  bus: '长途汽车',
  car: '汽车',
  other: '其他',
};

export function compute(state) {
  const defaultLevel = resolvePolicyTier(state.level || 'county', 'county');
  const travelerObjs = parseTravelers(combinedTravelersText(state), defaultLevel, state?.students || '');
  const travelers = travelerObjs.map((t) => t.name);
  const effectiveTravelers = travelerObjs.length ? travelerObjs : [{ name: '', level: defaultLevel, role: 'staff' }];
  const n = effectiveTravelers.length;
  const studentCount = effectiveTravelers.filter((t) => t.role === 'student').length;
  const staffCount = effectiveTravelers.filter((t) => t.role !== 'student').length;
  const primaryLevel = effectiveTravelers[0]?.level || defaultLevel;
  const hasMixedLevels = new Set(effectiveTravelers.map((t) => t.level)).size > 1;
  // 合单多人存在不同职级时，分别记录最高与最低职级
  const highestLevel = effectiveTravelers.reduce(
    (best, t) => ((TRANSPORT_LEVEL.levelRank[t.level] ?? 3) < (TRANSPORT_LEVEL.levelRank[best] ?? 3) ? t.level : best),
    primaryLevel
  );
  const lowestLevel = effectiveTravelers.reduce(
    (worst, t) => ((TRANSPORT_LEVEL.levelRank[t.level] ?? 3) > (TRANSPORT_LEVEL.levelRank[worst] ?? 3) ? t.level : worst),
    primaryLevel
  );

  const dateInverted = Boolean(state.start && state.end && state.end < state.start);
  const days = dateInverted ? 0 : tripDays(state);

  const loc = locate(state.destination);
  const scope = state.scopeOverride && state.scopeOverride !== 'auto' ? state.scopeOverride : loc.scope;
  const inState = scope === 'inState' || scope === 'kailiCity' || scope === 'kailiNear';
  const destText = `${state.destination || ''}${loc.province || ''}`;
  const mRate = inState ? MEAL.inState : isWestThree(destText) ? MEAL.westThree : MEAL.outState;
  const tRate = inState ? TRANSIT.inState : TRANSIT.outState;

  const homeVisitDays = Math.max(0, Number(state.homeVisitDays || 0));
  // 会议/培训食宿三态（向后兼容旧版 meetingFullBoard 布尔值）
  const boardMode = ['self', 'meal-only', 'full'].includes(state.boardMode)
    ? state.boardMode
    : (state.meetingFullBoard ? 'full' : 'self');
  const defaultBoardDays = boardMode === 'full' || boardMode === 'meal-only' ? Math.min(2, days) : days;
  const rawMealBase = state.mealDays === null || state.mealDays === undefined || state.mealDays === '' ? defaultBoardDays : Number(state.mealDays);
  const rawTransitBase = state.transitDays === null || state.transitDays === undefined || state.transitDays === '' ? defaultBoardDays : Number(state.transitDays);

  // 凯里市区不报销差旅费；三棵树/高新区/下司仅凭据报销交通费，不发补助
  const noSubsidyScope = scope === 'kailiCity' || scope === 'kailiNear';
  const mealDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, round2((Number.isFinite(rawMealBase) ? rawMealBase : defaultBoardDays) - homeVisitDays)));
  const transitDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, round2((Number.isFinite(rawTransitBase) ? rawTransitBase : defaultBoardDays) - homeVisitDays)));

  // 随行学生默认不计发教职工包干补助（仅乘 staffCount），支持 mealPersonDays / transitPersonDays 手动精确覆盖
  const hasManualMealPD = state.mealPersonDays !== null && state.mealPersonDays !== undefined && state.mealPersonDays !== '' && Number.isFinite(Number(state.mealPersonDays));
  const hasManualTransitPD = state.transitPersonDays !== null && state.transitPersonDays !== undefined && state.transitPersonDays !== '' && Number.isFinite(Number(state.transitPersonDays));
  const mealPersonDays = noSubsidyScope
    ? 0
    : round2(hasManualMealPD ? Math.max(0, Number(state.mealPersonDays)) : mealDays * staffCount);
  const transitPersonDays = noSubsidyScope || state.officialCar
    ? 0
    : round2(hasManualTransitPD ? Math.max(0, Number(state.transitPersonDays)) : transitDays * staffCount);

  const mealCents = Math.max(0, Math.round(mealPersonDays * toCents(mRate)));
  const transitCents = state.officialCar ? 0 : Math.max(0, Math.round(transitPersonDays * toCents(tRate)));
  const meal = fromCents(mealCents);
  const transit = fromCents(transitCents);

  // ---------- 城市间交通费核算（整数分 + 时刻/拓扑排序 + 乘车人职级自动绑定 + D-01 超席别核定） ----------
  const allLegs = (state.legs || []).filter((l) => l && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0 || l.date || l.from || l.to));
  const legs = sortAndChainLegs(allLegs);

  const legClaims = {};
  let legRawSumCents = 0;
  let legClaimedSumCents = 0;
  let legSelfPaySumCents = 0;

  for (const l of legs) {
    const rawFareCents = Math.max(0, toCents(l.amount));
    const feeCents = Math.max(0, toCents(l.fee));
    const explicitLevel = l.travelerLevel ? resolvePolicyTier(l.travelerLevel, 'county') : '';
    const matchedTraveler = !explicitLevel && l.passenger ? matchTravelerByPassenger(l.passenger, effectiveTravelers) : null;
    const explicitOrMatched = Boolean(explicitLevel || matchedTraveler);
    const checkLevel = explicitLevel || (matchedTraveler ? matchedTraveler.level : (hasMixedLevels ? highestLevel : primaryLevel));
    const overClass = isLegOverClass(l, checkLevel);
    const ambiguousMixedClass = hasMixedLevels && !explicitOrMatched && !overClass && isLegOverClass(l, lowestLevel);
    const hasApproved = l.approvedAmount !== '' && l.approvedAmount !== null && l.approvedAmount !== undefined && Number.isFinite(Number(l.approvedAmount));

    let claimedFareCents = rawFareCents;
    let selfPayCents = 0;
    let needsApprove = false;

    if (overClass && !state.officialCar && scope !== 'kailiCity') {
      if (hasApproved) {
        claimedFareCents = Math.min(rawFareCents, Math.max(0, toCents(l.approvedAmount)));
        selfPayCents = Math.max(0, rawFareCents - claimedFareCents);
      } else {
        // 未填写核定金额：禁止把超标全额计入总额，并触发阻断错误
        claimedFareCents = 0;
        selfPayCents = rawFareCents;
        needsApprove = true;
      }
    }

    const claimedTotalCents = state.officialCar || scope === 'kailiCity' ? 0 : (claimedFareCents + (needsApprove ? 0 : feeCents));
    legRawSumCents += rawFareCents + feeCents;
    legClaimedSumCents += claimedTotalCents;
    legSelfPaySumCents += (state.officialCar || scope === 'kailiCity' ? 0 : selfPayCents);
    legClaims[l.id] = {
      rawFare: fromCents(rawFareCents),
      rawFareCents,
      fee: fromCents(feeCents),
      feeCents,
      claimedFare: fromCents(claimedFareCents),
      claimedFareCents,
      claimedTotal: fromCents(claimedTotalCents),
      claimedTotalCents,
      selfPay: fromCents(selfPayCents),
      selfPayCents,
      overClass,
      needsApprove,
      checkLevel,
      matchedTraveler: matchedTraveler ? matchedTraveler.name : '',
      ambiguousMixedClass,
    };
  }

  const legSum = fromCents(legRawSumCents);
  const transportCents = state.officialCar || scope === 'kailiCity' ? 0 : legClaimedSumCents;
  const transport = fromCents(transportCents);
  const legSelfPaySum = fromCents(legSelfPaySumCents);

  // ---------- 住宿费核算（46号文逐晚淡/旺季精准匹配 + 页码溯源 + P0-04 日历去重封顶 + D-05 多城多职级） ----------
  const lodging = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  const lodgingTotalCents = sumCents(lodging.map((l) => Math.max(0, toCents(l.amount))));
  const lodgingTotal = fromCents(lodgingTotalCents);
  const tripNights = days > 0 ? days - 1 : 0;
  // 仅真正“当天往返且住宿未标注多晚/过夜区间”时才按午休房半价封顶，严防误斩正常过夜住宿！
  const hasExplicitOvernightStay = lodging.some((l) => Number(l.nights) >= 2 || (l.checkIn && l.checkOut && nightsBetween(l.checkIn, l.checkOut) >= 1));
  const isSiesta = days === 1 && lodgingTotalCents > 0 && !hasExplicitOvernightStay;
  const travelerLevelIdxs = effectiveTravelers.map((t) => levelIndex(t.level));

  // 计算指定地区在某具体入住日期下所有出差人的合计日住宿限额（整数分；绝不使用开票日期！）
  const nightlySumCentsFor = (locationObj, isoDate = '') => {
    if (!locationObj || !locationObj.lodging) return null;
    const validIso = isoDate && /^\d{4}-\d{2}-\d{2}/.test(isoDate) ? isoDate.slice(0, 10) : '';
    return effectiveTravelers.reduce((sum, t) => {
      const stdInfo = getLodgingStandardForDate(locationObj, levelIndex(t.level), validIso);
      return sum + toCents(stdInfo ? stdInfo.rate : 0);
    }, 0);
  };

  const makeConsecutiveDates = (startIso, count) => {
    const out = [];
    if (!startIso || !/^\d{4}-\d{2}-\d{2}/.test(startIso) || count <= 0) {
      return new Array(Math.max(0, count)).fill('');
    }
    let cur = startIso.slice(0, 10);
    for (let i = 0; i < count; i++) {
      out.push(cur);
      cur = isoAddLocal(cur, 1);
    }
    return out;
  };

  let missingLodgingNights = 0;
  let missingLodgingDatesForGroup = false;
  let missingLodgingCheckInForSeason = false;
  const knownExplicitNightsSum = lodging.reduce((s, l) => s + (Number(l.nights) > 0 ? Number(l.nights) : 0), 0);
  const rawMissingNightsCount = lodging.filter((l) => !(Number(l.nights) > 0)).length;
  const uniqueRemainingGapNights =
    rawMissingNightsCount === 1 && n === 1 && tripNights > 0 && tripNights > knownExplicitNightsSum
      ? tripNights - knownExplicitNightsSum
      : 0;
  let estimatedGapUsedNights = 0;

  const lodgingMeta = lodging.map((l, idx) => {
    const ln = Number(l.nights);
    let itemNights;
    let nightsMissing = false;
    if (ln > 0) {
      itemNights = ln;
    } else {
      missingLodgingNights += 1;
      nightsMissing = true;
      if (uniqueRemainingGapNights > 0) {
        itemNights = uniqueRemainingGapNights;
        estimatedGapUsedNights = uniqueRemainingGapNights;
      } else {
        itemNights = lodging.length === 1 && tripNights > 0 ? tripNights : 1;
      }
    }
    // 统一走 rules.js 通用城市归属与省名继承解析器（杜绝“海南迎宾馆/四川宾馆”等仅含省名发票反向降级覆盖具体目的地）
    const resolvedLoc = resolveLodgingLocation(l.city, l.hotel, loc);
    const hasCheckIn = Boolean(l.checkIn && /^\d{4}-\d{2}-\d{2}/.test(l.checkIn));
    if (!hasCheckIn && resolvedLoc?.peak) missingLodgingCheckInForSeason = true;
    const span = itemCalendarSpan(l, itemNights, tripNights);
    const dateSet = new Set();
    if (hasCheckIn) {
      let cur = l.checkIn.slice(0, 10);
      for (let i = 0; i < span; i++) {
        dateSet.add(cur);
        cur = isoAddLocal(cur, 1);
      }
    }
    const refDate = hasCheckIn ? l.checkIn.slice(0, 10) : (state.start || '');
    const nightlySumCents = nightlySumCentsFor(resolvedLoc, refDate);
    return {
      idx,
      item: l,
      amtCents: Math.max(0, toCents(l.amount)),
      nights: itemNights,
      nightsMissing,
      span,
      hasCheckIn,
      dateSet,
      assignedDates: [...dateSet].sort(),
      loc: resolvedLoc,
      areaKey: resolvedLoc?.areaName || '__default__',
      nightlySumCents,
      nightlySum: nightlySumCents != null ? fromCents(nightlySumCents) : null,
      limit: null,
      limitCents: null,
      claim: 0,
      claimCents: 0,
      breakdown: null,
    };
  });

  // 全行程日历晚列表与已明确占用日期集合（供多酒店/多城中无入住日票据按剩余空档精准分配真实日期）
  const tripCalendar = state.start && /^\d{4}-\d{2}-\d{2}/.test(state.start) && tripNights > 0
    ? makeConsecutiveDates(state.start, tripNights)
    : [];
  const globalExplicitDates = new Set();
  for (const m of lodgingMeta) {
    if (m.hasCheckIn) for (const d of m.dateSet) globalExplicitDates.add(d);
  }
  const remainingTripDates = tripCalendar.filter((d) => !globalExplicitDates.has(d));

  // 统计某个住宿组（单城全集或某城分桶）的实际去重日历日期数组（按实际入住日期排序 + 空档精准补齐）
  const calcBucketDates = (bucket) => {
    if (!bucket.length) return [];
    const allHaveIn = bucket.every((m) => m.hasCheckIn);
    if (allHaveIn) {
      const union = new Set();
      for (const m of bucket) for (const d of m.dateSet) union.add(d);
      const sorted = [...union].sort();
      return tripNights > 0 && sorted.length > tripNights ? sorted.slice(0, tripNights) : sorted;
    }
    const explicitUnion = new Set();
    for (const m of bucket) {
      if (m.hasCheckIn) for (const d of m.dateSet) explicitUnion.add(d);
    }
    let count;
    if (n > 1 && bucket.length > 1) {
      // 多人合单且存在未填入住日期票据：
      // 1) 按标准化酒店核心名分组（忽略公司后缀/分店/代订房费等噪词；无有效酒店名保守归入同一组）
      // 2) 同酒店组内按显式日期并集与组内单张最大晚数去重（严守 P0-04 防多人分票晚数翻倍）
      // 3) 不同酒店组之间允许累加晚数，并统一受总行程过夜数 tripNights 封顶（支持多人接力入住不同酒店）
      const hotelGroups = [];
      let unnamedGroup = null;
      for (const m of bucket) {
        const core = normalizeHotelGroupCore(m.item.hotel);
        if (!core) {
          if (!unnamedGroup) {
            unnamedGroup = { core: '', repName: '', members: [] };
            hotelGroups.push(unnamedGroup);
          }
          unnamedGroup.members.push(m);
        } else {
          let grp = hotelGroups.find((g) => g.core && isHotelNameMatched(g.repName, m.item.hotel));
          if (!grp) {
            grp = { core, repName: m.item.hotel, members: [] };
            hotelGroups.push(grp);
          }
          grp.members.push(m);
        }
      }
      let groupNightsSum = 0;
      let anyMultiSameHotelUndated = false;
      for (const grp of hotelGroups) {
        const grpExplicit = new Set();
        for (const m of grp.members) {
          if (m.hasCheckIn) for (const d of m.dateSet) grpExplicit.add(d);
        }
        const grpUndated = grp.members.filter((m) => !m.hasCheckIn);
        if (grp.members.length > 1 && grpUndated.length > 0) {
          anyMultiSameHotelUndated = true;
        }
        const grpMax = Math.max(...grp.members.map((m) => m.span));
        groupNightsSum += Math.max(grpExplicit.size, grpMax);
      }
      if (anyMultiSameHotelUndated) {
        missingLodgingDatesForGroup = true;
      }
      count = tripNights > 0 ? Math.min(groupNightsSum, tripNights) : Math.max(1, groupNightsSum);
    } else {
      const sumN = bucket.reduce((a, m) => a + m.span, 0);
      count = tripNights > 0 ? Math.min(sumN, tripNights) : Math.max(1, sumN);
    }
    const neededUndated = Math.max(0, count - explicitUnion.size);
    const picked = [];
    while (picked.length < neededUndated && remainingTripDates.length > 0) {
      picked.push(remainingTripDates.shift());
    }
    if (picked.length < neededUndated) {
      const remNeed = neededUndated - picked.length;
      const anchor = state.start && /^\d{4}-\d{2}-\d{2}/.test(state.start)
        ? state.start.slice(0, 10)
        : (bucket.find((m) => m.hasCheckIn)?.item?.checkIn?.slice(0, 10) || '');
      if (anchor) {
        let cur = anchor;
        let guard = 0;
        while (picked.length < neededUndated && guard < 120) {
          if (!explicitUnion.has(cur) && !picked.includes(cur)) picked.push(cur);
          cur = isoAddLocal(cur, 1);
          guard += 1;
        }
      } else {
        for (let i = 0; i < remNeed; i++) picked.push('');
      }
    }
    const combined = [...explicitUnion, ...picked];
    combined.sort((a, b) => {
      if (a && b) return a.localeCompare(b);
      if (a) return -1;
      if (b) return 1;
      return 0;
    });
    // 回写本桶内无入住日期票据的分配日期，供卡片标准展示与校验使用
    let pIdx = 0;
    for (const m of bucket) {
      if (!m.hasCheckIn) {
        const take = Math.max(1, Math.min(m.span, picked.length - pIdx));
        m.assignedDates = picked.slice(pIdx, pIdx + take);
        if (!m.assignedDates.length) m.assignedDates = combined.slice(0, Math.max(1, m.span));
        pIdx += take;
        const firstAssigned = m.assignedDates.find(Boolean) || state.start || '';
        m.nightlySumCents = nightlySumCentsFor(m.loc, firstAssigned);
        m.nightlySum = m.nightlySumCents != null ? fromCents(m.nightlySumCents) : null;
      }
    }
    return tripNights > 0 && combined.length > tripNights ? combined.slice(0, tripNights) : combined;
  };

  // 按城市分桶（判断多城市住宿）
  const cityBuckets = new Map();
  for (const m of lodgingMeta) {
    if (!m.loc?.areaName) continue;
    if (!cityBuckets.has(m.areaKey)) cityBuckets.set(m.areaKey, []);
    cityBuckets.get(m.areaKey).push(m);
  }
  const isMultiCityLodging = cityBuckets.size > 1;
  const singleBucketLoc = cityBuckets.size === 1 ? [...cityBuckets.values()][0]?.[0]?.loc : null;

  // 左侧参考单价：优先用首张住宿发票的实际入住日，否则用行程开始日（绝不用开票日期）
  const primaryRefDate = (lodgingMeta[0]?.hasCheckIn ? lodgingMeta[0].item.checkIn.slice(0, 10) : '') || (state.start || '');
  const primaryLodgingLoc = singleBucketLoc?.lodging ? singleBucketLoc : loc;
  const primaryLodgingStd = getLodgingStandardForDate(primaryLodgingLoc, levelIndex(primaryLevel), primaryRefDate);
  const nightly = primaryLodgingStd ? primaryLodgingStd.rate : null;
  const globalNightlySumCents = nightlySumCentsFor(primaryLodgingLoc, primaryRefDate);
  const globalNightlySum = globalNightlySumCents != null ? fromCents(globalNightlySumCents) : null;

  let lodgingLimitCents = null;
  let lodgingClaimCents = scope === 'kailiCity' ? 0 : lodgingTotalCents;
  let effectiveNights = tripNights;
  const lodgingClaimsCents = new Array(lodging.length).fill(0);
  const lodgingBreakdownParts = [];
  let lodgingHasPeak = false;
  let lodgingCrossSeason = false;
  let lodgingSourcePage = primaryLodgingLoc?.sourcePage || '';
  let lodgingPdfPage = primaryLodgingLoc?.pdfPage ?? null;
  let lodgingEntryName = primaryLodgingLoc?.entryName || primaryLodgingLoc?.areaName || '';

  if (scope === 'kailiCity') {
    lodgingLimitCents = 0;
    lodgingClaimCents = 0;
  } else if (isMultiCityLodging) {
    // 多城市住宿：按城市分桶 + 逐晚实际日期去重 + 跨城重叠日期仅计 1 次
    const bucketEntries = [];
    for (const [areaKey, bucket] of cityBuckets.entries()) {
      const bDates = calcBucketDates(bucket);
      bucketEntries.push({
        areaKey,
        bucket,
        loc: bucket[0].loc,
        dates: bDates,
        nights: bDates.length,
        nightlySumCents: bucket[0].nightlySumCents,
      });
    }
    const unbucketed = lodgingMeta.filter((m) => !m.loc?.areaName);
    if (unbucketed.length) {
      const uDates = calcBucketDates(unbucketed);
      bucketEntries.push({ areaKey: '__default__', bucket: unbucketed, loc: null, dates: uDates, nights: uDates.length, nightlySumCents: null });
    }

    let totalBucketNights = bucketEntries.reduce((a, b) => a + b.nights, 0);
    if (tripNights > 0 && totalBucketNights > tripNights) {
      const allCheckIns = lodgingMeta.every((m) => m.hasCheckIn);
      if (allCheckIns) {
        const sortedBuckets = [...bucketEntries].sort((a, b) => (b.nightlySumCents || 0) - (a.nightlySumCents || 0));
        const usedDates = new Set();
        for (const be of sortedBuckets) {
          const bUnion = new Set();
          for (const m of be.bucket) for (const d of m.dateSet) bUnion.add(d);
          const kept = [];
          for (const d of [...bUnion].sort()) {
            if (!usedDates.has(d) && usedDates.size < tripNights) {
              usedDates.add(d);
              kept.push(d);
            }
          }
          be.dates = kept;
          be.nights = kept.length;
        }
      } else {
        let rem = tripNights;
        for (const be of bucketEntries) {
          const capped = Math.min(be.nights, rem);
          be.dates = be.dates.slice(0, capped);
          be.nights = capped;
          rem -= capped;
        }
      }
      totalBucketNights = bucketEntries.reduce((a, b) => a + b.nights, 0);
    }
    effectiveNights = totalBucketNights;

    let totalLimCents = 0;
    let totalClmCents = 0;
    let allHaveLimit = true;
    for (const be of bucketEntries) {
      const bucketAmtCents = sumCents(be.bucket.map((m) => m.amtCents));
      if (be.loc?.lodging) {
        let limCents = 0;
        let bd = null;
        if (isSiesta) {
          const sDate = be.dates[0] || primaryRefDate;
          const sUnit = nightlySumCentsFor(be.loc, sDate) || 0;
          limCents = Math.floor(sUnit / 2);
          bd = summarizeLodgingForDates(be.loc, travelerLevelIdxs, [sDate]);
          lodgingBreakdownParts.push(`${be.loc.areaName}午休房（半额 ${fromCents(limCents)}元｜${be.loc.sourcePage}）`);
        } else if (be.dates.length) {
          bd = summarizeLodgingForDates(be.loc, travelerLevelIdxs, be.dates);
          limCents = bd.totalCents;
          lodgingBreakdownParts.push(`${be.loc.areaName}：${bd.citeText}`);
        } else {
          bd = { totalCents: 0, segments: [], formulaText: '0晚', citeText: '0晚', hasPeakNight: false, isCrossSeason: false, sourcePage: be.loc.sourcePage };
          limCents = 0;
        }
        if (bd?.hasPeakNight) lodgingHasPeak = true;
        if (bd?.isCrossSeason) lodgingCrossSeason = true;
        const clmCents = Math.min(bucketAmtCents, limCents);
        const shares = allocateCents(clmCents, be.bucket.map((m) => m.amtCents));
        be.bucket.forEach((m, i) => {
          m.limitCents = limCents;
          m.limit = fromCents(limCents);
          m.claimCents = shares[i];
          m.claim = fromCents(shares[i]);
          m.breakdown = bd;
          lodgingClaimsCents[m.idx] = shares[i];
        });
        totalLimCents += limCents;
        totalClmCents += clmCents;
      } else {
        allHaveLimit = false;
        be.bucket.forEach((m) => {
          m.limitCents = null;
          m.limit = null;
          m.claimCents = m.amtCents;
          m.claim = fromCents(m.amtCents);
          lodgingClaimsCents[m.idx] = m.amtCents;
        });
        totalClmCents += bucketAmtCents;
      }
    }
    lodgingLimitCents = allHaveLimit ? totalLimCents : null;
    lodgingClaimCents = totalClmCents;
  } else {
    // 单目的地（含多人合开多间夜 / 多人分别开票 / 同城跨淡旺季续住）
    const singleDates = lodging.length ? calcBucketDates(lodgingMeta) : makeConsecutiveDates(state.start || '', tripNights);
    effectiveNights = singleDates.length || tripNights;
    if (primaryLodgingLoc?.lodging) {
      let bd = null;
      if (isSiesta) {
        const sDate = singleDates[0] || primaryRefDate;
        const sUnit = nightlySumCentsFor(primaryLodgingLoc, sDate) || 0;
        lodgingLimitCents = Math.floor(sUnit / 2);
        bd = summarizeLodgingForDates(primaryLodgingLoc, travelerLevelIdxs, [sDate]);
        if (bd?.hasPeakNight) lodgingHasPeak = true;
        lodgingBreakdownParts.push(`午休房按当日标准减半：${fromCents(lodgingLimitCents)}元（依据：${primaryLodgingLoc.sourceDoc} ${primaryLodgingLoc.sourcePage}）`);
      } else if (singleDates.length) {
        bd = summarizeLodgingForDates(primaryLodgingLoc, travelerLevelIdxs, singleDates);
        lodgingLimitCents = bd.totalCents;
        if (bd.hasPeakNight) lodgingHasPeak = true;
        if (bd.isCrossSeason) lodgingCrossSeason = true;
        lodgingBreakdownParts.push(bd.citeText);
      } else {
        lodgingLimitCents = globalNightlySumCents;
      }
      lodgingClaimCents = Math.min(lodgingTotalCents, lodgingLimitCents);
      const shares = allocateCents(lodgingClaimCents, lodgingMeta.map((m) => m.amtCents));
      lodgingMeta.forEach((m, i) => {
        m.limitCents = lodgingLimitCents;
        m.limit = lodgingLimitCents != null ? fromCents(lodgingLimitCents) : null;
        m.claimCents = shares[i];
        m.claim = fromCents(shares[i]);
        m.breakdown = bd;
        lodgingClaimsCents[m.idx] = shares[i];
      });
    } else {
      lodgingLimitCents = null;
      lodgingClaimCents = lodgingTotalCents;
      const shares = allocateCents(lodgingClaimCents, lodgingMeta.map((m) => m.amtCents));
      lodgingMeta.forEach((m, i) => {
        m.limitCents = null;
        m.limit = null;
        m.claimCents = shares[i];
        m.claim = fromCents(shares[i]);
        lodgingClaimsCents[m.idx] = shares[i];
      });
    }
  }

  const lodgingBreakdownText = lodgingBreakdownParts.join('；');
  const lodgingLimit = lodgingLimitCents != null ? fromCents(lodgingLimitCents) : null;
  const lodgingClaim = fromCents(lodgingClaimCents);
  const lodgingClaims = lodgingClaimsCents.map(fromCents);

  const misc = (state.misc || []).filter((m) => m && (Number(m.amount) || 0) > 0);
  const miscTotalCents = scope === 'kailiCity' ? 0 : sumCents(misc.map((m) => Math.max(0, toCents(m.amount))));
  const miscTotal = fromCents(miscTotalCents);

  const totalCents = transportCents + mealCents + lodgingClaimCents + transitCents + miscTotalCents;
  const total = fromCents(totalCents);

  // 文件分类统计
  const activeFiles = (state.files || []).filter((f) => !f.duplicateOf && !f.ignored && f.status !== 'error');
  const invoiceFiles = activeFiles.filter((f) => ['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind));
  const folioFiles = activeFiles.filter((f) => f.kind === 'lodging-folio');
  const docFiles = activeFiles.filter((f) => f.kind === 'doc');
  const duplicateFiles = (state.files || []).filter((f) => Boolean(f.duplicateOf));
  const suspectedDupFiles = (state.files || []).filter((f) => Boolean(f.suspectedDuplicateOf) && !f.ignored && !f.duplicateOf);
  const diningFiles = (state.files || []).filter((f) => f.kind === 'dining' && !f.ignored);
  const nonReimbFiles = (state.files || []).filter((f) => f.kind === 'non-reimbursable' && !f.ignored);
  const voidRedFiles = (state.files || []).filter((f) => f.kind === 'void-red' && !f.ignored);
  const refFiles = (state.files || []).filter((f) => f.kind === 'reference');
  const unknownFiles = (state.files || []).filter((f) => f.kind === 'unknown' && f.status === 'done' && !f.ignored);
  const errorFiles = (state.files || []).filter((f) => f.status === 'error');

  // P0-1：同笔住宿双税票疑似重复检测（入住区间重叠/相近且金额差额 ≤ 1 元）
  const suspectedDupLodgingIds = [];
  const suspectedDupLodgingPairs = [];
  for (let i = 0; i < lodgingMeta.length; i++) {
    for (let j = i + 1; j < lodgingMeta.length; j++) {
      const a = lodgingMeta[i];
      const b = lodgingMeta[j];
      if (Math.abs(a.amtCents - b.amtCents) > 100) continue;
      let datesClose = false;
      if (a.hasCheckIn && b.hasCheckIn) {
        const overlap = [...a.dateSet].some((d) => b.dateSet.has(d));
        datesClose = overlap || Math.abs(daysBetween(a.item.checkIn, b.item.checkIn)) <= 2;
      } else if (a.areaKey === b.areaKey) {
        datesClose = true;
      }
      if (!datesClose) continue;
      const sameHotelExact = Boolean(a.item.hotel && b.item.hotel && a.item.hotel === b.item.hotel && a.item.checkIn && a.item.checkIn === b.item.checkIn && a.item.checkOut === b.item.checkOut);
      if (n === 1 || sameHotelExact) {
        if (!suspectedDupLodgingIds.includes(b.item.id)) suspectedDupLodgingIds.push(b.item.id);
        suspectedDupLodgingPairs.push([a, b]);
      }
    }
  }
  const lodgingRawNightsSum = lodgingMeta.reduce((s, m) => s + (m.nights || 0), 0);

  const manualNoFileCount =
    legs.filter((l) => !l.fileId && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0)).length +
    lodging.filter((l) => !l.fileId).length +
    misc.filter((m) => !m.fileId).length;
  const autoInvoiceCount = invoiceFiles.length + manualNoFileCount;
  const invoiceCount = state.invoiceCountOverride != null && state.invoiceCountOverride !== ''
    ? Math.max(0, Number(state.invoiceCountOverride) || 0)
    : autoInvoiceCount;

  // ---------- 核对提示与阻断规则（事前审批单与事后报销分级校验 + 跨单全局查重强阻断） ----------
  const warnings = [];
  const approvalBlockingErrors = [];
  const W = (level, msg, cite = '', blocking = false, blocksApproval = false) => {
    const item = { level, msg, cite, blocking };
    warnings.push(item);
    if (blocking && blocksApproval) approvalBlockingErrors.push(item);
  };

  if (!String(state.travelers || '').trim()) {
    W('error', '请填写主出差人姓名（拖入含姓名的车票/机票可自动回填）。', RULES.inkAndNames, true, true);
  }
  if (!String(state.purpose || '').trim()) {
    W('error', '请填写出差事由（拖入出差通知可自动识别或手动填写）。', RULES.attachDoc, true, true);
  }
  if (!state.destination) {
    W('error', '请填写出差目的地（如“贵州省贵阳市观山湖区”或“北京市”），用于判定补助标准和住宿限额。', '', true, true);
  }
  if (scope === 'kailiCity') {
    W('error', `目的地“${state.destination}”属凯里市区，按办法第二十七条执行公务不报销差旅费。`, RULES.kaili, true, true);
  }
  if (scope === 'kailiNear') {
    W('info', `目的地“${state.destination}”属三棵树镇/高新区/下司镇：单位未提供交通工具时仅凭据报销交通费，不发放伙食与市内交通补助。`, RULES.kaili);
  }
  if (!state.start || !state.end) {
    W('error', '请填写完整的出差开始日期与结束日期。', '', true, true);
  } else if (dateInverted) {
    W('error', `出差起止日期倒挂（开始 ${state.start} 晚于结束 ${state.end}），请修正后再打印或导出。`, '', true, true);
  }
  if (!state.fillDate) {
    W('error', '请填写填单日期。', '', true, true);
  }

  // 跨历史单据全局发票查重（强阻断防重复报销）
  const crossDup = checkCrossRecordDuplicates(state.files || [], state.claimedFingerprints || [], state.recordId || '');
  for (const cd of crossDup.list) {
    W(
      'error',
      `跨单重复：票据「${cd.fileName}」已在历史记录「${cd.recordTitle}」中存在（${cd.reason}），严禁重复报销！请核实并在文件卡片点击“忽略”或删除后再出单。`,
      RULES.reimbDocs,
      true
    );
  }

  // 发票购买方抬头核验预警（识别到非学院抬头时提醒）
  for (const f of invoiceFiles) {
    const buyer = String(f.data?.buyer || '').trim();
    if (buyer && buyer.length >= 2 && !/黔东南理工/.test(buyer)) {
      W('warn', `发票「${f.name}」购买方抬头识别为「${buyer}」，正规报账抬头应为「黔东南理工职业学院」，请核对原票是否开错抬头！`, RULES.invoiceForm);
    }
  }

  const hasAnyExpenseEvidence = legs.length > 0 || lodging.length > 0 || misc.length > 0 || invoiceFiles.length > 0;
  if (!hasAnyExpenseEvidence && !state.officialCar && !state.allowNoTicket) {
    W('error', '当前没有任何有效报销票据或行程记录（仅含通知文件不能直接生成差旅报销单）。请拖入车票/住宿票，或勾选“公务派车”，如确属无票纯补助出差请勾选下方“无票出差例外”。', RULES.reimbDocs, true);
  }

  if (days > 30) {
    W('warn', `出差天数长达 ${days} 天，疑似混入了其他次出差的票据或历史日期，请检查起止日期与票据列表！`, '');
  }

  // 跨行程混票检测
  if (state.start && state.end && !dateInverted) {
    const outOfRange = [];
    for (const l of legs) {
      if (l.date && (daysBetween(l.date, state.start) > 4 || daysBetween(state.end, l.date) > 4)) {
        outOfRange.push(`${l.date} ${l.from || ''}→${l.to || ''}`);
      }
    }
    for (const l of lodging) {
      const refD = l.checkIn || l.invoiceDate;
      if (refD && (daysBetween(refD, state.start) > 10 || daysBetween(state.end, refD) > 10)) {
        outOfRange.push(`${l.hotel || '住宿'} (${refD})`);
      }
    }
    if (outOfRange.length) {
      W('warn', `检测到 ${outOfRange.length} 条票据日期与当前行程（${state.start} 至 ${state.end}）相差较远，疑似混入别次出差票据：${outOfRange.slice(0, 3).join('、')}。`, '');
    }
  }

  if (duplicateFiles.length) {
    W('info', `已自动拦截 ${duplicateFiles.length} 个确定重复的票据文件（同文件哈希或同发票号码），避免重复报销。`, '');
  }
  if (suspectedDupFiles.length) {
    W('warn', `有 ${suspectedDupFiles.length} 个票据未读出发票号且与已有票据同车次/同酒店同金额（已保留未拦截以防误杀同行人票据）。如属重复导入，请在文件列表点击忽略或删除。`, '');
  }
  if (diningFiles.length) {
    W('warn', `已识别 ${diningFiles.length} 张餐饮发票并默认排除（差旅已按天发伙食补助，餐费一般不重复报销；如确需报销可在文件卡片切换类别为“其他发票”）。`, RULES.noDoubleMeal);
  }
  if (voidRedFiles.length) {
    W('warn', `已拦截 ${voidRedFiles.length} 张红冲负数/已作废发票，默认不计入报销；请核销对应原蓝字发票。`, '');
  }
  if (nonReimbFiles.length) {
    W('warn', `已拦截 ${nonReimbFiles.length} 张不予报销票据（市内打车/公交地铁/过路加油/退改签费/交通意外保险），按学院报销规定不计入报销范围；如属误判可在文件卡片手动改类。`, '');
  }
  if (refFiles.length) {
    W('info', `已跳过 ${refFiles.length} 个历史报销表格/参考文件，未重复计入费用。`, '');
  }
  if (unknownFiles.length) {
    W('warn', `有 ${unknownFiles.length} 个文件未能自动归类，请点击对应文件卡片查看原图并手动指定类别（或删除无关文件）。`, '');
  }
  if (errorFiles.length) {
    W('warn', `有 ${errorFiles.length} 个文件读取失败，请查看文件列表中的具体原因。`, '');
  }

  if (state.officialCar && legSum > 0) {
    W('warn', `已勾选公务派车：城市间交通费（票据合计 ${legSum.toFixed(2)} 元）和市内交通费不得报销，计算中已剔除。`, RULES.officialCar);
  }

  // 住宿限额与多城/多职级提示
  if (folioFiles.length) {
    W('info', `已识别 ${folioFiles.length} 份酒店账单/水单/预订单（已作入离店日期参考附单，不重复计入住宿费与单据张数）。`, '');
  }
  for (const [a, b] of suspectedDupLodgingPairs) {
    W('warn', `疑似重复住宿票：「${a.item.hotel || '住宿1'}」（¥${fromCents(a.amtCents).toFixed(2)}）与「${b.item.hotel || '住宿2'}」（¥${fromCents(b.amtCents).toFixed(2)}）入住区间与金额相近（差额 ≤ 1 元），请核对是否与代订/酒店发票重复（可在“住宿”卡片一键忽略）。`, RULES.lodgingReal);
  }
  if (lodging.length > 0 && tripNights > 0) {
    if (effectiveNights < tripNights) {
      W('warn', `住宿晚数（${effectiveNights} 晚）与行程过夜数（${tripNights} 晚）不一致，请核对是否漏传住宿票、会务安排或多人合住。`, RULES.lodgingReal);
    } else if (n === 1 && lodgingRawNightsSum > tripNights) {
      W('warn', `住宿发票合计晚数（${lodgingRawNightsSum} 晚）超过行程过夜数（${tripNights} 晚），限额已按行程过夜区间（${effectiveNights} 晚）封顶，请核对起止日期或是否重复导入。`, RULES.lodgingReal);
    }
  }
  const hasUnconfirmedNightsOverLimit = Boolean(
    missingLodgingNights > 0 &&
    lodgingLimitCents != null &&
    lodgingTotalCents > lodgingLimitCents &&
    scope !== 'kailiCity' &&
    !isSiesta
  );
  if (missingLodgingNights > 0 && lodgingTotal > 0 && !hasUnconfirmedNightsOverLimit) {
    const gapText = estimatedGapUsedNights > 0
      ? `已暂按行程剩余空档 ${estimatedGapUsedNights} 晚估算限额`
      : `当前暂按 ${effectiveNights} 晚估算限额`;
    W('warn', `有 ${missingLodgingNights} 张住宿发票未读出入住日期/晚数（${gapText}），请在“住宿”栏对照原票核对并补填准确晚数！`, RULES.lodgingReal);
  }
  if (missingLodgingDatesForGroup && lodgingTotal > 0) {
    W('warn', '多人合单存在多张未填入住日期的住宿发票：当前已按单张最大晚数去重封顶以防限额虚增。若属分阶段续住，请补填入住/退房日期。', RULES.lodgingReal);
  }
  if (missingLodgingCheckInForSeason && lodgingTotal > 0) {
    W('info', '所赴目的地存在淡/旺季浮动标准，但部分住宿票未填实际入住日期；当前暂按出差开始日期推算（绝不使用开票日期）。如跨淡旺季月份请补填准确入离店日期。', RULES.lodgingReal);
  }
  if (isMultiCityLodging && lodgingTotal > 0) {
    const segDesc = lodgingMeta.map((m) => `${m.loc?.areaName || '未匹配'}(限额${m.limit != null ? m.limit.toFixed(0) : '-'}元${m.loc?.sourcePage ? `·${m.loc.sourcePage}` : ''})`).join(' + ');
    W('info', `检测到多城市分段住宿，已按各住宿城市限额及日历区间去重逐晚核算：${segDesc}。`, RULES.lodgingReal);
  }
  if (hasMixedLevels) {
    W('info', `多人不同职级合单（${effectiveTravelers.map((t) => `${t.name}:${levelLabel(t.level)}`).join('、')}）：住宿限额已按各人对应职级分别累计。`, RULES.inkAndNames);
  }
  if (lodgingLimitCents != null && lodgingTotalCents > 0 && scope !== 'kailiCity') {
    const formulaSuffix = lodgingBreakdownText ? ` 计算明细：${lodgingBreakdownText}。` : '';
    const noteSuffix = primaryLodgingLoc?.note ? ` 注：${primaryLodgingLoc.note}。` : '';
    if (isSiesta) {
      if (lodgingTotalCents > lodgingLimitCents) {
        W('warn', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元超过午休房限额 ${lodgingLimit.toFixed(2)} 元，已按限额填报，超出自理。${formulaSuffix}`, RULES.siesta);
      } else {
        W('info', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元在限额 ${lodgingLimit.toFixed(2)} 元以内，需满足公务活动超半天条件。${formulaSuffix}`, RULES.siesta);
      }
    } else if (hasUnconfirmedNightsOverLimit) {
      // 严禁在晚数缺失/待确认时误导为“超出XX元由个人自理”！阻断出单引导核填晚数
      const tripHint = tripNights > 0 && effectiveNights < tripNights ? `（行程共 ${tripNights} 晚）` : '';
      W('error', `有 ${missingLodgingNights} 张住宿票未读出入住日期/晚数，当前按 ${effectiveNights} 晚核算限额（${lodgingLimit.toFixed(2)} 元）可能导致限额不足${tripHint}，请先在“住宿”栏核对原票并补充准确晚数后再出单。${formulaSuffix}`, RULES.lodgingReal, true);
    } else if (lodgingTotalCents > lodgingLimitCents) {
      W('warn', `住宿费 ${lodgingTotal.toFixed(2)} 元超过总限额 ${lodgingLimit.toFixed(2)} 元，超出 ${fromCents(lodgingTotalCents - lodgingLimitCents).toFixed(2)} 元由个人自理，明细表已按限额填报。${formulaSuffix}${noteSuffix}`, RULES.overSpend);
    } else {
      W('ok', `住宿费 ${lodgingTotal.toFixed(2)} 元在总限额 ${lodgingLimit.toFixed(2)} 元以内，凭发票据实报销。${formulaSuffix}${noteSuffix}`, RULES.lodgingReal);
    }
  } else if (lodgingLimitCents == null && lodgingTotalCents > 0 && state.destination) {
    W('warn', `无法匹配“${state.destination}”的住宿限额标准，请补全准确的省/市名称。`, RULES.lodgingReal);
  }
  if (days > 1 && lodgingTotal === 0 && scope !== 'kailiCity' && scope !== 'kailiNear') {
    W('info', '未录入住宿发票：未取得住宿发票不得报销住宿费；经单位领导批准可报销城市间交通费、伙食补助费和市内交通费。', RULES.lodgingNoInvoice);
  }
  if (primaryLevel === 'county' && !hasMixedLevels && lodgingTotal > 0) {
    W('info', '县级及以下人员出差住单间或标准间。', RULES.lodgingRoomType);
  }

  // 两年有效期参考基准：优先按填报/提交日期，缺省按当前日期
  const refDateMs = state.fillDate && /^\d{4}-\d{2}-\d{2}/.test(state.fillDate)
    ? new Date(state.fillDate.slice(0, 10) + 'T00:00:00').getTime()
    : Date.now();

  // 行程逐条检查（含 D-01 超席别强阻断与核定差额提示）
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    const lc = legClaims[l.id];
    const cls = (l.seatClass || '').trim();
    const code = l.mode === 'train' ? (l.trainNo || '') : l.mode === 'plane' ? (l.flight || '') : '';
    if (!l.date) W('warn', `第 ${i + 1} 条行程（${l.from || '?'}→${l.to || '?'}）缺少乘车日期，请补填以便准确填入明细表对应日期行。`, '');
    if (!l.amount && !l.fee) W('warn', `行程 ${fmtDate(l.date) || '未填日期'} ${l.from || ''}→${l.to || ''} 金额为 0，请核对票面金额。`, '');

    if (lc.ambiguousMixedClass && !state.officialCar && scope !== 'kailiCity') {
      W('warn', `行程 ${fmtDate(l.date) || ''} ${code} 乘坐${cls}，多人不同职级合单下未能匹配乘车人，请在“行程”卡片指定乘车人或适用职级，以防低职级人员超席别误放行。`, TRANSPORT_LEVEL.cite);
    }

    if (lc.overClass && !state.officialCar && scope !== 'kailiCity') {
      const stdText = l.mode === 'train' ? TRANSPORT_LEVEL.table[lc.checkLevel].train : TRANSPORT_LEVEL.table[lc.checkLevel].plane;
      if (lc.needsApprove) {
        W(
          'error',
          `行程 ${fmtDate(l.date) || ''} ${code} 乘坐${cls}（票面 ${lc.rawFare.toFixed(2)} 元），超出${levelLabel(lc.checkLevel)}标准（${stdText}）。请在“行程”卡片填写「核定报销额」（同车次应乘席别票价，超支自理），核定前无法出单。`,
          TRANSPORT_LEVEL.cite,
          true
        );
      } else {
        W(
          'warn',
          `行程 ${fmtDate(l.date) || ''} ${code} 乘坐${cls}超等级：票面 ${lc.rawFare.toFixed(2)} 元，已核定报销 ${lc.claimedFare.toFixed(2)} 元，个人自理差额 ${lc.selfPay.toFixed(2)} 元。`,
          TRANSPORT_LEVEL.cite
        );
      }
    }
    if (l.mode === 'train' && /软卧|动卧/.test(cls)) {
      W('info', `乘坐${cls}需满足：晚8时至次日晨7时乘车6小时以上或连续乘车超12小时，并经单位领导批准。`, TRANSPORT_LEVEL.sleeperRule);
    }
    if (l.mode === 'plane' && Number(l.fee) > 0) {
      W('ok', `民航发展基金、燃油附加费 ${Number(l.fee).toFixed(2)} 元凭据报销。`, RULES.planeFees);
    }
    const legInvDate = l.invoiceDate || l.date;
    if (legInvDate && (refDateMs - new Date(legInvDate + 'T00:00:00').getTime()) / 86400000 > 730) {
      W('warn', `行程票据（${fmtDate(legInvDate)} ${l.from || ''}→${l.to || ''}）距填报日已超过两年报销年限，请向财务确认。`, RULES.invoiceTwoYears);
    }
  }

  if (n > 1) {
    W('info', `${n} 人合单报销：须填全每位出差人姓名（${travelers.join('、')}），并由负责人签章。`, RULES.inkAndNames);
    if (!state.officialCar && legs.length > 0 && legs.length < n) {
      W('warn', `当前填写了 ${n} 位出差人，但仅录入了 ${legs.length} 条交通行程，请核对是否漏传同行人车票/机票。`, '');
    }
  }

  // 规则 5 / P2-04：学院规定退改签、订票费及各类交通意外保险不予报销
  const legacyInsuranceFiles = activeFiles.filter((f) => f.kind !== 'doc' && f.kind !== 'non-reimbursable' && (/保险/.test(f.name || '') || /意外保险|航意险/.test(f.text || '')));
  if (legacyInsuranceFiles.length > 0) {
    W('warn', `检测到 ${legacyInsuranceFiles.length} 份疑似交通意外保险票据：按学院报销规定，保险费不计入报销范围，请核实移除。`, '');
  }

  for (const l of lodging) {
    const dt = l.invoiceDate || l.checkOut;
    if (dt && (refDateMs - new Date(dt + 'T00:00:00').getTime()) / 86400000 > 730) {
      W('warn', `${l.hotel || '住宿发票'}（${fmtDate(dt)}）距填报日已超过两年，原则上不予报销。`, RULES.invoiceTwoYears);
    }
  }

  if (studentCount > 0) {
    W('info', `含 ${studentCount} 名随行学生：按学院口径已计入交通与住宿核定人头，默认不计发学生伙食与市内交通包干补助（如需特殊调整可在高级选项修改补助人天数）。`, RULES.inkAndNames);
  }
  if (docFiles.length === 0) {
    W('info', '未识别到出差依据文件（通知/邀请函/公函）：正式报账时需附相关文件及出差审批单。', RULES.attachDoc);
  }
  if (boardMode === 'full') {
    W('info', '已选择“举办方免费包食宿”：会议/培训期间执行会议费制度，仅报销往返途中费用（补助天数默认按往返 2 天计算，可手动调整）。', RULES.meeting);
    if (lodging.length > 0) {
      W('warn', '当前已选择“举办方免费包食宿”但仍录入了住宿发票，请核对是否确属往返在途住宿；若属住宿自理请切换为“仅包伙食·住宿自理”。', RULES.meeting);
    }
  } else if (boardMode === 'meal-only') {
    W('info', '已选择“仅包伙食·住宿自理”：伙食与市内交通补助默认按往返 2 天封顶，住宿费按 46 号文标准限额内正常据实核报。', RULES.meeting);
  }
  if (homeVisitDays > 0) {
    W('info', `已扣除回家省亲 ${homeVisitDays} 天补助（伙食补助按 ${mealDays} 天、市内交通按 ${transitDays} 天计算）。`, RULES.homeVisit);
  }
  if (total >= 5000) {
    W('info', `报销总额 ${total.toFixed(2)} 元 ≥ 0.5 万元：须由部门负责人和分管业务院领导审核签署意见后报计划财务部审核报销。`, RULES.approvalLevel);
  } else if (total > 0) {
    W('info', `报销总额 ${total.toFixed(2)} 元 < 0.5 万元：由部门负责人审核签署意见后报计划财务部审核报销。`, RULES.approvalLevel);
  }

  const blockingErrors = warnings.filter((w) => w.blocking);
  const canExport = blockingErrors.length === 0;
  const canExportApproval = approvalBlockingErrors.length === 0;

  // ---------- 严格平账的清单行（每项之和 === total） ----------
  const items = [];
  const scopeName = {
    inState: '州内',
    kailiCity: '凯里市区',
    kailiNear: '凯里市近郊乡镇',
    inProvince: '州外（省内）',
    outProvince: '州外（省外）',
    unknown: '',
  }[scope] || '';
  const locName = loc.areaName || state.destination;

  for (const l of legs) {
    const lc = legClaims[l.id];
    const code = l.mode === 'train' ? (l.trainNo || '') : l.mode === 'plane' ? (l.flight || '') : '';
    const desc = `${fmtDate(l.date) || '未填日期'} ${l.from || ''}→${l.to || ''} ${code} ${l.seatClass || (code ? '' : MODE_LABEL[l.mode] || '')}`.replace(/\s+/g, ' ').trim();
    const src = (state.files || []).find((f) => f.id === l.fileId);
    let basis = RULES.ticketFees;
    if (l.mode === 'train') basis += ` 等级：${TRANSPORT_LEVEL.table[lc.checkLevel].train}。`;
    if (l.mode === 'plane') basis += ` 等级：${TRANSPORT_LEVEL.table[lc.checkLevel].plane}；${RULES.planeFees}`;
    if (lc.overClass && !state.officialCar && scope !== 'kailiCity') {
      basis = lc.needsApprove
        ? `超等级待核定：票面 ¥${lc.rawFare.toFixed(2)}，请填写核定报销额。${TRANSPORT_LEVEL.cite}`
        : `超等级核定：票面 ¥${lc.rawFare.toFixed(2)}，核定报销 ¥${lc.claimedFare.toFixed(2)}，个人自理差额 ¥${lc.selfPay.toFixed(2)}。${TRANSPORT_LEVEL.cite}`;
    }
    if (state.officialCar) basis = `已剔除：${RULES.officialCar}`;
    items.push({
      group: '城市间交通费',
      name: desc,
      amount: lc.claimedTotal,
      selfPay: lc.selfPay,
      basis,
      source: src ? src.name : '手动录入',
      fileId: l.fileId || '',
    });
  }

  if (!noSubsidyScope) {
    const mealBasisQty = studentCount > 0 || hasManualMealPD
      ? `${mealPersonDays} 人·天 × ${mRate} 元/人/天${studentCount > 0 ? `（教职工 ${staffCount} 人，随行学生 ${studentCount} 人不发包干补助）` : ''}`
      : `${mealDays} 天 × ${mRate} 元/人/天 × ${staffCount} 人`;
    const transitBasisQty = studentCount > 0 || hasManualTransitPD
      ? `${transitPersonDays} 人·天 × ${tRate} 元/人/天${studentCount > 0 ? `（教职工 ${staffCount} 人，随行学生 ${studentCount} 人不发包干补助）` : ''}`
      : `${transitDays} 天 × ${tRate} 元/人/天 × ${staffCount} 人`;
    items.push({
      group: '伙食补助费',
      name: `伙食补助费（${scopeName}${isWestThree(destText) ? '·西藏/青海/新疆' : ''}）`,
      amount: meal,
      basis: `${mealBasisQty}。${MEAL.cite} 目的地：${locName}`,
      source: '按标准包干，无需票据',
    });
    items.push({
      group: '市内交通费',
      name: `市内交通费（${scopeName}）`,
      amount: transit,
      basis: state.officialCar ? `已剔除：${RULES.officialCar}` : `${transitBasisQty}。${TRANSIT.cite}`,
      source: '按标准包干，无需票据',
    });
  }

  for (let i = 0; i < lodging.length; i++) {
    const l = lodging[i];
    const m = lodgingMeta[i];
    const src = (state.files || []).find((f) => f.id === l.fileId);
    const claimCents = lodgingClaimsCents[i] ?? 0;
    const claim = fromCents(claimCents);
    const itemArea = m?.loc?.areaName || locName;
    const itemLimText = isMultiCityLodging
      ? (m?.limit != null ? `${m.limit.toFixed(2)} 元` : '-')
      : (lodgingLimit != null ? `${lodgingLimit.toFixed(2)} 元` : '-');
    const stayLabel = l.checkIn && l.checkOut
      ? `（${fmtDate(l.checkIn)} 至 ${fmtDate(l.checkOut)}，${l.nights || effectiveNights} 晚）`
      : l.nights ? `（${l.nights} 晚）` : '';
    const selfPay = fromCents(Math.max(0, m.amtCents - claimCents));
    const bdFormula = m?.breakdown?.formulaText || '';
    const bdPage = m?.breakdown?.sourcePage
      ? `，依据：${m.loc?.sourceDoc || '黔东南财行〔2024〕46号'} ${m.breakdown.sourcePage.replace(/[（(]/g, '·').replace(/[）)]/g, '')}`
      : '';
    const bdText = bdFormula ? `（${bdFormula}${bdPage}）` : '';
    items.push({
      group: '住宿费',
      name: `住宿费 ${l.hotel || ''}${l.city ? `[${l.city}]` : ''}${stayLabel}`.trim(),
      amount: claim,
      amountCents: claimCents,
      selfPay,
      basis: `${itemArea} 限额 ${itemLimText}${bdText}；发票 ${fromCents(m.amtCents).toFixed(2)} 元，实报 ${claim.toFixed(2)} 元${selfPay > 0 ? `（自理 ${selfPay.toFixed(2)} 元）` : ''}。${RULES.lodgingReal}`,
      source: src ? src.name : '手动录入',
      fileId: l.fileId || '',
    });
  }

  for (const m of misc) {
    const src = (state.files || []).find((f) => f.id === m.fileId);
    const amtCents = scope === 'kailiCity' ? 0 : Math.max(0, toCents(m.amount));
    items.push({
      group: '杂费',
      name: m.item || '杂费',
      amount: fromCents(amtCents),
      amountCents: amtCents,
      basis: '凭据报销，请附合法票据及说明。',
      source: src ? src.name : '手动录入',
      fileId: m.fileId || '',
    });
  }

  const lodgingDetails = lodgingMeta.map((m) => {
    const refD = (m.hasCheckIn ? m.item.checkIn.slice(0, 10) : (m.assignedDates?.find(Boolean) || state.start || ''));
    const stdInfo = getLodgingStandardForDate(m.loc, levelIndex(primaryLevel), refD);
    return {
      id: m.item.id,
      areaName: m.loc?.areaName || '',
      entryName: m.loc?.entryName || m.loc?.areaName || '',
      sourceDoc: m.loc?.sourceDoc || '',
      sourcePage: m.loc?.sourcePage || '',
      pdfPage: m.loc?.pdfPage ?? null,
      nightlyRate: stdInfo ? stdInfo.rate : null,
      nightlySum: m.nightlySum,
      seasonLabel: stdInfo ? stdInfo.seasonLabel : '',
      shortSeason: stdInfo ? stdInfo.shortSeason : '',
      isPeak: Boolean(stdInfo?.isPeak),
      hasPeak: Boolean(stdInfo?.hasPeak),
      nights: m.nights,
      nightsMissing: m.nightsMissing,
      assignedDates: m.assignedDates || [],
      limit: m.limit,
      claim: m.claim,
      selfPay: fromCents(Math.max(0, m.amtCents - m.claimCents)),
      breakdown: m.breakdown,
    };
  });

  return {
    n,
    staffCount,
    studentCount,
    travelers,
    travelerObjs: effectiveTravelers,
    primaryLevel,
    hasMixedLevels,
    boardMode,
    days,
    dateInverted,
    loc,
    primaryLodgingLoc,
    scope,
    scopeName,
    mRate,
    tRate,
    mealDays,
    transitDays,
    mealPersonDays,
    transitPersonDays,
    homeVisitDays,
    meal,
    mealCents,
    transit,
    transitCents,
    transport,
    transportCents,
    legSum,
    legRawSumCents,
    legClaims,
    legSelfPaySum,
    legSelfPaySumCents,
    lodgingTotal,
    lodgingTotalCents,
    lodgingClaim,
    lodgingClaimCents,
    lodgingClaims,
    lodgingClaimsCents,
    lodgingLimit,
    lodgingLimitCents,
    lodgingDetails,
    hasUnconfirmedNightsOverLimit,
    isMultiCityLodging,
    nightly,
    primaryLodgingStd,
    lodgingBreakdownText,
    lodgingHasPeak,
    lodgingCrossSeason,
    lodgingSourcePage,
    lodgingPdfPage,
    lodgingEntryName,
    globalNightlySum,
    nights: tripNights,
    lodgingNights: effectiveNights,
    lodgingRawNightsSum,
    suspectedDupLodgingIds,
    folioFiles,
    isSiesta,
    miscTotal,
    miscTotalCents,
    total,
    totalCents,
    invoiceCount,
    autoInvoiceCount,
    invoiceFiles,
    docFiles,
    duplicateFiles,
    suspectedDupFiles,
    diningFiles,
    nonReimbFiles,
    voidRedFiles,
    warnings,
    blockingErrors,
    approvalBlockingErrors,
    canExport,
    canExportApproval,
    hasAnyExpenseEvidence,
    crossDupMap: crossDup.map,
    crossDupList: crossDup.list,
    items,
  };
}

/**
 * 按“日期升序 → 同日发车/起飞时刻 HH:mm 升序 → 无时刻拓扑首尾衔接”排列行程链
 * 彻底修复同日中转因导入顺序乱排及缺失时刻导致起讫站颠倒（问题 3）
 */
export function sortAndChainLegs(legs) {
  const valid = (legs || []).filter(Boolean);
  if (valid.length <= 1) return [...valid];
  const byDay = new Map();
  for (let idx = 0; idx < valid.length; idx++) {
    const l = valid[idx];
    const dKey = l.date || '9999-99-99';
    if (!byDay.has(dKey)) byDay.set(dKey, []);
    byDay.get(dKey).push({ leg: l, idx });
  }
  const hasTime = (l) => /^\d{2}:\d{2}$/.test(String(l.time || ''));
  const cityOf = (s) => extractCleanCity(s) || String(s || '').replace(/(?:国际机场|机场|站)$/, '').trim();
  const isHome = (c) => /凯里/.test(c || '');

  const out = [];
  const sortedDays = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
  for (const dKey of sortedDays) {
    const group = byDay.get(dKey);
    if (group.length <= 1) {
      out.push(group[0].leg);
      continue;
    }
    if (group.every((g) => hasTime(g.leg))) {
      group.sort((a, b) => a.leg.time.localeCompare(b.leg.time) || a.idx - b.idx);
      for (const g of group) out.push(g.leg);
      continue;
    }
    // 部分或全部无时刻：执行拓扑首尾衔接
    const nodes = group.map((g) => ({
      ...g,
      fc: cityOf(g.leg.from),
      tc: cityOf(g.leg.to),
      used: false,
    }));
    const toCounts = {};
    for (const n of nodes) if (n.tc) toCounts[n.tc] = (toCounts[n.tc] || 0) + 1;

    const pickStart = () => {
      const candidates = nodes.filter((n) => !n.used);
      // 优先选择“出发城未在本组作为到达城出现”的起点（链头）
      const head = candidates.filter((n) => n.fc && !toCounts[n.fc]);
      if (head.length) {
        head.sort((a, b) => (hasTime(a.leg) ? a.leg.time : '99:99').localeCompare(hasTime(b.leg) ? b.leg.time : '99:99') || a.idx - b.idx);
        return head[0];
      }
      // 对称往返（如凯里→北京→凯里同日）：优先从凯里出发
      const home = candidates.filter((n) => isHome(n.fc));
      if (home.length) {
        home.sort((a, b) => (hasTime(a.leg) ? a.leg.time : '99:99').localeCompare(hasTime(b.leg) ? b.leg.time : '99:99') || a.idx - b.idx);
        return home[0];
      }
      // 兜底：按时刻升序 / 原索引
      candidates.sort((a, b) => (hasTime(a.leg) ? a.leg.time : '99:99').localeCompare(hasTime(b.leg) ? b.leg.time : '99:99') || a.idx - b.idx);
      return candidates[0];
    };

    let ordered = [];
    while (ordered.length < nodes.length) {
      let cur = pickStart();
      cur.used = true;
      ordered.push(cur);
      while (cur.tc) {
        const nexts = nodes.filter((n) => !n.used && n.fc && n.fc === cur.tc);
        if (!nexts.length) break;
        nexts.sort((a, b) => (hasTime(a.leg) ? a.leg.time : '99:99').localeCompare(hasTime(b.leg) ? b.leg.time : '99:99') || a.idx - b.idx);
        const next = nexts[0];
        next.used = true;
        ordered.push(next);
        cur = next;
      }
    }
    for (const o of ordered) out.push(o.leg);
  }
  return out;
}

export function legsByDate(state) {
  const ordered = sortAndChainLegs((state.legs || []).filter((l) => l && l.date));
  const map = {};
  for (const l of ordered) {
    (map[l.date] = map[l.date] || []).push(l);
  }
  return map;
}
