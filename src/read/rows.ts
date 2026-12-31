/** Words on a page, put together into rows and cells. */
import type { PageWords, Word } from './types'

export interface Token extends Word {
  page: number
}
export type Row = Token[]

/** Photos are never perfectly level. Find the tilt from how neighbouring words step up or down. */
function tilt(words: Word[]): number {
  const slopes: number[] = []
  for (const a of words) {
    const height = a.y1 - a.y0
    const next = words.filter((b) => b.x0 >= a.x1 && b.x0 - a.x1 < height * 1.5 && Math.abs(b.y1 - a.y1) < height * 0.5).sort((p, q) => p.x0 - q.x0)[0]
    if (next) slopes.push(((next.y0 + next.y1) / 2 - (a.y0 + a.y1) / 2) / ((next.x0 + next.x1) / 2 - (a.x0 + a.x1) / 2))
  }
  slopes.sort((a, b) => a - b)
  return slopes.length > 5 ? slopes[slopes.length >> 1] : 0
}

export function toRows(pages: PageWords[]): Row[] {
  return pages.flatMap(({ words }, page) => {
    const slope = tilt(words)
    const level = (w: Word) => (w.y0 + w.y1) / 2 - slope * ((w.x0 + w.x1) / 2)
    const rows: { y: number; height: number; row: Row }[] = []
    for (const w of [...words].sort((a, b) => level(a) - level(b))) {
      const y = level(w), height = w.y1 - w.y0
      const last = rows.at(-1)
      if (last && Math.abs(y - last.y) < 0.55 * Math.max(Math.min(height, last.height), 1)) {
        last.row.push({ ...w, page })
        last.y += (y - last.y) / last.row.length
      } else rows.push({ y, height, row: [{ ...w, page }] })
    }
    return rows.map(({ row }) => withoutRupeeSign(joinSplitNumbers(row.sort((a, b) => a.x0 - b.x0))))
  })
}

/** OCR does not know ₹. It reads "₹ 50,000.00" as "% 50,000.00", "X 50,000.00" or "0 50,000.00", so a lone mark right in front of an amount is dropped. $ and € are kept, because they can be real. */
function withoutRupeeSign(row: Row): Row {
  const amount = /^\d{1,3}(?:,\d{2,3})*\.\d{2}$/
  return row.flatMap((w, i) => {
    if (w.confidence >= 100) return [w] // digital text is exact
    if (/^[^\d\s(.,$€£¥-]/.test(w.text) && amount.test(w.text.slice(1))) return [{ ...w, text: w.text.slice(1) }]
    const next = row[i + 1], gap = next ? next.x0 - w.x1 : Infinity
    const mark = /^(?:[^\d\s($€£¥–—-]|0+)$/.test(w.text) && next && amount.test(next.text) && gap < next.y1 - next.y0 && (!i || gap < w.x0 - row[i - 1].x1)
    return mark ? [] : [w]
  })
}

/** OCR sometimes reads "18,000.00" as "18,000." and "00". */
function joinSplitNumbers(row: Row): Row {
  const out: Row = []
  for (const w of row) {
    const last = out.at(-1)
    if (last && /\d[.,]$/.test(last.text) && /^\d{2}$/.test(w.text) && w.x0 - last.x1 < w.y1 - w.y0) {
      out[out.length - 1] = { ...last, text: last.text + w.text, x1: w.x1, y1: Math.max(last.y1, w.y1), confidence: Math.min(last.confidence, w.confidence) }
    } else out.push(w)
  }
  return out
}

export const textOf = (row: Word[]) => row.map((w) => w.text).join(' ')
export const squeeze = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '')
export const fromPicture = (rows: Row[]) => rows.some((row) => row.some((w) => w.confidence < 100))

/** Words with only a normal space between them belong to the same cell. */
export function cells(row: Row, gap = 0.9): Row[] {
  const out: Row[] = []
  for (const w of row) {
    const last = out.at(-1)?.at(-1)
    if (last && w.x0 - last.x1 < gap * Math.max(last.y1 - last.y0, w.y1 - w.y0)) out.at(-1)!.push(w)
    else out.push([w])
  }
  return out
}
