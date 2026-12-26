// ============================================================
// 递归文件夹拖拽收集器（支持多层子目录，跳过隐藏与系统垃圾文件，上限 200 防卡死）
// ============================================================

const MAX_DROP_FILES = 200;

function readEntryFile(entry) {
  return new Promise((resolve) => {
    try {
      entry.file((f) => resolve(f), () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

function readAllDirEntries(dirEntry) {
  return new Promise((resolve) => {
    const reader = dirEntry.createReader();
    const acc = [];
    const step = () => {
      try {
        reader.readEntries(
          (batch) => {
            if (!batch || !batch.length) {
              resolve(acc);
              return;
            }
            acc.push(...batch);
            step();
          },
          () => resolve(acc)
        );
      } catch {
        resolve(acc);
      }
    };
    step();
  });
}

async function walkEntry(entry, relDir, out, stats) {
  if (!entry || out.length >= MAX_DROP_FILES) {
    if (out.length >= MAX_DROP_FILES) stats.truncated = true;
    return;
  }
  const name = entry.name || '';
  if (!name || name.startsWith('.') || name === '__MACOSX' || name === 'Thumbs.db') return;

  if (entry.isFile) {
    const f = await readEntryFile(entry);
    if (f) {
      if (relDir) f._fromDir = relDir;
      out.push(f);
    }
    return;
  }
  if (entry.isDirectory) {
    stats.hasFolder = true;
    const children = await readAllDirEntries(entry);
    const nextDir = relDir ? `${relDir}/${name}` : name;
    for (const child of children) {
      if (out.length >= MAX_DROP_FILES) {
        stats.truncated = true;
        break;
      }
      await walkEntry(child, nextDir, out, stats);
    }
  }
}

/**
 * 收集拖拽事件中的全部文件（支持文件 + 文件夹混拖，自动递归展开子目录）
 * 返回：{ files: File[], hasFolder: boolean, truncated: boolean }
 */
export async function collectDroppedEntries(dataTransfer) {
  const out = [];
  const stats = { hasFolder: false, truncated: false };
  if (!dataTransfer) return { files: out, ...stats };

  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((it) => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length) {
    for (const ent of entries) {
      await walkEntry(ent, '', out, stats);
    }
    if (out.length || stats.hasFolder) {
      return { files: out, ...stats };
    }
  }

  // 回退：直接使用 dataTransfer.files
  for (const f of Array.from(dataTransfer.files || [])) {
    if (out.length >= MAX_DROP_FILES) {
      stats.truncated = true;
      break;
    }
    if (f && f.name && !f.name.startsWith('.')) out.push(f);
  }
  return { files: out, ...stats };
}
