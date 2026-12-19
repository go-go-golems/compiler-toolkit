import { bytecodeListing, type BytecodeDetail } from '../../bytecode'
// Trusted, read-only printers. No program from a package is evaluated here.
export type Line = Omit<BytecodeDetail, 'section'> & {
  text: string
  id?: number
  type?: string
  inputs?: number[]
}
export type Section = {
  name: string
  dialect: string
  path: string
  fn?: string
  lines: Line[]
}
type Emit = (line: string, indent?: number, detail?: BytecodeDetail) => void
type Printer = (wire: any, emit: Emit) => void
const literal = (v: any) => JSON.stringify(v) ?? 'undefined'
const key = (v: string) => (/^[a-zA-Z_$][\w$]*$/.test(v) ? v : literal(v))
const binary = new Map(
  Object.entries({
    add: '+',
    sub: '-',
    mul: '*',
    div: '/',
    mod: '%',
    eq: '==',
    lt: '<',
    gt: '>',
    lte: '<=',
    gte: '>=',
  }),
)

function schema(t: any): string {
  if (typeof t === 'string') return t
  if (!t?.kind || !Array.isArray(t.args)) return expr(t)
  if (t.kind === 'record')
    return (
      '{ ' +
      Object.entries(t.args[0])
        .map(([k, v]) => key(k) + ': ' + schema(v))
        .join(', ') +
      ' }'
    )
  return t.kind + '<' + t.args.map(schema).join(', ') + '>'
}

// View, Action, Score, Frame, Brush and the data services share SDK expressions.
function expr(x: any): string {
  if (!x || typeof x !== 'object') return literal(x)
  if (Array.isArray(x)) return '[' + x.map(expr).join(', ') + ']'
  if (!x.$ || !Array.isArray(x.args))
    return (
      '{ ' +
      Object.entries(x)
        .map(([k, v]) => key(k) + ': ' + expr(v))
        .join(', ') +
      ' }'
    )
  const [a, b] = x.args
  switch (x.$) {
    case 'get':
      return 'state.' + key(a)
    case 'cap':
      return 'cap.' + key(a)
    case 'param':
      return 'param.' + key(a)
    case 'program':
      return '@' + a
    case 'item':
    case 'index':
      return '%' + x.$ + a
    case 'capture':
    case 'input':
    case 'event':
    case 'result':
      return x.$
    case 'field':
      return expr(a) + '.' + key(b)
    case 'literal':
      return literal(a)
    case 'not':
      return '!' + expr(a)
  }
  const op = binary.get(x.$)
  if (op) return '(' + expr(a) + ' ' + op + ' ' + expr(b) + ')'
  return x.$ + '(' + x.args.map(expr).join(', ') + ')'
}
function view(node: any, out: Emit, depth = 0) {
  const { kind, key: id, options, children, events, value } = node
  const opts = Object.entries(options)
    .map(([k, v]) => k + '=' + expr(v))
    .join('  ')
  out(
    `ui.${kind}  ${literal(id)}` +
      (value != null ? '  ' + expr(value) : '') +
      (opts ? '  ' + opts : ''),
    depth,
  )
  for (const [event, binding] of Object.entries<any>(events)) {
    const { handler, payload } = binding
    out(
      `on.${event} → ${handler}` +
        (payload === undefined ? '' : '  ' + expr(payload)),
      depth + 1,
    )
  }
  children.forEach((child, i) => {
    if (!child) return
    if (kind === 'when') out(i ? 'ui.else' : 'ui.then', depth + 1)
    view(child, out, depth + (kind === 'when' ? 2 : 1))
  })
}
function statements(code: any[], out: Emit, d = 0) {
  for (const [op, a, b, c, e] of code) {
    switch (op) {
      case 'if':
      case 'ifSome':
        out('flow.' + op + '  ' + expr(a), d)
        statements(b, out, d + 1)
        if (c.length) {
          out('flow.else', d)
          statements(c, out, d + 1)
        }
        break
      case 'repeat':
      case 'each':
      case 'pairs':
        out(
          `flow.${op}  ${expr(a)}  max=${b}  as ` +
            (op === 'repeat' ? '' : '%item' + e + ', ') +
            '%index' +
            e,
          d,
        )
        statements(c, out, d + 1)
        break
      case 'set':
        out(`state.set  ${key(a)} ← ${expr(b)}`, d)
        break
      case 'request':
      case 'send':
        out(`ipc.${op}  ${expr(a)}.${b}`, d)
        if (c && typeof c === 'object' && !c.$ && !Array.isArray(c)) {
          for (const [name, v] of Object.entries(c))
            out(key(name) + ' = ' + expr(v), d + 1)
        } else out(expr(c), d + 1)
        if (e) out('reply  ' + expr(e), d + 1)
        break
      case 'draw': {
        out('draw.' + a, d)
        const names = a === 'line' ? ['x1', 'y1', 'x2', 'y2', 'style'] : []
        b.forEach((arg, i) =>
          out((names[i] ?? '[' + i + ']') + ' = ' + expr(arg), d + 1),
        )
        break
      }
      case 'emitNote':
        out('score.emitNote', d)
        for (const [name, v] of Object.entries(a))
          out(key(name) + ' = ' + expr(v), d + 1)
        break
      default:
        out(
          'act.' +
            op +
            '  ' +
            [a, b, c, e]
              .filter((x) => x !== undefined)
              .map(expr)
              .join(', '),
          d,
        )
    }
  }
}
const ref = (x: string) => '%' + x
const refs = (xs: string[]) => xs.map(ref).join(', ')
function pulse(w, out: Emit) {
  const params = (xs) => xs.map((x) => ref(x.id) + ': ' + x.type).join(', ')
  for (const r of w.state) out(`state.${r.name}  ${r.type}[${r.length}]`)
  for (const fn of w.functions) {
    out(`func @${fn.name}(${params(fn.params)}) → ${fn.result}`)
    for (const block of fn.blocks) {
      out(`${block.name}(${params(block.params)}):`, 1)
      for (const x of [...block.ops, block.term]) {
        const edge = (e) => e.to + '(' + refs(e.args) + ')'
        let args
        switch (x.op) {
          case 'const':
            args = x.type + ' ' + literal(x.value)
            break
          case 'read':
            args = x.region + '[' + ref(x.index) + ']'
            break
          case 'write':
            args = x.region + '[' + ref(x.index) + '] ← ' + ref(x.value)
            break
          case 'repeat':
            args = `${x.count} × @${x.fn}(${refs([x.init, ...x.captures])})`
            break
          case 'call':
            args = '@' + x.fn + '(' + refs(x.args) + ')'
            break
          case 'jump':
            args = edge(x.edge)
            break
          case 'br':
            args = `${ref(x.cond)}, ${edge(x.yes)}, ${edge(x.no)}`
            break
          default:
            args = refs(x.args)
        }
        out((x.id ? ref(x.id) + ' = ' : '') + 'p.' + x.op + '  ' + args, 2)
      }
    }
  }
}

// Register one printer per versioned dialect. All of the inspectors share this table.
const printers: Record<string, Printer> = {
  'view/1': view,
  'ctk-js/1': bytecodeListing,
  'action/1': (w, out) => {
    out('action.' + w.type + '  ' + w.signature.map(schema).join(', '))
    statements(w.code, out, 1)
  },
  'score/1': (w, out) => {
    out('score.ticksPerBeat  ' + w.ticksPerBeat)
    statements(w.code, out)
  },
  'frame/1': (w, out) => {
    for (const [k, t] of Object.entries(w.inputs))
      out('frame.input  ' + k + '  ' + schema(t))
    statements(w.code, out)
  },
  'brush/1': (w, out) => {
    out('brush.footprint  ' + expr(w.footprint))
    w.pixel.forEach((v, i) => out('pixel.' + 'rgba'[i] + ' = ' + expr(v)))
  },
  'pipe/1': (w, out) => {
    for (const x of w.imports ?? [])
      out(
        'pipe.import  ' +
          x.name +
          '  ' +
          expr(x.schema) +
          '  ' +
          expr(x.rights),
      )
    out(
      `pipe.pages  ${w.source.alias}.${w.source.method}  ${expr(w.source.args)}`,
    )
    for (const s of w.stages) {
      const { op, expr: v, n, ...rest } = s
      out(
        'pipe.' +
          op +
          '  ' +
          (op === 'call' ? expr(rest) + '  ' : '') +
          expr(op === 'take' ? n : v),
      )
    }
    out('pipe.collect  max=' + w.max)
  },
  'reduce/1': (w, out) => {
    out('reduce.state  ' + expr(w.defaults))
    out('reduce.on  ' + expr(w.type))
    statements(w.code, out, 1)
    out('reduce.snapshot  ' + expr(w.output))
  },
  'query/1': (w, out) => {
    for (const f of w.filters ?? []) out('query.filter  ' + expr(f))
    for (const [v, dir] of w.order ?? [])
      out('query.orderBy  ' + expr(v) + '  ' + dir)
  },
  'text/1': (w, out) => {
    if (w.output) out('text.output  ' + expr(w.output))
    for (const edit of w.edits ?? []) {
      out('flow.if  ' + expr(edit.cond))
      out(
        `text.replace  ${expr(edit.start)} .. ${expr(edit.end)} ← ${expr(edit.value)}`,
        1,
      )
    }
    for (const k of ['prefix', 'suffix', 'upper'])
      if (k in w) out('text.' + k + '  ' + expr(w[k]))
  },
  'pulse/1': pulse,
}

export function isProgram(x: any) {
  return (
    typeof x?.dialect === 'string' &&
    Object.hasOwn(printers, x.dialect) &&
    !!x.wire
  )
}
function graphLine(node): Line {
  const operands = node.inputs.map(ref)
  if (node.field !== undefined) operands.unshift(literal(node.field))
  if (node.op === 'constant') operands.push(literal(node.value))
  const opcode = 'ui.' + (node.operation ?? node.op)
  const text = operands.length
    ? opcode.padEnd(16) + ' ' + operands.join(', ')
    : opcode
  return { text, id: node.id, type: node.type, inputs: node.inputs }
}

// Keep paths so two programs with the same local name remain distinguishable.
// Values outside the embedded programs are still part of the inspected message.
export function presentations(value: any): Section[] {
  const sections: Section[] = []
  const covered = new Set<object>()
  function visit(x, path: string) {
    if (!x || typeof x !== 'object' || ArrayBuffer.isView(x)) return
    if (x.format === 'ctk-ign/1') {
      for (const fn of x.functions) {
        const lines: Line[] = [
          { text: 'fn ' + fn.name + '(' + fn.params.join(', ') + ') {' },
        ]
        for (const block of fn.blocks) {
          lines.push({ text: '  ' + block.name + ':' })
          for (const line of block.lines) {
            const where = line.origin?.where
            const prefix = fn.name + '@'
            lines.push({
              text: '    ' + line.text,
              origin: line.origin,
              id: line.id ?? undefined,
              inputs: line.inputs,
              closure: line.closure,
              binding: line.binding,
              offset: where?.startsWith(prefix)
                ? Number(where.slice(prefix.length))
                : undefined,
            })
          }
        }
        lines.push({ text: '}' })
        sections.push({
          name: fn.name,
          fn: fn.name,
          dialect: 'ign',
          path,
          lines,
        })
      }
    } else if (x.verified && Array.isArray(x.graphs)) {
      for (const g of x.graphs)
        sections.push({
          name: g.name,
          path,
          dialect: 'CTK',
          lines: g.nodes.map(graphLine),
        })
    } else if (
      Array.isArray(x.rows) &&
      x.blocks &&
      typeof x.wasmBytes === 'number'
    ) {
      // Compiler replies already carry listings including the original instruction text.
      const groups = new Map<string, Section>()
      for (const r of x.rows) {
        const id = r.stage + '/' + r.fn
        if (!groups.has(id))
          groups.set(id, { name: r.fn, dialect: r.stage, path, lines: [] })
        groups.get(id)!.lines.push({ text: r.text })
      }
      sections.push(...groups.values())
    } else {
      const rawPulse = x.version === 'pulse/1'
      const dialect = rawPulse ? 'pulse/1' : x.dialect
      if (!rawPulse && !isProgram(x)) {
        for (const [k, v] of Object.entries(x))
          visit(v, path + (Array.isArray(x) ? '[' + k + ']' : '.' + key(k)))
        return
      }
      const wire = rawPulse ? x : x.wire
      const name = x.name ?? (rawPulse ? 'Pulse' : dialect.split('/')[0])
      let section: Section = { path, dialect, name, lines: [] }
      const out: Emit = (text, d = 0, { section: fn, ...detail } = {}) => {
        if (fn) {
          if (section.lines.length && section.name !== name) {
            sections.push(section)
            section = { path, dialect, name, lines: [] }
          }
          section.name = name + ' / ' + fn
          section.fn = fn
        }
        section.lines.push({
          text: '  '.repeat(d) + text,
          ...detail,
        })
      }
      if (x.origin) out('// ' + x.origin + (x.version ? ' · ' + x.version : ''))
      for (const p of x.params ?? [])
        out(
          'param.' + key(p.key) + ' = ' + expr(p.value) + '  ' + schema(p.type),
        )
      if (wire.limits) out('limits  ' + expr(wire.limits))
      printers[dialect](wire, out)
      sections.push(section)
    }
    covered.add(x)
  }
  try {
    visit(value, '$')
    if (
      !sections.length ||
      sections.some(
        (s) =>
          typeof s.name !== 'string' ||
          typeof s.dialect !== 'string' ||
          s.lines.some(
            (l) =>
              typeof l.text !== 'string' ||
              (l.closure !== undefined && typeof l.closure !== 'string') ||
              (l.binding !== undefined && typeof l.binding !== 'string') ||
              (l.inputs !== undefined && !Array.isArray(l.inputs)) ||
              (l.type !== undefined && typeof l.type !== 'string') ||
              (l.origin &&
                (typeof l.origin.where !== 'string' ||
                  typeof l.origin.text !== 'string' ||
                  (l.origin.line !== undefined &&
                    !Number.isInteger(l.origin.line)))),
          ),
      )
    )
      return []
    const lines: Line[] = []
    function context(v, path) {
      if (covered.has(v)) return
      if (v && typeof v === 'object' && Object.keys(v).length) {
        const entries = Object.entries(v)
        if (
          path === '$' ||
          Array.isArray(v) ||
          entries.some(([, a]) => a && typeof a === 'object')
        ) {
          for (const [k, a] of entries)
            context(a, path + (Array.isArray(v) ? '[' + k + ']' : '.' + key(k)))
          return
        }
      }
      lines.push({ text: path + ' = ' + expr(v) })
    }
    if (value?.format !== 'patchos.app/1') context(value, '$')
    if (lines.length)
      sections.push({ path: '$', name: 'Other fields', dialect: 'Data', lines })
    return sections
  } catch {
    // A trace can contain incomplete or rejected input. Keep the original YAML accessible.
    return []
  }
}
