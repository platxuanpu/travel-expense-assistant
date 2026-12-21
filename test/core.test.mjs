import test from 'node:test';
import assert from 'node:assert/strict';

import { locate, formatDestinationName, extractCleanCity, mealRate, transitRate, POLICY_META } from '../src/rules.js';
import {
  classify,
  analyzeText,
  extractTrain,
  extractLodging,
  extractDoc,
  makeBusinessKey,
  makeBusinessKeyInfo,
  reconstructPdfLines,
  parseOfdXmlEntries,
  findCities,
  pdfPageNeedsOcr,
  decodeTextBytes,
} from '../src/parse.js';
import { compute, parseTravelers, isLegOverClass } from '../src/compute.js';
import { rmbUpper, approvalForm, detailForm, pasteForm, listForm, collageForm } from '../src/forms.js';

// ============================================================
// 1. D-02 行政区划精准匹配表驱动测试（110+ 用例，覆盖全国省市及同名冲突）
// ============================================================
test('D-02 rules.locate: 110+ 地名表驱动测试（含台江区/金沙江路/金沙遗址/江口/白云区/海南州等重名消歧）', () => {
  // [目的地, 期望scope, 期望县级住宿限额, 期望伙食标准, 期望市内交通标准]
  const cases = [
    // --- 审查报告显式复现的 4 个重名陷阱 ---
    ['福建省福州市台江区', 'outProvince', 380, 100, 80],
    ['福州市台江区', 'outProvince', 380, 100, 80],
    ['上海市金沙江路', 'outProvince', 500, 100, 80],
    ['成都市金沙遗址', 'outProvince', 370, 100, 80],
    ['南京市江口', 'outProvince', 380, 100, 80],
    // --- 更多跨省同名区县/道路冲突 ---
    ['广州市白云区', 'outProvince', 450, 100, 80],
    ['广东省广州市白云区', 'outProvince', 450, 100, 80],
    ['贵阳市白云区', 'inProvince', 370, 100, 80],
    ['贵州省贵阳市白云区', 'inProvince', 370, 100, 80],
    ['青海省海南州', 'outProvince', 250, 120, 80],
    ['海南省海口市', 'outProvince', 350, 100, 80],
    ['海南省三亚市', 'outProvince', 400, 100, 80],
    ['广东省深圳市南山区', 'outProvince', 450, 100, 80],
    ['福建省厦门市思明区', 'outProvince', 400, 100, 80],
    ['山东省青岛市市南区', 'outProvince', 380, 100, 80],
    ['辽宁省大连市中山区', 'outProvince', 350, 100, 80],
    ['浙江省宁波市海曙区', 'outProvince', 350, 100, 80],
    // --- 全国省外直辖市、省会、地级市（带省名与纯城市名） ---
    ['北京', 'outProvince', 500, 100, 80],
    ['北京市海淀区', 'outProvince', 500, 100, 80],
    ['上海', 'outProvince', 500, 100, 80],
    ['上海市浦东新区', 'outProvince', 500, 100, 80],
    ['天津', 'outProvince', 380, 100, 80],
    ['天津市宁河区', 'outProvince', 320, 100, 80],
    ['重庆', 'outProvince', 370, 100, 80],
    ['重庆市万州区', 'outProvince', 300, 100, 80],
    ['石家庄', 'outProvince', 350, 100, 80],
    ['河北省唐山市', 'outProvince', 310, 100, 80],
    ['太原', 'outProvince', 350, 100, 80],
    ['山西省临汾市', 'outProvince', 330, 100, 80],
    ['山西省运城市', 'outProvince', 240, 100, 80],
    ['呼和浩特', 'outProvince', 350, 100, 80],
    ['内蒙古包头市', 'outProvince', 320, 100, 80],
    ['沈阳', 'outProvince', 350, 100, 80],
    ['大连', 'outProvince', 350, 100, 80],
    ['长春', 'outProvince', 350, 100, 80],
    ['哈尔滨', 'outProvince', 350, 100, 80],
    ['黑龙江省牡丹江市', 'outProvince', 300, 100, 80],
    ['南京', 'outProvince', 380, 100, 80],
    ['苏州', 'outProvince', 380, 100, 80],
    ['无锡', 'outProvince', 380, 100, 80],
    ['江苏省扬州市', 'outProvince', 360, 100, 80],
    ['杭州', 'outProvince', 400, 100, 80],
    ['宁波', 'outProvince', 350, 100, 80],
    ['浙江省温州市', 'outProvince', 340, 100, 80],
    ['合肥', 'outProvince', 350, 100, 80],
    ['淮南', 'outProvince', 350, 100, 80],
    ['福州', 'outProvince', 380, 100, 80],
    ['泉州', 'outProvince', 380, 100, 80],
    ['厦门', 'outProvince', 400, 100, 80],
    ['福建省漳州市', 'outProvince', 350, 100, 80],
    ['南昌', 'outProvince', 350, 100, 80],
    ['江西省赣州市', 'outProvince', 350, 100, 80],
    ['济南', 'outProvince', 380, 100, 80],
    ['青岛', 'outProvince', 380, 100, 80],
    ['山东省烟台市', 'outProvince', 380, 100, 80],
    ['山东省临沂市', 'outProvince', 360, 100, 80],
    ['郑州', 'outProvince', 380, 100, 80],
    ['河南省洛阳市', 'outProvince', 330, 100, 80],
    ['武汉', 'outProvince', 350, 100, 80],
    ['湖北省宜昌市', 'outProvince', 320, 100, 80],
    ['长沙', 'outProvince', 350, 100, 80],
    ['湖南省株洲市', 'outProvince', 330, 100, 80],
    ['广州', 'outProvince', 450, 100, 80],
    ['深圳', 'outProvince', 450, 100, 80],
    ['珠海', 'outProvince', 450, 100, 80],
    ['广东省惠州市', 'outProvince', 420, 100, 80],
    ['南宁', 'outProvince', 350, 100, 80],
    ['广西桂林市', 'outProvince', 330, 100, 80],
    ['海口', 'outProvince', 350, 100, 80],
    ['三亚', 'outProvince', 400, 100, 80],
    ['成都', 'outProvince', 370, 100, 80],
    ['四川省绵阳市', 'outProvince', 320, 100, 80],
    ['四川省宜宾市', 'outProvince', 300, 100, 80],
    ['昆明', 'outProvince', 380, 100, 80],
    ['大理', 'outProvince', 380, 100, 80],
    ['丽江', 'outProvince', 380, 100, 80],
    ['云南省玉溪市', 'outProvince', 330, 100, 80],
    ['拉萨', 'outProvince', 350, 120, 80],
    ['西藏林芝市', 'outProvince', 300, 120, 80],
    ['西藏山南市', 'outProvince', 300, 120, 80],
    ['西安', 'outProvince', 350, 100, 80],
    ['渭南', 'outProvince', 260, 100, 80],
    ['陕西省延安市', 'outProvince', 300, 100, 80],
    ['陕西省汉中市', 'outProvince', 230, 100, 80],
    ['兰州', 'outProvince', 350, 100, 80],
    ['甘肃省天水市', 'outProvince', 310, 100, 80],
    ['西宁', 'outProvince', 350, 120, 80],
    ['青海省玉树州', 'outProvince', 300, 120, 80],
    ['青海省海西州', 'outProvince', 200, 120, 80],
    ['银川', 'outProvince', 350, 100, 80],
    ['乌鲁木齐', 'outProvince', 350, 120, 80],
    ['新疆喀什地区', 'outProvince', 300, 120, 80],
    ['新疆吐鲁番市', 'outProvince', 340, 120, 80],
    // --- 贵州省内市州与县市 ---
    ['贵阳', 'inProvince', 370, 100, 80],
    ['贵州省贵阳市观山湖区', 'inProvince', 370, 100, 80],
    ['遵义', 'inProvince', 300, 100, 80],
    ['安顺', 'inProvince', 300, 100, 80],
    ['六盘水', 'inProvince', 300, 100, 80],
    ['毕节', 'inProvince', 300, 100, 80],
    ['铜仁', 'inProvince', 300, 100, 80],
    ['都匀', 'inProvince', 300, 100, 80],
    ['兴义', 'inProvince', 300, 100, 80],
    ['贵州省金沙县', 'inProvince', 280, 100, 80],
    ['贵州省江口县', 'inProvince', 280, 100, 80],
    ['贵州省仁怀市', 'inProvince', 280, 100, 80],
    ['贵州省贞丰县', 'inProvince', 280, 100, 80],
    // --- 黔东南州内 16 县市及凯里市区/近郊/乡镇 ---
    ['贵州省黔东南州台江县', 'inState', 280, 80, 30],
    ['台江县', 'inState', 280, 80, 30],
    ['从江', 'inState', 280, 80, 30],
    ['榕江', 'inState', 280, 80, 30],
    ['镇远', 'inState', 280, 80, 30],
    ['黎平', 'inState', 280, 80, 30],
    ['雷山', 'inState', 280, 80, 30],
    ['丹寨', 'inState', 280, 80, 30],
    ['麻江', 'inState', 280, 80, 30],
    ['黄平', 'inState', 280, 80, 30],
    ['施秉', 'inState', 280, 80, 30],
    ['三穗', 'inState', 280, 80, 30],
    ['岑巩', 'inState', 280, 80, 30],
    ['天柱', 'inState', 280, 80, 30],
    ['锦屏', 'inState', 280, 80, 30],
    ['剑河', 'inState', 280, 80, 30],
    ['凯里市炉山镇', 'inState', 300, 80, 30],
    ['凯里市大十字街道', 'kailiCity', 300, 80, 30],
    ['凯里市下司镇', 'kailiNear', 300, 80, 30],
  ];

  assert.ok(cases.length >= 110, `地名用例数应不少于 110 条，当前 ${cases.length}`);
  for (const [dest, expectedScope, expectedStd, expectedMeal, expectedTransit] of cases) {
    const loc = locate(dest);
    assert.equal(loc.scope, expectedScope, `目的地「${dest}」区域应为 ${expectedScope}，实际 ${loc.scope}(${loc.areaName})`);
    assert.equal(loc.lodging[2], expectedStd, `目的地「${dest}」县级限额应为 ${expectedStd}，实际 ${loc.lodging?.[2]}`);
    assert.equal(mealRate(loc, dest), expectedMeal, `目的地「${dest}」伙食补助应为 ${expectedMeal}`);
    assert.equal(transitRate(loc), expectedTransit, `目的地「${dest}」市内交通应为 ${expectedTransit}`);
  }
});

test('D-04 rules.extractCleanCity & formatDestinationName: 词典清洗不误伤济南/渭南/淮南/台北/山南，且规整虹桥/凤凰等枢纽', () => {
  assert.equal(extractCleanCity('济南西站'), '济南');
  assert.equal(extractCleanCity('济南站'), '济南');
  assert.equal(extractCleanCity('渭南'), '渭南');
  assert.equal(extractCleanCity('渭南北站'), '渭南');
  assert.equal(extractCleanCity('淮南南站'), '淮南');
  assert.equal(extractCleanCity('台北'), '台北');
  assert.equal(extractCleanCity('山南'), '山南');
  assert.equal(extractCleanCity('上海虹桥'), '上海');
  assert.equal(extractCleanCity('三亚凤凰'), '三亚');
  assert.equal(extractCleanCity('汉口站'), '武汉');
  assert.equal(extractCleanCity('凯里南站'), '凯里');
  assert.equal(extractCleanCity('北京西站'), '北京');
  assert.equal(formatDestinationName('哈尔滨'), '黑龙江省哈尔滨市');
  assert.equal(formatDestinationName('遵义'), '贵州省遵义市');
  assert.equal(formatDestinationName('北京'), '北京市');
  assert.equal(formatDestinationName('从江'), '贵州省从江县');
});

// ============================================================
// 2. D-01 超席别核定阻断、核减计算与自理差额平账测试
// ============================================================
test('D-01 compute & forms: 县级乘商务座未核定时阻断出单且不计入全额；核定后按核定额入账并列明自理差额', () => {
  const base = {
    travelers: '张明', level: 'county', destination: '北京市', purpose: '业务调研',
    start: '2026-11-10', end: '2026-11-12', fillDate: '2026-11-13',
    lodging: [], misc: [], files: [],
  };

  // 未填写 approvedAmount：必须阻断，且商务座 3200 不得计入 transport
  const unapproved = compute({
    ...base,
    legs: [
      { id: 'l1', mode: 'train', date: '2026-11-10', from: '凯里南', to: '北京西', trainNo: 'G82', seatClass: '二等座', amount: 1000, fee: 0 },
      { id: 'l2', mode: 'train', date: '2026-11-12', from: '北京西', to: '凯里南', trainNo: 'G81', seatClass: '商务座', amount: 3200, fee: 0, approvedAmount: '' },
    ],
  });
  assert.equal(isLegOverClass({ mode: 'train', seatClass: '商务座' }, 'county'), true);
  assert.equal(unapproved.canExport, false, '超席别未核定前必须阻断出单');
  assert.equal(unapproved.transport, 1000, '未核定的商务座 3200 不应被全额计入交通费');
  assert.ok(unapproved.blockingErrors.some((e) => /商务座/.test(e.msg) && /核定报销/.test(e.msg)));

  // 填写 approvedAmount = 1000（同车次二等座票价）：放行出单，核减 2200 自理，清单/明细表严格平账
  const approvedState = {
    ...base,
    legs: [
      { id: 'l1', mode: 'train', date: '2026-11-10', from: '凯里南', to: '北京西', trainNo: 'G82', seatClass: '二等座', amount: 1000, fee: 0 },
      { id: 'l2', mode: 'train', date: '2026-11-12', from: '北京西', to: '凯里南', trainNo: 'G81', seatClass: '商务座', amount: 3200, fee: 0, approvedAmount: 1000 },
    ],
  };
  const approved = compute(approvedState);
  assert.equal(approved.canExport, true);
  assert.equal(approved.transport, 2000);
  assert.equal(approved.legSelfPaySum, 2200);
  const itemsSum = Math.round(approved.items.reduce((a, x) => a + x.amount, 0) * 100) / 100;
  assert.equal(itemsSum, approved.total, '含超席别核减时清单分项之和必须严格等于总额');

  const detHtml = detailForm(approvedState).bodies.join('');
  assert.ok(detHtml.includes('2000.00'), '明细表小计应为核定后的 2000.00');
  const listHtml = listForm(approvedState).bodies.join('');
  assert.ok(listHtml.includes('自理差额') && listHtml.includes('2200.00'), '清单应列明超等级个人自理差额');
  assert.ok(listHtml.includes(POLICY_META.version), '清单底部应包含政策版本号');
});

// ============================================================
// 3. D-03 去重键分级（强键拦截 / 弱键不误杀同行人）
// ============================================================
test('D-03 parse.makeBusinessKeyInfo: 发票号为强键，无发票号同车次同价为弱键且座位号可消歧', () => {
  const strong1 = makeBusinessKeyInfo('lodging', { invoiceNo: '24510000111122223333', hotel: '成都酒店', amount: 299 });
  const strong2 = makeBusinessKeyInfo('lodging', { invoiceNo: '24510000111122223333', hotel: '成都某酒店', amount: 299 });
  assert.equal(strong1.strength, 'strong');
  assert.equal(strong1.key, strong2.key);
  assert.equal(makeBusinessKey('lodging', { invoiceNo: '24510000111122223333' }), 'inv:24510000111122223333');

  // 无发票号时降级为 weak，绝不静默拦截同行人
  const weakA = makeBusinessKeyInfo('train', { date: '2026-11-10', trainNo: 'G1', amount: 500 });
  const weakB = makeBusinessKeyInfo('train', { date: '2026-11-10', trainNo: 'G1', amount: 500 });
  assert.equal(weakA.strength, 'weak');
  assert.equal(weakA.key, weakB.key);

  // 同车次两位同事不同座位号时，连弱键都不冲突
  const seatA = makeBusinessKeyInfo('train', { date: '2026-11-10', trainNo: 'G1', amount: 500, seatNo: '04车06C号' });
  const seatB = makeBusinessKeyInfo('train', { date: '2026-11-10', trainNo: 'G1', amount: 500, seatNo: '04车06D号' });
  assert.notEqual(seatA.key, seatB.key);
});

// ============================================================
// 4. D-05 多城市分段住宿 & 多人不同职级合单测试
// ============================================================
test('D-05 compute: 支持多目的地分段住宿限额与多人不同职级合单累加限额', () => {
  // 多城分段住宿：北京 3 晚(限额1500，实花1400) + 贵阳 3 晚(限额1110，实花1200) → 限额 2610，实报 1400+1110=2510
  const multiCity = compute({
    travelers: '张明', level: 'county', destination: '北京市',
    start: '2026-09-01', end: '2026-09-07',
    legs: [{ id: 'l1', date: '2026-09-01', from: '凯里南', to: '北京西', mode: 'train', amount: 900 }],
    lodging: [
      { id: 'h1', hotel: '北京酒店', city: '北京', nights: 3, amount: 1400 },
      { id: 'h2', hotel: '贵阳酒店', city: '贵阳', nights: 3, amount: 1200 },
    ],
    misc: [], files: [],
  });
  assert.equal(multiCity.isMultiCityLodging, true);
  assert.equal(multiCity.lodgingLimit, 2610);
  assert.equal(multiCity.lodgingClaim, 2510);
  assert.deepEqual(multiCity.lodgingClaims, [1400, 1110]);

  // 不同职级合单：王某(州级 470) + 李某(县级 370) 住贵阳 2 晚 → 限额 (470+370)*2 = 1680
  const pax = parseTravelers('王某(州级), 李某(县级)', 'county');
  assert.deepEqual(pax, [{ name: '王某', level: 'prefecture' }, { name: '李某', level: 'county' }]);
  const multiRank = compute({
    travelers: '王某(州级), 李某', level: 'county', destination: '贵州省贵阳市',
    start: '2026-09-10', end: '2026-09-12',
    legs: [
      { id: 'l1', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
      { id: 'l2', date: '2026-09-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 },
    ],
    lodging: [{ id: 'h1', hotel: '贵阳酒店', nights: 2, amount: 1650 }],
    misc: [], files: [],
  });
  assert.equal(multiRank.hasMixedLevels, true);
  assert.equal(multiRank.lodgingLimit, 1680);
  assert.equal(multiRank.lodgingClaim, 1650);
});

// ============================================================
// 5. PDF 坐标重组、票据抽取、OFD、D-06 GBK 解码与防呆校验测试
// ============================================================
test('parse.reconstructPdfLines & extractTrain: 还原铁路票视觉顺序、乘车日、座位号', () => {
  const items = [
    { str: '贵阳北站', transform: [1, 0, 0, 1, 380, 500] },
    { str: 'G2986', transform: [1, 0, 0, 1, 220, 500] },
    { str: '凯里南站', transform: [1, 0, 0, 1, 70, 500] },
    { str: '2026年08月29日 17:36开 04车06C号', transform: [1, 0, 0, 1, 70, 470] },
    { str: '票价:¥58.00 二等座', transform: [1, 0, 0, 1, 70, 440] },
    { str: '开票日期:2026年09月02日', transform: [1, 0, 0, 1, 350, 560] },
  ];
  const tr = extractTrain(reconstructPdfLines(items));
  assert.equal(tr.from, '凯里南');
  assert.equal(tr.to, '贵阳北');
  assert.equal(tr.trainNo, 'G2986');
  assert.equal(tr.date, '2026-08-29');
  assert.equal(tr.seatNo, '04车06C号');
  assert.equal(tr.amount, 58);
  assert.deepEqual(findCities('遵义到凯里'), ['遵义', '凯里']);
  assert.deepEqual(findCities('凯里到遵义'), ['凯里', '遵义']);
});

test('parse.extractLodging & pdfPageNeedsOcr: 备注入离店、数量列推算晚数、OTA城市过滤与空壳税票识别', () => {
  const r1 = analyzeText(`电子发票(普通发票)\n发票号码:26110000000012345678\n开票日期:2026年08月11日\n销售方名称:上海携程国际旅行社有限公司\n*旅游服务*代订住宿费 价税合计 ¥330.00\n备注:订单日期：6-5至6-6 成都示例酒店`, '携程代订.pdf');
  assert.equal(r1.kind, 'lodging');
  assert.equal(r1.data.nights, 1);
  assert.ok(!r1.data.cities.includes('上海'));
  assert.ok(r1.data.cities.includes('成都'));

  const r2 = extractLodging(`电子发票(普通发票)\n开票日期:2026年01月27日\n销售方名称:从江县示例宾馆\n*住宿服务*住宿服务 间 2 158.4158 316.83 1% 3.17\n价税合计(小写) ¥320.00`);
  assert.equal(r2.nights, 2);
  assert.equal(r2.amount, 320);

  assert.equal(pdfPageNeedsOcr('￥'), true);
  assert.equal(pdfPageNeedsOcr('G2182 Guiyangdong Kailinan 2026 04 26 20:02 54.00 12306'), true);
  assert.equal(pdfPageNeedsOcr('电子发票（普通发票） 发票号码： 购买方 名称： 项目名称 金额 价税合计（小写） 备注'), true);
  assert.equal(pdfPageNeedsOcr('电子发票(铁路电子客票) 凯里南站 G2986 贵阳北站 2026年08月28日 08:26开 票价:¥70.00 二等座'), false);
});

test('parse.classify, extractDoc, OFD & D-06 GBK TXT 解码', () => {
  const notice = `关于举办2025年贵州省职业教育年会的通知\n主办单位：中国某学会（北京）\n会议时间：2025年10月23日至25日\n会议地点：贵州省遵义市某会议中心\n会务说明：本次会议注册费800元/人，交通、食宿由会务统一安排，费用自理。\n2025年10月09日印发`;
  const r = analyzeText(notice, '640.jpg');
  assert.equal(r.kind, 'doc');
  assert.equal(r.data.selfBoard, true);
  assert.equal(r.data.fullBoard, false);
  assert.equal(r.data.place, '遵义');

  assert.equal(classify('电子发票(普通发票)\n发票号码:26520000123456789012\n*餐饮服务*餐费 价税合计 ¥85.00', '吃饭.pdf').kind, 'dining');
  assert.equal(classify('旅差费报销明细表\n在途伙食津贴 住勤费 宿费 杂费 合计 ¥1347.00', '旧表.pdf').kind, 'reference');
  assert.equal(extractDoc('附 \n 123').title, '');

  // D-06：GBK 编码字节 "差旅通知" -> B2 EE C2 C3 CD A8 D6 AA
  const gbkBytes = new Uint8Array([0xb2, 0xee, 0xc2, 0xc3, 0xcd, 0xa8, 0xd6, 0xaa]);
  assert.equal(decodeTextBytes(gbkBytes), '差旅通知');

  // OFD XML 解析
  const sampleXml = `<ofd:Page><ofd:Content><ofd:Layer>
    <ofd:TextObject Boundary="10 10 80 6"><ofd:TextCode>电子发票(铁路电子客票)</ofd:TextCode></ofd:TextObject>
    <ofd:TextObject Boundary="10 25 30 6"><ofd:TextCode>凯里南站</ofd:TextCode></ofd:TextObject>
    <ofd:TextObject Boundary="50 25 25 6"><ofd:TextCode>G4548</ofd:TextCode></ofd:TextObject>
    <ofd:TextObject Boundary="90 25 30 6"><ofd:TextCode>贵阳北站</ofd:TextCode></ofd:TextObject>
    <ofd:TextObject Boundary="10 40 60 6"><ofd:TextCode>2026年08月29日 17:36开</ofd:TextCode></ofd:TextObject>
    <ofd:TextObject Boundary="10 55 50 6"><ofd:TextCode>票价:￥58.00 二等座</ofd:TextCode></ofd:TextObject>
  </ofd:Layer></ofd:Content></ofd:Page>`;
  const ofdRes = analyzeText(parseOfdXmlEntries({ 'Doc_0/Pages/Page_0/Content.xml': sampleXml }), 'ticket.ofd');
  assert.equal(ofdRes.kind, 'train');
  assert.equal(ofdRes.data.from, '凯里南');
  assert.equal(ofdRes.data.to, '贵阳北');
});

// ============================================================
// 6. 单据排版、自动分页、D-09 注入转义与图片 URL 白名单校验
// ============================================================
test('forms & D-09: 大写金额、35天3页分页、单引号转义与非法图片URL拦截', () => {
  assert.equal(rmbUpper(0), '零元整');
  assert.equal(rmbUpper(1347), '壹仟叁佰肆拾柒元整');
  assert.equal(rmbUpper(4269.3), '肆仟贰佰陆拾玖元叁角整');

  const st = {
    travelers: "张'明", level: 'county', department: '教务处',
    purpose: '长期研修', basisDoc: '通知', destination: '北京市',
    start: '2026-07-01', end: '2026-08-04', fillDate: '2026-08-05',
    legs: [
      { id: 'l2', date: '2026-08-04', from: '北京西', to: '凯里南', mode: 'train', trainNo: 'G81', seatClass: '二等座', amount: 1050, fee: 0, fileId: 'f2' },
      { id: 'l1', date: '2026-07-01', from: '凯里南', to: '北京西', mode: 'train', trainNo: 'G82', seatClass: '二等座', amount: 1050, fee: 0, fileId: 'f1' },
    ],
    lodging: [],
    misc: [{ id: 'm1', item: '会务注册费', amount: 800, date: '2026-07-02', fileId: 'f3' }],
    files: [
      { id: 'f1', name: 'go.pdf', kind: 'train', status: 'done', previewUrl: 'data:image/png;base64,AA==' },
      { id: 'f2', name: 'evil.pdf', kind: 'train', status: 'done', previewUrl: 'javascript:alert(1)' },
      { id: 'f3', name: 'reg.pdf', kind: 'invoice-other', status: 'done', previewUrl: 'data:image/jpeg;base64,BB==' },
    ],
  };

  const appr = approvalForm(st);
  assert.ok(appr.bodies[0].includes('张&#39;明'), '单引号必须正确转义');
  assert.ok(appr.bodies[0].includes('凯里→北京'));

  const det = detailForm(st);
  assert.equal(det.bodies.length, 3);
  assert.ok(det.bodies.join('').includes('市内交通<br>会务注册费'));

  const paste = pasteForm(st);
  assert.equal(paste.bodies.length, 1);

  const col = collageForm(st);
  const colHtml = col.bodies.join('');
  assert.ok(!colHtml.includes('javascript:alert'), '非安全 data:image URL 必须被拦截');
  assert.ok(colHtml.includes('data:image/png;base64,AA=='));
});

test('forms & compute: 独立随行人员输入与明细表姓名栏仅显示第一位主出差人', () => {
  const s1 = {
    travelers: '张三', companions: '李四, 王五', level: 'county', department: '教务处',
    purpose: '调研', basisDoc: '通知', destination: '贵州省贵阳市',
    start: '2026-10-10', end: '2026-10-12', fillDate: '2026-10-12',
    legs: [{ id: 'l1', date: '2026-10-10', from: '凯里南', to: '贵阳北', mode: 'train', amount: 63 }],
    lodging: [], misc: [], files: [],
  };
  const c1 = compute(s1);
  assert.equal(c1.n, 3);
  assert.deepEqual(c1.travelers, ['张三', '李四', '王五']);

  const detHtml = detailForm(s1).bodies.join('');
  assert.ok(detHtml.includes('<td colspan="2" class="lbl10">姓名</td><td colspan="2" class="fill">张三</td>'), '明细表姓名栏只应显示第一位主出差人');
  assert.ok(detHtml.includes('<td colspan="2" class="lbl10">随行人员</td><td colspan="4" class="fill">李四、王五</td>'), '明细表随行人员栏应显示其余人员');

  const apprHtml = approvalForm(s1).bodies.join('');
  assert.ok(apprHtml.includes('张三、李四、王五'), '审批单出差人员栏应显示全部人员');

  // 兼容旧习惯：全填在 travelers 中用逗号分隔，明细表姓名栏同样只显示第一位
  const s2 = { ...s1, travelers: '张三, 李四, 王五', companions: '' };
  const detHtml2 = detailForm(s2).bodies.join('');
  assert.ok(detHtml2.includes('<td colspan="2" class="lbl10">姓名</td><td colspan="2" class="fill">张三</td>'));
  assert.ok(detHtml2.includes('<td colspan="2" class="lbl10">随行人员</td><td colspan="4" class="fill">李四、王五</td>'));
});
