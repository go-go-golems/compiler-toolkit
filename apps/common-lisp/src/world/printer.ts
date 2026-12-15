import { Documented } from '@go-go-golems/compiler-toolkit'
import type { Word } from './heap.ts'
import type { World } from './world.ts'
import { characterNames } from './reader.ts'

export function printer(world: World): Printer { return new Printer(world) }

const names = new Map(Array.from(characterNames, ([name, c]) => [c, name]))

function escaped(name: string): string {
  // Be conservative with potential numbers. Extra bars are harmless under standard syntax.
  if (/^[A-Z!$%&*+\/<=>?@^_~-][A-Z0-9!$%&*+.\/<=>?@^_~-]*$/.test(name)
      && !/^[+-][\d.]/.test(name)) return name
  return '|' + name.replace(/[\\|]/g, c => '\\' + c) + '|'
}

function floating(x: number, format: 'single' | 'double') {
  const [mantissa, exponent] = (Object.is(x, -0) ? '-0' : String(x)).split('e')
  return mantissa + (format === 'single' ? 'f' : 'd') + (exponent ?? '0')
}

/** Standard-syntax, readable output. No callbacks run while traversing the graph. */
export class Printer extends Documented {
  declare readonly world: World

  constructor(world: World) {
    super()
    this.world = world
    this.doc({ summary: 'Print one Lisp object with package qualification and labels for sharing and cycles.' })
  }

  private symbol(word: Word) {
    const { home, name } = this.world.symbol(word), token = escaped(name)
    if (!home) return '#:' + token
    if (home === this.world.package('KEYWORD')) return ':' + token
    if (this.world.current.find(name) === word) return token
    return escaped(home.name) + (home.status(name) === 'external' ? ':' : '::') + token
  }

  private repeats(root: Word) {
    const heap = this.world.heap, seen = new Set<Word>(), repeated = new Set<Word>()
    const todo = [root]
    while (todo.length) {
      const word = todo.pop()!, kind = heap.kind(word)
      if (kind === 'fixnum' || kind === 'character' || (kind === 'symbol' && this.world.symbol(word).home)) continue
      if (seen.has(word)) { repeated.add(word); continue }
      seen.add(word)
      if (kind === 'pair' || kind === 'vector' || kind === 'complex') {
        for (let i = 0; i < heap.length(word); i++) todo.push(heap.get(word, i))
      }
    }
    return repeated
  }

  print(root: Word, mode: 'readable' | 'escape' | 'aesthetic' = 'readable'): string {
    const heap = this.world.heap, shared = this.repeats(root), labels = new Map<Word, number>()
    // A tail action flattens an unshared cdr into the containing list. A shared
    // cdr needs dotted syntax so its label applies to the pair itself.
    const todo: (string | Word | { tail: Word })[] = [root]
    const output: string[] = []
    while (todo.length) {
      const item = todo.pop()!
      if (typeof item === 'string') { output.push(item); continue }
      if (typeof item === 'object') {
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
        case 'string': output.push(mode === 'aesthetic' ? heap.text(item) : '"' + heap.text(item).replace(/["\\]/g, c => '\\' + c) + '"'); break
        case 'bit-vector':
          output.push('#*')
          for (let i = 0; i < heap.length(item); i++) output.push(heap.get(item, i) ? '1' : '0')
          break
        case 'pair':
          output.push('(')
          todo.push({ tail: heap.get(item, 1) }, heap.get(item, 0))
          break
        case 'vector':
          output.push('#(')
          todo.push(')')
          for (let i = heap.length(item) - 1; i >= 0; i--) {
            todo.push(heap.get(item, i))
            if (i) todo.push(' ')
          }
          break
        default: {
          if (mode === 'readable') throw Error('cannot print ' + kind + ' readably')
          let name = kind === 'closure' ? 'FUNCTION' : kind.toUpperCase()
          if (kind === 'record' && heap.length(item) && heap.kind(heap.get(item, 0)) === 'symbol')
            name = this.world.symbol(heap.get(item, 0)).name
          output.push('#<' + name + '>')
          break
        }
      }
    }
    return output.join('')
  }
}
