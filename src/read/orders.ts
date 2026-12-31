/** PO numbers: the ways they are written, and which of them the invoice bills. */
import { cells, textOf, type Row, type Token } from './rows'

const asDigits = (t: string) => t.replace(/[OQD]/gi, '0').replace(/[Il|]/g, '1')

/** 2026-012, 2026/012, 2026 012 or 2026012, with O read as 0. Not the start of a longer number such as 2026/012/3. */
const NUMBER = String.raw`(2[O0]\d{2})\s*[-–—_/.\\| ]?\s*([\dOIl]{3})\b(?![/.](?!2[O0]\d{2})\d)`
/** "PO", also with dots, a space, or its O read twice. */
const PREFIX = String.raw`\bP\.?\s?[O0]{1,2}(?![a-z])`
const LABEL = String.raw`(?:\bP\.?\s?O\.?s?(?![a-z])|\bpurchase\s+orders?\b|\b(?:buyer['’]?s?|customer['’]?s?|cust\.?|client['’]?s?|your)\s+(?:(?:purchase\s+)?orders?\b|P\.?\s?O\.?s?(?![a-z])))(?:[\s./-]*(?:(?:nos?|numbers?|num|ref|reference|id|date|dt)\b|&|\band\b)\.?(?:\(s\))?)*`
const GAP = String.raw`[\s.:#=/\\|_()–—-]*`
const FIRST = new RegExp(String.raw`(?:${LABEL}${GAP})?${PREFIX}${GAP}${NUMBER}|(?:${LABEL}${GAP}){1,2}${NUMBER}`, 'gi')
/** "PO Nos: 2026-005, 2026-006 and 2026-007": the ones behind the first have no label of their own. */
const MORE = new RegExp(String.raw`\s*(?:[,;&+/]|\band\b)[\s,&]*(?:\band\s+)?${NUMBER}`, 'iy')

const BARE = new RegExp(String.raw`(?:${PREFIX}[\s#/_.-]*)?${NUMBER}$`, 'i')

/** `from` includes the label, `number` is where the number itself starts. */
interface Place {
  po: string
  from: number
  number: number
  to: number
}
function places(text: string): Place[] {
  const out: Place[] = []
  const add = (year: string, number: string, from: number, to: number) => out.push({ po: `PO-${asDigits(year)}-${asDigits(number)}`, from, number: from + text.slice(from, to).search(BARE), to })
  for (const m of text.matchAll(FIRST)) {
    if (m.index < (out.at(-1)?.to ?? 0)) continue
    let to = m.index + m[0].length
    add(m[1] ?? m[3], m[2] ?? m[4], m.index, to)
    for (;;) {
      MORE.lastIndex = to
      const next = MORE.exec(text)
      if (!next) break
      add(next[1], next[2], to, (to += next[0].length))
    }
  }
  return out
}

/** Every PO number in this text as PO-2026-001. A number without "PO" counts only behind a label such as "PO No:", because it could just as well be an invoice number. */
export const findPOs = (text: string): string[] => places(text).map((p) => p.po)

/** The words of each PO number in a row, with or without its label. */
export function poWords(row: Row, label = false): Token[][] {
  let at = 0
  const words = row.map((w) => {
    const from = at
    at += w.text.length + 1
    return { w, from, to: from + w.text.length }
  })
  return places(textOf(row)).map((p) => words.filter((x) => x.from < p.to && x.to > (label ? p.from : p.number)).map((x) => x.w))
}

const ONLY_LABEL = new RegExp(`^\\W*${LABEL}${GAP}$`, 'i')
const VALUE = new RegExp(`^\\W*${NUMBER}`, 'i')
/** A cell that starts with a number, with or without "PO". */
const valueIn = (cell: Row): { pos: string[]; words: Row } | null => {
  const text = textOf(cell)
  return VALUE.test(text) ? { pos: findPOs(`PO ${text}`), words: cell } : null
}
const overlap = (a: Row, x0: number, x1: number) => a[0].x0 < x1 && a.at(-1)!.x1 > x0

/** "2026-012" beside or under a cell that holds only the label, such as "Buyer's Order No." */
export function underLabels(rows: Row[]): { pos: string[]; words: Row }[] {
  return rows.flatMap((row, r) => {
    const all = cells(row)
    return all.flatMap((cell, i) => {
      if (!ONLY_LABEL.test(textOf(cell))) return []
      const below = cells(rows[r + 1] ?? []).find((c) => overlap(c, cell[0].x0, cell.at(-1)!.x1))
      return (all[i + 1] && valueIn(all[i + 1])) ?? (below && valueIn(below)) ?? []
    })
  })
}

/** The number of a row in a column of PO numbers. */
export function inColumn(row: Row, column: { x0: number; x1: number }): { pos: string[]; words: Row } | null {
  const cell = cells(row).find((c) => overlap(c, column.x0, column.x1) && valueIn(c))
  return cell ? valueIn(cell) : null
}

// ---------------------------------------------------------------- billed, or only mentioned

/** Words that can stand between the start and the number when the invoice says what it bills: "Against your order PO-2026-012". */
const FILLER = /^\W*(?:(?:our|your|the|this|goods|supply|supplied|items?|materials?|invoice|bill|billed|against|for|under|towards|vide|as\s+per|ref|reference|purchase|orders?|p\.?\s?o|nos?|numbers?|and)\b\W*)*$/i
/** "PO-2026-002 was delivered in full" tells something about a PO. */
const TELLS = /\b(?:is|are|was|were|has|have|had|will|would|shall|should|can|may|remains?)\b/i
const ELSEWHERE = /\b(?:replac\w*|return\w*|exchang\w*|substitut\w*|reject\w*|earlier|previous\w*|prior|last|old|older|already|clos(?:ed|ure)|cancel\w*|instead|lieu|separate\w*|pending|balance|remaining|rest|next|future|will|was|were|been|thank\w*|not|never|another|other|same|similar|continuation|further|compar\w*|prices?|rates?|credit|debit|warranty|follow\w*)\b/i
const COVERS = /\b(?:this\s+(?:invoice|bill)|covers?|covering|includes?|including|(?:suppl(?:y|ied)|goods|billed|delivered)\s+(?:against|under|as\s+per))\b/i
const LINKS = /^(?:[\s,;&+/()]|\band\b)+|(?:[\s,;&+/()]|\band\b)+$/gi
const DATE_WORDS = /\([^)]*\)|\b(?:dated?|dt|on|of|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b\d+(?:st|nd|rd|th)\b/gi

/** Where a row stands. Under the table most sentences are remarks. A heading in the table groups the items below it. */
export type Part = 'above' | 'table' | 'below'

/** Does the invoice bill the PO at this place in `text`, or only mention it? */
function bills(text: string, p: Place, all: Place[], part: Part): boolean {
  // Only its own sentence. "Ref." and "No." do not end one.
  const start = [...text.slice(0, p.from).matchAll(/(?:[a-z]{4,}|\d)[.;!?]\s+(?=[A-Z]|$)/g)].at(-1)
  const from = start ? start.index + start[0].length : 0
  const end = text.slice(p.to).search(/[.;!?](?:\s+[A-Z]|\s*$)/)
  const to = end < 0 ? text.length : p.to + end
  const without = (a: number, b: number) => [...text.slice(a, b)].filter((_, i) => !all.some((o) => a + i >= o.from && a + i < o.to)).join('')
  const before = without(from, p.from), after = without(p.to, to).replace(LINKS, '')
  if (ELSEWHERE.test(before) || TELLS.test(after)) return false
  if (FILLER.test(before)) return part !== 'below' || !/[a-z]{2}/i.test(after.replace(DATE_WORDS, ''))
  return !ELSEWHERE.test(after) && (part === 'table' || COVERS.test(before))
}

/** The PO numbers in one row that the invoice bills, and the ones it only mentions. `above` is the row before it. */
export function sortPOs(row: Row, part: Part, above: Row = []): { billed: string[]; mentioned: string[] } {
  const billed: string[] = [], mentioned: string[] = []
  // A number can be split over two cells when its parts are printed far apart.
  const parts = cells(row).some((c) => findPOs(textOf(c)).length) ? cells(row) : [row]
  for (const cell of parts) {
    const own = textOf(cell), mine = findPOs(own)
    if (!mine.length) continue
    // A remark can go on in the next row: "... returned in October against" and "PO-2026-002."
    const before = cells(above).find((c) => overlap(c, cell[0].x0, cell.at(-1)!.x1))
    const goesOn = part === 'below' && before && before.length >= 4 && !/[.:;!?]\W*$/.test(textOf(before)) && !/^[^\d]*:/.test(own)
    const text = goesOn ? `${textOf(before)} ${own}` : own
    const all = places(text)
    for (const p of all) if (mine.includes(p.po)) (bills(text, p, all, part) ? billed : mentioned).push(p.po)
  }
  return { billed, mentioned }
}
