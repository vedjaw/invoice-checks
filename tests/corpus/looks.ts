/** Styles that several cases share: Tally, Zoho Books and tax invoices with GST columns. */
import { BUYER } from '../../src/config'
import { day, inWords, taxRows, type Look } from './facts'
import type { Doc } from './sheet'

export const BUYER_ROWS = [BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`]
const dashed = (d: Doc) => day(d.date).replace(/ /g, '-')

/** Tally Prime's standard print: boxed header, "per" after the rate, tax rows inside the table, a tax summary by HSN, "Branch & IFS Code". */
export const tally = (look: Look): Look => ({
  title: 'Tax Invoice', head: 'grid', buyerTitle: 'Buyer (Bill to)', cols: 'sr,item,hsn,qtyunit,rate,per,amount',
  heads: { sr: 'Sl', item: 'Description of Goods', hsn: 'HSN/SAC' },
  vendorRows: (d) => [d.vendor.address, `GSTIN/UIN: ${d.vendor.gstin}`, `State Name : ${d.vendor.address.split(', ').at(-1)}, Code : ${d.vendor.gstin.slice(0, 2)}`],
  buyerRows: [BUYER.name, '7 Example Road, Bengaluru', `GSTIN/UIN : ${BUYER.gstin}`, 'State Name : Karnataka, Code : 29'],
  meta: (d) => [['Invoice No.', d.number!], ['Dated', dashed(d)], ['Delivery Note', 'DN-118'], ['Mode/Terms of Payment', '30 Days'], ["Buyer's Order No.", d.po[0]], ['Dated', '1-Dec-2026'], ['Dispatched through', 'Road'], ['Destination', 'Bengaluru']],
  lines: undefined,
  inTable: (t, d) => taxRows(t, d).map(([a, b]) => [a.split(' ')[0], b]),
  totals: (t, d) => [['Total', `₹ ${d.money(t.total)}`]],
  notes: (t) => ['Amount Chargeable (in words)', `*INR ${inWords(t.total)} Only`],
  extra: (t, d) => [
    ['HSN/SAC', 'Taxable Value', 'Rate', 'Tax Amount', 'Total Tax'],
    [d.lines[0].hsn!, d.money(t.goods), `${d.taxRate}%`, d.money(t.tax), d.money(t.tax)],
    ['Total', d.money(t.goods), '', d.money(t.tax), d.money(t.tax)],
  ],
  bank: (d) => [`Tax Amount (in words) : INR ${inWords(1000)} Only`, "*Company's Bank Details", 'Bank Name : Test Bank', `A/c No. : ${d.vendor.account}`, `Branch & IFS Code : Koramangala & ${d.vendor.ifsc}`, 'This is a Computer Generated Invoice'],
  ...look,
})

/** Zoho Books' standard template: balance due at the top, "Item & Description", "Sub Total". */
export const zoho = (look: Look): Look => ({
  title: 'TAX INVOICE', head: 'left', buyerTitle: 'Bill To', cols: 'sr,item,hsn,qty,rate,gstp,amount', heads: { sr: '#', item: 'Item & Description', gstp: 'IGST' },
  meta: (d) => [['Balance Due', `₹${d.money(d.truth.total!)}`], ['Invoice#', d.number!], ['Invoice Date :', day(d.date)], ['Terms :', 'Due on Receipt'], ['Due Date :', day(d.date)], ['P.O.# :', d.po[0]]],
  totals: (t, d) => [['Sub Total', d.money(t.goods)], ...taxRows(t, d).map(([a, b]): [string, string] => [a.replace(/(\w+) (\d+%)/, '$1 ($2)'), b]), ['Total', `₹${d.money(t.total)}`], ['Balance Due', `₹${d.money(t.total)}`]],
  notes: (t) => ['Total In Words', `Indian Rupee ${inWords(t.total)} Only`, 'Thanks for your business.'],
  ...look,
})
