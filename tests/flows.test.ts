import { expect, test } from 'vitest'
import { AiFailed } from '../src/engine/ai'
import { failInterruptedRuns, receive, rejectHeld, fileType } from '../src/engine/pipeline'
import { share } from '../src/engine/rules'
import { reading, typedWorld } from './helpers'

const LAPTOP = 'Arvo Laptop A5420 14-inch'
const laptops = (quantity: number, over = {}) => ({ description: LAPTOP, quantity, unitPrice: 50000, ...over })
const one = (over: Parameters<typeof reading>[0]) => typedWorld().then(async (w) => ({ w, r: await w.send(reading(over)) }))

test('goods not received yet', async () => {
  const { r } = await one({ poNumbers: ['PO-2026-004'], lines: [{ description: 'Arvo Docking Station D310', quantity: 6, unitPrice: 7500 }] })
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Only 4 of 6 billed have arrived' })
})

test('two lines on the same PO line are added together', async () => {
  const { r } = await one({ lines: [laptops(6), laptops(5)] })
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Billed 11 of 10 ordered' })
})

test('duplicates: same amount, different amount, same details with a new number', async () => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(2)] }))
  expect(await w.send(reading({ invoiceNumber: 'kts/2000', lines: [laptops(2)] }))).toMatchObject({ status: 'REJECTED', headline: 'Duplicate of KTS-2000' })
  expect(await w.send(reading({ lines: [laptops(1)] }))).toMatchObject({ status: 'ON_HOLD', headline: 'Invoice number KTS-2000 was already used' })
  expect(await w.send(reading({ invoiceNumber: 'KTS-2001', lines: [laptops(2)] }))).toMatchObject({ status: 'ON_HOLD', headline: 'Possible duplicate of KTS-2000' })
})

test('the exact same file is rejected', async () => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(1)] }))
  expect(await w.upload('copy.pdf', new TextEncoder().encode('%PDF typed 1'))).toMatchObject({ status: 'REJECTED', headline: 'Same file as KTS-2000' })
})

test('two POs in the header, none on the lines: each line finds its own PO', async () => {
  const { r } = await one({ poNumbers: ['PO-2026-001', 'PO-2026-004'], lines: [{ description: 'Arvo Monitor P2422H 24-inch', quantity: 3, unitPrice: 10000 }, { description: 'Arvo Docking Station D310', quantity: 2, unitPrice: 7500 }] })
  expect(r.status).toBe('APPROVED')
  expect(r.parts.map((p) => [p.poId, p.lines])).toEqual([['PO-2026-001', [1]], ['PO-2026-004', [2]]])
})

test('one good and one cancelled PO: the good part is paid, the cancelled part is rejected', async () => {
  const { r } = await one({
    vendorName: 'Malabar Facility Works LLP', vendorGstin: '32AASFM6637H1Z2', bankAccount: null, bankIfsc: null, poNumbers: ['PO-2026-013', 'PO-2026-014'],
    lines: [{ poReference: 'PO-2026-013', description: 'Liquid Hand Wash Neem 5 L', unit: 'can', quantity: 10, unitPrice: 540 }, { poReference: 'PO-2026-014', description: 'Industrial Wet Mop Set', quantity: 5, unitPrice: 780 }],
  })
  expect(r).toMatchObject({ status: 'PARTIALLY_APPROVED', headline: '1 of 2 POs approved, PO-2026-014 rejected', approved: 6372 })
})

test('one PO over-billed does not stop the others', async () => {
  const { r, w } = await one({ poNumbers: ['PO-2026-001', 'PO-2026-002'], lines: [laptops(2, { poReference: 'PO-2026-001' }), laptops(11, { poReference: 'PO-2026-002' })] })
  expect(r.parts.map((p) => p.status)).toEqual(['APPROVED', 'ON_HOLD'])
  // Checking again must not count this invoice against itself.
  expect((await w.again(r.id)).parts.map((p) => p.status)).toEqual(['APPROVED', 'ON_HOLD'])
  await rejectHeld(w.db, r.id)
  const [after] = await w.rows<{ status: string; approved_amount: number }>(`SELECT status, approved_amount FROM invoices WHERE invoice_id = $1`, [r.id])
  expect(after).toMatchObject({ status: 'PARTIALLY_APPROVED', approved_amount: r.approved })
  await expect(w.again(9999)).rejects.toThrow()
})

test('an AI failure puts the line on hold with the reason', async () => {
  const w = await typedWorld({ suggest: async () => { throw new AiFailed('The free AI limit was reached.') } })
  const r = await w.send(reading({ lines: [laptops(1, { description: 'Portable computer' })] }))
  expect(r.status).toBe('ON_HOLD')
  expect(r.reasons[0]).toContain('The free AI limit was reached.')
})

test('a crash or a closed page ends on hold, never lost', async () => {
  const w = await typedWorld()
  w.deps.read = async () => { throw new Error('boom') }
  expect(await w.upload('x.pdf', new TextEncoder().encode('%PDF x'))).toMatchObject({ status: 'ON_HOLD', headline: 'The check did not finish' })
  await receive(w.db, 'y.pdf', new TextEncoder().encode('%PDF y'))
  await failInterruptedRuns(w.db)
  expect(await w.rows(`SELECT count(*)::int AS n FROM invoices WHERE status = 'PROCESSING'`)).toEqual([{ n: 0 }])
})

test('closing the page right after a decision never undoes it', async () => {
  const w = await typedWorld()
  w.deps.paceMs = 40 // the page pauses between steps, so there is time to close it
  const sending = w.send(reading({ lines: [laptops(1)] }))
  const state = () => w.rows<{ invoice: string; run: string }>(`SELECT i.status AS invoice, r.status AS run FROM invoices i JOIN runs r USING (invoice_id)`)
  while ((await state())[0]?.invoice !== 'APPROVED') await new Promise((done) => setTimeout(done, 1))
  expect(await state()).toEqual([{ invoice: 'APPROVED', run: 'COMPLETED' }])
  await failInterruptedRuns(w.db) // what opening the page again does
  expect(await state()).toEqual([{ invoice: 'APPROVED', run: 'COMPLETED' }])
  await sending
})

test('the database refuses a second approved copy', async () => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(1)] }))
  await expect(w.rows(`INSERT INTO invoices (vendor_id, clean_invoice_number, status) VALUES ('VEN-001','KTS2000','APPROVED')`)).rejects.toThrow(/one_approved_invoice/)
})

test('file types and shares', async () => {
  expect(fileType(new TextEncoder().encode('hello'))).toBeNull()
  const w = await typedWorld()
  await expect(receive(w.db, 'IMG_1.HEIC', new TextEncoder().encode('xxxxftypheic'))).rejects.toThrow(/exported as JPG/)
  expect(share(100, [1, 1, 1])).toEqual([33.33, 33.33, 33.34])
})

test('Check again reads the file afresh when the reader has improved since', async () => {
  const w = await typedWorld()
  const missed = reading({ lines: [{ description: 'Arvo Laptop A5420 14-inch', quantity: 2, unitPrice: 50000 }], discount: 0, total: 112100 })
  const held = await w.send(missed)
  expect(held.status).toBe('ON_HOLD')
  // Same reader: the saved text is reused. Older reader: the file is read again.
  expect((await w.again(held.id)).status).toBe('ON_HOLD')
  await w.db.query(`UPDATE invoices SET extracted_data = extracted_data - 'version' WHERE invoice_id = $1`, [held.id])
  w.queue.push(reading({ lines: missed.lines as never, discount: 5000 }))
  expect(await w.again(held.id)).toMatchObject({ status: 'APPROVED', approved: 112100 })
})
