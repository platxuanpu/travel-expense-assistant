// 跨平台自动化测试入口（解决 Windows cmd.exe 不展开 test/*.test.mjs glob 的问题）
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const testDir = path.join(__dirname, '..', 'test');
const files = fs
  .readdirSync(testDir)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => path.join(testDir, f));

if (!files.length) {
  console.error('No *.test.mjs files found in test/');
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(res.status === null ? 1 : res.status);
