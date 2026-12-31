/** Values that no invoice should have. The check always has to finish with a decision a person can act on. */
import { expect, test } from 'vitest'
import { isDate, toDate } from '../src/read/parse'
import { reading, typedWorld } from './helpers'

const laptop = (over = {}) => ({ description: 'Arvo Laptop A5420 14-inch', quantity: 2, unitPrice: 50000, ...over })

test.each([
  ['31 November', { invoiceDate: '2026-11-31' }, 'Missing invoice date'],
  ['30 February', { invoiceDate: '2026-02-30' }, 'Missing invoice date'],
  ['the year 0026', { invoiceDate: '0026-12-22' }, 'Missing invoice date'],
  ['a total of 10^12', { total: 1e12 }, 'Missing total'],
  ['a total of 10^15', { total: 1e15 }, 'Missing total'],
  ['a price of 10^12', { total: 118000, lines: [laptop({ unitPrice: 1e12, lineTotal: 2e12 })] }, 'Some values are hard to read'],
  ['a phone number as the quantity', { total: 118000, lines: [laptop({ quantity: 9800000404, lineTotal: 100000 })] }, 'Some values are hard to read'],
  ['a large quantity and a large price', { total: 118000, lines: [laptop({ quantity: 9e6, unitPrice: 9e9, lineTotal: 100000 })] }, null],
  ['a tax of 10^14', { taxes: [{ label: 'IGST', amount: 1e14 }] }, 'Some values are hard to read'],
  ['a charge of 10^13', { total: 118000, charges: [{ label: 'Freight', amount: 1e13 }] }, 'Some values are hard to read'],
  ['150 charges at the limit', { total: 118000, charges: Array.from({ length: 150 }, () => ({ label: 'Freight', amount: 9.9e9 })) }, null],
  ['a discount of 10^13', { total: 118000, discount: 1e13 }, 'Some values are hard to read'],
])('%s is held, and the check finishes', async (_say, over, headline) => {
  const w = await typedWorld()
  const r = await w.send(reading({ lines: [laptop()], ...over }))
  expect(r.status).toBe('ON_HOLD')
  if (headline) expect(r.headline).toBe(headline)
  expect(r.headline).not.toBe('The check did not finish')
})

test('dates', () => {
  expect(['31 Nov 2026', '30-02-2026', '29 Feb 2027', '29 Feb 2028', '31 Dec 2026'].map(toDate)).toEqual([null, null, null, '2028-02-29', '2026-12-31'])
  expect(isDate('2026-13-01')).toBe(false)
})
