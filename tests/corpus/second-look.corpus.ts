/** Wording the checks for wrong payments were first tried on after they were written. Bad and good invoices are mixed. */
import { BUYER } from '../../src/config'
import { day, linesOf, standardMeta, standardTotals, type Look } from './facts'
import { run, type Case } from './run'

const NEW = '990088776655'
const OTHER = ['Harbour Lane Stores Pvt Ltd', '18 Placeholder Street, Chennai, Tamil Nadu', 'GSTIN: 33AAGCH5521R1Z8']
const US = [BUYER.name, '7 Example Road, Bengaluru, Karnataka', `GSTIN: ${BUYER.gstin}`]
const hold = (id: string, say: string, because: string[], look: Partial<Look>): Case => ({ id, say, look: { po: '012', ...look }, expect: 'ON_HOLD', because })
const good = (id: string, say: string, look: Partial<Look>): Case => ({ id, say, look: { po: '012', ...look }, expect: 'APPROVED' })
const says = (id: string, because: string[], ...rows: string[]) => hold(id, `"${rows.join(' / ')}"`, because, { notes: () => rows })
const fine = (id: string, ...rows: string[]) => good(id, `Remark: "${rows.join(' / ')}"`, { notes: () => rows })
const bank = (id: string, row: string) => hold(id, `A changed account, printed as "${row}"`, ['V4'], { bank: () => ['*Bank details', row, 'IFSC: TEST0000004'], truth: { account: NEW } })
const titled = (title: string, because = ['R4']) => hold(`title-${title.toLowerCase().replace(/\W+/g, '-')}`, `The title is "${title}"`, because, { title })
const numbered = (id: string, label: string, number: string) => good(id, `"${label} ${number}"`, { number, meta: (d) => [[label, number], ['Invoice Date:', day(d.date)], ['PO No:', d.po[0]]] })
const again = (id: string, first: string, second: string, expect: Case['expect'], qty = 3): Case => ({
  id, say: `${first}, then ${second}`, expect, ...(expect === 'ON_HOLD' ? { because: ['D2', 'D3', 'D6'] } : {}),
  before: [{ po: '002', number: first, date: '2026-12-14', lines: linesOf('002', { qty: 3 }) }], look: { po: '002', number: second, lines: linesOf('002', { qty }) },
})

run('second-look', [
  // Bank details
  bank('bank-sb-ac', `SB A/c ${NEW}`),
  bank('bank-current', `Current Account No. ${NEW}`),
  bank('bank-ac-hash', `A/C # ${NEW}`),
  bank('bank-dashes', 'Bank A/c No: 9900-8877-6655'),
  bank('bank-sentence', `Kindly remit to account number ${NEW} at Test Bank`),
  bank('bank-dot', `A/c. No. : ${NEW}`),
  hold('bank-notice', 'A remark announces a new account next to the old one', ['V4'], { notes: () => [`Our bank has changed. New account number: ${NEW}.`] }),
  hold('bank-new-ifsc', 'Same account, but a second IFSC', ['V4'], { notes: () => ['For RTGS use IFSC TEST0000099'] }),
  // Not an invoice
  titled('Credit Memo'), titled('TAX CREDIT NOTE'), titled('PRO-FORMA INVOICE'), titled('PROFORMA'), titled('SALES QUOTATION'), titled('DEBIT NOTE'), titled('DELIVERY CHALLAN'), titled('Statement of Account'), titled('PAYMENT RECEIPT'), titled('Price Quote'), titled('CREDIT NOTE - DUPLICATE COPY'), titled('CREDIT NOTE CN-0088'),
  good('bill-of-supply-cum', 'The title is "TAX INVOICE CUM DELIVERY CHALLAN"', { title: 'TAX INVOICE CUM DELIVERY CHALLAN' }),
  good('title-e-invoice', 'The title is "e-Invoice"', { title: 'e-Invoice' }),
  good('title-gst-invoice', 'The title is "GST INVOICE"', { title: 'GST INVOICE' }),
  good('title-triplicate', 'The title is "TAX INVOICE - TRIPLICATE FOR SUPPLIER"', { title: 'TAX INVOICE - TRIPLICATE FOR SUPPLIER' }),
  fine('credit-note-terms', 'Rate differences are settled by credit note only.'),
  // Already paid
  says('paid-status', ['R5'], 'Payment Status: Paid'),
  says('paid-via-upi', ['R5'], 'Paid via UPI on 22 Dec 2026'),
  says('paid-thanks', ['R5'], 'We have received your payment in full. Thank you.'),
  says('paid-nothing-due', ['R5'], 'No amount is due on this invoice.'),
  says('paid-settled', ['R5'], 'This invoice has been settled by cheque 004512.'),
  hold('paid-less-advance', '"Less: Advance" with an amount', ['R5'], { totals: (t, d) => [...standardTotals(t, d), ['Less: Advance', '5,000.00'], ['Balance payable', d.money(t.total - 5000)]], truth: { total: 12464 } }),
  hold('paid-advance-adjusted', '"Advance adjusted (22 Nov)" with an amount', ['R5'], { totals: (t, d) => [...standardTotals(t, d), ['Advance adjusted', '5,000.00']] }),
  fine('paid-tax-remark', 'GST collected on this invoice will be paid by us to the government.'),
  fine('paid-stamp-duty', 'Stamp duty paid. Insurance paid by the seller.'),
  fine('paid-ignore', 'Please ignore this reminder if you have already paid.'),
  fine('paid-title', 'Title passes to the buyer once payment has been received in full.'),
  fine('paid-discount', 'A 2% discount applies when the invoice is fully paid in 10 days.'),
  good('status-unpaid', '"Payment Status: Unpaid"', { meta: (d) => [...standardMeta(d), ['Payment Status:', 'Unpaid']] }),
  // Who it is for
  hold('buyer-customer-heading', 'Another company under "Customer"', ['R6'], { buyerTitle: 'Customer', buyerRows: OTHER }),
  hold('buyer-billed-to', 'Another company under "Billed To:"', ['R6'], { buyerTitle: 'Billed To:', buyerRows: OTHER }),
  hold('buyer-details-of', 'Another company under "Details of Receiver (Billed to)"', ['R6'], { buyerTitle: 'Details of Receiver (Billed to)', buyerRows: OTHER }),
  hold('buyer-sister', 'A sister company: Indus Crest Hotels', ['R6'], { buyerRows: ['Indus Crest Hotels Pvt Ltd', '7 Example Road, Bengaluru, Karnataka', 'GSTIN: 29AAHCI9876Q1Z4'] }),
  good('buyer-other-state', 'Billed to our branch in Tamil Nadu: same company, other state code', { buyerRows: [BUYER.name, '18 Placeholder Street, Chennai', `GSTIN: 33${BUYER.gstin.slice(2, 13)}Z8`] }),
  good('buyer-ltd-dots', '"Indus Crest Retail Pvt. Ltd."', { buyerRows: ['Indus Crest Retail Pvt. Ltd.', ...US.slice(1)] }),
  good('buyer-attn', 'A contact person above our name', { buyerRows: ['Attn: Accounts Payable', ...US] }),
  good('buyer-invoice-to', 'The heading is "Invoice To"', { buyerTitle: 'Invoice To' }),
  good('buyer-no-heading', 'Our name and address without a heading', { buyerTitle: ' ' }),
  // Invoice numbers
  numbered('number-ref', 'Invoice Ref No:', 'KT/2026/88'),
  numbered('number-bill', 'Bill No.', '1187'),
  numbered('number-slashes', 'Inv. No.:', 'ASP/26-27/0412'),
  numbered('number-id', 'Invoice ID:', 'ASP-88123'),
  again('again-reissue', 'KTS/4001', 'KTS/4001/REV1', 'ON_HOLD', 2),
  again('again-copy', 'KTS-4001', 'KTS-4001-COPY', 'ON_HOLD'),
  again('again-no-prefix', 'KTS-4001', '4001', 'ON_HOLD'),
  again('again-year-front', '26-27/4001', '4001', 'ON_HOLD'),
  again('again-letter-l', 'KTS-4011', 'KTS-40l1', 'ON_HOLD'),
  again('next-number', 'KTS/26-27/0101', 'KTS/26-27/0102', 'APPROVED'),
  again('split-letters', 'KTS-4001-A', 'KTS-4001-B', 'APPROVED'),
  again('branch-prefix', 'BLR-4001', 'CHN-4001', 'APPROVED'),
  // Currency
  hold('usd-sign-letters', 'The total is "US$ 17,464.00"', ['T4'], { totals: (t, d) => [...standardTotals(t, d).slice(0, -1), ['Grand Total', `US$ ${d.money(t.total)}`]] }),
  says('usd-statement', ['T4'], 'All amounts are stated in US Dollars.'),
  hold('usd-words', 'Amount in words: "US Dollars ... Only"', ['T4'], { notes: () => ['US Dollars Seventeen Thousand Four Hundred Sixty Four Only'] }),
  hold('usd-field', '"Currency: USD" among the header fields', ['T4'], { meta: (d) => [...standardMeta(d), ['Currency:', 'USD']] }),
  good('inr-field', '"Currency: INR" among the header fields', { meta: (d) => [...standardMeta(d), ['Currency:', 'INR']] }),
  fine('usd-export', 'For export orders we also accept USD and EUR.'),
  fine('usd-duty', 'Imported at a rate of 84.10 per dollar.'),

  // A second round, written after the misses of the first were fixed
  numbered('number-inv-hash', 'Inv #', 'A-771'),
  numbered('number-joined', 'InvoiceNo:', 'ASP88125'),
  numbered('number-tax-inv', 'Tax Inv No', '2627-0451'),
  numbered('number-gst-inv', 'GST Invoice Number:', 'ASP/451'),
  good('number-against', 'The number of an earlier invoice is mentioned first', { before: () => ['Replacement for goods returned against Invoice No: ASP-3000'] }),
  titled('Credit Note No: CN-114'), titled('QUOTATION NO. Q-204'), titled('CREDIT NOTE / SALES RETURN'), titled('Pro Forma'), titled('ORDER CONFIRMATION'),
  good('credit-note-label', 'A tax invoice with "Credit Note No: CN-77" among the header fields', { meta: (d) => [...standardMeta(d), ['Credit Note No:', 'CN-77']] }),
  good('receipt-label', 'A tax invoice with "Receipt No" among the header fields', { meta: (d) => [...standardMeta(d), ['Receipt No:', '5521']] }),
  says('paid-by-card', ['R5'], 'Amount charged to your card ending 4411.'),
  says('paid-cleared', ['R5'], 'Your cheque has cleared. This bill is closed.'),
  says('paid-received-from-you', ['R5'], 'Received Rs. 17,464.00 from you by NEFT on 23 Dec 2026.'),
  says('paid-with-date', ['R5'], 'PAID ON 23-12-2026'),
  hold('paid-advance-row', '"Advance paid on 1 Dec" with an amount', ['R5'], { totals: (t, d) => [...standardTotals(t, d), ['Advance paid on 1 Dec', '7,000.00']] }),
  fine('paid-old-invoice', 'Thank you, your earlier invoice ASP-3990 has been paid.'),
  fine('paid-overdue', 'If payment is not received by the due date, 18% interest applies.'),
  fine('paid-terms', 'Terms: 100% payment within 30 days of invoice.'),
  hold('buyer-to', 'Another company under "To,"', ['R6'], { buyerTitle: 'To,', buyerRows: OTHER }),
  hold('buyer-bill-inline', 'Another company on the same row as "Bill To:"', ['R6'], { buyerTitle: ' ', buyerRows: ['Bill To: Harbour Lane Stores Pvt Ltd', ...OTHER.slice(1)] }),
  good('buyer-inline', 'Our name on the same row as "Bill To:"', { buyerTitle: ' ', buyerRows: [`Bill To: ${US[0]}`, ...US.slice(1)] }),
  bank('bank-colon-only', `Acc No: ${NEW}`),
  bank('bank-account-is', `Our new account is ${NEW}`),
  bank('bank-letters-between', `Account No (Current): ${NEW}`),
  good('bank-phone', 'A phone number under the bank details', { bank: (d) => ['*Bank details', `Account No: ${d.vendor.account}`, `IFSC: ${d.vendor.ifsc}`, 'Accounts team: 080-0000-1234'] }),
  again('again-spaces', 'KTS 4001', 'KTS-4001 A', 'ON_HOLD', 2),
  again('again-year-long', 'KTS/2026-27/4001', 'KTS/4001', 'ON_HOLD'),
  again('two-branches', 'KTS/BLR/4001', 'KTS/CHN/4001', 'APPROVED'),

  // A third round, mostly good invoices
  fine('t-bank-terms', 'Payment by account transfer only. Cheques in favour of the company.'),
  fine('t-bank-closed', 'Bank holidays: 25 and 26 December.'),
  fine('t-account-manager', 'Account Manager: R. Example, 080-0000-5678'),
  fine('t-paid-up', 'Paid-up capital: Rs. 50,00,000.00'),
  fine('t-prepaid', 'Goods sent freight prepaid.'),
  fine('t-reverse', 'Tax is payable on reverse charge: No'),
  fine('t-received', 'Goods received in good condition. Receiver signature:'),
  fine('t-received-by', 'Payments received by the 5th are credited in the same month.'),
  fine('t-pay-invoice', 'Please quote the invoice number when the payment has been made.'),
  fine('t-estimate', 'Delivery estimate: 3 days. This is not an estimate of price.'),
  fine('t-original', 'Original for recipient. Duplicate for transporter.'),
  fine('t-pounds', 'Gross weight 42 pounds.'),
  fine('t-dollar-word', 'Prices do not depend on the dollar rate.'),
  fine('t-harbour', 'Formerly supplied by Harbour Lane Stores Pvt Ltd.'),
  good('t-customer-code', 'The heading is "Customer Details"', { buyerTitle: 'Customer Details' }),
  good('t-buyer-name', 'The rows are labelled: "Name:", "Address:"', { buyerRows: [`Name: ${US[0]}`, `Address: ${US[1]}`, US[2]] }),
  good('t-party', 'The heading is "Party Details"', { buyerTitle: 'Party Details' }),
  good('t-kind-attn', 'The buyer block is in capitals', { buyerRows: US.map((r) => r.toUpperCase()) }),
  good('t-deposit-zero', '"Less: Advance 0.00"', { totals: (t, d) => [...standardTotals(t, d), ['Less: Advance', '0.00']] }),
  good('t-current-ac', 'The right account as "Current A/c No"', { bank: (d) => ['*Bank details', `Current A/c No: ${d.vendor.account}`, `RTGS/NEFT IFSC Code: ${d.vendor.ifsc}`] }),
  good('t-bank-grid', 'Bank, branch, account and IFSC in one long row', { bank: (d) => [`Bank: Test Bank | Branch: Koramangala | A/c: ${d.vendor.account} | IFSC: ${d.vendor.ifsc}`] }),
  numbered('t-number-word', 'Invoice Number', '20260412'),
  numbered('t-number-long', 'Invoice No:', 'ASP/MUM/2026-27/000412'),
  again('t-next-year-digit', 'KTS-26-4001', 'KTS-26-4002', 'APPROVED'),
  again('t-month-series', 'KTS/11/4001', 'KTS/12/4001', 'APPROVED'),
  hold('t-price-half', 'A chair part billed at 55% below the price', ['L5'], { lines: linesOf('012', { price: 832 }) }),
  titled('CASH RECEIPT'),
  { ...titled('TAX INVOICE / CREDIT NOTE'), policy: true }, // one form for both: the title alone does not say which it is
  says('t-paid-razor', ['R5'], 'Paid through UPI. Reference 4412.'),
  hold('t-other-attn', 'Another company, with a contact person', ['R6'], { buyerRows: ['Attn: Purchase Manager', ...OTHER] }),
  bank('t-bank-beneficiary', `Beneficiary A/c: ${NEW}`),
])
