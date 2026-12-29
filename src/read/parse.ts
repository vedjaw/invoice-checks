/** Turning words on a page into invoice fields. No AI and no per-vendor templates: labels, positions and arithmetic. */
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
    return rows.map(({ row }) => joinSplitNumbers(row.sort((a, b) => a.x0 - b.x0)))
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

type Column = 'sr' | 'po' | 'code' | 'item' | 'qty' | 'unit' | 'rate' | 'discount' | 'amount'
const HEADINGS: [Column, RegExp][] = [
  ['sr', /^(#|s\.?\s?no\.?|sr\.?(\s?no\.?)?|sl\.?(\s?no\.?)?)$/i],
  ['po', /^(p\.?o\.?|purchase order|order)\s*(no\.?|number|ref\.?|#)?$/i],
  ['code', /^(item\s?)?(code|sku|part\s?no\.?|hsn.*)$/i],
  ['rate', /^(rate|(unit\s?)?price|unit\s?rate|cost)\b/i],
  ['qty', /^(qty|quantity)\b/i],
  ['unit', /^(unit|uom|per)$/i],
  ['discount', /^disc(ount)?\b/i],
  ['amount', /^(amount|(line\s?)?total|value)\b/i],
  ['item', /^(description|particulars|items?|goods|products?|details)\b/i],
]

function columnsOf(row: Row): Column[] {
  return cells(row).flatMap((cell) => {
    const whole = HEADINGS.find(([, re]) => re.test(textOf(cell)))
    if (whole) return [whole[0]]
    // Narrow columns can sit close enough to look like one cell, so try word by word as well.
    return cell.flatMap((w) => HEADINGS.find(([, re]) => re.test(w.text))?.[0] ?? [])
  })
}
const isHeader = (columns: Column[]) => columns.includes('amount') && (columns.includes('rate') || columns.includes('qty')) && new Set(columns).size >= 3

const SUMMARY = /\b(sub\s?-?total|goods total|taxable|discount|freight|delivery|shipping|packing|handling|transport|[cisu]gst|\bgst\b|\bvat\b|round|grand total|net payable|amount (due|payable)|balance due|total)\b/i

/** Reads one table row from the right: amount, rate, quantity. Quantity × rate must equal the amount, which also catches OCR slips. */
function readLine(row: Row, columns: Column[]): (Omit<ReadLine, 'poReference'> & { po: string | null }) | null {
  let words = row.filter((w) => !/^[|[\]_—-]+$/.test(w.text) && !/^(rs\.?|inr|₹)$/i.test(w.text))
  const po = findPOs(textOf(words))[0] ?? null
  if (po) words = words.filter((w) => !findPOs(w.text).length)
  const numbers: number[] = []
  let unit: string | null = null
  let end = words.length
  while (end > 0) {
    const text = words[end - 1].text
    const joined = text.match(/^(\d+(?:\.\d+)?)([a-z]{2,5})\.?$/i) // "10nos"
    const value = toNumber(text)
    if (value !== null) numbers.unshift(value)
    else if (joined && closestUnit(joined[2])) {
      numbers.unshift(Number(joined[1]))
      unit = joined[2]
    } else if (closestUnit(text) && !unit && numbers.length) unit = text
    else break
    end--
  }
  if (numbers.length < 2) return null

  const near = (a: number, b: number) => Math.abs(a - b) <= 1
  const amount = numbers.at(-1)!
  const rateFirst = columns.includes('rate') && columns.includes('qty') && columns.indexOf('rate') < columns.indexOf('qty')
  let quantity: number | null = null, unitPrice: number | null = null, lineDiscount = 0, used = 2
  const [a, b, c] = [numbers.at(-4), numbers.at(-3), numbers.at(-2)!]
  if (a !== undefined && b !== undefined && !near(b * c, amount) && near(a * b - Math.abs(c), amount)) {
    ;[quantity, unitPrice, lineDiscount, used] = [a, b, Math.abs(c), 4]
  } else if (b !== undefined) {
    ;[quantity, unitPrice, used] = [b, c, 3]
  } else unitPrice = c
  if (rateFirst && quantity !== null) [quantity, unitPrice] = [unitPrice, quantity]
  // "1 lot 50,000" often leaves the rate empty.
  if (quantity === null && unit && LOT.test(closestUnit(unit) ?? '') && c > 0) [quantity, unitPrice] = near(c, amount) ? [1, c] : [c, amount / c]

  // Numbers that were not needed belong to the description, for example "5 ltr" or "24".
  let extra = numbers.length - used
  while (extra > 0) {
    if (toNumber(words[end].text) !== null) extra--
    end++
  }
  let left = words.slice(0, end)
  if (left.length > 1 && /^\d{1,2}[.)]?$/.test(left[0].text)) left = left.slice(1)
  const itemCode = columns.includes('code') && left.length > 1 && /\d/.test(left[0].text) ? left[0].text : null
  if (itemCode) left = left.slice(1)
  const description = textOf(left).replace(/^[\s|.,:;-]+|[\s|,:;-]+$/g, '')
  if (!description) return null
  return { po, itemCode, description, quantity, unit: unit && closestUnit(unit), unitPrice, lineDiscount, lineTotal: amount }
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
      const after = rows[r].filter((w) => {
        const from = at
        at += w.text.length + 1
        return from + w.text.length > start
      })
      const cell = cells(after)[0] ?? []
      const same = (textOf(cell).match(value) ?? textOf(after).match(value))?.[0]
      if (same) return { text: same, words: after.filter((w) => same.includes(w.text) || w.text.includes(same)) }
      const labelWords = rows[r].filter((w) => m[0].includes(w.text))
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
  const bankAccount = keep('Bank account', labelled(/\b(?:account|a\/?c)\s*(?:no|number|num)\b\s*[.:]*/i, /\d{9,18}/))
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
  const nameCell = top.find((c) => /\b(pvt|private|ltd|limited|llp|inc|company|co|enterprises|traders|stores|works|supplies)\b\.?$/i.test(textOf(c)))
  const vendorName = nameCell ? textOf(nameCell) : null
  if (nameCell) mark('Vendor', nameCell)

  // The table
  const headerAt = rows.findIndex((row) => isHeader(columnsOf(row)))
  const columns = headerAt >= 0 ? columnsOf(rows[headerAt]) : []
  const lines: ReadLine[] = []
  let currentPO: string | null = null
  let tableEnd = headerAt >= 0 ? headerAt + 1 : 0
  for (let r = tableEnd; r < rows.length; r++) {
    const text = texts[r]
    if (lines.length && SUMMARY.test(text)) break
    if (headerAt >= 0 && isHeader(columnsOf(rows[r]))) continue // the header repeats on the next page
    const line = readLine(rows[r], columns)
    // Without a table heading, only trust a row whose quantity × rate equals its amount.
    const proven = line && line.quantity !== null && Math.abs(line.quantity * line.unitPrice! - line.lineDiscount - line.lineTotal!) <= 1 && line.quantity > 0
    if (line && (headerAt >= 0 || proven)) {
      const { po, ...rest } = line
      lines.push({ poReference: po ?? currentPO, ...rest })
      mark(`Line ${lines.length}`, rows[r])
      tableEnd = r + 1
    } else if (findPOs(text).length && (headerAt >= 0 || lines.length)) currentPO = findPOs(text)[0]
  }

  // Everything under the table
  const amountIn = (row: Row): number | null => {
    const from = row.findIndex((w) => SUMMARY.test(w.text) || /^(sub|goods|amount|net|balance|grand|less)/i.test(w.text))
    const values = row.slice(Math.max(0, from)).filter((w, i, all) => !w.text.endsWith('%') && all[i + 1]?.text !== '%').map((w) => toNumber(w.text)).filter((n) => n !== null)
    return values.at(-1) ?? null
  }
  const charges: Amount[] = [], taxes: Amount[] = []
  let subtotal: number | null = null, discount = 0, total: number | null = null
  for (let r = tableEnd; r < rows.length; r++) {
    // A remark such as "All prices include GST." can share the row with "Total". The label nearest the amount is the one that counts.
    const own = cells(rows[r], 3).findLast((c) => SUMMARY.test(textOf(c)))
    const text = own ? textOf(rows[r].slice(rows[r].indexOf(own[0]))) : texts[r]
    const m = text.match(SUMMARY)
    const amount = m && amountIn(rows[r])
    if (!m || amount === null) continue
    const label = text.slice(m.index).replace(/\s+(?:rs\.?|inr|₹)?\s*[-(]?\d[\d,.]*\)?$/i, '').replace(/\b(rs\.?|inr)$/i, '').trim()
    if (/sub|goods/i.test(m[0])) subtotal = amount
    else if (/taxable|round/i.test(m[0])) continue // checked by adding up, so not needed here
    else if (/discount/i.test(m[0])) discount += Math.abs(amount)
    else if (/gst|vat/i.test(m[0]) && !/\bamount\s*\(?incl/i.test(text)) taxes.push({ label, amount })
    else if (/total|payable|due|gst|vat/i.test(m[0])) { // "Amount incl. GST" is a total too
      total = amount
      boxes.splice(0, boxes.length, ...boxes.filter((b) => b.label !== 'Total'))
      mark('Total', rows[r].filter((w) => toNumber(w.text) === amount))
    } else charges.push({ label, amount })
  }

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
    bankAccount, bankIfsc, lines, subtotal, discount, charges, taxes, total, pricesIncludeTax: taxWording(texts.join('\n')), unsure, boxes,
  }
}
