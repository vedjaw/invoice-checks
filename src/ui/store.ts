/** One database, one queue, and a way for screens to refresh when something is saved. */
import type { PGlite } from '@electric-sql/pglite'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { openDatabase, resetDatabase } from '../db/db'
import { openRouter } from '../engine/ai'
import { checkAgain, execute, failInterruptedRuns, receive, rejectHeld, type Corrections } from '../engine/pipeline'
import { readInBrowser } from './browser'
import { savedKey } from './connect'

let db: PGlite
let version = 0
let progress = ''
let waiting = 0
const listeners = new Set<() => void>()
const changed = () => {
  version++
  listeners.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

export const useVersion = () => useSyncExternalStore(subscribe, () => version)
export const useProgress = () => useSyncExternalStore(subscribe, () => progress)
export const useBusy = () => useSyncExternalStore(subscribe, () => waiting > 0)
export const database = () => db

/** Opens the database, or reports that another tab already has it. Two tabs writing to the same files could damage them. */
export async function start(): Promise<'ready' | 'other-tab'> {
  const free = await new Promise<boolean>((resolve) => {
    void navigator.locks.request('invoice-checks-db', { ifAvailable: true }, (lock) => {
      resolve(lock !== null)
      return lock ? new Promise(() => {}) : undefined // hold it until this tab closes
    })
  })
  if (!free) return 'other-tab'
  db = await openDatabase('idb://invoice-checks-v1')
  await failInterruptedRuns(db)
  return 'ready'
}

/** Runs happen one after another, in the order they were uploaded, so balances are always up to date. */
let queue: Promise<void> = Promise.resolve()
function run(runId: number) {
  waiting++
  changed()
  queue = queue.then(async () => {
    await execute({
      db, read: readInBrowser, changed, paceMs: 450,
      ai: () => (savedKey() ? openRouter(savedKey()!) : null),
      progress: (message) => {
        progress = message
        changed()
      },
    }, runId)
    progress = ''
    waiting--
    changed()
  })
}

async function invoiceOf(runId: number): Promise<number> {
  return (await db.query<{ invoice_id: number }>(`SELECT invoice_id FROM runs WHERE run_id = $1`, [runId])).rows[0].invoice_id
}

export async function upload(name: string, bytes: ArrayBuffer): Promise<number> {
  const runId = await receive(db, name, new Uint8Array(bytes))
  run(runId)
  return invoiceOf(runId)
}
export async function again(invoiceId: number, correction?: Corrections): Promise<void> {
  run(await checkAgain(db, invoiceId, correction))
}
export async function reject(invoiceId: number): Promise<void> {
  await rejectHeld(db, invoiceId)
  changed()
}
export async function reset(): Promise<void> {
  await resetDatabase(db)
  changed()
}

/** Loads something from the database, and loads it again whenever anything is saved. */
export function useQuery<T>(load: (db: PGlite) => Promise<T>, key: unknown): T | null {
  const now = useVersion()
  const [result, setResult] = useState<{ key: unknown; value: T } | null>(null)
  const latest = useRef(load)
  latest.current = load
  const fetchIt = useCallback(() => latest.current(db), [])
  useEffect(() => {
    let active = true
    fetchIt().then((value) => active && setResult({ key, value }), (e) => console.error('Query failed', e))
    return () => {
      active = false
    }
  }, [now, key, fetchIt])
  return result && result.key === key ? result.value : null
}
