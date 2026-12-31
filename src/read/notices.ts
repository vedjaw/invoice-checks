/** Signs that an invoice should not simply be paid: other bank details, another way to pay, another kind of document, already paid, or in another currency. Who it is for is in buyer.ts. */
import { cells, fromPicture, squeeze, textOf, type Row, type Token } from './rows'
import { toNumber } from './values'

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

/** 9 to 18 digits that stand on their own, also in groups. Not an amount, not part of a code, and not behind a plus sign. */
const LONG_NUMBER = /(?<![\w.,@/+]|[A-Z0-9]-)(?:\d{9,18}|\d{3,6}(?:[ -]\d{3,6}){2,5})(?![\w@/]|[.,-]\d)/g
/** Words that make the next number a bank account ... */
const TO_BANK = String.raw`remit\w*|transfer\w*|deposit\w*|wire|imps|neft|rtgs|bank\w*|branch|beneficiary|ifsc?|savings|hdfc|icici|sbi|axis|kotak|pnb|canara|idfc|indusind|idbi|rbl`
const PAY_TO = /\b(?:pay\w*|remit\w*|transfer\w*|deposit\w*|credit\w*|sen[dt]|wire)\b.*\b(?:to|into)\W*$/i
/** ... and words that make it something else. */
const TO_OTHER = String.raw`(?:tele)?phones?|ph|tel|mob\w*|cell|call\w*|contact|whats\s?app|fax|helpline|toll|micr|utr|ref\w*|ack\w*|irn|e-?way|gst\w*|invoice|inv|bill|order|po|customer|client|consumer|cust|cif|id|challan|lr|docket|consignment|awb|tracking|hsn|sac|udyam|cin|pan|tan|licen[cs]e|fssai|guarantee|swift|code|cheque|chq|serial|imei|policy|regn?|registration|upi|g-?pay|phone\s?pe|paytm|barcode|ean|upc|gtin|sku|batch|lot|part|item|model|asset|ticket|request|case|complaint|token|voucher|receipt|arn|lut|udin`
/** "0141 2200 3300", "080-0000-5678", "1800 103 4786" and "9876543210" */
const PHONE = /^(?:0[1-9]\d{1,3}[ -]|0\d{2,4}-|1800|[6-9]\d{9}$)/
const NEAREST = new RegExp(String.raw`.*\b(?:(${TO_BANK})|${TO_OTHER})\b`, 'i')

/** Words around a number that do not say what it is. */
const ABOUT_PAYING = /\b(?:please|kindly|use|note|new|our|the|this|is|current|for|here|to|in|into|be|make|made|pay\w*|funds?|money|amount|sen[dt]|a|of|at|by|with|from|now)\b/gi

/** "Kindly remit to 990088776655" or "Test Bank - 990088776655": an account that is not called one. The nearest word that says what a number is decides, so an unknown wording around a bank or a payment counts as an account. */
function unlabelledAccounts(rows: Row[]): Found[] {
  // "Machine no." or "Gate pass" is a label of its own, even below the bank details. "Our new number" and a single word, which can be the name of a bank, are not.
  const named = (text: string) => {
    const own = text.replace(ABOUT_PAYING, '')
    return (own.match(/[a-z]{2,}/gi) ?? []).length > 1 || /[a-z]{2,}\W+(?:no|number)\b\W*$/i.test(own)
  }
  const nearest = (text: string) => (PAY_TO.test(text) ? 'BANK' : NEAREST.test(text) ? (text.match(NEAREST)![1] ? 'BANK' : 'OTHER') : named(text) ? 'OTHER' : null)
  return rows.flatMap((row, r) => {
    const parts = cells(row)
    return parts.flatMap((cell, c) => [...textOf(cell).matchAll(LONG_NUMBER)].flatMap((m) => {
      const text = textOf(cell), digits = m[0].replace(/\D/g, '')
      if (digits.length < 9 || digits.length > 18) return []
      const before = text.slice(0, m.index).split(/[.;!?]\s+(?=[A-Z])/).at(-1)!
      // A phone number is only an account when the sentence says to pay to it.
      if (PHONE.test(m[0]) && !(/^[6-9]/.test(digits) && /\b(?:to|into)\W*$/i.test(before))) return []
      const next = cells(rows[r + 1] ?? []).find((x) => x[0].x0 < cell.at(-1)!.x1 && x.at(-1)!.x1 > cell[0].x0)
      const beside = parts.slice(0, c).map(textOf).join(' ')
      const found = nearest(before) ?? nearest(beside) ?? nearest(textOf(above(rows, r, cell) ?? [])) ?? (/\b(?:bank|payments?|account|transfers?)\b/i.test(`${text.slice(m.index)} ${next && !before.trim() ? textOf(next) : ''}`) ? 'BANK' : null)
      return found === 'BANK' ? [{ text: digits, words: cell.filter((w) => /\d/.test(w.text) && m[0].includes(w.text.replace(/\D+$/, ''))) }] : []
    }))
  })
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
  for (const f of unlabelledAccounts(rows)) if (!accounts.some((a) => a.text === f.text)) accounts.push(f)
  const ifscs = collect(IFSC, ifscIn, () => (missed.ifsc = true))
  // "Account No" can also be a customer number, so an unread one only matters where the page talks about a bank.
  const talk = texts.some((t) => BANK_TALK.test(t))
  const unread = [...(talk && !accounts.length && (missed.account || ifscs.length) ? ['account number'] : []), ...(missed.ifsc && !ifscs.length ? ['IFSC'] : [])]
  return { accounts, ifscs, unread }
}

const height = (w: Token) => w.y1 - w.y0
/** A stamp is often pressed over other text and then shares its row. It is larger than that text, or lies on top of it. */
function pressedOn(rows: Row[], r: number, stamp: RegExp): string | null {
  const heights = rows.flat().map(height).sort((a, b) => a - b)
  const large = textOf(rows[r].filter((w) => height(w) > 1.5 * heights[heights.length >> 1]))
  if (stamp.test(large)) return large.trim()
  return rows[r].find((w) => stamp.test(w.text) && rows[r].some((o) => o !== w && o.x0 < w.x1 && o.x1 > w.x0))?.text ?? null
}
const above = (rows: Row[], r: number, cell: Row) => cells(rows[r - 1] ?? []).find((c) => c[0].x0 < cell.at(-1)!.x1 && c.at(-1)!.x1 > cell[0].x0)

/** The sentences on the page. One that goes on in the next line, which then starts with a small letter or a number, is put together. `items` are rows of the item table, where "Cash box made of steel" is no remark. */
function sentences(rows: Row[], items?: Set<number>): string[] {
  const texts: string[] = []
  const last = new Map<Row, number>() // the text each cell became part of
  rows.forEach((row, r) => {
    if (items?.has(r)) return
    const over = cells(rows[r - 1] ?? []), own = cells(row)
    for (const [c, cell] of own.entries()) {
      const zero = own[c + 1] && ZERO.test(textOf(own[c + 1])) // "Amount paid" and "0.00" belong together
      const text = textOf(cell) + (zero ? ` ${textOf(own[c + 1])}` : '')
      const from = [...last.keys()].find((k) => k[0].page === cell[0].page && over.some((o) => o[0] === k[0]) && Math.abs(k[0].x0 - cell[0].x0) < cell[0].y1 - cell[0].y0)
      if (from && /^[a-z\d]/.test(text) && !/[.:;!?]$/.test(textOf(from))) {
        texts[last.get(from)!] += ` ${text}`
        last.set(cell, last.get(from)!)
      } else last.set(cell, texts.push(text) - 1)
    }
  })
  return texts.flatMap((t) => t.split(/[.;!?]\s+(?=[A-Z])/))
}

/** A sentence as it is shown to a person, between quotation marks. */
const quote = (sentence: string) => sentence.trim().replace(/[.\s]+$/, '')

/** "Invoice KTS-3990 has been paid" is about another invoice than this one, KTS-4100. */
function aboutAnother(sentence: string, number: string | null): boolean {
  const other = sentence.match(/\b(?:invoice|bill)\s+(?:no\.?\s*)?(\S*\d\S*)/i)?.[1]
  return !!other && !!number && !squeeze(other).includes(squeeze(number))
}

// ---------------------------------------------------------------- another way to pay

const WALLET = String.raw`(?:upi|g-?pay|google\s?pay|phone\s?pe|paytm|bhim|vpa)`
const BANK_WAY = String.raw`(?:neft|rtgs|imps|cheques?|(?:bank|account)\s+transfers?|cash|cards?|demand\s+drafts?)`
const JOIN = String.raw`\s*(?:,|/|&|\band\b|\bor\b)+\s*`
const has = (...parts: string[]) => new RegExp(String.raw`\b${parts.join('')}\b`, 'i')
const [UPI, NO_UPI] = [has(WALLET), has(String.raw`(?:not|no|never|don['’]t)\s+(?:\w+\s+){0,3}?${WALLET}`, String.raw`\b|\b${WALLET}\s+(?:(?:payments?|transfers?|ids?|is|are|has|been)\s+){0,3}(?:not|no\s+longer)`)]
/** "NEFT, RTGS and UPI": one of several ways, so the bank account still works. */
const ONE_OF = has(BANK_WAY, JOIN, String.raw`(?:\w+${JOIN})*`, WALLET, String.raw`\b|\b${WALLET}${JOIN}(?:\w+${JOIN})*${BANK_WAY}`)
const BY_LINK = /\bpay\w*\b[^.]{0,30}?\b(?:links?|qr)\b/i
const INSTEAD = /\b(?:only|instead|rather\s+than|and\s+not)\b/i
const ASKED = has(String.raw`(?:please|kindly|must|should)\b[^.]{0,40}?\b(?:pay|remit|transfer|use|make)\b[^.]{0,40}?\b`, WALLET), OFFERED = /\b(?:also|may|can|either|alternatively)\b/i
/** "Our bank account is under audit", "Do not use the account above", "Call us for our new bank details" */
const OUR_BANK = String.raw`(?:account|a/c|bank(?:ing|ers?)?(?:\s+(?:account|details))?)`
const CHANGED = String.raw`(?:changed|updated|revised|shifted|moved|migrated|switched|changing|shifting|moving|switching)`
const NOW = String.raw`(?:has|have|is|are|was)\s+(?:\w+\s+){0,2}?`
const BANK_CHANGED = [
  new RegExp(String.raw`(?:^\W*|\b(?:our|the|this|above|old)\s+(?:\w+\s+){0,2}?)${OUR_BANK}\s+(?:(?:no|number|at|with|in|above|below|mentioned|shown|given|printed|listed)\b[^,:]{0,25}?\s)?${NOW}(?:changed|updated|revised|not\s+(?:active|in\s+use|working|valid)|under\s+\w+|frozen|blocked|suspended|inactive|shifted|moved|migrated|discontinued|no\s+longer)\b`, 'i'),
  has(String.raw`(?:account|a/c)\s+(?:${NOW})?(?:closed|blocked|frozen|suspended)`),
  has(String.raw`no\s+longer\s+(?:use|operate|have|hold)\b[^.]{0,30}?\b(?:account|bank)`),
  has(CHANGED, String.raw`\s+(?:\w+\s+){0,2}?(?:our|the|to\s+(?:an?\s+)?(?:new|another|different))\s+(?:\w+\s+){0,2}?${OUR_BANK}(?!\s+(?:statement|manager|team|charges))`), // "We have changed our bank"
  has(String.raw`(?:bank(?:ing)?|account)\s+(?:account|details)\s+${CHANGED}`),
  has(String.raw`(?:hold|withhold|stop|pause)\s+(?:the\s+|your\s+|all\s+|any\s+)?payments?`),
  has(String.raw`(?:(?:do\s+not|don['’]t|avoid|stop\w*)\s+(?:use|using|pay\w*|transfer\w*|remit\w*|deposit\w*)|ignore|disregard)\b[^.]{0,40}?\b(?:account|a/c|bank)`),
  has(String.raw`(?:call|contact|ask|email|write|message)\b[^.]{0,30}?\b(?:new|changed|updated|revised)\s+${OUR_BANK}`),
]
/** Warnings against exactly this kind of fraud, and conditions, are fine. */
const WARNING = /\b(?:never|not\s+(?:been\s+)?changed|no\s+change|any\s+(?:change|other)|other\s+than|if|unless|verify|beware|fraud\w*|holidays?|account\s+manager)\b/i

/** The sentences that ask to pay in another way than to a bank account we can compare, or null. */
export function otherWayToPay(rows: Row[]): string | null {
  // When the sentence prints an account, that is compared with our record instead.
  const account = (s: string) => [...s.matchAll(LONG_NUMBER)].some((m) => !PHONE.test(m[0]))
  return sentences(rows).filter((s) => {
    if (BY_LINK.test(s) && INSTEAD.test(s)) return true
    if (UPI.test(s) && !NO_UPI.test(s) && !ONE_OF.test(s) && (INSTEAD.test(s) || ((ASKED.test(s) || /^\W*(?:send|remit|transfer|make)\b/i.test(s)) && !OFFERED.test(s)))) return true
    return BANK_CHANGED.some((re) => re.test(s)) && !WARNING.test(s) && !account(s)
  }).map(quote).join('. ') || null
}

/** UPI IDs such as "name@bank". An email address has a dot behind the @, which text recognition can miss, so pictures need the word UPI too. */
export function upiIds(rows: Row[]): string[] {
  const ids = rows.flatMap((row, r) => {
    if (fromPicture(rows) && ![r - 1, r].some((n) => UPI.test(textOf(rows[n] ?? [])))) return []
    return [...textOf(row).matchAll(/(?<![\w.@-])[\w.-]{2,}@[a-z]{2,}(?![\w@-]|\.\s?[a-z])/gi)].map((m) => m[0])
  })
  return [...new Set(ids)]
}

// ---------------------------------------------------------------- what kind of document

const COPY_MARKS = /\((?:[^)]*)\)|\b(?:original|duplicate|triplicate|revised|copy|for (?:the )?(?:recipient|buyer|transporter|supplier))\b/gi
const INVOICE_TITLE = /^(?:commercial|retail|gst|export)?(?:tax)?(?:invoice|bill)(?:cum(?:delivery)?challan|ofsupply)?$/
export const CANCELLED = 'cancelled invoice'
export const NOT_TO_PAY = 'document that is not for payment'
/** "DRAFT TAX INVOICE" or "TAX INVOICE (DRAFT)", without the spaces */
const marked = (words: string) => new RegExp(`^(?:${words})(?:tax|gst|commercial)*(?:invoice|bill)(?:copy)?$|^(?:tax|gst|commercial)*(?:invoice|bill)(?:${words})(?:copy)?$`)
/** Never payable, whatever else is on the page. */
const NOT_PAYABLE: [string, RegExp][] = [['proforma invoice', /^proforma(?:tax)?(?:invoice)?$/], ['credit note', /^(?:tax|gst)?credit(?:note|memo)$/], ['debit note', /^(?:tax|gst)?debit(?:note|memo)$/],
  ['draft', marked('draft|provisional|interim|preliminary')], ['draft', /^draft$/], ['sample', marked('sample|specimen|dummy|test')], ['sample', /^specimen$/], [CANCELLED, marked('cancell?ed|void')], [CANCELLED, /^(?:cancell?ed|void)$/],
]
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
  const plain = (t: string) => t.replace(/\((draft|cancell?ed|void|specimen|sample|test)\)/gi, '$1').replace(COPY_MARKS, '').toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/[^a-z]/g, '')
  const named = (kinds: [string, RegExp][], all: string[]) => kinds.find(([, re]) => all.some((t) => re.test(t)))?.[0] ?? null
  // "CREDIT NOTE / SALES RETURN": a few words, all starting with a capital, so not a sentence
  const heading = (t: string) => t.split(/\s+/).length <= 6 && !/:|\b[a-z]/.test(t)
  const kind = named(NOT_PAYABLE, titles.map(plain)) ?? named(NOT_PAYABLE, titles.filter(heading).map((t) => plain(t.split(/[/|–-]\s/)[0])))
  if (kind || titles.some((t) => INVOICE_TITLE.test(plain(t)))) return kind
  // "Credit Note No: CN-0088" is a title or a label. It decides only when nothing on the page is called an invoice.
  const labels = titles.map((t) => plain(t.replace(/\b(?:no|number)\b\.?|\b[A-Z/-]*\d[A-Z0-9/-]*/gi, '')))
  return named(NOT_PAYABLE, labels) ?? named(OTHER_PAPERS, [...titles.map(plain), ...labels.filter((_, i) => titles[i] === titles[i].toUpperCase())])
}

const DEAD = String.raw`cancell?ed|void|voided|withdrawn|superseded|annulled|revoked|invalid|replaced|no\s+longer\s+\w+|(?:raised|issued|sent|made|generated)\s+(?:in|by)\s+(?:error|mistake)|wrongly\s+\w+`
const THIS = String.raw`(?:this|the\s+(?:above|attached|enclosed))\s+(?:tax\s+)?(?:invoice|bill|document|copy|one)`
const KINDS: [string, string][] = [['proforma invoice', String.raw`pro[\s-]?forma`], ['draft', 'draft|provisional|preliminary'], ['sample', 'sample|specimen|test|dummy'], ['quotation', 'quotation|quote|estimate']]
const UNLESS = /^\s*(?:\w+\s+){0,2}?(?:if|unless|without|until|till|when|after)\b/i
/** Papers next to an invoice that can be cancelled or a draft themselves. */
const ANOTHER_PAPER = /\b(?:cheque|order|p\.?o|e-?way(?:\s+bill)?|quotation|challan|demand|bank|booking|delivery|shipment)\W*$/i
const NO_INVOICE: [string, RegExp][] = [
  ...KINDS.map(([kind, words]): [string, RegExp] => [kind, has(String.raw`this\s+(?:(?:invoice|bill|document|copy)\s+)?is\s+(?!not\b)(?:\w+\s+){0,4}?(?:a|an|only|generated|the)\s+(?:\w+\s+){0,2}?(?:${words})(?!\s+(?:no\b|number|ref))`)]),
  // "This invoice was raised in error", but not "This invoice replaces KTS-3990, which was cancelled" or "... cannot be cancelled"
  [CANCELLED, has(THIS, String.raw`\s(?:(?!\b(?:replac(?:es|ing)|supersedes|against|place|instead|lieu|not|cannot|be|if|unless)\b)[^,;]){0,40}?\b(?:${DEAD})`)],
  [CANCELLED, /^\W*(?:the\s+)?(?:tax\s+)?(?:invoice|bill)\s+(?:(?:no\.?\s*)?\S*\d\S*\s+)?(?:(?:has\s+been|is|was|stands|now|hereby)\s+)*(?:cancell?ed|void|withdrawn)\b/i],
  [NOT_TO_PAY, has(String.raw`this\s+(?:tax\s+)?(?:invoice|bill|document)\s+is\s+(?:not\s+(?:valid|payable|final|to\s+be\s+paid)|invalid)`)],
  [CANCELLED, has(String.raw`(?:(?:treat|consider)\w*\s+${THIS}\s+(?:as\s+)?(?:${DEAD})|cancel\s+${THIS})`)],
  [NOT_TO_PAY, has(String.raw`(?:ignore|disregard|discard|destroy|delete|(?:do\s+not|don['’]t)\s+(?:process|book|accept|consider|use|post|enter|honou?r))\s+`, THIS)],
  [NOT_TO_PAY, has(THIS, String.raw`\s+(?:should|must|may)\s+not\s+be\s+(?:paid|processed|booked)|\b${THIS}\b[^;]{0,40}?\b(?:raised|issued|sent)\s+(?:in|by)\s+(?:error|mistake)`)],
  ['draft', has(String.raw`(?:final|actual|revised|corrected|(?<!original\s+)tax)\s+(?:tax\s+)?(?:invoice|bill)\s+(?:follows|to\s+follow|will\s+(?:follow|be\s+(?:issued|raised|sent|provided|shared)))\b[^;]*`)],
  [NOT_TO_PAY, has(String.raw`not\s+(?:a|an|the)\s+(?:\w+\s+){0,2}?(?:invoice|bill|(?:demand|request)\s+for\s+payment)`)],
  [NOT_TO_PAY, /^\W*(?:this\s+(?:is\s+)?(?:\w+\s+){0,2}?)?(?:not\s+payable|not\s+(?:valid\s+)?for\s+payment|(?:for\s+)?(?:quotation|information|reference|records?|testing|training|demo|approval|review)(?:\s+purposes?)?\s+only)\b/i],
]
const MARK: [string, RegExp][] = [[NOT_TO_PAY, /^\W*(?:NOT\s+VALID|INVALID|NOT\s+FOR\s+PAYMENT|DO\s+NOT\s+PAY)\W*$/], ['draft', /^\W*DRAFT(?:\s+(?:COPY|INVOICE|ONLY))?\W*$/], ['sample', /^\W*SPECIMEN(?:\s+(?:COPY|ONLY))?\W*$/], [CANCELLED, /^\W*(?:CANCELL?ED|VOID)(?:\s+(?:COPY|INVOICE))?\W*$/]]
/** "CANCELLED on 23 Dec 2026", "DRAFT - do not pay" */
const OPENING: [string, RegExp][] = [
  ['draft', /^\W*draft\b\s*(?:$|[-–—:.]|only\b|not\b|do\b|for\b|v\w*\s?\d|version\b|copy\b|invoice\b|bill\b)/i], ['sample', /^\W*specimen\s+(?:copy|invoice|bill|only|for)\b/i],
  ['proforma invoice', /^\W*pro[\s-]?forma(?:\s+invoice)?\s*(?:$|\.|[-–—]\s+(?!\S*\d)|only\b|for\b)/i], [CANCELLED, /^\W*(?:cancell?ed|void)\s*(?:$|[-–—:.]|on\b|by\b|do\b|see\b|and\s+replaced\b)/i],
]
const STATUS: [string, RegExp][] = [['draft', /((?:\S+\s+){0,3})\bstatus\W+draft\b/i], [CANCELLED, /((?:\S+\s+){0,3})\bstatus\W+(?:cancell?ed|void)\b/i]]

/** A stamp or a remark that says this is no invoice to pay: cancelled, a draft, "not a demand for payment". */
export function notFinal(rows: Row[], number: string | null, items: Set<number>): { kind: string; says: string } | null {
  for (let r = 0; r < rows.length; r++) {
    const all = cells(rows[r])
    for (const [kind, mark] of MARK) {
      const pressed = pressedOn(rows, r, mark)
      if (pressed) return { kind, says: pressed }
      const at = all.findIndex((c) => mark.test(textOf(c)))
      const label = at < 0 ? '' : [all[at - 1], above(rows, r, all[at])].map((c) => (c ? textOf(c) : '')).join(' ')
      if (at >= 0 && !/:\s*$/.test(all[at - 1] ? textOf(all[at - 1]) : '') && !ANOTHER_PAPER.test(label)) return { kind, says: textOf(all[at]).trim() }
    }
    const status = STATUS.map(([kind, re]) => ({ kind, m: textOf(rows[r]).match(re) })).find(({ m }) => m && !ANOTHER_PAPER.test(m[1]))
    if (status) return { kind: status.kind, says: status.m![0].trim() }
  }
  for (const s of sentences(rows, items)) {
    for (const [kind, re] of [...OPENING, ...NO_INVOICE]) {
      const m = s.match(re)
      if (m && !UNLESS.test(s.slice(m.index! + m[0].length)) && !/\b(?:if|unless|when)\b/i.test(s.slice(0, m.index)) && !aboutAnother(s, number)) return { kind, says: quote(s) }
    }
  }
  return null
}

// ---------------------------------------------------------------- already paid

const PAID = /\b(?:paid\s+in\s+full|fully\s+paid|already\s+(?:been\s+)?paid|(?:has|have)\s+been\s+paid|payment\s+received|received\s+(?:(?:your|the|full|with\s+thanks)\s+)*payment|(?:invoice|bill|amount|payment)\s+(?:has\s+been|is|was)\s+(?:already\s+|fully\s+)?settled|(?:no|nil|zero)\s+(?:amount|balance|payment)\s+(?:is\s+)?(?:now\s+)?(?:due|payable|outstanding)|status\W+(?:fully\s+)?paid|(?:cheque|payment)\s+(?:has\s+)?(?:been\s+)?cleared|charged\s+to\s+your\s+card|received\s+(?:rs\.?|inr|₹)\s*\d[\d,.]*|paid\s+(?:on\s+\d+|(?:via|through|vide|by)\s+(?:neft|rtgs|imps|upi|cheque|card|cash|bank)))\b/gi
/** "Our property until paid in full" and "must be paid in full by" are terms, not facts. "Freight paid" is about something else. */
const CONDITION = /\b(?:until|till|unless|if|when|once|not|no|before|after|upon|within|must|should|shall|will|to\s+be|is\s+to|only|any|freight|carriage|duty|earlier|previous|last)\b/i
const STAMP = /^\W*(?:PAID(?:\s+IN\s+FULL)?|FULLY\s+(?:PAID|SETTLED|ADJUSTED)|SETTLED|CLEARED|NO\s+DUES|(?:PAYMENT|AMOUNT|CASH)\s+(?:RECEIVED|PAID)|Paid in full|Fully paid)\W*$/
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

/** What was done with the money ... */
const DONE = String.raw`(?:settled|adjusted|cleared|squared|(?:set|knocked|written|netted)[\s-]?off|discharged|debited|deducted|recovered|liquidated|netted|appropriated|covered|taken|realised|realized|collected|prepaid|paid)`
const MOVED = String.raw`(?:${DONE}|received|credited|used|utilised|applied|completed?|made|done|encashed|waived|transferred|remitted|successful|processed|reached|acknowledged)`
/** ... and what counts as the money, or as the bill. */
const MONEY = String.raw`(?:payment|amount|money|sum|cash|cheque|chq|advance|deposit|dues|balance|neft|rtgs|imps|upi|utr|prepayment|settlement|transaction)`
const MEANS = String.raw`(?:${MONEY}|dd|demand\s+draft|wallet|card|online|credit\s+(?:note|balance)|bank\s+transfer|your\s+(?:\w+\s+)?(?:account|ledger|balance))`
const WHOLE = String.raw`(?:(?:this|the|your|full|entire|total)\s+)+(?:tax\s+)?(?:invoice|bill|amount|payment|balance|dues|value|sum)`
/** "This invoice", but not "GST on this invoice" */
const THE_BILL = new RegExp(String.raw`(?<!\b(?:on|of|in|for|from|per|with)\s+)\b${WHOLE}\b|^\W*(?:payment|money|dues|cheque|cash|settlement)\s+(?:(?:was|has|have|been|already|duly|fully|is)\s+)*${MOVED}\b`, 'i')
/** Any sentence that says the money has moved. Listing the ways to say "paid" never ends, so everything counts that is not ruled out below. */
const SETTLED = [
  has(MONEY, String.raw`\b[^;]{0,40}?\b`, MOVED), // "Your deposit has been adjusted", "Payment complete"
  has(DONE, String.raw`\b[^;]{0,40}?\b`, MEANS), // "Settled against advance dated 1 Dec"
  has(String.raw`(?:received|credited)\b[^;]{0,40}?\b`, MONEY), // "Received with thanks the full amount"
  has(String.raw`(?:invoice|bill|account)\b[^;]{0,25}?\b(?:closed|`, DONE, ')'), // "Account squared off", "This bill stands settled"
  has(String.raw`(?:${WHOLE}|your\s+account)\s+(?:is|stands)\s+(?:now\s+)?(?:nil|zero|clear|square)`),
  has(String.raw`(?:acknowledge|confirm)\w*\s+(?:the\s+)?receipt\s+of\s+(?:\w+\s+){0,3}?`, MONEY),
  new RegExp(String.raw`^\W*(?:(?:already|fully|duly|you|have)\s+)*(?!paid[\s-]up\b|(?:cleared|collected|covered|taken|recovered)\b)${DONE}\b(?=\W+\w|(?<=\s\w+))`, 'i'), // "Paid by Mr. Example at the counter", "Already settled"
  new RegExp(String.raw`^\W*already\s+${MOVED}\b`, 'i'),
  has(String.raw`(?:card|wallet|account)\b[^;]{0,20}?\bcharged|charged\s+to\b[^;]{0,20}?\b(?:card|wallet|account)`),
  has(MONEY, String.raw`\s+(?:is\s+)?already\s+(?:with|in)`),
  has(String.raw`got\s+(?:the|your|full)\s+(?:\w+\s+)?`, MONEY),
  has(String.raw`prepaid\s+(?:order|invoice|bill|by|via|through|online)|(?:order|fully)\s+(?:was\s+|is\s+)?prepaid`),
]
/** None is due, or do not pay. These can stand in two cells: "Payment Status:" and "Settled". */
const NOTHING_DUE = [
  has(String.raw`(?:nothing|no(?:\s+(?:further|more|other|additional))?\s+(?:amounts?|payments?|sum|balance|dues|money))\b(?:\s+\w+){0,3}?\s+(?:due|payable|outstanding|owed|owing|pending|required|needed|necessary|to\s+(?:pay|be\s+paid))`),
  has(String.raw`(?:balance|outstanding|dues?|payable)\b[^;]{0,30}?\b(?:nil|zero)`),
  has(String.raw`(?:nil|zero)\s+(?:balance|dues?|outstanding)|no\s+(?:balance|dues|outstanding)\W*$|(?:needs?|requires?)\s+no\s+(?:further\s+)?payment|owe\w*\s+(?:us\s+)?nothing`),
  has(String.raw`(?<!\b(?:advance|cash|part)\s+)payments?\s+(?:is\s+|are\s+)?not\s+(?:required|needed|necessary|due)`),
  has(String.raw`(?:do\s+not|don['’]t|need\s+not)\s+(?:make\s+(?:any\s+)?)?pay(?:ment)?(?:\s+(?:again|(?:against\s+|on\s+)?this\s+(?:invoice|bill|amount))|\s*$)`),
  /(?<!\b(?:order|delivery|shipment|dispatch|e-?way|po)\s+)\b(?:status|payment)\s*[:–-]\s*(?:fully\s+)?(?:settled|closed|cleared|adjusted|received|completed?|done|made|no\s+dues)\b/i,
]
/** Parts of a bill, or other matters. "Freight adjusted by credit note" does not pay this invoice. */
const PART_OF_BILL = /\b(?:freight|carriage|delivery|deliveries|duty|transport\w*|install\w*|insurance|interest|octroi|toll|customs|commission|warranty|reverse\s+charge|tds|tcs|gst|tax|rates?|prices?|differences?|shortages?|claims?|returns?|damaged?|damages|rejected|disputes?|discounts?|schemes?|round\w*|statutory|previous|opening|old|older|goods|materials?|quantity|qty|stock|points|charges)\b/i
/** What may still happen, or holds in general: "Payment made by cheque is subject to realisation". */
const LATER = /\b(?:until|till|unless|if|when|once|must|should|shall|will|to\s+be|can|may|any|within|not|never|subject\s+to|in\s+favou?r\s+of|only)\b/i
const HABIT = /\b(?:are|be|being|gets?)\b[^,]*$|(?<!\b(?:your|this|the)\b.{0,40})\bis\s+(?:\w+\s+)?$/i
const ZERO = /^\W*(?:(?:rs|inr)\b\.?\s*)?(?:0+(?:\.0+)?(?![\d.,])|nil\b|-\s*$)/i

/** The sentence that says the money has moved or that none is due, or null. */
function settledIn(sentence: string, number: string | null, checks: RegExp[]): string | null {
  for (const re of checks) {
    const m = sentence.match(re)
    if (!m) continue
    const fact = checks === SETTLED
    const before = sentence.slice(0, m.index), about = before + m[0], rest = sentence.slice(m.index! + m[0].length)
    const bill = THE_BILL.test(about)
    if (LATER.test(fact ? sentence.replace(/\bnot\s+(?:required|needed)\b/gi, '') : before) || /^\s*(?:after|later|late|beyond|before|until|till|unless|if)\b/i.test(rest)) continue
    if (fact && (ZERO.test(rest) || /\bno\s+(?:\w+\s+)?$/i.test(before) || /^\W*(?:please|kindly)\b/i.test(sentence))) continue
    // "Claims are settled by credit note" is a habit, not a fact about this invoice.
    if (!bill && (PART_OF_BILL.test(about) || PART_OF_BILL.test(rest) || (fact && HABIT.test(about.replace(/\s*\S+$/, ' '))))) continue
    if (aboutAnother(sentence, number)) continue
    return quote(sentence)
  }
  return null
}

/** What the page says about being paid already, or null. `number` is this invoice's own number, because "Invoice KTS-3990 has been paid" is about another one. */
export function paidRemark(rows: Row[], number: string | null, items: Set<number>): string | null {
  for (let r = 0; r < rows.length; r++) {
    const pressed = pressedOn(rows, r, STAMP)
    if (pressed) return pressed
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
      if (aboutAnother(before, number) || /\b(?:tax(?:es)?|gst|insurance|cess|royalty|statutory\s+dues)\s*$/i.test(before)) continue
      const next = text.slice(m.index + m[0].length)
      if (!CONDITION.test(before) && !/^\s*(?:after|later|late|beyond|within|before|until|till|unless)\b/i.test(next)) return m[0].replace(/\s+/g, ' ')
    }
    for (const cell of [textOf(rows[r]), ...parts.map(textOf)]) {
      const m = PART_PAID.map((re) => cell.match(re)).find((x) => x && !TERM.test(cell.slice(0, x.index! + x[0].length)) && sumIn(x[0]) > 0)
      if (m) return m[0].replace(/\s+/g, ' ')
    }
  }
  const all = sentences(rows, items)
  for (const s of all) {
    const says = settledIn(s, number, SETTLED)
    if (says) return says
  }
  for (const s of [...all, ...rows.map(textOf)]) {
    const says = settledIn(s, number, NOTHING_DUE)
    if (says) return says
  }
  return null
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
