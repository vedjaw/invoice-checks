import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** Separate from `npm test`, because these invoices show what still goes wrong. Each file is a group, and groups run side by side. */
export default defineConfig({
  test: { root: import.meta.dirname, include: ['*.corpus.ts'], reporters: [resolve(import.meta.dirname, 'reporter.ts')], testTimeout: 120_000 },
})
