/** Copies the OCR engine, its language data and the PDF fonts next to the page, so nothing loads from another website. */
import { cpSync, mkdirSync } from 'node:fs'
const at = (p) => new URL(`../${p}`, import.meta.url)
for (const dir of ['public/ocr', 'public/pdf']) mkdirSync(at(dir), { recursive: true })
cpSync(at('node_modules/tesseract.js/dist/worker.min.js'), at('public/ocr/worker.min.js'))
for (const kind of ['', '-simd', '-relaxedsimd']) cpSync(at(`node_modules/tesseract.js-core/tesseract-core${kind}-lstm.wasm.js`), at(`public/ocr/tesseract-core${kind}-lstm.wasm.js`))
cpSync(at('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), at('public/ocr/eng.traineddata.gz'))
for (const dir of ['standard_fonts', 'cmaps', 'wasm']) cpSync(at(`node_modules/pdfjs-dist/${dir}`), at(`public/pdf/${dir}`), { recursive: true })
