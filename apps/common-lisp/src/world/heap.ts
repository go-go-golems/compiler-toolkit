import { Documented } from '@go-go-golems/compiler-toolkit';

/** One signed i64 in a running Lisp world. Heap handles are identities, never byte addresses. */
export type Word = bigint;
export type HeapOptions = { initialWords?: number; maxWords?: number; stress?: boolean; verify?: boolean };
export type HeapStats = {
  objects: number; usedWords: number; capacityWords: number; maxWords: number;
  allocations: number; collections: number; reclaimedWords: number; movedWords: number;
};
type Mutable = 'pair' | 'vector' | 'record' | 'closure' | 'cell' | 'weak';
type Kind = Mutable | 'string' | 'bit-vector' | 'integer' | 'ratio' | 'complex' | 'float';
export type FloatFormat = 'single' | 'double';
export type WordKind = Kind | 'fixnum' | 'symbol' | 'character';
type Metadata = { edges: () => Iterable<Word>; retire?: () => void };
type Entry = { offset: number; kind: Kind; length: number };

// A live object occupies [handle, ...payload]. Only the suffix beginning at firstStrong is traced.
type Layout = { length?: number; firstStrong?: number; raw?: true; immutable?: true };
const layouts: Record<Kind, Layout> = {
  pair: { length: 2, firstStrong: 0 }, cell: { length: 1, firstStrong: 0 },
  vector: { firstStrong: 0 }, record: { firstStrong: 0 }, closure: { firstStrong: 1 },
  weak: { length: 1 }, string: {}, 'bit-vector': {},
  integer: { raw: true, immutable: true }, float: { raw: true, immutable: true, length: 2 },
  ratio: { length: 2, firstStrong: 0, immutable: true }, complex: { length: 2, firstStrong: 0, immutable: true },
};
const tag = (kind: Kind) => kind === 'pair' ? 3n : kind === 'string' ? 7n : 15n;
const isHandle = (w: Word) => (w & 3n) === 3n && (w & 15n) !== 11n;
const scalar = (c: number) => c >= 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff);
let serial = 0n; // shared by heaps, so one world's object can't alias another world's

// Round n/d directly at the destination precision. Converting either operand
// first can overflow, and converting via binary64 can double-round binary32.
function rounded(n: bigint, d: bigint, format: FloatFormat): number {
  if (n === 0n) return 0;
  const negative = n < 0n;
  if (negative) n = -n;
  let exponent = n.toString(2).length - d.toString(2).length;
  if ((n >> BigInt(exponent)) < d) exponent--;
  // Binary32 and binary64 fraction sizes and smallest subnormal exponents.
  const shift = format === 'single' ? Math.max(exponent - 23, -149) : Math.max(exponent - 52, -1074);
  if (shift > 0) d <<= BigInt(shift);
  else n <<= BigInt(-shift);
  const q = n / d, twice = 2n * (n % d);
  const up = twice > d || (twice === d && (q & 1n) !== 0n);
  const x = Number(up ? q + 1n : q) * 2 ** shift;
  return negative ? -x : x;
}

export class Heap extends Documented<HeapStats> {
  private arena: BigInt64Array;
  private readonly table = new Map<Word, Entry>();
  private readonly metadata = new Map<Word, Metadata>();
  private readonly sources = new Set<() => Iterable<Word>>();
  private readonly maxWords: number;
  private readonly stress: boolean;
  private readonly checking: boolean;
  private used = 0;
  private allocations = 0;
  private collections = 0;
  private moved = 0;
  private reclaimed = 0;

  constructor({ initialWords = 0, maxWords = Number.MAX_SAFE_INTEGER, stress = false, verify = false }: HeapOptions = {}) {
    super();
    if (!Number.isSafeInteger(initialWords) || !Number.isSafeInteger(maxWords) || initialWords < 0 || maxWords < initialWords)
      throw Error('expected a valid heap word budget');
    this.maxWords = maxWords;
    this.arena = new BigInt64Array(initialWords);
    this.stress = stress;
    this.checking = verify;
    this.doc({ summary: 'Keep Lisp words live across allocations using scope for temporaries or roots for persistent owners.' });
  }

  protected settings() { return this.describe(); }
  describe(): HeapStats {
    return {
      objects: this.table.size, usedWords: this.used, capacityWords: this.arena.length, maxWords: this.maxWords,
      allocations: this.allocations, collections: this.collections, reclaimedWords: this.reclaimed, movedWords: this.moved,
    };
  }

  /** Host fields with the lifetime of their owning symbol or arena object.
   * Both callbacks run inside collection and must not allocate Lisp objects. */
  attach(owner: Word, edges: () => Iterable<Word>, retire?: () => void) {
    if (this.metadata.has(owner)) throw Error('duplicate metadata owner');
    const entry = { edges, retire };
    this.metadata.set(owner, entry);
    return () => { if (this.metadata.get(owner) === entry) this.metadata.delete(owner); };
  }

  /** Each registration owns its own lifetime, even if the provider is shared. */
  roots(source: () => Iterable<Word>): () => void {
    const read = () => source();
    this.sources.add(read);
    return () => { this.sources.delete(read); };
  }

  /** The result must be published before the next allocation. The callback is synchronous. */
  scope<T>(body: (keep: (value: Word) => Word) => T): T {
    const values: Word[] = [];
    const release = this.roots(() => values);
    try {
      return body(word => { values.push(word); return word; });
    } finally {
      release();
    }
  }

  /** Membership only. Unreachable objects remain allocated until the next collection. */
  alive(w: Word): boolean { return this.table.has(w); }

  private entry(w: Word, kind?: Kind): Entry {
    const entry = this.table.get(w);
    if (!entry) throw Error('unknown heap handle');
    if (kind && entry.kind !== kind) throw Error('expected ' + kind);
    return entry;
  }

  kind(w: Word): WordKind {
    if (BigInt.asIntN(64, w) !== w) throw Error('expected a signed i64 word');
    if (!(w & 1n)) return 'fixnum';
    if ((w & 3n) === 1n) return 'symbol';
    if ((w & 15n) !== 11n) return this.entry(w).kind;
    if (!scalar(Number(w >> 4n))) throw Error('expected a character');
    return 'character';
  }

  character(s: string): Word {
    const cp = s.codePointAt(0);
    if (cp === undefined || !scalar(cp) || s !== String.fromCodePoint(cp)) throw Error('expected one character');
    return (BigInt(cp) << 4n) | 11n;
  }
  characterValue(w: Word): string {
    if (this.kind(w) !== 'character') throw Error('expected a character');
    return String.fromCodePoint(Number(w >> 4n));
  }
  string(text: string): Word { return this.make('string', Array.from(text, c => this.character(c))); }
  /** Fill in the arena after checking the budget, without a host-sized temporary. */
  makeString(length: number, character: Word): Word {
    // Retain the closed text backend's unsigned 32-bit size domain, including
    // one header and alignment to an even number of 64-bit words (text.ts).
    if (!Number.isInteger(length) || length < 0 || length > 0x1ffffffd) throw Error('invalid string length');
    this.checkField('string', 0, character);
    return this.make('string', { length, character });
  }
  text(w: Word): string {
    const entry = this.entry(w, 'string');
    let s = '';
    for (let i = 0; i < entry.length; i++) s += this.characterValue(this.arena[entry.offset + 1 + i]);
    return s;
  }
  bits(text: string): Word {
    if (/[^01]/.test(text)) throw Error('expected a bit string');
    return this.make('bit-vector', Array.from(text, c => c === '1' ? 2n : 0n));
  }

  integer(n: bigint): Word {
    if (BigInt.asIntN(63, n) === n) return n << 1n;
    const limbs: bigint[] = [];
    // The highest limb is signed. Stop when it represents all remaining bits.
    for (;;) {
      const limb = BigInt.asIntN(64, n);
      limbs.push(limb);
      if (limb === n) break;
      n >>= 64n;
    }
    return this.make('integer', limbs);
  }

  integerValue(w: Word): bigint {
    if (this.kind(w) === 'fixnum') return w >> 1n;
    const { offset, length } = this.entry(w, 'integer');
    let n = this.arena[offset + length];
    for (let i = length - 1; i > 0; i--)
      n = (n << 64n) | BigInt.asUintN(64, this.arena[offset + i]);
    return n;
  }

  ratio(n: bigint, d: bigint): Word {
    if (!d) throw Error('zero denominator');
    if (d < 0n) { n = -n; d = -d; }
    let a = n < 0n ? -n : n, b = d;
    while (b) [a, b] = [b, a % b];
    if (a === d) return this.integer(n / d);
    return this.scope(keep => this.make('ratio', [keep(this.integer(n / a)), this.integer(d / a)]));
  }

  float(value: number, format: FloatFormat): Word {
    const x = format === 'single' ? Math.fround(value) : value;
    if (!Number.isFinite(x)) throw Error('expected a finite float');
    const bits = new BigInt64Array(new Float64Array([x]).buffer)[0];
    return this.make('float', [bits, format === 'single' ? 0n : 1n]);
  }
  floatValue(w: Word): number {
    const { offset } = this.entry(w, 'float');
    return new Float64Array(this.arena.buffer, (offset + 1) * 8, 1)[0];
  }
  floatFormat(w: Word): FloatFormat {
    return this.arena[this.entry(w, 'float').offset + 2] === 0n ? 'single' : 'double';
  }

  private convert(w: Word, format: FloatFormat): Word {
    const kind = this.kind(w);
    if (kind === 'float') return this.floatFormat(w) === format ? w : this.float(this.floatValue(w), format);
    const n = this.integerValue(kind === 'ratio' ? this.get(w, 0) : w);
    const d = kind === 'ratio' ? this.integerValue(this.get(w, 1)) : 1n;
    return this.float(rounded(n, d, format), format);
  }

  complex(real: Word, imag: Word): Word {
    const a = this.kind(real), b = this.kind(imag);
    for (const k of [a, b]) {
      if (k !== 'fixnum' && k !== 'integer' && k !== 'ratio' && k !== 'float')
        throw Error('expected real components');
    }
    if (a !== 'float' && b !== 'float') return imag === 0n ? real : this.make('complex', [real, imag]);
    const wide = (a === 'float' && this.floatFormat(real) === 'double') ||
      (b === 'float' && this.floatFormat(imag) === 'double');
    const format = wide ? 'double' : 'single';
    return this.scope(keep => {
      keep(imag);
      const re = keep(this.convert(real, format));
      return this.make('complex', [re, this.convert(imag, format)]);
    });
  }

  private checkLength(kind: Kind, length: number) {
    const layout = layouts[kind];
    if ((layout.length !== undefined && layout.length !== length) || length < (layout.firstStrong ?? 0))
      throw Error('invalid ' + kind + ' length');
  }
  private checkField(kind: Kind, index: number, w: Word) {
    if (layouts[kind].raw) return;
    const type = this.kind(w);
    if (kind === 'closure' && index === 0 && type !== 'fixnum') throw Error('expected a fixnum code identifier');
    if (kind === 'string' && type !== 'character') throw Error('expected a character');
    if (kind === 'bit-vector' && w !== 0n && w !== 2n) throw Error('expected a bit');
  }

  private index(entry: Entry, i: number): number {
    if (!Number.isInteger(i) || i < 0 || i >= entry.length) throw Error('field index out of bounds');
    return entry.offset + 1 + i;
  }
  private indexed(w: Word) {
    const entry = this.entry(w);
    if (layouts[entry.kind].raw) throw Error('expected an indexed object');
    return entry;
  }
  length(w: Word): number { return this.indexed(w).length; }
  get(w: Word, i: number): Word { return this.arena[this.index(this.indexed(w), i)]; }
  set(w: Word, i: number, value: Word): this {
    const entry = this.entry(w);
    if (layouts[entry.kind].immutable) throw Error('immutable numeric object');
    const index = this.index(entry, i);
    this.checkField(entry.kind, i, value);
    this.arena[index] = value;
    return this;
  }

  cons(car: Word, cdr: Word): Word { return this.allocate('pair', [car, cdr]); }
  allocate(kind: Mutable, fields: readonly Word[]): Word {
    this.checkLength(kind, fields.length);
    for (let i = 0; i < fields.length; i++) this.checkField(kind, i, fields[i]);
    return this.make(kind, fields);
  }

  private make(kind: Kind, fields: readonly Word[] | { length: number; character: Word }): Word {
    const size = fields.length + 1;
    if (this.stress || this.used + size > this.arena.length) {
      // The weak referent must survive construction, even though the resulting field won't mark it.
      this.compact(!('character' in fields) && (layouts[kind].firstStrong !== undefined || kind === 'weak') ? fields : []);
    }
    const end = this.used + size;
    if (end > this.maxWords) throw Error('heap word limit exceeded');
    if (end > this.arena.length) {
      const capacity = Math.min(this.maxWords, Math.max(end, this.arena.length * 2));
      const next = new BigInt64Array(capacity);
      next.set(this.arena.subarray(0, this.used));
      this.arena = next;
    }
    if (serial === (1n << 59n) - 1n) throw Error('heap handle space exhausted');
    const w = (++serial << 4n) | tag(kind);
    this.arena[this.used] = w;
    if ('character' in fields) this.arena.fill(fields.character, this.used + 1, end);
    else this.arena.set(fields, this.used + 1);
    this.table.set(w, { kind, offset: this.used, length: fields.length });
    this.used = end;
    this.allocations++;
    return w;
  }

  collect(): HeapStats {
    this.compact([]);
    return this.describe();
  }

  private compact(argumentsInFlight: readonly Word[]) {
    if (this.checking) this.verifyArena();
    const live = new Set<Word>();
    const mark = (w: Word) => {
      if (isHandle(w) || this.metadata.has(w)) live.add(w);
    };
    for (const source of this.sources) for (const w of source()) {
      if (this.checking) this.kind(w);
      mark(w);
    }
    for (const w of argumentsInFlight) mark(w);

    // One work list traces paths crossing between host metadata and the arena.
    // Unrooted cycles never enter the set, regardless of their representation.
    for (const w of live) {
      const side = this.metadata.get(w);
      if (side) for (const field of side.edges()) mark(field);
      if (!isHandle(w)) continue;
      const entry = this.entry(w);
      const first = layouts[entry.kind].firstStrong;
      if (first !== undefined) {
        for (let i = first; i < entry.length; i++) mark(this.arena[entry.offset + 1 + i]);
      }
    }

    // Insertion order is allocation order. Sliding to a lower offset can't
    // overwrite any later object. Membership in live is now final.
    let write = 0;
    for (const [w, entry] of this.table) {
      if (!live.has(w)) {
        this.table.delete(w);
        continue;
      }
      const { kind, offset, length } = entry;
      if (kind === 'weak') {
        const target = this.arena[offset + 1];
        if ((isHandle(target) || this.metadata.has(target)) && !live.has(target)) this.arena[offset + 1] = 1n;
      }
      if (offset !== write) {
        this.arena.copyWithin(write, offset, offset + length + 1);
        entry.offset = write;
        this.moved += length + 1;
      }
      write += length + 1;
    }
    for (const [word, side] of this.metadata) if (!live.has(word)) {
      this.metadata.delete(word);
      side.retire?.();
    }
    this.reclaimed += this.used - write;
    this.used = write;
    this.collections++;
    if (this.checking) this.verifyArena();
  }

  verify(): void {
    for (const source of this.sources) for (const w of source()) this.kind(w);
    this.verifyArena();
  }

  private verifyArena(): void {
    let cursor = 0;
    for (const [w, entry] of this.table) {
      const { kind, length, offset } = entry;
      if (offset !== cursor || offset + length >= this.used || this.arena[offset] !== w || (w & 15n) !== tag(kind))
        throw Error('invalid heap header');
      this.checkLength(kind, length);
      for (let i = 0; i < length; i++) this.checkField(kind, i, this.arena[offset + 1 + i]);
      cursor += length + 1;
    }
    if (cursor !== this.used || this.used > this.arena.length || this.arena.length > this.maxWords)
      throw Error('invalid heap boundary');
  }
}
