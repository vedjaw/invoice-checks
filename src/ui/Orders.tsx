import { useState } from 'react'
import { day, Meter, money } from './bits'
import { useQuery } from './store'

interface Line {
  po_id: string
  po_date: string
  po_status: string
  legal_name: string
  po_line_id: string
  description: string
  unit: string
  price: number
  ordered: number
  received: number
  approved: number
  invoices: string | null
}

const load = `SELECT po.po_id, po.po_date, po.status AS po_status, v.legal_name, l.po_line_id, l.description, l.unit_of_measure AS unit, l.unit_price AS price,
  l.quantity_ordered - l.cancelled_quantity AS ordered, COALESCE(g.quantity_accepted, 0) AS received,
  COALESCE(SUM(m.matched_quantity) FILTER (WHERE m.status = 'APPROVED'), 0) AS approved,
  STRING_AGG(DISTINCT i.vendor_invoice_number, ', ') FILTER (WHERE m.status = 'APPROVED') AS invoices
  FROM purchase_orders po JOIN vendors v USING (vendor_id) JOIN po_line_items l USING (po_id) LEFT JOIN goods_receipts g USING (po_line_id)
  LEFT JOIN invoice_line_po_matches m USING (po_line_id) LEFT JOIN invoice_line_items il USING (invoice_line_id) LEFT JOIN invoices i USING (invoice_id)
  GROUP BY po.po_id, v.legal_name, l.po_line_id, g.quantity_accepted ORDER BY po.po_id, l.po_line_id`

export function Orders() {
  const lines = useQuery(async (db) => (await db.query<Line>(load)).rows, 'orders')
  const [search, setSearch] = useState('')
  const shown = lines?.filter((l) => `${l.po_id} ${l.legal_name} ${l.description}`.toLowerCase().includes(search.toLowerCase())) ?? []
  const status = (l: Line) => (l.po_status !== 'OPEN' ? l.po_status.toLowerCase() : l.approved >= l.ordered ? 'fully billed' : l.approved > 0 ? 'partly billed' : 'open')
  return (
    <main className="page">
      <div className="page-head">
        <h1>Purchase orders</h1>
        <input type="search" placeholder="Search PO, vendor or item" aria-label="Search purchase orders" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="muted lead">Already in the database. Each approved invoice uses up part of a PO line, and the rest stays open for the next one.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>PO</th>
              <th>Item</th>
              <th className="num">Price</th>
              <th className="num">Ordered</th>
              <th className="num">Received</th>
              <th className="num">Billed</th>
              <th className="num">Left</th>
              <th>Used</th>
              <th>Invoices</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.po_line_id}>
                <td className="nowrap">
                  <strong>{l.po_id}</strong>
                  <small>{day(l.po_date)}</small>
                </td>
                <td>
                  {l.description}
                  <small>{l.legal_name}</small>
                </td>
                <td className="num">{money(l.price)}<small>per {l.unit}</small></td>
                <td className="num">{l.ordered}</td>
                <td className="num">{l.received}</td>
                <td className="num">{l.approved}</td>
                <td className="num strong">{l.po_status === 'OPEN' ? l.ordered - l.approved : '–'}</td>
                <td><Meter ordered={l.ordered} before={l.approved} /><small>{status(l)}</small></td>
                <td>{l.invoices ?? <span className="muted">None yet</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {lines && !shown.length && <p className="empty">No purchase order matches "{search}".</p>}
      </div>
    </main>
  )
}
