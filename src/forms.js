// ============================================================
// 单据 HTML 模板：按原件 1:1 复刻（A4 打印 / 预览）
//   approval = 《黔东南州州级党政机关国内公务差旅审批单》(docx 表0)
//   detail   = 《旅差费报销明细表》(docx 表1，18 列)
//   paste    = 《原始单据粘贴单》(pdf 原件，横向，右侧表格)
//   list     = 差旅费报销清单（填写依据）
// ============================================================
import { compute, travelersList, legsByDate, MODE_LABEL } from './compute.js';
import { RULES, levelLabel } from './rules.js';
import { fmtDateCN, fmtDate, KIND_LABEL } from './parse.js';

export const DOC_LIST = [
  { id: 'approval', name: '出差审批单', orientation: 'portrait', pad: [38, 8] },
  { id: 'detail', name: '差旅费报销明细表', orientation: 'portrait', pad: [30, 10] },
  { id: 'paste', name: '原始单据粘贴单', orientation: 'landscape', pad: [0, 0] },
  { id: 'list', name: '差旅费报销清单（填写依据）', orientation: 'portrait', pad: [45, 53] },
];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const yuan = (v) => (Number(v) || 0).toFixed(2).replace(/\.00$/, '');
const yuan2 = (v) => (Number(v) || 0).toFixed(2);
const DXA = 567; // 1cm = 567 dxa

// 人民币大写
export function rmbUpper(v) {
  const digits = '零壹贰叁肆伍陆柒捌玖', units = ['', '拾', '佰', '仟'], big = ['', '万', '亿'];
  const intToCn = (n) => {
    if (n === 0) return '零';
    let s = '', group = 0;
    while (n > 0) {
      const g = n % 10000;
      let gs = '', zero = false, x = g;
      for (let i = 0; i < 4; i++) {
        const d = x % 10; x = Math.floor(x / 10);
        if (d) { if (zero) gs = '零' + gs; gs = digits[d] + units[i] + gs; zero = false; }
        else if (gs) zero = true;
      }
      if (gs) s = gs + big[group] + (s && g < 1000 && !s.startsWith('零') ? '零' : '') + s;
      group++; n = Math.floor(n / 10000);
    }
    return s.replace(/零+/g, '零').replace(/^零/, '');
  };
  let n = Math.round((Number(v) || 0) * 100);
  const jiao = Math.floor(n / 10) % 10, fen = n % 10;
  const int = Math.floor(n / 100);
  let res = intToCn(int) + '元';
  if (jiao === 0 && fen === 0) return int === 0 ? '零元整' : res + '整';
  if (jiao) res += digits[jiao] + '角'; else if (fen && int) res += '零';
  if (fen) res += digits[fen] + '分';
  return res;
}

const BASE_CSS = `
.doc{font-family:"Songti SC","SimSun","STSong","Noto Serif CJK SC","Source Han Serif SC",serif;color:#000;font-size:10pt;line-height:1.3;width:100%;}
.doc *{box-sizing:border-box}
.doc table{border-collapse:collapse;table-layout:fixed;margin:0 auto}
.doc td,.doc th{border:1px solid #000;padding:0 1mm;vertical-align:middle;word-break:break-all;line-height:1.15}
.doc .lbl{text-align:center;font-size:14pt}
.doc .fill{font-family:"Kaiti SC","KaiTi","STKaiti","FZKai-Z03S",serif;text-align:center;font-size:11pt}
.doc .small{font-size:9pt;color:#333;line-height:1.4}
.doc .right{text-align:right}
.doc .center{text-align:center}
.doc .box{font-size:12pt}
.doc .sig{display:flex;justify-content:space-between;margin-top:6mm;font-size:11pt}
.doc .sig span{display:inline-block;min-width:38mm;border-bottom:1px solid #000;padding:0 2mm;font-family:"Kaiti SC","KaiTi",serif}
.doc .note{margin-top:4mm;font-size:9.5pt;line-height:1.6}
.doc ul{margin:1mm 0 0 4.5mm;padding:0}
.doc li{margin:0 0 1mm}
.doc .c-ok{color:#1a7f37}.doc .c-warn{color:#b25e00}.doc .c-err{color:#c0392b}.doc .c-info{color:#1f5f99}
.doc h1{font-size:18pt;text-align:center;margin:0 0 4mm;letter-spacing:2px;font-weight:700}
.doc .sub{font-size:10pt;text-align:center;margin:-3mm 0 4mm}
.doc .fill-u{border-bottom:1px solid #000;padding:0 2mm;display:inline-block;min-width:20mm;text-align:center}
`;

const pageCss = (orientation, margin) => `@page{size:A4 ${orientation};margin:${margin}}`;
const wrap = (orientation, margin, body, extraCss = '') => ({ css: `${pageCss(orientation, margin)}${BASE_CSS}${extraCss}`, bodies: [body] });

export function toHtml(doc) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>差旅单据</title><style>${doc.css}.doc{page-break-after:always}.doc:last-child{page-break-after:auto}</style></head><body>${doc.bodies.map((b) => `<div class="doc">${b}</div>`).join('')}</body></html>`;
}

const dparts = (iso) => {
  const d = iso ? new Date(iso.slice(0, 10) + 'T00:00:00') : null;
  return d ? { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() } : { y: '', m: '', d: '' };
};
const isoAdd = (iso, n) => { const d = new Date(iso.slice(0, 10) + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------- 1. 出差审批单（docx 表0 复刻） ----------
export function approvalForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const s = dparts(state.start), e = dparts(state.end), f = dparts(state.fillDate);
  const modes = new Set(state.legs.map((l) => l.mode));
  const trainClass = [...new Set(state.legs.filter((l) => l.mode === 'train').map((l) => l.seatClass).filter(Boolean))].join('、');
  const planeClass = [...new Set(state.legs.filter((l) => l.mode === 'plane').map((l) => l.seatClass).filter(Boolean))].join('、');
  const shipClass = [...new Set(state.legs.filter((l) => l.mode === 'ship').map((l) => l.seatClass).filter(Boolean))].join('、');
  const otherLabel = [...new Set(state.legs.filter((l) => l.mode === 'other').map((l) => l.seatClass || '其他').filter(Boolean))].join('、');
  const official = state.officialCar;
  const carType = official ? (state.carType || 'own') : (modes.has('bus') ? 'bus' : '');
  const tick = (on) => (on ? '<span class="box">√</span>' : '');
  const colW = [2242, 1284, 2410, 2730, 2994].map((w) => `${(w / DXA).toFixed(2)}cm`).join('" /><col style="width:');
  const dest = state.destination || '';
  const firstLeg = state.legs.find((l) => l.date) || {};
  const lastLeg = [...state.legs].reverse().find((l) => l.date) || {};
  const rowH = (dxa) => `height:${(dxa / DXA).toFixed(2)}cm`;
  const cell = (txt, cls = 'fill') => `<td class="${cls}">${txt}</td>`;
  const body = `
  <table style="width:20.56cm">
    <colgroup><col style="width:${colW}" /></colgroup>
    <tr style="${rowH(687)}"><td colspan="5" style="font-size:20pt;font-weight:700;text-align:center;font-family:'Songti SC','SimSun',serif">黔东南州州级党政机关国内公务差旅审批单</td></tr>
    <tr style="${rowH(421)}"><td class="lbl">填单人</td><td colspan="2" class="fill">${esc(state.filler || names[0] || '')}</td><td class="lbl">填单时间</td>${cell(f.y ? `${f.y} 年 ${f.m} 月 ${f.d} 日` : '')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">出差事由</td><td colspan="4" class="fill">${esc(state.purpose || '') + (state.basisDoc ? `<span class="small">（依据：${esc(state.basisDoc)}）</span>` : '')}</td></tr>
    <tr style="${rowH(421)}"><td class="lbl">出差人员</td><td colspan="4" class="fill">${esc(names.join('、')) + `<span class="small">（${levelLabel(state.level)}${state.department ? '·' + esc(state.department) : ''}）</span>`}</td></tr>
    <tr style="${rowH(421)}"><td class="lbl">目的地</td><td colspan="2" class="fill">${esc(dest)}</td><td class="lbl">预计天数</td>${cell(c.days ? `${c.days} 天` : '')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">往返行程</td>${cell(s.y ? `${s.m}月${s.d}日出发` : '', 'fill small')}${cell(esc(`${firstLeg.from || '凯里'}→${firstLeg.to || dest}`))}${cell(e.y ? `${e.m}月${e.d}日返回` : '', 'fill small')}${cell(esc(`${lastLeg.from || dest}→${lastLeg.to || '凯里'}`))}</tr>
    <tr style="${rowH(421)}"><td class="lbl" rowspan="6">交通工具</td><td class="lbl">火车</td>${cell(tick(modes.has('train')))}${cell(esc(trainClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">轮船</td>${cell(tick(modes.has('ship')))}${cell(esc(shipClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">飞机</td>${cell(tick(modes.has('plane')))}${cell(esc(planeClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">汽车</td><td class="lbl" style="font-size:12pt">1.本单位车辆</td><td class="lbl" style="font-size:12pt">2.其他单位车辆</td><td class="lbl" style="font-size:12pt">3.长途客车</td></tr>
    <tr style="${rowH(421)}">${cell(tick(carType === 'own'))}${cell(tick(carType === 'other'))}${cell(tick(carType === 'bus'))}</tr>
    <tr style="${rowH(421)}"><td class="lbl">其他</td>${cell(tick(modes.has('other') || carType === 'charter'))}${cell(esc(carType === 'charter' ? '公务租车' : otherLabel), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(831)}"><td class="lbl">领导审批意见</td><td colspan="4" class="fill" style="vertical-align:bottom;text-align:right;padding:0 4mm 2mm 0">签字：　　　　　　年　　月　　日</td></tr>
    <tr style="${rowH(384)}"><td colspan="5" style="font-size:12pt">注：报销时请提交此单，按照乘坐对应的交通工具在后面打“√”，其中“汽车”，按照对应栏目打“√”。</td></tr>
  </table>`;
  return wrap('portrait', '2.54cm 0.2cm', body);
}

// ---------- 2. 旅差费报销明细表（docx 表1 复刻，18 列） ----------
export function detailForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const s = dparts(state.start), e = dparts(state.end), f = dparts(state.fillDate);
  const byDate = legsByDate(state);
  const GRID = [401, 401, 401, 490, 480, 657, 621, 599, 579, 983, 595, 624, 579, 729, 867, 1119, 583, 632];
  const colW = GRID.map((w) => `${(w / DXA).toFixed(3)}cm`).join('" /><col style="width:');
  const rowH = (dxa) => `height:${(dxa / DXA).toFixed(2)}cm`;
  const emptyRow = () => `<tr class="dr" style="${rowH(379)}">${'<td></td>'.repeat(18)}</tr>`;

  // 住宿费按晚分摊（超限额按比例缩减），最后一天用减法补足避免浮点累积误差
  const lodgingByNight = {};
  const nights = c.nights || 0;
  for (const l of state.lodging) {
    const amt = Number(l.amount) || 0;
    const ln = Number(l.nights) || nights || 1;
    let d = l.checkIn || state.start;
    const perNight = Math.round(amt * 100 / ln) / 100; // 每天保留两位小数
    let sum = 0;
    for (let i = 0; i < ln - 1; i++) {
      lodgingByNight[d] = (lodgingByNight[d] || 0) + perNight;
      sum += perNight;
      d = isoAdd(d, 1);
    }
    // 最后一天：用总金额减前面天数之和，消除浮点误差
    if (ln > 0) {
      lodgingByNight[d] = (lodgingByNight[d] || 0) + (amt - sum);
    }
  }
  const lodgingScale = c.lodgingTotal > 0 ? c.lodgingClaim / c.lodgingTotal : 1;
  const rows = [];
  let d = state.start;
  const daysList = [];
  while (d && state.end && d <= state.end && daysList.length < 60) { daysList.push(d); d = isoAdd(d, 1); }
  const miscDated = state.misc.filter((m) => m.date && daysList.includes(m.date));
  const miscRest = state.misc.filter((m) => !m.date || !daysList.includes(m.date));
  for (const day of daysList) {
    const dt = dparts(day);
    const legs = byDate[day] || [];
    const from = legs.length ? legs[0].from || '' : (day === state.start ? '凯里' : '');
    const to = legs.length ? legs[legs.length - 1].to || '' : (day === state.end ? '凯里' : '');
    const kinds = [...new Set(legs.map((l) => (l.mode === 'train' && /^[GDCK]/.test(l.trainNo || '') ? '高铁/动车' : (l.mode === 'plane' ? '飞机' : MODE_LABEL[l.mode] || ''))))].filter(Boolean).join('、');
    const fare = c.officialCar ? 0 : legs.reduce((a, l) => a + (Number(l.amount) || 0) + (Number(l.fee) || 0), 0);
    const showMeal = !state.meetingFullBoard || day === state.start || day === state.end;
    const mealAmt = showMeal ? c.mRate * c.n : 0;
    const transitAmt = c.officialCar ? 0 : (showMeal ? c.tRate * c.n : 0);
    const lodgingAmt = (lodgingByNight[day] || 0) * lodgingScale;
    const misc = miscDated.filter((m) => m.date === day);
    rows.push(`<tr class="dr" style="${rowH(379)}">
      <td class="fill" style="font-size:8.5pt;white-space:nowrap">${dt.y}</td><td class="fill" style="white-space:nowrap">${dt.m}</td><td class="fill" style="white-space:nowrap">${dt.d}</td>
      <td class="fill">${esc(from)}</td><td class="fill">${esc(to)}</td>
      <td class="fill">${esc(kinds)}</td><td class="fill right">${fare ? yuan2(fare) : ''}</td>
      <td colspan="2"></td><td></td><td></td><td></td>
      <td class="fill">${mealAmt ? 1 : ''}</td><td class="fill">${mealAmt ? '伙食补助' : (state.meetingFullBoard ? '会议统一安排' : '')}</td><td class="fill right">${mealAmt ? yuan2(mealAmt) : ''}</td>
      <td class="fill right">${lodgingAmt ? yuan2(lodgingAmt) : ''}</td>
      <td class="fill">${transitAmt ? '市内交通费' : ''}${misc.map((m) => esc(m.item)).join('<br>')}</td>
      <td class="fill right" style="font-size:8.5pt;white-space:nowrap">${transitAmt ? yuan2(transitAmt) : ''}${misc.map((m) => yuan2(m.amount)).join('<br>')}</td>
    </tr>`);
  }
  for (const m of miscRest) rows.push(`<tr class="dr" style="${rowH(379)}">${'<td></td>'.repeat(15)}<td class="fill">${esc(m.item)}</td><td class="fill right">${yuan2(m.amount)}</td></tr>`);
  while (rows.length < 5) rows.push(emptyRow());

  const miscAll = c.miscTotal + c.transit;
  const spacer = '<span style="display:inline-block;width:6mm"></span>';
  const body = `
  <table style="width:20cm">
    <colgroup><col style="width:${colW}" /></colgroup>
    <tr style="${rowH(596)}"><td colspan="18" style="padding:0 2mm;white-space:nowrap">
      <div style="display:flex;align-items:center;justify-content:center;position:relative">
        <span style="font-size:16pt;font-weight:700;letter-spacing:2px">旅差费报销明细表</span>
        <span style="position:absolute;right:0;font-size:11pt">填报日期：<span class="fill">${f.y}</span> 年 <span class="fill">${f.m}</span> 月 <span class="fill">${f.d}</span> 日</span>
      </div></td></tr>
    <tr style="${rowH(606)}">
      <td colspan="2" class="lbl10">姓名</td><td colspan="2" class="fill">${esc(names.join('、'))}</td><td class="lbl10">职别</td><td class="fill" style="font-size:9pt">${state.level === 'county' ? '县级' : levelLabel(state.level)}</td><td class="lbl10">出差地点</td><td class="fill">${esc(state.destination || '')}</td><td colspan="2" class="lbl10">出差日期</td>
      <td colspan="8" class="fill" style="white-space:nowrap;font-size:9pt">自${s.y}年${s.m}月${s.d}日至${e.y}年${e.m}月${e.d}日计${c.days}天</td></tr>
    <tr style="${rowH(606)}"><td colspan="2" class="lbl10">事由</td><td colspan="11" class="fill">${esc(state.purpose || '')}</td><td class="lbl10">随行人员</td><td colspan="4" class="fill">${esc(names.slice(1).join('、'))}</td></tr>
    <tr style="${rowH(606)}"><td colspan="3" class="lbl10">日  期</td><td colspan="2" class="lbl10">起讫地点</td><td colspan="2" class="lbl10">车 船 费</td><td colspan="5" class="lbl10">在 途 伙 食 津 贴</td><td colspan="3" class="lbl10">住  勤  费</td><td rowspan="2" class="lbl10">宿费</td><td colspan="2" class="lbl10">杂    费</td></tr>
    <tr style="${rowH(606)}"><td class="lbl10">年</td><td class="lbl10">月</td><td class="lbl10">日</td><td class="lbl10">起</td><td class="lbl10">讫</td><td class="lbl10">类别</td><td class="lbl10">金额</td><td colspan="2" class="lbl10">在车船日期</td><td class="lbl10">步行里程</td><td class="lbl10">日数</td><td class="lbl10">金额</td><td class="lbl10">日数</td><td class="lbl10">摘要</td><td class="lbl10">金额</td><td class="lbl10">项目</td><td class="lbl10">金额</td></tr>
    ${rows.join('')}
    <tr style="${rowH(379)}"><td colspan="5" class="lbl10">小计</td><td></td><td class="fill right" style="font-size:8.5pt;white-space:nowrap">${c.transport ? yuan2(c.transport) : ''}</td><td colspan="2"></td><td></td><td></td><td></td><td></td><td></td><td class="fill right" style="font-size:8.5pt;white-space:nowrap">${c.meal ? yuan2(c.meal) : ''}</td><td class="fill right" style="font-size:8.5pt;white-space:nowrap">${c.lodgingClaim ? yuan2(c.lodgingClaim) : ''}</td><td></td><td class="fill right" style="font-size:8.5pt;white-space:nowrap">${miscAll ? yuan2(miscAll) : ''}</td></tr>
    <tr style="${rowH(431)}"><td colspan="15" class="fill" style="white-space:nowrap;padding-left:4mm">以上单据${spacer}共 <span class="fill">${c.invoiceCount}</span> 张${spacer}总计金额 <span class="fill">¥ ${yuan2(c.total)}</span>　（大写：${rmbUpper(c.total)}）</td><td rowspan="2" class="lbl10">经领人盖章</td><td colspan="2" rowspan="2"></td></tr>
    <tr style="${rowH(467)}"><td colspan="15" style="white-space:nowrap;padding-left:4mm">1.预支旅费币${spacer}2.外借旅费币${spacer}3.缴回现款币${spacer}4.补领现款币</td></tr>
    <tr style="${rowH(308)}"><td colspan="4" class="lbl10">主管</td><td colspan="6" class="lbl10">审核</td><td></td><td class="lbl10">出纳</td><td></td><td></td><td class="lbl10">报销人</td><td></td><td></td><td></td></tr>
  </table>`;
  return wrap('portrait', '1.5cm 0.5cm', body, '.lbl10{text-align:center;font-size:10pt;white-space:nowrap}.doc .fill{font-size:10pt}.doc tr.dr td.fill:nth-child(6),.doc tr.dr td.fill:nth-child(7),.doc tr.dr td.fill:nth-child(12),.doc tr.dr td.fill:nth-child(13),.doc tr.dr td.fill:nth-child(14),.doc tr.dr td.fill:nth-child(15),.doc tr.dr td.fill:nth-child(16),.doc tr.dr td.fill:nth-child(17){font-size:8.5pt;white-space:nowrap}.doc td:nth-child(8),.doc td:nth-child(9){white-space:normal}');
}

// ---------- 3. 原始单据粘贴单（pdf 原件复刻：横向，左侧粘贴区，右侧表格） ----------
const PASTE_GREEN = '#2f9b7d';
const PASTE_CSS = `
.paste{position:relative;width:297mm;height:208mm;overflow:hidden;font-family:"Kaiti SC","KaiTi","STKaiti","FZKai-Z03S",serif;color:${PASTE_GREEN};page-break-after:always}
.paste:last-child{page-break-after:auto}
.paste .bind{position:absolute;left:12mm;top:8mm;bottom:8mm;border-left:1.5pt dotted ${PASTE_GREEN}}
.paste h1{position:absolute;left:40mm;top:14mm;width:130mm;margin:0;text-align:center;font-size:26pt;font-weight:700;letter-spacing:4px;color:${PASTE_GREEN};border-bottom:1.5pt solid ${PASTE_GREEN};padding-bottom:2mm;font-family:inherit}
.paste .note{position:absolute;left:44mm;top:44mm;width:120mm;font-size:12pt;line-height:2}
.paste .hint{position:absolute;left:20mm;top:70mm;width:170mm;height:120mm;border:1px dashed #cfe3dc;color:#b9cfc7;display:flex;align-items:center;justify-content:center;font-size:14pt}
.paste table{position:absolute;left:205mm;top:12mm;width:85mm;border-collapse:collapse;table-layout:fixed;height:186mm}
.paste td{border:1.2pt solid ${PASTE_GREEN};padding:1.5mm 2mm;vertical-align:middle;font-size:12pt;text-align:center;line-height:1.3}
.paste td.k{width:28mm;letter-spacing:1px}
.paste td.v{text-align:left;font-family:inherit;font-size:11pt}
.paste td.desc{height:120mm;vertical-align:top;text-align:left;padding:2mm 3mm;line-height:1.6}
.paste .mini{font-size:9.5pt;color:#3b6f60}
@media print{.paste .hint{display:none}}
`;
export function pasteForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const f = dparts(state.fillDate);
  const fileById = Object.fromEntries((state.files || []).map((x) => [x.id, x]));
  const legFiles = state.legs.filter((l) => !state.officialCar).map((l) => (l.fileId ? fileById[l.fileId] : null)).filter(Boolean);
  const transportTickets = legFiles;
  const lodgingFiles = state.lodging.map((l) => (l.fileId ? fileById[l.fileId] : null)).filter(Boolean);
  const linked = new Set([...state.legs, ...state.lodging].map((x) => x.fileId));
  const otherFiles = (state.files || []).filter((x) => ['invoice-other', 'transport-other'].includes(x.kind) && !linked.has(x.id) && !(state.misc || []).some((m) => m.fileId === x.id));
  const groups = [];
  if (transportTickets.length) {
    const amt = state.legs.filter((l) => !state.officialCar).reduce((a, l) => a + (Number(l.amount) || 0) + (Number(l.fee) || 0), 0);
    groups.push({ item: '城市间交通费票据（车票/机票）', count: transportTickets.length, amount: amt, lines: state.legs.filter((l) => !state.officialCar).map((l) => `${fmtDate(l.date)} ${l.from || ''}→${l.to || ''} ${(l.trainNo || l.flight || '')} ${(l.seatClass || '')} ${yuan2((Number(l.amount) || 0) + (Number(l.fee) || 0))} 元`) });
  }
  if (lodgingFiles.length) groups.push({ item: '住宿费发票', count: lodgingFiles.length, amount: c.lodgingTotal, lines: state.lodging.map((l) => `${l.hotel || '住宿'} ${l.checkIn && l.checkOut ? `${fmtDate(l.checkIn)}至${fmtDate(l.checkOut)}` : `${l.nights || ''}晚`} ${yuan2(l.amount)} 元`) });
  if (otherFiles.length) groups.push({ item: '其他票据', count: otherFiles.length, amount: otherFiles.reduce((a, x) => a + (Number(x.data?.amount) || 0), 0), lines: otherFiles.map((x) => `${x.name} ${x.data?.amount ? yuan2(x.data.amount) + ' 元' : ''}`) });
  if (!groups.length) groups.push({ item: '', count: '', amount: '', lines: [] });
  const purpose = `${names.join('、')}${state.start && state.end ? ` ${fmtDate(state.start)}至${fmtDate(state.end)}` : ''}${state.destination ? `赴${state.destination}` : ''}${state.purpose ? state.purpose : ''}差旅`;
  const bodies = groups.map((g) => `
  <div class="paste">
    <div class="bind"></div>
    <h1>原始单据粘贴单</h1>
    <div class="note">说明：<br>　　1、粘单据时不得超过左边黑线以便装订。<br>　　2、不得粘贴无主管人批核单据。</div>
    <div class="hint">此处粘贴原始单据（打印时不显示）</div>
    <table>
      <tr><td class="k">日　期</td><td class="v">${f.y ? `${f.y} 年 ${f.m} 月 ${f.d} 日` : '　　年　　月　　日'}</td></tr>
      <tr><td class="k">项　目</td><td class="v">${esc(g.item)}</td></tr>
      <tr><td class="k">原始单据张数</td><td class="v">${g.count}</td></tr>
      <tr><td class="k">金　额</td><td class="v">${g.amount !== '' ? `${yuan2(g.amount)} 元` : ''}</td></tr>
      <tr><td class="k">经 手 人</td><td class="v">${esc(state.filler || names[0] || '')}</td></tr>
      <tr><td colspan="2" class="k" style="letter-spacing:6px">用途说明</td></tr>
      <tr><td colspan="2" class="desc">${esc(purpose)}${g.lines.length ? `<div class="mini">${g.lines.map(esc).join('<br>')}</div>` : ''}</td></tr>
    </table>
  </div>`);
  return { css: `${pageCss('landscape', '0')}${PASTE_CSS}`, bodies };
}

// ---------- 4. 差旅费报销清单（填写依据） ----------
// 依据文字精简：取前两句，最多 110 字
const shortRule = (t) => { const s = String(t || '').replace(/（[^）]*）/g, '').replace(/《[^》]*》/g, ''); const parts = s.split(/(?<=[。；])/); let out = ''; for (const p of parts) { if ((out + p).length > 110 || out.length > 70) break; out += p; } return out.length < s.length ? out.replace(/[；]$/, '') + '。' : s; };
export function listForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const groups = ['城市间交通费', '伙食补助费', '市内交通费', '住宿费', '杂费'];
  const rows = [];
  for (const g of groups) {
    const its = c.items.filter((i) => i.group === g);
    if (!its.length) continue;
    its.forEach((it, i) => rows.push(`<tr>${i === 0 ? `<td class="center" rowspan="${its.length}">${g}</td>` : ''}<td>${esc(it.name)}</td><td class="right">${yuan2(it.amount)}</td><td class="small">${esc(shortRule(it.basis))}</td><td class="small">${esc(it.source)}</td></tr>`));
  }
  const warnHtml = c.warnings.map((w) => `<li class="c-${w.level}">【${{ error: '错误', warn: '注意', info: '说明', ok: '核对' }[w.level]}】${esc(w.msg)}${w.cite ? `<div class="small">依据：${esc(w.cite)}</div>` : ''}</li>`).join('');
  const body = `
  <h1>差旅费报销清单</h1>
  <div class="sub">出差人：${esc(names.join('、'))}　　目的地：${esc(state.destination || '')}　　${state.start ? fmtDate(state.start) : ''} 至 ${state.end ? fmtDate(state.end) : ''}（${c.days} 天）　　生成时间：${new Date().toLocaleString('zh-CN')}</div>
  <table style="width:100%;table-layout:fixed">
    <colgroup><col style="width:24mm"><col style="width:52mm"><col style="width:18mm"><col><col style="width:30mm"></colgroup>
    <thead><tr><th>费用项目</th><th>填写内容</th><th>金额（元）</th><th>填写依据</th><th>票据来源</th></tr></thead>
    <tbody>${rows.join('')}
    <tr><td colspan="2" class="lbl" style="font-size:10pt">合计（报销总额）</td><td class="right"><b>${yuan2(c.total)}</b></td><td colspan="2" class="small">大写：${rmbUpper(c.total)}　${esc(RULES.approvalLevel)}</td></tr>
    </tbody>
  </table>
  <h3 style="font-size:12pt;margin:4mm 0 1mm">需附单据与签字要求</h3>
  <ul class="small">
    <li>${esc(RULES.reimbDocs)}</li>
    <li>${esc(RULES.attachDoc)}</li>
    <li>${esc(RULES.pasteSheet)}</li>
    <li>${esc(RULES.signatures)}</li>
    <li>${esc(RULES.inkAndNames)}</li>
  </ul>
  <h3 style="font-size:12pt;margin:3mm 0 1mm">核对提示</h3>
  <ul>${warnHtml}</ul>
  <div class="sig"><span>制单：</span><span>部门负责人：</span><span>日期：</span></div>
  <div class="note small">政策依据：《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号）及其附件1-1/1-2；《黔东南理工职业学院财务管理实施细则（试行）》；《财务报账管理规定（试行）》。</div>`;
  return wrap('portrait', '12mm 14mm', body, '.doc th{border:1px solid #000;font-weight:600;text-align:center;background:#f3f3f3;padding:1.5mm}.doc td{padding:1.5mm 2mm}');
}

export function renderDoc(id, state) {
  switch (id) {
    case 'approval': return approvalForm(state);
    case 'detail': return detailForm(state);
    case 'paste': return pasteForm(state);
    case 'list': return listForm(state);
    default: return { css: '', bodies: [] };
  }
}
