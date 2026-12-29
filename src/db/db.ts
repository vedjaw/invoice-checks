import { PGlite, types } from '@electric-sql/pglite'
import { SCHEMA, TABLES, UPGRADE } from './schema'
import { ORDERS, seed, seedOrders } from './seed'

/** What both the database and an open transaction can do. */
export interface Queryable {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
  exec(sql: string): Promise<unknown>
}

/** `idb://name` keeps data in this browser between visits. No name means memory only, which the tests use. */
export async function openDatabase(where?: string): Promise<PGlite> {
  // Every change is on disk before we go on, so a decision shown on screen is a decision that is saved.
  const options = { parsers: { [types.NUMERIC]: Number, [types.DATE]: (v: string) => v }, relaxedDurability: false }
  const db = where ? await PGlite.create(where, options) : await PGlite.create(options)
  const ready = await db.query<{ ready: boolean }>(`SELECT to_regclass('audit_logs') IS NOT NULL AS ready`)
  if (ready.rows[0].ready) await upgrade(db)
  else await create(db)
  return db
}

/** Someone who opened the page before a new version gets its columns and POs, and keeps their uploads. */
export async function upgrade(db: PGlite): Promise<void> {
  const { rows } = await db.query<{ columns: number; orders: number }>(
    `SELECT (SELECT count(*)::int FROM information_schema.columns WHERE (table_name, column_name) IN (('invoices','prices_include_tax'), ('invoice_line_items','net_unit_price'))) AS columns,
       (SELECT count(*)::int FROM purchase_orders) AS orders`)
  if (rows[0].columns === 2 && rows[0].orders >= ORDERS.length) return
  await db.transaction(async (tx) => {
    await tx.exec(UPGRADE)
    await seedOrders(tx)
  })
}

async function create(db: PGlite): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.exec(SCHEMA)
    await seed(tx)
  })
}

/** Throw away every upload and put the sample data back. */
export async function resetDatabase(db: PGlite): Promise<void> {
  await db.exec(`DROP TABLE IF EXISTS ${[...TABLES].reverse().join(', ')} CASCADE`)
  await create(db)
}
