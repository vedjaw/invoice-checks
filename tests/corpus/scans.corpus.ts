/** Good scans. A person can read all of these easily. */
import { linesOf, standardTotals, type Look } from './facts'
import { tally } from './looks'
import { jpg, picturePdf, render, scan, webp } from './picture'
import { run, type Case } from './run'
import { draw } from './sheet'

const as = (id: string, say: string, look: Look, make: Case['make'], over: Partial<Case> = {}): Case => ({ id, say, look, make, expect: 'APPROVED', ...over })

const slash = (n: number) => `${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}/-`

run('scans', [
  as('scan-plain', 'Office scan', { po: '012' }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0])) })),
  as('scan-pdf', 'Scan saved as a PDF', { po: '016' }, (d) => ({ ext: 'pdf', bytes: picturePdf([scan(draw(d)[0])]) })),
  as('scan-with-footer', 'Scan saved as a PDF, with a line of real text added by an email program', { po: '016' }, (d) => ({ ext: 'pdf', bytes: picturePdf([scan(draw(d)[0])], 'Printed from the mailbox of Accounts Team on 23 December 2026 at 10:42 - page 1 of 1') })),
  as('cover-letter', 'A digital cover letter, then the scanned invoice', { po: '016' }, (d) => ({ ext: 'pdf', bytes: picturePdf([
    { w: 595, h: 842, ops: ['Dear Accounts Team,', 'Please find our invoice for the access points attached to this letter.', 'Kind regards, Billing, Deccan Network Systems LLP'].map((s, i) => ({ k: 'text' as const, x: 60, y: 90 + i * 24, s, size: 11, bold: false, align: 'left' as const, color: '#111' })) }, scan(draw(d)[0])]) })),
  as('scan-tally', 'Office scan of a Tally invoice', tally({ po: '015', lines: linesOf('015') }), (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 5 })) })),
  as('scan-tally-discount', 'Office scan of a Tally invoice with a discount column', tally({ po: '015', lines: linesOf('015', { disc: 5 }), cols: 'sr,item,hsn,qtyunit,rate,per,disc,amount', heads: { sr: 'Sl', item: 'Description of Goods', disc: 'Disc. %' } }), (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 11 })) })),
  as('scan-gst-columns', 'Office scan with taxable value, GST and total on each line', { po: '012', cols: 'sr,item,qty,rate,taxable,gstp,gsta,gross' }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 12 })) })),
  as('scan-tally-price', 'Office scan of a Tally invoice, price 10% above the PO', tally({ po: '002', lines: linesOf('002', { price: 55000, qty: 2 }) }), (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 13 })) }), { expect: 'ON_HOLD', because: ['L5'] }),
  as('scan-gst-price', 'Office scan with GST columns, price 10% above the PO', { po: '002', lines: linesOf('002', { price: 55000, qty: 2 }), cols: 'sr,item,qty,rate,taxable,gstp,gsta,gross' }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 14 })) }), { expect: 'ON_HOLD', because: ['L5'] }),
  as('scan-two-line-items', 'Office scan, item names on two lines', { po: '011', cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70 }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 6 })) }), { ai: 'right' }),
  as('scan-bank-colon', 'Office scan with a changed account, labelled "Account:"', { po: '012', bank: () => ['*Bank details', 'Account: 990088776655', 'IFSC: TEST0000004'], truth: { account: '990088776655' } }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 7 })) }), { expect: 'ON_HOLD', because: ['V4'] }),
  as('scan-dollars', 'Office scan with "$" in front of the totals', { po: '012', lines: linesOf('012'), totals: (t, d) => [['Subtotal', `$ ${d.money(t.goods)}`], ['IGST 18%', `$ ${d.money(t.tax)}`], ['Grand Total', `$ ${d.money(t.total)}`]] }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 9 })) }), { expect: 'ON_HOLD', because: ['T4'] }),
  as('scan-credit-note', 'Office scan of a credit note', { po: '012', title: 'CREDIT NOTE' }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 8 })) }), { expect: 'ON_HOLD', because: ['R4'] }),
  as('screenshot', 'Clean picture saved as WEBP', { po: '005', cols: 'sr,code,item,qty,unit,rate,amount' }, (d) => ({ ext: 'webp', bytes: webp(render(draw(d)[0], 190)) })),
  as('scan-short-date', 'Office scan with "Dt. 22-Dec-26" and "Invoice Value"', { po: '012', meta: (d) => [['Invoice No:', d.number!], ['Dt.', '22-Dec-26'], ['PO No:', d.po[0]]], totals: (t, d) => [['Subtotal', d.money(t.goods)], ['Integrated Tax 18%', d.money(t.tax)], ['Invoice Value', d.money(t.total)]] }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 21 })) })),
  as('scan-slash-dash', 'Office scan with amounts as 14,800/-', { po: '012', money: slash }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 22 })) })),
  as('scan-slash-part-paid', 'Office scan with amounts as 14,800/- and an advance under the total', { po: '012', money: slash, totals: (t, d) => [...standardTotals(t, d), ['Adv. adjusted', '5,000/-']] }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 23 })) }), { expect: 'ON_HOLD', because: ['R5', 'T5'] }),
  as('scan-po-slashes', 'Office scan with "PO/2026/012", and another PO in a remark', { po: '012', meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', '22 Dec 2026'], ['PO No:', 'PO/2026/012']], notes: () => ['Your last order PO-2026-011 was delivered in full.'] }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 24 })) })),
  as('scan-po-bare', 'Office scan with "2026-016" behind "P.O. No:"', { po: '016', meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', '22 Dec 2026'], ['P.O. No:', '2026-016']] }, (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 25 })) })),
])
