import { Documented } from '@go-go-golems/compiler-toolkit'
import { arrayInfo, arrayRankLimit, makeArray, rowMajorRef } from './arrays.ts'
import { unpack } from './list.ts'
import { floatFormat } from './float-formats.ts'
import { formats, roundTo, type FloatFormat } from './real.ts'
import type { Heap, Word } from './heap.ts'
import type { Readtable, ReadMacro } from './readtable.ts'
import type { World } from './world.ts'

// A low-level graph borrows the occurrence. Compiler-generated values
// needed by its stages share the existing reader lifetime.
const owner = Symbol('reader roots')
export interface Occurrence {
  readonly [owner]?: Set<Word>
  readonly value: Word
  readonly file: string
  readonly start: number
  readonly end: number
  readonly children: readonly Occurrence[]
  readonly tail?: Occurrence
}

export function retainGenerated(form: Occurrence, value: Word): Word {
  form[owner]?.add(value)
  return value
}

export function reader(world: World, text: string, file = '<string>'): Reader {
  return new Reader(world, text, file)
}

export const characterNames = new Map([
  ['Space', ' '], ['Newline', '\n'], ['Tab', '\t'], ['Return', '\r'],
  ['Page', '\f'], ['Backspace', '\b'], ['Rubout', '\x7f'],
])
const characters = new Map(Array.from(characterNames, ([name, c]) => [name.toUpperCase(), c]))
characters.set('LINEFEED', '\n')

function decimal(heap: Heap, token: string, defaultFormat: () => FloatFormat): Word | undefined {
  if (/^[+-]?\d+\.?$/.test(token)) return heap.integer(BigInt(token.replace(/\.$/, '')))
  const ratio = /^([+-]?\d+)\/(\d+)$/.exec(token)
  if (ratio) return heap.ratio(BigInt(ratio[1]), BigInt(ratio[2]))
  const literal = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:([esfdl])([+-]?\d+))?$/i.exec(token)
  if (!literal) return
  const [, mantissa, marker, exponent] = literal
  const format = !marker || /e/i.test(marker) ? defaultFormat() : /[dl]/i.test(marker) ? 'double' : 'single'
  const minus = mantissa[0] === '-'
  const point = mantissa.indexOf('.')
  const fraction = point === -1 ? 0 : mantissa.length - point - 1
  const raw = mantissa.replace(/^[+-]/, '').replace('.', '').replace(/^0+/, '')
  if (!raw) return heap.float(minus ? -0 : 0, format)
  // Refuse an impossible decimal magnitude before exponentiation. A possible
  // order lies between half the least subnormal and the next power above max.
  const { digits, min, max } = formats[format]
  const order = Number(exponent ?? 0) - fraction + raw.length - 1
  if (order > Math.floor((max + 1) * Math.log10(2))) throw Error('float literal overflow')
  if (order < Math.floor((min - digits) * Math.log10(2))) throw Error('float literal underflow')
  let end = raw.length
  while (raw[end - 1] === '0') end--
  const significand = raw.slice(0, end)
  const scale = BigInt(order + 1 - significand.length)
  const m = BigInt(significand)
  const { value } = scale < 0n ? roundTo(m, 10n ** -scale, format) : roundTo(m * 10n ** scale, 1n, format)
  if (!Number.isFinite(value)) throw Error('float literal overflow')
  if (!value) throw Error('float literal underflow')
  return heap.float(minus ? -value : value, format)
}

function rational(heap: Heap, radix: number, token: string): Word {
  const parts = /^([+-]?)([0-9a-z]+)(?:\/([0-9a-z]+))?$/i.exec(token)
  if (radix < 2 || radix > 36 || !parts) throw Error('expected a rational in radix 2 through 36')
  function digits(s: string) {
    let n = 0n
    for (const c of s) {
      const d = parseInt(c, radix)
      if (Number.isNaN(d)) throw Error('invalid digit in base ' + radix)
      n = n * BigInt(radix) + BigInt(d)
    }
    return n
  }
  const num = digits(parts[2]) * (parts[1] === '-' ? -1n : 1n)
  return parts[3] ? heap.ratio(num, digits(parts[3])) : heap.integer(num)
}

type Label = { value?: Word; pending?: Word }
const dot = Symbol('dotted tail')
// The gate exercises the complete nesting budget, including recursive macro invocation.
const nestingLimit = arrayRankLimit

/** Cursor and temporary roots belong to a single input. Close it when stopping before EOF. */
export class Reader extends Documented {
  declare readonly world: World
  declare readonly file: string
  declare private readonly text: string
  private override?: Readtable
  private lookup?: (name: Word) => Word
  private enabled = new Set(['COMMON-LISP', 'CTK'])
  private pos = 0
  private needsInput = false
  private depth = 0
  private quasi = 0
  private suppress = false
  private readingFeature = false
  private padding = 0
  private readonly labels = new Map<number, Label>()
  private readonly replacements = new Map<Word, Word>()
  private held = new Set<Word>()
  private release?: () => void

  constructor(world: World, text: string, file = '<string>') {
    super()
    this.world = world
    this.text = text
    this.file = file
    this.doc({ summary: 'Read a single object with half-open source ranges. Close to release the last form.' })
  }

  /** The last read stopped partway through a form at the end of the source. */
  get incomplete() { return this.needsInput }
  private unfinished(message: string): never {
    this.needsInput = true
    throw Error(message)
  }

  get offset() { return this.pos }
  get suppressed() { return this.suppress }
  get table() { return this.override ?? this.world.readtables.current(this.lookup) }
  using(table: Readtable): this { this.override = table; return this }
  /** Look up special variables at the read that uses them. */
  bindings(lookup: (name: Word) => Word): this { this.lookup = lookup; return this }
  private defaultFormat = () => {
    const name = this.world.cl('*READ-DEFAULT-FLOAT-FORMAT*')
    const value = this.lookup ? this.lookup(name) : this.world.symbol(name).value.get()
    const format = floatFormat(this.world, value)
    if (!format) throw Error('expected a float format in *READ-DEFAULT-FLOAT-FORMAT*')
    return format
  }
  features(...names: string[]): this { this.enabled = new Set(names); return this }

  peek(): string | undefined {
    const cp = this.text.codePointAt(this.pos)
    return cp === undefined ? undefined : String.fromCodePoint(cp)
  }

  take(): string {
    const c = this.peek()
    if (c === undefined) this.unfinished('unexpected end of input')
    this.pos += c.length
    return c
  }

  close(): void {
    if (this.depth) throw Error('cannot close during a read')
    this.release?.()
    this.release = undefined
    this.held.clear()
    this.held = new Set()
    this.labels.clear()
    this.replacements.clear()
  }

  read(): Occurrence | undefined {
    if (this.depth) throw Error('use next() inside a reader macro')
    this.close()
    this.needsInput = false
    this.release = this.world.heap.roots(() => this.held)
    // One CL linear-memory page of implicit 64-bit fields per form.
    this.padding = Math.min(65536 / 8, this.world.heap.describe().maxWords)
    try {
      const result = this.object()
      if (result === dot) throw Error('unexpected dot')
      if (!result) this.close()
      else if (this.replacements.size) return this.finishLabels(result)
      return result
    } catch (error) {
      this.close()
      throw Error(this.file + ':' + this.pos + ': ' + (error instanceof Error ? error.message : String(error)))
    }
  }

  /** Read a required operand with the current label table and temporary roots. */
  next(): Occurrence {
    if (!this.depth) throw Error('use read() for a top-level form')
    const child = this.object()
    if (!child) this.unfinished('expected an object')
    if (child === dot) throw Error('expected an object')
    return child
  }

  private occurrence(start: number, value: Word, children: readonly Occurrence[] = [], tail?: Occurrence): Occurrence {
    this.held.add(value)
    return { value, file: this.file, start, end: this.pos, children, tail, [owner]: this.held }
  }

  private invoke(start: number, callback: ReadMacro, c: string, prefix?: number) {
    const x = callback(this, c, prefix)
    if (x === undefined) return
    if (this.suppress) return this.occurrence(start, this.world.nil)
    return typeof x === 'bigint' ? this.occurrence(start, x) : this.occurrence(start, x.value, x.children, x.tail)
  }

  /** Stop at the current list delimiter even after a macro produces no object. */
  private object(list = false): Occurrence | typeof dot | undefined {
    if (this.depth >= nestingLimit) throw Error('reader nesting limit exceeded')
    this.depth++
    try {
      while (this.pos < this.text.length) {
        const start = this.pos, c = this.peek()!
        if (/\s/.test(c)) { this.take(); continue }
        const entry = this.table.entry(c)
        if (!entry) return this.atom(start)
        this.take()
        if (entry.read) {
          const item = this.invoke(start, entry.read, c)
          if (item) return item
        } else if (c === ';') {
          while (this.pos < this.text.length && !/[\r\n]/.test(this.take())) {}
        } else if (c === ')') {
          if (list) return
          throw Error('unexpected )')
        } else if (c === '(') {
          return this.sequence(start)
        } else if (c === '"') {
          let text = ''
          for (let ch = this.take(); ch !== '"'; ch = this.take()) text += ch === '\\' ? this.take() : ch
          return this.occurrence(start, this.suppress ? this.world.nil : this.world.heap.string(text))
        } else if (c === '#') {
          const item = this.dispatch(start)
          if (item) return item
        } else {
          return this.prefix(start, c)
        }
      }
      if (list) this.unfinished('missing )')
    } finally {
      this.depth--
    }
  }

  private prefix(start: number, c: string): Occurrence {
    const depth = this.quasi
    let name: string
    if (c === "'") name = 'QUOTE'
    else if (c === "#'") name = 'FUNCTION'
    else if (c === '`') { name = 'QUASIQUOTE'; this.quasi++ }
    else {
      if (!this.quasi && !this.suppress) throw Error('comma outside backquote')
      this.quasi--
      const modifier = this.peek()
      if (modifier === '@' || modifier === '.') this.take()
      name = modifier === '@' ? 'UNQUOTE-SPLICING' : modifier === '.' ? 'UNQUOTE-NSPLICING' : 'UNQUOTE'
    }
    try {
      const head = this.suppress ? this.world.nil : name === 'QUOTE' || name === 'FUNCTION'
        ? this.world.cl(name) : this.world.package('CTK').intern(name)
      return this.list(start, [this.occurrence(start, head), this.next()])
    } finally {
      this.quasi = depth
    }
  }

  private list(start: number, children: Occurrence[], tail?: Occurrence) {
    let result = tail?.value ?? this.world.nil
    if (!this.suppress) {
      for (let i = children.length - 1; i >= 0; i--) result = this.world.heap.cons(children[i].value, result)
    }
    return this.occurrence(start, result, children, tail)
  }

  private length(written: number, count?: number) {
    const extra = (count ?? written) - written
    if (extra < 0 || (extra && !written)) throw Error('wrong number of vector elements')
    if (extra > this.padding) throw Error('vector padding budget exceeded')
    this.padding -= extra
    return written + extra
  }

  private sequence(start: number, vector = false, count?: number) {
    const children: Occurrence[] = []
    for (;;) {
      const child = this.object(true)
      if (!child) break
      if (child === dot) {
        if (vector || !children.length) throw Error('unexpected dot')
        const tail = this.next()
        if (this.object(true)) throw Error('expected ) after dotted tail')
        return this.list(start, children, tail)
      }
      children.push(child)
    }
    if (!vector) return this.list(start, children)
    if (this.suppress) return this.occurrence(start, this.world.nil)
    const n = this.length(children.length, count), values = children.map(x => x.value)
    while (values.length < n) values.push(values[values.length - 1])
    return this.occurrence(start, this.world.heap.allocate('vector', values), children)
  }

  private boundary() {
    const c = this.peek()
    return c === undefined || /\s/.test(c) || this.table.entry(c)?.terminating
  }

  private raw() {
    const start = this.pos
    while (!this.boundary()) this.take()
    return this.text.slice(start, this.pos)
  }

  private atom(start: number, fresh = false): Occurrence | typeof dot {
    const chars: string[] = [], escaped: boolean[] = []
    let bars = false, quoted = false
    const tokenStart = this.pos
    let lastColon = -1
    while (bars || !this.boundary()) {
      const c = this.take()
      if (c === '|') { bars = !bars; quoted = true; continue }
      if (c === '\\') quoted = true
      if (c === ':' && !bars) lastColon = this.pos
      chars.push(c === '\\' ? this.take() : c)
      escaped.push(bars || c === '\\')
    }
    if (this.pos === tokenStart) throw Error('expected symbol name')
    if (this.suppress) return this.occurrence(start, this.world.nil)
    const folded = this.table.fold(chars, escaped)
    const token = folded.join('')
    if (!quoted && !fresh) {
      if (token === '.') return dot
      if (/^\.+$/.test(token)) throw Error('invalid dot token')
      const n = decimal(this.world.heap, token, this.defaultFormat)
      if (n !== undefined) return this.occurrence(start, n)
    }
    const separators: number[] = []
    chars.forEach((c, i) => { if (c === ':' && !escaped[i]) separators.push(i) })
    const w = this.world
    if (!separators.length) return this.occurrence(start, fresh ? w.uninterned(token)
      : this.readingFeature ? w.keyword(token) : w.currentPackage(this.lookup).intern(token))
    const [a, b] = separators
    if (fresh || lastColon === this.pos || separators.length > 2 || (b !== undefined && b !== a + 1))
      throw Error('invalid package marker')
    const name = folded.slice((b ?? a) + 1).join('')
    if (!a && this.text[tokenStart] === ':') {
      if (b !== undefined) throw Error('expected a package before ::')
      return this.occurrence(start, w.keyword(name))
    }
    const pkg = w.package(folded.slice(0, a).join(''))
    if (b !== undefined) return this.occurrence(start, pkg.intern(name))
    if (pkg.status(name) !== 'external') throw Error(name + ' is not external in ' + pkg.name)
    return this.occurrence(start, pkg.find(name)!)
  }

  private dispatch(start: number): Occurrence | undefined {
    const digits = this.pos
    while (/[0-9]/.test(this.peek() ?? '')) this.take()
    const n = this.pos === digits ? undefined : Number(this.text.slice(digits, this.pos))
    if (n !== undefined && !Number.isSafeInteger(n)) throw Error('dispatch prefix exceeds safe integer range')
    const c = this.take(), key = c.toUpperCase()
    const callback = this.table.submacro(c)
    if (callback) return this.invoke(start, callback, c, n)
    const w = this.world, h = w.heap
    const result = (word: Word) => this.occurrence(start, word)
    // Skipped pathnames, structures and arrays each own one following datum.
    if (this.suppress && ['A', 'S', 'P'].includes(key)) { this.next(); return result(w.nil) }
    if (n !== undefined && !['(', '*', 'R', 'A', '=', '#'].includes(key)) throw Error('unexpected dispatch prefix')
    switch (key) {
      case '|': {
        let nesting = 1
        while (nesting) {
          const ch = this.take()
          if (ch === '#' && this.peek() === '|') { this.take(); nesting++ }
          else if (ch === '|' && this.peek() === '#') { this.take(); nesting-- }
        }
        return
      }
      case "'": return this.prefix(start, "#'")
      case '(': return this.sequence(start, true, n)
      case 'A': {
        if (n === undefined || n >= arrayRankLimit) throw Error('expected a supported array rank')
        const contents = this.next(), dimensions: number[] = []
        // Infer the shape from the first branch. MAKE-ARRAY checks every
        // sibling for the same shape, including vectors and empty axes.
        let item = contents.value, count = 1n
        for (let axis = 0; axis < n; axis++) {
          const info = arrayInfo(h, item)
          const items = info?.dimensions.length === 1 ? undefined : unpack(w, item)
          const size = items?.length ?? info!.fillPointer ?? info!.totalSize
          dimensions.push(size)
          count *= BigInt(size)
          item = !size ? w.nil : items ? items[0] : rowMajorRef(h, item, 0)
        }
        // A short label can repeat an entire subtree. Bound implicit
        // expansion before allocating the rectangular backing vector. Every
        // explicit element consumes at least one source code unit.
        const implicit = count - BigInt(this.pos - start)
        if (implicit > BigInt(this.padding)) throw Error('array padding budget exceeded')
        if (implicit > 0n) this.padding -= Number(implicit)
        const a = makeArray(w, dimensions, 'T', { initialContents: contents.value })
        return this.occurrence(start, a, [contents])
      }
      case ':': {
        const name = this.atom(start, true)
        if (name === dot) throw Error('expected an uninterned name')
        return name
      }
      case '\\': {
        const name = this.take() + this.raw()
        if (this.suppress) return result(w.nil)
        const ch = [...name].length === 1 ? name : characters.get(name.toUpperCase())
        if (!ch) throw Error('unknown character ' + name)
        return result(h.character(ch))
      }
      case '*': {
        const bits = this.raw()
        if (this.suppress) return result(w.nil)
        if (/[^01]/.test(bits)) throw Error('expected bit digits')
        return result(h.bits(bits.padEnd(this.length(bits.length, n), bits.slice(-1))))
      }
      case 'B': case 'O': case 'X': case 'R': {
        const radix = key === 'B' ? 2 : key === 'O' ? 8 : key === 'X' ? 16 : n
        const token = this.raw()
        if (this.suppress) return result(w.nil)
        if (radix === undefined) throw Error('expected radix before R')
        return result(rational(h, radix, token))
      }
      case 'C': {
        const pair = this.next()
        if (this.suppress) return result(w.nil)
        if (h.kind(pair.value) !== 'pair') throw Error('expected two complex components')
        const rest = h.get(pair.value, 1)
        if (h.kind(rest) !== 'pair' || h.get(rest, 1) !== w.nil) throw Error('expected two complex components')
        return this.occurrence(start, h.complex(h.get(pair.value, 0), h.get(rest, 0)), [pair])
      }
      case '=': case '#': {
        if (this.suppress) {
          if (key === '=') this.next()
          return result(w.nil)
        }
        if (n === undefined) throw Error('expected label number')
        const known = this.labels.get(n)
        if (key === '#') {
          if (!known) throw Error('undefined label ' + n)
          if (known.value !== undefined) return result(known.value)
          known.pending ??= h.allocate('cell', [w.nil])
          return result(known.pending)
        }
        if (known) throw Error('duplicate label ' + n)
        const label: Label = {}
        this.labels.set(n, label)
        const body = this.next()
        if (body.value === label.pending) throw Error('label cannot define itself')
        label.value = body.value
        if (label.pending !== undefined) this.replacements.set(label.pending, body.value)
        return this.occurrence(start, body.value, body.children, body.tail)
      }
      case '+': case '-': return this.conditional(key === '+')
      case '.':
        if (this.suppress) { this.next(); return result(w.nil) }
        throw Error('read-time evaluation is disabled')
      default: throw Error('unknown dispatch #' + c)
    }
  }

  private conditional(positive: boolean) {
    if (this.suppress) {
      this.next()
      return this.next()
    }
    const previous = this.readingFeature
    let enabled: boolean
    try {
      this.readingFeature = true
      enabled = this.feature(this.next())
    } finally {
      this.readingFeature = previous
    }
    if (enabled === positive) return this.next()
    this.suppress = true
    try { this.next() } finally { this.suppress = false }
  }

  private feature(form: Occurrence): boolean {
    const w = this.world
    if (w.heap.kind(form.value) === 'symbol') {
      const s = w.symbol(form.value)
      return s.home === w.package('KEYWORD') && this.enabled.has(s.name)
    }
    const [op, ...args] = form.children
    if (op && !form.tail) {
      if (op.value === w.keyword('AND')) return args.every(arg => this.feature(arg))
      if (op.value === w.keyword('OR')) return args.some(arg => this.feature(arg))
      if (op.value === w.keyword('NOT') && args.length === 1) return !this.feature(args[0])
    }
    throw Error('expected feature expression')
  }

  /** A pending word exists only for a reference inside its own definition.
   * Walk both shapes. The occurrence traversal has no back edges, the heap traversal does. */
  private finishLabels(root: Occurrence) {
    const h = this.world.heap, seen = new Set<Word>(), pending: Word[] = []
    const resolve = (word: Word) => this.replacements.get(word) ?? word
    const visit = (x: Occurrence): Occurrence => {
      const value = resolve(x.value)
      pending.push(value)
      return { ...x, value, children: x.children.map(visit), tail: x.tail && visit(x.tail) }
    }
    const result = visit(root)
    while (pending.length) {
      const word = pending.pop()!
      if (seen.has(word)) continue
      seen.add(word)
      const kind = h.kind(word)
      if (kind !== 'pair' && kind !== 'vector' && kind !== 'array') continue
      for (let i = 0; i < h.length(word); i++) {
        const old = h.get(word, i), value = resolve(old)
        if (value !== old) h.set(word, i, value)
        pending.push(value)
      }
    }
    for (const temp of this.replacements.keys()) this.held.delete(temp)
    return result
  }
}
