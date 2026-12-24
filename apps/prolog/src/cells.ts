// One 32-bit cell per value. The low two bits are the tag, so an address needs no shift: a load at the untagged
// address folds the tag into its displacement.
//
//   ..00  REF   byte address of a cell. A variable without a value refers to itself.
//   ..01  STR   byte address of a functor cell, whose arguments follow it
//   ..10  LIS   byte address of the first of two cells
//   ..11  a constant: bits 2 and 3 say which. 00 atom, 01 integer (28 bits), 10 functor cell, 11 a word that no program
//         sees as a value. The address in its other bits says what it is: `isBarrier` in machine.ts has the list
//
// The book's layout (lib/06.js) is value << 3 | tag with word addresses. Both have true tags on every word, which a
// marking collector needs.
import { SourceError } from './errors.ts';

export const REF = 0, STR = 1, LIS = 2, IMM = 3;
export const ATOM = 0b0011, INT = 0b0111, FUN = 0b1011, BAR = 0b1111;
/** a barrier in the frame of a goal that has been taken out of the stacks: when it runs, it is the newest choice point there is then */
export const CUT = BAR;
export const SMALL = 2 ** 27;

export interface Var { type: 'var'; name: string; ref: Term | null }
export interface Con { type: 'con'; value: string | number }
export interface Cmp { type: 'cmp'; name: string; args: Term[] }
export type Term = Var | Con | Cmp;
/** a place in a program's text, counted from 1 */
export interface Position { line: number; column: number }
export interface Clause { head: Term; body: Term[]; at?: Position }

export const con = (value: string | number): Con => ({ type: 'con', value });
export const cmp = (name: string, ...args: Term[]): Con | Cmp => args.length ? { type: 'cmp', name, args } : con(name);
export const variable = (name: string): Var => ({ type: 'var', name, ref: null });

/** Names shared by the compiled program and the host that prints its answers. */
export class Symbols {
  readonly names: { name: string; arity: number }[] = [];
  readonly #index = new Map<string, number>();
  /** where the rows of the symbol table stand, for the names that a run has made */
  rows = 0;
  has(name: string, arity = 0): boolean { return this.#index.has(name + '/' + arity); }
  intern(name: string, arity = 0): number {
    const key = name + '/' + arity;
    let n = this.#index.get(key);
    if (n === undefined) this.#index.set(key, n = this.names.push({ name, arity }) - 1);
    return n;
  }
  atom(name: string): number { return this.intern(name) << 4 | ATOM; }
  /** The arity is in the cell itself, so unification needs no table. */
  functor(name: string, arity: number): number {
    if (arity > 255) throw new SourceError(`${name}/${arity}: at most 255 arguments`);
    return (this.intern(name, arity) << 8 | arity) << 4 | FUN;
  }
  constant(value: string | number): number {
    if (typeof value === 'string') return this.atom(value);
    if (!Number.isInteger(value) || value < -SMALL || value >= SMALL) throw new SourceError(`${value}: only 28-bit integers here`);
    return value << 4 | INT;
  }

  /** The name of row n. Those of the program are here, and one that the run has made is in its memory (names.ts). */
  #nameOf(dv: DataView, n: number): string {
    if (n < this.names.length) return this.names[n].name;
    const load = (a: number) => dv.getInt32(a, true), row = this.rows + 16 * n, atom = load(row + 4) >>> 4;
    if (atom !== n) return this.#nameOf(dv, atom);
    const text = load(row + 12);
    return Array.from({ length: load(text + 8) }, (_, i) => String.fromCodePoint(load(text + 12 + 4 * i))).join('');
  }
  /** A term back from memory. Unbound variables keep their address as a name. A list may be as long as the heap, so this does not call itself. */
  read(dv: DataView, cell: number): Term {
    const load = (a: number) => dv.getInt32(a, true);
    /** the structures around the one that is read, with the address of their arguments */
    const open: { cell: number; term: Cmp; from: number; arity: number }[] = [], around = new Set<number>();
    for (let x = cell; ;) {
      let term: Term | undefined;
      while ((x & 3) === REF && !term) { const y = load(x); if (y === x || y === (x << 2 | BAR)) term = { type: 'var', name: '_G' + x, ref: null }; x = y; }
      if (!term && (x & 3) === IMM) term = con((x & 15) === INT ? x >> 4 : (x & 15) === BAR ? '$cut' : this.#nameOf(dv, x >>> 4));
      if (!term) {
        const list = (x & 3) === LIS, f = list ? 0 : load(x - STR);
        if (around.has(x)) throw Error('a term that contains itself cannot be printed');
        around.add(x);
        open.push({ cell: x, term: { type: 'cmp', name: list ? '.' : this.#nameOf(dv, f >>> 12), args: [] }, from: list ? x - LIS : x - STR + 4, arity: list ? 2 : f >>> 4 & 255 });
      }
      for (; term; ) {                                    // a complete term is an argument of the innermost open one
        const last = open.at(-1);
        if (!last) return term;
        last.term.args.push(term);
        term = last.term.args.length === last.arity ? last.term : undefined;
        if (term) around.delete(open.pop()!.cell);
      }
      const { from, term: { args } } = open.at(-1)!;
      x = load(from + 4 * args.length);
    }
  }
}
