import { expect, test } from 'vitest'
import { reading, typedWorld } from './helpers'

const LAPTOP = 'Arvo Laptop A5420 14-inch'
const laptops = (quantity: number, over = {}) => ({ description: LAPTOP, quantity, unitPrice: 50000, ...over })
const one = (over: Parameters<typeof reading>[0]) => typedWorld().then(async (w) => ({ w, r: await w.send(reading(over)) }))

test.each([
  ['unknown vendor', { vendorName: 'Nobody Ltd', vendorGstin: null }, 'ON_HOLD', 'Vendor not found'],
  ['name matches but tax number differs', { vendorGstin: '29ZZZZZ0000Z1Z5' }, 'ON_HOLD', 'Vendor tax number does not match'],
  ["tax number of a vendor under another company's name", { vendorName: 'Kaveri Studio Pvt Ltd' }, 'ON_HOLD', 'Company name does not match the tax number'],
  ['tax number matches, name typed another way', { vendorName: 'M/S KAVERI TEK SUPPLIES PRIVATE LIMITED' }, 'APPROVED', 'Matches PO-2026-002'],
  ['tax number matches, name unreadable', { vendorName: null }, 'ON_HOLD', 'Vendor name could not be read'],
  ['tax number unreadable, name matches', { vendorGstin: null }, 'APPROVED', 'Matches PO-2026-002'],
  ['bank account changed', { bankAccount: '999999999999' }, 'ON_HOLD', 'Bank details have changed'],
  ['bank account unreadable next to an IFSC', { bankAccount: null }, 'ON_HOLD', 'Bank account number could not be read'],
  ['IFSC changed', { bankIfsc: 'TEST0009999' }, 'ON_HOLD', 'Bank details have changed'],
  ["another vendor's PO", { poNumbers: ['PO-2026-005'] }, 'ON_HOLD', 'PO-2026-005 is not valid for this vendor'],
  ['invoice number missing', { invoiceNumber: null }, 'ON_HOLD', 'Missing invoice number'],
  ['foreign currency', { currency: 'USD' }, 'ON_HOLD', 'Currency differs from the PO'],
  ['blurry invoice number', { unsure: ['invoice number'] }, 'ON_HOLD', 'Some values are hard to read'],
  ['charges at the limit', { charges: [{ label: 'Freight', amount: 5000 }] }, 'APPROVED', 'Matches PO-2026-002'],
  ['charges over the limit', { charges: [{ label: 'Freight', amount: 5001 }] }, 'ON_HOLD', 'Freight and other charges are high'],
  ['wrong tax', { taxes: [{ label: 'IGST', amount: 100 }] }, 'ON_HOLD', 'Tax does not match the expected rate'],
  ['total does not add up', { total: 999 }, 'ON_HOLD', 'The total does not add up'],
])('%s', async (_name, over, status, headline) => {
  const { r } = await one({ lines: [laptops(2)], ...over })
  expect(r).toMatchObject({ status, headline })
})

test.each([
  ['price 2% over, small quantity', laptops(1, { unitPrice: 51000, lineTotal: 51000 }), 'APPROVED'],
  ['price just over 2%', laptops(1, { unitPrice: 51001, lineTotal: 51001 }), 'ON_HOLD'],
  ['small increases add up past the cap', laptops(2, { unitPrice: 50600, lineTotal: 101200 }), 'ON_HOLD'],
  ['wrong unit', laptops(2, { unit: 'box' }), 'ON_HOLD'],
  ['line does not multiply out', laptops(2, { lineTotal: 90000 }), 'ON_HOLD'],
  ['negative line', { description: LAPTOP, quantity: -1, unitPrice: 50000 }, 'ON_HOLD'],
])('%s', async (_name, line, status) => {
  expect((await one({ lines: [line] })).r.status).toBe(status)
})

test('a different tax number: both are shown, so a person can compare them', async () => {
  const { r } = await one({ vendorGstin: '20AAKCK4821M1Z5', lines: [laptops(2)] })
  expect(r.reasons[0]).toContain('shows tax number 20AAKCK4821M1Z5. Our record says 29AAKCK4821M1Z5.')
})
