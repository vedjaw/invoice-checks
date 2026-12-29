import { expect, test } from 'vitest'
import { openDatabase, resetDatabase } from '../src/db/db'
import { TABLES } from '../src/db/schema'

test('starts with sample data in every master table', async () => {
  const db = await openDatabase()
  const count = async (t: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n
  const counts = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(t)])))
  expect(counts).toMatchObject({ vendors: 6, purchase_orders: 18, po_line_items: 23, goods_receipts: 23, invoices: 3, invoice_line_items: 3, invoice_line_po_matches: 3, runs: 0, exceptions: 0 })
  // Each history row must point at the PO line it names.
  const wrong = await db.query(`SELECT 1 FROM invoice_line_po_matches m JOIN invoice_line_items l USING (invoice_line_id) JOIN po_line_items p USING (po_line_id) WHERE p.po_id <> l.po_reference OR p.description <> l.description`)
  expect(wrong.rows).toHaveLength(0)
  await db.query(`DELETE FROM invoices`)
  await resetDatabase(db)
  expect(await count('invoices')).toBe(3)
})
