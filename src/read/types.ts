/** A word on the page and where it sits. Digital PDFs and OCR both produce these, so everything after this point is shared. */
export interface Word {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  confidence: number // 0 to 100. Digital PDFs are always 100.
}

export interface PageWords {
  width: number
  height: number
  words: Word[]
}

/** Where a value was found, as fractions of the page, so the screen can draw a box around it. */
export interface Box {
  label: string
  page: number
  x: number
  y: number
  w: number
  h: number
}

export interface ReadLine {
  poReference: string | null // printed on the line or in a heading above it
  itemCode: string | null
  description: string
  /** The name together with the text on the next lines, shortest first. That text can be the rest of the name or a remark. */
  otherNames?: string[]
  quantity: number | null
  unit: string | null
  unitPrice: number | null
  lineDiscount: number
  lineTotal: number | null
}

export interface Amount {
  label: string
  amount: number
}

export interface ReadInvoice {
  invoiceNumber: string | null
  invoiceDate: string | null // YYYY-MM-DD
  currency: string
  vendorName: string | null
  /** Other ways to read the vendor's name, for comparing with our record. */
  vendorNames?: string[]
  vendorGstin: string | null
  poNumbers: string[]
  /** Printed in a remark about something else, so not used. */
  mentionedPOs?: string[]
  /** The first account and IFSC printed. The lists hold every one, because a new account is sometimes added next to the old one. */
  bankAccount: string | null
  bankIfsc: string | null
  bankAccounts?: string[]
  bankIfscs?: string[]
  /** Bank details that are printed but could not be read. */
  bankUnread?: string[]
  /** UPI IDs printed on the page. Our vendor record has none to compare them with. */
  upiIds?: string[]
  /** A sentence that asks to pay in another way than to the bank account we know. */
  otherWayToPay?: string | null
  /** "credit note", "quotation", "draft" and so on. Null for an invoice. */
  documentKind?: string | null
  /** The stamp or remark that says so. Null when it is in the title. */
  documentRemark?: string | null
  /** A stamp or sentence that says it was paid, and any amount shown as paid. */
  paidRemark?: string | null
  paidAmount?: number
  billedTo?: 'US' | 'OTHER' | 'NOT_FOUND'
  billedToName?: string | null
  lines: ReadLine[]
  subtotal: number | null
  /** Taken off the whole invoice. Discounts already inside the item totals are left out. */
  discount: number
  charges: Amount[]
  taxes: Amount[]
  total: number | null
  /** Amounts printed under the total that nothing on the invoice explains, such as "Adv. recd. 5,000.00". */
  underTotal?: Amount[]
  /** What the invoice says about its prices: true for "incl. GST", false for "excl. GST", null when it says nothing. */
  pricesIncludeTax: boolean | null
  /** Values that could not be read but follow from the others, in plain words. */
  workedOut?: string[]
  unsure: string[] // key fields the OCR was not confident about
  boxes: Box[]
}

export type Method = 'PDF_TEXT' | 'OCR'

/** Raise this when the reader learns something new. "Check again" then reads the file afresh instead of reusing the old text. */
export const READER_VERSION = 6

export interface Reading {
  /** Missing on files read before versions were kept. */
  version?: number
  invoice: ReadInvoice
  method: Method
  notes: string[] // what was done to the file, in plain words
  /** For each page, the corners of the paper in the photo as fractions, or null if the page was already flat. */
  corners: ([number, number][] | null)[]
}

export class ReadFailed extends Error {}
