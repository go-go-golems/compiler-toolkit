import { decode, integer, expressions } from './language'
import { policy, requireThat as check, type RecordRow } from './kernel'
export const services = [
  'UI',
  'Synth',
  'Audio',
  'Graphics',
  'Counter',
  'Inspector',
]
export const aggregate = JSON.stringify(
  {
    dialect: 'agg/1',
    slots: services.length,
    index: 'service',
    increment: 'dispatch',
  },
  null,
  2,
)
export function verifyAggregate(text: string) {
  const p = decode(text, 'agg', ['slots', 'index', 'increment'])
  const slots = integer(p.slots, 1, policy.counters)
  const e = expressions([
    'service',
    'dispatch',
    'reply',
    'denied',
    'seq',
    'root',
  ])
  const index = e.compile(p.index),
    increment = e.compile(p.increment)
  let values = Array(slots).fill(0)
  return {
    work: e.work(),
    reduce(rows: RecordRow[]) {
      check(rows.length <= policy.history, 'Trace batch too large')
      const next = values.slice()
      for (const r of rows) {
        const env = {
          service: services.indexOf(r.to),
          seq: r.seq,
          root: r.root,
          dispatch: +(r.phase === 'dispatch'),
          reply: +(r.phase === 'reply'),
          denied: +(r.phase === 'denied'),
        }
        const i = integer(index(env), 0, slots - 1)
        next[i] = integer(next[i] + increment(env), 0, Number.MAX_SAFE_INTEGER)
      }
      values = next
      return values.slice()
    },
  }
}
