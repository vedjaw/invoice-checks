/** Turning words on a page into invoice fields. No AI and no per-vendor templates: labels, positions and arithmetic. */
import { BUYER } from '../config'
import { billedTo } from './buyer'
import { dateIn, endsWithDate, toDate } from './dates'
import { bankDetails, currencyOf, documentKind, notFinal, otherWayToPay, owed, paidRemark, upiIds, type Found } from './notices'
import { findPOs, inColumn, poWords, sortPOs, underLabels } from './orders'
import { cells, textOf, toRows, type Row, type Token } from './rows'
import { findTable, readByColumns, taxSummaryRows, type Kind, type TableColumn } from './table'
import { closestUnit, LOT, toNumber } from './values'
import { vendorName } from './vendor'
import type { Amount, Box, PageWords, ReadInvoice, ReadLine } from './types'

export { isDate, toDate } from './dates'
export { findPOs } from './orders'
export { toNumber } from './values'

// ---------------------------------------------------------------- small readers

const asDigits = (t: string) => t.replace(/[OQD]/gi, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
const asLetters = (t: string) => t.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B')

/** A GSTIN is 2 digits, 5 letters, 4 digits, a letter, a character, Z and a check character. That fixes most O/0 and S/5 mix-ups. */
export function toGstin(token: string): string | null {
  const t = token.toUpperCase().replace(/\]/g, 'J').replace(/[^A-Z0-9]/g, '')
  if (t.length !== 15) return null
  const fixed = asDigits(t.slice(0, 2)) + asLetters(t.slice(2, 7)) + asDigits(t.slice(7, 11)) + asLetters(t[11]) + t[12] + (t[13] === '2' ? 'Z' : t[13]) + t[14]
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(fixed) ? fixed : null
}

/** An e-way bill, a proforma or an original invoice has a number too, but not the one of this invoice. */
const NOT_THIS = String.raw`(?<!\bway |\bpro-?forma |\bpro forma |\boriginal |\bquotation |\btransport |\bagainst )`
const NUMBER_LABEL = new RegExp(String.raw`${NOT_THIS}\b(?:(?:invoice|inv|bill)\.?\s*(?:(?:serial|ref|reference)\.?\s*)?|document\s+|voucher\s+)(?:(?:no|number|num|id|ref|reference)\b|#)[\s.:#]*`, 'i')
/** "Invoice: 2031" or "Invoice KTS-2031". The title "TAX INVOICE" alone is not a label. */
const LOOSE_NUMBER_LABEL = new RegExp(String.raw`${NOT_THIS}\b(?:invoice|inv|bill)\s*(?::\s*|[.#]*\s*(?=\S*\d))`, 'i')
/** From sure to less sure. A supply, order or e-way bill date is not the date of the invoice. */
const DATE_LABELS = [
  new RegExp(String.raw`${NOT_THIS}\b(?:(?:invoice|inv|bill)\.?\s*(?:date|dt)|date\s+of\s+(?:invoice|bill|issue)|(?:issue|invoice issue)\s+date)\b\s*[:.]*`, 'i'),
  /(?<!\b(?:due|delivery|note|order|po|p\.o\.|purchase|supply|dispatch|despatch|shipping|shipment|ship|challan|dc|lr|gr|grn|receipt|ack|acknowledgement|payment|expiry|validity|bill)\s)\b(?:dated?|dt)\b(?!\s+of\s+(?:supply|delivery|dispatch|despatch|removal|order|receipt|expiry|payment))\s*[:.]*/i,
]
/** "Challan no. 4512 dated 20 Dec 2026" is the date of the challan. */
const OTHER_PAPER = /\b(?:challan|d\.?c|l\.?r|g\.?r|lorry|docket|awb|consignment|way|ack\w*|irn|order|p\.?o|purchase|contract|agreement|quotation|quote|estimate|notification|circular|certificate|registration|licen[cs]e|policy|cheque|receipt|utr|neft|advance|payment|paid|received|deliver\w*|di?e?spatch\w*|supply|due|valid|terms?|rule|act)\b/i
const ofOtherPaper = (before: string) => OTHER_PAPER.test(before.split(/(?<!\bway )\b(?:invoice|inv|bill)\b/i).at(-1)!)
const DATES = /\b\d{1,2}(?:st|nd|rd|th)?[-/.,\s]+(?:[a-z]{3,9}|0?[1-9]|1[0-2])[-/.,\s]+(?:20)?\d{2}\b|\b20\d{2}-\d{2}-\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{1,2}(?:st|nd|rd|th)?[,\s]+20\d{2}\b/gi

/** An invoice number such as KTS-2031, 26-27/0966, 47 or "ASP 2031". Not a date, and not the number of something else. */
function numberIn(text: string): string | null {
  const own = text.replace(DATES, ' ').split(/\b(?:p\.?\s?o\b|purchase|order|date|dated|due|gstin|ifsc|a\/c|account|phone|tel|e-?way|ack|irn)/i)[0].trim()
  return own.match(/^[A-Z]{2,5} \d{2,}\b/i)?.[0] ?? own.match(/(?<![\w/-])(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]+\b/i)?.[0] ?? null
}

const TAX_WORD = String.raw`(?:all\s+)?(?:applicable\s+)?(?:\d+\s?%\s+)?(?:[cis]?gst|tax(?:es)?|vat)\b`
const INCLUDED = new RegExp(String.raw`(?<!\bnot\s)\bincl(?:\.|ude[sd]?|uding|usive)?\s*(?:of\s+)?${TAX_WORD}|\b(?:gst|tax(?:es)?)\s+(?:is\s+|are\s+)?included\b`, 'i')
const EXCLUDED = new RegExp(String.raw`\b(?:excl(?:\.|ude[sd]?|uding|usive)?|not\s+incl(?:ude[sd]?|uding|usive)?)\s*(?:of\s+)?${TAX_WORD}|\b(?:gst|tax(?:es)?)\s+(?:is\s+|are\s+)?(?:extra|additional|not\s+included)\b`, 'i')

/** Does the invoice say its prices include tax? Null when it says nothing, or says both. */
export function taxWording(text: string): boolean | null {
  const included = INCLUDED.test(text)
  return included === EXCLUDED.test(text) ? null : included
}

// ---------------------------------------------------------------- the reader

const HEADINGS: [Kind, RegExp][] = [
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
  column: Kind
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

/** "PO: PO-2026-002" under an item is not part of its name. "(exchange, PO-2026-002)" is. */
const groupsItems = (words: Row) => sortPOs(words, 'below').billed.length > 0

/** Text that sits only under the item heading, such as the second line of a description. Null for any other row. */
function itemText(row: Row | undefined, headings: Heading[], numbers = false): Row | null {
  const at = headings.findIndex((h) => h.column === 'item')
  if (!row || at < 0) return null
  const from = headings[at - 1]?.x1 ?? -Infinity, to = headings[at + 1]?.x0 ?? Infinity
  const words = row.length > 1 && /^\d{1,2}[.)]?$/.test(row[0].text) && row[0].x1 <= from ? row.slice(1) : row
  const text = textOf(words)
  return (numbers ? /^\d{1,4}$|[a-z]/i : /[a-z]/i).test(text) && !groupsItems(words) && words.every((w) => w.x0 >= from && w.x1 <= to) ? words : null
}

const tidy = (text: string) => text.replace(/^[\s|.,:;-]+|[\s|,:;-]+$/g, '')

/**
 * The description of the item on row `r`. When a cell has several lines and the numbers are centred beside them, the name is above the row with the numbers.
 * The widest gap between two items shows which text belongs to which. Smaller print under the name is a remark, not part of it.
 */
function describe(rows: Row[], r: number, own: Row, headings: Heading[]): Row {
  const near = (step: 1 | -1, taken = false): Row[] => {
    const text: Row[] = [], gaps: number[] = []
    let last = rows[r], pageEnds = true
    for (let i = r + step; rows[i]?.[0].page === rows[r][0].page; i += step) {
      const words = itemText(rows[i], headings, true)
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
    // The numbers stand beside the last line, and the wide gap comes right after it.
    if (taken && gaps[0] > Math.min(...gaps) * 1.2) return []
    // Evenly spaced text belongs to the item above it, unless this is the first item on the page.
    return step === 1 || (pageEnds && !own.length) ? text : []
  }
  const above = near(-1).reverse()
  if (own.length && !above.length) return own
  const all = [...above, ...(own.length ? [own] : []), ...near(1, own.length > 0)]
  const other = all.findIndex((row) => Math.abs(textHeight(row) - textHeight(all[0])) > 0.08 * textHeight(all[0]))
  return all.slice(0, other < 0 ? all.length : other).flat()
}

/**
 * Other readings of names that take more than one line. In one table the numbers stand beside the first line of every name, or beside the last line of every name.
 * So a name is never put together from the text of two items. The text can also be a remark, so these readings only count when a PO line has exactly the same words.
 */
function otherNames(rows: Row[], items: { row: number; own: Row }[], headings: Heading[]): string[][] {
  const text = (from: number, step: 1 | -1) => {
    const out: Row[] = []
    for (let i = from + step; rows[i]?.[0].page === rows[from][0].page; i += step) {
      const words = itemText(rows[i], headings, true)
      if (!words) break
      out.push(words)
    }
    return out
  }
  if (!items.length) return []
  const lastLine = text(items[0].row, -1).length > 0 && !text(items.at(-1)!.row, 1).length
  return items.map(({ row, own }) => {
    if (!own.length) return [] // the numbers stand between the lines of the name, which `describe` has put together
    const more = text(row, lastLine ? -1 : 1)
    const name = (parts: Row[]) => tidy(parts.filter((p) => p.length).map(textOf).join(' '))
    if (lastLine) return more.length ? [name([...more.reverse(), own])] : []
    return more.slice(0, 3).map((_, i) => name([own, ...more.slice(0, i + 1)]))
  })
}

const CHARGE = /\b(?:freight|delivery|shipping|packing|packaging|forwarding|handling|transport(?:ation)?|courier|cartage|carriage|postage|insurance|(?:un)?loading|installation|sur-?charge|surge|charges?|fees?)\b/i
const DISCOUNT = /\b(?:discounts?|disc|rebates?)\b/i
const TAX_NAME = String.raw`(?:[cisu]gst|utgst|gst|vat|(?:integrated|central|state|union territory|goods (?:and|&) services?)\s+tax)`
const SUMMARY = new RegExp(String.raw`\b(?:sub\s?-?total|goods total|taxable|${TAX_NAME}|round|grand total|net payable|amount (?:due|payable)|balance due|total)\b|${CHARGE.source}|${DISCOUNT.source}`, 'i')

/** The whole text is only a label, such as "Less: Discount" or "Total". "Round table" and "Discount voucher" are products. */
const ONLY_A_LABEL = /^\W*(?:less\W+)?(?:(?:trade|cash|special|bulk|volume|festive|additional|extra|item|total|grand|net)\s+)*(?:sub\s?-?total|total|taxable(?: value)?|[cisu]?gst|vat|round(?:ing)?(?:\s?off)?|discounts?|disc|rebates?)\W*(?:\d+(?:\.\d+)?\s?%?\W*)?$/i
/** "Freight charges" or "Packing & forwarding" as a table row is a charge. "Packing tape" is a product, and installation may be on the PO. */
const EXTRA_WORDS = new RegExp(String.raw`^(?:(?:other|extra|misc\w*|additional|fuel|service|convenience|platform|local|peak|and|cost|${CHARGE.source})[\s&+/,.:-]*)+$`, 'i')
const isChargeRow = (description: string) => CHARGE.test(description) && EXTRA_WORDS.test(description) && !/installation/i.test(description)

/** Other names for the total. "Net Amount" can also stand before the tax, so these count when there is no clearer total, or when they come after it. */
const OTHER_TOTAL = /^\W*(?:(?:the\s+)?(?:invoice|bill|billed|net|gross|final|payable|chargeable)\s+(?:(?:bill|invoice|payable|billed)\s+)?(?:value|amount|amt)|(?:amount|amt)(?=\s*(?:\(?(?:rs\.?|inr|₹)\)?|[:=-]|after\b|with\b|\(?incl|\d|to\b))|to\s+pay|(?:(?:net|outstanding|remaining|final|total)\s+)?balance|(?:outstanding|remaining|pending|due)\s+(?:amount|amt|value)|(?:amount|amt)\s+(?:outstanding|remaining|pending|now)|(?:now\s+)?(?:payable|due))\b/i
/** What the buyer owes from earlier invoices. It says nothing about this one, unless the buyer has paid too much before. */
const LEDGER = /\b(?:previous|opening|old|last|current|closing|ledger)\s+(?:balance|outstanding|dues?)\b/i
/** Amounts under the total that do not change what has to be paid. */
const SAVED = /\btotal\s+(?:\w+\s+){0,2}(?:sav(?:ed?|ings?)|mrp|points?|volume)\b/i
const HARMLESS = /\b(?:sav(?:ed?|ings?)|mrp|weight|wt|volume|limit|points?|exchange|conversion)\b/i
/** Before tax, so not what has to be paid. */
const BEFORE_TAX = new RegExp(String.raw`\b(?:before|without|excl\w*\.?|less)\s+(?:of\s+)?(?:all\s+)?(?:tax(?:es)?|${TAX_NAME})\b|\btotal\s+(?:taxable|assessable|basic)\b`, 'i')
/** Only "Tax", with nothing that says which one. */
const PLAIN_TAX = /^\W*(?:add\W+)?(?:output\s+)?tax(?:\s+(?:amount|amt|value))?\W*(?:\d|rs|inr|₹|$)/i
/** "Total packages: 3", "Total quantity 8.00 pcs" and "Total 8 pcs" count things. An amount with paise is only left out behind a quantity or a weight. */
const COUNTED = String.raw`(?:pcs|pc|pieces?|nos|units?|kgs?|kilograms?|grams?|tons?|tonnes?|mt|boxe?s?|packs?|pairs?|cans?|sets?|ltrs?|litres?|mtrs?|rolls?|bags?|cartons?|ctns?|pallets?|dozens?)\b\.?`
const COUNT = new RegExp(String.raw`\btotal\s+(?:(?:no|nos|number)\.?\s+(?:of\s+)?)?(?:gross\s+|net\s+|billed\s+|shipped\s+)?(?:(?:quantity|qty|weight|wt|volume)\b\.?[\s:=(-]*(?:${COUNTED}\)?[\s:=-]*)?\d[\d,]*(?:\.\d+)?|(?:units?|pcs|pieces|nos|items?|lines?|packages?|packets?|pkgs?|parcels?|cartons?|ctns?|box(?:es)?|bags?|bundles?|pallets?|rolls?|pages?)\b\.?[\s:=-]*\d[\d,]*(?![\d.,]*\.\d))(?:\s*${COUNTED})?|\btotal\W*\d[\d,]*(?:\.\d+)?\s*${COUNTED}`, 'gi')
/** An amount in a row of totals: with paise, commas or "/-". */
const MONEY = /[.,]\d{2}\D*$|,\d{3}\D*$|,\d{2,3}\.\d+\D*$|\d\/[-=–—]+$/
/** A label that can start a new amount in the same row: "CGST 9% 1,332.00 SGST 9% 1,332.00 Total 17,464.00". */
const NEXT_LABEL = new RegExp(String.raw`^(?:(?:output|input|add)\W+)?(?:${TAX_NAME}|sub\s?-?total|(?:(?:grand|net|invoice|bill)\s+)?total|net\s+payable|round)\b`, 'i')

function withoutCounts(row: Row): Row {
  const text = textOf(row)
  const counts = [...text.matchAll(COUNT)].map((m) => {
    const end = m.index + m[0].length
    // "Total 140 pcs  26,550.00": the word "Total" belongs to the amount as well.
    return [m.index + (/^\W*(?:(?:rs|inr)\b\W*)?\d/i.test(text.slice(end)) ? 'total'.length : 0), end]
  })
  if (!counts.length) return row
  let at = 0
  return row.filter((w) => {
    const from = at
    at += w.text.length + 1
    return !counts.some(([a, b]) => from < b && from + w.text.length > a)
  })
}

/** One row can hold several amounts, each behind its own label. */
function amountsIn(row: Row): Row[] {
  const out: Row[] = []
  let from = 0
  for (let i = 1; i < row.length; i++) {
    const before = row.slice(from, i).filter((w) => !/^\W+$/.test(w.text)).at(-1)
    if (before && toNumber(before.text) !== null && !before.text.endsWith('%') && NEXT_LABEL.test(textOf(row.slice(i)))) {
      out.push(row.slice(from, i))
      from = i
    }
  }
  return [...out, row.slice(from)].filter((part) => part.length)
}

/** "Advance received 5,000.00" under the total. "50% advance required" is a term. */
const PAID_ROW = /^(?!.*\b(?:required|payable|terms?)\b).*?\b(?:advance|part[\s-]?payment|down[\s-]?payment|deposit|(?:amount|payments?|already)\s+(?:paid|received|made)|paid\s+to\s+date)\b|^\W*(?:less\W+)?(?:paid|received)\W+(?:rs\.?\s*|inr\s*|₹\s*)?\d/i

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

type Line = Omit<ReadLine, 'poReference'> & { po: string | null; workedOut: boolean; own: Row; tax: number | null }
const addsUp = (l: Line) => l.quantity !== null && l.unitPrice !== null && l.lineTotal !== null && near(l.quantity * l.unitPrice - l.lineDiscount, l.lineTotal)

/** The PO number on an item's own row, and its words. In a column of PO numbers it can stand without "PO". */
function ownPO(row: Row, headings: Heading[]): { po: string | null; words: Row } {
  const words = poWords(row, true).flat()
  if (words.length) return { po: sortPOs(row, 'table').billed[0] ?? null, words }
  const column = headings.find((h) => h.column === 'po'), own = column && inColumn(row, column)
  return own ? { po: own.pos[0], words: own.words } : { po: null, words: [] }
}

/** Reads a table row by the headings. When the arithmetic does not confirm that, by counting from the right. */
function readLine(row: Row, headings: Heading[], table: TableColumn[]): Line | null {
  const { po, words } = ownPO(row, headings)
  const found = readByColumns(row.filter((w) => !words.includes(w)), table)
  const byColumn = found && { ...found, po, own: found.item, description: tidy(textOf(found.item)) }
  if (byColumn && found.proven) return byColumn
  const counted = countFromRight(row, headings)
  return byColumn && !(counted && addsUp(counted)) ? byColumn : counted
}

/** Reads one table row from the right: amount, discount, rate, quantity. */
function countFromRight(row: Row, headings: Heading[]): Line | null {
  const columns = headings.map((h) => h.column)
  let words = withoutHsn(row, headings).filter((w) => !/^[|[\]_–—-]+$/.test(w.text) && !/^(rs\.?|inr|[₹$€£¥])$/i.test(w.text))
  const { po, words: ofPO } = ownPO(row, headings)
  words = words.filter((w) => !ofPO.includes(w))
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
  return { po, own: left, itemCode, description, quantity, unit: unit && closestUnit(unit), unitPrice, lineDiscount: discount, lineTotal: amount, workedOut, tax: null }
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
  function labelled(label: RegExp, value: RegExp | ((text: string) => string | null), skip?: (before: string) => boolean): Found | null {
    const find = (text: string) => (typeof value === 'function' ? value(text) : text.match(value)?.[0])
    for (let r = 0; r < rows.length; r++) {
      // What stands in front of the label in the same cell can show that it belongs to something else.
      const m = [...texts[r].matchAll(new RegExp(label.source, `${label.flags}g`))].find((x) => {
        if (!skip) return true
        let at = 0
        const cell = cells(rows[r]).map((c) => ({ from: at, to: (at += textOf(c).length + 1) })).find((c) => c.to > x.index)!
        return !skip(texts[r].slice(cell.from, x.index))
      })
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
      const same = find(textOf(cell)) ?? find(textOf(after))
      if (same) return { text: same, words: after.filter((w) => same.includes(w.text) || w.text.includes(same)) }
      // Only the words of this label. "Invoice number" and "Invoice date" are often side by side.
      const labelWords = placed.filter((p) => p.from < start && p.to > m.index!).map((p) => p.w)
      const [x0, x1] = [Math.min(...labelWords.map((w) => w.x0)), Math.max(...labelWords.map((w) => w.x1))]
      const under = cells(rows[r + 1] ?? []).find((c) => c[0].x0 < x1 && c.at(-1)!.x1 > x0)
      const below = under && find(textOf(under))
      if (under && below) return { text: below, words: under }
    }
    return null
  }
  const keep = (label: string, found: Found | null | undefined) => {
    if (!found) return null
    mark(label, found.words)
    if (Math.min(...found.words.map((w) => w.confidence)) < 55) unsure.push(label.toLowerCase())
    return found.text
  }

  // Header fields
  const invoiceNumber = keep('Invoice number', labelled(NUMBER_LABEL, numberIn) ?? labelled(LOOSE_NUMBER_LABEL, numberIn))
  const invoiceDate = toDate(keep('Invoice date', DATE_LABELS.reduce<Found | null>((found, label) => found ?? labelled(label, dateIn, ofOtherPaper), null)) ?? '')
  const bank = bankDetails(rows)
  const bankAccounts = bank.accounts.map((f) => keep('Bank account', f)!), bankIfscs = bank.ifscs.map((f) => keep('IFSC', f)!)

  const gstins = rows.flat().flatMap((word) => {
    const value = toGstin(word.text.replace(/^GSTIN[:.]*/i, ''))
    return value ? [{ value, word }] : []
  })
  const vendorTax = gstins.find((g) => g.value !== BUYER.gstin)
  const vendorGstin = vendorTax?.value ?? null
  if (vendorTax) mark('Vendor GSTIN', [vendorTax.word])
  // The table
  const table = findTable(rows)
  const headerAt = table?.at ?? rows.findIndex((row) => isHeader(headingsOf(row)))
  const headings = table ? table.columns.map(({ kind, x0, x1 }): Heading => ({ column: kind, x0, x1 })) : headerAt >= 0 ? headingsOf(rows[headerAt]) : []
  const headingTexts = table ? texts.slice(table.at, table.end + 1) : []
  const vendor = vendorName(rows, rows[headerAt])
  mark('Vendor', vendor.words)
  const lines: ReadLine[] = []
  const charges: Amount[] = [], taxes: Amount[] = []
  const amountCells: Token[] = []
  const workedOut: string[] = []
  let currentPO: string | null = null
  let tableEnd = table ? table.end + 1 : headerAt >= 0 ? headerAt + 1 : 0
  const lineTaxes: (number | null)[] = [], places: { row: number; own: Row }[] = []
  for (let r = tableEnd; r < rows.length; r++) {
    const text = texts[r]
    if (headingTexts.includes(text) || (headerAt >= 0 && isHeader(headingsOf(rows[r])))) continue // the header repeats on the next page
    if (itemText(rows[r], headings)) continue // part of an item's description, never an amount
    let line = readLine(rows[r], headings, table?.columns ?? [])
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
      const { po, workedOut: guessed, own, tax, ...rest } = line
      if (guessed) workedOut.push(`The quantity of "${line.description}" was not readable. The amount divided by the price gives ${line.quantity}`)
      lines.push({ poReference: po ?? currentPO, ...rest})
      places.push({ row: r, own })
      lineTaxes.push(tax)
      mark(`Line ${lines.length}`, [...rows[r], ...name])
      amountCells.push(rows[r].findLast((w) => toNumber(w.text) !== null)!)
      tableEnd = r + 1
    } else if (headerAt >= 0 || lines.length) currentPO = sortPOs(rows[r], 'table').billed[0] ?? currentPO
  }

  otherNames(rows, places, headings).forEach((names, i) => {
    const others = names.filter((n) => n !== lines[i].description)
    if (others.length) lines[i].otherNames = others
  })

  // Everything under the table
  const amountIn = (row: Row): number | null => {
    const from = row.findIndex((w) => SUMMARY.test(w.text) || /^(sub|goods|amount|net|balance|grand|less)/i.test(w.text))
    const values = row.slice(Math.max(0, from)).filter((w, i, all) => !w.text.endsWith('%') && all[i + 1]?.text !== '%').map((w) => toNumber(w.text)).filter((n) => n !== null)
    return values.at(-1) ?? null
  }
  /** Sentences mention tax and totals too: "Both GST registrations are in Karnataka (state code 29)". An amount has paise or commas, or sits where amounts are. */
  const looksLikeMoney = (row: Row, amount: number) => row.some((w) => toNumber(w.text) === amount && MONEY.test(w.text))
  /** A real discount or charge ends its row, under the Amount column. "Delivery within 7 days" and "Insurance policy 4451" do not. */
  const inAmountColumn = (row: Row): boolean => {
    const cell = row.filter((w) => !/^(\W+|only|inr|rs\.?|cr|dr)$/i.test(w.text)).at(-1)
    // The year of a date can stand there too. "Advance received on 22 Dec 2026  5,000.00" ends with an amount, not with the date.
    if (!cell || toNumber(cell.text) === null || endsWithDate(textOf(row))) return false
    const slack = pages[cell.page].width * 0.05
    return !amountCells.length || (cell.x1 > Math.min(...amountCells.map((w) => w.x0)) - slack && cell.x0 < Math.max(...amountCells.map((w) => w.x1)) + slack)
  }
  const discounts: number[] = [], paid: number[] = []
  let subtotal: number | null = null, total: number | null = null, allTax: Amount | null = null
  const summary = taxSummaryRows(rows, tableEnd)
  let otherTotal: { amount: number; row: Row; at: number } | null = null, totalAt = -1
  const unknown: (Amount & { at: number; inSentence?: boolean })[] = []
  const useTotal = (amount: number, row: Row, at: number) => {
    if (total !== amount) totalAt = at
    total = amount
    boxes.splice(0, boxes.length, ...boxes.filter((b) => b.label !== 'Total'))
    mark('Total', row.filter((w) => toNumber(w.text) === amount))
  }
  const readAmount = (row: Row, at: number) => {
    // A remark such as "All prices include GST." can share the row with "Total". The label nearest the amount is the one that counts.
    const own = cells(row, 3).findLast((c) => SUMMARY.test(textOf(c)))
    const text = own ? textOf(row.slice(row.indexOf(own[0]))) : textOf(row)
    const amount = amountIn(row)
    if (amount === null || BEFORE_TAX.test(text) || SAVED.test(text)) return // what comes before the tax is checked by adding up
    const last = row.filter((w) => !/^\W*(?:only|inr|rupees|rs|cr|dr)?\W*$/i.test(w.text)).at(-1)
    const isAmount = looksLikeMoney(row, amount) || (!!last && toNumber(last.text) === amount && !endsWithDate(text)) // not "Total due within 30 days" or "Amount due by 21 Jan 2027"
    const m = text.match(SUMMARY)
    const note = () => {
      const words = textOf(row).replace(/[\s:.-]*(?:(?:rs|inr)\b\.?|₹)?\s*[-(]?\d[\d,.]*(?:\/[-=]+)?\)?(?:\s*(?:only|cr|dr))?\W*$/i, '').trim()
      if (looksLikeMoney(row, amount) && inAmountColumn(row) && /[a-z]{2}/i.test(words) && !HARMLESS.test(words)) unknown.push({ label: words, amount, at })
    }
    if (LEDGER.test(text)) {
      if (amount < 0 || /\bcr\b/i.test(text) || (/current|closing/i.test(text) && total !== null && amount < total - 1)) note()
      return
    }
    const other = OTHER_TOTAL.test(text) && !DISCOUNT.test(text)
    if (other && (!m || /gst|vat|tax/i.test(m[0]))) {
      if (!isAmount) return
      if (total !== null && inAmountColumn(row)) useTotal(amount, row, at) // below the total, such as "Balance": this is what has to be paid
      else otherTotal = { amount, row, at }
      return
    }
    if (!m) {
      if (PLAIN_TAX.test(text) && isAmount && inAmountColumn(row)) allTax ??= { label: 'Tax', amount }
      else note()
      return
    }
    const label = text.slice(CHARGE.test(m[0]) ? 0 : m.index).replace(/\s+(?:rs\.?|inr|₹)?\s*[-(]?\d[\d,.]*(?:\/[-=]+)?\)?$/i, '').replace(/\b(rs\.?|inr)$/i, '').trim()
    if (/sub|goods total/i.test(m[0])) subtotal = amount
    else if (/taxable|round/i.test(m[0])) return // checked by adding up, so not needed here
    else if (DISCOUNT.test(m[0]) || /\btotal\s+(?!after|before|less|incl|net)(?:\w+\s+)?(?:discounts?|disc|rebates?)\b/i.test(text)) {
      // "Amount after discount" is a running total, not a discount.
      if (inAmountColumn(row) && !/\b(?:after|before)\s+(?:\w+\s+)?(?:discounts?|disc|rebates?)\b/i.test(text)) discounts.push(Math.abs(amount))
    } else if (/gst|vat|tax/i.test(m[0]) && !/\bamount\s*\(?incl/i.test(text)) {
      if (looksLikeMoney(row, amount) || inAmountColumn(row)) taxes.push({ label, amount })
    } else if (new RegExp(String.raw`^total\s+(?:${TAX_NAME}|tax(?:es)?)\b(?!\s*\(?(?:incl|invoice))`, 'i').test(text.slice(m.index))) {
      if (looksLikeMoney(row, amount) || inAmountColumn(row)) allTax = { label, amount } // CGST and SGST added up
    } else if (/total|payable|due|gst|vat|tax/i.test(m[0])) { // "Amount incl. GST" is a total too
      if (isAmount) useTotal(amount, row, at)
    } else if (inAmountColumn(row)) charges.push({ label, amount })
  }
  for (let r = tableEnd; r < rows.length; r++) {
    if (summary.has(r)) continue
    if (PAID_ROW.test(texts[r]) && inAmountColumn(rows[r])) paid.push(Math.abs(amountIn(rows[r]) ?? 0))
    else if (owed(texts[r]) && !inAmountColumn(rows[r])) unknown.push({ ...owed(texts[r])!, at: r, inSentence: true })
    else amountsIn(withoutCounts(rows[r])).forEach((part) => readAmount(part, r))
  }
  const spare = otherTotal as { amount: number; row: Row; at: number } | null
  if (total === null && spare) useTotal(spare.amount, spare.row, spare.at)

  if (!taxes.length && allTax) taxes.push(allTax)
  // No tax under the table, but a column for it in the table
  if (!taxes.length && lineTaxes.length && lineTaxes.every((t) => t !== null)) taxes.push({ label: 'GST', amount: sum(lineTaxes as number[]) })

  // The same discount is often printed on the item and again in the totals. It is taken off once, if that is what makes the total add up.
  const [onItems, all] = [sum(lines.map((l) => l.lineDiscount)), sum(discounts)]
  const beforeDiscount = sum([...lines.map((l) => l.lineTotal ?? 0), ...charges.map((c) => c.amount)]), tax = sum(taxes.map((t) => t.amount))
  const fits = (d: number) => total !== null && (near(beforeDiscount - d, total) || near(beforeDiscount - d + tax, total))
  const repeated = fits(all) ? undefined : discounts.find((d) => fits(all - d) && [onItems, all - d, onItems + all - d].some((x) => near(d, x)))
  const discount = sum([all, -(repeated ?? 0)])
  // The same amounts are often repeated under the total. Zero is nothing.
  const goods = sum(lines.map((l) => l.lineTotal ?? 0)), explained = [0, total ?? 0, goods, goods - discount, beforeDiscount, beforeDiscount - discount, tax, ...taxes.map((t) => t.amount)]
  const underTotal = totalAt < 0 ? [] : unknown.filter((u) => u.at > totalAt && !(u.inSentence && u.amount > total!) && !explained.some((n) => near(n, Math.abs(u.amount)))).map(({ label, amount }) => ({ label, amount }))

  // The PO numbers that are billed: on the lines, or behind a label. One that a sentence only mentions counts when there is nothing better.
  const firstLine = places[0]?.row ?? Infinity
  const partOf = (r: number) => (r < (headerAt >= 0 ? headerAt : firstLine) || !lines.length ? 'above' : r >= tableEnd || itemText(rows[r], headings) ? 'below' : 'table')
  const found = rows.map((row, r) => sortPOs(row, partOf(r), rows[r - 1]))
  const labels = underLabels(rows)
  const billed = [...new Set([...found.flatMap((f) => f.billed), ...labels.flatMap((l) => l.pos), ...lines.flatMap((l) => l.poReference ?? [])])]
  // A PO number in a style we do not use. Keep it, so the decision can name it.
  const other = billed.length ? null : labelled(/\b(?:p\.?\s?o\.?|purchase order)\s*(?:no|number|ref)\b[\s.:]*(?:(?:&|and)\s*date\b[\s.:]*)?/i, (text) => text.match(/^\W*(?=[A-Z0-9/-]*\d)([A-Z0-9][A-Z0-9/-]{3,})\b/i)?.[1] ?? null)
  const mentioned = [...new Set(found.flatMap((f) => f.mentioned))].filter((po) => !billed.includes(po))
  const poNumbers = billed.length ? billed : other ? [other.text.toUpperCase()] : mentioned
  const onLine = (words: Row) => boxes.some((b) => b.label.startsWith('Line') && b.page === words[0].page && Math.abs(b.y - words[0].y0 / pages[words[0].page].height) < 0.01)
  for (const words of [...rows.flatMap((row) => poWords(row).filter((_, i) => poNumbers.includes(findPOs(textOf(row))[i]))), ...labels.map((l) => l.words)]) if (words.length && !onLine(words)) mark('PO number', words)

  const buyer = billedTo(rows, gstins)
  const titled = documentKind(rows.slice(0, headerAt >= 0 ? headerAt : 12)), items = new Set(places.map((p) => p.row))
  const unfit = titled ? null : notFinal(rows, invoiceNumber, items)
  return {
    invoiceNumber, invoiceDate, currency: currencyOf(rows), vendorName: vendor.name, vendorNames: vendor.others, vendorGstin, poNumbers, mentionedPOs: mentioned.filter((po) => !poNumbers.includes(po)),
    bankAccount: bankAccounts[0] ?? null, bankIfsc: bankIfscs[0] ?? null, bankAccounts, bankIfscs, bankUnread: bank.unread,
    upiIds: upiIds(rows), otherWayToPay: otherWayToPay(rows), documentKind: titled ?? unfit?.kind ?? null, documentRemark: unfit?.says ?? null,
    paidRemark: paidRemark(rows, invoiceNumber, items), paidAmount: sum(paid), billedTo: buyer.who, billedToName: buyer.name, lines, subtotal, discount, charges, taxes, total, underTotal, pricesIncludeTax: taxWording(texts.join('\n')), workedOut, unsure, boxes,
  }
}
