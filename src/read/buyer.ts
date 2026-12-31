/** Who the invoice is for. A sister company carries our name inside its own, so the whole name has to agree and not just a part of it. */
import { sameCompany } from '../company'
import { BUYER } from '../config'
import { cells, fromPicture, squeeze, textOf, type Row, type Token } from './rows'

export type BilledTo = 'US' | 'OTHER' | 'NOT_FOUND'

export const BILL_TO = /^\W*(?:(?:ship\w*|deliver\w*)\s*(?:and|&|\/)\s*)?(?:bill(?:ed)?|invoiced?|sold)\s*(?:(?:and|&|\/)\s*\w+\s*)?to\b|^\W*(?:buyer|recipient|details of (?:receiver|recipient))(?:['’]?s?\s+(?:name|details|address)\b.*|\s*[:(].*|\W*)$|^\W*customer\W*$/i
const SHIP_TO = /^\W*(?:ship\w*|deliver\w*|dispatch\w*|consignee)\b/i
const OUR_PAN = BUYER.gstin.slice(2, 12) // the same company in every state
const OUR_WORDS = BUYER.name.replace(/\b(?:pvt|private|ltd|limited|llp|inc)\b\.?/gi, '').trim()
const OUR_NAME = squeeze(OUR_WORDS)

/** The legal form behind a name: "Pvt Ltd", "(P) Ltd.", "PVT.LTD.", "LLP". */
const FORM = String.raw`(?:(?:\(?\s*(?:pvt|private|p)\b[\s.)]*)?(?:ltd|limited)\b|(?:pvt|private)\b|(?:llp|llc|inc|incorporated|corp|corporation)\b)`
const HAS_FORM = new RegExp(String.raw`\b(?:ltd|limited|llp|llc|inc|incorporated|corporation)\b`, 'i')
const STARTS_WITH_FORM = new RegExp(String.raw`^[\s.,]*(${FORM})`, 'i')
/** Words that may stand in front of a name without being part of it. */
const IN_FRONT = /(?:[^\w\s)]|\b(?:to|name|m\/s|messrs|the|for|of|at|by|from|customer|buyer|client|party|attn|attention|dept|department|accounts|payable|manager))\s*$/i
/** A branch or an address may follow a name without being part of it. */
const PLACE = /\b(?:branch|office|warehouse|unit|division|depot|godown|floor|road|street|plant|site|outlet|showroom|a\/c|account|attn|gstin|pan|dated?)\b/i

/** NEAR is our name with something that may or may not make it another company. Our tax number settles it. */
type Whose = 'OURS' | 'NEAR' | 'OTHER'
interface Named {
  whose: Whose
  name: string
  /** Our name was found in it, so the words around it count. Without this it is another company, or too badly misread. */
  ours: boolean
}

/** One slip of the keyboard: a letter that is wrong, missing or typed twice, or two letters swapped. "West" for "Crest" is more than that. */
function oneSlip(a: string, b: string): boolean {
  const short = Math.min(a.length, b.length)
  let start = 0, end = 0
  while (start < short && a[start] === b[start]) start++
  while (end < short - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)]
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y === x[1] + x[0])
}

/** Where `name` is printed in `text`, as [start, end], or null. Pictures may have a letter or two misread. */
function find(text: string, name: string, mistakes: number, from = 0): [number, number] | null {
  const exact = text.indexOf(name, from)
  if (exact >= 0 || !mistakes) return exact >= 0 ? [exact, exact + name.length] : null
  // The name may start anywhere, so each cell holds the number of mistakes and the start that belongs to it.
  let row = Array.from({ length: text.length - from + 1 }, (_, j) => ({ cost: 0, start: j }))
  for (let i = 1; i <= name.length; i++) {
    const next = [{ cost: i, start: 0 }]
    for (let j = 1; j < row.length; j++) {
      const swap = { cost: row[j - 1].cost + (name[i - 1] === text[from + j - 1] ? 0 : 1), start: row[j - 1].start }
      const drop = { cost: row[j].cost + 1, start: row[j].start }, extra = { cost: next[j - 1].cost + 1, start: next[j - 1].start }
      next[j] = [swap, drop, extra].reduce((a, b) => (b.cost < a.cost ? b : a))
    }
    row = next
  }
  let end = 0
  row.forEach((c, j) => { if (c.cost <= row[end].cost) end = j })
  return row[end].cost <= mistakes ? [from + row[end].start, from + end] : null
}
const contains = (text: string, name: string, mistakes: number) => find(text, name, mistakes) !== null

/** Our name was found. Do the words around it make it another company? `below` is the row under it, because long names wrap. */
function judge(before: string, behind: string, below: string): Whose {
  if (HAS_FORM.test(before)) return 'OTHER' // "Harbour Lane Stores Pvt Ltd, C/o ..."
  if (before.trim() && !IN_FRONT.test(before) && !/\d\S*\s*$/.test(before)) return 'OTHER' // "New Indus Crest Retail", but not "C-1044 Indus Crest Retail"
  if (/^[a-z]/i.test(behind) && !STARTS_WITH_FORM.test(behind)) return 'OTHER' // "Retailers"
  const rest = behind.trim() ? behind : below
  const form = rest.match(STARTS_WITH_FORM)?.[1]
  if (form) {
    const whole = /^\(?\s*(?:pvt|private)$/i.test(form.trim()) || sameCompany(`${OUR_WORDS} ${form.replace(/[().]/g, ' ')}`, BUYER.name)
    return whole ? 'OURS' : 'NEAR'
  }
  // What follows up to a comma, a dash or a number: "Ventures LLP", "(South) Pvt Ltd", "- Mysuru Branch"
  const more = rest.match(/^\s*(.*?)(?:[,;:|/]|\s[–—-]|\d|$)/)?.[1].trim() ?? ''
  const kind = more.match(/^\W*([a-z]+)\W+(?:ltd|limited)\b/i)?.[1].toUpperCase()
  if (kind && ['PVT', 'PRIVATE'].some((w) => oneSlip(kind, w))) return 'NEAR' // "Ptv Ltd"
  if (HAS_FORM.test(more)) return 'OTHER'
  if (!behind.trim() || !more || !/^[A-Z&]/.test(more) || PLACE.test(more)) return 'OURS'
  return 'NEAR'
}

/** The first company in these cells that is us, or looks like us. With our tax number (`taxed`) one typing mistake is allowed. With `anyone`, another company in front of it counts too. */
function firstName(group: Row[], mistakes: number, taxed: boolean, anyone = false): Named | null {
  const texts = group.map(textOf)
  // Without spaces, but every letter still knows its cell and its place in it.
  const letters = texts.flatMap((t, cell) => [...t].flatMap((ch, at) => (/[a-z0-9]/i.test(ch) ? [{ ch: ch.toUpperCase(), cell, at }] : [])))
  const all = letters.map((l) => l.ch).join('')
  const endsWord = (i: number) => !!letters[i] && !/[a-z0-9]/i.test(texts[letters[i].cell][letters[i].at + 1] ?? '')
  const startsWord = (i: number) => !!letters[i] && !/[a-z0-9]/i.test(texts[letters[i].cell][letters[i].at - 1] ?? '')
  const typed = (): [number, number] | null => {
    for (let i = 0; i < letters.length; i++) {
      if (!startsWord(i)) continue
      const size = [0, 1, -1].map((more) => OUR_NAME.length + more).find((n) => endsWord(i + n - 1) && oneSlip(all.slice(i, i + n), OUR_NAME))
      if (size) return [i, i + size]
    }
    return null
  }
  const place = (taxed ? typed() : null) ?? find(all, OUR_NAME, mistakes)
  // When the last letter of our name is lost in a picture, the first one of the next word can be taken for it: "Retai Pvt". The same goes for the front.
  if (place && startsWord(place[1] - 1) && !endsWord(place[1] - 1)) place[1]--
  if (place && endsWord(place[0]) && !startsWord(place[0])) place[0]++
  const first = place && letters[place[0]], last = place && letters[place[1] - 1]
  if (anyone) {
    const other = texts.slice(0, first ? first.cell : undefined).map((t) => t.replace(/^.*?\b(?:to|name|buyer|customer)\b[^:]*:\s*/i, '')).find((t) => HAS_FORM.test(t) && !t.includes(':'))
    if (other) return { whose: 'OTHER', name: other, ours: false }
  }
  if (!first || !last) return null
  const below = group[last.cell + 1]
  const under = below && below[0].x0 < group[last.cell].at(-1)!.x1 && below.at(-1)!.x1 > group[last.cell][0].x0 ? texts[last.cell + 1] : ''
  const before = texts[first.cell].slice(0, first.at)
  // In a picture, a line beside the text is easily read as a single letter.
  const whose = judge(mistakes ? before.replace(/(?:^|\s)\w\s+$/, ' ') : before, texts[last.cell].slice(last.at + 1), under)
  const wrapped = whose === 'OTHER' && !texts[last.cell].slice(last.at + 1).trim() ? ` ${under}` : ''
  return { whose, name: texts.slice(first.cell, last.cell + 1).join(' ').replace(/^.*?\bto\b\s*:\s*/i, '') + wrapped, ours: true }
}

/** `gstins` are all tax numbers on the page. The block under "Bill to" decides. Tax numbers are easy to copy, so on a digital page the name has to be there too. */
export function billedTo(rows: Row[], gstins: { value: string; word: Token }[]): { who: BilledTo; name: string | null } {
  const picture = fromPicture(rows), mistakes = picture ? 2 : 0
  const isUs = (gstin: string) => contains(gstin, OUR_PAN, mistakes)
  const decide = (found: Named, taxed: boolean): { who: BilledTo; name: string | null } => {
    const misread = picture && taxed && !found.ours && contains(squeeze(found.name), OUR_NAME, 5)
    return found.whose === 'OURS' || (taxed && found.whose === 'NEAR') || misread ? { who: 'US', name: null } : { who: 'OTHER', name: found.name }
  }
  const taxedAnywhere = gstins.some((g) => isUs(g.value))
  const anywhere = firstName(rows.flatMap((row) => cells(row)), mistakes, taxedAnywhere)
  for (let r = 0; r < rows.length; r++) {
    const heads = cells(rows[r])
    const at = heads.findIndex((c) => BILL_TO.test(textOf(c)))
    if (at < 0) continue
    // "Bill to" and "Ship to" often stand side by side, so stay in the column of the heading.
    const [left, right] = [heads[at][0].x0, heads.slice(at + 1).find((c) => SHIP_TO.test(textOf(c)))?.[0].x0 ?? Infinity]
    const block: Row[] = []
    for (let n = r; n < Math.min(rows.length, r + 8); n++) {
      const part = rows[n].filter((w) => w.x1 > left && w.x0 < right)
      if (n > r && part.length && SHIP_TO.test(textOf(part))) break
      block.push(part)
    }
    const words = block.flat()
    const printed = gstins.filter((g) => words.some((w) => w.x0 === g.word.x0 && w.y0 === g.word.y0 && w.page === g.word.page))
    const taxed = printed.some((g) => isUs(g.value))
    // Right under the heading any company counts. Further to the right there may be other parties, so there only our own name does.
    const height = heads[at][0].y1 - heads[at][0].y0
    const all = block.flatMap((row) => cells(row)), under = all.filter((c) => Math.abs(c[0].x0 - left) < 2 * height)
    const found = firstName(under, mistakes, taxed, true) ?? firstName(all, mistakes, taxed)
    if (found) return decide(found, taxed)
    if (taxed && picture) return { who: 'US', name: null }
    const name = block.slice(1).map(textOf).find((t) => /[a-z]{3}/i.test(t) && !/^\W*(?:attn|attention|kind attn|gstin)\b/i.test(t)) ?? null
    if (printed.length || name) return { who: printed.length || anywhere || taxedAnywhere || !picture ? 'OTHER' : 'NOT_FOUND', name }
  }
  if (anywhere) return decide(anywhere, taxedAnywhere)
  return { who: taxedAnywhere && picture ? 'US' : 'NOT_FOUND', name: null }
}
