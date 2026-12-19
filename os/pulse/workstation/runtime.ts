import type { Contract } from './contracts'
import { integer } from '../os/language'
import { Kernel, policy, requireThat as check } from '../os/kernel'
import { call, spawn } from '../os/host'
import { isolatedWorker } from './isolation'
import { widgets, packageBytes } from './sdk'
let actionRoot = 0
export function newTurn(owner, signal = new AbortController().signal) {
  return {
    owner,
    signal,
    request: 0,
    depth: 0,
    root: { left: policy.chain, id: --actionRoot },
  }
}
export const broker = new Kernel()
// A producer is selected by the *actual grant*, never by the subscribing package.
const producers = new Map<string, Function>()
const streams = new Map<Function, any>()
export function stream(service, method, start) {
  producers.set(service + '.' + method, start)
  return (_, c) => ({ stream: c.grantId, method })
}
export function streamCount(owner) {
  return [...streams.values()].filter((g) => g.owner.id === owner).length
}
broker.onRevoke = () => {
  for (const [stop, g] of streams) if (!broker.valid(g)) stop()
}
export function listen(owner, handle, notify, onStop = () => {}) {
  const g = broker.grants.find(
    (g) => g.id === handle.stream && g.owner.id === owner,
  )
  check(
    g && broker.valid(g) && g.methods.includes(handle.method),
    'Invalid stream grant',
  )
  const start = producers.get(g.to + '.' + handle.method)
  check(start && streamCount(owner) < policy.pending, 'Stream unavailable')
  const release = start(g.owner, notify)
  const stop = () => {
    if (!streams.delete(stop)) return
    release()
    onStop()
  }
  streams.set(stop, g)
  return stop
}
export function observeStream(owner, service, method, notify, report) {
  let active = true,
    stop
  const grant = broker.grants.find(
    (g) =>
      g.owner.id === owner &&
      g.to === service &&
      g.methods.includes(method) &&
      broker.valid(g),
  )
  if (grant)
    broker
      .send(grant, method, {})
      .then((handle) => {
        if (active) stop = listen(owner, handle, notify)
      })
      .catch((e) => {
        if (active) report(e)
      })
  return () => {
    active = false
    stop?.()
  }
}
// Only the methods exposed here may be requested by an application manifest.
const publicMethods = new Map<string, Set<string>>()
export function expose(name: string, ...methods: string[]) {
  const registered = services.get(name)
  check(
    registered && methods.every((m) => Object.hasOwn(registered, m)),
    'Unknown service method',
  )
  publicMethods.set(
    name,
    new Set(methods.length ? methods : Object.keys(registered)),
  )
}
export const services = new Map<string, Record<string, any>>()
export const dispose = new Map<number, Set<() => void>>()
const descriptions = new Map<string, Contract>()
export function service(
  name: string,
  methods: Record<string, Function>,
  description?: Contract,
) {
  if (description) {
    check(
      description.methods.every((m) => Object.hasOwn(methods, m.name)),
      'Unknown contract method',
    )
    descriptions.set(name, structuredClone(description))
  }
  services.set(name, methods)
  broker.endpoint(
    name,
    Object.fromEntries(
      Object.entries(methods).map(([k, run]) => [
        k,
        { check: (x) => x !== undefined, run: (x, c) => run(x, c) },
      ]),
    ),
  )
}
export function retireService(name: string) {
  broker.retire(name)
  services.delete(name)
  descriptions.delete(name)
}

// Only public built-ins and active package exports are discoverable.
function describe(name: string, c) {
  const names =
    publicMethods.get(name) ??
    (name.startsWith('service:') && services.has(name)
      ? new Set(Object.keys(services.get(name)!))
      : undefined)
  check(names && broker.available(name), 'Choose a live public service')
  const spec = descriptions.get(name)
  const allowed = new Set(
    [...clients.get(c.owner.id)!.grants.values()]
      .filter((g) => g.to === name && broker.valid(g))
      .flatMap((g) => g.methods),
  )
  return structuredClone({
    name,
    doc: spec?.doc,
    methods: [...names].map(
      (name) => spec?.methods.find((m) => m.name === name) ?? { name },
    ),
    granted: [...names].filter((m) => allowed.has(m)),
    events: spec?.events ?? [],
    programs: spec?.programs ?? [],
  })
}
service('catalog', {
  list: (_, c) =>
    [...services.keys()]
      .filter((name) => publicMethods.has(name) || name.startsWith('service:'))
      .map((key) => {
        const { name, doc, methods, granted, programs } = describe(key, c)
        return {
          name,
          doc,
          methods: methods.map((x) => x.name),
          granted,
          programs: programs.map((x) => x.name),
        }
      }),
  describe: ({ name }, c) => describe(name, c),
})
expose('catalog')

service('echo', {
  local: (x) => x,
  async worker(x, c) {
    const w = await spawn('echo')
    try {
      return await call(w, x, c.signal)
    } finally {
      w.terminate()
    }
  },
})
service('dialogs', {
  confirm: (x) => ({ confirmed: confirm(String(x.message)) }),
})
expose('echo')
expose('dialogs')
const clients = new Map<
  number,
  { send: Function; grants: Map<string, ReturnType<typeof broker.grant>> }
>()
export function delegate(c, destinations?: Record<string, string>) {
  const send = clients.get(c.owner.id)?.send
  check(send, 'Process closed')
  return (alias, method, input) => send(alias, method, input, c, destinations)
}
export function connect(label: string, imports: any[]) {
  const owner = broker.owner(label)
  const cleanup = new Set<() => void>()
  dispose.set(owner.id, cleanup)
  const grants = new Map<string, ReturnType<typeof broker.grant>>()
  try {
    for (const { name, source, rights } of imports) {
      if (source.startsWith('service:') && !broker.available(source)) continue
      grants.set(
        name,
        broker.grant(owner, label, source.replace(/^builtin:/, ''), rights),
      )
    }
  } catch (e) {
    broker.destroy(owner)
    dispose.delete(owner.id)
    throw e
  }
  const close = () => {
    if (!owner.live) return
    broker.destroy(owner)
    cleanup.forEach((f) => f())
    dispose.delete(owner.id)
  }
  function grant(alias, method) {
    const g = grants.get(alias)
    check(
      !!g && broker.valid(g) && g.methods.includes(method),
      'Permission denied: ' + alias + '.' + method,
    )
    return g
  }
  const send = (
    alias,
    method,
    x,
    parent?,
    destinations?: Record<string, string>,
  ) => {
    const g = grant(alias, method)
    if (destinations)
      check(
        Object.hasOwn(destinations, alias) && g.to === destinations[alias],
        'Unexpected service destination',
      )
    return broker.send(g, method, x, parent)
  }
  clients.set(owner.id, { send, grants })
  cleanup.add(() => clients.delete(owner.id))
  return {
    owner,
    close,
    cleanup,
    grant,
    canSubmit: (count, parent) => broker.canSubmit(owner, count, parent),
    fault: (message: string) => console.error(message),
    send,
  }
}
export function projectFiles(bundle) {
  const files: Record<string, string> = Object.create(null)
  for (const program of bundle.programs) {
    if (program.dialect !== 'ctk-js/1') continue
    for (const [path, text] of Object.entries(program.wire.files ?? {})) {
      check(
        typeof text === 'string' &&
          (!Object.hasOwn(files, path) || files[path] === text),
        'Conflicting module ' + path,
      )
      files[path] = text
    }
  }
  return files
}
export async function author(
  code,
  files: Record<string, string> = {},
  signal?: AbortSignal,
) {
  check(
    size({ code, files }) <= packageBytes,
    'Source exceeds 2 MiB package budget',
  )
  const worker = await isolatedWorker(
    'builder',
    '\nself.author((PatchSDK,publish,files)=>{\n' + code + '\n})',
    signal,
  )
  let bundle
  try {
    bundle = { ...(await call(worker, files, signal)), source: code }
  } finally {
    worker.terminate()
  }
  finalizeSource(bundle, files)
  await compileWindows(bundle)
  return verify(bundle)
}

export function finalizeSource(bundle, files: Record<string, string>) {
  if (Object.keys(files).length) {
    const included = projectFiles(bundle)
    for (const [path, text] of Object.entries(files))
      check(included[path] === text, 'Add ' + path + ' to a named module entry')
    bundle.project = true
  }
}

// Only the author worker evaluates the outer builder. Imported and restored
// packages supply data. Check their executable against the embedded JSX in
// a clean compiler worker before allowing registration.
export async function checkPackage(bundle) {
  verify(bundle)
  await compileWindows(bundle, true)
  return bundle
}
export function componentSource(wire) {
  if (wire.entry !== undefined) {
    check(
      typeof wire.entry === 'string' &&
        wire.files &&
        typeof wire.files === 'object' &&
        !Array.isArray(wire.files),
      'Expected JSX entry and source files',
    )
    return { entry: wire.entry, files: wire.files }
  }
  check(typeof wire.jsx === 'string', 'Expected JSX source')
  return wire.jsx
}

async function compileWindows(bundle, compare = false) {
  const components = bundle.programs.filter((p) => p.dialect === 'ctk-js/1')
  if (!components.length) return
  check(size(bundle) <= packageBytes, 'Package too large')
  const compiler = await spawn('jsx')
  try {
    for (const p of components) {
      const wire = await call(compiler, {
        source: componentSource(p.wire),
        debug: bundle.manifest.debug === true,
      })
      if (wire.diagnostic)
        throw Object.assign(
          Error(wire.diagnostic.file + ' · ' + wire.diagnostic.message),
          { diagnostic: wire.diagnostic },
        )
      if (compare)
        check(
          JSON.stringify(wire) === JSON.stringify(p.wire),
          'CTK bytecode does not match JSX. Rebuild in App Studio.',
        )
      p.wire = wire
    }
  } finally {
    compiler.terminate()
  }
}
export const size = (x) => new TextEncoder().encode(JSON.stringify(x)).length
export const limit = 65536 // handbook 3.4 ordinary envelopes
const safe = (s) =>
  typeof s === 'string' &&
  s.length > 0 &&
  !['constructor', 'prototype', '__proto__'].includes(s)
export function valid(schema, x): boolean {
  const [a, n] = schema?.args ?? []
  switch (schema?.kind ?? schema) {
    case 'unit':
      return x == null
    case 'bool':
      return typeof x === 'boolean'
    case 'u32':
      return Number.isInteger(x) && x >= 0 && x <= 0xffffffff
    case 'f32':
    case 'f64':
      return Number.isFinite(x)
    case 'mime':
    case 'cursor':
    case 'name':
      return typeof x === 'string'
    case 'string':
      return typeof x === 'string' && x.length <= a
    case 'array':
    case 'list':
      return (
        Array.isArray(x) &&
        (schema.kind === 'array' ? x.length === n : x.length <= n) &&
        x.every((y) => valid(a, y))
      )
    case 'option':
      return x === null || valid(a, x)
    case 'enum':
      return Array.isArray(a) && a.includes(x)
    case 'record':
      return (
        x &&
        Object.keys(x).length === Object.keys(a).length &&
        Object.entries(a).every(
          ([k, s]) => safe(k) && Object.hasOwn(x, k) && valid(s, x[k]),
        )
      )
    default:
      return false
  }
}
export const functions = {
  toF32: Math.fround,
  abs: Math.abs,
  sqrt: Math.sqrt,
  clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
  satAdd: (a, b) => Math.min(4294967295, a + b),
  max: Math.max,
  min: Math.min,
  field: (x, k) => {
    check(safe(k) && x != null && Object.hasOwn(x, k), 'Missing field ' + k)
    return x[k]
  },
  eq: (x, y) => x === y,
  lt: (x, y) => x < y,
  gt: (x, y) => x > y,
  lte: (x, y) => x <= y,
  gte: (x, y) => x >= y,
  add: (x, y) => x + y,
  sub: (x, y) => x - y,
  mul: (x, y) => x * y,
  div: (x, y) => x / y,
  mod: (x, y) => x % y,
  and: (x, y) => (typeof x === 'number' ? x & y : x && y),
  or: (x, y) => (typeof x === 'number' ? x | y : x || y),
  not: (x) => !x,
  trimEnd: (x) => x.trimEnd(),
  lower: (x) => x.toLowerCase(),
  concat: (x, y) => x.concat(y),
  contains: (x, y) => x.includes(y),
  startsWith: (x, y) => x.startsWith(y),
  endsWith: (x, y) => x.endsWith(y),
  length: (x) => x.length,
  append: (x, y) => [...x, y],
  remove: (x, i) => x.filter((_, j) => i !== j),
  replace: (x, i, v) => x.map((a, j) => (j === i ? v : a)),
  slice: (x, ...a) => x.slice(...a),
  formatInt: (x) => String(x),
  at: (x, i) => x[i] ?? null,
  atProven: (x, i) => {
    check(Number.isInteger(i) && i >= 0 && i < x.length, 'Index outside array')
    return x[i]
  },
  join: (x, s) => x.join(s),
  json: (x) => JSON.stringify(x),
  parse: (x) => JSON.parse(x),
  literal: (x) => x,
}
export function evaluate(node, env): any {
  if (!node || typeof node !== 'object') return node
  if (node.$) check(--env.fuel.left >= 0, 'Expression work exhausted')
  if (Array.isArray(node)) return node.map((x) => evaluate(x, env))
  if (!Object.hasOwn(node, '$'))
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => [k, evaluate(v, env)]),
    )
  const [k, a, b] = node.args
  switch (node.$) {
    case 'get':
      return env.state[k]
    case 'param':
      return env.params[k]
    case 'item':
    case 'index':
      return env[node.$ + k]
    case 'event':
    case 'capture':
    case 'input':
    case 'result':
      return env[node.$]
    case 'program':
      return env.programs.get(k)
    case 'cap':
      return k
    case 'choose':
      return evaluate(evaluate(k, env) ? a : b, env)
  }
  check(Object.hasOwn(functions, node.$), 'Unknown operation')
  const v = functions[node.$](...node.args.map((x) => evaluate(x, env)))
  check(
    typeof v !== 'number' || Number.isFinite(v),
    'Non-finite number ' + node.$,
  )
  if (typeof v === 'object' || typeof v === 'string')
    check(size(v) <= limit, 'Expression result too large')
  return v
}
const stateOK = (s, v) =>
  check(
    valid({ kind: 'record', args: [s.fields] }, v) && size(v) <= limit,
    'State schema mismatch',
  )
// Only assign a concrete result kind when it follows from the operation.
// Inputs read from a message or an arbitrary record still need runtime checks.
export function expressionKind(op: string) {
  if (
    [
      'eq',
      'gt',
      'lt',
      'lte',
      'gte',
      'not',
      'contains',
      'startsWith',
      'endsWith',
    ].includes(op)
  )
    return 'boolean'
  if (['formatInt', 'lower', 'trimEnd', 'json', 'join'].includes(op))
    return 'string'
  if (
    [
      'length',
      'abs',
      'sqrt',
      'clamp',
      'toF32',
      'satAdd',
      'max',
      'min',
      'sub',
      'mul',
      'div',
      'mod',
    ].includes(op)
  )
    return 'number'
  return 'dynamic'
}
export function verifyPipeline(plan) {
  const { source, imports, limits, stages, max } = plan.wire
  const directory = imports.find((r) => r.name === source.alias)
  check(
    plan.dialect === 'pipe/1' &&
      directory?.schema.kind === 'cap' &&
      directory.schema.args[0] === 'directory/1' &&
      source.method === 'list' &&
      directory.rights.includes('list'),
    'Expected directory pages',
  )
  const maxRows = integer(limits.maxRows, 1, 10000)
  const maxCalls = integer(limits.maxRequests, 1, 100)
  integer(source.args.limit, 1, 100)
  integer(max, 1, maxRows)
  integer(limits.maxBytes, 1, limit)
  function visit(expr) {
    if (!expr || typeof expr !== 'object') return typeof expr
    if (!expr.$) {
      Object.values(expr).forEach(visit)
      return 'record'
    }
    if (expr.$ === 'item' && expr.args[0] === 0) return 'dynamic'
    check(
      Object.hasOwn(functions, expr.$) || expr.$ === 'choose',
      'Unknown pipeline expression',
    )
    expr.args.forEach(visit)
    return expressionKind(expr.$)
  }
  for (const stage of stages) {
    if (stage.op === 'take') {
      integer(stage.n, 0, maxRows)
      continue
    }
    check(
      ['filter', 'map'].includes(stage.op) ||
        (stage.op === 'call' &&
          stage.alias === source.alias &&
          stage.method === 'readText' &&
          directory.rights.includes(stage.method)),
      'Unsupported pipeline stage',
    )
    const kind = visit(stage.expr)
    if (stage.op === 'filter')
      check(['boolean', 'dynamic'].includes(kind), 'Expected predicate')
  }
  return { maxRows, maxCalls }
}

// Prove a direct atProven read against the declared fixed-size array and
// the enclosing repeat's maximum. Computed indices use checked at instead.
export function verifyScoreIndices(program) {
  const input = new Map<string, any>(
    (program.params ?? []).map((p) => [p.key, p.type]),
  )
  function walk(v, bounds: Map<number, number>) {
    if (!v || typeof v !== 'object') return
    if (v.$ === 'atProven') {
      const [source, index] = v.args
      const schema = source?.$ === 'param' && input.get(source.args[0])
      const bound =
        index?.$ === 'index'
          ? bounds.get(index.args[0])
          : Number.isInteger(index) && index >= 0
            ? index + 1
            : undefined
      check(
        schema?.kind === 'array' &&
          bound !== undefined &&
          bound <= schema.args[1],
        'Unproven score index',
      )
    }
    if (Array.isArray(v) && v[0] === 'repeat') {
      const [, n, max, body, id] = v
      check(
        Number.isInteger(max) && max >= 0 && max <= policy.work,
        'Invalid score repeat',
      )
      walk(n, bounds)
      walk(body, new Map(bounds).set(id, max))
    } else for (const child of Object.values(v)) walk(child, bounds)
  }
  walk(program.wire.code, new Map())
}

export function verify(bundle) {
  check(
    bundle?.format === 'patchos.app/1' && size(bundle) <= packageBytes,
    'Expected bounded patchos.app/1',
  )
  const { manifest: m, models, programs } = bundle
  check(
    safe(m.id) &&
      (!Object.hasOwn(bundle, 'source') || typeof bundle.source === 'string') &&
      Array.isArray(m.windows) &&
      m.windows.every(
        (w) =>
          typeof w.title === 'string' &&
          [w.width, w.height].every(
            (x) => x === undefined || (Number.isFinite(x) && x > 0),
          ),
      ) &&
      Array.isArray(m.requires) &&
      Array.isArray(programs) &&
      typeof m.title === 'string' &&
      Array.isArray(models) &&
      (m.service ? !models.length && m.background === true : models.length) &&
      models.length === m.windows.length,
    'Invalid manifest',
  )
  const unique = (xs) => {
    check(
      xs.every(safe) && xs.length === new Set(xs).size,
      'Duplicate or invalid name',
    )
  }
  unique(m.windows.map((x) => x.name))
  unique(m.requires.map((x) => x.name))
  unique(programs.map((x) => x.name))
  unique(models.map((x) => x.window))
  for (const r of m.requires) {
    if (r.source.startsWith('service:')) {
      check(
        safe(r.source.slice(8)) && Array.isArray(r.rights) && r.rights.length,
        'Invalid service import',
      )
      unique(r.rights)
      continue
    }
    const key = r.source.replace('builtin:', '')
    const allowed = publicMethods.get(key)
    check(allowed, 'No public import for ' + key)
    check(
      r.source.startsWith('builtin:') &&
        Array.isArray(r.rights) &&
        r.rights.every((k) => allowed.has(k)),
      'Unknown service rights',
    )
  }
  const byName = new Map<string, any>(programs.map((x) => [x.name, x]))
  for (const p of programs)
    check(
      [
        'view',
        'action',
        'query',
        'text',
        'score',
        'pulse',
        'brush',
        'frame',
        'pipe',
        'reduce',
        'ctk-js',
      ].includes(p.dialect.split('/')[0]) &&
        p.dialect.endsWith('/1') &&
        // CTK executables include source, positions and decoded instructions.
        // The package budget above already covers their full serialized size.
        (p.dialect === 'ctk-js/1' || size(p.wire) <= policy.wire),
      'Unknown or oversized program',
    )
  for (const p of programs) if (p.dialect === 'score/1') verifyScoreIndices(p)
  for (const p of programs) if (p.dialect === 'pipe/1') verifyPipeline(p)
  if (m.service) {
    const { name, methods, program } = m.service
    const p = byName.get(program)
    check(
      safe(name) &&
        Array.isArray(methods) &&
        methods.length &&
        p?.dialect === 'ctk-js/1' &&
        p.wire.entry &&
        p.wire.files[p.wire.entry],
      'Invalid service entry',
    )
    unique(methods)
    const spec = m.service.description
    if (spec)
      check(
        spec.name === name &&
          Array.isArray(spec.methods) &&
          spec.methods.every((x) => methods.includes(x.name)) &&
          spec.programs?.length === 0 &&
          spec.events?.length === 0,
        'Describe exported package methods only',
      )
  }
  for (const model of models) {
    check(
      m.windows.some((w) => w.name === model.window),
      'Missing window',
    )
    const component = byName.get(model.view)
    if (component?.dialect === 'ctk-js/1') {
      check(
        typeof component.wire.jsx === 'string' &&
          Array.isArray(component.wire.functions),
        'Missing executable',
      )
      continue
    }
    stateOK(model.state, model.state.defaults)
    const names = model.handlers.map((h) => h.name)
    unique(names)
    const walk = (n, d = 0) => {
      check(d < 64, 'Program depth')
      if (n && typeof n === 'object') {
        for (const [k, v] of Object.entries(n)) {
          check(safe(k), 'Invalid field')
          walk(v, d + 1)
        }
        if (n.$ === 'get')
          check(Object.hasOwn(model.state.fields, n.args[0]), 'Unknown state')
        if (n.$ === 'program') check(byName.has(n.args[0]), 'Unbound program')
        if (n.$)
          check(
            Array.isArray(n.args) &&
              (Object.hasOwn(functions, n.$) ||
                'get program param item index event capture input result choose cap'
                  .split(' ')
                  .includes(n.$)),
            'Unknown expression',
          )
      }
    }
    const widget = (n) => {
      check(
        n && widgets.split(' ').includes(n.kind) && safe(n.key),
        'Unknown view widget',
      )
      for (const e of Object.values<any>(n.events))
        check(names.includes(e.handler), 'Missing handler')
      unique(n.children.filter(Boolean).map((c) => c.key))
      n.children.filter(Boolean).forEach(widget)
      if (n.kind === 'list') check(safe(n.options.keyBy), 'List needs keyBy')
    }
    const view = byName.get(model.view)
    check(view?.dialect === 'view/1', 'Missing view')
    walk(view.wire)
    widget(view.wire)
    function statements(code) {
      let sends = 0
      for (const [op, x, y, args, opts] of code) {
        if (op === 'if' || op === 'ifSome')
          sends += Math.max(statements(y), statements(args))
        else if (op === 'each' || op === 'repeat') {
          check(Number.isInteger(y) && y >= 0 && y <= policy.work, 'Loop bound')
          sends += y * statements(args)
        } else if (op === 'set')
          check(Object.hasOwn(model.state.fields, x), 'Unknown state')
        else if (op === 'request' || op === 'send') {
          const r = m.requires.find((r) => r.name === x.args?.[0])
          check(x.$ === 'cap' && r?.rights.includes(y), 'Undeclared request')
          if (op === 'request')
            check(
              names.includes(opts.ok) && names.includes(opts.error),
              'Missing continuation',
            )
          sends++
        } else
          check(
            [
              'timer',
              'cancelTimer',
              'fail',
              'subscribe',
              'unsubscribe',
            ].includes(op),
            'Invalid action',
          )
      }
      check(sends <= policy.pending, 'Too many requests')
      return sends
    }
    for (const h of model.handlers) {
      const prog = byName.get(h.program)
      check(prog?.dialect === 'action/1', 'Missing action')
      walk(prog.wire)
      statements(prog.wire.code)
    }
  }
  return bundle
}
export function instance(bundle, model, api, update, report, input = null) {
  const programs = new Map<string, any>(bundle.programs.map((x) => [x.name, x]))
  const handlers = new Map<string, any>(
    model.handlers.map((h) => [h.name, programs.get(h.program).wire]),
  )
  let state = structuredClone(model.state.defaults)
  let transition: any = { kind: 'mount', program: model.view }
  const timers = new Map(),
    epochs = new Map()
  let live = true
  function close() {
    live = false
    timers.forEach(clearTimeout)
    timers.clear()
    api.cleanup.delete(close)
  }
  api.cleanup.add(close)
  function turn(name, event: any = null, parent?, capture: any = null) {
    if (!live || !api.owner.live) return
    try {
      parent ??= newTurn(api.owner)
      const handler = handlers.get(name)
      check(handler, 'Unknown handler ' + name)
      if (handler.type === 'event' || handler.type === 'signal')
        check(
          valid(handler.signature[0], event),
          'Event schema mismatch: ' + name,
        )
      const next = { ...state },
        effects: any[] = []
      const env = {
        state: next,
        event,
        input,
        capture,
        result: event?.result,
        programs,
        fuel: { left: policy.work },
      }
      function execute(code, scope) {
        const ev = (n) => evaluate(n, scope)
        for (const [op, x, y, z, w] of code) {
          check(--scope.fuel.left >= 0, 'Action work exhausted')
          if (op === 'set') {
            const v = ev(y)
            next[x] =
              model.state.fields[x] === 'u32' && Number.isInteger(v)
                ? v >>> 0
                : v
          } else if (op === 'if' || op === 'ifSome') {
            const v = ev(x)
            execute((op === 'if' ? v : v != null) ? y : z, scope)
          } else if (op === 'each' || op === 'repeat') {
            const list = ev(x),
              n = op === 'each' ? list.length : list
            check(
              Number.isInteger(n) && n >= 0 && n <= y,
              'Loop bound exceeded',
            )
            for (let i = 0; i < n; i++)
              execute(z, { ...scope, ['item' + w]: list[i], ['index' + w]: i })
          } else if (op === 'fail') throw Error(ev(y))
          else if (op === 'timer' || op === 'cancelTimer')
            effects.push({ op, t: ev(x) })
          else if (op === 'request' || op === 'send') {
            const alias = ev(x),
              args = ev(z),
              opts = ev(w)
            api.grant(alias, y)
            check(size(args) <= limit, 'Message too large')
            effects.push({ op, alias, method: y, args, opts })
          } else if (op === 'subscribe' || op === 'unsubscribe') {
            const opts = op === 'subscribe' ? ev(y) : { key: ev(x) }
            check(safe(opts.key), 'Missing subscription key')
            if (op === 'subscribe')
              check(
                handlers.get(opts.handler)?.type === 'signal',
                'Expected signal handler',
              )
            effects.push({
              op,
              t: { ...opts, stream: op === 'subscribe' ? ev(x) : null },
            })
          } else throw Error('Invalid action')
        }
      }
      parent.handler = model.handlers.find((h) => h.name === name).program
      execute(handler.code, env)
      check(api.canSubmit(effects.length, parent), 'Mailbox full')
      stateOK(model.state, next)
      transition = {
        kind: handler.type,
        handler: name,
        program: parent.handler,
        before: state,
        requests: effects
          .filter((e) => e.alias)
          .map(({ alias, method }) => ({ alias, method })),
      }
      state = next
      update()
      for (const { op, t, alias, method, args, opts } of effects) {
        if (op === 'subscribe' || op === 'unsubscribe') {
          api.bind(t)
          continue
        }
        if (op === 'timer' || op === 'cancelTimer') {
          const key = t.key ?? t
          clearTimeout(timers.get(key))
          timers.delete(key)
          if (op === 'timer' && timers.size < policy.pending)
            timers.set(
              key,
              setTimeout(() => turn(t.handler), Math.max(100, t.delayMs)),
            )
          continue
        }
        const key = opts?.latest,
          epoch = Symbol()
        if (key) epochs.set(key, epoch)
        api.send(alias, method, args, parent).then(
          (result) => {
            if (opts && (!key || epoch === epochs.get(key)))
              turn(
                opts.ok,
                { result, capture: opts.capture },
                parent,
                opts.capture,
              )
          },
          (e) => {
            if (!key || epoch === epochs.get(key))
              opts
                ? turn(
                    opts.error,
                    { message: String(e), capture: opts.capture },
                    parent,
                    opts.capture,
                  )
                : report(String(e))
          },
        )
      }
    } catch (e) {
      report(String(e))
    }
  }
  return {
    turn,
    close,
    get transition() {
      return transition
    },
    root: programs.get(model.view).wire,
    get env() {
      return { state, input, programs, fuel: { left: policy.work } }
    },
  }
}
// This clipboard is private to the running desktop. Native clipboard access remains with the browser.
let clipboard = ''
service('clipboard', {
  readText: () => ({ text: clipboard }),
  writeText: ({ text }) => {
    check(
      typeof text === 'string' && size(text) <= limit,
      'Clipboard text exceeds message limit',
    )
    clipboard = text
    return {}
  },
})
expose('clipboard')
