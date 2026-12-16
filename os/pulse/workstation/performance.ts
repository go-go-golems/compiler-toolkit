import type { Kernel, RecordRow } from '../os/kernel'
import type { HostedSession } from '../ctk-js-wasm/session'

export const visibleEvent = (row: RecordRow) =>
  row.to !== 'telemetry' &&
  row.to !== 'trace' &&
  !(row.to === 'ui' && row.method === 'inspect')

export const bootCosts = { catalogMs: 0, verificationMs: 0, verified: 0 }
function counters() {
  return {
    attempts: 0,
    dispatches: 0,
    replies: 0,
    denied: 0,
    queueMs: 0,
    queueSamples: 0,
    rootMs: 0,
    rootSamples: 0,
    lastRequest: undefined as number | undefined,
  }
}

// Each owner holds only totals and the queue times of unfinished requests.
// Closing a process drops its kernel owner and therefore this weak entry.
export function trackTraffic(kernel: Kernel) {
  const totals = new WeakMap<
    object,
    { traffic: ReturnType<typeof counters>; queue: Map<number, number> }
  >()
  const prior = kernel.observe
  kernel.observe = (row) => {
    prior(row)
    if (!visibleEvent(row)) return
    const owner = kernel.owners.find((o) => o.id === row.owner)
    if (!owner?.live) return
    let state = totals.get(owner)
    if (!state)
      totals.set(owner, (state = { traffic: counters(), queue: new Map() }))
    const { traffic: t, queue } = state
    const { request, phase } = row,
      now = performance.now()
    const start = queue.get(request)
    if (start === undefined) t.attempts++
    t.lastRequest = request
    if (phase === 'queued') queue.set(request, now)
    if (phase === 'dispatch') {
      t.dispatches++
      if (start !== undefined) {
        t.queueMs += now - start
        t.queueSamples++
      }
    }
    if (phase === 'reply' || phase === 'denied') {
      if (phase === 'reply') t.replies++
      else t.denied++
      if (!row.parentRequest && start !== undefined) {
        t.rootMs += now - start
        t.rootSamples++
      }
      queue.delete(request)
    }
  }
  return (id: number) => {
    const owner = kernel.owners.find((o) => o.id === id)
    return { ...((owner && totals.get(owner)?.traffic) || counters()) }
  }
}

function sessionRow({
  wasm,
  preparation,
  executable,
}: {
  wasm: HostedSession
  preparation: any
  executable: any
}) {
  const counts = { calls: 0, operations: 0, integer: 0, bailouts: 0 }
  for (const stats of wasm.stats.values()) {
    counts.calls += stats.calls
    counts.operations += stats.operations
    counts.integer += stats.integer
    counts.bailouts += stats.bailouts
  }
  return {
    id: wasm.id,
    program: executable.name,
    preparation,
    ...counts,
    activeMs: wasm.activeMs,
    crossings: wasm.crossings,
    linearBytes: wasm.memory?.buffer.byteLength,
  }
}
type Session = ReturnType<typeof sessionRow>
type Process = {
  owner: number
  title: string
  app: string
  realm: string
  traffic: ReturnType<typeof counters>
  sessions: Session[]
  audio?: any
}
const deltaMean = (sum: number, n: number) => (n ? sum / n : undefined)

// One baseline per watch. Discard the previous snapshot on unsubscribe.
export function sampler(traffic: ReturnType<typeof trackTraffic>) {
  let lastAt: number | undefined
  let previous = new Map<number, Process>()
  return (windows, background, audio, ownersList) => {
    const atMs = performance.now()
    const intervalMs = lastAt === undefined ? undefined : atMs - lastAt
    const rows = new Map<number, Process>()
    const images = new Map<string, number>()
    const memories = new Map<WebAssembly.Memory, number>()
    for (const w of [...windows, ...background]) {
      const owner = w.api.owner.id
      let row = rows.get(owner)
      if (!row) {
        const m = w.app.bundle.manifest
        row = {
          owner,
          title: m.title,
          app: m.id,
          realm: w.endpoint ? 'Service' : w.session?.wasm ? 'Window' : 'Worker',
          sessions: [],
          traffic: traffic(owner),
          audio: audio.find((a) => a.owner === owner),
        }
        rows.set(owner, row)
      }
      const wasm = w.session?.wasm
      if (!wasm || row.sessions.some((s) => s.id === wasm.id)) continue
      const session = sessionRow(w.session)
      row.sessions.push(session)
      images.set(session.preparation.key, session.preparation.bytes)
      if (wasm.memory) memories.set(wasm.memory, wasm.memory.buffer.byteLength)
    }
    for (const { id, label } of ownersList)
      if (!rows.has(id))
        rows.set(id, {
          owner: id,
          title: label ?? 'Process',
          app: '',
          realm: 'System',
          traffic: traffic(id),
          sessions: [],
        })
    const owners = [...rows.values()].map((row) => {
      const prev = previous.get(row.owner)
      if (!prev || !intervalMs) return row
      const rate = (delta: number) => (delta * 1000) / intervalMs
      const t = row.traffic,
        p = prev.traffic
      let calls = 0,
        active = 0,
        imports = 0,
        observed = false
      for (const s of row.sessions) {
        const prior = prev.sessions.find((q) => q.id === s.id)
        if (!prior) continue
        observed = true
        calls += s.calls - prior.calls
        active += s.activeMs - prior.activeMs
        imports += s.crossings - prior.crossings
      }
      const a = row.audio,
        b = prev.audio
      const blocks =
        a?.live &&
        a.stats &&
        b?.stats &&
        a.revision === b.revision &&
        a.receivedMs > b.receivedMs
          ? ((a.stats.blocks - b.stats.blocks) * 1000) /
            (a.receivedMs - b.receivedMs)
          : undefined
      return {
        ...row,
        rates: {
          requests: rate(t.attempts - p.attempts),
          queueMs: deltaMean(
            t.queueMs - p.queueMs,
            t.queueSamples - p.queueSamples,
          ),
          rootMs: deltaMean(t.rootMs - p.rootMs, t.rootSamples - p.rootSamples),
          active: observed ? rate(active) : undefined,
          calls: observed ? rate(calls) : undefined,
          imports: observed ? rate(imports) : undefined,
          blocks,
        },
      }
    })
    previous = rows
    lastAt = atMs
    const sum = (values: Iterable<number>) =>
      Array.from(values).reduce((a, b) => a + b, 0)
    return {
      atMs,
      intervalMs,
      owners,
      boot: bootCosts,
      imageBytes: sum(images.values()),
      images: images.size,
      linearBytes: memories.size ? sum(memories.values()) : undefined,
    }
  }
}
