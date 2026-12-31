/** One plain layout, with a single field written in a different way each time. All are good invoices. */
import { day, inr, linesOf, standardMeta, standardTotals, taxRows, western, type Look } from './facts'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Partial<Look>): Case => ({ id, say, look: { po: '012', ...look }, expect: 'APPROVED' })
/** Replace one line of the header, by its position: 0 number, 1 date, 2 PO. */
const header = (at: 0 | 1 | 2, label: string, value: string): Look['meta'] => (d) => standardMeta(d).map((m, i) => (i === at ? [label, value] : m))
const bank = (...rows: string[]): Look['bank'] => (d) => ['*Bank details', ...rows.map((r) => r.replace('ACC', d.vendor.account).replace('IFS_', d.vendor.ifsc))]
const plain = (n: number) => String(n)

run('fields', [
  // Dates. The invoice is always dated 22 December 2026.
  good('date-short-year', 'Date as 22-Dec-26', { meta: header(1, 'Invoice Date:', '22-Dec-26') }),
  good('date-short-numbers', 'Date as 22/12/26', { meta: header(1, 'Invoice Date:', '22/12/26') }),
  good('date-month-first', 'Date as December 22, 2026', { meta: header(1, 'Invoice Date:', 'December 22, 2026') }),
  good('date-ordinal', 'Date as 22nd December 2026', { meta: header(1, 'Invoice Date:', '22nd December 2026') }),
  good('date-year-first', 'Date as 2026/12/22', { meta: header(1, 'Invoice Date:', '2026/12/22') }),
  good('date-spaced', 'Date as 22 / 12 / 2026', { meta: header(1, 'Invoice Date:', '22 / 12 / 2026') }),
  good('date-label-dt', 'Labelled "Dt."', { meta: header(1, 'Dt.', '22 Dec 2026') }),
  good('date-issue', 'Labelled "Date of issue"', { meta: header(1, 'Date of issue:', '22 Dec 2026') }),
  good('date-beside-number', 'Number and date share a row, and the number looks like a date', { number: '26-27/0966', head: 'left', meta: (d) => [[`Invoice No: ${d.number}   Date: ${day(d.date)}`, ''], ['PO No:', d.po[0]]] }),
  good('date-supply-first', 'A supply date printed above the invoice date', { meta: (d) => [['Invoice No:', d.number!], ['Date of supply:', '20 Dec 2026'], ['Date:', day(d.date)], ['PO No:', d.po[0]]] }),
  good('date-po-first', 'The PO date printed above the invoice date', { meta: (d) => [['Invoice No:', d.number!], ['PO No:', d.po[0]], ['PO Date:', '25 Nov 2026'], ['Date:', day(d.date)]] }),

  // Invoice numbers
  good('number-year-prefix', 'Number as 26-27/0966', { number: '26-27/0966' }),
  good('number-slashes', 'Number as ASP/26-27/0101', { number: 'ASP/26-27/0101' }),
  good('number-digits', 'Number as 2031', { number: '2031' }),
  good('number-two-characters', 'A very short number: 47', { number: '47' }),
  good('number-with-space', 'Number as ASP 2031', { number: 'ASP 2031' }),
  good('number-label-invoice', 'Labelled only "Invoice:"', { meta: (d) => [['Invoice:', d.number!], ...standardMeta(d).slice(1)] }),
  good('number-label-document', 'Labelled "Document No."', { meta: (d) => [['Document No.', d.number!], ...standardMeta(d).slice(1)] }),
  good('number-label-serial', 'Labelled "Invoice Serial No."', { meta: (d) => [['Invoice Serial No.', d.number!], ...standardMeta(d).slice(1)] }),
  good('number-label-tax-invoice', 'Labelled "Tax Invoice #"', { meta: (d) => [['Tax Invoice #', d.number!], ...standardMeta(d).slice(1)] }),
  good('number-after-eway', 'E-way bill number above the invoice number', { meta: (d) => [['E-Way Bill No:', '331004567812'], ...standardMeta(d)] }),

  // PO numbers. All mean PO-2026-012.
  good('po-slashes', 'PO/2026/012', { meta: header(2, 'PO No:', 'PO/2026/012') }),
  good('po-spaces', 'PO 2026 012', { meta: header(2, 'PO No:', 'PO 2026 012') }),
  good('po-joined', 'PO2026012', { meta: header(2, 'PO No:', 'PO2026012') }),
  good('po-hash', 'PO#2026-012', { meta: header(2, 'Ref:', 'PO#2026-012') }),
  good('po-without-prefix', 'P.O. No: 2026-012', { meta: header(2, 'P.O. No:', '2026-012') }),
  { ...good('po-short', 'PO No: 012', { meta: header(2, 'PO No:', '012') }), policy: true },
  good('po-buyers-order', '"Buyer\'s Order No." above the number', { head: 'grid', meta: (d) => [['Invoice No.', d.number!], ['Dated', day(d.date)], ["Buyer's Order No.", d.po[0]], ['Dated', '25 Nov 2026']] }),
  good('po-other-mentioned', 'A remark mentions an older, unrelated PO', { po: '001', notes: () => ['Replaces the goods returned against PO-2026-002 in October.'] }),
  good('po-closed-mentioned', 'A remark mentions a PO that is already closed', { po: '015', notes: () => ['Your last order PO-2026-018 was delivered in full. Thank you.'] }),

  // Amounts
  good('money-no-paise', 'Whole rupees: 14,800', { money: (n) => n.toLocaleString('en-IN', { maximumFractionDigits: 0 }) }),
  good('money-slash-dash', 'Amounts as 14,800/-', { money: (n) => `${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}/-` }),
  good('money-rs', 'Amounts as Rs. 14,800.00', { money: (n) => `Rs. ${inr(n)}` }),
  good('money-western', 'Western commas: 500,000.00', { po: '002', money: western }),
  good('money-no-commas', 'No commas: 500000.00', { po: '002', money: (n) => n.toFixed(2) }),
  good('money-one-decimal', 'One decimal: 30,302.4', { po: '013', money: (n) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) }),
  good('rate-four-decimals', 'Rate with four decimals: 1850.0000', { rate: (n) => n.toFixed(4) }),
  good('quantity-decimals', 'Quantity as 8.00', { qty: (n) => n.toFixed(2) }),
  good('quantity-three-decimals', 'Quantity as 8.000', { qty: (n) => n.toFixed(3) }),
  good('round-off', 'A round-off row', { po: '013', totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Round off', '-0.40'], ['Grand Total', d.money(Math.floor(t.total))]], truth: { total: 30302 } }),
  good('tax-in-one-row', 'CGST and SGST in the same row', { po: '002', totals: (t, d) => [['Subtotal', d.money(t.goods)], [`CGST 9% ${d.money(t.tax / 2)}`, `SGST 9% ${d.money(t.tax / 2)}`], ['Grand Total', d.money(t.total)]] }),
  good('tax-with-base', 'The tax row also shows the amount it is worked out on', { totals: (t, d) => [['Subtotal', d.money(t.goods)], [`IGST @ 18% on ${d.money(t.goods)}`, d.money(t.tax)], ['Grand Total', d.money(t.total)]] }),
  good('tax-total-row', '"Total GST" under CGST and SGST', { po: '002', totals: (t, d) => [['Subtotal', d.money(t.goods)], ...taxRows(t, d), ['Total GST', d.money(t.tax)], ['Grand Total', d.money(t.total)]] }),
  good('tax-ledger-names', '"Output CGST" and "Output SGST"', { po: '002', totals: (t, d) => [['Subtotal', d.money(t.goods)], ...taxRows(t, d).map(([a, b]): [string, string] => [`Output ${a}`, b]), ['Grand Total', d.money(t.total)]] }),
  good('tax-integrated-spelled', '"Integrated Tax" spelled out', { totals: (t, d) => [['Subtotal', d.money(t.goods)], ['Integrated Tax @ 18%', d.money(t.tax)], ['Grand Total', d.money(t.total)]] }),
  good('tax-inside', 'Prices include GST and the invoice says so', { lines: linesOf('012', (l) => ({ price: Math.round(l.price * 118) / 100 })), notes: () => ['All prices include GST.'],
    totals: (t, d) => [['Total Amount', d.money(t.goods)], ['Includes GST 18%', d.money(2664)]], truth: { total: 17464, tax: 2664 } }),
  ...(['Invoice Total', 'Total Invoice Value', 'Net Amount Payable', 'Amount Due', 'Invoice Value', 'Net Amount', 'Total Rs.'] as const).map((label) =>
    good(`total-${label.toLowerCase().replace(/\W+/g, '-').replace(/-$/, '')}`, `The total is called "${label}"`, { totals: (t, d) => [...standardTotals(t, d).slice(0, -1), [label, d.money(t.total)]] })),
  good('total-then-quantity', '"Total quantity" after the total', { totals: (t, d) => [...standardTotals(t, d), ['Total quantity', '8']] }),
  good('total-paid-zero', '"Amount paid 0.00" and "Balance due" after the total', { totals: (t, d) => [...standardTotals(t, d), ['Amount paid', '0.00'], ['Balance due', d.money(t.total)]] }),

  // Bank details. The account is always the right one.
  good('bank-account-colon', '"Account:"', { bank: bank('Account: ACC', 'IFSC: IFS_') }),
  good('bank-ac-colon', '"A/c:"', { bank: bank('A/c: ACC', 'IFSC: IFS_') }),
  good('bank-acct', '"Acct No."', { bank: bank('Acct No. ACC', 'IFSC: IFS_') }),
  good('bank-ifs-code', '"IFS Code" with the branch in between', { bank: bank('A/c No. : ACC', 'Branch & IFS Code : Hosur Road & IFS_') }),
  good('bank-spaced', 'Account number in groups of four', { bank: (d) => ['*Bank details', `Account No: ${d.vendor.account.replace(/(\d{4})(?=\d)/g, '$1 ')}`, `IFSC: ${d.vendor.ifsc}`] }),
  good('bank-one-row', 'Account and IFSC in one row', { bank: bank('Bank: Test Bank, Account No: ACC, IFSC: IFS_') }),

  // Units
  ...(['Nos.', 'No.s', 'NOS', 'Piece', 'Pc(s)', 'Units'] as const).map((unit) => good(`unit-${unit.toLowerCase().replace(/\W+/g, '')}${unit === 'NOS' ? '-capitals' : unit === 'No.s' ? '-dotted' : ''}`, `Unit printed as "${unit}"`, { lines: linesOf('012', { unit }) })),
  good('unit-joined', 'Quantity and unit as one word: 8Nos', { cols: 'sr,item,qtyunit,rate,amount', lines: linesOf('012', { unit: '' }), qty: (n) => `${plain(n)}Nos` }),
])
