import { expect, test } from 'vitest'
import { REST_OF_PO } from '../src/engine/matching'
import { rejectHeld } from '../src/engine/pipeline'
import { parseInvoice } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

// PO-2026-019: 10 keyboards, 10 mice and 10 headsets, ₹50,000 in all.
const PO = { poNumbers: ['PO-2026-019'] }
const lot = (unitPrice: number, over = {}) => ({ description: 'IT equipment for new joiners', unit: 'lot', quantity: 1, unitPrice, ...over })
const HEADSETS = { description: 'Arvo Headset HS-5200', quantity: 10, unitPrice: 2800 }
const noAi = { suggest: async () => { throw new Error('the AI must not be asked about a lot') } }

test('a bundle worth the whole PO waits for a person, then uses every PO line', async () => {
  const w = await typedWorld(noAi)
  const held = await w.send(reading({ ...PO, lines: [lot(50000)] }))
  expect(held).toMatchObject({ status: 'ON_HOLD', headline: 'Line 1 is a bundle', approved: 0 })
  expect(held.parts[0].bundles).toEqual([{ line: 1, poId: 'PO-2026-019', items: ['10 × Arvo Keyboard KB-1200', '10 × Arvo Mouse MS-3100', '10 × Arvo Headset HS-5200'] }])
  expect(await w.rows(`SELECT rule_id, line_no, status FROM exceptions`)).toEqual([{ rule_id: 'L4', line_no: 1, status: 'OPEN' }])
  // Checking again without an answer changes nothing.
  expect((await w.again(held.id)).status).toBe('ON_HOLD')

  const done = await w.again(held.id, { lines: { 1: REST_OF_PO } })
  expect(done).toMatchObject({ status: 'APPROVED', approved: 59000 })
  expect(done.parts[0].bundles).toEqual([])
  expect(await w.rows(`SELECT po_line_id, matched_quantity, match_method, status FROM invoice_line_po_matches JOIN invoice_line_items USING (invoice_line_id) WHERE invoice_id = $1 ORDER BY 1`, [held.id])).toEqual(
    ['POL-024', 'POL-025', 'POL-026'].map((po_line_id) => ({ po_line_id, matched_quantity: 10, match_method: 'MANUAL', status: 'APPROVED' })))
  expect(await w.rows(`SELECT reason FROM audit_logs WHERE action = 'CORRECTED'`)).toEqual([{ reason: 'Line 1 covers everything still open on its PO' }])

  // The PO is now used up, for single items and for another lot.
  expect(await w.send(reading({ ...PO, invoiceNumber: 'KTS-2001', lines: [HEADSETS] }))).toMatchObject({ status: 'ON_HOLD', headline: 'Billed 20 of 10 ordered' })
  const second = await w.send(reading({ ...PO, invoiceNumber: 'KTS-2002', lines: [lot(20000)] }))
  expect(second.reasons[0]).toContain('Nothing is still open on PO-2026-019')
})

test('a price that does not fit is never matched, even if a person says so', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ ...PO, lines: [lot(45000)] }))
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Line 1 is a bundle that does not fit the PO' })
  expect(r.reasons[0]).toContain('It is ₹45,000 before tax, but ₹50,000 is still open on PO-2026-019.')
  expect(r.parts[0].bundles).toEqual([])
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'ON_HOLD', approved: 0 })
})

test('other lines on the invoice are taken off first', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ ...PO, lines: [lot(22000), HEADSETS] }))
  expect(r.parts[0].bundles![0].items).toEqual(['10 × Arvo Keyboard KB-1200', '10 × Arvo Mouse MS-3100'])
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'APPROVED', approved: 59000 })
})

test('stock used by another invoice before the person confirms', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ ...PO, lines: [lot(50000)] }))
  expect((await w.send(reading({ ...PO, invoiceNumber: 'KTS-2001', lines: [HEADSETS] }))).status).toBe('APPROVED')
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'ON_HOLD', headline: 'Line 1 is a bundle that does not fit the PO', approved: 0 })
})

test('confirming does not skip the goods check', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ poNumbers: ['PO-2026-004'], lines: [lot(45000, { description: 'Docking stations' })] }))
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'ON_HOLD', headline: 'Only 4 of 6 billed have arrived', approved: 0 })
})

test('one unit that costs as much as several items is a bundle, an ordinary unknown line is not', async () => {
  const w = await typedWorld()
  expect(await w.send(reading({ ...PO, lines: [lot(50000, { description: 'IT equipment', unit: 'pcs' })] }))).toMatchObject({ headline: 'Line 1 is a bundle' })
  expect(await w.send(reading({ invoiceNumber: 'KTS-2001', invoiceDate: '2026-12-21', lines: [{ description: 'Portable computer', quantity: 1, unitPrice: 50000 }] }))).toMatchObject({ headline: 'Line 1 could not be matched' })
})

test('two POs: the bundle goes to the one it fits, and the other is still paid', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ poNumbers: ['PO-2026-002', 'PO-2026-019'], lines: [{ description: 'Arvo Laptop A5420 14-inch', quantity: 1, unitPrice: 50000 }, lot(50000)] }))
  expect(r.parts.map((p) => [p.poId, p.status, p.bundles!.length])).toEqual([['PO-2026-002', 'APPROVED', 0], ['PO-2026-019', 'ON_HOLD', 1]])
  await rejectHeld(w.db, r.id)
  const [{ decision }] = await w.rows<{ decision: typeof r }>(`SELECT decision FROM invoices WHERE invoice_id = $1`, [r.id])
  expect(decision.parts[1]).toMatchObject({ status: 'REJECTED', bundles: [] })
})

test('both at once: a bundle with tax inside its price', async () => {
  const w = await typedWorld(noAi)
  const r = await w.send(reading({ ...PO, lines: [lot(59000)], taxes: [{ label: 'GST', amount: 9000 }], total: 59000 }))
  expect(r.headline).toBe('Line 1 is a bundle')
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'APPROVED', approved: 59000 })
})

test('reads a lot with and without a rate, and does not mistake a pot for one', () => {
  const heading: [number, string][] = [[0, 'Description'], [300, 'Qty'], [340, 'Unit'], [400, 'Rate'], [480, 'Amount']]
  const lines = parseInvoice(page([
    heading,
    [[0, 'IT equipment'], [300, '1'], [340, 'lot'], [400, '50,000.00'], [480, '50,000.00']],
    [[0, 'Cabling work'], [300, '2'], [340, 'lots'], [480, '8,000.00']],
    [[0, 'Site visit'], [340, 'job'], [400, '900.00'], [480, '900.00']],
    [[0, 'Flower Pot'], [300, '4'], [400, '100.00'], [480, '400.00']],
  ])).lines
  expect(lines.map((l) => [l.description, l.quantity, l.unit, l.unitPrice, l.lineTotal])).toEqual([
    ['IT equipment', 1, 'lot', 50000, 50000], ['Cabling work', 2, 'lots', 4000, 8000], ['Site visit', 1, 'job', 900, 900], ['Flower Pot', 4, null, 100, 400],
  ])
})
