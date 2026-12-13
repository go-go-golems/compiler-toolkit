import { fail } from './read.ts';
import type { Datum } from './read.ts';

export type Atom = bigint | string;

/** The resolved ABI takes i64 words. Source integers use even words and symbols use odd ones. */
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
      word = (BigInt(this.names.length) << 1n) | 1n;
      this.names.push(name);
      this.index.set(name, word);
    }
    return word;
  }

  readonly nil = this.intern('NIL');
  readonly t = this.intern('T');

  literal(d: Datum, quoted = false): bigint {
    if (typeof d.value === 'bigint') return this.integer(d.value);
    if (typeof d.value === 'string') {
      if (quoted || this.constant(d.value)) return this.intern(d.value);
    } else {
      if (!d.value.length) return this.nil;
      if (!quoted && d.value.length === 2 && d.value[0].value === 'QUOTE')
        return this.literal(d.value[1], true);
    }
    return fail(d, 'expected a literal atom');
  }

  constant(name: string) {
    return name === 'T' || name === 'NIL' || name.startsWith(':');
  }

  decode(word: bigint): Atom {
    return word & 1n ? this.names[Number(word >> 1n)] : word >> 1n;
  }
}
