import { service, stream, expose, broker } from './runtime'
import { backgroundRows, taskFor } from './background'
import { registerTraces } from './trace-service'
import { registerDebug, debugView } from './debug'
import { capture } from './capture'
import { source } from '../os/host'
import { visibleEvent, trackTraffic, sampler } from './performance'
import { watchExecution } from '../ctk-js-wasm/session'
import { instruments, releaseAudio } from './instrument'

export function supervision({ windows, active, bundles, release, launch }) {
  const find = (owner) =>
    taskFor(owner) ?? [...active.values()].find((w) => w.api.owner.id === owner)
  registerDebug(find)
  registerTraces((owner, id) =>
    id === undefined ? find(owner) : active.get(id),
  )
  let sources: Promise<any> | undefined
  const traffic = trackTraffic(broker)
  const events = () => broker.events.filter(visibleEvent)
  service('telemetry', {
    mounted: ({ request }) => capture.mounted(request),
    sources: () => (sources ??= source('sources').then(JSON.parse)),
    // The coding tool needs request ancestry, never captures or message details.
    requests: ({ owner }) =>
      events()
        .filter((row) => row.owner === owner)
        .map((row) => ({
          seq: row.seq,
          owner: row.owner,
          request: row.request,
          parentRequest: row.parentRequest,
          root: row.root,
          from: row.from,
          to: row.to,
          method: row.method,
          phase: row.phase,
        })),
    watch: stream('telemetry', 'watch', (observer, notify) => {
      const measure = sampler(traffic)
      let last, packages, programs
      const sample = () => {
        const current = [...bundles.values()]
        if (
          !last ||
          current.length !== last.length ||
          current.some((b, i) => b !== last[i])
        ) {
          last = current
          packages = structuredClone(current)
          programs = packages.flatMap((b) => b.programs)
        }
        const background = backgroundRows()
        const audio = instruments()
        notify({
          ...structuredClone({
            enabled: capture.enabled,
            debug: debugView(observer.id),
            windows: windows(),
            background,
            performance: measure(
              active.values(),
              background.map((b) => taskFor(b.owner)),
              audio,
              broker.owners,
            ),
            messages: capture.items(),
            events: events(),
            instruments: audio,
            grants: broker.grants.map((g) => ({
              owner: g.owner.id,
              from: g.from,
              to: g.to,
              methods: g.methods,
              valid: broker.valid(g),
              id: g.id,
            })),
          }),
          programs,
          packages,
        })
      }
      sample()
      const endTiming = watchExecution()
      const timer = setInterval(sample, 500) // Inspector's existing refresh cadence
      return () => {
        clearInterval(timer)
        endTiming()
      }
    }),
    clear: () => {
      capture.clear()
      return {}
    },
    toggle: () => {
      capture.toggle()
      return { enabled: capture.enabled }
    },
  })
  function stop(owner, caller) {
    const task = taskFor(owner)
    const targets = [...active].filter(([, w]) => w.api.owner.id === owner)
    if ((!task && !targets.length) || owner === caller)
      throw Error('Select another running process')
    const record = task ?? targets[0][1]
    task?.api.close()
    for (const [id] of targets) release(id, true)
    return { id: record.app.bundle.manifest.id, input: record.ctx?.input }
  }
  service('process', {
    list: () => ({ windows: windows(), background: backgroundRows() }),
    start: async ({ id }) => {
      if (!bundles.get(id)?.manifest.service)
        throw Error('Select a background service')
      await launch(id)
      return { id }
    },
    stop: ({ owner }, c) => {
      stop(owner, c.owner.id)
      return { owner }
    },
    restart: async ({ owner }, c) => {
      const { id, input } = stop(owner, c.owner.id)
      await launch(id, input)
      return { id }
    },
    revoke: ({ id }) => {
      const g = broker.grants.find((g) => g.id === id)
      if (!g) throw Error('Grant unavailable')
      broker.revoke(g)
      if (g.to === 'synth' || g.to === 'player') releaseAudio(g.owner.id)
      return { revoked: id }
    },
  })

  expose('telemetry')
  expose('process')
}
