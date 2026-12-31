/** Reading dates. Day first, as printed in India, unless the month is a word or the year comes first. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b`
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`
/** Not in the middle of a longer number, such as 22/12/045 or 1 Dec 70,000. */
const START = String.raw`(?<![\w/-]|\d[.,])`, END = String.raw`(?![\w/-]|[.,]\d)`

type Parts = [year: string, month: string, day: string]
const SHAPES: [RegExp, (m: RegExpMatchArray) => Parts][] = [
  // 22 Dec 2026, 22-Dec-26, 22Dec2026, 22 Dec '26, 22nd of December, 2026
  [new RegExp(String.raw`${START}${DAY}[\s\-/.,]*(?:of\s+)?((?=[a-z])${MONTH.replace(/\\b$/, '')})(?![a-z])[\s\-/.,']*(\d{4}|\d{2})${END}`, 'i'), (m) => [m[3], m[2], m[1]]],
  // 22 Dee 2026: a month that was read wrongly. It is a date, but not one that can be used.
  [new RegExp(String.raw`${START}${DAY}[\s\-/.,]+([a-z]{3,9})[\s\-/.,]+(20\d{2})${END}`, 'i'), (m) => [m[3], m[2], m[1]]],
  // December 22, 2026
  [new RegExp(String.raw`\b(${MONTH})[\s.]*${DAY}[\s,.]+(\d{4})${END}`, 'i'), (m) => [m[3], m[1], m[2]]],
  // 2026-12-22, 2026/12/22
  [new RegExp(String.raw`${START}(\d{4})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{1,2})(?![\d/-])`), (m) => [m[1], m[2], m[3]]],
  // 22/12/2026, 22 / 12 / 2026, 22.12.26
  [new RegExp(String.raw`${START}(\d{1,2})\s?[-/.,]\s?(\d{1,2})\s?[-/.,]\s?(\d{4}|\d{2})${END}`), (m) => [m[3], m[2], m[1]]],
]

/** 31 November and the year 0026 do not exist, and the database refuses the first. */
export const isDate = (date: string) => /^20\d\d-/.test(date) && new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) === date

const first = (text: string) => SHAPES.map(([shape, parts]) => ({ m: text.match(shape), parts })).filter((x) => x.m).sort((a, b) => a.m!.index! - b.m!.index!)[0]

/** The first thing on this text that is written like a date, as it is printed. It need not exist: "31/11/26" is a date with a mistake, not a missing one. */
export const dateIn = (text: string): string | null => first(text)?.m![0] ?? null

const AT_END = SHAPES.map(([shape]) => new RegExp(String.raw`(?:${shape.source})\W*$`, 'i'))
/** Does a date stand at the end? Then the last number is a year and not an amount. */
export const endsWithDate = (text: string): boolean => AT_END.some((re) => toDate(text.match(re)?.[0] ?? '') !== null)

/** The first date in this text as YYYY-MM-DD. */
export function toDate(text: string): string | null {
  const found = first(text)
  if (!found) return null
  const [year, month, day] = found.parts(found.m!)
  const number = /\d/.test(month) ? Number(month) : MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1
  const date = `${year.length === 2 ? `20${year}` : year}-${String(number).padStart(2, '0')}-${day.padStart(2, '0')}`
  return isDate(date) ? date : null
}
