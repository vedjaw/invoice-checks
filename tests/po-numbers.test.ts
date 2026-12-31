/** PO numbers in other forms, and POs that are only mentioned. Whole documents are in `tests/corpus/orders.corpus.ts`. */
import { describe, expect, test } from 'vitest'
import { BUYER } from '../src/config'
import { findPOs, parseInvoice } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

type Rows = [number, string][][]
const LAPTOP = 'Arvo Laptop A5420 14-inch'
const read = ({ header = ['PO No: PO-2026-002'], number = 'KTS-4100', above = [] as string[], table = [] as Rows, notes = [] as string[] }) => parseInvoice(page([
  [[0, 'Kaveri Tek Supplies Pvt Ltd'], [350, 'TAX INVOICE']],
  [[0, 'GSTIN: 29AAKCK4821M1Z5'], [350, `Invoice No: ${number}`]],
  [[350, 'Date: 22 Dec 2026']], ...header.map((t): [number, string][] => [[350, t]]),
  [[0, 'Bill to']], [[0, BUYER.name]], ...above.map((t): [number, string][] => [[0, t]]),
  [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']],
  ...table,
  [[0, LAPTOP], [250, '2'], [350, '50,000.00'], [450, '1,00,000.00']],
  [[350, 'IGST 18%'], [450, '18,000.00']], [[350, 'Grand Total'], [450, '1,18,000.00']],
  ...notes.map((t): [number, string][] => [[0, t]]),
]))

describe('forms', () => {
  test.each(['PO-2026-012', 'PO/2026/012', 'PO2026012', 'PO#2026-012', 'P.O. No: 2026-012', 'PO No. 2026/012', 'PO 2026 012', 'P0O-2O26-O12', 'Purchase Order: 2026012', "Buyer's Order No. 2026-012", 'Your PO: PO No. 2026/012', 'PO No. & Date: 2026-012 / 25-11-2026'])('%s', (text) => {
    expect(findPOs(text)).toEqual(['PO-2026-012'])
  })
  test('several behind one label', () => {
    expect(findPOs('PO Nos: 2026-005, 2026-006 and PO/2026/007')).toEqual(['PO-2026-005', 'PO-2026-006', 'PO-2026-007'])
  })
  test.each(['Invoice No: 2026-012', 'Sales Order No: 2026-012', 'Delivery Note 2026/012', 'PO Date: 2026-11-25', 'PO/2026-27/012', 'PO/2026/0124', 'PO/2026/012/3', 'PO No. 20260125', 'DEPO 2026-012'])('%s is not one of our PO numbers', (text) => {
    expect(findPOs(text)).toEqual([])
  })
  test('a number under its label, and an empty label', () => {
    expect(read({ header: ["Buyer's Order No.", '2026-002'] }).poNumbers).toEqual(['PO-2026-002'])
    expect(read({ header: ['PO No:'], number: '2026-002' }).poNumbers).toEqual([])
  })
})

describe('billed or only mentioned', () => {
  test.each([
    'Your last order PO-2026-018 was delivered in full.', 'Replaces the goods returned against PO No. 2026-018 in October.', 'Prices as in PO-2026-018 dated 5 Oct 2026.', 'Thank you for PO/2026/018.', 'Please refer to PO-2026-018 for the warranty terms.', 'PO-2026-018 is still pending.', 'Goods received. PO-2026-018 has been closed.',
  ])('"%s"', (text) => {
    for (const where of [{ notes: [text] }, { above: [text] }]) expect(read(where)).toMatchObject({ poNumbers: ['PO-2026-002'], mentionedPOs: ['PO-2026-018'] })
  })
  test('a remark over two rows', () => {
    expect(read({ notes: ['The laptops replace the ones returned in October against', 'PO-2026-018.'] }).poNumbers).toEqual(['PO-2026-002'])
  })
  test.each(['This invoice also covers PO-2026-004.', 'PO No: PO-2026-004'])('"%s" is billed as well', (text) => {
    expect(read({ notes: [text] }).poNumbers).toEqual(['PO-2026-002', 'PO-2026-004'])
  })
  test('the only PO number counts, wherever it stands', () => {
    expect(read({ header: [], notes: ['Thank you for your order PO/2026/002.'] }).poNumbers).toEqual(['PO-2026-002'])
  })
  test('a PO in another style is not replaced by one from a remark', () => {
    expect(read({ header: ['PO No: PO/2026-27/002'], notes: ['Thank you for your earlier order PO-2026-002.'] }).poNumbers).toEqual(['PO/2026-27/002'])
  })
  test('a heading in the table groups the items below it, a remark there does not', () => {
    expect(read({ header: [], table: [[[0, 'Against Purchase Order 2026-002']]] }).lines[0].poReference).toBe('PO-2026-002')
    expect(read({ table: [[[0, 'Replacement for PO-2026-018']]] }).lines[0].poReference).toBeNull()
  })
  test('the steps say which PO is not used', async () => {
    const w = await typedWorld()
    const r = await w.send(reading({ lines: [{ description: LAPTOP, quantity: 2, unitPrice: 50000 }], mentionedPOs: ['PO-2026-018'] }))
    expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-002' })
  })
})

test('the box on the page is around the number, not around its label or a PO that is only mentioned', () => {
  const box = (over: Parameters<typeof read>[0]) => read(over).boxes.filter((b) => b.label === 'PO number').length
  expect(box({ notes: ['Thank you for PO-2026-018.'] })).toBe(1)
  expect(box({ header: ['PO No: PO 2026 002'] })).toBe(1)
  expect(box({ header: ["Buyer's Order No.", '2026-002'] })).toBe(1)
  expect(box({ header: ['PO Nos: 2026-001, 2026-002'] })).toBe(2)
})
