/** Who is billing, as printed on the invoice. Whether the name fits the tax number is decided in the rules. */
import { sameCompany } from '../company'
import { BUYER } from '../config'
import { BILL_TO } from './notices'
import { cells, textOf, type Row } from './rows'

export interface VendorName {
  name: string | null
  words: Row
  /** Other ways to read it: together with the line above or, when no line looks like a company name, every line at the top. */
  others: string[]
}

/** "Seller: ...", "Beneficiary: ..." or "For ..." in front of a name. */
const LABEL = /^(?:(?:(?:sold|issued|supplied) by|(?:seller|supplier|vendor|company|beneficiary|account|a\/?c)(?: (?:name|holder))?|from|name)\s*[:-]\s*|(?:sold by|issued by|for|from)\s+)/i
/** The same as a heading, with the name underneath. */
const HEADING = /^\W*(?:(?:sold|issued|supplied|billed) by|bill from|(?:seller|supplier|vendor)(?:['’]?s? (?:name|details))?|from)\W*$/i
const COMPANY = /\b(?:pvt|private|ltd|limited|llp|inc|company|co|enterprises|traders|stores|works|supplies)\b\.?$/i
/** What may stand behind the legal form: ", Jaipur", "(Regd.)" or "- Jaipur Branch". */
const BEHIND = /^(.*?\b(?:pvt|private|ltd|limited|llp|inc)\b\.?)(?:\s*[,;([|]|\s+[–—-]\s).*$/i
const ONLY_FORM = /^\W*(?:(?:pvt|private|p|ltd|limited|llp)\b\W*)+$/i
/** "Authorised dealer of Arvo India Pvt Ltd" names a company the vendor works with. */
const PARTNER = /^\W*(?:an?\s+)?(?:authori[sz]ed|official|exclusive|sole)\b|\b(?:dealers?|distributors?|stockists?|resellers?|partners?|agents?|franchisees?|members?|part|associates?|subsidiary)\s+(?:company\s+|firm\s+)?(?:of|for)\b/i
const FORM = /\b(?:pvt|private|ltd|limited|llp|inc)\b/i
/** "A GST Registered Company" and "Trusted by 500 stores" end like a company name but describe one. In a name, all words start with a capital. */
const isSlogan = (t: string) => !FORM.test(t) && (/^\W*(?:an?|your|our)\s/i.test(t) || (/[A-Z]/.test(t) && /(?:^|\s)(?!and\b|the\b)[a-z]{2,}/.test(t)))
/** "A brand of Aravalli Safety Products Pvt Ltd": the company behind the brand is the one that bills. */
const OWNER = /^\W*(?:an?\s+)?(?:brand|unit|division|trade\s?name)\s+(?:name\s+)?of\s+/i

function companyIn(text: string): string | null {
  const own = text.replace(LABEL, '')
  const name = own.match(BEHIND)?.[1] ?? own
  // Any other label in front, such as "Transporter:", means it is somebody else.
  return COMPANY.test(name) && !name.includes(':') && !PARTNER.test(name) && !isSlogan(name) && !sameCompany(name, BUYER.name) ? name : null
}

/** `table` is a row of the item table. The name is looked for on that page first, because a cover letter can come before the invoice. */
export function vendorName(rows: Row[], table: Row | undefined): VendorName {
  const pages = [...new Set([table?.[0].page ?? 0, 0])].map((page) => rows.filter((row) => row[0].page === page))
  let lines: Row[] = []
  for (const page of pages) {
    const billTo = page.findIndex((row) => cells(row).some((c) => BILL_TO.test(textOf(c))))
    const top = page.slice(0, billTo > 0 ? billTo : 8).map((row) => cells(row, 1.6))
    const over = (r: number, cell: Row) => top[r - 1]?.find((c) => c[0].x0 < cell.at(-1)!.x1 && c.at(-1)!.x1 > cell[0].x0)
    for (const [r, row] of top.entries()) {
      for (const cell of row) {
        const name = companyIn(textOf(cell))
        if (!name || OWNER.test(name)) continue
        // A long name can go on in the next line, with "Pvt Ltd" or more under the first part.
        const above = over(r, cell)
        const long = above && `${textOf(above).replace(LABEL, '')} ${name}`
        if (long && ONLY_FORM.test(name)) return { name: long, words: [...above, ...cell], others: [] }
        return { name, words: cell, others: long ? [long] : [] }
      }
    }
    for (const [r, row] of page.entries()) {
      for (const cell of cells(row)) {
        const below = HEADING.test(textOf(cell)) && cells(page[r + 1] ?? [], 1.6).find((c) => c[0].x0 < cell.at(-1)!.x1 && c.at(-1)!.x1 > cell[0].x0)
        const name = below && companyIn(textOf(below))
        if (below && name) return { name, words: below, others: [] }
      }
    }
    for (const cell of top.flat()) {
      const owner = OWNER.test(textOf(cell)) && companyIn(textOf(cell).replace(OWNER, ''))
      if (owner) return { name: owner, words: cell, others: [] }
    }
    if (!lines.length) lines = top.flat()
  }
  // With no name at the top, for example because it is part of a logo, the payment details and the signature still say who is billing.
  for (const cell of rows.flatMap((row) => cells(row, 1.6))) {
    const name = LABEL.test(textOf(cell)) && companyIn(textOf(cell))
    if (name) return { name, words: cell, others: [] }
  }
  // A name without "Pvt Ltd" looks like any other line, so all of them are kept for comparing with our record.
  const plain = lines.map((c) => textOf(c).replace(LABEL, ''))
  // "Pvt Ltd Jaipur" and "Pvt Ltd CIN: ...": the name ends at the legal form, whatever follows.
  const untilForm = (t: string) => t.match(/^.*?\b(?:ltd|limited|llp|inc)\b/i)?.[0] ?? t
  return { name: null, words: [], others: [...new Set(plain.flatMap((t) => [t, t.split(/\s*[,;([|]|\s+[–—-]\s/)[0], untilForm(t)]))].filter((t) => /[a-z]{3}/i.test(t)) }
}
