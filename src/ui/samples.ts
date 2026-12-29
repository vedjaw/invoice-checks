export interface Sample {
  file: string
  title: string
  kind: 'PDF' | 'Scanned PDF' | 'Scan' | 'Picture' | 'Photo'
  expect: string
}
export interface SampleGroup {
  title: string
  about: string
  samples: Sample[]
}

export const SAMPLE_GROUPS: SampleGroup[] = [
  {
    title: 'One invoice, many POs',
    about: 'Each PO on the invoice gets its own decision.',
    samples: [
      { file: '01-one-po.pdf', title: 'Clean invoice, 1 PO', kind: 'PDF', expect: 'Approved, with a discount and freight' },
      { file: '02-three-pos.pdf', title: '3 POs, all correct', kind: 'PDF', expect: 'All 3 approved' },
      { file: '03-three-pos-one-wrong.jpg', title: '3 POs, 1 is wrong', kind: 'Scan', expect: '2 approved, 1 on hold' },
    ],
  },
  {
    title: 'One PO, many invoices',
    about: 'PO-2026-002 is for 10 laptops. Run these in order and watch the balance.',
    samples: [
      { file: '04a-split-first.pdf', title: 'First 4 laptops', kind: 'PDF', expect: 'Approved, 6 left' },
      { file: '04b-split-second.jpg', title: 'Next 3 laptops', kind: 'Picture', expect: 'Approved, 3 left' },
      { file: '04c-split-third-photo.jpg', title: 'Last 3 laptops', kind: 'Photo', expect: 'Approved, 0 left' },
      { file: '05-over-billed.pdf', title: '2 more laptops', kind: 'PDF', expect: 'On hold, 12 of 10 billed' },
    ],
  },
  {
    title: 'Edge cases',
    about: 'Invoices that need more than a straight match.',
    samples: [
      { file: '06-duplicate-photo.jpg', title: 'First laptop invoice sent again', kind: 'Photo', expect: 'Rejected as a duplicate, if "First 4 laptops" ran before' },
      { file: '07-bank-changed-scan.pdf', title: 'Bank account changed', kind: 'Scanned PDF', expect: 'On hold, possible fraud' },
      { file: '08-no-po-photo.jpg', title: 'No PO number', kind: 'Photo', expect: 'On hold, suggests the right PO' },
      { file: '09-different-wording.pdf', title: "Vendor's own product names", kind: 'PDF', expect: 'Needs the AI helper, or a person' },
      { file: '10-tax-included.jpg', title: 'Tax already inside the prices', kind: 'Picture', expect: 'Approved, tax is taken out before comparing' },
      { file: '11-bundled-line.pdf', title: 'Several items billed as 1 lot', kind: 'PDF', expect: 'On hold until a person confirms the match' },
      { file: '12-discounts.pdf', title: 'Discounts on items and on the total', kind: 'PDF', expect: 'Approved, prices are compared before discounts' },
      { file: '13-discount-hides-price.jpg', title: 'Price increase hidden by a discount', kind: 'Picture', expect: 'On hold, though the total equals the PO' },
    ],
  },
]
export const sampleUrl = (file: string) => `samples/${file}`
