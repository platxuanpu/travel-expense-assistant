import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDocBinary } from '../src/docBinary.js';
import { compute, checkCrossRecordDuplicates } from '../src/compute.js';
import { extractLodging, extractGeneric } from '../src/parse.js';

/**
 * 构造一个符合 MS-CFB + MS-DOC 规范的最小真实二进制 .doc 文件（含 FIB + 1Table Piece Table + UTF-16LE 中文正文）
 */
function buildStandardOle2WordDoc(utf16Text) {
  const SECTOR = 512;
  const ENDOFCHAIN = 0xfffffffe;
  const FREESECT = 0xffffffff;
  const FATSECT = 0xfffffffd;

  // 1) 构建 WordDocument 流（>= 4096 字节避免走 MiniStream，正文放在 offset 0x0400）
  const textOffset = 0x0400;
  const textBytes = Buffer.from(utf16Text, 'utf16le');
  const wordDocSize = Math.max(4096, Math.ceil((textOffset + textBytes.length + 64) / SECTOR) * SECTOR);
  const wordDoc = Buffer.alloc(wordDocSize);
  wordDoc.writeUInt16LE(0xa5ec, 0x00); // wIdent
  wordDoc.writeUInt16LE(0x00c1, 0x02); // nFib (Word 97+)
  wordDoc.writeUInt16LE(0x0200, 0x0a); // flagsA: fWhichTblStm = 1 (1Table)
  textBytes.copy(wordDoc, textOffset);

  // 2) 构建 1Table 流中的 Clx (Pcdt 0x02 + PlcPcd: 2个CP + 1个8字节PCD)
  const plcLen = 4 * 2 + 8; // 16 bytes
  const clx = Buffer.alloc(1 + 4 + plcLen);
  clx[0] = 0x02; // Pcdt
  clx.writeUInt32LE(plcLen, 1);
  clx.writeUInt32LE(0, 5); // aCP[0]
  clx.writeUInt32LE(utf16Text.length, 9); // aCP[1]
  // PCD (8 bytes): 2 bytes flags + 4 bytes fc (bit30=0 -> UTF-16LE) + 2 bytes prm
  clx.writeUInt16LE(0, 13);
  clx.writeUInt32LE(textOffset, 15);
  clx.writeUInt16LE(0, 19);

  // 写入 FIB 中的 fcClx (0x01A2) 和 lcbClx (0x01A6)
  wordDoc.writeUInt32LE(0, 0x01a2);
  wordDoc.writeUInt32LE(clx.length, 0x01a6);

  const tableSize = Math.max(4096, Math.ceil(clx.length / SECTOR) * SECTOR);
  const tableStream = Buffer.alloc(tableSize);
  clx.copy(tableStream, 0);

  const wordSectors = wordDoc.length / SECTOR;
  const tableSectors = tableStream.length / SECTOR;
  // 扇区布局：0 = FAT, 1 = Directory, 2..(2+wordSectors-1) = WordDocument, 后续 = 1Table
  const fatSid = 0;
  const dirSid = 1;
  const wordStartSid = 2;
  const tableStartSid = wordStartSid + wordSectors;
  const totalSectors = tableStartSid + tableSectors;

  const out = Buffer.alloc((totalSectors + 1) * SECTOR);

  // Header (512 bytes)
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(out, 0);
  out.writeUInt16LE(0x003e, 0x18); // minor version
  out.writeUInt16LE(0x0003, 0x1a); // major version 3
  out.writeUInt16LE(0xfffe, 0x1c); // little-endian
  out.writeUInt16LE(9, 0x1e);      // sectorShift = 9 (512B)
  out.writeUInt16LE(6, 0x20);      // miniSectorShift = 6 (64B)
  out.writeUInt32LE(1, 0x2c);      // numFatSectors = 1
  out.writeUInt32LE(dirSid, 0x30); // firstDirSector = 1
  out.writeUInt32LE(4096, 0x38);   // miniCutoff = 4096
  out.writeUInt32LE(ENDOFCHAIN, 0x3c); // firstMiniFatSector
  out.writeUInt32LE(ENDOFCHAIN, 0x44); // firstDifatSector
  for (let i = 0; i < 109; i++) {
    out.writeUInt32LE(i === 0 ? fatSid : FREESECT, 0x4c + i * 4);
  }

  // FAT sector (sector 0 -> file offset 512)
  const fatOff = (fatSid + 1) * SECTOR;
  for (let i = 0; i < SECTOR / 4; i++) out.writeUInt32LE(FREESECT, fatOff + i * 4);
  out.writeUInt32LE(FATSECT, fatOff + fatSid * 4);
  out.writeUInt32LE(ENDOFCHAIN, fatOff + dirSid * 4);
  for (let i = 0; i < wordSectors; i++) {
    out.writeUInt32LE(i === wordSectors - 1 ? ENDOFCHAIN : wordStartSid + i + 1, fatOff + (wordStartSid + i) * 4);
  }
  for (let i = 0; i < tableSectors; i++) {
    out.writeUInt32LE(i === tableSectors - 1 ? ENDOFCHAIN : tableStartSid + i + 1, fatOff + (tableStartSid + i) * 4);
  }

  // Directory sector (sector 1 -> file offset 1024)
  const writeDirEntry = (idx, name, objType, startSec, size) => {
    const off = (dirSid + 1) * SECTOR + idx * 128;
    const nb = Buffer.from(name + '\0', 'utf16le');
    nb.copy(out, off);
    out.writeUInt16LE(nb.length, off + 0x40);
    out[off + 0x42] = objType;
    out.writeUInt32LE(startSec, off + 0x74);
    out.writeUInt32LE(size, off + 0x78);
  };
  writeDirEntry(0, 'Root Entry', 5, ENDOFCHAIN, 0);
  writeDirEntry(1, 'WordDocument', 2, wordStartSid, wordDoc.length);
  writeDirEntry(2, '1Table', 2, tableStartSid, tableStream.length);

  // Write WordDocument & 1Table sectors
  wordDoc.copy(out, (wordStartSid + 1) * SECTOR);
  tableStream.copy(out, (tableStartSid + 1) * SECTOR);

  return out;
}

test('batch9.docBinary: 纯 JS OLE2/CFB 解析标准 Word .doc（UTF-16LE Piece Table）及非标二进制兜底', () => {
  const sampleText = '关于举办2026年全省高职院校数字校园建设专题培训班的通知\r培训时间：2026年11月20日至11月22日\r培训地点：贵州省贵阳市观山湖区\r费用自理，回原单位报销。';
  const ole2Doc = buildStandardOle2WordDoc(sampleText);

  const res = extractDocBinary(ole2Doc);
  assert.equal(res.ok, true, '标准 OLE2 .doc 必须成功提取');
  assert.equal(res.method, 'cfb-piecetable', '应走标准 Word Piece Table 路径');
  assert.ok(res.text.includes('关于举办2026年全省高职院校数字校园建设专题培训班的通知'));
  assert.ok(res.text.includes('2026年11月20日至11月22日'));
  assert.ok(res.text.includes('贵州省贵阳市观山湖区'));

  // 非标 WPS/截断二进制流（含 UTF-16LE 中文正文与前后垃圾二进制头尾）兜底测试
  const junkHead = Buffer.from([0x00, 0x01, 0xff, 0xfe, 0x03, 0x04, 0x00, 0x00]);
  const u16Body = Buffer.from('关于召开2026年全州产教融合工作座谈会的通知 地点：凯里市 2026年10月15日', 'utf16le');
  const junkTail = Buffer.from([0x00, 0x00, 0x1b, 0x02, 0x00, 0xff]);
  const wpsFallback = extractDocBinary(Buffer.concat([junkHead, u16Body, junkTail]));
  assert.equal(wpsFallback.ok, true, '非标二进制 .doc 应通过 UTF-16LE 兜底提取');
  assert.ok(wpsFallback.text.includes('关于召开2026年全州产教融合工作座谈会的通知'));
});

test('batch9.crossRecordDedup: 跨历史单据全局发票查重强阻断与严格防误杀边界', () => {
  const claimedFingerprints = [
    // 历史已提交记录中的真实计费票据（应拦截）
    {
      invoiceNo: '25520000111122223333',
      hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      kind: 'lodging',
      recordId: 'rec_hist_01',
      recordTitle: '张明 · 贵阳市 · 2026-10-10',
      start: '2026-10-10',
      reimbStatus: 'submitted',
    },
    // 历史草稿（事前审批单待补票，必须排除不拦截！）
    {
      invoiceNo: '25520000444455556666',
      hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      kind: 'train',
      recordId: 'rec_draft_02',
      recordTitle: '张明 · 遵义市 · 2026-11-01',
      start: '2026-11-01',
      reimbStatus: 'draft',
    },
    // 历史通知文档（doc）与水单（lodging-folio）与已忽略文件（ignored）必须全部排除不拦截！
    {
      invoiceNo: '',
      hash: 'cccccccccccccccccccccccccccccccc',
      kind: 'doc',
      recordId: 'rec_hist_01',
      recordTitle: '张明 · 贵阳市 · 2026-10-10',
      reimbStatus: 'paid',
    },
    {
      invoiceNo: '25520000777788889999',
      hash: 'dddddddddddddddddddddddddddddddd',
      kind: 'lodging',
      ignored: true,
      recordId: 'rec_hist_01',
      recordTitle: '张明 · 贵阳市 · 2026-10-10',
      reimbStatus: 'paid',
    },
  ];

  // 1) 新单导入历史已报销同号发票 → 触发跨单重复强阻断 blocking=true 并指明历史记录标题
  const blockedState = {
    recordId: 'rec_new_99',
    travelers: '张明',
    purpose: '公务调研',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-11-10',
    end: '2026-11-12',
    fillDate: '2026-11-12',
    claimedFingerprints,
    legs: [{ id: 'l1', mode: 'train', date: '2026-11-10', from: '凯里南', to: '贵阳北', seatClass: '二等座', amount: 63 }],
    lodging: [{ id: 'h1', fileId: 'f_dup', hotel: '贵阳南明酒店', checkIn: '2026-11-10', checkOut: '2026-11-12', nights: 2, amount: 680 }],
    misc: [],
    files: [
      { id: 'f_dup', kind: 'lodging', name: '住宿发票.pdf', status: 'done', hash: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', data: { invoiceNo: '25520000111122223333' } },
      // 同份红头通知（hash 命中但 kind='doc'）绝不误拦
      { id: 'f_doc', kind: 'doc', name: '培训通知.pdf', status: 'done', hash: 'cccccccccccccccccccccccccccccccc', data: {} },
      // 命中 draft 记录与 ignored 记录的票据绝不误拦
      { id: 'f_ok1', kind: 'train', name: '车票.pdf', status: 'done', hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', data: { invoiceNo: '25520000444455556666' } },
      { id: 'f_ok2', kind: 'lodging', name: '曾忽略票.pdf', status: 'done', hash: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', data: { invoiceNo: '25520000777788889999' } },
    ],
  };

  const cBlocked = compute(blockedState);
  assert.equal(cBlocked.canExport, false, '命中历史已报销发票必须触发强阻断');
  assert.equal(cBlocked.crossDupList.length, 1, '仅真实已报销计费票被拦截，通知/草稿/忽略票绝不误拦');
  assert.ok(cBlocked.crossDupMap.f_dup, 'crossDupMap 应精确定位到重复文件 ID');
  assert.ok(
    cBlocked.blockingErrors.some((e) => e.blocking && e.msg.includes('跨单重复') && e.msg.includes('张明 · 贵阳市 · 2026-10-10')),
    '阻断信息必须指明历史记录标题'
  );

  // 2) 同单自身 recordId 重开编辑时绝不误拦自己
  const selfReopen = compute({ ...blockedState, recordId: 'rec_hist_01' });
  assert.equal(selfReopen.crossDupList.length, 0, '重开原历史记录编辑时绝不能误拦自身票据');
  assert.equal(selfReopen.canExport, true);

  // 3) 用户显式忽略该重复文件后解除阻断
  const ignoredDup = checkCrossRecordDuplicates(
    [{ id: 'f_dup', kind: 'lodging', name: '住宿发票.pdf', status: 'done', ignored: true, data: { invoiceNo: '25520000111122223333' } }],
    claimedFingerprints,
    'rec_new_99'
  );
  assert.equal(ignoredDup.list.length, 0);
});

test('batch9.buyerWarning: 发票购买方抬头非本学院时触发明确预警，正确抬头零误报', () => {
  const wrongLodging = extractLodging(
    '电子发票（普通发票） 发票号码: 26520000111122223331 开票日期: 2026年11月12日 购买方信息 名称: 某外部科技有限公司 销售方信息 名称: 贵阳南明示例酒店有限公司 *住宿服务*住宿费 价税合计(小写) ¥680.00 入住2026-11-10离店2026-11-12',
    'wrong_buyer.pdf'
  );
  assert.equal(wrongLodging.buyer, '某外部科技有限公司');

  const okGeneric = extractGeneric(
    '电子发票（普通发票） 发票号码: 26520000111122223332 开票日期: 2026年11月12日 购买方信息 名称: 黔东南理工职业学院 销售方信息 名称: 示例会务有限公司 *会展服务*会议注册费 价税合计(小写) ¥800.00'
  );
  assert.equal(okGeneric.buyer, '黔东南理工职业学院');

  const cWrong = compute({
    travelers: '张明',
    purpose: '公务调研',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-11-10',
    end: '2026-11-12',
    fillDate: '2026-11-12',
    legs: [],
    lodging: [{ id: 'h1', fileId: 'f1', hotel: wrongLodging.hotel, checkIn: '2026-11-10', checkOut: '2026-11-12', nights: 2, amount: 680 }],
    misc: [],
    files: [{ id: 'f1', kind: 'lodging', name: 'wrong_buyer.pdf', status: 'done', data: wrongLodging }],
  });
  assert.ok(
    cWrong.warnings.some((w) => w.level === 'warn' && w.msg.includes('购买方抬头') && w.msg.includes('某外部科技有限公司')),
    '发票抬头开错为外部单位时必须触发预警'
  );

  const cOk = compute({
    travelers: '张明',
    purpose: '参加会议',
    level: 'lecturer',
    destination: '贵州省贵阳市',
    start: '2026-11-10',
    end: '2026-11-12',
    fillDate: '2026-11-12',
    legs: [],
    lodging: [],
    misc: [{ id: 'm1', fileId: 'f2', item: '会议注册费', amount: 800, date: '2026-11-11' }],
    files: [{ id: 'f2', kind: 'invoice-other', name: 'reg.pdf', status: 'done', data: okGeneric }],
  });
  assert.ok(!cOk.warnings.some((w) => w.msg.includes('购买方抬头')), '正确开具为黔东南理工职业学院时不应触发抬头预警');
});
