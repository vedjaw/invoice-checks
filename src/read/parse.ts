/** Turning words on a page into invoice fields. No AI and no per-vendor templates: labels, positions and arithmetic. */
import { sameCompany } from '../company'
import { BUYER } from '../config'
import type { Amount, Box, PageWords, ReadInvoice, ReadLine, Word } from './types'

interface Token extends Word {
  page: number
}
type Row = Token[]

/** One price for several items. Only an exact word counts, because "pot" and "lot" are one letter apart. */
const LOT = /^(lots?|ls|lumpsum|jobs?)$/
const UNITS = ['pcs', 'pc', 'nos', 'no', 'ea', 'each', 'unit', 'units', 'kg', 'box', 'boxes', 'pack', 'packs', 'pair', 'pairs', 'can', 'cans', 'set', 'sets', 'ltr', 'mtr', 'roll', 'rolls']

// ---------------------------------------------------------------- small readers

/** "1,48,680.00", "Rs. 500", "-5,000.00" and "(500)" all become numbers. Anything else is null. */
export function toNumber(text: string): number | null {
  const negative = /^[-–—(]/.test(text.trim())
  const t = text.replace(/^(?:rs\.?|inr|₹)/i, '').replace(/[₹\s()|–—-]/g, '').replace(/[.,]+$/, '')
  if (!/^\d[\d.,]*$/.test(t)) return null
  const cents = t.match(/[.,](\d{2})$/)
  const whole = (cents ? t.slice(0, -3) : t).replace(/[.,]/g, '')
  const plainDecimal = !cents && t.match(/^(\d+)\.(\d{1,3})$/) // a quantity such as 2.5
  const value = plainDecimal ? Number(t) : Number(whole + (cents ? '.' + cents[1] : ''))
  return negative ? -value : value
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Day first, as printed in India. Returns YYYY-MM-DD. */
export function toDate(text: string): string | null {
  const m =
    text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]+([A-Za-z]{3})[a-z]*[\s\-/.,]+(\d{4})\b/) ?? text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/)
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (!m && !iso) return null
  const [day, month, year] = m ? [Number(m[1]), /\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[3])] : [Number(iso![3]), Number(iso![2]), Number(iso![1])]
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const asDigits = (t: string) => t.replace(/[OQD]/gi, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
const asLetters = (t: string) => t.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B')

/** PO-2026-001, however it is spaced, and with O read as 0 or read twice. */
export function findPOs(text: string): string[] {
  const found = [...text.matchAll(/\bP\s?[O0]{1,2}\s*[-–—_ ]?\s*(2[O0]\d{2})\s*[-–—_ ]\s*([\dOIl]{3})\b/gi)]
  return found.map((m) => `PO-${asDigits(m[1])}-${asDigits(m[2])}`)
}

/** A GSTIN is 2 digits, 5 letters, 4 digits, a letter, a character, Z and a check character. That fixes most O/0 and S/5 mix-ups. */
export function toGstin(token: string): string | null {
  const t = token.toUpperCase().replace(/\]/g, 'J').replace(/[^A-Z0-9]/g, '')
  if (t.length !== 15) return null
  const fixed = asDigits(t.slice(0, 2)) + asLetters(t.slice(2, 7)) + asDigits(t.slice(7, 11)) + asLetters(t[11]) + t[12] + (t[13] === '2' ? 'Z' : t[13]) + t[14]
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(fixed) ? fixed : null
}

const TAX_WORD = String.raw`(?:all\s+)?(?:applicable\s+)?(?:\d+\s?%\s+)?(?:[cis]?gst|tax(?:es)?|vat)\b`
const INCLUDED = new RegExp(String.raw`(?<!\bnot\s)\bincl(?:\.|ude[sd]?|uding|usive)?\s*(?:of\s+)?${TAX_WORD}|\b(?:gst|tax(?:es)?)\s+(?:is\s+|are\s+)?included\b`, 'i')
const EXCLUDED = new RegExp(String.raw`\b(?:excl(?:\.|ude[sd]?|uding|usive)?|not\s+incl(?:ude[sd]?|uding|usive)?)\s*(?:of\s+)?${TAX_WORD}|\b(?:gst|tax(?:es)?)\s+(?:is\s+|are\s+)?(?:extra|additional|not\s+included)\b`, 'i')

/** Does the invoice say its prices include tax? Null when it says nothing, or says both. */
export function taxWording(text: string): boolean | null {
  const included = INCLUDED.test(text)
  return included === EXCLUDED.test(text) ? null : included
}

function closestUnit(text: string): string | null {
  const t = text.toLowerCase().replace(/[^a-z]/g, '')
  if (!t) return null
  if (UNITS.includes(t) || LOT.test(t)) return t
  // One wrong letter is common in OCR, for example "pes" for "pcs".
  return UNITS.find((u) => u.length >= 3 && u.length === t.length && [...u].filter((c, i) => c !== t[i]).length === 1) ?? null
}

// ---------------------------------------------------------------- rows

/** Photos are never perfectly level. Find the tilt from how neighbouring words step up or down. */
function tilt(words: Word[]): number {
  const slopes: number[] = []
  for (const a of words) {
    const height = a.y1 - a.y0
    const next = words.filter((b) => b.x0 >= a.x1 && b.x0 - a.x1 < height * 1.5 && Math.abs(b.y1 - a.y1) < height * 0.5).sort((p, q) => p.x0 - q.x0)[0]
    if (next) slopes.push(((next.y0 + next.y1) / 2 - (a.y0 + a.y1) / 2) / ((next.x0 + next.x1) / 2 - (a.x0 + a.x1) / 2))
  }
  slopes.sort((a, b) => a - b)
  return slopes.length > 5 ? slopes[slopes.length >> 1] : 0
}

export function toRows(pages: PageWords[]): Row[] {
  return pages.flatMap(({ words }, page) => {
    const slope = tilt(words)
    const level = (w: Word) => (w.y0 + w.y1) / 2 - slope * ((w.x0 + w.x1) / 2)
    const rows: { y: number; height: number; row: Row }[] = []
    for (const w of [...words].sort((a, b) => level(a) - level(b))) {
      const y = level(w), height = w.y1 - w.y0
      const last = rows.at(-1)
      if (last && Math.abs(y - last.y) < 0.55 * Math.max(Math.min(height, last.height), 1)) {
        last.row.push({ ...w, page })
        last.y += (y - last.y) / last.row.length
      } else rows.push({ y, height, row: [{ ...w, page }] })
    }
    return rows.map(({ row }) => withoutRupeeSign(joinSplitNumbers(row.sort((a, b) => a.x0 - b.x0))))
  })
}

/** OCR does not know ₹. It reads "₹ 50,000.00" as "% 50,000.00", "X 50,000.00" or "0 50,000.00", so a lone mark right in front of an amount is dropped. */
function withoutRupeeSign(row: Row): Row {
  const amount = /^\d{1,3}(?:,\d{2,3})*\.\d{2}$/
  return row.flatMap((w, i) => {
    if (w.confidence >= 100) return [w] // digital text is exact
    if (/^[^\d\s(.,-]/.test(w.text) && amount.test(w.text.slice(1))) return [{ ...w, text: w.text.slice(1) }]
    const next = row[i + 1], gap = next ? next.x0 - w.x1 : Infinity
    const mark = /^(?:[^\d\s(–—-]|0+)$/.test(w.text) && next && amount.test(next.text) && gap < next.y1 - next.y0 && (!i || gap < w.x0 - row[i - 1].x1)
    return mark ? [] : [w]
  })
}

/** OCR sometimes reads "18,000.00" as "18,000." and "00". */
function joinSplitNumbers(row: Row): Row {
  const out: Row = []
  for (const w of row) {
    const last = out.at(-1)
    if (last && /\d[.,]$/.test(last.text) && /^\d{2}$/.test(w.text) && w.x0 - last.x1 < w.y1 - w.y0) {
      out[out.length - 1] = { ...last, text: last.text + w.text, x1: w.x1, y1: Math.max(last.y1, w.y1), confidence: Math.min(last.confidence, w.confidence) }
    } else out.push(w)
  }
  return out
}

const textOf = (row: Word[]) => row.map((w) => w.text).join(' ')

/** Words with only a normal space between them belong to the same cell. */
function cells(row: Row, gap = 0.9): Row[] {
  const out: Row[] = []
  for (const w of row) {
    const last = out.at(-1)?.at(-1)
    if (last && w.x0 - last.x1 < gap * Math.max(last.y1 - last.y0, w.y1 - w.y0)) out.at(-1)!.push(w)
    else out.push([w])
  }
  return out
}

// ---------------------------------------------------------------- the reader

type Column = 'sr' | 'po' | 'hsn' | 'code' | 'item' | 'qty' | 'unit' | 'rate' | 'discount' | 'amount'
const HEADINGS: [Column, RegExp][] = [
  ['sr', /^(#|s\.?\s?no\.?|sr\.?(\s?no\.?)?|sl\.?(\s?no\.?)?)$/i],
  ['po', /^(p\.?o\.?|purchase order|order)\s*(no\.?|number|ref\.?|#)?$/i],
  ['hsn', /^(hsn|sac)(\W*(hsn|sac|code|no))*\W*$/i],
  ['code', /^(item\s?)?(code|sku|part\s?no\.?)$/i],
  ['rate', /^(rate|(unit\s?)?price|unit\s?rate|cost)\b/i],
  ['qty', /^(qty|quantity)\b/i],
  ['unit', /^(unit|uom|per)$/i],
  ['discount', /^disc(ount)?\b/i],
  ['amount', /^(amount|(line\s?)?total|value)\b/i],
  ['item', /^(description|particulars|items?|goods|products?|details)\b/i],
]

interface Heading {
  column: Column
  x0: number
  x1: number
}

function headingsOf(row: Row): Heading[] {
  const heading = (words: Row): Heading[] => {
    const column = HEADINGS.find(([, re]) => re.test(textOf(words)))?.[0]
    return column ? [{ column, x0: words[0].x0, x1: words.at(-1)!.x1 }] : []
  }
  return cells(row).flatMap((cell) => {
    const whole = heading(cell)
    // Narrow columns can sit close enough to look like one cell, so try word by word as well.
    return whole.length ? whole : cell.flatMap((w) => heading([w]))
  })
}
const isHeader = (headings: Heading[]) => {
  const columns = new Set(headings.map((h) => h.column))
  return columns.has('amount') && (columns.has('rate') || columns.has('qty')) && columns.size >= 3
}

const middle = (row: Row) => row.reduce((n, w) => n + (w.y0 + w.y1) / 2, 0) / row.length
/** The size of the print. In a picture, "paper" is taller than "Desk" in the same print, so words with tails are left out when there are others. */
function textHeight(row: Row): number {
  const plain = row.filter((w) => /[A-Z0-9bdfhkl]/.test(w.text) && !/[gjpqyQ,;()]/.test(w.text))
  const heights = (plain.length ? plain : row).map((w) => w.y1 - w.y0).sort((a, b) => a - b)
  return heights[heights.length >> 1]
}

/** An HSN or SAC code is a tax category, not part of the item, so it is taken out by its place under the heading. */
function withoutHsn(row: Row, headings: Heading[]): Row {
  const hsn = headings.find((h) => h.column === 'hsn')
  if (!hsn) return row
  const off = (w: Token) => Math.abs((w.x0 + w.x1) / 2 - (hsn.x0 + hsn.x1) / 2)
  const [code] = row.filter((w) => /^\d{4,8}$/.test(w.text) && w.x1 > hsn.x0 && w.x0 < hsn.x1).sort((a, b) => off(a) - off(b))
  return row.filter((w) => w !== code)
}

/** Text that sits only under the item heading, such as the second line of a description. Null for any other row. */
function itemText(row: Row | undefined, headings: Heading[]): Row | null {
  const at = headings.findIndex((h) => h.column === 'item')
  if (!row || at < 0) return null
  const from = headings[at - 1]?.x1 ?? -Infinity, to = headings[at + 1]?.x0 ?? Infinity
  const words = row.length > 1 && /^\d{1,2}[.)]?$/.test(row[0].text) && row[0].x1 <= from ? row.slice(1) : row
  const text = textOf(words)
  return /[a-z]/i.test(text) && !findPOs(text).length && words.every((w) => w.x0 >= from && w.x1 <= to) ? words : null
}

const tidy = (text: string) => text.replace(/^[\s|.,:;-]+|[\s|,:;-]+$/g, '')

/**
 * The description of the item on row `r`. When a cell has several lines and the numbers are centred beside them, the name is above the row with the numbers.
 * The widest gap between two items shows which text belongs to which. Smaller print under the name is a remark, not part of it.
 */
function describe(rows: Row[], r: number, own: Row, headings: Heading[]): Row {
  const near = (step: 1 | -1): Row[] => {
    const text: Row[] = [], gaps: number[] = []
    let last = rows[r], pageEnds = true
    for (let i = r + step; rows[i]?.[0].page === rows[r][0].page; i += step) {
      const words = itemText(rows[i], headings)
      gaps.push(Math.abs(middle(rows[i]) - middle(last)))
      if (!words) {
        pageEnds = false
        break
      }
      text.push(words)
      last = rows[i]
    }
    const widest = Math.max(...gaps)
    if (widest > gaps[0] * 1.2) return text.slice(0, gaps.findIndex((g) => g > widest / 1.2))
    // Evenly spaced text belongs to the item above it, unless this is the first item on the page.
    return step === 1 || (pageEnds && !own.length) ? text : []
  }
  const above = near(-1).reverse()
  if (own.length && !above.length) return own
  const all = [...above, ...(own.length ? [own] : []), ...near(1)]
  const other = all.findIndex((row) => Math.abs(textHeight(row) - textHeight(all[0])) > 0.08 * textHeight(all[0]))
  return all.slice(0, other < 0 ? all.length : other).flat()
}

const CHARGE = /\b(?:freight|delivery|shipping|packing|packaging|forwarding|handling|transport(?:ation)?|courier|cartage|carriage|postage|insurance|(?:un)?loading|installation|sur-?charge|surge|charges?|fees?)\b/i
const DISCOUNT = /\b(?:discounts?|disc|rebates?)\b/i
const SUMMARY = new RegExp(String.raw`\b(?:sub\s?-?total|goods total|taxable|[cisu]gst|gst|vat|round|grand total|net payable|amount (?:due|payable)|balance due|total)\b|${CHARGE.source}|${DISCOUNT.source}`, 'i')

/** The whole text is only a label, such as "Less: Discount" or "Total". "Round table" and "Discount voucher" are products. */
const ONLY_A_LABEL = /^\W*(?:less\W+)?(?:(?:trade|cash|special|bulk|volume|festive|additional|extra|item|total|grand|net)\s+)*(?:sub\s?-?total|total|taxable(?: value)?|[cisu]?gst|vat|round(?:ing)?(?:\s?off)?|discounts?|disc|rebates?)\W*(?:\d+(?:\.\d+)?\s?%?\W*)?$/i
/** "Freight charges" or "Packing & forwarding" as a table row is a charge. "Packing tape" is a product, and installation may be on the PO. */
const EXTRA_WORDS = new RegExp(String.raw`^(?:(?:other|extra|misc\w*|additional|fuel|service|convenience|platform|local|peak|and|cost|${CHARGE.source})[\s&+/,.:-]*)+$`, 'i')
const isChargeRow = (description: string) => CHARGE.test(description) && EXTRA_WORDS.test(description) && !/installation/i.test(description)

const near = (a: number, b: number) => Math.abs(a - b) <= 1
const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100

/**
 * Which numbers in a row are the quantity, the price and the discount? The arithmetic decides: quantity × price − discount = amount.
 * The discount may be in rupees or a percentage, with or without a % sign. A percentage that does not fit is something else, such as a tax rate.
 */
function splitNumbers(numbers: number[], percents: number[], discountColumn: boolean): { used: number; pair: [number, number] | null; discount: number } {
  const amount = numbers.at(-1)!
  const [a, b, c] = [numbers.at(-4), numbers.at(-3), numbers.at(-2)!]
  if (b === undefined) return { used: 2, pair: null, discount: 0 }
  const three = (discount: number) => ({ used: 3, pair: [b, c] as [number, number], discount: sum([discount]) })
  const four = (discount: number) => ({ used: 4, pair: [a!, b] as [number, number], discount: sum([discount]) })
  if (near(b * c, amount)) return three(0)
  const percent = percents.find((p) => near(b * c * (1 - p / 100), amount))
  if (percent !== undefined) return three((b * c * percent) / 100)
  if (a !== undefined) {
    if (near(a * b - Math.abs(c), amount)) return four(Math.abs(c))
    if (Math.abs(c) <= 100 && near(a * b * (1 - Math.abs(c) / 100), amount)) return four((a * b * Math.abs(c)) / 100)
    if (near(a * b, amount)) return four(0) // the amount is before the discount, which is then taken off in the totals
    // Nothing fits, so the line will be held. Keep the reading that comes closest, so the reason makes sense.
    if (discountColumn && Math.abs(a * b - amount) < Math.abs(b * c - amount)) return four(Math.abs(c) <= 100 ? (a * b * Math.abs(c)) / 100 : Math.abs(c))
  }
  return three(discountColumn && percents.length ? (b * c * percents[0]) / 100 : 0)
}

/** Reads one table row from the right: amount, discount, rate, quantity. */
function readLine(row: Row, headings: Heading[]): (Omit<ReadLine, 'poReference'> & { po: string | null; workedOut: boolean; own: Row }) | null {
  const columns = headings.map((h) => h.column)
  let words = withoutHsn(row, headings).filter((w) => !/^[|[\]_–—-]+$/.test(w.text) && !/^(rs\.?|inr|₹)$/i.test(w.text))
  const po = findPOs(textOf(words))[0] ?? null
  if (po) words = words.filter((w) => !findPOs(w.text).length)
  const numbers: { value: number; at: number }[] = []
  const percents: number[] = []
  let unit: string | null = null, unitAt = -1
  for (let i = words.length - 1; i >= 0; i--) {
    const text = words[i].text
    const joined = text.match(/^(\d+(?:\.\d+)?)([a-z]{2,5})\.?$/i) // "10nos"
    const percent = text.match(/^\(?(\d+(?:\.\d+)?)%\)?$/)
    const value = toNumber(text)
    if (percent) percents.unshift(Number(percent[1]))
    else if (text === '%' && i > 0 && toNumber(words[i - 1].text) !== null) percents.unshift(toNumber(words[--i].text)!)
    else if (value !== null) numbers.unshift({ value, at: i })
    else if (joined && closestUnit(joined[2])) {
      numbers.unshift({ value: Number(joined[1]), at: i })
      unit = joined[2]
    } else if (closestUnit(text) && !unit && numbers.length) [unit, unitAt] = [text, i]
    else break
  }
  if (numbers.length < 2) return null

  const amount = numbers.at(-1)!.value, last = numbers.at(-2)!.value
  const { used, pair, discount } = splitNumbers(numbers.map((n) => n.value), percents, columns.includes('discount'))
  let [quantity, unitPrice]: [number | null, number] = pair ?? [null, last]
  const rateFirst = columns.includes('rate') && columns.includes('qty') && columns.indexOf('rate') < columns.indexOf('qty')
  if (rateFirst && quantity !== null) [quantity, unitPrice] = [unitPrice, quantity]
  // "1 lot 50,000" often leaves the rate empty.
  if (quantity === null && unit && LOT.test(closestUnit(unit) ?? '') && last > 0) [quantity, unitPrice] = near(last, amount) ? [1, last] : [last, amount / last]

  // OCR tends to miss a digit that stands alone, such as a quantity of 3. The amount and the price still give it away.
  let workedOut = false
  if (quantity === null && !percents.length && columns.includes('qty') && !columns.includes('discount') && words.some((w) => w.confidence < 100)) {
    const missing = Math.round(amount / last)
    if (missing >= 1 && missing <= 9 && near(missing * last, amount)) [quantity, workedOut] = [missing, true]
  }

  // Everything left of the numbers that were used is the description, including numbers such as "5 ltr" or "70%".
  const first = numbers[numbers.length - used].at
  let left = words.slice(0, unitAt === first - 1 && unitAt >= 0 ? unitAt : first)
  if ((left.length > 1 || (left.length && columns.includes('sr'))) && /^\d{1,2}[.)]?$/.test(left[0].text)) left = left.slice(1)
  const itemCode = columns.includes('code') && left.length > 1 && /\d/.test(left[0].text) ? left[0].text : null
  if (itemCode) left = left.slice(1)
  const description = tidy(textOf(left))
  return { po, own: left, itemCode, description, quantity, unit: unit && closestUnit(unit), unitPrice, lineDiscount: discount, lineTotal: amount, workedOut }
}

export function parseInvoice(pages: PageWords[]): ReadInvoice {
  const rows = toRows(pages)
  const texts = rows.map(textOf)
  const boxes: Box[] = []
  const unsure: string[] = []
  const mark = (label: string, words: Token[]) => {
    if (!words.length) return
    const { width, height } = pages[words[0].page]
    const x = Math.min(...words.map((w) => w.x0)), y = Math.min(...words.map((w) => w.y0))
    boxes.push({ label, page: words[0].page, x: x / width, y: y / height, w: (Math.max(...words.map((w) => w.x1)) - x) / width, h: (Math.max(...words.map((w) => w.y1)) - y) / height })
  }

  /** The value printed after a label on the same row, or directly underneath it. */
  function labelled(label: RegExp, value: RegExp): { text: string; words: Token[] } | null {
    for (let r = 0; r < rows.length; r++) {
      const m = texts[r].match(label)
      if (!m) continue
      const start = m.index! + m[0].length
      let at = 0
      const placed = rows[r].map((w) => {
        const from = at
        at += w.text.length + 1
        return { w, from, to: from + w.text.length }
      })
      const after = placed.filter((p) => p.to > start).map((p) => p.w)
      const cell = cells(after)[0] ?? []
      const same = (textOf(cell).match(value) ?? textOf(after).match(value))?.[0]
      if (same) return { text: same, words: after.filter((w) => same.includes(w.text) || w.text.includes(same)) }
      // Only the words of this label. "Invoice number" and "Invoice date" are often side by side.
      const labelWords = placed.filter((p) => p.from < start && p.to > m.index!).map((p) => p.w)
      const [x0, x1] = [Math.min(...labelWords.map((w) => w.x0)), Math.max(...labelWords.map((w) => w.x1))]
      const under = cells(rows[r + 1] ?? []).find((c) => c[0].x0 < x1 && c.at(-1)!.x1 > x0)
      const below = under && textOf(under).match(value)?.[0]
      if (under && below) return { text: below, words: under }
    }
    return null
  }
  const keep = (label: string, found: ReturnType<typeof labelled>) => {
    if (!found) return null
    mark(label, found.words)
    if (Math.min(...found.words.map((w) => w.confidence)) < 55) unsure.push(label.toLowerCase())
    return found.text
  }

  // Header fields
  const invoiceNumber = keep('Invoice number', labelled(/\b(?:invoice|inv|bill)\s*(?:no|number|num|#)?\s*[.:#]*\s*(?=\S*\d|$)|\b(?:invoice|bill)\s+(?:no|number)\b\s*[.:]*/i, /\b(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{2,}\b/i))
  const dateValue = /\d{1,2}(?:st|nd|rd|th)?[\s\-/.,]+(?:[A-Za-z]{3,9}|\d{1,2})[\s\-/.,]+\d{4}|\d{4}-\d{2}-\d{2}/
  const invoiceDate = toDate(keep('Invoice date', labelled(/\b(?:invoice|bill)\s*date\b\s*[:.]*/i, dateValue) ?? labelled(/(?<!due |delivery |order |po )\bdated?\b\s*[:.]*/i, dateValue)) ?? '')
  const bankAccount = keep('Bank account', labelled(/\b(?:account|a\/?c)\s*(?:no|number|num)\b\s*[.:]*/i, /\d{9,18}/) ?? labelled(/\b(?:account|a\/?c)\b\s*[.:#-]*\s*(?=\d{9})/i, /\d{9,18}/))
  const bankIfsc = keep('IFSC', labelled(/\bifsc\b(?:\s*code)?\s*[.:]*/i, /\b[A-Z]{4}[0O][A-Z0-9]{6}\b/i))?.toUpperCase().replace(/^([A-Z]{4})O/, '$10') ?? null

  let vendorGstin: string | null = null
  for (const word of rows.flat()) {
    const gstin = toGstin(word.text.replace(/^GSTIN[:.]*/i, ''))
    if (gstin && gstin !== BUYER.gstin) {
      vendorGstin = gstin
      mark('Vendor GSTIN', [word])
      break
    }
  }
  const billTo = texts.findIndex((t) => /\b(bill(ed)?|invoice|ship)\b.*\bto\b|^customer$/i.test(t))
  const top = rows.slice(0, billTo > 0 ? billTo : 8).flatMap((row) => cells(row, 1.6))
  // "Seller: ...", "Beneficiary: ..." or "For ..." in front of a name.
  const before = /^(?:(?:(?:sold|issued|supplied) by|(?:seller|supplier|vendor|company|beneficiary|account|a\/?c)(?: (?:name|holder))?|from|name)\s*[:-]\s*|(?:sold by|issued by|for|from)\s+)/i
  const companyIn = (cell: Row) => {
    const name = textOf(cell).replace(before, '')
    return /\b(pvt|private|ltd|limited|llp|inc|company|co|enterprises|traders|stores|works|supplies)\b\.?$/i.test(name) && !sameCompany(name, BUYER.name) ? name : null
  }
  // With no name at the top, for example because it is part of a logo, the payment details and the signature still say who is billing.
  const nameCell = top.find((c) => companyIn(c)) ?? rows.flatMap((row) => cells(row, 1.6)).find((c) => before.test(textOf(c)) && companyIn(c))
  const vendorName = nameCell ? companyIn(nameCell) : null
  if (nameCell) mark('Vendor', nameCell)

  // The table
  const headerAt = rows.findIndex((row) => isHeader(headingsOf(row)))
  const headings = headerAt >= 0 ? headingsOf(rows[headerAt]) : []
  const lines: ReadLine[] = []
  const charges: Amount[] = [], taxes: Amount[] = []
  const amountCells: Token[] = []
  const workedOut: string[] = []
  let currentPO: string | null = null
  let tableEnd = headerAt >= 0 ? headerAt + 1 : 0
  for (let r = tableEnd; r < rows.length; r++) {
    const text = texts[r]
    if (headerAt >= 0 && isHeader(headingsOf(rows[r]))) continue // the header repeats on the next page
    if (itemText(rows[r], headings)) continue // part of an item's description, never an amount
    let line = readLine(rows[r], headings)
    let name: Row = []
    if (line && headerAt >= 0 && line.quantity !== null) name = describe(rows, r, line.own, headings)
    // The heading could not be read, and all that stands beside the numbers is a code. The name is then the text above or below, left of that code.
    else if (line?.quantity && line.own.length && !/[a-z]/i.test(line.description)) name = describe(rows, r, [], [{ column: 'item', x0: 0, x1: 0 }, { ...line.own[0], column: 'hsn' }])
    if (line && name.length) line.description = tidy(textOf(name))
    if (!line?.description) line = null
    // Without a table heading, only trust a row whose quantity × rate equals its amount.
    const proven = line && line.quantity !== null && Math.abs(line.quantity * line.unitPrice! - line.lineDiscount - line.lineTotal!) <= 1 && line.quantity > 0
    if (line && proven && isChargeRow(line.description)) {
      charges.push({ label: line.description, amount: line.lineTotal! })
      tableEnd = r + 1
      continue
    }
    if (lines.length && SUMMARY.test(text) && !(line && proven && !ONLY_A_LABEL.test(line.description))) break
    if (line && (headerAt >= 0 || proven)) {
      const { po, workedOut: guessed, own: _own, ...rest } = line
      if (guessed) workedOut.push(`The quantity of "${line.description}" was not readable. The amount divided by the price gives ${line.quantity}`)
      lines.push({ poReference: po ?? currentPO, ...rest })
      mark(`Line ${lines.length}`, [...rows[r], ...name])
      amountCells.push(rows[r].findLast((w) => toNumber(w.text) !== null)!)
      tableEnd = r + 1
    } else if (findPOs(text).length && (headerAt >= 0 || lines.length)) currentPO = findPOs(text)[0]
  }

  // Everything under the table
  const amountIn = (row: Row): number | null => {
    const from = row.findIndex((w) => SUMMARY.test(w.text) || /^(sub|goods|amount|net|balance|grand|less)/i.test(w.text))
    const values = row.slice(Math.max(0, from)).filter((w, i, all) => !w.text.endsWith('%') && all[i + 1]?.text !== '%').map((w) => toNumber(w.text)).filter((n) => n !== null)
    return values.at(-1) ?? null
  }
  /** Sentences mention tax and totals too: "Both GST registrations are in Karnataka (state code 29)". An amount has paise or commas, or sits where amounts are. */
  const looksLikeMoney = (row: Row, amount: number) => row.some((w) => toNumber(w.text) === amount && /[.,]\d{2}\D*$|,\d{3}\D*$/.test(w.text))
  /** A real discount or charge ends its row, under the Amount column. "Delivery within 7 days" and "Insurance policy 4451" do not. */
  const inAmountColumn = (row: Row): boolean => {
    const cell = row.filter((w) => !/^(\W+|only|inr|rs\.?|cr|dr)$/i.test(w.text)).at(-1)
    if (!cell || toNumber(cell.text) === null || toDate(textOf(row))) return false
    const slack = pages[cell.page].width * 0.05
    return !amountCells.length || (cell.x1 > Math.min(...amountCells.map((w) => w.x0)) - slack && cell.x0 < Math.max(...amountCells.map((w) => w.x1)) + slack)
  }
  const discounts: number[] = []
  let subtotal: number | null = null, total: number | null = null, allTax: Amount | null = null
  for (let r = tableEnd; r < rows.length; r++) {
    // A remark such as "All prices include GST." can share the row with "Total". The label nearest the amount is the one that counts.
    const own = cells(rows[r], 3).findLast((c) => SUMMARY.test(textOf(c)))
    const text = own ? textOf(rows[r].slice(rows[r].indexOf(own[0]))) : texts[r]
    const m = text.match(SUMMARY)
    const amount = m && amountIn(rows[r])
    if (!m || amount === null) continue
    const label = text.slice(CHARGE.test(m[0]) ? 0 : m.index).replace(/\s+(?:rs\.?|inr|₹)?\s*[-(]?\d[\d,.]*\)?$/i, '').replace(/\b(rs\.?|inr)$/i, '').trim()
    if (/sub|goods/i.test(m[0])) subtotal = amount
    else if (/taxable|round/i.test(m[0])) continue // checked by adding up, so not needed here
    else if (DISCOUNT.test(m[0]) || /\btotal\s+(?!after|before|less|incl|net)(?:\w+\s+)?(?:discounts?|disc|rebates?)\b/i.test(text)) {
      // "Amount after discount" is a running total, not a discount.
      if (inAmountColumn(rows[r]) && !/\b(?:after|before)\s+(?:\w+\s+)?(?:discounts?|disc|rebates?)\b/i.test(text)) discounts.push(Math.abs(amount))
    }
    else if (/gst|vat/i.test(m[0]) && !/\bamount\s*\(?incl/i.test(text)) {
      if (looksLikeMoney(rows[r], amount) || inAmountColumn(rows[r])) taxes.push({ label, amount })
    } else if (/^total\s+(?:[cisu]?gst|tax(?:es)?|vat)\b(?!\s*\(?(?:incl|invoice))/i.test(text.slice(m.index))) {
      if (looksLikeMoney(rows[r], amount) || inAmountColumn(rows[r])) allTax = { label, amount } // CGST and SGST added up
    } else if (/total|payable|due|gst|vat/i.test(m[0])) { // "Amount incl. GST" is a total too
      const last = rows[r].filter((w) => !/^\W*(?:only|inr|rupees|rs|cr|dr)?\W*$/i.test(w.text)).at(-1)
      if (!looksLikeMoney(rows[r], amount) && (!last || toNumber(last.text) !== amount)) continue // "Total due within 30 days"
      total = amount
      boxes.splice(0, boxes.length, ...boxes.filter((b) => b.label !== 'Total'))
      mark('Total', rows[r].filter((w) => toNumber(w.text) === amount))
    } else if (inAmountColumn(rows[r])) charges.push({ label, amount })
  }

  if (!taxes.length && allTax) taxes.push(allTax)

  // The same discount is often printed on the item and again in the totals. It is taken off once, if that is what makes the total add up.
  const [onItems, all] = [sum(lines.map((l) => l.lineDiscount)), sum(discounts)]
  const beforeDiscount = sum([...lines.map((l) => l.lineTotal ?? 0), ...charges.map((c) => c.amount)]), tax = sum(taxes.map((t) => t.amount))
  const fits = (d: number) => total !== null && (near(beforeDiscount - d, total) || near(beforeDiscount - d + tax, total))
  const repeated = fits(all) ? undefined : discounts.find((d) => fits(all - d) && [onItems, all - d, onItems + all - d].some((x) => near(d, x)))
  const discount = sum([all, -(repeated ?? 0)])

  // PO numbers anywhere on the page. A line's own number wins, then the header.
  const poNumbers = [...new Set([...texts.flatMap(findPOs), ...lines.flatMap((l) => l.poReference ?? [])])]
  if (!poNumbers.length) {
    // A PO number in a style we do not use. Keep it, so the decision can name it.
    const other = labelled(/\b(?:p\.?\s?o\.?|purchase order)\s*(?:no|number|ref)\b\s*[.:]*/i, /\b(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}\b/i)
    if (other) poNumbers.push(other.text.toUpperCase())
  }
  for (const row of rows) {
    const words = row.filter((w) => findPOs(w.text).length)
    if (words.length && !boxes.some((b) => b.label.startsWith('Line') && Math.abs(b.y - words[0].y0 / pages[words[0].page].height) < 0.01)) words.forEach((w) => mark('PO number', [w]))
  }

  const foreign = texts.join(' ').match(/\b(USD|EUR|GBP|AED)\b/)
  return {
    invoiceNumber, invoiceDate, currency: foreign?.[0] ?? 'INR', vendorName, vendorGstin, poNumbers,
    bankAccount, bankIfsc, lines, subtotal, discount, charges, taxes, total, pricesIncludeTax: taxWording(texts.join('\n')), workedOut, unsure, boxes,
  }
}
