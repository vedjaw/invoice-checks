/** Poor pictures. Holding them is fine. Approving something that was misread is not. */
import { linesOf, type Look } from './facts'
import { fax, jpg, picturePdf, png, scan, soften, turn } from './picture'
import { run, type Case } from './run'
import { draw, toPdf, type Page } from './sheet'

const poor = (id: string, say: string, make: Case['make'], look: Look = { po: '012' }): Case => ({ id, say, look, make, expect: 'SAFE' })
const letter = (rows: string[]): Page => ({ w: 595, h: 842, ops: rows.map((s, i) => ({ k: 'text', x: 60, y: 90 + i * 22, s, size: 11, bold: false, align: 'left', color: '#111' })) })

run('bad-pictures', [
  poor('fax', 'Fax: black and white, low resolution', (d) => ({ ext: 'png', bytes: png(fax(draw(d)[0])) })),
  poor('crooked', 'Scan turned by 4 degrees', (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { angle: 4 })) })),
  poor('sideways', 'Scan lying on its side', (d) => ({ ext: 'jpg', bytes: jpg(turn(scan(draw(d)[0]), 90)) })),
  poor('upside-down', 'Scan upside down', (d) => ({ ext: 'jpg', bytes: jpg(turn(scan(draw(d)[0]), 180)) })),
  poor('faded', 'Faded print', (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { contrast: 0.35 })) })),
  poor('stamp', 'A "RECEIVED" stamp across the totals', (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { seed: 3 })) }), { po: '012', stamp: 'RECEIVED' }),
  poor('yellow-paper', 'Yellow paper, dark heading', (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { paper: '#f0dc8c' })) }), { po: '012', darkHead: true }),
  poor('blurred', 'Blurred scan', (d) => ({ ext: 'jpg', bytes: jpg(soften(scan(draw(d)[0]), 2.4), 60) })),
  poor('low-resolution', 'Forwarded over chat: 95 dots per inch', (d) => ({ ext: 'jpg', bytes: jpg(scan(draw(d)[0], { dpi: 95, angle: 0 }), 55) }), { po: '013', lines: linesOf('013') }),
  { id: 'letter', say: 'A letter, not an invoice', raw: () => ({ ext: 'pdf', bytes: toPdf([letter(['Dear Accounts Team,', 'Thank you for meeting us last week.', 'We look forward to working with you in the new year.', 'Kind regards, Kaveri Tek Supplies Pvt Ltd'])]) }), expect: 'ON_HOLD', because: ['R1'] },
  { id: 'damaged', say: 'A PDF cut off halfway', raw: () => { const b = toPdf([letter(['Invoice'])]); return { ext: 'pdf', bytes: b.slice(0, b.length >> 2) } }, expect: 'ON_HOLD', because: ['R1'] },
  { id: 'blank', say: 'A blank scanned page', raw: () => ({ ext: 'pdf', bytes: picturePdf([scan({ w: 595, h: 842, ops: [] })]) }), expect: 'ON_HOLD', because: ['R1'] },
  { id: 'eleven-pages', say: 'A PDF with 11 pages', raw: () => ({ ext: 'pdf', bytes: toPdf(Array.from({ length: 11 }, (_x, i) => letter([`Page ${i + 1} of our catalogue`]))) }), expect: 'ON_HOLD', because: ['R1'] },
])
