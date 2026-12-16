import { Documented } from '@go-go-golems/compiler-toolkit'
import { arrayDimensionLimit, arrayInfo, isStringElement, rowMajorRef } from './arrays.ts'
import { structureStart, type Definition } from './structures.ts'
import { text } from './array-text.ts'
import type { Word } from './heap.ts'
import type { World } from './world.ts'
import { digits, realField } from './format-numbers.ts'
import { fault } from './faults.ts'
import { isPathname, parsePathname, pathnameKey, pathnameText } from './pathnames.ts'
import type { FloatFormat } from './real.ts'
import { digitWeight } from './strings.ts'
import { characterName, lowerText, upcase, upperText } from './characters.ts'

export function printer(world: World): Printer { return new Printer(world) }

export const displayChar = (c: string) => characterName(c) ?? c
export const literalChar = (c: string) => '#\\' + (c === ' ' ? c : displayChar(c))
const quoted = (s: string) => '"' + s.replace(/["\\]/g, c => '\\' + c) + '"'

export type PrintSettings = {
  escape: boolean, readably: boolean, gensym: boolean, array: boolean, circle: boolean,
  level: number, length: number, base: number, radix: boolean, letterCase: string,
  /** Host inspection names both float formats explicitly. Lisp output uses
   * the active default and enforces *PRINT-READABLY* on array storage. */
  lisp?: { defaultFloat: FloatFormat }
}

export type PrintTarget = {
  text(s: string, role?: 'literal'): void
  dispatch?(object: Word, depth: number): boolean
  open?(prefix: string): void
  close?(): void
  gap?(): void
}

export type Labels = {
  shared: Set<Word>, numbers: Map<Word, number>,
  seen: Set<Word>, limit: number, budget: Map<Word, number>
  opaque?: boolean
  late?: { marks: Map<Word, (s: string) => void>, reserve(): (s: string) => void }
}

/** All output paths sharing a destination use the same definition numbers. */
export function reference(labels: Labels, value: Word, out: (s: string) => void) {
  const { late } = labels
  const prefix = late?.marks.get(value)
  if (!labels.shared.has(value) && !prefix) {
    if (late && labels.seen.has(value)) late.marks.set(value, late.reserve())
    return false
  }
  const known = labels.numbers.get(value)
  if (known !== undefined) { out('#' + known + '#'); return true }
  labels.numbers.set(value, labels.numbers.size + 1)
  const number = '#' + labels.numbers.size
  if (prefix) {
    labels.shared.add(value)
    prefix(number + '=')
    late!.marks.delete(value)
    out(number + '#')
    return true
  }
  out(number + '=')
  return false
}

function numeric(value: bigint, denominator: bigint | undefined, p: PrintSettings) {
  const body = digits(value, p.base) + (denominator === undefined ? '' : '/' + digits(denominator, p.base))
  if (!p.radix) return body
  if (p.base === 10 && denominator === undefined) return body + '.'
  return (p.base === 2 ? '#b' : p.base === 8 ? '#o' : p.base === 16 ? '#x' : '#' + p.base + 'r') + body
}

// Only letters that would normally be folded by this readtable can be
// changed by *PRINT-CASE*. Digits participate in word boundaries.
function capitalize(name: string, upper: boolean) {
  return name.replace(/[a-z0-9]+/gi, word => upper
    ? word[0] + lowerText(word.slice(1))
    : upcase(word[0]) + word.slice(1))
}

// CLHS 2.3.1.1. A non-digit letter can mark an exponent or extension
// only when neither neighbour is another letter. Decimal points prevent
// interpreting letters as digits, even in a non-decimal radix.
function potentialNumber(s: string, radix: number) {
  const base = s.includes('.') ? 10 : Math.max(10, radix)
  let digit = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (digitWeight(c, base) >= 0) digit = true
    else if (!'+-.^_'.includes(c)) {
      if (i === 0) return false
      if (c === '/') continue
      if (!/[a-z]/i.test(c) || /[a-z]/i.test(s[i - 1] + s.charAt(i + 1))) return false
    }
  }
  return digit && !/[+-]$/.test(s)
}

function floating(x: number, format: 'single' | 'double') {
  const [mantissa, exponent] = (Object.is(x, -0) ? '-0' : String(x)).split('e')
  return mantissa + (format === 'single' ? 'f' : 'd') + (exponent ?? '0')
}

/** No storage is needed for a zero axis. Check the size of the entire
 * printed shape before expanding any of the (possibly huge) prefixes. */
function emptyArray(shape: readonly number[], levels: number, length: number) {
  const prefix = '#' + shape.length + 'A'
  const zero = shape.indexOf(0)
  const last = Math.min(levels, zero)
  const leaf = levels <= zero ? '#' : '()'
  let size = leaf.length
  for (let i = last - 1; i >= 0; i--) {
    // Parentheses, children and separators. An ellipsis occupies three
    // columns plus a separator, even when every element is abbreviated.
    size = 1 + Math.min(length, shape[i]) * (size + 1) + (shape[i] > length ? 4 : 0)
    if (size + prefix.length >= arrayDimensionLimit) throw Error('array text exceeds string length limit')
  }
  let body = leaf
  for (let i = last - 1; i >= 0; i--)
    body = shape[i] > length ? '(' + (body + ' ').repeat(length) + '...)'
      : '(' + (body + ' ').repeat(shape[i] - 1) + body + ')'
  return prefix + body
}

/** Graph discovery is passive. Only emission may call into Lisp. */
export class Printer extends Documented {
  declare readonly world: World

  constructor(world: World) {
    super()
    this.world = world
    this.doc({ summary: 'Print one Lisp object with package qualification and labels for sharing and cycles.' })
  }

  private lookup?: (name: Word) => Word
  bindings(lookup: (name: Word) => Word): this { this.lookup = lookup; return this }


  private symbol(word: Word, options: PrintSettings) {
    const { world: w } = this, table = w.readtables.current(this.lookup)
    const { home, name } = w.symbol(word)
    const display = (s: string) => {
      if (table.caseMode === 'preserve') return s
      if (table.caseMode === 'invert') return table.fold(Array.from(s), []).join('')
      if (options.letterCase === 'CAPITALIZE') return capitalize(s, table.caseMode === 'upcase')
      if (table.caseMode === 'downcase') return options.letterCase === 'UPCASE' ? upperText(s) : s
      return options.letterCase === 'DOWNCASE' ? lowerText(s) : s
    }
    if (!options.escape) return display(name)
    const token = (s: string, quote = false) => {
      const printed = display(s), chars = Array.from(printed)
      if (!quote && /^[A-Za-z0-9!$%&*+.\/<=>?@^_~-]+$/.test(s) && !/^\.+$/.test(s)
          && !potentialNumber(s, options.base)
          // Readable output must also survive the standard upcasing
          // readtable. The bare-token grammar above only admits ASCII.
          && (!options.readably || upperText(printed) === s)
          && table.fold(chars, []).join('') === s && !chars.some((c, i) =>
            table.kind(c) !== 'constituent' || (i ? table.entry(c)?.terminating : table.entry(c) !== undefined)))
        return printed
      return '|' + s.replace(/[\\|]/g, c => '\\' + c) + '|'
    }
    const spelling = token(name)
    if (!home) return (options.gensym ? '#:' : '') + spelling
    if (home === w.package('KEYWORD')) return ':' + spelling
    if (w.currentPackage(this.lookup).find(name) === word) return spelling
    // :INVERT considers every unescaped letter in the extended token.
    // Protect the package prefix so it cannot change the local name's case.
    return token(home.name, table.caseMode === 'invert') + (home.status(name) === 'external' ? ':' : '::') + spelling
  }

  labels(root: Word, circle = true, prior?: Labels, limit = Infinity): Labels {
    const heap = this.world.heap
    if (!circle) limit = Infinity
    // A nested WRITE may widen *PRINT-LENGTH* or start at a previously
    // abbreviated tail. Rediscover its visible edges while keeping the
    // destination's existing sharing decisions and definition numbers.
    const labels: Labels = prior && prior.limit === limit ? prior : {
      shared: prior?.shared ?? new Set(), numbers: prior?.numbers ?? new Map(),
      seen: new Set(), limit, budget: new Map(), late: prior?.late
    }
    const { seen, shared: repeated, budget } = labels
    if (seen.has(root) && (budget.get(root) ?? limit) >= limit) return labels
    const active = new Set<Word>()
    // A list hidden beyond *PRINT-LENGTH* contributes no #n= reference.
    // A shared tail starts its own list, which can reveal additional cells.
    // Remember the remaining length and visit each newly exposed edge once.
    type Tail = { tail: Word, left: number, rescan: boolean }
    const todo: (Word | Tail | { leave: Word } | { array: Word; index: number; length: number })[] = [
      budget.has(root) ? { tail: root, left: limit, rescan: true } : root,
    ]
    while (todo.length) {
      const task = todo.pop()!
      const tail = typeof task === 'object' && 'tail' in task ? task : undefined
      const word = typeof task === 'object' && 'tail' in task ? task.tail : task
      if (typeof word === 'object') {
        if ('leave' in word) { active.delete(word.leave); continue }
        const value = rowMajorRef(heap, word.array, word.index++)
        if (word.index < word.length) todo.push(word)
        todo.push(value)
        continue
      }
      const kind = heap.kind(word)
      if (kind === 'record') labels.opaque = true
      if (kind === 'fixnum' || kind === 'character' || (kind === 'symbol' && this.world.symbol(word).home)) continue
      if (kind === 'pair' && Number.isFinite(limit)) {
        let left = tail?.left ?? limit
        const old = budget.get(word)
        if (old !== undefined && !tail?.rescan) {
          repeated.add(word)
          left = limit
        }
        if (old !== undefined && old >= left) continue
        seen.add(word)
        budget.set(word, left)
        if (left === 0) continue
        const next = heap.get(word, 1)
        if (heap.kind(next) === 'pair') {
          if (left > 1) todo.push({ tail: next, left: left - 1, rescan: old !== undefined && old > 1 })
        } else if (old === undefined) todo.push(next)
        if (old === undefined) todo.push(heap.get(word, 0))
        continue
      }
      if (seen.has(word)) { if (circle || active.has(word)) repeated.add(word); continue }
      seen.add(word)
      if (!circle) { active.add(word); todo.push({ leave: word }) }
      if (kind === 'pair' || kind === 'complex') {
        todo.push(heap.get(word, 0), heap.get(word, 1))
      } else if (kind === 'record' && this.world.structures.of(word)) {
        for (let i = structureStart; i < heap.length(word); i++) todo.push(heap.get(word, i))
      } else {
        const array = arrayInfo(heap, word)
        if (array?.element !== 'T') continue
        const length = array.fillPointer ?? array.totalSize
        if (length) todo.push({ array: word, index: 0, length })
      }
    }
    return labels
  }


  print(root: Word, mode: 'readable' | 'escape' | 'aesthetic' = 'readable'): string {
    const chunks: string[] = []
    this.world.heap.scope(keep => this.emit(keep(root), {
      escape: mode !== 'aesthetic', readably: mode === 'readable', array: true, gensym: true, circle: true,
      length: Infinity, level: Infinity, base: 10, radix: false, letterCase: 'UPCASE',
    }, { text: s => chunks.push(s) }))
    return chunks.join('')
  }

  emit(root: Word, p: PrintSettings, target: PrintTarget, depth = 0, labels = this.labels(root, p.circle, undefined, p.length),
       defined = false) {
    const { world: w } = this, { heap: h } = w
    const out = (s: string) => target.text(s)
    const open = (s: string) => target.open ? target.open(s) : out(s)
    const close = () => target.close ? target.close() : out(')')
    const gap = () => target.gap ? target.gap() : out(' ')
    const unreadable = (value: Word, why: string) => fault('cannot print ' + why + ' readably',
      'PRINT-NOT-READABLE', { OBJECT: value })
    type Item = { word: Word, level: number, defined?: boolean } | { tail: Word, level: number, count: number }
      | { array: Word, level: number, shape: readonly number[], axis: number, index: number, offset: number }
      | { instance: Word, shape: Definition, index: number, level: number }
      | 'close' | ' '
    const todo: Item[] = [{ word: root, level: depth, defined }]
    // A callback can replace the cdr or an array element and collect it.
    // The work list then owns references no longer reachable via the root.
    let active = root
    const release = target.dispatch && h.roots(function* () {
      yield active
      for (const item of todo) if (typeof item === 'object') {
        yield 'word' in item ? item.word : 'tail' in item ? item.tail : 'array' in item ? item.array : item.instance
      }
    })
    try {
      while (todo.length) {
        const item = todo.pop()!
        if (item === 'close') { close(); continue }
        if (item === ' ') { out(' '); continue }
        const { level } = item
        if ('tail' in item) {
          const { tail, count } = item
          if (tail === w.nil) close()
          else if (h.kind(tail) === 'pair' && (count >= p.length || !labels.shared.has(tail))) {
            gap()
            if (count >= p.length) { out('...'); close() }
            else todo.push({ tail: h.get(tail, 1), level, count: count + 1 }, { word: h.get(tail, 0), level: level + 1 })
          } else {
            out(' . ')
            todo.push('close', { word: tail, level: level + 1 })
          }
          continue
        }
        if ('instance' in item) {
          const { instance, shape, index } = item
          if (index === shape.fields.length) { close(); continue }
          gap()
          if (index >= p.length) { out('...'); close(); continue }
          // The keyword names the initialization argument in #S syntax.
          // Slot values below still inherit the caller's escape mode.
          out(this.symbol(shape.fields[index].keyword, { ...p, escape: true }))
          item.index++
          todo.push(item, { word: h.get(instance, structureStart + index), level: level + 1 }, ' ')
          continue
        }
        if ('array' in item) {
          const { array, shape, axis, index, offset } = item
          if (index === shape[axis]) { close(); continue }
          if (index) gap()
          if (index >= p.length) { out('...'); close(); continue }
          const child = axis + 1
          item.index++
          todo.push(item)
          if (child === shape.length) todo.push({ word: rowMajorRef(h, array, offset + index), level: level + 1 })
          else if (level + 1 >= p.level) out('#')
          else {
            open('(')
            todo.push({ array, shape, level: level + 1, axis: child, index: 0, offset: (offset + index) * shape[child] })
          }
          continue
        }
        const value = active = item.word, kind = h.kind(value)
        if (!item.defined && reference(labels, value, out)) continue
        if (target.dispatch?.(value, level)) continue
        switch (kind) {
          case 'symbol': out(this.symbol(value, p)); break
          case 'fixnum': case 'integer': out(numeric(h.integerValue(value), undefined, p)); break
          case 'float': {
            const x = h.floatValue(value), format = h.floatFormat(value)
            if (!p.lisp) out(floating(x, format))
            else {
              const plain = !x || (Math.abs(x) >= 1e-3 && Math.abs(x) < 1e7)
              const s = realField({ value: x, format }, plain ? 'F' : 'E', [], false, false, p.lisp.defaultFloat)
              out(plain ? s + (p.lisp.defaultFloat === format ? '' : format === 'single' ? 'f0' : 'd0') :
                s.replace(/([efd])\+/, '$1'))
            }
            break
          }
          case 'ratio': out(numeric(h.integerValue(h.get(value, 0)), h.integerValue(h.get(value, 1)), p)); break
          case 'complex':
            open('#C(')
            todo.push('close', { word: h.get(value, 1), level }, ' ', { word: h.get(value, 0), level })
            break
          case 'character': {
            const c = h.characterValue(value)
            if (p.escape) target.text(literalChar(c), 'literal')
            else out(c)
            break
          }
          case 'pair':
            if (level >= p.level) { out('#'); break }
            open('(')
            if (!p.length) { out('...'); close(); break }
            todo.push({ tail: h.get(value, 1), level, count: 1 }, { word: h.get(value, 0), level: level + 1 })
            break
          case 'vector': case 'string': case 'bit-vector': case 'octet-vector': case 'array': {
            const info = arrayInfo(h, value)!, rank = info.dimensions.length
            const length = info.fillPointer ?? info.totalSize
            if (p.readably && p.lisp && (info.fillPointer !== undefined ||
                (rank !== 1 && info.element !== 'T') || info.element === 'NIL' || info.element === 'OCTET' ||
                info.dimensions.some((d, i, dims) => d > 0 && dims.indexOf(0) >= 0 && dims.indexOf(0) < i)))
              unreadable(value, 'specialized array')
            if (rank === 1 && isStringElement(info.element) && (!length || info.element !== 'NIL')) {
              const s = text(h, value)
              out(p.escape ? quoted(s) : s)
            } else if (!p.array) out('#<' + w.symbol(w.types.of(value)).name + '>')
            else if (rank === 1 && info.element === 'BIT') {
              out('#*')
              for (let i = 0; i < length; i++) out(rowMajorRef(h, value, i) ? '1' : '0')
            } else if (info.element === 'NIL' && length) {
              if (p.readably) unreadable(value, 'an array of empty element type')
              out('#<ARRAY NIL>')
            } else if (level >= p.level) out('#')
            else if (!length && rank > 1) out(emptyArray(info.dimensions, p.level - level, p.length))
            else if (!rank) {
              out('#0A')
              todo.push({ word: rowMajorRef(h, value, 0), level: level + 1 })
            } else {
              open(rank === 1 ? '#(' : '#' + rank + 'A(')
              todo.push({ array: value, shape: rank === 1 ? [length] : info.dimensions, axis: 0, index: 0, offset: 0, level })
            }
            break
          }
          default: {
            const shape = w.structures.of(value)
            if (shape) {
              if (p.readably && (shape.standard === w.nil || !w.symbol(shape.name).home))
                unreadable(value, 'a structure without a readable constructor')
              if (level >= p.level) { out('#'); break }
              open('#S(')
              // The name identifies the structure even when the caller
              // requests unescaped slot values.
              out(this.symbol(shape.name, { ...p, escape: true }))
              todo.push({ instance: value, shape, index: 0, level })
              break
            }
            if (isPathname(w, value)) {
              const path = pathnameText(w, value)
              if (p.readably && pathnameKey(w, value, false) !== pathnameKey(w, parsePathname(w, path), false))
                unreadable(value, 'pathname')
              out(p.escape ? '#P' + quoted(path) : path)
              break
            }
            if (p.readably) unreadable(value, kind)
            let name = kind === 'closure' ? 'FUNCTION' : kind.toUpperCase()
            if (kind === 'record' && h.length(value) && h.kind(h.get(value, 0)) === 'symbol')
              name = w.symbol(h.get(value, 0)).name
            if (kind === 'record' && h.length(value) >= 2 && h.get(value, 0) === w.types.instanceTag) {
              const className = w.types.className(h.get(value, 1))
              name = className === undefined || className === w.nil ? 'STANDARD-OBJECT' : w.symbol(className).name
            }
            const pkg = w.packageObject(value)
            if (pkg && w.registered(pkg)) name += ' ' + quoted(pkg.name)
            out('#<' + name + '>')
            break
          }
        }
      }
    } finally { release?.() }
  }
}
