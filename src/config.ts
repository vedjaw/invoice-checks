/** Limits the checks use. Change them here and nowhere else. */
export const RULES = {
  maxAmount: 1e10, // ₹1,000 crore. Anything larger was misread, for example a phone number read as a price
  maxQuantity: 1e7,
  pricePct: 2, // a line price may be up to 2% over the PO
  lowPricePct: 50, // a line price this far under the PO is probably another item, or priced per another unit
  priceInvoiceCap: 1000, // small price increases together, per invoice, in rupees
  chargesPct: 5, // freight and other charges, as a share of goods
  chargesCap: 5000,
  gstPct: 18,
  rounding: 1,
}

/** The company receiving the invoices. Its tax number is printed on every invoice too, so the reader must ignore it. */
export const BUYER = { name: 'Indus Crest Retail Pvt Ltd', gstin: '29AABCI1234P1Z0' }

export const MAX_FILE_MB = 10
export const MAX_PAGES = 10
