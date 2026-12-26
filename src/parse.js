// ============================================================
// 票据解析引擎：PDF（坐标行重组 + CMap）/ OFD / ZIP / DOCX / XLSX / DOC / 图片 OCR
// 导出纯文本解析函数（无 DOM 依赖，便于自动化测试）与浏览器端文件处理入口
// ============================================================
import { ALL_KNOWN_CITIES, QDN_COUNTIES, GUIZHOU_CITIES, HUB_TO_CITY, extractCleanCity } from './rules.js';

// ---------- 文本规范化（含 Chrome 打印 PDF 康熙部首 / CJK 部首扩展归一化，修复 P1-13） ----------
const CJK_RADICAL_MAP = {
  '⻋': '车', '⻜': '飞', '⻔': '门', '⻥': '鱼', '⻩': '黄', '⻓': '长', '⻄': '西', '⻪': '马',
  '⻢': '马', '⻛': '风', '⻦': '鸟', '⻨': '麦', '⻬': '齐', '⻮': '齿', '⻰': '龙', '⻳': '龟',
  '⻅': '见', '⻉': '贝', '⻗': '雨', '⻙': '韦', '⻚': '页', '⻝': '食', '⻠': '食', '⻣': '骨',
  '⻤': '鬼', '⻧': '卤', '⻫': '齐', '⻭': '齿', '⻯': '龙',
  '⼀': '一', '⼆': '二', '⼈': '人', '⼊': '入', '⼋': '八', '⼗': '十', '⼝': '口', '⼟': '土',
  '⼤': '大', '⼥': '女', '⼦': '子', '⼩': '小', '⼭': '山', '⼯': '工', '⼲': '干', '⼼': '心',
  '⼿': '手', '⽂': '文', '⽅': '方', '⽇': '日', '⽉': '月', '⽊': '木', '⽔': '水', '⽕': '火',
  '⽤': '用', '⽥': '田', '⽩': '白', '⽬': '目', '⽯': '石', '⽴': '立', '⽶': '米', '⽺': '羊',
  '⽼': '老', '⽿': '耳', '⾃': '自', '⾄': '至', '⾏': '行', '⾒': '见', '⾔': '言', '⾛': '走',
  '⾜': '足', '⾝': '身', '⾞': '车', '⾟': '辛', '⾥': '里', '⾦': '金', '⻑': '长', '⾨': '门',
  '⾯': '面', '⾵': '风', '⾶': '飞', '⾷': '食', '⾼': '高', '⿊': '黑',
};
const CJK_RADICAL_RE = new RegExp(`[${Object.keys(CJK_RADICAL_MAP).join('')}]`, 'g');

export function normalizeText(t) {
  if (!t) return '';
  return String(t)
    .normalize('NFKC')
    .replace(CJK_RADICAL_RE, (c) => CJK_RADICAL_MAP[c] || c)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[￥]/g, '¥')
    .replace(/[：]/g, ':')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[，]/g, ',')
    .replace(/\u3000/g, ' ')
    .replace(/([\u4e00-\u9fa5])[ \t]+(?=[\u4e00-\u9fa5])/g, (m, ch, offset, str) => (ch === '日' && /\d$/.test(str.slice(0, offset)) ? m : ch));
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isValidYMD(y, m, d) {
  if (y < 2015 || y > 2035 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function mkIso(y, m, d) {
  if (!isValidYMD(+y, +m, +d)) return '';
  return `${+y}-${pad2(+m)}-${pad2(+d)}`;
}

export function fmtDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${y}年${+m}月${+d}日`;
}

export function fmtDateCN(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${y} 年 ${+m} 月 ${+d} 日`;
}

export function toISO(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function addDays(iso, n) {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function daysBetween(a, b) {
  if (!a || !b) return 0;
  const ms = new Date(b.slice(0, 10) + 'T00:00:00') - new Date(a.slice(0, 10) + 'T00:00:00');
  return Math.round(ms / 86400000) + 1;
}

export function nightsBetween(a, b) {
  if (!a || !b) return 0;
  const ms = new Date(b.slice(0, 10) + 'T00:00:00') - new Date(a.slice(0, 10) + 'T00:00:00');
  const n = Math.round(ms / 86400000);
  return n > 0 ? n : 0;
}

// ---------- 日期提取 ----------
const DATE_RE = /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/g;

export function extractDates(text) {
  const t = normalizeText(text);
  const out = [];
  const push = (y, mo, d, raw, index) => {
    const iso = mkIso(y, mo, d);
    if (iso) out.push({ y: +y, m: +mo, d: +d, iso, raw, index });
  };
  for (const m of t.matchAll(DATE_RE)) push(m[1], m[2], m[3], m[0], m.index);
  // 省略年份的范围："2025年11月20日至11月22日" / "2025年11月20-22日"
  for (const m of t.matchAll(/(20[123]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    push(m[1], m[4], m[5], m[0], m.index);
  }
  for (const m of t.matchAll(/(20[123]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(\d{1,2})\s*日/g)) {
    push(m[1], m[2], m[4], m[0], m.index);
  }
  const seen = new Set();
  return out.filter((d) => !seen.has(d.iso) && seen.add(d.iso));
}

// ---------- 红冲/作废负数票检测（P0-03） ----------
export function hasNegativeCurrencyAmount(text) {
  const t = normalizeText(text);
  // 匹配 "价税合计... ¥-680.00"、"¥ -680.00"、"-¥680.00"、"小写 -680.00"、"合计: -680.00"
  if (/[¥]\s*[-－]\s*[0-9][0-9,]*(?:\.\d{1,2})?/.test(t)) return true;
  if (/[-－]\s*[¥]\s*[0-9][0-9,]*(?:\.\d{1,2})?/.test(t)) return true;
  if (/(?:价税合计|合计金额|含税合计|小写|合\s*计|票\s*价|总\s*计|实付|实收)[^\d\n¥\-－]{0,55}[-－]\s*[0-9][0-9,]*(?:\.\d{1,2})?/.test(t)) return true;
  if (/CNY\s*[-－]\s*[0-9][0-9,]*(?:\.\d{1,2})?/i.test(t)) return true;
  return false;
}

export function isRedOrVoidInvoice(text, fileName = '') {
  const t = normalizeText(text);
  const fn = fileName || '';
  if (/销项负数|红字(?:电子)?发票|红字信息表|红字确认单|开具红字|红冲发票|电子发票\(作废\)|已作废|发票作废|作废标记|退票退款/.test(t)) {
    return true;
  }
  if (/红冲|红字|作废/.test(fn) && /发票|票|客票|行程单/.test(t + fn)) {
    return true;
  }
  if (hasNegativeCurrencyAmount(t)) return true;
  return false;
}

// ---------- 金额提取（P0-01 放宽价税合计跨度至 55 字并支持跨行，P0-03 严格过滤负数金额，兼容 OCR 小数点空格如 513. 76） ----------
export function extractAmounts(text) {
  const t = normalizeText(text).replace(/(\d+)\s*\.\s+(\d{1,2})(?![.\d])/g, '$1.$2');
  const amounts = [];
  const isPrecededByMinus = (str, numStartIdx) => {
    const before = str.slice(Math.max(0, numStartIdx - 3), numStartIdx);
    return /[-－]\s*$/.test(before);
  };
  const isFollowedByPct = (str, endIdx) => /^\s*[%％]/.test(str.slice(endIdx, endIdx + 3));

  const labeled = /(价税合计|含税合计|合计金额|小写|合\s*计|票\s*价|总\s*计|金\s*额|实付|实收|应收|退款|退票费|民航发展基金|燃油附加费|增值税税额|税\s*额|保险费|订票费)([^\d¥\n\-－]{0,55})(¥)?\s*([-－])?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(labeled)) {
    const label = m[1].replace(/\s/g, '');
    const gap = m[2] || '';
    const hasNeg = Boolean(m[4]);
    if (hasNeg) continue;
    // 跳过“不含税金额”“税率 9%”以及误跨到“税率”后面的数值
    if (label === '税额' && /税率/.test(gap)) continue;
    const endIdx = m.index + m[0].length;
    if (isFollowedByPct(t, endIdx)) continue;
    const v = parseFloat(m[5].replace(/,/g, ''));
    if (v > 0 && v < 1e6) {
      amounts.push({ label, value: v, index: m.index, rawGap: gap, hasCurrency: Boolean(m[3]) });
    }
  }

  // 跨相邻行提取“价税合计（大写）... \n （小写）¥1234.00”
  const crossLineRe = /(价税合计|含税合计)[\s\S]{0,90}?(?:小写[^\d¥\n]{0,16})?[¥]\s*([-－])?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(crossLineRe)) {
    if (m[2]) continue;
    const v = parseFloat(m[3].replace(/,/g, ''));
    if (v > 0 && v < 1e6 && !amounts.some((a) => a.label === '价税合计' && Math.abs(a.value - v) < 0.001)) {
      amounts.push({ label: '价税合计', value: v, index: m.index, crossLine: true, hasCurrency: true });
    }
  }

  // 兼容“价税合计(大写)... \n (小写) 1234.00”（无 ¥ 符号）
  const crossLowerRe = /小写[^\d¥\n\-－]{0,16}([-－])?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(crossLowerRe)) {
    if (m[1]) continue;
    const endIdx = m.index + m[0].length;
    if (isFollowedByPct(t, endIdx)) continue;
    const v = parseFloat(m[2].replace(/,/g, ''));
    if (v > 0 && v < 1e6 && !amounts.some((a) => a.label === '小写' && Math.abs(a.value - v) < 0.001)) {
      amounts.push({ label: '小写', value: v, index: m.index, crossLine: true });
    }
  }

  const plain = /¥\s*([-－])?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  for (const m of t.matchAll(plain)) {
    if (m[1] || isPrecededByMinus(t, m.index)) continue;
    const v = parseFloat(m[2].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '¥', value: v, index: m.index, hasCurrency: true });
  }
  const cny = /CNY\s*([-－])?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi;
  for (const m of t.matchAll(cny)) {
    if (m[1] || isPrecededByMinus(t, m.index)) continue;
    const v = parseFloat(m[2].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: 'CNY', value: v, index: m.index, hasCurrency: true });
  }
  const yuan = /([0-9][0-9,]*(?:\.\d{1,2})?)\s*元/g;
  for (const m of t.matchAll(yuan)) {
    if (isPrecededByMinus(t, m.index)) continue;
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (v > 0 && v < 1e6) amounts.push({ label: '元', value: v, index: m.index });
  }
  return amounts;
}

function pickAmount(amounts, labels) {
  // 先精确按标签优先级取（优先价税合计/小写/含税合计，绝不用中部不含税“合计”覆盖底部含税总额）
  for (const l of labels) {
    const hits = amounts.filter((a) => {
      if (l === '合计') return a.label === '合计' || a.label === '价税合计' || a.label === '含税合计' || a.label === '合计金额';
      return a.label.includes(l);
    });
    if (hits.length) {
      // 如果仅命中普通“合计”，检查是否有更大的带货币符号总价（如不含税合计 + 税额 = 价税合计）
      if (l === '合计' && hits.every((h) => h.label === '合计' || h.label === '合计金额')) {
        const subVal = hits[hits.length - 1].value;
        const biggerCurrency = amounts.filter((a) => (a.label === '¥' || a.label === 'CNY') && a.value > subVal && a.index > hits[hits.length - 1].index);
        if (biggerCurrency.length) {
          const taxCand = amounts.find((a) => a.label === '税额' || a.label === '增值税税额');
          if (taxCand) {
            const exact = biggerCurrency.find((b) => Math.abs((subVal + taxCand.value) - b.value) <= 0.05);
            if (exact) return exact.value;
          }
          return Math.max(...biggerCurrency.map((b) => b.value));
        }
      }
      // 同一优先级内取价税合计/含税合计或最大值
      const bestTaxed = hits.filter((h) => h.label === '价税合计' || h.label === '含税合计' || h.label === '小写');
      if (bestTaxed.length) return Math.max(...bestTaxed.map((h) => h.value));
      return hits[hits.length - 1].value;
    }
  }
  const cand = amounts.filter((a) => a.label === '¥' || a.label === 'CNY' || a.label === '元' || a.label === '票价');
  if (cand.length) return Math.max(...cand.map((a) => a.value));
  return amounts.length ? Math.max(...amounts.map((a) => a.value)) : null;
}

// ---------- 按文本出现先后顺序提取城市（含枢纽/机场名映射，修复词典序颠倒与枢纽漏识别） ----------
const HUB_FIND_WORDS = Object.keys(HUB_TO_CITY)
  .filter((k) => !['丰台', '松江', '坪山', '福田', '河东', '太平', '新桥', '长乐', '江北', '沙坪坝', '滨海', '南沙'].includes(k))
  .sort((a, b) => b.length - a.length);
const SORTED_CITY_WORDS = Array.from(new Set([...HUB_FIND_WORDS, ...ALL_KNOWN_CITIES])).sort((a, b) => b.length - a.length);

export function findCities(text) {
  const t = normalizeText(text);
  const hits = [];
  for (const w of SORTED_CITY_WORDS) {
    let pos = t.indexOf(w);
    while (pos !== -1) {
      const mapped = HUB_TO_CITY[w] || w;
      hits.push({ city: mapped, pos, len: w.length });
      pos = t.indexOf(w, pos + w.length);
    }
  }
  // 按出现位置升序；同位置取更长词
  hits.sort((a, b) => a.pos - b.pos || b.len - a.len);
  const found = [];
  for (const h of hits) {
    if (!found.includes(h.city)) found.push(h.city);
  }
  return found;
}

// 剔除购买方/单位抬头/税务局段落，避免“黔东南理工职业学院”中的“黔东南/凯里”污染目的地识别
function stripBuyerBoilerplate(text) {
  return normalizeText(text)
    .replace(/购\s*买?\s*方[^\n销]{0,60}/g, ' ')
    .replace(/购\s*名\s*称[:：]?[^\n销]{0,36}/g, ' ')
    .replace(/黔东南理工职业学院|黔东南州工业学校|黔东南技师学院/g, ' ')
    .replace(/国家税务总局[\u4e00-\u9fa5]{0,12}税务局/g, ' ');
}

// 剔除 OTA / 平台开票主体（携程/美团/同程等常注册在上海/天津武清/苏州），防止平台注册地抢占实际出差城市
function stripOtaSeller(text) {
  return normalizeText(text)
    .replace(/[\u4e00-\u9fa5]{2,12}(?:携程|同程|艺龙|美团|去哪儿|飞猪|三快|途牛|马蜂窝)[\u4e00-\u9fa5]{0,16}(?:有限公司|旅行社)?/g, ' ')
    .replace(/[\u4e00-\u9fa5]{2,8}(?:电子商务|网络科技|信息技术|商旅服务|票务代理)有限公司/g, ' ');
}

// 剔除航空公司开票方/承运人名称（兼容 OCR 错字如 航罕/航室/航宇，解决“厦门航空/天津航罕/东方航空”污染航段！）
const AIRLINE_NAME_RE = /(?:中国国际|中国东方|东方|中国南方|南方|海南|厦门|四川|深圳|春秋|吉祥|山东|天津|北京首都|首都|成都|多彩贵州|华夏|祥鹏|河北|昆明|重庆|西藏|上海|江西|桂林|长安|乌鲁木齐|长龙|瑞丽|奥凯|东海|北部湾|青岛|大连|福州|云南|大新华|金鹏|幸福|西部)航[空罕室宇宝突](?:股份)?(?:有限(?:责任)?公司)?|(?:中国国航|国航|东航|南航|海航|厦航|川航|深航|山航|上航)(?:股份)?(?:有限(?:责任)?公司)?/g;

export function stripCarrierAndSeller(text) {
  return stripOtaSeller(stripBuyerBoilerplate(text))
    .replace(AIRLINE_NAME_RE, ' ')
    .replace(/销(?:售)?方[^\n]{0,12}?名称[:：]?[^\n]{0,40}/g, ' ')
    .replace(/(?:填开单位|销售单位|代开单位)[:：]?[^\n]{0,40}/g, ' ')
    .replace(/销售网点代号[:：]?[^\n\s]{0,30}/g, ' ')
    .replace(/承运人[:：]?[^\n\s]{0,20}/g, ' ');
}

// 判断 PDF 单页文本层是否需要触发 OCR 兜底（覆盖扫描件、缺 CMap 仅剩 ASCII 字母、空壳模板税票）
export function pdfPageNeedsOcr(text) {
  const t = normalizeText(text);
  const compact = t.replace(/\s/g, '');
  if (compact.length < 15) return true;
  const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (cjk < 4) return true;
  const looksLikeVatTemplate = /电子发票|增值税|价税合计|项目名称/.test(t);
  const hasAmount = /¥\s*\d|CNY\s*\d|\d(?:\.\d{1,2})?\s*元|(?:价税合计|合计|票价|金额)[^\d¥\n]{0,16}\d/.test(t);
  if (looksLikeVatTemplate && !hasAmount) return true;
  return false;
}

// ---------- 高精度票据分类 ----------
export const KIND_LABEL = {
  train: '火车票',
  plane: '飞机票/行程单',
  ship: '轮船票',
  lodging: '住宿发票',
  'lodging-folio': '住宿明细附单（不重复计费）',
  'transport-other': '长途汽车客运票',
  'invoice-other': '其他发票',
  dining: '餐费发票（不计差旅）',
  'non-reimbursable': '不予报销票据',
  'void-red': '红冲/作废票（不计报销）',
  doc: '出差文件/通知/邀请函',
  reference: '参考单据（不计入费用）',
  unknown: '未识别',
};

const KEYS = {
  train: ['铁路电子客票', '电子发票(铁路电子客票)', '中国铁路', '乘车日期', '车次', '座位类型', '二等座', '一等座', '商务座', '硬卧', '软卧', '硬座', '开车', '到达站', '出发站', '检票口', '电子客票号'],
  plane: [
    '航空运输电子客票行程单', '电子客票行程单', '电子客票号码', '行程单', '航空运输', '航空客运', '代订机票', '机票款', '机票',
    '航班号', '航班', '舱位', '经济舱', '公务舱', '商务舱', '头等舱',
    '民航发展基金', '民航发展基全', '民航发展', '燃油附加费', '燃油附加', '其他税费', '承运人', '乘机人',
    '登机', '客票级别', '国内国际标识', '航站楼', '始发地', '目的地机场',
    '销售网点代号', '填开单位', '填开日期', '不得自愿签转', '免费行李',
    '龙洞堡', '美兰', '大兴', '虹桥', '浦东', '天府', '双流', '宝安', '萧山', '长水', '黄花', '禄口', '高崎',
    '中国国际航空', '中国国航', '东方航空', '南方航空', '海南航空', '厦门航空', '四川航空',
    '深圳航空', '春秋航空', '吉祥航空', '山东航空', '天津航空', '首都航空', '成都航空', '多彩贵州航空', '华夏航空', '祥鹏航空',
  ],
  ship: ['船票', '水路客运', '水路运输', '客轮', '轮渡', '渡船', '客船', '水运客票', '航次'],
  lodging: ['住宿服务', '住宿费', '代订住宿', '代订房费', '代订房', '客房服务', '客房费', '客房', '房费', '酒店服务', '住宿', '入住', '离店', '退房', '酒店', '宾馆', '旅馆', '饭店', '民宿', '客栈', '度假村', '招待所', '公寓', '间夜', '房晚'],
  dining: ['餐饮服务', '餐饮费', '餐费', '用餐费', '就餐费', '外卖', '饮食服务', '中餐', '晚餐', '早餐'],
  transportIntercity: ['长途汽车', '汽车客运', '公路客运', '客运班车', '汽车票', '客车票', '班车', '大巴', '城际快巴', '旅客运输服务', '客运服务', '客运站'],
  doc: ['通知', '邀请函', '培训班', '研讨会', '论坛', '关于举办', '关于召开', '关于开展', '方案', '会议日程', '会议议程', '报到时间', '报到地点', '参会回执', '主办单位', '承办单位', '特此通知', '公函'],
  invoiceStrong: ['发票号码', '电子发票', '增值税电子普通发票', '增值税普通发票', '增值税专用发票', '纳税人识别号', '国家税务总局', '价税合计', '开票日期', '填开日期', '校验码', '机器编号', '财政电子票据', '非税收入'],
  oldForm: ['旅差费报销明细表', '国内公务差旅审批单', '原始单据粘贴单', '差旅费报销清单', '在途伙食津贴', '住勤费'],
};

// 精确不予报销检测（规则 5 + P0-07：严格避开城际长途汽车客运发票、正常航空行程单“保险费:0.00”与“不得自愿签转”免责栏）
function detectNonReimbursable(t, tCompact, fn) {
  // 先排除明确的长途汽车客运票误命中（如“XX汽车客运站”不是网约车/出租车）
  const isClearIntercityBus = /汽车客运站|长途汽车|公路客运|客运班车|城际快巴|客车票/.test(tCompact);
  const isAirOrRailItinerary = /航空运输|电子客票行程单|电子客票号码|销售网点代号|国内国际标识|民航发展基|燃油附加|不得自愿签转|铁路电子客票|中国铁路|机票电子行程单/.test(tCompact + fn);

  // A. 退改签费 / 签转费 / 订票费 / 手续费
  const refundItemRe = /\*[^*]*(?:退票费|改签费|签转费|变更费|变更手续费|退票手续费|订票费|订票服务费|代订服务费|误机费)[^*]*\*|退票报销凭证|铁路电子客票\(退票\)|退票费收据|退票费电子发票|改签费电子发票|(?:退票|改签|签转|变更)(?:手续)?费[:：¥]?\s*\d|(?:订票|代订)(?:手续|服务)?费[:：¥]?\s*\d|项目名称[^\n]{0,20}(?:退票费|改签费|签转费|订票费)/;
  const refundFileRe = /退票费|改签费|签转费|退票凭证|退票单|改签单|手续费/;
  // 若票面出现“退票费”或“改签费”且无正常车票席别词，亦视为退改签凭证（排除行程单“不得自愿签转”）
  const hasRefundStrong = /退票费|改签费|签转费|退票凭证|退票报销凭证|变更手续费/.test(tCompact) && !/(?:退票|改签)(?:规定|须知|规则|说明|条件|请登录|办理)/.test(tCompact);
  const refundOnlyWithoutRide = /(?:退票费|改签费|签转费)/.test(tCompact) && !/(?:二等座|一等座|商务座|硬卧|软卧|硬座|经济舱|公务舱|头等舱)/.test(tCompact);
  if (refundItemRe.test(t) || refundFileRe.test(fn) || (hasRefundStrong && refundOnlyWithoutRide) || (refundOnlyWithoutRide && /退票|改签|签转/.test(tCompact) && !/不得自愿签转|不得签转|不可签转/.test(tCompact))) {
    return { subType: 'refund-change', reason: '退改签/订票/手续费凭证：按学院报销规定不计入报销范围' };
  }

  // B. 交通意外保险 / 航意险 / 延误险 / 各类保险（严防数电航空行程单固定栏目“保险费: 0.00”误杀！）
  const insItemRe = /\*[^*]*(?:保险|航意险|意外险|延误险)[^*]*\*|航空意外(?:伤害)?保险|交通意外(?:伤害)?保险|航班延误险|旅行综合险|人身意外险|电子保险单|保险费发票|保险单号[:：]?\s*[A-Z0-9]{6,}/;
  const insFeeMatch = tCompact.match(/保险费[:：¥]?(?:CNY)?([0-9]+(?:\.\d{1,2})?)/i);
  const hasPositiveInsFee = Boolean(insFeeMatch && parseFloat(insFeeMatch[1]) > 0 && !isAirOrRailItinerary);
  const insFileRe = /保险|航意险|延误险|保单/;
  const insNegativeDisclaimer = /(?:不含|不含有|未含|自愿购买|可选购)[^。\n]{0,8}(?:意外)?保险/;
  if (!isAirOrRailItinerary && (insItemRe.test(t) || hasPositiveInsFee || insFileRe.test(fn) || (/航意险|延误险|意外保险/.test(tCompact) && !insNegativeDisclaimer.test(t)))) {
    return { subType: 'insurance', reason: '交通意外险/航意险/延误险：按学院报销规定不计入报销范围' };
  }

  // C. 市内打车 / 出租车 / 网约车 / 公交地铁 / 过路通行费 / 停车 / 加油
  if (!isClearIntercityBus) {
    const taxiRe = /出租车|巡游出租|网约车|滴滴出行|滴滴|花小猪|高德打车|T3出行|曹操出行|首汽约车|阳光出行|享道出行|神州专车|打车费|打车行程|用车服务|行程报销单.*?(?:滴滴|高德|T3|曹操|快车|专车|顺风车)/i;
    const metroBusRe = /地铁|轻轨|轨道交通|城市公交|公共汽车|公共电车|公交车|乘车码|一卡通|BRT|公交票/;
    const roadCarRe = /过路费|过桥费|通行费|高速公路通行费|ETC|停车费|停车场|汽油|柴油|加油费|成品油|充电费|车辆维修/;
    const taxiFileRe = /滴滴|打车|出租车|网约车|高德|曹操|T3出行|地铁|公交|过路费|通行费|ETC|加油|停车费/i;
    // 精确检查“快车/专车/顺风车”避免误伤“城际快巴”或铁路“特快/快车(K字头)”
    const isRideHailWord = /\*(?:运输服务|客运服务)\*[^*\n]{0,12}(?:快车|专车|顺风车|拼车)|(?:快车|专车|顺风车|拼车)行程/.test(tCompact);
    if (taxiRe.test(tCompact) || isRideHailWord || (taxiFileRe.test(fn) && !/汽车客运|长途汽车/.test(fn))) {
      return { subType: 'local-taxi', reason: '市内出租车/网约车票据：已被每日市内交通补贴包干覆盖，不另行报销' };
    }
    if (metroBusRe.test(tCompact)) {
      return { subType: 'local-transit', reason: '市内公交/地铁票据：已被每日市内交通补贴包干覆盖，不另行报销' };
    }
    if (roadCarRe.test(tCompact)) {
      return { subType: 'road-fuel', reason: '过路通行费/停车/加油票据：不计入公共交通差旅费报销范围' };
    }
  }
  return null;
}

function score(text, keys) {
  let s = 0;
  for (const k of keys) if (text.includes(k)) s += 1;
  return s;
}

export function classify(text, fileName = '') {
  const t = normalizeText(text);
  const tCompact = t.replace(/\s+/g, '');
  const fn = fileName || '';
  const s = {
    train: score(tCompact, KEYS.train),
    plane: score(tCompact, KEYS.plane),
    ship: score(tCompact, KEYS.ship),
    lodging: score(tCompact, KEYS.lodging),
    dining: score(tCompact, KEYS.dining),
    transportIntercity: score(tCompact, KEYS.transportIntercity),
    doc: score(tCompact, KEYS.doc),
    invoiceStrong: score(tCompact, KEYS.invoiceStrong),
    oldForm: score(tCompact, KEYS.oldForm),
  };

  const hasAmount = /¥\s*[-－]?\d|CNY\s*[-－]?\d|\d(?:\.\d{1,2})?\s*元|(?:价税合计|合计|票价|金额|基金|附加费)[^\d¥\n]{0,55}\d/.test(t);
  const isTaxInvoice = s.invoiceStrong >= 2 || /发票号码[:：]?\s*\d{8,20}/.test(t) || /电子发票\(铁路电子客票\)/.test(tCompact) || /电子发票\(航空运输电子客票行程单\)/.test(tCompact);
  const hasTrainNo = /\b[GDCTKYZL]\d{1,4}\b|[GDCTKYZL]\d{1,4}次/.test(t);
  const hasFlightNo = /(?:航班号?[:：]?\s*[A-Z0-9]{2}\d{3,4})|(?:\b(?:CA|MU|CZ|HU|MF|3U|ZH|9C|HO|SC|GS|JD|EU|GY|G5|8L|NS|KY|OQ|TV|FM|RY|GJ|QW|DR|BK|DZ|GX|FU|PN|UQ|Y8)\d{3,4}\b)/.test(tCompact);
  const hasStationPair = /[\u4e00-\u9fa5]{2,5}站/.test(t);

  // 1. 旧报销单 / 审批表：防止把历史填好的报销单误当票据
  if (s.oldForm >= 2 || /报销明细表|差旅审批单|粘贴单/.test(fn)) {
    return { kind: 'reference', scores: s, reason: '识别为已有报销表格/审批单，不重复计入费用' };
  }

  // 2. 红冲负数票 / 作废票拦截（P0-03：必须在任何交通/住宿判定前拦截）
  if (isRedOrVoidInvoice(t, fn) && (isTaxInvoice || hasAmount || /红字|红冲|作废|负数/.test(t + fn))) {
    return { kind: 'void-red', scores: s, reason: '识别为红冲负数/已作废发票，请核销对应原蓝字发票（不计入报销）' };
  }

  // 3. 明确文档格式（.docx/.doc/.txt/.xlsx）且无强发票特征 → 出差通知/文件
  if (/\.(docx?|txt|xlsx?)$/i.test(fn) && !isTaxInvoice) {
    if (s.oldForm >= 1) return { kind: 'reference', scores: s, reason: '表格类旧单据，不计入费用' };
    return { kind: 'doc', scores: s, reason: '文档类出差依据文件' };
  }

  // 4. 不予报销票据强拦截（规则 5 + P0-07：在火车/飞机判定之前拦截退改签/保险/市内打车，避免废票或保险混入）
  const nonReimb = detectNonReimbursable(t, tCompact, fn);
  if (nonReimb && (isTaxInvoice || hasAmount || /保险单|退票|改签|行程单|行程报销单/.test(tCompact + fn))) {
    return { kind: 'non-reimbursable', scores: s, subType: nonReimb.subType, reason: nonReimb.reason };
  }

  // 5. 火车票 / 铁路电子客票（排除已被上方拦截的退改签凭证及数电航空行程单）
  const looksAirBySig = /电子客票号码|行程单|销售网点代号|国内国际标识|不得自愿签转|机票|航空/.test(tCompact + fn);
  if (
    /铁路电子客票|中国铁路/.test(tCompact) ||
    (!looksAirBySig && s.train >= 3 && s.train >= s.plane) ||
    (!looksAirBySig && hasTrainNo && hasStationPair && (s.train >= 2 || hasAmount))
  ) {
    return { kind: 'train', scores: s, reason: '铁路电子客票/火车票特征匹配' };
  }

  // 6. 飞机票 / 新版数电航空行程单 / OTA 代订机票电子发票（兼容红章遮挡标题的 OCR 脏文本与文件名线索）
  const hasAirStrong =
    /航空运输电子客票行程单|电子客票行程单|民航发展基[金全]|燃油附加[费贵]|航空运输服务|航空客运|代订机票|机票款/.test(tCompact) ||
    /电子客票号码[:：]?\d{10,15}|销售网点代号|国内国际标识|不得自愿签转/.test(tCompact) ||
    (/行程单/.test(tCompact) && (/电子发票|电子客票|填开日期|填开单位|承运人|乘机人|经济[舱验]|CNY|机票|航空/.test(tCompact) || /机票|航空|行程单/.test(fn))) ||
    (/机票|航空|行程单/.test(fn) && (isTaxInvoice || hasAmount || /CNY|¥|合计|票价|填开|经济|航空|自[:：]|至[:：]/.test(tCompact))) ||
    /电子发票.*航空|航空.*电子发票/.test(tCompact) ||
    /\*(?:运输服务|旅客运输服务|经纪代理服务)\*[^*\n]{0,16}(?:航空|机票|客票)/.test(tCompact) ||
    (hasFlightNo && /机场|航站楼|经济[舱验]|商务舱|公务舱|头等舱|承运人|乘机人|票价|电子客票|登机/.test(tCompact)) ||
    (s.plane >= 2 && (isTaxInvoice || hasFlightNo || /机票|航空/.test(fn)));
  if (hasAirStrong) {
    return { kind: 'plane', scores: s, reason: '航空电子客票/行程单/代订机票特征匹配' };
  }

  // 7. 轮船票 / 水路客运
  if (
    /水路客运|水路运输|水运客票|客轮|轮渡|渡船|船票/.test(tCompact) ||
    (s.ship >= 2 && (isTaxInvoice || hasAmount))
  ) {
    return { kind: 'ship', scores: s, reason: '轮船/水路客运票特征匹配' };
  }

  // 8. 会议通知 / 邀请函 / 会议日程（无强发票特征时绝不当发票）
  const strongDocSignal =
    s.doc >= 2 ||
    /关于.{2,40}(?:通知|函|邀请)/.test(t) ||
    /通知|邀请函|议程|日程|回执|培训|研讨|论坛|年会|教育部/.test(fn);
  if (strongDocSignal && !isTaxInvoice) {
    return { kind: 'doc', scores: s, reason: '会议通知/邀请函/日程文件（不含发票凭据特征）' };
  }

  // 9. 住宿发票 vs 酒店账单/水单/预订单（P0-1：区分正规税票与酒店消费明细附单，附单仅作日期参考不重复计费！）
  const hasDiningStrong = /\*[^*]*(?:餐饮|饮食|食品|烟酒)[^*]*\*|餐饮服务|餐饮费|餐费|用餐费|就餐费/.test(tCompact);
  const hasStrongLodgingItem =
    /\*[^*]*(?:住宿|房费|客房|酒店|代订房|宾馆|民宿)[^*]*\*|住宿服务|住宿费|代订住宿|代订房费|代订房|旅游服务\*.*(?:住宿|房)|酒店服务|客房费|客房服务|房费/.test(tCompact);
  const sellerBlock = (t.match(/销\s*(?:售)?\s*方[\s\S]{0,160}/) || [''])[0].replace(/\s+/g, '');
  const hasHotelSeller =
    /(?:大酒店|酒店|宾馆|旅馆|度假村|民宿|客栈|招待所|公寓|旅社|山庄)/.test(sellerBlock || tCompact) ||
    (/(?:大饭店|饭店)/.test(sellerBlock || tCompact) && !hasDiningStrong && !/餐饮|餐费|菜品|酒水|宴席/.test(tCompact));
  const hasLodgingFileHint = /住宿|酒店|宾馆|房费|民宿|客栈|旅馆/.test(fn);
  const hasOfficialInvoiceNo = /(?:发票号码|发票代码)\s*[:：]?\s*[0-9]{8,20}/.test(t) || /\b2[0-9]{19}\b/.test(t);
  const hasTaxHeaderSignal = /国家税务总局|电子发票|增值税(?:电子)?(?:普通|专用)?发票|纳税人识别号|校验码|价税合计/.test(tCompact);
  const isFormalLodgingTax = hasOfficialInvoiceNo || hasTaxHeaderSignal;
  const isFolioSignal = /消费明细|结算单|宾客账单|客人账单|入住单|退房单|水单|预订单|预订确认|确认单|行程确认|酒店账单|房费清单|费用明细|账单明细|离店结账|押金单|账单|Folio|Guest\s*Folio/i.test(tCompact + fn);
  const looksLikeLodgingDoc =
    !hasDiningStrong && (
      hasStrongLodgingItem ||
      ((hasHotelSeller || hasLodgingFileHint) && (isTaxInvoice || hasAmount || isFolioSignal)) ||
      (s.lodging >= 2 && (isTaxInvoice || /住宿|房费|客房|酒店|宾馆|民宿/.test(tCompact)))
    );
  if (looksLikeLodgingDoc) {
    if (!isFormalLodgingTax && isFolioSignal) {
      return { kind: 'lodging-folio', scores: s, reason: '酒店账单/水单/预订单（作入离店日期参考附单，不重复计费与张数）' };
    }
    return { kind: 'lodging', scores: s, reason: hasStrongLodgingItem ? '住宿/房费/代订住宿发票' : '酒店/宾馆住宿费发票' };
  }

  // 10. 餐饮发票（单独拦截，避免混入差旅杂费；排除仅含“早餐”字样的正规住宿票，但显式“*餐饮服务*餐费”即便是酒店开具也应判为餐饮）
  if ((hasDiningStrong || ((s.dining >= 1 || /吃饭|餐费|餐饮/.test(fn)) && !hasStrongLodgingItem && !hasHotelSeller && s.lodging < 2)) && (isTaxInvoice || hasAmount)) {
    return { kind: 'dining', scores: s, reason: '餐饮消费发票（差旅已发放伙食补助，默认不计入杂费）' };
  }

  // 11. 城际长途汽车客运票（已排除市内打车/公交/过路费）
  if (s.transportIntercity >= 1 && (isTaxInvoice || hasAmount) && s.doc < 3) {
    return { kind: 'transport-other', scores: s, reason: '城际长途汽车客运票据' };
  }

  // 12. 其他合法发票（如会务费/培训费/注册费）
  const hasReceiptWord = /会务费|培训费|注册费|会议费|收据|财政票据/.test(tCompact);
  if ((isTaxInvoice || (hasReceiptWord && /盖章|收款|电子票据|统一社会信用代码|发票/.test(tCompact))) && hasAmount) {
    return { kind: 'invoice-other', scores: s, reason: '其他凭据发票' };
  }

  // 13. 兜底通知文档
  if (s.doc >= 1) {
    return { kind: 'doc', scores: s, reason: '出差依据文件' };
  }

  return { kind: 'unknown', scores: s, reason: '未能识别有效票据或通知特征' };
}

// ---------- 各类票据字段精准抽取 ----------
const SEAT_CLASSES = ['商务座', '特等座', '一等座', '二等座', '一等软座', '二等软座', '软卧', '动卧', '硬卧', '软座', '硬座', '无座'];
const PLANE_CLASSES = ['头等舱', '公务舱', '商务舱', '超级经济舱', '经济舱'];
const BAD_STATION_WORDS = /^(?:出发|到达|始发|终到|火车|汽车|高铁|铁路|售票|检票|候车|本|次|发|到|进|出|客运|动车|城际)$/;

function firstMatch(text, re, group = 1) {
  const m = text.match(re);
  return m ? m[group] : null;
}

function cleanStation(s) {
  if (!s) return '';
  let x = String(s)
    .replace(/\s+/g, '')
    .replace(/^(?:自|至|从|到|始发|到达|出发|终到|FROM|TO)[:：]?/i, '')
    .replace(/(?:T[1-4]|航站楼)$/i, '')
    .replace(/(?:国际机场|机场|站)$/, '');
  if (BAD_STATION_WORDS.test(x) || x.length < 2) return '';
  return x;
}

// 规范机场名清洗（保留“龙洞堡/虹桥/咸阳/白云”等机场名用于票面站点显示，先剥离自/至/FROM/TO/T1-T4 与业务词前缀）
function cleanAirportName(s) {
  if (!s) return '';
  let x = String(s)
    .replace(/\s+/g, '')
    .replace(/^(?:.*?[*])?(?:航空客运|航空运输服务|航空运输|旅客运输服务|旅客运输|代订机票|机票款|机票|客票|国内|国际|联程)/, '')
    .replace(/^(?:自|至|从|到|始发地?|到达地?|出发地?|目的地|FROM|TO)[:：]?/i, '')
    .replace(/(?:T[1-4]|航站楼)$/i, '')
    .replace(/(?:国际机场|机场)$/, '')
    .replace(/[()（）]/g, '')
    .trim();
  if (/^[A-Z]{3}$/i.test(x)) return IATA_TO_AIRPORT[x.toUpperCase()] || x.toUpperCase();
  if (BAD_STATION_WORDS.test(x) || x.length < 2) return '';
  // 若机场名与区县重名（白云/咸阳/江北/滨海），补回城市前缀避免与区县混淆
  if (x === '咸阳') return '西安咸阳';
  if (x === '白云') return '广州白云';
  if (x === '江北') return '重庆江北';
  if (x === '滨海') return '天津滨海';
  return x;
}

const IATA_TO_AIRPORT = {
  CAN: '广州白云', PEK: '北京首都', PKX: '北京大兴', SHA: '上海虹桥', PVG: '上海浦东',
  KWE: '贵阳龙洞堡', XIY: '西安咸阳', CKG: '重庆江北', CTU: '成都双流', TFU: '成都天府',
  HGH: '杭州萧山', SZX: '深圳宝安', TSN: '天津滨海', XMN: '厦门高崎', KMG: '昆明长水',
  CSX: '长沙黄花', WUH: '武汉天河', NKG: '南京禄口', SYX: '三亚凤凰', HAK: '海口美兰',
  TAO: '青岛胶东', DLC: '大连周水子', HRB: '哈尔滨太平', SHE: '沈阳桃仙', CGO: '郑州新郑',
  TNA: '济南遥墙', TYN: '太原武宿', NNG: '南宁吴圩', FOC: '福州长乐', KHN: '南昌昌北',
  HFE: '合肥新桥', LHW: '兰州中川', URC: '乌鲁木齐地窝堡', LXA: '拉萨贡嘎', XNN: '西宁曹家堡',
  INC: '银川河东', HET: '呼和浩特白塔', SJW: '石家庄正定', CGQ: '长春龙嘉', KJH: '凯里黄平',
  ZYI: '遵义新舟', WMT: '遵义茅台', TEN: '铜仁凤凰', BFJ: '毕节飞雄', ACX: '兴义万峰林',
  AVA: '安顺黄果树', LPF: '六盘水月照', HZH: '黎平', LLB: '荔波',
};

function normalizeHHMM(h, m) {
  const hh = Number(h), mm = Number(m);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${pad2(hh)}:${pad2(mm)}`;
}

function extractInvoiceNo(text) {
  const t = normalizeText(text);
  // 20位全电/铁路电子客票发票号码优先
  const m1 = t.match(/发票号码[:：]?\s*([0-9]{8,20})/);
  if (m1) return m1[1];
  const m2 = t.match(/(?:电子客票号|客票号码|票号)[:：]?\s*([A-Z0-9]{10,24})/);
  if (m2) return m2[1];
  const m3 = t.match(/\b(2[0-9]{19})\b/);
  if (m3) return m3[1];
  return '';
}

function extractInvoiceDate(text) {
  const t = normalizeText(text);
  const m = t.match(/(?:开票日期|填开日期|出票日期)\s*[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
  return m ? mkIso(m[1], m[2], m[3]) : '';
}

export function extractBuyerName(text) {
  const t = normalizeText(text);
  const patterns = [
    /购\s*买?\s*方(?:信息)?[^\n销]{0,16}?名\s*称\s*[:：]?\s*([^\n]{2,48})/,
    /购\s*名\s*称\s*[:：]?\s*([^\n]{2,48})/,
    /发票抬头\s*[:：]\s*([^\n]{2,48})/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (!m) continue;
    const raw = m[1]
      .replace(/\s*(?:销\s*售?\s*方|销\s*名\s*称|统一社会信用代码|纳税人识别号|税\s*号|开票日期|地址|电话|开户行).*$/, '')
      .replace(/^[:：\s]+|[:：\s]+$/g, '')
      .replace(/\s+/g, '');
    if (raw.length >= 2 && !/^(?:名称|信息|购买方|销售方|统一社会信用代码|纳税人识别号)$/.test(raw)) {
      return raw;
    }
  }
  return '';
}

function detectTrainStudentFlag(text) {
  const t = normalizeText(text)
    .replace(/黔东南理工职业学院|黔东南州工业学校|黔东南技师学院/g, ' ')
    .replace(/[\u4e00-\u9fa5]{0,4}(?:大学|学院|学校|小学|中学|医学|科学|文学|教学|办学|同学|学者|学会|学术)/g, ' ');
  if (/学生优惠|学生票|学生减价|学生(?:二等|一等|硬座|硬卧|软卧|无座)|惠\s*学|网\s*学/.test(t)) return true;
  if (/[（(【\[]\s*学\s*[）)】\]]/.test(t)) return true;
  if (/(?:二等座|一等座|硬座|硬卧|软卧|无座|元)\s+学(?:\s|$|[（(])/.test(t)) return true;
  return false;
}

export function extractTrain(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceNo = extractInvoiceNo(t);
  const invoiceDate = extractInvoiceDate(t);
  const seat = SEAT_CLASSES.find((s) => t.includes(s)) || '';

  // 车次
  let tn = firstMatch(t, /车次[:：]?\s*([GDCTKYZLS]?\d{1,4})/);
  if (!tn) { const m = t.match(/([GDCTKYZLS])\s*(\d{1,4})\s*次/); if (m) tn = m[1] + m[2]; }
  if (!tn) { const m = t.match(/\b([GDCTKYZL])(\d{1,4})\b/); if (m) tn = m[1] + m[2]; }

  // 乘车日期与发车时刻 HH:mm（绝不误取开票日期！）
  let date = '';
  let time = '';
  const ridePatterns = [
    /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(\d{1,2})[:：](\d{2})\s*开/,
    /(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s+(\d{1,2})[:：](\d{2})/,
    /(?:乘车日期|开车日期|出发日期|乘车时间)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})(?:[^\d\n]{0,4}(\d{1,2})[:：](\d{2}))?/,
  ];
  for (const re of ridePatterns) {
    const m = t.match(re);
    if (m) {
      date = mkIso(m[1], m[2], m[3]);
      if (m[4] != null && m[5] != null) time = normalizeHHMM(m[4], m[5]);
      if (date) break;
    }
  }
  if (!time) {
    const tm = t.match(/(\d{1,2})[:：](\d{2})\s*开/) || t.match(/(?:开车时间|发车时间)[:：]?\s*(\d{1,2})[:：](\d{2})/);
    if (tm) time = normalizeHHMM(tm[1], tm[2]);
  }
  if (!date) {
    const allDates = extractDates(t).filter((d) => d.iso !== invoiceDate);
    if (allDates.length) date = allDates[0].iso;
    else if (invoiceDate) date = invoiceDate;
  }

  // 起讫站：优先从去除税务抬头后的文本中提取真实站点对
  const cleanT = stripBuyerBoilerplate(t);
  let from = '', to = '';

  // 方式1：显式 "XX站 ... YY站"（坐标行重组后 12306 铁路发票直接呈 "凯里南站 G2986 贵阳北站"）
  const stPairRe = /([\u4e00-\u9fa5]{2,6}站)[^\n]{0,28}?([\u4e00-\u9fa5]{2,6}站)/g;
  for (const m of cleanT.matchAll(stPairRe)) {
    const s1 = cleanStation(m[1]);
    const s2 = cleanStation(m[2]);
    if (s1 && s2 && s1 !== s2) { from = s1; to = s2; break; }
  }

  // 方式2：显式标签 "出发站 / 到达站"
  if (!from || !to) {
    const f1 = firstMatch(cleanT, /(?:出发站|始发站)[:：]?\s*([\u4e00-\u9fa5]{2,6})/);
    const t1 = firstMatch(cleanT, /(?:到达站|终到站)[:：]?\s*([\u4e00-\u9fa5]{2,6})/);
    if (f1 && t1) { from = cleanStation(f1); to = cleanStation(t1); }
  }

  // 方式3：显式箭头 "凯里南 → 贵阳北"
  if (!from || !to) {
    const route = cleanT.match(/([\u4e00-\u9fa5]{2,6}?(?:站)?)\s*(?:->|→|—|－|至)\s*([\u4e00-\u9fa5]{2,6}?(?:站)?)/);
    if (route) {
      const s1 = cleanStation(route[1]);
      const s2 = cleanStation(route[2]);
      if (s1 && s2 && s1 !== s2) { from = s1; to = s2; }
    }
  }

  // 方式4：按票面出现顺序的城市兜底（仅识别出 1 个城市时绝不硬编码 from='凯里'，避免返程票反转！）
  const cities = findCities(cleanT);
  if (!from || !to) {
    if (cities.length >= 2) { from = cities[0]; to = cities[1]; }
  }

  // 座位号、乘车人与学生票标识（辅助多人合单去重消歧、职级自动绑定及随行学生自动归类）
  const seatNo = firstMatch(t, /(\d{1,2}车\d{1,3}[A-Fa-f]?号)/) || '';
  const passenger =
    firstMatch(t, /\d{6}\*+\d{4}\s*([\u4e00-\u9fa5]{2,4})/) ||
    firstMatch(t, /(?:乘车人|旅客姓名|姓名)[:：]?\s*([\u4e00-\u9fa5*＊]{2,4})/) ||
    '';
  const isStudent = detectTrainStudentFlag(t);
  const buyer = extractBuyerName(t);

  // 票价：优先取 "票价" 标签或 ¥ 金额
  const amount = pickAmount(amounts, ['票价', '价税合计', '小写', '合计']);
  const missing = [];
  if (!date) missing.push('date');
  if (!amount) missing.push('amount');
  if (!from || !to) missing.push('route');

  return {
    date,
    time,
    invoiceDate,
    invoiceNo,
    buyer,
    trainNo: tn || '',
    seatClass: seat,
    seatNo,
    passenger,
    isStudent,
    from,
    to,
    amount,
    fee: null,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractPlane(text, fileName = '') {
  const t = normalizeText(text);
  const fn = normalizeText(fileName || '');
  const amounts = extractAmounts(t);
  const invoiceNo = extractInvoiceNo(t);
  const invoiceDate = extractInvoiceDate(t);
  const cls = PLANE_CLASSES.find((s) => t.includes(s)) || '经济舱';

  let flight = firstMatch(t, /航班号?[:：]?\s*([A-Z0-9]{2}\s*\d{3,4})/);
  if (!flight) flight = firstMatch(t, /\b((?:CA|MU|CZ|HU|MF|3U|ZH|9C|HO|SC|GS|JD|EU|GY|G5|8L|NS|KY|OQ|TV|FM|RY|GJ|QW|DR|BK|DZ|GX|FU|PN|UQ|Y8)\s*\d{3,4})\b/);
  if (!flight) flight = firstMatch(t, /\b([A-Z]{2}\d{3,4})\b/);

  const rawPassenger =
    firstMatch(text, /(?:旅客姓名|乘机人|乘机姓名|姓名)[：:\s]+([\u4e00-\u9fa5*＊]{2,6})(?=[\s\dA-Za-z有效身份证件]|$)/) ||
    firstMatch(t, /(?:旅客姓名|乘机人|乘机姓名|姓名)[:：]?\s*([\u4e00-\u9fa5*＊]{2,6})/) ||
    firstMatch(t, /\d{6}\*+\d{4}\s*([\u4e00-\u9fa5]{2,4})/) ||
    '';
  const passenger = rawPassenger.replace(/(?:有效|身份|证件|电子|航班|客票|签注|航站|票价|日期).*$/, '').trim();

  const tCompactAir = t.replace(/\s+/g, '');
  const fund = amounts.find((a) => a.label.includes('民航'))?.value
    || (() => { const m = tCompactAir.match(/民航发展基[金全][^\d¥]{0,12}[¥]?\s*([0-9]+(?:\.\d{1,2})?)/); return m ? parseFloat(m[1]) : null; })();
  const fuel = amounts.find((a) => a.label.includes('燃油'))?.value
    || (() => { const m = tCompactAir.match(/(?:燃油|歇油)附加[费贵][^\d¥]{0,12}[¥]?\s*([0-9]+(?:\.\d{1,2})?)/); return m ? parseFloat(m[1]) : null; })();
  const vatTax = amounts.find((a) => a.label === '增值税税额' || a.label === '税额')?.value || null;

  // 乘机日期与起飞时刻 HH:mm（P0-3：显式屏蔽“填开日期/开票日期/出票日期/填票日期/打印日期”，严禁用填开日冒充乘机日！）
  const tDateFix = t.replace(/(20[123]\d)\s*年\s*([01oOlI]?\d)\s*月\s*([0-3oOlI][0-9oOlI]?)\s*[日晶目]?/g, (_, y, mo, d) => {
    const fixD = (s) => s.replace(/[oO]/g, '0').replace(/[lI]/g, '1');
    return `${y}年${fixD(mo)}月${fixD(d)}日`;
  });
  const tNoIssueDate = tDateFix.replace(/(?:填开日期|开票日期|出票日期|填票日期|打印日期)\s*[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/g, ' ');
  let date = '';
  let time = '';
  const md =
    tNoIssueDate.match(/(?:乘机日期|乘机日|航班日期|出发日期|起飞时间|(?<!开票|出票|填开|填票|打印)日期)\s*[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})(?:[^\d\n]{0,4}(\d{1,2})[:：](\d{2}))?/) ||
    tNoIssueDate.match(/(?:自\s*[:：]|经济[舱验]|公务舱|商务舱|头等舱|航班)[^\n]{0,45}(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})(?:[^\d\n]{0,4}(\d{1,2})[:：](\d{2}))?/);
  if (md) {
    const cand = mkIso(md[1], md[2], md[3]);
    if (cand && cand !== invoiceDate) {
      date = cand;
      if (md[4] != null && md[5] != null) time = normalizeHHMM(md[4], md[5]);
    }
  }
  if (!date) {
    const dtWithTime = tNoIssueDate.match(/(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s+(\d{1,2})[:：](\d{2})/);
    if (dtWithTime && mkIso(dtWithTime[1], dtWithTime[2], dtWithTime[3]) !== invoiceDate) {
      date = mkIso(dtWithTime[1], dtWithTime[2], dtWithTime[3]);
      time = normalizeHHMM(dtWithTime[4], dtWithTime[5]);
    }
  }
  if (!time) {
    const tm =
      t.match(/(?:起飞时间|起飞|出发时间|时间)\s*[:：]?\s*(\d{1,2})[:：](\d{2})/) ||
      t.match(/\b([01]\d|2[0-3]):([0-5]\d)\b/);
    if (tm) time = normalizeHHMM(tm[1], tm[2]);
  }
  if (!date) {
    const allDates = extractDates(tNoIssueDate).filter((d) => d.iso !== invoiceDate);
    if (allDates.length) {
      date = allDates[0].iso;
    } else if (fn) {
      // OCR 识糊表格极小字号乘机日期时，安全回退至文件名中的乘机日期（绝不用填开日期冒充！）
      const fnDates = extractDates(fn).filter((d) => d.iso !== invoiceDate);
      if (fnDates.length) date = fnDates[0].iso;
    }
    // P0-3：若仍无法提取真实乘机日，保持空字符串并由 missingFields 标为“待补”，严禁用 invoiceDate 填开日冒充！
  }

  // 清洗购买方、OTA、航空公司抬头（含 OCR 错字如航罕/航室）、填开单位，杜绝污染航段！
  const cleanT = stripCarrierAndSeller(t);
  const stripAirTail = (s) => String(s || '')
    .replace(/(?:[\u4e00-\u9fa5]{1,4}航[空罕室宇宝突]|航[空罕室宇宝突]|经济[舱验]|公务舱|商务舱|头等舱|承运|不得自愿|免费行李|合计|票价|金额|税额|电子客票|填开|签注).*$/, '')
    .trim();
  let from = '', to = '';

  // 方式1：结构化行程单 "自 FROM: 贵阳龙洞堡 T2 ... 至 TO: 北京大兴 T1" 或 "自: 贵阳 龙洞堡 ... 至: 海口 美兰"
  const fromLbl = firstMatch(cleanT, /(?:自\s*FROM|始发站|出发机场|出发地|FROM)[:： \t]+([\u4e00-\u9fa5A-Za-z]{2,12}(?:国际机场|机场)?(?:[ \t]*T[1-4])?)/i)
    || firstMatch(cleanT, /(?:^|\n)[ \t]*自[ \t]*[:：][ \t]*([\u4e00-\u9fa5]{2,12}(?:[ \t]*[\u4e00-\u9fa5]{2,6})?)/);
  const toLbl = firstMatch(cleanT, /(?:至\s*TO|到达站|到达机场|目的地|TO)[:： \t]+([\u4e00-\u9fa5A-Za-z]{2,12}(?:国际机场|机场)?(?:[ \t]*T[1-4])?)/i)
    || firstMatch(cleanT, /(?:^|\n)[ \t]*至[ \t]*[:：][ \t]*([\u4e00-\u9fa5]{2,12}(?:[ \t]*[\u4e00-\u9fa5]{2,6})?)/);
  if (fromLbl && toLbl) {
    const a = cleanAirportName(stripAirTail(fromLbl));
    const b = cleanAirportName(stripAirTail(toLbl));
    if (a && b && a !== b) { from = a; to = b; }
  }

  // 方式2：自 ... 至 ...（常见中文电子行程单版式）
  if (!from || !to) {
    const selfTo = cleanT.match(/自\s*[:：]?\s*([\u4e00-\u9fa5]{2,10}(?:国际机场|机场)?(?:\s*T[1-4])?)\s*(?:至|到)\s*[:：]?\s*([\u4e00-\u9fa5]{2,10}(?:国际机场|机场)?(?:\s*T[1-4])?)/);
    if (selfTo) {
      const a = cleanAirportName(stripAirTail(selfTo[1]));
      const b = cleanAirportName(stripAirTail(selfTo[2]));
      if (a && b && a !== b) { from = a; to = b; }
    }
  }

  // 方式3：显式箭头/短横线航段 "贵阳龙洞堡 → 北京大兴" / "KWE-PEK"
  if (!from || !to) {
    const iataPair = cleanT.match(/\b([A-Z]{3})\s*[-→>/]\s*([A-Z]{3})\b/);
    if (iataPair && IATA_TO_AIRPORT[iataPair[1]] && IATA_TO_AIRPORT[iataPair[2]]) {
      from = IATA_TO_AIRPORT[iataPair[1]];
      to = IATA_TO_AIRPORT[iataPair[2]];
    }
  }
  if (!from || !to) {
    const route = cleanT.match(/([\u4e00-\u9fa5]{2,8}(?:国际机场|机场)?)(?:\s*T[1-4])?\s*(?:->|→|—|－|-|至|到)\s*([\u4e00-\u9fa5]{2,8}(?:国际机场|机场)?)(?:\s*T[1-4])?/);
    if (route) {
      const a = cleanAirportName(route[1]);
      const b = cleanAirportName(route[2]);
      if (a && b && a !== b && extractCleanCity(a) !== extractCleanCity(b)) { from = a; to = b; }
    }
  }

  // 方式4：剔除航司抬头后按出现顺序扫描城市/机场；仍缺失时回退至文件名航段线索（如 "贵阳-海口"）
  const cities = findCities(cleanT);
  if ((!from || !to) && cities.length >= 2) {
    from = cities[0];
    to = cities[1];
  }
  if ((!from || !to) && fn) {
    const fnRoute = fn.match(/([\u4e00-\u9fa5]{2,6})\s*(?:->|→|—|－|-|至|到)\s*([\u4e00-\u9fa5]{2,6})/);
    if (fnRoute) {
      const a = extractCleanCity(fnRoute[1]);
      const b = extractCleanCity(fnRoute[2]);
      if (a && b && a !== b) { from = a; to = b; }
    }
    if (!from || !to) {
      const fnCities = findCities(fn);
      if (fnCities.length >= 2) { from = fnCities[0]; to = fnCities[1]; }
    }
  }

  // P0-02：新版数电航空行程单含 9% 增值税税额，以含税合计反推主体额确保 amount + fee === totalAmt！
  const totalAmt = pickAmount(amounts, ['价税合计', '小写', '含税合计', '合计金额', '合计']);
  const fareOnly = amounts.find((a) => a.label === '票价')?.value || null;
  const feeCents = Math.round(((fund || 0) + (fuel || 0)) * 100);
  const feeSum = feeCents > 0 ? feeCents / 100 : null;
  let amount = null;
  let fee = feeSum;

  if (totalAmt && feeSum && totalAmt > feeSum) {
    amount = Math.round((totalAmt - feeSum) * 100) / 100;
  } else if (fareOnly && vatTax) {
    amount = Math.round((fareOnly + vatTax) * 100) / 100;
  } else if (totalAmt) {
    amount = totalAmt;
  } else {
    amount = fareOnly || null;
  }
  if (!amount && fn) {
    const fnAmt = fn.match(/[-_\s¥]([0-9]{2,5}(?:\.\d{1,2})?)\s*(?:元)?(?:\.[a-z0-9]+)?$/i);
    if (fnAmt) {
      const v = parseFloat(fnAmt[1]);
      if (v > 0 && v < 50000) amount = v;
    }
  }

  const missing = [];
  if (!date) missing.push('date');
  if (!amount) missing.push('amount');
  if (!from || !to) missing.push('route');

  return {
    date,
    time,
    invoiceDate,
    invoiceNo,
    buyer: extractBuyerName(t),
    flight: flight ? flight.replace(/\s/g, '') : '',
    seatClass: cls,
    passenger,
    from,
    to,
    amount,
    fee,
    fund,
    fuel,
    vatTax,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractShip(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceNo = extractInvoiceNo(t);
  const invoiceDate = extractInvoiceDate(t);
  const seatClass = ['头等舱', '一等舱', '二等舱', '三等舱', '普通舱', '商务舱'].find((s) => t.includes(s)) || '';
  const dates = extractDates(t).filter((d) => d.iso !== invoiceDate);
  const date = dates.length ? dates[0].iso : invoiceDate;
  const cleanT = stripBuyerBoilerplate(t);
  let from = '', to = '';
  const route = cleanT.match(/([\u4e00-\u9fa5]{2,8}(?:港|码头)?)\s*(?:->|→|—|－|至|到)\s*([\u4e00-\u9fa5]{2,8}(?:港|码头)?)/);
  if (route) {
    const stripShipPrefix = (s) => String(s || '').replace(/^(?:.*?[*])?(?:水路客运|水路运输|水运客票|客轮船票|客轮|轮渡|渡船|船票|客船)/, '');
    const stripShipSuffix = (s) => String(s || '').replace(/(?:头等舱|一等舱|二等舱|三等舱|普通舱|商务舱|价税|合计|票价|金额|开票|日期).*$/, '');
    const a = cleanStation(stripShipSuffix(stripShipPrefix(route[1])));
    const b = cleanStation(stripShipSuffix(stripShipPrefix(route[2])));
    if (a && b && a !== b) { from = a; to = b; }
  }
  const cities = findCities(cleanT);
  if ((!from || !to) && cities.length >= 2) { from = cities[0]; to = cities[1]; }
  const amount = pickAmount(amounts, ['票价', '价税合计', '小写', '合计']);
  const missing = [];
  if (!date) missing.push('date');
  if (!amount) missing.push('amount');
  if (!from || !to) missing.push('route');
  return {
    date,
    time: '',
    invoiceDate,
    invoiceNo,
    seatClass,
    from,
    to,
    amount,
    fee: null,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractLodging(text, fileName = '') {
  const t = normalizeText(text);
  const fn = normalizeText(fileName || '');
  const amounts = extractAmounts(t);
  const invoiceDate = extractInvoiceDate(t);
  const invoiceNo = extractInvoiceNo(t);
  const orderNo =
    firstMatch(t, /(?:订单编号|订单号|预订单号|预订号|确认号|房单号|结账单号|Order\s*(?:No|ID|#)?)\s*[:：#]?\s*([A-Za-z0-9\-]{6,32})/i) || '';
  const anchorYear = invoiceDate ? +invoiceDate.slice(0, 4) : (extractDates(t)[0]?.y || new Date().getFullYear());
  const anchorMonth = invoiceDate ? +invoiceDate.slice(5, 7) : (extractDates(t)[0]?.m || 1);

  // 酒店名称：避开购买方（学院），优先从销售方名称或带酒店/宾馆/饭店后缀词抓取
  const cleanT = stripBuyerBoilerplate(t);
  let hotel = firstMatch(cleanT, /销(?:售)?方[^\n]{0,12}?名称[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9()（）·]{2,36})/);
  if (!hotel || !/酒店|宾馆|旅馆|饭店|民宿|公寓|大厦|度假|旅游|携程|同程|艺龙/.test(hotel)) {
    hotel = firstMatch(cleanT, /([\u4e00-\u9fa5A-Za-z0-9·]{2,26}?(?:大酒店|酒店|宾馆|旅馆|客栈|民宿|度假村|大饭店|饭店|公寓|招待所))/) || hotel || '';
  }
  hotel = hotel.replace(/^名\s*称[:：]?/, '').replace(/有限(?:责任)?公司.*$/, '').trim();

  // 入住/离店/晚数（全面覆盖真实发票备注栏的 6 种常见写法）
  let checkIn = '', checkOut = '', nights = null;

  // 写法1：完整年月日范围 "入离店日期: 2026-08-09至2026-08-11" / "2026年8月9日-11日"
  const fullRange = t.match(/(?:入离店|入住|住宿|订单|入店|住店|房费|期间|日期)?[^\n]{0,12}?(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:入住)?\s*(?:至|到|[-–—~])\s*(?:(20[123]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
  if (fullRange) {
    const y1 = +fullRange[1], m1 = +fullRange[2], d1 = +fullRange[3];
    const y2 = fullRange[4] ? +fullRange[4] : y1;
    const m2 = fullRange[5] ? +fullRange[5] : m1;
    const d2 = +fullRange[6];
    const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
    if (a && b && b >= a && nightsBetween(a, b) <= 60) {
      checkIn = a; checkOut = b;
    }
  }

  // 写法2：分项标注 "入住日期：2026-08-09" + "离店日期：2026-08-11"
  if (!checkIn) {
    const mIn = t.match(/(?:入住日期|入住时间|入住|入店)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
    if (mIn) checkIn = mkIso(mIn[1], mIn[2], mIn[3]);
  }
  if (!checkOut) {
    const mOut = t.match(/(?:离店日期|离店时间|离店|退房)[:：]?\s*(20[123]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})/);
    if (mOut) checkOut = mkIso(mOut[1], mOut[2], mOut[3]);
  }

  // 写法3：省略年份的月日范围 "订单日期:6-5至6-6" / "8月9日至8月11日" / "08.09-08.11" / "备注 12.11-12.13" / "6月5日-6日"
  const tailIdxEarly = t.lastIndexOf('价税合计');
  const remarkSliceEarly = tailIdxEarly >= 0 ? t.slice(tailIdxEarly) : '';
  if (!checkIn || !checkOut) {
    const mdRange =
      t.match(/(?:入离店|入住|住宿|订单|入店|住店|期间|日期|备注)[^\n]{0,20}?(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/) ||
      (remarkSliceEarly && remarkSliceEarly.match(/(?<!\d)(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?(?!\d)/));
    if (mdRange) {
      const m1 = +mdRange[1], d1 = +mdRange[2];
      const m2 = mdRange[3] ? +mdRange[3] : m1;
      const d2 = +mdRange[4];
      const y1 = m1 > anchorMonth + 2 ? anchorYear - 1 : anchorYear;
      const y2 = m2 < m1 ? y1 + 1 : y1;
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a && nightsBetween(a, b) <= 60) {
        checkIn = a; checkOut = b;
      }
    }
  }

  // 写法4：仅有"几日"简写 "13日入住-19日离店" / "9日入住至11日离店" / "13号入住19号退房"
  if (!checkIn || !checkOut) {
    const dayRange = t.match(/(\d{1,2})\s*[日号]\s*(?:入住|入店)\s*(?:至|到|[-–—~])?\s*(\d{1,2})\s*[日号]\s*(?:离店|退房)/);
    if (dayRange) {
      const d1 = +dayRange[1], d2 = +dayRange[2];
      let y1 = anchorYear, m1 = anchorMonth, y2 = anchorYear, m2 = anchorMonth;
      if (d1 > d2) {
        // 跨月入住（例如 28日入住-2日离店）
        m1 -= 1;
        if (m1 < 1) { m1 = 12; y1 -= 1; }
      }
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a) { checkIn = a; checkOut = b; }
    }
  }

  // 显式晚数提取："共2晚" / "共2天" / "住3天" / "间夜:4" / "住宿天数:3" / "（2晚）" / "2间夜"（避免 \b 在中文邻接时失效）
  const explicitNights =
    t.match(/(?:共|计|合计|住|入住|住宿|房费)\s*(\d{1,2})\s*(?:晚|夜|间夜|房晚|天|日)/) ||
    t.match(/(?:住宿天数|间夜数?|晚数|房晚|天数)\s*[:：]?\s*(\d{1,2})/) ||
    t.match(/(?<!\d)(\d{1,2})\s*(?:晚|间夜|房晚)(?!\d)/) ||
    (remarkSliceEarly && remarkSliceEarly.match(/(?<!\d)(\d{1,2})\s*(?:天|晚|夜|间夜|房晚)(?!\d)/));
  if (explicitNights) {
    const n = +explicitNights[1];
    if (n >= 1 && n <= 60) nights = n;
  }

  if (checkIn && checkOut) {
    const diff = nightsBetween(checkIn, checkOut);
    if (diff > 0) nights = diff;
  }

  // 写法5：备注无入离店日期时，从税票明细行“品目(含住宿/房费/客房/酒店/代订房) ... 单位(天/晚/间夜/次/日) 数量 单价 金额”提取晚数
  if (!nights) {
    // 5a) 精确三列核验（支持星号类目与非星号类目，允许规格型号与跨 1 行折行，兼容 “单位 数量 单价 金额” 与 “数量 单位 单价 金额”）
    const qtyExactPatterns = [
      /(?:\*\s*(?:住宿服务|住宿费|酒店服务|旅游服务|现代服务)[^\n*]*\*|住宿费|代订住宿|代订房费?|房费|客房费?)[^\n]{0,42}?(?:间夜|房晚|间|晚|天|夜|次|日)?\s+(\d{1,2})(?![.%％\d])\s+(\d{2,5}(?:\.\d+)?)\s+(\d{2,6}(?:\.\d+)?)/g,
      /(?:\*\s*(?:住宿服务|住宿费|酒店服务|旅游服务|现代服务)[^\n*]*\*|住宿费|代订住宿|代订房费?|房费|客房费?)[\s\S]{0,60}?(?:间夜|房晚|间|晚|天|夜|次|日)\s+(\d{1,2})(?![.%％\d])\s+(\d{2,5}(?:\.\d+)?)\s+(\d{2,6}(?:\.\d+)?)/g,
      /(?:\*\s*(?:住宿服务|住宿费|酒店服务|旅游服务|现代服务)[^\n*]*\*|住宿费|代订住宿|代订房费?|房费|客房费?)[^\n]{0,42}?\s+(\d{1,2})(?![.%％\d])\s*(?:间夜|房晚|间|晚|天|夜|次|日)\s+(\d{2,5}(?:\.\d+)?)\s+(\d{2,6}(?:\.\d+)?)/g,
      /(?:\*\s*(?:住宿服务|住宿费|酒店服务|旅游服务|现代服务)[^\n*]*\*|住宿费|代订住宿|代订房费?|房费|客房费?)[^\n]{0,50}?数\s*量\s*[:：]?\s*(\d{1,2})(?![.%％\d])[^\n]{0,16}?单\s*价\s*[:：]?\s*(\d{2,5}(?:\.\d+)?)[^\n]{0,16}?金\s*额\s*[:：]?\s*(\d{2,6}(?:\.\d+)?)/g,
    ];
    for (const re of qtyExactPatterns) {
      for (const m of t.matchAll(re)) {
        const qty = +m[1], unitPrice = parseFloat(m[2]), lineAmt = parseFloat(m[3]);
        if (qty >= 1 && qty <= 45 && unitPrice >= 30 && Math.abs(qty * unitPrice - lineAmt) <= Math.max(2, lineAmt * 0.03)) {
          nights = qty;
          break;
        }
      }
      if (nights) break;
    }
    // 5b) 兜底：品目明确含住宿/房费 + 明确单位(天/晚/间夜/房晚/次/日) + 2~30 整数数量（即使单价列被 OCR 漏识）
    if (!nights) {
      const unitQtyRe = /(?:\*\s*(?:住宿服务|住宿费|酒店服务|旅游服务)[^\n*]*\*|住宿费|代订住宿|代订房费?|房费|客房费?)[^\n]{0,48}?(?:(?:天|晚|间夜|房晚|次|日)\s*(?:数\s*量\s*[:：]?\s*)?(\d{1,2})(?![.%％\d])|(\d{1,2})(?![.%％\d])\s*(?:天|晚|间夜|房晚|日))/g;
      for (const m of t.matchAll(unitQtyRe)) {
        const qty = +(m[1] || m[2]);
        if (qty >= 2 && qty <= 30) {
          nights = qty;
          break;
        }
      }
    }
  }

  let amount = pickAmount(amounts, ['价税合计', '小写', '合计', '金额']);
  if (!amount && fn) {
    const fnAmt = fn.match(/[-_\s¥]([0-9]{2,5}(?:\.\d{1,2})?)\s*(?:元)?(?:\.[a-z0-9]+)?$/i);
    if (fnAmt) {
      const v = parseFloat(fnAmt[1]);
      if (v > 0 && v < 100000) amount = v;
    }
  }
  // 城市提取：优先取价税合计之后的备注栏中实际入住酒店所在城市（避开顶部 OTA 平台异地开票主体），再回退到销售方名称与文件名
  const tailIdx = t.lastIndexOf('价税合计');
  const remarkSlice = tailIdx >= 0 ? t.slice(tailIdx) : '';
  const remarkCities = remarkSlice ? findCities(stripOtaSeller(remarkSlice)).filter((c) => c !== '凯里' || /凯里/.test(hotel)) : [];
  const citySource = stripOtaSeller(cleanT);
  const sellerCities = findCities(citySource).filter((c) => c !== '凯里' || /凯里/.test(hotel));
  const fnCities = fn ? findCities(fn).filter((c) => c !== '凯里' || /凯里/.test(hotel)) : [];
  const cities = remarkCities.length ? remarkCities : (sellerCities.length ? sellerCities : fnCities);

  const missing = [];
  if (!amount) missing.push('amount');
  if (!nights && (!checkIn || !checkOut)) missing.push('nights');
  if (!hotel) missing.push('hotel');

  return {
    hotel,
    amount,
    checkIn,
    checkOut,
    invoiceDate,
    invoiceNo,
    buyer: extractBuyerName(t),
    orderNo,
    nights,
    cities,
    confidence: missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low',
    missingFields: missing,
  };
}

export function extractDoc(text) {
  const t = normalizeText(text);
  const lines = t.split(/\n+/).map((s) => s.trim()).filter((s) => s.length >= 4);

  // 清洗后提取干净的标题（拒绝 "附 " / OCR 碎片）
  let title = '';
  const isCleanTitle = (s) => {
    const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
    return cjk >= 5 && !/^附\s*件?\s*\d*$/.test(s);
  };
  for (const l of lines) {
    if (/关于.{3,60}(?:通知|函|批复|决定|方案|邀请)/.test(l) && isCleanTitle(l)) { title = l; break; }
  }
  if (!title) {
    for (const l of lines) {
      if (/(?:邀请函|通知书|研讨会|培训班|年会|论坛|交流会)/.test(l) && isCleanTitle(l)) { title = l; break; }
    }
  }
  if (title) {
    title = title
      .replace(/^[\d一二三四五六七八九十]+[.、．\s]+/, '')
      .replace(/\s+/g, ' ')
      .split(/[:：。]/)[0]
      .trim()
      .slice(0, 60);
    if (!isCleanTitle(title)) title = '';
  }

  // 智能提取会议/活动日期范围（严格过滤发文落款日期、截止日期与历史引用年份如 2019）
  let start = '', end = '';
  // 1) 优先匹配带“会议时间/培训时间/活动时间/时间/日期”上下文的显式范围
  const ctxRange = t.match(/(?:会议时间|培训时间|活动时间|举办时间|报到及会议时间|时间|日期)[^\n]{0,18}?(20[23]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(20[23]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
  if (ctxRange) {
    const y1 = +ctxRange[1], m1 = +ctxRange[2], d1 = +ctxRange[3];
    const y2 = ctxRange[4] ? +ctxRange[4] : y1;
    const m2 = ctxRange[5] ? +ctxRange[5] : m1;
    const d2 = +ctxRange[6];
    const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
    if (a && b && b >= a && daysBetween(a, b) <= 21) { start = a; end = b; }
  }
  // 2) 次选任意显式日期范围（如 "2025年10月23日-25日"、"8月11日至15日"）
  if (!start) {
    const anyRange = t.match(/(20[23]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?\s*(?:至|到|[-–—~])\s*(?:(20[23]\d)\s*[年\-/.]\s*)?(?:(\d{1,2})\s*[月\-/.]\s*)?(\d{1,2})\s*日?/);
    if (anyRange) {
      const y1 = +anyRange[1], m1 = +anyRange[2], d1 = +anyRange[3];
      const y2 = anyRange[4] ? +anyRange[4] : y1;
      const m2 = anyRange[5] ? +anyRange[5] : m1;
      const d2 = +anyRange[6];
      const a = mkIso(y1, m1, d1), b = mkIso(y2, m2, d2);
      if (a && b && b >= a && daysBetween(a, b) <= 21) { start = a; end = b; }
    }
  }
  // 3) 过滤落款/截止/旧年份后的日期兜底（避免 2019 历史文件年份或落款日期污染）
  const allDates = extractDates(t).filter((d) => {
    const before = t.slice(Math.max(0, d.index - 16), d.index);
    const after = t.slice(d.index + d.raw.length, d.index + d.raw.length + 12);
    if (/印发|发文|成文|截止|前报|号|〔|\[/.test(before) || /前报|截止|印发|发文/.test(after)) return false;
    return true;
  });
  if (!start && allDates.length) {
    const sorted = allDates.map((d) => d.iso).sort();
    const newest = sorted[sorted.length - 1];
    const recent = sorted.filter((iso) => Math.abs(daysBetween(iso, newest)) <= 21);
    if (recent.length) {
      start = recent[0];
      end = recent[recent.length - 1];
    }
  }

  // 地点优先从显式“地点/地址/在XX举办”提取，避免被主办方所在城市（如北京）抢走
  const explicitPlaceCtx =
    firstMatch(t, /(?:会议地点|培训地点|活动地点|报到地点|举办地点|地点|地址)[:：]?\s*([^\n]{2,40})/) ||
    firstMatch(t, /(?:在|赴|于)([\u4e00-\u9fa5]{2,14}?(?:市|州|县|区|大学|学院|中心|酒店|宾馆))(?:举办|召开|开展|举行|参加|培训|学习|报到)/) ||
    '';
  const placeCities = findCities(explicitPlaceCtx).filter((c) => c !== '凯里');
  const docCities = findCities(stripBuyerBoilerplate(t)).filter((c) => c !== '凯里');
  const place = placeCities[0] || (explicitPlaceCtx ? explicitPlaceCtx.replace(/[。，,；;].*$/, '').trim().slice(0, 20) : '') || docCities[0] || '';

  // 严格区分“统一安排食宿（免费/由举办方承担）”与“统一安排，费用自理”
  const rawFullBoard = /统一安排食宿|食宿统一|统一安排住宿|食宿由(?:举办|主办|承办|会务)[^，。]{0,12}(?:统一安排|承担|负责)/.test(t);
  const selfBoard = /费用自理|食宿自理|住宿自理|食宿费用自理|交通及?食宿(?:费)?自理|差旅费自理|自理费用|费用由所在单位报销|费用回原单位报销/.test(t);
  const fullBoard = rawFullBoard && !selfBoard;
  const isMeeting = /会议|培训|研讨|论坛|研修|学习班|培训班|年会|交流会/.test(t);

  return {
    title,
    dates: allDates,
    start,
    end,
    place,
    cities: placeCities.length ? placeCities : docCities,
    fullBoard,
    selfBoard,
    rawFullBoard,
    isMeeting,
  };
}

export function extractGeneric(text) {
  const t = normalizeText(text);
  const amounts = extractAmounts(t);
  const invoiceDate = extractInvoiceDate(t);
  const dates = extractDates(t);
  const cleanT = stripBuyerBoilerplate(t);
  return {
    amount: pickAmount(amounts, ['价税合计', '小写', '合计', '金额']),
    date: invoiceDate || (dates.length ? dates[0].iso : ''),
    invoiceDate,
    cities: findCities(cleanT),
    invoiceNo: extractInvoiceNo(t),
    buyer: extractBuyerName(t),
    seller: firstMatch(t, /销\s*售?\s*方(?:信息)?[^\n购]{0,16}?名\s*称\s*[:：]?\s*([^\n]{2,40})/) || '',
    taxAmount: pickAmount(amounts, ['增值税税额', '税额']),
    item: firstMatch(t, /\*([^*]{2,24})\*/) || firstMatch(t, /(?:货物或应税劳务|项目名称?)[:：]?\s*([^\n]{2,24})/) || '',
  };
}

// ---------- 业务级去重主键分级（D-03：强键自动拦截，弱键仅疑似提醒，绝不误杀同行人票据） ----------
export function makeBusinessKeyInfo(kind, data) {
  const d = data || {};
  // 1) 强键：存在 8~20 位发票号码/电子客票号 → 确定唯一票据，可自动拦截
  if (d.invoiceNo && d.invoiceNo.length >= 8) {
    return { key: `inv:${d.invoiceNo}`, strength: 'strong' };
  }
  const amt = d.amount ? Number(d.amount).toFixed(2) : '';
  // 2) 弱键（火车票）：并入座位号与乘车人消歧；无发票号时标为 weak，仅提示确认而不静默拦截
  if (kind === 'train' && d.date && d.trainNo && amt) {
    const disambig = [d.seatNo, d.passenger].filter(Boolean).join(':');
    return {
      key: `train:${d.date}:${d.trainNo.toUpperCase()}:${amt}${disambig ? ':' + disambig : ''}`,
      strength: 'weak',
    };
  }
  // 3) 弱键（机票）：日期 + 航班 + 金额（附乘机人消歧）
  if (kind === 'plane' && d.date && d.flight && amt) {
    const disambig = d.passenger ? `:${d.passenger}` : '';
    return { key: `plane:${d.date}:${d.flight.toUpperCase()}:${amt}${disambig}`, strength: 'weak' };
  }
  // 4) 弱键（住宿票）：酒店名 + 日期 + 金额（同行人同酒店同价不静默误杀）
  if (kind === 'lodging' && amt && (d.hotel || d.invoiceDate || d.checkIn)) {
    const h = (d.hotel || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 10);
    const dt = d.invoiceDate || d.checkIn || '';
    if (h && dt) return { key: `lodging:${h}:${dt}:${amt}`, strength: 'weak' };
    if (h) return { key: `lodging:${h}:${amt}`, strength: 'weak' };
  }
  return { key: '', strength: 'none' };
}

export function makeBusinessKey(kind, data) {
  return makeBusinessKeyInfo(kind, data).key;
}

// ---------- P1-04：按用户指定类别强制执行目标提取器 ----------
export function extractByKind(kind, text, fileName = '') {
  if (kind === 'train') return extractTrain(text);
  if (kind === 'plane') return extractPlane(text, fileName);
  if (kind === 'ship') return extractShip(text);
  if (kind === 'lodging' || kind === 'lodging-folio') return extractLodging(text, fileName);
  if (kind === 'doc') return extractDoc(text);
  return extractGeneric(text);
}

// ---------- 单文件纯文本分析入口 ----------
export function analyzeText(text, fileName = '') {
  const cls = classify(text, fileName);
  const data = extractByKind(cls.kind, text, fileName);
  const keyInfo = ['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other'].includes(cls.kind)
    ? makeBusinessKeyInfo(cls.kind, data)
    : { key: '', strength: 'none' };
  return {
    kind: cls.kind,
    subType: cls.subType || '',
    reason: cls.reason,
    data,
    bizKey: keyInfo.key,
    bizKeyStrength: keyInfo.strength,
    textLen: (text || '').length,
  };
}

// ---------- P1-03：多页合并 PDF 自动拆票纯函数 ----------
const TICKET_KINDS = new Set(['train', 'plane', 'ship', 'lodging', 'transport-other', 'invoice-other', 'dining', 'non-reimbursable', 'void-red']);

export function splitMultiPageTexts(pageItems, fileName = '') {
  const list = (pageItems || []).filter((p) => p && String(p.text || '').trim().length > 0);
  if (list.length <= 1) return [];
  const analyzed = list.map((p) => ({
    page: p.page,
    text: p.text,
    ...analyzeText(p.text, fileName),
  }));
  // 若全部都是通知/参考文档，不拆分
  const ticketPages = analyzed.filter((a) => TICKET_KINDS.has(a.kind));
  if (ticketPages.length < 2) return [];

  // 合并续页逻辑：若某页为 unknown 且紧跟在上一张票后（无独立发票号/无金额），合并到上一页
  const groups = [];
  for (const item of analyzed) {
    const isIndependent = TICKET_KINDS.has(item.kind) || item.kind === 'doc';
    const invNo = item.data?.invoiceNo || '';
    const last = groups[groups.length - 1];
    if (
      last &&
      !isIndependent &&
      !invNo
    ) {
      last.text += '\n' + item.text;
      last.pages.push(item.page);
      Object.assign(last, analyzeText(last.text, fileName));
      continue;
    }
    if (
      last &&
      invNo &&
      last.data?.invoiceNo &&
      last.data.invoiceNo === invNo
    ) {
      // 同一张跨页多行发票（相同发票号，无论后续页分类为何），合并而非拆分
      last.text += '\n' + item.text;
      last.pages.push(item.page);
      Object.assign(last, analyzeText(last.text, fileName));
      continue;
    }
    groups.push({ ...item, pages: [item.page] });
  }
  // 只有真正拆出 >= 2 张独立票据时才返回拆分结果
  return groups.filter((g) => TICKET_KINDS.has(g.kind)).length >= 2 ? groups : [];
}

// ---------- PDF 文本项按视觉坐标 (Y, X) 重组为自然行 ----------
export function reconstructPdfLines(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const rows = [];
  const Y_TOL = 4.5;
  for (const it of items) {
    const str = (it && it.str) || '';
    if (!str.trim()) continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0];
    const x = tr[4] || 0;
    const y = tr[5] || 0;
    let row = rows.find((r) => Math.abs(r.y - y) <= Y_TOL);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, str });
  }
  // PDF 坐标系 Y 轴向上：降序为从上到下，每行内按 X 升序为从左到右
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => {
      r.parts.sort((a, b) => a.x - b.x);
      return r.parts.map((p) => p.str).join(' ');
    })
    .join('\n');
}

// ---------- OFD 纯离线 XML 文本解析（铁路/数电发票官方格式） ----------
export function parseOfdXmlEntries(entries) {
  const lines = [];
  const xmlTextOf = (xml) => {
    // 优先抽取 <ofd:TextCode ...>text</ofd:TextCode> 及其外层 <ofd:TextObject Boundary="x y w h">
    const positioned = [];
    const objRe = /<(?:[\w-]+:)?TextObject[^>]*Boundary="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextObject>/g;
    for (const m of xml.matchAll(objRe)) {
      const [x, y] = m[1].trim().split(/\s+/).map(Number);
      const codes = [...m[2].matchAll(/<(?:[\w-]+:)?TextCode[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextCode>/g)]
        .map((c) => decodeXmlEntities(c[1]))
        .join('');
      if (codes.trim()) positioned.push({ x: x || 0, y: y || 0, str: codes });
    }
    if (positioned.length) {
      // OFD 坐标系 Y 轴向下：升序为从上到下，同行 X 升序为从左到右
      const rows = [];
      for (const p of positioned) {
        let row = rows.find((r) => Math.abs(r.y - p.y) <= 2.2);
        if (!row) { row = { y: p.y, parts: [] }; rows.push(row); }
        row.parts.push(p);
      }
      rows.sort((a, b) => a.y - b.y);
      return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' ')).join('\n');
    }
    // 兜底：直接抽取所有 TextCode
    const rawCodes = [...xml.matchAll(/<(?:[\w-]+:)?TextCode[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?TextCode>/g)]
      .map((c) => decodeXmlEntities(c[1]))
      .filter((s) => s.trim());
    if (rawCodes.length) return rawCodes.join(' ');
    // 附带结构化发票 XML（如 original_invoice.xml）
    const plain = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return decodeXmlEntities(plain);
  };

  // 先取页面 Content.xml，再取发票结构化附件 XML
  const pageKeys = Object.keys(entries).filter((k) => /Pages\/Page_\d+\/Content\.xml$/i.test(k)).sort();
  for (const k of pageKeys) {
    const t = xmlTextOf(entries[k]);
    if (t) lines.push(t);
  }
  const extraKeys = Object.keys(entries).filter((k) => /(?:invoice|custom|tag).*\.xml$/i.test(k) && !pageKeys.includes(k));
  for (const k of extraKeys) {
    const t = xmlTextOf(entries[k]);
    if (t) lines.push(t);
  }
  return lines.join('\n');
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function ofdText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  const entries = {};
  for (const [name, data] of Object.entries(files)) {
    if (name.toLowerCase().endsWith('.xml')) {
      entries[name] = strFromU8(data);
    }
  }
  return parseOfdXmlEntries(entries);
}

// ---------- DOCX / XLSX 纯离线解析 ----------
export function docxText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  let txt = '';
  const ordered = ['word/document.xml', ...Object.keys(files).filter((k) => k.startsWith('word/') && k.endsWith('.xml') && k !== 'word/document.xml')];
  for (const name of ordered) {
    if (!files[name]) continue;
    txt += strFromU8(files[name]) + '\n';
  }
  return decodeXmlEntities(
    txt
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<[^>]+>/g, '')
  );
}

export function xlsxText(bytes) {
  const { unzipSync, strFromU8 } = window.fflate;
  const files = unzipSync(new Uint8Array(bytes));
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const xml = strFromU8(files['xl/sharedStrings.xml']);
    for (const si of xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) {
      const t = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1])).join('');
      shared.push(t);
    }
  }
  const out = [];
  const sheets = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort();
  for (const sh of sheets) {
    const xml = strFromU8(files[sh]);
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const isShared = /t="s"/.test(c[1]);
        const vMatch = c[2].match(/<v>([\s\S]*?)<\/v>/);
        const tMatch = c[2].match(/<t[^>]*>([\s\S]*?)<\/t>/);
        if (isShared && vMatch) cells.push(shared[+vMatch[1]] || '');
        else if (tMatch) cells.push(decodeXmlEntities(tMatch[1]));
        else if (vMatch) cells.push(vMatch[1]);
      }
      const line = cells.filter(Boolean).join(' ');
      if (line.trim()) out.push(line);
    }
  }
  return out.join('\n');
}

// ---------- TXT 编码自动识别（先严格 UTF-8，失败自动回退 GB18030/GBK，修复 D-06） ----------
export function decodeTextBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

// ---------- ZIP 压缩包自动展开（含防压缩炸弹安全限流与禁嵌套，修复 D-10） ----------
export const SUPPORTED_EXT_RE = /\.(pdf|ofd|jpe?g|png|bmp|webp|tiff?|docx?|xlsx|txt)$/i;
export const ZIP_LIMITS = {
  maxArchiveBytes: 50 * 1024 * 1024, // 单个压缩包不超过 50MB
  maxEntries: 60,                     // 最多展开 60 个文件
  maxFileBytes: 20 * 1024 * 1024,     // 单文件解压不超过 20MB
  maxTotalBytes: 80 * 1024 * 1024,    // 总解压大小不超过 80MB
};

export async function expandZipFile(zipFile) {
  if (zipFile.size > ZIP_LIMITS.maxArchiveBytes) {
    throw new Error(`压缩包体积超过 ${(ZIP_LIMITS.maxArchiveBytes / 1048576).toFixed(0)}MB 安全限制，请手动解压后分批导入`);
  }
  const { unzipSync } = window.fflate;
  const bytes = new Uint8Array(await zipFile.arrayBuffer());
  let entryCount = 0;
  let totalBytes = 0;
  const skipped = [];

  const files = unzipSync(bytes, {
    filter(file) {
      const name = file.name || '';
      if (name.endsWith('/') || name.startsWith('__MACOSX/') || /(^|\/)\._/.test(name)) return false;
      const baseName = name.split('/').pop();
      if (!baseName || baseName.startsWith('.')) return false;
      if (/\.zip$/i.test(baseName)) {
        skipped.push(`${baseName}（不支持嵌套压缩包）`);
        return false;
      }
      if (!SUPPORTED_EXT_RE.test(baseName)) {
        skipped.push(baseName);
        return false;
      }
      if (file.originalSize > ZIP_LIMITS.maxFileBytes) {
        skipped.push(`${baseName}（单文件超过 20MB 限制）`);
        return false;
      }
      if (entryCount >= ZIP_LIMITS.maxEntries) {
        skipped.push(`${baseName}（超过单包 60 文件上限）`);
        return false;
      }
      if (totalBytes + file.originalSize > ZIP_LIMITS.maxTotalBytes) {
        skipped.push(`${baseName}（超过总解压 80MB 上限）`);
        return false;
      }
      entryCount += 1;
      totalBytes += file.originalSize;
      return true;
    },
  });

  const extracted = [];
  for (const [entryName, data] of Object.entries(files)) {
    const baseName = entryName.split('/').pop();
    if (!baseName || !data || !data.length) continue;
    const f = new File([data], baseName, { type: '' });
    f._fromZip = zipFile.name;
    extracted.push(f);
  }
  return { extracted, skipped };
}

// ---------- 文件哈希（用于快速去重） ----------
export async function computeFileHash(bytes) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // 兜底轻量哈希
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

// ---------- OCR 引擎（Tesseract.js WASM 离线识别） ----------
let workerPromise = null;
export function getOCR(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const T = window.Tesseract;
      const base = new URL('vendor/tesseract/', location.href).href;
      const w = await T.createWorker('chi_sim', 1, {
        workerPath: `${base}worker.min.js`,
        corePath: base,
        langPath: base,
        gzip: true,
        logger: (m) => { if (onProgress) onProgress(m); },
      });
      return w;
    })();
  }
  return workerPromise;
}

async function scaleImage(bitmap, maxSide = 2600, minSide = 1400) {
  const { width, height } = bitmap;
  let scale = Math.min(maxSide / Math.max(width, height), 1);
  if (Math.max(width, height) * scale < minSide) scale = Math.min(minSide / Math.max(width, height), 2.2);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  // 柔和自适应对比度拉伸（保护红章盖字与浅色字迹，避免硬二值化截断笔画）
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let minL = 255, maxL = 0;
  for (let i = 0; i < d.length; i += 16) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (g < minL) minL = g;
    if (g > maxL) maxL = g;
  }
  const span = Math.max(40, maxL - minL);
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let v = ((g - minL) / span) * 255;
    v = v > 235 ? 255 : v < 25 ? 0 : Math.round(v);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const cjkCount = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;

function rotateCanvas(canvas, deg) {
  const c = document.createElement('canvas');
  const land = deg === 90 || deg === 270;
  c.width = land ? canvas.height : canvas.width;
  c.height = land ? canvas.width : canvas.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}

async function blobToDataUrl(blob, maxSide = 2200, quality = 0.94) {
  let bitmap = null;
  let c = null;
  try {
    bitmap = await loadOrientedBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return c.toDataURL('image/jpeg', quality);
  } catch {
    return '';
  } finally {
    try { if (bitmap?.close) bitmap.close(); } catch { /* ignore */ }
    if (c) { c.width = 0; c.height = 0; }
  }
}

async function loadOrientedBitmap(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(blob);
  }
}

export async function ocrImage(blob, onProgress) {
  const bitmap = await loadOrientedBitmap(blob);
  const canvas = await scaleImage(bitmap);
  // 缩小版探测画布（maxSide=1100）用于歪拍照片快速判定旋转角度，再仅对胜出角度跑高清识别
  const probeCanvas = await scaleImage(bitmap, 1100, 600);
  if (bitmap.close) bitmap.close();
  try {
    const worker = await getOCR(onProgress);
    const r0 = await worker.recognize(canvas);
    let text = r0.data.text || '';
    const conf0 = r0.data.confidence || 0;
    // 若中文稀少或置信度过低（疑似横置/倒置照片），先用缩小版快速探测 90/270/180 最佳角度
    const needsRotate = (cjkCount(text) < 10 || conf0 < 45) && text.replace(/\s/g, '').length > 6;
    if (needsRotate) {
      let bestDeg = 0;
      let bestScore = cjkCount(text) * (0.5 + conf0 / 100);
      for (const deg of [90, 270, 180]) {
        const rc = rotateCanvas(probeCanvas, deg);
        try {
          const r = await worker.recognize(rc);
          const t = r.data.text || '';
          const sc = cjkCount(t) * (0.5 + (r.data.confidence || 0) / 100);
          if (sc > bestScore) { bestScore = sc; bestDeg = deg; }
        } finally {
          rc.width = 0; rc.height = 0;
        }
      }
      if (bestDeg !== 0) {
        const hiRes = rotateCanvas(canvas, bestDeg);
        try {
          const rHi = await worker.recognize(hiRes);
          const tHi = rHi.data.text || '';
          if (cjkCount(tHi) >= cjkCount(text) || (rHi.data.confidence || 0) > conf0) {
            text = tHi;
          }
        } finally {
          hiRes.width = 0; hiRes.height = 0;
        }
      }
    }
    return text;
  } finally {
    canvas.width = 0; canvas.height = 0;
    probeCanvas.width = 0; probeCanvas.height = 0;
  }
}

let pdfjs = null;
export async function extractPdfText(bytes) {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  }
  const pdf = await pdfjs.getDocument({
    data: bytes,
    cMapUrl: new URL('vendor/pdfjs/cmaps/', location.href).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', location.href).href,
    useSystemFonts: true,
  }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const txt = reconstructPdfLines(tc.items);
    pages.push({ page: i, text: txt, needsOcr: pdfPageNeedsOcr(txt) });
  }
  return { pdf, pages };
}

export async function renderPdfPage(pdf, pageNo, scale = 2.4) {
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  scale = Math.min(scale, 2400 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width; canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  try {
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return blob;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function uint8ToBase64(u8) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// ---------- 主入口：解析单个文件并生成原票预览图 ----------
const MAX_OCR_PDF_PAGES = 3;

export async function processFile(file, { onProgress, signal } = {}) {
  const name = file.name;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const result = {
    name,
    ext,
    path: file.path || '',
    fromZip: file._fromZip || '',
    size: file.size,
    hash: '',
    kind: 'unknown',
    reason: '',
    bizKey: '',
    bizKeyStrength: 'none',
    data: {},
    text: '',
    pages: 0,
    ocr: false,
    ocrTruncated: false,
    previewUrl: '',
    rawB64: '',
    error: '',
  };

  try {
    if (signal?.aborted) throw new Error('已取消处理');
    const bytes = new Uint8Array(await file.arrayBuffer());
    result.hash = await computeFileHash(bytes);
    // 保存原始文件（限 12MB 内）以支持历史记录归档后重新查看原票
    if (bytes.length <= 12 * 1024 * 1024) {
      result.rawB64 = uint8ToBase64(bytes);
    }

    if (ext === 'pdf') {
      const { pdf, pages } = await extractPdfText(bytes);
      result.pages = pdf.numPages;
      const pageItems = [];
      const pagePreviewMap = {};
      let ocrPagesDone = 0;
      // 始终渲染第 1 页用于原票并排对照与高清可扫码发票拼版（2200px / JPEG 0.94）
      try {
        const p1Blob = await renderPdfPage(pdf, 1, 2.4);
        result.previewUrl = await blobToDataUrl(p1Blob, 2200, 0.94);
        pagePreviewMap[1] = result.previewUrl;
        let p1Text = pages[0]?.text || '';
        if (pages[0] && pages[0].needsOcr) {
          if (signal?.aborted) throw new Error('已取消处理');
          const t = await ocrImage(p1Blob, onProgress);
          p1Text = p1Text ? `${p1Text}\n${t}` : t;
          result.ocr = true;
          ocrPagesDone += 1;
        }
        if (pages[0]) pageItems.push({ page: 1, text: p1Text });
        onProgress && onProgress({ status: 'page', page: 1, total: pdf.numPages });
      } catch (e) {
        if (signal?.aborted) throw e;
        if (pages[0]) pageItems.push({ page: 1, text: pages[0].text || '' });
      }

      for (let i = 1; i < pages.length; i++) {
        if (signal?.aborted) throw new Error('已取消处理');
        const p = pages[i];
        let pt = p.text || '';
        if (p.needsOcr) {
          if (ocrPagesDone >= MAX_OCR_PDF_PAGES) {
            result.ocrTruncated = true;
            continue;
          }
          const blob = await renderPdfPage(pdf, p.page, 2.4);
          pagePreviewMap[p.page] = await blobToDataUrl(blob, 2200, 0.94);
          const t = await ocrImage(blob, onProgress);
          pt = pt ? `${pt}\n${t}` : t;
          result.ocr = true;
          ocrPagesDone += 1;
        }
        pageItems.push({ page: p.page, text: pt });
        onProgress && onProgress({ status: 'page', page: p.page, total: pdf.numPages });
      }
      result.text = pageItems.map((p) => p.text).join('\n');

      // P1-03：多页合并 PDF 自动拆票
      if (pageItems.length >= 2) {
        const splitGroups = splitMultiPageTexts(pageItems, name);
        if (splitGroups.length >= 2) {
          const subTickets = [];
          for (const g of splitGroups) {
            const firstPage = g.pages[0];
            let pUrl = pagePreviewMap[firstPage] || '';
            if (!pUrl) {
              try {
                const blob = await renderPdfPage(pdf, firstPage, 2.4);
                pUrl = await blobToDataUrl(blob, 2200, 0.94);
              } catch { /* ignore preview render error */ }
            }
            subTickets.push({
              page: firstPage,
              pages: g.pages,
              kind: g.kind,
              subType: g.subType || '',
              reason: g.reason,
              data: g.data,
              bizKey: g.bizKey,
              bizKeyStrength: g.bizKeyStrength,
              text: g.text,
              previewUrl: pUrl,
            });
          }
          result.subTickets = subTickets;
        }
      }
    } else if (ext === 'ofd') {
      result.text = ofdText(bytes);
      result.pages = 1;
    } else if (['jpg', 'jpeg', 'png', 'bmp', 'webp', 'tif', 'tiff'].includes(ext)) {
      result.pages = 1;
      result.previewUrl = await blobToDataUrl(file, 2200, 0.94);
      if (signal?.aborted) throw new Error('已取消处理');
      result.text = await ocrImage(file, onProgress);
      result.ocr = true;
    } else if (ext === 'docx') {
      result.text = docxText(bytes);
    } else if (ext === 'xlsx') {
      result.text = xlsxText(bytes);
    } else if (ext === 'doc') {
      if (typeof window !== 'undefined' && window.desk && window.desk.extractDocText) {
        const r = await window.desk.extractDocText(uint8ToBase64(bytes), name);
        if (r && r.ok) result.text = r.text;
        else result.error = (r && r.error) || '老版 .doc 文件暂无法直接读取，建议另存为 .docx 或 PDF 后导入';
      } else {
        result.error = '老版 .doc 文件需另存为 .docx 或 PDF 后导入';
      }
    } else if (ext === 'txt') {
      result.text = decodeTextBytes(bytes);
    } else {
      result.error = `不支持的文件格式（.${ext || '未知'}），请转为 PDF / 图片 / DOCX 后导入`;
    }

    if (!result.error && result.text.trim()) {
      Object.assign(result, analyzeText(result.text, name));
    } else if (!result.error) {
      result.error = '文件中未能提取到可读文字（可能是加密 PDF、空白页或过模糊图片）';
    }
  } catch (e) {
    result.error = e && e.message === '已取消处理'
      ? '已手动取消识别'
      : `文件解析失败（${e && e.message ? e.message : '文件可能已损坏或受密码保护'}）`;
  }
  return result;
}
