import { createWorker, OEM, PSM, type Worker, type WorkerOptions } from 'tesseract.js'
import type { Word } from './types'

/** Starts Tesseract once and keeps it, because loading the language data is the slow part. */
export function makeOcr(options: Partial<WorkerOptions>): { read(image: unknown): Promise<Word[]>; close(): Promise<void> } {
  let worker: Promise<Worker> | null = null
  const start = async () => {
    const w = await createWorker('eng', OEM.LSTM_ONLY, options)
    // "Sparse text" finds every word without guessing the layout. Our own code puts rows and columns together.
    await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '200' })
    return w
  }
  return {
    async read(image) {
      worker ??= start().catch((e) => {
        worker = null // allow another try, for example after a network drop
        throw e
      })
      const { data } = await (await worker).recognize(image as HTMLCanvasElement, {}, { blocks: true })
      return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).filter((w) => w.text.trim())
        .map((w) => ({ text: w.text.trim(), confidence: w.confidence, ...w.bbox }))
    },
    async close() {
      if (worker) await (await worker).terminate()
      worker = null
    },
  }
}
