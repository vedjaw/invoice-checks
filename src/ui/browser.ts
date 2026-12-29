/** The browser side of the reader: PDF.js and Tesseract, both loaded from this site and not from anywhere else. */
import type * as PdfJs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { makeOcr } from '../read/ocr'
import { openPdf, readFile, type Platform, type Progress } from '../read/reader'
import type { Reading } from '../read/types'

const here = (path: string) => new URL(path, document.baseURI).href
const pdfOptions = { standardFontDataUrl: here('pdf/standard_fonts/'), cMapUrl: here('pdf/cmaps/'), wasmUrl: here('pdf/wasm/') }

let pdfjs: Promise<typeof PdfJs> | null = null
const loadPdfJs = () =>
  (pdfjs ??= import('pdfjs-dist').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = workerUrl
    return lib
  }))

let ocr: Promise<ReturnType<typeof makeOcr>> | null = null
const loadOcr = () =>
  (ocr ??= import('../read/ocr').then((m) => m.makeOcr({ workerPath: here('ocr/worker.min.js'), corePath: here('ocr'), langPath: here('ocr'), gzip: true, workerBlobURL: false })))

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

const LONGEST_SIDE = 2800 // phone photos are larger than OCR needs

async function decodeImage(bytes: Uint8Array, type: string): Promise<ImageData> {
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), { imageOrientation: 'from-image' })
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = createCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export async function readInBrowser(bytes: Uint8Array, type: string, progress: Progress): Promise<Reading> {
  const platform: Platform = { pdfjs: await loadPdfJs(), pdfOptions, createCanvas, decodeImage, ocr: async (canvas) => (await loadOcr()).read(canvas) }
  return readFile(bytes, type, platform, progress)
}

/** Draws every page of a PDF as a picture, for the preview. */
export async function renderPdf(bytes: Uint8Array): Promise<HTMLCanvasElement[]> {
  const pdf = await openPdf(bytes, { pdfjs: await loadPdfJs(), pdfOptions })
  const pages: HTMLCanvasElement[] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const viewport = page.getViewport({ scale: 1.8 })
    const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
    await page.render({ canvas, viewport }).promise
    pages.push(canvas)
  }
  await pdf.loadingTask.destroy()
  return pages
}
