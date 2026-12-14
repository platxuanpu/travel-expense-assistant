// 把 OCR / PDF 解析所需的运行时文件复制到 src/vendor，保证离线单机运行
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const vendor = path.join(root, 'src', 'vendor');
const mk = (d) => fs.mkdirSync(d, { recursive: true });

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
];

for (const [src, dst] of copies) {
  fs.copyFileSync(path.join(root, src), path.join(vendor, dst));
  console.log('vendored', dst);
}
