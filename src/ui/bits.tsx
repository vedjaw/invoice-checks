import type { InvoiceStatus } from '../engine/pipeline'

export { money } from '../engine/rules'

export const when = (value: Date | string) => new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const took = (ms: number | null) => (ms === null ? '' : ms < 100 ? 'under 0.1 s' : `${(ms / 1000).toFixed(1)} s`)

export const STATUS_LABEL: Record<InvoiceStatus, string> = {
  PROCESSING: 'Checking', APPROVED: 'Approved', PARTIALLY_APPROVED: 'Partly approved', ON_HOLD: 'On hold', REJECTED: 'Rejected',
}

export type IconName = 'check' | 'half' | 'pause' | 'cross' | 'dot' | 'spinner' | 'dash'
export const STATUS_ICON: Record<InvoiceStatus, IconName> = { PROCESSING: 'spinner', APPROVED: 'check', PARTIALLY_APPROVED: 'half', ON_HOLD: 'pause', REJECTED: 'cross' }

export function Icon({ name }: { name: IconName }) {
  if (name === 'spinner') return <span className="spinner" aria-hidden="true" />
  const paths: Record<Exclude<IconName, 'spinner'>, string> = {
    check: 'M3.5 8.5l3 3 6-7', half: 'M8 2.5a5.5 5.5 0 0 1 0 11z', pause: 'M6 4v8M10 4v8', cross: 'M4.5 4.5l7 7M11.5 4.5l-7 7', dot: 'M8 8h.01', dash: 'M5 8h6',
  }
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d={paths[name]} fill={name === 'half' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Chip({ status }: { status: InvoiceStatus }) {
  return (
    <span className={`chip ${status.toLowerCase()}`}>
      <span className="badge">
        <Icon name={STATUS_ICON[status]} />
      </span>
      {STATUS_LABEL[status]}
    </span>
  )
}

/** How much of a PO line is used. The numbers are always printed next to it, so the bar is only a quick picture. */
export function Meter({ ordered, before, now = 0 }: { ordered: number; before: number; now?: number }) {
  const pct = (n: number) => `${Math.max(0, Math.min(100, (100 * n) / Math.max(ordered, before + now)))}%`
  return (
    <span className="meter" aria-hidden="true">
      <span className="used" style={{ width: pct(before) }} />
      <span className={before + now > ordered ? 'now over' : 'now'} style={{ width: pct(now) }} />
    </span>
  )
}
