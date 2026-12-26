import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { compute } from '../src/compute.js';
import { approvalForm, detailForm, pasteForm, listForm, collageForm, toMergedHtml, DOC_LIST } from '../src/forms.js';
import { buildTravelOriginalArchivePlan, sanitizeFileToken } from '../src/organizer.js';

function makeSampleState() {
  return {
    travelers: '林老师',
    companions: '',
    students: '陈同学',
    level: 'lecturer',
    department: '信息工程系',
    purpose: '参加省级职业教育技能大赛',
    basisDoc: '关于举办省级职业教育技能大赛的通知',
    destination: '贵州省贵阳市',
    start: '2026-11-10',
    end: '2026-11-12',
    fillDate: '2026-11-12',
    routeNameMode: 'city',
    pasteAmountMode: 'raw',
    pasteHighContrast: true,
    legs: [
      { id: 'l2', fileId: 'f_back', mode: 'train', date: '2026-11-12', time: '16:40', from: '贵阳北', to: '凯里南', trainNo: 'G2987', seatClass: '二等座', passenger: '林老师', amount: 63, fee: 0, invoiceNo: '26520000000099990002' },
      { id: 'l1', fileId: 'f_go', mode: 'train', date: '2026-11-10', time: '08:30', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '二等座', passenger: '林老师', amount: 63, fee: 0, invoiceNo: '26520000000099990001' },
    ],
    lodging: [
      { id: 'h1', fileId: 'f_hotel', hotel: '贵阳观山湖/星辰*酒店', checkIn: '2026-11-10', checkOut: '2026-11-12', nights: 2, amount: 680, city: '贵阳', invoiceNo: '26520000000088881234' },
    ],
    misc: [
      { id: 'm1', fileId: 'f_misc', item: '竞赛报名/注册费', amount: 200, date: '2026-11-10', invoiceNo: '26520000000077775678' },
    ],
    files: [
      { id: 'f_go', name: 'go_ticket.pdf', ext: 'pdf', kind: 'train', status: 'done', rawFileId: 'raw_go', data: { invoiceNo: '26520000000099990001', amount: 63 } },
      { id: 'f_back', name: 'back_ticket.ofd', ext: 'ofd', kind: 'train', status: 'done', rawFileId: 'raw_back', data: { invoiceNo: '26520000000099990002', amount: 63 } },
      { id: 'f_hotel', name: 'hotel_inv.pdf', ext: 'pdf', kind: 'lodging', status: 'done', rawFileId: 'raw_hotel', data: { invoiceNo: '26520000000088881234', amount: 680 } },
      { id: 'f_misc', name: 'reg_fee.jpg', ext: 'jpg', kind: 'invoice-other', status: 'done', rawFileId: 'raw_misc', data: { invoiceNo: '26520000000077775678', amount: 200 } },
      { id: 'f_doc', name: 'notice.docx', ext: 'docx', kind: 'doc', status: 'done', rawFileId: 'raw_doc', data: { title: '关于举办省级职业教育技能大赛的通知' } },
      { id: 'f_folio', name: 'folio.pdf', ext: 'pdf', kind: 'lodging-folio', status: 'done', rawFileId: 'raw_folio', data: { hotel: '贵阳观山湖星辰酒店' } },
      { id: 'f_taxi', name: 'city_taxi.pdf', ext: 'pdf', kind: 'non-reimbursable', status: 'done', reason: '市内打车费由市内交通补助包干，不予另行报销', data: { amount: 35 } },
    ],
  };
}

test('batch10.mergedPrintCssIsolation: 合并纵向打印严格 CSS 作用域隔离且零串扰，审批单标题与粘贴单高对比达标', () => {
  const st = makeSampleState();
  const merged = toMergedHtml([
    { id: 'approval', doc: approvalForm(st) },
    { id: 'detail', doc: detailForm(st) },
    { id: 'list', doc: listForm(st) },
    { id: 'collage', doc: collageForm(st) },
  ], 'portrait');

  // 1) 四套单据均被独立作用域容器包裹
  assert.ok(merged.includes('class="doc merged-page doc-scope-approval"'));
  assert.ok(merged.includes('class="doc merged-page doc-scope-detail"'));
  assert.ok(merged.includes('class="doc merged-page doc-scope-list"'));
  assert.ok(merged.includes('class="doc merged-page doc-scope-collage"'));

  // 2) 每套单据特有规则严格前缀化，不出现裸露 .doc td 跨表覆盖
  assert.ok(merged.includes('.doc.doc-scope-list td{padding:1.5mm 2mm}'));
  assert.ok(merged.includes('.doc.doc-scope-detail .lbl10{'));
  assert.ok(merged.includes('.doc.doc-scope-collage .inv-slot{'));
  assert.ok(!merged.includes('\n.doc td{padding:1.5mm 2mm}') && !merged.includes('}.doc td{padding:1.5mm 2mm}'), 'list 的 td padding 规则绝不能无前缀泄漏到审批单与明细表');

  // 3) 红线：《出差审批单》标题保持固定不变
  assert.ok(merged.includes('黔东南州州级党政机关国内公务差旅审批单'));

  // 4) 黑白激光打印机粘贴单高对比打印模式
  const pasteHc = pasteForm(st);
  assert.ok(pasteHc.bodies[0].includes('class="paste paste-hc"'), '默认应开启粘贴单黑白高对比打印类');
  assert.ok(pasteHc.css.includes('.paste.paste-hc td{border-color:#111!important'), '黑白打印 @media print 须强化边框为 #111');
  const pasteNormal = pasteForm({ ...st, pasteHighContrast: false });
  assert.ok(!pasteNormal.bodies[0].includes('paste-hc'), '关闭高对比开关后不应包含 paste-hc');

  // 5) 第 4 页签文案标明「核算说明(选交)」
  const listMeta = DOC_LIST.find((d) => d.id === 'list');
  assert.equal(listMeta?.shortName, '核算说明(选交)');
});

test('batch10.taskC1.originalArchive: 按明细同序生成规范原票命名、非法字符清洗、扩展名保真与归档清单说明', () => {
  assert.equal(sanitizeFileToken('测试/名称:含*非法?字符<>|'), '测试名称含非法字符');

  const st = makeSampleState();
  const c = compute(st);
  const plan = buildTravelOriginalArchivePlan(st, c);

  assert.equal(plan.subDir, '原票归档');
  assert.equal(plan.items.length, 6, '应归档 2 张交通 + 1 张住宿 + 1 张其他 + 1 份通知 + 1 份酒店水单，不含市内打车拦截票');
  assert.equal(plan.skipped.length, 1, '被拦截的市内打车票应进入 skipped 说明');

  // 校验按明细排序（去程 11-10 在前，返程 11-12 在后，且保留原始扩展名 .pdf / .ofd / .jpg / .docx）
  assert.equal(plan.items[0].targetName, '01_交通_2026-11-10_凯里-贵阳_G2986_林老师_63元_99990001.pdf');
  assert.equal(plan.items[0].rawFileId, 'raw_go');
  assert.equal(plan.items[1].targetName, '02_交通_2026-11-12_贵阳-凯里_G2987_林老师_63元_99990002.ofd');
  assert.equal(plan.items[1].rawFileId, 'raw_back');
  assert.equal(plan.items[2].targetName, '03_住宿_2026-11-10_贵阳观山湖星辰酒店_2晚_680元_88881234.pdf');
  assert.equal(plan.items[3].targetName, '04_其他_2026-11-10_竞赛报名注册费_200元_77775678.jpg');
  assert.ok(plan.items[4].targetName.startsWith('附件_通知_') && plan.items[4].targetName.endsWith('.docx'));
  assert.ok(plan.items[5].targetName.startsWith('附单_酒店水单_') && plan.items[5].targetName.endsWith('.pdf'));

  // 校验所有目标文件名绝不含路径非法字符
  for (const it of plan.items) {
    assert.ok(!/[<>:"/\\|?*]/.test(it.targetName), `非法文件名字符残留: ${it.targetName}`);
  }

  // 校验《归档清单说明.txt》内容完整
  assert.ok(plan.manifestText.includes('01_交通_2026-11-10_凯里-贵阳_G2986_林老师_63元_99990001.pdf'));
  assert.ok(plan.manifestText.includes('city_taxi.pdf'));
  assert.ok(plan.manifestText.includes('未压缩或篡改数字签名'));
});

test('batch10.uiAndMemoryGuards: 渐进披露首屏、5秒自检弹窗与高清拼版画布内存释放静态校验', () => {
  const html = fs.readFileSync(path.resolve('src/index.html'), 'utf-8');
  const appJs = fs.readFileSync(path.resolve('src/app.js'), 'utf-8');
  const parseJs = fs.readFileSync(path.resolve('src/parse.js'), 'utf-8');

  // 渐进披露与新控件 DOM 完整性
  for (const id of [
    'advDrawer', 'advBadge', 'fBoardMode', 'fStudents',
    'fMealPersonDays', 'fTransitPersonDays', 'btnOpenFolder',
    'filesBar', 'btnToggleFiles', 'btnLayoutMenu', 'layoutPopover',
    'fPasteHighContrast', 'exportOverlay', 'exportDocChecks',
    'exportChecklist', 'chkExportOrig', 'chkCleanAfterExport',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `src/index.html 应包含控件 #${id}`);
  }

  // 5秒自检弹窗 + 合并打印 + Task C1 接线
  assert.ok(appJs.includes('toMergedHtml('), 'app.js 须调用 toMergedHtml 合并打印纵向单据');
  assert.ok(appJs.includes('buildTravelOriginalArchivePlan('), 'app.js 须调用 buildTravelOriginalArchivePlan 导出原票归档');
  assert.ok(appJs.includes('0.5 万元'), '5秒自检弹窗须包含 0.5 万元分管院领导签字阈值提醒');

  // 高清 2200px 拼版与画布内存安全释放（防 16 张大票 OOM）
  assert.ok(parseJs.includes('renderPdfPage(pdf, 1, 2.4)') && parseJs.includes('blobToDataUrl(p1Blob, 2200, 0.94)'));
  assert.ok(parseJs.includes('canvas.width = 0') && parseJs.includes('bitmap?.close'));
});
