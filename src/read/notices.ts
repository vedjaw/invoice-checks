/** Signs that an invoice should not simply be paid: other bank details, another kind of document, already paid, meant for someone else, or in another currency. */
import { BUYER } from '../config'
import { cells, textOf, type Row, type Token } from './rows'
import { toNumber } from './values'

const squeeze = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '')
const fromPicture = (rows: Row[]) => rows.some((row) => row.some((w) => w.confidence < 100))

// ---------------------------------------------------------------- bank details

export interface Found {
  text: string
  words: Token[]
}
export interface BankDetails {
  accounts: Found[]
  ifscs: Found[]
  /** Printed, but not readable. This is not the same as "not printed". */
  unread: string[]
}

/** "Account No", "A/c:", "Acct #", and "Alc No" when a picture is misread. "Account Name", "Customer Account No" and "A/c payee" are something else. */
const ACCOUNT = /(?<!customer |client |your )\b(?:account|acct?|a[/l|]?c)\b\.?\s*(?:(?:no|number|num)\b|#|is\b(?=\s*\d)|(?=\s*[:–-]|\s*\d{4}))[\s.:#–-]*/gi
const IFSC = /\bifsc?\b(?:\s*code)?[\s.:–-]*/gi
const BANK_TALK = /\bifsc?\b|\bbank\b|\bbeneficiary\b|\bneft\b|\brtgs\b/i

/** The words after a position in the row's text. */
function after(row: Row, start: number): Row {
  let at = 0
  return row.filter((w) => {
    const from = at
    at += w.text.length + 1
    return from + w.text.length > start
  })
}

/** 9 to 18 digits at the start of a cell, also in groups: "0001 1122 2333". */
function accountIn(cell: Row): Found | null {
  const m = textOf(cell).match(/^\D{0,12}?(\d[\d -]{7,22}\d)(?!\d|[.,]\d)/)
  const digits = m?.[1].replace(/\D/g, '') ?? ''
  return digits.length >= 9 && digits.length <= 18 ? { text: digits, words: cell.filter((w) => /\d/.test(w.text)) } : null
}
function ifscIn(cell: Row): Found | null {
  // A digit at the end is required, because CORPORATION has the same shape as an IFSC.
  const m = textOf(cell).match(/\b[A-Z]{4}[0O](?=[A-Z]*\d)[A-Z0-9]{6}\b/i)
  return m ? { text: m[0].toUpperCase().replace(/^([A-Z]{4})O/, '$10'), words: cell.filter((w) => w.text.includes(m[0])) } : null
}

/** Every account and IFSC on the page. A new account is sometimes added below the old one, so the first is not enough. */
export function bankDetails(rows: Row[]): BankDetails {
  const texts = rows.map(textOf)
  const missed = { account: false, ifsc: false }
  function collect(label: RegExp, read: (cell: Row) => Found | null, miss: () => void): Found[] {
    const found: Found[] = []
    rows.forEach((row, r) => {
      for (const m of texts[r].matchAll(label)) {
        const beside = cells(after(row, m.index + m[0].length))
        const words = after(row, m.index).filter((w) => m[0].includes(w.text))
        const [x0, x1] = [Math.min(...words.map((w) => w.x0)), Math.max(...words.map((w) => w.x1))]
        const under = cells(rows[r + 1] ?? []).find((c) => c[0].x0 < x1 && c.at(-1)!.x1 > x0)
        const value = (beside[0] && read(beside[0])) ?? (beside[1] && read(beside[1])) ?? (under && read(under))
        if (!value) miss()
        else if (!found.some((f) => f.text === value.text)) found.push(value)
      }
    })
    return found
  }
  const accounts = collect(ACCOUNT, accountIn, () => (missed.account = true))
  const ifscs = collect(IFSC, ifscIn, () => (missed.ifsc = true))
  // "Account No" can also be a customer number, so an unread one only matters where the page talks about a bank.
  const talk = texts.some((t) => BANK_TALK.test(t))
  const unread = [...(talk && !accounts.length && (missed.account || ifscs.length) ? ['account number'] : []), ...(missed.ifsc && !ifscs.length ? ['IFSC'] : [])]
  return { accounts, ifscs, unread }
}

// ---------------------------------------------------------------- what kind of document

const COPY_MARKS = /\((?:[^)]*)\)|\b(?:original|duplicate|triplicate|revised|copy|for (?:the )?(?:recipient|buyer|transporter|supplier))\b/gi
const INVOICE_TITLE = /^(?:commercial|retail|gst|export)?(?:tax)?(?:invoice|bill)(?:cum(?:delivery)?challan|ofsupply)?$/
/** Never payable, whatever else is on the page. */
const NOT_PAYABLE: [string, RegExp][] = [['proforma invoice', /^proforma(?:tax)?(?:invoice)?$/], ['credit note', /^(?:tax|gst)?credit(?:note|memo)$/], ['debit note', /^(?:tax|gst)?debit(?:note|memo)$/]]
/** Also printed as small labels on real invoices, so these only count when no title says "invoice". */
const OTHER_PAPERS: [string, RegExp][] = [
  ['quotation', /^(?:price|sales)?(?:quotation|quote|estimate)$/], ['receipt', /^(?:payment|cash|money)?receipt(?:voucher)?$/],
  ['statement', /^(?:accountstatement|statementofaccounts?|statement)$/], ['delivery challan', /^deliverychallan$/], ['order', /^(?:purchase|sales|work)order$|^order(?:confirmation|acknowledgement)$/],
]

/** "credit note" and the like when the page is not an invoice, otherwise null. Only titles above the table count, so a remark about a credit note does not. */
export function documentKind(top: Row[]): string | null {
  const titles = top.flatMap((row) => {
    const letters = row.filter((w) => /^[A-Z]$/i.test(w.text))
    // Some titles are printed with a gap between all letters: "C R E D I T  N O T E".
    return [...cells(row).map(textOf), ...(letters.length >= 5 ? [letters.map((w) => w.text).join('')] : [])]
  })
  const plain = (t: string) => t.replace(COPY_MARKS, '').toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/[^a-z]/g, '')
  const named = (kinds: [string, RegExp][], all: string[]) => kinds.find(([, re]) => all.some((t) => re.test(t)))?.[0] ?? null
  // "CREDIT NOTE / SALES RETURN": a few words, all starting with a capital, so not a sentence
  const heading = (t: string) => t.split(/\s+/).length <= 6 && !/:|\b[a-z]/.test(t)
  const kind = named(NOT_PAYABLE, titles.map(plain)) ?? named(NOT_PAYABLE, titles.filter(heading).map((t) => plain(t.split(/[/|–-]\s/)[0])))
  if (kind || titles.some((t) => INVOICE_TITLE.test(plain(t)))) return kind
  // "Credit Note No: CN-0088" is a title or a label. It decides only when nothing on the page is called an invoice.
  const labels = titles.map((t) => plain(t.replace(/\b(?:no|number)\b\.?|\b[A-Z/-]*\d[A-Z0-9/-]*/gi, '')))
  return named(NOT_PAYABLE, labels) ?? named(OTHER_PAPERS, [...titles.map(plain), ...labels.filter((_, i) => titles[i] === titles[i].toUpperCase())])
}

// ---------------------------------------------------------------- already paid

const PAID = /\b(?:paid\s+in\s+full|fully\s+paid|already\s+(?:been\s+)?paid|(?:has|have)\s+been\s+paid|payment\s+received|received\s+(?:(?:your|the|full|with\s+thanks)\s+)*payment|(?:invoice|bill|amount|payment)\s+(?:has\s+been|is|was)\s+(?:already\s+|fully\s+)?settled|(?:no|nil|zero)\s+(?:amount|balance|payment)\s+(?:is\s+)?(?:now\s+)?(?:due|payable|outstanding)|status\W+(?:fully\s+)?paid|(?:cheque|payment)\s+(?:has\s+)?(?:been\s+)?cleared|charged\s+to\s+your\s+card|received\s+(?:rs\.?|inr|₹)\s*\d[\d,.]*|paid\s+(?:on\s+\d+|(?:via|through|vide|by)\s+(?:neft|rtgs|imps|upi|cheque|card|cash|bank)))\b/gi
/** "Our property until paid in full" and "must be paid in full by" are terms, not facts. "Freight paid" is about something else. */
const CONDITION = /\b(?:until|till|unless|if|when|once|not|no|before|after|upon|within|must|should|shall|will|to\s+be|is\s+to|only|any|freight|carriage|duty|earlier|previous|last)\b/i
const STAMP = /^\W*(?:PAID(?:\s+IN\s+FULL)?|FULLY\s+PAID|Paid in full|Fully paid)\W*$/
const NOT_THE_BILL = /:\s*$|\b(?:freight|carriage|delivery|duty|terms|transport)\b/i

/** An amount inside a sentence: "Rs. 5,000", "5,000.00" or "5,000/-". */
const SUM = String.raw`(?:(?:rs\.?|inr|₹)\s*\d[\d,]*(?:\.\d+)?|(?<![\d.,])\d[\d,]*(?:\.\d{2}(?!\d)|\/-))`
const ADVANCE = String.raw`\b(?:advance|adv|part[\s-]?payment|down[\s-]?payment|token)\b`, GOT = String.raw`\b(?:less|received|recd|rcvd|paid|adjusted|deducted)\b`
/** "Advance of Rs. 5,000.00 received on 1 Dec", in any order. */
const PART_PAID = [[ADVANCE, SUM, GOT], [ADVANCE, GOT, SUM], [GOT, ADVANCE, SUM], [SUM, GOT, ADVANCE]].map((p) => new RegExp(p.join('[^;]{0,40}?'), 'i'))
const TERM = /\b(?:until|till|unless|if|when|once|not|no\s+adv\w*|required|must|should|shall|will|to\s+be|payable|refund\w*|orders?\s+(?:above|over))\b/i
const OWED = new RegExp(String.raw`\b(?:balance|outstanding|remaining|net\s+(?:amount\s+)?payable|still\s+(?:due|payable|to\s+be\s+paid))\b[^;]{0,40}?(${SUM})`, 'i')
const NOT_OWED = /\b(?:interest|above|over|exceed\w*|limit|per\s+(?:day|month)|previous|opening|old|last|if|until|till|after|minimum)\b/i
const sumIn = (text: string) => toNumber(text.match(new RegExp(SUM, 'i'))?.[0] ?? '') ?? 0

/** "Balance payable Rs. 12,464.00" in a sentence: what is still to be paid. */
export function owed(text: string): { label: string; amount: number } | null {
  const m = text.match(OWED)
  if (!m || NOT_OWED.test(text.slice(0, m.index! + m[0].length))) return null
  const amount = sumIn(m[1])
  return amount ? { label: m[0].slice(0, -m[1].length).replace(/[\s:.-]+$/, ''), amount } : null
}

const height = (w: Token) => w.y1 - w.y0
const above = (rows: Row[], r: number, cell: Row) => cells(rows[r - 1] ?? []).find((c) => c[0].x0 < cell.at(-1)!.x1 && c.at(-1)!.x1 > cell[0].x0)

/** What the page says about being paid already, or null. `number` is this invoice's own number, because "Invoice KTS-3990 has been paid" is about another one. */
export function paidRemark(rows: Row[], number: string | null): string | null {
  const heights = rows.flat().map(height).sort((a, b) => a - b)
  const usual = heights[heights.length >> 1]
  for (let r = 0; r < rows.length; r++) {
    // A stamp is often pressed over other text and then shares its row. It is larger than that text, or lies on top of it.
    const pressed = rows[r].find((w) => /^\W*PAID\W*$/.test(w.text) && (height(w) > 1.5 * usual || rows[r].some((o) => o !== w && o.x0 < w.x1 && o.x1 > w.x0)))
    if (pressed) return 'PAID'
    const all = cells(rows[r])
    const at = all.findIndex((c) => STAMP.test(textOf(c)) || (all.length === 1 && /^\W*Paid\W*$/.test(textOf(c))))
    if (at < 0) continue
    // In "Freight: PAID" the word belongs to its label, which can also be the heading above it. "PAID 0.00" is an amount.
    const label = [all[at - 1], above(rows, r, all[at])].some((c) => c && NOT_THE_BILL.test(textOf(c)))
    if (!label && !/^\D{0,4}\d/.test(all[at + 1] ? textOf(all[at + 1]) : '')) return textOf(all[at]).trim()
  }
  for (let r = 0; r < rows.length; r++) {
    const parts = cells(rows[r])
    const text = parts.map(textOf).join('\t')
    for (const m of text.matchAll(PAID)) {
      const from = text.lastIndexOf('\t', m.index) + 1
      const cell = parts[text.slice(0, m.index).split('\t').length - 1]
      // Only this sentence counts. When the cell starts with a small letter, it goes on from the row above.
      const start = /^[a-z]/.test(text.slice(from)) ? textOf(above(rows, r, cell) ?? []) + ' ' : ''
      const before = (start + text.slice(from, m.index)).split(/[.;!?](?:\s|$)/).at(-1)!
      const other = before.match(/\b(?:invoice|bill)\s+(?:no\.?\s*)?(\S*\d\S*)/i)?.[1]
      if (other && number && !squeeze(other).includes(squeeze(number))) continue
      const next = text.slice(m.index + m[0].length)
      if (!CONDITION.test(before) && !/^\s*(?:after|later|late|beyond|within|before|until|till|unless)\b/i.test(next)) return m[0].replace(/\s+/g, ' ')
    }
    for (const cell of [textOf(rows[r]), ...parts.map(textOf)]) {
      const m = PART_PAID.map((re) => cell.match(re)).find((x) => x && !TERM.test(cell.slice(0, x.index! + x[0].length)) && sumIn(x[0]) > 0)
      if (m) return m[0].replace(/\s+/g, ' ')
    }
  }
  return null
}

// ---------------------------------------------------------------- who it is for

export type BilledTo = 'US' | 'OTHER' | 'NOT_FOUND'

export const BILL_TO = /^\W*(?:(?:ship\w*|deliver\w*)\s*(?:and|&|\/)\s*)?(?:bill(?:ed)?|invoiced?|sold)\s*(?:(?:and|&|\/)\s*\w+\s*)?to\b|^\W*(?:buyer|recipient|details of (?:receiver|recipient))(?:['’]?s?\s+(?:name|details|address)\b.*|\s*[:(].*|\W*)$|^\W*customer\W*$/i
const SHIP_TO = /^\W*(?:ship\w*|deliver\w*|dispatch\w*|consignee)\b/i
const OUR_PAN = BUYER.gstin.slice(2, 12) // the same company in every state
const OUR_NAME = squeeze(BUYER.name.replace(/\b(?:pvt|private|ltd|limited|llp|inc)\b\.?/gi, ''))

/** Is `name` somewhere in `text`? Pictures may have a letter or two misread. */
function contains(text: string, name: string, mistakes: number): boolean {
  if (text.includes(name)) return true
  if (!mistakes) return false
  let row = new Array<number>(text.length + 1).fill(0) // the name may start anywhere
  for (let i = 1; i <= name.length; i++) {
    const next = [i]
    for (let j = 1; j <= text.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (name[i - 1] === text[j - 1] ? 0 : 1))
    row = next
  }
  return Math.min(...row) <= mistakes
}

/** `gstins` are all tax numbers on the page. The block under "Bill to" decides. Without one, our name or tax number anywhere is enough. */
export function billedTo(rows: Row[], gstins: { value: string; word: Token }[]): { who: BilledTo; name: string | null } {
  const mistakes = fromPicture(rows) ? 2 : 0
  const isUs = (gstin: string) => contains(gstin, OUR_PAN, mistakes)
  const everywhere = gstins.some((g) => isUs(g.value)) || contains(squeeze(rows.map(textOf).join(' ')), OUR_NAME, mistakes)
  for (let r = 0; r < rows.length; r++) {
    const heads = cells(rows[r])
    const at = heads.findIndex((c) => BILL_TO.test(textOf(c)))
    if (at < 0) continue
    // "Bill to" and "Ship to" often stand side by side, so stay in the column of the heading.
    const [left, right] = [heads[at][0].x0, heads.slice(at + 1).find((c) => SHIP_TO.test(textOf(c)))?.[0].x0 ?? Infinity]
    const block: Row[] = []
    for (let n = r; n < Math.min(rows.length, r + 8); n++) {
      const part = rows[n].filter((w) => w.x1 > left && w.x0 < right)
      if (n > r && part.length && SHIP_TO.test(textOf(part))) break
      block.push(part)
    }
    const words = block.flat()
    const printed = gstins.filter((g) => words.some((w) => w.x0 === g.word.x0 && w.y0 === g.word.y0 && w.page === g.word.page))
    if (printed.some((g) => isUs(g.value)) || contains(squeeze(textOf(words)), OUR_NAME, mistakes)) return { who: 'US', name: null }
    const name = block.slice(1).map(textOf).find((t) => /[a-z]{3}/i.test(t)) ?? null
    if (printed.length || name) return { who: printed.length || everywhere || !mistakes ? 'OTHER' : 'NOT_FOUND', name }
  }
  return { who: everywhere ? 'US' : 'NOT_FOUND', name: null }
}

// ---------------------------------------------------------------- currency

const SIGNS: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY' }
const CODES = 'USD|EUR|GBP|AED|SGD|JPY|AUD|CAD|CHF|CNY'
const NAMES: [RegExp, string][] = [[/dollar/i, 'USD'], [/euro/i, 'EUR'], [/sterling/i, 'GBP'], [/dirham/i, 'AED']]
const SPOKEN = String.raw`(?:${CODES})\b|(?:(?:us|u\.s\.|american)\s+)?dollars?\b|euros?\b|pounds?\s+sterling\b|dirhams?\b`
const USES = [
  new RegExp(String.raw`\b(?:${CODES})\s*\(?\d|\d\)?\s*(?:${CODES})\b`), // beside an amount
  new RegExp(String.raw`\(\s*(?:in\s+)?(?:${CODES}|[$€£¥])\s*\)`, 'i'), // in a heading: "Amount (USD)"
  new RegExp(String.raw`\bcurrency\b\W*(?:${SPOKEN})`, 'i'),
  new RegExp(String.raw`\b(?:amounts?|prices?|values?|figures|totals?|rates?|payable|billed|invoiced?)\b[^.]{0,20}\bin\s+(?:${SPOKEN})`, 'i'),
  new RegExp(String.raw`(?:${SPOKEN}).*\bonly\b`, 'i'), // the amount in words
]

/** The currency the amounts are in. A sentence that only mentions USD does not count. */
export function currencyOf(rows: Row[]): string {
  const texts = rows.map(textOf)
  // On a picture, ₹ is easily misread as $ or €. If the page says rupees elsewhere, believe that.
  const rupees = fromPicture(rows) && texts.some((t) => /₹|\binr\b|\brs\b|\brupees?\b/i.test(t))
  for (const text of texts) {
    const sign = text.match(/([$€£¥])\s*\d|\d\s*([€£¥])/)
    if (sign && !rupees) return SIGNS[sign[1] ?? sign[2]]
    const use = USES.map((re) => text.match(re)?.[0]).find((t) => t)
    if (use) return use.match(new RegExp(CODES, 'i'))?.[0].toUpperCase() ?? SIGNS[use.match(/[$€£¥]/)?.[0] ?? ''] ?? NAMES.find(([re]) => re.test(use))![1]
  }
  return 'INR'
}
