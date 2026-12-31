import { expect, test } from 'vitest'
import { parseInvoice } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

type Row = [number, string][]
const LAPTOP = 'Arvo Laptop A5420 14-inch'
const sum = (label: string, amount: string): Row => [[300, label], [480, amount]]
const TOTALS = [sum('GST 18%', '18,000.00'), sum('Total', '1,18,000.00')]

/** Reads the rows as a page, then runs every check on what was read. */
async function check(...rows: Row[]) {
  const inv = parseInvoice(page(rows))
  const { lines, subtotal, discount, charges, taxes, total } = inv
  const w = await typedWorld()
  return { inv, w, r: await w.send({ ...reading({ lines: [] }), lines, subtotal, discount, charges, taxes, total }) }
}

const TWO_AT_50000 = { description: LAPTOP, quantity: 2, unitPrice: 50000, lineTotal: 100000, lineDiscount: 0 }
test.each<[string, Row[]]>([
  ['the unit printed behind the price as well (Tally)', [[[0, 'Description of Goods'], [200, 'HSN/SAC'], [280, 'Quantity'], [360, 'Rate'], [420, 'per'], [480, 'Amount']], [[0, LAPTOP], [200, '84713010'], [280, '2 pcs'], [350, '50,000.00'], [420, 'pcs'], [480, '1,00,000.00']], ...TOTALS]],
  ['taxable value, tax rate, tax and a total with tax', [[[0, 'Item'], [190, 'Qty'], [230, 'Rate'], [300, 'Taxable Value'], [390, 'GST %'], [430, 'GST'], [490, 'Total']], [[0, LAPTOP], [190, '2'], [225, '50,000.00'], [300, '1,00,000.00'], [390, '18%'], [425, '18,000.00'], [485, '1,18,000.00']], ...TOTALS]],
  ['the quantity in front of the item', [[[0, 'Qty'], [60, 'Description'], [350, 'Rate'], [480, 'Amount']], [[0, '2 pcs'], [60, LAPTOP], [350, '50,000.00'], [480, '1,00,000.00']], ...TOTALS]],
  ['MRP in front of the price', [[[0, 'Description'], [220, 'Qty'], [280, 'MRP'], [360, 'Rate'], [480, 'Amount']], [[0, LAPTOP], [220, '2'], [270, '62,500.00'], [350, '50,000.00'], [480, '1,00,000.00']], ...TOTALS]],
  ['the list price in front of the net price', [[[0, 'Description'], [220, 'Qty'], [270, 'List Price'], [360, 'Net Price'], [480, 'Amount']], [[0, LAPTOP], [220, '2'], [270, '62,500.00'], [360, '50,000.00'], [480, '1,00,000.00']], ...TOTALS]],
  ['more shipped than billed', [[[0, 'Description'], [200, 'Shipped'], [270, 'Billed'], [350, 'Rate'], [480, 'Amount']], [[0, LAPTOP], [200, '4 pcs'], [270, '2 pcs'], [350, '50,000.00'], [480, '1,00,000.00']], ...TOTALS]],
])('reads %s', async (_name, rows) => {
  const { inv, r } = await check(...rows)
  expect(inv.lines).toMatchObject([TWO_AT_50000])
  expect(inv).toMatchObject({ total: 118000, taxes: [{ amount: 18000 }] })
  expect(r.status).toBe('APPROVED')
})

test('the total of the tax summary is not the total of the invoice', async () => {
  const { inv, r } = await check([[0, 'Description'], [280, 'Qty'], [350, 'Rate'], [480, 'Amount']], [[0, LAPTOP], [280, '2'], [350, '50,000.00'], [480, '1,00,000.00']], ...TOTALS,
    [[0, 'HSN/SAC'], [150, 'Taxable Value'], [280, 'Rate'], [350, 'Tax Amount'], [480, 'Total Tax']], [[0, '84713010'], [150, '1,00,000.00'], [280, '18%'], [350, '18,000.00'], [480, '18,000.00']], [[0, 'Total'], [150, '1,00,000.00'], [350, '18,000.00'], [480, '18,000.00']])
  expect(inv.total).toBe(118000)
  expect(r.status).toBe('APPROVED')
})

test('a discount with a minus does not explain an amount that is too high', async () => {
  const { r } = await check([[0, 'Description'], [220, 'Qty'], [280, 'Rate'], [380, 'Discount'], [480, 'Amount']], [[0, LAPTOP], [220, '2'], [280, '50,000.00'], [380, '-10,000.00'], [480, '1,10,000.00']], sum('GST 18%', '19,800.00'), sum('Total', '1,29,800.00'))
  expect([r.status, r.headline]).toEqual(['ON_HOLD', 'A line does not add up'])
})

const HELMETS: Row = [[0, 'Description'], [280, 'Qty'], [350, 'Rate'], [480, 'Amount']]
const helmet = (name: string): Row => [[0, name], [280, '20'], [350, '350.00'], [480, '7,000.00']]
test('a name takes its second line from below, never from the item above', () => {
  const { lines } = parseInvoice(page([HELMETS, helmet('Safety Helmet'), [[0, 'White']], helmet('Safety Helmet'), [[0, 'Yellow']], sum('Total', '14,000.00')]))
  expect(lines.map((l) => l.otherNames)).toEqual([['Safety Helmet White'], ['Safety Helmet Yellow']])
})
test('numbers beside the last line of each name', () => {
  const lines = parseInvoice(page([HELMETS, [[0, 'Safety Helmet']], helmet('White'), [[0, 'Safety Helmet']], helmet('Yellow'), sum('Total', '14,000.00')])).lines
  expect(lines.map((l) => [l.description, ...(l.otherNames ?? [])].some((n) => n === 'Safety Helmet White'))).toEqual([true, false])
  expect(lines.map((l) => [l.description, ...(l.otherNames ?? [])].some((n) => n === 'Safety Helmet Yellow'))).toEqual([false, true])
})

test('in a picture, a lone digit that was not read is worked out, and a misread serial number is left out', () => {
  const rows: Row[] = [[[0, 'Sr'], [30, 'Description'], [200, 'Qty'], [240, 'Rate'], [310, 'Taxable Value'], [400, 'GST'], [480, 'Total']], [[0, 'il'], [30, LAPTOP], [235, '50,000.00'], [310, '1,00,000.00'], [395, '18,000.00'], [475, '1,18,000.00']], ...TOTALS]
  const digital = page(rows)
  const picture = digital.map((p) => ({ ...p, words: p.words.map((w) => ({ ...w, confidence: 90 })) }))
  expect(parseInvoice(picture).lines).toMatchObject([TWO_AT_50000])
  expect(parseInvoice(picture).workedOut).toHaveLength(1)
  expect(parseInvoice(digital).lines).not.toMatchObject([TWO_AT_50000])
})

const saved = (w: Awaited<ReturnType<typeof typedWorld>>, id: string | number) => w.rows<{ description: string }>(`SELECT description FROM invoice_line_items WHERE invoice_id = $1 ORDER BY line_no`, [id])
test('a remark under the name does not stop the match and is not part of the name', async () => {
  const { w, r } = await check([[0, 'Description'], [280, 'Qty'], [350, 'Rate'], [480, 'Amount']], [[0, LAPTOP], [280, '2'], [350, '50,000.00'], [480, '1,00,000.00']], [[0, 'Warranty of three years']], ...TOTALS)
  expect(r.status).toBe('APPROVED')
  expect(await saved(w, r.id)).toEqual([{ description: LAPTOP }])
})
test('a line that matches nothing is shown with all its text', async () => {
  const { w, r } = await check([[0, 'Description'], [280, 'Qty'], [350, 'Rate'], [480, 'Amount']], [[0, 'Office Laptop'], [280, '2'], [350, '50,000.00'], [480, '1,00,000.00']], [[0, 'Refurbished']], ...TOTALS)
  expect(r.status).toBe('ON_HOLD')
  expect(await saved(w, r.id)).toEqual([{ description: 'Office Laptop Refurbished' }])
})
