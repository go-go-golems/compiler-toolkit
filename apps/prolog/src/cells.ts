// One 32-bit cell per value. The low two bits are the tag, so an address needs no shift: a load at the untagged
// address folds the tag into its displacement.
//
//   ..00  REF   byte address of a cell. A variable without a value refers to itself.
//   ..01  STR   byte address of a functor cell, whose arguments follow it
//   ..10  LIS   byte address of the first of two cells
//   ..11  a constant: bits 2 and 3 say which. 00 atom, 01 integer (28 bits), 10 functor cell
//
// The book's layout (lib/06.js) is value << 3 | tag with word addresses. Both have true tags on every word, which a
// marking collector needs.
import { SourceError } from './errors.ts';

export const REF = 0, STR = 1, LIS = 2, IMM = 3;
export const ATOM = 0b0011, INT = 0b0111, FUN = 0b1011;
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

  /** A term back from memory. Unbound variables keep their address as a name. */
  read(dv: DataView, cell: number, depth = 100_000): Term {
    let x = cell;
    while ((x & 3) === REF) {
      const y = dv.getInt32(x, true);
      if (y === x) return { type: 'var', name: '_G' + x, ref: null };
      x = y;
    }
    if (depth === 0) throw Error('term too deep to print');
    if ((x & 3) === IMM) return { type: 'con', value: (x & 15) === INT ? x >> 4 : this.names[x >>> 4].name };
    if ((x & 3) === LIS) return { type: 'cmp', name: '.', args: [0, 4].map(o => this.read(dv, dv.getInt32(x - LIS + o, true), depth - 1)) };
    const f = dv.getInt32(x - STR, true), arity = f >>> 4 & 255;
    return { type: 'cmp', name: this.names[f >>> 12].name,
      args: Array.from({ length: arity }, (_, i) => this.read(dv, dv.getInt32(x - STR + 4 * (i + 1), true), depth - 1)) };
  }
}
