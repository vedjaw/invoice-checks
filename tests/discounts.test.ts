import { expect, test } from 'vitest'
import { REST_OF_PO } from '../src/engine/matching'
import { parseInvoice } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

type Row = [number, string][]
const LAPTOP = 'Arvo Laptop A5420 14-inch'
const HEAD: Row = [[0, 'Description'], [260, 'Qty'], [300, 'Unit'], [350, 'Rate'], [420, 'Disc'], [480, 'Amount']]
/** 2 laptops at the PO price of ₹50,000 unless told otherwise. */
const item = (discount: string, amount: string, rate = '50,000.00'): Row => [[0, LAPTOP], [260, '2'], [300, 'pcs'], [350, rate], ...(discount ? [[420, discount] as [number, string]] : []), [480, amount]]
const extra = (name: string, amount: string): Row => [[0, name], [260, '1'], [300, 'nos'], [350, amount], [480, amount]]
const sum = (label: string, amount: string): Row => [[300, label], [480, amount]]
const PLAIN = item('', '1,00,000.00')
const LESS_5000 = [sum('GST 18%', '17,100.00'), sum('Total', '1,12,100.00')]
const PLUS_1000 = [sum('GST 18%', '18,180.00'), sum('Total', '1,19,180.00')]

/** Reads the rows as a page, then runs every check on what was read. */
async function check(...rows: Row[]) {
  const { lines, subtotal, discount, charges, taxes, total, pricesIncludeTax } = parseInvoice(page([HEAD, ...rows]))
  const w = await typedWorld()
  return { w, lines, charges, discount, r: await w.send({ ...reading({ lines: [] }), lines, subtotal, discount, charges, taxes, total, pricesIncludeTax }) }
}

test.each<[string, Row[]]>([
  ['on the item, in rupees', [item('5,000.00', '95,000.00'), ...LESS_5000]],
  ['on the item, as 5%', [item('5%', '95,000.00'), ...LESS_5000]],
  ['on the item, as "5 %"', [item('5 %', '95,000.00'), ...LESS_5000]],
  ['on the item, as 5 with no sign', [item('5', '95,000.00'), ...LESS_5000]],
  ['on the item, as 5% and in rupees', [[[0, LAPTOP], [240, '2'], [270, 'pcs'], [310, '50,000.00'], [380, '5%'], [410, '5,000.00'], [480, '95,000.00']], ...LESS_5000]],
  ['on the item, and repeated in the totals', [item('5,000.00', '95,000.00'), sum('Gross amount', '1,00,000.00'), sum('Less: Discount', '5,000.00'), sum('Taxable value', '95,000.00'), ...LESS_5000]],
  ['on the item, with the amount before discount', [item('5,000.00', '1,00,000.00'), sum('Subtotal', '1,00,000.00'), sum('Discount', '5,000.00'), ...LESS_5000]],
  ...['Less: Discount', 'Discount (5%)', 'Discount @ 5 %', 'Total discount', 'Less: Disc.', 'Trade rebate', 'Special discount'].map((name): [string, Row[]] => [`overall, called "${name}"`, [PLAIN, sum('Subtotal', '1,00,000.00'), sum(name, '5,000.00'), ...LESS_5000]]),
  ['overall, with a running total after it', [PLAIN, sum('Discount', '-5,000.00'), sum('Amount after discount', '95,000.00'), ...LESS_5000]],
  ['overall, listed and then totalled', [PLAIN, sum('Trade discount', '3,000.00'), sum('Cash discount', '2,000.00'), sum('Total discount', '5,000.00'), ...LESS_5000]],
])('discount %s', async (_name, rows) => {
  const { r, w, lines } = await check(...rows)
  expect(r).toMatchObject({ status: 'APPROVED', approved: 112100 })
  expect(lines[0]).toMatchObject({ description: LAPTOP, quantity: 2, unitPrice: 50000 })
  // The database agrees with the invoice, whichever way the discount was printed.
  const [saved] = await w.rows(`SELECT calculated_total, discount_total + (SELECT sum(line_discount) FROM invoice_line_items l WHERE l.invoice_id = i.invoice_id) AS discounts FROM invoices i WHERE invoice_id = $1`, [r.id])
  expect(saved).toEqual({ calculated_total: 112100, discounts: 5000 })
})

test('a discount on the item and another on the whole invoice are both taken off', async () => {
  const { r, discount } = await check(item('5%', '95,000.00'), sum('Discount', '1,000.00'), sum('GST 18%', '16,920.00'), sum('Total', '1,10,920.00'))
  expect(discount).toBe(1000)
  expect(r).toMatchObject({ status: 'APPROVED', approved: 110920 })
})

test.each<[string, Row[], string]>([
  ['a higher price with an overall discount back to the PO amount', [item('', '1,10,000.00', '55,000.00'), sum('Discount', '10,000.00'), sum('GST 18%', '18,000.00'), sum('Total', '1,18,000.00')], 'Price is above the PO'],
  ['a higher price with an item discount back to the PO amount', [item('10,000.00', '1,00,000.00', '55,000.00'), sum('GST 18%', '18,000.00'), sum('Total', '1,18,000.00')], 'Price is above the PO'],
  ['a discount that is printed but not taken off', [PLAIN, sum('Discount', '5,000.00'), sum('GST 18%', '18,000.00'), sum('Total', '1,18,000.00')], 'The total does not add up'],
  ['a percentage that does not fit the amount', [item('6%', '95,000.00'), ...LESS_5000], 'A line does not add up'],
])('held: %s', async (_name, rows, headline) => {
  const { r } = await check(...rows)
  expect(r).toMatchObject({ status: 'ON_HOLD', headline, approved: 0 })
  if (headline.startsWith('Price')) expect(r.reasons[0]).toContain('prices are compared before discounts')
})

test.each(['Freight', 'Surge charge', 'Fuel surcharge', 'Insurance', 'Service charge', 'Convenience fee', 'Loading charges', 'Installation', 'Other charges', 'Courier charges'])('charge in the totals: %s', async (name) => {
  const { r, charges } = await check(PLAIN, sum('Subtotal', '1,00,000.00'), sum(name, '1,000.00'), ...PLUS_1000)
  expect(charges).toEqual([{ label: name, amount: 1000 }])
  expect(r).toMatchObject({ status: 'APPROVED', approved: 119180 })
})

test.each(['Freight charges', 'Surge charge', 'Packing & forwarding'])('charge as a row of the table: %s', async (name) => {
  // It sits between two products, so the reader must not stop there either.
  const { r, lines, charges } = await check(item('', '1,00,000.00'), extra(name, '1,000.00'), ...PLUS_1000)
  expect([lines.length, charges]).toEqual([1, [{ label: name, amount: 1000 }]])
  expect(r.status).toBe('APPROVED')
  expect(parseInvoice(page([HEAD, PLAIN, extra(name, '1,000.00'), extra('Desk Lamp', '950.00')])).lines.map((l) => l.description)).toEqual([LAPTOP, 'Desk Lamp'])
})

test('different charges count together against one limit', async () => {
  const { r } = await check(PLAIN, sum('Freight', '3,000.00'), sum('Surge charge', '2,001.00'), sum('GST 18%', '18,900.18'), sum('Total', '1,23,901.18'))
  expect(r).toMatchObject({ status: 'ON_HOLD', headline: 'Freight and other charges are high' })
})

test('products that share a word with a charge or a total stay products', () => {
  const names = ['Packing Tape 48 mm', 'Round Table', 'Delivery Trolley', 'Brake Disc', 'Discount Voucher Book', 'Hand Sanitizer 70%', 'Installation charges']
  const inv = parseInvoice(page([HEAD, ...names.map((n) => extra(n, '500.00')), sum('Subtotal', '3,500.00'), sum('GST 18%', '630.00'), sum('Total', '4,130.00')]))
  expect(inv.lines.map((l) => l.description)).toEqual(names)
  expect(inv).toMatchObject({ charges: [], discount: 0, subtotal: 3500, total: 4130 })
})

test('remarks under the table are not charges or discounts', async () => {
  const { r, charges, discount } = await check(PLAIN, [[0, 'Delivery date: 15 Dec 2026']], sum('GST 18%', '18,000.00'), sum('Total', '1,18,000.00'),
    [[0, 'Discount of 2% if paid within 10 days']], [[0, 'Late payment charges apply after 30']], [[0, 'Insurance policy no. 445120']])
  expect([charges, discount]).toEqual([[], 0])
  expect(r.status).toBe('APPROVED')
})

test('a tax rate column is not a discount', () => {
  const [line] = parseInvoice(page([[[0, 'Description'], [260, 'Qty'], [350, 'Rate'], [420, 'GST %'], [480, 'Amount']], [[0, 'Desk Lamp'], [260, '10'], [350, '950.00'], [420, '18%'], [480, '9,500.00']]])).lines
  expect(line).toMatchObject({ description: 'Desk Lamp', quantity: 10, unitPrice: 950, lineDiscount: 0, lineTotal: 9500 })
})

test('a discounted bundle is compared at its price before the discount', async () => {
  const w = await typedWorld()
  const r = await w.send(reading({ poNumbers: ['PO-2026-019'], lines: [{ description: 'IT equipment', unit: 'lot', quantity: 1, unitPrice: 50000, lineDiscount: 2000, lineTotal: 48000 }] }))
  expect(r.headline).toBe('Line 1 is a bundle')
  expect(await w.again(r.id, { lines: { 1: REST_OF_PO } })).toMatchObject({ status: 'APPROVED', approved: 56640 })
})
