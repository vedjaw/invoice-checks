/** The right goods under a different name. All good, except the ones that only look like the right goods. */
import { linesOf } from './facts'
import { run, type Case } from './run'
import type { Line } from './sheet'

const named = (id: string, say: string, po: string, item: string, over: Partial<Case> = {}, line: Partial<Line> = {}): Case =>
  ({ id, say, look: { po, lines: linesOf(po, (l, i) => (i === 0 ? { item, is: l.item, ...line } : {})) }, expect: 'APPROVED', ...over })

run('wording', [
  named('model-with-space', 'Model number with a space: "A 5420"', '002', 'Arvo Laptop A 5420 14 inch'),
  named('inch-mark', '14" instead of 14-inch', '002', 'ARVO LAPTOP A5420 14"'),
  named('hyphen-dropped', '"Wi Fi" instead of "Wi-Fi", no model number', '016', 'Wi Fi Access Point AP 6100'),
  named('plural', 'Plural: "Safety Helmets White"', '011', 'Safety Helmets White', { ai: 'right' }),
  named('plural-no-ai', 'Plural, with the AI helper off', '011', 'Safety Helmets White'),
  named('joined-size', '"5L" instead of "5 L"', '013', 'Floor Cleaner Concentrate Citrus 5L'),
  named('brackets', 'Extra words in brackets', '010', 'Box File Foolscap (Make: Satluj)', { ai: 'right' }),
  named('starts-with-number', 'The name starts with a number, and there is no serial column', '008', '8 Seater Meeting Table', { look: { po: '008', cols: 'item,qty,unit,rate,amount', lines: linesOf('008', { item: '8 Seater Meeting Table', is: 'Meeting Table 8 Seater' }) } }),
  named('typo', 'A typing mistake: "Frist Aid Kit"', '012', 'Frist Aid Kit Wall Mounted', { ai: 'right' }),
  named('hsn-in-name', 'HSN written inside the name', '012', 'First Aid Kit Wall Mounted (HSN 3006)', { ai: 'right' }),
  named('different-words', 'A different name for the same goods', '012', 'Emergency medical box, wall type', { ai: 'right' }),

  // Not the right goods
  named('accessory', 'A charger that mentions the laptop model, at ₹1,500 instead of ₹50,000', '002', 'Charger for Arvo A5420', { expect: 'ON_HOLD', because: ['L5'] }, { price: 1500, qty: 2, is: null }),
  named('other-size', 'A 27-inch monitor billed against the 24-inch PO line', '001', 'Arvo Laptop A5420 14-inch', { expect: 'ON_HOLD', because: ['L1'], look: { po: '001', lines: linesOf('001', (_l, i) => (i ? { item: 'Arvo Monitor P2722H 27-inch', is: null } : {})) } }),
  named('wrong-ai-pick', 'Unknown goods, and an AI helper that suggests the wrong line', '013', 'Garden hose 20 m', { expect: 'ON_HOLD', because: ['L1'], ai: 'wrong' }, { is: null, unit: 'pcs', price: 900 }),
  named('ai-same-price', 'Unknown goods at the same price and unit, and an AI helper that agrees', '012', 'Assorted office supplies', { expect: 'ON_HOLD', because: ['L1'], ai: 'right', policy: true }),
  named('code-of-other-goods', 'The PO\'s item code printed beside completely different goods', '005', 'Executive Leather Sofa', { expect: 'ON_HOLD', policy: true, look: { po: '005', cols: 'sr,code,item,qty,unit,rate,amount', lines: linesOf('005', { item: 'Executive Leather Sofa', is: null }) } }),
  named('extra-line', 'An item that is not on the PO', '012', '', { expect: 'ON_HOLD', because: ['L1'], look: { po: '012', lines: [...linesOf('012'), { item: 'Extended warranty 3 years', is: null, qty: 1, unit: 'nos', price: 2000 }] } }),
])
