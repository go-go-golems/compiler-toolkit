import { entries, flag, oneOf, optional, replace, row, text, value, type Field, type Read, type Ref } from './wire.ts'
import { Documented } from '@go-go-golems/compiler-toolkit'
import { downcase, lower, upcase, upper } from './characters.ts'
import type { Word } from './heap.ts'
import type { Occurrence, Reader } from './reader.ts'

export type CaseMode = 'upcase' | 'downcase' | 'preserve' | 'invert'
export type ReadMacro = (input: Reader, character: string, prefix?: number) => Word | Occurrence | undefined
// A string identifies a standard reader operation, a word a traced Lisp function.
export type Handler = string | ReadMacro | Word
type Entry = { readonly terminating: boolean; readonly read: Handler; readonly sub?: Map<string, Handler> }
type Syntax = 'space' | 'single' | 'multiple' | 'constituent'

const handler: Field<Handler> = {
  write(x, ref) {
    if (typeof x === 'function') throw Error('cannot save an unregistered reader callback')
    return typeof x === 'string' ? x : ref(x)
  },
  read: (x, read) => typeof x === 'string' ? x : value.read(x, read),
  map: (x, move) => typeof x === 'bigint' ? move(x) : x,
}
const state = row({
  mode: oneOf('upcase', 'downcase', 'preserve', 'invert'),
  syntax: entries(text, oneOf('space', 'single', 'multiple', 'constituent')),
  macros: entries(text, row<Entry>({ terminating: flag, read: handler, sub: optional(entries(text, handler)) })),
})

function character(c: string) {
  if ([...c].length !== 1) throw Error('expected one macro character')
  return c
}

/** Built-in characters without an override use the corresponding Reader operation. */
export class Readtable extends Documented<{ caseMode: CaseMode }> {
  private mode: CaseMode = 'upcase'
  private readonly entries = new Map<string, Entry>()
  private readonly syntax = new Map<string, Syntax>()

  constructor() {
    super()
    this.doc({ summary: 'Customize token case, macro characters and # dispatch for a reader.' })
    for (const c of "();'\"`,") this.entries.set(c, { terminating: true, read: c })
    this.dispatching('#', false)
    for (const c of "\\'(:*|=#+-.BOXRCAPS") this.setDispatch('#', c, c)
  }

  protected settings() { return { caseMode: this.mode } }

  /** @internal */
  save(ref: Ref) { return state.write({ mode: this.mode, syntax: this.syntax, macros: this.entries }, ref) }

  /** @internal */
  restore(data: unknown, read: Read) {
    const saved = state.read(data, read)
    this.mode = saved.mode
    replace(this.syntax, saved.syntax)
    replace(this.entries, saved.macros)
  }

  get caseMode() { return this.mode }

  copy(copy = new Readtable()): Readtable {
    if (copy === this) return copy
    copy.case(this.mode)
    copy.entries.clear()
    copy.syntax.clear()
    copy._doc = this._doc
    for (const [c, entry] of this.entries) copy.entries.set(c, this.clone(entry))
    for (const [c, kind] of this.syntax) copy.syntax.set(c, kind)
    return copy
  }

  case(mode: CaseMode): this {
    this.mode = mode
    return this
  }

  private clone(entry: Entry): Entry {
    return entry.sub ? { ...entry, sub: new Map(entry.sub) } : entry
  }

  kind(c: string): Syntax {
    return this.syntax.get(c) ?? (c === '\\' ? 'single' : c === '|' ? 'multiple' :
      /\s/.test(c) ? 'space' : 'constituent')
  }

  syntaxFrom(to: string, from: string, source: Readtable): this {
    const entry = source.entry(from)
    this.syntax.set(to, source.kind(from))
    if (entry) this.entries.set(to, this.clone(entry))
    else this.entries.delete(to)
    return this
  }

  macro(c: string, read: ReadMacro | Word, terminating = true): this {
    this.entries.set(character(c), { terminating, read })
    this.syntax.set(c, 'constituent')
    return this
  }

  dispatching(c: string, terminating: boolean): this {
    this.entries.set(character(c), { terminating, read: '#', sub: new Map() })
    this.syntax.set(c, 'constituent')
    return this
  }

  setDispatch(c: string, sub: string, read: Handler): this {
    const table = this.entry(c)?.sub
    if (!table) throw Error('expected a dispatching macro character')
    table.set(upcase(character(sub)), read)
    return this
  }

  dispatch(c: string, read: ReadMacro): this { return this.setDispatch('#', c, read) }
  entry(c: string) { return this.entries.get(c) }
  submacro(c: string, dispatch = '#') { return this.entry(dispatch)?.sub?.get(upcase(c)) }

  *references() {
    for (const { read, sub } of this.entries.values()) {
      if (typeof read === 'bigint') yield read
      if (sub) for (const fn of sub.values()) if (typeof fn === 'bigint') yield fn
    }
  }

  describe() {
    return {
      ...this.settings(),
      macros: Array.from(this.entries, ([character, entry]) =>
        ({ character, terminating: entry.terminating, custom: typeof entry.read !== 'string' })),
      dispatch: Array.from(this.entry('#')?.sub ?? [], ([character, read]) => ({ character, custom: typeof read !== 'string' })),
    }
  }

  /** Escapes are represented by true entries, including escaped package separators. */
  fold(chars: readonly string[], escaped: readonly boolean[]): string[] {
    let mode = this.mode
    if (mode === 'invert') {
      const hasUpper = chars.some((c, i) => !escaped[i] && upper(c))
      const hasLower = chars.some((c, i) => !escaped[i] && lower(c))
      mode = hasUpper === hasLower ? 'preserve' : hasUpper ? 'downcase' : 'upcase'
    }
    return chars.map((c, i) => escaped[i] || mode === 'preserve' ? c
      : mode === 'upcase' ? upcase(c) : downcase(c))
  }
}
