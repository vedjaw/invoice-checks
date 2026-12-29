import { afterAll, expect, test } from 'vitest'
import { world } from './helpers'
import { closeOcr } from './platform'
afterAll(closeOcr)

test('one invoice, one PO (digital PDF)', async () => {
  const w = await world()
  const r = await w.upload('01-one-po.pdf')
  expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-001', approved: 148680 })
})

test('one invoice, three POs (digital PDF): every PO gets its own allocation', async () => {
  const w = await world()
  const r = await w.upload('02-three-pos.pdf')
  expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-005, PO-2026-006 and PO-2026-007', approved: 206736 })
  expect(r.parts.map((p) => [p.po, p.status, p.lines])).toEqual([['PO-2026-005', 'APPROVED', [1]], ['PO-2026-006', 'APPROVED', [2]], ['PO-2026-007', 'APPROVED', [3, 4]]])
  expect(r.parts.reduce((s, p) => s + p.amount, 0)).toBeCloseTo(206736, 2)
  const matches = await w.rows(`SELECT m.status, m.matched_quantity AS qty, p.po_id FROM invoice_line_po_matches m JOIN invoice_line_items l USING (invoice_line_id) JOIN po_line_items p USING (po_line_id) WHERE l.invoice_id = $1 ORDER BY l.line_no`, [r.id])
  expect(matches).toEqual([{ status: 'APPROVED', qty: 10, po_id: 'PO-2026-005' }, { status: 'APPROVED', qty: 4, po_id: 'PO-2026-006' }, { status: 'APPROVED', qty: 6, po_id: 'PO-2026-007' }, { status: 'APPROVED', qty: 10, po_id: 'PO-2026-007' }])
})

test('three POs, one wrong (scan): two are approved, one is held, then a person fixes it', async () => {
  const w = await world()
  const r = await w.upload('03-three-pos-one-wrong.jpg')
  expect(r).toMatchObject({ status: 'PARTIALLY_APPROVED', headline: '2 of 3 POs approved, PO-2026-071 on hold' })
  expect(r.parts.map((p) => [p.po, p.status])).toEqual([['PO-2026-015', 'APPROVED'], ['PO-2026-016', 'APPROVED'], ['PO-2026-071', 'ON_HOLD']])
  const held = r.parts[2]
  expect(held.suggestions).toEqual([{ poId: 'PO-2026-017', reason: 'Same vendor, the line matches, and the quantity is still open' }])
  expect(r.approved + held.amount).toBeCloseTo(234348, 2)
  expect(await w.rows(`SELECT rule_id, po_reference, status FROM exceptions`)).toEqual([{ rule_id: 'P2', po_reference: 'PO-2026-071', status: 'OPEN' }])
  // The wrong line must not use up any PO balance.
  expect(await w.rows(`SELECT count(*)::int AS n FROM invoice_line_po_matches m JOIN invoice_line_items l USING (invoice_line_id) WHERE l.invoice_id = $1`, [r.id])).toEqual([{ n: 2 }])

  const fixed = await w.again(r.id, { pos: { 'PO-2026-071': 'PO-2026-017' } })
  expect(fixed).toMatchObject({ status: 'APPROVED', approved: 234348, headline: 'Matches PO-2026-015, PO-2026-016 and PO-2026-017' })
  expect(await w.rows(`SELECT status FROM exceptions`)).toEqual([{ status: 'RESOLVED' }])
  expect(await w.rows(`SELECT actor, reason FROM audit_logs WHERE action = 'CORRECTED'`)).toEqual([{ actor: 'REVIEWER', reason: 'Use PO-2026-017 instead of PO-2026-071' }])
}, 30000)
