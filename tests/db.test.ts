import { expect, test } from 'vitest'
import { openDatabase, resetDatabase, upgrade } from '../src/db/db'
import { TABLES } from '../src/db/schema'

test('starts with sample data in every master table', async () => {
  const db = await openDatabase()
  const count = async (t: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n
  const counts = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(t)])))
  expect(counts).toMatchObject({ vendors: 6, purchase_orders: 20, po_line_items: 28, goods_receipts: 28, invoices: 3, invoice_line_items: 3, invoice_line_po_matches: 3, runs: 0, exceptions: 0 })
  // Each history row must point at the PO line it names.
  const wrong = await db.query(`SELECT 1 FROM invoice_line_po_matches m JOIN invoice_line_items l USING (invoice_line_id) JOIN po_line_items p USING (po_line_id) WHERE p.po_id <> l.po_reference OR p.description <> l.description`)
  expect(wrong.rows).toHaveLength(0)
  await db.query(`DELETE FROM invoices`)
  await resetDatabase(db)
  expect(await count('invoices')).toBe(3)
})

test('a database from before a new version gets its columns and POs, and keeps uploads', async () => {
  const db = await openDatabase()
  await db.exec(`ALTER TABLE invoices DROP COLUMN prices_include_tax; ALTER TABLE invoice_line_items DROP COLUMN net_unit_price;
    DELETE FROM goods_receipts WHERE po_line_id > 'POL-023'; DELETE FROM po_line_items WHERE po_id >= 'PO-2026-019'; DELETE FROM purchase_orders WHERE po_id >= 'PO-2026-019';
    UPDATE goods_receipts SET quantity_accepted = 5 WHERE po_line_id = 'POL-005'; INSERT INTO invoices (file_name) VALUES ('mine.pdf')`)
  await upgrade(db)
  const { rows } = await db.query(`SELECT (SELECT count(*)::int FROM po_line_items) AS lines, (SELECT count(*)::int FROM purchase_orders) AS orders, (SELECT quantity_accepted FROM goods_receipts WHERE po_line_id = 'POL-005') AS changed,
    (SELECT count(*)::int FROM invoices WHERE file_name = 'mine.pdf' AND NOT prices_include_tax) AS uploads`)
  expect(rows).toEqual([{ lines: 28, orders: 20, changed: 5, uploads: 1 }])
})
