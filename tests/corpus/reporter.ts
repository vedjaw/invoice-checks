/** Prints a scoreboard instead of a wall of stack traces, and saves every result to out/results.json. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Outcome, Verdict } from './run'

const NAMES: [Verdict, string][] = [
  ['PAID_WRONGLY', 'PAID WRONGLY   approved money that should not go out'],
  ['FALSE_ALARM', 'FALSE ALARM    a good invoice was held or rejected'],
  ['WRONG_REASON', 'WRONG REASON   stopped, but not by the check that should catch it'],
  ['MISREAD', 'MISREAD        right decision, but a field was read wrongly'],
]
interface Test { name: string; meta(): { outcome?: Outcome }; result(): { state: string; errors?: readonly { message: string }[] } }
interface Module { children: { allTests(): Iterable<Test> }; errors(): readonly { message: string }[]; moduleId: string }

export default class Scoreboard {
  onTestRunEnd(modules: readonly Module[]) {
    const all: Outcome[] = [], broken: string[] = []
    for (const m of modules) {
      for (const e of m.errors()) broken.push(`${m.moduleId}: ${e.message}`)
      for (const t of m.children.allTests()) {
        const { outcome } = t.meta()
        if (outcome) all.push(outcome)
        else broken.push(`${t.name}: ${t.result().errors?.[0]?.message ?? t.result().state}`)
      }
    }
    const counted = all.filter((o) => !o.policy)
    for (const [verdict, title] of NAMES) {
      const list = counted.filter((o) => o.verdict === verdict)
      if (!list.length) continue
      console.log(`\n${title}  (${list.length})`)
      for (const o of list) {
        console.log(`  ${o.group}/${o.id}  ${o.say}`)
        console.log(`      expected ${o.expected}, got ${o.got}: ${o.headline}  [${o.rules.join(' ')}]${o.aiRescues ? '  (the AI helper would rescue it)' : ''}`)
        for (const x of o.misread.slice(0, 4)) console.log(`      ${x}`)
      }
    }
    const policy = all.filter((o) => o.policy && o.verdict !== 'OK')
    if (policy.length) {
      console.log(`\nYOUR CALL      not counted, depends on your policy  (${policy.length})`)
      for (const o of policy) console.log(`  ${o.group}/${o.id}  ${o.say}\n      got ${o.got}: ${o.headline}`)
    }
    if (broken.length) console.log(`\nDID NOT RUN  (${broken.length})\n  ${broken.join('\n  ')}`)
    const n = (v: Verdict) => counted.filter((o) => o.verdict === v).length
    console.log(`\n${all.length} invoices: ${n('OK')} of ${counted.length} right. Paid wrongly ${n('PAID_WRONGLY')}, false alarms ${n('FALSE_ALARM')}, wrong reason ${n('WRONG_REASON')}, misread ${n('MISREAD')}.`)
    const out = fileURLToPath(new URL('./out/', import.meta.url))
    mkdirSync(out, { recursive: true })
    writeFileSync(`${out}results.json`, JSON.stringify(all, null, 1))
    console.log(`Every invoice is saved in tests/corpus/out, so you can also upload it to the page by hand.`)
  }
}
