/** Runs the real reader in Node: same PDF.js, same Tesseract, same code. Only the canvas comes from another library. */
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { makeOcr } from '../src/read/ocr'
import type { Platform } from '../src/read/reader'

const require = createRequire(import.meta.url)
const ocr = makeOcr({ langPath: resolve(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int'), gzip: true, cacheMethod: 'none' })
export const closeOcr = () => ocr.close()

export const nodePlatform: Platform = {
  pdfjs: pdfjs as unknown as Platform['pdfjs'],
  pdfOptions: { verbosity: 0 },
  createCanvas: (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement,
  async decodeImage(bytes) {
    const image = await loadImage(Buffer.from(bytes))
    const canvas = createCanvas(image.width, image.height)
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.getContext('2d').getImageData(0, 0, image.width, image.height) as unknown as ImageData
  },
  ocr: (canvas) => ocr.read((canvas as unknown as { toBuffer(t: string): Buffer }).toBuffer('image/png')),
}

export const sample = (name: string) => new Uint8Array(readFileSync(resolve(import.meta.dirname, '../public/samples', name)))
export const typeOf = (name: string) => (name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg')
