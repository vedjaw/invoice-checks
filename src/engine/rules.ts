/** Every check, as plain functions: values in, findings out. No AI and no database. */
import { sameCompany } from '../company'
import { BUYER, RULES } from '../config'
import { CANCELLED, NOT_TO_PAY } from '../read/notices'
import { isDate } from '../read/parse'
import type { Amount, ReadInvoice } from '../read/types'
import { cleanNumber, cleanUnit, usesOf, type InvoiceLine, type Match, type POLine, type Use } from './matching'

export type Result = 'HOLD' | 'REJECT' | 'NOTE'
export interface Finding {
  rule: string
  result: Result
  headline: string
  detail: string
  next?: string
  amount?: number
  /** The PO this is about, as printed. Left out when the whole invoice is affected. */
  po?: string
  line?: number
}
export interface Vendor {
  vendor_id: string
  legal_name: string
  gstin: string
  contact_phone: string
  bank_account: string
  bank_ifsc: string
  status: string
}
export interface PurchaseOrder {
  po_id: string
  vendor_id: string
  currency: string
  status: string
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const add = (values: number[]) => round2(values.reduce((a, b) => a + b, 0))
export const money = (n: number) => (n < 0 ? '-' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(round2(n)) ? 0 : 2, maximumFractionDigits: 2 })
const near = (a: number, b: number) => Math.abs(a - b) <= RULES.rounding + 1e-9

// ---------------------------------------------------------------- reading

/** A phone number read as a price, or 31 November. No invoice has these and the database cannot hold them, so they count as not readable. */
export function withinReason(inv: ReadInvoice): ReadInvoice {
  const unsure = new Set(inv.unsure)
  const fits = <T extends number | null>(n: T, most: number, what: string): T | null => {
    if (n === null || Math.abs(n) < most) return n
    unsure.add(what)
    return null
  }
  const amounts = (all: Amount[]) => all.map((a) => ({ ...a, amount: fits(a.amount, RULES.maxAmount, a.label) ?? RULES.maxAmount }))
  const lines = inv.lines.map((l, i) => ({
    ...l, quantity: fits(l.quantity, RULES.maxQuantity, `quantity of line ${i + 1}`), unitPrice: fits(l.unitPrice, RULES.maxAmount, `price of line ${i + 1}`),
    lineDiscount: fits(l.lineDiscount, RULES.maxAmount, `discount of line ${i + 1}`) ?? 0, lineTotal: fits(l.lineTotal, RULES.maxAmount, `total of line ${i + 1}`),
  }))
  const total = fits(inv.total, RULES.maxAmount, 'total'), discount = fits(inv.discount, RULES.maxAmount, 'discount') ?? 0
  const invoiceDate = inv.invoiceDate && isDate(inv.invoiceDate) ? inv.invoiceDate : null
  return { ...inv, lines, total, discount, invoiceDate, charges: amounts(inv.charges), taxes: amounts(inv.taxes), unsure: [...unsure] }
}

export function checkReading(inv: ReadInvoice): Finding[] {
  const found: Finding[] = []
  const missing = [!inv.invoiceNumber && !inv.documentKind && 'invoice number', !inv.invoiceDate && 'invoice date', inv.total === null && 'total', !inv.lines.length && 'line items'].filter(Boolean)
  if (missing.length) {
    found.push({ rule: 'R2', result: 'HOLD', headline: `Missing ${missing.join(' and ')}`, detail: `No usable value was found for: ${missing.join(', ')}.`, next: 'Check the document, or ask the vendor for a clearer copy' })
  }
  if (inv.unsure.length) {
    found.push({ rule: 'R3', result: 'HOLD', headline: 'Some values are hard to read', detail: `The text recognition was not sure about: ${inv.unsure.join(', ')}.`, next: 'Check these values against the document' })
  }
  return found
}

/** Is this an invoice at all, is it still to be paid, and is it ours to pay? */
export function checkDocument(inv: ReadInvoice): Finding[] {
  const found: Finding[] = []
  if (inv.documentKind) {
    const kind = `${/^[aeiou]/.test(inv.documentKind) ? 'an' : 'a'} ${inv.documentKind}`
    const credit = inv.documentKind === 'credit note', cancelled = inv.documentKind === CANCELLED
    const says = inv.documentRemark ? `It says "${inv.documentRemark}".` : `The title says ${cancelled ? 'cancelled' : inv.documentKind}.`
    found.push({
      rule: 'R4', result: 'HOLD', headline: cancelled ? 'This invoice was cancelled' : inv.documentKind === NOT_TO_PAY ? 'Marked as not for payment' : `This is ${kind}, not an invoice`, amount: inv.total ?? undefined,
      detail: `${says} ${credit ? 'The vendor owes this amount to us, so it must not be paid.' : cancelled ? 'A cancelled invoice must not be paid.' : 'Only a final tax invoice can be paid.'}`,
      next: credit ? 'Set it off against the invoice it belongs to' : cancelled ? 'Ask the vendor if another invoice replaces it' : 'Ask the vendor for the tax invoice',
    })
  }
  if (inv.paidRemark || inv.paidAmount) {
    const says = [inv.paidRemark && `It says "${inv.paidRemark}".`, inv.paidAmount && `${money(inv.paidAmount)} is shown as paid.`].filter(Boolean).join(' ')
    found.push({ rule: 'R5', result: 'HOLD', headline: 'This may already be paid', detail: `${says} Paying the full total would pay twice.`, next: 'Check earlier payments to this vendor', amount: inv.paidAmount || (inv.total ?? undefined) })
  }
  if (inv.billedTo === 'OTHER') {
    found.push({ rule: 'R6', result: 'HOLD', headline: 'Billed to another company', detail: `The invoice is billed to ${inv.billedToName ?? 'someone else'}, not to ${BUYER.name}.`, next: 'Send it back to the vendor', amount: inv.total ?? undefined })
  } else if (inv.billedTo === 'NOT_FOUND') {
    found.push({ rule: 'R6', result: 'HOLD', headline: 'Our name is not on the invoice', detail: `${BUYER.name} was not found on it, so it is not clear who this is billed to.`, next: 'Check who the invoice is addressed to', amount: inv.total ?? undefined })
  }
  return found
}

// ---------------------------------------------------------------- vendor

/** The tax number finds the vendor and the name has to agree. Tax numbers are printed on every invoice, so one alone proves nothing. */
export function findVendor(name: string | null, gstin: string | null, vendors: Vendor[], alsoRead: string[] = []): { vendor: Vendor | null; how: string; finding?: Finding } {
  const byTax = gstin && vendors.find((v) => v.gstin === gstin)
  const agrees = byTax && [name, ...alsoRead].some((n) => n && sameCompany(n, byTax.legal_name))
  if (byTax && !agrees && !name) {
    return { vendor: byTax, how: '', finding: { rule: 'V6', result: 'HOLD', headline: 'Vendor name could not be read', detail: `Tax number ${gstin} belongs to ${byTax.legal_name}, but no company name could be read on the invoice to confirm it.`, next: 'Check who sent the invoice' } }
  }
  if (byTax && !agrees) {
    return {
      vendor: byTax, how: '',
      finding: {
        rule: 'V5', result: 'HOLD', headline: 'Company name does not match the tax number',
        detail: `The invoice is from ${name}, but tax number ${gstin} belongs to ${byTax.legal_name} on our vendor list.`,
        next: `Call ${byTax.legal_name} on the number we already have (${byTax.contact_phone}) and ask if this invoice is theirs`,
      },
    }
  }
  if (byTax) return { vendor: byTax, how: 'tax number (GSTIN), and the name agrees' }
  const byName = name && vendors.find((v) => sameCompany(name, v.legal_name))
  if (byName && !gstin) return { vendor: byName, how: 'name, because the tax number was not readable' }
  if (byName) {
    return { vendor: byName, how: 'name', finding: { rule: 'V3', result: 'HOLD', headline: 'Vendor tax number does not match', detail: `The name matches ${byName.legal_name}, but the invoice shows tax number ${gstin}. Our record says ${byName.gstin}.`, next: "Check the vendor's tax registration" } }
  }
  return { vendor: null, how: '', finding: { rule: 'V1', result: 'HOLD', headline: 'Vendor not found', detail: `${name ?? 'The vendor on this invoice'} is not on the approved vendor list.`, next: 'Check whether this vendor should be onboarded' } }
}

export function checkVendor(vendor: Vendor, inv: ReadInvoice): Finding[] {
  const found: Finding[] = []
  if (vendor.status !== 'ACTIVE') {
    const status = vendor.status.toLowerCase()
    found.push({ rule: 'V2', result: 'HOLD', headline: `Vendor is ${status}`, detail: `${vendor.legal_name} is marked ${status}.`, next: 'Check with procurement' })
  }
  const differs = (printed: string | null, ours: string) => printed !== null && cleanNumber(printed) !== cleanNumber(ours)
  const unread = inv.bankUnread ?? (inv.bankIfsc && !inv.bankAccount ? ['account number'] : [])
  // Every account counts. A new one is sometimes printed below the old one.
  const accounts = [inv.bankAccount, ...(inv.bankAccounts ?? [])], ifscs = [inv.bankIfsc, ...(inv.bankIfscs ?? [])]
  if (accounts.some((x) => differs(x, vendor.bank_account)) || ifscs.some((x) => differs(x, vendor.bank_ifsc))) {
    found.push({
      rule: 'V4', result: 'HOLD', headline: 'Bank details have changed', amount: inv.total ?? undefined,
      detail: `${new Set(accounts.filter(Boolean)).size > 1 ? 'The invoice prints more than one bank account, and not all of them are' : 'The bank details on the invoice are not the ones'} on our vendor record. This is a common fraud pattern.`,
      next: `Call the vendor on the number we already have (${vendor.contact_phone}), not one printed on the invoice`,
    })
  } else if (unread.length) {
    found.push({ rule: 'V7', result: 'HOLD', headline: unread.includes('account number') ? 'Bank account number could not be read' : 'IFSC could not be read', detail: `The invoice shows bank details, but the ${unread.join(' and ')} could not be read, so it cannot be compared with our vendor record.`, next: 'Compare the bank details on the document with our vendor record' })
  }
  const upi = inv.upiIds?.join(', ')
  if (inv.otherWayToPay || (upi && !accounts.some(Boolean))) {
    found.push({
      rule: 'V8', result: 'HOLD', headline: 'Asks to be paid in another way', amount: inv.total ?? undefined,
      detail: `${inv.otherWayToPay ? `The invoice says "${inv.otherWayToPay}".` : `The invoice shows only a UPI ID, ${upi}, and no bank account.`} That cannot be compared with the bank account on our vendor record. This is a common fraud pattern.`,
      next: `Call the vendor on the number we already have (${vendor.contact_phone}), not one printed on the invoice`,
    })
  } else if (upi) {
    found.push({ rule: 'V8', result: 'NOTE', headline: 'A UPI ID is printed too', detail: `The invoice also shows the UPI ID ${upi}, which is not on our vendor record. Pay to the bank account on our record.` })
  }
  return found
}

// ---------------------------------------------------------------- duplicates

export interface OtherInvoice {
  vendor_invoice_number: string | null
  clean_invoice_number: string | null
  invoice_date: string | null
  invoice_total: number | null
  status: string
}

const YEARS = /(?<!\d)(?:20)?(\d{2})\s?[-/]\s?(?:20)?(\d{2})(?!\d)/
const REVISION = /^(?:(?:R|REV|REVISED|V|COPY|DUP|DUPLICATE|AMENDED)\d?|[A-Z])$/

/** The letters and digits of an invoice number, one by one, with its financial year (26-27) taken out. Letters that look like digits are read as digits. */
function numberParts(text: string): { parts: string[]; year: string | null } {
  const m = text.match(YEARS)
  const year = m && Number(m[2]) === Number(m[1]) + 1 ? m : null
  const rest = year ? text.replace(year[0], ' ') : text
  const parts = (rest.toUpperCase().match(/[A-Z0-9]+/g) ?? []).flatMap((p, i) => {
    const m = i && REVISION.test(p) ? null : p.match(/^([A-Z]*?)(\d[\dOIL]*)([A-Z]+\d?)?$/)
    return m ? [m[1], m[2].replace(/O/g, '0').replace(/[IL]/g, '1'), m[3]].filter(Boolean) : [p]
  })
  return { parts, year: year && year[1] }
}

/** KTS-4001 and KTS-4001-R1, KTS-4001/26-27 or KTS-4OO1. "revised" is a copy that replaces the first, so its amount may differ. */
export function nearNumber(a: string, b: string): 'same' | 'revised' | null {
  const [x, y] = [numberParts(a), numberParts(b)]
  if (x.year && y.year && x.year !== y.year) return null // the series starts again every year
  const [short, long] = x.parts.length <= y.parts.length ? [x.parts, y.parts] : [y.parts, x.parts]
  if (!short.some((p) => /\d/.test(p))) return null
  // "4001" for KTS-4001: only the letters in front are missing
  if (short.every((p, i) => p === long[long.length - short.length + i]) && !long.slice(0, long.length - short.length).some((p) => /\d/.test(p))) return 'same'
  return short.every((p, i) => p === long[i]) && long.slice(short.length).every((p) => REVISION.test(p)) ? 'revised' : null
}

/** `others` are the same vendor's approved, partly approved and held invoices. */
export function checkDuplicates(inv: ReadInvoice, others: OtherInvoice[]): Finding[] {
  const number = inv.invoiceNumber && cleanNumber(inv.invoiceNumber)
  const amount = inv.total ?? undefined
  const same = others.filter((o) => number && o.clean_invoice_number === number)
  const paid = same.find((o) => o.status !== 'ON_HOLD')
  if (paid) {
    const label = paid.vendor_invoice_number
    if (paid.invoice_total === inv.total) {
      return [{ rule: 'D2', result: 'REJECT', headline: `Duplicate of ${label}`, detail: `${label} from this vendor was already processed for the same amount, ${money(inv.total!)}.`, next: 'No action needed. Nothing will be paid twice', amount }]
    }
    return [{ rule: 'D3', result: 'HOLD', headline: `Invoice number ${label} was already used`, detail: `${label} was processed for ${money(paid.invoice_total ?? 0)}. This one is for a different amount.`, next: 'Ask the vendor to issue a new invoice number', amount }]
  }
  if (same.length) {
    return [{ rule: 'D4', result: 'HOLD', headline: `Another ${same[0].vendor_invoice_number} is on hold`, detail: 'This may be a corrected copy of an invoice that is still on hold.', next: 'Compare the two, then reject the one you do not need', amount }]
  }
  for (const o of others) {
    const near = inv.invoiceNumber && o.vendor_invoice_number && nearNumber(inv.invoiceNumber, o.vendor_invoice_number)
    if (!near || (near === 'same' && o.invoice_total !== inv.total)) continue
    const label = o.vendor_invoice_number
    return [{ rule: 'D6', result: 'HOLD', headline: `Looks like ${label} again`, detail: `${inv.invoiceNumber} is almost the same number as ${label} from this vendor, which was for ${money(o.invoice_total ?? 0)}. It may be a ${near === 'revised' ? 'revised ' : ''}copy of it.`, next: 'Compare the two invoices before paying', amount }]
  }
  const twin = others.find((o) => inv.total !== null && o.invoice_total === inv.total && o.invoice_date === inv.invoiceDate)
  if (twin) {
    return [{ rule: 'D5', result: 'HOLD', headline: `Possible duplicate of ${twin.vendor_invoice_number}`, detail: `Same vendor, date and total as ${twin.vendor_invoice_number}, but a different number.`, next: 'Compare the two invoices', amount }]
  }
  return []
}

// ---------------------------------------------------------------- purchase orders

/** `printed` is what the invoice says. `id` is the PO being used, which differs only if a person corrected it. */
export function checkPO(printed: string, id: string, po: PurchaseOrder | undefined, vendor: Vendor): Finding | null {
  if (!po) return { rule: 'P2', result: 'HOLD', po: printed, headline: `${id} not found`, detail: `The invoice quotes ${id}, which is not in our purchase orders.`, next: 'Ask the vendor to confirm the PO number' }
  if (po.vendor_id !== vendor.vendor_id) {
    // Never say whose PO it is.
    return { rule: 'P3', result: 'HOLD', po: printed, headline: `${id} is not valid for this vendor`, detail: `${id} could not be validated against this vendor's account.`, next: 'Ask the vendor to confirm the PO number' }
  }
  if (po.status === 'CANCELLED') return { rule: 'P4', result: 'REJECT', po: printed, headline: `${id} is cancelled`, detail: `${id} was cancelled, so nothing can be billed to it.`, next: 'Tell the vendor the PO was cancelled' }
  if (po.status !== 'OPEN') return { rule: 'P5', result: 'HOLD', po: printed, headline: `${id} is ${po.status.toLowerCase()}`, detail: `${id} is ${po.status.toLowerCase()} and not open for invoices.`, next: 'Check with procurement' }
  return null
}

// ---------------------------------------------------------------- lines and quantities

/**
 * Arithmetic, unit and price on each line. `poOf` gives the PO each line counts towards.
 * The price compared is always the one before any discount, so a discount can never hide a price increase.
 */
export function checkLines(matches: Match[], poOf: (line: InvoiceLine) => string, discount = 0): Finding[] {
  const found: Finding[] = []
  let small = 0
  for (const { line, poLine } of matches) {
    const at = { po: poOf(line), line: line.line_no }
    const name = `"${line.description}"`
    if (line.quantity === null || line.unit_price === null || line.line_total === null) {
      found.push({ ...at, rule: 'L6', result: 'HOLD', headline: 'A line is incomplete', detail: `${name} is missing a quantity, price or total.`, next: 'Ask the vendor for a corrected invoice' })
      continue
    }
    if (line.quantity <= 0 || line.unit_price < 0 || line.line_total < 0) {
      found.push({ ...at, rule: 'L6', result: 'HOLD', headline: 'A line is negative or zero', detail: `${name} looks like a credit or correction, which needs a person.`, next: 'Check this line with the vendor' })
    }
    const expected = round2(line.quantity * line.unit_price - line.line_discount)
    if (!near(expected, line.line_total)) {
      found.push({ ...at, rule: 'L6', result: 'HOLD', headline: 'A line does not add up', detail: `${name} should come to ${money(expected)} but shows ${money(line.line_total)}.`, next: 'Ask the vendor for a corrected invoice', amount: Math.abs(expected - line.line_total) })
    }
    if (!poLine) continue
    if (line.unit && cleanUnit(line.unit) !== cleanUnit(poLine.unit_of_measure)) {
      found.push({ ...at, rule: 'L3', result: 'HOLD', headline: 'Units do not match', detail: `${name} is billed per ${line.unit}, but the PO is per ${poLine.unit_of_measure}.`, next: 'Confirm the pack size with the vendor' })
    }
    const price = line.net_price ?? line.unit_price
    const billed = money(price) + (price === line.unit_price ? '' : ' before tax')
    const over = round2((price - poLine.unit_price) * line.quantity)
    if (price - poLine.unit_price > (poLine.unit_price * RULES.pricePct) / 100 + 1e-9) {
      found.push({ ...at, rule: 'L5', result: 'HOLD', headline: 'Price is above the PO', detail: `${name} is billed at ${billed}. The PO price is ${money(poLine.unit_price)}.${discount || line.line_discount ? ' The discount does not change this, because prices are compared before discounts.' : ''}`, next: 'Ask the vendor to bill at the PO price', amount: over })
    } else if (over > 0) small = round2(small + over)
    else if (price < poLine.unit_price * (1 - RULES.lowPricePct / 100)) {
      found.push({ ...at, rule: 'L5', result: 'HOLD', headline: 'Price is far below the PO', detail: `${name} is billed at ${billed}, but the PO price for "${poLine.description}" is ${money(poLine.unit_price)}. It may be a different item, or priced per another unit.`, next: 'Check that this is the item on the PO' })
    } else if (over < 0) found.push({ ...at, rule: 'L5', result: 'NOTE', headline: 'Price is below the PO', detail: `${name} is billed at ${billed}, below the PO price of ${money(poLine.unit_price)}.` })
  }
  if (small > RULES.priceInvoiceCap) {
    found.push({ rule: 'L5', result: 'HOLD', headline: 'Small price increases add up', detail: `Each line is within ${RULES.pricePct}%, but together they are ${money(small)} over. The limit is ${money(RULES.priceInvoiceCap)}.`, next: 'Ask the vendor to bill at the PO price', amount: small })
  } else if (small > 0) found.push({ rule: 'L5', result: 'NOTE', headline: 'Price is slightly above the PO', detail: `${money(small)} over the PO price in total, which is within the limit.` })
  return found
}

/** Two invoice lines can point at the same PO line, so add them up. */
export function billedPerPOLine(matches: Match[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const { poLine, quantity } of matches.flatMap(usesOf)) totals.set(poLine.po_line_id, (totals.get(poLine.po_line_id) ?? 0) + quantity)
  return totals
}

/** The cumulative check. Billable now = the smaller of ordered and received, minus what earlier invoices already used. */
export function checkQuantities(poLines: POLine[], billing: Map<string, number>, approved: Map<string, number>, printedAs: (poId: string) => string): Finding[] {
  const found: Finding[] = []
  for (const p of poLines) {
    const now = billing.get(p.po_line_id) ?? 0
    if (now <= 0) continue
    const before = approved.get(p.po_line_id) ?? 0
    const ordered = p.quantity_ordered - p.cancelled_quantity
    const total = before + now
    const history = `Earlier invoices used ${before}, this one adds ${now}.`
    const at = { result: 'HOLD' as const, po: printedAs(p.po_id) }
    if (total > ordered) {
      const left = Math.max(ordered - before, 0)
      found.push({
        ...at, rule: 'Q1', headline: `Billed ${total} of ${ordered} ordered`, detail: `${p.po_id} is for ${ordered} × "${p.description}". ${history}`,
        next: left ? `Ask the vendor for a corrected invoice for ${left}` : 'Ask the vendor why this was billed. The PO is already fully used', amount: round2((total - ordered) * p.unit_price),
      })
    } else if (total > p.received) {
      found.push({ ...at, rule: 'Q2', headline: `Only ${p.received} of ${total} billed have arrived`, detail: `"${p.description}": ${p.received} received. ${history}`, next: 'Wait for the goods, then check this invoice again', amount: round2((total - p.received) * p.unit_price) })
    }
  }
  return found
}

// ---------------------------------------------------------------- bundled lines

export interface Rest {
  poId: string
  left: Use[]
  worth: number
}

/** What is still open on each PO, after earlier invoices and the other lines of this one. */
export function restOfPOs(candidates: POLine[], approved: Map<string, number>, billing: Map<string, number>): Rest[] {
  return [...new Set(candidates.map((p) => p.po_id))].map((poId) => {
    const left = candidates.filter((p) => p.po_id === poId).flatMap((poLine) => {
      const quantity = poLine.quantity_ordered - poLine.cancelled_quantity - (approved.get(poLine.po_line_id) ?? 0) - (billing.get(poLine.po_line_id) ?? 0)
      return quantity > 0 ? [{ poLine, quantity }] : []
    })
    return { poId, left, worth: add(left.map((u) => u.quantity * u.poLine.unit_price)) }
  })
}

/** The one PO whose open value equals the price of this line. Two that fit are never guessed between. */
export function findBundle(line: InvoiceLine, rest: Rest[]): Rest | null {
  const fits = rest.filter((x) => x.left.length && line.net_total !== null && near(x.worth, line.net_total))
  return fits.length === 1 ? fits[0] : null
}

/** A bundle always waits for a person, even when the price fits. */
export function bundleFinding(line: InvoiceLine, fit: Rest | null, rest: Rest[]): Finding {
  const at = { rule: 'L4', result: 'HOLD' as const, line: line.line_no, amount: line.net_total ?? undefined }
  const start = `"${line.description}" is one price for several items.`
  if (fit) return { ...at, headline: `Line ${line.line_no} is a bundle`, detail: `${start} It equals everything still open on ${fit.poId}, ${money(fit.worth)} before tax.`, next: 'Check what was delivered, then confirm the match' }
  const [only] = rest
  const why = rest.length !== 1 ? 'It does not equal what is still open on any one PO.' : !only.left.length ? `Nothing is still open on ${only.poId}.` : `It is ${money(line.net_total ?? 0)} before tax, but ${money(only.worth)} is still open on ${only.poId}.`
  return { ...at, headline: `Line ${line.line_no} is a bundle that does not fit the PO`, detail: `${start} ${why}`, next: 'Ask the vendor for an invoice that lists each item' }
}

// ---------------------------------------------------------------- totals

export const withoutTax = (n: number) => round2(n / (1 + RULES.gstPct / 100))

function printed(inv: ReadInvoice) {
  const goods = add(inv.lines.map((l) => l.lineTotal ?? 0)), charges = add(inv.charges.map((c) => c.amount)), tax = add(inv.taxes.map((t) => t.amount))
  return { goods, charges, tax, sum: round2(goods - inv.discount + charges) }
}

/**
 * Do the printed prices already contain tax? The arithmetic decides, because "incl. GST" is also printed next to the total of normal invoices.
 * Tax on top: goods + tax = total. Tax inside: goods = total, and any tax shown is the part inside it.
 */
export function pricesIncludeTax(inv: ReadInvoice): boolean {
  const { tax, sum } = printed(inv)
  if (inv.total === null || inv.pricesIncludeTax === false || sum <= 0 || !near(sum, inv.total)) return false
  if (!inv.taxes.length) return true
  return !near(sum + tax, inv.total) && near(sum - withoutTax(sum), tax)
}

/** No tax shown and nothing said about it: the vendor may simply have forgotten the tax. A price far below the PO gives that away. */
export function checkForgottenTax(inv: ReadInvoice, matches: Match[]): Finding[] {
  if (inv.taxes.length || inv.pricesIncludeTax === true || !pricesIncludeTax(inv)) return []
  const low = matches.find(({ line, poLine }) => poLine && line.net_price !== null && line.net_price < poLine.unit_price * (1 - RULES.pricePct / 100))
  if (!low) return []
  return [{
    rule: 'T2', result: 'HOLD', headline: 'Tax may be missing', next: 'Ask the vendor whether the prices include tax',
    detail: `The invoice shows no tax and does not say that prices include it. If they do, "${low.line.description}" costs ${money(low.line.net_price!)} before tax, well below the PO price of ${money(low.poLine!.unit_price)}.`,
  }]
}

export interface Totals {
  goods: number
  discount: number
  charges: number
  tax: number
  calculated: number
  /** The printed prices contain tax. Everything above is then already without it. */
  included: boolean
}

export function addUp(inv: ReadInvoice): Totals {
  const sums = printed(inv)
  const included = pricesIncludeTax(inv)
  const net = included ? withoutTax : (n: number) => n
  const goods = net(sums.goods), discount = net(inv.discount), charges = net(sums.charges)
  const beforeTax = round2(goods - discount + charges)
  const tax = included && !inv.taxes.length ? round2(sums.sum - beforeTax) : sums.tax
  return { goods, discount, charges, tax, calculated: round2(beforeTax + tax), included }
}

export function checkTotals(inv: ReadInvoice, t: Totals): Finding[] {
  const found: Finding[] = []
  if (t.included) found.push({ rule: 'T2', result: 'NOTE', headline: 'Prices include tax', detail: `The prices on this invoice include ${RULES.gstPct}% tax, so it was taken out before comparing with the PO. ${money(t.tax)} of the total is tax.` })
  const limit = Math.min((t.goods * RULES.chargesPct) / 100, RULES.chargesCap)
  if (t.charges > limit) found.push({ rule: 'T1', result: 'HOLD', headline: 'Freight and other charges are high', detail: `Charges are ${money(t.charges)}. The limit is ${money(round2(limit))}.`, next: 'Confirm the charges with the buyer', amount: t.charges })
  const tax = round2(((t.goods - t.discount + t.charges) * RULES.gstPct) / 100)
  const wrong: Finding[] = []
  if (!near(tax, t.tax)) wrong.push({ rule: 'T2', result: 'HOLD', headline: 'Tax does not match the expected rate', detail: `At ${RULES.gstPct}% the tax should be ${money(tax)}. The invoice shows ${money(t.tax)}.`, next: 'Ask the vendor to check the tax', amount: Math.abs(tax - t.tax) })
  if (inv.total !== null && !near(t.calculated, inv.total)) wrong.push({ rule: 'T3', result: 'HOLD', headline: 'The total does not add up', detail: `The parts come to ${money(t.calculated)}, but the invoice says ${money(inv.total)}.`, next: 'Ask the vendor for a corrected invoice', amount: Math.abs(t.calculated - inv.total) })
  // A row that could not be read breaks both checks. Unless the right tax would fix the total, the tax is not the real problem.
  const taxExplainsIt = inv.total !== null && near(t.goods - t.discount + t.charges + tax, inv.total)
  found.push(...(taxExplainsIt ? wrong : wrong.reverse()))
  const [below] = inv.underTotal ?? []
  if (below && inv.total !== null) found.push({ rule: 'T5', result: 'HOLD', headline: 'An amount under the total is not explained', detail: `"${below.label}" shows ${money(below.amount)} under the total of ${money(inv.total)}. Part of this invoice may already be paid, or taken off.`, next: 'Check with the vendor how much is still to be paid', amount: Math.abs(below.amount) })
  if (inv.currency !== 'INR') found.push({ rule: 'T4', result: 'HOLD', headline: 'Currency differs from the PO', detail: `The invoice is in ${inv.currency}, but the PO is in INR.`, next: 'Check with the vendor' })
  return found
}

/** Any reject wins, then any hold, otherwise approve. */
export function decide(findings: Finding[]): 'APPROVED' | 'ON_HOLD' | 'REJECTED' {
  if (findings.some((f) => f.result === 'REJECT')) return 'REJECTED'
  return findings.some((f) => f.result === 'HOLD') ? 'ON_HOLD' : 'APPROVED'
}

/** Splits the invoice total between its POs in proportion to the goods, so every rupee lands in exactly one part. */
export function share(total: number, goods: number[]): number[] {
  const all = add(goods)
  const parts = goods.map((g) => (all ? round2((total * g) / all) : 0))
  if (parts.length) parts[parts.length - 1] = round2(total - add(parts.slice(0, -1)))
  return parts
}
