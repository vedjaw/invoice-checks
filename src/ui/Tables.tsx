import { TABLES, type TableName } from '../db/schema'
import { useQuery } from './store'

const ABOUT: Record<TableName, string> = {
  vendors: 'Approved vendors, with the bank details we trust. Pre-filled.',
  purchase_orders: 'What we agreed to buy, and from whom. Pre-filled.',
  po_line_items: 'Items, quantities and prices on each PO. Pre-filled.',
  goods_receipts: 'What the warehouse has accepted so far. Pre-filled.',
  invoices: 'One row for each uploaded invoice, with its decision.',
  invoice_line_items: 'Each line read from an invoice.',
  invoice_line_po_matches: 'The allocations: which invoice line uses which PO line, and how much of it.',
  runs: 'Each time an invoice was checked, with the limits in force at the time.',
  run_steps: 'The 7 steps of every run.',
  exceptions: 'Every problem found, open or resolved.',
  audit_logs: 'Who did what, and when.',
}
/** The uploaded file itself is too large to print. */
const HIDDEN = new Set(['file_data'])

export function Tables({ initial }: { initial?: string }) {
  const table = TABLES.find((t) => t === initial) ?? 'invoice_line_po_matches'
  const counts = useQuery(async (db) => Object.fromEntries((await db.query<{ t: string; n: number }>(TABLES.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(' UNION ALL '))).rows.map((r) => [r.t, r.n])), 'counts')
  const data = useQuery(async (db) => {
    const columns = (await db.query<{ name: string }>(`SELECT column_name AS name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [table])).rows.map((c) => c.name).filter((c) => !HIDDEN.has(c))
    // Uploads add rows at the end, so show the newest first in the tables that grow.
    const order = table === 'vendors' || table === 'purchase_orders' || table === 'po_line_items' || table === 'goods_receipts' ? 'ASC' : 'DESC'
    return { columns, rows: (await db.query<Record<string, unknown>>(`SELECT ${columns.join(', ')} FROM ${table} ORDER BY 1 ${order} LIMIT 200`)).rows }
  }, table)
  return (
    <main className="page wide">
      <h1>Database</h1>
      <p className="muted lead">A real PostgreSQL database running inside this browser. Upload an invoice and the new rows appear here.</p>
      <div className="tables">
        <nav aria-label="Tables">
          {TABLES.map((t) => (
            <a key={t} href={`#/tables/${t}`} aria-current={t === table ? 'page' : undefined}>
              {t} <span className="muted">{counts?.[t] ?? ''}</span>
            </a>
          ))}
        </nav>
        <section aria-label={table}>
          <p className="lead">{ABOUT[table]}</p>
          <div className="table-wrap">
            <table className="raw">
              <thead>
                <tr>{data?.columns.map((c) => <th key={c}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {data?.rows.map((row) => (
                  <tr key={String(row[data.columns[0]])}>
                    {data.columns.map((c) => <td key={c} title={long(row[c])}>{text(row[c])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            {data && !data.rows.length && <p className="empty">No rows yet. Upload an invoice to fill this table.</p>}
          </div>
        </section>
      </div>
    </main>
  )
}

function text(value: unknown): string {
  if (value === null) return '–'
  if (value instanceof Date) return value.toLocaleString('en-IN')
  const s = Array.isArray(value) && value.every((v) => typeof v === 'string') ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return s.length > 70 ? `${s.slice(0, 68)}…` : s
}
const long = (value: unknown) => (typeof value === 'object' && value !== null && !(value instanceof Date) ? JSON.stringify(value).slice(0, 1000) : undefined)
