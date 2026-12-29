import { expect, test } from 'vitest'
import { withoutTax } from '../src/engine/rules'
import { parseInvoice, taxWording } from '../src/read/parse'
import { reading, typedWorld } from './helpers'
import { page } from './layout'

type Case = Parameters<typeof reading>[0]

// The PO price is ₹50,000, which is ₹59,000 with 18% tax inside.
const laptops = (unitPrice: number) => ({ description: 'Arvo Laptop A5420 14-inch', quantity: 2, unitPrice })
const GST = (amount: number) => [{ label: 'GST 18%', amount }]

test.each<[string, Case, string, boolean]>([
  ['tax shown as part of the total', { lines: [laptops(59000)], taxes: GST(18000), total: 118000 }, 'APPROVED', true],
  ['no tax shown, but the invoice says it is inside', { lines: [laptops(59000)], taxes: [], total: 118000, pricesIncludeTax: true }, 'APPROVED', true],
  ['no tax shown and nothing said: the total and the PO price settle it', { lines: [laptops(59000)], taxes: [], total: 118000 }, 'APPROVED', true],
  ['freight and discount also include tax', { lines: [laptops(59000)], charges: [{ label: 'Freight', amount: 1180 }], discount: 2360, taxes: GST(17820), total: 116820 }, 'APPROVED', true],
  ['a normal invoice that prints "Total incl. GST"', { lines: [laptops(50000)], pricesIncludeTax: true }, 'APPROVED', false],
])('%s', async (_name, over, status, included) => {
  const w = await typedWorld()
  const r = await w.send(reading(over))
  expect(r).toMatchObject({ status, approved: over.total ?? 118000 })
  expect(r.notes.some((n) => n.includes('include 18% tax'))).toBe(included)
  const [saved] = await w.rows(`SELECT prices_include_tax, tax_total, calculated_total, net_unit_price FROM invoices JOIN invoice_line_items USING (invoice_id) WHERE invoice_id = $1`, [r.id])
  expect(saved).toEqual({ prices_include_tax: included, tax_total: over.taxes?.[0]?.amount ?? 18000, calculated_total: r.approved, net_unit_price: 50000 })
})

test.each<[string, Case, string]>([
  ['the vendor forgot the tax', { lines: [laptops(50000)], taxes: [], total: 100000 }, 'Tax may be missing'],
  ['prices exclude tax and none is shown', { lines: [laptops(50000)], taxes: [], total: 100000, pricesIncludeTax: false }, 'Tax does not match the expected rate'],
  ['tax shown as zero', { lines: [laptops(59000)], taxes: GST(0), total: 118000 }, 'Tax does not match the expected rate'],
  ['the tax shown fits neither reading', { lines: [laptops(59000)], taxes: GST(5000), total: 118000 }, 'Tax does not match the expected rate'],
  ['price above the PO even without tax', { lines: [laptops(61000)], taxes: GST(18610.17), total: 122000 }, 'Price is above the PO'],
])('held: %s', async (_name, over, headline) => {
  const r = await (await typedWorld()).send(reading(over))
  expect(r).toMatchObject({ status: 'ON_HOLD', headline, approved: 0 })
})

test('taking tax out gives back the exact PO price', () => {
  for (let paise = 1; paise < 200000; paise += 7) expect(withoutTax(Math.round(paise * 1.18) / 100)).toBeCloseTo(paise / 100, 1)
  for (const price of [8.47, 140, 1850, 620.55, 49999.99]) expect(withoutTax(Math.round(price * 118) / 100)).toBe(price)
})

test('tax wording', () => {
  const yes = ['All prices include GST.', 'Rate (incl. GST)', 'inclusive of 18% GST', 'Inclusive of all taxes', 'Incl.GST', 'GST included', 'Includes GST 18%  2,664.00']
  const no = ['Prices exclude GST', 'Rate (excl. GST)', 'Prices do not include GST', 'not inclusive of taxes', 'GST extra', 'Taxes are additional']
  const silent = ['TAX INVOICE', 'IGST 18%  35,748.00', 'Taxable value', 'Rate excl. GST, Amount incl. GST', 'Including delivery']
  expect(yes.map(taxWording)).toEqual(yes.map(() => true))
  expect(no.map(taxWording)).toEqual(no.map(() => false))
  expect(silent.map(taxWording)).toEqual(silent.map(() => null))
})

test.each([
  ['a remark beside the total', [[0, 'All prices include GST.'], [300, 'Total'], [480, '1,180.00']], [[300, 'Includes GST 18%'], [480, '180.00']]],
  ['a total called "Amount incl. GST"', [[300, 'Amount incl. GST'], [480, '1,180.00']], [[300, 'GST 18%'], [480, '180.00']]],
] as [string, ...[number, string][][]][])('reads %s', (_name, ...rows) => {
  const inv = parseInvoice(page([[[0, 'Item'], [300, 'Qty'], [400, 'Rate'], [480, 'Amount']], [[0, 'Desk Lamp'], [300, '1'], [400, '1,180.00'], [480, '1,180.00']], ...rows]))
  expect(inv).toMatchObject({ total: 1180, pricesIncludeTax: true })
  expect(inv.taxes.map((t) => t.amount)).toEqual([180])
})
