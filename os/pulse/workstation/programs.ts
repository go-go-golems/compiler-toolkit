import type { Context } from '../os/kernel'
import { policy, requireThat as check } from '../os/kernel'
import { call } from '../os/host'
import { between, integer } from '../os/language'
import {
  broker,
  dispose,
  expose,
  service,
  size,
  stream,
  verifyScoreIndices,
} from './runtime'
import { contract, type Example, type Slider } from './contracts'
import { prepareWasm, compilerTrace } from './wasm'
import { inspectFunction, translateBuild } from './trace'
import { isolatedWorker } from './isolation'
import { score } from './sdk'

type Route = {
  examples: Omit<Example, 'language'>[]
  compile: (source: any, c: Context) => any
}
type Build = {
  id: number
  language: string
  source: any
  params: Slider[]
  ir: any
  doc?: any
}
type Preview = { id: number; build: Build; input: any; plan: any; ms: number }
type Voice = { stop: () => void; stats: () => object }
type Active = {
  id: number
  grant?: number
  preview: Preview
  voice: Voice
  events: any[]
}
type State = {
  build?: Build
  preview?: Preview
  active?: Active
  busy?: boolean
}
type Review = {
  service: string
  caller: string
  previous?: number
  preview: Preview
}
let decide: (review: Review, c: Context) => Promise<boolean>
export function reviewPrograms(fn: typeof decide) {
  decide = fn
}

function commonMethods(b: ReturnType<typeof contract>) {
  for (const [name, input, output, summary] of [
    [
      'compile',
      'Draft',
      'Build',
      'Compile a named frontend into the slot dialect.',
    ],
    [
      'simulate',
      'BuildId + input',
      'Preview',
      'Evaluate the current build without activating it.',
    ],
    [
      'install',
      'SimulationId + previous?',
      'InstanceId',
      'Review the saved plan and activate or replace it.',
    ],
    [
      'active',
      '{}',
      'InstanceId?',
      'Find the current installation for this process.',
    ],
    [
      'profile',
      'InstanceId',
      'Profile',
      'Read the elapsed simulation time and runtime counters.',
    ],
    [
      'events',
      'InstanceId',
      'Event[]',
      'Read this installation’s event history.',
    ],
    ['unload', 'InstanceId', '{}', 'Release the current instance.'],
  ])
    b.method(name, (m) => m.takes(input).returns(output).doc({ summary }))
}

function parameters(params: Slider[], values = {}) {
  check(
    Array.isArray(params) &&
      new Set(params.map((x) => x.key)).size === params.length,
    'Use unique parameter names',
  )
  return Object.fromEntries(
    params.map(({ key, min, max, step, value }) => {
      check(
        typeof key === 'string' &&
          key.length &&
          [min, max, step].every(Number.isFinite) &&
          min < max &&
          step > 0,
        'Expected a numeric slider',
      )
      return [
        key,
        between(Object.hasOwn(values, key) ? values[key] : value, min, max),
      ]
    }),
  )
}

type Target = {
  declaration: ReturnType<typeof contract>
  routes: Record<string, Route>
  simulate: (ir: any, input: any, c: Context) => Promise<any> | any
  start: (
    p: Preview,
    c: Context,
    emit: (event: any) => void,
  ) => Promise<Voice> | Voice
  methods: Record<string, Function>
}

// One build, preview and separate running instance per owner and service.
function register(target: Target) {
  const spec = target.declaration.use(commonMethods).build()
  const slot = spec.programs[0]
  for (const [language, route] of Object.entries(target.routes)) {
    slot.languages.push(language)
    slot.examples.push(...route.examples.map((x) => ({ ...x, language })))
  }
  const states = new Map<Context['owner'], State>()
  function stop(s: State) {
    const old = s.active
    s.active = undefined
    old?.voice.stop()
  }
  function state(c: Context) {
    const { owner } = c
    if (!states.has(owner)) {
      const s: State = {}
      states.set(owner, s)
      dispose.get(owner.id)!.add(() => {
        stop(s)
        states.delete(owner)
      })
    }
    return states.get(owner)!
  }
  const revoke = broker.onRevoke
  broker.onRevoke = (g) => {
    revoke(g)
    const s = states.get(g.owner)
    if (s && s.active?.grant === g.id) stop(s)
  }
  function running(c, id) {
    const a = state(c).active
    check(a && a.id === id, 'Select the current installation')
    return a
  }
  function buildFor(c, id) {
    const b = state(c).build
    check(b && b.id === id, 'Recompile this program')
    return b
  }
  service(
    spec.name,
    {
      ...target.methods,
      async compile(draft, c: Context) {
        const { language, source, params = [], doc } = draft
        const s = state(c)
        try {
          check(
            size(draft) <= policy.wire && draft.slot === slot.name,
            'Expected a bounded ' + slot.name + ' draft',
          )
          check(
            typeof language === 'string' &&
              Object.hasOwn(target.routes, language),
            'Choose a registered frontend',
          )
          parameters(params)
          const ir = await target.routes[language].compile(source, c)
          c.signal.throwIfAborted()
          check(ir?.dialect === slot.dialect, 'Expected ' + slot.dialect)
          check(
            !s.build || s.build.id < c.request,
            'A newer build is available',
          )
          s.build = { id: c.request, language, source, params, doc, ir }
          s.preview = undefined
          return structuredClone(s.build)
        } catch (e) {
          return { diagnostic: String(e) }
        }
      },
      ...(slot.dialect === 'ctk-js/1'
        ? {
            async trace(query, c) {
              const b = buildFor(c, query.build)
              const trace = inspectFunction(
                b.ir.wire,
                translateBuild(b.ir.wire),
                query,
              )
              const compiler = query.compiler
                ? await compilerTrace(b.ir.wire, trace.fn, c)
                : undefined
              check(buildFor(c, query.build) === b, 'Build has changed')
              return structuredClone({
                id: 'Build ' + b.id,
                app: spec.name,
                program: slot.name,
                programs: [slot.name],
                ...trace,
                compiler,
              })
            },
          }
        : {}),
      async simulate({ build, input }, c: Context) {
        const s = state(c)
        const b = buildFor(c, build)
        check(size(input) <= policy.wire, 'Expected bounded simulation input')
        input.params = {
          ...input.params,
          ...parameters(b.params, input.params),
        }
        const start = performance.now()
        const plan = await target.simulate(b.ir, input, c)
        c.signal.throwIfAborted()
        check(
          s.build === b && (!s.preview || s.preview.id < c.request),
          'Simulate the current build',
        )
        const ms = performance.now() - start
        s.preview = { id: c.request, build: b, input, plan, ms }
        return structuredClone({ id: c.request, plan, ms })
      },
      async install({ simulation, previous }, c: Context) {
        const s = state(c),
          preview = s.preview
        check(
          preview && preview.id === simulation,
          'Simulate this program first',
        )
        check(
          !s.busy && s.active?.id === previous,
          'Select the current installation',
        )
        s.busy = true
        try {
          const allowed = await decide(
            {
              service: spec.name,
              caller: c.owner.label ?? String(c.owner.id),
              previous,
              preview,
            },
            c,
          )
          check(allowed, 'Installation declined')
          c.signal.throwIfAborted()
          check(
            s.preview === preview && s.active?.id === previous,
            'Review the current simulation',
          )
          const events: any[] = []
          const voice = await target.start(preview, c, (event) =>
            events.push(event),
          )
          if (c.signal.aborted) {
            voice.stop()
            c.signal.throwIfAborted()
          }
          stop(s)
          s.active = { id: c.request, grant: c.grantId, preview, voice, events }
          return { id: c.request }
        } finally {
          s.busy = false
        }
      },
      active: (_, c) => {
        const a = state(c).active
        return a ? { id: a.id } : null
      },
      profile: ({ id }, c) => {
        const a = running(c, id),
          { build, ms } = a.preview
        return {
          id,
          build: build.id,
          language: build.language,
          dialect: slot.dialect,
          simulationMs: ms,
          events: a.events.length,
          ...a.voice.stats(),
        }
      },
      events: ({ id }, c) => structuredClone(running(c, id).events),
      unload: ({ id }, c) => {
        const s = state(c)
        running(c, id)
        check(!s.busy, 'Finish the pending installation')
        stop(s)
        return {}
      },
    },
    spec,
  )
  expose(spec.name)
}

async function worker(name: string, x: any, c: Context) {
  const w = await isolatedWorker(name, '', c.signal)
  try {
    return await call(w, x, c.signal)
  } finally {
    w.terminate()
  }
}
async function javascript(source, c: Context) {
  check(typeof source === 'string', 'Expected a JavaScript selector')
  const wire = await worker('jsx', { source: source + '\npublish(select)' }, c)
  if (wire.diagnostic) throw Error(wire.diagnostic.message)
  check(
    wire.functions.some((f) => f.id === 'select'),
    'Declare function select(queue, params)',
  )
  await prepareWasm(wire, c)
  return { name: 'policy', dialect: 'ctk-js/1', wire }
}
const tasks = [
  { id: 'render', priority: 8, cost: 5 },
  { id: 'mix', priority: 6, cost: 1 },
  { id: 'export', priority: 2, cost: 2 },
]
const queue = { tasks, everyMs: 500 }
const listeners = new Map<Context['owner'], Set<Function>>()
register({
  declaration: contract('scheduler')
    .doc({
      title: 'Scheduler',
      summary: 'Choose the next task and dispatch the reviewed sequence.',
    })
    .program('policy', (p) =>
      p
        .accepts('ctk-js/1')
        .entry('select', ['queue', 'params'], 'TaskId')
        .imports(['queue.tasks', 'queue.highestPriority'])
        .limits({ maxTasks: policy.steps, seconds: policy.seconds })
        .doc((p) => ({
          title: 'Selection policy',
          summary:
            p.entry.name +
            ' returns one remaining task ID. Ties keep input order in the examples.',
        })),
    )
    .method('trace', (m) =>
      m
        .takes('BuildId + function')
        .returns('CTK trace')
        .doc('Trace bytecode, ign and the control flow graph.'),
    )
    .event('scheduled', '{task, index, at}'),
  routes: {
    javascript: {
      examples: [
        {
          title: 'Weighted priority',
          source: `function select(queue, p) {
  const rank = job => job.priority - p.weight * job.cost
  return queue.tasks.reduce((a, b) =>
    rank(a) >= rank(b) ? a : b
  ).id
}`,
          input: queue,
          params: [
            {
              key: 'weight',
              min: 0,
              max: 2,
              step: 0.1,
              value: 1,
              doc: {
                title: 'Cost weight',
                summary: 'Priority penalty per cost unit.',
              },
            },
          ],
        },
        {
          title: 'Highest priority',
          source:
            'function select(queue) {\n  return queue.highestPriority()\n}',
          input: queue,
        },
      ],
      compile: javascript,
    },
    order: {
      examples: [
        {
          title: 'Shortest job first',
          source: { by: 'cost', direction: 'asc' },
          input: queue,
        },
      ],
      compile({ by, direction }, c) {
        check(
          (by === 'priority' || by === 'cost') &&
            (direction === 'asc' || direction === 'desc'),
          'Choose cost or priority and asc or desc',
        )
        const compare = direction === 'asc' ? '<=' : '>='
        return javascript(
          'function select(queue) {\n  return queue.tasks.reduce((a,b) => a.' +
            by +
            ' ' +
            compare +
            ' b.' +
            by +
            ' ? a : b).id\n}',
          c,
        )
      },
    },
  },
  async simulate(ir, { tasks, everyMs, params }, c) {
    check(
      Array.isArray(tasks) &&
        tasks.length > 0 &&
        tasks.length <= policy.steps &&
        tasks.every(
          (t) =>
            typeof t.id === 'string' &&
            t.id &&
            Number.isFinite(t.priority) &&
            Number.isFinite(t.cost),
        ),
      'Provide tasks with ID, priority and cost',
    )
    integer(everyMs, 1, Math.floor((policy.seconds * 1000) / tasks.length))
    const ids = new Set(tasks.map((x) => x.id))
    check(ids.size === tasks.length, 'Use distinct task IDs')
    const { image } = await prepareWasm(ir.wire, c)
    const { order, wasm } = await worker('policy', { image, tasks, params }, c)
    check(
      Array.isArray(order) && order.every((id) => ids.delete(id)) && !ids.size,
      'Expected a permutation of task IDs',
    )
    return { order, everyMs, wasm }
  },
  methods: {
    scheduled: stream('scheduler', 'scheduled', (owner, notify) => {
      const receivers = listeners.get(owner) ?? new Set()
      listeners.set(owner, receivers)
      receivers.add(notify)
      return () => {
        receivers.delete(notify)
        if (!receivers.size) listeners.delete(owner)
      }
    }),
  },
  start({ plan: { order, everyMs } }, c, emit) {
    let index = 0
    const timer = setInterval(() => {
      const event = { task: order[index], index, at: Date.now() }
      emit(event)
      if (++index === order.length) clearInterval(timer)
      listeners.get(c.owner)?.forEach((fn) => fn({ ...event }))
    }, everyMs)
    return {
      stop: () => clearInterval(timer),
      stats: () => ({ dispatched: index, pending: order.length - index }),
    }
  },
})

function notes(source) {
  check(
    Array.isArray(source) && source.length && source.length <= policy.steps,
    'Provide a finite MIDI note list',
  )
  return score
    .program('Sequence')
    .ticksPerBeat(2)
    .limits({
      maxTicks: source.length,
      maxNotes: source.length,
      maxWork: policy.work,
    })
    .generate((b) =>
      source.forEach((midi, tick) =>
        b.emitNote({
          tick,
          duration: 1,
          midi: integer(midi, 0, 127),
          wave: 'triangle',
          velocity: 0.65,
        }),
      ),
    )
    .build()
}
export function registerSynth(methods, renderScore, start: Target['start']) {
  const input = { bpm: 120, tone: 0.3 }
  register({
    declaration: contract('synth')
      .doc({
        title: 'Synthesizer',
        summary: 'Compile a score and play it through the WebAssembly filter.',
      })
      .program('score', (p) =>
        p
          .accepts('score/1')
          .entry('generate', ['params'], 'Note[]')
          .limits({
            maxNotes: policy.steps,
            maxWork: policy.work,
            seconds: policy.seconds,
          })
          .doc(
            'Use MIDI pitches or the score builder. A list plays two notes per beat.',
          ),
      )
      .method('play', (m) =>
        m
          .takes('Score + params + bpm + tone')
          .returns('Voice')
          .doc('Start the owner voice directly.'),
      )
      .method('setParam', (m) =>
        m.takes('{value}').returns('{}').doc('Adjust the filter tone.'),
      )
      .method('stop', (m) => m.returns('Status').doc('Stop playback.'))
      .event('scope', 'Samples + block counters'),
    routes: {
      notes: {
        examples: [
          {
            title: 'Minor arpeggio',
            source: [48, 55, 60, 63, 67, 70, 67, 63],
            input,
          },
        ],
        compile: notes,
      },
      'score/1': {
        examples: [
          { title: 'Score IR', source: notes([69, 76, 81, 76]), input },
        ],
        compile(s) {
          verifyScoreIndices(s)
          return s
        },
      },
    },
    simulate(ir, input) {
      const defaults = Object.fromEntries(
        (ir.params ?? []).map((p) => [p.key, p.value]),
      )
      input.params = { ...defaults, ...input.params }
      between(input.tone, 0.01, 1)
      return renderScore(ir, input.params, input.bpm)
    },
    methods,
    start,
  })
}
