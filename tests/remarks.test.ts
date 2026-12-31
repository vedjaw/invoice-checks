/** Every remark below the totals of an otherwise good invoice. */
import { describe, expect, test } from 'vitest'
import { BUYER } from '../src/config'
import { checkDocument, checkVendor, type Vendor } from '../src/engine/rules'
import { parseInvoice } from '../src/read/parse'
import { page } from './layout'
import { FINE, NOT_FINE } from './remarks'

const vendor: Vendor = { vendor_id: 'VEN-001', legal_name: 'Kaveri Tek Supplies Pvt Ltd', gstin: '29AAKCK4821M1Z5', contact_phone: '080-0000-1111', bank_account: '000111222333', bank_ifsc: 'TEST0000001', status: 'ACTIVE' }
const read = (remark: string) => parseInvoice(page([
  [[0, vendor.legal_name], [350, 'TAX INVOICE']],
  [[0, `GSTIN: ${vendor.gstin}`], [350, 'Invoice No: KTS-4100']],
  [[350, 'PO No: PO-2026-002']],
  [[0, 'Bill to']], [[0, BUYER.name]], [[0, `GSTIN: ${BUYER.gstin}`]],
  [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']],
  [[0, 'Arvo Laptop A5420 14-inch'], [250, '2'], [350, '50,000.00'], [450, '1,00,000.00']],
  [[350, 'IGST 18%'], [450, '18,000.00']],
  [[350, 'Grand Total'], [450, '1,18,000.00']],
  [[0, `Account No: ${vendor.bank_account}`]], [[0, `IFSC: ${vendor.bank_ifsc}`]],
  ...remark.split(' / ').map((t): [number, string][] => [[0, t]]),
]))
const held = (remark: string) => {
  const inv = read(remark)
  return [...checkDocument(inv), ...checkVendor(vendor, inv)].filter((f) => f.result === 'HOLD').map((f) => f.rule)
}

test.each(FINE)('fine: %s', (remark) => {
  expect(held(remark)).toEqual([])
  expect(read(remark)).toMatchObject({ total: 118000, underTotal: [], paidAmount: 0 })
})
test.each(NOT_FINE)('%s: %s', (rule, remark) => expect(held(remark)).toContain(rule))

test('an item with a word like "cash" and "made" in its name is no remark', () => {
  const inv = parseInvoice(page([
    [[0, vendor.legal_name], [350, 'TAX INVOICE']], [[0, 'Bill to']], [[0, BUYER.name]], [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']],
    [[0, 'Cash box made of steel'], [250, '2'], [350, '500.00'], [450, '1,000.00']], [[350, 'IGST 18%'], [450, '180.00']], [[350, 'Grand Total'], [450, '1,180.00']],
  ]))
  expect(inv).toMatchObject({ lines: [{ description: 'Cash box made of steel' }], paidRemark: null, documentKind: null })
})
test('a changed bank is noticed even with a phone number in the sentence', () => expect(held('Our bank account has changed, call 9876543210 for the new one.')).toEqual(['V8']))
test('the message quotes every sentence about paying', () => {
  expect(read('Our bank is under audit. Please pay by UPI only: quickpay@testbank').otherWayToPay).toBe('Our bank is under audit. Please pay by UPI only: quickpay@testbank')
})

describe('who it is billed to', () => {
  const to = (...rows: string[]) => parseInvoice(page([[[0, 'TAX INVOICE']], [[0, 'Bill to']], ...rows.map((t): [number, string][] => [[0, t]]), [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']]]))
  test.each([
    ['Indus Crest Retail Ventures LLP'], ['Indus Crest Retail (South) Pvt Ltd'], ['Indus Crest Retail', 'Ventures LLP'], ['Indus Crest Retailers Pvt Ltd'], ['New Indus Crest Retail Pvt Ltd'], ['Indus Crest Retail LLP'],
    ['Indus Crest Retail Ventures Pvt Ltd', `GSTIN: ${BUYER.gstin}`], ['Harbour Lane Stores Pvt Ltd', `GSTIN: ${BUYER.gstin}`], ['Harbour Lane Stores Pvt Ltd', `C/o ${BUYER.name}`],
  ])('not us: %s', (...rows) => expect(to(...rows).billedTo).toBe('OTHER'))
  test('the name shown is the one under the heading', () => expect(to('Indus Crest Retail', 'Ventures LLP').billedToName).toBe('Indus Crest Retail Ventures LLP'))
  test.each([
    [`${BUYER.name} - Mysuru Branch`], ['INDUS CREST RETAIL PVT.LTD.'], ['Indus Crest Retail (P) Ltd'], ['Indus Crest', 'Retail Pvt Ltd'], ['Indus Crest Retail', 'Pvt Ltd'], ['Crest Mart (Indus Crest Retail Pvt Ltd)'], ['Indus Crest Retail Bengaluru', `GSTIN: ${BUYER.gstin}`],
  ])('us: %s', (...rows) => expect(to(...rows).billedTo).toBe('US'))

  const TAX = `GSTIN: ${BUYER.gstin}`
  /** The same page as if read from a picture. */
  const scan = (...rows: string[]) => parseInvoice(page([[[0, 'TAX INVOICE']], [[0, 'Bill to']], ...rows.map((t): [number, string][] => [[0, t]]), [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']]]).map((p) => ({ ...p, words: p.words.map((w) => ({ ...w, confidence: 90 })) })))
  test('any single slip in our name passes with our tax number, and only then', () => {
    const name = 'Indus Crest Retail'
    const slips = [...name].flatMap((c, i) => (c === ' ' ? [] : [
      name.slice(0, i) + name.slice(i + 1), // missing
      name.slice(0, i) + c + name.slice(i), // twice
      name.slice(0, i) + 'x' + name.slice(i + 1), // wrong
      ...(/[a-z]/i.test(name[i + 1] ?? '') ? [name.slice(0, i) + name[i + 1] + c + name.slice(i + 2)] : []), // swapped
    ]))
    expect(slips.length).toBeGreaterThan(55)
    expect(slips.filter((n) => to(`${n} Pvt Ltd`, TAX).billedTo !== 'US')).toEqual([])
    expect(slips.filter((n) => to(`${n} Pvt Ltd`).billedTo === 'US')).toEqual([])
    expect(slips.filter((n) => to(`${n} Ventures LLP`, TAX).billedTo === 'US')).toEqual([])
    expect(slips.filter((n) => scan(`${n} Pvt Ltd`, TAX).billedTo !== 'US')).toEqual([])
    expect(slips.filter((n) => scan(`${n} Ventures LLP`, TAX).billedTo === 'US')).toEqual([])
  })
  test.each(['Indus Crest Retail Ptv Ltd', 'Indus Crest Retail Privte Limited'])('a slip in the legal form: %s', (name) => {
    expect(to(name, TAX).billedTo).toBe('US')
    expect(to(name).billedTo).toBe('OTHER')
  })
  test.each(['Indus Crest Rental Pvt Ltd', 'Indus West Retail Pvt Ltd', 'Indus Crest Retail Pte Ltd'])('more than a slip, even with our tax number: %s', (name) => expect(to(name, TAX).billedTo).toBe('OTHER'))
  test.each(['Indus Crest Retail Ventures LLP', 'Indus Crest Retail (South) Pvt Ltd', 'New Indus Crest Retail Pvt Ltd', 'Indus Crest Retailers Pvt Ltd'])('a sister company on a picture, with our tax number: %s', (name) => expect(scan(name, TAX).billedTo).toBe('OTHER'))
  test.each(['Indus Crest Retai Pvt Ltd', 'I Indus Crest Retail Pvt Ltd', 'lndus Crcst Retall Pvt Ltd', 'Indus Crest Retail Put Ltd'])('misread on a picture, with our tax number: %s', (name) => expect(scan(name, TAX).billedTo).toBe('US'))
})

describe('UPI', () => {
  const ids = { upiIds: ['kaveri@testbank'] }
  test('an ID below the right bank account is a note, on its own it holds', () => {
    expect(checkVendor(vendor, { ...read(''), ...ids })).toMatchObject([{ rule: 'V8', result: 'NOTE' }])
    expect(checkVendor(vendor, { ...read(''), ...ids, bankAccount: null, bankAccounts: [], bankIfsc: null, bankIfscs: [] })).toMatchObject([{ rule: 'V8', result: 'HOLD' }])
  })
  test.each([['UPI: kaveri@testbank', ['kaveri@testbank']], ['Mail: accounts@kaveri.example', []]])('%s', (row, found) => expect(read(row).upiIds).toEqual(found))
})
