import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { analyzeText, classify, extractPlane } from '../src/parse.js';
import { compute } from '../src/compute.js';
import { approvalForm, detailForm, pasteForm, listForm } from '../src/forms.js';
import { RULES, normalizeLevelTier, levelLabel } from '../src/rules.js';

// ============================================================
// 第五批回归测试：
// 1. 红章遮挡数电航空行程单 OCR 脏文本 + 保险费:0.00 防误杀 + 填开日期隔离
// 2. 住宿票变体防掉杂费 + 含早餐不误判餐饮 + 防误触午休房半价限额
// 3. 46号文职级与高校专业技术职称统一映射 + 省亲条款第9页溯源
// 4. 审批单/报销明细表/粘贴单框线、黑体标题、纯姓名、纯张数、经领人盖章两行
// 5. 左侧必填项视觉提醒与打印 100% 满幅/默认值工程检查
// ============================================================

test('batch5.plane.ocr: 红章遮挡数电航空行程单 OCR 脏文本、保险费:0.00、填开日期隔离与车船费/起止地点落地', () => {
  // 抽象自真实纯图片数电航空行程单的脱敏 OCR 脏文本（标题“航空”被红章吞掉、小数点带空格、保险费0.00、日期OCR错字）
  const dirtyGo = `
    本 电子 发 票 头 守 运 输 韦 淮 阁 票 行程 单 )
    国内 国际 标识 : 国内 开票 状 态 : 正常
    发票 号 码 : 26468880211101120991
    张 明 110101********0001 不 得 自愿 签 转 PBC1
    自 : 贵阳 龙洞 堡 海南 航空 V 经 济 舱 |2026 年 12 月 o7 晶 V560PBC1
    怪 : 海口 美 兰
    际 价 歇 油 附加 费 异 值 税 税率 赠 值 税 额 其 他 税 费 合计
    CNY 513. 76 CNY 137. 61 9% CNY 58. 63 CNY 50. 00 CNY 0. 00 CNY 760. 00
    电子 客票 号 码 : 8809206810991 保险费 : 0.00
    销售 网 点 代号 : PEK950/08328121 填 开 单位 : 北京 示例 信息 技术 有 限 公 司 填 开 日 期 : 2026 年 12 月 13 日
    购买 方 名 称 : 黔 东南 理工 职业 学 院
  `;
  const rGo = analyzeText(dirtyGo, '2026-12-07 贵阳-海口-示例-机票电子行程单-760.00.pdf');
  assert.equal(rGo.kind, 'plane', '红章吞掉“航空”且含保险费0.00的行程单必须准确识别为 plane');
  assert.equal(rGo.data.date, '2026-12-07', '必须容错 2026年12月o7晶，绝不能误取填开日期 2026-12-13');
  assert.equal(rGo.data.invoiceDate, '2026-12-13');
  assert.equal(rGo.data.from, '贵阳');
  assert.equal(rGo.data.to, '海口');
  assert.equal(rGo.data.amount + (rGo.data.fee || 0), 760);

  // 返程票：极小字号乘机日期完全识糊为乱码、经济舱识为经济验、航司名也被吞掉，依赖行程单特征+文件名兜底日期
  const dirtyBack = `
    本 电子 发 票 〈 诛 宇 运输 中 村 效 票 行程 单 )
    国内 国际 标识 : 国内 开票 状 态 : 正 党
    发票 号 码 : 26128826211101120992
    张 明 110101********0001 不 得 自愿 签 转
    自 : 海口 美 兰 天 津 航 空 U 经 济 验 |aswazann
    至 : 贵阳 龙洞 堡
    CNY 339. 45 CNY 137. 61 9% CNY 42. 94 CNY 50. 00 CNY 0. 00 CNY 570. 00
    电子 客票 号 码 : 8269206858992 保险费 : 0.00
    销售 网 点 代号 : PEK950/08328121 填 开 单位 : 北京 示例 商旅 服务 有 限 公 司 填 开 日 期 : 2026 年 12 月 13 日
  `;
  const rBack = analyzeText(dirtyBack, '2026-12-11 海口-贵阳-示例-机票电子行程单-570.00.pdf');
  assert.equal(rBack.kind, 'plane', '返程脏 OCR 行程单必须准确识别为 plane');
  assert.equal(rBack.data.date, '2026-12-11', 'OCR 识糊乘机日期时应安全回退文件名日期而非填开日期 2026-12-13');
  assert.equal(rBack.data.from, '海口美兰');
  assert.equal(rBack.data.to, '贵阳龙洞堡');
  assert.equal(rBack.data.amount + (rBack.data.fee || 0), 570);

  // 小数点空格带角分金额不能截断（如 CNY 513. 76）
  const centsPlane = extractPlane('电子发票(航空运输电子客票行程单) 自: 贵阳龙洞堡 至: 海口美兰 2026年12月07日 合计 CNY 513. 76');
  assert.equal(centsPlane.amount, 513.76, 'OCR 小数点后空格金额 513. 76 必须完整保留角分');

  // 独立正金额交通意外保险单仍必须拦截为 non-reimbursable
  const realIns = classify('电子发票 发票号码: 26110000111122223333 *保险服务*航空意外伤害保险 保险费: 30.00 价税合计 ¥30.00', '航意险.pdf');
  assert.equal(realIns.kind, 'non-reimbursable');

  // 端到端验证：两张机票准确进入明细表车船费列与审批单/明细表起止地点
  const st = {
    travelers: '张明',
    level: 'lecturer',
    destination: '海南省海口市',
    purpose: '学术交流',
    start: '2026-12-07',
    end: '2026-12-11',
    fillDate: '2026-12-12',
    legs: [
      { id: 'l1', mode: 'plane', date: rGo.data.date, from: rGo.data.from, to: rGo.data.to, seatClass: rGo.data.seatClass, amount: rGo.data.amount, fee: rGo.data.fee || 0 },
      { id: 'l2', mode: 'plane', date: rBack.data.date, from: rBack.data.from, to: rBack.data.to, seatClass: rBack.data.seatClass, amount: rBack.data.amount, fee: rBack.data.fee || 0 },
    ],
    lodging: [{ id: 'h1', hotel: '海口美兰示例酒店', checkIn: '2026-12-07', checkOut: '2026-12-11', nights: 4, amount: 1720 }],
    misc: [],
    files: [],
  };
  const c = compute(st);
  assert.equal(c.transport, 1330);
  assert.equal(c.lodgingLimit, 1800, '海口12月旺季 4晚 × 450 = 1800');
  assert.equal(c.lodgingClaim, 1720, '1720 <= 1800 必须全额实报');

  const appr = approvalForm(st).bodies[0];
  assert.ok(appr.includes('贵阳→海口') && appr.includes('海口→贵阳'), '审批单必须准确写出机票往返起止地点');
  const det = detailForm(st).bodies[0];
  assert.ok(det.includes('760.00') && det.includes('570.00') && det.includes('1330.00'), '明细表车船费列与小计必须包含全部机票');
  assert.ok(det.includes('>贵阳<') && det.includes('>海口<'), '明细表起讫地点必须显示贵阳与海口');
});

test('batch5.lodging.antiMisc: 住宿票全变体防掉杂费/防误判餐饮 + 防误触午休房半价限额', () => {
  const cases = [
    ['电子发票 发票号码: 26460000111122223331 项目名称 *住宿\n服务* 住 宿 费 价税合计 ¥420.00', 'inv1.pdf'],
    ['增值税电子普通发票 发票号码: 26460000111122223332 项目名称 房费(含早餐) 销售方名称: 海口秀英示例宾馆 价税合计 ¥430.00', 'inv2.pdf'],
    ['电子发票 发票号码: 26460000111122223333 *现代服务*客房服务 价税合计 ¥380.00', 'inv3.pdf'],
    ['电子发票 发票号码: 26460000111122223334 *旅游服务*代订房 价税合计 ¥860.00', 'inv4.pdf'],
    ['电子发票 发票号码: 26460000111122223335 *酒店服务*标准间 价税合计 ¥410.00', 'inv5.pdf'],
    ['电子发票 发票号码: 26460000111122223336 销售方名称: 凯里市示例度假村民宿有限公司 合计 ¥300.00', 'inv6.pdf'],
    ['电子发票 发票号码: 26460000111122223337 销售方名称: 某市迎宾招待所 价税合计 ¥280.00', 'inv7.pdf'],
  ];
  for (const [txt, fn] of cases) {
    const res = classify(txt, fn);
    assert.equal(res.kind, 'lodging', `样本 ${fn} 必须识别为 lodging，实际为 ${res.kind}`);
  }

  // 纯餐饮发票（即便销方名含“大酒店”）仍应识别为 dining
  const realDining = classify('电子发票 发票号码: 26460000111122223338 *餐饮服务*餐费 销售方名称: 某某大酒店有限公司 价税合计 ¥260.00', 'meal.pdf');
  assert.equal(realDining.kind, 'dining', '带*餐饮服务*餐费的发票必须拦截为 dining');

  // 即使 start === end（例如仅导入住宿票尚未补行程日期），只要住宿票标注多晚，绝不得误触发午休房半价封顶！
  const noFalseSiesta = compute({
    travelers: '张明',
    level: 'professor',
    destination: '海南省',
    start: '2026-12-11',
    end: '2026-12-11',
    legs: [],
    lodging: [{ id: 'h1', hotel: '海口美兰示例酒店', city: '', checkIn: '2026-12-07', checkOut: '2026-12-11', nights: 4, amount: 1700 }],
    misc: [],
    files: [],
  });
  assert.equal(noFalseSiesta.isSiesta, false, '明确4晚住宿绝不能误判为午休房');
  assert.equal(noFalseSiesta.lodgingLimit, 1800, '应从酒店名自动定位海口12月旺季 4×450=1800');
  assert.equal(noFalseSiesta.lodgingClaim, 1700);
});

test('batch5.levels.46doc: 职级与高校职称严格按 46 号文及学院财务处口径映射 + 省亲条款第9页溯源', () => {
  for (const lv of ['section', 'county', 'professor', 'assoc_professor', 'lecturer']) {
    assert.equal(normalizeLevelTier(lv), 'county', `${lv} 必须映射至 46 号文县级及以下档`);
    assert.equal(levelLabel(lv), '县级及以下');
    const c = compute({
      travelers: '张明',
      level: lv,
      destination: '海南省海口市',
      start: '2026-12-07',
      end: '2026-12-09',
      legs: [],
      lodging: [{ id: 'h1', checkIn: '2026-12-07', checkOut: '2026-12-09', nights: 2, amount: 880 }],
      misc: [],
      files: [],
    });
    assert.equal(c.primaryLevel, 'county');
    assert.equal(c.nightly, 450);
    assert.equal(c.lodgingLimit, 900);
    assert.equal(c.lodgingClaim, 880);
  }
  assert.equal(normalizeLevelTier('prefecture'), 'prefecture');
  assert.equal(normalizeLevelTier('provincial'), 'provincial');
  assert.ok(RULES.homeVisit.includes('第三十一条') && RULES.homeVisit.includes('第9页'));
});

test('batch5.forms.layout: 审批单/报销明细表/粘贴单框线外移、黑体标题、纯姓名、纯张数与经领人盖章两行', () => {
  const st = {
    travelers: '张明',
    companions: '李华',
    level: 'professor',
    department: '信息工程系',
    purpose: '参加学术研讨会',
    destination: '海南省海口市',
    start: '2026-12-07',
    end: '2026-12-09',
    fillDate: '2026-12-10',
    pasteAmountMode: 'raw',
    legs: [{ id: 'l1', fileId: 'f1', mode: 'plane', date: '2026-12-07', from: '贵阳龙洞堡', to: '海口美兰', seatClass: '经济舱', amount: 760, fee: 0 }],
    lodging: [{ id: 'h1', fileId: 'f2', hotel: '海口示例酒店', checkIn: '2026-12-07', checkOut: '2026-12-09', nights: 2, amount: 2000 }], // 2人×2晚×450=1800，票面2000超标200
    misc: [],
    files: [
      { id: 'f1', name: 'p1.pdf', kind: 'plane', status: 'done' },
      { id: 'f2', name: 'h1.pdf', kind: 'lodging', status: 'done' },
    ],
  };

  // 1) 审批单：标题行与底部注行均在 <table> 之外，标题为黑体加粗，出差人员为纯姓名
  const appr = approvalForm(st).bodies[0];
  const apprTblStart = appr.indexOf('<table');
  const apprTblEnd = appr.lastIndexOf('</table>');
  assert.ok(appr.indexOf('黔东南州州级党政机关国内公务差旅审批单') < apprTblStart, '审批单标题必须在表格框线之外');
  assert.ok(appr.slice(0, apprTblStart).includes('SimHei') && appr.slice(0, apprTblStart).includes('font-weight:700'), '审批单标题必须为黑体加粗');
  assert.ok(appr.indexOf('注：报销时请提交此单') > apprTblEnd, '审批单底部注行必须在表格框线之外');
  assert.ok(appr.includes('<td class="lbl" rowspan="2">汽车</td>'), '审批单汽车单元格必须 rowspan="2" 以保证第5列（3.长途客车下方）右边框完整');
  assert.ok(appr.includes('<td class="lbl">出差人员</td><td colspan="4" class="fill">张明、李华</td>'), '审批单出差人员必须仅显示纯姓名');
  assert.ok(!appr.includes('信息工程系'), '审批单出差人员严禁拼接部门名');

  // 2) 明细表：标题与底行签字栏在 <table> 之外，标题黑体加粗，金额列居中，“经领人盖章”拆为2列(首列对齐宿费且左对齐)+下行同拆分
  const det = detailForm(st).bodies[0];
  const detTblStart = det.indexOf('<table');
  const detTblEnd = det.lastIndexOf('</table>');
  assert.ok(det.indexOf('旅差费报销明细表') < detTblStart, '明细表标题必须在表格框线之外');
  assert.ok(det.slice(0, detTblStart).includes('SimHei') && det.slice(0, detTblStart).includes('font-weight:700'), '明细表标题必须为黑体加粗');
  assert.ok(det.indexOf('主管：') > detTblEnd && det.indexOf('报销人：') > detTblEnd, '明细表最底行签字栏必须在表格框线之外');
  assert.ok(!det.includes('rowspan="2" class="lbl10">宿费'), '宿费表头不得 rowspan 合并，须拆分为两行');
  assert.ok(det.includes('<td class="lbl10">宿费</td><td colspan="2" class="lbl10">杂    费</td>') && det.includes('<td class="lbl10">金额</td><td class="lbl10"></td><td class="lbl10">项目</td>'), '宿费表头须拆为上行“宿费”、下行纯空白占位');
  assert.ok(!det.includes('fill right nw sm'), '明细表车船费/住勤费/宿费/杂费各列均应居中对齐而非右对齐');
  assert.ok(det.includes('text-align:left') && det.includes('>经领人盖章</td><td colspan="2"></td>'), '经领人盖章须左对齐置于第16列(与宿费对齐)且拆为2列');
  assert.ok(det.includes('4.补领现款币</span></div></td><td></td><td colspan="2"></td>'), '经领人盖章下一行同样拆分为2列(第16列+第17-18列)且四项旅费币均布拉宽间距');
  assert.ok(det.includes('共 <span class="fill">2</span>张'));

  // 3) 报销清单：出差人纯姓名
  const lst = listForm(st).bodies[0];
  assert.ok(lst.includes('出差人：张明、李华'));

  // 4) 粘贴单：纯张数无括号 + 切换 raw/claimed 口径金额准确切换
  const pasteRaw = pasteForm(st).bodies[0];
  assert.ok(pasteRaw.includes('<td class="k">原始单据张数</td><td class="v">2张</td>'), '粘贴单原始单据张数只显示纯数量和单位');
  assert.ok(pasteRaw.includes('2760.00 元'), '原票票面额口径应汇总 760 + 2000 = 2760.00');
  const pasteClaimed = pasteForm({ ...st, pasteAmountMode: 'claimed' }).bodies[0];
  assert.ok(pasteClaimed.includes('2560.00 元'), '实报凭证额口径应汇总 760 + 1800 = 2560.00');
});

test('batch5.ui.engineering: 职级分组、必填星号与高亮、省亲提示及缩放打印保护静态完整性', () => {
  const html = fs.readFileSync(path.resolve('src/index.html'), 'utf-8');
  const css = fs.readFileSync(path.resolve('src/styles.css'), 'utf-8');
  const appJs = fs.readFileSync(path.resolve('src/app.js'), 'utf-8');
  const mainJs = fs.readFileSync(path.resolve('electron/main.js'), 'utf-8');

  assert.ok(html.includes('optgroup label="行政 / 管理职级"'));
  assert.ok(html.includes('optgroup label="高校专业技术职称"'));
  assert.ok(
    html.indexOf('value="provincial"') < html.indexOf('value="prefecture"') &&
    html.indexOf('value="prefecture"') < html.indexOf('value="county"') &&
    html.indexOf('value="county"') < html.indexOf('value="section"'),
    '行政/管理职级下拉菜单必须从高到低排序（省级→州级→县级→科级及以下）'
  );
  assert.ok(html.includes('value="professor"') && html.includes('value="assoc_professor"') && html.includes('value="lecturer"'));
  assert.ok(html.includes('<span>省亲扣除</span>') && html.includes('<span class="unit-sfx">天</span>'), '省亲扣除标签精简且“天”字内置于文本框');
  assert.ok(html.includes('第三十一条') && html.includes('第 9 页'));
  assert.ok((html.match(/<i class="req">\*<\/i>/g) || []).length >= 7, '左侧必填字段标签须标注红色星号');
  assert.ok((html.match(/class="req-field"/g) || []).length >= 7, '左侧全部必填项文本框/选择框均须常驻淡红底色类 req-field');
  assert.ok(css.includes('.req-field') && css.includes('.field-req-empty'), 'CSS 须定义必填项淡红底色及空值高亮样式');
  assert.ok(appJs.includes("routeNameMode: 'city'") && appJs.includes("pasteAmountMode: 'raw'"));
  assert.ok(appJs.includes("classList.toggle('field-req-empty'"));
  assert.ok(mainJs.includes('transform:none!important'), '大窗 @media print 必须强制还原 100% 满幅输出');
});
