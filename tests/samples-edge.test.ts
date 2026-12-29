import { afterAll, expect, test } from 'vitest'
import type { Ai } from '../src/engine/ai'
import { REST_OF_PO } from '../src/engine/matching'
import { world } from './helpers'
import { closeOcr } from './platform'
afterAll(closeOcr)

test('changed bank account (scanned PDF) is held', async () => {
  const w = await world()
  const r = await w.upload('07-bank-changed-scan.pdf')
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Bank details have changed', approved: 0 })
  expect(r.next).toContain('+91 00000 00303')
}, 30000)

test('no PO number (photo): held with one suggestion, approved once a person picks it', async () => {
  const w = await world()
  const r = await w.upload('08-no-po-photo.jpg')
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'No PO number on the invoice' })
  expect(r.parts[0].suggestions.map((s) => s.poId)).toEqual(['PO-2026-011'])
  expect(await w.again(r.id, { pos: { '': 'PO-2026-011' } })).toMatchObject({ status: 'APPROVED', approved: 26550 })
}, 30000)

test('different wording: held without the AI, approved with it, refused when the AI is wrong', async () => {
  const none = await world()
  const held = await none.upload('09-different-wording.pdf')
  expect(held).toMatchObject({ status: 'ON_HOLD', headline: 'Line 1 could not be matched' })
  expect(await none.again(held.id, { lines: { 1: 'POL-017', 2: 'POL-018' } })).toMatchObject({ status: 'APPROVED' })

  const picking = (picks: string[]): Ai => ({ suggest: async () => ({ picks, model: 'test model' }) })
  const good = await world({ ai: picking(['POL-017', 'POL-018']) })
  expect(await good.upload('09-different-wording.pdf')).toMatchObject({ status: 'APPROVED', approved: 30302.4 })
  expect(await good.rows(`SELECT DISTINCT match_method FROM invoice_line_po_matches WHERE evidence LIKE 'AI%'`)).toEqual([{ match_method: 'AI' }])
  const swapped = await world({ ai: picking(['POL-018', 'POL-017']) })
  expect(await swapped.upload('09-different-wording.pdf')).toMatchObject({ status: 'ON_HOLD', approved: 0 })
})

test('tax inside the prices (picture): taken out, matched and approved', async () => {
  const w = await world()
  const r = await w.upload('10-tax-included.jpg')
  expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-012', approved: 17464 })
  expect(r.notes[0]).toContain('₹2,664 of the total is tax')
}, 30000)

test('several items billed as one lot: held with a suggestion, approved once a person confirms', async () => {
  const w = await world()
  const r = await w.upload('11-bundled-line.pdf')
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Line 1 is a bundle' })
  expect(r.parts[0].bundles).toHaveLength(1)
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'APPROVED', approved: 59000 })
})

test('discounts on items and on the total: approved, with both kinds taken off once', async () => {
  const w = await world()
  const r = await w.upload('12-discounts.pdf')
  expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-020', approved: 58410 })
  expect(await w.rows(`SELECT unit_price, line_discount, line_total FROM invoice_line_items WHERE invoice_id = $1 ORDER BY line_no`, [r.id])).toEqual([
    { unit_price: 3000, line_discount: 3000, line_total: 27000 }, { unit_price: 1200, line_discount: 1200, line_total: 22800 }])
  expect(await w.rows(`SELECT discount_total, other_charges FROM invoices WHERE invoice_id = $1`, [r.id])).toEqual([{ discount_total: 1800, other_charges: 1500 }])
})

test('a price increase hidden by a discount (picture): held, though the total equals the PO', async () => {
  const w = await world()
  const r = await w.upload('13-discount-hides-price.jpg')
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Price is above the PO', approved: 0 })
  expect(r.reasons).toHaveLength(1)
  expect(r.reasons[0]).toContain('billed at ₹8,250. The PO price is ₹7,500')
  expect(await w.rows(`SELECT invoice_total FROM invoices WHERE invoice_id = $1`, [r.id])).toEqual([{ invoice_total: 4 * 7500 * 1.18 }])
}, 30000)
