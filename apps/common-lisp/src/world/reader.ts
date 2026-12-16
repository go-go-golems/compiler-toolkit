import { namedCharacter } from './characters.ts'
import { Documented } from '@go-go-golems/compiler-toolkit'
import { arrayInfo, arrayRankLimit, makeArray, rowMajorRef } from './arrays.ts'
import { isString, text } from './array-text.ts'
import { spelling } from './package-macros.ts'
import { structureStart } from './structures.ts'
import { textCursor } from './text-cursor.ts'
import { fault, LispFault } from './faults.ts'
import { occurrence as generated } from './syntax.ts'
import { parsePathname } from './pathnames.ts'
import { unpack } from './list.ts'
import { floatFormat } from './float-formats.ts'
import { formats, roundTo, type FloatFormat } from './real.ts'
import type { Heap, Word } from './heap.ts'
import type { Readtable, Handler } from './readtable.ts'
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

/** @internal The cursor owns lookahead. A source offset is available on
 * host streams even when Lisp code consumes characters inside a callback. */
export interface ReaderInput {
  peek(): string | undefined
  take(): string | undefined
  offset?(): number
  close?(): void
  stream?: Word
  invoke?(frame: Reader, fn: Word, args: Word[]): Word | undefined
  allowed?(): boolean
}

type Label = { value?: Word; pending?: Word }
const dot = Symbol('dotted tail')
// A maximum-rank nonempty literal needs one #nA dispatch, one list
// per dimension and one final read of its element (or closing delimiter).
const nestingLimit = 1 + (arrayRankLimit - 1) + 1

/** Cursor and temporary roots belong to a single input. Close it when stopping before EOF. */
export class Reader extends Documented {
  declare readonly world: World
  declare readonly file: string
  declare private readonly input: ReaderInput
  private override?: Readtable
  private lookup?: (name: Word) => Word
  private enabled?: Set<string>
  private consumed = 0
  private get pos() { return this.input.offset?.() ?? this.consumed }
  private needsInput = false
  private depth = 0
  private quasi = 0
  private suppress = false
  private readingFeature = false
  private padding = 0
  private readonly labels = new Map<bigint, Label>()
  private readonly replacements = new Map<Word, Word>()
  private held = new Set<Word>()
  private release?: () => void

  constructor(world: World, input: string | ReaderInput, file = '<string>') {
    super()
    this.world = world
    this.input = typeof input === 'string' ? textCursor(input) : input
    this.file = file
    this.doc({ summary: 'Read a single object with half-open source ranges. Close to release the last form.' })
  }

  /** The last read stopped partway through a form at the end of the source. */
  get incomplete() { return this.needsInput }
  private invalid(message: string): never {
    const where = this.file + ':' + this.pos + ': ' + message
    const stream = this.input.stream
    if (stream === undefined) throw Error(where)
    fault(where, this.needsInput ? 'END-OF-FILE' : 'READER-ERROR', { STREAM: stream })
  }

  private unfinished(message: string): never {
    this.needsInput = true
    this.invalid(message)
  }

  /** Only wrap local construction errors. Lisp callbacks must preserve
   * nonlocal transfers through the reader. */
  private literal<T>(build: () => T): T {
    try { return build() }
    catch (e) {
      // A valid literal can exceed the active world's ordinary allocation
      // limit. Preserve the typed refusal for the surrounding Lisp call.
      if (!(e instanceof Error) || (e instanceof LispFault && e.type === 'STORAGE-CONDITION')) throw e
      this.invalid(e.message)
    }
  }

  private setting(name: string, fallback: Word) {
    const symbol = this.world.symbol(this.world.cl(name))
    if (!symbol.value.bound) return fallback
    return this.lookup ? this.lookup(symbol.word) : symbol.value.get()
  }

  get inFeature() { return this.readingFeature }

  get offset() { return this.pos }
  get suppressed() { return this.suppress }
  get table() { return this.override ?? this.world.readtables.current(this.lookup) }
  using(table: Readtable): this {
    this.override = table
    this.protect()
    return this
  }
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

  peek(): string | undefined { return this.input.peek() }

  take(): string {
    const c = this.input.take()
    if (c === undefined) this.unfinished('unexpected end of input')
    this.consumed += c.length
    return c
  }

  close(): void {
    if (this.depth) throw Error('cannot close during a read')
    this.reset()
    this.input.close?.()
  }

  private reset() {
    this.release?.()
    this.release = undefined
    this.held.clear()
    this.held = new Set()
    this.lazy.clear()
    this.labels.clear()
    this.replacements.clear()
  }

  read(delimiter?: string): Occurrence | undefined {
    return this.frame(() => this.recursive(delimiter))
  }

  /** A retrieved reader function may be called independently from Lisp. */
  macro(handler: Handler, c: string, dispatch: boolean, prefix?: bigint) {
    const read = () => {
      if (this.depth >= nestingLimit) this.invalid('reader nesting limit exceeded')
      this.depth++
      try { return this.invoke(this.pos, handler, c, dispatch, prefix) }
      finally { this.depth-- }
    }
    return this.depth ? read() : this.frame(read)
  }

  private *roots() {
    yield* this.held
    if (this.override) yield* this.override.references()
  }

  private protect() {
    this.release ??= this.world.heap.roots(() => this.override ? this.roots() : this.held)
  }

  private frame(read: () => Occurrence | undefined): Occurrence | undefined {
    if (this.depth) throw Error('use next() inside a reader macro')
    this.reset()
    this.needsInput = false
    this.protect()
    // One CL linear-memory page of implicit 64-bit fields per form.
    this.padding = Math.min(65536 / 8, this.world.heap.describe().maxWords)
    try {
      this.suppress = this.setting('*READ-SUPPRESS*', this.world.nil) !== this.world.nil
      const result = read()
      if (!result) this.close()
      else if (this.replacements.size) return this.finishLabels(result)
      return result
    } catch (error) {
      this.close()
      throw error
    }
  }

  /** @internal Nested READ shares labels and temporary roots with its caller. */
  recursive(delimiter?: string): Occurrence | undefined {
    const before = this.suppress
    try {
      this.suppress ||= this.setting('*READ-SUPPRESS*', this.world.nil) !== this.world.nil
      if (delimiter !== undefined) return this.sequence(this.pos, false, undefined, delimiter)
      const result = this.object()
      if (result === dot) this.invalid('unexpected dot')
      return result
    } finally { this.suppress = before }
  }

  /** Read a required operand with the current label table and temporary roots. */
  next(): Occurrence {
    if (!this.depth) this.invalid('use read() for a top-level form')
    const child = this.object()
    if (!child) this.unfinished('expected an object')
    if (child === dot) this.invalid('expected an object')
    return child
  }

  private occurrence(start: number, value: Word, children: readonly Occurrence[] = [], tail?: Occurrence): Occurrence {
    this.held.add(value)
    return { value, file: this.file, start, end: this.pos, children, tail, [owner]: this.held }
  }

  private readonly lazy = new Set<Occurrence>()
  private computed(start: number, value: Word, originals: readonly Occurrence[] = []): Occurrence {
    this.held.add(value)
    const site = { file: this.file, start, end: this.pos }
    const form = Object.assign(generated(this.world, value, site, originals), { [owner]: this.held })
    this.lazy.add(form)
    return form
  }

  /** @internal Also used for direct FUNCALL of a function returned by GET-MACRO-CHARACTER. */
  invoke(start: number, handler: Handler, c: string, dispatch = false, digits?: bigint): Occurrence | undefined {
    if (dispatch && (handler === '=' || handler === '#')) return this.label(start, handler, digits)
    const prefix = digits === undefined ? undefined : Number(digits)
    if (typeof handler !== 'bigint' && prefix !== undefined && !Number.isSafeInteger(prefix) && !this.suppress)
      this.invalid('dispatch prefix exceeds safe integer range')
    if (typeof handler === 'string') {
      if (dispatch) return this.standardDispatch(start, handler, c, prefix)
      switch (handler) {
        case ';':
          while (this.peek() !== undefined && !/[\r\n]/.test(this.take())) {}
          return
        case ')': this.invalid('unexpected ' + c)
        case '(': return this.sequence(start)
        case '"': {
          let text = ''
          for (let ch = this.take(); ch !== c; ch = this.take()) {
            const value = this.table.kind(ch) === 'single' ? this.take() : ch
            if (!this.suppress) text += value
          }
          return this.occurrence(start, this.suppress ? this.world.nil : this.world.heap.string(text))
        }
        case '#': return this.dispatch(start, c)
        default: return this.prefix(start, handler)
      }
    }
    let x: Word | Occurrence | undefined
    if (typeof handler === 'function') x = handler(this, c, prefix)
    else {
      if (!this.input.invoke || this.input.stream === undefined) this.invalid('a Lisp reader function requires a session')
      const w = this.world, args = [this.input.stream, w.heap.character(c)]
      if (dispatch) args.push(digits === undefined ? w.nil : w.heap.integer(digits))
      x = this.input.invoke(this, handler, args)
    }
    if (x === undefined) return
    if (this.suppress) return this.occurrence(start, this.world.nil)
    return typeof x === 'bigint' ? this.computed(start, x) : this.occurrence(start, x.value, x.children, x.tail)
  }

  /** Stop at the current delimiter even after a macro produces no object. */
  private object(delimiter?: string): Occurrence | typeof dot | undefined {
    if (this.depth >= nestingLimit) this.invalid('reader nesting limit exceeded')
    this.depth++
    try {
      for (;;) {
        const start = this.pos, c = this.peek()
        if (c === undefined) {
          if (delimiter !== undefined) this.unfinished('missing ' + delimiter)
          return
        }
        const table = this.table
        if (table.kind(c) === 'space') { this.take(); continue }
        if (c === delimiter) { this.take(); return }
        const entry = table.entry(c)
        if (!entry) return this.atom(start)
        this.take()
        const item = this.invoke(start, entry.read, c)
        if (item) return item
      }
    } finally { this.depth-- }
  }

  private prefix(start: number, c: string): Occurrence {
    const depth = this.quasi
    let name: string
    if (c === "'") name = 'QUOTE'
    else if (c === "#'") name = 'FUNCTION'
    else if (c === '`') { name = 'QUASIQUOTE'; this.quasi++ }
    else {
      if (!this.quasi && !this.suppress) this.invalid('comma outside backquote')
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
    // An explicit list suffix is still a proper operand list. Let the
    // occurrence splitter inspect the shared spine only if the compiler
    // actually asks for these children. A quoted graph can contain cycles.
    if (tail && this.world.heap.kind(tail.value) === 'pair') return this.computed(start, result, children)
    return this.occurrence(start, result, children, tail?.value === this.world.nil ? undefined : tail)
  }

  private length(written: number, count?: number) {
    const extra = (count ?? written) - written
    if (extra < 0 || (extra && !written)) this.invalid('wrong number of vector elements')
    if (extra > this.padding) this.invalid('vector padding budget exceeded')
    this.padding -= extra
    return written + extra
  }

  private sequence(start: number, vector = false, count?: number, delimiter?: string) {
    const children: Occurrence[] = []
    for (;;) {
      const child = this.object(delimiter ?? ')')
      if (!child) break
      if (child === dot) {
        if (delimiter !== undefined || vector || !children.length) this.invalid('unexpected dot')
        const tail = this.next()
        if (this.object(delimiter ?? ')')) this.invalid('expected ) after dotted tail')
        return this.list(start, children, tail)
      }
      if (!this.suppress) children.push(child)
    }
    if (!vector) return this.list(start, children)
    if (this.suppress) return this.occurrence(start, this.world.nil)
    const n = this.length(children.length, count), values = children.map(x => x.value)
    while (values.length < n) values.push(values[values.length - 1])
    return this.occurrence(start, this.world.heap.allocate('vector', values), children)
  }

  private boundary() {
    const c = this.peek()
    return c === undefined || this.table.kind(c) === 'space' || this.table.entry(c)?.terminating
  }

  private raw() {
    let value = ''
    while (!this.boundary()) {
      const c = this.take()
      if (!this.suppress) value += c
    }
    return value
  }

  private number(token: string) {
    const h = this.world.heap
    const setting = this.setting('*READ-BASE*', h.integer(10n))
    const radix = Number(h.integerValue(setting))
    if (radix === 10 || /^[+-]?\d+\.$/.test(token)) return decimal(h, token, this.defaultFormat)
    if (radix < 2 || radix > 36) this.invalid('expected an input radix from 2 through 36')
    if (/^[+-]?[0-9a-z]+(?:\/[0-9a-z]+)?$/i.test(token)) {
      if ([...token].every(c => '+-/'.includes(c) || !Number.isNaN(parseInt(c, radix)))) return rational(h, radix, token)
      if (/^[+-]?\d+(?:\/\d+)?$/.test(token)) return
    }
    return decimal(h, token, this.defaultFormat)
  }

  private atom(start: number, fresh = false): Occurrence | typeof dot {
    const chars: string[] = [], escaped: boolean[] = []
    let bars = false, quoted = false
    const tokenStart = this.pos, initialColon = this.peek() === ':'
    let lastColon = -1
    while (bars || !this.boundary()) {
      const c = this.take()
      const syntax = this.table.kind(c)
      if (syntax === 'multiple') { bars = !bars; quoted = true; continue }
      if (syntax === 'single') quoted = true
      if (!bars && !this.suppress && syntax === 'constituent' && /[\b\t\n\f\r \x7f]/.test(c))
        this.invalid('invalid constituent character')
      if (c === ':' && !bars) lastColon = this.pos
      const value = syntax === 'single' ? this.take() : c
      if (!this.suppress) {
        chars.push(value)
        escaped.push(bars || syntax === 'single')
      }
    }
    if (this.pos === tokenStart) this.invalid('expected symbol name')
    if (this.suppress) return this.occurrence(start, this.world.nil)
    const folded = this.table.fold(chars, escaped)
    const token = folded.join('')
    if (!quoted && !fresh) {
      if (token === '.') return dot
      if (/^\.+$/.test(token)) this.invalid('invalid dot token')
      const n = this.literal(() => this.number(token))
      if (n !== undefined) return this.occurrence(start, n)
    }
    const separators: number[] = []
    chars.forEach((c, i) => { if (c === ':' && !escaped[i]) separators.push(i) })
    const w = this.world
    if (!separators.length) return this.occurrence(start, fresh ? w.uninterned(token)
      : this.readingFeature ? w.keyword(token) : w.currentPackage(this.lookup).intern(token))
    const [a, b] = separators
    if (fresh || lastColon === this.pos || separators.length > 2 || (b !== undefined && b !== a + 1))
      this.invalid('invalid package marker')
    const name = folded.slice((b ?? a) + 1).join('')
    if (!a && initialColon) {
      if (b !== undefined) this.invalid('expected a package before ::')
      return this.occurrence(start, w.keyword(name))
    }
    const home = folded.slice(0, a).join('')
    const pkg = w.findPackage(home) ?? this.invalid('unknown package ' + home)
    if (b !== undefined) return this.occurrence(start, pkg.intern(name))
    if (pkg.status(name) !== 'external') this.invalid(name + ' is not external in ' + pkg.name)
    return this.occurrence(start, pkg.find(name)!)
  }

  private dispatch(start: number, dispatch: string): Occurrence | undefined {
    let digits = ''
    while (/[0-9]/.test(this.peek() ?? '')) digits += this.take()
    const n = digits ? BigInt(digits) : undefined
    const c = this.take(), handler = this.table.submacro(c, dispatch)
    if (handler === undefined) {
      // In suppressed input skip an undefined dispatch prefix, then let
      // object() consume the next token, including its escapes. The
      // standard sharpsign syntax errors remain errors in this mode.
      if (this.suppress && !'\b\t\n\f\r )<'.includes(c)) return
      this.invalid('unknown dispatch ' + dispatch + c)
    }
    return this.invoke(start, handler, c, true, n)
  }

  // A label is an identity. Unlike an array length or rank it is never
  // used as an index, and need not fit into a host Number.
  private label(start: number, key: '=' | '#', n?: bigint): Occurrence | undefined {
    const w = this.world, h = w.heap
    const result = (word: Word) => this.occurrence(start, word)
    if (this.suppress) {
      if (key === '=') return
      return result(w.nil)
    }
    if (n === undefined) this.invalid('expected label number')
    const known = this.labels.get(n)
    if (key === '#') {
      if (!known) this.invalid('undefined label ' + n)
      // The reference token owns a span, not a second spelling of
      // the object. Resolve its contents only in a syntax position.
      if (known.value !== undefined) return result(known.value)
      known.pending ??= h.allocate('cell', [w.nil])
      return result(known.pending)
    }
    if (known) this.invalid('duplicate label ' + n)
    const label: Label = {}
    this.labels.set(n, label)
    const body = this.next()
    if (body.value === label.pending) this.invalid('label cannot define itself')
    label.value = body.value
    if (label.pending !== undefined) this.replacements.set(label.pending, body.value)
    if (this.lazy.has(body)) return this.computed(start, body.value)
    return this.occurrence(start, body.value, body.children, body.tail)
  }

  private standardDispatch(start: number, key: string, c: string, n?: number): Occurrence | undefined {
    const w = this.world, h = w.heap
    const result = (word: Word) => this.occurrence(start, word)
    // Skipped pathnames, structures and arrays each own one following datum.
    if (this.suppress && ['A', 'S', 'P'].includes(key)) { this.next(); return result(w.nil) }
    if (!this.suppress && n !== undefined && !['(', '*', 'R', 'A'].includes(key)) this.invalid('unexpected dispatch prefix')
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
        if (n === undefined || n >= arrayRankLimit) this.invalid('expected a supported array rank')
        const contents = this.next(), dimensions: number[] = []
        // Infer the shape from the first branch. MAKE-ARRAY checks every
        // sibling for the same shape, including vectors and empty axes.
        let item = contents.value, count = 1n
        for (let axis = 0; axis < n; axis++) {
          const info = arrayInfo(h, item)
          const items = info?.dimensions.length === 1 ? undefined : this.literal(() => unpack(w, item))
          const size = items?.length ?? info!.fillPointer ?? info!.totalSize
          dimensions.push(size)
          count *= BigInt(size)
          item = !size ? w.nil : items ? items[0] : rowMajorRef(h, item, 0)
        }
        // A short label can repeat an entire subtree. Bound implicit
        // expansion before allocating the rectangular backing vector. Every
        // explicit element consumes at least one source code unit.
        const implicit = count - BigInt(this.pos - start)
        if (implicit > BigInt(this.padding)) this.invalid('array padding budget exceeded')
        if (implicit > 0n) this.padding -= Number(implicit)
        const a = this.literal(() => makeArray(w, dimensions, 'T', { initialContents: contents.value }))
        return this.occurrence(start, a, [contents])
      }
      case 'S': {
        // A structure owns a complete following object. Parse it before
        // resolving the descriptor so truncation still signals END-OF-FILE.
        const descriptor = this.next().value
        if (h.kind(descriptor) !== 'pair' || h.kind(h.get(descriptor, 0)) !== 'symbol')
          this.invalid('expected a named structure description')
        const name = h.get(descriptor, 0), d = w.structures.get(name)
        if (!d || d.shape !== 'record') this.invalid('unknown structure ' + w.symbol(name).name)
        if (d.standard === w.nil) this.invalid('structure has no standard constructor')
        if (!this.input.invoke) this.invalid('a structure constructor requires a session')
        const args = this.literal(() => unpack(w, h.get(descriptor, 1)))
        if (args.length % 2) this.invalid('expected structure slot and value pairs')
        for (let i = 0; i < args.length; i += 2) args[i] = w.keyword(this.literal(() => spelling(w, args[i])))
        // Preserve call-time defaults and lexical captures without an EVAL.
        const fn = d.published ? d.standard : d.constructorFn
        return this.computed(start, this.input.invoke(this, fn, args) ?? w.nil)
      }
      case 'P': {
        const form = this.next()
        if (!isString(h, form.value)) this.invalid('expected a pathname string')
        return result(this.literal(() => parsePathname(w, text(h, form.value))))
      }
      case ':': {
        const name = this.atom(start, true)
        if (name === dot) this.invalid('expected an uninterned name')
        return name
      }
      case '\\': {
        const name = this.take() + this.raw()
        if (this.suppress) return result(w.nil)
        const ch = [...name].length === 1 ? name : namedCharacter(name)
        if (!ch) this.invalid('unknown character ' + name)
        return result(h.character(ch))
      }
      case '*': {
        const bits = this.raw()
        if (this.suppress) return result(w.nil)
        if (/[^01]/.test(bits)) this.invalid('expected bit digits')
        return result(h.bits(bits.padEnd(this.length(bits.length, n), bits.slice(-1))))
      }
      case 'B': case 'O': case 'X': case 'R': {
        const radix = key === 'B' ? 2 : key === 'O' ? 8 : key === 'X' ? 16 : n
        const token = this.raw()
        if (this.suppress) return result(w.nil)
        if (radix === undefined) this.invalid('expected radix before R')
        return result(this.literal(() => rational(h, radix, token)))
      }
      case 'C': {
        const pair = this.next()
        if (this.suppress) return result(w.nil)
        if (h.kind(pair.value) !== 'pair') this.invalid('expected two complex components')
        const rest = h.get(pair.value, 1)
        if (h.kind(rest) !== 'pair' || h.get(rest, 1) !== w.nil) this.invalid('expected two complex components')
        return this.occurrence(start, this.literal(() => h.complex(h.get(pair.value, 0), h.get(rest, 0))), [pair])
      }
      case '+': case '-': return this.conditional(key === '+')
      case '.':
        if (this.suppress) { this.next(); return result(w.nil) }
        if (!this.input.allowed?.() || !this.input.invoke || this.setting('*READ-EVAL*', w.nil) === w.nil)
          this.invalid('read-time evaluation is disabled')
        const expression = this.next().value
        if (!this.input.allowed() || this.setting('*READ-EVAL*', w.nil) === w.nil)
          this.invalid('read-time evaluation is disabled')
        return this.computed(start, this.input.invoke(this, w.cl('EVAL'), [expression]) ?? w.nil)
      default: this.invalid('unknown dispatch #' + c)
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
      if (this.enabled) return s.home === w.package('KEYWORD') && this.enabled.has(s.name)
      const features = w.symbol(w.cl('*FEATURES*'))
      if (features.value.bound) return unpack(w, this.setting('*FEATURES*', w.nil)).includes(s.word)
      return s.home === w.package('KEYWORD') && (s.name === 'COMMON-LISP' || s.name === 'CTK')
    }
    const [op, ...args] = form.children
    if (op && !form.tail) {
      if (op.value === w.keyword('AND')) return args.every(arg => this.feature(arg))
      if (op.value === w.keyword('OR')) return args.some(arg => this.feature(arg))
      if (op.value === w.keyword('NOT') && args.length === 1) return !this.feature(args[0])
    }
    this.invalid('expected feature expression')
  }

  /** A pending word exists only for a reference inside its own definition.
   * Walk both shapes. The occurrence traversal has no back edges, the heap traversal does. */
  private finishLabels(root: Occurrence) {
    const h = this.world.heap, seen = new Set<Word>(), pending: Word[] = []
    const resolve = (word: Word) => this.replacements.get(word) ?? word
    const visit = (x: Occurrence): Occurrence => {
      const value = resolve(x.value)
      pending.push(value)
      if (this.lazy.has(x)) return value === x.value ? x : this.computed(x.start, value)
      return { ...x, value, children: x.children.map(visit), tail: x.tail && visit(x.tail) }
    }
    const result = visit(root)
    while (pending.length) {
      const word = pending.pop()!
      if (seen.has(word)) continue
      seen.add(word)
      const kind = h.kind(word)
      const structure = kind === 'record' && this.world.structures.of(word)
      if (!structure && kind !== 'pair' && kind !== 'vector' && kind !== 'array') continue
      for (let i = structure ? structureStart : 0; i < h.length(word); i++) {
        const old = h.get(word, i), value = resolve(old)
        if (value !== old) {
          h.set(word, i, value)
          if (structure) this.world.structures.check(structure.fields[i - structureStart], value)
        }
        pending.push(value)
      }
    }
    for (const temp of this.replacements.keys()) this.held.delete(temp)
    return result
  }
}
