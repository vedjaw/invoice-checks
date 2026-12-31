/** Good invoices with an ordinary sentence that happens to contain a word like "GST" or "total" and a number. */
import { run, type Case } from './run'

const remark = (id: string, ...rows: string[]): Case => ({ id, say: `Remark: "${rows.join(' / ')}"`, look: { po: '012', notes: () => rows }, expect: 'APPROVED' })

run('remarks', [
  remark('ack-number', 'GST portal Ack No 112610036563310 dated 22 Dec 2026'),
  remark('state-code', 'Both GST registrations are in Karnataka (state code 29).'),
  remark('gst-notification', 'GST charged as per notification 1/2017 dated 28.06.2017.'),
  remark('gst-helpline', 'For GST queries call 1800 103 4786'),
  remark('gst-sac', 'Supply of goods under GST, HSN 3006'),
  remark('reverse-charge', 'Tax payable under reverse charge: No'),
  remark('interest', 'Interest at 18% p.a. will be charged after 30 days'),
  remark('late-fee', 'A late fee applies after 45 days'),
  remark('total-weight', 'Total weight: 24 kg'),
  remark('total-packages', 'Total packages 3'),
  remark('total-items', 'Total items: 1, total quantity: 8'),
  remark('payment-days', 'Total amount is due within 30 days'),
  remark('foreign-currency', 'We also accept USD for export orders.'),
  remark('tcs', 'TCS under section 206C(1H) is not applicable.'),
  remark('challan', 'Delivery challan no. 4512 dated 20 Dec 2026'),
  remark('jurisdiction', 'All disputes are subject to Jaipur jurisdiction only. GST rule 46 applies.'),
  remark('udyam', 'Udyam registration UDYAM-RJ-17-0012345, MSME Act 2006'),
  remark('insurance', 'Goods insured under transit insurance policy 445120'),
  remark('discount-offer', 'Get a 5% discount on your next order above 25000'),
])
