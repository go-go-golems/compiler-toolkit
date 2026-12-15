import { Documented } from '@go-go-golems/compiler-toolkit'
import { arrayDimensionLimit, arrayInfo, isStringElement, rowMajorRef } from './arrays.ts'
import { text } from './array-text.ts'
import type { Word } from './heap.ts'
import type { World } from './world.ts'
import { characterNames } from './reader.ts'

export function printer(world: World): Printer { return new Printer(world) }

const names = new Map(Array.from(characterNames, ([name, c]) => [c, name]))

function escaped(name: string, preserve: boolean): string {
  // Be conservative with potential numbers. Extra bars are harmless under standard syntax.
  if (!preserve && /^[A-Z!$%&*+\/<=>?@^_~-][A-Z0-9!$%&*+.\/<=>?@^_~-]*$/.test(name)
      && !/^[+-][\d.]/.test(name)) return name
  return '|' + name.replace(/[\\|]/g, c => '\\' + c) + '|'
}

function floating(x: number, format: 'single' | 'double') {
  const [mantissa, exponent] = (Object.is(x, -0) ? '-0' : String(x)).split('e')
  return mantissa + (format === 'single' ? 'f' : 'd') + (exponent ?? '0')
}

/** No storage is needed for a zero axis. Check the size of the entire
 * printed shape before expanding any of the (possibly huge) prefixes. */
function emptyArray(shape: readonly number[]) {
  const prefix = '#' + shape.length + 'A'
  const zero = shape.indexOf(0)
  let length = 2
  for (let i = zero - 1; i >= 0; i--) {
    // Parentheses, d children, and one separator between neighbors.
    length = 1 + shape[i] * (length + 1)
    if (length + prefix.length >= arrayDimensionLimit) throw Error('array text exceeds string length limit')
  }
  let body = '()'
  for (let i = zero - 1; i >= 0; i--) body = '(' + (body + ' ').repeat(shape[i] - 1) + body + ')'
  return prefix + body
}

/** Standard-syntax, readable output. No callbacks run while traversing the graph. */
export class Printer extends Documented {
  declare readonly world: World

  constructor(world: World) {
    super()
    this.world = world
    this.doc({ summary: 'Print one Lisp object with package qualification and labels for sharing and cycles.' })
  }

  private lookup?: (name: Word) => Word
  bindings(lookup: (name: Word) => Word): this { this.lookup = lookup; return this }

  private symbol(word: Word) {
    const mode = this.world.readtables.current(this.lookup).caseMode
    const preserve = mode === 'downcase' || mode === 'invert'
    const { home, name } = this.world.symbol(word), token = escaped(name, preserve)
    if (!home) return '#:' + token
    if (home === this.world.package('KEYWORD')) return ':' + token
    if (this.world.currentPackage(this.lookup).find(name) === word) return token
    return escaped(home.name, preserve) + (home.status(name) === 'external' ? ':' : '::') + token
  }

  private repeats(root: Word) {
    const heap = this.world.heap, seen = new Set<Word>(), repeated = new Set<Word>()
    const todo: (Word | { array: Word; index: number; length: number })[] = [root]
    while (todo.length) {
      const word = todo.pop()!
      if (typeof word === 'object') {
        const value = rowMajorRef(heap, word.array, word.index++)
        if (word.index < word.length) todo.push(word)
        todo.push(value)
        continue
      }
      const kind = heap.kind(word)
      if (kind === 'fixnum' || kind === 'character' || (kind === 'symbol' && this.world.symbol(word).home)) continue
      if (seen.has(word)) { repeated.add(word); continue }
      seen.add(word)
      if (kind === 'pair' || kind === 'complex') {
        todo.push(heap.get(word, 0), heap.get(word, 1))
      } else {
        const array = arrayInfo(heap, word)
        if (array?.element !== 'T') continue
        const length = array.fillPointer ?? array.totalSize
        if (length) todo.push({ array: word, index: 0, length })
      }
    }
    return repeated
  }

  print(root: Word, mode: 'readable' | 'escape' | 'aesthetic' = 'readable'): string {
    const heap = this.world.heap, shared = this.repeats(root), labels = new Map<Word, number>()
    // A tail action flattens an unshared cdr into the containing list. A shared
    // cdr needs dotted syntax so its label applies to the pair itself.
    // A cursor prints one row-major element at a time. The counters
    // track the open axes without an auxiliary copy of every array slot.
    type Cursor = { array: Word; shape: readonly number[]; indices: number[]; index: number }
    const todo: (string | Word | { tail: Word } | Cursor)[] = [root]
    const output: string[] = []
    while (todo.length) {
      const item = todo.pop()!
      if (typeof item === 'string') { output.push(item); continue }
      if (typeof item === 'object') {
        if ('array' in item) {
          const { array, shape, indices } = item
          while (indices.length) {
            const axis = indices.length - 1
            if (indices[axis] === shape[axis]) { output.push(')'); indices.pop(); continue }
            if (indices[axis]++) output.push(' ')
            if (axis + 1 === shape.length) {
              todo.push(item, rowMajorRef(heap, array, item.index++))
              break
            }
            output.push('(')
            indices.push(0)
          }
          continue
        }
        const { tail } = item
        if (tail === this.world.nil) output.push(')')
        else if (heap.kind(tail) === 'pair' && !shared.has(tail)) {
          output.push(' ')
          todo.push({ tail: heap.get(tail, 1) }, heap.get(tail, 0))
        } else {
          output.push(' . ')
          todo.push(')', tail)
        }
        continue
      }
      if (shared.has(item)) {
        const id = labels.get(item)
        if (id !== undefined) { output.push('#' + id + '#'); continue }
        labels.set(item, labels.size + 1)
        output.push('#' + labels.size + '=')
      }
      const kind = heap.kind(item)
      switch (kind) {
        case 'symbol': output.push(mode === 'aesthetic' ? this.world.symbol(item).name : this.symbol(item)); break
        case 'fixnum': case 'integer': output.push(String(heap.integerValue(item))); break
        case 'float': output.push(floating(heap.floatValue(item), heap.floatFormat(item))); break
        case 'ratio':
          output.push(heap.integerValue(heap.get(item, 0)) + '/' + heap.integerValue(heap.get(item, 1)))
          break
        case 'complex':
          output.push('#C(')
          todo.push(')', heap.get(item, 1), ' ', heap.get(item, 0))
          break
        case 'character': {
          const c = heap.characterValue(item)
          output.push(mode === 'aesthetic' ? c : '#\\' + (names.get(c) ?? c))
          break
        }
        case 'pair':
          output.push('(')
          todo.push({ tail: heap.get(item, 1) }, heap.get(item, 0))
          break
        case 'vector': case 'string': case 'bit-vector': case 'array': {
          const info = arrayInfo(heap, item)!, rank = info.dimensions.length
          const length = info.fillPointer ?? info.totalSize
          if (rank === 1 && isStringElement(info.element) && (!length || info.element !== 'NIL')) {
            const s = text(heap, item)
            output.push(mode === 'aesthetic' ? s : '"' + s.replace(/["\\]/g, c => '\\' + c) + '"')
          } else if (rank === 1 && info.element === 'BIT') {
            output.push('#*')
            for (let i = 0; i < length; i++) output.push(rowMajorRef(heap, item, i) ? '1' : '0')
          } else if (info.element === 'NIL' && length) {
            if (mode === 'readable') throw Error('cannot print an array of empty element type readably')
            output.push('#<ARRAY NIL>')
          } else if (!length && rank > 1) {
            output.push(emptyArray(info.dimensions))
          } else if (!rank) {
            output.push('#0A')
            todo.push(rowMajorRef(heap, item, 0))
          } else {
            output.push(rank === 1 ? '#(' : '#' + rank + 'A(')
            todo.push({ array: item, shape: rank === 1 ? [length] : info.dimensions, indices: [0], index: 0 })
          }
          break
        }
        default: {
          if (mode === 'readable') throw Error('cannot print ' + kind + ' readably')
          let name = kind === 'closure' ? 'FUNCTION' : kind.toUpperCase()
          if (kind === 'record' && heap.length(item) && heap.kind(heap.get(item, 0)) === 'symbol')
            name = this.world.symbol(heap.get(item, 0)).name
          const pkg = this.world.packageObject(item)
          if (pkg && this.world.registered(pkg)) name += ' "' + pkg.name.replace(/["\\]/g, c => '\\' + c) + '"'
          output.push('#<' + name + '>')
          break
        }
      }
    }
    return output.join('')
  }
}
