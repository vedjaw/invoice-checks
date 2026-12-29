import { PGlite, types } from '@electric-sql/pglite'
import { SCHEMA, TABLES } from './schema'
import { seed } from './seed'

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
  if (!ready.rows[0].ready) await create(db)
  return db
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
