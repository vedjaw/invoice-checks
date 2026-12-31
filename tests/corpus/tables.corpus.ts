/** Item tables of many programs. The number under each heading has to be read as what the heading says, on good invoices and on bad ones. */
import { linesOf, type Look } from './facts'
import { tally } from './looks'
import { run, type Case } from './run'

const good = (id: string, say: string, look: Look): Case => ({ id, say, look, expect: 'APPROVED' })
const bad = (id: string, say: string, because: string[], look: Look): Case => ({ id: `bad-${id}`, say, look, expect: 'ON_HOLD', because })
const laptops = (price: number) => linesOf('002', { price, qty: 2 })
const split: Look['groups'] = [['CGST', ['cgstp', 'cgsta']], ['SGST', ['sgstp', 'sgsta']]]
const splitHeads = { cgstp: 'Rate', cgsta: 'Amount', sgstp: 'Rate', sgsta: 'Amount' }
const helmet = linesOf('011')[0]
const white = { ...helmet, qty: 20 }, yellow = { ...helmet, item: 'Safety Helmet Yellow', is: null, qty: 20 }

run('tables', [
  // Tally, the way its settings change it
  good('tally-gst-rate', 'Tally with the GST rate of each item', tally({ po: '001', cols: 'sr,item,hsn,gstp,qtyunit,rate,per,amount', heads: { sr: 'Sl\nNo.', item: 'Description of Goods', hsn: 'HSN/SAC', gstp: 'GST\nRate' } })),
  good('tally-discount', 'Tally with a discount column', tally({ po: '011', lines: linesOf('011', { disc: 5 }), cols: 'sr,item,hsn,qtyunit,rate,per,disc,amount', heads: { sr: 'Sl', item: 'Description of Goods', disc: 'Disc. %' } })),
  good('tally-shipped-billed', 'Tally with shipped and billed quantities', tally({ po: '001', cols: 'sr,item,hsn,shipped,qtyunit,rate,per,amount', heads: { sr: 'Sl', item: 'Description of Goods', qtyunit: 'Billed' }, groups: [['Quantity', ['shipped', 'qtyunit']]] })),
  good('tally-price-with-tax', 'Tally with the price including tax in front of the price', tally({ po: '001', cols: 'sr,item,hsn,qtyunit,incl,rate,per,amount', heads: { sr: 'Sl', item: 'Description of Goods', incl: 'Rate\n(Incl. of Tax)' } })),
  good('tally-total-quantity', 'Tally with the total quantity beside the total', tally({ po: '011', totals: (t, d) => [['Total      140 pcs', `₹ ${d.money(t.total)}`]] })),
  good('tally-quantity-decimals', 'Tally with quantities such as 2.000', tally({ po: '001', qty: (n) => n.toFixed(3) })),
  good('tally-batches', 'Tally with batch and expiry under each item', tally({ po: '013', lines: linesOf('013', { sub: ['Batch : B-2210', 'Expiry : 31-Dec-28'] }) })),
  good('tally-words', 'Tally, every word placed separately', tally({ po: '001', runs: 'words' })),
  good('tally-letters', 'Tally, every letter placed separately', tally({ po: '011', runs: 'letters' })),
  good('tally-three-pos', 'Tally with three POs as headings', tally({ po: ['015', '016', '017'], poHeadings: true })),
  good('tally-summary-split', 'Tally tax summary with central and state tax', tally({ po: '001', extra: (t, d) => [['HSN/SAC', 'Taxable Value', 'CGST Rate', 'Amount', 'SGST Rate', 'Amount'], ['84713010', d.money(t.goods), '9%', d.money(t.tax / 2), '9%', d.money(t.tax / 2)], ['Total', d.money(t.goods), '', d.money(t.tax / 2), '', d.money(t.tax / 2)]] })),

  // Other programs and templates
  good('busy', 'Busy: "S.N.", "Description of Goods", "Price", "Amount(₹)"', { po: '012', cols: 'sr,item,hsn,qty,unit,rate,amount', heads: { sr: 'S.N.', item: 'Description of Goods', hsn: 'HSN/SAC Code', qty: 'Qty.', rate: 'Price', amount: 'Amount(₹)' } }),
  good('list-price', 'List price, discount and net price', { po: '011', lines: linesOf('011'), cols: 'sr,item,qty,list,rate,amount', heads: { rate: 'Net Price' } }),
  good('vyapar', 'GST amount and rate in one cell, "Price/ Unit"', { po: '012', cols: 'sr,item,hsn,qty,unit,rate,gstboth,gross', heads: { sr: '#', item: 'Item name', hsn: 'HSN/ SAC', qty: 'Quantity', rate: 'Price/ Unit', gross: 'Amount' } }),
  good('grouped-split', 'CGST and SGST above "Rate" and "Amount"', { po: '002', wide: true, cols: 'sr,item,hsn,qty,rate,taxable,cgstp,cgsta,sgstp,sgsta,gross', groups: split, heads: splitHeads }),
  good('grouped-igst', 'IGST above "Rate" and "Amount"', { po: '012', wide: true, cols: 'sr,item,hsn,qty,unit,rate,taxable,gstp,gsta,gross', groups: [['IGST', ['gstp', 'gsta']]], heads: { gstp: 'Rate', gsta: 'Amount' } }),
  good('cess-zero', 'A cess column with zeros', { po: '012', cols: 'sr,item,qty,rate,taxable,gsta,none,gross', heads: { gsta: 'IGST' } }),
  good('tax-rate-in-heading', '"IGST 18%" as a heading', { po: '012', cols: 'sr,item,qty,rate,taxable,gsta,gross', heads: { gsta: 'IGST 18%' } }),
  good('mrp', 'MRP in front of the price', { po: '009', cols: 'sr,item,hsn,mrp,qty,unit,rate,amount' }),
  good('no-line-total', 'Only the taxable value on each line', { po: '001', cols: 'sr,item,hsn,qty,rate,taxable,gstp,gsta' }),
  good('unit-first', 'Unit in front of the quantity', { po: '011', cols: 'sr,item,unit,qty,rate,amount', heads: { unit: 'UOM' } }),
  good('discount-amount', 'Discount in rupees, then taxable value and GST', { po: '012', lines: linesOf('012', { disc: 5 }), cols: 'sr,item,qty,rate,discamt,taxable,gsta,gross', heads: { gsta: 'IGST' } }),
  good('two-line-headings', 'All headings on two lines', { po: '012', cols: 'sr,item,hsn,qty,rate,taxable,gsta,gross', heads: { sr: 'Sr.\nNo.', item: 'Description\nof Goods', hsn: 'HSN\nCode', qty: 'Qty\n(Nos)', rate: 'Unit\nPrice', taxable: 'Taxable\nValue', gsta: 'IGST\nAmount', gross: 'Line\nTotal' } }),
  good('rs-headings', '"Rate (Rs.)" and "Amount (Rs.)"', { po: '013', cols: 'sr,item,qty,unit,rate,amount', heads: { sr: 'S. No.', item: 'Description of Goods / Services', qty: 'Qty.', rate: 'Rate (Rs.)', amount: 'Amount (Rs.)' } }),
  good('part-number', '"Part No." in front of the item, HSN behind it', { po: '005', cols: 'sr,code,item,hsn,qty,rate,amount', heads: { code: 'Part No.' } }),
  good('quantity-first-no-number', 'Quantity and unit in front of the item', { po: '011', cols: 'qty,unit,item,rate,amount' }),
  good('hsn-last', 'HSN behind the quantity', { po: '011', cols: 'sr,item,qty,hsn,rate,amount' }),
  good('two-line-names-gst', 'Names on two lines, with GST columns', { po: '011', cols: 'sr,item,hsn,qty,rate,taxable,gstp,gsta', itemWidth: 70 }),
  good('two-line-names-remark', 'Names on two lines and a remark under them', { po: '011', lines: linesOf('011', { sub: ['Delivered on 20 December'] }), cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70 }),
  good('unit-behind-quantity', '"8 Nos." under "Qty"', { po: '012', lines: linesOf('012', { unit: 'Nos.' }), cols: 'sr,item,qtyunit,rate,amount', heads: { qtyunit: 'Qty' } }),

  // The same tables with something wrong
  bad('list-price-discount', 'The PO price is only reached after a discount', ['L5'], { po: '002', lines: linesOf('002', { price: 62500, qty: 2, disc: 20 }), cols: 'sr,item,qty,unit,rate,discamt,taxable,gstp,gsta' }),
  bad('tally-discount-price', 'Tally: still above the PO after the discount', ['L5'], tally({ po: '002', lines: linesOf('002', { price: 62500, qty: 2, disc: 10 }), cols: 'sr,item,hsn,qtyunit,rate,per,disc,amount' })),
  bad('tally-billed-more', 'Tally: 10 shipped, 12 billed, 10 ordered', ['Q1'], tally({ po: '002', lines: linesOf('002', { qty: 12, cells: { shipped: '10 pcs' } }), cols: 'sr,item,hsn,shipped,qtyunit,rate,per,amount', heads: { qtyunit: 'Billed', item: 'Description of Goods', sr: 'Sl' }, groups: [['Quantity', ['shipped', 'qtyunit']]] })),
  bad('tally-per-box', 'Tally: priced per box, PO is per piece', ['L3'], tally({ po: '010', lines: linesOf('010', { unit: 'box', qty: 3 }) })),
  bad('tally-line-sum', 'Tally: a line does not add up', ['L6'], tally({ po: '002', lines: linesOf('002', { qty: 2, amount: 110000 }) })),
  bad('tally-over-ordered', 'Tally: 11 billed, 10 ordered', ['Q1'], tally({ po: '002', lines: linesOf('002', { qty: 11 }) })),
  bad('mrp-is-po-price', 'The MRP is the PO price, the price billed is higher', ['L5'], { po: '002', lines: linesOf('002', { price: 55000, qty: 2, cells: { mrp: '50,000.00' } }), cols: 'sr,item,hsn,mrp,qty,unit,rate,amount' }),
  bad('grouped-price', 'Price 10% above the PO, grouped GST columns', ['L5'], { po: '002', lines: laptops(55000), wide: true, cols: 'sr,item,hsn,qty,rate,taxable,cgstp,cgsta,sgstp,sgsta,gross', groups: split, heads: splitHeads }),
  bad('quantity-first-price', 'Price 10% above the PO, quantity in front of the item', ['L5'], { po: '002', lines: laptops(55000), cols: 'qty,item,rate,amount' }),
  bad('quantity-first-over', '11 billed, 10 ordered, quantity in front of the item', ['Q1'], { po: '002', lines: linesOf('002', { qty: 11 }), cols: 'qty,item,rate,amount' }),
  bad('vyapar-price', 'Price 10% above the PO, GST amount and rate in one cell', ['L5'], { po: '002', lines: laptops(55000), cols: 'sr,item,hsn,qty,unit,rate,gstboth,gross', heads: { gross: 'Amount' } }),
  bad('gst-line-sum', 'GST columns: the taxable value is more than quantity × price', ['L6'], { po: '002', lines: linesOf('002', { qty: 2, amount: 110000 }), cols: 'sr,item,qty,rate,taxable,gstp,gsta,gross' }),
  bad('no-line-total-price', 'Price 10% above the PO, only the taxable value on each line', ['L5'], { po: '002', lines: laptops(55000), cols: 'sr,item,hsn,qty,rate,taxable,gstp,gsta' }),
  // The colour is on the second line of the name. Only white helmets were ordered.
  ...(['top', 'bottom', 'middle'] as const).flatMap((valign) => [
    bad(`other-colour-${valign}`, `Yellow helmets under white ones, numbers at the ${valign}`, ['L1'], { po: '011', lines: [white, yellow], cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70, valign }),
    bad(`other-colour-first-${valign}`, `Yellow helmets above white ones, numbers at the ${valign}`, ['L1'], { po: '011', lines: [yellow, white], cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70, valign }),
  ]),
  bad('other-colour-heading', 'Yellow helmets under white ones, with a heading above the items', ['L1'], { po: '011', lines: [{ ...white, item: 'Safety items Safety Helmet White' }, yellow], cols: 'sr,item,qty,unit,rate,amount', itemWidth: 70 }),
])
