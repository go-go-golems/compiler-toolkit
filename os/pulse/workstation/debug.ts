import { policy, requireThat as check, type Context } from '../os/kernel'
import { broker, dispose, service, expose, size } from './runtime'

// Copy scalar values and a shallow summary. Do not invoke user getters,
// traverse React trees or keep application object references in the log.
function describe(value: any, depth = 0): unknown {
  if (value === null || ['boolean', 'string', 'number'].includes(typeof value))
    return value
  if (typeof value !== 'object') return typeof value
  if (Array.isArray(value)) return 'Array(' + value.length + ')'
  if (depth) return 'Object'
  try {
    return Object.fromEntries(
      Object.entries(Object.getOwnPropertyDescriptors(value)).map(([k, d]) => [
        k,
        'value' in d ? describe(d.value, 1) : 'accessor',
      ]),
    )
  } catch {
    return 'Object'
  }
}

function recorder(client: Context, target) {
  const frames: any[] = []
  const started = performance.now()
  let bytes = 2,
    serial = 0,
    armed = true,
    waiting,
    paused
  function release() {
    const wake = waiting
    waiting = undefined
    paused = undefined
    wake?.()
  }
  function detach() {
    byClient.delete(client.owner.id)
    byTarget.delete(target)
    dispose.get(client.owner.id)?.delete(detach)
    dispose.get(target)?.delete(detach)
    release()
  }
  dispose.get(client.owner.id)!.add(detach)
  dispose.get(target)!.add(detach)
  function push(data) {
    const row = { ...data, seq: ++serial, ms: performance.now() - started }
    if (size(row) > policy.wire) row.locals = 'Snapshot exceeds trace budget'
    bytes += size(row) + 1
    frames.push(row)
    while (frames.length > policy.history || bytes > policy.wire)
      bytes -= size(frames.shift()) + 1
    return row
  }
  return {
    grant: client.grantId,
    detach,
    run(step: boolean) {
      armed = step
      release()
    },
    pause() {
      armed = true
    },
    snapshot: () => ({ target, armed, paused, frames }),
    event(event) {
      if (event.phase === 'leave' || event.phase === 'call')
        push({
          phase: event.phase,
          fn: event.fn,
          outcome: event.outcome,
          activation: event.id,
          request: event.request,
          root: event.root,
          activeMs: event.activeMs,
          waitingMs: event.waitingMs,
        })
    },
    hit([file, line, fn, async], values, turn, activation) {
      const locals = Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, describe(v)]),
      )
      const row = push({
        file,
        line,
        fn,
        phase: async ? 'async' : 'recorded',
        locals,
        activation: activation?.id,
        request: turn?.request,
        root: turn?.root.id,
      })
      if (!armed || !async || waiting) return
      paused = row
      const resumeClock = turn?.holdDeadline?.()
      return new Promise<void>((resolve, reject) => {
        const signal = turn?.signal
        function abort() {
          release()
        }
        waiting = () => {
          resumeClock?.()
          signal?.removeEventListener('abort', abort)
          if (signal?.aborted) reject(Error('Request cancelled'))
          else resolve()
        }
        if (signal?.aborted) abort()
        else signal?.addEventListener('abort', abort, { once: true })
      })
    },
  }
}
type Recorder = ReturnType<typeof recorder>
const byClient = new Map<number, Recorder>()
const byTarget = new Map<number, Recorder>()
export const debuggerFor = (target: number) => byTarget.get(target)
export const debugView = (client: number) => byClient.get(client)?.snapshot()
export function registerDebug(find) {
  const revoke = broker.onRevoke
  broker.onRevoke = (g) => {
    revoke(g)
    const active = byClient.get(g.owner.id)
    if (active?.grant === g.id) active.detach()
  }
  function attached(c) {
    const active = byClient.get(c.owner.id)
    check(active, 'Attach to a live debug build')
    return active
  }
  service('debug', {
    attach: ({ owner }, c) => {
      const target = find(owner)
      check(
        target?.app.bundle.manifest.debug === true && owner !== c.owner.id,
        'Select another debug build',
      )
      check(!byTarget.has(owner), 'Already attached')
      byClient.get(c.owner.id)?.detach()
      const trace = recorder(c, owner)
      byTarget.set(owner, trace)
      byClient.set(c.owner.id, trace)
      const sources = Object.assign(
        {},
        ...target.app.bundle.programs
          .filter((p) => p.dialect === 'ctk-js/1')
          .map((p) => p.wire.files ?? { 'main.jsx': p.wire.jsx }),
      )
      return { owner, sources }
    },
    step: (_, c) => {
      attached(c).run(true)
      return {}
    },
    resume: (_, c) => {
      attached(c).run(false)
      return {}
    },
    pause: (_, c) => {
      attached(c).pause()
      return {}
    },
    detach: (_, c) => {
      attached(c).detach()
      return {}
    },
  })
  expose('debug')
}
