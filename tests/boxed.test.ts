import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { sameCompany } from '../src/company'
import { parseInvoice } from '../src/read/parse'
import type { PageWords, Word } from '../src/read/types'
import { world } from './helpers'

const LAPTOP = 'Arvo Laptop A5420 14-inch'
const file = (name: string) => new Uint8Array(readFileSync(resolve(import.meta.dirname, 'files', name)))

/** Places [x, y, text, size] on a page, because these layouts depend on exact heights. */
const place = (...items: [number, number, string, number?][]): PageWords[] => [{
  width: 600, height: 800,
  words: items.flatMap(([x, y, text, size = 10]) => {
    let at = x
    return text.split(' ').map((t): Word => {
      const w = { text: t, x0: at, x1: at + t.length * 5, y0: y - size / 2, y1: y + size / 2, confidence: 100 }
      at = w.x1 + 4
      return w
    })
  }),
}]
const HEAD: [number, number, string][] = [[0, 0, '#'], [30, 0, 'Description'], [260, 0, 'HSN'], [320, 0, 'Qty'], [380, 0, 'Rate'], [480, 0, 'Amount']]
const numbers = (y: number, n: string, quantity: string, rate: string, amount: string): [number, number, string][] => [[0, y, n], [258, y, '8471'], [320, y, quantity], [380, y, rate], [480, y, amount]]
const names = (...items: Parameters<typeof place>) => parseInvoice(place(...HEAD, ...items)).lines.map((l) => l.description)

test('everything in boxes: read in full and approved without the AI', async () => {
  const w = await world()
  const r = await w.upload('boxed.pdf', file('boxed.pdf'))
  expect(r).toMatchObject({ status: 'APPROVED', headline: 'Matches PO-2026-002', approved: 118000 })
  expect(await w.rows(`SELECT match_method FROM invoice_line_po_matches m JOIN invoice_line_items USING (invoice_line_id) WHERE invoice_id = $1`, [r.id])).toEqual([{ match_method: 'SAME_WORDS' }])
  const [{ invoice }] = await w.rows<{ invoice: object }>(`SELECT extracted_data->'invoice' AS invoice FROM invoices WHERE invoice_id = $1`, [r.id])
  expect(invoice).toMatchObject({
    invoiceNumber: 'KTS/26-27/1070', invoiceDate: '2026-12-30', vendorGstin: '29AAKCK4821M1Z5', bankAccount: '000111222333', bankIfsc: 'TEST0000001', total: 118000,
    lines: [{ description: LAPTOP, itemCode: null, quantity: 2, unitPrice: 50000, lineTotal: 100000 }], taxes: [{ amount: 9000 }, { amount: 9000 }], charges: [],
  })
})

test("a vendor's tax number and bank account under another company's name is held, and only for that", async () => {
  const w = await world()
  const r = await w.upload('boxed-other-company.pdf', file('boxed-other-company.pdf'))
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Company name does not match the tax number', approved: 0 })
  expect(r.reasons).toEqual(['The invoice is from KAVERI STUDIO PVT LTD, but tax number 29AAKCK4821M1Z5 belongs to Kaveri Tek Supplies Pvt Ltd on our vendor list.'])
  expect(r.next).toContain('+91 00000 00101')
  // It is not saved under the real vendor, so their own invoice with the same number is not affected.
  expect(await w.rows(`SELECT vendor_id FROM invoices WHERE invoice_id = $1`, [r.id])).toEqual([{ vendor_id: null }])
})

test.each([
  ['Kaveri Tek Supplies Private Limited', true],
  ['M/s. KAVERI TEK SUPPLIES (P) LTD.', true],
  ['Kaveri Tek Supplies', true],
  ['KaveriTek Supplies Pvt. Ltd.', true],
  ['Kaveri Studio Pvt Ltd', false],
  ['Kaveri Tek Supplies LLP', false],
  ['Kaveri Tech Supplies Pvt Ltd', false],
  ['Pvt Ltd', false],
])('the same company as Kaveri Tek Supplies Pvt Ltd? %s: %s', (name, same) => {
  expect(sameCompany(name, 'Kaveri Tek Supplies Pvt Ltd')).toBe(same)
})

test('numbers centred beside two lines of text: the name is kept, the small remark is not', () => {
  const two = [
    [30, 34, LAPTOP], [30, 46, 'With delivery and installation', 8], ...numbers(40, '1', '2', '50,000.00', '1,00,000.00'),
    [30, 74, 'Height Adjustable'], [30, 86, 'Desk 140 cm'], ...numbers(80, '2', '4', '14,500.00', '58,000.00'),
  ] as Parameters<typeof place>
  expect(names(...two)).toEqual([LAPTOP, 'Height Adjustable Desk 140 cm'])
  // The highlight on the document covers the name as well as the numbers.
  const [box] = parseInvoice(place(...HEAD, ...two)).boxes.filter((b) => b.label === 'Line 1')
  expect([box.y, box.y + box.h].map((n) => Math.round(n * 800))).toEqual([29, 45])
})

test('text under a name that is level with its numbers never moves to the next item', () => {
  for (const gap of [40, 60]) {
    const items = [
      [30, 40, LAPTOP], ...numbers(40, '1', '2', '50,000.00', '1,00,000.00'), [30, 60, 'Total warranty 1 year'],
      [30, 60 + gap, 'Desk Lamp'], ...numbers(60 + gap, '2', '4', '950.00', '3,800.00'),
    ] as Parameters<typeof place>
    expect(names(...items)).toEqual([LAPTOP, 'Desk Lamp'])
  }
})

test('an HSN code is left out, but a number in the name is not', () => {
  expect(names([30, 40, 'Mouse 2400'], ...numbers(40, '1', '2', '500.00', '1,000.00'))).toEqual(['Mouse 2400'])
})

test('sentences that mention tax or a total are not amounts', () => {
  const inv = parseInvoice(place(...HEAD, [30, 40, LAPTOP], ...numbers(40, '1', '2', '50,000.00', '1,00,000.00'),
    [30, 80, 'Issued under section 31 of the CGST Act, 2017'], [30, 100, 'Both GST registrations are in state code 29'],
    [380, 120, 'Total GST'], [480, 120, '18,000.00'], [380, 140, 'Total'], [480, 140, '1,18,000.00'], [30, 160, 'Total due within 30 days'], [30, 180, 'Total due in days: 30 net']))
  expect(inv).toMatchObject({ taxes: [{ label: 'Total GST', amount: 18000 }], total: 118000 })
})

test('labels side by side each get their own value', () => {
  const inv = parseInvoice(place([0, 0, 'INVOICE NUMBER'], [150, 0, 'INVOICE DATE'], [300, 0, 'DUE DATE'], [0, 20, 'KS/26-27/0966'], [150, 20, '30 Dec 2026'], [300, 20, '29 Jan 2027']))
  expect(inv).toMatchObject({ invoiceNumber: 'KS/26-27/0966', invoiceDate: '2026-12-30' })
})

test.each(['Account: 000111222333', 'A/c: 000111222333', 'Account # 000111222333', 'Bank Account - 000111222333', 'Account No. 000111222333'])('bank account printed as "%s"', (text) => {
  expect(parseInvoice(place([0, 0, 'Account manager: Ravi'], [0, 20, text])).bankAccount).toBe('000111222333')
})

test('with no company name at the top, the payment details say who is billing, and never the buyer', () => {
  const read = (...rows: string[]) => parseInvoice(place(...rows.map((t, i): [number, number, string] => [0, i * 20, t]))).vendorName
  expect(read('TAX INVOICE', 'Bill to', 'Indus Crest Retail Pvt Ltd', 'For Indus Crest Retail Pvt Ltd', 'Beneficiary: Kaveri Studio Pvt Ltd')).toBe('Kaveri Studio Pvt Ltd')
  expect(read('Indus Crest Retail Pvt Ltd', 'TAX INVOICE', 'For Kaveri Studio Pvt Ltd')).toBe('Kaveri Studio Pvt Ltd')
  expect(read('From: Kaveri Studio Pvt Ltd', 'Bill to', 'Indus Crest Retail Pvt Ltd')).toBe('Kaveri Studio Pvt Ltd')
  expect(read('TAX INVOICE', 'Bill to', 'Indus Crest Retail Pvt Ltd')).toBeNull()
})

/** The same rows as a picture: OCR is never fully sure, and it does not know the rupee sign. */
const picture = (...items: Parameters<typeof place>) => place(...items).map((p) => ({ ...p, words: p.words.map((w) => ({ ...w, confidence: 90 })) }))

test.each(['%', 'X', '0', '₹'])('a picture where ₹ was read as "%s" and the dark heading was not read at all', (sign) => {
  const inv = parseInvoice(picture([60, 34, LAPTOP], [60, 46, 'Standard configuration', 8], [30, 40, '1'], [260, 40, '8471'], [320, 40, '2'], [380, 40, `${sign} 50,000.00`], [480, 40, `${sign} 1,00,000.00`],
    [380, 90, 'Taxable value'], [480, 90, `${sign} 1,00,000.00`], [380, 110, 'IGST @ 18%'], [480, 110, `${sign} 18,000.00`], [380, 130, 'Grand Total'], [480, 130, `${sign === '₹' ? '' : sign}1,18,000.00`]))
  expect(inv.lines).toEqual([{ poReference: null, itemCode: null, description: LAPTOP, quantity: 2, unit: null, unitPrice: 50000, lineDiscount: 0, lineTotal: 100000 }])
  expect(inv).toMatchObject({ taxes: [{ amount: 18000 }], total: 118000 })
})

test('a real percentage in a picture is still a discount', () => {
  const [line] = parseInvoice(picture([0, 0, 'Item'], [260, 0, 'Qty'], [320, 0, 'Rate'], [420, 0, 'Disc'], [480, 0, 'Amount'],
    [0, 20, LAPTOP], [260, 20, '2'], [320, 20, '50,000.00'], [420, 20, '5 %'], [480, 20, '95,000.00'])).lines
  expect(line).toMatchObject({ quantity: 2, unitPrice: 50000, lineDiscount: 5000, lineTotal: 95000 })
})
