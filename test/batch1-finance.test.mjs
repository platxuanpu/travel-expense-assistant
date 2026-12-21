import test from 'node:test';
import assert from 'node:assert/strict';

import {
  toCents,
  fromCents,
  round2,
  allocateCents,
  parseTravelers,
  matchTravelerByPassenger,
  compute,
} from '../src/compute.js';
import { rmbUpper } from '../src/forms.js';

// ============================================================
// 第一批回归测试：整数分精度、rmbUpper 边界、多人住宿限额、职级解析与乘车人绑定、先勾包食宿后导票
// ============================================================

test('batch1.cents: 整数分转换、IEEE-754 舍入精度与末项配平分摊', () => {
  assert.equal(toCents(1.005), 101);
  assert.equal(round2(1.005), 1.01);
  assert.equal(toCents(35.855), 3586);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(toCents(0), 0);
  assert.equal(toCents(null), 0);
  assert.equal(toCents(undefined), 0);
  assert.equal(toCents('123.45'), 12345);
  assert.equal(fromCents(toCents(999.99)), 999.99);

  // 100 分均分 3 份 -> [33, 33, 34]，严格等于 100
  const s3 = allocateCents(100, [1, 1, 1]);
  assert.deepEqual(s3, [33, 33, 34]);
  assert.equal(s3.reduce((a, b) => a + b, 0), 100);

  // 1480 元按 [900, 900] 分摊
  const s2 = allocateCents(148000, [90000, 90000]);
  assert.deepEqual(s2, [74000, 74000]);

  // 1000 分按 [1, 2, 3] 不整除分摊，末项严格配平
  const sw = allocateCents(1000, [1, 2, 3]);
  assert.equal(sw.reduce((a, b) => a + b, 0), 1000);
  assert.deepEqual(allocateCents(500, []), []);
  assert.deepEqual(allocateCents(500, [10]), [500]);
  assert.deepEqual(allocateCents(500, [0, 0]), [0, 0]);
});

test('batch1.rmbUpper: 30+ 边界测试（角整、万/千万补零、<1元规范、亿级跨零）', () => {
  const cases = [
    [0, '零元整'],
    [-50, '零元整'],
    [0.01, '壹分'],
    [0.05, '伍分'],
    [0.1, '壹角整'],
    [0.3, '叁角整'],
    [0.5, '伍角整'],
    [0.35, '叁角伍分'],
    [0.99, '玖角玖分'],
    [1, '壹元整'],
    [1.05, '壹元零伍分'],
    [1.1, '壹元壹角整'],
    [1.15, '壹元壹角伍分'],
    [10, '壹拾元整'],
    [10.05, '壹拾元零伍分'],
    [10.5, '壹拾元伍角整'],
    [100.05, '壹佰元零伍分'],
    [1000.05, '壹仟元零伍分'],
    [1347, '壹仟叁佰肆拾柒元整'],
    [4269.3, '肆仟贰佰陆拾玖元叁角整'],
    [4269.35, '肆仟贰佰陆拾玖元叁角伍分'],
    [10000, '壹万元整'],
    [10005, '壹万零伍元整'],
    [10050, '壹万零伍拾元整'],
    [10500, '壹万零伍佰元整'],
    [11000, '壹万壹仟元整'],
    [15200, '壹万伍仟贰佰元整'],
    [100000, '壹拾万元整'],
    [100500, '壹拾万零伍佰元整'],
    [105000, '壹拾万伍仟元整'],
    [1000500, '壹佰万零伍佰元整'],
    [10000500, '壹仟万零伍佰元整'],
    [12345678.9, '壹仟贰佰叁拾肆万伍仟陆佰柒拾捌元玖角整'],
    [9999999.99, '玖佰玖拾玖万玖仟玖佰玖拾玖元玖角玖分'],
    [100000000, '壹亿元整'],
    [100000005, '壹亿零伍元整'],
    [100100005, '壹亿零壹拾万零伍元整'],
    [105000000, '壹亿零伍佰万元整'],
    [105000500, '壹亿零伍佰万零伍佰元整'],
    [1000000000.05, '壹拾亿元零伍分'],
  ];
  for (const [val, expected] of cases) {
    assert.equal(rmbUpper(val), expected, `rmbUpper(${val}) 应为 ${expected}`);
  }
});

test('batch1.lodgingLimit: P0-04 多人分票/合开间夜/单人多城/重叠区间去重/长差旅不误杀', () => {
  // 1) 2 人同行住贵阳 2 晚，每人各开 1 张 2 晚 900 元发票（合计 1800），真实限额 370*2*2=1480（非 2960！）
  const twoSeparate = compute({
    travelers: '王某, 李某',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-09-10',
    end: '2026-09-12',
    legs: [
      { id: 'l1', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
      { id: 'l2', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
    ],
    lodging: [
      { id: 'h1', hotel: '贵阳A酒店', nights: 2, checkIn: '2026-09-10', checkOut: '2026-09-12', amount: 900 },
      { id: 'h2', hotel: '贵阳A酒店', nights: 2, checkIn: '2026-09-10', checkOut: '2026-09-12', amount: 900 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(twoSeparate.lodgingLimit, 1480);
  assert.equal(twoSeparate.lodgingClaim, 1480);
  assert.deepEqual(twoSeparate.lodgingClaims, [740, 740]);
  assert.equal(twoSeparate.lodgingNights, 2);

  // 2) 3 人同行住贵阳 2 晚，合开 1 张“6 间夜”2500 元发票，真实限额 370*3*2=2220（非 6660！）
  const combinedRoomNights = compute({
    travelers: '张三, 李四, 王五',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-09-10',
    end: '2026-09-12',
    legs: [
      { id: 'l1', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
      { id: 'l2', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
      { id: 'l3', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
    ],
    lodging: [{ id: 'h1', hotel: '贵阳大酒店', nights: 6, amount: 2500 }],
    misc: [],
    files: [],
  });
  assert.equal(combinedRoomNights.lodgingLimit, 2220);
  assert.equal(combinedRoomNights.lodgingClaim, 2220);
  assert.equal(combinedRoomNights.lodgingNights, 2);

  // 3) 4 人长差旅（4 晚），无 checkIn 各开 1 张 2 晚 900 元（疑似并行住宿），按单张最大晚数去重封顶为 2 晚=2960，并提示补填日期
  const fourNoDate = compute({
    travelers: '甲 乙 丙 丁',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-09-10',
    end: '2026-09-14',
    legs: [],
    lodging: [
      { id: 'h1', nights: 2, amount: 900 },
      { id: 'h2', nights: 2, amount: 900 },
      { id: 'h3', nights: 2, amount: 900 },
      { id: 'h4', nights: 2, amount: 900 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(fourNoDate.lodgingLimit, 2960);
  assert.equal(fourNoDate.lodgingClaim, 2960);
  assert.ok(fourNoDate.warnings.some((w) => /未填入住日期/.test(w.msg)));

  // 4) 2 人多城连住（带 checkIn）：北京 09-01~09-03（2晚）各开 1 张 + 贵阳 09-03~09-05（2晚）各开 1 张
  const twoMultiCity = compute({
    travelers: '张领导(州级) 李老师(县级)',
    level: 'county',
    destination: '北京市',
    start: '2026-09-01',
    end: '2026-09-05',
    legs: [],
    lodging: [
      { id: 'h1', city: '北京', checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, amount: 1200 },
      { id: 'h2', city: '北京', checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, amount: 1200 },
      { id: 'h3', city: '贵阳', checkIn: '2026-09-03', checkOut: '2026-09-05', nights: 2, amount: 800 },
      { id: 'h4', city: '贵阳', checkIn: '2026-09-03', checkOut: '2026-09-05', nights: 2, amount: 800 },
    ],
    misc: [],
    files: [],
  });
  // 北京: (650+500)*2=2300 (实花2400 -> 实报2300); 贵阳: (470+370)*2=1680 (实花1600 -> 实报1600)
  assert.equal(twoMultiCity.isMultiCityLodging, true);
  assert.equal(twoMultiCity.lodgingLimit, 3980);
  assert.equal(twoMultiCity.lodgingClaim, 3900);
  assert.deepEqual(twoMultiCity.lodgingClaims, [1150, 1150, 800, 800]);

  // 5) 多城日期重叠封顶：1 人 2 晚行程，北京和贵阳都填 09-01~09-03 -> 总去重晚数不得超过 2
  const overlapMulti = compute({
    travelers: '张三',
    level: 'county',
    destination: '北京市',
    start: '2026-09-01',
    end: '2026-09-03',
    legs: [],
    lodging: [
      { id: 'h1', city: '北京', checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, amount: 1000 },
      { id: 'h2', city: '贵阳', checkIn: '2026-09-01', checkOut: '2026-09-03', nights: 2, amount: 700 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(overlapMulti.lodgingNights, 2);
  assert.equal(overlapMulti.lodgingLimit, 1000);
  assert.equal(overlapMulti.lodgingClaim, 1000);

  // 6) 单人正常 15 天长差旅（14 晚）不误杀
  const longTrip = compute({
    travelers: '李明',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-01',
    end: '2026-10-15',
    legs: [],
    lodging: [{ id: 'h1', nights: 14, amount: 5000 }],
    misc: [],
    files: [],
  });
  assert.equal(longTrip.lodgingNights, 14);
  assert.equal(longTrip.lodgingLimit, 5180);
  assert.equal(longTrip.lodgingClaim, 5000);

  // 7) 单人同城多张无重叠续住发票（带 checkIn）按并集累加
  const sequentialSameCity = compute({
    travelers: '李明',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-01',
    end: '2026-10-05',
    legs: [],
    lodging: [
      { id: 'h1', checkIn: '2026-10-01', checkOut: '2026-10-03', nights: 2, amount: 700 },
      { id: 'h2', checkIn: '2026-10-03', checkOut: '2026-10-05', nights: 2, amount: 700 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(sequentialSameCity.lodgingNights, 4);
  assert.equal(sequentialSameCity.lodgingLimit, 1480);
  assert.equal(sequentialSameCity.lodgingClaim, 1400);

  // 8) 午休房按单晚限额一半向下取整
  const siesta = compute({
    travelers: '李明',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-01',
    end: '2026-10-01',
    legs: [],
    lodging: [{ id: 'h1', nights: 1, amount: 200 }],
    misc: [],
    files: [],
  });
  assert.equal(siesta.isSiesta, true);
  assert.equal(siesta.lodgingLimit, 185);
  assert.equal(siesta.lodgingClaim, 185);
});

test('batch1.travelers: 空格括号多人切分、高校职称别名归一与乘车人职级绑定防越权', () => {
  // 空格分隔带括号多人（原 P0-07 Bug）
  const p1 = parseTravelers('王某(州级) 李某(县级)', 'county');
  assert.deepEqual(p1.map((x) => [x.name, x.level]), [['王某', 'prefecture'], ['李某', 'county']]);

  // 全角括号 + 逗号/分号混排 + 高校常见职务/职称（按学院财务处确认口径：正县级单位校领导/副院长及全部职称归入县级及以下）
  const p2 = parseTravelers('王某（正厅级），张某（副州级）；陈某（副院长）、李某（二级教授）、赵某（处长） 钱某（副教授） 孙某（讲师） 周某（科员）', 'county');
  assert.deepEqual(
    p2.map((x) => [x.name, x.level]),
    [
      ['王某', 'prefecture'],
      ['张某', 'prefecture'],
      ['陈某', 'county'],
      ['李某', 'county'],
      ['赵某', 'county'],
      ['钱某', 'county'],
      ['孙某', 'county'],
      ['周某', 'county'],
    ]
  );

  // 脱敏姓名匹配
  const matched = matchTravelerByPassenger('李*', [{ name: '李小明', level: 'county' }, { name: '王院长', level: 'prefecture' }]);
  assert.equal(matched?.name, '李小明');
  assert.equal(matchTravelerByPassenger('王*', [{ name: '王甲', level: 'county' }, { name: '王乙', level: 'prefecture' }]), null);

  // 1 位厅级领导 + 1 位普通教师合单：教师乘一等座必须被阻断！
  const blockedTeacher = compute({
    travelers: '王院长(州级) 李老师(县级)',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-12',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '一等座', passenger: '王院长', amount: 100 },
      { id: 'l2', mode: 'train', date: '2026-10-10', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '一等座', passenger: '李老师', amount: 100 },
    ],
    lodging: [],
    misc: [],
    files: [],
  });
  assert.equal(blockedTeacher.primaryLevel, 'prefecture');
  assert.equal(blockedTeacher.legClaims.l1.overClass, false, '厅级领导乘一等座合规');
  assert.equal(blockedTeacher.legClaims.l2.overClass, true, '普通教师乘一等座必须判定超标');
  assert.equal(blockedTeacher.canExport, false, '未核定超席别必须阻断出单');

  // 未关联乘车人的合单高席别票据必须发出提醒
  const unmatchedMixed = compute({
    travelers: '王院长(州级) 李老师(县级)',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-12',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '一等座', amount: 100 },
    ],
    lodging: [],
    misc: [],
    files: [],
  });
  assert.equal(unmatchedMixed.legClaims.l1.ambiguousMixedClass, true);
  assert.ok(unmatchedMixed.warnings.some((w) => /未能匹配乘车人/.test(w.msg)));
});

test('batch1.meetingFullBoard: P1-02 先勾选“包食宿”再导票，纯函数内实时按往返 2 天封顶', () => {
  const base = {
    travelers: '张三',
    level: 'county',
    destination: '北京市',
    start: '2026-11-01',
    end: '2026-11-05',
    meetingFullBoard: true,
    mealDays: null,
    transitDays: null,
    legs: [{ id: 'l1', mode: 'plane', date: '2026-11-01', from: '贵阳', to: '北京', amount: 1000, fee: 100 }],
    lodging: [],
    misc: [],
    files: [],
  };
  const c5 = compute(base);
  assert.equal(c5.days, 5);
  assert.equal(c5.mealDays, 2);
  assert.equal(c5.transitDays, 2);
  assert.equal(c5.meal, 200);
  assert.equal(c5.transit, 160);

  // 1 天往返封顶为 1 天
  const c1 = compute({ ...base, end: '2026-11-01' });
  assert.equal(c1.mealDays, 1);
  assert.equal(c1.transitDays, 1);

  // 手动填写覆盖值时以用户填写为准
  const cOverride = compute({ ...base, mealDays: 3, transitDays: 4 });
  assert.equal(cOverride.mealDays, 3);
  assert.equal(cOverride.transitDays, 4);

  // 与回家省亲叠加扣除
  const cHome = compute({ ...base, homeVisitDays: 1 });
  assert.equal(cHome.mealDays, 1);
  assert.equal(cHome.transitDays, 1);

  // 清单分项之和 === total（整数分严格平账）
  assert.equal(c5.items.reduce((a, x) => a + toCents(x.amount), 0), c5.totalCents);
});
