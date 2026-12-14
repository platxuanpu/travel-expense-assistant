import test from 'node:test';
import assert from 'node:assert/strict';

import { locate, formatDestinationName } from '../src/rules.js';
import {
  classify,
  analyzeText,
  extractTrain,
  extractLodging,
  extractDoc,
  makeBusinessKey,
  reconstructPdfLines,
  parseOfdXmlEntries,
  findCities,
  pdfPageNeedsOcr,
} from '../src/parse.js';
import { compute } from '../src/compute.js';
import { rmbUpper, approvalForm, detailForm, pasteForm, listForm, collageForm } from '../src/forms.js';

// ============================================================
// 1. 政策地域判定测试（含纯城市名省外匹配、凯里市区/乡镇规则）
// ============================================================
test('rules.locate: 支持不带省名的省外城市与计划单列市精确命中住宿限额', () => {
  const cases = [
    ['哈尔滨', 'outProvince', 350],
    ['广州', 'outProvince', 450],
    ['成都', 'outProvince', 370],
    ['兰州', 'outProvince', 350],
    ['武汉', 'outProvince', 350],
    ['深圳', 'outProvince', 450],
    ['厦门', 'outProvince', 400],
    ['三亚', 'outProvince', 400],
    ['北京', 'outProvince', 500],
    ['重庆', 'outProvince', 370],
    ['拉萨', 'outProvince', 350],
    ['贵阳', 'inProvince', 370],
    ['遵义', 'inProvince', 300],
    ['从江', 'inState', 280],
    ['凯里市炉山镇', 'inState', 300],
    ['凯里市大十字街道', 'kailiCity', 300],
    ['凯里市下司镇', 'kailiNear', 300],
  ];
  for (const [dest, expectedScope, expectedCountyStd] of cases) {
    const loc = locate(dest);
    assert.equal(loc.scope, expectedScope, `目的地 ${dest} 区域应为 ${expectedScope}`);
    assert.equal(loc.lodging[2], expectedCountyStd, `目的地 ${dest} 县级住宿限额应为 ${expectedCountyStd}`);
  }
});

test('rules.formatDestinationName: 规范化常见短地名', () => {
  assert.equal(formatDestinationName('哈尔滨'), '黑龙江省哈尔滨市');
  assert.equal(formatDestinationName('遵义'), '贵州省遵义市');
  assert.equal(formatDestinationName('北京'), '北京市');
  assert.equal(formatDestinationName('从江'), '贵州省从江县');
});

// ============================================================
// 2. 票据解析、坐标行重组、分类防呆与 OFD/去重测试
// ============================================================
test('parse.reconstructPdfLines: 按视觉 (Y, X) 坐标还原铁路票真实起讫顺序', () => {
  // 模拟 PDF 内部乱序文本流：先到达站、再车次、再出发站
  const items = [
    { str: '贵阳北站', transform: [1, 0, 0, 1, 380, 500] },
    { str: 'G2986', transform: [1, 0, 0, 1, 220, 500] },
    { str: '凯里南站', transform: [1, 0, 0, 1, 70, 500] },
    { str: '2026年08月29日 17:36开', transform: [1, 0, 0, 1, 70, 470] },
    { str: '票价:¥58.00 二等座', transform: [1, 0, 0, 1, 70, 440] },
    { str: '开票日期:2026年09月02日', transform: [1, 0, 0, 1, 350, 560] },
  ];
  const txt = reconstructPdfLines(items);
  const tr = extractTrain(txt);
  assert.equal(tr.from, '凯里南');
  assert.equal(tr.to, '贵阳北');
  assert.equal(tr.trainNo, 'G2986');
  assert.equal(tr.date, '2026-08-29'); // 绝不能取成开票日期 2026-09-02
  assert.equal(tr.invoiceDate, '2026-09-02');
  assert.equal(tr.amount, 58);
  assert.equal(tr.seatClass, '二等座');
});

test('parse.findCities & extractTrain: 往返两段方向绝不被词典序反写', () => {
  const go = extractTrain('电子发票(铁路电子客票)\n凯里南站 G2986 遵义站\n2025年10月23日 09:10开\n二等座 票价¥105.50\n开票日期:2025年10月28日');
  const back = extractTrain('电子发票(铁路电子客票)\n遵义站 G2987 凯里南站\n2025年10月25日 15:20开\n二等座 票价¥105.50\n开票日期:2025年10月28日');
  assert.equal(go.from, '凯里南');
  assert.equal(go.to, '遵义');
  assert.equal(go.date, '2025-10-23');
  assert.equal(back.from, '遵义');
  assert.equal(back.to, '凯里南');
  assert.equal(back.date, '2025-10-25');
  assert.deepEqual(findCities('遵义到凯里'), ['遵义', '凯里']);
  assert.deepEqual(findCities('凯里到遵义'), ['凯里', '遵义']);
});

test('parse.extractLodging: 覆盖备注栏多种入离店与晚数格式，且携程代订住宿归类为 lodging', () => {
  const txt1 = `电子发票(普通发票)
发票号码: 26110000000012345678
开票日期: 2026年08月11日
购买方名称: 黔东南理工职业学院
销售方名称: 北京示例宾馆有限公司
*住宿服务*住宿费 价税合计(小写) ¥1054.00
备注: 入离店日期：2026-08-09至2026-08-11 共2晚`;
  const r1 = analyzeText(txt1, '北京住宿.pdf');
  assert.equal(r1.kind, 'lodging');
  assert.equal(r1.data.checkIn, '2026-08-09');
  assert.equal(r1.data.checkOut, '2026-08-11');
  assert.equal(r1.data.nights, 2);
  assert.equal(r1.data.amount, 1054);
  assert.equal(r1.data.invoiceNo, '26110000000012345678');

  const txt2 = `增值税电子普通发票
发票号码: 25230000111122223333
开票日期: 2025年12月19日
销售方名称: 哈尔滨示例大酒店
*住宿服务*房费 小写 ¥2100.00
备注: 13日入住-19日离店`;
  const r2 = extractLodging(txt2);
  assert.equal(r2.checkIn, '2025-12-13');
  assert.equal(r2.checkOut, '2025-12-19');
  assert.equal(r2.nights, 6);

  const txt3 = `电子发票(普通发票)
发票号码: 24500000999988887777
开票日期: 2024年06月06日
销售方名称: 上海携程国际旅行社有限公司
*旅游服务*代订住宿费 价税合计 ¥330.00
备注: 订单日期：6-5至6-6 成都示例酒店`;
  const r3 = analyzeText(txt3, '携程代订.pdf');
  assert.equal(r3.kind, 'lodging');
  assert.equal(r3.data.checkIn, '2024-06-05');
  assert.equal(r3.data.checkOut, '2024-06-06');
  assert.equal(r3.data.nights, 1);
  assert.equal(r3.data.amount, 330);
  assert.ok(!r3.data.cities.includes('上海'), 'OTA 开票主体城市上海不应抢占实际住宿城市成都');
  assert.ok(r3.data.cities.includes('成都'));

  // 备注无日期时，从税票数量列精确推算晚数
  const txt4 = `电子发票(普通发票)
开票日期: 2026年01月27日
销售方名称: 从江县示例宾馆
*住宿服务*住宿服务 间 2 158.4158 316.83 1% 3.17
价税合计(小写) ¥320.00`;
  const r4 = extractLodging(txt4);
  assert.equal(r4.nights, 2);
  assert.equal(r4.amount, 320);
});

test('parse.pdfPageNeedsOcr: 准确识别扫描件、无中文字形PDF和空壳模板电子发票', () => {
  assert.equal(pdfPageNeedsOcr('￥'), true);
  assert.equal(pdfPageNeedsOcr('G2182 Guiyangdong Kailinan 2026 04 26 20:02 54.00 12306'), true);
  assert.equal(pdfPageNeedsOcr('电子发票（普通发票） 发票号码： 购买方 名称： 项目名称 金额 价税合计（小写） 备注'), true);
  assert.equal(pdfPageNeedsOcr('电子发票(铁路电子客票) 凯里南站 G2986 贵阳北站 2026年08月28日 08:26开 票价:¥70.00 二等座'), false);
});

test('parse.classify & extractDoc: 通知里的注册费不当发票、餐饮票拦截、费用自理不误判会议包食宿', () => {
  const notice = `关于举办2025年贵州省职业教育年会的通知
主办单位：中国某学会（北京）
会议时间：2025年10月23日至25日
会议地点：贵州省遵义市某会议中心
会务说明：本次会议注册费800元/人，交通、食宿由会务统一安排，费用自理。
参考文件：教高厅〔2019〕12号（2019年12月04日印发）
2025年10月09日印发`;
  const r = analyzeText(notice, '640.jpg');
  assert.equal(r.kind, 'doc');
  assert.equal(r.data.start, '2025-10-23');
  assert.equal(r.data.end, '2025-10-25');
  assert.equal(r.data.selfBoard, true);
  assert.equal(r.data.fullBoard, false);
  assert.equal(r.data.place, '遵义');

  const dining = classify('电子发票(普通发票)\n发票号码:26520000123456789012\n*餐饮服务*餐费 价税合计 ¥85.00', '吃饭发票.pdf');
  assert.equal(dining.kind, 'dining');

  const oldForm = classify('旅差费报销明细表\n在途伙食津贴 住勤费 宿费 杂费 合计 ¥1347.00', '旧报销单.pdf');
  assert.equal(oldForm.kind, 'reference');

  const garbageDoc = extractDoc('附 \n 123');
  assert.equal(garbageDoc.title, '');
});

test('parse.makeBusinessKey: 同发票号多版本文件生成同一去重键', () => {
  const k1 = makeBusinessKey('lodging', { invoiceNo: '24510000111122223333', hotel: '成都酒店', amount: 299 });
  const k2 = makeBusinessKey('lodging', { invoiceNo: '24510000111122223333', hotel: '成都某酒店', amount: 299 });
  assert.equal(k1, k2);
  assert.equal(k1, 'inv:24510000111122223333');
});

test('parse.parseOfdXmlEntries: 离线解析 OFD 铁路电子客票 XML', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <ofd:Page>
    <ofd:Content>
      <ofd:Layer>
        <ofd:TextObject Boundary="10 10 80 6"><ofd:TextCode>电子发票(铁路电子客票)</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="10 25 30 6"><ofd:TextCode>凯里南站</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="50 25 25 6"><ofd:TextCode>G4548</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="90 25 30 6"><ofd:TextCode>贵阳北站</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="10 40 60 6"><ofd:TextCode>2026年08月29日 17:36开</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="10 55 50 6"><ofd:TextCode>票价:￥58.00 二等座</ofd:TextCode></ofd:TextObject>
        <ofd:TextObject Boundary="80 10 60 6"><ofd:TextCode>发票号码:26520000000088889999</ofd:TextCode></ofd:TextObject>
      </ofd:Layer>
    </ofd:Content>
  </ofd:Page>`;
  const txt = parseOfdXmlEntries({ 'Doc_0/Pages/Page_0/Content.xml': sampleXml });
  const res = analyzeText(txt, 'ticket.ofd');
  assert.equal(res.kind, 'train');
  assert.equal(res.data.from, '凯里南');
  assert.equal(res.data.to, '贵阳北');
  assert.equal(res.data.trainNo, 'G4548');
  assert.equal(res.data.date, '2026-08-29');
  assert.equal(res.data.amount, 58);
});

// ============================================================
// 3. 费用计算、强阻断与平账一致性测试
// ============================================================
test('compute: 零票据通知单阻断出单；正常北京 4 晚全套准确核算', () => {
  // 零票据仅通知 → 必须阻断
  const blocked = compute({
    travelers: '张明', level: 'county', destination: '四川省成都市',
    start: '2025-06-05', end: '2025-06-18', legs: [], lodging: [], misc: [],
    files: [{ id: '1', kind: 'doc', status: 'done', name: '邀请函.jpg' }],
  });
  assert.equal(blocked.canExport, false);
  assert.ok(blocked.blockingErrors.some((e) => /没有任何有效报销票据/.test(e.msg)));

  // 北京 5 天 4 晚，两张住宿合计 2169.30（超 500×4=2000 限额）→ 实报 2000 且清单加总严格平账
  const bj = compute({
    travelers: '张明', level: 'county', destination: '北京',
    start: '2026-08-07', end: '2026-08-11',
    legs: [
      { id: 'l1', date: '2026-08-07', from: '凯里南', to: '北京西', mode: 'train', trainNo: 'G82', seatClass: '二等座', amount: 1050, fee: 0 },
      { id: 'l2', date: '2026-08-11', from: '北京西', to: '凯里南', mode: 'train', trainNo: 'G81', seatClass: '二等座', amount: 1050, fee: 0 },
    ],
    lodging: [
      { id: 'h1', hotel: '北京A酒店', checkIn: '2026-08-07', checkOut: '2026-08-09', nights: 2, amount: 1054 },
      { id: 'h2', hotel: '北京B酒店', checkIn: '2026-08-09', checkOut: '2026-08-11', nights: 2, amount: 1115.30 },
    ],
    misc: [],
    files: [],
  });
  assert.equal(bj.canExport, true);
  assert.equal(bj.days, 5);
  assert.equal(bj.lodgingLimit, 2000);
  assert.equal(bj.lodgingClaim, 2000);
  assert.equal(bj.meal, 500);
  assert.equal(bj.transit, 400);
  assert.equal(bj.total, 5000);
  const itemsSum = Math.round(bj.items.reduce((a, x) => a + x.amount, 0) * 100) / 100;
  assert.equal(itemsSum, bj.total, '清单分项之和必须严格等于报销总额');
});

test('compute: 午休房按限额一半封顶、无日期行程不丢钱、起止倒挂阻断', () => {
  const siesta = compute({
    travelers: '张明', level: 'county', destination: '贵阳',
    start: '2026-05-10', end: '2026-05-10',
    legs: [{ id: 'l1', date: '', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63, fee: 0 }],
    lodging: [{ id: 'h1', hotel: '贵阳酒店', nights: 1, amount: 260 }],
    misc: [], files: [],
  });
  assert.equal(siesta.transport, 63, '无日期行程金额不得被静默丢弃');
  assert.equal(siesta.lodgingLimit, 185, '贵阳县级 370 的午休房限额应为 185');
  assert.equal(siesta.lodgingClaim, 185);

  const inv = compute({
    travelers: '张明', level: 'county', destination: '遵义',
    start: '2025-10-28', end: '2025-10-23',
    legs: [{ id: 'l1', date: '2025-10-25', amount: 100 }], lodging: [], misc: [], files: [],
  });
  assert.equal(inv.canExport, false);
  assert.equal(inv.dateInverted, true);
});

// ============================================================
// 4. 单据排版、自动分页、粘贴单杂费与发票拼版测试
// ============================================================
test('forms: 人民币大写、明细表多页分页不丢行、粘贴单含杂费、审批单往返不反写', () => {
  assert.equal(rmbUpper(0), '零元整');
  assert.equal(rmbUpper(1347), '壹仟叁佰肆拾柒元整');
  assert.equal(rmbUpper(4269.3), '肆仟贰佰陆拾玖元叁角');
  assert.equal(rmbUpper(1005.08), '壹仟零伍元零捌分');

  const longState = {
    travelers: '张明', level: 'county', department: '教务处',
    purpose: '长期专题研修', basisDoc: '研修通知', destination: '北京市',
    start: '2026-07-01', end: '2026-08-04', fillDate: '2026-08-05',
    legs: [
      { id: 'l2', date: '2026-08-04', from: '北京西', to: '凯里南', mode: 'train', trainNo: 'G81', seatClass: '二等座', amount: 1050, fee: 0, fileId: 'f2' },
      { id: 'l1', date: '2026-07-01', from: '凯里南', to: '北京西', mode: 'train', trainNo: 'G82', seatClass: '二等座', amount: 1050, fee: 0, fileId: 'f1' },
    ],
    lodging: [],
    misc: [{ id: 'm1', item: '会务注册费', amount: 800, date: '2026-07-02', fileId: 'f3' }],
    files: [
      { id: 'f1', name: 'go.pdf', kind: 'train', status: 'done', previewUrl: 'data:image/png;base64,AA==' },
      { id: 'f2', name: 'back.pdf', kind: 'train', status: 'done', previewUrl: 'data:image/png;base64,AA==' },
      { id: 'f3', name: 'reg.pdf', kind: 'invoice-other', status: 'done', previewUrl: 'data:image/png;base64,AA==' },
    ],
  };

  const appr = approvalForm(longState);
  assert.ok(appr.bodies[0].includes('凯里南→北京西'), '审批单出发行程应按日期排序在先');
  assert.ok(appr.bodies[0].includes('北京西→凯里南'), '审批单返回行程应在后');

  const det = detailForm(longState);
  assert.equal(det.bodies.length, 3, '35天明细应自动拆分为3页，绝不截断');
  assert.ok(det.bodies.join('').includes('市内交通<br>会务注册费'), '同日市内交通与杂费间应有换行分隔');
  assert.ok(det.bodies[2].includes('2026') && det.bodies[2].includes('>8<') && det.bodies[2].includes('>4<'), '最后一页应完整包含最后一天 2026-08-04');

  const paste = pasteForm(longState);
  assert.equal(paste.bodies.length, 2, '应包含交通票粘贴单 + 其他差旅费粘贴单');
  assert.ok(paste.bodies[1].includes('其他差旅费票据'));

  const list = listForm(longState);
  assert.ok(list.bodies[0].includes('会务注册费'));

  const collage = collageForm(longState);
  assert.equal(collage.bodies.length, 2, '3张可视发票按2合1应生成2页拼版');
  assert.ok(collage.bodies[0].includes('#1 城市间交通') && collage.bodies[1].includes('#3 其他费用'));
});
