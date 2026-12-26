import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { migrateLegacyRecords, MIGRATION_MARKER } = require('../electron/migrate.js');

function mkTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tea-mig-test-'));
}

function writeJson(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf-8');
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

test('batch11.migrate: 新版已产生 draft.json 与新记录时，仍须增量补齐旧历史记录且绝不覆盖新数据', () => {
  const root = mkTempRoot();
  try {
    const oldDir = path.join(root, '黔东南理工差旅报销助手');
    const newDir = path.join(root, '出差报销助手');

    // 旧目录：2 条历史记录 + 1 条缺索引记录 + 1 条同名冲突记录 + 旧草稿
    writeJson(path.join(oldDir, 'records', 'rec_old_1', 'record.json'), {
      id: 'rec_old_1', title: '示例甲 · 贵阳', total: 1000, updatedAt: '2026-12-01T10:00:00Z',
      state: { travelers: '示例甲', start: '2026-12-01', files: [] },
    });
    fs.mkdirSync(path.join(oldDir, 'records', 'rec_old_1', 'files'), { recursive: true });
    fs.writeFileSync(path.join(oldDir, 'records', 'rec_old_1', 'files', 'f1_ticket.pdf'), 'OLD_PDF_BYTES');

    writeJson(path.join(oldDir, 'records', 'rec_no_idx', 'record.json'), {
      id: 'rec_no_idx', title: '示例乙 · 北京', total: 2400, reimbStatus: 'pending', updatedAt: '2026-12-05T10:00:00Z',
      state: {
        travelers: '示例乙',
        students: '学生甲',
        destination: '北京市',
        purpose: '参加学术年会',
        fundProject: '省级教改课题',
        start: '2026-12-05',
        end: '2026-12-07',
        files: [{ id: 'f2' }],
      },
    });

    writeJson(path.join(oldDir, 'records', 'rec_same', 'record.json'), {
      id: 'rec_same', title: '旧版本标题', total: 100, updatedAt: '2026-11-01T10:00:00Z',
    });

    writeJson(path.join(oldDir, 'records', 'index.json'), [
      { id: 'rec_old_1', title: '示例甲 · 贵阳', total: 1000, updatedAt: '2026-12-01T10:00:00Z' },
      { id: 'rec_same', title: '旧版本标题', total: 100, updatedAt: '2026-11-01T10:00:00Z' },
    ]);
    writeJson(path.join(oldDir, 'records', 'draft.json'), { savedAt: '2026-12-10', data: { state: { purpose: '旧草稿' } } });

    // 新目录：已产生新草稿、新记录与同名 rec_same
    writeJson(path.join(newDir, 'records', 'draft.json'), { savedAt: '2026-12-26', data: { state: { purpose: '新草稿' } } });
    writeJson(path.join(newDir, 'records', 'rec_new', 'record.json'), {
      id: 'rec_new', title: '示例丙 · 成都', total: 800, updatedAt: '2026-12-26T10:00:00Z',
    });
    writeJson(path.join(newDir, 'records', 'rec_same', 'record.json'), {
      id: 'rec_same', title: '新版本已修改标题', total: 150, updatedAt: '2026-12-25T10:00:00Z',
    });
    writeJson(path.join(newDir, 'records', 'index.json'), [
      { id: 'rec_new', title: '示例丙 · 成都', total: 800, updatedAt: '2026-12-26T10:00:00Z' },
      { id: 'rec_same', title: '新版本已修改标题', total: 150, updatedAt: '2026-12-25T10:00:00Z' },
    ]);

    const res = migrateLegacyRecords({ appDataDir: root, curUserDataDir: newDir });
    assert.equal(res.skipped, false);
    assert.deepEqual(res.migratedRecordIds.sort(), ['rec_no_idx', 'rec_old_1']);
    assert.equal(res.migratedDraft, false, '新目录已有草稿时绝不应覆盖');

    // 验证附件完整拷贝、新草稿未动、同名记录未覆盖、旧目录完好
    assert.equal(fs.readFileSync(path.join(newDir, 'records', 'rec_old_1', 'files', 'f1_ticket.pdf'), 'utf-8'), 'OLD_PDF_BYTES');
    assert.equal(readJson(path.join(newDir, 'records', 'draft.json')).data.state.purpose, '新草稿');
    assert.equal(readJson(path.join(newDir, 'records', 'rec_same', 'record.json')).title, '新版本已修改标题');
    assert.ok(fs.existsSync(path.join(oldDir, 'records', 'rec_old_1', 'record.json')), '绝不得删除旧目录');

    // 验证 index.json 含全部 4 条且按 updatedAt 降序，兜底重建记录含完整扩展字段
    const mergedIdx = readJson(path.join(newDir, 'records', 'index.json'));
    assert.deepEqual(mergedIdx.map((x) => x.id), ['rec_new', 'rec_same', 'rec_no_idx', 'rec_old_1']);
    assert.equal(mergedIdx.find((x) => x.id === 'rec_same').title, '新版本已修改标题');
    const noIdxMeta = mergedIdx.find((x) => x.id === 'rec_no_idx');
    assert.equal(noIdxMeta.travelers, '示例乙、学生甲');
    assert.equal(noIdxMeta.destination, '北京市');
    assert.equal(noIdxMeta.purpose, '参加学术年会');
    assert.equal(noIdxMeta.fundProject, '省级教改课题');
    assert.equal(noIdxMeta.reimbStatus, 'pending');
    assert.ok(fs.existsSync(path.join(newDir, MIGRATION_MARKER)));

    // 模拟用户清空 records 后再次启动：绝不得死灰复燃
    fs.rmSync(path.join(newDir, 'records'), { recursive: true, force: true });
    const res2 = migrateLegacyRecords({ appDataDir: root, curUserDataDir: newDir });
    assert.equal(res2.skipped, true);
    assert.equal(res2.reason, 'already-migrated');
    assert.ok(!fs.existsSync(path.join(newDir, 'records', 'rec_old_1')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('batch11.migrate: 全新安装空目录时同步迁移旧草稿与 draft_files 缓存', () => {
  const root = mkTempRoot();
  try {
    const oldDir = path.join(root, '黔东南理工差旅报销助手');
    const newDir = path.join(root, '出差报销助手');

    writeJson(path.join(oldDir, 'records', 'draft.json'), { savedAt: '2026-12-20', data: { state: { purpose: '未完草稿' } } });
    fs.mkdirSync(path.join(oldDir, 'records', 'draft_files'), { recursive: true });
    fs.writeFileSync(path.join(oldDir, 'records', 'draft_files', 'f1.bin'), 'RAW_BIN');

    const res = migrateLegacyRecords({ appDataDir: root, curUserDataDir: newDir });
    assert.equal(res.skipped, false);
    assert.equal(res.migratedDraft, true);
    assert.equal(readJson(path.join(newDir, 'records', 'draft.json')).data.state.purpose, '未完草稿');
    assert.equal(fs.readFileSync(path.join(newDir, 'records', 'draft_files', 'f1.bin'), 'utf-8'), 'RAW_BIN');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
