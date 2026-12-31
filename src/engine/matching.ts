/**
 * Pairing an invoice line with a PO line. Rules first, AI last:
 *   1. same item code   2. same words   3. same model number   4. AI suggestion, only if code can back it up
 */
import { RULES } from '../config'

export interface POLine {
  po_line_id: string
  po_id: string
  item_code: string | null
  description: string
  quantity_ordered: number
  cancelled_quantity: number
  received: number
  unit_of_measure: string
  unit_price: number
}

export interface InvoiceLine {
  line_no: number
  po_reference: string | null
  item_code: string | null
  description: string
  /** The name together with the text on the next lines, shortest first. */
  other_names?: string[]
  quantity: number | null
  unit: string | null
  unit_price: number | null
  line_discount: number
  line_total: number | null
  /** The price and total without tax and before discounts, which is how POs are priced. */
  net_price: number | null
  net_total: number | null
}

export type MatchMethod = 'ITEM_CODE' | 'SAME_WORDS' | 'MODEL_NUMBER' | 'AI' | 'MANUAL'
export interface Match {
  line: InvoiceLine
  poLine: POLine | null
  method: MatchMethod | null
  evidence: string
  /** The name that matched, when it takes more than one line on the invoice. */
  name?: string
  /** Set when a person confirmed that one invoice line covers several PO lines. `poLine` is then empty. */
  bundle?: Use[]
}
/** How much of a PO line an invoice line uses up. */
export interface Use {
  poLine: POLine
  quantity: number
}
export const usesOf = (m: Match): Use[] => m.bundle ?? (m.poLine ? [{ poLine: m.poLine, quantity: m.line.quantity ?? 0 }] : [])

/** Stored instead of a PO line when a person confirms a bundle. */
export const REST_OF_PO = 'REST_OF_PO'

const SHORT_FORMS: Record<string, string> = { nb: 'notebook', mon: 'monitor', kb: 'keyboard', in: 'inch', inches: 'inch', w: 'with', blk: 'black', wht: 'white', ltr: 'l', litre: 'l', litres: 'l' }
const UNIT_NAMES: Record<string, string> = {
  pc: 'pcs', piece: 'pcs', pieces: 'pcs', nos: 'pcs', no: 'pcs', ea: 'pcs', each: 'pcs', unit: 'pcs', units: 'pcs',
  kgs: 'kg', boxes: 'box', packs: 'pack', pairs: 'pair', cans: 'can', sets: 'set', rolls: 'roll',
  lots: 'lot', ls: 'lot', lumpsum: 'lot', job: 'lot', jobs: 'lot',
}

/** KTS-0987 and "kts 0987" both become KTS0987. */
export const cleanNumber = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Lower case, no punctuation, short forms expanded, word order ignored. */
export function cleanText(text: string): string {
  const words = text.toLowerCase().match(/[a-z]+\d+[a-z0-9]*|\d+(?:\.\d+)?|[a-z]+/g) ?? []
  return words.map((w) => SHORT_FORMS[w] ?? w).sort().join(' ')
}

export function cleanUnit(unit: string | null): string | null {
  const key = unit?.toLowerCase().replace(/[ .]/g, '')
  return key ? (UNIT_NAMES[key] ?? key) : null
}

/** "IT equipment, 1 lot": one price for several items, so there is no single PO line to compare it with. */
export function isBundle(line: InvoiceLine): boolean {
  if (cleanUnit(line.unit) === 'lot') return true
  return (line.quantity ?? 1) <= 1 && /\b(?:1|one)\s+lot\b|\blump\s?sum\b|\bas per (?:the |your )?(?:p\.?\s?o\b|purchase order|order)/i.test(line.description)
}

/** Things like A5420, P2422H or OC-210. Sizes such as 24-inch are not model numbers. */
export function modelNumbers(text: string): string[] {
  return (text.match(/\b(?:[A-Za-z]{1,5}-?\d{3,}[A-Za-z]{0,3}|\d{4,}[A-Za-z]{0,3})\b/g) ?? []).map((m) => m.replace('-', '').toUpperCase())
}
const sharedModel = (a: string, b: string) => modelNumbers(a).find((m) => modelNumbers(b).includes(m))

/** Steps 1 to 3. Returns null unless exactly one PO line fits, so a tie is never guessed. */
export function matchByRules(line: InvoiceLine, candidates: POLine[]): Match | null {
  const only = (test: (p: POLine) => boolean) => {
    const fits = candidates.filter(test)
    return fits.length === 1 ? fits[0] : null
  }
  if (line.item_code) {
    const p = only((c) => c.item_code !== null && cleanNumber(c.item_code) === cleanNumber(line.item_code!))
    if (p) return { line, poLine: p, method: 'ITEM_CODE', evidence: `Same item code ${p.item_code}` }
  }
  const words = only((c) => cleanText(c.description) === cleanText(line.description))
  if (words) return { line, poLine: words, method: 'SAME_WORDS', evidence: 'Same words once case, order and short forms are ignored' }
  // A name on two lines, or a name with a remark under it. Only the exact words of one PO line count.
  const other = (c: POLine) => line.other_names?.find((n) => cleanText(n) === cleanText(c.description))
  const exact = only((c) => other(c) !== undefined)
  if (exact) return { line, poLine: exact, method: 'SAME_WORDS', name: other(exact), evidence: 'Same words, with the name on more than one line' }
  const model = only((c) => sharedModel(c.description, line.description) !== undefined)
  if (model) return { line, poLine: model, method: 'MODEL_NUMBER', evidence: `Same model number ${sharedModel(model.description, line.description)}` }
  return null
}

/** Is there hard evidence, apart from the wording, that this PO line fits? */
export function evidenceFor(line: InvoiceLine, p: POLine): string | null {
  if (modelNumbers(p.description).length && modelNumbers(line.description).length) {
    const shared = sharedModel(p.description, line.description)
    return shared ? `same model number ${shared}` : null
  }
  if (line.net_price === null || cleanUnit(line.unit) !== cleanUnit(p.unit_of_measure)) return null
  return Math.abs(line.net_price - p.unit_price) <= (p.unit_price * RULES.pricePct) / 100 ? 'same unit and matching price' : null
}

/** The AI only suggests. Exactly one PO line must fit the evidence, and it must be the one the AI picked. */
export function checkSuggestion(line: InvoiceLine, poLineId: string | null, candidates: POLine[]): Match {
  const no = (evidence: string): Match => ({ line, poLine: null, method: null, evidence })
  const picked = candidates.find((c) => c.po_line_id === poLineId)
  if (!picked) return no(`The AI found no PO line that fits "${line.description}".`)
  const evidence = evidenceFor(line, picked)
  if (!evidence) return no(`The AI suggested "${picked.description}" for "${line.description}", but the model number, unit or price does not back it up.`)
  if (candidates.filter((c) => evidenceFor(line, c)).length > 1) return no(`More than one PO line could fit "${line.description}".`)
  return { line, poLine: picked, method: 'AI', evidence: `AI suggestion, confirmed by the ${evidence}` }
}
