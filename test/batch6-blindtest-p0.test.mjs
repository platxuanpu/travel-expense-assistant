import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { normalizeText, classify, analyzeText, extractPlane, extractLodging } from '../src/parse.js';
import { compute, extractAutoTravelers, syncFolioDatesToLodging, inferAutoTripDates } from '../src/compute.js';
import { listForm } from '../src/forms.js';
import { searchLodgingStandards } from '../src/rules.js';

// ============================================================
// 第六批（第一批 P0 + P1-13）脱敏自动化回归测试
// 严禁出现任何真实测试票据的姓名、发票号、订单号或本机路径
// ============================================================

test('batch6.p0_1.folio: 酒店账单/水单归类为 lodging-folio 不重复计费 + 自动日期互补 + 双税票防重告警', () => {
  // 1) 无发票代码/号码的酒店账单/水单/预订单必须归类为 lodging-folio
  const folioSamples = [
    ['某某示例大酒店 宾客消费明细结算单 入住日期：2026-10-10 离店日期：2026-10-12 共2晚 房费合计 ¥680.00', 'hotel_folio.pdf'],
    ['海口美兰示例酒店 入住单 账单明细 2026-12-07至2026-12-10 共3晚 总计 1200.00元', '水单.pdf'],
    ['携程酒店预订单 预订确认单 示例宾馆 入住2026-08-05 离店2026-08-07 实付 ¥560.00', 'confirm.pdf'],
  ];
  for (const [txt, fn] of folioSamples) {
    const r = analyzeText(txt, fn);
    assert.equal(r.kind, 'lodging-folio', `样本 ${fn} 应归类为 lodging-folio，实际为 ${r.kind}`);
    assert.ok(r.data.checkIn && r.data.checkOut, 'lodging-folio 仍须抽取入离店日期供互补回填');
  }

  // 2) 带正规发票号码/电子发票抬头的住宿税票仍归类为 lodging
  const taxInv = analyzeText('电子发票（普通发票） 发票号码：26990000000000000001 项目名称 *住宿服务*住宿费 价税合计 ¥680.00 开票日期：2026年10月12日 销售方名称：示例大酒店有限公司', 'inv.pdf');
  assert.equal(taxInv.kind, 'lodging');
  assert.equal(taxInv.data.checkIn, '');

  // 3) 日期互补：folio 的入离店日期自动回填到缺日期的住宿税票
  const lodgingList = [{ id: 'h1', fileId: 'f_tax', hotel: '示例大酒店', checkIn: '', checkOut: '', nights: '', invoiceDate: '2026-10-12', amount: 680, city: '' }];
  const folioRes = analyzeText('示例大酒店 宾客消费明细结算单 入住日期：2026-10-10 离店日期：2026-10-12 共2晚 合计 ¥680.00', 'folio.pdf');
  const files = [
    { id: 'f_tax', name: 'inv.pdf', kind: 'lodging', status: 'done', data: taxInv.data },
    { id: 'f_folio', name: 'folio.pdf', kind: 'lodging-folio', status: 'done', data: folioRes.data },
  ];
  const synced = syncFolioDatesToLodging(lodgingList, files);
  assert.equal(synced, true);
  assert.equal(lodgingList[0].checkIn, '2026-10-10');
  assert.equal(lodgingList[0].checkOut, '2026-10-12');
  assert.equal(lodgingList[0].nights, 2);

  // lodging-folio 不计入 invoiceCount，也不计入住宿费金额
  const c1 = compute({
    travelers: '示例人甲',
    purpose: '业务培训',
    level: 'section',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [],
    lodging: lodgingList,
    misc: [],
    files,
  });
  assert.equal(c1.invoiceCount, 1, 'lodging-folio 不计入申报单据张数');
  assert.equal(c1.lodgingTotal, 680, 'lodging-folio 不重复计入住宿费');
  assert.ok(c1.warnings.some((w) => /酒店账单\/水单/.test(w.msg)));

  // 4) 同笔住宿双税票（金额差额 ≤ 1 元且入住区间相近）触发醒目疑似重复告警
  const cDup = compute({
    travelers: '示例人甲',
    purpose: '业务培训',
    level: 'section',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [],
    lodging: [
      { id: 'h1', hotel: '某代订平台住宿', checkIn: '2026-10-10', checkOut: '2026-10-12', nights: 2, amount: 680 },
      { id: 'h2', hotel: '示例大酒店', checkIn: '2026-10-10', checkOut: '2026-10-12', nights: 2, amount: 680.5 },
    ],
    misc: [],
    files: [],
  });
  assert.ok(cDup.suspectedDupLodgingIds.includes('h2'));
  assert.ok(cDup.warnings.some((w) => w.level === 'warn' && /疑似重复住宿票/.test(w.msg)));
});

test('batch6.p0_4_5.datesAndNights: 禁止无入住日期开票日强压0晚 + 晚数不一致黄条提醒', () => {
  // 无 checkIn/checkOut 且无 nights 的纯开票日住宿票，绝不压成 start === end（0晚）
  const dEmpty = inferAutoTripDates([], [{ invoiceDate: '2026-10-12', checkIn: '', checkOut: '', nights: '' }], []);
  assert.equal(dEmpty.start, '');
  assert.equal(dEmpty.end, '');

  // 有 nights=2 和开票日 2026-10-12（且无其他行程日），安全推算 2026-10-10 至 2026-10-12
  const dNights = inferAutoTripDates([], [{ invoiceDate: '2026-10-12', checkIn: '', checkOut: '', nights: 2 }], []);
  assert.equal(dNights.start, '2026-10-10');
  assert.equal(dNights.end, '2026-10-12');

  // 住宿晚数（1晚）少于行程过夜数（3晚）：触发清晰黄条提醒且限额与展示晚数同源
  const cMismatch = compute({
    travelers: '示例人甲',
    purpose: '学术研讨',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-13',
    fillDate: '2026-10-13',
    legs: [],
    lodging: [{ id: 'h1', hotel: '贵阳示例酒店', checkIn: '2026-10-10', checkOut: '2026-10-11', nights: 1, amount: 350 }],
    misc: [],
    files: [],
  });
  assert.equal(cMismatch.nights, 3);
  assert.equal(cMismatch.lodgingNights, 1);
  assert.equal(cMismatch.lodgingLimit, 370);
  assert.ok(cMismatch.warnings.some((w) => w.level === 'warn' && /住宿晚数（1 晚）与行程过夜数（3 晚）不一致/.test(w.msg)));
});

test('batch6.p0_2.travelersAndBlocking: 乘车人自动提取过滤异常串 + 出差人/事由缺失阻断导出', () => {
  const names = extractAutoTravelers(
    [
      { passenger: '示例甲' },
      { passenger: '示*乙' },       // 含脱敏星号，过滤
      { passenger: '旅客姓名' },     // 表头噪声，过滤
      { passenger: '示例甲' },       // 重复，去重
      { passenger: '示例丙' },
    ],
    [{ kind: 'plane', status: 'done', data: { passenger: '示例丁' } }]
  );
  assert.deepEqual(names, ['示例甲', '示例丙', '示例丁']);

  // 缺出差人：必须阻断导出
  const noTraveler = compute({
    travelers: '',
    purpose: '公务调研',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [{ id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里', to: '北京', amount: 600 }],
    lodging: [],
    misc: [],
    files: [],
  });
  assert.equal(noTraveler.canExport, false);
  assert.ok(noTraveler.blockingErrors.some((e) => /主出差人/.test(e.msg)));

  // 缺出差事由：必须阻断导出
  const noPurpose = compute({
    travelers: '示例甲',
    purpose: '   ',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [{ id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里', to: '北京', amount: 600 }],
    lodging: [],
    misc: [],
    files: [],
  });
  assert.equal(noPurpose.canExport, false);
  assert.ok(noPurpose.blockingErrors.some((e) => /出差事由/.test(e.msg)));
});

test('batch6.p0_3.planeDateAndAirlineTypo: 严禁用填开日冒充乘机日 + 清洗航司 OCR 错字（如天津航罕）', () => {
  // 仅有填开日期而乘机日期完全丢失且文件名无日期时，date 必须留空并标 missingFields: ['date']
  const noFlightDate = extractPlane(`
    电子发票（航空运输电子客票行程单）
    自：海口 美兰 天津航罕 U经济舱
    至：贵阳 龙洞堡
    合计 CNY 570.00
    电子客票号码：8260000000001
    填开日期：2026年12月15日
  `, 'ticket_scan.pdf');
  assert.equal(noFlightDate.invoiceDate, '2026-12-15');
  assert.equal(noFlightDate.date, '', '严禁用填开日期 2026-12-15 冒充乘机日期');
  assert.ok(noFlightDate.missingFields.includes('date'));
  assert.equal(noFlightDate.from, '海口美兰', '必须清洗“天津航罕”错字，绝不输出“海口美兰天津航罕”');
  assert.equal(noFlightDate.to, '贵阳龙洞堡');
});

test('batch6.p1_13.kangxiRadicals: Chrome 打印 PDF 康熙部首与 CJK 部首扩展归一化', () => {
  const chromePrintText = '电⼦发票(铁路电⼦客票) 2026年10⽉10⽇ 凯⾥南站 G2986 贵阳北站 ⼆等座 ⻋次 G2986 票价 ¥63.00';
  const norm = normalizeText(chromePrintText);
  assert.ok(norm.includes('电子发票(铁路电子客票)'));
  assert.ok(norm.includes('2026年10月10日'));
  assert.ok(norm.includes('凯里南站'));
  assert.ok(norm.includes('二等座'));
  assert.ok(norm.includes('车次'));

  const rTrain = analyzeText(chromePrintText, 'chrome_print.pdf');
  assert.equal(rTrain.kind, 'train');
  assert.equal(rTrain.data.from, '凯里南');
  assert.equal(rTrain.data.to, '贵阳北');
  assert.equal(rTrain.data.date, '2026-10-10');
  assert.equal(rTrain.data.amount, 63);

  const chromePlane = '电⼦发票(航空运输电⼦客票⾏程单) ⻜机票 2026年11⽉05⽇ ⾃:贵阳龙洞堡 ⾄:北京⼤兴 合计 CNY 980.00';
  const rPlane = analyzeText(chromePlane, 'chrome_air.pdf');
  assert.equal(rPlane.kind, 'plane');
  assert.equal(rPlane.data.date, '2026-11-05');
  assert.equal(rPlane.data.amount, 980);
});

test('batch6.p1_ux.batch2: 清单防首空白、46号文别名回显与凯里例外、大窗导出/双滚动条/迟到标红/新建弹窗闭环', () => {
  // 1) P1-4：报销清单不使用大 rowspan 推整表到第 2 页，且启用 tbody break-inside:auto
  const lst = listForm({
    travelers: '示例甲',
    purpose: '学术交流',
    level: 'lecturer',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里', to: '贵阳', amount: 63, fee: 0 },
      { id: 'l2', mode: 'plane', date: '2026-10-10', from: '贵阳', to: '北京', amount: 1000, fee: 50 },
      { id: 'l3', mode: 'plane', date: '2026-10-12', from: '北京', to: '贵阳', amount: 1000, fee: 50 },
      { id: 'l4', mode: 'train', date: '2026-10-12', from: '贵阳', to: '凯里', amount: 63, fee: 0 },
    ],
    lodging: [{ id: 'h1', hotel: '北京示例酒店', checkIn: '2026-10-10', checkOut: '2026-10-12', nights: 2, amount: 900 }],
    misc: [],
    files: [],
  });
  assert.ok(!lst.bodies[0].includes('rowspan="4"'), '报销清单不应使用大 rowspan 导致 Chromium 把整张表推到第 2 页');
  assert.ok(lst.css.includes('break-inside:auto') && lst.bodies[0].includes('grp-cont'));

  // 2) P1-12：46号文速查命中机场别名时返回 matchedAlias
  const ml = searchLodgingStandards('美兰机场', { checkIn: '2026-12-10', level: 'county' });
  assert.ok(ml.length > 0 && ml[0].matchedAlias.includes('海口'), `美兰机场应回显海口映射，实际: ${ml[0]?.matchedAlias}`);

  // 3) 静态结构完整性检查（P1-1/2/3/5/6/7/8/9/10/11/12 & P2-1/2/4）
  const html = fs.readFileSync(path.resolve('src/index.html'), 'utf-8');
  const css = fs.readFileSync(path.resolve('src/styles.css'), 'utf-8');
  const appJs = fs.readFileSync(path.resolve('src/app.js'), 'utf-8');
  const mainJs = fs.readFileSync(path.resolve('electron/main.js'), 'utf-8');
  const docPreloadJs = fs.readFileSync(path.resolve('electron/docPreload.js'), 'utf-8');

  assert.ok(html.includes('id="previewSizer"') && html.includes('scrolling="no"'), '右侧预览须使用 previewSizer 消除双滚动条');
  assert.ok(html.includes('id="resetOverlay"') && html.includes('id="chkKeepProfile"'), '新建须提供默认清空并可选保留姓名的确认弹窗');
  assert.ok(html.includes('id="dateOrderWarn"') && html.includes('id="invoiceCountWarn"'), '须具备日期倒挂与单据张数不一致就地提示');
  assert.ok(html.includes('id="btnOnboardOpen"') && html.includes('3 步完成差旅报销单据'), '空白首屏须提供 3 步小白引导卡');
  assert.ok(css.includes('#previewSizer') && css.includes('@media (max-width: 1240px)'), 'CSS 须含防双滚动条和窄屏适配');
  assert.ok(appJs.includes('touchedRequiredFields') && appJs.includes('focusOverClassInput'), 'JS 须含必填迟到标红与超席别一键聚焦');
  assert.ok(appJs.includes('清空草稿') && appJs.includes('学院本地例外规则'), 'JS 须含草稿恢复清空入口与凯里本地例外提示');
  assert.ok(mainJs.includes('finalExportName') && docPreloadJs.includes("ipcRenderer.invoke('shell:showItem'"), '大窗导出须统一命名并附带打开文件夹 Toast');
});

test('batch6.p0_folio_broadcast: 多酒店+单份账单严禁无条件广播、1对1绑定、防重叠且绝不把缺晚数诬陷成超标', () => {
  // 场景 1：4晚行程(2026-12-09至2026-12-13)，酒店A(897.02,无日期) + 酒店A账单(897.22, 12-09~12-11) + 酒店B(720.00,无日期)
  const lodgingList = [
    { id: 'hA', fileId: 'fA', hotel: '云海星辰大酒店', checkIn: '', checkOut: '', nights: '', invoiceDate: '2026-12-11', amount: 897.02, city: '海口' },
    { id: 'hB', fileId: 'fB', hotel: '椰风悦居宾馆', checkIn: '', checkOut: '', nights: '', invoiceDate: '2026-12-13', amount: 720.00, city: '海口' },
  ];
  const folioA = analyzeText(
    '云海星辰大酒店 宾客消费明细结算单 入住日期：2026-12-09 离店日期：2026-12-11 共2晚 房费合计 ¥897.22',
    'folio_a.pdf'
  );
  assert.equal(folioA.kind, 'lodging-folio');
  const files = [
    { id: 'fA', name: 'inv_a.pdf', kind: 'lodging', status: 'done', data: { hotel: '云海星辰大酒店', amount: 897.02 } },
    { id: 'fFolioA', name: 'folio_a.pdf', kind: 'lodging-folio', status: 'done', data: folioA.data },
    { id: 'fB', name: 'inv_b.pdf', kind: 'lodging', status: 'done', data: { hotel: '椰风悦居宾馆', amount: 720.00 } },
  ];

  const changed = syncFolioDatesToLodging(lodgingList, files);
  assert.equal(changed, true);
  // 酒店A 精准匹配回填 12-09 ~ 12-11（2晚）
  assert.equal(lodgingList[0].checkIn, '2026-12-09');
  assert.equal(lodgingList[0].checkOut, '2026-12-11');
  assert.equal(lodgingList[0].nights, 2);
  // 酒店B 绝不被误广播！
  assert.equal(lodgingList[1].checkIn, '', '单份账单绝不得广播回填给无关的酒店B');
  assert.equal(lodgingList[1].checkOut, '');
  assert.equal(lodgingList[1].nights, '');

  // 核算：海口12月旺季 450/晚，4晚限额 1800 >= 1617.02，不触发日期重叠缩成2晚，不误判超标自理！
  const c = compute({
    travelers: '虚构甲',
    purpose: '专题调研',
    level: 'lecturer',
    destination: '海南省海口市',
    start: '2026-12-09',
    end: '2026-12-13',
    fillDate: '2026-12-14',
    legs: [],
    lodging: lodgingList,
    misc: [],
    files,
  });
  assert.equal(c.lodgingNights, 4, '应结合唯一行程剩余空档推算4晚，而非因广播重叠坍缩为2晚');
  assert.equal(c.lodgingLimit, 1800);
  assert.equal(c.lodgingClaim, 1617.02);
  assert.ok(!c.warnings.some((w) => /由个人自理/.test(w.msg)), '绝不能把未超标的差旅诬陷为超出自理');
  assert.ok(c.warnings.some((w) => w.level === 'warn' && /未读出入住日期\/晚数/.test(w.msg)), '仍应温和提醒核对酒店B准确晚数');

  // 场景 1b：单份完全无关账单（订单号、金额、酒店名全不匹配）不得匹配任何税票
  const unrelatedLodging = [{ id: 'hX', hotel: '西湖清风酒店', checkIn: '', checkOut: '', nights: '', amount: 520.00 }];
  const unrelatedFolio = { id: 'fU', name: 'other_folio.pdf', kind: 'lodging-folio', status: 'done', data: { hotel: '北国雪松宾馆', amount: 980.00, checkIn: '2026-11-01', checkOut: '2026-11-03', nights: 2 } };
  assert.equal(syncFolioDatesToLodging(unrelatedLodging, [unrelatedFolio]), false, '不满足三项门槛之一的账单严禁回填');
  assert.equal(unrelatedLodging[0].checkIn, '');

  // 场景 1c：两张均缺晚数且按保守估算低于总额时，阻断出单并提示补充晚数，严禁误导“由个人自理”
  const twoMissing = compute({
    travelers: '虚构甲',
    purpose: '专题调研',
    level: 'lecturer',
    destination: '四川省成都市',
    start: '2026-10-01',
    end: '2026-10-05',
    fillDate: '2026-10-06',
    legs: [],
    lodging: [
      { id: 'm1', hotel: '锦城示例酒店一', checkIn: '', checkOut: '', nights: '', amount: 680 },
      { id: 'm2', hotel: '锦城示例酒店二', checkIn: '', checkOut: '', nights: '', amount: 680 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(twoMissing.canExport, false, '存在未确认晚数导致表观超标时须阻断导出引导用户补填晚数');
  assert.ok(!twoMissing.warnings.some((w) => /由个人自理/.test(w.msg)), '晚数缺失时严禁误导“由个人自理”');
  assert.ok(twoMissing.blockingErrors.some((e) => /未读出入住日期\/晚数/.test(e.msg) && /补充准确晚数/.test(e.msg)));
});

test('batch6.p1_lodging_qty_nights: 无显式入住日但税票明细含数量/单位或备注晚数时准确提取晚数并足额核定', () => {
  // 1) 明细行带单位“天”和数量 2（如无入离店标签的成都/兰州电子发票）
  const invQtyDay = extractLodging(`
    电子发票（普通发票）
    发票号码：26990000000000000101
    开票日期：2026年10月12日
    项目名称 规格型号 单位 数量 单价 金额 税率 税额
    *住宿服务*住宿费 标准间 天 2 339.62 679.25 6% 40.75
    价税合计（大写）柒佰贰拾元整 （小写）¥720.00
    销售方名称：蓉城悦来酒店有限公司
  `);
  assert.equal(invQtyDay.nights, 2, '应从明细行“天 2 339.62 679.25”精准提取 2 晚');
  assert.equal(invQtyDay.amount, 720);

  // 2) 非星号品目“房费” + 数量在前“3 晚”
  const invQtyBefore = extractLodging(`
    增值税电子普通发票 发票号码：26990000000000000102
    房费 3 晚 320.00 960.00
    价税合计 ¥960.00
    销售方名称：金城示例宾馆
  `);
  assert.equal(invQtyBefore.nights, 3, '应从“房费 3 晚 320.00 960.00”提取 3 晚');

  // 3) 备注栏仅写无前缀的短日期区间（如“10.10-10.12”）或“共2天”
  const invRemarkRange = extractLodging(`
    电子发票 发票号码：26990000000000000103 开票日期：2026年10月12日
    *住宿服务*房费 价税合计 ¥700.00
    备注：10.10-10.12 订单号：ORD20261010001
    销售方名称：兰州市示例宾馆
  `);
  assert.equal(invRemarkRange.checkIn, '2026-10-10');
  assert.equal(invRemarkRange.checkOut, '2026-10-12');
  assert.equal(invRemarkRange.nights, 2);
  assert.equal(invRemarkRange.orderNo, 'ORD20261010001');

  const invRemarkDays = extractLodging(`
    电子发票 发票号码：26990000000000000104 开票日期：2026年10月12日
    *住宿服务*住宿费 价税合计 ¥680.00
    备注：住宿共2天
    销售方名称：兰州市示例宾馆
  `);
  assert.equal(invRemarkDays.nights, 2, '应从备注“住宿共2天”提取 2 晚');

  // 4) 端到端核定：成都 2 晚 720 <= 370×2=740，足额实报不超标
  const cCd = compute({
    travelers: '虚构甲',
    purpose: '学术交流',
    level: 'section',
    destination: '四川省成都市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [],
    lodging: [{ id: 'h1', hotel: '蓉城悦来酒店', checkIn: '', checkOut: '', nights: invQtyDay.nights, amount: invQtyDay.amount }],
    misc: [],
    files: [],
  });
  assert.equal(cCd.lodgingNights, 2);
  assert.equal(cCd.lodgingLimit, 740);
  assert.equal(cCd.lodgingClaim, 720);
  assert.equal(cCd.canExport, true);
});
