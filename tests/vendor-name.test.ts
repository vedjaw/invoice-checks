/** Which text on the page is the vendor's name. A name that is not theirs must still be held, see boxed.test.ts and rules.test.ts. */
import { expect, test } from 'vitest'
import { sameCompany } from '../src/company'
import { parseInvoice } from '../src/read/parse'
import { page } from './layout'

const VENDOR = 'Kaveri Tek Supplies Pvt Ltd'
type Rows = [number, string][][]
const read = (...top: Rows) => parseInvoice(page([...top, [[0, 'GSTIN: 29AAKCK4821M1Z5']], [[0, 'Bill to']], [[0, 'Indus Crest Retail Pvt Ltd']], [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']]]))
const agrees = (...top: Rows) => {
  const { vendorName, vendorNames = [] } = read(...top)
  return [vendorName, ...vendorNames].some((n) => n && sameCompany(n, VENDOR))
}
const line = (text: string): [number, string][] => [[0, text]]

test.each([
  ['a town behind it', [line('Kaveri Tek Supplies Pvt Ltd, Bengaluru')]],
  ['(Regd.)', [line('Kaveri Tek Supplies Pvt Ltd (Regd.)')]],
  ['a certificate behind it', [line('Kaveri Tek Supplies (P) Ltd. (An ISO 9001 Company)')]],
  ['a branch behind it', [line('Kaveri Tek Supplies Private Limited - Bengaluru Branch')]],
  ['no legal form', [line('Kaveri Tek Supplies')]],
  ['no legal form, a town behind it', [line('KAVERI TEK SUPPLIES, Bengaluru')]],
  ['"Private Limited" in the next line', [line('Kaveri Tek Supplies'), line('Private Limited')]],
  ['the name over two lines', [line('Kaveri Tek'), line('Supplies Pvt Ltd')]],
  ['a brand above it', [line('KAVERI'), line('A brand of Kaveri Tek Supplies Pvt Ltd')]],
  ['a dealer line above it', [line('Authorised dealer: Arvo India Pvt Ltd'), line(VENDOR)]],
  ['a dealer line without a colon', [line('Authorised dealer of Arvo India Pvt Ltd'), line(VENDOR)]],
  ['another label above it', [line('Transporter: Northline Freight Works Pvt Ltd'), line(VENDOR)]],
  ['a slogan above it', [line('Trusted by 500 stores'), line(VENDOR)]],
  ['another slogan above it', [line('A GST Registered Company'), line(VENDOR)]],
  ['a group above it', [line('An associate company of Rajputana Holdings Pvt Ltd'), line(VENDOR)]],
  ['a tax number behind it', [line('Kaveri Tek Supplies Pvt Ltd CIN: U00000KA2001PTC000000')]],
  ['side by side with the buyer', [[[0, 'Sold by'], [300, 'Bill to']], [[0, VENDOR], [300, 'Indus Crest Retail Pvt Ltd']]]],
] as [string, Rows][])('our vendor, printed with %s', (_say, top) => {
  expect(agrees(...top)).toBe(true)
})

test.each([
  ['another company', [line('Kaveri Studio Pvt Ltd')]],
  ['another company, with a town', [line('Kaveri Studio Pvt Ltd, Bengaluru')]],
  ['one letter different', [line('Kaveri Tec Supplies Pvt Ltd')]],
  ['one word more', [line('Kaveri Tek Supplies India Pvt Ltd')]],
  ['another legal form', [line('Kaveri Tek Supplies LLP')]],
  ['another company that is a dealer of our vendor', [line('Kaveri Studio Pvt Ltd'), line('Authorised dealer of Kaveri Tek Supplies Pvt Ltd')]],
  ['only a dealer line with our vendor', [line('KAVERI STUDIO'), line('Authorised dealer: Kaveri Tek Supplies Pvt Ltd')]],
  ['a shop above our vendor', [line('Harbour Lane Stores'), line(VENDOR)]],
  ['another company above our vendor', [line('Kaveri Studio Pvt Ltd'), line(VENDOR)]],
  ['no name at all', [line('TAX INVOICE')]],
] as [string, Rows][])('not our vendor: %s', (_say, top) => {
  expect(agrees(...top)).toBe(false)
})

test('a cover letter on the first page does not hide the name on the invoice', () => {
  const letter = page([line('Dear Accounts Team,'), line('Please find our invoice attached to this letter.'), line('Kind regards, Billing')])
  const invoice = page([line(VENDOR), line('Bill to'), line('Indus Crest Retail Pvt Ltd'), [[0, 'Description'], [250, 'Qty'], [350, 'Rate'], [450, 'Amount']]])
  expect(parseInvoice([...letter, ...invoice]).vendorName).toBe(VENDOR)
})
