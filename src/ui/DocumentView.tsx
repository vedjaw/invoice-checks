import { useEffect, useState } from 'react'
import { toPhoto } from '../read/image'
import type { Box, Reading } from '../read/types'
import { renderPdf } from './browser'
import { database } from './store'

/** The uploaded file, with a box around everything the reader picked up. */
export function DocumentView({ id, type, name, reading }: { id: number; type: string; name: string; reading: Reading | null }) {
  const [pages, setPages] = useState<string[] | null>(null)
  const [show, setShow] = useState(true)
  useEffect(() => {
    let active = true
    let urls: string[] = []
    async function load() {
      const { rows } = await database().query<{ file_data: Uint8Array<ArrayBuffer> }>(`SELECT file_data FROM invoices WHERE invoice_id = $1`, [id])
      if (type !== 'application/pdf') return (urls = [URL.createObjectURL(new Blob([rows[0].file_data], { type }))])
      return (await renderPdf(rows[0].file_data)).map((c) => c.toDataURL('image/png'))
    }
    load().then((p) => active && setPages(p), () => active && setPages([]))
    return () => {
      active = false
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [id, type])
  return (
    <section className="document" aria-label="Uploaded file">
      <div className="document-head">
        <span className="muted">{name}</span>
        {reading && (
          <label>
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show what was read
          </label>
        )}
      </div>
      {pages?.length === 0 && <p className="empty">No preview. The file cannot be opened.</p>}
      {pages?.map((src, i) => (
        <div key={src.slice(-60) + i} className="sheet">
          <img src={src} alt={`Page ${i + 1} of the uploaded invoice`} />
          {show && reading && <Marks boxes={reading.invoice.boxes.filter((b) => b.page === i)} corners={reading.corners[i]} />}
        </div>
      ))}
    </section>
  )
}

function Marks({ boxes, corners }: { boxes: Box[]; corners: [number, number][] | null }) {
  // On a photo the page sits at an angle, so the boxes are tilted the same way.
  const at = corners ? toPhoto(corners) : (x: number, y: number): [number, number] => [x, y]
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {boxes.map((b, i) => {
        const [x0, y0, x1, y1] = [b.x - 0.005, b.y - 0.003, b.x + b.w + 0.005, b.y + b.h + 0.003]
        const points = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)].map((p) => p.join(',')).join(' ')
        return (
          <polygon key={i} points={points} vectorEffect="non-scaling-stroke">
            <title>{b.label}</title>
          </polygon>
        )
      })}
    </svg>
  )
}
