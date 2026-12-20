import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classify,
  analyzeText,
  extractAmounts,
  extractTrain,
  extractPlane,
  extractLodging,
  extractShip,
  extractByKind,
  splitMultiPageTexts,
  findCities,
} from '../src/parse.js';
import { extractCleanCity, formatDestinationName } from '../src/rules.js';
import { sortAndChainLegs, legsByDate } from '../src/compute.js';

// ============================================================
// 第二批回归测试：数电航空票/9%税额、OTA机票、航司抬头清洗、机场映射、
// 联程HH:mm与拓扑排序、长汉字价税合计、红冲负数、不予报销精确拦截、多页拆票、强制重提取
// ============================================================

test('batch2.plane.vat: P0-02 新版数电航空行程单（含 9% 增值税税额）零漏算 + OTA 代订机票分类', () => {
  const digitalAir = `电子发票（航空运输电子客票行程单）
发票号码：26119000000012345678
开票日期：2026年10月15日
购买方名称：黔东南理工职业学院
旅客姓名：张明 有效身份证件号码：522601********1234
自 FROM: 贵阳龙洞堡 T2
至 TO: 北京大兴
航班号：CZ3683 乘机日期：2026年10月10日 12:30 经济舱
票价：CNY 917.43
燃油附加费：CNY 36.70
增值税税率：9% 增值税税额：CNY 85.87
民航发展基金：CNY 50.00
合计：CNY 1090.00`;

  const r1 = analyzeText(digitalAir, 'air-digital.pdf');
  assert.equal(r1.kind, 'plane');
  assert.equal(r1.data.flight, 'CZ3683');
  assert.equal(r1.data.date, '2026-10-10');
  assert.equal(r1.data.time, '12:30');
  assert.equal(r1.data.passenger, '张明');
  assert.equal(r1.data.from, '贵阳龙洞堡');
  assert.equal(r1.data.to, '北京大兴');
  assert.equal(r1.data.fee, 86.7);
  assert.equal(r1.data.amount, 1003.3);
  assert.equal(Math.round((r1.data.amount + r1.data.fee) * 100) / 100, 1090, '含税票价主体 + 机建燃油必须严格等于含税合计 1090.00');

  // OTA 代订机票增值税电子普通发票（不含“行程单/民航发展基金”字样）
  const otaAir = `电子发票（普通发票）
发票号码：26310000000088889999
开票日期：2026年10月16日
购买方名称：黔东南理工职业学院
销售方名称：上海携程国际旅行社有限公司
*经纪代理服务*代订机票 1 1180.00 1180.00 6% 70.80
合计 ¥1180.00 ¥70.80
价税合计（大写）壹仟贰佰伍拾元捌角整（小写） ¥1250.80
备注：贵阳-杭州 MU6321 2026-10-12`;
  const r2 = analyzeText(otaAir, 'ota-flight.pdf');
  assert.equal(r2.kind, 'plane', 'OTA 代订机票必须归入 plane 而非 invoice-other/transport-other');
  assert.equal(r2.data.amount, 1250.8);

  // PDF 跨行断词 + OCR 微瑕
  const splitAir = `电子发票
航空运输电子客票
行程单
航班号：CA1461 2026-11-02 09:15 经济舱
自 贵阳龙洞堡 至 北京首都
民航发展
基全 50.00
票价 780.00 合计 830.00`;
  const r3 = analyzeText(splitAir, 'ocr-air.jpg');
  assert.equal(r3.kind, 'plane', '跨行断词和 OCR 错字“基全”仍应准确识别为飞机票');
  assert.equal(r3.data.amount, 780);
  assert.equal(r3.data.fee, 50);
});

test('batch2.carrier.airport: 问题3 航司抬头清洗、机场映射与重名冲突消除（绝无江北市/沙坪坝市/滨海市）', () => {
  // 厦门航空总部在厦门，真实航段贵阳→杭州
  const mfText = `电子发票（航空运输电子客票行程单）
销售方名称：厦门航空有限公司
承运人：厦门航空
航班号：MF8421 2026年09月20日 14:20 经济舱
贵阳 杭州
民航发展基金 50.00 合计 850.00`;
  const mf = extractPlane(mfText);
  assert.equal(mf.from, '贵阳', '不得被厦门航空抬头中的“厦门”抢占出发地');
  assert.equal(mf.to, '杭州');

  // 东方航空总部在上海，真实航段贵阳→成都
  const muText = `电子发票（普通发票）
销售方名称：中国东方航空股份有限公司
*旅客运输服务*航空客运 贵阳至成都
价税合计 ¥680.00`;
  const mu = extractPlane(muText);
  assert.equal(mu.from, '贵阳');
  assert.equal(mu.to, '成都');

  // 机场名与区县重名映射
  assert.equal(extractCleanCity('西安咸阳国际机场'), '西安');
  assert.equal(extractCleanCity('咸阳国际机场'), '西安');
  assert.equal(extractCleanCity('咸阳机场'), '西安');
  assert.equal(extractCleanCity('咸阳市'), '咸阳');
  assert.equal(extractCleanCity('咸阳站'), '咸阳');
  assert.equal(extractCleanCity('广州白云国际机场'), '广州');
  assert.equal(extractCleanCity('白云机场'), '广州');
  assert.equal(extractCleanCity('重庆江北国际机场'), '重庆');
  assert.equal(extractCleanCity('江北机场'), '重庆');
  assert.equal(extractCleanCity('沙坪坝站'), '重庆');
  assert.equal(extractCleanCity('上海虹桥'), '上海');
  assert.equal(extractCleanCity('北京大兴国际机场'), '北京');
  assert.equal(extractCleanCity('天津滨海国际机场'), '天津');

  assert.equal(formatDestinationName('江北'), '重庆市');
  assert.equal(formatDestinationName('沙坪坝'), '重庆市');
  assert.equal(formatDestinationName('滨海'), '天津市');

  // findCities 支持主要机场枢纽
  assert.deepEqual(findCities('虹桥到大兴'), ['上海', '北京']);
  assert.deepEqual(findCities('龙洞堡→萧山'), ['贵阳', '杭州']);

  // 仅识别出 1 个城市时绝不硬编码 from='凯里'
  const oneCityTrain = extractTrain('电子发票(铁路电子客票)\n2026年08月29日 17:36开 贵阳北站 票价:¥58.00 二等座');
  assert.equal(oneCityTrain.from, '');
  assert.equal(oneCityTrain.to, '');
  assert.ok(oneCityTrain.missingFields.includes('route'));
});

test('batch2.route.chain: 同日高铁+飞机四段联程 HH:mm 排序与无时刻拓扑串联', () => {
  // 乱序导入的同日四段联程（含 HH:mm）
  const scrambledWithTime = [
    { id: 'c', date: '2026-10-10', time: '16:00', from: '北京大兴', to: '贵阳龙洞堡', mode: 'plane' },
    { id: 'a', date: '2026-10-10', time: '08:30', from: '凯里南', to: '贵阳北', mode: 'train' },
    { id: 'd', date: '2026-10-10', time: '20:15', from: '贵阳北', to: '凯里南', mode: 'train' },
    { id: 'b', date: '2026-10-10', time: '12:30', from: '贵阳龙洞堡', to: '北京大兴', mode: 'plane' },
  ];
  assert.deepEqual(sortAndChainLegs(scrambledWithTime).map((x) => x.id), ['a', 'b', 'c', 'd']);

  // 无时刻：去程两段乱序导入 [贵阳→北京, 凯里南→贵阳北] → 拓扑串联 [凯里南→贵阳北, 贵阳→北京]
  const noTimeOut = [
    { id: 'p', date: '2026-10-10', from: '贵阳龙洞堡', to: '北京大兴', mode: 'plane' },
    { id: 't', date: '2026-10-10', from: '凯里南', to: '贵阳北', mode: 'train' },
  ];
  assert.deepEqual(sortAndChainLegs(noTimeOut).map((x) => x.id), ['t', 'p']);

  // 无时刻：返程两段乱序导入 [贵阳北→凯里南, 北京→贵阳] → 拓扑串联 [北京→贵阳, 贵阳北→凯里南]
  const noTimeRet = [
    { id: 't2', date: '2026-10-12', from: '贵阳北', to: '凯里南', mode: 'train' },
    { id: 'p2', date: '2026-10-12', from: '北京大兴', to: '贵阳龙洞堡', mode: 'plane' },
  ];
  const byD = legsByDate({ legs: noTimeRet });
  assert.deepEqual(byD['2026-10-12'].map((x) => x.id), ['p2', 't2']);
});

test('batch2.amount.vat: P0-01 长汉字价税合计防误取不含税合计 & 跨行小写金额', () => {
  const longVat = `电子发票（增值税专用发票）
发票号码：26520000000055556666
开票日期：2026年09月18日
购买方名称：黔东南理工职业学院
销售方名称：北京市某示例大酒店有限公司
*住宿服务*房费 4 300.00 1200.00 6% 72.00
合 计 ¥1200.00 ¥72.00
价税合计（大写） 壹万贰仟叁佰肆拾伍元陆角柒分整 （小写） ¥12345.67
备注：2026-09-14至2026-09-18`;
  const r = extractLodging(longVat);
  assert.equal(r.amount, 12345.67, '价税合计汉字超 18 字时不得误取不含税合计 1200.00');

  // 跨相邻行 (小写) ¥1308.00
  const crossLine = `电子发票（普通发票）
发票号码：26520000000011223344
销售方名称：贵阳示例宾馆
*住宿服务*住宿费 3 400.00 1200.00 9% 108.00
合 计 ¥1200.00 ¥108.00
价税合计（大写）壹仟叁佰零捌元整
（小写） ¥1308.00`;
  const r2 = extractLodging(crossLine);
  assert.equal(r2.amount, 1308, '跨行价税合计必须准确提取 1308.00');
});

test('batch2.intercept: P0-03 红冲负数票、规则5 退改签/保险/市内打车拦截 & 正规长途汽车/船票不误杀', () => {
  // 红冲负数票
  const redInv = `电子发票（普通发票）
发票号码：26520000000099998888
开票日期：2026年09月02日
销项负数
*住宿服务*住宿费 -1 680.00 -680.00
价税合计（大写）（负数）陆佰捌拾元整（小写） ¥-680.00`;
  assert.equal(classify(redInv, '红冲.pdf').kind, 'void-red');
  assert.equal(extractAmounts(redInv).length, 0, '负数金额绝不能被当作正数提取');

  // 退票费
  const refundRail = `电子发票（铁路电子客票）
发票号码：26520000000077776666
开票日期：2026年10月01日
中国铁路 退票费：¥15.00
退票报销凭证`;
  assert.equal(classify(refundRail, 'refund.pdf').kind, 'non-reimbursable');

  // 改签费
  const changeFee = `电子发票（普通发票）
发票号码：26520000000077775555
*运输服务*改签费 价税合计 ¥120.00`;
  assert.equal(classify(changeFee, 'change.pdf').kind, 'non-reimbursable');

  // 航意险 / 交通意外保险
  const insurance = `电子发票（普通发票）
发票号码：26520000000044443333
*保险服务*航空意外伤害保险 价税合计 ¥30.00
备注：航班号 CA1461`;
  assert.equal(classify(insurance, 'ins.pdf').kind, 'non-reimbursable');

  // 滴滴网约车 / 出租车 / 地铁 / 过路费
  assert.equal(classify('滴滴出行电子发票\n*运输服务*客运服务 价税合计 ¥42.50', 'didi.pdf').kind, 'non-reimbursable');
  assert.equal(classify('电子发票（普通发票）\n发票号码：26520000111122223333\n贵阳市出租车客运 价税合计 ¥28.00', 'taxi.pdf').kind, 'non-reimbursable');
  assert.equal(classify('电子发票（普通发票）\n发票号码：26520000111122223334\n*运输服务*轨道交通 地铁车票 价税合计 ¥6.00', 'metro.pdf').kind, 'non-reimbursable');
  assert.equal(classify('电子发票（普通发票）\n发票号码：26520000111122223335\n高速公路通行费 价税合计 ¥120.00', 'etc.pdf').kind, 'non-reimbursable');

  // 正规城际长途汽车客运发票：绝不误杀！
  const busInv = `电子发票（普通发票）
发票号码：26520000000033332222
销售方名称：凯里汽车客运站有限公司
*旅客运输服务*公路客运班车 价税合计 ¥65.00`;
  assert.equal(classify(busInv, '凯里汽车客运站.pdf').kind, 'transport-other', '正规城际长途汽车客运发票严禁误杀');

  // 正常火车票带“退改签规则”免责声明：绝不误杀！
  const normalTrainWithDisclaimer = `电子发票（铁路电子客票）
发票号码：26520000000011110000
凯里南站 G2986 贵阳北站
2026年08月29日 17:36开 二等座 票价:¥58.00
提示：退票改签规定请登录12306办理`;
  assert.equal(classify(normalTrainWithDisclaimer, 'train.pdf').kind, 'train');

  // 轮船票
  const shipInv = `电子发票（普通发票）
发票号码：26520000000022221111
*水路客运*客轮船票 北海→涠洲岛 二等舱 价税合计 ¥180.00`;
  assert.equal(classify(shipInv, 'ship.pdf').kind, 'ship');
  const sd = extractShip(shipInv);
  assert.equal(sd.from, '北海');
  assert.equal(sd.to, '涠洲岛');
  assert.equal(sd.amount, 180);
});

test('batch2.multipage.reclassify: P1-03 多页合并 PDF 自动拆票 & P1-04 手动强制改类重提取', () => {
  // 3 页独立票据合并 PDF → 自动拆成 3 张
  const merged = splitMultiPageTexts([
    { page: 1, text: '电子发票(铁路电子客票)\n发票号码:26520000000000000001\n凯里南站 G2986 贵阳北站\n2026年10月10日 08:30开 二等座 票价:¥58.00' },
    { page: 2, text: '电子发票(铁路电子客票)\n发票号码:26520000000000000002\n贵阳北站 G2985 凯里南站\n2026年10月12日 17:20开 二等座 票价:¥58.00' },
    { page: 3, text: '电子发票(普通发票)\n发票号码:26520000000000000003\n销售方名称:贵阳示例酒店\n*住宿服务*房费 2晚 价税合计 ¥680.00' },
  ], 'merged.pdf');
  assert.equal(merged.length, 3);
  assert.deepEqual(merged.map((g) => g.kind), ['train', 'train', 'lodging']);
  assert.equal(merged[2].data.amount, 680);

  // 同发票号跨 2 页 → 合并为 1 张，不拆分
  const sameInvMulti = splitMultiPageTexts([
    { page: 1, text: '电子发票(普通发票)\n发票号码:26520000000000009999\n销售方名称:贵阳示例酒店\n*住宿服务*房费' },
    { page: 2, text: '电子发票(普通发票)\n发票号码:26520000000000009999\n价税合计 ¥980.00' },
  ], 'hotel.pdf');
  assert.equal(sameInvMulti.length, 0);

  // 多页会议通知 → 不拆分
  const noticeMulti = splitMultiPageTexts([
    { page: 1, text: '关于举办2026年研讨会的通知\n主办单位：某学会\n会议时间：2026年11月1日至3日' },
    { page: 2, text: '会议议程\n报到时间：2026年11月1日\n报到地点：贵州省贵阳市' },
  ], 'notice.pdf');
  assert.equal(noticeMulti.length, 0);

  // P1-04: extractByKind 强制按用户指定类别重跑专属提取器
  const rawPlaneText = `航班号：CA1461 2026年10月10日 12:30 经济舱\n自 贵阳龙洞堡 至 北京大兴\n民航发展基金 50.00 燃油附加费 40.00 合计 990.00`;
  const forcedPlane = extractByKind('plane', rawPlaneText);
  assert.equal(forcedPlane.flight, 'CA1461');
  assert.equal(forcedPlane.from, '贵阳龙洞堡');
  assert.equal(forcedPlane.to, '北京大兴');
  assert.equal(forcedPlane.amount, 900);
  assert.equal(forcedPlane.fee, 90);
});
