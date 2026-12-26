import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, parseTravelers, extractAutoPeople } from '../src/compute.js';
import { approvalForm, detailForm } from '../src/forms.js';
import { extractTrain } from '../src/parse.js';

function sumDetailColumns(detailResult) {
  const html = (detailResult.bodies || []).join('\n');
  const rowRe = /<tr class="dr"[^>]*>([\s\S]*?)<\/tr>/g;
  let mealSumCents = 0;
  let mealDaysSum = 0;
  let miscSumCents = 0;
  let rowCount = 0;
  for (const m of html.matchAll(rowRe)) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].trim());
    // 17 个 td（第 8 个是 colspan="2"，因此索引：11=住勤费日数, 12=起止说明, 13=住勤费金额, 14=宿费, 15=杂费项, 16=杂费金额）
    if (cells.length !== 17) continue;
    rowCount += 1;
    const pdTxt = cells[11].replace(/<[^>]+>/g, '').trim();
    const mealTxt = cells[13].replace(/<[^>]+>/g, '').trim();
    const miscTxt = cells[16].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
    if (pdTxt) mealDaysSum = Math.round((mealDaysSum + Number(pdTxt)) * 100) / 100;
    if (mealTxt) mealSumCents += Math.round(Number(mealTxt) * 100);
    if (miscTxt) {
      for (const line of miscTxt.split('\n')) {
        const v = Number(line.trim());
        if (Number.isFinite(v) && v > 0) miscSumCents += Math.round(v * 100);
      }
    }
  }
  return { rowCount, mealSumCents, mealDaysSum, miscSumCents };
}

test('batch8.preApproval: 仅含通知无车票时事前审批单放行且标题锁定不变，全套报销仍阻断', () => {
  const state = {
    travelers: '王老师',
    purpose: '参加全省职业教育教改专题培训',
    basisDoc: '关于举办专题培训班的通知',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-11-20',
    end: '2026-11-22',
    fillDate: '2026-11-18',
    plannedModes: ['train'],
    legs: [],
    lodging: [],
    misc: [],
    files: [
      { id: 'f_doc', kind: 'doc', name: '培训通知.docx', status: 'done', data: { title: '关于举办专题培训班的通知' } },
    ],
  };

  const c = compute(state);
  assert.equal(c.canExportApproval, true, '事前仅有通知与基本信息时审批单必须放行');
  assert.equal(c.approvalBlockingErrors.length, 0);
  assert.equal(c.canExport, false, '无费用票据时全套报销单仍必须阻断');

  const appDoc = approvalForm(state);
  const appHtml = (appDoc.bodies || []).join('\n');
  assert.ok(
    appHtml.includes('黔东南州州级党政机关国内公务差旅审批单'),
    '红线：《出差审批单》标题必须固定为“黔东南州州级党政机关国内公务差旅审批单”'
  );
  assert.ok(appHtml.includes('<span class="box">√</span>'), '无车票时 plannedModes 应勾选预计交通方式');

  // 缺少必填目的地时审批单也必须阻断
  const bad = compute({ ...state, destination: '' });
  assert.equal(bad.canExportApproval, false);
});

test('batch8.studentsRole: 师生同行住宿按全体人头核限额，包干补助仅按教职工计发且铁路学生票自动分流', () => {
  // 1) 括号标记 (学生) 写法
  const parsed = parseTravelers('王老师, 李小华(学生), 赵敏(学生)', 'lecturer');
  assert.deepEqual(
    parsed.map((x) => [x.name, x.role || 'staff', x.level]),
    [
      ['王老师', 'staff', 'county'],
      ['李小华', 'student', 'county'],
      ['赵敏', 'student', 'county'],
    ]
  );

  // 2) 贵阳 3 天 2 晚：1 教师 + 2 学生 → 住宿限额 370×3×2 = 2220；伙食+市内交通仅按 1 教师 = (100+80)×3 = 540
  const state = {
    travelers: '王老师',
    companions: '李小华(学生), 赵敏(学生)',
    purpose: '带队参加省级技能大赛',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-11-10',
    end: '2026-11-12',
    fillDate: '2026-11-12',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-11-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', passenger: '王老师', amount: 63 },
      { id: 'l2', mode: 'train', date: '2026-11-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', passenger: '李小华', isStudent: true, amount: 47.5 },
      { id: 'l3', mode: 'train', date: '2026-11-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', passenger: '赵敏', isStudent: true, amount: 47.5 },
    ],
    lodging: [
      { id: 'h1', hotel: '贵阳南明示例酒店', checkIn: '2026-11-10', checkOut: '2026-11-12', nights: 2, amount: 2100 },
    ],
    misc: [],
    files: [],
  };
  const c = compute(state);
  assert.equal(c.n, 3);
  assert.equal(c.staffCount, 1);
  assert.equal(c.studentCount, 2);
  assert.equal(c.lodgingLimit, 2220, '住宿限额按 3 人×370×2晚 = 2220 核定');
  assert.equal(c.lodgingClaim, 2100);
  assert.equal(c.meal, 300, '伙食补助仅按 1 名教师×100×3天 = 300');
  assert.equal(c.transit, 240, '市内交通仅按 1 名教师×80×3天 = 240');
  assert.equal(c.meal + c.transit, 540);

  // 明细表核验：每日「住勤费·日数」= 1（绝不是 3！），且逐日加总严格等于 300.00 / 240.00
  const det = detailForm(state);
  const sums = sumDetailColumns(det);
  assert.equal(sums.mealDaysSum, 3, '3天×1名教职工，住勤费日数之和应为 3，绝不能把学生算进日数');
  assert.equal(sums.mealSumCents, 30000);
  assert.equal(sums.miscSumCents, 24000);

  // 独立 state.students 字段与铁路学生优惠票自动识别分流
  const stuTicket = extractTrain('电子客票 购买方名称: 黔东南理工职业学院 凯里南站 G2986 贵阳北站 2026年11月10日 08:30开 二等座 学生优惠 票价 ¥47.50 乘车人: 李小华');
  const staffTicket = extractTrain('电子客票 购买方名称: 黔东南理工职业学院 凯里南站 G2986 贵阳北站 2026年11月10日 08:30开 二等座 票价 ¥63.00 乘车人: 王老师');
  assert.equal(stuTicket.isStudent, true, '应准确识别铁路学生优惠票');
  assert.equal(staffTicket.isStudent, false, '购买方含“学院”绝不应误判教职工票为学生票');
  const autoPeople = extractAutoPeople([], [
    { id: 'f1', kind: 'train', data: staffTicket },
    { id: 'f2', kind: 'train', data: stuTicket },
  ]);
  assert.deepEqual(autoPeople.staff, ['王老师']);
  assert.deepEqual(autoPeople.students, ['李小华']);
});

test('batch8.boardMode: 会议食宿三态（meal-only 仅包伙食不误砍 4 晚住宿，full 含住宿发票提醒核对）', () => {
  const base = {
    travelers: '张老师',
    purpose: '参加学术年会',
    level: 'professor',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-14', // 5天4晚
    fillDate: '2026-10-14',
    legs: [{ id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', amount: 63 }],
    lodging: [{ id: 'h1', hotel: '贵阳观山湖示例酒店', checkIn: '2026-10-10', checkOut: '2026-10-14', nights: 4, amount: 1400 }],
    misc: [],
    files: [],
  };

  // 1) meal-only：5 天行程伙食按往返 2 天封顶，4 晚住宿正常按 4×370=1480 核报且无免费包食宿警告
  const mealOnly = compute({ ...base, boardMode: 'meal-only' });
  assert.equal(mealOnly.boardMode, 'meal-only');
  assert.equal(mealOnly.mealDays, 2);
  assert.equal(mealOnly.meal, 200);
  assert.equal(mealOnly.lodgingLimit, 1480);
  assert.equal(mealOnly.lodgingClaim, 1400);
  assert.ok(!mealOnly.warnings.some((w) => /举办方免费包食宿.*住宿发票/.test(w.msg)));

  // 2) full：同样按往返 2 天封顶，并提醒核对会议期间住宿发票是否为在途住宿
  const fullBoard = compute({ ...base, boardMode: 'full' });
  assert.equal(fullBoard.boardMode, 'full');
  assert.equal(fullBoard.mealDays, 2);
  assert.ok(fullBoard.warnings.some((w) => w.level === 'warn' && /免费包食宿/.test(w.msg)));
});

test('batch8.detailMathIdentity: 非整数天数与自定义人天数下《报销明细表》逐日住勤费与杂费严格平账', () => {
  const scenarios = [
    { name: '单人小数1.5天', travelers: '张老师', students: '', mealDays: 1.5, transitDays: 1.5, mealPersonDays: null, transitPersonDays: null },
    { name: '双人手动3.5人天', travelers: '张老师, 李老师', students: '', mealDays: null, transitDays: null, mealPersonDays: 3.5, transitPersonDays: 2.5 },
    { name: '1师2生默认补助', travelers: '张老师', students: '生甲, 生乙', mealDays: null, transitDays: null, mealPersonDays: null, transitPersonDays: null },
    { name: '1师2生手动追加学生补助4.5人天', travelers: '张老师', students: '生甲, 生乙', mealDays: null, transitDays: null, mealPersonDays: 4.5, transitPersonDays: 3 },
  ];

  for (const sc of scenarios) {
    const st = {
      travelers: sc.travelers,
      students: sc.students,
      purpose: '专项调研',
      level: 'section',
      destination: '贵州省贵阳市',
      start: '2026-10-10',
      end: '2026-10-12', // 3天2晚
      fillDate: '2026-10-12',
      mealDays: sc.mealDays,
      transitDays: sc.transitDays,
      mealPersonDays: sc.mealPersonDays,
      transitPersonDays: sc.transitPersonDays,
      legs: [{ id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', amount: 63 }],
      lodging: [{ id: 'h1', hotel: '贵阳南明酒店', checkIn: '2026-10-10', checkOut: '2026-10-12', nights: 2, amount: 700 }],
      misc: [{ id: 'm1', item: '资料费', date: '2026-10-11', amount: 50 }],
      files: [],
    };
    const c = compute(st);
    const det = detailForm(st);
    const sums = sumDetailColumns(det);
    assert.equal(sums.mealSumCents, c.mealCents, `[${sc.name}] 逐日住勤费金额之和(${sums.mealSumCents}) 必须 100% 等于小计 c.mealCents(${c.mealCents})`);
    assert.equal(sums.mealDaysSum, c.mealPersonDays, `[${sc.name}] 逐日住勤费日数之和(${sums.mealDaysSum}) 必须 100% 等于 c.mealPersonDays(${c.mealPersonDays})`);
    assert.equal(sums.miscSumCents, c.miscTotalCents + c.transitCents, `[${sc.name}] 逐日杂费(含市内交通)之和必须 100% 等于小计 miscAllCents`);
  }
});
