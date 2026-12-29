import type { PGlite } from '@electric-sql/pglite'
import { useState } from 'react'
import { approvedQuantities, poLinesFor, STEPS, UploadRefused, type Corrections, type Decision, type InvoiceStatus, type Part } from '../engine/pipeline'
import { REST_OF_PO, type POLine } from '../engine/matching'
import { addUp } from '../engine/rules'
import type { Reading } from '../read/types'
import { Chip, Icon, Meter, money, STATUS_ICON, STATUS_LABEL, took, when, type IconName } from './bits'
import { DocumentView } from './DocumentView'
import { again, reject, useProgress, useQuery } from './store'

type StepStatus = 'RUNNING' | 'PASSED' | 'NOTE' | 'PROBLEM' | 'NOT_RUN'
interface Step {
  step: number
  status: StepStatus
  summary: string
  details: { ok: boolean; rule?: string; text: string }[]
  milliseconds: number | null
}
interface Line {
  line_no: number
  description: string
  po_reference: string | null
  quantity: number | null
  unit: string | null
  unit_price: number | null
  net_unit_price: number | null
  line_discount: number
  line_total: number | null
  matched_quantity: number | null
  po_line_id: string | null
  po_id: string | null
  po_description: string | null
  po_price: number | null
  method: string | null
  evidence: string | null
  match_status: InvoiceStatus | null
}

async function loadInvoice(db: PGlite, id: number) {
  const { rows } = await db.query<{ status: InvoiceStatus; decision: Decision | null; vendor_invoice_number: string | null; file_name: string; file_type: string; po_references: string[]; invoice_total: number | null; approved_amount: number; calculated_total: number | null; extracted_data: Reading | null; vendor_id: string | null; legal_name: string | null }>(
    `SELECT i.status, decision, vendor_invoice_number, file_name, file_type, po_references, invoice_total, approved_amount, calculated_total, extracted_data, vendor_id, legal_name
     FROM invoices i LEFT JOIN vendors USING (vendor_id) WHERE invoice_id = $1`, [id])
  if (!rows.length) return null
  const runs = (await db.query<{ run_id: number; started_at: Date; decision: Decision | null; steps: Step[] | null }>(
    `SELECT r.run_id, r.started_at, r.decision, (SELECT json_agg(json_build_object('step', s.step, 'status', s.status, 'summary', s.summary, 'details', s.details, 'milliseconds', s.milliseconds) ORDER BY s.step) FROM run_steps s WHERE s.run_id = r.run_id) AS steps
     FROM runs r WHERE r.invoice_id = $1 ORDER BY r.run_id`, [id])).rows
  const lines = (await db.query<Line>(
    `SELECT l.line_no, l.description, l.po_reference, l.quantity, l.unit_of_measure AS unit, l.unit_price, l.net_unit_price, l.line_discount, l.line_total, m.matched_quantity, m.po_line_id, p.po_id, p.description AS po_description,
       p.unit_price AS po_price, m.match_method AS method, m.evidence, m.status AS match_status
     FROM invoice_line_items l LEFT JOIN invoice_line_po_matches m USING (invoice_line_id) LEFT JOIN po_line_items p USING (po_line_id) WHERE l.invoice_id = $1 ORDER BY l.line_no, m.match_id`, [id])).rows // a confirmed bundle has one row for each PO line it covers
  const pos = [...new Set(lines.flatMap((l) => l.po_id ?? []))]
  const parts = rows[0].decision?.parts ?? []
  const openPOs = rows[0].vendor_id ? (await db.query<{ po_id: string }>(`SELECT po_id FROM purchase_orders WHERE vendor_id = $1 AND status = 'OPEN' ORDER BY po_id`, [rows[0].vendor_id])).rows.map((r) => r.po_id) : []
  return {
    ...rows[0], runs, lines, openPOs,
    poLines: await poLinesFor(db, pos),
    choices: await poLinesFor(db, parts.map((p) => p.poId)),
    used: await approvedQuantities(db, id),
    exceptions: (await db.query<{ exception_id: number; rule_id: string; line_no: number | null; description: string; status: string; resolution: string | null; po_reference: string | null }>(`SELECT * FROM exceptions WHERE invoice_id = $1 ORDER BY exception_id`, [id])).rows,
    audit: (await db.query<{ audit_id: number; action: string; actor: string; reason: string; created_at: Date }>(`SELECT * FROM audit_logs WHERE invoice_id = $1 ORDER BY audit_id`, [id])).rows,
  }
}
type Data = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>

export function InvoiceView({ id }: { id: number }) {
  const data = useQuery((db) => loadInvoice(db, id).then((d) => d ?? ('missing' as const)), id)
  const [chosen, setChosen] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!data || data === 'missing') {
    return (
      <main className="page">
        <a href="#/">Back to invoices</a>
        <p className="muted">{data ? 'This invoice is not in this browser. It may have been removed by a reset.' : 'Loading…'}</p>
      </main>
    )
  }
  const act = async (action: () => Promise<void>) => {
    setError(null)
    try {
      setChosen(null)
      await action()
    } catch (e) {
      if (!(e instanceof UploadRefused)) console.error(e)
      setError(e instanceof UploadRefused ? e.message : 'That did not work. Try again.')
    }
  }
  const fix = (correction?: Corrections) => void act(() => again(id, correction))
  const latest = data.runs.at(-1)!
  const run = data.runs.find((r) => r.run_id === chosen) ?? latest
  const old = run !== latest
  const decision = old ? run.decision : data.decision
  const status: InvoiceStatus = old ? (run.decision?.decision ?? 'ON_HOLD') : data.status
  const held = !old && (data.status === 'ON_HOLD' || (data.status === 'PARTIALLY_APPROVED' && data.decision!.parts.some((p) => p.status === 'ON_HOLD')))

  return (
    <main className="page wide">
      <a href="#/">Back to invoices</a>
      <div className="page-head">
        <div>
          <h1>{data.vendor_invoice_number ?? data.file_name}</h1>
          <p className="muted">
            {[data.legal_name ?? data.extracted_data?.invoice.vendorName, data.po_references.join(', '), data.invoice_total !== null && money(data.invoice_total)].filter(Boolean).join(' · ') || data.file_name}
          </p>
        </div>
        {held && (
          <div className="actions">
            <button onClick={() => fix()}>Check again</button>
            <button onClick={() => confirm('Reject everything on this invoice that is still on hold?') && void act(() => reject(id))}>Reject what is held</button>
          </div>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {data.runs.length > 1 && (
        <div className="runs" role="group" aria-label="Checks of this invoice">
          {data.runs.map((r, i) => (
            <button key={r.run_id} aria-pressed={r === run} onClick={() => setChosen(r.run_id)}>
              Check {i + 1}
            </button>
          ))}
          {old && <span className="muted">An earlier check. The tables below show the latest values.</span>}
        </div>
      )}

      <Verdict decision={decision} status={status} steps={run.steps ?? []} />
      {decision && (decision.parts.length > 1 || (held && decision.parts.length > 0 && fixable(decision.parts[0], data))) && <Parts parts={decision.parts} data={data} fix={old ? null : fix} />}

      <div className="split">
        <DocumentView id={id} type={data.file_type} name={data.file_name} reading={data.extracted_data} />
        <section aria-label="Steps">
          <ol className="steps">
            {STEPS.map((name, i) => (
              <StepRow key={name} name={name} step={run.steps?.find((s) => s.step === i + 1)} final={status} />
            ))}
          </ol>
        </section>
      </div>

      {data.lines.length > 0 && <Lines lines={data.lines} />}
      <div className="pair">
        {data.poLines.length > 0 && <Balance data={data} />}
        {data.extracted_data && data.lines.length > 0 && <Totals reading={data.extracted_data} calculated={data.calculated_total} />}
      </div>
      <Saved data={data} />
    </main>
  )
}

function Verdict({ decision, status, steps }: { decision: Decision | null; status: InvoiceStatus; steps: Step[] }) {
  const progress = useProgress()
  if (!decision) {
    const now = steps.find((s) => s.status === 'RUNNING')
    return (
      <section className="decision processing" aria-live="polite">
        <span className="badge big"><Icon name="spinner" /></span>
        <div>
          <p className="verdict">Checking</p>
          <h2>{now ? `Step ${now.step} of 7: ${STEPS[now.step - 1]}` : 'Waiting for its turn'}</h2>
          <p className="muted">{progress}</p>
        </div>
      </section>
    )
  }
  return (
    <section className={`decision ${status.toLowerCase()}`} aria-live="polite">
      <span className="badge big"><Icon name={STATUS_ICON[status]} /></span>
      <div>
        <p className="verdict">{STATUS_LABEL[status]}</p>
        <h2>{decision.headline}</h2>
        {[...decision.reasons, ...decision.notes].map((t) => <p key={t}>{t}</p>)}
      </div>
      <dl>
        <div>
          <dt>Next step</dt>
          <dd>{decision.next}</dd>
        </div>
      </dl>
    </section>
  )
}

/** One card for each PO on the invoice, with its own decision. */
function Parts({ parts, data, fix }: { parts: Part[]; data: Data; fix: ((c: Corrections) => void) | null }) {
  // With a single PO, the verdict above already says everything except how to fix it.
  if (parts.length === 1) {
    return (
      <section>
        <h2>What you can do</h2>
        <div className="part only">{fix && <Fix part={parts[0]} data={data} fix={fix} />}</div>
      </section>
    )
  }
  return (
    <section>
      <h2>Decision for each PO</h2>
      <div className="parts">
        {parts.map((p) => (
          <article key={p.po} className={`part ${p.status.toLowerCase()}`}>
            <div className="part-head">
              <strong>{p.poId || 'No PO number'}</strong>
              <Chip status={p.status} />
            </div>
            {p.po !== p.poId && <small>{p.po ? `Printed as ${p.po}, corrected by a person` : 'Chosen by a person'}</small>}
            <p className="amount">{money(p.amount)}</p>
            <p>{p.headline}</p>
            {p.status !== 'APPROVED' && p.reasons.filter((r) => r !== p.headline).map((r) => <p key={r} className="muted">{r}</p>)}
            {fix && p.status === 'ON_HOLD' && <Fix part={p} data={data} fix={fix} />}
          </article>
        ))}
      </div>
    </section>
  )
}

/** Can a person fix this part here, by choosing a PO or a PO line? */
function fixable(part: Part, data: Data): boolean {
  return wrongPO(part, data) || !!part.bundles?.length || unmatchedLines(part, data).length > 0
}
/** Lines a person can match by hand. A bundle is left out, because no single PO line fits it. */
const unmatchedLines = (part: Part, data: Data) =>
  data.lines.filter((l) => part.lines.includes(l.line_no) && !l.po_line_id && !data.exceptions.some((e) => e.status === 'OPEN' && e.rule_id === 'L4' && e.line_no === l.line_no))
const wrongPO = (part: Part, data: Data) => data.exceptions.some((e) => e.status === 'OPEN' && ['P1', 'P2', 'P3', 'P5'].includes(e.rule_id) && (e.po_reference ?? '') === part.po)

function Fix({ part, data, fix }: { part: Part; data: Data; fix: (c: Corrections) => void }) {
  const [other, setOther] = useState('')
  if (wrongPO(part, data)) {
    const rest = data.openPOs.filter((id) => !part.suggestions.some((s) => s.poId === id))
    return (
      <div className="fix">
        {part.suggestions.map((s) => (
          <div key={s.poId}>
            <button className="primary" onClick={() => fix({ pos: { [part.po]: s.poId } })}>Use {s.poId}</button>
            <small>{s.reason}</small>
          </div>
        ))}
        {rest.length > 0 && (
          <label>
            {part.suggestions.length ? 'Or choose another PO' : 'Choose the right PO'}
            <span className="choose">
              <select value={other} onChange={(e) => setOther(e.target.value)}>
                <option value="">Select</option>
                {rest.map((id) => <option key={id}>{id}</option>)}
              </select>
              <button disabled={!other} onClick={() => fix({ pos: { [part.po]: other } })}>Use it</button>
            </span>
          </label>
        )}
      </div>
    )
  }
  const unmatched = unmatchedLines(part, data)
  const choices = data.choices.filter((c) => c.po_id === part.poId)
  return (
    <>
      {part.bundles?.map((b) => (
        <div key={b.line} className="fix">
          <p>"{data.lines.find((l) => l.line_no === b.line)?.description}" would cover everything still open on {b.poId}:</p>
          <ul>
            {b.items.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <button className="primary" onClick={() => fix({ lines: { [b.line]: REST_OF_PO } })}>Confirm this match</button>
        </div>
      ))}
      {unmatched.length > 0 && choices.length > 0 && <MatchByHand lines={unmatched} choices={choices} fix={fix} />}
    </>
  )
}

function MatchByHand({ lines, choices, fix }: { lines: Line[]; choices: POLine[]; fix: (c: Corrections) => void }) {
  const [picked, setPicked] = useState<Record<string, string>>({})
  return (
    <div className="fix">
      {lines.map((l) => (
        <label key={l.line_no}>
          {l.description}
          <select value={picked[l.line_no] ?? ''} onChange={(e) => setPicked({ ...picked, [l.line_no]: e.target.value })}>
            <option value="">Choose the PO line</option>
            {choices.map((c) => <option key={c.po_line_id} value={c.po_line_id}>{c.description}, {money(c.unit_price)} per {c.unit_of_measure}</option>)}
          </select>
        </label>
      ))}
      <button className="primary" disabled={lines.some((l) => !picked[l.line_no])} onClick={() => fix({ lines: picked })}>Match and check again</button>
    </div>
  )
}

const STEP_ICON: Record<StepStatus, IconName> = { RUNNING: 'spinner', PASSED: 'check', NOTE: 'check', PROBLEM: 'pause', NOT_RUN: 'dash' }
const STEP_LABEL: Record<StepStatus, string> = { RUNNING: 'Running', PASSED: 'Passed', NOTE: 'Passed with a note', PROBLEM: 'Problem', NOT_RUN: 'Not run' }

function StepRow({ name, step, final }: { name: string; step?: Step; final: InvoiceStatus }) {
  const progress = useProgress()
  const last = name === 'Decision'
  const done = last && step && step.status !== 'RUNNING'
  return (
    <li className={done ? final.toLowerCase() : (step?.status.toLowerCase() ?? 'pending')}>
      <span className="badge"><Icon name={done ? STATUS_ICON[final] : step ? STEP_ICON[step.status] : 'dot'} /></span>
      <div>
        <div className="step-head">
          <strong>{name}</strong>
          <span className="muted">
            <span className="visually-hidden">{step ? STEP_LABEL[step.status] : 'Waiting'} </span>
            {step && step.status !== 'NOT_RUN' && took(step.milliseconds)}
          </span>
        </div>
        {step && <p>{step.status === 'RUNNING' ? progress || 'Working on it' : step.summary}</p>}
        {step && step.details.length > 0 && (
          <ul>
            {step.details.map((d) => (
              <li key={d.text} className={d.ok ? '' : 'bad'}>
                {d.text}
                {d.rule && <code>{d.rule}</code>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

const METHOD: Record<string, string> = { ITEM_CODE: 'Item code', SAME_WORDS: 'Same words', MODEL_NUMBER: 'Model number', AI: 'AI, then confirmed', MANUAL: 'By a person' }

const Allocation = ({ status }: { status: InvoiceStatus }) => (status === ('PENDING' as string) ? <>Pending</> : <Chip status={status} />)

function Lines({ lines }: { lines: Line[] }) {
  return (
    <section>
      <h2>Invoice lines and the PO lines they use</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>On the invoice</th>
              <th>On the PO</th>
              <th>Matched by</th>
              <th className="num">Qty</th>
              <th className="num">Billed price</th>
              <th className="num">PO price</th>
              <th className="num">Line total</th>
              <th>Allocation</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const bundle = l.matched_quantity !== null && l.matched_quantity !== l.quantity
              // The other PO lines of a bundle follow underneath, without repeating the invoice line.
              if (l.line_no === lines[i - 1]?.line_no) {
                return (
                  <tr key={`${l.line_no}-${l.po_line_id}`}>
                    <td className="muted">Same line</td>
                    <td>{l.po_description}<small>{l.po_id}, uses {l.matched_quantity}</small></td>
                    <td colSpan={3} />
                    <td className="num">{l.po_price === null ? '–' : money(l.po_price)}</td>
                    <td />
                    <td>{l.match_status && <Allocation status={l.match_status} />}</td>
                  </tr>
                )
              }
              return (
              <tr key={`${l.line_no}-${l.po_line_id}`}>
                <td>{l.description}{l.po_reference && <small>Printed for {l.po_reference}</small>}</td>
                <td>{l.po_description ?? <span className="muted">No match</span>}{l.po_id && <small>{l.po_id}{bundle && `, uses ${l.matched_quantity}`}</small>}</td>
                <td title={l.evidence ?? undefined}>{l.method ? METHOD[l.method] : '–'}</td>
                <td className="num">{l.quantity ?? '–'} {l.unit}</td>
                <td className="num">{l.unit_price === null ? '–' : money(l.unit_price)}{l.net_unit_price !== null && l.net_unit_price !== l.unit_price && <small>{money(l.net_unit_price)} before tax</small>}</td>
                <td className="num">{l.po_price === null ? '–' : money(l.po_price)}</td>
                <td className="num">{l.line_total === null ? '–' : money(l.line_total)}{l.line_discount > 0 && <small>{money(l.line_discount)} off</small>}</td>
                <td>{l.match_status === null ? <span className="muted">None</span> : <Allocation status={l.match_status} />}</td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Balance({ data }: { data: Data }) {
  return (
    <section>
      <h2>PO balance</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>PO line</th>
              <th className="num">Ordered</th>
              <th className="num">Received</th>
              <th className="num">Other invoices</th>
              <th className="num">This invoice</th>
              <th className="num">Left</th>
            </tr>
          </thead>
          <tbody>
            {data.poLines.map((p) => {
              const ordered = p.quantity_ordered - p.cancelled_quantity
              const before = data.used.get(p.po_line_id) ?? 0
              const now = data.lines.filter((l) => l.po_line_id === p.po_line_id).reduce((s, l) => s + (l.matched_quantity ?? 0), 0)
              return (
                <tr key={p.po_line_id}>
                  <td>{p.description}<small>{p.po_id}</small><Meter ordered={ordered} before={before} now={now} /></td>
                  <td className="num">{ordered}</td>
                  <td className="num">{p.received}</td>
                  <td className="num">{before}</td>
                  <td className="num strong">{now}</td>
                  <td className="num">{ordered - before - now}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Totals({ reading, calculated }: { reading: Reading; calculated: number | null }) {
  const { invoice } = reading
  const sums = addUp(invoice)
  const before = sums.included ? ', before tax' : ''
  const rows: [string, string, boolean?][] = [
    [`Goods${invoice.lines.some((l) => l.lineDiscount) ? ', after item discounts' : ''}${before}`, money(sums.goods)],
    ...(sums.discount ? [[`Discount${before}`, `−${money(sums.discount)}`] as [string, string]] : []),
    ...(sums.included
      ? [...(sums.charges ? [[`Charges${before}`, money(sums.charges)] as [string, string]] : []), ['Tax inside the prices', money(sums.tax)] as [string, string]]
      : [...invoice.charges, ...invoice.taxes].map((a) => [a.label, money(a.amount)] as [string, string])),
    ['Calculated total', calculated === null ? '–' : money(calculated), true],
    ['Total on the invoice', invoice.total === null ? 'Not found' : money(invoice.total), true],
  ]
  return (
    <section>
      <h2>How the total adds up</h2>
      <div className="table-wrap">
        <table className="sum">
          <tbody>
            {rows.map(([label, value, strong]) => (
              <tr key={label} className={strong ? 'strong' : ''}>
                <th scope="row">{label}</th>
                <td className="num">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** What this invoice added to the database. */
function Saved({ data }: { data: Data }) {
  const matched = data.lines.filter((l) => l.po_line_id).length
  const counts: [string, number][] = [['invoices', 1], ['invoice_line_items', new Set(data.lines.map((l) => l.line_no)).size], ['invoice_line_po_matches', matched], ['exceptions', data.exceptions.length], ['runs', data.runs.length], ['audit_logs', data.audit.length]]
  return (
    <section>
      <h2>Saved to the database</h2>
      <p className="counts">
        {counts.map(([table, n]) => <a key={table} href={`#/tables/${table}`}>{table} <strong>{n}</strong></a>)}
      </p>
      <div className="pair even">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Exceptions</th><th>Status</th></tr></thead>
            <tbody>
              {data.exceptions.map((e) => (
                <tr key={e.exception_id}>
                  <td>{e.description} <code>{e.rule_id}</code></td>
                  <td>{e.status === 'OPEN' ? 'Open' : 'Resolved'}{e.resolution && <small>{e.resolution}</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.exceptions.length && <p className="empty">None</p>}
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Audit log</th><th className="num">When</th></tr></thead>
            <tbody>
              {data.audit.map((a) => (
                <tr key={a.audit_id}>
                  <td>{a.reason}<small>{a.actor === 'SYSTEM' ? 'System' : 'Person'}: {a.action.toLowerCase().replaceAll('_', ' ')}</small></td>
                  <td className="num">{when(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
