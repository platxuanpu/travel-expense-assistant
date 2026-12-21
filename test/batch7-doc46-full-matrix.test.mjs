import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LODGING_IN_PROVINCE,
  LODGING_OUT_PROVINCE,
  ALL_STD_RECORDS,
  POLICY_LEVEL_OPTIONS,
  resolvePolicyTier,
  policyTierIndex,
  locate,
  resolveLodgingLocation,
  isPeakDate,
  searchLodgingStandards,
} from '../src/rules.js';
import { compute, parseTravelers, syncFolioDatesToLodging } from '../src/compute.js';
import { listForm } from '../src/forms.js';
import { extractLodging, findCities } from '../src/parse.js';

function isoFromDayOfYear(year, dayIndex) {
  const d = new Date(Date.UTC(year, 0, 1 + dayIndex));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addIsoDays(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

// 为任意区域条目寻找确定的 2 晚平季日期、2 晚旺季日期及跨淡旺季边界日期（遍历全年 365 天，零硬编码）
function findSeasonSampleDates(peak) {
  let offPeak2 = '';
  let peak2 = '';
  let crossBoundary = '';
  for (let i = 0; i < 364; i++) {
    const d1 = isoFromDayOfYear(2026, i);
    const d2 = isoFromDayOfYear(2026, i + 1);
    const p1 = isPeakDate(peak, d1);
    const p2 = isPeakDate(peak, d2);
    if (!offPeak2 && !p1 && !p2) offPeak2 = d1;
    if (!peak2 && p1 && p2) peak2 = d1;
    if (!crossBoundary && p1 !== p2) crossBoundary = d1;
    if (offPeak2 && (!peak || (peak2 && crossBoundary))) break;
  }
  return { offPeak2, peak2, crossBoundary };
}

// 为每个标准条目构造真实目的地字符串（全合成标准行政名）
function buildQueryForRecord(rec) {
  if (rec.isInProvince) {
    if (rec.name.includes('贵阳市城区')) return '贵州省贵阳市南明区';
    if (rec.name.includes('市（州）党委')) return '贵州省遵义市';
    return '贵州省仁怀市';
  }
  const kw = rec.match?.[0] || rec.province;
  if (['北京', '上海', '天津', '重庆', '大连', '宁波', '厦门', '青岛', '深圳'].includes(rec.province)) {
    return kw === rec.province ? `${rec.province}市` : `${rec.province}市${kw}`;
  }
  if (kw.includes(rec.province)) return `${rec.province}省${kw}`;
  const provPfx = ['内蒙古', '广西', '西藏', '宁夏', '新疆'].includes(rec.province) ? rec.province : `${rec.province}省`;
  const citySfx = /[市区县州旗]$/.test(kw) ? '' : '市';
  return `${provPfx}${kw}${citySfx}`;
}

test('batch7.matrix.all_regions_all_levels: 100% 覆盖 46 号文全部 96 个地区条目 × 全部 7 个职级/职称 × 平季/旺季/跨季/开票日隔离', () => {
  assert.equal(LODGING_IN_PROVINCE.length, 3, '附件1-2 省内应为 3 档');
  const outCount = LODGING_OUT_PROVINCE.reduce((s, p) => s + p.areas.length, 0);
  assert.equal(ALL_STD_RECORDS.length, 3 + outCount, '全量索引应与省内+省外条目数严格相等');
  assert.ok(ALL_STD_RECORDS.length >= 96, `预期至少 96 个地区条目，实际 ${ALL_STD_RECORDS.length}`);

  let totalMatrixAssertions = 0;
  let peakAreaCount = 0;

  for (const rec of ALL_STD_RECORDS) {
    const dest = buildQueryForRecord(rec);
    const loc = locate(dest);
    assert.deepEqual(loc.lodging, rec.std, `locate(${dest}) 平季三档应严格等于 46 号文 ${rec.entryName}`);
    assert.equal(loc.pdfPage, rec.pdfPage, `locate(${dest}) 页码溯源应等于第 ${rec.pdfPage} 页`);

    const { offPeak2, peak2, crossBoundary } = findSeasonSampleDates(rec.peak);
    assert.ok(offPeak2, `${rec.entryName} 应存在平季日期`);
    if (rec.peak) {
      peakAreaCount += 1;
      assert.ok(peak2, `${rec.entryName} 应存在连续 2 晚旺季日期`);
      assert.ok(crossBoundary, `${rec.entryName} 应存在跨淡/旺季交界日期`);
    }

    for (const opt of POLICY_LEVEL_OPTIONS) {
      const tierIdx = opt.tierIdx;
      const expectedOffRate = rec.std[tierIdx];

      // 1) 平季 2 晚端到端 compute() 核验
      const offEnd = addIsoDays(offPeak2, 2);
      const offCalc = compute({
        travelers: '测试甲',
        purpose: '公务调研',
        level: opt.key,
        destination: dest,
        start: offPeak2,
        end: offEnd,
        fillDate: offEnd,
        legs: [{ id: 't1', mode: 'train', date: offPeak2, from: '凯里南', to: dest, seatClass: '二等座', amount: 100 }],
        lodging: [{
          id: 'h1',
          hotel: `${dest}示例酒店`,
          checkIn: offPeak2,
          checkOut: offEnd,
          invoiceDate: peak2 || offEnd, // 故意把开票日放在旺季，验证平季入住严禁错用开票日
          nights: 2,
          amount: expectedOffRate * 2,
        }],
        misc: [],
        files: [],
      });
      assert.equal(
        offCalc.lodgingLimit,
        expectedOffRate * 2,
        `[平季] ${rec.entryName} × ${opt.key} 2晚限额应为 ${expectedOffRate * 2}，实际 ${offCalc.lodgingLimit}`
      );
      assert.equal(offCalc.lodgingClaim, expectedOffRate * 2, `[平季] ${rec.entryName} × ${opt.key} 限额内应全额实报`);
      assert.equal(offCalc.lodgingPdfPage, rec.pdfPage, `[平季] ${rec.entryName} 页码溯源不符`);
      assert.ok(!offCalc.warnings.some((w) => /超过总限额/.test(w.msg)), `[平季] ${rec.entryName} × ${opt.key} 恰好等于限额绝不应误报超标`);
      totalMatrixAssertions += 1;

      // 2) 旺季 2 晚 + 开票日在淡季隔离 + 跨淡旺季边界 2 晚拆算
      if (rec.peak) {
        const expectedPeakRate = rec.peak.std[tierIdx];
        const peakEnd = addIsoDays(peak2, 2);
        const peakCalc = compute({
          travelers: '测试甲',
          purpose: '公务调研',
          level: opt.key,
          destination: dest,
          start: peak2,
          end: peakEnd,
          fillDate: peakEnd,
          legs: [{ id: 't1', mode: 'train', date: peak2, from: '凯里南', to: dest, seatClass: '二等座', amount: 100 }],
          lodging: [{
            id: 'h1',
            hotel: `${dest}示例酒店`,
            checkIn: peak2,
            checkOut: peakEnd,
            invoiceDate: offPeak2, // 故意把开票日放在平季，验证旺季入住必须执行旺季标准
            nights: 2,
            amount: expectedPeakRate * 2,
          }],
          misc: [],
          files: [],
        });
        assert.equal(
          peakCalc.lodgingLimit,
          expectedPeakRate * 2,
          `[旺季] ${rec.entryName} × ${opt.key} (${peak2}) 2晚限额应为 ${expectedPeakRate * 2}，实际 ${peakCalc.lodgingLimit}`
        );
        assert.equal(peakCalc.lodgingClaim, expectedPeakRate * 2);
        assert.equal(peakCalc.lodgingHasPeak, true);
        assert.equal(peakCalc.lodgingDetails[0]?.isPeak, true);
        assert.ok(!peakCalc.warnings.some((w) => /超过总限额/.test(w.msg)), `[旺季] ${rec.entryName} × ${opt.key} 绝不应误报超标`);
        totalMatrixAssertions += 1;

        // 跨淡/旺季交界 2 晚（1 晚平季 + 1 晚旺季）
        const crossEnd = addIsoDays(crossBoundary, 2);
        const expectedCrossLimit = expectedOffRate + expectedPeakRate;
        const crossCalc = compute({
          travelers: '测试甲',
          purpose: '公务调研',
          level: opt.key,
          destination: dest,
          start: crossBoundary,
          end: crossEnd,
          fillDate: crossEnd,
          legs: [{ id: 't1', mode: 'train', date: crossBoundary, from: '凯里南', to: dest, seatClass: '二等座', amount: 100 }],
          lodging: [{
            id: 'h1',
            hotel: `${dest}示例酒店`,
            checkIn: crossBoundary,
            checkOut: crossEnd,
            invoiceDate: crossEnd,
            nights: 2,
            amount: expectedCrossLimit,
          }],
          misc: [],
          files: [],
        });
        assert.equal(
          crossCalc.lodgingLimit,
          expectedCrossLimit,
          `[跨季] ${rec.entryName} × ${opt.key} (${crossBoundary}) 2晚限额应为 ${expectedCrossLimit}，实际 ${crossCalc.lodgingLimit}`
        );
        assert.equal(crossCalc.lodgingCrossSeason, true);
        assert.equal(crossCalc.lodgingClaim, expectedCrossLimit);
        totalMatrixAssertions += 1;
      }
    }

    // 3) 校验速查 API 与 compute() 同源
    const sampleDate = peak2 || offPeak2;
    const lookupRows = searchLodgingStandards(dest, { checkIn: sampleDate, level: 'professor' });
    assert.ok(lookupRows.length > 0, `速查 ${dest} 应返回有效结果`);
    const expectedLookupRate = rec.peak && isPeakDate(rec.peak, sampleDate) ? rec.peak.std[2] : rec.std[2];
    assert.equal(lookupRows[0].active.rate, expectedLookupRate, `速查 ${dest} (${sampleDate}) 教授档应为 ${expectedLookupRate}`);
  }

  // 4) 遍历省外全表每一个 match 城市关键词，确保没有任何具体城市发生跨省/降级错配
  for (const provEntry of LODGING_OUT_PROVINCE) {
    for (const area of provEntry.areas) {
      for (const kw of area.match || []) {
        const q = ['北京', '上海', '天津', '重庆', '大连', '宁波', '厦门', '青岛', '深圳'].includes(provEntry.province)
          ? (kw === provEntry.province ? `${provEntry.province}市` : `${provEntry.province}市${kw}`)
          : (kw.includes(provEntry.province) ? `${provEntry.province}省${kw}` : `${provEntry.province}${['内蒙古', '广西', '西藏', '宁夏', '新疆'].includes(provEntry.province) ? '' : '省'}${kw}`);
        const l = locate(q);
        assert.deepEqual(l.lodging, area.std, `关键词 ${q} 应命中 ${area.entryName}`);
        assert.equal(l.pdfPage, area.pdfPage, `关键词 ${q} 页码应为 ${area.pdfPage}`);
        assert.equal(l.isProvinceFallback, false, `具体城市 ${q} 不应标记为省名兜底`);
      }
    }
  }

  assert.equal(peakAreaCount, 24, '46号文附件1-1 含旺季上浮的地区条目应为 24 条（河北3+内蒙古3+大连1+吉林1+黑龙江2+山东1+青岛1+河南1+广西1+海南3+西藏2+青海5）');
  assert.ok(totalMatrixAssertions >= 96 * 7 + 24 * 7 * 2, `矩阵端到端校验次数应覆盖全表（实际 ${totalMatrixAssertions}）`);
});

test('batch7.universal.mixed_levels_and_aliases: 唯一职级源 resolvePolicyTier 与多人不同职级混编淡/旺/跨季合单', () => {
  // 1) 唯一职级映射源一致性校验
  const cases = [
    ['provincial', 'provincial', 0],
    ['省级', 'provincial', 0],
    ['省部级', 'provincial', 0],
    ['部级', 'provincial', 0],
    ['prefecture', 'prefecture', 1],
    ['州级', 'prefecture', 1],
    ['厅局级', 'prefecture', 1],
    ['正厅级', 'prefecture', 1],
    ['副州级', 'prefecture', 1],
    ['county', 'county', 2],
    ['section', 'county', 2],
    ['professor', 'county', 2],
    ['assoc_professor', 'county', 2],
    ['lecturer', 'county', 2],
    ['县级', 'county', 2],
    ['正县级', 'county', 2],
    ['校领导', 'county', 2],
    ['院领导', 'county', 2],
    ['院长', 'county', 2],
    ['副院长', 'county', 2],
    ['党委书记', 'county', 2],
    ['科级', 'county', 2],
    ['教授', 'county', 2],
    ['二级教授', 'county', 2],
    ['副教授', 'county', 2],
    ['讲师', 'county', 2],
  ];
  for (const [input, expectedTier, expectedIdx] of cases) {
    assert.equal(resolvePolicyTier(input), expectedTier, `${input} → ${expectedTier}`);
    assert.equal(policyTierIndex(input), expectedIdx, `${input} → idx ${expectedIdx}`);
  }

  // 2) 4人不同职级混编（省级 + 州级 + 教授 + 校领导）在海口跨淡旺季（10-31平季 + 11-01旺季）
  // 10-31平季：800 + 500 + 350 + 350 = 2000；11-01旺季：1040 + 650 + 450 + 450 = 2590；合计 4590
  const parsed = parseTravelers('甲某(省级), 乙某(州级), 丙某(教授), 丁某(校领导)', 'section');
  assert.deepEqual(parsed.map((x) => x.level), ['provincial', 'prefecture', 'county', 'county']);

  const mixedHaikou = compute({
    travelers: '甲某(省级)',
    companions: '乙某(州级)、丙某(教授)、丁某(校领导)',
    purpose: '跨省考察',
    level: 'section',
    destination: '海南省海口市',
    start: '2026-10-31',
    end: '2026-11-02',
    fillDate: '2026-11-02',
    legs: [{ id: 'l1', mode: 'plane', date: '2026-10-31', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 800 }],
    lodging: [{
      id: 'h1',
      hotel: '海口滨海示例酒店',
      checkIn: '2026-10-31',
      checkOut: '2026-11-02',
      nights: 2,
      amount: 4590,
    }],
    misc: [],
    files: [],
  });
  assert.equal(mixedHaikou.n, 4);
  assert.equal(mixedHaikou.lodgingLimit, 4590);
  assert.equal(mixedHaikou.lodgingClaim, 4590);
  assert.equal(mixedHaikou.lodgingCrossSeason, true);

  // 3) 洛阳 5月10日（旺季末日）+ 5月11日（平季首日）4人混编精确到日拆算
  // 5-10旺季：1200 + 720 + 500 + 500 = 2920；5-11平季：800 + 480 + 330 + 330 = 1940；合计 4860
  const mixedLuoyang = compute({
    travelers: '甲某(省级), 乙某(厅局级), 丙某(副教授), 丁某(院长)',
    purpose: '学术交流',
    level: 'lecturer',
    destination: '河南省洛阳市',
    start: '2026-05-10',
    end: '2026-05-12',
    fillDate: '2026-05-12',
    legs: [{ id: 'l1', mode: 'train', date: '2026-05-10', from: '凯里南', to: '洛阳龙门', seatClass: '二等座', amount: 400 }],
    lodging: [{
      id: 'h1',
      hotel: '洛阳涧西示例宾馆',
      checkIn: '2026-05-10',
      checkOut: '2026-05-12',
      nights: 2,
      amount: 4860,
    }],
    misc: [],
    files: [],
  });
  assert.equal(mixedLuoyang.lodgingLimit, 4860);
  assert.equal(mixedLuoyang.lodgingClaim, 4860);
  assert.equal(mixedLuoyang.lodgingCrossSeason, true);
});

test('batch7.universal.province_inheritance_and_districts: 通用省名继承（含5个计划单列市）、全国市辖区与跨省重名消歧', () => {
  // 1) 通用省名继承：单张住宿票仅含省名时自动继承具体目的地标准，绝不反向降级成“其他地区”
  const inheritCases = [
    ['海南省海口市', '海南椰风迎宾馆', '2026-12-08', '2026-12-10', 900, '海口12月旺季 450×2'],
    ['海南省三亚市', '海南热带度假大酒店', '2026-12-08', '2026-12-10', 960, '三亚12月旺季 480×2'],
    ['四川省成都市', '四川省锦城大酒店', '2026-06-10', '2026-06-12', 740, '成都 370×2，不降级四川其他300'],
    ['陕西省西安市', '陕西古都宾馆', '2026-06-10', '2026-06-12', 700, '西安 350×2，不降级陕西其他230'],
    ['青海省西宁市', '青海高原饭店', '2026-07-10', '2026-07-12', 1060, '西宁7月旺季 530×2，不降级海西州300'],
    ['西藏自治区拉萨市', '西藏雪域饭店', '2026-08-10', '2026-08-12', 1060, '拉萨8月旺季 530×2，不降级西藏其他350'],
    ['黑龙江省哈尔滨市', '黑龙江松花宾馆', '2026-08-10', '2026-08-12', 840, '哈尔滨8月旺季 420×2，不降级300'],
    ['贵州省贵阳市', '贵州黔岭饭店', '2026-06-10', '2026-06-12', 740, '贵阳 370×2，不降级省内其他280'],
    // 5 个计划单列市与母省继承
    ['青岛市', '山东省海景大酒店', '2026-08-10', '2026-08-12', 900, '青岛8月旺季 450×2，不降级山东其他360'],
    ['深圳市', '广东省商务大酒店', '2026-06-10', '2026-06-12', 900, '深圳 450×2，不降级广东其他420'],
    ['大连市', '辽宁省海滨饭店', '2026-08-10', '2026-08-12', 840, '大连8月旺季 420×2，不降级辽宁其他330'],
    ['厦门市', '福建省鹭岛大酒店', '2026-06-10', '2026-06-12', 800, '厦门 400×2，不降级福建其他350'],
    ['宁波市', '浙江省甬江宾馆', '2026-06-10', '2026-06-12', 700, '宁波 350×2，不降级浙江其他340'],
  ];

  for (const [dest, hotel, start, end, expectedLimit, desc] of inheritCases) {
    const c = compute({
      travelers: '测试乙',
      purpose: '公务出差',
      level: 'section',
      destination: dest,
      start,
      end,
      fillDate: end,
      legs: [{ id: 'l1', mode: 'plane', date: start, from: '贵阳', to: dest, seatClass: '经济舱', amount: 500 }],
      lodging: [{ id: 'h1', hotel, checkIn: start, checkOut: end, nights: 2, amount: expectedLimit }],
      misc: [],
      files: [],
    });
    assert.equal(c.lodgingLimit, expectedLimit, `省名继承失败(${desc})：实际 ${c.lodgingLimit}`);
    assert.equal(c.lodgingClaim, expectedLimit, `省名继承实报额失败(${desc})`);
  }

  // 反例：明确入住同省低档县市（儋州市）绝不错误拔高继承海口旺季
  const danzhouLoc = resolveLodgingLocation('海南省儋州市', '儋州示例酒店', locate('海南省海口市'));
  assert.equal(danzhouLoc.isProvinceFallback, false);
  assert.equal(danzhouLoc.peak, null);
  assert.equal(danzhouLoc.lodging[2], 350);

  // 2) 全国重点城市与旺季城市市辖区 & 跨省重名消歧
  const districtCases = [
    ['海南省龙华区某某酒店', '2026-12-10', 450, '海南龙华区→海口旺季450'],
    ['广东省深圳市龙华区某某酒店', '2026-12-10', 450, '深圳龙华区→深圳450'],
    ['广东省龙华区某某酒店', '2026-12-10', 450, '广东龙华区→深圳450'],
    ['秀英区海景酒店', '2026-12-10', 450, '无前缀秀英区→海口旺季450'],
    ['山东省崂山区海景酒店', '2026-08-10', 450, '山东崂山区→青岛旺季450'],
    ['辽宁省沙河口区商务酒店', '2026-08-10', 420, '辽宁沙河口区→大连旺季420'],
    ['福建省思明区示例酒店', '2026-06-10', 400, '福建思明区→厦门400'],
    ['浙江省鄞州区示例酒店', '2026-06-10', 350, '浙江鄞州区→宁波350'],
    ['四川省武侯区示例酒店', '2026-06-10', 370, '四川武侯区→成都370'],
    ['陕西省雁塔区示例酒店', '2026-06-10', 350, '陕西雁塔区→西安350'],
    ['黑龙江省道里区示例酒店', '2026-08-10', 420, '黑龙江道里区→哈尔滨旺季420'],
    ['河北省北戴河区海滨酒店', '2026-08-10', 500, '河北北戴河→秦皇岛旺季500'],
    ['河北省崇礼区雪场酒店', '2026-01-15', 525, '河北崇礼→张家口冬季旺季525'],
    ['广西象山区示例酒店', '2026-08-10', 430, '广西象山区→桂林旺季430'],
    ['西藏城关区示例酒店', '2026-07-10', 530, '西藏城关区→拉萨旺季530'],
    ['甘肃省城关区示例酒店', '2026-07-10', 350, '甘肃城关区→兰州350'],
    ['天津市和平区示例酒店', '2026-06-10', 380, '天津和平区→天津380'],
    ['天津市河北区示例酒店', '2026-06-10', 380, '天津河北区→天津380'],
    ['天津市河东区示例酒店', '2026-06-10', 380, '天津河东区→天津380'],
    ['上海市和平饭店', '2026-06-10', 500, '上海和平饭店绝不被天津和平抢占'],
    ['吉林省延吉市示例酒店', '2026-08-10', 420, '延吉→延边州旺季420'],
    ['青海省海南州示例酒店', '2026-07-10', 375, '青海海南州旺季375，不误判海南省'],
    ['贵州省贵阳市清镇市示例酒店', '2026-06-10', 280, '贵阳清镇市按46号文归省内其他县市280'],
    ['贵州省遵义市仁怀市示例酒店', '2026-06-10', 280, '遵义仁怀市按46号文归省内其他县市280'],
    ['贵州省遵义市红花岗区示例酒店', '2026-06-10', 300, '遵义红花岗区归市州城区300'],
    ['贵阳市金沙路示例酒店', '2026-06-10', 370, '贵阳金沙路绝不误判金沙县'],
  ];

  for (const [place, dt, expectedRate, desc] of districtCases) {
    const c = compute({
      travelers: '测试丙',
      purpose: '公务调研',
      level: 'professor',
      destination: place,
      start: dt,
      end: addIsoDays(dt, 1),
      fillDate: addIsoDays(dt, 1),
      legs: [{ id: 'l1', mode: 'train', date: dt, from: '凯里南', to: place, seatClass: '二等座', amount: 100 }],
      lodging: [{ id: 'h1', hotel: place, checkIn: dt, checkOut: addIsoDays(dt, 1), nights: 1, amount: expectedRate }],
      misc: [],
      files: [],
    });
    assert.equal(c.lodgingLimit, expectedRate, `区县消歧失败(${desc})：实际 ${c.lodgingLimit}`);
  }

  // 验证裸词“吉林省”不误判吉林市，且“上海和平饭店”不被 findCities 误抓天津“和平”
  assert.equal(locate('吉林省').isProvinceFallback, true);
  assert.equal(locate('吉林省').lodging[2], 300);
  assert.equal(locate('吉林市').isProvinceFallback, false);
  assert.equal(locate('吉林市').lodging[2], 350);
  assert.deepEqual(findCities('销售方名称：上海市和平饭店有限公司'), ['上海']);
});

test('batch7.universal.undated_multicity_and_folio: 多城无入住日票按剩余空档分配旺季日期 + 单账单严格1对1不广播 + 数量列晚数提取', () => {
  // 1) 多城跨季行程：2026-10-30 至 2026-11-03（共 4 晚）
  //    酒店A在贵阳（明确入住 10-30~11-01，2晚，370×2=740）
  //    酒店B在海口（无入离店日期，仅知 2 晚，金额 880）→ 必须分配剩余空档 11-01、11-02（11月旺季 450×2=900），绝不分配到 10-30、10-31（平季 350×2=700）！
  const multiCross = compute({
    travelers: '测试丁',
    purpose: '两地考察',
    level: 'assoc_professor',
    destination: '海南省海口市',
    start: '2026-10-30',
    end: '2026-11-03',
    fillDate: '2026-11-03',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-10-30', from: '凯里南', to: '贵阳北', seatClass: '二等座', amount: 80 },
      { id: 'l2', mode: 'plane', date: '2026-11-01', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 650 },
    ],
    lodging: [
      { id: 'h1', hotel: '贵阳南明示例酒店', city: '贵阳', checkIn: '2026-10-30', checkOut: '2026-11-01', nights: 2, amount: 700 },
      { id: 'h2', hotel: '海口美兰示例酒店', city: '海口', checkIn: '', checkOut: '', nights: 2, amount: 880 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(multiCross.lodgingLimit, 740 + 900, '海口无入住日票应分配剩余空档 11-01/11-02 旺季 900 元，总限额 1640 元');
  assert.equal(multiCross.lodgingClaim, 700 + 880, '限额内应全额实报 1580 元，绝不误判超标');
  assert.deepEqual(multiCross.lodgingDetails[1]?.assignedDates, ['2026-11-01', '2026-11-02']);

  // 2) 多酒店 + 单账单严格 1 对 1 绑定 + 缺晚数不诬陷超标 + 数量列提取晚数
  const parsedQty = extractLodging(
    '电子发票（普通发票） 发票号码: 26510000888899990001 开票日期: 2026年12月11日 项目名称 *住宿服务*住宿费 单位 间夜 数量 2 单价 340.00 金额 680.00 价税合计(小写) ¥720.00 销售方名称: 成都武侯星光酒店有限公司',
    'lodging_qty.pdf'
  );
  assert.equal(parsedQty.nights, 2);

  const lodgingArr = [
    { id: 'la', hotel: '海口秀英云海酒店', orderNo: 'ORD9901', checkIn: '', checkOut: '', nights: '', amount: 890 },
    { id: 'lb', hotel: '海口美兰清风宾馆', orderNo: '', checkIn: '', checkOut: '', nights: '', amount: 860 },
  ];
  const files = [
    { id: 'fa', kind: 'lodging-folio', name: 'folio.pdf', data: { hotel: '海口秀英云海酒店', orderNo: 'ORD9901', checkIn: '2026-12-07', checkOut: '2026-12-09', nights: 2, amount: 890 } },
  ];
  syncFolioDatesToLodging(lodgingArr, files);
  assert.equal(lodgingArr[0].checkIn, '2026-12-07');
  assert.equal(lodgingArr[0].nights, 2);
  assert.equal(lodgingArr[1].checkIn, '', '单份账单绝不向另一家酒店广播日期');
  assert.equal(lodgingArr[1].nights, '', '未匹配酒店晚数保持待确认');

  // 行程 4 晚（12-07~12-11），仅剩 1 张缺晚数票 → 安全推算剩余唯一空档 2 晚（12-09、12-10 旺季 900 元），绝不误判超标
  const afterSync = compute({
    travelers: '测试戊',
    purpose: '专题培训',
    level: 'county',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-11',
    fillDate: '2026-12-11',
    legs: [{ id: 'l1', mode: 'plane', date: '2026-12-07', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 700 }],
    lodging: lodgingArr,
    misc: [],
    files,
  });
  assert.equal(afterSync.lodgingLimit, 1800, '4晚海口12月旺季限额应为 1800 元');
  assert.equal(afterSync.lodgingClaim, 1750, '1750 <= 1800 全额实报');
  assert.equal(afterSync.hasUnconfirmedNightsOverLimit, false);
});

test('batch7.v232.relay_hotels_and_list_parens: 多人混编无日期接力酒店晚数准确累加 + P0-04严防翻倍 + 清单住宿行零多余右括号', () => {
  // 1) 混编接力酒店（P1 回归）：1 州级(650) + 1 科级(450) 海口 12 月 4 晚（12-07~12-11）
  //    酒店A（12-09~12-11，2晚）+ 酒店B（不同酒店，无入离店日期，2晚）→ 有效住宿晚数 = 4，总限额 = (650+450)×4 = 4400 元
  const relayState = {
    travelers: '测试甲(州级)',
    companions: '测试乙(科级)',
    purpose: '跨省专项调研',
    level: 'section',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-11',
    fillDate: '2026-12-11',
    legs: [
      { id: 'l1', mode: 'plane', date: '2026-12-07', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 700 },
      { id: 'l2', mode: 'plane', date: '2026-12-11', from: '海口', to: '贵阳', seatClass: '经济舱', amount: 680 },
    ],
    lodging: [
      { id: 'ha', hotel: '海口秀英云海大酒店有限公司', checkIn: '2026-12-09', checkOut: '2026-12-11', nights: 2, amount: 2100 },
      { id: 'hb', hotel: '海口美兰清风宾馆', checkIn: '', checkOut: '', nights: 2, amount: 2050 },
    ],
    misc: [],
    files: [],
  };
  const relay = compute(relayState);
  assert.equal(relay.lodgingNights, 4, '不同酒店接力入住应累计为 4 晚');
  assert.equal(relay.lodgingLimit, 4400, '1州级+1科级海口12月旺季4晚限额应为 (650+450)*4 = 4400 元');
  assert.equal(relay.lodgingClaim, 4150, '4150 <= 4400 应全额实报');
  assert.deepEqual(relay.lodgingDetails[1]?.assignedDates, ['2026-12-07', '2026-12-08'], '无日期接力酒店B应分配剩余空档 12-07/12-08');

  // 2) 多人双酒店各自双票：2 人 4 晚行程，酒店 A 两张 2 晚票 + 酒店 B 两张 2 晚票 → 酒店 A 去重 2 晚 + 酒店 B 去重 2 晚 = 合计 4 晚
  const dualEach = compute({
    travelers: '测试甲(州级) 测试乙(科级)',
    purpose: '学术交流',
    level: 'section',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-11',
    fillDate: '2026-12-11',
    legs: [{ id: 'l1', mode: 'plane', date: '2026-12-07', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 700 }],
    lodging: [
      { id: 'a1', hotel: '海口云海大酒店有限公司', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
      { id: 'a2', hotel: '海口云海大酒店分店', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
      { id: 'b1', hotel: '代订房费-海口清风宾馆', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
      { id: 'b2', hotel: '海口清风宾馆有限公司', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(dualEach.lodgingNights, 4, '双酒店各自双票：A组去重2晚 + B组去重2晚 = 4晚');
  assert.equal(dualEach.lodgingLimit, 4400);
  assert.equal(dualEach.lodgingClaim, 4000);

  // 3) P0-04 严防回退：2 人 4 晚行程，同一家酒店开出两张无日期 2 晚票 → 仍严格去重为 2 晚，绝不膨胀成 4 晚
  const sameHotelTwo = compute({
    travelers: '测试甲(州级) 测试乙(科级)',
    purpose: '公务调研',
    level: 'section',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-11',
    fillDate: '2026-12-11',
    legs: [{ id: 'l1', mode: 'plane', date: '2026-12-07', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 700 }],
    lodging: [
      { id: 's1', hotel: '海口云海大酒店有限公司', checkIn: '', checkOut: '', nights: 2, amount: 1200 },
      { id: 's2', hotel: '海口云海大酒店（一店）', checkIn: '', checkOut: '', nights: 2, amount: 1200 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(sameHotelTwo.lodgingNights, 2, '同酒店两张无日期2晚票严禁膨胀为4晚');
  assert.equal(sameHotelTwo.lodgingLimit, 2200, '按2晚核算限额 (650+450)*2 = 2200 元');
  assert.equal(sameHotelTwo.lodgingClaim, 2200);

  // 3b) 2 人 2 晚行程无论几家酒店均严格封顶 2 晚
  const capTwoNights = compute({
    travelers: '测试甲(州级) 测试乙(科级)',
    purpose: '短期出差',
    level: 'section',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-09',
    fillDate: '2026-12-09',
    legs: [{ id: 'l1', mode: 'plane', date: '2026-12-07', from: '贵阳', to: '海口', seatClass: '经济舱', amount: 700 }],
    lodging: [
      { id: 'c1', hotel: '海口云海大酒店', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
      { id: 'c2', hotel: '海口清风宾馆', checkIn: '', checkOut: '', nights: 2, amount: 1000 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(capTwoNights.lodgingNights, 2, '2晚行程无论几家酒店严格封顶2晚');
  assert.equal(capTwoNights.lodgingLimit, 2200);

  // 4) 清单括号格式校验：《差旅费报销清单》住宿行 basis 及最终渲染 HTML 不含重复右括号 “））” 或 “))”
  const lodgingItems = relay.items.filter((i) => i.group === '住宿费');
  assert.equal(lodgingItems.length, 2);
  for (const it of lodgingItems) {
    assert.ok(!/[）)]{2}/.test(it.name), `住宿清单名称不应出现多余右括号: ${it.name}`);
    assert.ok(!/[）)]{2}/.test(it.basis), `住宿清单依据不应出现多余右括号: ${it.basis}`);
  }
  const listRendered = listForm(relayState);
  const listBody = listRendered.body || '';
  assert.ok(!listBody.includes('））') && !listBody.includes('))'), '《差旅费报销清单》HTML 不应包含 “））” 或 “))”');
});
