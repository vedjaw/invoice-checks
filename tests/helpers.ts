import type { PGlite } from '@electric-sql/pglite'
import { openDatabase, resetDatabase } from '../src/db/db'
import type { Ai } from '../src/engine/ai'
import { checkAgain, execute, receive, type Corrections, type Decision, type Deps } from '../src/engine/pipeline'
import { READER_VERSION, type ReadInvoice, type ReadLine } from '../src/read/types'
import { nodePlatform, sample } from './platform'
import { readFile } from '../src/read/reader'

export interface World {
  db: PGlite
  deps: Deps
  upload(name: string, bytes?: Uint8Array): Promise<Outcome>
  again(invoiceId: number, correction?: Corrections): Promise<Outcome>
  rows<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
}
export interface Outcome extends Decision {
  id: number
  runId: number
  status: string
  approved: number
}

// Starting PostgreSQL is the slow part, so each test file starts it once and restores the sample data for each test.
let shared: Promise<PGlite> | null = null
async function freshDatabase(): Promise<PGlite> {
  if (!shared) return (shared = openDatabase())
  const db = await shared
  await resetDatabase(db)
  return db
}

export async function world(options: { ai?: Ai | null; read?: Deps['read'] } = {}): Promise<World> {
  const db = await freshDatabase()
  const deps: Deps = { db, read: options.read ?? ((b, t, p) => readFile(b, t, nodePlatform, p)), ai: () => options.ai ?? null, changed() {}, paceMs: 0 }
  const rows = async <T,>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params)).rows
  const finish = async (runId: number): Promise<Outcome> => {
    await execute(deps, runId)
    const [r] = await rows<{ id: number; status: string; decision: Decision; approved: number }>(
      `SELECT i.invoice_id AS id, i.status, i.decision, i.approved_amount AS approved FROM runs JOIN invoices i USING (invoice_id) WHERE run_id = $1`, [runId])
    return { ...r.decision, id: r.id, status: r.status, approved: r.approved, runId }
  }
  return {
    db, deps, rows,
    async upload(name, bytes = sample(name)) {
      return finish(await receive(db, name, bytes as Uint8Array<ArrayBuffer>))
    },
    async again(invoiceId, correction) {
      return finish(await checkAgain(db, invoiceId, correction))
    },
  }
}

/** A typed-in reading, for rule tests that do not need a real document. */
export function reading(over: Omit<Partial<ReadInvoice>, 'lines'> & { lines: (Partial<ReadLine> & { description: string; quantity: number; unitPrice: number })[] }): ReadInvoice {
  const lines = over.lines.map((l) => ({ poReference: null, itemCode: null, unit: 'pcs', lineDiscount: 0, lineTotal: l.quantity * l.unitPrice, ...l }))
  const taxable = lines.reduce((s, l) => s + (l.lineTotal ?? 0), 0) - (over.discount ?? 0) + (over.charges ?? []).reduce((s, c) => s + c.amount, 0)
  const tax = Math.round(taxable * 18) / 100
  return {
    invoiceNumber: 'KTS-2000', invoiceDate: '2026-12-20', currency: 'INR', vendorName: 'Kaveri Tek Supplies Pvt Ltd', vendorGstin: '29AAKCK4821M1Z5',
    poNumbers: ['PO-2026-002'], bankAccount: '000111222333', bankIfsc: 'TEST0000001', subtotal: null, discount: 0, charges: [],
    taxes: [{ label: 'IGST 18%', amount: tax }], total: Math.round((taxable + tax) * 100) / 100, pricesIncludeTax: null, unsure: [], boxes: [], ...over, lines,
  }
}

/** Upload typed-in readings: the "file" is a few bytes that look like a PDF, and the reader returns whatever is queued. */
export async function typedWorld(ai?: Ai | null) {
  const queue: ReadInvoice[] = []
  const w = await world({ ai, read: async () => ({ version: READER_VERSION, invoice: queue.shift()!, method: 'PDF_TEXT', notes: ['Typed in'], corners: [null] }) })
  let n = 0
  return { ...w, queue, send: (inv: ReadInvoice) => (queue.push(inv), w.upload(`typed-${++n}.pdf`, new TextEncoder().encode(`%PDF typed ${n}`))) }
}
