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
