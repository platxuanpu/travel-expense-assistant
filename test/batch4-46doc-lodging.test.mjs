import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LODGING_SOURCE_DOC,
  LODGING_IN_PROVINCE,
  LODGING_OUT_PROVINCE,
  locate,
  getLodgingStandardForDate,
  isPeakDate,
  searchLodgingStandards,
} from '../src/rules.js';
import { compute } from '../src/compute.js';
import { approvalForm, pasteForm } from '../src/forms.js';

// ============================================================
// 第四批回归测试：46 号文全表页码溯源完整性、海口 12 月旺季复现、
// 跨淡旺季逐晚拆算、开票日期防误判、原表勘误项、速查 API 与新默认值
// ============================================================

test('batch4.metadata: 46号文全部住宿标准条目均具备非空有效来源、表名与准确 PDF 页码(13-17)', () => {
  for (const area of LODGING_IN_PROVINCE) {
    assert.equal(area.sourceDoc, LODGING_SOURCE_DOC);
    assert.equal(area.pdfPage, 17, `省内条目「${area.name}」必须标注原PDF第17页`);
    assert.equal(area.tablePage, 1);
    assert.ok(area.sourceTable && area.sourceTable.includes('附件1-2'));
    assert.ok(area.sourcePage && area.sourcePage.includes('第17页'));
    assert.ok(area.entryName && area.entryName.length > 0);
  }

  let outCount = 0;
  for (const prov of LODGING_OUT_PROVINCE) {
    for (const area of prov.areas) {
      outCount += 1;
      assert.equal(area.sourceDoc, LODGING_SOURCE_DOC);
      assert.ok(area.pdfPage >= 13 && area.pdfPage <= 16, `省外条目「${prov.province}·${area.name}」PDF页码应在 13-16 之间，实际 ${area.pdfPage}`);
      assert.equal(area.pdfPage, 12 + area.tablePage);
      assert.ok(area.sourceTable && area.sourceTable.includes('附件1-1'));
      assert.ok(area.sourcePage && area.sourcePage.includes(`第${area.pdfPage}页`));
      assert.ok(area.entryName && area.entryName.length > 0);
      assert.equal(area.std.length, 3);
      if (area.peak) {
        assert.ok(Array.isArray(area.peak.ranges) && area.peak.ranges.length > 0);
        assert.ok(area.peak.label && area.peak.label.length > 0);
        assert.equal(area.peak.std.length, 3);
      }
    }
  }
  assert.ok(outCount >= 65, `省外细分标准条目数应覆盖全部原表（当前 ${outCount} 条）`);
});

test('batch4.haikou.case: 实测复现——海口 12 月科级干部 450 元/天（绝不按平季 350 误判超标）且绝不误用开票日期', () => {
  // 1) 实测案例：海口 2026-12-10 至 2026-12-13（3 晚），县级及以下（科级干部），发票 1290 元（430元/晚 <= 450元/晚）
  //    故意把 invoiceDate 设在平季 2026-03-05，确认系统绝不误用开票日期！
  const haikouDec = compute({
    travelers: '张明',
    level: 'county',
    destination: '海南省海口市',
    start: '2026-12-10',
    end: '2026-12-13',
    legs: [{ id: 'l1', date: '2026-12-10', from: '贵阳', to: '海口', mode: 'plane', amount: 800 }],
    lodging: [{
      id: 'h1',
      hotel: '海口示例酒店',
      city: '海口',
      checkIn: '2026-12-10',
      checkOut: '2026-12-13',
      invoiceDate: '2026-03-05', // 平季开票日！绝不能按 3 月计算
      nights: 3,
      amount: 1290,
    }],
    misc: [],
    files: [],
  });
  assert.equal(haikouDec.nightly, 450);
  assert.equal(haikouDec.lodgingHasPeak, true);
  assert.equal(haikouDec.lodgingLimit, 1350, '海口12月旺季 3晚 × 450 = 1350 元');
  assert.equal(haikouDec.lodgingClaim, 1290, '1290 <= 1350 应全额实报，绝不判超标！');
  assert.equal(haikouDec.lodgingPdfPage, 15);
  assert.ok(haikouDec.warnings.some((w) => w.level === 'ok' && /1350\.00/.test(w.msg) && /原PDF第15页/.test(w.msg)));
  assert.ok(!haikouDec.warnings.some((w) => /超过总限额/.test(w.msg)), '绝不应触发超限额警告');

  // 2) 未填 checkIn 但行程开始日在 12 月：按 start 推算旺季（不用 invoiceDate）
  const noCheckIn = compute({
    travelers: '张明',
    level: 'county',
    destination: '海口市',
    start: '2026-12-01',
    end: '2026-12-03',
    legs: [],
    lodging: [{ id: 'h1', hotel: '海口酒店', invoiceDate: '2026-06-01', nights: 2, amount: 880 }],
    misc: [],
    files: [],
  });
  assert.equal(noCheckIn.lodgingLimit, 900);
  assert.equal(noCheckIn.lodgingClaim, 880);
  assert.ok(noCheckIn.warnings.some((w) => /未填实际入住日期/.test(w.msg)));
});

test('batch4.crossSeason: 跨淡旺季月份入住按每一晚实际日期精准拆算（含洛阳 4-5月上旬精确到日）', () => {
  // 海口 10-30 至 11-02（10-30平350 + 10-31平350 + 11-01旺450 = 1150）
  const hkCross = compute({
    travelers: '张明',
    level: 'county',
    destination: '海口市',
    start: '2026-10-30',
    end: '2026-11-02',
    legs: [],
    lodging: [{ id: 'h1', city: '海口', checkIn: '2026-10-30', checkOut: '2026-11-02', nights: 3, amount: 1200 }],
    misc: [],
    files: [],
  });
  assert.equal(hkCross.lodgingCrossSeason, true);
  assert.equal(hkCross.lodgingLimit, 1150);
  assert.equal(hkCross.lodgingClaim, 1150);
  assert.ok(hkCross.lodgingBreakdownText.includes('10月平季2晚×350元') && hkCross.lodgingBreakdownText.includes('11月旺季1晚×450元'));

  // 洛阳 4月-5月上旬（精确到 5月10日！05-09旺500 + 05-10旺500 + 05-11平330 = 1330）
  const lyLoc = locate('河南省洛阳市');
  assert.equal(isPeakDate(lyLoc.peak, '2026-05-10'), true);
  assert.equal(isPeakDate(lyLoc.peak, '2026-05-11'), false);
  const lyCross = compute({
    travelers: '张明',
    level: 'county',
    destination: '洛阳市',
    start: '2026-05-09',
    end: '2026-05-12',
    legs: [],
    lodging: [{ id: 'h1', city: '洛阳', checkIn: '2026-05-09', checkOut: '2026-05-12', nights: 3, amount: 1300 }],
    misc: [],
    files: [],
  });
  assert.equal(lyCross.lodgingLimit, 1330);
  assert.equal(lyCross.lodgingClaim, 1300);

  // 三亚 10-4月旺季：04-29旺480 + 04-30旺480 + 05-01平400 = 1360
  const syCross = compute({
    travelers: '张明', level: 'county', destination: '三亚市',
    start: '2026-04-29', end: '2026-05-02', legs: [],
    lodging: [{ id: 'h1', checkIn: '2026-04-29', checkOut: '2026-05-02', nights: 3, amount: 1400 }],
    misc: [], files: [],
  });
  assert.equal(syCross.lodgingLimit, 1360);

  // 张家口 7-9月、11-3月旺季：10-31平350 + 11-01旺525 = 875
  const zjkCross = compute({
    travelers: '张明', level: 'county', destination: '张家口市',
    start: '2026-10-31', end: '2026-11-02', legs: [],
    lodging: [{ id: 'h1', checkIn: '2026-10-31', checkOut: '2026-11-02', nights: 2, amount: 900 }],
    misc: [], files: [],
  });
  assert.equal(zjkCross.lodgingLimit, 875);

  // 桂林 1-2月、7-9月旺季：2026-02-27旺430 + 02-28旺430 + 03-01平330 = 1190
  const glCross = compute({
    travelers: '张明', level: 'county', destination: '桂林市',
    start: '2026-02-27', end: '2026-03-02', legs: [],
    lodging: [{ id: 'h1', checkIn: '2026-02-27', checkOut: '2026-03-02', nights: 3, amount: 1190 }],
    misc: [], files: [],
  });
  assert.equal(glCross.lodgingLimit, 1190);

  // 西宁 6-9月旺季：09-29旺530 + 09-30旺530 + 10-01平350 = 1410
  const xnCross = compute({
    travelers: '张明', level: 'county', destination: '西宁市',
    start: '2026-09-29', end: '2026-10-02', legs: [],
    lodging: [{ id: 'h1', checkIn: '2026-09-29', checkOut: '2026-10-02', nights: 3, amount: 1410 }],
    misc: [], files: [],
  });
  assert.equal(xnCross.lodgingLimit, 1410);
});

test('batch4.corrections: 原PDF核正错误项（贵州省内市州省级750、克州320、澄迈/琼海旺季、果洛无旺季、内蒙古旺季县市、承德原表印数580）', () => {
  // 贵州省内市州城区省级为 750（非 800）
  assert.equal(locate('遵义').lodging[0], 750);
  assert.equal(locate('凯里').lodging[0], 750);
  assert.equal(locate('都匀').pdfPage, 17);

  // 新疆克州单列 800/480/320（非 340）
  assert.deepEqual(locate('新疆克州').lodging, [800, 480, 320]);
  assert.equal(locate('克孜勒苏').lodging[2], 320);

  // 海南细分：澄迈 11-2月 450；琼海 3月 450；儋州 3月 350（无旺季）
  assert.equal(getLodgingStandardForDate(locate('海南澄迈'), 2, '2026-12-10').rate, 450);
  assert.equal(getLodgingStandardForDate(locate('海南澄迈'), 2, '2026-03-10').rate, 350);
  assert.equal(getLodgingStandardForDate(locate('海南琼海'), 2, '2026-03-10').rate, 450);
  assert.equal(getLodgingStandardForDate(locate('海南儋州'), 2, '2026-12-10').rate, 350);

  // 青海：玉树州 7月旺季 450；果洛州 7月无旺季 300
  assert.equal(getLodgingStandardForDate(locate('青海玉树州'), 2, '2026-07-15').rate, 450);
  assert.equal(getLodgingStandardForDate(locate('青海果洛州'), 2, '2026-07-15').rate, 300);

  // 吉林省四平市不应误撞吉林市；吉林市 8月 420，长春市 8月 350
  assert.equal(getLodgingStandardForDate(locate('吉林省四平市'), 2, '2026-08-10').rate, 300);
  assert.equal(getLodgingStandardForDate(locate('吉林市'), 2, '2026-08-10').rate, 420);
  assert.equal(getLodgingStandardForDate(locate('吉林省长春市'), 2, '2026-08-10').rate, 350);

  // 内蒙古旺季县市
  assert.equal(getLodgingStandardForDate(locate('海拉尔'), 2, '2026-08-10').rate, 480);
  assert.equal(getLodgingStandardForDate(locate('二连浩特'), 2, '2026-08-10').rate, 400);
  assert.equal(getLodgingStandardForDate(locate('额济纳旗'), 2, '2026-10-02').rate, 480);
  assert.equal(getLodgingStandardForDate(locate('额济纳旗'), 2, '2026-08-10').rate, 320);

  // 河北承德 7-9月 原表印数 580
  const chengde = getLodgingStandardForDate(locate('承德市'), 2, '2026-08-10');
  assert.equal(chengde.rate, 580);
  assert.ok(chengde.note.includes('原表印数'));

  // 黑龙江牡丹江 6-8月 360；哈尔滨 7-9月 420
  assert.equal(getLodgingStandardForDate(locate('牡丹江'), 2, '2026-07-10').rate, 360);
  assert.equal(getLodgingStandardForDate(locate('哈尔滨'), 2, '2026-07-10').rate, 420);
  assert.equal(getLodgingStandardForDate(locate('哈尔滨'), 2, '2026-06-10').rate, 350);

  // 山东烟台/威海/日照 7-9月 450；济南无旺季 380
  assert.equal(getLodgingStandardForDate(locate('威海市'), 2, '2026-08-10').rate, 450);
  assert.equal(getLodgingStandardForDate(locate('济南市'), 2, '2026-08-10').rate, 380);
});

test('batch4.search.defaults: 速查API支持机场名模糊搜索 + 默认站点格式(标准城市)与粘贴口径(原票票面额)', () => {
  // 机场别名模糊检索
  const ml = searchLodgingStandards('美兰机场', { checkIn: '2026-12-10', checkOut: '2026-12-12', level: 'county' });
  assert.ok(ml.length >= 1);
  assert.equal(ml[0].active.rate, 450);
  assert.equal(ml[0].active.isPeak, true);
  assert.equal(ml[0].pdfPage, 15);
  assert.equal(ml[0].breakdown.totalCents, 90000);

  const xy = searchLodgingStandards('咸阳机场', { checkIn: '2026-06-10', level: 'county' });
  assert.equal(xy[0].active.rate, 350, '咸阳机场必须映射西安(350)而非咸阳(260)');

  // 新默认值校验：站点格式默认 'city'（标准城市）、粘贴口径默认 'raw'（原票票面额）
  const st = {
    travelers: '张明',
    level: 'county',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-12',
    legs: [
      { id: 'l1', mode: 'train', date: '2026-10-10', from: '凯里南', to: '北京西', trainNo: 'G82', seatClass: '商务座', amount: 3200, fee: 0, approvedAmount: 1000 },
    ],
    lodging: [
      { id: 'h1', hotel: '北京酒店', checkIn: '2026-10-10', checkOut: '2026-10-12', nights: 2, amount: 1200 },
    ],
    misc: [],
    files: [],
  };
  const appr = approvalForm(st).bodies[0];
  assert.ok(appr.includes('凯里→北京'), '默认站点格式必须为标准城市名（凯里→北京）');
  const paste = pasteForm(st).bodies[0];
  assert.ok(paste.includes('原票票面总额'), '默认粘贴口径必须为原票票面额');
  assert.ok(paste.includes('4400.00 元'), '默认粘贴口径金额应为原票票面合计 3200+1200=4400.00');
});
