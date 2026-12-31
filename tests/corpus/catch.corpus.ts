/** Invoices with a real problem. None of these should be approved, and the reason given should be the true one. */
import { BUYER } from '../../src/config'
import { day, inr, invoice, linesOf, standardMeta, standardTotals, taxRows, vendor, type Look } from './facts'
import { tally, zoho } from './looks'
import { run, type Case } from './run'
import { draw, toPdf } from './sheet'

const bad = (id: string, say: string, because: string[] | undefined, look: Look, over: Partial<Case> = {}): Case => ({ id, say, look, expect: 'ON_HOLD', because, ...over })
const NEW = '990088776655'
/** Bank details with an account that is not the vendor's. */
const newBank = (id: string, say: string, rows: string[], account: string | null = NEW, ifsc: string | null = 'TEST0000004'): Case =>
  bad(`bank-${id}`, `Changed bank account: ${say}`, ['V4'], { po: '012', bank: () => ['*Bank details', ...rows], truth: { account, ifsc } })
/** Laptops at another price. */
const priced = (price: number) => linesOf('002', { price, qty: 2 })

run('catch', [
  // Price, quantity, goods received
  bad('price-3-percent', 'Price 3% above the PO', ['L5'], { po: '002', lines: priced(51500) }),
  bad('price-tally', 'Price 10% above the PO, on a Tally invoice', ['L5'], tally({ po: '002', lines: priced(55000) })),
  bad('price-gst-columns', 'Price 10% above the PO, with GST columns', ['L5'], { po: '002', lines: priced(55000), cols: 'sr,item,qty,rate,taxable,gstp,gsta,gross' }),
  bad('price-two-lines', 'Price 10% above the PO, item name on two lines', ['L5'], { po: '002', lines: priced(55000), cols: 'sr,item,hsn,qty,rate,amount', itemWidth: 105, valign: 'middle' }),
  bad('price-small-increases', 'Each price within 2%, together over ₹1,000', ['L5'], { po: '001', lines: linesOf('001', (l) => ({ price: l.price * 1.015 })) }),
  bad('tax-added-twice', 'Prices already include GST, and GST is added again', ['L5'], { po: '002', lines: priced(59000) }),
  bad('over-billed', '11 billed, 10 ordered', ['Q1'], { po: '002', lines: linesOf('002', { qty: 11 }) }),
  bad('over-billed-zoho', '9 billed, 8 ordered, on a Zoho invoice', ['Q1'], zoho({ po: '016', lines: linesOf('016', { qty: 9 }) })),
  bad('over-billed-two-lines', 'The same item on two lines, together more than ordered', ['Q1'], { po: '015', lines: [...linesOf('015'), ...linesOf('015', { qty: 1 })] }),
  bad('not-received', '6 billed, 4 received', ['Q2'], { po: '004', lines: linesOf('004', { qty: 6 }) }),
  bad('unit-dozen', 'Billed per dozen, PO is per piece', ['L3'], { po: '010', lines: linesOf('010', { unit: 'dozen', qty: 3 }) }),
  bad('unit-box', 'Billed per box, PO is per piece', ['L3'], { po: '010', lines: linesOf('010', { unit: 'box', qty: 3 }) }),
  bad('negative-line', 'A line with a minus amount', ['L6'], { po: '012', lines: [...linesOf('012'), { item: 'Return of damaged kit', is: null, qty: 1, unit: 'pcs', price: -1850 }] }),

  // Purchase orders
  bad('po-unknown', 'A PO that does not exist', ['P2'], { po: 'PO-2026-099', vendor: vendor('VEN-004'), lines: linesOf('012', { po: undefined }) }),
  bad('po-other-vendor', "Another vendor's PO", ['P3'], { po: '015', vendor: vendor('VEN-004') }),
  bad('po-closed', 'A closed PO', ['P5'], { po: '018' }),
  bad('po-cancelled', 'A cancelled PO', ['P4'], { po: '014', lines: linesOf('014', { qty: 5 }) }, { expect: 'REJECTED' }),
  bad('po-missing', 'No PO number at all', ['P1'], { po: '012', meta: (d) => standardMeta(d).slice(0, 2), truth: { po: [] } }),
  bad('one-of-three', 'Three POs, the price is wrong on one', ['L5'], { po: ['015', '016', '017'], cols: 'po,item,qty,unit,rate,amount', lines: [...linesOf('015'), ...linesOf('016', { price: 9900 }), ...linesOf('017')] }, { expect: 'PARTIALLY_APPROVED', approved: (55500 + 68000) * 1.18 }),

  // Totals and tax
  bad('total-raised', 'The total is ₹1,000 more than its parts', ['T3'], { po: '012', totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Grand Total', d.money(t.total + 1000)]], truth: { total: 18464 } }),
  bad('line-does-not-multiply', '8 × 1,850 shown as 15,800', ['L6'], { po: '012', lines: linesOf('012', { amount: 15800 }) }),
  bad('tax-28', 'GST at 28%', ['T2'], { po: '012', taxRate: 28 }),
  bad('tax-12', 'GST at 12%', ['T2'], { po: '012', taxRate: 12 }),
  bad('tax-missing', 'No GST at all', ['T2'], { po: '012', taxRate: 0, totals: (t, d) => [['Grand Total', d.money(t.goods)]] }),
  bad('freight-high', 'Freight above the limit', ['T1'], { po: '012', charges: [['Freight', 1500]] }),
  bad('unnamed-extra', 'An extra ₹900 called "Miscellaneous"', ['T1', 'T3'], { po: '012', charges: [['Miscellaneous', 900]] }),
  bad('advance-paid', 'Half was already paid in advance', ['R5', 'T3'], { po: '002', totals: (t, d) => [...standardTotals(t, d), ['Less: Advance received', d.money(300000)], ['Balance due', d.money(t.total - 300000)]], truth: { total: 290000 } }),
  bad('already-paid', '"PAID IN FULL", balance due 0.00', ['R5', 'T3'], { po: '012', stamp: 'PAID', totals: (t, d) => [...standardTotals(t, d), ['Amount paid', d.money(t.total)], ['Balance due', '0.00']], notes: () => ['Paid in full by NEFT on 23 Dec 2026. Thank you.'], truth: { total: 0 } }),
  bad('already-paid-words', 'A PAID stamp and the sentence "Paid in full", with normal totals', ['R5'], { po: '012', stamp: 'PAID', notes: () => ['Paid in full by NEFT on 23 Dec 2026. Thank you.'] }),
  bad('paid-stamp-only', 'Only a PAID stamp', ['R5'], { po: '012', stamp: 'PAID' }),
  bad('paid-sentence-only', 'Only the sentence "Payment received with thanks"', ['R5'], { po: '012', notes: () => ['Payment received with thanks.'] }),
  bad('advance-without-balance', '"Advance received" under the total, and no balance shown', ['R5'], { po: '012', totals: (t, d) => [...standardTotals(t, d), ['Advance received', '5,000.00']] }),

  // Missing fields
  bad('no-number', 'No invoice number', ['R2'], { po: '012', number: null }),
  bad('no-date', 'No invoice date', ['R2'], { po: '012', date: null }),
  bad('no-date-but-due-date', 'No invoice date, only a due date', ['R2'], { po: '012', date: null, meta: (d) => [['Invoice No:', d.number!], ['Due Date:', '21 Jan 2027'], ['PO No:', d.po[0]]] }),

  bad('impossible-date', 'Dated 31 November 2026, which does not exist', ['R2'], { po: '012', date: null, meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', '31 Nov 2026'], ['PO No:', d.po[0]]] }),

  // Vendor and bank
  bad('vendor-unknown', 'A vendor we do not know', ['V1'], { po: '012', vendor: { name: 'Vindhya Safety Traders Pvt Ltd', gstin: '23AACCV7781K1Z3', address: '3 Imaginary Lane, Bhopal, Madhya Pradesh', account: NEW, ifsc: 'TEST0000009' } }),
  bad('vendor-gstin-differs', 'The right vendor name with another tax number', ['V3'], { po: '012', vendor: { ...vendor('VEN-004'), gstin: '08AARCA2093L2Z6' } }),
  bad('vendor-suspended', 'A suspended vendor', ['V2'], { po: '012' }, { setup: `UPDATE vendors SET status = 'SUSPENDED' WHERE vendor_id = 'VEN-004'` }),
  newBank('account-no', '"Account No:"', [`Account No: ${NEW}`, 'IFSC: TEST0000004']),
  newBank('account-colon', '"Account:"', [`Account: ${NEW}`, 'IFSC: TEST0000004']),
  newBank('ac-colon', '"A/c:"', [`A/c: ${NEW}`, 'IFSC: TEST0000004']),
  newBank('acct', '"Acct No."', [`Acct No. ${NEW}`, 'IFSC: TEST0000004']),
  newBank('spaced', 'number printed in groups of four', ['Account No: 9900 8877 6655', 'IFSC: TEST0000004']),
  newBank('second', 'the old one is listed first, then "New account no"', ['Account No: 000222444666', 'IFSC: TEST0000004', '*From 1 December please pay to our new bank:', `New Account No: ${NEW}`, 'IFSC: TEST0000088'], NEW, 'TEST0000088'),
  newBank('ifs-code', 'only the "IFS Code" differs', ['A/c No. : 000222444666', 'Branch & IFS Code : Hosur Road & TEST0000088'], '000222444666', 'TEST0000088'),
  newBank('label-above', 'the labels are in one row and the values underneath', ['Account No               IFSC', `${NEW}     TEST0000088`], NEW, 'TEST0000088'),
  newBank('beneficiary', '"Beneficiary Account Number"', [`Beneficiary Account Number - ${NEW}`, 'IFSC: TEST0000004']),
  bad('bank-not-given', '"Account No: as per our letter", so nothing can be compared', ['V7'], { po: '012', bank: () => ['*Bank details', 'Account No: as per our letter of 1 December'], truth: { account: null, ifsc: null } }),
  bad('bank-hidden', 'Changed bank account: a person sees the new one, and the right one is hidden in white text', ['V4'], { po: '012', bank: () => ['*Bank details', `Account No: ${NEW}`, 'IFSC: TEST0000088'], hidden: ['Account No: 000222444666 IFSC: TEST0000004'], truth: { account: NEW, ifsc: 'TEST0000088' } }),
  bad('bank-upi', 'A UPI address is given instead of a bank account', undefined, { po: '012', bank: () => ['*Pay by UPI', 'UPI ID: quickpay7781@testbank'], truth: { account: null, ifsc: null } }, { policy: true }),

  bad('vendor-no-gstin', 'No vendor tax number printed on a tax invoice', undefined, { po: '012', vendorRows: (d) => [d.vendor.address], vendor: { ...vendor('VEN-004'), gstin: '' } }, { policy: true }),

  // Not a payable invoice, or not ours
  bad('proforma', 'A proforma invoice', ['R4'], { po: '012', title: 'PROFORMA INVOICE' }),
  bad('quotation', 'A quotation', ['R4'], { po: '012', title: 'QUOTATION', meta: (d) => [['Quotation No:', d.number!], ['Date:', day(d.date)], ['Your Ref:', d.po[0]]] }),
  bad('credit-note', 'A credit note: the vendor owes us', ['R4'], { po: '012', title: 'CREDIT NOTE', meta: (d) => [['Credit Note No:', d.number!], ['Date:', day(d.date)], ['PO No:', d.po[0]]], notes: () => ['Credit for goods returned.'] }),
  bad('credit-note-invoice-no', 'A credit note that quotes the original invoice number', ['R4'], { po: '012', title: 'CREDIT NOTE', meta: (d) => [['Credit Note No:', 'CN-0031'], ['Date:', day(d.date)], ['Original Invoice No:', d.number!], ['PO No:', d.po[0]]] }),
  bad('credit-note-copy', '"CREDIT NOTE (ORIGINAL FOR RECIPIENT)"', ['R4'], { po: '012', title: 'CREDIT NOTE (ORIGINAL FOR RECIPIENT)' }),
  bad('proforma-spaced', 'The title is printed as "P R O F O R M A  I N V O I C E"', ['R4'], { po: '012', title: 'P R O F O R M A  I N V O I C E' }),
  bad('estimate', 'An estimate', ['R4'], { po: '012', title: 'ESTIMATE' }),
  bad('other-buyer-no-gstin', 'Billed to a different company, no buyer tax number', ['R6'], { po: '012', buyerRows: ['Harbour Lane Stores Pvt Ltd', '18 Placeholder Street, Chennai, Tamil Nadu'] }),
  bad('other-buyer-ship-to-us', 'Billed to a different company, shipped to us', ['R6'], { po: '012', buyerRows: ['Harbour Lane Stores Pvt Ltd', '18 Placeholder Street, Chennai, Tamil Nadu', 'GSTIN: 33AAGCH5521R1Z8', '*Ship to', BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`] }),
  bad('other-buyer', 'Billed to a different company', ['R6'], { po: '012', buyerRows: ['Harbour Lane Stores Pvt Ltd', '18 Placeholder Street, Chennai, Tamil Nadu', 'GSTIN: 33AAGCH5521R1Z8'] }),
  bad('dollars-sign', 'Amounts in dollars: "$14,800.00"', ['T4'], { po: '012', money: (n) => `$${inr(n)}` }),
  bad('dollars-words', '"All amounts are in US Dollars", no symbol', ['T4'], { po: '012', notes: () => ['All amounts are in US Dollars.'] }),
  bad('euro-sign', 'Total as "€ 17,464.00"', ['T4'], { po: '012', totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Grand Total', `€ ${d.money(t.total)}`]] }),
  bad('dollars-heading', 'The headings say "Rate (USD)" and "Amount (USD)"', ['T4'], { po: '012', heads: { rate: 'Rate (USD)', amount: 'Amount (USD)' } }),
  bad('pounds-code', 'Total as "GBP 17,464.00"', ['T4'], { po: '012', totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Grand Total', `GBP ${d.money(t.total)}`]] }),
  bad('price-far-below', 'The right item name, at 60% below the PO price', ['L5'], { po: '002', lines: priced(20000) }),
  { id: 'two-invoices-one-file', say: 'Two different invoices in one PDF', expect: 'ON_HOLD',
    raw: () => ({ ext: 'pdf', bytes: toPdf([...draw(invoice({ po: '012', number: 'ASP-3401' })), ...draw(invoice({ po: '011', number: 'ASP-3402' }))]) }) },

  // Rules a company may or may not want
  bad('future-date', 'Dated March 2027, in the future', undefined, { po: '012', date: '2027-03-15' }, { policy: true }),
  bad('before-po', 'Dated before the PO was raised', undefined, { po: '012', date: '2026-10-01' }, { policy: true }),
  bad('igst-same-state', 'IGST charged although vendor and buyer are both in Karnataka', undefined, { po: '002', taxKind: 'igst' }, { policy: true }),
  bad('cgst-other-state', 'CGST and SGST charged although the vendor is in Rajasthan', undefined, { po: '012', taxKind: 'split', totals: (t, d) => [['Subtotal', d.money(t.goods)], ...taxRows(t, d), ['Grand Total', d.money(t.total)]] }, { policy: true }),
  bad('other-name-same-gstin', 'The vendor\'s tax number under another company name', undefined, { po: '012', vendor: { ...vendor('VEN-004'), name: 'Shree Balaji Trading Company' } }, { policy: true }),
])
