import { useRef, useState } from 'react'
import { MAX_FILE_MB, MAX_PAGES } from '../config'
import { UploadRefused, type Decision, type InvoiceStatus } from '../engine/pipeline'
import { Chip, money, took, when } from './bits'
import { SAMPLE_GROUPS, sampleUrl } from './samples'
import { reset, upload, useBusy, useQuery } from './store'

interface Row {
  invoice_id: number
  vendor_invoice_number: string | null
  file_name: string | null
  legal_name: string | null
  invoice_total: number | null
  approved_amount: number
  status: InvoiceStatus
  decision: Decision | null
  is_sample_history: boolean
  received_at: Date
  ms: number | null
}

const load = `SELECT i.invoice_id, vendor_invoice_number, file_name, COALESCE(legal_name, extracted_data->'invoice'->>'vendorName') AS legal_name, invoice_total, approved_amount, i.status, i.decision, is_sample_history, received_at,
  (SELECT SUM(milliseconds)::int FROM run_steps WHERE run_id = (SELECT MAX(run_id) FROM runs r WHERE r.invoice_id = i.invoice_id)) AS ms
  FROM invoices i LEFT JOIN vendors USING (vendor_id) ORDER BY i.invoice_id DESC`

export function Invoices() {
  const rows = useQuery(async (db) => (await db.query<Row>(load)).rows, 'invoices')
  const busy = useBusy()
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  async function send(files: { name: string; bytes: () => Promise<ArrayBuffer> }[]) {
    setError(null)
    const ids: number[] = []
    for (const file of files) {
      try {
        ids.push(await upload(file.name, await file.bytes()))
      } catch (e) {
        if (!(e instanceof UploadRefused)) console.error(e)
        setError(e instanceof UploadRefused ? e.message : `${file.name} could not be opened. Try again.`)
      }
    }
    if (ids.length === 1 && files.length === 1) location.hash = `#/invoices/${ids[0]}`
  }
  const pick = (list: FileList | null) => void send([...(list ?? [])].map((f) => ({ name: f.name, bytes: () => f.arrayBuffer() })))
  const sample = (file: string) =>
    void send([{ name: file, bytes: async () => {
      const response = await fetch(sampleUrl(file))
      if (!response.ok) throw new Error(`Sample returned ${response.status}`)
      return response.arrayBuffer()
    } }])

  const mine = rows?.filter((r) => !r.is_sample_history && r.status !== 'PROCESSING') ?? []
  const sum = (f: (r: Row) => number) => mine.reduce((s, r) => s + f(r), 0)
  const timed = mine.filter((r) => r.ms !== null)
  const done = new Set(rows?.map((r) => r.file_name))

  return (
    <main className="page">
      <div className="page-head">
        <h1>Invoices</h1>
        <button
          className="quiet"
          disabled={busy}
          onClick={() => {
            if (confirm('Remove every uploaded invoice and restore the sample data? This only affects this browser.')) void reset()
          }}
        >
          Reset demo data
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div
        className={`drop ${dragging ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          pick(e.dataTransfer.files)
        }}
      >
        <div>
          <strong>Upload an invoice</strong>
          <p className="muted">PDF, JPG, PNG or WEBP, up to {MAX_FILE_MB} MB and {MAX_PAGES} pages. Scans and photos are fine. Several files run one after another.</p>
        </div>
        <button className="primary" onClick={() => picker.current?.click()}>Choose files</button>
        <input ref={picker} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple hidden aria-label="Invoice files" onChange={(e) => {
          pick(e.target.files)
          e.target.value = ''
        }} />
      </div>

      <dl className="tiles">
        <Tile label="Checked" value={String(mine.length)} />
        <Tile label="Fully approved" value={String(mine.filter((r) => r.status === 'APPROVED').length)} note={mine.length ? `${Math.round((100 * mine.filter((r) => r.status === 'APPROVED').length) / mine.length)}% with no one stepping in` : undefined} />
        <Tile label="Approved to pay" value={money(sum((r) => r.approved_amount))} />
        <Tile label="Held or rejected" value={money(sum((r) => (r.invoice_total ?? 0) - r.approved_amount))} />
        <Tile label="Average time" value={timed.length ? took(timed.reduce((s, r) => s + r.ms!, 0) / timed.length) : '–'} />
      </dl>

      <section>
        <h2>History</h2>
        <div className="table-wrap">
          <table className="history">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Vendor</th>
                <th className="num">Total</th>
                <th className="num">Approved</th>
                <th>Decision</th>
                <th>Why</th>
                <th className="num">When</th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((r) => (
                <tr key={r.invoice_id} className={r.is_sample_history ? 'past' : ''}>
                  <td>{r.is_sample_history ? r.vendor_invoice_number : <a href={`#/invoices/${r.invoice_id}`}>{r.vendor_invoice_number ?? r.file_name}</a>}</td>
                  <td>{r.legal_name ?? '–'}</td>
                  <td className="num">{r.invoice_total === null ? '–' : money(r.invoice_total)}</td>
                  <td className="num">{r.status === 'PROCESSING' ? '–' : money(r.approved_amount)}</td>
                  <td><Chip status={r.status} /></td>
                  <td>{r.decision?.headline ?? 'In progress'}</td>
                  <td className="num">{when(r.received_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Sample invoices</h2>
        <p className="muted lead">Run one here, or download it and upload it yourself.</p>
        <div className="groups">
          {SAMPLE_GROUPS.map((group) => (
            <div key={group.title} className="group">
              <h3>{group.title}</h3>
              <p className="muted">{group.about}</p>
              <ul>
                {group.samples.map((s) => (
                  <li key={s.file}>
                    <div>
                      <strong>{s.title}</strong> <span className="kind">{s.kind}</span>
                      <small>{s.expect}</small>
                    </div>
                    <span className="do">
                      <a href={sampleUrl(s.file)} download aria-label={`Download ${s.title}`}>Download</a>
                      <button onClick={() => sample(s.file)} disabled={done.has(s.file)} aria-label={`Run ${s.title}`}>{done.has(s.file) ? 'Done' : 'Run'}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile">
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <small>{note}</small>}
      </dd>
    </div>
  )
}
