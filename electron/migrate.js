// ============================================================
// 更名兼容：旧版 userData/records/ 安全增量合并迁移工具
//   - 按每条历史记录目录 (<id>/record.json) 与 index.json 做增量合并，
//     即使新版目录已产生 draft.json 或部分新记录，仍会补齐缺失的旧历史单
//   - 绝不 overwrite 已有记录目录，绝不删除或改动任何旧目录文件
//   - 仅在无异常完成后写入版本化标记文件（避免清空后旧数据死灰复燃）
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LEGACY_USERDATA_NAMES = [
  '黔东南理工差旅报销助手',
  'QDNPC-TripExpense',
  '出差报销助手',
  'travel-expense-assistant',
];
const MIGRATION_MARKER = '.migrated-from-legacy-v2.json';

function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

function readJsonArraySafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function summarizeRecordFallback(id, rec) {
  const st = rec?.state || {};
  return {
    id,
    title: rec?.title || '未命名差旅单',
    travelers: [st.travelers, st.companions, st.students].map((s) => String(s || '').trim()).filter(Boolean).join('、'),
    destination: st.destination || '',
    purpose: st.purpose || '',
    fundProject: st.fundProject || '',
    reimbStatus: rec?.reimbStatus || st.reimbStatus || 'pending',
    returnNote: st.returnNote || '',
    paidDate: st.paidDate || '',
    start: st.start || '',
    end: st.end || '',
    total: Number(rec?.total) || 0,
    fileCount: Array.isArray(st.files) ? st.files.length : 0,
    updatedAt: rec?.updatedAt || new Date().toISOString(),
  };
}

function migrateLegacyRecords({
  appDataDir,
  curUserDataDir,
  legacyNames = LEGACY_USERDATA_NAMES,
  markerName = MIGRATION_MARKER,
} = {}) {
  if (!appDataDir || !curUserDataDir) {
    return { skipped: true, reason: 'missing-dirs', migratedRecordIds: [], migratedDraft: false, sources: [] };
  }
  const curUserData = path.resolve(curUserDataDir);
  const markerPath = path.join(curUserData, markerName);
  if (fs.existsSync(markerPath)) {
    return { skipped: true, reason: 'already-migrated', migratedRecordIds: [], migratedDraft: false, sources: [] };
  }

  fs.mkdirSync(curUserData, { recursive: true });
  const curRecords = path.join(curUserData, 'records');
  fs.mkdirSync(curRecords, { recursive: true });

  const curIndexPath = path.join(curRecords, 'index.json');
  const curIndex = readJsonArraySafe(curIndexPath);
  const indexById = new Map();
  for (const item of curIndex) {
    if (item && item.id && !indexById.has(item.id)) indexById.set(item.id, item);
  }
  let indexDirty = false;
  const migratedRecordIds = [];
  let migratedDraft = false;
  const sources = [];

  for (const oldName of legacyNames) {
    const oldDir = path.resolve(path.join(appDataDir, oldName));
    if (oldDir === curUserData) continue;
    const oldRecords = path.join(oldDir, 'records');
    if (!fs.existsSync(oldRecords)) continue;

    let touchedThisSource = false;
    const oldIndexById = new Map();
    for (const item of readJsonArraySafe(path.join(oldRecords, 'index.json'))) {
      if (item && item.id && !oldIndexById.has(item.id)) oldIndexById.set(item.id, item);
    }

    // 1) 按记录子目录增量拷贝（仅跳过已存在的同名 ID，不因存在 draft.json 而跳过整个历史库）
    for (const ent of fs.readdirSync(oldRecords, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === 'draft_files' || ent.name.startsWith('.')) continue;
      const oldSub = path.join(oldRecords, ent.name);
      const oldRecJson = path.join(oldSub, 'record.json');
      if (!fs.existsSync(oldRecJson)) continue;

      const dstSub = path.join(curRecords, ent.name);
      if (!fs.existsSync(dstSub)) {
        fs.cpSync(oldSub, dstSub, { recursive: true, force: false, errorOnExist: false });
        migratedRecordIds.push(ent.name);
        touchedThisSource = true;
      }

      if (!indexById.has(ent.name)) {
        const oldMeta = oldIndexById.get(ent.name);
        if (oldMeta) {
          indexById.set(ent.name, oldMeta);
        } else {
          const rec = readJsonSafe(oldRecJson);
          indexById.set(ent.name, summarizeRecordFallback(ent.name, rec));
        }
        indexDirty = true;
        touchedThisSource = true;
      }
    }

    // 2) 仅当当前目录尚无 draft.json 时，安全补齐旧草稿及其 draft_files 缓存
    const oldDraftPath = path.join(oldRecords, 'draft.json');
    const curDraftPath = path.join(curRecords, 'draft.json');
    if (!migratedDraft && !fs.existsSync(curDraftPath) && fs.existsSync(oldDraftPath)) {
      fs.copyFileSync(oldDraftPath, curDraftPath);
      const oldDraftFiles = path.join(oldRecords, 'draft_files');
      const curDraftFiles = path.join(curRecords, 'draft_files');
      if (fs.existsSync(oldDraftFiles)) {
        fs.cpSync(oldDraftFiles, curDraftFiles, { recursive: true, force: false, errorOnExist: false });
      }
      migratedDraft = true;
      touchedThisSource = true;
    }

    if (touchedThisSource) sources.push(oldDir);
  }

  if (indexDirty) {
    const merged = [...indexById.values()].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    writeJsonAtomic(curIndexPath, merged);
  }

  writeJsonAtomic(markerPath, {
    version: 2,
    migratedRecordIds,
    migratedDraft,
    sources,
    at: new Date().toISOString(),
  });

  return { skipped: false, migratedRecordIds, migratedDraft, sources };
}

module.exports = {
  LEGACY_USERDATA_NAMES,
  MIGRATION_MARKER,
  migrateLegacyRecords,
};
