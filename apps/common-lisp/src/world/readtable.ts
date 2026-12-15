import { Documented } from '@go-go-golems/compiler-toolkit'
import type { Word } from './heap.ts'
import type { Occurrence, Reader } from './reader.ts'

export type CaseMode = 'upcase' | 'downcase' | 'preserve' | 'invert'
export type ReadMacro = (input: Reader, character: string, prefix?: number) => Word | Occurrence | undefined
type Entry = { readonly terminating: boolean; readonly read?: ReadMacro }

function character(c: string) {
  if ([...c].length !== 1) throw Error('expected one macro character')
  return c
}

/** Built-in characters without an override use the corresponding Reader operation. */
export class Readtable extends Documented<{ caseMode: CaseMode }> {
  private mode: CaseMode = 'upcase'
  private readonly entries = new Map<string, Entry>()
  private readonly sub = new Map<string, ReadMacro | undefined>()

  constructor() {
    super()
    this.doc({ summary: 'Customize token case, macro characters and # dispatch for a reader.' })
    for (const c of "();'\"`,#") this.entries.set(c, { terminating: c !== '#' })
    for (const c of "\\'(:*|=#+-.BOXRCA") this.sub.set(c, undefined)
  }

  protected settings() { return { caseMode: this.mode } }

  get caseMode() { return this.mode }

  copy(copy = new Readtable()): Readtable {
    if (copy === this) return copy
    copy.case(this.mode)
    copy.entries.clear()
    copy.sub.clear()
    copy._doc = this._doc
    for (const [c, entry] of this.entries) copy.entries.set(c, entry)
    for (const [c, read] of this.sub) copy.sub.set(c, read)
    return copy
  }

  case(mode: CaseMode): this {
    this.mode = mode
    return this
  }

  macro(c: string, read: ReadMacro, terminating = true): this {
    this.entries.set(character(c), { terminating, read })
    return this
  }

  dispatch(c: string, read: ReadMacro): this {
    this.sub.set(character(c).toUpperCase(), read)
    return this
  }

  entry(c: string) { return this.entries.get(c) }
  submacro(c: string) { return this.sub.get(c.toUpperCase()) }

  describe() {
    return {
      ...this.settings(),
      macros: Array.from(this.entries, ([character, entry]) =>
        ({ character, terminating: entry.terminating, custom: !!entry.read })),
      dispatch: Array.from(this.sub, ([character, read]) => ({ character, custom: !!read })),
    }
  }

  /** Escapes are represented by true entries, including escaped package separators. */
  fold(chars: readonly string[], escaped: readonly boolean[]): string[] {
    let mode = this.mode
    if (mode === 'invert') {
      const upper = chars.some((c, i) => !escaped[i] && c.toLowerCase() !== c)
      const lower = chars.some((c, i) => !escaped[i] && c.toUpperCase() !== c)
      mode = upper === lower ? 'preserve' : upper ? 'downcase' : 'upcase'
    }
    return chars.map((c, i) => escaped[i] || mode === 'preserve' ? c
      : mode === 'upcase' ? c.toUpperCase() : c.toLowerCase())
  }
}
