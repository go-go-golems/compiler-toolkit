import * as wire from './pulse/programs.mjs'
import { OPS, PROFILE } from './pulse/src/model.mjs'
import type { Site, Control } from './inspection'

type Lambda = (x: any, ctx?: any) => any
const configure = (value: any, callback: Lambda, ctx?: any) => {
  callback(value, ctx)
  return value
}
class Documented {
  info: any = {}
  doc(doc: any) {
    if (typeof doc === 'function') {
      const d: any = {}
      for (const k of [
        'summary',
        'title',
        'markdown',
        'equation',
        'examples',
        'tags',
        'unit',
        'seeAlso',
        'arguments',
        'diagram',
        'computed',
      ]) {
        d[k] = (...args: any[]) => {
          if (k === 'computed') (this.info.dynamic ??= {})[args[0]] = args[1]
          else if (k === 'diagram') {
            const graph: any = {
              nodes: [],
              edges: [],
              node(n) {
                this.nodes.push(n)
                return this
              },
              edge(a, b) {
                this.edges.push([a, b])
                return this
              },
            }
            args[0](graph)
            this.info.diagram = { nodes: graph.nodes, edges: graph.edges }
          } else this.info[k] = args.length === 1 ? args[0] : args
          return d
        }
      }
      doc(d)
    } else
      Object.assign(this.info, typeof doc === 'string' ? { summary: doc } : doc)
    return this
  }
  get description() {
    return this.info.summary ?? this.info.title ?? ''
  }
}
class Parameter extends Documented {
  declaration = new Error().stack
  spec: any = { min: 0, max: 1, step: 0.01 }
  structural = false
  slider(min, max) {
    Object.assign(this.spec, { min, max })
    return this
  }
  integer(min, max) {
    return this.slider(min, max).step(1)
  }
  f32() {
    return this
  }
  choice(choices) {
    this.spec.choices = choices
    return this.compileTime()
  }
  default(value) {
    this.spec.value = value
    return this
  }
  step(step) {
    this.spec.step = step
    return this
  }
  unit(unit) {
    this.spec.unit = unit
    return this
  }
  scale(scale) {
    this.spec.log = scale === 'log'
    return this
  }
  smooth({ milliseconds }) {
    this.spec.smoothing = milliseconds
    return this
  }
  compileTime() {
    this.structural = true
    return this
  }
  runtime() {
    this.structural = false
    return this
  }
}
class Memory extends Documented {
  type = 'f32'
  size = 1
  ring = false
  init = 0
  f32() {
    this.type = 'f32'
    return this
  }
  u32() {
    this.type = 'u32'
    return this
  }
  initial(n) {
    this.init = n
    return this
  }
  ringBuffer() {
    this.ring = true
    return this
  }
  length(n) {
    this.size = n
    return this
  }
}
class Method extends Documented {
  signature(value) {
    this.info.signature = value
    return this
  }
  implement(fn) {
    this.fn = fn
    return this
  }
  fn: Function
}
class Fragment extends Documented {
  methods = {}
  method(type, key, setup) {
    const method = configure(new Method(), setup)
    method.type = type
    this.methods[key] = method
    return this
  }
  extend(type, methods) {
    for (const [key, fn] of Object.entries(methods))
      this.method(type, key, (m) => m.implement(fn))
    return this
  }
}
class Definition extends Documented {
  params = new Map<string, Parameter>()
  states = new Map<string, Lambda>()
  parts = new Map<string, Definition>()
  methods = {}
  body: Lambda
  configure: Lambda
  mode = 'sample'
  constructor(public title: string) {
    super()
  }
  inputs = new Map<string, string>()
  outputs = new Map<string, string>()
  input(name, type = 'f32') {
    this.inputs.set(name, type)
    return this
  }
  output(name, type = 'f32') {
    this.outputs.set(name, type)
    return this
  }
  param(name, fn) {
    this.params.set(name, configure(new Parameter(), fn))
    return this
  }
  state(name, fn) {
    this.states.set(name, fn)
    return this
  }
  use(name, part) {
    this.parts.set(name, part)
    return this
  }
  with(fragment) {
    Object.assign(this.methods, fragment.methods)
    return this
  }
  processor(name, part) {
    return this.use(name, part)
  }
  patch(connect) {
    // Compose the chosen mono chain into the same per-sample builder.
    return this.process(({ components, input, output }) => {
      const sink = Symbol('output')
      const link = (signal) => ({
        connect: (destination) => {
          if (destination === sink) {
            output.write(signal)
            return
          }
          const def = this.parts.get(destination)
          if (!def || def.inputs.size !== 1 || def.outputs.size !== 1)
            throw Error('A patch processor needs one declared input and output')
          const result = components[destination]({
            [[...def.inputs.keys()][0]]: signal,
          })
          return link(result[[...def.outputs.keys()][0]])
        },
      })
      connect({
        sources: { input: link(input.read()) },
        processors: Object.fromEntries(
          [...this.parts.keys()].map((k) => [k, k]),
        ),
        output: sink,
      })
    })
  }
  process(fn) {
    this.body = fn
    return this
  }
  block(fn) {
    this.mode = 'block'
    this.body = fn
    return this
  }
  build(fn) {
    this.configure = fn
    return this
  }
}
const methods = {
  add: 'fadd',
  sub: 'fsub',
  mul: 'fmul',
  div: 'fdiv',
  lt: 'flt',
  eq: 'feq',
  ...Object.fromEntries(Object.keys(OPS).map((k) => [k, k])),
}
export const reference = {
  project: 'Group .processor(name, component) instances in a mono .patch().',
  patch: 'Connect sources.input to named processors and output.',
  use: 'Instantiate a named component with independent state.',
  ringBuffer: 'Power-of-two delay storage. Read oldest() and push(sample).',
  smooth: 'Smooth a live control over a time constant in milliseconds.',
  choice: 'Choose a compile-time value from an array.',
  program: 'Declare a processor by name.',
  param: 'Declare a live slider or a structural choice.',
  slider: 'slider(min, max) · numerical control',
  runtime: 'Update at block boundaries.',
  compileTime: 'Rebuild when the choice changes.',
  state: 'Declare private scalar or ring memory.',
  process: 'Build a symbolic per-sample function.',
  block: 'Build the whole 128-frame process.',
  read: 'Read a sample or state value.',
  write: 'Emit an ordered memory store.',
  doc: 'Attach a string, documentation object or builder.',
  watch: 'Expose the latest observed sample offline.',
  name: 'Label this expression.',
  mix: 'Linear interpolation toward another value.',
  component: 'Define a reusable, stateful processor.',
  fragment: 'Define symbolic methods.',
  source: 'Build a note sequence.',
  repeat: 'Build a bounded helper.',
  ...Object.fromEntries(
    Object.entries(methods).map(([m, k]) => [
      m,
      k + ' · ' + OPS[k].join(' → '),
    ]),
  ),
}
function checked(values: any, kind: string) {
  return new Proxy(values, {
    get(obj, k) {
      if (typeof k === 'string' && !Object.hasOwn(obj, k))
        throw Error(
          'Unknown ' +
            kind +
            ' ' +
            k +
            '. Available: ' +
            Object.keys(obj).join(', '),
        )
      return obj[k]
    },
  })
}

export function author(
  prefix: number,
  choices: Record<string, any>,
  rate: number,
) {
  let root: Definition, sequence: any, raw: any, voice: Lambda
  const docs = new Map<string, Documented>()
  const pulse = {
    project: (name: string) => (root = new Definition(name)),
    program: (name: string) => (root = new Definition(name)),
    component: (name: string) => new Definition(name),
    fragment: () => new Fragment(),
    wire,
    useWire: (program) => {
      raw = program
    },
    source(name) {
      sequence = {
        name,
        notes: [],
        division: '1/8',
        velocity: [],
        wave: 'sine',
        decay: 1,
      }
      const seq: any = {}
      for (const key of ['division', 'notes', 'velocity'])
        seq[key] = (v) => {
          sequence[key] = v
          return seq
        }
      return {
        sequence(fn) {
          fn(seq)
          return this
        },
        voice(fn) {
          voice = fn
          return this
        },
      }
    },
  }
  function buildVoice() {
    if (!sequence) return
    sequence.events = sequence.notes.map((key, i) => {
      if (key === null) return null
      const note = /^([A-G])([#b]?)(-?\d+)$/.exec(key)
      if (!note && typeof key !== 'number')
        throw Error('Expected a note such as C2, got ' + key)
      const midi =
        typeof key === 'number'
          ? key
          : 12 * (Number(note![3]) + 1) +
            [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(note![1])] +
            (note![2] === '#' ? 1 : note![2] === 'b' ? -1 : 0)
      const hz = 440 * 2 ** ((midi - 69) / 12),
        velocity = sequence.velocity[i] ?? 1
      const synth: any = { decay: (power = 1) => ({ power }) }
      for (const wave of ['sine', 'saw', 'square', 'triangle'])
        synth[wave] = (frequency = hz) => {
          const event = { wave, hz: frequency, level: 1, decay: 1, midi }
          return {
            event,
            mul(x) {
              if (typeof x === 'number') event.level *= x
              else event.decay = x.power
              return this
            },
          }
        }
      const value = voice
        ? voice({ note: { midi, hz }, synth, velocity })
        : synth.sine(hz)
      if (!value?.event) throw Error('Return a synth oscillator from voice()')
      return { ...value.event, level: value.event.level * velocity }
    })
  }
  function describe(values: any, sampleRate: number) {
    return [...docs].map(([name, doc]) => {
      const { dynamic, ...info } = doc.info
      const fields = Object.entries(dynamic ?? {}).map(([k, fn]: any) => [
        k,
        String(fn({ value: values[name], params: values, sampleRate })),
      ])
      return { name, info, fields }
    })
  }
  function finish() {
    buildVoice()
    if (raw)
      return {
        wire: wire.wire(raw),
        sites: {},
        controls: [],
        docs: [],
        sequence,
      }
    if (!root) throw Error('Start with pulse.program("Name")')
    let n = 0,
      path = '',
      block = wire.block('entry', [], [], wire.ret()),
      fnName = 'process'
    const smoothers: Lambda[] = [],
      memory: any[] = [],
      helpers: any[] = [],
      sites: Record<string, Site> = {},
      controls: Control[] = [],
      initial: any[] = [],
      watches: any[] = []
    const uid = () => 'v' + n++
    const entry = block,
      main = wire.fn('process', [], 'unit', entry)
    let fn = main
    const site = (stack = new Error().stack): Site => {
      const frames = [
        ...(stack ?? '').matchAll(/pulse-draft\.js:(\d+):(\d+)/g),
      ].filter((m) => Number(m[1]) > prefix)
      return {
        lines: frames.map((m) => Number(m[1]) - prefix),
        cols: frames.map((m) => Number(m[2])),
        path,
      }
    }
    let remap = (v: any) => v.id
    const registry = root.methods
    class Value extends Documented {
      constructor(
        public id: string,
        public type: string,
        public at: Site,
      ) {
        super()
        for (const [k, m] of Object.entries(registry) as any)
          if (m.type === type) this[k] = (...args) => m.fn.call(this, ...args)
      }
      [Symbol.toPrimitive]() {
        throw Error(
          'Symbolic value in JavaScript arithmetic. Use .mul(), .add() or flow.if().',
        )
      }
      name(label) {
        this.at.label = label
        return this
      }
      doc(d) {
        super.doc(d)
        this.at.doc = this.description
        docs.set(this.at.label ?? this.id, this)
        return this
      }
      watch() {
        this.at.watch = true
        const slot = alloc(this.type, 1)
        store(slot, literal(0, 'u32'), this)
        watches.push({ slot, label: this.at.label ?? this.id })
        return this
      }
      mix(other, t) {
        return this.add(value(other).sub(this).mul(t))
      }
      gain(k) {
        return this.mul(k)
      }
      through(part) {
        return part(this)
      }
      [key: string]: any
    }
    function emit(op: any, type = 'f32') {
      const loc = site()
      sites[fnName + '/' + block.name + '/' + block.ops.length] = loc
      block.ops.push(op)
      return new Value(op.id, type, loc)
    }
    function literal(k, type = 'f32') {
      return emit(wire.c(uid(), type, k), type)
    }
    function value(x: any, type = 'f32') {
      return x instanceof Value ? x : literal(x, type)
    }
    for (const [m, k] of Object.entries(methods))
      Value.prototype[m] = function (other) {
        const op =
          this.type === 'u32' && ['add', 'mul', 'sub', 'lt', 'eq'].includes(m)
            ? 'u' + m
            : k
        return emit(
          wire.op(op, uid(), remap(this), remap(value(other, this.type))),
          OPS[op][2],
        )
      }
    function alloc(type, size, init = 0) {
      const slot = uid()
      memory.push(wire.state(slot, type, size))
      if (init !== 0) initial.push({ slot, value: init })
      return slot
    }
    const read = (r, i, type = 'f32') =>
      emit(wire.read(uid(), r, remap(i)), type)
    const store = (r, i, x) => emit(wire.write(r, remap(i), remap(value(x))))
    const index = (x) => value(x, 'u32')
    function storage(m: Memory) {
      const slot = alloc(m.type, m.size, m.init)
      if (!m.ring)
        return {
          read: (i = 0) => read(slot, index(i), m.type),
          write: (x, i = 0) => store(slot, index(i), value(x, m.type)),
        }
      if (m.size < 1 || m.size & (m.size - 1))
        throw Error('Ring length must be a power of two')
      const cursor = alloc('u32', 1)
      function pos() {
        return read(cursor, index(0), 'u32').and(m.size - 1)
      }
      return {
        oldest: () => read(slot, pos(), m.type),
        push(x) {
          const k = pos()
          store(slot, k, x)
          store(cursor, index(0), k.add(1))
        },
      }
    }
    function terminate(term) {
      sites[fnName + '/' + block.name + '/term'] = site()
      block.term = term
    }
    // Capture outer definitions only if the lambda uses them.
    function helper(count, init, body, name = uid()) {
      const prev = { fn, fnName, block, remap },
        start = n
      const i = uid(),
        a = uid()
      fnName = name
      block = wire.block('entry', [], [], wire.ret())
      fn = wire.fn(
        name,
        [wire.p(i, 'u32'), wire.p(a, init.type)],
        init.type,
        block,
      )
      helpers.push(fn)
      const captured = new Map()
      remap = (v) => {
        if (+v.id.slice(1) >= start) return v.id
        if (!captured.has(v)) {
          const id = uid()
          captured.set(v, id)
          fn.params.push(wire.p(id, v.type))
        }
        return captured.get(v)
      }
      const acc = new Value(a, init.type, site())
      const out = body({ index: new Value(i, 'u32', site()), acc })
      terminate(wire.ret(remap(out ?? acc)))
      ;({ fn, fnName, block, remap } = prev)
      return emit(
        wire.repeat(
          uid(),
          count,
          remap(init),
          name,
          ...[...captured.keys()].map(remap),
        ),
        init.type,
      )
    }
    const repeat = (count) => ({
      initial: (x) => ({ body: (f) => helper(count, value(x), f) }),
      each: (f) =>
        helper(count, index(0), (ctx) => {
          f(ctx)
          return ctx.acc
        }),
    })
    function branch(cond, yes, no, type) {
      const prev = block,
        outer = remap
      const join = wire.block(uid(), [wire.p(uid(), type)], [], wire.ret())
      function arm(f) {
        const start = n,
          entry = wire.block(uid(), [], [], wire.ret()),
          args: any[] = [],
          cache = new Map()
        block = entry
        fn.blocks.push(block)
        remap = (v) => {
          if (+v.id.slice(1) >= start) return v.id
          if (!cache.has(v)) {
            const id = uid()
            cache.set(v, id)
            entry.params.push(wire.p(id, v.type))
            args.push(outer(v))
          }
          return cache.get(v)
        }
        terminate({
          op: 'jump',
          edge: { to: join.name, args: [remap(value(f(), type))] },
        })
        return { to: entry.name, args }
      }
      const left = arm(yes),
        right = arm(no)
      block = prev
      remap = outer
      terminate({ op: 'br', cond: outer(cond), yes: left, no: right })
      block = join
      fn.blocks.push(join)
      const joined = new Map(),
        start = n
      remap = (v) => {
        if (+v.id.slice(1) >= start || v.id === join.params[0].id) return v.id
        if (!joined.has(v)) {
          const id = uid()
          joined.set(v, id)
          join.params.push(wire.p(id, v.type))
          for (const e of [left, right]) {
            const armBlock = fn.blocks.find((b) => b.name === e.to)
            const parameter = uid()
            armBlock.params.push(wire.p(parameter, v.type))
            e.args.push(outer(v))
            armBlock.term.edge.args.push(parameter)
          }
        }
        return joined.get(v)
      }
      return new Value(join.params[0].id, type, site())
    }
    const flow = {
      if: (cond) => ({
        then: (yes) => ({
          else: (no) => ({ result: (type) => branch(cond, yes, no, type) }),
        }),
      }),
    }
    function instantiate(def: Definition, instance: string) {
      docs.set(instance || def.title, def)
      Object.assign(registry, def.methods)
      const params = Object.create(null),
        state = Object.create(null),
        components = Object.create(null)
      for (const [key, p] of def.params) {
        const name = instance ? instance + '.' + key : key
        docs.set(name, p)
        const c = { ...p.spec, name, doc: p.description }
        c.value = choices[name] ?? c.value ?? c.choices?.[0] ?? c.min
        if (p.structural) params[key] = c.value
        else {
          c.slot = alloc('f32', 1)
          if (c.smoothing) {
            const previous: any = storage(new Memory().initial(c.value))
            smoothers.push(() => {
              const next = previous
                .read()
                .mix(
                  read(c.slot, index(0)),
                  1 - Math.exp(-1000 / (rate * c.smoothing)),
                )
              previous.write(next)
              params[key] = next
            })
          } else if (
            controls.filter((c) => c.slot).length >=
            PROFILE.maxParams - 2
          ) {
            Object.defineProperty(params, key, {
              enumerable: true,
              get: () => read(c.slot, index(0)),
            })
          } else {
            params[key] = read(c.slot, index(0))
            Object.assign(params[key].at, site(p.declaration), {
              label: name,
              doc: p.description,
            })
          }
        }
        controls.push(c)
      }
      for (const [name, f] of def.states) {
        const m = configure(new Memory(), f, { params })
        state[name] = storage(m)
        docs.set(instance ? instance + '.' + name : name, m)
      }
      for (const [key, part] of def.parts) {
        const label = instance ? instance + '.' + key : key
        const sub = instantiate(part, label)
        components[key] = (args) => {
          const old = path
          path = label
          for (const [key, type] of part.inputs) {
            if (args[key]?.type !== type)
              throw Error(label + ' expects ' + key + ': ' + type)
          }
          const result = part.body({
            ...sub,
            input: args,
            params: {
              ...sub.params,
              ...Object.fromEntries(
                Object.entries(args).filter(([k]) => part.params.has(k)),
              ),
            },
          })
          for (const [key, type] of part.outputs) {
            if (result?.[key]?.type !== type)
              throw Error(label + ' must return ' + key + ': ' + type)
          }
          path = old
          return result
        }
      }
      return {
        state: checked(state, 'state'),
        params: checked(params, 'parameter'),
        components: checked(components, 'component'),
        repeat,
        flow,
        f32: (x) => literal(x),
        u32: index,
      }
    }
    const ctx = instantiate(root, '')
    for (const [k, m] of Object.entries(registry)) docs.set(k, m as Method)
    root.configure?.({
      ...ctx,
      state: { ...ctx.state, f32: () => storage(new Memory()) },
      process: (f) => root.process(f),
    })
    if (!root.body) throw Error('Define .process() or .block()')
    const input = { read: (i) => read('input', index(i)) }
    if (root.mode === 'block' && smoothers.length)
      throw Error('Use smooth() in sample mode')
    if (root.mode === 'block')
      root.body({
        ...ctx,
        input,
        output: { write: (i, x) => store('output', index(i), x) },
      })
    else
      helper(
        128,
        index(0),
        ({ index: i, acc }) => {
          smoothers.forEach((f) => f(ctx))
          root.body({
            ...ctx,
            input: { read: () => input.read(i) },
            output: { write: (x) => store('output', i, x) },
          })
          return acc
        },
        'step',
      )
    terminate(wire.ret())
    const values = Object.fromEntries(controls.map((c) => [c.name, c.value]))
    return {
      wire: JSON.stringify(wire.moduleOf(memory, main, ...helpers), null, 2),
      controls,
      initial,
      sites,
      watches,
      docs: describe(values, rate),
      sequence,
    }
  }
  return { pulse, finish, describe }
}
