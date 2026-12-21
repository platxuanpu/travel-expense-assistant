import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { compute, toCents, fromCents } from '../src/compute.js';
import { approvalForm, detailForm, pasteForm, listForm, collageForm, rmbUpper } from '../src/forms.js';

// 从明细表 HTML 中提取所有数据行（class="dr"）第 6/14/15/17 列（车船/住勤/宿费/杂费）并按整数分累加
function sumDetailColumns(detHtml) {
  const trRe = /<tr class="dr"[^>]*>([\s\S]*?)<\/tr>/g;
  const colCents = { transport: 0, meal: 0, lodging: 0, misc: 0 };
  const stripTags = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
  const sumCellCents = (txt) => {
    if (!txt) return 0;
    return txt.split(/\n+/).map((x) => x.trim()).filter(Boolean).reduce((a, x) => a + toCents(x), 0);
  };
  let m;
  while ((m = trRe.exec(detHtml)) !== null) {
    // 展开 colspan 还原精确 18 列索引
    const tdRe = /<td([^>]*)>([\s\S]*?)<\/td>/g;
    const cols = [];
    let tm;
    while ((tm = tdRe.exec(m[1])) !== null) {
      const spanM = tm[1].match(/colspan="(\d+)"/);
      const span = spanM ? Number(spanM[1]) : 1;
      cols.push(stripTags(tm[2]));
      for (let i = 1; i < span; i++) cols.push('');
    }
    colCents.transport += sumCellCents(cols[6] || '');
    colCents.meal += sumCellCents(cols[14] || '');
    colCents.lodging += sumCellCents(cols[15] || '');
    colCents.misc += sumCellCents(cols[17] || '');
  }
  return colCents;
}

function extractPasteAmountsCents(pasteBodies) {
  let sum = 0;
  for (const b of pasteBodies) {
    const m = b.match(/<td class="k">金\s*额<\/td><td class="v">([0-9.]+)\s*元<\/td>/);
    if (m) sum += toCents(m[1]);
  }
  return sum;
}

// ============================================================
// 第三批端到端平账与单据规范回归测试
// ============================================================

test('batch3.e2e.reconcile: 五套单据表内纵向加总 === 小计 === 总计 === 报销清单 === 粘贴单（含超标核减双口径 & 区间外宿费）', () => {
  const state = {
    travelers: '王院长(州级) 李老师(县级)',
    companions: '',
    level: 'county',
    department: '教务处',
    purpose: '学术交流与教学研讨',
    basisDoc: '关于举办全国高校教学研讨会的通知',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-13',
    routeDisplayMode: 'direct',
    routeNameMode: 'station',
    pasteAmountMode: 'claimed',
    legs: [
      { id: 'l1', fileId: 'f1', mode: 'train', date: '2026-10-10', time: '08:30', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '二等座', amount: 63, fee: 0 },
      { id: 'l2', fileId: 'f2', mode: 'plane', date: '2026-10-10', time: '12:30', from: '贵阳龙洞堡', to: '北京大兴', flight: 'CZ3683', seatClass: '经济舱', amount: 1003.3, fee: 86.7 },
      { id: 'l3', fileId: 'f3', mode: 'plane', date: '2026-10-12', time: '16:00', from: '北京大兴', to: '贵阳龙洞堡', flight: 'CZ3684', seatClass: '公务舱', passenger: '李老师', amount: 2500, fee: 90, approvedAmount: 1000 },
      { id: 'l4', fileId: 'f4', mode: 'train', date: '2026-10-12', time: '20:15', from: '贵阳北', to: '凯里南', trainNo: 'G2987', seatClass: '二等座', amount: 63, fee: 0 },
    ],
    lodging: [
      // 故意让 checkIn 早于 start 1 天（2026-10-09），检验 P0-06 区间外宿费绝不丢失！
      // 2人（州650 + 县500 = 1150/晚）住 2 晚，限额 2300；实花 2600 -> 实报 2300，自理 300
      { id: 'h1', fileId: 'f5', hotel: '北京示例大酒店', city: '北京', checkIn: '2026-10-09', checkOut: '2026-10-11', nights: 2, amount: 2600 },
    ],
    misc: [
      { id: 'm1', fileId: 'f6', item: '会务注册费', date: '2026-10-11', amount: 800 },
    ],
    files: [
      { id: 'f1', name: 't1.pdf', kind: 'train', status: 'done', previewUrl: 'data:image/png;base64,AA==' },
      { id: 'f2', name: 'p1.pdf', kind: 'plane', status: 'done', previewUrl: 'data:image/png;base64,BB==' },
      { id: 'f3', name: 'p2.ofd', ext: 'ofd', kind: 'plane', status: 'done', previewUrl: '', data: { invoiceNo: '26119000000099990001', amount: 2590 } },
      { id: 'f4', name: 't2.pdf', kind: 'train', status: 'done', previewUrl: 'data:image/png;base64,CC==' },
      { id: 'f5', name: 'h1.pdf', kind: 'lodging', status: 'done', previewUrl: 'data:image/png;base64,DD==' },
      { id: 'f6', name: 'm1.pdf', kind: 'invoice-other', status: 'done', previewUrl: 'data:image/png;base64,EE==' },
    ],
  };

  const c = compute(state);
  assert.equal(c.primaryLevel, 'prefecture');
  assert.equal(c.canExport, true);
  assert.equal(c.invoiceCount, 6);

  // 1) 明细表纵向列加总严格等于 c 各分项小计和总计
  const det = detailForm(state);
  const detHtml = det.bodies.join('');
  const sums = sumDetailColumns(detHtml);
  assert.equal(sums.transport, c.transportCents, '明细表车船费列之和必须严格等于 c.transport');
  assert.equal(sums.meal, c.mealCents, '明细表住勤费列之和必须严格等于 c.meal');
  assert.equal(sums.lodging, c.lodgingClaimCents, '明细表宿费列之和（含区间外宿费）必须严格等于 c.lodgingClaim');
  assert.equal(sums.misc, c.miscTotalCents + c.transitCents, '明细表杂费列之和必须严格等于 miscTotal + transit');
  assert.equal(sums.transport + sums.meal + sums.lodging + sums.misc, c.totalCents, '明细表全部列加总必须严格等于报销总额');
  assert.ok(detHtml.includes(rmbUpper(c.total)));
  assert.ok(detHtml.includes('州级及相当职务'), '明细表必须显示括号解析出的主出差人规范职级全称');
  assert.ok(detHtml.includes('<td class="fill nw sm">2</td>'), '2人合单住勤费·日数必须按人头填写 2');

  // 2) 报销清单各行之和严格等于 c.total
  const itemsSumCents = c.items.reduce((a, it) => a + toCents(it.amount), 0);
  assert.equal(itemsSumCents, c.totalCents);
  const list = listForm(state);
  assert.ok(list.css.includes('table-header-group'), '清单 CSS 必须启用跨页表头重复');
  assert.ok(list.css.includes('break-inside:avoid'), '清单 CSS 必须防止签字栏孤行');

  // 3) 粘贴单合一（1 页）、实报口径金额 === transport + lodgingClaim + miscTotal
  const pasteClaimed = pasteForm(state);
  assert.equal(pasteClaimed.bodies.length, 1, '全部合规票据必须合并至同一张粘贴单');
  assert.equal(
    extractPasteAmountsCents(pasteClaimed.bodies),
    c.transportCents + c.lodgingClaimCents + c.miscTotalCents,
    '实报口径下粘贴单金额必须等于 核定交通 + 核定住宿 + 其他费用'
  );
  assert.ok(pasteClaimed.bodies[0].includes('<td class="k">原始单据张数</td><td class="v">6张</td>'));
  assert.ok(pasteClaimed.bodies[0].includes('实报凭证核定额'));

  // 4) 粘贴单切换为“原票票面额”口径：全表统一按票面金额汇总
  const pasteRaw = pasteForm({ ...state, pasteAmountMode: 'raw' });
  assert.equal(pasteRaw.bodies.length, 1);
  assert.equal(
    extractPasteAmountsCents(pasteRaw.bodies),
    c.legRawSumCents + c.lodgingTotalCents + c.miscTotalCents,
    '票面口径下粘贴单金额必须严格等于 票面交通 + 票面住宿 + 其他费用'
  );
  assert.ok(pasteRaw.bodies[0].includes('原票票面总额'));

  // 5) 拼版附件包含 OFD 占位框，绝不静默漏印
  const colHtml = collageForm(state).bodies.join('');
  assert.ok(colHtml.includes('OFD 电子原件占位提示'), 'OFD 发票在拼版附件中必须生成占位提示框');
  assert.ok(colHtml.includes('共 6 张'));
});

test('batch3.rank.route.modes: 职级规范全称防截断、中转写法双模式开关、仅返程票不反写、car 勾选长途客车', () => {
  const transferState = {
    travelers: '张明',
    level: 'county',
    department: '教务处',
    purpose: '调研',
    destination: '北京市',
    start: '2026-10-10',
    end: '2026-10-12',
    fillDate: '2026-10-13',
    legs: [
      { id: 'l2', mode: 'plane', date: '2026-10-10', time: '12:30', from: '贵阳龙洞堡', to: '北京大兴', flight: 'CZ3683', seatClass: '经济舱', amount: 1000, fee: 90 },
      { id: 'l1', mode: 'train', date: '2026-10-10', time: '08:30', from: '凯里南', to: '贵阳北', trainNo: 'G2986', seatClass: '二等座', amount: 63, fee: 0 },
      { id: 'l4', mode: 'train', date: '2026-10-12', time: '20:15', from: '贵阳北', to: '凯里南', trainNo: 'G2987', seatClass: '二等座', amount: 63, fee: 0 },
      { id: 'l3', mode: 'plane', date: '2026-10-12', time: '16:00', from: '北京大兴', to: '贵阳龙洞堡', flight: 'CZ3684', seatClass: '经济舱', amount: 1000, fee: 90 },
    ],
    lodging: [],
    misc: [],
    files: [],
  };

  // 默认 direct + city（标准城市名）且出差人栏仅显示纯姓名
  const apprDirect = approvalForm(transferState).bodies[0];
  assert.ok(apprDirect.includes('凯里→北京'), '默认首尾直达+标准城市不应丢失主航段');
  assert.ok(apprDirect.includes('北京→凯里'));
  assert.ok(apprDirect.includes('<td class="lbl">出差人员</td><td colspan="4" class="fill">张明</td>'), '审批单出差人员必须仅显示纯姓名，严禁拼接职级或部门');

  // 显式切换为 station 模式时保留票面站名/机场名
  const apprStation = approvalForm({ ...transferState, routeNameMode: 'station' }).bodies[0];
  assert.ok(apprStation.includes('凯里南→北京大兴'));
  assert.ok(apprStation.includes('北京大兴→凯里南'));

  // 明细表严禁截断为“县级”
  const detDirect = detailForm(transferState).bodies[0];
  assert.ok(detDirect.includes('县级及以下'), '明细表职别栏必须显示规范全称“县级及以下”');
  assert.ok(!detDirect.includes('>县级<'), '严禁在职别栏简写为“县级”');
  assert.ok(!detDirect.includes('position:absolute;right:0'), '明细表标题日期不得用绝对定位防挤压');

  // 切换为 chain + city
  const apprChainCity = approvalForm({ ...transferState, routeDisplayMode: 'chain', routeNameMode: 'city' }).bodies[0];
  assert.ok(apprChainCity.includes('凯里→贵阳→北京'), '中转链+标准城市模式应输出 凯里→贵阳→北京');
  assert.ok(apprChainCity.includes('北京→贵阳→凯里'));

  // 明细表 chain 模式同日分段展示（10-10 两行 + 10-11 一行 + 10-12 两行 = 5 行），总车船费不重算
  const detChain = detailForm({ ...transferState, routeDisplayMode: 'chain', routeNameMode: 'city' }).bodies[0];
  const chainSums = sumDetailColumns(detChain);
  const c = compute(transferState);
  assert.equal(chainSums.transport, c.transportCents);
  assert.equal(chainSums.meal, c.mealCents);
  assert.equal(chainSums.misc, c.transitCents);

  // 仅一张返程票：审批单绝不把返程印成去程！
  const onlyRet = approvalForm({
    ...transferState,
    destination: '贵州省贵阳市',
    legs: [{ id: 'r1', mode: 'car', date: '2026-10-12', from: '贵阳北', to: '凯里南', amount: 80 }],
  }).bodies[0];
  assert.ok(onlyRet.includes('凯里→贵阳'), '仅有返程票时去程应镜像推断为凯里→贵阳（标准城市）');
  assert.ok(onlyRet.includes('贵阳→凯里'));
  assert.ok(onlyRet.includes('<span class="box">√</span>'), '非公务派车 car 模式审批单必须打勾长途客车');
});

test('batch3.paste.pagination: 超 10 条自动顺延分页 + invoiceCountOverride 联动恒等', () => {
  const legs = Array.from({ length: 12 }, (_, i) => ({
    id: `l${i}`,
    fileId: `f${i}`,
    mode: 'train',
    date: '2026-10-10',
    from: '凯里南',
    to: '贵阳北',
    trainNo: `G${2000 + i}`,
    seatClass: '二等座',
    amount: 60,
    fee: 0,
  }));
  const files = legs.map((l, i) => ({ id: `f${i}`, name: `t${i}.pdf`, kind: 'train', status: 'done' }));
  const state = {
    travelers: '张三',
    level: 'county',
    destination: '贵州省贵阳市',
    start: '2026-10-10',
    end: '2026-10-11',
    fillDate: '2026-10-11',
    invoiceCountOverride: 15,
    legs,
    lodging: [],
    misc: [],
    files,
  };
  const paste = pasteForm(state);
  assert.equal(paste.bodies.length, 2, '12 条票据按每页 10 条应顺延分页为 2 页');
  assert.ok(paste.bodies[0].includes('<td class="k">原始单据张数</td><td class="v">10张</td>'), '第 1 页原始单据张数栏仅显示纯“10张”');
  assert.ok(paste.bodies[1].includes('<td class="k">原始单据张数</td><td class="v">2张</td>'), '末页原始单据张数栏仅显示纯“2张”，无括号说明');
  assert.ok(paste.bodies[1].includes('全单申报共 15张'), '末页用途说明底部应保留全单申报总张数汇总');
  assert.equal(extractPasteAmountsCents(paste.bodies), 12 * 6000);
  assert.ok(paste.bodies[1].includes('全单累计总金额：720.00 元'));
});

test('batch3.engineering: GitHub Actions release.yml 就位且 .gitignore 涵盖 records/draft_files/', () => {
  const wfPath = path.resolve('.github/workflows/release.yml');
  assert.equal(fs.existsSync(wfPath), true, 'P3-01: .github/workflows/release.yml 必须存在');
  const gi = fs.readFileSync(path.resolve('.gitignore'), 'utf-8');
  assert.ok(gi.includes('records/'), '.gitignore 必须忽略 records/');
  assert.ok(gi.includes('records/draft_files/'), '.gitignore 必须显式忽略 records/draft_files/');
});
