/** Reading a table by its headings: a number belongs to the column it stands under, and the arithmetic has to confirm it. */
import { cells, textOf, type Row, type Token } from './rows'
import { closestUnit, toNumber } from './values'

export type Kind = 'sr' | 'po' | 'hsn' | 'code' | 'item' | 'qty' | 'unit' | 'rate' | 'discount' | 'taxable' | 'taxRate' | 'tax' | 'amount' | 'rateWithTax' | 'other'
export interface TableColumn {
  kind: Kind
  x0: number
  x1: number
}
export interface Table {
  /** The first and the last row of the headings, which can take two lines. */
  at: number
  end: number
  columns: TableColumn[]
}
export interface ColumnLine {
  item: Row
  itemCode: string | null
  quantity: number
  unit: string | null
  unitPrice: number
  lineDiscount: number
  lineTotal: number
  /** The tax printed on this line, when the table has a column for it. */
  tax: number | null
  /** Quantity × price − discount gives the amount. */
  proven: boolean
  /** The quantity could not be read and comes from the amount and the price. */
  workedOut: boolean
}

const TAX = String.raw`(?:(?:[cisu]|ut)?gst|(?:central|state|integrated)\s+tax|tax|vat|cess)`
/** Headings are compared without dots and without "(Rs.)" or "(₹)" behind them. */
const KINDS: [Kind, RegExp][] = [
  ['sr', /^(?:#|no|(?:s|sr|sl|serial)(?:\s*no)?)$/i],
  ['hsn', /^(?:hsn|sac)(?:\W*(?:hsn|sac|code|no))*$/i],
  ['po', /^(?:p\s?o|purchase order|order)(?:\s*(?:no|number|ref|#))?$/i],
  ['code', /^(?:(?:item|product|material|part|model)\s*)?(?:code|sku)$|^(?:item|product|material|part|model)\s*(?:no|number)$/i],
  ['taxRate', new RegExp(String.raw`^${TAX}\s*(?:rate|%|\(%\)|percent\w*)(?:\s*%)?$|^(?:rate|%)\s*(?:of\s+)?${TAX}$`, 'i')],
  ['taxable', /^(?:taxable|assessable)(?:\s*(?:value|amount|amt))?$|^net\s*(?:amount|amt|value)$|^(?:amount|value)\s*(?:before tax|\(?excl.*)$/i],
  ['tax', new RegExp(String.raw`^(?:total\s+)?${TAX}(?:\s*(?:amount|amt|value))?$`, 'i')],
  ['discount', /^(?:(?:trade|cash)\s+)?disc(?:ount)?(?:\s*(?:%|\(%\)|amount|amt|value))?$/i],
  ['rateWithTax', /^(?:unit\s*)?(?:rate|price)\s*\(?incl.*$/i],
  ['rate', /^(?:(?:basic|net|list|unit|sale|selling)\s*)?(?:rate|price|cost)(?:\s*(?:\/|per)\s*(?:unit|pc|pcs|item))?$/i],
  ['qty', /^(?:(?:billed|total)\s+)?(?:qty|quantity|nos|pcs)$|^billed$/i],
  ['unit', /^(?:unit|units|uom|per|u\/m)$/i],
  ['amount', /^(?:amount|amt|value|gross|(?:(?:line|net|gross|grand|total|gross)\s*)*(?:total|amount|amt|value))(?:\s*\(?incl.*)?$/i],
  ['item', /^(?:(?:name|description|particulars|details)(?:\s+(?:of|&|and)\s+(?:the\s+)?(?:goods|items?|products?|materials?|services?|works?|supply|supplies|articles?|description|specifications?)(?:\s*(?:\/|&|and|or)\s*(?:goods|services?|works?|specifications?|sac|hsn))?)?|(?:items?|goods|products?|materials?)(?:\s*(?:&|and|\/)?\s*(?:name|description|details|services?))*)$/i],
]
const SECOND_LINE = /^(?:price|rate|cost|amount|amt|value|total|tax|gst|no|code|per|unit|qty|goods|services|%|\(.{0,20}\)|rs|inr|₹|excl|incl|of)$/i

const plain = (text: string) => text.replace(/@?\s*\(?\b\d+(?:\.\d+)?%\)?/g, ' ').replace(/[.:*]/g, ' ').replace(/\s*(?:\(\s*(?:in\s+)?(?:rs|inr|₹|[$€£]|usd)\s*\)|\bin\s+(?:rs|inr)|\b(?:rs|inr)|₹)\s*$/i, '').replace(/\s+/g, ' ').trim()
const kindOf = (text: string) => KINDS.find(([, re]) => re.test(plain(text)))?.[0]
const middleX = (c: { x0: number; x1: number }) => (c.x0 + c.x1) / 2
const overlaps = (a: { x0: number; x1: number }, b: { x0: number; x1: number }) => a.x0 < b.x1 && a.x1 > b.x0

interface Label {
  text: string
  words: Row
  x0: number
  x1: number
}
const label = (words: Row, text = textOf(words)): Label => ({ text, words, x0: words[0].x0, x1: words.at(-1)!.x1 })
/** Two headings without any space between them come out as one word: "No.Description". */
const unglued = (row: Row): Row => row.flatMap((w) => {
  const m = w.text.match(/^([A-Za-z]{1,5}\.)([A-Z][a-z]{3,})$/)
  if (!m) return [w]
  const x = w.x0 + ((w.x1 - w.x0) * m[1].length) / w.text.length
  return [{ ...w, text: m[1], x1: x }, { ...w, text: m[2], x0: x }]
})
const isSecondLine = (cell: Row) => SECOND_LINE.test(textOf(cell).replace(/[.:*,]+$/, '')) || cell.every((w) => SECOND_LINE.test(w.text.replace(/[.:*,]+$/, '')))
const GROUP = new RegExp(String.raw`^(?:${TAX}|discount|disc|quantity|qty)$`, 'i')

/** Narrow columns can stand so close that two headings look like one: "Rate per" or "Qty Description". Longest known heading first. */
function pieces(l: Label): Label[] {
  if (kindOf(l.text)) return [l]
  const out: (Label & { known: boolean })[] = []
  for (let from = 0; from < l.words.length; ) {
    let to = l.words.length
    while (to > from && !kindOf(textOf(l.words.slice(from, to)))) to--
    const words = l.words.slice(from, Math.max(to, from + 1))
    const known = to > from, last = out.at(-1)
    if (!known && last && !last.known) out[out.length - 1] = { ...label([...last.words, ...words]), known }
    else out.push({ ...label(words), known })
    from += words.length
  }
  return out
}
const split = (l: Label): TableColumn[] => pieces(l).map(({ text, x0, x1 }) => ({ kind: kindOf(text) ?? 'other', x0, x1 }))

/** "CGST" printed above "Rate" and "Amount": the two columns on both sides of its middle are the rate and the amount of that tax. */
function withGroups(columns: TableColumn[], above: Row | undefined, row: Row): TableColumn[] {
  if (!above || above[0].page !== row[0].page || row[0].y0 - above[0].y0 > 2.5 * (row[0].y1 - row[0].y0)) return columns
  const groups = cells(above).map((c) => label(c)).filter((g) => GROUP.test(plain(g.text)))
  return columns.map((c, i) => {
    const group = groups.find((g) => {
      const right = columns.findIndex((x) => middleX(x) > middleX(g))
      return (i === right || i === right - 1) && right > 0
    })
    if (!group || !['rate', 'amount'].includes(c.kind)) return c
    return { ...c, kind: kindOf(`${group.text} ${c.kind}`) ?? 'other' }
  })
}

/** The headings on this row, together with their second line when there is one: "Unit" above "Price", or "CGST" above "Rate" and "Amount". */
function columnsAt(rows: Row[], r: number): { columns: TableColumn[]; end: number } {
  // Every heading on its own, also when two stand close together: "Unit" and "per".
  const upper = cells(unglued(rows[r])).flatMap((c) => pieces(label(c)))
  const next = rows[r + 1]
  const height = rows[r][0].y1 - rows[r][0].y0
  const second = next && next[0].page === rows[r][0].page && next[0].y0 - rows[r][0].y0 < 2.5 * height && cells(next).every(isSecondLine)
  if (!second) return { columns: withGroups(upper.flatMap(split), rows[r - 1], rows[r]), end: r }
  const under = new Map<Label, Label[]>()
  const alone: Label[] = []
  for (const low of cells(next).map((c) => label(c))) {
    const far = (u: Label) => (overlaps(u, low) ? 0 : Math.abs(middleX(u) - middleX(low)))
    const parent = [...upper].sort((a, b) => far(a) - far(b))[0]
    if (far(parent) > 0 && far(parent) > (parent.x1 - parent.x0) / 2 + (low.x1 - low.x0) / 2 + 2 * height) alone.push(low)
    else under.set(parent, [...(under.get(parent) ?? []), low])
  }
  const joined = upper.flatMap((u) => {
    const lows = under.get(u) ?? []
    if (!lows.length) return split(u)
    return lows.flatMap((low): TableColumn[] => {
      const at = lows.length > 1 ? low : { x0: Math.min(u.x0, low.x0), x1: Math.max(u.x1, low.x1) }
      const kind = kindOf(`${u.text} ${low.text}`)
      return kind ? [{ kind, x0: at.x0, x1: at.x1 }] : lows.length > 1 ? split(low) : split(u)
    })
  })
  return { columns: [...joined, ...alone.flatMap(split)].sort((a, b) => a.x0 - b.x0), end: r + 1 }
}

/** The item table. A tax summary has a taxable value and a rate as well, but neither items nor quantities. */
export function findTable(rows: Row[]): Table | null {
  for (let r = 0; r < rows.length; r++) {
    if (rows[r].some((w) => /\d/.test(w.text) && !/^\W*\d+(?:\.\d+)?%\W*$/.test(w.text)) || rows[r].length < 3) continue
    const { columns: all, end } = columnsAt(rows, r)
    // A price with tax beside the price without tax is only for information.
    const columns = all.map((c): TableColumn => (c.kind === 'rateWithTax' ? { ...c, kind: all.some((x) => x.kind === 'rate') ? 'other' : 'rate' } : c))
    const has = (...kinds: Kind[]) => columns.some((c) => kinds.includes(c.kind))
    if (has('item') && has('amount', 'taxable') && has('qty', 'rate')) return { at: r, end, columns }
  }
  return null
}

const MARK = /^(?:[|[\]_–—-]+|\/[-=–—]+|rs\.?|inr|[₹$€£¥])$/i
const near = (a: number, b: number) => Math.abs(a - b) <= 1
const round = (n: number) => Math.round(n * 100) / 100

const NUMBERS: Kind[] = ['sr', 'hsn', 'code', 'po', 'qty', 'rate', 'discount', 'taxable', 'tax', 'taxRate', 'amount', 'other']
const PERCENTS: Kind[] = ['discount', 'taxRate', 'tax', 'other']
/** Text that may stand under these headings. A unit is often printed behind the quantity or the price. */
const TEXTS: Kind[] = ['unit', 'qty', 'rate', 'code', 'po', 'hsn', 'other']

/** A discount is always taken off, also when it is printed with a minus. Otherwise a "discount" of -5,000 could explain an amount that is 5,000 too high. */
const discountIn = (n: number, percent: boolean, full: number) => (percent ? [(full * n) / 100] : n <= 100 ? [n, (full * n) / 100] : [n])

interface Value {
  words: Row
  number: number | null
  percent: boolean
  unit: string | null
}

function values(row: Row): Value[] {
  const out: Value[] = []
  for (const w of row) {
    const last = out.at(-1)
    if (/^%\)?$/.test(w.text) && last?.number != null) {
      last.percent = true
      last.words.push(w)
      continue
    }
    const percent = w.text.match(/^\(?(\d+(?:\.\d+)?)%\)?$/), joined = w.text.match(/^(\d+(?:\.\d+)?)([a-z]{2,6})\.?$/i)
    if (percent) out.push({ words: [w], number: Number(percent[1]), percent: true, unit: null })
    else if (joined && closestUnit(joined[2])) out.push({ words: [w], number: Number(joined[1]), percent: false, unit: joined[2] })
    else out.push({ words: [w], number: toNumber(w.text), percent: false, unit: null })
  }
  return out
}

/** Reads one row by the headings. Null when a number, the price or the amount is missing, or when something stands where it does not belong. */
export function readByColumns(row: Row, columns: TableColumn[]): ColumnLine | null {
  const at = columns.findIndex((c) => c.kind === 'item')
  if (at < 0) return null
  const itemEnds = columns[at + 1]?.x0 ?? Infinity
  const found = new Map<TableColumn, Value[]>()
  const item: Token[] = []
  const put = (c: TableColumn, v: Value) => found.set(c, [...(found.get(c) ?? []), v])
  const kindsFor = (v: Value) => (v.number === null ? TEXTS : v.percent ? PERCENTS : NUMBERS)
  const span = (v: Value) => ({ x0: v.words[0].x0, x1: v.words.at(-1)!.x1 })
  /** Values are lined up with their heading on the left, on the right or in the middle. */
  const nearest = (v: Value, among: TableColumn[]) => {
    const s = span(v)
    const off = (c: TableColumn) => Math.min(Math.abs(s.x0 - c.x0), Math.abs(s.x1 - c.x1), Math.abs(middleX(s) - middleX(c))) + (overlaps(s, c) ? 0 : 1e4)
    return among.filter((c) => kindsFor(v).includes(c.kind)).sort((a, b) => off(a) - off(b))[0]
  }

  for (const cell of cells(row.filter((w) => !MARK.test(w.text)))) {
    let rest = values(cell)
    // What stands in front of the item: "1" or "8" under its own heading, or a code.
    const left = columns.slice(0, at), quantityFirst = left.find((c) => c.kind === 'qty')
    while (rest.length) {
      // "8 pcs" in front of the name can be wider than its heading.
      if (quantityFirst && !found.has(quantityFirst) && rest[0].number !== null && rest[1]?.number === null && closestUnit(rest[1].words[0].text) && span(rest[1]).x1 <= columns[at].x0 + 1) {
        put(quantityFirst, rest[0])
        put(quantityFirst, rest[1])
        rest = rest.slice(2)
        continue
      }
      // OCR reads a lone "1" as "il" or "i". Under the heading for the serial number it is not part of the name.
      const [w] = rest[0].words
      if (rest[0].number === null && w.confidence < 100 && w.text.length <= 2 && w.x1 <= columns[at].x0 && left.some((c) => c.kind === 'sr' && overlaps(w, c))) {
        rest = rest.slice(1)
        continue
      }
      const under = nearest(rest[0], left.filter((c) => overlaps(span(rest[0]), c)))
      const isUnit = rest[0].number === null && !!closestUnit(rest[0].words[0].text)
      if (!under || (rest[0].number === null && !['code', 'po', 'other', 'hsn', 'unit', ...(isUnit ? ['qty'] : [])].includes(under.kind))) break
      if (rest[0].number === null && overlaps(span(rest[0]), columns[at])) break
      // Text under a heading we do not know is only left out when it stands apart. It could be the start of the name.
      if (rest[0].number === null && under.kind === 'other' && cell.at(-1)!.x1 > columns[at].x0) break
      put(under, rest[0])
      rest = rest.slice(1)
    }
    if (!rest.length) continue
    // "10" can be the last line of "Pack of 10". It then stands under no other heading.
    const whole = { x0: span(rest[0]).x0, x1: span(rest.at(-1)!).x1 }
    const onlyItem = overlaps(whole, columns[at]) && !columns.some((c) => c.kind !== 'item' && overlaps(whole, c))
    const isItem = onlyItem || (whole.x0 < itemEnds && rest.some((v) => v.number === null && !(closestUnit(v.words[0].text) && rest.length <= 2)))
    for (const v of rest) {
      if (isItem) {
        const right = nearest(v, columns.slice(at + 1).filter((c) => overlaps(span(v), c)))
        if (right && (v.number !== null || (['unit', 'qty'].includes(right.kind) && closestUnit(v.words[0].text)))) put(right, v)
        else item.push(...v.words)
        continue
      }
      const c = nearest(v, columns.filter((x) => x.kind !== 'item'))
      if (!c || (v.number === null && !overlaps(span(v), c) && !closestUnit(v.words[0].text))) return null
      put(c, v)
    }
  }

  const of = (...kinds: Kind[]) => columns.filter((c) => kinds.includes(c.kind)).flatMap((c) => found.get(c) ?? [])
  const amounts = (...kinds: Kind[]) => of(...kinds).filter((v) => v.number !== null && !v.percent).map((v) => v.number!)
  const [quantities, rates, taxable] = [amounts('qty'), amounts('rate'), amounts('taxable').at(-1) ?? null]
  const total = amounts('amount').at(-1) ?? null
  const lineAmount = taxable ?? total
  if (!rates.length || lineAmount === null) return null
  // OCR tends to miss a digit that stands alone, such as a quantity of 3. The amount and the price still give it away.
  let workedOut = false
  if (!quantities.length) {
    const missing = Math.round(lineAmount / rates[0])
    const possible = row.some((w) => w.confidence < 100) && columns.some((c) => c.kind === 'qty') && !columns.some((c) => c.kind === 'discount') && rates.length === 1
    if (!possible || !(missing >= 1 && missing <= 9) || !near(missing * rates[0], lineAmount)) return null
    quantities.push(missing)
    workedOut = true
  }

  const taxes = amounts('tax'), tax = taxes.length ? round(taxes.reduce((a, b) => a + b, 0)) : null
  const discountsOf = (full: number) => of('discount').filter((v) => v.number !== null).flatMap((v) => discountIn(Math.abs(v.number!), v.percent, full))
  // The amount can be printed before tax, or only with tax. Then the tax on the line has to explain the difference.
  const options = [taxable, ...amounts('amount'), total !== null && tax !== null ? round(total - tax) : null].filter((n) => n !== null)
  // With "Ordered" beside "Billed", or "List price" beside "Net price", the arithmetic shows which one is billed. A discount is looked at first, so the price is the one before it.
  let fit: { lineTotal: number; discount: number; quantity: number; unitPrice: number } | undefined
  for (const discounted of [true, false]) for (const lineTotal of options) for (const quantity of quantities) for (const unitPrice of rates) {
    const full = quantity * unitPrice
    for (const discount of discounted ? discountsOf(full) : [0]) if (!fit && near(full - discount, lineTotal)) fit = { lineTotal, discount, quantity, unitPrice }
  }
  if (!fit && (quantities.length > 1 || rates.length > 1)) return null
  const { quantity, unitPrice } = fit ?? { quantity: quantities[0], unitPrice: rates[0] }

  const unit = of('qty', 'unit', 'rate').map((v) => v.unit ?? (v.number === null ? textOf(v.words) : null)).find((u) => u && /^[a-z]/i.test(u)) ?? null
  const code = textOf(of('code').flatMap((v) => v.words))
  return {
    item, itemCode: /\d/.test(code) && code.length > 2 ? code : null, quantity, unitPrice, tax, proven: !!fit, workedOut,
    unit: unit && (closestUnit(unit) ?? (unit.toLowerCase().replace(/[^a-z]/g, '') || null)),
    lineDiscount: round(fit?.discount ?? discountsOf(quantity * unitPrice).at(-1) ?? 0), lineTotal: fit?.lineTotal ?? lineAmount,
  }
}

/**
 * Tally and others print a tax summary under the invoice: "HSN/SAC, Taxable Value, Rate, Tax Amount", and a "Total" of its own.
 * Returns the rows of these summaries, so that their totals are not taken for the total of the invoice.
 */
export function taxSummaryRows(rows: Row[], from: number): Set<number> {
  const skip = new Set<number>()
  for (let r = from; r < rows.length; r++) {
    const text = textOf(rows[r])
    if (/\d/.test(text) || cells(rows[r]).length < 3 || !/\btaxable\b/i.test(text) || !/\b(?:hsn|sac|rate|[cisu]?gst|(?:central|state|integrated) tax)\b|%/i.test(text)) continue
    skip.add(r)
    for (let i = r + 1; i < rows.length; i++) {
      const numbers = rows[i].filter((w) => toNumber(w.text) !== null).length
      const heading = i === r + 1 && cells(rows[i]).every(isSecondLine)
      if (!heading && numbers < 2) break
      skip.add(i)
      if (/^\W*(?:grand\s+)?total\b/i.test(textOf(rows[i]))) break
    }
  }
  return skip
}
