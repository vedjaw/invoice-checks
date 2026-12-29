import { expect, test } from 'vitest'
import { AiFailed, openRouter } from '../src/engine/ai'
import { checkSuggestion, matchByRules, type InvoiceLine, type POLine } from '../src/engine/matching'
import { findPOs, parseInvoice, toDate, toGstin, toNumber } from '../src/read/parse'
import { page } from './layout'

test('numbers, dates, PO numbers and tax numbers as printed or misread', () => {
  expect(['1,48,680.00', 'Rs.500', '-5,000.00', '(500)', '1,48,680,00', '2.5', '10', 'abc', '14-inch'].map(toNumber)).toEqual([148680, 500, -5000, -500, 148680, 2.5, 10, null, null])
  expect(['22 Dec 2026', '23/12/2026', '27.12.2026', '21-Dec-2026', '2026-12-01', '45/99/2026'].map(toDate)).toEqual(['2026-12-22', '2026-12-23', '2026-12-27', '2026-12-21', '2026-12-01', null])
  expect(['PO-2026-001', 'P0O-2026-O15', 'po 2026 017', 'PO: none'].flatMap(findPOs)).toEqual(['PO-2026-001', 'PO-2026-015', 'PO-2026-017'])
  expect(toGstin('36AATFD1178]1Z9')).toBe('36AATFD1178J1Z9')
  expect(toGstin('29AAKCK482IM1Z5')).toBe('29AAKCK4821M1Z5')
  expect(toGstin('123')).toBeNull()
})

test('a lone digit that OCR missed is worked out, but only on a picture and only when it fits', () => {
  const table = (amount: string) => page([[[0, 'Item'], [300, 'Qty'], [400, 'Rate'], [480, 'Amount']], [[0, 'Desk Lamp'], [400, '950.00'], [480, amount]]])
  const picture = (amount: string) => table(amount).map((p) => ({ ...p, words: p.words.map((w) => ({ ...w, confidence: 90 })) }))
  const quantity = (pages: ReturnType<typeof table>) => parseInvoice(pages).lines[0].quantity
  expect(quantity(picture('2,850.00'))).toBe(3)
  expect(parseInvoice(picture('2,850.00')).workedOut).toHaveLength(1)
  expect([quantity(table('2,850.00')), quantity(picture('2,800.00')), quantity(picture('11,400.00'))]).toEqual([null, null, null])
})

test('reads a layout it has never seen, with no table heading', () => {
  const inv = parseInvoice(page([
    [[0, 'Some Traders']], [[0, 'Inv No: ST/99'], [300, 'Date: 5 Dec 2026']], [[0, 'PO-2026-010']],
    [[0, 'Box File Foolscap'], [300, '10'], [340, 'pcs'], [400, '140.00'], [480, '1,400.00']],
    [[300, 'GST 18%'], [480, '252.00']], [[300, 'Total'], [480, '1,652.00']],
  ]))
  expect(inv).toMatchObject({ invoiceNumber: 'ST/99', invoiceDate: '2026-12-05', vendorName: 'Some Traders', poNumbers: ['PO-2026-010'], total: 1652 })
  expect(inv.lines).toEqual([{ poReference: null, itemCode: null, description: 'Box File Foolscap', quantity: 10, unit: 'pcs', unitPrice: 140, lineDiscount: 0, lineTotal: 1400 }])
})

const po = (id: string, description: string, unit_price: number): POLine => ({ po_line_id: id, po_id: 'P', item_code: null, description, quantity_ordered: 5, cancelled_quantity: 0, received: 5, unit_of_measure: 'pcs', unit_price })
const line = (description: string, unit_price: number): InvoiceLine => ({ line_no: 1, po_reference: null, item_code: null, description, quantity: 1, unit: 'pcs', unit_price, line_discount: 0, line_total: unit_price, net_price: unit_price, net_total: unit_price })

test('matching never guesses between two that fit', () => {
  const twins = [po('A', 'Desk Lamp', 900), po('B', 'Desk Lamp', 900)]
  expect(matchByRules(line('desk lamp', 900), twins)).toBeNull()
  expect(checkSuggestion(line('Table light', 900), 'A', twins).poLine).toBeNull()
  expect(checkSuggestion(line('Table light', 900), 'Z', twins).poLine).toBeNull()
  expect(checkSuggestion(line('Monitor P2422H', 900), 'C', [po('C', 'Monitor P2722H', 900)]).poLine).toBeNull()
  expect(matchByRules(line('Monitor P2422H black', 900), [po('C', 'Arvo P2422H', 900), po('D', 'Arvo P2722H', 900)])).toMatchObject({ method: 'MODEL_NUMBER', poLine: { po_line_id: 'C' } })
})

test('the AI request carries only item details, and bad answers are refused', async () => {
  const items = [{ line: line('Table light', 900), candidates: [po('A', 'Desk Lamp', 900)] }]
  const sent: string[] = []
  const reply = (status: number, content: string) => openRouter('test-key', async (_url, init) => (sent.push(String(init!.body)), new Response(JSON.stringify({ model: 'm', choices: [{ message: { content } }] }), { status })))
  expect(await reply(200, '```json\n{"matches":[{"line":1,"po_line_id":"A"}]}\n```').suggest(items)).toEqual({ picks: ['A'], model: 'm' })
  expect(sent[0]).not.toMatch(/test-key|gstin|bank|vendor_id/i)
  await expect(reply(200, 'sorry').suggest(items)).rejects.toThrow(AiFailed)
  await expect(reply(429, '').suggest(items)).rejects.toThrow(/limit/)
  await expect(openRouter('k', async () => { throw new TypeError('offline') }).suggest(items)).rejects.toThrow(/reached/)
})
