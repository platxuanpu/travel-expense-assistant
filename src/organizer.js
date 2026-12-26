// ============================================================
// Task C1：差旅原票规范归档（按明细同序生成规范重命名方案与归档清单）
// 纯函数模块：不直接读写磁盘，由主进程 doc:exportBatch 无损拷贝原始文件字节
// ============================================================
import { sortAndChainLegs, toCents, fromCents } from './compute.js';
import { extractCleanCity } from './rules.js';
import { KIND_LABEL } from './parse.js';

const INVALID_FILENAME_RE = /[<>:"/\\|?*\u0000-\u001F]+/g;

export function sanitizeFileToken(raw, maxLen = 20) {
  const s = String(raw || '')
    .replace(INVALID_FILENAME_RE, '')
    .replace(/\s+/g, '')
    .replace(/\.+$/g, '')
    .trim();
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function fileExtensionOf(file) {
  const name = String(file?.name || '').trim();
  const m = name.match(/\.([A-Za-z0-9]{1,8})$/);
  if (m) return `.${m[1].toLowerCase()}`;
  const ext = String(file?.ext || '').replace(/^\./, '').toLowerCase();
  return ext && /^[a-z0-9]{1,8}$/.test(ext) ? `.${ext}` : '';
}

function fmtAmountToken(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '';
  const fixed = n.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${fixed}元`;
}

function fmtPointToken(raw, mode = 'city') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (mode === 'city') {
    return sanitizeFileToken(extractCleanCity(s) || s.replace(/(?:国际机场|机场|站)$/, ''), 10);
  }
  return sanitizeFileToken(s, 10);
}

function invTail8(invNo) {
  const s = String(invNo || '').replace(/[^A-Za-z0-9]/g, '');
  if (!s) return '';
  return s.length > 8 ? s.slice(-8) : s;
}

function uniqTargetName(baseName, ext, usedSet) {
  const cleanBase = sanitizeFileToken(baseName, 96) || '原票附件';
  let candidate = `${cleanBase}${ext}`;
  let seq = 2;
  while (usedSet.has(candidate.toLowerCase())) {
    candidate = `${cleanBase}_${seq}${ext}`;
    seq += 1;
  }
  usedSet.add(candidate.toLowerCase());
  return candidate;
}

function buildPayload(file, targetName, category, summary) {
  return {
    fileId: file.id,
    rawFileId: file.rawFileId || '',
    sourceRecordId: file.sourceRecordId || '',
    storedFileName: file.storedFileName || '',
    b64: file.rawB64 || '',
    originalName: file.name || '',
    targetName,
    category,
    summary,
  };
}

/**
 * 按《旅差费报销明细表》与《原始单据粘贴单》严格同序，生成单次出差的原票规范归档方案：
 *   01_交通_YYYY-MM-DD_出发-到达_车次航班_姓名_金额元_发票后8位.ext
 *   02_住宿_YYYY-MM-DD_酒店名_N晚_金额元_发票后8位.ext
 *   03_其他_YYYY-MM-DD_品名_金额元_发票后8位.ext
 *   附件_通知_<标题>.ext
 *   附单_酒店水单_<酒店>.ext
 * 并附带《归档清单说明.txt》供财务核查。
 */
export function buildTravelOriginalArchivePlan(state, calc = null) {
  const files = Array.isArray(state?.files) ? state.files : [];
  const fileById = Object.fromEntries(files.filter(Boolean).map((f) => [f.id, f]));
  const usedNames = new Set();
  const seenFileIds = new Set();
  const items = [];
  const routeNameMode = state?.routeNameMode || 'city';
  const defaultWho = sanitizeFileToken((state?.travelers || '').split(/[,，、;；\s]+/)[0] || '', 10);

  const canArchiveFile = (f) => {
    if (!f || f.ignored || f.duplicateOf || f.status === 'error') return false;
    if (seenFileIds.has(f.id)) return false;
    return true;
  };

  let seq = 0;
  const nextSeq = () => String(++seq).padStart(2, '0');

  // 1) 城市间交通（按 sortAndChainLegs 顺序）
  if (!state?.officialCar) {
    const orderedLegs = sortAndChainLegs((state?.legs || []).filter((l) => l && ((Number(l.amount) || 0) > 0 || (Number(l.fee) || 0) > 0)));
    for (const l of orderedLegs) {
      const f = l.fileId ? fileById[l.fileId] : null;
      if (!canArchiveFile(f)) continue;
      seenFileIds.add(f.id);
      const ext = fileExtensionOf(f);
      const totalAmt = fromCents(toCents(l.amount) + toCents(l.fee));
      const fromT = fmtPointToken(l.from, routeNameMode);
      const toT = fmtPointToken(l.to, routeNameMode);
      const routeT = fromT && toT ? `${fromT}-${toT}` : (fromT || toT || '行程');
      const codeT = sanitizeFileToken(l.flight || l.trainNo || '', 12);
      const whoT = sanitizeFileToken(l.passenger || defaultWho, 10);
      const amtT = fmtAmountToken(totalAmt);
      const tailT = invTail8(l.invoiceNo || f.data?.invoiceNo);
      const parts = [nextSeq(), '交通', l.date || l.invoiceDate || '无日期', routeT, codeT, whoT, amtT, tailT].filter(Boolean);
      const targetName = uniqTargetName(parts.join('_'), ext, usedNames);
      items.push(buildPayload(f, targetName, '城市间交通', `${l.date || ''} ${routeT} ${amtT}`.trim()));
    }
  }

  // 2) 住宿费（按入住日期/开票日期升序）
  const orderedLodging = [...(state?.lodging || [])]
    .filter((l) => l && (Number(l.amount) || 0) > 0)
    .sort((a, b) => (a.checkIn || a.invoiceDate || '9999-99-99').localeCompare(b.checkIn || b.invoiceDate || '9999-99-99'));
  for (const l of orderedLodging) {
    const f = l.fileId ? fileById[l.fileId] : null;
    if (!canArchiveFile(f)) continue;
    seenFileIds.add(f.id);
    const ext = fileExtensionOf(f);
    const dateT = l.checkIn || l.invoiceDate || '无日期';
    const hotelT = sanitizeFileToken(l.hotel || l.city || '住宿发票', 18);
    const nightsT = Number(l.nights) > 0 ? `${l.nights}晚` : '';
    const amtT = fmtAmountToken(l.amount);
    const tailT = invTail8(l.invoiceNo || f.data?.invoiceNo);
    const parts = [nextSeq(), '住宿', dateT, hotelT, nightsT, amtT, tailT].filter(Boolean);
    const targetName = uniqTargetName(parts.join('_'), ext, usedNames);
    items.push(buildPayload(f, targetName, '住宿费', `${dateT} ${hotelT} ${nightsT} ${amtT}`.trim()));
  }

  // 3) 其他合规费用（按发生日期升序）
  const orderedMisc = [...(state?.misc || [])]
    .filter((m) => m && (Number(m.amount) || 0) > 0)
    .sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'));
  for (const m of orderedMisc) {
    const f = m.fileId ? fileById[m.fileId] : null;
    if (!canArchiveFile(f)) continue;
    seenFileIds.add(f.id);
    const ext = fileExtensionOf(f);
    const dateT = m.date || f.data?.date || '无日期';
    const itemT = sanitizeFileToken(m.item || f.data?.item || '其他费用', 16);
    const amtT = fmtAmountToken(m.amount);
    const tailT = invTail8(m.invoiceNo || f.data?.invoiceNo);
    const parts = [nextSeq(), '其他', dateT, itemT, amtT, tailT].filter(Boolean);
    const targetName = uniqTargetName(parts.join('_'), ext, usedNames);
    items.push(buildPayload(f, targetName, '其他费用', `${dateT} ${itemT} ${amtT}`.trim()));
  }

  // 4) 附带通知文件（doc）与酒店水单附单（lodging-folio）
  for (const f of files) {
    if (!canArchiveFile(f)) continue;
    const ext = fileExtensionOf(f);
    if (f.kind === 'doc') {
      seenFileIds.add(f.id);
      const titleT = sanitizeFileToken(f.data?.title || f.name.replace(/\.[^.]+$/, ''), 26) || '出差通知';
      const targetName = uniqTargetName(`附件_通知_${titleT}`, ext, usedNames);
      items.push(buildPayload(f, targetName, '出差依据文件', titleT));
    } else if (f.kind === 'lodging-folio') {
      seenFileIds.add(f.id);
      const hotelT = sanitizeFileToken(f.data?.hotel || f.name.replace(/\.[^.]+$/, ''), 20) || '住宿明细';
      const targetName = uniqTargetName(`附单_酒店水单_${hotelT}`, ext, usedNames);
      items.push(buildPayload(f, targetName, '住宿消费附单（不重复计费）', hotelT));
    }
  }

  // 5) 整理被排除/未归档的文件说明（不予报销、重复票、已忽略或解析失败）
  const skipped = [];
  for (const f of files) {
    if (!f || seenFileIds.has(f.id)) continue;
    let reason = '未计入本单报销';
    if (f.status === 'error') reason = `解析失败：${f.error || '文件异常'}`;
    else if (f.duplicateOf) reason = '重复票据已自动拦截';
    else if (f.ignored) reason = '已手动忽略';
    else if (calc?.crossDupMap?.[f.id]) reason = `跨单重复报销拦截（${calc.crossDupMap[f.id].recordTitle}）`;
    else if (['non-reimbursable', 'dining', 'void-red'].includes(f.kind)) {
      reason = `${KIND_LABEL[f.kind] || '不予报销'}：${f.reason || '按差旅费管理办法不予报销'}`;
    }
    skipped.push({ name: f.name || '', kind: f.kind || '', reason });
  }

  // 生成人类可读的《归档清单说明.txt》
  const headerLines = [
    '============================================================',
    '差旅报销原始票据规范归档清单',
    '============================================================',
    `出差人：${[state?.travelers, state?.companions, state?.students ? `${state.students}(学生)` : ''].filter(Boolean).join('、') || '未填'}`,
    `目的地：${state?.destination || '未填'}`,
    `出差日期：${state?.start || '?'} 至 ${state?.end || '?'}`,
    `出差事由：${state?.purpose || '未填'}`,
    `归档有效原票与附件：共 ${items.length} 份`,
    '',
    '一、已归档原票与附件明细（按报销明细顺序排列）',
  ];
  if (!items.length) {
    headerLines.push('  （暂无可归档的原始文件）');
  } else {
    items.forEach((it, idx) => {
      headerLines.push(`  ${String(idx + 1).padStart(2, '0')}. [${it.category}] ${it.targetName}`);
      headerLines.push(`      原文件名：${it.originalName}${it.summary ? ` ｜ 摘要：${it.summary}` : ''}`);
    });
  }
  if (skipped.length) {
    headerLines.push('', '二、本单未归入报销原票的文件说明（供自查/核对）');
    skipped.forEach((sk, idx) => {
      headerLines.push(`  ${String(idx + 1).padStart(2, '0')}. ${sk.name} —— ${sk.reason}`);
    });
  }
  headerLines.push('', '注：所有原票均保留原始电子文件字节（PDF/OFD/图片/文档），未压缩或篡改数字签名。');

  return {
    subDir: '原票归档',
    items,
    skipped,
    manifestName: '归档清单说明.txt',
    manifestText: headerLines.join('\n') + '\n',
  };
}
