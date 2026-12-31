/** Invoices that must not be paid, each next to a good one that looks almost the same. `npm run corpus` has many more, as whole documents. */
import { describe, expect, test } from 'vitest'
import { BUYER } from '../src/config'
import { nearNumber } from '../src/engine/rules'
import { parseInvoice } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

const LAPTOP = 'Arvo Laptop A5420 14-inch'
const laptops = (quantity: number, unitPrice = 50000) => ({ description: LAPTOP, quantity, unitPrice })
const US = [BUYER.name, `GSTIN: ${BUYER.gstin}`]
const BANK = ['Account No: 000111222333', 'IFSC: TEST0000001']

/** A small invoice with some of its rows replaced. */
const read = ({ title = 'TAX INVOICE', number = 'Invoice No: KTS-4100', buyer = US, amount = 'Amount', under = [] as [number, string][][], bank = BANK, notes = [] as string[] }) => parseInvoice(page([
  [[0, 'Kaveri Tek Supplies Pvt Ltd'], [350, title]],
  [[0, 'GSTIN: 29AAKCK4821M1Z5'], [350, number]],
  [[350, 'PO No: PO-2026-002']],
  [[0, 'Bill to']], ...buyer.map((t): [number, string][] => [[0, t]]),
  [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, amount]],
  [[0, LAPTOP], [250, '2'], [350, '50,000.00'], [450, '1,00,000.00']],
  [[350, 'IGST 18%'], [450, '18,000.00']],
  [[350, 'Grand Total'], [450, '1,18,000.00']],
  ...under,
  ...[...bank, ...notes].map((t): [number, string][] => [[0, t]]),
]))

describe('reading bank details', () => {
  test.each(['Account: 990088776655', 'A/c: 990088776655', 'Acct # 990088776655', 'SB A/c 990088776655', 'Account No: 9900 8877 6655', 'Our new account is 990088776655'])('%s', (row) => {
    expect(read({ bank: [row, BANK[1]] }).bankAccounts).toEqual(['990088776655'])
  })
  test('a second account below the first is read too', () => {
    expect(read({ notes: ['New account number: 990088776655'] }).bankAccounts).toEqual(['000111222333', '990088776655'])
  })
  test('printed but unreadable is not the same as not printed', () => {
    expect(read({ bank: ['Bank details', 'Account No: as per our letter'] }).bankUnread).toEqual(['account number'])
    expect(read({ bank: [] })).toMatchObject({ bankAccount: null, bankUnread: [] })
    expect(read({ notes: ['Pay by A/c payee cheque only.', 'Account Manager: R. Example, 080-0000-5678'] }).bankUnread).toEqual([])
  })
})

test.each([
  ['Invoice No: KTS-4100', 'KTS-4100'], ['Invoice Ref No: KT/2026/88', 'KT/2026/88'], ['Inv. No.: 26-27/0412', '26-27/0412'], ['Tax Invoice # 47', '47'],
  ['Invoice ID: KTS-88123', 'KTS-88123'], ['E-Way Bill No: 141000123456', null], ['Proforma Invoice No: PI-33', null], ['Date: 22 Dec 2026', null],
])('invoice number from "%s"', (number, expected) => {
  expect(read({ number }).invoiceNumber).toBe(expected)
})

test.each([
  ['CREDIT NOTE', 'credit note'], ['CREDIT NOTE (ORIGINAL FOR RECIPIENT)', 'credit note'], ['CREDIT NOTE / SALES RETURN', 'credit note'], ['PRO-FORMA INVOICE', 'proforma invoice'], ['QUOTATION NO. Q-204', 'quotation'],
  ['TAX INVOICE', null], ['TAX INVOICE CUM DELIVERY CHALLAN', null], ['', null],
])('document title "%s"', (title, kind) => {
  expect(read({ title }).documentKind).toBe(kind)
})
test('a remark about a credit note does not make it one', () => {
  expect(read({ notes: ['A credit note will be issued for returned goods.'] }).documentKind).toBeNull()
})

test.each([
  ['PAID', true], ['Paid in full by NEFT on 23 Dec 2026.', true], ['PAID ON 23-12-2026', true], ['Payment Status: Paid', true], ['No amount is due on this invoice.', true],
  ['Goods remain ours until paid in full.', false], ['This invoice must be paid in full by 21 Jan 2027.', false], ['Payment Status: Unpaid', false], ['Your earlier invoice KTS-3990 has been paid.', false], ['Freight: PAID', false],
])('"%s" says it is paid: %s', (row, paid) => {
  expect(read({ notes: [row] }).paidRemark !== null).toBe(paid)
})
test('an advance under the total is an amount already paid, 0.00 is not', () => {
  expect(read({ under: [[[350, 'Advance received'], [450, '20,000.00']]] }).paidAmount).toBe(20000)
  expect(read({ under: [[[350, 'Amount paid'], [450, '0.00']]] }).paidAmount).toBe(0)
})

test.each([
  ['us', US, 'US'], ['us, spelled out', ['INDUS CREST RETAIL PRIVATE LIMITED'], 'US'], ['our branch in another state', [BUYER.name, `GSTIN: 33${BUYER.gstin.slice(2, 13)}Z8`], 'US'],
  ['another company', ['Harbour Lane Stores Pvt Ltd', 'GSTIN: 33AAGCH5521R1Z8'], 'OTHER'], ['a similar name', ['Indus Crest Hotels Pvt Ltd'], 'OTHER'],
])('billed to %s', (_say, buyer, who) => {
  expect(read({ buyer }).billedTo).toBe(who)
})

test.each([
  ['Amount (USD)', [], 'USD'], ['Amount', ['All amounts are in US Dollars.'], 'USD'], ['Amount', ['Total due: € 1,18,000.00'], 'EUR'],
  ['Amount', ['For export orders we also accept USD.'], 'INR'], ['Amount', ['Prices do not depend on the dollar rate.'], 'INR'],
])('currency with heading "%s" and remark %j', (amount, notes, currency) => {
  expect(read({ amount, notes }).currency).toBe(currency)
})

test.each([
  ['KTS-4001', 'KTS-4001-R1', 'revised'], ['KTS-4001', 'KTS-4001A', 'revised'], ['KTS-4001', 'KTS-4001/26-27', 'same'], ['KTS-4001', 'KTS-4OO1', 'same'], ['KTS-4001', '4001', 'same'],
  ['KTS-4001', 'KTS-4002', null], ['KTS-400', 'KTS-4001', null], ['KTS/25-26/4001', 'KTS/26-27/4001', null], ['KTS-4001/1', 'KTS-4001/2', null], ['BLR-4001', 'CHN-4001', null], ['KTS-4001-A', 'KTS-4001-B', null],
])('%s and %s', (a, b, result) => {
  expect(nearNumber(a, b)).toBe(result)
  expect(nearNumber(b, a)).toBe(result)
})

test.each([
  ['a second bank account', { bankAccounts: ['000111222333', '990088776655'] }, 'Bank details have changed'],
  ['unreadable bank details', { bankAccount: null, bankUnread: ['account number'] }, 'Bank account number could not be read'],
  ['a credit note', { documentKind: 'credit note' }, 'This is a credit note, not an invoice'],
  ['an estimate, without a number', { documentKind: 'estimate', invoiceNumber: null }, 'This is an estimate, not an invoice'],
  ['a PAID stamp', { paidRemark: 'PAID' }, 'This may already be paid'],
  ['an advance', { paidAmount: 5000 }, 'This may already be paid'],
  ['another buyer', { billedTo: 'OTHER' as const, billedToName: 'Harbour Lane Stores Pvt Ltd' }, 'Billed to another company'],
  ['no buyer', { billedTo: 'NOT_FOUND' as const }, 'Our name is not on the invoice'],
  ['a price 60% lower', { lines: [laptops(2, 20000)] }, 'Price is far below the PO'],
])('%s is held', async (_say, over, headline) => {
  const w = await typedWorld()
  expect(await w.send(reading({ lines: [laptops(2)], ...over }))).toMatchObject({ status: 'ON_HOLD', headline })
})
test('a price 20% lower is approved', async () => {
  expect((await (await typedWorld()).send(reading({ lines: [laptops(2, 40000)] }))).status).toBe('APPROVED')
})

test('a credit note that quotes the original number is held, not rejected as a duplicate', async () => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(2)] }))
  expect((await w.send(reading({ lines: [laptops(2)], documentKind: 'credit note' }))).status).toBe('ON_HOLD')
})
test('a revised copy is held even for another amount, the next number is not', async () => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(3)] }))
  expect(await w.send(reading({ lines: [laptops(2)], invoiceNumber: 'KTS-2000-R1', invoiceDate: '2026-12-24' }))).toMatchObject({ status: 'ON_HOLD', headline: 'Looks like KTS-2000 again' })
  expect((await w.send(reading({ lines: [laptops(3)], invoiceNumber: 'KTS-2001', invoiceDate: '2026-12-24' }))).status).toBe('APPROVED')
})
test.each(['proforma invoice', 'credit note'])('a held %s does not make the real invoice a duplicate', async (documentKind) => {
  const w = await typedWorld()
  await w.send(reading({ lines: [laptops(2)], documentKind }))
  expect(await w.send(reading({ lines: [laptops(2)] }))).toMatchObject({ status: 'APPROVED' })
})
