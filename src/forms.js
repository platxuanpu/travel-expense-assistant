// ============================================================
// 单据 HTML 模板（A4 精准打印 / 预览 / 导出 PDF）
//   1. approval = 《黔东南州州级党政机关国内公务差旅审批单》（原件 1:1 复刻）
//   2. detail   = 《旅差费报销明细表》（18 列原件复刻 + 自动多页分页 + 零重叠）
//   3. paste    = 《原始单据粘贴单》（绿色横版原件复刻，含其他费用票据）
//   4. list     = 差旅费报销清单（填写依据）
//   5. collage  = 电子发票 A4 拼版附件（每页 2 张，按明细顺序排列）
// ============================================================
import { compute, travelersList, legsByDate, sortAndChainLegs, toCents, fromCents, allocateCents, MODE_LABEL } from './compute.js';
import { RULES, POLICY_META, levelLabel, extractCleanCity } from './rules.js';
import { fmtDate, KIND_LABEL } from './parse.js';

export const DOC_LIST = [
  { id: 'approval', name: '出差审批单', shortName: '审批单', orientation: 'portrait', pad: [34, 8] },
  { id: 'detail', name: '差旅费报销明细表', shortName: '报销明细表', orientation: 'portrait', pad: [28, 10] },
  { id: 'paste', name: '原始单据粘贴单', shortName: '单据粘贴单', orientation: 'landscape', pad: [0, 0] },
  { id: 'list', name: '差旅费报销清单', shortName: '核算说明(选交)', orientation: 'portrait', pad: [38, 44] },
  { id: 'collage', name: '电子发票拼版附件', shortName: '发票拼版', orientation: 'portrait', pad: [26, 26], optional: true },
];

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
const safeImgSrc = (u) => (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(u || '')) ? String(u) : '');
export const yuan = (v) => (Number(v) || 0).toFixed(2).replace(/\.00$/, '');
const yuan2 = (v) => (Number(v) || 0).toFixed(2);
const DXA = 567; // 1cm = 567 dxa

// 人民币大写（央行规范四位分组算法；到“角”无“分”加“整”；<1元不写“零元”）
export function rmbUpper(v) {
  const digits = '零壹贰叁肆伍陆柒捌玖';
  const units = ['', '拾', '佰', '仟'];
  const big = ['', '万', '亿', '万亿'];
  const fourToCn = (g) => {
    let gs = '', zero = false, x = g;
    for (let i = 0; i < 4; i++) {
      const d = x % 10;
      x = Math.floor(x / 10);
      if (d) {
        if (zero) gs = '零' + gs;
        gs = digits[d] + units[i] + gs;
        zero = false;
      } else if (gs) {
        zero = true;
      }
    }
    return gs;
  };
  const intToCn = (n) => {
    if (n === 0) return '';
    const groups = [];
    let x = n;
    while (x > 0) {
      groups.push(x % 10000);
      x = Math.floor(x / 10000);
    }
    let s = '';
    let needZero = false;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (g === 0) {
        if (s) needZero = true;
      } else {
        if (s && (needZero || g < 1000)) s += '零';
        s += fourToCn(g) + (big[i] || '');
        needZero = false;
      }
    }
    return s;
  };
  const num = Number(v);
  const totalCents = !Number.isFinite(num) || num <= 0 ? 0 : Math.round(num * 100 + 1e-8);
  if (totalCents === 0) return '零元整';
  const intPart = Math.floor(totalCents / 100);
  const jiao = Math.floor(totalCents / 10) % 10;
  const fen = totalCents % 10;

  let res = intPart > 0 ? intToCn(intPart) + '元' : '';
  if (jiao === 0 && fen === 0) return res + '整';
  if (jiao > 0 && fen === 0) return res + digits[jiao] + '角整';
  if (jiao === 0 && fen > 0) return res + (intPart > 0 ? '零' : '') + digits[fen] + '分';
  return res + digits[jiao] + '角' + digits[fen] + '分';
}

const BASE_CSS = `
.doc{font-family:"Songti SC","SimSun","STSong","Noto Serif CJK SC","Source Han Serif SC",serif;color:#000;font-size:10pt;line-height:1.3;width:100%;}
.doc *{box-sizing:border-box}
.doc table{border-collapse:collapse;table-layout:fixed;margin:0 auto}
.doc td,.doc th{border:1px solid #000;padding:0.4mm 1mm;vertical-align:middle;word-break:break-word;overflow-wrap:anywhere;line-height:1.2}
.doc .lbl{text-align:center;font-size:13.5pt}
.doc .fill{font-family:"Kaiti SC","KaiTi","STKaiti","FZKai-Z03S","Songti SC","SimSun",serif;text-align:center;font-size:10.5pt}
.doc .small{font-size:9pt;color:#333;line-height:1.4}
.doc .right{text-align:right}
.doc .center{text-align:center}
.doc .box{font-size:12pt;font-weight:700}
.doc .sig{display:flex;justify-content:space-between;margin-top:6mm;font-size:11pt}
.doc .sig span{display:inline-block;min-width:38mm;border-bottom:1px solid #000;padding:0 2mm;font-family:"Kaiti SC","KaiTi",serif}
.doc .note{margin-top:4mm;font-size:9.5pt;line-height:1.6}
.doc ul{margin:1mm 0 0 4.5mm;padding:0}
.doc li{margin:0 0 1mm}
.doc .c-ok{color:#1a7f37}.doc .c-warn{color:#b25e00}.doc .c-err{color:#c0392b}.doc .c-info{color:#1f5f99}
.doc h1{font-size:18pt;text-align:center;margin:0 0 4mm;letter-spacing:2px;font-weight:700}
.doc .sub{font-size:10pt;text-align:center;margin:-3mm 0 4mm}
.doc .page-foot{text-align:right;font-size:8.5pt;color:#555;margin-top:2mm}
`;

const pageCss = (orientation, margin) => `@page{size:A4 ${orientation};margin:${margin}}`;
const wrap = (orientation, margin, bodies, extraCss = '') => ({
  css: `${pageCss(orientation, margin)}${BASE_CSS}${extraCss}`,
  margin,
  orientation,
  bodies: Array.isArray(bodies) ? bodies : [bodies],
});

export function toHtml(doc) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>差旅报销单据</title><style>${doc.css}.doc{page-break-after:always}.doc:last-child{page-break-after:auto}</style></head><body>${doc.bodies.map((b) => `<div class="doc">${b}</div>`).join('')}</body></html>`;
}

// 严格 CSS 作用域前缀化：将任意单据 CSS 规则严格隔离在指定容器类（如 .doc-scope-approval）内，防止合并打印跨表串扰
function prefixSelectorList(selectorText, scopeClass) {
  return selectorText
    .split(',')
    .map((raw) => {
      const s = raw.trim();
      if (!s) return '';
      if (/^@/.test(s)) return s;
      if (/^\.doc(?=\s|$|\.|#|\[|:)/.test(s)) {
        return s.replace(/^\.doc/, `.doc.${scopeClass}`);
      }
      return `.doc.${scopeClass} ${s}`;
    })
    .filter(Boolean)
    .join(',');
}

function scopeCssBlock(cssText, scopeClass) {
  let out = '';
  let i = 0;
  const n = cssText.length;
  while (i < n) {
    while (i < n && /\s/.test(cssText[i])) i++;
    if (i >= n) break;
    // 跳过 @page 规则（由合并打印文档外层统一接管）
    if (cssText.startsWith('@page', i)) {
      const open = cssText.indexOf('{', i);
      if (open < 0) break;
      let depth = 1, j = open + 1;
      while (j < n && depth > 0) {
        if (cssText[j] === '{') depth++;
        else if (cssText[j] === '}') depth--;
        j++;
      }
      i = j;
      continue;
    }
    // 处理 @media 嵌套块
    if (cssText.startsWith('@media', i)) {
      const open = cssText.indexOf('{', i);
      if (open < 0) break;
      const head = cssText.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < n && depth > 0) {
        if (cssText[j] === '{') depth++;
        else if (cssText[j] === '}') depth--;
        j++;
      }
      const inner = cssText.slice(open + 1, j - 1);
      out += `${head}{${scopeCssBlock(inner, scopeClass)}}`;
      i = j;
      continue;
    }
    const open = cssText.indexOf('{', i);
    if (open < 0) break;
    const sel = cssText.slice(i, open).trim();
    const close = cssText.indexOf('}', open + 1);
    if (close < 0) break;
    const decl = cssText.slice(open + 1, close);
    const scopedSel = prefixSelectorList(sel, scopeClass);
    if (scopedSel) out += `${scopedSel}{${decl}}`;
    i = close + 1;
  }
  return out;
}

/**
 * 将多套同方向单据（例如 审批单 + 明细表 + 报销清单 + 电子发票拼版）合并为单一打印 HTML：
 * - 每套单据包裹在独立 `.doc-scope-<id>` 作用域内，CSS 100% 物理隔离、零串扰
 * - 通过容器 padding 还原各单据独立页边距，不破坏既有已验收版式
 */
export function toMergedHtml(docEntries, orientation = 'portrait') {
  const valid = (docEntries || []).filter((x) => x && x.doc && Array.isArray(x.doc.bodies) && x.doc.bodies.length);
  if (!valid.length) return toHtml({ css: '', bodies: [] });
  if (valid.length === 1) return toHtml(valid[0].doc);

  const pageWidth = orientation === 'landscape' ? '297mm' : '210mm';
  const cssParts = [
    `@page{size:A4 ${orientation};margin:0}`,
    `html,body{margin:0;padding:0;background:#fff}`,
    `.merged-page{box-sizing:border-box;width:${pageWidth};margin:0 auto;page-break-after:always;break-after:page}`,
    `.merged-page:last-child{page-break-after:auto;break-after:auto}`,
  ];
  const seenScope = new Set();
  const pageHtmls = [];

  for (const item of valid) {
    const scopeId = String(item.id || 'doc').replace(/[^a-z0-9_-]/gi, '');
    const scopeClass = `doc-scope-${scopeId}`;
    if (!seenScope.has(scopeClass)) {
      seenScope.add(scopeClass);
      const pad = scopeId === 'approval'
        ? '2.0cm 0.6cm'
        : (item.doc.margin || (orientation === 'landscape' ? '0' : '12mm 10mm'));
      cssParts.push(`.merged-page.${scopeClass}{padding:${pad}}`);
      if (scopeId === 'approval') {
        cssParts.push(`.merged-page.${scopeClass} table,.merged-page.${scopeClass} .doc-title-outside,.merged-page.${scopeClass} .doc-foot-outside{width:19.2cm!important;max-width:100%}`);
      }
      cssParts.push(scopeCssBlock(item.doc.css || '', scopeClass));
    }
    for (const b of item.doc.bodies) {
      pageHtmls.push(`<div class="doc merged-page ${scopeClass}">${b}</div>`);
    }
  }

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>差旅报销单据合集</title><style>${cssParts.join('\n')}</style></head><body>${pageHtmls.join('')}</body></html>`;
}

const dparts = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return { y: '', m: '', d: '' };
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d };
};

const isoAdd = (iso, n) => {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// 按报销人选择的“标准城市名 / 票面站点名”格式化地点（默认：标准城市 'city'）
function fmtRoutePoint(name, routeNameMode = 'city') {
  const s = String(name || '').trim();
  if (!s) return '';
  if (routeNameMode === 'city') {
    return extractCleanCity(s) || s.replace(/(?:国际机场|机场|站)$/, '').trim() || s;
  }
  return s;
}

// 将相邻首尾相连的中转航段压缩成链文字（如 凯里→贵阳→北京）
function chainPoints(legs, routeNameMode = 'city') {
  const pts = [];
  for (const l of legs) {
    const f = fmtRoutePoint(l.from, routeNameMode);
    const t = fmtRoutePoint(l.to, routeNameMode);
    if (f && (pts.length === 0 || pts[pts.length - 1] !== f)) pts.push(f);
    if (t && pts[pts.length - 1] !== t) pts.push(t);
  }
  return pts.join('→');
}

// 规范化单据往返路由：按 HH:mm / 拓扑排序，支持“首尾直达”与“完整中转链”两种写法，杜绝短途接驳丢失主航段或返程反转
function pickRoundTrip(legs, dest, routeDisplayMode = 'direct', routeNameMode = 'city') {
  const sorted = sortAndChainLegs((legs || []).filter((l) => l && (l.from || l.to)));
  const cleanDest = fmtRoutePoint(String(dest || '').replace(/^贵州省/, '') || '目的地', routeNameMode) || '目的地';
  const homeLabel = fmtRoutePoint('凯里', routeNameMode) || '凯里';
  const isHome = (s) => /凯里/.test(s || '');
  const cityOf = (s) => extractCleanCity(s) || String(s || '').replace(/(?:国际机场|机场|站)$/, '').trim();
  const destCity = cityOf(dest);

  let outText = `${homeLabel}→${cleanDest}`;
  let backText = `${cleanDest}→${homeLabel}`;
  if (!sorted.length) return { outText, backText };

  // 将行程切分为去程段与返程段（支持同日高铁+飞机中转及跨日多段）
  let outLegs = [];
  let backLegs = [];

  if (sorted.length === 1) {
    const only = sorted[0];
    if (!isHome(only.from) && isHome(only.to)) {
      // 仅有一张返程票：严禁把返程票印成去程！
      backLegs = [only];
    } else {
      outLegs = [only];
    }
  } else {
    // 找到最先到达目的地城市（或远离凯里且最后离开凯里之后的最远端）的节点索引
    let destIdx = -1;
    if (destCity) {
      destIdx = sorted.findIndex((l) => cityOf(l.to) === destCity);
    }
    if (destIdx === -1) {
      // 找到最后一段“从外地返回凯里”的起点之前的分界
      const lastRetHome = sorted.map((l) => !isHome(l.from) && isHome(l.to)).lastIndexOf(true);
      if (lastRetHome > 0) {
        // 检查返程是否从同一天中转而来（如 北京→贵阳, 贵阳→凯里）
        let splitAt = lastRetHome;
        for (let i = lastRetHome - 1; i >= 0; i--) {
          if (cityOf(sorted[i].to) === cityOf(sorted[splitAt].from) && sorted[i].date === sorted[splitAt].date) {
            splitAt = i;
          } else {
            break;
          }
        }
        destIdx = splitAt - 1;
      } else {
        destIdx = 0;
      }
    }
    outLegs = sorted.slice(0, destIdx + 1);
    backLegs = sorted.slice(destIdx + 1);
  }

  if (outLegs.length) {
    if (routeDisplayMode === 'chain' && outLegs.length > 1) {
      outText = chainPoints(outLegs, routeNameMode);
    } else {
      const f = fmtRoutePoint(outLegs[0].from, routeNameMode);
      const t = fmtRoutePoint(outLegs[outLegs.length - 1].to, routeNameMode);
      if (f && t && f !== t) outText = `${f}→${t}`;
    }
  } else if (backLegs.length) {
    // 只有返程票时镜像推导去程起讫，绝不反写
    const f = fmtRoutePoint(backLegs[backLegs.length - 1].to, routeNameMode);
    const t = fmtRoutePoint(backLegs[0].from, routeNameMode);
    if (f && t && f !== t) outText = `${f}→${t}`;
  }

  if (backLegs.length) {
    if (routeDisplayMode === 'chain' && backLegs.length > 1) {
      backText = chainPoints(backLegs, routeNameMode);
    } else {
      const f = fmtRoutePoint(backLegs[0].from, routeNameMode);
      const t = fmtRoutePoint(backLegs[backLegs.length - 1].to, routeNameMode);
      if (f && t && f !== t) backText = `${f}→${t}`;
    }
  } else if (outLegs.length) {
    const f = fmtRoutePoint(outLegs[outLegs.length - 1].to, routeNameMode);
    const t = fmtRoutePoint(outLegs[0].from, routeNameMode);
    if (f && t && f !== t) backText = `${f}→${t}`;
  }

  return { outText, backText };
}

// ---------- 1. 出差审批单（原件 1:1 复刻） ----------
export function approvalForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const s = dparts(state.start), e = dparts(state.end), f = dparts(state.fillDate);
  const modes = new Set((state.legs || []).map((l) => l.mode));
  if (modes.size === 0 && Array.isArray(state.plannedModes)) {
    for (const pm of state.plannedModes) if (pm) modes.add(pm);
  }
  const trainClass = [...new Set((state.legs || []).filter((l) => l.mode === 'train').map((l) => l.seatClass).filter(Boolean))].join('、');
  const planeClass = [...new Set((state.legs || []).filter((l) => l.mode === 'plane').map((l) => l.seatClass).filter(Boolean))].join('、');
  const shipClass = [...new Set((state.legs || []).filter((l) => l.mode === 'ship').map((l) => l.seatClass).filter(Boolean))].join('、');
  const otherLabel = [...new Set((state.legs || []).filter((l) => l.mode === 'other').map((l) => l.seatClass || '其他').filter(Boolean))].join('、');
  const official = state.officialCar;
  const carType = official ? (state.carType || 'own') : (modes.has('bus') || modes.has('car') ? 'bus' : '');
  const tick = (on) => (on ? '<span class="box">√</span>' : '');
  const colW = [2242, 1284, 2410, 2730, 2994].map((w) => `${(w / DXA).toFixed(2)}cm`).join('" /><col style="width:');
  const dest = state.destination || '';
  const rt = pickRoundTrip(state.legs, dest, state.routeDisplayMode || 'direct', state.routeNameMode || 'city');
  const rowH = (dxa) => `height:${(dxa / DXA).toFixed(2)}cm`;
  const cell = (txt, cls = 'fill') => `<td class="${cls}">${txt}</td>`;
  const titleFont = `'SimHei','Heiti SC','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif`;

  const body = `
  <div class="doc-title-outside" style="width:19.6cm;margin:0 auto 2.5mm;text-align:center;font-family:${titleFont};font-size:19pt;font-weight:700;letter-spacing:1.5px;line-height:1.35">黔东南州州级党政机关国内公务差旅审批单</div>
  <table style="width:19.6cm">
    <colgroup><col style="width:${colW}" /></colgroup>
    <tr style="${rowH(421)}"><td class="lbl">填单人</td><td colspan="2" class="fill">${esc(state.filler || names[0] || '')}</td><td class="lbl">填单时间</td>${cell(f.y ? `${f.y} 年 ${f.m} 月 ${f.d} 日` : '')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">出差事由</td><td colspan="4" class="fill">${esc(state.purpose || '') + (state.basisDoc ? `<span class="small">（依据：${esc(state.basisDoc)}）</span>` : '')}</td></tr>
    <tr style="${rowH(421)}"><td class="lbl">出差人员</td><td colspan="4" class="fill">${esc(names.join('、'))}</td></tr>
    <tr style="${rowH(421)}"><td class="lbl">目的地</td><td colspan="2" class="fill">${esc(dest)}</td><td class="lbl">预计天数</td>${cell(c.days ? `${c.days} 天` : '')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">往返行程</td>${cell(s.y ? `${s.m}月${s.d}日出发` : '', 'fill small')}${cell(esc(rt.outText))}${cell(e.y ? `${e.m}月${e.d}日返回` : '', 'fill small')}${cell(esc(rt.backText))}</tr>
    <tr style="${rowH(421)}"><td class="lbl" rowspan="6">交通工具</td><td class="lbl">火车</td>${cell(tick(modes.has('train')))}${cell(esc(trainClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">轮船</td>${cell(tick(modes.has('ship')))}${cell(esc(shipClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl">飞机</td>${cell(tick(modes.has('plane')))}${cell(esc(planeClass), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(421)}"><td class="lbl" rowspan="2">汽车</td><td class="lbl" style="font-size:11.5pt">1.本单位车辆</td><td class="lbl" style="font-size:11.5pt">2.其他单位车辆</td><td class="lbl" style="font-size:11.5pt">3.长途客车</td></tr>
    <tr style="${rowH(421)}">${cell(tick(carType === 'own'))}${cell(tick(carType === 'other'))}${cell(tick(carType === 'bus'))}</tr>
    <tr style="${rowH(421)}"><td class="lbl">其他</td>${cell(tick(modes.has('other') || carType === 'charter'))}${cell(esc(carType === 'charter' ? '公务租车' : otherLabel), 'fill small')}${cell('')}</tr>
    <tr style="${rowH(831)}"><td class="lbl">领导审批意见</td><td colspan="4" class="fill" style="vertical-align:bottom;text-align:right;padding:0 4mm 2mm 0">签字：　　　　　　年　　月　　日</td></tr>
  </table>
  <div class="doc-foot-outside" style="width:19.6cm;margin:2mm auto 0;font-size:11pt;line-height:1.5;padding:0 1mm">注：报销时请提交此单，按照乘坐对应的交通工具在后面打“√”，其中“汽车”，按照对应栏目打“√”。</div>`;
  return wrap('portrait', '2.0cm 0.7cm', body);
}

// ---------- 2. 旅差费报销明细表（18 列原件复刻 + 精准自动分页 + 零重叠） ----------
const DETAIL_ROWS_PER_PAGE = 14;

export function detailForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const s = dparts(state.start), e = dparts(state.end), f = dparts(state.fillDate);
  const byDate = legsByDate(state);
  const routeDisplayMode = state.routeDisplayMode || 'direct';
  const routeNameMode = state.routeNameMode || 'city';

  // 微调后的 18 列宽（总计 19.4cm，对称留白且不压线、不重叠）
  const COL_MM = [9.2, 5.8, 5.8, 11.2, 11.2, 13.4, 12.8, 9.2, 9.2, 12.6, 8.2, 9.2, 8.2, 12.8, 13.8, 14.2, 14.2, 13.0];
  const colW = COL_MM.map((w) => `${w}mm`).join('" /><col style="width:');
  const rowH = (dxa) => `height:${(dxa / DXA).toFixed(2)}cm`;
  const emptyRow = () => `<tr class="dr" style="${rowH(380)}">${'<td></td>'.repeat(7)}<td colspan="2"></td>${'<td></td>'.repeat(9)}</tr>`;

  // 住宿费按晚分摊（P2-03 整数分 + P0-06 确保区间外宿费零丢数）
  const lodgingByNightCents = {};
  const nights = c.nights || 0;
  const activeLodging = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  if (c.scope !== 'kailiCity') {
    for (let idx = 0; idx < activeLodging.length; idx++) {
      const l = activeLodging[idx];
      const claimCents = c.lodgingClaimsCents?.[idx] ?? toCents(c.lodgingClaims?.[idx] ?? l.amount);
      if (claimCents <= 0) continue;
      const ln = Math.max(1, Number(l.nights) || nights || 1);
      let d = (l.checkIn && /^\d{4}-\d{2}-\d{2}/.test(l.checkIn) ? l.checkIn.slice(0, 10) : '') || state.start || '';
      if (!d) {
        lodgingByNightCents.__undated__ = (lodgingByNightCents.__undated__ || 0) + claimCents;
        continue;
      }
      const parts = allocateCents(claimCents, new Array(ln).fill(1));
      for (let i = 0; i < ln; i++) {
        lodgingByNightCents[d] = (lodgingByNightCents[d] || 0) + parts[i];
        d = isoAdd(d, 1);
      }
    }
  }

  // 构建完整天数列表（无 60 天截断，上限设为合理 366 防死循环）
  const daysList = [];
  if (state.start && state.end && state.start <= state.end) {
    let cur = state.start;
    while (cur <= state.end && daysList.length < 366) {
      daysList.push(cur);
      cur = isoAdd(cur, 1);
    }
  }
  const daysSet = new Set(daysList);

  // 识别无日期或超出行程区间的行程/住宿/杂费，确保表内各列纵向加总 100% 等于底部小计（P0-06）
  const undatedLegs = sortAndChainLegs(
    (state.legs || []).filter((l) => l && (!l.date || !daysSet.has(l.date)) && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0))
  );
  const outRangeLodgingDates = Object.keys(lodgingByNightCents)
    .filter((d) => !daysSet.has(d) && lodgingByNightCents[d] > 0)
    .sort((a, b) => a.localeCompare(b));
  const miscDated = (state.misc || []).filter((m) => m && (Number(m.amount) || 0) > 0 && m.date && daysSet.has(m.date));
  const miscRest = (state.misc || []).filter((m) => m && (Number(m.amount) || 0) > 0 && (!m.date || !daysSet.has(m.date)));

  // 伙食与市内交通逐日严格人天/整数分分配（数学保证：各行住勤费金额之和 === c.meal，各行杂费之和 === miscAll，且日数绝不误算随行学生）
  const preferRoundTrip = c.boardMode === 'full' || c.boardMode === 'meal-only';
  const allocateDailySubsidy = (totalPD, totalCents) => {
    const len = daysList.length;
    const pds = new Array(len).fill(0);
    const cents = new Array(len).fill(0);
    if (!len || (totalPD <= 0 && totalCents <= 0)) return { pds, cents };
    const order = [];
    if (preferRoundTrip) {
      order.push(0);
      if (len > 1) order.push(len - 1);
      for (let i = 1; i < len - 1; i++) order.push(i);
    } else {
      for (let i = 0; i < len; i++) order.push(i);
    }
    const baseCap = c.staffCount > 0 ? c.staffCount : Math.max(1, c.n);
    const neededPerDay = totalPD / len;
    const dailyCap = neededPerDay > baseCap ? Math.ceil(neededPerDay * 2) / 2 : baseCap;
    let rem = Math.round(totalPD * 100) / 100;
    for (let oi = 0; oi < order.length && rem > 1e-6; oi++) {
      const di = order[oi];
      const isLastSlot = oi === order.length - 1;
      const take = isLastSlot ? rem : Math.min(dailyCap, rem);
      pds[di] = Math.round(take * 100) / 100;
      rem = Math.round((rem - pds[di]) * 100) / 100;
    }
    const alloc = allocateCents(totalCents, pds);
    for (let i = 0; i < len; i++) cents[i] = alloc[i] || 0;
    return { pds, cents };
  };
  const mealAlloc = allocateDailySubsidy(c.mealPersonDays ?? (c.mealDays * c.staffCount), c.mealCents);
  const transitAlloc = allocateDailySubsidy(state.officialCar ? 0 : (c.transitPersonDays ?? (c.transitDays * c.staffCount)), c.transitCents);
  const fmtPD = (v) => (v > 0 ? (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)))) : '');

  const legKindLabel = (l) => (l.mode === 'train' && /^[GDC]/.test(l.trainNo || '') ? '高铁/动车' : (l.mode === 'plane' ? '飞机' : MODE_LABEL[l.mode] || ''));
  const legFareCents = (l) => {
    if (state.officialCar || c.scope === 'kailiCity') return 0;
    return c.legClaims[l.id]?.claimedTotalCents ?? (toCents(l.amount) + toCents(l.fee));
  };

  const allRows = [];
  for (let dayIdx = 0; dayIdx < daysList.length; dayIdx++) {
    const day = daysList[dayIdx];
    const dt = dparts(day);
    const legs = byDate[day] || [];
    const dayMealPD = mealAlloc.pds[dayIdx] || 0;
    const mealAmtCents = mealAlloc.cents[dayIdx] || 0;
    const transitAmtCents = transitAlloc.cents[dayIdx] || 0;
    const lodgingAmtCents = c.scope === 'kailiCity' ? 0 : (lodgingByNightCents[day] || 0);
    const dayMisc = miscDated.filter((m) => m.date === day);

    const miscLabels = [];
    const miscAmts = [];
    if (transitAmtCents) { miscLabels.push('市内交通'); miscAmts.push(yuan2(fromCents(transitAmtCents))); }
    for (const m of dayMisc) {
      miscLabels.push(esc(m.item || '杂费'));
      miscAmts.push(yuan2(fromCents(c.scope === 'kailiCity' ? 0 : toCents(m.amount))));
    }

    if (routeDisplayMode === 'chain' && legs.length > 1) {
      // 完整中转分段明细模式：同日每段行程逐行展示，补助与住宿仅挂首行防止重复累加
      legs.forEach((l, li) => {
        const isFirst = li === 0;
        const fc = legFareCents(l);
        allRows.push(`<tr class="dr" style="${rowH(380)}">
          <td class="fill nw sm">${dt.y}</td><td class="fill nw sm">${dt.m}</td><td class="fill nw sm">${dt.d}</td>
          <td class="fill sm">${esc(fmtRoutePoint(l.from || '', routeNameMode))}</td><td class="fill sm">${esc(fmtRoutePoint(l.to || '', routeNameMode))}</td>
          <td class="fill sm">${esc(legKindLabel(l))}</td><td class="fill center nw sm">${fc ? yuan2(fromCents(fc)) : ''}</td>
          <td colspan="2" class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td>
          <td class="fill nw sm">${isFirst && mealAmtCents ? fmtPD(dayMealPD) : ''}</td>
          <td class="fill sm">${isFirst ? (mealAmtCents ? '伙食补助' : (preferRoundTrip ? '会议安排' : '')) : ''}</td>
          <td class="fill center nw sm">${isFirst && mealAmtCents ? yuan2(fromCents(mealAmtCents)) : ''}</td>
          <td class="fill center nw sm">${isFirst && lodgingAmtCents ? yuan2(fromCents(lodgingAmtCents)) : ''}</td>
          <td class="fill sm misc-lbl">${isFirst ? miscLabels.join('<br>') : ''}</td>
          <td class="fill center nw sm">${isFirst ? miscAmts.join('<br>') : ''}</td>
        </tr>`);
      });
    } else {
      const from = legs.length ? fmtRoutePoint(legs[0].from || '', routeNameMode) : (day === state.start ? '凯里' : '');
      const to = legs.length ? fmtRoutePoint(legs[legs.length - 1].to || '', routeNameMode) : (day === state.end ? '凯里' : '');
      const kinds = [...new Set(legs.map(legKindLabel))].filter(Boolean).join('、');
      const fareCents = legs.reduce((a, l) => a + legFareCents(l), 0);

      allRows.push(`<tr class="dr" style="${rowH(380)}">
        <td class="fill nw sm">${dt.y}</td><td class="fill nw sm">${dt.m}</td><td class="fill nw sm">${dt.d}</td>
        <td class="fill sm">${esc(from)}</td><td class="fill sm">${esc(to)}</td>
        <td class="fill sm">${esc(kinds)}</td><td class="fill center nw sm">${fareCents ? yuan2(fromCents(fareCents)) : ''}</td>
        <td colspan="2" class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td>
        <td class="fill nw sm">${mealAmtCents ? fmtPD(dayMealPD) : ''}</td>
        <td class="fill sm">${mealAmtCents ? '伙食补助' : (preferRoundTrip ? '会议安排' : '')}</td>
        <td class="fill center nw sm">${mealAmtCents ? yuan2(fromCents(mealAmtCents)) : ''}</td>
        <td class="fill center nw sm">${lodgingAmtCents ? yuan2(fromCents(lodgingAmtCents)) : ''}</td>
        <td class="fill sm misc-lbl">${miscLabels.join('<br>')}</td>
        <td class="fill center nw sm">${miscAmts.join('<br>')}</td>
      </tr>`);
    }
  }

  for (const l of undatedLegs) {
    const dt = dparts(l.date);
    const fc = legFareCents(l);
    allRows.push(`<tr class="dr" style="${rowH(380)}">
      <td class="fill nw sm">${dt.y}</td><td class="fill nw sm">${dt.m}</td><td class="fill nw sm">${dt.d}</td>
      <td class="fill sm">${esc(fmtRoutePoint(l.from || '', routeNameMode))}</td><td class="fill sm">${esc(fmtRoutePoint(l.to || '', routeNameMode))}</td>
      <td class="fill sm">${esc(legKindLabel(l))}</td><td class="fill center nw sm">${fc ? yuan2(fromCents(fc)) : ''}</td>
      <td colspan="2" class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td>
      <td></td><td></td><td></td><td></td><td></td><td></td>
    </tr>`);
  }

  // P0-06：超出出差日期区间或无入住日期的已核定宿费补入明细行，保证纵向加总 === c.lodgingClaim
  for (const d of outRangeLodgingDates) {
    const dt = d === '__undated__' ? { y: '', m: '', d: '' } : dparts(d);
    const lAmtCents = lodgingByNightCents[d];
    allRows.push(`<tr class="dr" style="${rowH(380)}">
      <td class="fill nw sm">${dt.y}</td><td class="fill nw sm">${dt.m}</td><td class="fill nw sm">${dt.d}</td>
      <td class="fill sm" colspan="2">${d === '__undated__' ? '未填日期宿费' : '补列宿费'}</td>
      <td></td><td></td>
      <td colspan="2"></td><td></td><td></td><td></td>
      <td></td><td></td><td></td>
      <td class="fill center nw sm">${yuan2(fromCents(lAmtCents))}</td>
      <td></td><td></td>
    </tr>`);
  }

  for (const m of miscRest) {
    const dt = dparts(m.date);
    const mAmtCents = c.scope === 'kailiCity' ? 0 : toCents(m.amount);
    if (mAmtCents <= 0) continue;
    allRows.push(`<tr class="dr" style="${rowH(380)}">
      <td class="fill nw sm">${dt.y}</td><td class="fill nw sm">${dt.m}</td><td class="fill nw sm">${dt.d}</td>
      ${'<td></td>'.repeat(13)}
      <td class="fill sm misc-lbl">${esc(m.item || '杂费')}</td>
      <td class="fill center nw sm">${yuan2(fromCents(mAmtCents))}</td>
    </tr>`);
  }

  while (allRows.length < 5) allRows.push(emptyRow());

  // 按每页 14 行拆分页，确保长行程零截断、每页自带完整表头
  const chunks = [];
  for (let i = 0; i < allRows.length; i += DETAIL_ROWS_PER_PAGE) {
    chunks.push(allRows.slice(i, i + DETAIL_ROWS_PER_PAGE));
  }
  const totalPages = chunks.length;

  const dest = state.destination || '';
  const destFont = dest.length > 10 ? '7.2pt' : dest.length > 6 ? '8pt' : '9pt';
  const mainLvText = levelLabel(c.primaryLevel);
  const lvFont = mainLvText.length >= 6 ? '6.8pt' : '7.4pt';
  const miscAllCents = c.miscTotalCents + c.transitCents;
  const miscAll = fromCents(miscAllCents);
  const spacer = '<span style="display:inline-block;width:3.5mm"></span>';

  const detailTitleFont = `'SimHei','Heiti SC','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif`;

  const bodies = chunks.map((pageRows, idx) => {
    const isLast = idx === totalPages - 1;
    const footerRows = isLast ? `
    <tr style="${rowH(380)}"><td colspan="5" class="lbl10">小计</td><td></td><td class="fill center nw sm">${c.transportCents ? yuan2(c.transport) : ''}</td><td colspan="2" class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill sm"></td><td class="fill center nw sm">${c.mealCents ? yuan2(c.meal) : ''}</td><td class="fill center nw sm">${c.lodgingClaimCents ? yuan2(c.lodgingClaim) : ''}</td><td></td><td class="fill center nw sm">${miscAllCents ? yuan2(miscAll) : ''}</td></tr>
    <tr style="${rowH(431)}"><td colspan="15" class="fill" style="text-align:left;padding:0.5mm 2.5mm;font-size:8.8pt;line-height:1.25">以上单据${spacer}共 <span class="fill">${c.invoiceCount}</span>张${spacer}总计金额 <span class="fill">¥ ${yuan2(c.total)}</span>　（大写：${rmbUpper(c.total)}）</td><td class="lbl10" style="text-align:left;padding:0.5mm 0.6mm;font-size:7.6pt;line-height:1.15">经领人盖章</td><td colspan="2"></td></tr>
    <tr style="${rowH(467)}"><td colspan="15" style="text-align:left;padding:0.5mm 2.5mm;font-size:8.8pt"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:2mm;width:100%"><span>1.预支旅费币</span><span>2.外借旅费币</span><span>3.缴回现款币</span><span>4.补领现款币</span></div></td><td></td><td colspan="2"></td></tr>` : `
    <tr style="${rowH(340)}"><td colspan="18" class="small center">—— 本页小计转下页（第 ${idx + 1} / ${totalPages} 页）——</td></tr>`;
    const signOutside = isLast
      ? `<div class="doc-foot-outside" style="width:19.4cm;margin:2.5mm auto 0;display:grid;grid-template-columns:repeat(4,1fr);align-items:center;font-size:10pt;padding:0 2mm"><span>主管：</span><span>审核：</span><span>出纳：</span><span>报销人：</span></div>`
      : '';

    return `
    <div class="doc-title-outside" style="width:19.4cm;margin:0 auto 2mm;display:flex;align-items:baseline;justify-content:space-between;gap:2mm;white-space:nowrap">
      <span style="flex:1"></span>
      <span style="font-family:${detailTitleFont};font-size:17pt;font-weight:700;letter-spacing:2px;text-align:center">旅差费报销明细表${totalPages > 1 ? `（${idx + 1}/${totalPages}）` : ''}</span>
      <span style="flex:1;text-align:right;font-size:9.8pt">填报日期：<span class="fill">${f.y}</span> 年 <span class="fill">${f.m}</span> 月 <span class="fill">${f.d}</span> 日</span>
    </div>
    <table style="width:19.4cm">
      <colgroup><col style="width:${colW}" /></colgroup>
      <tr style="${rowH(560)}">
        <td colspan="2" class="lbl10">姓名</td><td colspan="2" class="fill">${esc(names[0] || '')}</td>
        <td class="lbl10">职别</td><td class="fill lv-cell" style="font-size:${lvFont};line-height:1.08">${esc(mainLvText)}</td>
        <td colspan="2" class="lbl10">出差地点</td><td colspan="2" class="fill" style="font-size:${destFont};line-height:1.15">${esc(dest)}</td>
        <td colspan="2" class="lbl10">出差日期</td>
        <td colspan="6" class="fill" style="font-size:8.3pt;line-height:1.2">自${s.y}年${s.m}月${s.d}日至${e.y}年${e.m}月${e.d}日计${c.days}天</td></tr>
      <tr style="${rowH(520)}"><td colspan="2" class="lbl10">事由</td><td colspan="10" class="fill" style="font-size:9.2pt">${esc(state.purpose || '')}</td><td colspan="2" class="lbl10">随行人员</td><td colspan="4" class="fill">${esc(names.slice(1).join('、'))}</td></tr>
      <tr style="${rowH(440)}"><td colspan="3" class="lbl10">日  期</td><td colspan="2" class="lbl10">起讫地点</td><td colspan="2" class="lbl10">车 船 费</td><td colspan="5" class="lbl10">在 途 伙 食 津 贴</td><td colspan="3" class="lbl10">住  勤  费</td><td class="lbl10">宿费</td><td colspan="2" class="lbl10">杂    费</td></tr>
      <tr style="${rowH(440)}"><td class="lbl10">年</td><td class="lbl10">月</td><td class="lbl10">日</td><td class="lbl10">起</td><td class="lbl10">讫</td><td class="lbl10">类别</td><td class="lbl10">金额</td><td colspan="2" class="lbl10">在车船<br>日期</td><td class="lbl10">步行<br>里程</td><td class="lbl10">日数</td><td class="lbl10">金额</td><td class="lbl10">日数</td><td class="lbl10">摘要</td><td class="lbl10">金额</td><td class="lbl10"></td><td class="lbl10">项目</td><td class="lbl10">金额</td></tr>
      ${pageRows.join('')}
      ${footerRows}
    </table>${signOutside}${totalPages > 1 ? `<div class="page-foot">第 ${idx + 1} 页 / 共 ${totalPages} 页</div>` : ''}`;
  });

  return wrap(
    'portrait',
    '1.2cm 0.6cm',
    bodies,
    '.lbl10{text-align:center;font-size:8.5pt;line-height:1.18;white-space:normal;word-break:break-word}.doc .fill{font-size:9.3pt}.doc .sm{font-size:7.8pt;line-height:1.15}.doc .nw{white-space:nowrap}.doc .misc-lbl{white-space:normal;word-break:break-all;font-size:7.6pt;line-height:1.12}.doc .lv-cell{padding:0.3mm 0.4mm;word-break:break-all}'
  );
}

// ---------- 3. 原始单据粘贴单（绿色横版原件复刻：全票种合一 + 口径自选 + 容量顺延分页） ----------
const PASTE_GREEN = '#2f9b7d';
const PASTE_ITEMS_PER_PAGE = 10;
const PASTE_CSS = `
.paste{position:relative;width:295mm;height:204mm;margin:0 auto;overflow:hidden;font-family:"Kaiti SC","KaiTi","STKaiti","FZKai-Z03S","Songti SC","SimSun",serif;color:${PASTE_GREEN}}
.paste .bind{position:absolute;left:12mm;top:8mm;bottom:8mm;border-left:1.5pt dotted ${PASTE_GREEN}}
.paste h1{position:absolute;left:38mm;top:14mm;width:132mm;margin:0;text-align:center;font-size:26pt;font-weight:700;letter-spacing:4px;color:${PASTE_GREEN};border-bottom:1.5pt solid ${PASTE_GREEN};padding-bottom:2mm;font-family:inherit}
.paste .note{position:absolute;left:42mm;top:44mm;width:124mm;font-size:12pt;line-height:2}
.paste .hint{position:absolute;left:20mm;top:70mm;width:170mm;height:118mm;border:1px dashed #cfe3dc;color:#9bbdb2;display:flex;align-items:center;justify-content:center;font-size:13pt;text-align:center;padding:8mm}
.paste table{position:absolute;left:203mm;top:11mm;width:85mm;border-collapse:collapse;table-layout:fixed;height:182mm}
.paste td{border:1.2pt solid ${PASTE_GREEN};padding:1.4mm 2mm;vertical-align:middle;font-size:11.5pt;text-align:center;line-height:1.28}
.paste td.k{width:28mm;letter-spacing:1px}
.paste td.v{text-align:left;font-family:inherit;font-size:10.5pt}
.paste td.desc{height:116mm;vertical-align:top;text-align:left;padding:2mm 2.8mm;line-height:1.45;font-size:10pt}
.paste .mini{font-size:8.4pt;line-height:1.38;color:#3b6f60;margin-top:1.8mm}
.paste .mode-tag{font-size:8pt;color:#2c7a62;margin-top:1.5mm;border-top:1px dashed #b9dcd1;padding-top:1mm}
@media print{
  .paste .hint{display:none!important}
  .paste.paste-hc{color:#111!important}
  .paste.paste-hc .bind{border-left-color:#111!important}
  .paste.paste-hc h1{color:#111!important;border-bottom-color:#111!important}
  .paste.paste-hc td{border-color:#111!important;color:#111!important}
  .paste.paste-hc .mini,.paste.paste-hc .mode-tag{color:#222!important;border-top-color:#444!important}
}
`;

export function pasteForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const f = dparts(state.fillDate);
  const amountMode = state.pasteAmountMode === 'claimed' ? 'claimed' : 'raw';
  const isRaw = amountMode === 'raw';
  const routeNameMode = state.routeNameMode || 'city';
  const hasOverrideCount = state.invoiceCountOverride != null && state.invoiceCountOverride !== '';

  const activeLegs = state.officialCar
    ? []
    : sortAndChainLegs((state.legs || []).filter((l) => l && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0)));
  const activeLodging = [...(state.lodging || [])]
    .map((l, idx) => ({ l, idx }))
    .filter(({ l }) => l && (Number(l.amount) || 0) > 0)
    .sort((a, b) => ((a.l.checkIn || a.l.invoiceDate || '9999-99-99').localeCompare(b.l.checkIn || b.l.invoiceDate || '9999-99-99')));
  const activeMisc = [...(state.misc || [])]
    .filter((m) => m && (Number(m.amount) || 0) > 0)
    .sort((a, b) => ((a.date || '9999-99-99').localeCompare(b.date || '9999-99-99')));

  // 全票种按「① 城市间交通 → ② 住宿费 → ③ 其他合规票据」统一归入同一粘贴单体系
  const entries = [];
  const cats = [];
  if (activeLegs.length) cats.push('交通');
  if (activeLodging.length) cats.push('住宿');
  if (activeMisc.length) cats.push('其他');

  for (const l of activeLegs) {
    const lc = c.legClaims[l.id];
    const rawCents = toCents(l.amount) + toCents(l.fee);
    const claimedCents = c.scope === 'kailiCity' ? 0 : (lc?.claimedTotalCents ?? rawCents);
    const valCents = isRaw ? rawCents : claimedCents;
    const diffCents = rawCents - claimedCents;
    const fromTxt = fmtRoutePoint(l.from || '', routeNameMode);
    const toTxt = fmtRoutePoint(l.to || '', routeNameMode);
    let note = `${yuan2(fromCents(valCents))}元`;
    if (diffCents > 0) {
      note = isRaw
        ? `票面${yuan2(fromCents(rawCents))}元（实报${yuan2(fromCents(claimedCents))}元）`
        : `实报${yuan2(fromCents(claimedCents))}元（票面${yuan2(fromCents(rawCents))}元）`;
    }
    entries.push({
      cat: '交通',
      amountCents: valCents,
      line: `[交通] ${fmtDate(l.date) || ''} ${fromTxt}→${toTxt} ${l.trainNo || l.flight || ''} ${l.seatClass || ''} ${note}`.replace(/\s+/g, ' ').trim(),
    });
  }

  // 注意：lodgingClaimsCents 与 compute.js 中过滤后的 lodging 数组索引一一对应
  const origLodgingFiltered = (state.lodging || []).filter((l) => l && (Number(l.amount) || 0) > 0);
  for (const { l } of activeLodging) {
    const filteredIdx = origLodgingFiltered.indexOf(l);
    const rawCents = toCents(l.amount);
    const claimedCents = c.scope === 'kailiCity' ? 0 : (c.lodgingClaimsCents?.[filteredIdx] ?? toCents(c.lodgingClaims?.[filteredIdx] ?? l.amount));
    const valCents = isRaw ? rawCents : claimedCents;
    const diffCents = rawCents - claimedCents;
    let note = `${yuan2(fromCents(valCents))}元`;
    if (diffCents > 0) {
      note = isRaw
        ? `票面${yuan2(fromCents(rawCents))}元（实报${yuan2(fromCents(claimedCents))}元）`
        : `实报${yuan2(fromCents(claimedCents))}元（票面${yuan2(fromCents(rawCents))}元）`;
    }
    const stay = l.checkIn && l.checkOut ? `${fmtDate(l.checkIn)}至${fmtDate(l.checkOut)}` : (l.nights ? `${l.nights}晚` : '');
    entries.push({
      cat: '住宿',
      amountCents: valCents,
      line: `[住宿] ${l.hotel || '住宿'} ${stay} ${note}`.replace(/\s+/g, ' ').trim(),
    });
  }

  for (const m of activeMisc) {
    const rawCents = toCents(m.amount);
    const claimedCents = c.scope === 'kailiCity' ? 0 : rawCents;
    const valCents = isRaw ? rawCents : claimedCents;
    entries.push({
      cat: '其他',
      amountCents: valCents,
      line: `[其他] ${m.item || '杂费'} ${m.date ? fmtDate(m.date) + ' ' : ''}${yuan2(fromCents(valCents))}元`.trim(),
    });
  }

  const grandTotalCents = entries.reduce((a, e) => a + e.amountCents, 0);
  const chunks = [];
  if (!entries.length) {
    chunks.push([]);
  } else {
    for (let i = 0; i < entries.length; i += PASTE_ITEMS_PER_PAGE) {
      chunks.push(entries.slice(i, i + PASTE_ITEMS_PER_PAGE));
    }
  }
  const totalPages = chunks.length;
  const itemTitle = cats.length ? `差旅费（${cats.join('、')}等原始凭据）` : '';
  const purpose = `${names.join('、')}${state.start && state.end ? ` ${fmtDate(state.start)}至${fmtDate(state.end)}` : ''}${state.destination ? `赴${state.destination}` : ''}${state.purpose ? state.purpose : ''}差旅`;
  const modeLabel = isRaw ? '口径：原票票面总额' : '口径：实报凭证核定额';

  const bodies = chunks.map((pageEntries, idx) => {
    const isLast = idx === totalPages - 1;
    const pageCount = pageEntries.length;
    const pageAmtCents = pageEntries.reduce((a, e) => a + e.amountCents, 0);
    const pageTag = totalPages > 1 ? `（第 ${idx + 1}/${totalPages} 页）` : '';

    // 原始单据张数栏仅显示纯“数量+张”（如 4张），彻底去掉括号及括号内构成说明
    let countText = '';
    if (!entries.length || totalPages === 1) {
      countText = c.invoiceCount ? `${c.invoiceCount}张` : '';
    } else {
      countText = `${pageCount}张`;
    }

    const totalFooter = totalPages > 1 && isLast
      ? `<div class="mode-tag">全单申报共 ${c.invoiceCount}张 · 全单累计总金额：${yuan2(fromCents(grandTotalCents))} 元 · 共 ${totalPages} 页 · ${modeLabel}</div>`
      : `<div class="mode-tag">${modeLabel}${totalPages > 1 ? ` · 第 ${idx + 1}/${totalPages} 页` : ''}</div>`;

    const pasteCls = state.pasteHighContrast === false ? 'paste' : 'paste paste-hc';
    return `
  <div class="${pasteCls}">
    <div class="bind"></div>
    <h1>原始单据粘贴单</h1>
    <div class="note">说明：<br>　　1、粘单据时不得超过左边黑线以便装订。<br>　　2、不得粘贴无主管人批核单据。</div>
    <div class="hint">此处粘贴：${esc(itemTitle || '原始单据')}${pageTag}（打印时不显示此提示框）</div>
    <table>
      <tr><td class="k">日　期</td><td class="v">${f.y ? `${f.y} 年 ${f.m} 月 ${f.d} 日` : '　　年　　月　　日'}</td></tr>
      <tr><td class="k">项　目</td><td class="v">${esc(itemTitle)}${esc(pageTag)}</td></tr>
      <tr><td class="k">原始单据张数</td><td class="v">${esc(countText)}</td></tr>
      <tr><td class="k">金　额</td><td class="v">${entries.length ? `${yuan2(fromCents(pageAmtCents))} 元` : ''}</td></tr>
      <tr><td class="k">经 手 人</td><td class="v">${esc(state.filler || names[0] || '')}</td></tr>
      <tr><td colspan="2" class="k" style="letter-spacing:6px">用途说明</td></tr>
      <tr><td colspan="2" class="desc">${esc(purpose)}${pageEntries.length ? `<div class="mini">${pageEntries.map((e) => esc(e.line)).join('<br>')}</div>` : ''}${totalFooter}</td></tr>
    </table>
  </div>`;
  });

  return { css: `${pageCss('landscape', '0')}${PASTE_CSS}`, bodies };
}

// ---------- 4. 差旅费报销清单（填写依据） ----------
const shortRule = (t) => {
  const s = String(t || '').replace(/（[^）]*）/g, '').replace(/《[^》]*》/g, '');
  const parts = s.split(/(?<=[。；])/);
  let out = '';
  for (const p of parts) {
    if ((out + p).length > 110 || out.length > 70) break;
    out += p;
  }
  return out.length < s.length ? out.replace(/[；]$/, '') + '。' : s;
};

export function listForm(state) {
  const c = compute(state);
  const names = travelersList(state);
  const groups = ['城市间交通费', '伙食补助费', '市内交通费', '住宿费', '杂费'];
  const rows = [];
  for (const g of groups) {
    const its = c.items.filter((i) => i.group === g);
    if (!its.length) continue;
    // P1-4：避免大 rowspan 导致 Chromium 打印时把整张表推到第 2 页造成第 1 页大面积空白
    its.forEach((it, i) => rows.push(`<tr><td class="center ${i > 0 ? 'grp-cont' : ''}">${i === 0 ? g : ''}</td><td>${esc(it.name)}</td><td class="right">${yuan2(it.amount)}</td><td class="small">${esc(shortRule(it.basis))}</td><td class="small">${esc(it.source)}</td></tr>`));
  }
  const warnHtml = c.warnings.map((w) => `<li class="c-${w.level}">【${{ error: '错误', warn: '注意', info: '说明', ok: '核对' }[w.level]}】${esc(w.msg)}${w.cite ? `<div class="small">依据：${esc(w.cite)}</div>` : ''}</li>`).join('');
  const body = `
  <h1>差旅费报销清单</h1>
  <div class="sub">出差人：${esc(names.join('、'))}　　目的地：${esc(state.destination || '')}　　${state.start ? fmtDate(state.start) : ''} 至 ${state.end ? fmtDate(state.end) : ''}（${c.days} 天）　　填报日期：${state.fillDate ? fmtDate(state.fillDate) : ''}</div>
  <table class="list-tbl" style="width:100%;table-layout:fixed">
    <colgroup><col style="width:24mm"><col style="width:52mm"><col style="width:19mm"><col><col style="width:30mm"></colgroup>
    <thead><tr><th>费用项目</th><th>填写内容</th><th>金额（元）</th><th>填写依据</th><th>票据来源</th></tr></thead>
    <tbody>${rows.join('')}
    <tr><td colspan="2" class="lbl" style="font-size:10pt">合计（报销总额）</td><td class="right"><b>${yuan2(c.total)}</b></td><td colspan="2" class="small">大写：${rmbUpper(c.total)}　${esc(RULES.approvalLevel)}</td></tr>
    </tbody>
  </table>
  <h3 style="font-size:11.5pt;margin:4mm 0 1mm">需附单据与签字要求</h3>
  <ul class="small">
    <li>${esc(RULES.reimbDocs)}</li>
    <li>${esc(RULES.attachDoc)}</li>
    <li>${esc(RULES.pasteSheet)}</li>
    <li>${esc(RULES.signatures)}</li>
    <li>${esc(RULES.inkAndNames)}</li>
  </ul>
  <h3 style="font-size:11.5pt;margin:3mm 0 1mm">核对提示</h3>
  <ul>${warnHtml}</ul>
  <div class="sig-block">
    <div class="sig"><span>制单：</span><span>部门负责人：</span><span>日期：</span></div>
    <div class="note small">政策依据：《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号）及其附件1-1/1-2；《黔东南理工职业学院财务管理实施细则（试行）》；《财务报账管理规定（试行）》｜政策版本：${esc(POLICY_META.version)}（${esc(POLICY_META.effectiveDate)}生效）· 模板 ${esc(POLICY_META.templateVersion)}</div>
  </div>`;
  return wrap(
    'portrait',
    '12mm 14mm',
    body,
    '.doc .list-tbl,.doc .list-tbl tbody{break-inside:auto;page-break-inside:auto}.doc thead{display:table-header-group}.doc tr{break-inside:avoid;page-break-inside:avoid}.doc .grp-cont{border-top-color:transparent}.doc .sig-block{break-inside:avoid;page-break-inside:avoid;margin-top:4mm}.doc th{border:1px solid #000;font-weight:600;text-align:center;background:#f3f3f3;padding:1.5mm}.doc td{padding:1.5mm 2mm}'
  );
}

// ---------- 5. 电子发票 A4 拼版附件（每页 2 张，含 OFD/无位图占位框，绝不静默漏印） ----------
const COLLAGE_CSS = `
.collage-head{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #cbd5e1;padding-bottom:2mm;margin-bottom:4mm;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:9.5pt;color:#334155}
.collage-head b{font-size:11pt;color:#0f172a}
.collage-grid{display:flex;flex-direction:column;gap:6mm}
.inv-slot{height:124mm;border:1px dashed #94a3b8;border-radius:2mm;padding:2.5mm;display:flex;flex-direction:column;background:#fff}
.inv-cap{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:8.5pt;color:#475569;display:flex;justify-content:space-between;margin-bottom:2mm;padding-bottom:1mm;border-bottom:1px solid #e2e8f0}
.inv-cap b{color:#0f172a}
.inv-img-wrap{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden}
.inv-img-wrap img{max-width:100%;max-height:100%;object-fit:contain}
.inv-placeholder{border:1.5px dashed #d97706;background:#fffbeb;color:#92400e;border-radius:2mm;padding:10mm 8mm;text-align:center;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:10pt;line-height:1.85;width:100%;max-width:155mm}
.inv-placeholder b{font-size:11.5pt;display:block;margin-bottom:2mm}
.collage-empty{padding:40mm 10mm;text-align:center;color:#64748b;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:11pt;line-height:1.8}
`;

export function collageForm(state) {
  const fileById = Object.fromEntries((state.files || []).map((f) => [f.id, f]));
  const ordered = [];
  const seen = new Set();
  const pushFile = (fileId, tag, summary) => {
    if (!fileId || seen.has(fileId)) return;
    const f = fileById[fileId];
    if (!f || f.duplicateOf || f.ignored) return;
    seen.add(fileId);
    ordered.push({ file: f, tag, summary });
  };

  // 按报销明细顺序排布：城市间交通 → 住宿 → 其他费用
  if (!state.officialCar) {
    for (const l of sortAndChainLegs(state.legs || [])) {
      pushFile(l.fileId, '城市间交通', `${l.date || ''} ${l.from || ''}→${l.to || ''} ¥${yuan2(fromCents(toCents(l.amount) + toCents(l.fee)))}`.trim());
    }
  }
  for (const l of state.lodging || []) {
    pushFile(l.fileId, '住宿费', `${l.hotel || '住宿'} ¥${yuan2(l.amount)}`);
  }
  for (const m of state.misc || []) {
    pushFile(m.fileId, '其他费用', `${m.item || '杂费'} ¥${yuan2(m.amount)}`);
  }
  // 补充已识别为发票但未挂接明细的票据
  for (const f of state.files || []) {
    if (['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other'].includes(f.kind)) {
      pushFile(f.id, KIND_LABEL[f.kind] || '票据', f.data?.amount ? `¥${yuan2(f.data.amount)}` : '');
    }
  }

  if (!ordered.length) {
    return wrap('portrait', '10mm 12mm', [`<div class="collage-empty">当前暂无可拼版的电子发票。<br>拖入 PDF / OFD 或图片格式的电子发票后，此处将自动按明细顺序 2 合 1 排版，方便直接 A4 打印裁切粘贴。</div>`], COLLAGE_CSS);
  }

  const names = travelersList(state);
  const totalPages = Math.ceil(ordered.length / 2);
  const bodies = [];
  for (let p = 0; p < totalPages; p++) {
    const pair = ordered.slice(p * 2, p * 2 + 2);
    const slots = pair.map((item, idx) => {
      const no = p * 2 + idx + 1;
      const src = item.file.previewUrl ? safeImgSrc(item.file.previewUrl) : '';
      const isOfd = /\.ofd$/i.test(item.file.name || '') || item.file.ext === 'ofd';
      const invNo = item.file.data?.invoiceNo || '';
      const inner = src
        ? `<img src="${src}" alt="${esc(item.file.name)}">`
        : `<div class="inv-placeholder">
             <b>${isOfd ? 'OFD 电子原件占位提示' : '原始票据图像缺失占位'}</b>
             文件：${esc(item.file.name)}<br>
             ${invNo ? `发票号码：${esc(invNo)}<br>` : ''}
             ${item.summary ? `摘要金额：${esc(item.summary)}<br>` : ''}
             ${isOfd ? 'OFD 格式无法直接转为位图拼版，请用 OFD 阅读器单独打印原件附在本单据后。' : '草稿未含可用位图，请核对原文件或重新拖入该票据打印。'}
           </div>`;
      return `<div class="inv-slot">
        <div class="inv-cap"><span><b>#${no} ${esc(item.tag)}</b> · ${esc(item.file.name)}</span><span>${esc(item.summary)}</span></div>
        <div class="inv-img-wrap">${inner}</div>
      </div>`;
    }).join('');
    bodies.push(`
      <div class="collage-head">
        <b>电子发票拼版附件（${esc(names.join('、') || '出差报销')}）</b>
        <span>共 ${ordered.length} 张 · 第 ${p + 1} / ${totalPages} 页 · 沿虚线裁切粘贴</span>
      </div>
      <div class="collage-grid">${slots}</div>
    `);
  }

  return wrap('portrait', '10mm 12mm', bodies, COLLAGE_CSS);
}

export function renderDoc(id, state) {
  switch (id) {
    case 'approval': return approvalForm(state);
    case 'detail': return detailForm(state);
    case 'paste': return pasteForm(state);
    case 'list': return listForm(state);
    case 'collage': return collageForm(state);
    default: return { css: '', bodies: [] };
  }
}
