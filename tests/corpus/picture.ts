/** Turns a drawn page into a scan, a phone photo or a bad copy. The noise comes from a fixed seed, so every run gives the same picture. */
import { createCanvas, ImageData, PDFDocument, type Canvas, type SKRSContext2D } from '@napi-rs/canvas'
import { paint, type Page } from './sheet'

export function render(page: Page, dpi: number, paper = '#ffffff'): Canvas {
  const k = dpi / 72
  const canvas = createCanvas(Math.round(page.w * k), Math.round(page.h * k))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(k, k)
  paint(ctx, page)
  return canvas
}

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function eachPixel(canvas: Canvas, change: (value: number, x: number, y: number) => number): Canvas {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  const image = ctx.getImageData(0, 0, width, height)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) for (let c = 0; c < 3; c++) image.data[i + c] = change(image.data[i + c], x, y)
  ctx.putImageData(image, 0, 0)
  return canvas
}

export function turn(source: Canvas, degrees: number, background = '#fbfbf9'): Canvas {
  const quarter = degrees % 180 === 90 || degrees % 180 === -90
  const out = quarter ? createCanvas(source.height, source.width) : createCanvas(source.width, source.height)
  const ctx = out.getContext('2d')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate((degrees * Math.PI) / 180)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  return out
}

export function soften(source: Canvas, pixels: number): Canvas {
  const out = createCanvas(source.width, source.height)
  const ctx = out.getContext('2d')
  ctx.filter = `blur(${pixels}px)`
  ctx.drawImage(source, 0, 0)
  return out
}

/** An office scanner: a little crooked, a little grey, a little noisy. `contrast` below 1 fades the print. */
export function scan(page: Page, { dpi = 200, angle = 0.6, noise = 8, contrast = 1, seed = 1, paper = '#ffffff' } = {}): Canvas {
  const next = random(seed)
  return eachPixel(turn(render(page, dpi, paper), angle), (v) => 246 - (255 - v) * 0.86 * contrast + (next() - 0.5) * noise)
}

/** A fax: black or white, nothing between. */
export const fax = (page: Page, dpi = 110) => eachPixel(turn(render(page, dpi), 0.3), (v) => (v < 160 ? 0 : 255))

function solve(m: number[][]): number[] {
  const n = m.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    ;[m[c], m[p]] = [m[p], m[c]]
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = m[r][c] / m[c][c]
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** A phone photo: paper on a dark desk, seen at an angle, unevenly lit. Corners go clockwise from the top left, as fractions. */
export function photo(page: Page, corners: [number, number][], { blur = 0.8, dim = 0.32, seed = 2 } = {}): Canvas {
  const paper = render(page, 230), [w, h] = [2000, 2700], next = random(seed)
  const from = paper.getContext('2d').getImageData(0, 0, paper.width, paper.height)
  const to = [[0, 0], [paper.width, 0], [paper.width, paper.height], [0, paper.height]]
  const rows = corners.flatMap(([cx, cy], i) => {
    const [x, y, [u, v]] = [cx * w, cy * h, to[i]]
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]
  })
  const [a, b, c, d, e, f, g, i] = solve(rows)
  const image = new ImageData(w, h)
  for (let y = 0, at = 0; y < h; y++) for (let x = 0; x < w; x++, at += 4) {
    const k = g * x + i * y + 1, u = Math.round((a * x + b * y + c) / k), v = Math.round((d * x + e * y + f) / k)
    const on = u >= 0 && v >= 0 && u < paper.width && v < paper.height
    const light = 1.02 - dim * (x / w) * (0.4 + (0.6 * y) / h) - (0.1 * y) / h, grain = (next() - 0.5) * 12
    const desk = [92, 66, 46], warm = [0.95, 0.93, 0.88]
    for (let n = 0; n < 3; n++) image.data[at + n] = (on ? from.data[(v * paper.width + u) * 4 + n] * warm[n] : desk[n]) * light + grain
    image.data[at + 3] = 255
  }
  const out = createCanvas(w, h)
  out.getContext('2d').putImageData(image, 0, 0)
  return blur ? soften(out, blur) : out
}

export const jpg = (canvas: Canvas, quality = 82) => new Uint8Array(canvas.toBuffer('image/jpeg', quality))
export const png = (canvas: Canvas) => new Uint8Array(canvas.toBuffer('image/png'))
export const webp = (canvas: Canvas) => new Uint8Array(canvas.toBuffer('image/webp', 85))

/** A PDF whose pages are pictures, which is what most scanners produce. `digital` pages keep their text. */
export function picturePdf(pages: (Canvas | Page)[], footer = ''): Uint8Array {
  const pdf = new PDFDocument({ title: 'Scan' })
  for (const p of pages) {
    const ctx = pdf.beginPage(595, 842) as unknown as SKRSContext2D
    if ('ops' in p) paint(ctx, p)
    else ctx.drawImage(p, 0, 0, 595, 842)
    if (footer) paint(ctx, { w: 595, h: 842, ops: [{ k: 'text', x: 297, y: 834, s: footer, size: 7, bold: false, align: 'center', color: '#555' }] })
    pdf.endPage()
  }
  return new Uint8Array(pdf.close())
}
