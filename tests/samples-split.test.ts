import { afterAll, expect, test } from 'vitest'
import { world } from './helpers'
import { closeOcr } from './platform'
afterAll(closeOcr)

test('one PO, three invoices (PDF, picture, photo), then over-billing and a duplicate', async () => {
  const w = await world()
  const used = async () => (await w.rows<{ n: number }>(`SELECT COALESCE(SUM(m.matched_quantity),0) AS n FROM invoice_line_po_matches m JOIN po_line_items p USING (po_line_id) WHERE p.po_id = 'PO-2026-002' AND m.status = 'APPROVED'`))[0].n
  expect(await w.upload('04a-split-first.pdf')).toMatchObject({ status: 'APPROVED' })
  expect(await used()).toBe(4)
  expect(await w.upload('04b-split-second.jpg')).toMatchObject({ status: 'APPROVED' })
  expect(await used()).toBe(7)
  expect(await w.upload('04c-split-third-photo.jpg')).toMatchObject({ status: 'APPROVED' })
  expect(await used()).toBe(10)

  const over = await w.upload('05-over-billed.pdf')
  expect(over).toMatchObject({ status: 'ON_HOLD', headline: 'Billed 12 of 10 ordered', approved: 0 })
  expect(await used()).toBe(10)

  const again = await w.upload('06-duplicate-photo.jpg')
  expect(again).toMatchObject({ status: 'REJECTED', headline: 'Duplicate of KTS-1051', approved: 0 })
  expect(await used()).toBe(10)
}, 40000)
