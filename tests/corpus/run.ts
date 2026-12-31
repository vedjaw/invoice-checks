/** Sends each invoice through the real system, from file bytes to the saved decision, and compares the outcome with the facts. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import type { Ai } from '../../src/engine/ai'
import { cleanNumber, cleanText } from '../../src/engine/matching'
import type { Reading } from '../../src/read/types'
import { world } from '../helpers'
import { invoice, type Look } from './facts'
import { amountOf, draw, toPdf, type Doc } from './sheet'

type Status = 'APPROVED' | 'PARTIALLY_APPROVED' | 'ON_HOLD' | 'REJECTED'
export interface Case {
  id: string
  /** What is special about this invoice, in plain words. */
  say: string
  look?: Look
  /** For files that are not a normal invoice. */
  raw?: () => { bytes: Uint8Array; ext: string }
  /** How the drawing becomes a file. A digital PDF unless told otherwise. */
  make?: (d: Doc) => { bytes: Uint8Array; ext: string }
  /** Invoices sent before this one. */
  before?: Look[]
  /** What a careful person would decide. SAFE means the picture is so bad that holding it is fine too, as long as nothing wrong is approved. */
  expect: Status | 'SAFE'
  /** For a problem invoice: the checks that should catch it. Any one is enough. Left out when no such check exists yet. */
  because?: string[]
  approved?: number
  /** The AI helper is off unless this is set. "right" always knows the answer, "wrong" always picks another line. */
  ai?: 'right' | 'wrong'
  setup?: string
  /** Whether this should be held depends on company policy, so it is listed but does not count as a failure. */
  policy?: boolean
}

export type Verdict = 'OK' | 'PAID_WRONGLY' | 'FALSE_ALARM' | 'WRONG_REASON' | 'MISREAD'
export interface Outcome {
  group: string
  id: string
  say: string
  expected: string
  got: string
  headline: string
  rules: string[]
  approved: number
  verdict: Verdict
  policy: boolean
  misread: string[]
  /** For a false alarm about wording: would a perfect AI helper have rescued it? */
  aiRescues: boolean | null
  detail: string[]
  seconds: number
}
declare module 'vitest' {
  interface TaskMeta {
    outcome?: Outcome
  }
}

const OUT = resolve(import.meta.dirname, 'out')

function helper(kind: 'right' | 'wrong', d: Doc): Ai {
  return {
    async suggest(items) {
      const picks = items.map(({ line, candidates }) => {
        const real = d.lines[line.line_no - 1]
        const truth = real && real.is !== null ? candidates.find((c) => c.description === (real.is ?? real.item)) : undefined
        return kind === 'right' ? (truth?.po_line_id ?? null) : ((candidates.find((c) => c !== truth) ?? candidates[0])?.po_line_id ?? null)
      })
      return { picks, model: `${kind} test helper` }
    },
  }
}

/** Every field that was read differently from what is printed. */
function compare(d: Doc, inv: Reading['invoice']): string[] {
  const wrong: string[] = []
  const check = (name: string, printed: unknown, read: unknown, same = printed === read) => {
    if (!same) wrong.push(`${name}: printed ${JSON.stringify(printed)}, read ${JSON.stringify(read)}`)
  }
  const money = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.011)
  check('invoice number', d.number, inv.invoiceNumber, cleanNumber(d.number ?? '') === cleanNumber(inv.invoiceNumber ?? ''))
  check('date', d.date, inv.invoiceDate)
  check('PO numbers', [...d.truth.po].sort().join(', '), [...inv.poNumbers].sort().join(', '))
  check('vendor GSTIN', d.vendor.gstin || null, inv.vendorGstin)
  // Some invoices print more than one account. The one a person would act on has to be among those read.
  check('bank account', d.truth.account, inv.bankAccount, d.truth.account === inv.bankAccount || !!inv.bankAccounts?.includes(d.truth.account ?? ''))
  check('IFSC', d.truth.ifsc, inv.bankIfsc, d.truth.ifsc === inv.bankIfsc || !!inv.bankIfscs?.includes(d.truth.ifsc ?? ''))
  check('total', d.truth.total, inv.total, money(d.truth.total, inv.total))
  if (inv.taxes.length || d.truth.tax === 0) check('tax', d.truth.tax, inv.taxes.reduce((n, t) => n + t.amount, 0), Math.abs(d.truth.tax - inv.taxes.reduce((n, t) => n + t.amount, 0)) < 0.02)
  check('number of lines', d.lines.length, inv.lines.length)
  if (d.lines.length === inv.lines.length) {
    d.lines.forEach((l, i) => {
      const r = inv.lines[i]
      check(`line ${i + 1} text`, l.item, r.description, cleanText(l.item) === cleanText(r.description) || (!!l.sub && cleanText(r.description).includes(cleanText(l.item).split(' ')[0])))
      check(`line ${i + 1} quantity`, l.qty, r.quantity)
      check(`line ${i + 1} price`, l.price, r.unitPrice, money(l.price, r.unitPrice))
      check(`line ${i + 1} amount`, amountOf(l), r.lineTotal, money(amountOf(l), r.lineTotal))
    })
  }
  return wrong
}

async function send(c: Case, d: Doc | null, file: { bytes: Uint8Array; ext: string }, ai: Case['ai']) {
  const w = await world({ ai: ai && d ? helper(ai, d) : null })
  if (c.setup) await w.db.exec(c.setup)
  for (const [i, look] of (c.before ?? []).entries()) {
    const earlier = await w.upload(`earlier-${i + 1}.pdf`, toPdf(draw(invoice(look))))
    if (earlier.status !== 'APPROVED') throw new Error(`Earlier invoice ${i + 1} should have been approved: ${earlier.headline}`)
  }
  const r = await w.upload(`${c.id}.${file.ext}`, file.bytes)
  const [row] = await w.rows<{ extracted_data: Reading | null }>(`SELECT extracted_data FROM invoices WHERE invoice_id = $1`, [r.id])
  const rules = await w.rows<{ rule_id: string }>(`SELECT DISTINCT rule_id FROM exceptions WHERE invoice_id = $1 ORDER BY rule_id`, [r.id])
  const inv = row.extracted_data?.invoice ?? null
  // The name as the page shows it. When it takes more than one line, that is only known after matching.
  for (const l of await w.rows<{ line_no: number; description: string }>(`SELECT line_no, description FROM invoice_line_items WHERE invoice_id = $1`, [r.id])) if (inv?.lines[l.line_no - 1]) inv.lines[l.line_no - 1].description = l.description
  return { r, inv, rules: rules.map((x) => x.rule_id) }
}

export function run(group: string, cases: Case[]) {
  mkdirSync(resolve(OUT, group), { recursive: true })
  for (const c of cases) test(c.id, async ({ task }) => {
    const started = performance.now()
    const d = c.look ? invoice(c.look) : null
    const file = c.raw?.() ?? c.make?.(d!) ?? { bytes: toPdf(draw(d!)), ext: 'pdf' }
    writeFileSync(resolve(OUT, group, `${c.id}.${file.ext}`), file.bytes)

    const { r, inv, rules } = await send(c, d, file, c.ai)
    const misread = d && inv ? compare(d, inv) : []
    const payable = c.approved ?? (c.expect === 'APPROVED' || c.expect === 'SAFE' ? (d?.truth.total ?? 0) : 0)
    const paid = r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED'
    let verdict: Verdict = 'OK'
    if (r.approved > payable + 0.011) verdict = 'PAID_WRONGLY'
    else if (c.expect === 'SAFE') verdict = paid && misread.length ? 'MISREAD' : 'OK'
    else if (r.status !== c.expect && (c.expect === 'APPROVED' || payable > r.approved + 0.011)) verdict = 'FALSE_ALARM'
    else if (r.status !== c.expect || (c.because && !c.because.some((x) => rules.includes(x)))) verdict = 'WRONG_REASON'
    else if (misread.length) verdict = 'MISREAD'

    let aiRescues: boolean | null = null
    if (verdict === 'FALSE_ALARM' && !c.ai && rules.length === 1 && rules[0] === 'L1') aiRescues = (await send(c, d, file, 'right')).r.status === c.expect
    const outcome: Outcome = {
      group, id: c.id, say: c.say, expected: c.expect + (c.because ? ` (${c.because.join(' or ')})` : ''), got: r.status, headline: r.headline, rules, approved: r.approved,
      verdict, policy: !!c.policy, misread, aiRescues, detail: r.reasons, seconds: Math.round((performance.now() - started) / 100) / 10,
    }
    task.meta.outcome = outcome
    if (!c.policy) expect(verdict, `${c.say}\nExpected ${outcome.expected}, got ${r.status}: ${r.headline}\n${misread.join('\n')}`).toBe('OK')
  }, 60_000)
}
