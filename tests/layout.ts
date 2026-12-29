import type { Word } from '../src/read/types'

/** Lays out rows of [x, text] as words, 10 units tall. */
export const page = (rows: [number, string][][]) => {
  const words: Word[] = rows.flatMap((row, y) => row.flatMap(([x, text]) => {
    let at = x
    return text.split(' ').map((t) => {
      const w = { text: t, x0: at, x1: at + t.length * 5, y0: y * 20, y1: y * 20 + 10, confidence: 100 }
      at = w.x1 + 4
      return w
    })
  }))
  return [{ width: 600, height: 800, words }]
}
