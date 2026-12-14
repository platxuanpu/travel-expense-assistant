// ============================================================
// 差旅计算与强防呆校验引擎：
// 由出差信息 + 票据 → 金额、分摊一致清单、阻断错误、核对提示
// ============================================================
import { MEAL, TRANSIT, RULES, TRANSPORT_LEVEL, locate, levelLabel, isWestThree } from './rules.js';
import { daysBetween, fmtDate } from './parse.js';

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

export const MODE_LABEL = {
  train: '火车',
  highspeed: '高铁/动车',
  plane: '飞机',
  ship: '轮船',
  bus: '长途汽车',
  car: '汽车',
  other: '其他',
};

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export function compute(state) {
  const travelers = travelersList(state);
  const n = Math.max(1, travelers.length);
  const dateInverted = Boolean(state.start && state.end && state.end < state.start);
  const days = dateInverted ? 0 : tripDays(state);

  const loc = locate(state.destination);
  const scope = state.scopeOverride && state.scopeOverride !== 'auto' ? state.scopeOverride : loc.scope;
  const inState = scope === 'inState' || scope === 'kailiCity' || scope === 'kailiNear';
  const destText = `${state.destination || ''}${loc.province || ''}`;
  const mRate = inState ? MEAL.inState : isWestThree(destText) ? MEAL.westThree : MEAL.outState;
  const tRate = inState ? TRANSIT.inState : TRANSIT.outState;

  const homeVisitDays = Math.max(0, Number(state.homeVisitDays || 0));
  const rawMealBase = state.mealDays === null || state.mealDays === undefined || state.mealDays === '' ? days : Number(state.mealDays);
  const rawTransitBase = state.transitDays === null || state.transitDays === undefined || state.transitDays === '' ? days : Number(state.transitDays);

  // 凯里市区不报销差旅费；三棵树/高新区/下司仅凭据报销交通费，不发补助
  const noSubsidyScope = scope === 'kailiCity' || scope === 'kailiNear';
  const mealDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, (Number.isFinite(rawMealBase) ? rawMealBase : days) - homeVisitDays));
  const transitDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, (Number.isFinite(rawTransitBase) ? rawTransitBase : days) - homeVisitDays));
  const lvIdx = levelIndex(state.level);

  const meal = round2(mealDays * mRate * n);
  const transit = state.officialCar ? 0 : round2(transitDays * tRate * n);

  // 所有有效行程均计入（不再静默丢弃无日期的行程！）
  const allLegs = (state.legs || []).filter((l) => l && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0 || l.date || l.from || l.to));
  const legs = [...allLegs].sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'));
  const legSum = round2(legs.reduce((a, l) => a + (Number(l.amount) || 0) + (Number(l.fee) || 0), 0));
  const transport = state.officialCar || scope === 'kailiCity' ? 0 : legSum;

  const lodging = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  const lodgingTotal = round2(lodging.reduce((a, l) => a + (Number(l.amount) || 0), 0));
  const nights = days > 0 ? days - 1 : 0;

  // 住宿晚数：优先累加每张发票解析或手填的晚数；单张未填晚数时兜底用行程晚数
  let lodgingNights = 0;
  let missingLodgingNights = 0;
  for (const l of lodging) {
    const ln = Number(l.nights);
    if (ln > 0) {
      lodgingNights += ln;
    } else {
      missingLodgingNights += 1;
      lodgingNights += lodging.length === 1 && nights > 0 ? nights : 1;
    }
  }
  const effectiveNights = Math.max(lodgingNights, nights);
  const nightly = loc.lodging ? loc.lodging[lvIdx] : null;
  const isSiesta = days === 1 && lodgingTotal > 0;
  const lodgingLimit = nightly
    ? (isSiesta ? Math.floor(nightly / 2) * n : nightly * Math.max(1, effectiveNights) * n)
    : null;
  let lodgingClaim = scope === 'kailiCity' ? 0 : lodgingTotal;
  if (lodgingLimit != null && scope !== 'kailiCity') {
    lodgingClaim = round2(Math.min(lodgingTotal, lodgingLimit));
  }

  // 多张住宿发票超限时按比例分摊（最后一项差额配平，确保清单加总严格等于 lodgingClaim）
  const lodgingClaims = [];
  if (lodging.length === 1) {
    lodgingClaims.push(lodgingClaim);
  } else if (lodging.length > 1) {
    const ratio = lodgingTotal > 0 ? lodgingClaim / lodgingTotal : 0;
    let acc = 0;
    for (let i = 0; i < lodging.length; i++) {
      if (i === lodging.length - 1) {
        lodgingClaims.push(round2(Math.max(0, lodgingClaim - acc)));
      } else {
        const part = round2(Number(lodging[i].amount) * ratio);
        lodgingClaims.push(part);
        acc = round2(acc + part);
      }
    }
  }

  const misc = (state.misc || []).filter((m) => m && (Number(m.amount) || 0) > 0);
  const miscTotal = scope === 'kailiCity' ? 0 : round2(misc.reduce((a, m) => a + Number(m.amount), 0));

  const total = round2(transport + meal + lodgingClaim + transit + miscTotal);

  // 文件分类统计（排除重复文件、餐饮拦截、忽略项、旧参考表）
  const activeFiles = (state.files || []).filter((f) => !f.duplicateOf && !f.ignored && f.status !== 'error');
  const invoiceFiles = activeFiles.filter((f) => ['train', 'plane', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind));
  const docFiles = activeFiles.filter((f) => f.kind === 'doc');
  const duplicateFiles = (state.files || []).filter((f) => Boolean(f.duplicateOf));
  const diningFiles = (state.files || []).filter((f) => f.kind === 'dining' && !f.ignored);
  const refFiles = (state.files || []).filter((f) => f.kind === 'reference');
  const unknownFiles = (state.files || []).filter((f) => f.kind === 'unknown' && f.status === 'done' && !f.ignored);
  const errorFiles = (state.files || []).filter((f) => f.status === 'error');

  // 单据张数：有效票据文件数 + 手动新增且无关联文件的报销条数
  const manualNoFileCount =
    legs.filter((l) => !l.fileId && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0)).length +
    lodging.filter((l) => !l.fileId).length +
    misc.filter((m) => !m.fileId).length;
  const autoInvoiceCount = invoiceFiles.length + manualNoFileCount;
  const invoiceCount = state.invoiceCountOverride != null && state.invoiceCountOverride !== ''
    ? Math.max(0, Number(state.invoiceCountOverride) || 0)
    : autoInvoiceCount;

  // ---------- 核对提示与阻断规则 ----------
  const warnings = [];
  const W = (level, msg, cite = '', blocking = false) => warnings.push({ level, msg, cite, blocking });

  if (!state.destination) {
    W('error', '请填写出差目的地（如“贵州省贵阳市观山湖区”或“北京市”），用于判定补助标准和住宿限额。', '', true);
  }
  if (scope === 'kailiCity') {
    W('error', `目的地“${state.destination}”属凯里市区，按办法第二十七条执行公务不报销差旅费。`, RULES.kaili, true);
  }
  if (scope === 'kailiNear') {
    W('info', `目的地“${state.destination}”属三棵树镇/高新区/下司镇：单位未提供交通工具时仅凭据报销交通费，不发放伙食与市内交通补助。`, RULES.kaili);
  }
  if (!state.start || !state.end) {
    W('error', '请填写完整的出差开始日期与结束日期。', '', true);
  } else if (dateInverted) {
    W('error', `出差起止日期倒挂（开始 ${state.start} 晚于结束 ${state.end}），请修正后再打印或导出。`, '', true);
  }

  // 零票据拦截：未导入任何有效票据、也未手动录入任何行程/住宿/杂费且非公务派车 → 阻断直接生成空壳补助单
  const hasAnyExpenseEvidence = legs.length > 0 || lodging.length > 0 || misc.length > 0 || invoiceFiles.length > 0;
  if (!hasAnyExpenseEvidence && !state.officialCar && !state.allowNoTicket) {
    W('error', '当前没有任何有效报销票据或行程记录（仅含通知文件不能直接生成差旅报销单）。请拖入车票/住宿票，或勾选“公务派车”，如确属无票纯补助出差请勾选下方“无票出差例外”。', RULES.reimbDocs, true);
  }

  if (days > 30) {
    W('warn', `出差天数长达 ${days} 天，疑似混入了其他次出差的票据或历史日期，请检查起止日期与票据列表！`, '');
  }

  // 跨行程混票检测：检查票据日期是否严重偏离当前出差起止区间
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
    W('info', `已自动拦截 ${duplicateFiles.length} 个重复票据文件（相同文件或同发票号），避免重复报销。`, '');
  }
  if (diningFiles.length) {
    W('warn', `已识别 ${diningFiles.length} 张餐饮发票并默认排除（差旅已按天发伙食补助，餐费一般不重复报销；如确需报销可在文件卡片切换类别为“其他发票”）。`, RULES.noDoubleMeal);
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

  // 住宿限额与晚数提示
  if (missingLodgingNights > 0 && lodgingTotal > 0) {
    W('warn', `有 ${missingLodgingNights} 张住宿发票未能自动读出“住几晚”，当前暂按默认晚数估算限额，请在“住宿”栏对照发票备注栏补填准确晚数！`, RULES.lodgingReal);
  }
  if (loc.lodging && lodgingTotal > 0 && scope !== 'kailiCity') {
    if (isSiesta) {
      if (lodgingTotal > lodgingLimit) {
        W('warn', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元超过午休房限额 ${lodgingLimit.toFixed(2)} 元（目的地限额 ${nightly} 元的一半 × ${n} 人），已按限额填报，超出自理。`, RULES.siesta);
      } else {
        W('info', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元在限额 ${lodgingLimit.toFixed(2)} 元以内，需满足公务活动超半天条件。`, RULES.siesta);
      }
    } else if (lodgingTotal > lodgingLimit) {
      W('warn', `住宿费 ${lodgingTotal.toFixed(2)} 元超过限额 ${lodgingLimit.toFixed(2)} 元（${loc.areaName || state.destination} ${levelLabel(state.level)} ${nightly} 元/人/天 × ${effectiveNights} 晚 × ${n} 人），超出部分自理，明细表已按限额填报。`, RULES.overSpend);
    } else {
      W('ok', `住宿费 ${lodgingTotal.toFixed(2)} 元在限额内（${loc.areaName || state.destination} ${levelLabel(state.level)} ${nightly} 元/人/天 × ${effectiveNights} 晚 × ${n} 人 = ${lodgingLimit.toFixed(2)} 元），凭发票据实报销。`, RULES.lodgingReal);
    }
  } else if (!loc.lodging && lodgingTotal > 0 && state.destination) {
    W('warn', `无法匹配“${state.destination}”的住宿限额标准，请补全准确的省/市名称。`, RULES.lodgingReal);
  }
  if (days > 1 && lodgingTotal === 0 && scope !== 'kailiCity' && scope !== 'kailiNear') {
    W('info', '未录入住宿发票：未取得住宿发票不得报销住宿费；经单位领导批准可报销城市间交通费、伙食补助费和市内交通费。', RULES.lodgingNoInvoice);
  }
  if (state.level === 'county' && lodgingTotal > 0) {
    W('info', '县级及以下人员出差住单间或标准间。', RULES.lodgingRoomType);
  }

  // 行程逐条检查（缺日期、缺金额、超席别、超两年）
  const nowMs = Date.now();
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    const cls = (l.seatClass || '').trim();
    if (!l.date) W('warn', `第 ${i + 1} 条行程（${l.from || '?'}→${l.to || '?'}）缺少乘车日期，请补填以便准确填入明细表对应日期行。`, '');
    if (!l.amount && !l.fee) W('warn', `行程 ${fmtDate(l.date) || '未填日期'} ${l.from || ''}→${l.to || ''} 金额为 0，请核对票面金额。`, '');
    if (l.mode === 'train' && cls && TRANSPORT_LEVEL.trainClassRank[cls] && TRANSPORT_LEVEL.trainClassRank[cls] < TRANSPORT_LEVEL.levelRank[state.level]) {
      W('warn', `${fmtDate(l.date)} ${l.trainNo || ''} 乘坐${cls}，超出${levelLabel(state.level)}标准（${TRANSPORT_LEVEL.table[state.level].train}），超支差额由个人自理。`, TRANSPORT_LEVEL.cite);
    }
    if (l.mode === 'train' && /软卧|动卧/.test(cls)) {
      W('info', `乘坐${cls}需满足：晚8时至次日晨7时乘车6小时以上或连续乘车超12小时，并经单位领导批准。`, TRANSPORT_LEVEL.sleeperRule);
    }
    if (l.mode === 'plane' && cls && TRANSPORT_LEVEL.planeClassRank[cls] && TRANSPORT_LEVEL.planeClassRank[cls] < TRANSPORT_LEVEL.levelRank[state.level]) {
      W('warn', `${fmtDate(l.date)} ${l.flight || ''} 乘坐${cls}，超出${levelLabel(state.level)}标准（${TRANSPORT_LEVEL.table[state.level].plane}），超支部分由个人自理。`, TRANSPORT_LEVEL.cite);
    }
    if (l.mode === 'plane' && Number(l.fee) > 0) {
      W('ok', `民航发展基金、燃油附加费 ${Number(l.fee).toFixed(2)} 元凭据报销。`, RULES.planeFees);
    }
    const legInvDate = l.invoiceDate || l.date;
    if (legInvDate && (nowMs - new Date(legInvDate + 'T00:00:00').getTime()) / 86400000 > 730) {
      W('warn', `行程票据（${fmtDate(legInvDate)} ${l.from || ''}→${l.to || ''}）已超过两年报销年限，请向财务确认。`, RULES.invoiceTwoYears);
    }
  }

  // 多人合单与票数校验
  if (n > 1) {
    W('info', `${n} 人合单报销：须填全每位出差人姓名（${travelers.join('、')}），并由负责人签章。`, RULES.inkAndNames);
    if (!state.officialCar && legs.length > 0 && legs.length < n) {
      W('warn', `当前填写了 ${n} 位出差人，但仅录入了 ${legs.length} 条交通行程，请核对是否漏传同行人车票/机票。`, '');
    }
  }

  // 交通意外保险每人次限一份
  const insuranceInvoices = activeFiles.filter((f) => f.kind !== 'doc' && (/保险/.test(f.name || '') || /意外保险|航意险/.test(f.text || '')));
  if (insuranceInvoices.length > n) {
    W('warn', `交通意外保险票据 ${insuranceInvoices.length} 份，超过出差人数 ${n} 人（每人次限购一份），请核实。`, RULES.insurance);
  }

  for (const l of lodging) {
    const dt = l.invoiceDate || l.checkOut;
    if (dt && (nowMs - new Date(dt + 'T00:00:00').getTime()) / 86400000 > 730) {
      W('warn', `${l.hotel || '住宿发票'}（${fmtDate(dt)}）已超过两年，原则上不予报销。`, RULES.invoiceTwoYears);
    }
  }

  if (docFiles.length === 0) {
    W('info', '未识别到出差依据文件（通知/邀请函/公函）：正式报账时需附相关文件及出差审批单。', RULES.attachDoc);
  }
  if (state.meetingFullBoard) {
    W('info', '已勾选“举办单位统一安排食宿”：会议/培训期间执行会议费制度，仅报销往返途中费用（补助天数默认按往返 2 天计算，可手动调整）。', RULES.meeting);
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
    const amt = round2((Number(l.amount) || 0) + (Number(l.fee) || 0));
    const code = l.mode === 'train' ? (l.trainNo || '') : l.mode === 'plane' ? (l.flight || '') : '';
    const desc = `${fmtDate(l.date) || '未填日期'} ${l.from || ''}→${l.to || ''} ${code} ${l.seatClass || (code ? '' : MODE_LABEL[l.mode] || '')}`.replace(/\s+/g, ' ').trim();
    const src = (state.files || []).find((f) => f.id === l.fileId);
    let basis = RULES.ticketFees;
    if (l.mode === 'train') basis += ` 等级：${TRANSPORT_LEVEL.table[state.level].train}。`;
    if (l.mode === 'plane') basis += ` 等级：${TRANSPORT_LEVEL.table[state.level].plane}；${RULES.planeFees}`;
    if (state.officialCar) basis = `已剔除：${RULES.officialCar}`;
    items.push({
      group: '城市间交通费',
      name: desc,
      amount: state.officialCar || scope === 'kailiCity' ? 0 : amt,
      basis,
      source: src ? src.name : '手动录入',
      fileId: l.fileId || '',
    });
  }

  if (!noSubsidyScope) {
    items.push({
      group: '伙食补助费',
      name: `伙食补助费（${scopeName}${isWestThree(destText) ? '·西藏/青海/新疆' : ''}）`,
      amount: meal,
      basis: `${mealDays} 天 × ${mRate} 元/人/天 × ${n} 人。${MEAL.cite} 目的地：${locName}`,
      source: '按标准包干，无需票据',
    });
    items.push({
      group: '市内交通费',
      name: `市内交通费（${scopeName}）`,
      amount: transit,
      basis: state.officialCar ? `已剔除：${RULES.officialCar}` : `${transitDays} 天 × ${tRate} 元/人/天 × ${n} 人。${TRANSIT.cite}`,
      source: '按标准包干，无需票据',
    });
  }

  for (let i = 0; i < lodging.length; i++) {
    const l = lodging[i];
    const src = (state.files || []).find((f) => f.id === l.fileId);
    const claim = lodgingClaims[i] ?? 0;
    const stayLabel = l.checkIn && l.checkOut
      ? `（${fmtDate(l.checkIn)} 至 ${fmtDate(l.checkOut)}，${l.nights || effectiveNights} 晚）`
      : l.nights ? `（${l.nights} 晚）` : '';
    items.push({
      group: '住宿费',
      name: `住宿费 ${l.hotel || ''}${stayLabel}`.trim(),
      amount: claim,
      basis: `${locName} ${levelLabel(state.level)}${isSiesta ? '午休房' : ''}限额 ${nightly ?? '-'} 元/人/天，总限额 ${lodgingLimit != null ? lodgingLimit.toFixed(2) : '-'} 元；发票 ${Number(l.amount).toFixed(2)} 元，实报 ${claim.toFixed(2)} 元。${RULES.lodgingReal}`,
      source: src ? src.name : '手动录入',
      fileId: l.fileId || '',
    });
  }

  for (const m of misc) {
    const src = (state.files || []).find((f) => f.id === m.fileId);
    items.push({
      group: '杂费',
      name: m.item || '杂费',
      amount: scope === 'kailiCity' ? 0 : round2(Number(m.amount)),
      basis: '凭据报销，请附合法票据及说明。',
      source: src ? src.name : '手动录入',
      fileId: m.fileId || '',
    });
  }

  return {
    n,
    travelers,
    days,
    dateInverted,
    loc,
    scope,
    scopeName,
    mRate,
    tRate,
    mealDays,
    transitDays,
    homeVisitDays,
    meal,
    transit,
    transport,
    legSum,
    lodgingTotal,
    lodgingClaim,
    lodgingClaims,
    lodgingLimit,
    nightly,
    nights,
    lodgingNights: effectiveNights,
    isSiesta,
    miscTotal,
    total,
    invoiceCount,
    autoInvoiceCount,
    invoiceFiles,
    docFiles,
    duplicateFiles,
    diningFiles,
    warnings,
    blockingErrors,
    canExport,
    items,
  };
}

export function legsByDate(state) {
  const map = {};
  for (const l of state.legs || []) {
    if (!l || !l.date) continue;
    (map[l.date] = map[l.date] || []).push(l);
  }
  return map;
}
