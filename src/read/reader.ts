/** From an uploaded file to invoice fields. Digital PDFs give their text directly. Scans and photos go through OCR. */
import type * as PdfJs from 'pdfjs-dist'
import { MAX_PAGES } from '../config'
import { evenLight, findPaper, straighten, toGray, toRgba, type Gray } from './image'
import { parseInvoice } from './parse'
import { READER_VERSION, ReadFailed, type PageWords, type Reading } from './types'

/** The few things that differ between a browser and the test runner. */
export interface Platform {
  pdfjs: Pick<typeof PdfJs, 'getDocument'>
  pdfOptions: object
  createCanvas(width: number, height: number): HTMLCanvasElement
  decodeImage(bytes: Uint8Array, type: string): Promise<{ data: Uint8ClampedArray; width: number; height: number }>
  ocr(canvas: HTMLCanvasElement): Promise<PageWords['words']>
}

export type Progress = (message: string) => void

export async function readFile(bytes: Uint8Array, type: string, platform: Platform, progress: Progress = () => {}): Promise<Reading> {
  if (type === 'application/pdf') return readPdf(bytes, platform, progress)
  let image
  try {
    image = await platform.decodeImage(bytes, type)
  } catch {
    throw new ReadFailed('The picture is damaged and cannot be opened.')
  }
  const { words, notes, corners } = await readPicture(toGray(image), platform, progress)
  return { version: READER_VERSION, invoice: parseInvoice([words]), method: 'OCR', notes, corners: [corners] }
}

export async function openPdf(bytes: Uint8Array, platform: Pick<Platform, 'pdfjs' | 'pdfOptions'>): Promise<PdfJs.PDFDocumentProxy> {
  try {
    // PDF.js takes ownership of the bytes it is given, so hand it a copy.
    return await platform.pdfjs.getDocument({ data: bytes.slice(), ...platform.pdfOptions }).promise
  } catch (e) {
    throw new ReadFailed((e as Error).name === 'PasswordException' ? 'The PDF is password-protected.' : 'The PDF is damaged and cannot be opened.')
  }
}

async function readPdf(bytes: Uint8Array, platform: Platform, progress: Progress): Promise<Reading> {
  const pdf = await openPdf(bytes, platform)
  try {
    if (pdf.numPages > MAX_PAGES) throw new ReadFailed(`The PDF has ${pdf.numPages} pages. The limit is ${MAX_PAGES}.`)
    const pages: PageWords[] = []
    const corners: Reading['corners'] = []
    let scanned = 0
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const digital = await pdfWords(page)
      if (digital.words.length >= 10) {
        pages.push(digital)
        corners.push(null)
        continue
      }
      scanned++
      progress(`Page ${n} is a scan. Running OCR`)
      const viewport = page.getViewport({ scale: 200 / 72 })
      const canvas = platform.createCanvas(Math.round(viewport.width), Math.round(viewport.height))
      await page.render({ canvas, viewport }).promise
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      const picture = await readPicture(toGray(pixels), platform, progress)
      pages.push(picture.words)
      corners.push(picture.corners)
    }
    return {
      version: READER_VERSION,
      invoice: parseInvoice(pages),
      method: scanned ? 'OCR' : 'PDF_TEXT',
      corners,
      notes: scanned ? ['Scanned PDF, read with OCR'] : ['Digital PDF, text read directly'],
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
}

/** PDF.js returns runs of text. Split them into words and share the width out by letter count. */
async function pdfWords(page: PdfJs.PDFPageProxy): Promise<PageWords> {
  const { width, height } = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const words: PageWords['words'] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue
    const size = Math.hypot(item.transform[2], item.transform[3])
    const each = item.width / item.str.length
    // A symbol that is missing from the PDF's font, often ₹, comes out as a control character, which the database refuses.
    for (const m of item.str.matchAll(/[^\s\p{Cc}\uFFFD]+/gu)) {
      const x0 = item.transform[4] + m.index * each
      const base = height - item.transform[5]
      words.push({ text: m[0], x0, x1: x0 + m[0].length * each, y0: base - size * 0.75, y1: base + size * 0.2, confidence: 100 })
    }
  }
  return { width, height, words }
}

const TARGET_WIDTH = 2000 // about 240 dots per inch for A4. At 1700, small print such as the tax number was sometimes misread

async function readPicture(original: Gray, platform: Platform, progress: Progress): Promise<{ words: PageWords; notes: string[]; corners: Reading['corners'][number] }> {
  let image = original
  const notes: string[] = []
  const corners = findPaper(image)
  if (corners) {
    progress('Straightening the photo')
    image = straighten(image, corners)
    notes.push('Photo: found the page and straightened it')
  } else notes.push('Image: the page already fills the picture')
  image = evenLight(image)
  notes.push('Evened out the lighting, then read the text with OCR')

  progress('Reading the text with OCR')
  const small = platform.createCanvas(image.width, image.height)
  const ctx = small.getContext('2d')!
  const pixels = ctx.createImageData(image.width, image.height)
  pixels.data.set(toRgba(image))
  ctx.putImageData(pixels, 0, 0)
  const scale = TARGET_WIDTH / image.width
  const canvas = platform.createCanvas(TARGET_WIDTH, Math.round(image.height * scale))
  canvas.getContext('2d')!.drawImage(small, 0, 0, canvas.width, canvas.height)
  const words = await platform.ocr(canvas)
  if (words.length < 10) throw new ReadFailed('No readable text was found in this picture. Try a sharper photo, straight on and in good light.')
  return { words: { width: canvas.width, height: canvas.height, words }, notes, corners: corners && corners.map(([x, y]) => [x / original.width, y / original.height]) }
}
