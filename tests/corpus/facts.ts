/** Turns "PO-2026-001, printed like this" into a full invoice. The facts come from the sample database, the look from the case. */
import { BUYER } from '../../src/config'
import { ORDERS, VENDORS } from '../../src/db/seed'
import { amountOf, type Doc, type Line, type Sums, type Vendor } from './sheet'

const ADDRESS: Record<string, string> = {
  'VEN-001': '41 Sample Street, Bengaluru, Karnataka', 'VEN-002': '12 Specimen Road, Coimbatore, Tamil Nadu', 'VEN-003': '5 Mock Bazaar, Ludhiana, Punjab',
  'VEN-004': '21 Dummy Estate, Jaipur, Rajasthan', 'VEN-005': '9 Fictional Harbour Road, Kochi, Kerala', 'VEN-006': '88 Placeholder Tech Park, Hyderabad, Telangana',
}
const HSN: [RegExp, string][] = [
  [/laptop/i, '84713010'], [/monitor/i, '85285200'], [/dock|mouse|keyboard|hub|webcam/i, '84716060'], [/chair/i, '94033010'], [/desk 140|pedestal|table/i, '94033090'], [/lamp/i, '94052100'],
  [/notebook/i, '48202000'], [/pen/i, '96081019'], [/file/i, '48203000'], [/helmet/i, '65061010'], [/gloves/i, '40151900'], [/aid/i, '30065000'], [/cleaner/i, '34029099'], [/wash/i, '34013011'],
  [/switch|access point/i, '85176290'], [/cable/i, '85444992'], [/headset/i, '85183000'],
]
const USED: Record<string, number> = { 'PO-2026-003': 5, 'PO-2026-008': 1, 'PO-2026-010': 60 }

export const vendor = (id: string): Vendor => {
  const v = VENDORS.find((x) => x[0] === id)!
  return { name: v[1], gstin: v[2], address: ADDRESS[id], account: v[5], ifsc: v[6] }
}
const full = (po: string) => (po.length === 3 ? `PO-2026-${po}` : po)

/** The lines of a PO, at the PO price and for everything still open. `change` adjusts each one. */
export function linesOf(po: string, change: Partial<Line> | ((l: Line, i: number) => Partial<Line>) = {}): Line[] {
  const order = ORDERS.find((o) => o.po === full(po))!
  return order.lines.map((l, i) => {
    const line: Line = { po: order.po, code: l.code, item: l.item, is: l.item, hsn: HSN.find(([re]) => re.test(l.item))?.[1] ?? '84733099', qty: (l.received ?? l.qty) - (USED[order.po] ?? 0), unit: l.unit ?? 'pcs', price: l.price }
    return { ...line, ...(typeof change === 'function' ? change(line, i) : change) }
  })
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const western = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const day = (iso: string | null) => (iso ? `${iso.slice(8)} ${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '')

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
export function inWords(n: number): string {
  const small = (x: number): string => (x < 20 ? ONES[x] : `${TENS[Math.floor(x / 10)]} ${ONES[x % 10]}`.trim())
  const parts: string[] = []
  let left = Math.floor(n)
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    if (left >= size) parts.push(`${small(Math.floor(left / size))} ${name}`)
    left %= size
  }
  if (left) parts.push(small(left))
  return parts.join(' ')
}

export function sumsOf(d: Pick<Doc, 'lines' | 'discount' | 'charges' | 'taxRate'>): Sums {
  const goods = round(d.lines.reduce((n, l) => n + amountOf(l), 0))
  const taxable = round(goods - d.discount + d.charges.reduce((n, [, a]) => n + a, 0))
  const tax = round((taxable * d.taxRate) / 100)
  return { goods, taxable, tax, total: round(taxable + tax) }
}

/** What a case may set. Functions get the facts, so a case never has to repeat a number. */
export type Look = Partial<Omit<Doc, 'vendor' | 'po' | 'lines' | 'truth' | 'meta' | 'totals' | 'bank' | 'notes' | 'beside' | 'inTable' | 'extra' | 'before' | 'page2' | 'vendorRows'>> & {
  vendor?: Vendor
  po: string | string[]
  lines?: Line[]
  /** The labels and values in the header. Defaults to "Invoice No:", "Invoice Date:" and "PO No:". */
  meta?: (d: Doc) => [string, string][]
  totals?: (t: Sums, d: Doc) => [string, string][]
  bank?: (d: Doc) => string[]
  notes?: (t: Sums, d: Doc) => string[]
  beside?: (t: Sums, d: Doc) => string[]
  inTable?: (t: Sums, d: Doc) => [string, string][]
  extra?: (t: Sums, d: Doc) => string[][]
  before?: (d: Doc) => string[]
  page2?: (t: Sums, d: Doc) => string[]
  vendorRows?: (d: Doc) => string[]
  truth?: Partial<Doc['truth']>
}

export function invoice(look: Look): Doc {
  const po = [look.po].flat().map(full)
  const owner = ORDERS.find((o) => o.po === po[0])?.vendor ?? 'VEN-001'
  const v = look.vendor ?? vendor(owner)
  const base = {
    title: 'TAX INVOICE', number: `${v.name.split(' ').map((w) => w[0]).slice(0, 3).join('')}-4100`, date: '2026-12-22', discount: 0, charges: [], taxRate: 18, taxKind: v.gstin.startsWith(BUYER.gstin.slice(0, 2)) ? ('split' as const) : ('igst' as const),
    head: 'right' as const, vendorLast: false, buyerTitle: 'Bill to', buyerRows: [BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`],
    cols: 'sr,item,qty,unit,rate,amount', heads: {}, groups: [], valign: 'top' as const, itemWidth: 0, money: inr, rate: look.money ?? inr, qty: String, poHeadings: false, breakAfter: 0, carried: false, hidden: [],
    scale: 1, wide: false, runs: 'text' as const, darkHead: false, stamp: '',
  }
  const { meta, totals, bank, notes, beside, inTable, extra, before, page2, vendorRows, truth, ...plain } = look
  const d = { ...base, ...plain, vendor: v, po, lines: look.lines ?? po.flatMap((p) => linesOf(p)) } as Doc
  const t = sumsOf(d)
  d.truth = { total: t.total, tax: t.tax, account: v.account, ifsc: v.ifsc, po, ...truth }
  d.vendorRows = vendorRows?.(d) ?? [v.address, `GSTIN: ${v.gstin}`]
  d.meta = meta?.(d) ?? standardMeta(d)
  d.before = before?.(d) ?? []
  d.totals = totals?.(t, d) ?? standardTotals(t, d)
  d.bank = bank?.(d) ?? ['*Bank details', `Account No: ${v.account}`, `IFSC: ${v.ifsc}`]
  d.notes = notes?.(t, d) ?? []
  d.beside = beside?.(t, d) ?? []
  d.inTable = inTable?.(t, d) ?? []
  d.extra = extra?.(t, d) ?? []
  d.page2 = page2?.(t, d) ?? []
  return d
}

export const standardMeta = (d: Doc): [string, string][] => [
  ...(d.number ? [['Invoice No:', d.number] as [string, string]] : []), ...(d.date ? [['Invoice Date:', day(d.date)] as [string, string]] : []),
  ...(d.po.length === 1 ? [['PO No:', d.po[0]] as [string, string]] : []),
]
export const taxRows = (t: Sums, d: Doc): [string, string][] =>
  d.taxKind === 'split' ? [[`CGST ${d.taxRate / 2}%`, d.money(t.tax / 2)], [`SGST ${d.taxRate / 2}%`, d.money(t.tax / 2)]] : [[`IGST ${d.taxRate}%`, d.money(t.tax)]]
export const standardTotals = (t: Sums, d: Doc): [string, string][] => [
  ['Subtotal', d.money(t.goods)], ...(d.discount ? [['Less: Discount', d.money(d.discount)] as [string, string]] : []),
  ...d.charges.map(([a, n]) => [a, d.money(n)] as [string, string]), ...taxRows(t, d), ['Grand Total', d.money(t.total)],
]
