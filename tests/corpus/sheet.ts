/**
 * Draws an invoice from known facts, in many styles. Nothing here uses the reader, so what is printed is known independently of what gets read.
 * The same drawing can become a digital PDF, a scan or a phone photo.
 */
import { createCanvas, GlobalFonts, PDFDocument, type SKRSContext2D } from '@napi-rs/canvas'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'

const fonts = resolve(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts')
GlobalFonts.registerFromPath(resolve(fonts, 'LiberationSans-Regular.ttf'), 'Sheet')
GlobalFonts.registerFromPath(resolve(fonts, 'LiberationSans-Bold.ttf'), 'SheetBold')

export interface Line {
  po?: string
  code?: string
  item: string
  /** The PO line this really is, by its description. Null when it is on no PO. Defaults to `item`. */
  is?: string | null
  hsn?: string
  qty: number
  unit: string
  price: number
  disc?: number // percent
  sub?: string[] // small print under the item
  amount?: number // only when the invoice prints a wrong one
  cells?: Record<string, string> // what a column prints, when it is not the usual value
}
export interface Vendor {
  name: string
  gstin: string
  address: string
  account: string
  ifsc: string
}
type Pair = [string, string]
export interface Sums {
  goods: number
  taxable: number
  tax: number
  total: number
}
export interface Doc {
  vendor: Vendor
  title: string
  number: string | null
  date: string | null // YYYY-MM-DD
  po: string[]
  lines: Line[]
  discount: number
  charges: [string, number][]
  taxRate: number
  taxKind: 'split' | 'igst'
  // How it is printed
  head: 'right' | 'grid' | 'row' | 'left'
  meta: Pair[]
  /** The vendor's name as printed at the top, when it is not exactly the one on our record. */
  letterhead?: string
  vendorRows: string[]
  vendorLast: boolean
  buyerTitle: string
  buyerRows: string[]
  before: string[]
  cols: string
  heads: Record<string, string>
  /** A heading above several columns, such as "CGST" above "Rate" and "Amount". */
  groups: [string, string[]][]
  valign: 'top' | 'middle' | 'bottom'
  itemWidth: number // wrap item names at this width, 0 for the full column
  money: (n: number) => string
  rate: (n: number) => string
  qty: (n: number) => string
  poHeadings: boolean
  inTable: Pair[]
  totals: Pair[]
  beside: string[]
  notes: string[]
  bank: string[]
  extra: string[][] // a second small table under the totals
  page2: string[]
  breakAfter: number // page break after this many lines
  carried: boolean
  hidden: string[] // white text on white, invisible to a person
  scale: number
  wide: boolean
  runs: 'text' | 'words' | 'letters'
  darkHead: boolean
  stamp: string
  /** What a careful person would read. Filled in from the facts above unless a case says otherwise. */
  truth: { total: number | null; tax: number; account: string | null; ifsc: string | null; po: string[] }
}

type Op =
  | { k: 'text'; x: number; y: number; s: string; size: number; bold: boolean; align: 'left' | 'right' | 'center'; color: string }
  | { k: 'line'; x0: number; y0: number; x1: number; y1: number; color: string }
  | { k: 'fill'; x: number; y: number; w: number; h: number; color: string }
  | { k: 'stamp'; x: number; y: number; s: string }
export interface Page {
  w: number
  h: number
  ops: Op[]
}

const measure = createCanvas(10, 10).getContext('2d')
const font = (size: number, bold: boolean) => `${size}px ${bold ? 'SheetBold' : 'Sheet'}`
const widthOf = (s: string, size: number, bold = false) => ((measure.font = font(size, bold)), measure.measureText(s).width)

function wrap(text: string, width: number, size: number): string[] {
  const out: string[] = []
  for (const word of text.split(' ')) {
    const last = out.at(-1)
    if (last !== undefined && widthOf(`${last} ${word}`, size) <= width) out[out.length - 1] = `${last} ${word}`
    else out.push(word)
  }
  return out
}

/** Default heading, width and alignment of each column. `item` takes whatever is left. */
const COLS: Record<string, [string, number, 'left' | 'right']> = {
  sr: ['Sr', 24, 'left'], po: ['PO Number', 78, 'left'], code: ['Item Code', 70, 'left'], item: ['Description', 0, 'left'], hsn: ['HSN/SAC', 58, 'left'],
  qty: ['Qty', 42, 'right'], unit: ['Unit', 34, 'left'], qtyunit: ['Quantity', 58, 'right'], rate: ['Rate', 68, 'right'], per: ['per', 28, 'left'],
  disc: ['Disc %', 44, 'right'], taxable: ['Taxable Value', 74, 'right'], gstp: ['GST %', 40, 'right'], gsta: ['GST Amt', 62, 'right'],
  cgstp: ['CGST %', 44, 'right'], cgsta: ['CGST', 56, 'right'], sgstp: ['SGST %', 44, 'right'], sgsta: ['SGST', 56, 'right'], amount: ['Amount', 82, 'right'], gross: ['Total', 78, 'right'],
  mrp: ['MRP', 62, 'right'], list: ['List Price', 62, 'right'], incl: ['Rate (Incl. of Tax)', 82, 'right'], shipped: ['Shipped', 46, 'right'], discamt: ['Discount', 56, 'right'], none: ['Cess', 40, 'right'], gstboth: ['GST', 92, 'right'],
}
export const amountOf = (l: Line) => l.amount ?? Math.round(l.qty * l.price * (100 - (l.disc ?? 0))) / 100

export function draw(d: Doc): Page[] {
  const W = d.wide ? 842 : 595, H = d.wide ? 595 : 842, L = 36, R = W - 36
  const pages: Page[] = [{ w: W, h: H, ops: [] }]
  const s = d.scale
  let y = 44
  const ops = () => pages.at(-1)!.ops
  const text = (x: number, at: number, value: string, size = 9, o: { bold?: boolean; align?: 'left' | 'right' | 'center'; color?: string } = {}) => {
    const base = { k: 'text' as const, y: at, size: size * s, bold: !!o.bold, color: o.color ?? '#111' }
    if (d.runs === 'text') return void ops().push({ ...base, x, s: value, align: o.align ?? 'left' })
    // Some programs place every word, or every letter, on its own.
    const w = widthOf(value, size * s, !!o.bold)
    let left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x
    for (const part of value.match(d.runs === 'words' ? /\S+|\s+/g : /[\s\S]/g) ?? []) {
      if (part.trim()) ops().push({ ...base, x: left, s: part, align: 'left' })
      left += widthOf(part, size * s, !!o.bold)
    }
  }
  const line = (at: number, x0 = L, x1 = R, color = '#777') => ops().push({ k: 'line', x0, y0: at, x1, y1: at, color })
  const block = (x: number, rows: string[], size = 9, align: 'left' | 'right' = 'left') => {
    for (const row of rows) {
      text(x, y, row.replace(/^\*/, ''), size, { bold: row.startsWith('*'), align })
      y += (size + 4) * s
    }
  }
  const room = (need: number) => {
    if (y + need < H - 40) return
    pages.push({ w: W, h: H, ops: [] })
    y = 50
  }

  // Header
  const top = y
  const vendorBlock = () => {
    text(L, y, d.letterhead ?? d.vendor.name, 15, { bold: true })
    y += 16 * s
    block(L, d.vendorRows)
  }
  const buyerBlock = () => block(L, [`*${d.buyerTitle}`, ...d.buyerRows])
  if (!d.vendorLast) vendorBlock()
  let low = y
  y = top
  text(R, y, d.title, 13, { bold: true, align: 'right' })
  y += 18 * s
  if (d.head === 'right') block(R, d.meta.map(([a, b]) => `${a} ${b}`.trim()), 9.5, 'right')
  if (d.head === 'grid') {
    // Boxes with a small label and the value underneath, two across.
    const x0 = W / 2 + 20, half = (R - x0) / 2
    d.meta.forEach(([a, b], i) => {
      const x = x0 + (i % 2) * half
      text(x + 3, y, a, 8)
      text(x + 3, y + 11 * s, b, 9, { bold: true })
      if (i % 2 || i === d.meta.length - 1) {
        y += 26 * s
        line(y - 11 * s, x0, R)
      }
    })
  }
  low = y = Math.max(low, y) + 8
  if (d.head === 'left') block(L, d.meta.map(([a, b]) => `${a} ${b}`.trim()), 10)
  if (d.head === 'row') {
    const step = (R - L) / d.meta.length
    d.meta.forEach(([a, b], i) => {
      text(L + i * step, y, a, 8.5)
      text(L + i * step, y + 14 * s, b, 10, { bold: true })
    })
    y += 32 * s
  }
  y += 6
  buyerBlock()
  y += 4
  block(L, d.before)
  y += 12

  // Table
  const keys = d.cols.split(',')
  const fixed = keys.reduce((n, k) => n + COLS[k][1] * s, 0)
  let at = L
  const place = keys.map((k) => {
    const width = k === 'item' ? R - L - fixed : COLS[k][1] * s
    const cell = { k, x: COLS[k][2] === 'right' ? at + width - 4 : at + 2, align: COLS[k][2], width }
    at += width
    return cell
  })
  const headRow = () => {
    for (const [title, under] of d.groups) {
      const cols = place.filter((c) => under.includes(c.k)), x0 = cols[0].align === 'right' ? cols[0].x - cols[0].width : cols[0].x
      text((x0 + cols.at(-1)!.x + (cols.at(-1)!.align === 'left' ? cols.at(-1)!.width : 0)) / 2, y, title, 8.5, { bold: true, align: 'center' })
    }
    if (d.groups.length) y += 10 * s
    const heads = place.map((c) => (d.heads[c.k] ?? COLS[c.k][0]).split('\n'))
    const tall = Math.max(...heads.map((h) => h.length))
    if (d.darkHead) ops().push({ k: 'fill', x: L, y: y - 11 * s, w: R - L, h: 15 * s, color: '#1f3b57' })
    heads.forEach((h, i) => h.forEach((t, n) => text(place[i].x, y + n * 10 * s, t, 8.5, { bold: true, align: place[i].align, color: d.darkHead ? '#fff' : '#111' })))
    y += (tall - 1) * 10 * s + 6 * s
    line(y)
    y += 14 * s
  }
  headRow()
  let heading = '', running = 0
  d.lines.forEach((l, i) => {
    if (d.breakAfter && i === d.breakAfter) {
      if (d.carried) {
        text(place.find((c) => c.k === 'item')!.x, y, 'Carried forward', 9)
        text(R - 4, y, d.money(running), 9, { align: 'right' })
      }
      text(W / 2, H - 24, 'Page 1 of 2', 8, { align: 'center' })
      pages.push({ w: W, h: H, ops: [] })
      y = 50
      headRow()
      if (d.carried) {
        text(place.find((c) => c.k === 'item')!.x, y, 'Brought forward', 9)
        text(R - 4, y, d.money(running), 9, { align: 'right' })
        y += 16
      }
    }
    if (d.poHeadings && l.po && l.po !== heading) {
      text(L, y, `Against Purchase Order ${l.po}`, 9, { bold: true })
      heading = l.po
      y += 16 * s
    }
    const amount = amountOf(l), tax = Math.round(amount * d.taxRate) / 100
    running += amount
    const values: Record<string, string> = {
      sr: String(i + 1), po: l.po ?? '', code: l.code ?? '', item: '', hsn: l.hsn ?? '', qty: d.qty(l.qty), unit: l.unit, qtyunit: `${d.qty(l.qty)} ${l.unit}`.trim(), rate: d.rate(l.price), per: l.unit,
      disc: `${l.disc ?? 0}%`, taxable: d.money(amount), gstp: `${d.taxRate}%`, gsta: d.money(tax), cgstp: `${d.taxRate / 2}%`, cgsta: d.money(tax / 2), sgstp: `${d.taxRate / 2}%`, sgsta: d.money(tax / 2),
      amount: d.money(amount), gross: d.money(amount + tax),
      mrp: d.rate(l.price * 1.25), list: d.rate(l.price * 1.25), incl: d.rate(l.price * (1 + d.taxRate / 100)), shipped: `${d.qty(l.qty)} ${l.unit}`, discamt: d.money(l.qty * l.price - amount), none: d.money(0), gstboth: `${d.money(tax)} (${d.taxRate}%)`, ...l.cells,
    }
    const itemCell = place.find((c) => c.k === 'item')!
    const rows = wrap(l.item, (d.itemWidth || itemCell.width) - 6, 9 * s)
    const step = 11 * s
    const numbersAt = y + (d.valign === 'top' ? 0 : ((rows.length - 1) * step) / (d.valign === 'middle' ? 2 : 1))
    rows.forEach((row, n) => text(itemCell.x, y + n * step, row, 9))
    for (const c of place) if (c.k !== 'item' && values[c.k]) text(c.x, numbersAt, values[c.k], 9, { align: c.align })
    y += rows.length * step
    for (const row of l.sub ?? []) {
      text(itemCell.x, y, row, 7.5, { color: '#444' })
      y += 10 * s
    }
    y += 6 * s
  })
  for (const [a, b] of d.inTable) {
    text(place.find((c) => c.k === 'item')!.x + 60, y, a, 9)
    text(R - 4, y, b, 9, { align: 'right' })
    y += 14 * s
  }
  line(y - 6 * s)
  y += 8 * s

  // Totals, with anything that sits beside them
  room(d.totals.length * 16)
  const start = y
  for (const [a, b] of d.totals) {
    const bold = /total|payable|due/i.test(a) && !/sub/i.test(a)
    text(W * 0.58, y, a, 9.5, { bold })
    text(R - 4, y, b, 9.5, { bold, align: 'right' })
    y += 16 * s
  }
  const end = y
  y = start
  for (const row of d.beside) {
    text(L, y, row, 9)
    y += 16 * s
  }
  y = Math.max(y, end) + 8
  room(d.notes.length * 14)
  block(L, d.notes, 8.5)
  y += 6
  for (const row of d.extra) {
    row.forEach((cell, i) => text(i ? L + 90 + i * 80 : L, y, cell, 8, { align: i ? 'right' : 'left' }))
    y += 13 * s
  }
  room(d.bank.length * 14 + 40)
  y += 8
  block(L, d.bank)
  for (const row of d.hidden) {
    text(L, 20, row, 7, { color: '#fff' })
  }
  if (d.vendorLast) {
    y += 14
    text(L, y, `For ${d.vendor.name}`, 9, { bold: true })
    y += 14 * s
    block(L, d.vendorRows)
  }
  if (d.stamp) ops().push({ k: 'stamp', x: W * 0.62, y: start + 10, s: d.stamp })
  if (d.page2.length) {
    pages.push({ w: W, h: H, ops: [] })
    y = 50
    block(L, d.page2)
  }
  return pages
}

export function paint(ctx: SKRSContext2D, page: Page) {
  for (const o of page.ops) {
    if (o.k === 'text') {
      ctx.font = font(o.size, o.bold)
      ctx.fillStyle = o.color
      ctx.textAlign = o.align
      ctx.fillText(o.s, o.x, o.y)
    } else if (o.k === 'line') {
      ctx.strokeStyle = o.color
      ctx.lineWidth = 0.6
      ctx.beginPath()
      ctx.moveTo(o.x0, o.y0)
      ctx.lineTo(o.x1, o.y1)
      ctx.stroke()
    } else if (o.k === 'fill') {
      ctx.fillStyle = o.color
      ctx.fillRect(o.x, o.y, o.w, o.h)
    } else {
      ctx.save()
      ctx.translate(o.x, o.y)
      ctx.rotate(-0.25)
      ctx.globalAlpha = 0.45
      ctx.strokeStyle = ctx.fillStyle = '#2a3fa8'
      ctx.lineWidth = 2
      ctx.strokeRect(-55, -22, 130, 40)
      ctx.font = font(15, true)
      ctx.textAlign = 'center'
      ctx.fillText(o.s, 10, 4)
      ctx.restore()
    }
  }
}

export function toPdf(pages: Page[]): Uint8Array {
  const pdf = new PDFDocument({ title: 'Invoice' })
  for (const p of pages) {
    paint(pdf.beginPage(p.w, p.h) as unknown as SKRSContext2D, p)
    pdf.endPage()
  }
  return new Uint8Array(pdf.close())
}
