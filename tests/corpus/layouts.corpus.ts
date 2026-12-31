/** Good invoices in the many shapes vendors send. All of them should be approved. */
import { BUYER } from '../../src/config'
import { day, inWords, linesOf, standardTotals, taxRows, western } from './facts'
import { tally, zoho } from './looks'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Case['look']): Case => ({ id, say, look, expect: 'APPROVED' })

run('layouts', [
  // Plain ones first. If these fail, the drawing is wrong and not the reader.
  good('plain-laptops', 'Plain layout, two items', { po: '001' }),
  good('plain-item-codes', 'Plain layout with item codes', { po: '005', cols: 'sr,code,item,qty,unit,rate,amount' }),
  good('plain-paper', 'Plain layout, items sold in packs', { po: '009' }),
  good('plain-cans', 'Plain layout, items sold in cans', { po: '013' }),
  good('three-pos-column', 'Three POs, the number printed on each line', { po: ['015', '016', '017'], cols: 'po,item,qty,unit,rate,amount' }),
  good('three-pos-headings', 'Three POs, a heading above each group', { po: ['005', '006', '007'], cols: 'code,item,qty,unit,rate,amount', poHeadings: true }),

  // Accounting packages
  good('tally-full', 'Tally Prime standard print', tally({ po: '001', lines: linesOf('001') })),
  good('tally-other-state', 'Tally Prime, vendor in another state, no model numbers', tally({ po: '011', lines: linesOf('011') })),
  good('tally-serials', 'Tally Prime with serial numbers under the item', tally({ po: '015', lines: linesOf('015', { sub: ['S/N: DN24A0017, DN24A0018, DN24A0019'] }) })),
  good('zoho-books', 'Zoho Books standard template', zoho({ po: '016' })),
  good('zoho-books-no-model', 'Zoho Books, items without a model number', zoho({ po: '006' })),
  good('quickbooks', 'QuickBooks style: "Balance due" is the only total', { po: '019', money: western, cols: 'item,qty,rate,amount', heads: { item: 'ACTIVITY', qty: 'QTY', rate: 'RATE', amount: 'AMOUNT' }, title: 'INVOICE',
    meta: (d) => [['INVOICE #', d.number!], ['DATE', day(d.date)], ['P.O. NUMBER', d.po[0]]], totals: (t, d) => [['SUBTOTAL', d.money(t.goods)], ...taxRows(t, d), ['BALANCE DUE', `INR ${d.money(t.total)}`]] }),
  good('marketplace', 'Marketplace style: net amount, tax rate, tax amount and total on each line', { po: '020', cols: 'sr,item,rate,qty,taxable,gstp,gsta,gross', heads: { rate: 'Unit\nPrice', taxable: 'Net\nAmount', gstp: 'Tax\nRate', gsta: 'Tax\nAmount', gross: 'Total\nAmount' },
    meta: (d) => [['Invoice Number :', d.number!], ['Invoice Date :', day(d.date)], ['Purchase Order Number :', d.po[0]]], totals: (t, d) => [['TOTAL TAX:', d.money(t.tax)], ['TOTAL AMOUNT:', d.money(t.total)]] }),
  good('e-invoice', 'E-invoice with IRN, acknowledgement and e-way bill numbers above the invoice number', { po: '002', before: () => [],
    meta: (d) => [['IRN:', '8f2c41d09b7e4a6f8c31e5'], ['Ack No:', '112610036563310'], ['Ack Date:', '23 Dec 2026'], ['E-Way Bill No:', '331004567812'], ['Invoice No:', d.number!], ['Invoice Date:', day(d.date)], ['PO No:', d.po[0]]] }),

  // Columns
  good('hsn-column-model', 'HSN column after the item (item has a model number)', { po: '002', cols: 'sr,item,hsn,qty,unit,rate,amount' }),
  good('hsn-column-no-model', 'HSN column after the item (item has no model number)', { po: '010', cols: 'sr,item,hsn,qty,unit,rate,amount' }),
  good('hsn-column-first', 'HSN column before the item', { po: '010', cols: 'sr,hsn,item,qty,unit,rate,amount' }),
  good('gst-percent-column', 'GST % between the HSN and the quantity', { po: '012', cols: 'sr,item,hsn,gstp,qty,unit,rate,amount' }),
  good('gst-columns', 'Taxable value, GST % and GST amount on each line, line total with tax', { po: '012', cols: 'sr,item,qty,rate,taxable,gstp,gsta,gross' }),
  good('cgst-sgst-columns', 'CGST and SGST columns on each line', { po: '002', cols: 'item,qty,rate,taxable,cgstp,cgsta,sgstp,sgsta,gross', wide: true }),
  good('quantity-first', 'Quantity before the description, as in Word templates', { po: '012', cols: 'qty,item,rate,amount' }),
  good('rate-first', 'Rate before quantity', { po: '013', cols: 'sr,item,rate,qty,unit,amount' }),
  good('rate-first-unusual', 'Rate before quantity, under the headings "Unit Cost" and "Nos"', { po: '012', cols: 'item,rate,qty,amount', heads: { rate: 'Unit Cost', qty: 'Nos' } }),
  good('per-after-rate', 'The unit is printed after the rate as well ("per")', { po: '010', cols: 'sr,item,qtyunit,rate,per,amount' }),
  good('no-unit', 'No unit and no serial number', { po: '011', cols: 'item,qty,rate,amount' }),
  good('zero-discount-column', 'A discount column where every value is 0%', { po: '012', cols: 'sr,item,qty,unit,rate,disc,amount' }),
  good('two-row-heading', 'Headings on two rows ("Unit / Price", "Line / Total")', { po: '012', heads: { rate: 'Unit\nPrice', amount: 'Line\nTotal' } }),
  good('rupee-heading', 'Headings with the currency attached: "Rate(₹)", "Amount(₹)"', { po: '012', heads: { rate: 'Rate(₹)', amount: 'Amount(₹)' } }),
  good('short-headings', 'Short headings: "Qty.", "Amt."', { po: '012', heads: { item: 'Particulars', qty: 'Qty.', amount: 'Amt.' } }),
  good('unusual-headings', 'Unusual headings: "Item Name", "Nos", "Unit Cost", "Extended"', { po: '012', heads: { item: 'Item Name', qty: 'Nos', rate: 'Unit Cost', amount: 'Extended' } }),
  good('net-amount-heading', '"Net Amount" as the last heading', { po: '012', heads: { amount: 'Net Amount' } }),
  good('taxable-value-heading', '"Taxable Value" as the last heading', { po: '012', heads: { amount: 'Taxable Value' } }),

  // Text that wraps or sits around the numbers
  good('two-line-item-middle', 'Item name on two lines, numbers in between', { po: '001', cols: 'sr,item,hsn,qty,rate,amount', itemWidth: 105, valign: 'middle' }),
  good('two-line-item-top', 'Item name on two lines, numbers beside the first', { po: '011', cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70 }),
  good('two-line-item-bottom', 'Item name on two lines, numbers beside the second', { po: '011', cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70, valign: 'bottom' }),
  good('your-invoice', 'The invoice you reported: HSN, two-line names, no unit, "Account:", state code sentence', { po: '001', number: '26-27/0966', cols: 'sr,item,hsn,qty,rate,amount', itemWidth: 105, valign: 'middle',
    bank: (d) => ['*Payment', `Account: ${d.vendor.account}`, `IFSC: ${d.vendor.ifsc}`], notes: () => ['Both GST registrations are in Karnataka (state code 29).'] }),
  good('detail-under-item', 'Small print with two numbers under the item', { po: '004', lines: linesOf('004', { sub: ['Serial 100231 to 100234', 'Warranty 36 months'] }) }),

  // The page around the table
  good('labels-above-values', 'A row of labels with the values underneath', { po: '012', head: 'row', meta: (d) => [['Invoice Number', d.number!], ['Invoice Date', day(d.date)], ['Due Date', '21 Jan 2027'], ['PO Number', d.po[0]]] }),
  good('bank-beside-totals', 'Bank details printed to the left of the totals', { po: '011', bank: () => [], beside: (_t, d) => ['Bank: Test Bank', `A/c No: ${d.vendor.account}`, `IFSC: ${d.vendor.ifsc}`] }),
  good('terms-beside-totals', 'Numbered terms to the left of the totals', { po: '011', beside: () => ['1. Payment within 30 days', '2. Interest at 18% after 30 days', '3. Goods once sold are not returned'] }),
  good('vendor-at-the-end', 'Buyer first, the vendor only in the signature at the bottom', { po: '012', vendorLast: true }),
  good('buyer-gstin-first', 'Buyer block above everything, vendor after it', { po: '012', vendorLast: true, buyerTitle: 'To' }),
  good('two-pages', 'Table over two pages, heading repeated', { po: ['015', '016', '017'], cols: 'po,item,qty,unit,rate,amount', breakAfter: 2 }),
  good('two-pages-carried', 'Two pages with "Carried forward" and "Brought forward"', { po: ['015', '016', '017'], cols: 'po,item,qty,unit,rate,amount', breakAfter: 2, carried: true }),
  good('terms-page', 'A second page with terms and conditions', { po: '012', page2: () => ['*Terms and conditions', '1. Total liability is limited to the value of this invoice.', '2. Late payment attracts charges of 2% per month.', '3. Tax invoice disputes must be raised within 7 days.', '4. Delivery is complete on signature of the challan.'] }),
  good('landscape', 'Landscape page', { po: '007', wide: true, cols: 'sr,code,item,hsn,qty,unit,rate,amount' }),
  good('small-print', 'Very small type', { po: '012', scale: 0.72 }),
  good('words-placed-one-by-one', 'PDF that places every word separately', { po: '011', runs: 'words' }),
  good('letters-placed-one-by-one', 'PDF that places every letter separately', { po: '012', runs: 'letters' }),
  good('dark-heading', 'White text on a dark heading', { po: '012', darkHead: true }),
  good('written-as-sentence', 'The header is a sentence instead of labels', { po: '012', head: 'left', meta: (d) => [[`Invoice no. ${d.number} dated ${day(d.date)} against your purchase order ${d.po[0]}.`, '']] }),
  good('amount-in-words', 'Amount in words, "E. & O.E." and a signature line', { po: '012', notes: (t) => [`Amount in words: Rupees ${inWords(t.total)} Only`, 'E. & O.E.', 'Authorised signatory'] }),
  good('ship-to-other-address', 'Separate "Ship to" with the same company', { po: '012', buyerRows: [BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`, '*Ship to', BUYER.name, 'Warehouse 4, Hosur Road, Bengaluru 560068'] }),
  good('totals-with-rupee-sign', 'A rupee sign in front of every amount', { po: '012', money: (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, totals: standardTotals }),
])
