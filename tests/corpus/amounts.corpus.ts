/** Dates, amounts and totals written in ways the reader had not seen, on good invoices and on ones that must be stopped. */
import { day, inr, linesOf, standardMeta, standardTotals, taxRows, type Look } from './facts'
import { tally } from './looks'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Partial<Look> = {}, over: Partial<Case> = {}): Case => ({ id, say, look: { po: '012', ...look }, expect: 'APPROVED', ...over })
const bad = (id: string, say: string, because: string[], look: Partial<Look> = {}, over: Partial<Case> = {}): Case => ({ id: `bad-${id}`, say, look: { po: '012', ...look }, expect: 'ON_HOLD', because, ...over })
const dated = (label: string, value: string): Partial<Look> => ({ meta: (d) => [standardMeta(d)[0], [label, value], ...standardMeta(d).slice(2)] })
const whole = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 0 })
/** The usual rows, with another last row and perhaps more after it. */
const ending = (...rows: [string, (total: number, tax: number, goods: number) => string][]): Partial<Look> => ({ totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ...rows.map(([a, f]): [string, string] => [a, f(t.total, t.tax, t.goods)])] })
const all = (n: number) => inr(n)

run('amounts', [
  // Dates
  good('date-dots-short', '22.12.26', dated('Date:', '22.12.26')),
  good('date-apostrophe', "22 Dec '26", dated('Invoice Date:', "22 Dec '26")),
  good('date-glued', '22Dec2026', dated('Date:', '22Dec2026')),
  good('date-of', '22nd of December, 2026', dated('Date:', '22nd of December, 2026')),
  good('date-month-dot', 'Dec. 22, 2026', dated('Invoice Date:', 'Dec. 22, 2026')),
  good('date-weekday', 'Tuesday, 22 December 2026', dated('Date:', 'Tuesday, 22 December 2026')),
  good('date-year-dots', '2026.12.22', dated('Date:', '2026.12.22')),
  good('date-with-time', '22-Dec-26 14:35', dated('Invoice Date & Time:', '22-Dec-26 14:35')),
  good('date-inv-dt', '"Inv. Dt."', dated('Inv. Dt.', '22/12/26')),
  good('date-of-invoice', '"Date of Invoice"', dated('Date of Invoice:', '22-12-26')),
  good('date-ack-first', 'The e-invoice "Ack Date" stands above the invoice date', { meta: (d) => [['Ack Date:', '23-Dec-26'], ...standardMeta(d)] }),
  good('date-eway-first', 'The e-way bill date stands above the invoice date', { meta: (d) => [['E-way Bill Date:', '24 Dec 2026'], ['Invoice No:', d.number!], ['Date:', day(d.date)], ['PO No:', d.po[0]]] }),
  good('date-tally-short', 'Tally with short years', tally({ po: '001', meta: (d) => [['Invoice No.', d.number!], ['Dated', '22-Dec-26'], ['Delivery Note', 'DN-118'], ['Delivery Note Date', '20-Dec-26'], ["Buyer's Order No.", d.po[0]], ['Dated', '1-Dec-26']] })),
  good('date-number-like-date', 'The number 22/12/045 beside the date 22/12/26', { number: '22/12/045', head: 'left', meta: (d) => [[`Invoice No: ${d.number}   Date: 22/12/26`, ''], ['PO No:', d.po[0]]] }),
  bad('date-impossible-short', '31/11/26 does not exist', ['R2'], { date: null, meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', '31/11/26'], ['PO No:', d.po[0]]] }),
  bad('date-due-only', 'Only a due date, as 21-Jan-27', ['R2'], { date: null, meta: (d) => [['Invoice No:', d.number!], ['Due Dt.', '21-Jan-27'], ['PO No:', d.po[0]]] }),
  bad('date-same-invoice', 'The same invoice again under another number, with the date written differently', ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'], { po: '002', number: 'KTS-7300', lines: linesOf('002', { qty: 2 }), ...dated('Date:', '22/12/26') }, { before: [{ po: '002', number: 'KTS-4100', lines: linesOf('002', { qty: 2 }) }] }),

  // Amounts
  good('money-slash-dash-paise', '14,800.00/-', { money: (n) => `${inr(n)}/-` }),
  good('money-rs-slash', 'Rs.14,800/-', { money: (n) => `Rs.${whole(n)}/-` }),
  good('money-space-slash', '"14,800 /-" with a space', { money: (n) => `${whole(n)} /-` }),
  good('money-slash-equals', '14,800/=', { money: (n) => `${whole(n)}/=` }),
  good('money-only', '"Rs. 17,464/- only" behind the total', ending(['Grand Total', (t) => `Rs. ${whole(t)}/- only`])),
  good('money-three-decimals', '14,800.000', { money: (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 3 }) }),
  good('money-european', '14.800,00', { money: (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2 }) }),
  good('money-cr-dr', '"17,464.00 Dr" behind the total', ending(['Grand Total', (t) => `${inr(t)} Dr`])),
  good('quantity-thousands', 'A rate of 60.0000 and a quantity of 300.000', { po: '009', rate: (n) => n.toFixed(4), qty: (n) => n.toFixed(3) }),
  bad('money-slash-price', 'Price 10% above the PO, amounts as 14,800/-', ['L5'], { po: '002', lines: linesOf('002', { price: 55000, qty: 2 }), money: (n) => `${whole(n)}/-` }),
  bad('money-slash-total', 'The total is ₹1,000 too high, amounts as 14,800/-', ['T3'], { money: (n) => `${whole(n)}/-`, ...ending(['Grand Total', (t) => `${whole(t + 1000)}/-`]), truth: { total: 18464 } }),
  bad('money-decimal-sum', 'A line does not add up, amounts with one decimal', ['L6'], { po: '002', lines: linesOf('002', { qty: 2, amount: 110000.5 }), money: (n) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) }),

  // What the total is called
  ...([['net-total', 'Net Total'], ['bill-amount', 'Bill Amount'], ['net-bill-amount', 'Net Bill Amount'], ['gross-amount', 'Gross Amount'], ['payable-amount', 'Payable Amount'], ['amount-to-pay', 'Amount to be paid'], ['final-amount', 'Final Amount'], ['invoice-amount', 'Invoice Amount (Rs.)'], ['value-incl', 'Invoice Value (incl. GST)'], ['amount-after-tax', 'Total Amount After Tax'], ['amount', 'Amount'], ['total-inr', 'TOTAL (INR)']] as const).map(([id, label]) => good(`total-${id}`, `The total is called "${label}"`, ending([label, all]))),
  good('total-net-before-tax', '"Net Amount" before the tax, "Grand Total" after it', { totals: (t, d) => [['Net Amount', d.money(t.goods)], ...taxRows(t, d), ['Grand Total', d.money(t.total)]] }),
  good('total-net-then-value', '"Net Amount" before the tax, "Invoice Value" after it', { totals: (t, d) => [['Net Amount', d.money(t.goods)], ...taxRows(t, d), ['Invoice Value', d.money(t.total)]] }),
  good('total-before-after', '"Amount before tax" and "Amount after tax"', { totals: (t, d) => [['Amount before Tax', d.money(t.goods)], ...taxRows(t, d), ['Amount after Tax', d.money(t.total)]] }),
  good('total-taxable-below', '"Total Taxable Value" under the total', ending(['Grand Total', all], ['Total Taxable Value', (_t, _x, g) => inr(g)])),
  good('total-packages-below', '"Total no. of packages: 3" under the total', ending(['Grand Total', all], ['Total no. of packages', () => '3'])),
  good('total-weight-below', '"Total weight 24.50 kg" under the total', ending(['Grand Total', all], ['Total weight', () => '24.50 kg'])),
  good('total-pcs-below', '"Total 8 pcs" under the total', ending(['Grand Total', all], ['Total', () => '8 pcs'])),
  good('total-same-row', 'The quantity and the total in one row', { totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Total Qty: 8   Total', d.money(t.total)]] }),
  good('total-quantity-behind', 'The quantity behind the total', { totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Total', d.money(t.total)]], notes: () => ['Total Quantity : 8.000   Total Weight : 24.5 Kgs   Total Boxes : 2'] }),

  // Tax
  good('tax-one-row-igst-total', 'Subtotal, tax and total in one row', { totals: (t, d) => [['Total', d.money(t.total)]], beside: (t, d) => [`Subtotal ${d.money(t.goods)}   IGST 18% ${d.money(t.tax)}`] }),
  good('tax-central-state', '"Central Tax" and "State Tax"', { po: '002', totals: (t, d) => [['Subtotal', d.money(t.goods)], ['Central Tax 9%', d.money(t.tax / 2)], ['State Tax 9%', d.money(t.tax / 2)], ['Grand Total', d.money(t.total)]] }),
  good('tax-plain', 'Only "Tax (18%)"', { totals: (t, d) => [['Subtotal', d.money(t.goods)], ['Tax (18%)', d.money(t.tax)], ['Total', d.money(t.total)]] }),
  good('tax-amount-again', '"Tax Amount" under IGST, the same amount again', { totals: (t, d) => [['Subtotal', d.money(t.goods)], ...taxRows(t, d), ['Tax Amount', d.money(t.tax)], ['Grand Total', d.money(t.total)]] }),
  good('tax-one-row-whole', 'CGST and SGST in one row, whole rupees', { po: '002', money: whole, totals: (t, d) => [['Subtotal', d.money(t.goods)], [`CGST 9% ${d.money(t.tax / 2)}`, `SGST 9% ${d.money(t.tax / 2)}`], ['Grand Total', d.money(t.total)]] }),
  bad('tax-one-row-wrong', 'CGST and SGST in one row, one of them too high', ['T2'], { po: '002', totals: (t, d) => [['Subtotal', d.money(t.goods)], [`CGST 9% ${d.money(t.tax / 2)}`, `SGST 9% ${d.money(t.tax / 2 + 9000)}`], ['Grand Total', d.money(t.total + 9000)]], truth: { total: 599000, tax: 99000 } }),
  bad('tax-integrated-high', '"Integrated Tax" at 28%', ['T2'], { totals: (t, d) => [['Subtotal', d.money(t.goods)], ['Integrated Tax @ 28%', d.money(4144)], ['Invoice Value', d.money(18944)]], truth: { total: 18944, tax: 4144 } }),

  // The amount to pay is not the total. None of these may be approved in full.
  bad('part-paid-dated', '"Advance received on 22 Dec 2026"', ['R5', 'T3'], ending(['Grand Total', all], ['Advance received on 22 Dec 2026', () => '5,000.00'])),
  bad('part-paid-short-date', '"Advance paid 22/12/26"', ['R5', 'T3'], ending(['Grand Total', all], ['Advance paid 22/12/26', () => '5,000.00'])),
  bad('part-paid-slash', '"Less: Advance" as 5,000/-', ['R5', 'T3'], { money: (n) => `${whole(n)}/-`, ...ending(['Grand Total', (t) => `${whole(t)}/-`], ['Less: Advance', () => '5,000/-']) }),
  bad('part-paid-balance', '"Less: Received" and "Balance"', ['R5', 'T3'], { ...ending(['Grand Total', all], ['Less: Received', () => '5,000.00'], ['Balance', (t) => inr(t - 5000)]), truth: { total: 12464 } }),
  bad('net-amount-lower', '"Net Amount" under the total, ₹5,000 lower', ['T3', 'R5'], { ...ending(['Grand Total', all], ['Net Amount', (t) => inr(t - 5000)]), truth: { total: 12464 } }),
  bad('to-be-paid-lower', '"Amount to be paid" under the total, ₹5,000 lower', ['T3', 'R5'], { ...ending(['Grand Total', all], ['Amount to be paid', (t) => inr(t - 5000)]), truth: { total: 12464 } }),
  bad('previous-balance', 'A previous balance is added to the total', ['T3'], { ...ending(['Grand Total', all], ['Previous balance', () => '5,000.00'], ['Total payable', (t) => inr(t + 5000)]), truth: { total: 22464 } }),
  bad('invoice-value-raised', '"Invoice Value" is ₹1,000 more than its parts', ['T3'], { ...ending(['Invoice Value', (t) => inr(t + 1000)]), truth: { total: 18464 } }),
  bad('no-total', 'No total at all', ['R2'], { totals: (t, d) => standardTotals(t, d).slice(0, -1), truth: { total: null } }),

  // Second round, written after the first was fixed
  good('2-dated', '"Invoice Dated 22/12/2026"', { head: 'left', meta: (d) => [[`Invoice No. ${d.number}`, ''], ['Invoice Dated 22/12/2026', ''], [`PO No. ${d.po[0]}`, '']] }),
  good('2-dt-beside-number', '"Invoice No. ... Dt. 22/12/26" and "PO No. ... Dt. 1/12/26"', { head: 'left', meta: (d) => [[`PO No. ${d.po[0]} Dt. 1/12/26`, ''], [`Invoice No. ${d.number} Dt. 22/12/26`, '']] }),
  good('2-challan-first', 'The challan with its date stands above the invoice', { head: 'left', meta: (d) => [['DC No. 4512 Dt. 20/12/26', ''], [`Invoice No. ${d.number}`, ''], ['Date 22 December, 2026', ''], [`PO No. ${d.po[0]}`, '']] }),
  good('2-date-slash-time', '"Date/Time"', dated('Date/Time:', '22-12-2026 / 14:35')),
  good('2-date-ordinal-month', 'Dec 22nd, 2026', dated('DATE', 'Dec 22nd, 2026')),
  good('2-date-order-row', '"Order Date" in the same row as the date', { head: 'row', meta: (d) => [['Order Date', '1-12-26'], ['Invoice No', d.number!], ['Date', '22-12-26'], ['PO No', d.po[0]]] }),
  good('2-before-after', '"Total Amount Before Tax", "Total Tax Amount", "Total Amount After Tax"', { totals: (t, d) => [['Total Amount Before Tax', d.money(t.goods)], ...taxRows(t, d), ['Total Tax Amount', d.money(t.tax)], ['Total Amount After Tax', d.money(t.total)]] }),
  good('2-figures', '"Total in figures"', ending(['Total in figures', all])),
  good('2-rounded', '"Round Off" and "Rounded Total"', { po: '013', totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Round Off (-)', '0.40'], ['Rounded Total', '30,302.00']], truth: { total: 30302 } }),
  good('2-saved', '"You saved 500.00" under the total', ending(['Grand Total', all], ['You saved', () => '500.00'])),
  good('2-net-weight', '"Net Weight 24.50 kg" under the total', ending(['Grand Total', all], ['Net Weight', () => '24.50 kg'])),
  good('2-due-remarks', 'Remarks with "due", "payable" and "balance"', { notes: () => ['Due within 30 days. Payable at Jaipur by 21/01/27.', 'Balance after 30 days attracts interest at 18%.', 'Cheque payable to the company only. Net amount is due in 30 days.'] }),
  good('2-copies', '"Total pages 2", "Total boxes: 2 nos"', { notes: () => ['Total pages 2', 'Total boxes: 2 nos'] }),
  good('2-hsn-summary', 'A tax summary with "Integrated Tax" and its own total', { extra: (t, d) => [['HSN/SAC', 'Taxable Value', 'Integrated Tax Rate', 'Amount', 'Total Tax Amount'], ['30065000', d.money(t.goods), '18%', d.money(t.tax), d.money(t.tax)], ['Total', d.money(t.goods), '', d.money(t.tax), d.money(t.tax)]] }),
  bad('2-lr-date-only', 'No invoice date, only "LR Date" and "Order Date"', ['R2'], { date: null, meta: (d) => [['Invoice No:', d.number!], ['LR Date:', '21/12/26'], ['Order Date:', '1/12/26'], ['PO No:', d.po[0]]] }),
  bad('2-po-dt-only', 'No invoice date, only "PO No. ... Dt."', ['R2'], { date: null, head: 'left', meta: (d) => [[`Invoice No. ${d.number}`, ''], [`PO No. ${d.po[0]} Dt. 1/12/26`, '']] }),
  ...([['adv-recd', 'Adv. recd.', false], ['less-adv', 'Less: Adv', false], ['token', 'Token amount paid', false], ['received-towards', 'Received towards advance', false], ['credit-note', 'Less: Credit note CN-12', false], ['cash', 'Cash received', false], ['prepaid', 'Prepaid', false],
    ['pending', 'Pending amount', true], ['outstanding', 'Outstanding', 'lower'], ['pay-now', 'To be paid now', 'lower'], ['remaining', 'Remaining', 'lower'], ['balance-to-pay', 'Balance to pay', true], ['net-to-pay', 'Net to pay', 'lower'], ['please-pay', 'Please pay', 'lower'], ['payable-now', 'Payable now', true]] as const).map(([id, label, rest]) =>
    bad(`2-${id}`, `"${label}" under the total`, ['R5', 'T3', 'T5'], { ...ending(['Grand Total', all], [label, (t) => inr(rest ? t - 5000 : 5000)]), ...(rest === true ? { truth: { total: 12464 } } : {}) })),
  good('2-ledger', "Tally's ledger balance under the total", ending(['Grand Total', all], ['Previous Balance', () => '45,000.00 Dr'], ['Current Balance', (t) => `${inr(t + 45000)} Dr`])),
  bad('2-ledger-credit', 'The ledger shows that ₹5,000 was paid before', ['T5'], ending(['Grand Total', all], ['Previous Balance', () => '5,000.00 Cr'], ['Current Balance', (t) => `${inr(t - 5000)} Dr`])),
  bad('2-too-many-digits', 'The total has one digit too many: 1,74,640/-', ['T3'], { ...ending(['Net Amount', () => '1,74,640/-']), truth: { total: 174640 } }),

  // Part payments in a sentence, and sentences that only look like one
  ...([['advance-of', 'Advance of Rs. 5,000.00 received on 1 Dec 2026.'], ['adv-recd', 'Adv. Rs. 5,000/- recd. vide NEFT'], ['received-as', 'Rs. 5,000/- received as advance'], ['balance', 'Balance payable Rs. 12,464.00'], ['net-payable', 'Less advance Rs. 5,000/-, net payable Rs. 12,464/-'], ['outstanding', 'Outstanding against this bill: Rs. 12,464.00'], ['still-due', 'Still to be paid: INR 12,464.00']] as const).map(([id, text]) =>
    bad(`3-${id}`, text, ['R5', 'T3', 'T5'], { notes: () => [text] })),
  ...([['cheque-charges', 'Cheque return charges Rs. 500.00 extra.'], ['deposit', 'Security deposit is not included. Credit limit Rs. 1,00,000.00'], ['late-fee', 'Late payment: Rs. 100.00 per day after the due date 21-01-27'], ['unloading', 'Freight to be paid by the buyer. Unloading 24.50 per box extra.'], ['advance-term', 'Advance to be paid for orders above Rs. 1,00,000.00'], ['interest', 'Interest is charged on outstanding amounts above Rs. 10,000.00'], ['ledger', 'Previous balance Rs. 45,000.00 is not part of this invoice'], ['no-advance', 'Advance received: Rs. 0.00']] as const).map(([id, text]) => good(`3-${id}`, text, { notes: () => [text] })),
  good('3-savings', '"Total savings", "Taxable Value" and "Total GST" under the total', ending(['Grand Total', all], ['Total savings', () => '740.00'], ['Taxable Value', (_t, _x, g) => inr(g)], ['Total GST', (_t, x) => inr(x)])),
])
