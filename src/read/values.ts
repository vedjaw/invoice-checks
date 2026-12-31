/** Small readers for numbers and units. */

/** One price for several items. Only an exact word counts, because "pot" and "lot" are one letter apart. */
export const LOT = /^(lots?|ls|lumpsum|jobs?)$/
const UNITS = ['pcs', 'pc', 'nos', 'no', 'ea', 'each', 'unit', 'units', 'kg', 'box', 'boxes', 'pack', 'packs', 'pair', 'pairs', 'can', 'cans', 'set', 'sets', 'ltr', 'mtr', 'roll', 'rolls']

/** "1,48,680.00", "Rs. 500", "500/-", "1850.0000", "-5,000.00" and "(500)" all become numbers. Anything else is null. */
export function toNumber(text: string): number | null {
  const negative = /^[-–—(]/.test(text.trim())
  const t = text.replace(/^(?:rs\.?|inr|₹)/i, '').replace(/[/\\|[\]{}][-=–—]+$/, '').replace(/[₹$€£¥\s()|–—-]/g, '').replace(/[.,]+$/, '')
  if (!/^\d[\d.,]*$/.test(t)) return null
  if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(t)) return null // 22.12.2026 is a date
  // One or two digits behind the last mark are paise, also when OCR reads the point as a comma. More digits only behind a single point: 1850.0000 or 1,250.500.
  const decimals = t.match(/[.,](\d{1,2})$/) ?? t.match(/^[\d,]*\.(\d{3,})$/)
  const whole = (decimals ? t.slice(0, -decimals[1].length - 1) : t).replace(/[.,]/g, '')
  const value = Number(whole + (decimals ? '.' + decimals[1] : ''))
  return negative ? -value : value
}

/** The unit as we write it, or null when it is not one we know. */
export function closestUnit(text: string): string | null {
  const t = text.toLowerCase().replace(/[^a-z]/g, '')
  if (!t) return null
  if (UNITS.includes(t) || LOT.test(t)) return t
  // One wrong letter is common in OCR, for example "pes" for "pcs".
  return UNITS.find((u) => u.length >= 3 && u.length === t.length && [...u].filter((c, i) => c !== t[i]).length === 1) ?? null
}
