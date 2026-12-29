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
  vendorGstin: string | null
  poNumbers: string[]
  bankAccount: string | null
  bankIfsc: string | null
  lines: ReadLine[]
  subtotal: number | null
  /** Taken off the whole invoice. Discounts already inside the item totals are left out. */
  discount: number
  charges: Amount[]
  taxes: Amount[]
  total: number | null
  /** What the invoice says about its prices: true for "incl. GST", false for "excl. GST", null when it says nothing. */
  pricesIncludeTax: boolean | null
  /** Values that could not be read but follow from the others, in plain words. */
  workedOut?: string[]
  unsure: string[] // key fields the OCR was not confident about
  boxes: Box[]
}

export type Method = 'PDF_TEXT' | 'OCR'

/** Raise this when the reader learns something new. "Check again" then reads the file afresh instead of reusing the old text. */
export const READER_VERSION = 3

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
