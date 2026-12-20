// ============================================================
// 差旅计算与强防呆校验引擎：
// 支持：整数分(cents)精准核算、超席别核定金额与自理差额(D-01)、
//       多城分段住宿限额与日历区间去重封顶(P0-04)、多职级合单与乘车人绑定、
//       强弱去重提示(D-03)、提交日期口径两年有效期校验、清单严格平账
// ============================================================
import { MEAL, TRANSIT, RULES, TRANSPORT_LEVEL, locate, levelLabel, isWestThree, extractCleanCity } from './rules.js';
import { daysBetween, nightsBetween, fmtDate } from './parse.js';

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

const LEVEL_ALIAS = [
  ['provincial', /^(?:省级|省部级|省|正省|正省级|副省|副省级|省级及相当职务|省级及相当职务人员)$/],
  ['prefecture', /^(?:州级|厅级|厅局级|院领导|厅|正厅|正厅级|副厅|副厅级|正州|正州级|副州|副州级|院长|副院长|党委书记|校领导|州级及相当职务|州级及相当职务人员|厅局级及相当职务|厅局级及相当职务人员)$/],
  ['county', /^(?:县级|县级及以下|县级及以下人员|县处级|县处级及以下|正县|正县级|副县|副县级|处级|正处|正处级|副处|副处级|处长|副处长|科级|正科|正科级|副科|副科级|科长|副科长|科员|一般|一般人员|普通|其余人员|教职工|教师|普通教师|专任教师|辅导员|行政|教辅|助教|讲师|高级讲师|副教授|教授|二级教授|三级教授|四级教授|研究员|副研究员|工程师|高级工程师)$/],
];

/**
 * 解析出差人及可选独立职级
 * 支持 "王某(州级) 李某(县级)"、"张领导（厅级），李老师（讲师）"、"张三 李四" 等多种分隔混排
 */
export function parseTravelers(raw, defaultLevel = 'county') {
  const s = String(raw || '').trim();
  if (!s) return [];
  const out = [];
  const re = /([^\s,，、;；\n（()）]+)\s*(?:[（(]([^）)]*)[）)])?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const name = m[1].trim();
    if (!name) continue;
    const lvTxt = (m[2] || '').trim().replace(/\s+/g, '');
    if (lvTxt) {
      const hit = LEVEL_ALIAS.find(([, pat]) => pat.test(lvTxt));
      out.push({ name, level: hit ? hit[0] : defaultLevel });
    } else {
      out.push({ name, level: defaultLevel });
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
  return parseTravelers(combinedTravelersText(state), state.level).map((t) => t.name);
}

export function tripDays(state) {
  if (!state.start || !state.end) return 0;
  const n = daysBetween(state.start, state.end);
  return n > 0 ? n : 0;
}

export function levelIndex(level) {
  return { provincial: 0, prefecture: 1, county: 2 }[level] ?? 2;
}

/**
 * 判定单条交通行程是否超出允许乘坐等级（D-01）
 */
export function isLegOverClass(leg, level = 'county') {
  if (!leg) return false;
  const cls = (leg.seatClass || '').trim();
  if (!cls) return false;
  const allowedRank = TRANSPORT_LEVEL.levelRank[level] ?? 3;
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
  const defaultLevel = state.level || 'county';
  const travelerObjs = parseTravelers(combinedTravelersText(state), defaultLevel);
  const travelers = travelerObjs.map((t) => t.name);
  const effectiveTravelers = travelerObjs.length ? travelerObjs : [{ name: '', level: defaultLevel }];
  const n = effectiveTravelers.length;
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
  // P1-02: 将“会务免费包食宿”默认按往返天数封顶收归纯函数内实时生效
  const defaultBoardDays = state.meetingFullBoard ? Math.min(2, days) : days;
  const rawMealBase = state.mealDays === null || state.mealDays === undefined || state.mealDays === '' ? defaultBoardDays : Number(state.mealDays);
  const rawTransitBase = state.transitDays === null || state.transitDays === undefined || state.transitDays === '' ? defaultBoardDays : Number(state.transitDays);

  // 凯里市区不报销差旅费；三棵树/高新区/下司仅凭据报销交通费，不发补助
  const noSubsidyScope = scope === 'kailiCity' || scope === 'kailiNear';
  const mealDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, (Number.isFinite(rawMealBase) ? rawMealBase : defaultBoardDays) - homeVisitDays));
  const transitDays = noSubsidyScope ? 0 : Math.max(0, Math.min(days, (Number.isFinite(rawTransitBase) ? rawTransitBase : defaultBoardDays) - homeVisitDays));

  const mealCents = Math.max(0, Math.round(mealDays * toCents(mRate) * n));
  const transitCents = state.officialCar ? 0 : Math.max(0, Math.round(transitDays * toCents(tRate) * n));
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
    const matchedTraveler = !l.travelerLevel && l.passenger ? matchTravelerByPassenger(l.passenger, effectiveTravelers) : null;
    const explicitOrMatched = Boolean(l.travelerLevel || matchedTraveler);
    const checkLevel = l.travelerLevel || (matchedTraveler ? matchedTraveler.level : (hasMixedLevels ? highestLevel : primaryLevel));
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

  // ---------- 住宿费核算（P0-04 日历区间去重封顶 + D-05 多城分段限额 & 多职级合单） ----------
  const lodging = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  const lodgingTotalCents = sumCents(lodging.map((l) => Math.max(0, toCents(l.amount))));
  const lodgingTotal = fromCents(lodgingTotalCents);
  const tripNights = days > 0 ? days - 1 : 0;
  const isSiesta = days === 1 && lodgingTotalCents > 0;

  // 计算指定地区下所有出差人的合计日住宿限额（整数分，支持不同职级合单）
  const nightlySumCentsFor = (locationObj) => {
    if (!locationObj || !locationObj.lodging) return null;
    return effectiveTravelers.reduce((sum, t) => sum + toCents(locationObj.lodging[levelIndex(t.level)]), 0);
  };

  let missingLodgingNights = 0;
  let missingLodgingDatesForGroup = false;
  const lodgingMeta = lodging.map((l, idx) => {
    const ln = Number(l.nights);
    let itemNights;
    if (ln > 0) {
      itemNights = ln;
    } else {
      missingLodgingNights += 1;
      itemNights = lodging.length === 1 && tripNights > 0 ? tripNights : 1;
    }
    const itemLoc = l.city ? locate(l.city) : loc;
    const resolvedLoc = itemLoc && itemLoc.lodging ? itemLoc : loc;
    const nightlySumCents = nightlySumCentsFor(resolvedLoc);
    const hasCheckIn = Boolean(l.checkIn && /^\d{4}-\d{2}-\d{2}/.test(l.checkIn));
    const span = itemCalendarSpan(l, itemNights, tripNights);
    const dateSet = new Set();
    if (hasCheckIn) {
      let cur = l.checkIn.slice(0, 10);
      for (let i = 0; i < span; i++) {
        dateSet.add(cur);
        cur = isoAddLocal(cur, 1);
      }
    }
    return {
      idx,
      item: l,
      amtCents: Math.max(0, toCents(l.amount)),
      nights: itemNights,
      span,
      hasCheckIn,
      dateSet,
      loc: resolvedLoc,
      areaKey: resolvedLoc?.areaName || '__default__',
      nightlySumCents,
      nightlySum: nightlySumCents != null ? fromCents(nightlySumCents) : null,
      limit: null,
      limitCents: null,
      claim: 0,
      claimCents: 0,
    };
  });

  // 统计某个住宿组（单城全集或某城分桶）的实际去重日历晚数
  const calcBucketCalendarNights = (bucket) => {
    if (!bucket.length) return 0;
    const allHaveIn = bucket.every((m) => m.hasCheckIn);
    if (allHaveIn) {
      const union = new Set();
      for (const m of bucket) for (const d of m.dateSet) union.add(d);
      const u = union.size;
      return tripNights > 0 ? Math.min(u, tripNights) : Math.max(1, u);
    }
    if (n > 1 && bucket.length > 1) {
      // 多人合单且有多张无入住日期发票：按最大单张晚数去重，防止人数平方级膨胀
      missingLodgingDatesForGroup = true;
      const maxN = Math.max(...bucket.map((m) => m.span));
      return tripNights > 0 ? Math.min(maxN, tripNights) : Math.max(1, maxN);
    }
    const sumN = bucket.reduce((a, m) => a + m.span, 0);
    return tripNights > 0 ? Math.min(sumN, tripNights) : Math.max(1, sumN);
  };

  const nightly = loc.lodging ? loc.lodging[levelIndex(primaryLevel)] : null;
  const globalNightlySumCents = nightlySumCentsFor(loc);
  const globalNightlySum = globalNightlySumCents != null ? fromCents(globalNightlySumCents) : null;

  // 按城市分桶（判断多城市住宿）
  const cityBuckets = new Map();
  for (const m of lodgingMeta) {
    if (!m.loc?.areaName) continue;
    if (!cityBuckets.has(m.areaKey)) cityBuckets.set(m.areaKey, []);
    cityBuckets.get(m.areaKey).push(m);
  }
  const isMultiCityLodging = cityBuckets.size > 1;

  let lodgingLimitCents = null;
  let lodgingClaimCents = scope === 'kailiCity' ? 0 : lodgingTotalCents;
  let effectiveNights = tripNights;
  const lodgingClaimsCents = new Array(lodging.length).fill(0);

  if (scope === 'kailiCity') {
    lodgingLimitCents = 0;
    lodgingClaimCents = 0;
  } else if (isMultiCityLodging) {
    // 多城市住宿：先按城市分桶做日历区间去重；若总晚数超过出差实际日历晚数，按日历日期去重封顶
    const bucketEntries = [];
    for (const [areaKey, bucket] of cityBuckets.entries()) {
      const bNights = calcBucketCalendarNights(bucket);
      bucketEntries.push({ areaKey, bucket, nights: bNights, nightlySumCents: bucket[0].nightlySumCents });
    }
    // 处理未归入 cityBuckets 的异常票（若有）
    const unbucketed = lodgingMeta.filter((m) => !m.loc?.areaName);
    if (unbucketed.length) {
      bucketEntries.push({ areaKey: '__default__', bucket: unbucketed, nights: calcBucketCalendarNights(unbucketed), nightlySumCents: null });
    }

    // 跨城市日期重叠及总晚数封顶（防止同一晚在两个城市重复算双倍限额）
    let totalBucketNights = bucketEntries.reduce((a, b) => a + b.nights, 0);
    if (tripNights > 0 && totalBucketNights > tripNights) {
      const allCheckIns = lodgingMeta.every((m) => m.hasCheckIn);
      if (allCheckIns) {
        // 有入住日期：每晚只计入 1 次（优先保留单晚限额较高的城市）
        const sortedBuckets = [...bucketEntries].sort((a, b) => (b.nightlySumCents || 0) - (a.nightlySumCents || 0));
        const usedDates = new Set();
        for (const be of sortedBuckets) {
          const bUnion = new Set();
          for (const m of be.bucket) for (const d of m.dateSet) bUnion.add(d);
          let uniqueCount = 0;
          for (const d of bUnion) {
            if (!usedDates.has(d) && usedDates.size < tripNights) {
              usedDates.add(d);
              uniqueCount++;
            }
          }
          be.nights = uniqueCount;
        }
      } else {
        // 无完整入住日期：从总晚数封顶到 tripNights（按剩余配额顺序核定，避免超发）
        let rem = tripNights;
        for (const be of bucketEntries) {
          const capped = Math.min(be.nights, rem);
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
      if (be.nightlySumCents != null) {
        const limCents = isSiesta ? Math.floor(be.nightlySumCents / 2) : be.nightlySumCents * Math.max(0, be.nights);
        const clmCents = Math.min(bucketAmtCents, limCents);
        const shares = allocateCents(clmCents, be.bucket.map((m) => m.amtCents));
        be.bucket.forEach((m, i) => {
          m.limitCents = limCents;
          m.limit = fromCents(limCents);
          m.claimCents = shares[i];
          m.claim = fromCents(shares[i]);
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
    // 单目的地（含多人合开多间夜 / 多人分别开票 / 同城续住拆多张）
    effectiveNights = lodging.length ? calcBucketCalendarNights(lodgingMeta) : tripNights;
    if (globalNightlySumCents != null) {
      lodgingLimitCents = isSiesta
        ? Math.floor(globalNightlySumCents / 2)
        : globalNightlySumCents * Math.max(1, effectiveNights);
      lodgingClaimCents = Math.min(lodgingTotalCents, lodgingLimitCents);
    } else {
      lodgingLimitCents = null;
      lodgingClaimCents = lodgingTotalCents;
    }

    const shares = allocateCents(lodgingClaimCents, lodgingMeta.map((m) => m.amtCents));
    lodgingMeta.forEach((m, i) => {
      m.limitCents = lodgingLimitCents;
      m.limit = lodgingLimitCents != null ? fromCents(lodgingLimitCents) : null;
      m.claimCents = shares[i];
      m.claim = fromCents(shares[i]);
      lodgingClaimsCents[m.idx] = shares[i];
    });
  }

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
  const docFiles = activeFiles.filter((f) => f.kind === 'doc');
  const duplicateFiles = (state.files || []).filter((f) => Boolean(f.duplicateOf));
  const suspectedDupFiles = (state.files || []).filter((f) => Boolean(f.suspectedDuplicateOf) && !f.ignored && !f.duplicateOf);
  const diningFiles = (state.files || []).filter((f) => f.kind === 'dining' && !f.ignored);
  const nonReimbFiles = (state.files || []).filter((f) => f.kind === 'non-reimbursable' && !f.ignored);
  const voidRedFiles = (state.files || []).filter((f) => f.kind === 'void-red' && !f.ignored);
  const refFiles = (state.files || []).filter((f) => f.kind === 'reference');
  const unknownFiles = (state.files || []).filter((f) => f.kind === 'unknown' && f.status === 'done' && !f.ignored);
  const errorFiles = (state.files || []).filter((f) => f.status === 'error');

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
  if (missingLodgingNights > 0 && lodgingTotal > 0) {
    W('warn', `有 ${missingLodgingNights} 张住宿发票未能自动读出“住几晚”，当前暂按默认晚数估算限额，请在“住宿”栏对照发票备注栏补填准确晚数！`, RULES.lodgingReal);
  }
  if (missingLodgingDatesForGroup && lodgingTotal > 0) {
    W('warn', '多人合单存在多张未填入住日期的住宿发票：当前已按单张最大晚数去重封顶以防限额虚增。若属分阶段续住，请补填入住/退房日期。', RULES.lodgingReal);
  }
  if (isMultiCityLodging && lodgingTotal > 0) {
    const segDesc = lodgingMeta.map((m) => `${m.loc?.areaName || '未匹配'}(限额${m.limit != null ? m.limit.toFixed(0) : '-'}元)`).join(' + ');
    W('info', `检测到多城市分段住宿，已按各住宿城市限额及日历区间去重分别核算：${segDesc}。`, RULES.lodgingReal);
  }
  if (hasMixedLevels) {
    W('info', `多人不同职级合单（${effectiveTravelers.map((t) => `${t.name}:${levelLabel(t.level)}`).join('、')}）：住宿限额已按各人对应职级分别累计。`, RULES.inkAndNames);
  }
  if (lodgingLimitCents != null && lodgingTotalCents > 0 && scope !== 'kailiCity') {
    if (isSiesta) {
      if (lodgingTotalCents > lodgingLimitCents) {
        W('warn', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元超过午休房限额 ${lodgingLimit.toFixed(2)} 元，已按限额填报，超出自理。`, RULES.siesta);
      } else {
        W('info', `当天往返（午休房）住宿费 ${lodgingTotal.toFixed(2)} 元在限额 ${lodgingLimit.toFixed(2)} 元以内，需满足公务活动超半天条件。`, RULES.siesta);
      }
    } else if (lodgingTotalCents > lodgingLimitCents) {
      W('warn', `住宿费 ${lodgingTotal.toFixed(2)} 元超过总限额 ${lodgingLimit.toFixed(2)} 元，超出 ${fromCents(lodgingTotalCents - lodgingLimitCents).toFixed(2)} 元由个人自理，明细表已按限额填报。`, RULES.overSpend);
    } else {
      W('ok', `住宿费 ${lodgingTotal.toFixed(2)} 元在总限额 ${lodgingLimit.toFixed(2)} 元以内，凭发票据实报销。`, RULES.lodgingReal);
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
    items.push({
      group: '住宿费',
      name: `住宿费 ${l.hotel || ''}${l.city ? `[${l.city}]` : ''}${stayLabel}`.trim(),
      amount: claim,
      amountCents: claimCents,
      selfPay,
      basis: `${itemArea} 限额 ${itemLimText}；发票 ${fromCents(m.amtCents).toFixed(2)} 元，实报 ${claim.toFixed(2)} 元${selfPay > 0 ? `（自理 ${selfPay.toFixed(2)} 元）` : ''}。${RULES.lodgingReal}`,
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

  return {
    n,
    travelers,
    travelerObjs: effectiveTravelers,
    primaryLevel,
    hasMixedLevels,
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
    isMultiCityLodging,
    nightly,
    globalNightlySum,
    nights: tripNights,
    lodgingNights: effectiveNights,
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
    canExport,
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
