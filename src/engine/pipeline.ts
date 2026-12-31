/** The 7 steps from an uploaded file to a decision. Every step is saved as it runs, which is what the live view shows. */
import type { PGlite } from '@electric-sql/pglite'
import { MAX_FILE_MB, RULES } from '../config'
import type { Queryable } from '../db/db'
import type { Progress } from '../read/reader'
import { READER_VERSION, ReadFailed, type ReadInvoice, type Reading } from '../read/types'
import { AiFailed, type Ai } from './ai'
import { checkSuggestion, cleanNumber, evidenceFor, isBundle, matchByRules, REST_OF_PO, usesOf, type InvoiceLine, type Match, type POLine, type Use } from './matching'
import * as r from './rules'
import { add, decide, money, type Finding, type PurchaseOrder, type Vendor } from './rules'

export const STEPS = ['Received', 'Read', 'Vendor and duplicates', 'POs found', 'Lines matched', 'Numbers checked', 'Decision']

export type InvoiceStatus = 'PROCESSING' | 'APPROVED' | 'PARTIALLY_APPROVED' | 'ON_HOLD' | 'REJECTED'
export type PartStatus = 'APPROVED' | 'ON_HOLD' | 'REJECTED'

/** One PO's share of the invoice. Each PO gets its own decision. */
export interface Part {
  po: string // as printed on the invoice, or '' when there is none
  poId: string // the PO used, which differs only after a correction by a person
  status: PartStatus
  headline: string
  reasons: string[]
  next: string
  lines: number[]
  amount: number
  suggestions: { poId: string; reason: string }[]
  /** Lines billed as one lot whose price equals everything still open on a PO. A person has to confirm. Missing on decisions saved before this rule existed. */
  bundles?: Bundle[]
}
export interface Bundle {
  line: number
  poId: string
  items: string[]
}
export interface Decision {
  decision: Exclude<InvoiceStatus, 'PROCESSING'>
  headline: string
  reasons: string[]
  notes: string[]
  next: string
  parts: Part[]
}
export interface Corrections {
  pos?: Record<string, string> // printed PO number -> the right one
  lines?: Record<string, string> // invoice line number -> PO line, or REST_OF_PO for a confirmed bundle
}

export interface Deps {
  db: PGlite
  read(bytes: Uint8Array, type: string, progress: Progress): Promise<Reading>
  ai(): Ai | null
  /** Called after every save, so the screen can refresh. */
  changed(): void
  progress?: Progress
  /** A short pause between steps so people can follow along. Not counted in the times shown. */
  paceMs: number
}

interface StepResult {
  summary: string
  checks?: string[]
  findings?: Finding[]
  stop?: boolean // nothing after this step can be checked
}
interface Context {
  deps: Deps
  invoiceId: number
  runId: number
  file: { bytes: Uint8Array; type: string; hash: string }
  corrections: Corrections
  saved: Reading | null
  findings: Finding[]
  reading: ReadInvoice | null
  vendor: Vendor | null
  lines: InvoiceLine[]
  refs: { printed: string; id: string; ok: boolean }[]
  poLines: POLine[]
  matches: Match[]
  bundles: Bundle[]
  /** Which PO, as printed, each line counts towards. */
  group: Map<number, string>
  stepStarted: number
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

async function audit(db: Queryable, invoiceId: number, action: string, reason: string, actor = 'SYSTEM') {
  await db.query(`INSERT INTO audit_logs (invoice_id, action, actor, reason) VALUES ($1,$2,$3,$4)`, [invoiceId, action, actor, reason])
}

export async function poLinesFor(db: Queryable, poIds: string[]): Promise<POLine[]> {
  return (await db.query<POLine>(
    `SELECT p.*, COALESCE(g.quantity_accepted, 0) AS received FROM po_line_items p LEFT JOIN goods_receipts g USING (po_line_id)
     WHERE p.po_id = ANY($1) ORDER BY p.po_line_id`, [poIds])).rows
}

/** How much of each PO line other invoices have already used. This is what makes the matching cumulative. */
export async function approvedQuantities(db: Queryable, leaveOut: number): Promise<Map<string, number>> {
  const { rows } = await db.query<{ po_line_id: string; used: number }>(
    `SELECT m.po_line_id, SUM(m.matched_quantity) AS used FROM invoice_line_po_matches m JOIN invoice_line_items l USING (invoice_line_id)
     WHERE m.status = 'APPROVED' AND l.invoice_id <> $1 GROUP BY m.po_line_id`, [leaveOut])
  return new Map(rows.map((x) => [x.po_line_id, x.used]))
}

// ---------------------------------------------------------------- the steps

async function received(c: Context): Promise<StepResult> {
  const { rows } = await c.deps.db.query<{ label: string }>(
    `SELECT COALESCE(vendor_invoice_number, file_name) AS label FROM invoices WHERE file_hash = $1 AND invoice_id < $2 ORDER BY invoice_id LIMIT 1`, [c.file.hash, c.invoiceId])
  if (rows.length) {
    const finding: Finding = { rule: 'D1', result: 'REJECT', headline: `Same file as ${rows[0].label}`, detail: 'This exact file was already uploaded.', next: 'Open the first copy to see its decision' }
    return { summary: 'This exact file was already uploaded', findings: [finding], stop: true }
  }
  const kind = c.file.type === 'application/pdf' ? 'PDF' : 'Picture'
  return { summary: `${kind} saved, ${Math.max(1, Math.round(c.file.bytes.length / 1024))} KB`, checks: ['This file has not been uploaded before'] }
}

/** Money columns hold less than 10^12. A quantity times a price that were both misread can be more, and must not stop the check. */
const storable = (n: number | null) => (n !== null && Math.abs(n) < 1e12 ? n : null)

async function read(c: Context): Promise<StepResult> {
  const { db } = c.deps
  let reading = c.saved
  if (!reading) {
    try {
      reading = await c.deps.read(c.file.bytes, c.file.type, c.deps.progress ?? (() => {}))
    } catch (e) {
      if (!(e instanceof ReadFailed)) throw e
      return { summary: 'Could not read this file', findings: [{ rule: 'R1', result: 'HOLD', headline: 'Could not read this file', detail: e.message, next: 'Ask the vendor for a clear copy' }], stop: true }
    }
  }
  reading = { ...reading, invoice: r.withinReason(reading.invoice) }
  const inv = (c.reading = reading.invoice)
  if (!inv.lines.length && inv.total === null && !inv.invoiceNumber) {
    return { summary: 'This does not look like an invoice', checks: reading.notes, findings: [{ rule: 'R1', result: 'HOLD', headline: 'This does not look like an invoice', detail: 'No invoice number, line items or total were found.', next: 'Check what was uploaded' }], stop: true }
  }
  const t = r.addUp(inv)
  const net = (n: number | null) => (t.included && n !== null ? r.withoutTax(n) : n)
  c.lines = inv.lines.map((l, i) => ({
    line_no: i + 1, po_reference: l.poReference, item_code: l.itemCode, description: l.description, other_names: l.otherNames, quantity: l.quantity,
    unit: l.unit, unit_price: l.unitPrice, line_discount: l.lineDiscount, line_total: l.lineTotal,
    net_price: net(l.unitPrice), net_total: net(l.lineTotal === null ? null : r.round2(l.lineTotal + l.lineDiscount)),
  }))
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE invoices SET vendor_invoice_number=$2, clean_invoice_number=$3, invoice_date=$4, currency=$5, po_references=$6, printed_bank_account=$7,
         printed_bank_ifsc=$8, discount_total=$9, other_charges=$10, tax_total=$11, invoice_total=$12, calculated_total=$13, extracted_data=$14, prices_include_tax=$15 WHERE invoice_id=$1`,
      [c.invoiceId, inv.invoiceNumber, inv.invoiceNumber && cleanNumber(inv.invoiceNumber), inv.invoiceDate, inv.currency, inv.poNumbers, inv.bankAccount,
        inv.bankIfsc, storable(t.discount), storable(t.charges), storable(t.tax), inv.total, storable(t.calculated), reading, t.included])
    for (const l of c.lines) {
      await tx.query(
        `INSERT INTO invoice_line_items (invoice_id, line_no, po_reference, item_code, description, quantity, unit_of_measure, unit_price, line_discount, line_total, net_unit_price)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [c.invoiceId, l.line_no, l.po_reference, l.item_code, l.description, l.quantity, l.unit, l.unit_price, l.line_discount, l.line_total, l.net_price])
    }
  })
  const findings = [...r.checkDocument(inv), ...r.checkReading(inv)]
  return {
    summary: `${inv.invoiceNumber ?? 'No invoice number'}: ${plural(inv.lines.length, 'line')}, ${inv.total === null ? 'no total found' : money(inv.total)}`,
    checks: [...(c.saved ? ['Used the text read earlier from this file'] : reading.notes), ...(reading.invoice.workedOut ?? []), ...(findings.length ? [] : ['All key fields found'])],
    findings,
  }
}

async function vendorAndDuplicates(c: Context): Promise<StepResult> {
  const { db } = c.deps
  const inv = c.reading!
  const { rows } = await db.query<Vendor>(`SELECT * FROM vendors`)
  const { vendor, how, finding } = r.findVendor(inv.vendorName, inv.vendorGstin, rows, inv.vendorNames)
  if (!vendor) return { summary: 'Vendor not found', findings: [finding!], stop: true }
  c.vendor = vendor
  // An invoice in another company's name is not saved under this vendor, so it can never get in the way of their real invoices.
  await db.query(`UPDATE invoices SET vendor_id = $2 WHERE invoice_id = $1`, [c.invoiceId, finding?.rule === 'V5' ? null : vendor.vendor_id])
  // A credit note or quotation repeats the number and amount of its invoice, which does not make either of them a duplicate.
  const others = await db.query<r.OtherInvoice>(
    `SELECT vendor_invoice_number, clean_invoice_number, invoice_date, invoice_total, status FROM invoices
     WHERE vendor_id = $1 AND invoice_id <> $2 AND status IN ('APPROVED','PARTIALLY_APPROVED','ON_HOLD')
       AND extracted_data->'invoice'->>'documentKind' IS NULL ORDER BY invoice_id`, [vendor.vendor_id, c.invoiceId])
  const about = [...(finding ? [finding] : []), ...r.checkVendor(vendor, inv)]
  const duplicates = inv.documentKind ? [] : r.checkDuplicates(inv, others.rows)
  const checks = finding ? [] : [`Vendor is ${vendor.legal_name}, found by ${how}`]
  if (!about.some((f) => f.result !== 'NOTE')) checks.push(inv.bankAccount ? 'Bank details match our record' : 'No bank details found on the invoice')
  if (!duplicates.length && !inv.documentKind) checks.push('Not a duplicate')
  const findings = [...duplicates, ...about]
  return { summary: findings.find((f) => f.result !== 'NOTE')?.headline ?? `${vendor.legal_name}${inv.documentKind ? '' : ', not a duplicate'}`, checks, findings, stop: duplicates.some((f) => f.result === 'REJECT') }
}

async function posFound(c: Context): Promise<StepResult> {
  const { db } = c.deps
  const fix = c.corrections.pos ?? {}
  const printed = c.reading!.poNumbers.length ? c.reading!.poNumbers : fix[''] ? [''] : []
  if (!printed.length) {
    for (const l of c.lines) c.group.set(l.line_no, '')
    return { summary: 'No PO number on the invoice', findings: [{ rule: 'P1', result: 'HOLD', po: '', headline: 'No PO number on the invoice', detail: 'The invoice does not say which purchase order it is for.', next: 'Choose the PO, or ask the vendor for it' }], stop: true }
  }
  const ids = printed.map((p) => fix[p] ?? p)
  const { rows } = await db.query<PurchaseOrder>(`SELECT po_id, vendor_id, currency, status FROM purchase_orders WHERE po_id = ANY($1)`, [ids])
  const findings: Finding[] = [], checks: string[] = []
  printed.forEach((p, i) => {
    const problem = r.checkPO(p, ids[i], rows.find((x) => x.po_id === ids[i]), c.vendor!)
    c.refs.push({ printed: p, id: ids[i], ok: !problem })
    if (problem) findings.push(problem)
    else checks.push(ids[i] === p ? `${p} is open and belongs to this vendor` : `${ids[i]} used ${p ? `instead of ${p}` : 'because the invoice has no PO number'}, chosen by a person`)
  })
  for (const p of c.reading!.mentionedPOs ?? []) checks.push(`${p} is only mentioned in a remark, so it is not used`)
  const good = c.refs.filter((x) => x.ok)
  c.poLines = await poLinesFor(db, good.map((x) => x.id))
  for (const l of c.lines) {
    if (l.po_reference !== null) c.group.set(l.line_no, l.po_reference)
    else if (c.refs.length === 1 || !good.length) c.group.set(l.line_no, c.refs[0].printed)
  }
  const summary = findings.length ? `${good.length} of ${plural(printed.length, 'PO')} can be used` : list(good.map((x) => x.id))
  return { summary, checks, findings, stop: !good.length }
}

async function linesMatched(c: Context): Promise<StepResult> {
  const { db } = c.deps
  const findings: Finding[] = [], checks: string[] = []
  const badRefs = c.refs.filter((x) => !x.ok)
  const waiting: { line: InvoiceLine; candidates: POLine[] }[] = []
  const bundled: { line: InvoiceLine; candidates: POLine[] }[] = []
  const leftover: { line: InvoiceLine; candidates: POLine[]; detail: string; next: string }[] = []
  let blocked = 0

  for (const line of c.lines) {
    const ref = c.refs.find((x) => x.printed === c.group.get(line.line_no))
    if (ref && !ref.ok) {
      blocked++ // its PO already has a problem, so there is nothing to match against
      continue
    }
    const candidates = ref ? c.poLines.filter((p) => p.po_id === ref.id) : c.poLines
    const answer = c.corrections.lines?.[line.line_no]
    const chosen = candidates.find((p) => p.po_line_id === answer)
    const match = chosen ? { line, poLine: chosen, method: 'MANUAL' as const, evidence: 'Chosen by a person' } : matchByRules(line, candidates)
    // The next line can hold the rest of the name, such as a colour. Whoever has to decide about this line sees all of it, and so does the AI.
    const name = match && !chosen ? match.name : line.other_names?.at(-1)
    if (name && name !== line.description) {
      line.description = name
      await db.query(`UPDATE invoice_line_items SET description = $3 WHERE invoice_id = $1 AND line_no = $2`, [c.invoiceId, line.line_no, name])
    }
    if (match) c.matches.push(match)
    else if (answer === REST_OF_PO || isBundle(line)) bundled.push({ line, candidates })
    else waiting.push({ line, candidates })
  }

  if (waiting.length) {
    // Only now is the AI asked, and only about the lines the rules could not match.
    const ai = c.deps.ai()
    if (!ai) {
      for (const x of waiting) leftover.push({ ...x, detail: `No code, wording or model number links "${x.line.description}" to a PO line, and the AI helper is not connected.`, next: 'Connect the AI helper and check again, or choose the PO line yourself' })
    } else {
      try {
        c.deps.progress?.(`Asking the AI about ${plural(waiting.length, 'line')}`)
        const { picks, model } = await ai.suggest(waiting)
        checks.push(`Rules could not match ${plural(waiting.length, 'line')}, so a free AI model was asked (${model})`)
        await audit(db, c.invoiceId, 'AI_ASKED', `${plural(waiting.length, 'line')} sent to ${model}`)
        waiting.forEach(({ line, candidates }, i) => {
          const match = checkSuggestion(line, picks[i], candidates)
          if (match.poLine) c.matches.push(match)
          else leftover.push({ line, candidates, detail: match.evidence, next: 'Choose the PO line, or check with the vendor' })
        })
      } catch (e) {
        if (!(e instanceof AiFailed)) throw e
        for (const x of waiting) leftover.push({ ...x, detail: `The rules could not match "${x.line.description}". ${e.message}`, next: 'Check again, or choose the PO line yourself' })
      }
    }
  }

  // Bundles come last, because what is still open depends on every other line.
  const used = await approvedQuantities(db, c.invoiceId)
  const restFor = (candidates: POLine[]) => r.restOfPOs(candidates, used, r.billedPerPOLine(c.matches))
  for (const { line, candidates, detail, next } of leftover) {
    // Not called a lot, but one unit that costs as much as several open items is a bundle too.
    const fit = line.quantity === 1 ? r.findBundle(line, restFor(candidates)) : null
    if (fit && fit.left.reduce((n, u) => n + u.quantity, 0) > 1) bundled.push({ line, candidates })
    else {
      c.matches.push({ line, poLine: null, method: null, evidence: detail })
      findings.push({ rule: 'L1', result: 'HOLD', line: line.line_no, headline: `Line ${line.line_no} could not be matched`, detail, next, amount: line.line_total ?? undefined })
    }
  }
  for (const { line, candidates } of bundled) {
    const rest = restFor(candidates)
    const fit = r.findBundle(line, rest)
    if (fit && c.corrections.lines?.[line.line_no] === REST_OF_PO) {
      c.matches.push({ line, poLine: null, method: 'MANUAL', evidence: `A person confirmed that it covers everything still open on ${fit.poId}`, bundle: fit.left })
      continue
    }
    const finding = r.bundleFinding(line, fit, rest)
    c.matches.push({ line, poLine: null, method: null, evidence: finding.detail })
    findings.push(finding)
    if (fit) c.bundles.push({ line: line.line_no, poId: fit.poId, items: itemsIn(fit.left) })
  }

  // A line with no PO of its own belongs to the PO it matched. If nothing matched, it can only belong to a PO that failed.
  for (const m of c.matches) {
    if (c.group.has(m.line.line_no)) continue
    const poId = usesOf(m)[0]?.poLine.po_id ?? c.bundles.find((b) => b.line === m.line.line_no)?.poId
    c.group.set(m.line.line_no, poId ? c.refs.find((x) => x.id === poId)!.printed : (badRefs[0]?.printed ?? ''))
  }
  for (const f of findings) f.po = c.group.get(f.line!)
  c.matches.sort((a, b) => a.line.line_no - b.line.line_no)

  await db.transaction(async (tx) => {
    for (const m of c.matches) for (const use of usesOf(m)) {
      await tx.query(
        `INSERT INTO invoice_line_po_matches (invoice_line_id, po_line_id, matched_quantity, match_method, evidence)
         SELECT invoice_line_id, $3, $4, $5, $6 FROM invoice_line_items WHERE invoice_id = $1 AND line_no = $2`,
        [c.invoiceId, m.line.line_no, use.poLine.po_line_id, use.quantity, m.method, m.evidence])
    }
  })
  const done = c.matches.filter((m) => usesOf(m).length)
  for (const m of done) checks.push(m.bundle ? `"${m.line.description}" is ${list(itemsIn(m.bundle))}. ${m.evidence}` : `"${m.line.description}" is ${m.poLine!.po_id}, "${m.poLine!.description}". ${m.evidence}`)
  if (blocked) checks.push(`${plural(blocked, 'line')} left out, because ${list(badRefs.map((x) => x.printed))} cannot be used`)
  return { summary: `${done.length} of ${plural(c.lines.length, 'line')} matched`, checks, findings }
}

const itemsIn = (uses: Use[]) => uses.map((u) => `${u.quantity} × ${u.poLine.description}`)

async function numbersChecked(c: Context): Promise<StepResult> {
  const inv = c.reading!
  const used = await approvedQuantities(c.deps.db, c.invoiceId)
  const billing = r.billedPerPOLine(c.matches)
  const quantities = r.checkQuantities(c.poLines, billing, used, (id) => printedAs(c, id))
  const totals = r.addUp(inv)
  const findings = [...quantities, ...r.checkLines(c.matches, (l) => c.group.get(l.line_no) ?? '', totals.discount), ...r.checkForgottenTax(inv, c.matches), ...r.checkTotals(inv, totals)]
  const failed = new Set(findings.map((f) => f.rule))
  const checks: string[] = []
  const discounts = r.add([totals.discount, ...c.lines.map((l) => (totals.included ? r.withoutTax(l.line_discount) : l.line_discount))])
  if (c.matches.some((m) => m.poLine) && !failed.has('L5')) checks.push(discounts ? 'Unit prices match the PO, compared before discounts' : 'Unit prices match the PO')
  if (discounts) checks.push(`Discounts of ${money(discounts)} are taken off once`)
  if (c.matches.some((m) => m.bundle)) checks.push('The bundle price equals the PO prices added up')
  if (billing.size && !quantities.length) checks.push('Quantities fit what was ordered, received and not yet billed')
  if (totals.charges && !failed.has('T1')) checks.push(`Charges of ${money(totals.charges)} are within the limit`)
  if (!failed.has('T2')) checks.push(`Tax of ${money(totals.tax)} is ${RULES.gstPct}%`)
  if (!failed.has('T3') && inv.total !== null) checks.push(`The parts add up to ${money(inv.total)}`)
  const problems = findings.filter((f) => f.result !== 'NOTE')
  return { summary: problems[0]?.headline ?? 'Prices, quantities, tax and total all agree', checks, findings }
}

const printedAs = (c: Context, poId: string) => c.refs.find((x) => x.id === poId)?.printed ?? poId

/** Each PO on the invoice gets its own result. A problem with the invoice itself (bank details, duplicate, total) stops every part. */
async function buildDecision(c: Context, db: Queryable, findings: Finding[]): Promise<Decision> {
  const whole = findings.filter((f) => f.po === undefined)
  const wholeStatus = decide(whole)
  const notes = findings.filter((f) => f.result === 'NOTE').map((f) => f.detail)
  const problems = (list: Finding[]) => list.filter((f) => f.result !== 'NOTE').sort((a, b) => Number(b.result === 'REJECT') - Number(a.result === 'REJECT'))

  const keys = [...new Set([...c.refs.map((x) => x.printed), ...c.group.values()])]
  const linesOf = (key: string) => c.lines.filter((l) => c.group.get(l.line_no) === key)
  const withLines = keys.filter((k) => linesOf(k).length)
  const amounts = r.share(c.reading?.total ?? 0, withLines.map((k) => add(linesOf(k).map((l) => l.line_total ?? 0))))
  const parts: Part[] = []
  for (const key of keys) {
    const own = problems(findings.filter((f) => f.po === key))
    const poId = c.refs.find((x) => x.printed === key)?.id ?? key
    const status = wholeStatus !== 'APPROVED' ? wholeStatus : decide(own)
    const reasons = status === 'APPROVED' ? ['Lines, prices, quantities and goods received all agree.'] : own.length ? own.map((f) => f.detail) : ['Nothing is wrong with this PO, but the invoice itself has a problem.']
    const needsPO = own.some((f) => ['P1', 'P2', 'P3', 'P5'].includes(f.rule))
    parts.push({
      po: key, poId, status, reasons, lines: linesOf(key).map((l) => l.line_no),
      headline: status === 'APPROVED' ? `${plural(linesOf(key).length, 'line')} matched` : (own[0]?.headline ?? whole.find((f) => f.result !== 'NOTE')!.headline),
      next: status === 'APPROVED' ? 'Ready to pay' : (own[0]?.next ?? ''),
      amount: withLines.includes(key) ? amounts[withLines.indexOf(key)] : 0,
      suggestions: needsPO && status === 'ON_HOLD' ? await suggestPOs(c, db, linesOf(key)) : [],
      bundles: status === 'ON_HOLD' ? c.bundles.filter((b) => c.group.get(b.line) === key) : [],
    })
  }

  const good = parts.filter((p) => p.status === 'APPROVED')
  const bad = parts.filter((p) => p.status !== 'APPROVED')
  const pay = add(good.map((p) => p.amount))
  if (wholeStatus !== 'APPROVED' || !parts.length) {
    const own = problems(whole)
    return { decision: wholeStatus, headline: own[0].headline, reasons: own.map((f) => f.detail), notes, next: own[0].next ?? '', parts }
  }
  if (!bad.length) return { decision: 'APPROVED', headline: `Matches ${list(good.map((p) => p.poId))}`, reasons: ['Vendor, prices, quantities, goods received, tax and total all check out.'], notes, next: `Ready to pay ${money(pay)}`, parts }
  const names = list(bad.map((p) => p.po || 'The rest'))
  if (good.length) {
    return {
      decision: 'PARTIALLY_APPROVED', headline: `${good.length} of ${parts.length} POs approved, ${names} ${bad.every((p) => p.status === 'REJECTED') ? 'rejected' : 'on hold'}`,
      reasons: [`${list(good.map((p) => p.poId))} can be paid now. ${bad.flatMap((p) => p.reasons).join(' ')}`], notes, next: `Pay ${money(pay)} now. ${bad[0].next}`, parts,
    }
  }
  return { decision: bad.every((p) => p.status === 'REJECTED') ? 'REJECTED' : 'ON_HOLD', headline: bad[0].headline, reasons: bad.flatMap((p) => p.reasons), notes, next: bad[0].next, parts }
}

/** For a missing or wrong PO number: which of this vendor's open POs could these lines belong to? A person still has to choose. */
async function suggestPOs(c: Context, db: Queryable, lines: InvoiceLine[]): Promise<Part['suggestions']> {
  if (!c.vendor || !lines.length) return []
  const { rows } = await db.query<{ po_id: string }>(`SELECT po_id FROM purchase_orders WHERE vendor_id = $1 AND status = 'OPEN' ORDER BY po_id`, [c.vendor.vendor_id])
  const all = await poLinesFor(db, rows.map((x) => x.po_id).filter((id) => !c.refs.some((ref) => ref.ok && ref.id === id)))
  const used = await approvedQuantities(db, c.invoiceId)
  return [...new Set(all.map((p) => p.po_id))].flatMap((poId) => {
    const candidates = all.filter((p) => p.po_id === poId)
    const fits = lines.every((line) => {
      const p = matchByRules(line, candidates)?.poLine
      return p && evidenceFor(line, p) && (line.quantity ?? 0) <= p.quantity_ordered - p.cancelled_quantity - (used.get(p.po_line_id) ?? 0)
    })
    return fits ? [{ poId, reason: `Same vendor, ${lines.length === 1 ? 'the line matches' : `all ${lines.length} lines match`}, and the quantity is still open` }] : []
  })
}

async function decision(c: Context): Promise<void> {
  const save = (extra: Finding[]) => c.deps.db.transaction(async (tx) => {
    let findings = [...c.findings, ...extra]
    if (c.matches.some((m) => usesOf(m).length)) {
      // Lock the PO lines and check the balance once more, so two invoices can never use the same balance.
      const billing = r.billedPerPOLine(c.matches)
      await tx.query(`SELECT po_line_id FROM po_line_items WHERE po_line_id = ANY($1) ORDER BY po_line_id FOR UPDATE`, [[...billing.keys()]])
      const again = r.checkQuantities(c.poLines, billing, await approvedQuantities(tx, c.invoiceId), (id) => printedAs(c, id))
      findings = [...findings.filter((f) => f.rule !== 'Q1' && f.rule !== 'Q2'), ...again]
    }
    const d = await buildDecision(c, tx, findings)
    const approved = d.parts.filter((p) => p.status === 'APPROVED')
    await tx.query(`UPDATE invoices SET status = $2, decision = $3, approved_amount = $4 WHERE invoice_id = $1`, [c.invoiceId, d.decision, d, add(approved.map((p) => p.amount))])
    for (const p of d.parts) {
      await tx.query(`UPDATE invoice_line_po_matches SET status = $3 WHERE invoice_line_id IN (SELECT invoice_line_id FROM invoice_line_items WHERE invoice_id = $1 AND line_no = ANY($2))`, [c.invoiceId, p.lines, p.status])
    }
    for (const f of findings) {
      if (f.result === 'NOTE') continue
      await tx.query(`INSERT INTO exceptions (invoice_id, po_reference, line_no, rule_id, description, amount_at_issue) VALUES ($1,$2,$3,$4,$5,$6)`, [c.invoiceId, f.po || null, f.line ?? null, f.rule, f.detail, storable(f.amount ?? null)])
    }
    if (d.parts.length > 1) for (const p of d.parts) await audit(tx, c.invoiceId, `PO_${p.status}`, `${p.po || 'No PO number'}: ${p.headline}`)
    await audit(tx, c.invoiceId, d.decision, d.headline)
    // The run is finished in the same save as the decision. Closing the page can stop both or neither, never leave an approval half done.
    await tx.query(`UPDATE run_steps SET status = $3, summary = $4, milliseconds = $5 WHERE run_id = $1 AND step = $2`,
      [c.runId, STEPS.length, d.decision === 'APPROVED' ? 'PASSED' : 'PROBLEM', d.headline, Math.round(performance.now() - c.stepStarted)])
    await tx.query(`UPDATE runs SET decision = $2, status = 'COMPLETED', finished_at = now() WHERE run_id = $1`, [c.runId, d])
  })
  try {
    await save([])
  } catch (e) {
    // The database itself refuses a second approved invoice with the same vendor and number.
    if ((e as { code?: string }).code !== '23505') throw e
    await save([{ rule: 'D2', result: 'REJECT', headline: `Duplicate of ${c.reading?.invoiceNumber}`, detail: 'Another copy was approved while this one was being checked.', next: 'No action needed' }])
  }
}

/** Steps 1 to 6. Step 7, the decision, always runs last. */
const ACTIONS = [received, read, vendorAndDuplicates, posFound, linesMatched, numbersChecked]

// ---------------------------------------------------------------- running

/** The kinds of file we accept, told apart by their first bytes rather than their name. */
export function fileType(bytes: Uint8Array): string | null {
  const start = String.fromCharCode(...bytes.slice(0, 12))
  if (start.startsWith('%PDF')) return 'application/pdf'
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (start.startsWith('\x89PNG')) return 'image/png'
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp'
  return null
}

export class UploadRefused extends Error {}

/** Saves the upload and returns straight away with a run number. `execute` then does the work. */
export async function receive(db: PGlite, name: string, bytes: Uint8Array<ArrayBuffer>): Promise<number> {
  const type = fileType(bytes)
  if (!type) throw new UploadRefused(`${name} is not a PDF, JPG, PNG or WEBP file.${/\.hei[cf]$/i.test(name) ? ' iPhone HEIC photos need to be exported as JPG first.' : ''}`)
  if (bytes.length > MAX_FILE_MB * 1024 * 1024) throw new UploadRefused(`${name} is larger than ${MAX_FILE_MB} MB.`)
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ invoice_id: number }>(`INSERT INTO invoices (file_name, file_type, file_data, file_hash) VALUES ($1,$2,$3,$4) RETURNING invoice_id`, [name, type, bytes, hash])
    await audit(tx, rows[0].invoice_id, 'RECEIVED', name)
    return startRun(tx, rows[0].invoice_id)
  })
}

async function startRun(db: Queryable, invoiceId: number): Promise<number> {
  const { rows } = await db.query<{ run_id: number }>(`INSERT INTO runs (invoice_id, rules_snapshot) VALUES ($1,$2) RETURNING run_id`, [invoiceId, RULES])
  return rows[0].run_id
}

/** Check a held invoice again, for example after goods arrive or a person picks the right PO. Earlier runs are kept. */
export async function checkAgain(db: PGlite, invoiceId: number, correction?: Corrections): Promise<number> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ corrections: Corrections; status: InvoiceStatus }>(`SELECT corrections, status FROM invoices WHERE invoice_id = $1 FOR UPDATE`, [invoiceId])
    if (!['ON_HOLD', 'PARTIALLY_APPROVED'].includes(rows[0]?.status)) throw new UploadRefused('Only an invoice with something on hold can be checked again.')
    const old = rows[0].corrections
    const corrections: Corrections = { pos: { ...old.pos, ...correction?.pos }, lines: { ...old.lines, ...correction?.lines } }
    await tx.query(`DELETE FROM invoice_line_items WHERE invoice_id = $1`, [invoiceId])
    await tx.query(`UPDATE invoices SET status = 'PROCESSING', decision = NULL, approved_amount = 0, corrections = $2 WHERE invoice_id = $1`, [invoiceId, corrections])
    await tx.query(`UPDATE exceptions SET status = 'RESOLVED', resolution = 'Checked again' WHERE invoice_id = $1 AND status = 'OPEN'`, [invoiceId])
    const what = [
      ...Object.entries(correction?.pos ?? {}).map(([printed, id]) => `Use ${id} ${printed ? `instead of ${printed}` : 'for this invoice'}`),
      ...Object.entries(correction?.lines ?? {}).map(([line, id]) => (id === REST_OF_PO ? `Line ${line} covers everything still open on its PO` : `Match line ${line} to ${id}`)),
    ]
    await audit(tx, invoiceId, what.length ? 'CORRECTED' : 'CHECK_AGAIN', what.join('. ') || 'No changes', 'REVIEWER')
    return startRun(tx, invoiceId)
  })
}

/** A person rejects whatever is still on hold. Parts that were approved stay approved. */
export async function rejectHeld(db: PGlite, invoiceId: number): Promise<void> {
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ decision: Decision; status: InvoiceStatus }>(`SELECT decision, status FROM invoices WHERE invoice_id = $1 FOR UPDATE`, [invoiceId])
    if (!['ON_HOLD', 'PARTIALLY_APPROVED'].includes(rows[0]?.status)) throw new UploadRefused('Nothing on this invoice is on hold.')
    const d = rows[0].decision
    const parts = d.parts.map((p) => (p.status === 'ON_HOLD' ? { ...p, status: 'REJECTED' as const, next: 'Rejected by a person', suggestions: [], bundles: [] } : p))
    const some = parts.some((p) => p.status === 'APPROVED')
    const next: Decision = { ...d, parts, decision: some ? 'PARTIALLY_APPROVED' : 'REJECTED', headline: some ? d.headline.replace('on hold', 'rejected') : d.headline, next: some ? `Pay ${money(add(parts.filter((p) => p.status === 'APPROVED').map((p) => p.amount)))}. The rest was rejected by a person` : 'Rejected by a person. Tell the vendor why' }
    await tx.query(`UPDATE invoices SET status = $2, decision = $3 WHERE invoice_id = $1`, [invoiceId, next.decision, next])
    await tx.query(`UPDATE runs SET decision = $2 WHERE run_id = (SELECT max(run_id) FROM runs WHERE invoice_id = $1)`, [invoiceId, next])
    await tx.query(`UPDATE invoice_line_po_matches SET status = 'REJECTED' WHERE status = 'ON_HOLD' AND invoice_line_id IN (SELECT invoice_line_id FROM invoice_line_items WHERE invoice_id = $1)`, [invoiceId])
    await tx.query(`UPDATE exceptions SET status = 'RESOLVED', resolution = 'Rejected by a person' WHERE invoice_id = $1 AND status = 'OPEN'`, [invoiceId])
    await audit(tx, invoiceId, 'REJECTED_BY_PERSON', d.headline, 'REVIEWER')
  })
}

async function failRun(db: PGlite, runId: number, reason: string): Promise<void> {
  const d: Decision = { decision: 'ON_HOLD', headline: 'The check did not finish', reasons: [reason], notes: [], next: 'Check this invoice again. If it happens twice, check it by hand', parts: [] }
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ invoice_id: number }>(`UPDATE runs SET status = 'FAILED', decision = $2, finished_at = now() WHERE run_id = $1 AND status = 'RUNNING' RETURNING invoice_id`, [runId, d])
    if (!rows.length) return // it had already finished, so its decision stands
    await tx.query(`UPDATE run_steps SET status = 'PROBLEM', summary = $2 WHERE run_id = $1 AND status = 'RUNNING'`, [runId, reason])
    await tx.query(`UPDATE invoices SET status = 'ON_HOLD', decision = $2, approved_amount = 0 WHERE invoice_id = $1`, [rows[0].invoice_id, d])
    await tx.query(`UPDATE invoice_line_po_matches SET status = 'ON_HOLD' WHERE invoice_line_id IN (SELECT invoice_line_id FROM invoice_line_items WHERE invoice_id = $1)`, [rows[0].invoice_id])
    await audit(tx, rows[0].invoice_id, 'RUN_FAILED', reason)
  })
}

/** On opening the page: a run that was cut off by closing the tab goes on hold instead of hanging forever. */
export async function failInterruptedRuns(db: PGlite): Promise<void> {
  const { rows } = await db.query<{ run_id: number }>(`SELECT run_id FROM runs WHERE status = 'RUNNING'`)
  for (const run of rows) await failRun(db, run.run_id, 'The page was closed or reloaded during this check.')
}

/** Runs all 7 steps for one invoice. */
export async function execute(deps: Deps, runId: number): Promise<void> {
  const { db } = deps
  try {
    const { rows } = await db.query<{ invoice_id: number; file_data: Uint8Array; file_type: string; file_hash: string; corrections: Corrections; extracted_data: Reading | null }>(
      `SELECT i.invoice_id, i.file_data, i.file_type, i.file_hash, i.corrections, i.extracted_data FROM runs JOIN invoices i USING (invoice_id) WHERE run_id = $1`, [runId])
    const row = rows[0]
    const c: Context = {
      deps, runId, invoiceId: row.invoice_id, file: { bytes: row.file_data, type: row.file_type, hash: row.file_hash }, corrections: row.corrections,
      saved: row.extracted_data?.version === READER_VERSION ? row.extracted_data : null, findings: [], reading: null, vendor: null, lines: [], refs: [], poLines: [], matches: [], bundles: [], group: new Map(), stepStarted: 0,
    }
    let stopped = false
    for (let i = 0; i < STEPS.length; i++) {
      const last = i === STEPS.length - 1
      if (stopped && !last) {
        await db.query(`INSERT INTO run_steps (run_id, step, status, summary) VALUES ($1,$2,'NOT_RUN','Skipped because of the problem above')`, [runId, i + 1])
        deps.changed()
        continue
      }
      await db.query(`INSERT INTO run_steps (run_id, step) VALUES ($1,$2)`, [runId, i + 1])
      deps.changed()
      deps.progress?.('')
      if (last) {
        if (deps.paceMs) await new Promise((done) => setTimeout(done, deps.paceMs))
        c.stepStarted = performance.now()
        await decision(c) // saves its own step
        break
      }
      const started = performance.now()
      const result = await ACTIONS[i](c)
      const ms = Math.round(performance.now() - started)
      if (deps.paceMs > ms) await new Promise((done) => setTimeout(done, deps.paceMs - ms))
      const findings = result.findings ?? []
      c.findings.push(...findings)
      const problem = findings.some((f) => f.result !== 'NOTE')
      const details = [...(result.checks ?? []).map((text) => ({ ok: true, text })), ...findings.map((f) => ({ ok: f.result === 'NOTE', rule: f.rule, text: f.detail }))]
      await db.query(`UPDATE run_steps SET status = $3, summary = $4, details = $5, milliseconds = $6 WHERE run_id = $1 AND step = $2`,
        [runId, i + 1, problem ? 'PROBLEM' : findings.length ? 'NOTE' : 'PASSED', result.summary, JSON.stringify(details), ms])
      stopped ||= !!result.stop
      deps.changed()
    }
    deps.changed()
  } catch (e) {
    console.error(`Run ${runId} failed`, e)
    await failRun(db, runId, 'Something went wrong while checking this invoice.')
    deps.changed()
  }
}
