// ============================================================
// 差旅计算与校验：由出差信息 + 票据 → 金额、清单行、提示
// ============================================================
import { MEAL, TRANSIT, RULES, TRANSPORT_LEVEL, locate, mealRate, transitRate, levelLabel, isWestThree, KAILI_TOWN_NEAR } from './rules.js';
import { daysBetween, fmtDate, addDays, KIND_LABEL } from './parse.js';

export function travelersList(state) {
  return String(state.travelers || '').split(/[,，、;；\s]+/).map((s) => s.trim()).filter(Boolean);
}

export function tripDays(state) {
  if (!state.start || !state.end) return 0;
  const n = daysBetween(state.start, state.end);
  return n > 0 ? n : 0;
}

export function levelIndex(level) {
  return { provincial: 0, prefecture: 1, county: 2 }[level] ?? 2;
}

export const MODE_LABEL = { train: '火车', highspeed: '高铁/动车', plane: '飞机', ship: '轮船', bus: '长途汽车', car: '汽车', other: '其他' };

export function compute(state) {
  const n = Math.max(1, travelersList(state).length);
  const days = tripDays(state);
  const loc = locate(state.destination);
  const scope = state.scopeOverride && state.scopeOverride !== 'auto' ? state.scopeOverride : loc.scope;
  const inState = scope === 'inState' || scope === 'kailiCity';
  const destText = `${state.destination || ''}${loc.province ? loc.province : (state.destination || '')}`;
  const mRate = inState ? MEAL.inState : isWestThree(destText) ? MEAL.westThree : MEAL.outState;
  const tRate = inState ? TRANSIT.inState : TRANSIT.outState;
  const homeVisitDays = Math.max(0, Number(state.homeVisitDays || 0));
  // 回家省亲天数从补助天数中扣除
  const mealDays = Math.max(0, Math.min(days, (Number(state.mealDays ?? days) || 0) - homeVisitDays));
  const transitDays = Math.max(0, Math.min(days, (Number(state.transitDays ?? days) || 0) - homeVisitDays));
  const lvIdx = levelIndex(state.level);

  const meal = mealDays * mRate * n;
  const transit = state.officialCar ? 0 : transitDays * tRate * n;

  const legs = (state.legs || []).filter((l) => l && l.date);
  const legSum = legs.reduce((a, l) => a + (Number(l.amount) || 0) + (Number(l.fee) || 0), 0);
  const transport = state.officialCar ? 0 : legSum;

  const lodging = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  const lodgingTotal = lodging.reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const nights = days > 0 ? days - 1 : 0;
  const lodgingNights = lodging.reduce((a, l) => a + (Number(l.nights) || nights || 1), 0) || nights;
  const nightly = loc.lodging ? loc.lodging[lvIdx] : null;
  const lodgingLimit = nightly ? nightly * Math.max(lodgingNights, nights) * n : null;
  let lodgingClaim = lodgingTotal;
  if (lodgingLimit != null) lodgingClaim = Math.min(lodgingTotal, lodgingLimit);

  const misc = (state.misc || []).filter((m) => m && (Number(m.amount) || 0) > 0);
  const miscTotal = misc.reduce((a, m) => a + Number(m.amount), 0);

  const total = transport + meal + lodgingClaim + transit + miscTotal;

  // 票据张数（不含文件类）
  const invoiceFiles = (state.files || []).filter((f) => ['train', 'plane', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind));
  const docFiles = (state.files || []).filter((f) => f.kind === 'doc');

  const warnings = [];
  const W = (level, msg, cite) => warnings.push({ level, msg, cite });

  if (!state.destination) W('error', '请填写出差目的地（如"贵州省贵阳市观山湖区"），用于判定补助标准和住宿限额。', '');
  if (scope === 'kailiCity') W('error', `目的地"${state.destination}"属凯里市区，按办法第二十七条执行公务不报销差旅费。`, RULES.kaili);
  if (!state.start || !state.end) W('error', '请填写出差起止日期。', '');
  if (days > 30) W('warn', `出差天数 ${days} 天较长，请确认日期无误。`, '');
  if (state.officialCar && legSum > 0) W('warn', `已勾选公务派车：城市间交通费（票据合计 ${legSum.toFixed(2)} 元）和市内交通费不得报销，计算中已剔除。`, RULES.officialCar);
  if (state.officialCar && KAILI_TOWN_NEAR.some((t) => (state.destination || '').includes(t))) W('info', '到三棵树镇、黔东南高新技术产业开发区、下司镇执行公务，单位未提供交通工具的可以凭据报销交通费。', RULES.kaili);
  if (loc.lodging && lodgingTotal > lodgingLimit) W('warn', `住宿费 ${lodgingTotal.toFixed(2)} 元超过限额 ${lodgingLimit.toFixed(2)} 元（${loc.areaName || state.destination} ${levelLabel(state.level)} ${nightly} 元/人/天 × ${Math.max(lodgingNights, nights)} 晚 × ${n} 人），超出部分由个人自理，明细表按限额填报。`, RULES.overSpend);
  if (loc.lodging && lodgingTotal > 0 && lodgingTotal <= lodgingLimit) W('ok', `住宿费 ${lodgingTotal.toFixed(2)} 元在限额内（${loc.areaName || state.destination} ${levelLabel(state.level)} ${nightly} 元/人/天 × ${Math.max(lodgingNights, nights)} 晚 = ${lodgingLimit.toFixed(2)} 元），凭发票据实报销。`, RULES.lodgingReal);
  if (!loc.lodging && lodgingTotal > 0) W('warn', '无法确定目的地住宿限额，请核对目的地名称。', RULES.lodgingReal);
  if (days > 1 && lodgingTotal === 0) W('info', '未填写住宿发票：未取得住宿发票的不得报销住宿费；经单位领导批准可报销城市间交通费、伙食补助费和市内交通费。', RULES.lodgingNoInvoice);
  if (days === 1 && lodgingTotal > 0) W('warn', '出差日期为 1 天（当天往返），但填写了住宿费，请核对日期或住宿记录。', RULES.sameDay);
  if (state.level === 'county' && lodgingTotal > 0) W('info', '县级及以下人员出差住单间或标准间。', RULES.lodgingRoomType);

  for (const l of legs) {
    const cls = (l.seatClass || '').trim();
    if (!l.amount) W('warn', `行程 ${fmtDate(l.date)} ${l.from || ''}→${l.to || ''} 未填写金额。`, '');
    if (l.mode === 'train' && cls && TRANSPORT_LEVEL.trainClassRank[cls] && TRANSPORT_LEVEL.trainClassRank[cls] < TRANSPORT_LEVEL.levelRank[state.level]) {
      W('warn', `${fmtDate(l.date)} 车次 ${l.trainNo || ''} 乘坐 ${cls}，超出${levelLabel(state.level)}等级（${TRANSPORT_LEVEL.table[state.level].train}），超支部分由个人自理。`, TRANSPORT_LEVEL.cite);
    }
    if (l.mode === 'train' && /软卧|动卧/.test(cls)) W('info', `软卧/动卧需满足：晚8时至次日晨7时乘车6小时以上，或连续乘车超过12小时，并经单位领导批准。`, TRANSPORT_LEVEL.sleeperRule);
    if (l.mode === 'plane' && cls && TRANSPORT_LEVEL.planeClassRank[cls] && TRANSPORT_LEVEL.planeClassRank[cls] < TRANSPORT_LEVEL.levelRank[state.level]) {
      W('warn', `${fmtDate(l.date)} 航班 ${l.flight || ''} 乘坐 ${cls}，超出${levelLabel(state.level)}等级（${TRANSPORT_LEVEL.table[state.level].plane}），超支部分由个人自理。`, TRANSPORT_LEVEL.cite);
    }
    if (l.mode === 'plane' && Number(l.fee) > 0) W('ok', `民航发展基金、燃油附加费 ${Number(l.fee).toFixed(2)} 元凭据报销。`, RULES.planeFees);
  }
  // 交通意外保险检查：每人次限一份
  const insuranceInvoices = (state.files || []).filter((f) => /保险/.test(f.name || '') || /保险/.test(f.text || ''));
  if (insuranceInvoices.length > n) W('warn', `交通意外保险票据 ${insuranceInvoices.length} 份，超过出差人数 ${n} 人（每人次限购一份），请核实。`, RULES.insurance);
  for (const l of lodging) {
    if (l.invoiceDate) {
      const age = (Date.now() - new Date(l.invoiceDate)) / 86400000;
      if (age > 730) W('error', `${l.hotel || '住宿发票'} 开票日期 ${fmtDate(l.invoiceDate)} 超过两年，原则上不予报销。`, RULES.invoiceTwoYears);
    }
  }
  if (docFiles.length === 0) W('info', '未识别到出差文件/通知/邀请函：差旅费报账应附相关文件、通知、差旅审批单等。', RULES.attachDoc);
  if (n > 1) W('info', `${n} 人一起出差使用一张报销单：须将每个人的姓名都填上，内容填写齐全，并有负责人签章。`, RULES.inkAndNames);
  if (state.meetingFullBoard) W('info', '举办单位统一安排食宿：会议/培训期间执行会议费、培训费制度，仅报销往返途中发生的城市间交通费、伙食补助费和市内交通费（补助天数已默认按往返 2 天计算，可修改）。', RULES.meeting);
  if (homeVisitDays > 0) W('info', `回家省亲办事 ${homeVisitDays} 天：已从伙食补助费与市内交通费天数中扣除（原伙食补助 ${mealDays + homeVisitDays} 天 → 报销 ${mealDays} 天，市内交通 ${transitDays + homeVisitDays} 天 → 报销 ${transitDays} 天）。`, RULES.homeVisit);
  // 午休房：当天往返且公务超半天 → 住宿限额一半额度
  if (days === 1 && lodgingTotal > 0) {
    const siestaLimit = nightly ? Math.floor(nightly / 2) * n : null;
    if (siestaLimit) W('info', `当天往返出差且公务超半天，午休房费用限额 ${siestaLimit} 元（住宿标准的一半），凭发票据实报销。`, RULES.siesta);
  }
  if (total >= 5000) W('info', `报销总额 ${total.toFixed(2)} 元 ≥ 0.5 万元：需部门负责人和分管业务院领导审核签署意见后报计划财务部审核报销。`, RULES.approvalLevel);
  else W('info', `报销总额 ${total.toFixed(2)} 元 < 0.5 万元：由部门负责人审核签署意见后报计划财务部审核报销。`, RULES.approvalLevel);
  if (state.end && state.end > new Date().toISOString().slice(0, 10)) W('info', '出差结束日期晚于今天，请确认日期。', '');

  // ---------- 清单行 ----------
  const items = [];
  const scopeName = { inState: '州内', kailiCity: '凯里市区', inProvince: '州外（省内）', outProvince: '州外（省外）', unknown: '' }[scope] || '';
  const locName = loc.areaName || state.destination;
  for (const l of legs) {
    const amt = (Number(l.amount) || 0) + (Number(l.fee) || 0);
    const desc = `${fmtDate(l.date)} ${l.from || ''}→${l.to || ''} ${l.mode === 'train' ? (l.trainNo || '') + ' ' + (l.seatClass || '') : l.mode === 'plane' ? (l.flight || '') + ' ' + (l.seatClass || '') : MODE_LABEL[l.mode] || ''}`.trim();
    const src = (state.files || []).find((f) => f.id === l.fileId);
    let basis = RULES.ticketFees;
    if (l.mode === 'train') basis += ` 等级：${TRANSPORT_LEVEL.levelRank[state.level] ? TRANSPORT_LEVEL.table[state.level].train : ''}（${TRANSPORT_LEVEL.cite}）`;
    if (l.mode === 'plane') basis += ` 等级：${TRANSPORT_LEVEL.table[state.level].plane}；${RULES.planeFees}`;
    if (state.officialCar) basis = `已剔除：${RULES.officialCar}`;
    items.push({ group: '城市间交通费', name: desc, amount: state.officialCar ? 0 : amt, basis, source: src ? src.name : '' });
  }
  items.push({
    group: '伙食补助费', name: `伙食补助费（${scopeName}${isWestThree(destText) ? '·西藏/青海/新疆' : ''}）`, amount: meal,
    basis: `${mealDays} 天 × ${mRate} 元/人/天 × ${n} 人。${MEAL.cite} 在途期间按当天最后到达目的地标准（第二十三条）。目的地：${locName}`,
    source: '按标准包干，无需票据',
  });
  items.push({
    group: '市内交通费', name: `市内交通费（${scopeName}）`, amount: transit,
    basis: state.officialCar ? `已剔除：${RULES.officialCar}` : `${transitDays} 天 × ${tRate} 元/人/天 × ${n} 人。${TRANSIT.cite}`,
    source: '按标准包干，无需票据',
  });
  for (const l of lodging) {
    const src = (state.files || []).find((f) => f.id === l.fileId);
    const claim = lodging.length === 1 ? lodgingClaim : Number(l.amount);
    items.push({
      group: '住宿费', name: `住宿费 ${l.hotel || ''}${l.checkIn && l.checkOut ? `（${fmtDate(l.checkIn)} 至 ${fmtDate(l.checkOut)}）` : l.nights ? `（${l.nights} 晚）` : ''}`, amount: claim,
      basis: `${locName} ${levelLabel(state.level)}限额 ${nightly} 元/人/天 × ${Math.max(lodgingNights, nights)} 晚 × ${n} 人 = ${lodgingLimit != null ? lodgingLimit.toFixed(2) : '-'} 元；发票 ${Number(l.amount).toFixed(2)} 元，限额内凭发票据实报销。${RULES.lodgingReal}（限额见办法附件${scope === 'outProvince' ? '1-1 省外' : '1-2 省内'}差旅住宿费标准明细表）`,
      source: src ? src.name : '',
    });
  }
  for (const m of misc) {
    const src = (state.files || []).find((f) => f.id === m.fileId);
    items.push({ group: '杂费', name: m.item || '杂费', amount: Number(m.amount), basis: '凭据报销，请附说明。', source: src ? src.name : '' });
  }

  return {
    n, days, loc, scope, scopeName, mRate, tRate, mealDays, transitDays, homeVisitDays, meal, transit, transport, legSum,
    lodgingTotal, lodgingClaim, lodgingLimit, nightly, nights, lodgingNights, miscTotal, total,
    invoiceCount: invoiceFiles.length, invoiceFiles, docFiles, warnings, items,
  };
}

// 按日期归并行程，供明细表使用
export function legsByDate(state) {
  const map = {};
  for (const l of state.legs || []) {
    if (!l.date) continue;
    (map[l.date] = map[l.date] || []).push(l);
  }
  return map;
}
