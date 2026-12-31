/** Good invoices with wording that comes close to a problem: a credit note is only mentioned, "paid in full" is only a condition. All should be approved. */
import { BUYER } from '../../src/config'
import { linesOf, standardMeta, standardTotals, type Look } from './facts'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Partial<Look>): Case => ({ id, say, look: { po: '012', ...look }, expect: 'APPROVED' })
const remark = (id: string, ...rows: string[]) => good(id, `Remark: "${rows.join(' / ')}"`, { notes: () => rows })
const OTHER = ['Harbour Lane Stores Pvt Ltd', '18 Placeholder Street, Chennai, Tamil Nadu', 'GSTIN: 33AAGCH5521R1Z8']
const US = [BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`]

run('near-misses', [
  remark('until-paid', 'The goods remain our property until', 'paid in full.'),
  remark('if-paid', 'No interest applies if fully paid within 30 days.'),
  remark('must-be-paid', 'This invoice must be paid in full by 21 Jan 2027.'),
  remark('freight-paid', 'Freight paid by us. To pay: nil.'),
  remark('late-payment', 'Interest of 2% applies to payment received after the due date.'),
  good('freight-paid-cell', 'The header has "Freight" with "PAID" under it', { head: 'grid', meta: (d) => [...standardMeta(d), ['Freight', 'PAID']] }),
  good('nothing-paid', '"Amount paid 0.00" and the full balance due', { totals: (t, d) => [...standardTotals(t, d), ['Amount paid', '0.00'], ['Balance due', d.money(t.total)]] }),
  remark('advance-term', '50% advance required for orders over 1,00,000.00'),
  remark('credit-note-mentioned', 'A credit note will be issued for returned goods.'),
  remark('quotation-mentioned', 'Prices as per our quotation Q-118 dated 20 Nov 2026.'),
  remark('payee-cheque', 'Please pay by A/c payee cheque only.'),
  remark('prices-in-inr', 'All prices are in INR. No foreign exchange applies.'),
  remark('bank-charges', 'Bank charges are on your account. Our bank account has not changed.'),
  good('proforma-reference', 'The proforma number is printed above the invoice number', { meta: (d) => [['Proforma Invoice No:', 'PI-0033'], ...standardMeta(d)] }),
  good('quotation-reference', 'A quotation number among the header fields', { meta: (d) => [...standardMeta(d), ['Quotation No:', 'Q-118']] }),
  good('customer-account', 'Our customer number is called "Customer Account No"', { meta: (d) => [...standardMeta(d), ['Customer Account No:', '4451']] }),
  good('title-with-copy', '"TAX INVOICE (ORIGINAL FOR RECIPIENT)"', { title: 'TAX INVOICE (ORIGINAL FOR RECIPIENT)' }),
  good('title-invoice', 'The title is only "INVOICE"', { title: 'INVOICE' }),
  good('no-title', 'No title at all', { title: '' }),
  good('buyer-spelled-out', '"INDUS CREST RETAIL PRIVATE LIMITED"', { buyerRows: ['INDUS CREST RETAIL PRIVATE LIMITED', ...US.slice(1)] }),
  good('buyer-no-gstin', 'Our name without our tax number', { buyerRows: US.slice(0, 2) }),
  good('buyer-m-s', 'Addressed as "M/s."', { buyerTitle: 'To,', buyerRows: [`M/s. ${US[0]}`, ...US.slice(1)] }),
  good('ship-to-other', 'Billed to us, shipped to another company', { buyerRows: [...US, '*Ship to', ...OTHER] }),
  good('consignee-first', 'The other company is listed first, as "Consignee (Ship to)"', { buyerTitle: 'Consignee (Ship to)', buyerRows: [...OTHER, '*Buyer (Bill to)', ...US] }),
  good('account-name-and-type', 'Account name, type and number', { bank: (d) => ['*Bank details', `Account Name: ${d.vendor.name}`, 'Account Type: Current', `Account No: ${d.vendor.account} (Current)`, `IFSC: ${d.vendor.ifsc}`] }),
  good('bank-twice', 'The same bank details printed twice', { before: (d) => [`Pay to A/c No ${d.vendor.account}, IFSC ${d.vendor.ifsc}`] }),
  good('no-bank-details', 'No bank details at all', { bank: () => [' '], truth: { account: null, ifsc: null } }),
  good('price-20-lower', 'A price 20% below the PO', { lines: linesOf('012', { price: 1480 }) }),
])
