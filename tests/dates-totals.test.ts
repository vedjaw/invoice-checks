/** Dates, amounts and totals as different programs print them. Whole documents are in `tests/corpus/amounts.corpus.ts`. */
import { describe, expect, test } from 'vitest'
import { BUYER } from '../src/config'
import { parseInvoice, toDate, toNumber } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

type Rows = [number, string][][]
const LAPTOP = 'Arvo Laptop A5420 14-inch'
const TAX: Rows = [[[350, 'IGST 18%'], [450, '18,000.00']]], TOTAL: Rows = [[[350, 'Grand Total'], [450, '1,18,000.00']]]
const read = ({ date = ['Date: 22 Dec 2026'], tax = TAX, total = TOTAL, under = [] as Rows, notes = [] as string[] }) => parseInvoice(page([
  [[0, 'Kaveri Tek Supplies Pvt Ltd'], [350, 'TAX INVOICE']],
  [[0, 'GSTIN: 29AAKCK4821M1Z5'], [350, 'Invoice No: KTS-4100']],
  ...date.map((t): [number, string][] => [[350, t]]),
  [[0, 'Bill to']], [[0, BUYER.name], [350, 'PO No: PO-2026-002']],
  [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']],
  [[0, LAPTOP], [250, '2'], [350, '50,000.00'], [450, '1,00,000.00']],
  ...tax, ...total, ...under, ...notes.map((t): [number, string][] => [[0, t]]),
]))

describe('dates', () => {
  test.each(['22-Dec-26', '22/12/26', '22.12.26', '22 / 12 / 2026', '2026/12/22', '2026-12-22', 'December 22, 2026', 'Dec 22nd, 2026', "22 Dec '26", '22Dec2026', '22nd of December, 2026', 'Tuesday, 22 December 2026', '22-Dec-26 14:35'])('%s', (text) => {
    expect(toDate(text)).toBe('2026-12-22')
  })
  test.each(['22/12/045', '26-27/0966', '31/11/26', '12/22/2026', '1 Dec 70,000.00', '14,880.00'])('%s is not a usable date', (text) => {
    expect(toDate(text)).toBeNull()
  })
  test.each([
    [['Dt. 22/12/26']], [['Inv. Dt. 22-12-26']], [['Date of Invoice: 22 Dec 2026']], [['Date of Supply: 20 Dec 2026', 'Date: 22 Dec 2026']], [['DC No. 4512 Dt. 20/12/26', 'Dated 22/12/26']], [['E-way Bill Date: 24 Dec 2026', 'Date: 22 Dec 2026']],
  ])('%s', (date) => {
    expect(read({ date }).invoiceDate).toBe('2026-12-22')
  })
  test.each(['Due Date: 21 Jan 2027', 'LR No. 88123 Dt. 21/12/26', 'Order Date: 1/12/26', 'Challan no. 4512 dated 20-12-26'])('"%s" is not the invoice date', (row) => {
    expect(read({ date: [row] }).invoiceDate).toBeNull()
  })
})

test.each([
  ['14,800/-', 14800], ['Rs.14,800.00/-', 14800], ['14,800/=', 14800], ['17,464]-', 17464], ['30,302.4', 30302.4], ['1850.0000', 1850], ['1,250.500', 1250.5], ['1,48,680,00', 148680], ['14.800,00', 14800], ['2.5', 2.5], ['(500)', -500], ['22.12.2026', null], ['/-', null],
])('the number %s', (text, value) => {
  expect(toNumber(text)).toBe(value)
})

describe('the total', () => {
  test.each(['Invoice Value', 'Net Amount', 'Bill Amount', 'Total Invoice Value', 'Amount after tax', 'Net Payable', 'TOTAL (INR)', 'Amount'])('can be called "%s"', (label) => {
    expect(read({ total: [[[350, label], [450, '1,18,000.00']]] })).toMatchObject({ total: 118000, underTotal: [] })
  })
  test.each(['Total packages: 3', 'Total Quantity 2.00', 'Total 2 pcs', 'Total weight 24.50 kg', 'Total items: 1, total quantity: 2'])('is not "%s"', (row) => {
    expect(read({ notes: [row] }).total).toBe(118000)
  })
  test('"Net Amount" before the tax is not the total, below the total it is what has to be paid', () => {
    const net = (amount: string): Rows => [[[350, 'Net Amount'], [450, amount]]]
    expect(read({ tax: [...net('1,00,000.00'), ...TAX] }).total).toBe(118000)
    expect(read({ under: net('98,000.00') }).total).toBe(98000)
  })
})

test('two taxes in one row, and taxes that are spelled out', () => {
  expect(read({ tax: [[[200, 'CGST 9% 9,000.00'], [350, 'SGST 9%'], [450, '9,000.00']]] }).taxes.map((t) => t.amount)).toEqual([9000, 9000])
  expect(read({ tax: [[[350, 'Integrated Tax'], [450, '18,000.00']]] }).taxes).toMatchObject([{ amount: 18000 }])
})

describe('amounts under the total', () => {
  test.each(['Adv. adjusted', 'Less: Credit note CN-12', 'Remaining', 'Please pay'])('"%s" is not explained', (label) => {
    expect(read({ under: [[[350, label], [450, '20,000.00']]] }).underTotal).toEqual([{ label, amount: 20000 }])
  })
  test('a balance in a sentence counts, one from earlier invoices does not', () => {
    expect(read({ notes: ['Balance payable Rs. 98,000.00'] }).underTotal).toEqual([{ label: 'Balance payable', amount: 98000 }])
    expect(read({ notes: ['Previous balance Rs. 45,000.00', 'Interest on outstanding above Rs. 10,000.00'] }).underTotal).toEqual([])
  })
  test('the same amounts again, savings and weights need no explanation', () => {
    expect(read({ under: [[[350, 'Rounded'], [450, '0.00']], [[350, 'Payment expected'], [450, '1,18,000.00']], [[350, 'You saved'], [450, '500.00']], [[350, 'Total savings'], [450, '740.00']]] })).toMatchObject({ total: 118000, underTotal: [] })
  })
  test.each([
    ['Advance of Rs. 20,000.00 received on 1 Dec 2026.', true], ['Adv. Rs. 20,000/- recd. vide NEFT', true], ['Rs. 20,000/- received as advance', true],
    ['Advance to be paid for orders above Rs. 1,00,000.00', false], ['Advance received: Rs. 0.00', false],
  ])('"%s" says it is part paid: %s', (row, paid) => {
    expect(read({ notes: [row] }).paidRemark !== null).toBe(paid)
  })
  test('one that is not explained holds the invoice', async () => {
    const lines = [{ description: LAPTOP, quantity: 2, unitPrice: 50000 }]
    const w = await typedWorld()
    const r = await w.send(reading({ lines, underTotal: [{ label: 'Remaining', amount: 98000 }] }))
    expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'An amount under the total is not explained' })
  })
})
