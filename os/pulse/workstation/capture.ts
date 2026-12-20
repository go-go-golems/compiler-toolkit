import { policy, type RecordRow } from '../os/kernel'
import { broker, size } from './runtime'
import { packageBytes } from './sdk'
export interface Exchange {
  redacted?: boolean
  request: number
  from: string
  to: string
  method: string
  owner: number
  handler: string
  root: number
  start: number
  elapsed?: number
  input?: any
  reply?: any
  phase: string
  previous?: number
  mount?: {
    id: number
    owner: number
    app: string
    version: string
    program: string
    request: number
  }
}
// Keep the checked view out of the periodic telemetry snapshot. Retain it
// only while its capture is in the bounded history, including after close.
const views = new Map<number, { view: any; bytes: number }>()
const sizes = new WeakMap<object, number>()
const history = new Map<number, Exchange>()
const encoder = new TextEncoder()
let used = 0
// Keep at most one maximum-size package worth of diagnostics, independent of the event log.
const capacity = packageBytes
function preview(v) {
  const text = JSON.stringify(v, (key, value) => {
    if (value instanceof Blob) return { type: value.type, size: value.size }
    if (ArrayBuffer.isView(value))
      return { type: value.constructor.name, byteLength: value.byteLength }
    return value
  })
  if (text === undefined) return null
  const n = encoder.encode(text).length
  return n > policy.wire
    ? { omitted: n, reason: 'Exceeds request preview budget' }
    : JSON.parse(text)
}
function remember(item: Exchange) {
  const old = history.get(item.request)
  used += size(item) - (old ? size(old) : 0)
  history.set(item.request, item)
  while (history.size && (used > capacity || history.size > policy.history)) {
    const [key, first] = history.entries().next().value!
    used -= size(first) + (views.get(key)?.bytes ?? 0)
    views.delete(key)
    history.delete(key)
  }
}
export const capture = {
  enabled: false,
  items: () => [...history.values()],
  // Keep the resolved artifact separate from the actual request and reply.
  mount(request, id, owner, bundle, name) {
    const item = history.get(request)
    if (!capture.enabled || !item || item.redacted) return
    const { id: app, version } = bundle.manifest
    const view = bundle.programs.find((p) => p.name === name)
    const bytes = sizes.get(view) ?? size(view)
    sizes.set(view, bytes)
    used += bytes - (views.get(request)?.bytes ?? 0)
    views.set(request, { view, bytes })
    remember({
      ...item,
      mount: { id, owner, app, version, program: name, request },
    })
  },
  mounted(request: number) {
    const mount = history.get(request)?.mount
    const saved = views.get(request)
    if (!mount || !saved) throw Error('Mount capture expired')
    return { view: structuredClone(saved.view), version: mount.version }
  },
  clear() {
    history.clear()
    views.clear()
    used = 0
  },
  toggle() {
    capture.enabled = !capture.enabled
  },
}
// Mark the root before dispatch so even a delegated local call stays private.
broker.redact = (to, method, data: any) =>
  ['agent', 'llm', 'actor', 'builder', 'review', 'review-private'].includes(to) ||
  (to === 'launcher' && method === 'tool') ||
  (to === 'registry' &&
    method === 'launch' &&
    !!(data?.input?.draft || data?.preview))
broker.trace = (row: RecordRow, value, handler) => {
  if (
    !capture.enabled ||
    row.to === 'telemetry' ||
    row.to === 'trace' ||
    (row.to === 'ui' && row.method === 'inspect')
  )
    return
  const { request, from, to, owner, root, phase, method } = row
  if (phase === 'dispatch') {
    const previous = [...history.values()]
      .reverse()
      .find(
        (x) =>
          x.owner === owner &&
          x.from === from &&
          x.to === to &&
          x.method === method,
      )
    const item = {
      request,
      from,
      to,
      owner,
      handler,
      root,
      method,
      phase,
      start: performance.now(),
      redacted: row.redacted,
      input: row.redacted
        ? { private: true, bytes: size(value) }
        : preview(value),
      previous: previous?.request,
    }
    remember(item)
  } else {
    const prior = history.get(request)
    if (!prior) return
    const next = {
      ...prior,
      phase,
      reply: row.redacted
        ? { private: true, bytes: size(value) }
        : preview(value),
      elapsed: performance.now() - prior.start,
    }
    remember(next)
  }
}
export function changes(a, b) {
  const out: any[] = []
  function visit(a, b, path) {
    if (a === b) return
    if (
      a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      Array.isArray(a) === Array.isArray(b)
    ) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        visit(
          Object.hasOwn(a, key) ? a[key] : undefined,
          Object.hasOwn(b, key) ? b[key] : undefined,
          path + (Array.isArray(b) ? '[' + key + ']' : '.' + key),
        )
      }
    } else out.push({ path, before: a, after: b })
  }
  visit(a, b, '$')
  return out
}
