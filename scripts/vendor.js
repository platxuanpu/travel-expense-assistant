// 把 OCR / PDF 解析所需的运行时文件复制到 src/vendor，保证离线单机运行
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const vendor = path.join(root, 'src', 'vendor');
const mk = (d) => fs.mkdirSync(d, { recursive: true });

function copyDirRecursive(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) {
    throw new Error(`必需的目录缺失: ${srcDir}`);
  }
  mk(dstDir);
  let count = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      count += copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      count++;
    }
  }
  return count;
}

mk(path.join(vendor, 'tesseract'));
mk(path.join(vendor, 'pdfjs'));

const copies = [
  ['node_modules/tesseract.js/dist/tesseract.min.js', 'tesseract/tesseract.min.js'],
  ['node_modules/tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract/tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm', 'tesseract/tesseract-core-simd-lstm.wasm'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract/tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract/tesseract-core-lstm.wasm'],
  ['node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz', 'tesseract/chi_sim.traineddata.gz'],
  ['node_modules/pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  ['node_modules/fflate/umd/index.js', 'fflate.js'],
];

const missing = [];
for (const [src, dst] of copies) {
  const srcPath = path.join(root, src);
  const dstPath = path.join(vendor, dst);
  if (!fs.existsSync(srcPath)) {
    missing.push(src);
    console.error('ERROR: required vendor source not found:', src);
    continue;
  }
  fs.copyFileSync(srcPath, dstPath);
  console.log('vendored', dst);
}

// 关键：同步 pdf.js CMap 与标准字体，确保铁路电子发票等 CID 中文字体完整提取与渲染
const cmapCount = copyDirRecursive(
  path.join(root, 'node_modules/pdfjs-dist/cmaps'),
  path.join(vendor, 'pdfjs/cmaps')
);
console.log(`vendored pdfjs/cmaps (${cmapCount} files)`);

const fontCount = copyDirRecursive(
  path.join(root, 'node_modules/pdfjs-dist/standard_fonts'),
  path.join(vendor, 'pdfjs/standard_fonts')
);
console.log(`vendored pdfjs/standard_fonts (${fontCount} files)`);

// 完整性校验
const criticalChecks = [
  'pdfjs/pdf.min.mjs',
  'pdfjs/pdf.worker.min.mjs',
  'pdfjs/cmaps/Adobe-GB1-UCS2.bcmap',
  'pdfjs/cmaps/UniGB-UTF16-H.bcmap',
  'tesseract/tesseract.min.js',
  'tesseract/chi_sim.traineddata.gz',
  'fflate.js',
];

for (const rel of criticalChecks) {
  if (!fs.existsSync(path.join(vendor, rel))) {
    missing.push(`src/vendor/${rel}`);
  }
}

if (missing.length > 0) {
  console.error('Vendor verification failed. Missing:', missing.join(', '));
  process.exit(1);
}

console.log('All vendor assets verified successfully.');
