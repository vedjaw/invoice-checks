/** PO numbers written in other ways, and POs that a remark only mentions. */
import { day, linesOf, type Look } from './facts'
import { tally } from './looks'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Partial<Look> = {}, over: Partial<Case> = {}): Case => ({ id, say, look: { po: '012', ...look }, expect: 'APPROVED', ...over })
const bad = (id: string, say: string, because: string[], look: Partial<Look> = {}, over: Partial<Case> = {}): Case => ({ id: `bad-${id}`, say, look: { po: '012', ...look }, expect: 'ON_HOLD', because, ...over })
/** The usual number and date, then these rows. */
const with_ = (...rows: [string, string][]): Partial<Look> => ({ meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', day(d.date)], ...rows] })
const none = { truth: { po: [] } }
const three = ['015', '016', '017']
/** Three POs, with each number printed as `print` says. */
const each = (print: (n: string) => string) => three.flatMap((p) => linesOf(p, { po: print(p) }))

run('orders', [
  // The number, behind "PO No:"
  ...([['slashes', 'PO/2026/012'], ['joined', 'PO2026012'], ['bare-dash', '2026-012'], ['bare-slash', '2026/012'], ['bare-joined', '2026012'], ['bare-space', '2026 012'], ['mixed', 'PO-2026/012'], ['dots', 'PO.2026.012'], ['underscore', 'PO_2026_012'], ['hash', 'PO#2026-012'],
    ['spaced-slashes', 'PO / 2026 / 012'], ['lower', 'po/2026/012'], ['with-date', 'PO/2026/012 dt. 25-11-2026'], ['bare-with-date', '2026-012 dated 25 Nov 2026'], ['in-brackets', '2026-012 (25/11/26)']] as const).map(([id, value]) => good(`as-${id}`, `PO No: ${value}`, with_(['PO No:', value]))),
  // What stands in front of it
  ...([['po-no-dots', 'P.O.No.', '2026-012'], ['purchase-order', 'Purchase Order:', '2026-012'], ['purchase-order-no', 'Purchase Order No.', 'PO/2026/012'], ['buyers-order', "Buyer's Order No.", '2026-012'], ['your-po', 'Your PO:', '2026/012'], ['po-ref', 'PO Ref:', '2026-012'],
    ['customer-po', 'Customer PO #', '2026-012'], ['po-number', 'PO Number', '2026-012'], ['po-hash', 'PO#', '2026-012'], ['cust-po', 'Cust. P.O. No:', 'PO2026012'], ['no-and-date', 'PO No. & Date:', '2026-012 / 25-11-2026'], ['only-ref', 'Ref:', 'PO/2026/012'], ['your-order', 'Your Order No:', '2026-012'], ['order-ref', 'Order Ref:', 'PO/2026/012']] as const).map(([id, label, value]) => good(`label-${id}`, `${label} ${value}`, with_([label, value]))),
  good('grid', 'Under "Buyer\'s Order No."', { head: 'grid', meta: (d) => [['Invoice No.', d.number!], ['Dated', day(d.date)], ["Buyer's Order No.", '2026-012'], ['Dated', '25 Nov 2026']] }),
  good('tally', 'Tally, PO/2026/001 under "Buyer\'s Order No."', tally({ po: '001', meta: (d) => [['Invoice No.', d.number!], ['Dated', '22-Dec-26'], ['Delivery Note', 'DN-118'], ['Other References', '2025-118'], ["Buyer's Order No.", 'PO/2026/001'], ['Dated', '1-Dec-26']] })),
  good('left', '"P.O. No. 2026-012 Dt. 25/11/26" in one line', { head: 'left', meta: (d) => [[`Invoice No. ${d.number} Dt. 22/12/26`, ''], ['P.O. No. 2026-012 Dt. 25/11/26', '']] }),
  // Several
  good('column-slashes', 'Three POs, PO/2026/015 on each line', { po: three, cols: 'po,item,qty,unit,rate,amount', lines: each((p) => `PO/2026/${p}`) }),
  good('column-joined', 'Three POs, PO2026015 on each line', { po: three, cols: 'po,item,qty,unit,rate,amount', lines: each((p) => `PO2026${p}`) }),
  good('column-bare', 'Three POs, 2026-015 on each line, under "PO No"', { po: three, cols: 'po,item,qty,unit,rate,amount', lines: each((p) => `2026-${p}`) }),
  good('column-spaces', 'Three POs, "PO 2026 015" on each line', { po: three, cols: 'po,item,qty,unit,rate,amount', lines: each((p) => `PO 2026 ${p}`) }),
  good('headings-slashes', 'Three POs, "Against Purchase Order PO/2026/015" above each group', { po: three, poHeadings: true, lines: each((p) => `PO/2026/${p}`) }),
  good('headings-bare', 'Three POs, "Against Purchase Order 2026-015" above each group', { po: three, poHeadings: true, lines: each((p) => `2026-${p}`) }),
  good('list-slashes', 'Three POs in one line', { po: three, ...with_(['PO Nos:', 'PO/2026/015, PO/2026/016 & PO/2026/017']) }),
  good('list-bare', 'Three POs in one line, without "PO"', { po: three, ...with_(['PO Nos:', '2026-015, 2026-016, 2026-017']) }),
  good('list-rows', 'Three POs, one below the other', { po: three, ...with_(['PO No:', 'PO-2026-015'], ['', 'PO-2026-016'], ['', 'PO-2026-017']) }),

  // Good numbers of bad POs
  bad('unknown-slashes', 'PO/2026/099 does not exist', ['P2'], { ...with_(['PO No:', 'PO/2026/099']), truth: { po: ['PO-2026-099'] } }),
  bad('unknown-bare', '2026-099 does not exist', ['P2'], { ...with_(['PO No:', '2026-099']), truth: { po: ['PO-2026-099'] } }),
  bad('closed-joined', 'PO2026018 is closed', ['P5'], { po: '018', lines: linesOf('018'), ...with_(['PO No:', 'PO2026018']) }),
  bad('closed-bare', '2026-018 is closed', ['P5'], { po: '018', lines: linesOf('018'), ...with_(['P.O. No:', '2026-018']) }),
  bad('cancelled-slashes', 'PO/2026/014 is cancelled', ['P4'], { po: '014', lines: linesOf('014'), ...with_(['PO No:', 'PO/2026/014']) }, { expect: 'REJECTED' }),
  bad('other-vendor-hash', 'PO#2026-015 belongs to another vendor', ['P3'], { ...with_(['Ref:', 'PO#2026-015']), truth: { po: ['PO-2026-015'] } }),
  bad('price-slashes', 'Price 10% above PO/2026/002', ['L5'], { po: '002', lines: linesOf('002', { price: 55000, qty: 2 }), ...with_(['PO No:', 'PO/2026/002']) }),
  bad('column-one-unknown', 'One of three numbers in the column does not exist', ['P2'], { po: three, cols: 'po,item,qty,unit,rate,amount', lines: [...linesOf('015', { po: '2026-015' }), ...linesOf('016', { po: '2026-016' }), ...linesOf('017', { po: '2026-071' })], truth: { po: ['PO-2026-015', 'PO-2026-016', 'PO-2026-071'] } }, { expect: 'PARTIALLY_APPROVED', approved: (55500 + 73600) * 1.18 }),
  // Not a PO number
  bad('invoice-number', 'The invoice number is 2026-012, and there is no PO', ['P1'], { number: '2026-012', meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', day(d.date)]], ...none }),
  bad('label-empty', '"PO No:" is empty, the invoice number beside it is 2026-012', ['P1', 'P2'], { number: '2026-012', head: 'row', meta: (d) => [['PO No', '-'], ['Invoice No', d.number!], ['Date', day(d.date)]], ...none }),
  bad('sales-order', 'Only the vendor\'s own "Sales Order No: 2026-012"', ['P1'], { ...with_(['Sales Order No:', '2026-012']), ...none }),
  bad('challan', 'Only "Delivery Challan No: 2026-012"', ['P1'], { ...with_(['Delivery Challan No:', '2026-012']), ...none }),
  bad('po-date', 'Only "PO Date: 2026-11-25"', ['P1'], { ...with_(['PO Date:', '2026-11-25']), ...none }),
  bad('other-year', 'PO/2026-27/012 is another number', ['P2'], { ...with_(['PO No:', 'PO/2026-27/012']), truth: { po: ['PO/2026-27/012'] } }),
  bad('four-digits', 'PO/2026/0124 is another number', ['P2'], { ...with_(['PO No:', 'PO/2026/0124']), truth: { po: ['PO/2026/0124'] } }),

  // Another PO is only mentioned. The goods are on 001, and 002 has the same laptop.
  ...([['returned', 'Replaces the goods returned against PO-2026-002 in October.'], ['returned-label', 'Replaces the goods returned against PO No. 2026-002 in October.'], ['delivered', 'Your order PO/2026/002 has been delivered in full.'], ['billed-apart', 'The balance of PO-2026-002 will be billed separately.'], ['same-rate', 'Prices as in PO-2026-002 dated 5 Oct 2026.'],
    ['note', 'Note: PO-2026-002 is still pending at our end.'], ['short', 'Ref. earlier supply PO-2026-002'], ['two', 'Thank you for PO-2026-002 and PO-2026-004.'], ['cancelled', 'PO-2026-002 was not used for this supply.'], ['in-continuation', 'In continuation of our supply under PO 2026 002.']] as const).map(([id, text]) => good(`remark-${id}`, text, { po: '001', notes: () => [text] })),
  good('remark-wrapped', 'A remark over two lines, the second starts with the PO', { po: '001', notes: () => ['The laptops replace the ones that were returned in October against', 'PO-2026-002.'] }),
  good('remark-top', 'The remark stands above the table', { po: '001', before: () => ['Replacement for goods returned under PO-2026-002'] }),
  good('remark-beside', 'The remark stands beside the totals', { po: '001', beside: () => ['Earlier supply: PO-2026-002'] }),
  good('remark-under-item', 'The remark stands under an item', { po: '001', lines: linesOf('001').map((l, i) => (i ? l : { ...l, sub: ['Replaces unit from PO-2026-002'] })) }),
  good('remark-column', 'PO on each line, another in a remark', { po: three, cols: 'po,item,qty,unit,rate,amount', notes: () => ['PO-2026-018 was closed last month.'] }),
  good('remark-other-vendor', 'The remark mentions a PO of someone else', { notes: () => ['Same kit as supplied to your Chennai branch under PO-2026-015.'] }),
  good('only-remark', 'The only PO number is in a remark', { ...with_(), notes: () => ['Supplied against your PO/2026/012 dated 25 Nov 2026.'] }),
  good('only-remark-top', 'The only PO number is in a sentence above the table', { ...with_(), before: () => ['We thank you for your order PO-2026-012 and bill you as follows:'] }),
  good('also-covers', 'One PO in the header, "This invoice also covers PO-2026-016" below', { po: ['015', '016'], ...with_(['PO No:', 'PO-2026-015']), notes: () => ['This invoice also covers PO-2026-016.'] }),
  good('footer-label', 'One PO in the header, the other as "PO No:" below', { po: ['015', '016'], ...with_(['PO No:', 'PO-2026-015']), notes: () => ['PO No: PO-2026-016'] }),
  // The PO that counts has a problem, and the one in the remark does not
  bad('header-unknown', 'The PO does not exist, a remark mentions a good one', ['P2'], { ...with_(['PO No:', 'PO-2026-099']), notes: () => ['Thank you for your earlier order PO-2026-012.'], truth: { po: ['PO-2026-099'] } }),
  bad('header-closed', 'The PO is closed, a remark mentions an open one with these goods', ['P5'], { po: '015', ...with_(['PO No:', 'PO-2026-018']), notes: () => ['Your last order PO-2026-015 will follow.'], truth: { po: ['PO-2026-018'] } }),
  bad('over-billed', 'Four laptops for a PO with two, a remark mentions a PO with ten', ['Q1', 'Q2'], { po: '001', lines: linesOf('001', (l) => (l.price === 50000 ? { qty: 4 } : {})), notes: () => ['Replaces the goods returned against PO-2026-002 in October.'] }),
  bad('goods-of-remark', 'The goods are only on the PO that a remark mentions', ['L1'], { po: '016', ...with_(['PO No:', 'PO-2026-015']), notes: () => ['Your last order PO-2026-016 was delivered in full.'], truth: { po: ['PO-2026-015'] } }),

  // Second round, written after the first was working
  ...([['ref-no', 'P.O. Ref. No.:', '2026/012'], ['order-no-prefix', 'Order No.', 'PO/2026/012'], ['po-no-dt', 'PO No./Dt.', 'PO/2026/012 / 25.11.2026'], ['ponumber', 'PO NUMBER:', 'PO2026012'], ['p-o', 'P O No', '2026-012'], ['purchase-order-ref', 'Purchase Order Reference', '2026-012'],
    ['against', 'Against PO:', '2026-012'], ['long-dash', 'PO No:', 'PO–2026–012'], ['po-colon-inside', 'Order:', 'PO: 2026-012'], ['po-no-inside', 'Reference:', 'PO No. 2026/012'], ['customer-ref', "Customer's PO No.", '2026-012'], ['po-twice', 'PO No:', 'PO/2026/012 (PO-2026-012)']] as const).map(([id, label, value]) => good(`2-${id}`, `${label} ${value}`, with_([label, value]))),
  good('2-row-head', 'Labels in one row, values below, 2026-012 under "PO No."', { head: 'row', meta: (d) => [['Invoice No.', d.number!], ['PO No.', '2026-012'], ['PO Date', '25-11-2026'], ['Date', '22-12-2026']] }),
  good('2-tally-bare', 'Tally, 2026-001 under "Buyer\'s Order No."', tally({ po: '001', meta: (d) => [['Invoice No.', d.number!], ['Dated', '22-Dec-26'], ['Delivery Note', 'DN-118'], ['Other References', '2025-118'], ["Buyer's Order No.", '2026-001'], ['Dated', '1-Dec-26']] })),
  good('2-delivery-note', 'The delivery note has the number 2026-015, the PO is PO/2026/012', with_(['Delivery Note No:', '2026-015'], ['PO No:', 'PO/2026/012'])),
  good('2-invoice-like', 'The invoice number is 2026-015, the PO is 2026-012', { number: '2026-015', meta: (d) => [['Invoice No:', d.number!], ['Invoice Date:', day(d.date)], ['PO No:', '2026-012']] }),
  good('2-list-lines', 'Three POs in a list and on each line, written differently', { po: three, ...with_(['PO Nos:', 'PO/2026/015, 016, 017']), cols: 'po,item,qty,unit,rate,amount', lines: each((p) => `2026/${p}`) }),
  good('2-mrp-column', 'PO column behind the item', { po: three, cols: 'sr,item,po,qty,unit,rate,amount', lines: each((p) => `2026-${p}`) }),
  good('2-notes-po', 'The remark repeats the PO in another form', { notes: () => ['Please quote PO/2026/012 with your payment.'] }),
  ...([['refer', 'Please refer to PO-2026-002 for the warranty terms.'], ['part', 'Part shipment of PO-2026-002 follows next week.'], ['received', 'We have received your new order PO-2026-002 with thanks.'], ['invoice-old', 'Our invoice KTS-3990 dated 2 Nov 2026 was raised for PO-2026-002.'], ['unlike', 'Unlike PO-2026-002, no freight is charged.'], ['extended', 'Validity of PO-2026-002 extended to 31 Mar 2027.'], ['see-also', 'See also: PO-2026-002'],
    ['dispatched', 'Goods of PO-2026-002 dispatched on 20 Dec 2026.'], ['advance', 'Your advance for PO-2026-002 stays with us.'], ['bracket', '(Exchange of 1 laptop, PO-2026-002)'], ['two-sentences', 'Supplied against PO-2026-001. Thank you for PO-2026-002.'], ['credit', 'Credit note for PO-2026-002 follows.'], ['subject-to', 'Terms of PO/2026/002 apply.']] as const).map(([id, text]) => good(`2-remark-${id}`, text, { po: '001', notes: () => [text] })),
  good('2-remark-top-ref', '"Subject: remaining goods of PO-2026-002 follow" above the table', { po: '001', before: () => ['Subject: remaining goods of PO-2026-002 follow in January'] }),
  good('2-remark-in-name', 'The item says "(replacement, PO-2026-002)"', { po: '001', lines: linesOf('001').map((l, i) => (i ? l : { ...l, sub: ['(exchange, PO-2026-002)'] })) }),
  good('2-group-balance', 'Heading "Against Purchase Order PO-2026-015 (balance)" above the items', { po: ['015', '016'], poHeadings: true, lines: [...linesOf('015', { po: 'PO-2026-015 (balance)' }), ...linesOf('016')] }),
  good('2-supply-under', 'One PO in the header, "Goods supplied against PO-2026-016 are included" below', { po: ['015', '016'], ...with_(['PO No:', 'PO-2026-015']), notes: () => ['This bill includes goods of PO-2026-016.'] }),
  bad('2-other-style', 'The PO is "PO/2026-27/012", a remark mentions PO-2026-012', ['P2'], { ...with_(['PO No:', 'PO/2026-27/012']), notes: () => ['Rates as agreed in PO-2026-012.'], truth: { po: ['PO/2026-27/012'] } }),
  bad('2-quote', 'Only "Quotation No: 2026-012"', ['P1'], { ...with_(['Quotation No:', '2026-012']), ...none }),
  bad('2-empty-grid', 'Tally, nothing under "Buyer\'s Order No.", and the invoice number is 2026-001', ['P1'], { ...tally({ po: '001', number: '2026-001', meta: (d) => [['Invoice No.', d.number!], ['Dated', '22-Dec-26'], ["Buyer's Order No.", ''], ['Dated', ''], ['Delivery Note', '2026-004'], ['Other References', '2025-118']] }), ...none }),
  bad('2-suffix', 'PO/2026/012/3 is another number', ['P2'], { ...with_(['PO No:', 'PO/2026/012/3']), truth: { po: ['PO/2026/012/3'] } }),
  bad('2-long-number', 'PO No. 20260125 is another number', ['P2'], { ...with_(['PO No:', '20260125']), truth: { po: ['20260125'] } }),
  bad('2-closed-remark-ok', 'The PO is cancelled, a remark mentions an open one of the same vendor', ['P4'], { po: '013', ...with_(['PO No:', 'PO/2026/014']), notes: () => ['Rates as in PO-2026-013.'], truth: { po: ['PO-2026-014'] } }, { expect: 'REJECTED' }),
])
