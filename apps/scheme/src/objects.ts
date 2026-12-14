import { FIELDS, ATOMIC } from './heap.ts';
import { materialize } from './numeric-syntax.ts';
import type { Instance } from '@go-go-golems/ctk-run';
import type { Numeric } from './numeric-syntax.ts';
import { CHARACTER, EMPTY, FALSE, MUTABLE_STRING, PAIR, REAL, STRING, SYMBOL, TRUE, WORD, wrappers } from './values.ts';

// Host calls allocate through the module's allocator. A call can replace
// memory.buffer. Obtain a fresh view after every allocation or nested call.
export interface System {
  environment?: ReadonlyMap<string, string>;
  files?: Map<string, string>;
  commandLine?: readonly string[];
  seconds?: () => number;
  milliseconds?: () => number;
}

export class Objects {
  declare system: System;
  jiffy = 0;
  declare observe?: (word: bigint, memory: DataView, raised: boolean) => void;
  declare readonly instance: Instance;
  constructor(instance: Instance, system: System) { this.instance = instance; this.system = system; }

  get view() { return this.instance.mem0().dv; }
  allocate(bytes: number, kind = ATOMIC): number {
    if (bytes > 0xffffffff - WORD) throw Error('Scheme object exceeds linear memory');
    return (this.instance.invoke('__allocate', [Math.ceil(bytes / WORD) * WORD, kind])[0] as number) >>> 0;
  }
  fields(tag: bigint, ...values: bigint[]) {
    const at = this.allocate(WORD * values.length, FIELDS);
    values.forEach((x, i) => this.view.setBigInt64(at + WORD * i, x, true));
    return BigInt(at) | tag;
  }
  failure(kind: string, message: string) {
    const data = this.list([this.spelling(kind, true), this.spelling(message), EMPTY]);
    return this.wrap('failure', this.wrap('condition', data));
  }
  wrap(kind: string, payload: bigint) {
    return this.fields(wrappers.get(kind)! | TRUE, payload);
  }
  pair(x: bigint, y: bigint) { return this.fields(PAIR, x, y); }
  set(ref: bigint, index: number, value: bigint) {
    this.view.setBigInt64(Number(ref & 0xfffffff8n) + WORD * index, value, true);
  }
  list(xs: bigint[]) { return xs.reduceRight((tail, head) => this.pair(head, tail), EMPTY); }
  items(xs: bigint) {
    const args: bigint[] = [];
    while (xs !== EMPTY) {
      if ((xs & 7n) !== PAIR) throw Error('expected a proper list');
      args.push(this.field(xs));
      xs = this.field(xs, 1);
    }
    return args;
  }
  field(ref: bigint, index = 0) {
    return this.view.getBigInt64(Number(ref & 0xfffffff8n) + WORD * index, true);
  }
  text(ref: bigint) {
    if ((ref & 7n) !== STRING) throw Error('expected a string');
    if (ref >= MUTABLE_STRING) ref = this.field(ref);
    const at = Number(ref - STRING), len = this.view.getUint32(at + 4, true);
    return new TextDecoder().decode(new Uint8Array(this.view.buffer, at + WORD, len));
  }
  spelling(text: string, symbol = false) {
    const data = new TextEncoder().encode(text), at = this.allocate(WORD + data.length);
    this.view.setUint32(at + 4, data.length, true);
    new Uint8Array(this.view.buffer, at + WORD, data.length).set(data);
    const interned = (this.instance.invoke('__intern', [at])[0] as number) >>> 0;
    const word = BigInt(interned) | (symbol ? SYMBOL : STRING);
    return symbol ? word : this.fields(MUTABLE_STRING, word);
  }
  number(n: Numeric): bigint {
    const small = (n: number) => BigInt(n) << 2n;
    return materialize<bigint>(n, {
      small,
      real: value => {
        const at = this.allocate(WORD);
        this.view.setFloat64(at, value, true);
        return BigInt(at) | REAL;
      },
      big: (negative, parts) => {
        const digits = parts.reduceRight((xs, d) => this.pair(small(d), xs), EMPTY);
        return this.wrap('big', this.pair(negative ? TRUE : FALSE, digits));
      },
      parts: (kind, a, b) => this.wrap(kind, this.pair(a, b)),
    });
  }
}

export function character(cp: number) {
  if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw Error('invalid Unicode scalar');
  return CHARACTER | (BigInt(cp) << 3n) | TRUE;
}
