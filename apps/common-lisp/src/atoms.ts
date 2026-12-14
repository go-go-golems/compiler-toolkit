import { fail } from './read.ts';
import type { Datum, TextLiteral } from './read.ts';

export type Atom = bigint | string | TextLiteral;
export interface Pair { readonly car: Value; readonly cdr: Value }
export type Value = Atom | Pair;

export const PAGE = 65536;
export const PAIR = 3n;
export const STRING = 7n;
export const CHARACTER = 11n;
const character = (s: string) => (BigInt(s.codePointAt(0)!) << 4n) | CHARACTER;
export const NIL = 1n;
export const TRUE = 5n;

/** The resolved ABI takes i64 words. Source integers use even words and the odd tags distinguish symbols, pairs, characters and strings. */
export class Atoms {
  private readonly names: string[] = [];
  private readonly index = new Map<string, bigint>();

  integer(n: bigint) {
    if (BigInt.asIntN(63, n) !== n) throw Error('expected a signed 63-bit integer');
    return n << 1n;
  }

  intern(name: string): bigint {
    let word = this.index.get(name);
    if (word === undefined) {
      word = (BigInt(this.names.length) << 2n) | 1n;
      this.names.push(name);
      this.index.set(name, word);
    }
    return word;
  }

  readonly nil = this.intern('NIL');
  readonly t = this.intern('T');

  private readonly words: bigint[] = [];

  private text(s: string, words = this.words): bigint {
    const address = PAGE + words.length * 8;
    const points = [...s];
    words.push(this.integer(BigInt(points.length)));
    for (const c of points) words.push(character(c));
    if (words.length % 2) words.push(0n);
    return BigInt(address) | STRING;
  }

  image(symbolNames: boolean) {
    // Resolution owns the literals. Extra names belong to this image only.
    const words = symbolNames ? this.words.slice() : this.words;
    let table = 0;
    if (symbolNames) {
      const strings = this.names.map(name => this.text(name.replace(/^:/, ''), words));
      table = PAGE + 8 * words.length;
      for (const name of strings) words.push(name);
      if (words.length % 2) words.push(0n);
    }
    const bytes = new Uint8Array(8 * words.length);
    const view = new DataView(bytes.buffer);
    words.forEach((x, i) => view.setBigInt64(i * 8, x, true));
    return { bytes, table };
  }

  private pair(car: bigint, cdr: bigint) {
    const address = PAGE + 8 * this.words.length;
    this.words.push(car, cdr);
    return BigInt(address) | PAIR;
  }

  literal(d: Datum, quoted = false): bigint {
    if (typeof d.value === 'bigint') return this.integer(d.value);
    if (typeof d.value === 'string') {
      if (quoted || this.constant(d.value)) return this.intern(d.value);
    } else {
      if (!Array.isArray(d.value)) return 'character' in d.value ?
        character(d.value.character) : this.text(d.value.string);
      if (!d.value.length) return this.nil;
      if (quoted) {
        const dot = d.value.findIndex(x => x.value === '.');
        if (dot < 0) return d.value.reduceRight((tail, x) => this.pair(this.literal(x, true), tail), this.nil);
        return d.value.slice(0, dot).reduceRight((tail, x) =>
          this.pair(this.literal(x, true), tail), this.literal(d.value[dot + 1], true));
      }
      if (d.value.length === 2 && d.value[0].value === 'QUOTE')
        return this.literal(d.value[1], true);
    }
    return fail(d, 'expected a literal atom');
  }

  constant(name: string) {
    return name === 'T' || name === 'NIL' || name.startsWith(':');
  }

  decoder(memory?: DataView) {
    const strings = new Map<bigint, { string: string }>();
    const pairs = new Map<bigint, { car: Value; cdr: Value }>();
    // Decode iteratively to preserve sharing between results without host recursion.
    const pending: bigint[] = [];
    const get = (x: bigint): Value => {
      if (!(x & 1n)) return x >> 1n;
      if ((x & 3n) !== PAIR) return this.names[Number(x >> 2n)];
      if ((x & 15n) === CHARACTER) return { character: String.fromCodePoint(Number(x >> 4n)) };
      if ((x & 15n) === STRING) {
        if (!memory) throw Error('expected result memory for a string');
        const known = strings.get(x);
        if (known) return known;
        const address = Number(x - STRING), length = Number(memory.getBigInt64(address, true) >> 1n);
        let string = '';
        for (let i = 0; i < length; i++)
          string += String.fromCodePoint(Number(memory.getBigInt64(address + 8 * (i + 1), true) >> 4n));
        const result = { string };
        strings.set(x, result);
        return result;
      }
      let pair = pairs.get(x);
      if (!pair) {
        pair = { car: 'NIL', cdr: 'NIL' };
        pairs.set(x, pair);
        pending.push(x);
      }
      return pair;
    };
    return (word: bigint): Value => {
      const result = get(word);
      while (pending.length) {
        if (!memory) throw Error('expected result memory for a cons');
        const x = pending.pop()!;
        const cell = pairs.get(x)!;
        const address = Number(x - PAIR);
        cell.car = get(memory.getBigInt64(address, true));
        cell.cdr = get(memory.getBigInt64(address + 8, true));
      }
      return result;
    };
  }
}
