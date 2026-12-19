import { pipe, t, reduce } from './sdk'
import {
  service,
  expose,
  delegate,
  evaluate,
  size,
  valid,
  limit,
  services,
  verifyPipeline,
} from './runtime'
import { policy, requireThat as check } from '../os/kernel'
import { integer } from '../os/language'
const traffic = reduce
  .program('Traffic')
  .event('SystemEvent')
  .state({ calls: t.u32, failed: t.u32 }, { calls: 0, failed: 0 })
  .onEvent((b) =>
    b.if(b.event.field('kind').eq('ipc.reply'), (c) => {
      c.set('calls', c.get('calls').satAdd(1))
      c.if(c.event.field('outcome').eq('error'), (d) =>
        d.set('failed', d.get('failed').satAdd(1)),
      )
    }),
  )
  .snapshot((b) => ({ calls: b.get('calls'), failed: b.get('failed') }))
  .limits({ maxWork: 100, maxStateBytes: 64 })
  .build()
export function summarize(events, program = traffic) {
  const { fields, defaults, code, limits, output } = program.wire
  const state = { ...defaults },
    fuel = { left: 0 }
  const env: any = { state, fuel }
  function run(block) {
    for (const [op, a, b, c] of block) {
      check(--fuel.left >= 0, 'Reducer work')
      if (op === 'if') run(evaluate(a, env) ? b : c)
      else {
        check(op === 'set' && Object.hasOwn(fields, a), 'Invalid reducer')
        state[a] = evaluate(b, env)
      }
    }
  }
  const work = integer(limits.maxWork, 1, policy.work)
  for (const r of events) {
    fuel.left = work
    env.event = {
      ...r,
      kind: ['reply', 'denied'].includes(r.phase)
        ? 'ipc.reply'
        : 'ipc.' + r.phase,
      outcome: r.phase === 'denied' ? 'error' : 'ok',
    }
    run(code)
    check(
      valid(t.record(fields), state) &&
        size(state) <= Math.min(limit, limits.maxStateBytes),
      'Reducer state',
    )
  }
  fuel.left = work
  return evaluate(output, env)
}
const help = [
  'ls [path] | name "text" | mime image/ | size 512 | take 10',
  'cat path',
  'open path',
  'mkdir name',
  'ui     (list windows) · ui 1     (inspect window 1)',
  'services',
  'pictures     (background image summary)',
  'help',
]
function parse(line) {
  const commands: string[][] = [[]]
  for (const m of line.matchAll(/"([^"]*)"|'([^']*)'|[^\s|"']+|[|"']/g)) {
    if (m[0] === '|') commands.push([])
    else {
      check(m[0] !== '"' && m[0] !== "'", 'Close the quote')
      commands.at(-1)!.push(m[1] ?? m[2] ?? m[0])
    }
  }
  return commands
}
const jobs = new Map<number, AbortController>()
service('workflow', {
  cancel: (_, c) => {
    jobs.get(c.owner.id)?.abort()
    return {}
  },
  async run({ input }, c) {
    const id = c.owner.id
    jobs.get(id)?.abort()
    const job = new AbortController()
    jobs.set(id, job)
    const cancel = () => job.abort()
    c.signal.addEventListener('abort', cancel)
    try {
      const result = await workflow({ call: delegate(c) }, input, job.signal)
      job.signal.throwIfAborted()
      return result
    } finally {
      c.signal.removeEventListener('abort', cancel)
      if (jobs.get(id) === job) jobs.delete(id)
    }
  },
})
expose('workflow')
async function workflow(ctx, input, signal) {
  const fs = (k, v) => ctx.call('files', k, v)
  const resolve = (path) => fs('resolve', { base: 'root', path })
  const result = (rows, plan?) => ({ rows, plan })
  let plan = input
  if (typeof input === 'string') {
    const [[cmd, arg, ...extra], ...rest] = parse(input)
    check(
      !extra.length && (cmd === 'ls' || !rest.length),
      'Use help for syntax',
    )
    if (cmd === 'ui')
      return result(
        arg
          ? [await ctx.call('ui', 'inspect', { id: Number(arg) })]
          : await ctx.call('ui', 'list', {}),
      )
    if (cmd === 'help') return result(help)
    if (cmd === 'services')
      return result(
        [...services].map(([name, s]) => ({ name, methods: Object.keys(s) })),
      )
    if (cmd === 'mkdir') return result([await fs('mkdir', { name: arg })])
    if (cmd === 'cat' || cmd === 'open') {
      const n = await resolve(arg)
      if (cmd === 'open') {
        return { ...result([n]), open: n }
      }
      return result([(await fs('readText', { id: n.id })).text])
    }
    check(cmd === 'ls', 'Unknown command · try help')
    const awaited = arg ? await resolve(arg) : null
    const p = pipe
      .program('Files')
      .import('dir', t.cap('directory/1'), ['list'])
      .from((b) =>
        b.pages('dir', 'list', {
          parent: awaited?.id,
          all: !arg,
          limit: 100,
        }),
      )
    for (const [op, value, ...extra] of rest) {
      check(
        !extra.length && value !== undefined,
        'Expected one argument per stage',
      )
      if (op === 'take') p.take(+value)
      else if (op === 'name')
        p.filter((r) => r.field('name').lower().contains(value.toLowerCase()))
      else if (op === 'mime') p.filter((r) => r.field('mime').startsWith(value))
      else if (op === 'size') {
        check(Number.isFinite(+value), 'Expected size')
        p.filter((r) => r.field('size').gt(+value))
      } else throw Error('Unknown stage ' + op)
    }
    plan = p
      .collect({ max: 10000 })
      .limits({ maxRows: 10000, maxRequests: 100, maxBytes: limit })
      .build()
  }
  const { source, limits, stages, max } = plan.wire
  const { maxRows, maxCalls } = verifyPipeline(plan)
  const rows: any[] = [],
    taken = stages.map((s) => s.n)
  let cursor = null,
    calls = 0,
    count = 0,
    bytes = 2
  function charge() {
    signal.throwIfAborted()
    check(++calls <= maxCalls, 'Request budget exhausted')
  }
  pages: do {
    charge()
    const page = await fs('list', {
      ...source.args,

      cursor,
    })
    cursor = page.cursor
    rowLoop: for (let item of page.rows) {
      signal.throwIfAborted()
      check(++count <= maxRows, 'Row budget exhausted')
      const env = { fuel: { left: policy.work }, item0: item }
      for (const [i, s] of stages.entries()) {
        env.item0 = item
        if (s.op === 'take') {
          if (!taken[i]--) break pages
          continue
        }
        const x = evaluate(s.expr, env)
        if (s.op === 'filter') {
          check(typeof x === 'boolean', 'Expected predicate')
          if (!x) continue rowLoop
        }
        if (s.op === 'map') item = x
        if (s.op === 'call') {
          charge()
          item = await fs(s.method, x)
        }
      }
      bytes += size(item) + 1
      check(
        bytes <= Math.min(limit, limits.maxBytes),
        'Output budget exhausted',
      )
      rows.push(item)
      if (rows.length === max) break pages
    }
    signal.throwIfAborted()
    if (cursor) await new Promise((resolve) => setTimeout(resolve, 0))
  } while (cursor)
  return result(rows, plan)
}
