import { compilerTrace } from './wasm'
import type { Context } from '../os/kernel'
import { requireThat as check } from '../os/kernel'
import { broker, dispose, service, expose } from './runtime'
import { inspectFunction, translateBuild } from './trace'

type Receipt = { id: number; app: string; programs: any[] }
type Pair = { current: Receipt; previous?: Receipt; baseline?: Receipt }
const builds = new WeakMap<Context['owner'], Pair>()
const modules = new WeakMap<object, ReturnType<typeof translateBuild>>()
export function translated(wire) {
  let module = modules.get(wire)
  if (!module) modules.set(wire, (module = translateBuild(wire)))
  return module
}

export function rememberBuild(ctx: Context, bundle, baseline: boolean) {
  const programs = bundle.programs.filter((p) => p.dialect === 'ctk-js/1')
  if (!programs.length) return
  // Broker results are in-process. Keep a private copy independent of the caller.
  const current = {
    id: ctx.request,
    app: bundle.manifest.id,
    programs: structuredClone(programs),
  }
  const prior = builds.get(ctx.owner)
  if (baseline) builds.set(ctx.owner, { current, baseline: current })
  else if (prior?.baseline)
    builds.set(ctx.owner, { current, baseline: prior.baseline })
  else builds.set(ctx.owner, { current, previous: prior?.current })
  return current.id
}

function receipt(query, ctx: Context) {
  const pair = builds.get(ctx.owner)
  const match =
    pair &&
    [pair.current, pair.baseline, pair.previous].find(
      (r) => r && r.id === query.build,
    )
  check(match, 'Rebuild this project to inspect it')
  const program =
    match.programs.find((p) => p.name === query.program) ?? match.programs[0]
  const baseline = pair?.baseline ?? pair?.previous
  const prior =
    baseline && baseline.id !== match.id && baseline.app === match.app
      ? baseline.programs.find((p) => p.name === program.name)
      : undefined
  return { match, program, baseline, prior }
}

export function builtTrace(query, ctx: Context) {
  const { match, program, baseline, prior } = receipt(query, ctx)
  return {
    id: 'Build ' + match.id,
    app: match.app,
    program: program.name,
    programs: match.programs.map((p) => p.name),
    comparison: prior ? baseline?.id : undefined,
    ...inspectFunction(
      program.wire,
      translated(program.wire),
      query,
      prior && translated(prior.wire),
    ),
  }
}

export function registerTraces(find) {
  const recordings = new Map<
    ReturnType<typeof import('./profiling').profileSession>,
    { client: number; grant?: number; stop: () => void }
  >()
  const revoke = broker.onRevoke
  broker.onRevoke = (g) => {
    revoke(g)
    for (const r of recordings.values()) if (r.grant === g.id) r.stop()
  }
  function target(owner, ctx, windowId) {
    const t = find(owner, windowId)
    check(
      t?.session?.profile &&
        t.api.owner.id === owner &&
        t.api.owner.live &&
        owner !== ctx.owner.id,
      'Choose another running CTK program',
    )
    return t
  }
  service('trace', {
    async built(query, c) {
      const trace = builtTrace(query, c)
      if (!query.compiler) return structuredClone(trace)
      const { program } = receipt(query, c)
      const compiler = await compilerTrace(program.wire, trace.fn, c)
      check(
        receipt(query, c).program === program,
        'Rebuild this project to inspect it',
      )
      return structuredClone({ ...trace, compiler })
    },
    live: async (query, c) => {
      const { app, session } = target(query.owner, c, query.windowId)
      const { executable, profile } = session
      const trace = inspectFunction(executable.wire, profile.original, query)
      let compiler
      if (query.compiler) {
        const details = await compilerTrace(executable.wire, trace.fn, c)
        check(
          target(query.owner, c, query.windowId).session === session,
          'Session has changed',
        )
        compiler = { ...details, stats: session.wasm.stats.get(trace.fn) }
      }
      return structuredClone({
        ...trace,
        compiler,
        id: 'PID ' + query.owner,
        app: app.bundle.manifest.id,
        program: executable.name,
        programs: [executable.name],
        activity: session.activity(),
        profile: profile.read(trace.fn),
      })
    },
    profile: ({ owner, start, windowId }, c) => {
      const { profile } = target(owner, c, windowId).session
      const current = recordings.get(profile)
      check(
        !current || current.client === c.owner.id,
        'Another inspector is recording',
      )
      if (start === true && !current) {
        function release() {
          recordings.delete(profile)
          dispose.get(c.owner.id)?.delete(profile.stop)
          dispose.get(owner)?.delete(profile.stop)
        }
        profile.start(release)
        recordings.set(profile, {
          client: c.owner.id,
          grant: c.grantId,
          stop: profile.stop,
        })
        dispose.get(c.owner.id)!.add(profile.stop)
        dispose.get(owner)!.add(profile.stop)
      } else if (start === false) current?.stop()
      return { active: recordings.has(profile) }
    },
  })
  expose('trace')
}
