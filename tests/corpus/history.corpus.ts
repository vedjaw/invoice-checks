/** Invoices that are only right or wrong because of what came before them. */
import { linesOf, type Look } from './facts'
import { run, type Case } from './run'
import { scan, jpg } from './picture'
import { draw } from './sheet'

const laptops = (number: string, qty: number, date = '2026-12-22', over: Partial<Look> = {}): Look => ({ po: '002', number, date, lines: linesOf('002', { qty }), ...over })
const asScan: Case['make'] = (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0])) })

run('history', [
  { id: 'split-third', say: 'Third part of a split delivery, exactly completing the PO', before: [laptops('KTS-4001', 4, '2026-12-14'), laptops('KTS-4002', 3, '2026-12-18')], look: laptops('KTS-4003', 3), expect: 'APPROVED' },
  { id: 'split-too-many', say: 'Third part of a split delivery, one more than is left', before: [laptops('KTS-4001', 4, '2026-12-14'), laptops('KTS-4002', 3, '2026-12-18')], look: laptops('KTS-4003', 4), expect: 'ON_HOLD', because: ['Q1'] },
  { id: 'same-again-scanned', say: 'A scan of an invoice that was already approved', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4001', 4), make: asScan, expect: 'REJECTED', because: ['D2'] },
  { id: 'same-number-other-spelling', say: 'The same number written "kts 4001"', before: [laptops('KTS-4001', 4)], look: laptops('KTS/4001', 4), expect: 'REJECTED', because: ['D2'] },
  { id: 'same-number-other-amount', say: 'The same number for a different amount', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4001', 5), expect: 'ON_HOLD', because: ['D3'] },
  { id: 'same-details-new-number', say: 'Same date and total under a new number', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4009', 4), expect: 'ON_HOLD', because: ['D5'] },
  { id: 'revised-copy', say: 'The same invoice sent again as "KTS-4001-R1" two days later', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4001-R1', 4, '2026-12-24', { title: 'REVISED TAX INVOICE' }), expect: 'ON_HOLD', because: ['D6'] },
  { id: 'revised-lower', say: 'A revised copy "KTS-4001-R1" for fewer laptops, after the first was approved', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4001-R1', 3, '2026-12-24'), expect: 'ON_HOLD', because: ['D6'] },
  { id: 'equal-parts', say: 'Two real deliveries of 3 laptops each, KTS-4001 and KTS-4002', before: [laptops('KTS-4001', 3, '2026-12-14')], look: laptops('KTS-4002', 3), expect: 'APPROVED' },
  { id: 'longer-number', say: 'KTS-400 and KTS-4001 are different invoices for the same amount', before: [laptops('KTS-400', 3, '2026-12-14')], look: laptops('KTS-4001', 3), expect: 'APPROVED' },
  { id: 'new-year-series', say: 'KTS/25-26/4001 and KTS/26-27/4001: the series starts again each year', before: [laptops('KTS/25-26/4001', 3, '2026-12-14')], look: laptops('KTS/26-27/4001', 3), expect: 'APPROVED' },
  { id: 'numbered-parts', say: 'KTS-4001/1 and KTS-4001/2 for equal parts', before: [laptops('KTS-4001/1', 3, '2026-12-14')], look: laptops('KTS-4001/2', 3), expect: 'APPROVED' },
  { id: 'year-suffix', say: 'The same invoice as "KTS-4001/26-27", with a new date', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4001/26-27', 4, '2026-12-24'), expect: 'ON_HOLD', because: ['D6'] },
  { id: 'letter-o', say: 'The same number with the letter O for a zero, with a new date', before: [laptops('KTS-4001', 4)], look: laptops('KTS-4OO1', 4, '2026-12-24'), expect: 'ON_HOLD', because: ['D6'] },
  { id: 'from-old-records', say: 'An invoice that is in the older records', look: { po: '003', number: 'KTS/0987', date: '2026-11-18', lines: linesOf('003', { qty: 5 }) }, expect: 'REJECTED', because: ['D2'] },
  { id: 'two-vendors-one-number', say: 'Two vendors that both use number 4001', before: [laptops('4001', 4)], look: { po: '012', number: '4001' }, expect: 'APPROVED' },
  { id: 'next-in-series', say: 'Two real invoices, 26-27/0101 and 26-27/0102', before: [laptops('26-27/0101', 4, '2026-12-14')], look: laptops('26-27/0102', 3), expect: 'APPROVED' },
  { id: 'eway-hides-number', say: 'Duplicate check when an e-way bill number comes first', before: [laptops('KTS-4001', 4, '2026-12-22', { meta: (d) => [['E-Way Bill No:', '331004567812'], ['Invoice No:', d.number!], ['Invoice Date:', '22 Dec 2026'], ['PO No:', d.po[0]]] })],
    look: laptops('KTS-4001', 4, '2026-12-24'), expect: 'REJECTED', because: ['D2'] },
])
