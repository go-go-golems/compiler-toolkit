import { contract, serviceRights } from './contracts'
// The authoring surface constructs JSON. No callback is retained by the host.
import * as wire from '../pulse/programs.mjs'

// Apply the same byte budget to compact JSON on disk and during verification.
export const packageBytes = 2 * 1024 * 1024
const constructors = (names: string, make: Function) =>
  Object.fromEntries(
    names.split(' ').map((n) => [n, (...args) => make(n, ...args)]),
  )
const types = 'u32 bool f32 f64 unit name mime cursor'
export const t: any = {
  ...Object.fromEntries(types.split(' ').map((k) => [k, k])),
  ...constructors(
    'string record enum list array option cap program page',
    (kind, ...args) => ({ kind, args }),
  ),
}
export { contract }
const E = (op, ...args) =>
  Object.assign(
    { $: op, args },
    constructors(
      'field abs clamp sqrt toF32 satAdd eq lt gt lte gte add sub mul div mod and or not formatInt concat contains trimEnd lower at atProven length append remove replace startsWith endsWith join json parse pick slice',
      (name, ...more) => E(name, { $: op, args }, ...more),
    ),
  )
function context() {
  return {
    ...constructors('get cap program choose', (op, ...a) => E(op, ...a)),
    lit: (_, v) => E('literal', v),
    record: (_, v) => v,
    array: (_, v) => E('literal', v),
    some: (x) => x,
    none: () => null,
    event: E('event'),
    input: E('input'),
    capture: E('capture'),
    result: E('result'),
    params: new Proxy({}, { get: (_, k) => E('param', k) }),
  }
}
function block(fn, depth = 0) {
  const code: any[] = []
  const child = (cb) => (cb ? block(cb, depth + 1) : [])
  const b: any = {
    ...context(),
    ...constructors(
      'set request send subscribe unsubscribe timer cancelTimer fail emitNote push emit draw',
      (op, ...args) => code.push([op, ...args]),
    ),
    width: E('param', 'width'),
    height: E('param', 'height'),
    ...constructors('line circle rect clear text polyline', (op, ...args) =>
      code.push(['draw', op, args]),
    ),
    pairs: (items, max, cb) => {
      const first = code.length
      cb({
        a: E('item', depth),
        next: E('param', 'next'),
        i: E('index', depth),
        count: E('param', 'count'),
      })
      const body = code.splice(first)
      code.push(['pairs', items, max, body, depth])
    },
    if: (cond, y, n) => code.push(['if', cond, child(y), child(n)]),
    ifSome: (opt, y, n) =>
      code.push(['ifSome', opt, child((c) => y(c, opt)), child(n)]),
    each: (items, max, cb) =>
      code.push([
        'each',
        items,
        max,
        child((c) => cb(c, E('item', depth), E('index', depth))),
        depth,
      ]),
    repeat: (n, max, cb) =>
      code.push([
        'repeat',
        n,
        max,
        child((c) => cb(c, E('index', depth))),
        depth,
      ]),
  }
  fn(b)
  return code
}
export const act: any = constructors(
  'event reply failure signal',
  (type, ...signature) => ({
    run: (fn) => ({ type, signature, code: block(fn) }),
  }),
)
export const widgets =
  'row column grid split scroll text icon button input textarea slider checkbox select tabs menu list table tree progress image surface editor richText when'
function view(depth = 0) {
  const v: any = { ...context(), event: (name) => E('event').field(name) }
  for (const kind of widgets.split(' '))
    v[kind] = (...xs) => {
      let [key, value, props = {}, extra] = xs,
        children: any[] = []
      if (['row', 'column', 'grid', 'split', 'scroll'].includes(kind)) {
        children = Array.isArray(props) ? props : []
        props = value
        value = null
      }
      if (kind === 'tabs') {
        children = value
        value = null
      }
      if (kind === 'menu') {
        props = { items: value }
        value = null
      }
      if (kind === 'select') {
        props = { ...extra, options: props }
      }
      if (kind === 'when') {
        children = [value, props?.kind ? props : null]
        value = key
        key = 'condition' + depth
        props = {}
      }
      if (kind === 'list') {
        const { item, ...options } = props
        props = { ...options, depth }
        children = [item(E('item', depth), E('index', depth), view(depth + 1))]
      }
      const node: any = {
        kind,
        key,
        value,
        options: props,
        children,
        events: {},
        props(p) {
          Object.assign(node.options, p)
          return node
        },
        on(name, handler, payload) {
          node.events[name] = { handler, payload }
          return node
        },
        style(tokens) {
          node.options.style = tokens
          return node
        },
        label(text) {
          node.options.label = text
          return node
        },
      }
      return node
    }
  return v
}
export const ui = {
  model(id) {
    const model: any = { id, handlers: {}, persist: [] }
    return {
      state(fields, defaults) {
        Object.assign(model, { fields, defaults })
        return this
      },
      persist(keys) {
        model.persist = keys
        return this
      },
      on(name, action) {
        model.handlers[name] = action
        return this
      },
      view(cb) {
        model.view = cb(view())
        return this
      },
      build: () => model,
    }
  },
}
export function app(id) {
  const manifest: any = {
    id,
    version: '1.0.0',
    title: id,
    input: t.unit,
    requires: [],
    windows: [],
    opens: [],
    actions: [],
    background: false,
  }
  const bundle: any = {
    format: 'patchos.app/1',
    manifest,
    models: [],
    programs: [],
    assets: [],
  }
  const api: any = {
    ...constructors('title version input background', (k, x) => {
      manifest[k] = x
      return api
    }),
    use(fragment) {
      fragment(api)
      return api
    },
    window(name, opts) {
      manifest.windows.push({ name, ...opts })
      return api
    },
    require(name, opts) {
      manifest.requires.push({ name, ...opts })
      return api
    },
    opens(...xs) {
      manifest.opens.push(...xs.flat())
      return api
    },
    action(name, opts) {
      manifest.actions.push({ name, ...opts })
      return api
    },
    asset(name, opts) {
      bundle.assets.push({ name, ...opts })
      return api
    },
    program(name, p) {
      bundle.programs.push({ ...(p.build ? p.build() : p), name })
      return api
    },
    debug() {
      bundle.manifest.debug = true
      return api
    },
    service(name, { entry, files, methods, description }) {
      const program = '@' + name + '/service'
      bundle.manifest.service = { name, methods, program, description }
      bundle.manifest.background = true
      return api.program(program, {
        dialect: 'ctk-js/1',
        wire: { entry, files },
      })
    },
    react(window, source) {
      const view = '@' + window + '/react'
      const wire =
        typeof source === 'string'
          ? { jsx: source }
          : { entry: source.entry, files: source.files }
      api.program(view, { dialect: 'ctk-js/1', wire })
      bundle.models.push({ window, view })
      return api
    },
    ui(window, builder) {
      const m = builder.build()
      const store = (dialect, name, data) => {
        const key = '@' + window + '/' + name
        api.program(key, { dialect, wire: data })
        return key
      }
      bundle.models.push({
        window,
        state: { fields: m.fields, defaults: m.defaults, persist: m.persist },
        view: store('view/1', 'view', m.view),
        handlers: Object.entries(m.handlers).map(([name, h]) => ({
          name,
          program: store('action/1', name, h),
        })),
      })
      return api
    },
    build: () => JSON.parse(JSON.stringify(bundle)),
  }
  return api
}
export const PatchSDK: any = {
  app,
  ui,
  act,
  t,
  contract,
  pulse: wire,
  serviceAccess(builder) {
    for (const [name, rights] of Object.entries(serviceRights))
      builder.require(name, {
        iface: name + '/1',
        source: 'builtin:' + name,
        rights,
      })
  },
}
export function program(dialect, methods) {
  return {
    program(name) {
      const params: any[] = []
      const data: any = { name, dialect: dialect + '/1', params, wire: {} }
      const builder: any = {
        param(key, type, value, opts) {
          params.push({ key, type, value, opts })
          return builder
        },
        limits(limits) {
          data.wire.limits = limits
          return builder
        },
        doc(d) {
          data.docs = typeof d === 'function' ? d(data) : d
          return builder
        },
        build: () => JSON.parse(JSON.stringify(data)),
      }
      for (const [k, method] of Object.entries<Function>(methods))
        builder[k] = (...args) => {
          method(data.wire, ...args)
          return builder
        }
      return builder
    },
  }
}
const row = () => ({ row: E('item', 0), params: context().params })
export const query = program('query', {
  filter: (w, f) => (w.filters ??= []).push(f(row())),
  orderBy: (w, f, dir = 'asc') => (w.order ??= []).push([f(row()), dir]),
})
export const text = program('text', {
  output: (w, o) => (w.output = o),
  run: (w, f) => {
    const code: any[] = []
    const b = {
      lines: (cb) =>
        cb({
          line: E('param', 'line'),
          start: E('param', 'start'),
          end: E('param', 'end'),
        }),
      if: (cond, cb) =>
        cb({
          replace: (start, end, value) =>
            code.push({ cond, start, end, value }),
        }),
      replace: (start, end, value) =>
        code.push({ cond: true, start, end, value }),
    }
    f(b)
    w.edits = code
  },
})
Object.assign(PatchSDK, { query, text })
export const brush = program('brush', {
  footprint: (w, value) => (w.footprint = value),
  pixel: (w, f) =>
    (w.pixel = f({
      dx: E('param', 'dx'),
      dy: E('param', 'dy'),
      pressure: E('param', 'pressure'),
      params: context().params,
      math: {
        ...constructors('max min sub add mul div abs clamp sqrt', (k, ...a) =>
          E(k, ...a),
        ),
        rgba: (...values) => values,
      },
    })),
})
PatchSDK.brush = brush
export const score = program('score', {
  ticksPerBeat: (w, n) => (w.ticksPerBeat = n),
  generate: (w, fn) => (w.code = block(fn)),
})
PatchSDK.score = score
const streamRow = () => E('item', 0)
export const pipe = program('pipe', {
  import: (w, name, schema, rights) =>
    (w.imports ??= []).push({ name, schema, rights }),
  from: (w, cb) => {
    w.source = cb({ pages: (alias, method, args) => ({ alias, method, args }) })
    w.stages = []
  },
  filter: (w, f) => w.stages.push({ op: 'filter', expr: f(streamRow()) }),
  map: (w, f) => w.stages.push({ op: 'map', expr: f(streamRow()) }),
  take: (w, n) => w.stages.push({ op: 'take', n }),
  call: (w, alias, method, f, options) =>
    w.stages.push({ op: 'call', alias, method, expr: f(streamRow()), options }),
  collect: (w, { max }) => (w.max = max),
})
export const reduce = program('reduce', {
  event: (w, t) => (w.type = t),
  state: (w, fields, defaults) => {
    w.fields = fields
    w.defaults = defaults
  },
  onEvent: (w, f) => (w.code = block(f)),
  snapshot: (w, f) => (w.output = f(context())),
})
Object.assign(PatchSDK, { pipe, reduce })
export const frame = program('frame', {
  input: (w, k, type) => ((w.inputs ??= {})[k] = type),
  draw: (w, fn) => (w.code = block(fn)),
})
PatchSDK.frame = frame
