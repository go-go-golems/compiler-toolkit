import { Documented } from '@go-go-golems/compiler-toolkit';
import { normalize, roundTo, type FloatFormat } from './real.ts';
export type { FloatFormat } from './real.ts';

/** One signed i64 in a running Lisp world. Heap handles are identities, never byte addresses. */
export type Word = bigint;
export type HeapOptions = { initialWords?: number; maxWords?: number; stress?: boolean; verify?: boolean };
export type HeapStats = {
  objects: number; usedWords: number; capacityWords: number; maxWords: number;
  allocations: number; collections: number; reclaimedWords: number; movedWords: number;
};
// Header plus even-word alignment must fit the closed text backend's
// unsigned 32-bit byte domain at eight bytes per word (text.ts).
export const storageLengthLimit = 0x1ffffffe;
type Mutable = 'pair' | 'array' | 'vector' | 'record' | 'closure' | 'cell' | 'weak';
type Kind = Mutable | 'string' | 'bit-vector' | 'octet-vector' | 'integer' | 'ratio' | 'complex' | 'float';
export type WordKind = Kind | 'fixnum' | 'symbol' | 'character';
type Metadata = { edges: () => Iterable<Word>; retire?: () => void };
/** @internal One synchronous scan. Slot numbers are invalid after a slide.
 * Only the heap enumerates host data or publishes effects. */
export interface Tracing {
  arena: BigInt64Array;
  starts: Float64Array;
  types: Uint8Array;
  buckets: Uint32Array;
  strong: Uint8Array;
  weakKind: number;
  metadata: ReadonlyMap<Word, Metadata>;
  slot: (word: Word) => number;
  roots: (visit: (word: Word) => void) => void;
}
export type Marking = { slots: Uint8Array; owners: Set<Word>; weak: number[] };
type Entry = { offset: number; kind: Kind; length: number };
type Reservation = {
  limit: number; rearmAt: number; refusal: Error;
  phase: 'armed' | 'delivering' | 'eligible';
};

// A live object occupies [handle, ...payload]. Only the suffix beginning at firstStrong is traced.
type Layout = { length?: number; firstStrong?: number; raw?: true; immutable?: true };
const layouts: Record<Kind, Layout> = {
  pair: { length: 2, firstStrong: 0 }, cell: { length: 1, firstStrong: 0 },
  array: { firstStrong: 0 }, vector: { firstStrong: 0 }, record: { firstStrong: 0 }, closure: { firstStrong: 1 },
  weak: { length: 1 }, string: {}, 'bit-vector': {}, 'octet-vector': {},
  integer: { raw: true, immutable: true }, float: { raw: true, immutable: true, length: 2 },
  ratio: { length: 2, firstStrong: 0, immutable: true }, complex: { length: 2, firstStrong: 0, immutable: true },
};
const kinds = Object.keys(layouts) as Kind[];
const kindId = Object.fromEntries(kinds.map((kind, i) => [kind, i])) as Record<Kind, number>;
// Distance from the header to the first strong edge. Zero means no edges.
const strong = Uint8Array.from(kinds, kind => (layouts[kind].firstStrong ?? -1) + 1);
const tag = (kind: Kind) => kind === 'pair' ? 3n : kind === 'string' ? 7n : 15n;
// Unsigned eight-bit integers are tagged as even words in [0, 255 << 1].
export const isOctet = (w: Word) => (w & 1n) === 0n && w >= 0n && w <= (255n << 1n);
export const isHandle = (w: Word) => (w & 3n) === 3n && (w & 15n) !== 11n;
const scalar = (c: number) => c >= 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff);
const lastSerial = (1n << 59n) - 1n;
let serial = 0n; // shared by heaps, so one world's object can't alias another world's

export class Heap extends Documented<HeapStats> {
  private arena: BigInt64Array;
  // Slots are dense in physical order. A final sentinel gives the last
  // payload's bound. Keep the full word budget as exact JS integers.
  private count = 0;
  // Reads of successive fields often revisit one object. This unrooted
  // hint is valid only until the next compaction.
  private lastWord?: Word;
  private lastSlot = 0;
  private buckets: Uint32Array | Float64Array = new Uint32Array(0);
  private starts = new Float64Array(1);
  private types = new Uint8Array(0);
  private readonly metadata = new Map<Word, Metadata>();
  private readonly persistent = new Set<() => Iterable<Word>>();
  private readonly sources = new Set<() => Iterable<Word>>();
  private readonly maxWords: number;
  private activeReservation?: Reservation;
  private constructing = false;
  /** @internal Optional trusted native traversal, installed by the Node host. */
  protected scan?: (graph: Tracing) => Marking;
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
      objects: this.count, usedWords: this.used, capacityWords: this.arena.length, maxWords: this.maxWords,
      allocations: this.allocations, collections: this.collections, reclaimedWords: this.reclaimed, movedWords: this.moved,
    };
  }

  /** @internal Prepare once per session. The heap holds this owner only
   * during an outer drive. Its nested calls share the same allowance. */
  reservation(words: number, refusal: Error) {
    const limit = this.maxWords - words;
    const r: Reservation = { limit, rearmAt: limit - words, refusal, phase: 'armed' };
    return {
      words,
      enter: () => {
        if (this.activeReservation) throw Error('heap reservation already active');
        r.phase = 'armed';
        this.activeReservation = r;
      },
      // Wait until both this continuation and the next delivery fit.
      delivered() { r.phase = 'eligible'; },
      leave: () => { if (this.activeReservation === r) this.activeReservation = undefined; },
    };
  }

  /** Host fields with the lifetime of their owning symbol or arena object.
   * Both callbacks run inside collection and must not allocate Lisp objects. */
  attach(owner: Word, edges: () => Iterable<Word>, retire?: () => void) {
    if (this.metadata.has(owner)) throw Error('duplicate metadata owner');
    if (isHandle(owner)) this.slot(owner);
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

  /** @internal Persistent owners contribute roots to a saved Lisp world.
   * Temporary readers, embedding references and suspended frames do not. */
  worldRoots(source: () => Iterable<Word>): () => void {
    const read = () => source();
    this.persistent.add(read);
    const release = this.roots(read);
    return () => { release(); this.persistent.delete(read); };
  }

  /** @internal Use the collector's strong edge traversal without moving or
   * freeing any object a caller still retains in the source heap. */
  imageLiveness() {
    if (this.constructing) throw Error('heap construction in progress');
    const { slots, owners: live } = this.mark(this.persistent, []);
    // Image predicates can outlive a slide. Snapshot identities, not slots.
    for (let i = 0; i < this.count; i++) if (slots[i]) live.add(this.arena[this.starts[i]]);
    return (w: Word) => live.has(w) || (!isHandle(w) && !this.metadata.has(w));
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

  /** @internal Host metadata needs an explicit image owner. */
  owners() { return this.metadata.keys(); }

  /** @internal Numeric payloads contain raw bits, not tagged references. */
  limbs(w: Word) {
    const { offset, length } = this.entry(w, 'integer');
    return Array.from(this.arena.subarray(offset + 1, offset + 1 + length), String);
  }
  /** @internal Preserve all limb boundaries without parsing a giant decimal integer. */
  fromLimbs(limbs: Word[]) {
    const top = limbs[limbs.length - 1];
    if (top === undefined || (limbs.length === 1 && BigInt.asIntN(63, top) === top) ||
        (limbs.length > 1 && top === limbs[limbs.length - 2] >> 63n))
      throw Error('invalid integer limbs in image');
    return this.make('integer', limbs);
  }

  /** @internal Both components already have their final identities. */
  fromParts(kind: 'ratio' | 'complex', a: Word, b: Word) {
    if (kind === 'ratio') {
      const n = this.integerValue(a), d = this.integerValue(b);
      const [p, q] = normalize(n, d);
      if (q <= 1n || n !== p || d !== q) throw Error('invalid ratio in image');
    } else {
      const real = (w: Word) => ['integer', 'fixnum', 'ratio', 'float'].includes(this.kind(w));
      const format = (w: Word) => this.kind(w) === 'float' ? this.floatFormat(w) : undefined;
      if (!real(a) || !real(b) || b === 0n || format(a) !== format(b)) throw Error('invalid complex in image');
    }
    return this.make(kind, [a, b]);
  }

  /** Membership only. Unreachable objects remain allocated until the next collection. */
  alive(w: Word): boolean { return this.count > 0 && this.buckets[this.bucket(w)] !== 0; }

  // Fibonacci hashing spreads adjacent and strided serials across the high
  // bits. Only the full handle in the object header establishes identity.
  // A zero bucket value denotes an empty slot. At least half the buckets are empty.
  private bucket(w: Word): number {
    const n64 = Number(w);
    const key = Number.isSafeInteger(n64)
      ? n64 ^ Math.floor(n64 / 0x100000000)
      : Number(BigInt.asUintN(32, w)) ^ Number(w >> 32n);
    const hash = Math.imul(key, 0x9e3779b9) >>> 0;
    const n = this.buckets.length;
    let i = Math.floor(hash * (n / 0x100000000));
    while (this.buckets[i] && this.arena[this.starts[this.buckets[i] - 1]] !== w)
      if (++i === n) i = 0;
    return i;
  }

  private rebuild() {
    for (let i = 0; i < this.count; i++) {
      const w = this.arena[this.starts[i]];
      this.buckets[this.bucket(w)] = i + 1;
    }
  }

  private slot(w: Word): number {
    if (w === this.lastWord) return this.lastSlot;
    const id = this.buckets[this.bucket(w)];
    if (!id) throw Error('unknown heap handle');
    this.lastWord = w;
    this.lastSlot = id - 1;
    return this.lastSlot;
  }

  private entry(w: Word, kind?: Kind): Entry {
    const slot = this.slot(w);
    const actual = kinds[this.types[slot]];
    if (kind && actual !== kind) throw Error('expected ' + kind);
    const offset = this.starts[slot];
    return { kind: actual, offset, length: this.starts[slot + 1] - offset - 1 };
  }

  private resize(capacity: number) {
    const count = this.count;
    const types = new Uint8Array(capacity), starts = new Float64Array(capacity + 1);
    types.set(this.types.subarray(0, count));
    starts.set(this.starts.subarray(0, count + 1));
    this.types = types;
    this.starts = starts;
    this.buckets = capacity <= 0xffffffff ? new Uint32Array(capacity * 2) : new Float64Array(capacity * 2);
    this.rebuild();
  }

  kind(w: Word): WordKind {
    if (BigInt.asIntN(64, w) !== w) throw Error('expected a signed i64 word');
    if (!(w & 1n)) return 'fixnum';
    if ((w & 3n) === 1n) return 'symbol';
    if ((w & 15n) !== 11n) return kinds[this.types[this.slot(w)]];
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
  makeString(length: number, character: Word): Word {
    return this.filled('string', length, character);
  }

  /** Fill after the budget check, without a host-sized temporary. A general
   * vector traces its initial value through allocation and every slot after. */
  filled(kind: 'vector' | 'string' | 'bit-vector' | 'octet-vector', length: number, initial: Word): Word {
    if (!Number.isInteger(length) || length < 0 || length >= storageLengthLimit)
      throw Error('invalid ' + kind + ' length');
    this.checkField(kind, 0, initial);
    return this.make(kind, { length, initial });
  }

  /** Same-kind leaves guarantee valid element words. Resolve both handles
   * here so no caller needs a physical arena offset, even across compaction. */
  copyStorage(from: Word, src: number, to: Word, dst: number, count: number): void {
    if (this.constructing) throw Error('heap construction in progress');
    const source = this.entry(from), target = this.entry(to);
    if (source.kind !== target.kind ||
        (source.kind !== 'vector' && source.kind !== 'string' && source.kind !== 'bit-vector' && source.kind !== 'octet-vector'))
      throw Error('expected matching array storage');
    if (!Number.isInteger(src) || !Number.isInteger(dst) || !Number.isInteger(count)
        || src < 0 || dst < 0 || count < 0 || src + count > source.length || dst + count > target.length)
      throw Error('storage range out of bounds');
    const start = source.offset + 1 + src;
    this.arena.copyWithin(target.offset + 1 + dst, start, start + count);
  }

  text(w: Word): string {
    const entry = this.entry(w, 'string');
    let s = '';
    for (let i = 0; i < entry.length; i++) s += this.characterValue(this.arena[entry.offset + 1 + i]);
    return s;
  }
  /** @internal Untag octets for a file or image, without exposing storage. */
  octets(word: Word): number[] {
    const { length, offset } = this.entry(word, 'octet-vector');
    return Array.from({ length }, (_, i) => Number(this.arena[offset + 1 + i] >> 1n));
  }
  /** @internal Restored values pass through the normal typed write path. */
  fromOctets(values: readonly number[]): Word {
    const word = this.filled('octet-vector', values.length, 0n);
    for (let i = 0; i < values.length; i++) this.set(word, i, BigInt(values[i]) << 1n);
    return word;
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
    const [a, b] = normalize(n, d);
    if (b === 1n) return this.integer(a);
    return this.scope(keep => this.make('ratio', [keep(this.integer(a)), this.integer(b)]));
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
    return this.float(roundTo(n, d, format).value, format);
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
    if (kind === 'octet-vector' && !isOctet(w)) throw Error('expected an octet');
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
    if (this.constructing) throw Error('heap construction in progress');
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

  private make(kind: Kind, fields: readonly Word[] | { length: number; initial: Word }): Word {
    if (this.constructing) throw Error('heap construction in progress');
    const size = fields.length + 1;
    const full = this.used + size > this.arena.length;
    const r = this.activeReservation;
    if (this.stress || full || (r && r.phase !== 'delivering' && this.used + size > r.limit)) {
      // The weak referent must survive construction, even though the resulting field won't mark it.
      const trace = layouts[kind].firstStrong !== undefined || kind === 'weak';
      this.compact(trace ? ('initial' in fields ? [fields.initial] : fields) : []);
    }
    const end = this.used + size;
    if (r) {
      if (r.phase === 'eligible' && this.used <= r.rearmAt) r.phase = 'armed';
      if (r.phase === 'armed' && end > r.limit) {
        // Publish no handle. Open the allowance before the machine sees
        // the refusal, so recovery itself cannot recursively signal it.
        r.phase = 'delivering';
        throw r.refusal;
      }
    }
    if (end > this.maxWords) throw Error('heap word limit exceeded');
    // If less than a live set is free after an allocation-triggered
    // collection, reserve another arena doubling. This amortizes tracing
    // over at least as many allocated words as we just traced, unless
    // the caller's budget prevents growth.
    const grow = full && this.used > this.arena.length - this.used && this.arena.length < this.maxWords;
    if (end > this.arena.length || grow) {
      const capacity = Math.min(this.maxWords, Math.max(end, this.arena.length * 2));
      const next = new BigInt64Array(capacity);
      next.set(this.arena.subarray(0, this.used));
      this.arena = next;
    }
    if (serial === lastSerial) throw Error('heap handle space exhausted');
    const slot = this.count;
    if (slot === this.types.length) this.resize(Math.min(this.maxWords, Math.max(1, slot * 2)));
    const w = (++serial << 4n) | tag(kind);
    this.arena[this.used] = w;
    if ('initial' in fields) this.arena.fill(fields.initial, this.used + 1, end);
    else this.arena.set(fields, this.used + 1);
    this.publish(w, kind, end);
    return w;
  }

  private publish(w: Word, kind: Kind, end: number) {
    this.types[this.count] = kindId[kind];
    this.starts[this.count + 1] = end;
    this.buckets[this.bucket(w)] = ++this.count;
    this.used = end;
    this.allocations++;
  }

  /** @internal A trusted synchronous generated leaf initializes consecutive
   * [handle, ...fields] records at the start of its private exchange frame.
   * It may use an earlier record as a field. Decline before the first effect
   * when construction would need a collection or a pressure decision. */
  construct(kind: 'pair' | 'cell', count: number, frame: BigInt64Array, invoke: (frame: BigInt64Array) => void) {
    if (this.constructing) throw Error('heap construction in progress');
    if ((kind !== 'pair' && kind !== 'cell') || !(frame instanceof BigInt64Array))
      throw Error('invalid heap construction window');
    const stride = kind === 'pair' ? 3 : 2;
    const words = count * stride;
    if (!Number.isSafeInteger(count) || count <= 0 || words > frame.length ||
        !(frame.buffer instanceof ArrayBuffer)) throw Error('invalid heap construction window');
    const r = this.activeReservation;
    if (this.stress || words > this.arena.length - this.used ||
        r && r.phase !== 'delivering' && (words > r.limit - this.used ||
          r.phase === 'eligible' && this.used <= r.rearmAt)) return;
    if (serial + BigInt(count) > lastSerial) return;
    const end = this.count + count;
    if (end > this.types.length) this.resize(Math.min(this.maxWords, Math.max(end, this.count * 2)));

    const first = ((serial + 1n) << 4n) | tag(kind);
    serial += BigInt(count);
    for (let i = 0; i < count; i++) frame[i * stride] = first + (BigInt(i) << 4n);
    this.constructing = true;
    try {
      if (invoke(frame) !== undefined) throw Error('expected synchronous heap construction');
    } finally { this.constructing = false; }

    // No partial publication. Every reference must already be meaningful in
    // the owning heap, or name an exact earlier header from this reservation.
    for (let i = 0; i < count; i++) {
      const at = i * stride;
      if (frame[at] !== first + (BigInt(i) << 4n)) throw Error('invalid heap construction header');
      for (let j = 1; j < stride; j++) {
        const w = frame[at + j];
        if (isHandle(w) && w >= first) {
          const index = Number((w - first) >> 4n);
          if (index >= i || frame[index * stride] !== w) throw Error('invalid heap construction edge');
        } else this.kind(w);
      }
    }
    this.arena.set(frame.subarray(0, words), this.used);
    for (let i = 0; i < words; i += stride) this.publish(frame[i], kind, this.used + stride);
    return frame[words - stride];
  }

  collect(): HeapStats {
    this.compact([]);
    return this.describe();
  }

  private mark(sources: Iterable<() => Iterable<Word>>, argumentsInFlight: readonly Word[]) {
    const roots = (visit: (word: Word) => void) => {
      for (const source of sources) for (const w of source()) {
        if (this.checking) this.kind(w);
        visit(w);
      }
      for (const w of argumentsInFlight) visit(w);
    };
    // The native queue stores both its cursor and each identity in u32.
    if (this.scan && this.buckets instanceof Uint32Array && this.count + this.metadata.size <= 0xffffffff) return this.scan({
      arena: this.arena, starts: this.starts.subarray(0, this.count + 1), types: this.types.subarray(0, this.count),
      buckets: this.buckets, strong, weakKind: kindId.weak, metadata: this.metadata,
      slot: w => this.slot(w), roots,
    });

    // Scratch belongs to one traversal. An interrupted provider leaves no
    // marks behind. A number names an arena slot, a bigint a host-only owner.
    const slots = new Uint8Array(this.count), owners = new Set<Word>();
    const queue: (number | Word)[] = [], weak: number[] = [];
    const mark = (w: Word) => {
      if (isHandle(w)) {
        const i = this.slot(w);
        if (!slots[i]) {
          slots[i] = 1;
          queue.push(i);
        }
      } else if (this.metadata.has(w) && !owners.has(w)) {
        owners.add(w);
        queue.push(w);
      }
    };
    roots(mark);

    // Preserve discovery order even across metadata-only paths.
    for (const item of queue) {
      if (this.metadata.size) {
        const w = typeof item === 'number' ? this.arena[this.starts[item]] : item;
        const side = this.metadata.get(w);
        if (side) {
          owners.add(w);
          for (const field of side.edges()) mark(field);
        }
      }
      if (typeof item !== 'number') continue;
      const kind = this.types[item];
      if (kind === kindId.weak) weak.push(this.starts[item] + 1);
      const first = strong[kind];
      if (first) {
        const end = this.starts[item + 1];
        for (let i = this.starts[item] + first; i < end; i++) mark(this.arena[i]);
      }
    }
    return { slots, owners, weak };
  }

  private compact(argumentsInFlight: readonly Word[]) {
    if (this.constructing) throw Error('heap construction in progress');
    if (this.checking) this.verifyArena();
    const { slots, owners, weak } = this.mark(this.sources, argumentsInFlight);
    // Resolve weak referents while the old slot numbers still apply.
    for (const at of weak) {
      const w = this.arena[at];
      if (isHandle(w) ? !slots[this.slot(w)] : this.metadata.has(w) && !owners.has(w))
        this.arena[at] = 1n;
    }
    this.lastWord = undefined;
    // Insertion order is allocation order. Sliding to a lower offset can't
    // overwrite any later object. Membership in live is now final.
    let write = 0, keep = 0;
    for (let i = 0; i < this.count; i++) {
      if (!slots[i]) continue;
      const offset = this.starts[i], length = this.starts[i + 1] - offset - 1;
      if (offset !== write) {
        this.arena.copyWithin(write, offset, offset + length + 1);
        this.moved += length + 1;
      }
      this.starts[keep] = write;
      this.types[keep++] = this.types[i];
      write += length + 1;
    }
    this.starts[keep] = write;
    // A growth doubles capacity. Return space below one quarter, leaving
    // room to double the live count before the next resize.
    const changed = this.count !== keep;
    this.count = keep;
    if (this.types.length > 4 * keep) this.resize(2 * keep);
    else if (changed) {
      this.buckets.fill(0);
      this.rebuild();
    }
    for (const [word, side] of this.metadata) if (!owners.has(word)) {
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
    for (let slot = 0; slot < this.count; slot++) {
      const w = this.arena[cursor];
      const { kind, length, offset } = this.entry(w);
      if (this.buckets[this.bucket(w)] !== slot + 1 || length < 0 || offset !== cursor || offset + length >= this.used || this.arena[offset] !== w || (w & 15n) !== tag(kind))
        throw Error('invalid heap header');
      this.checkLength(kind, length);
      for (let i = 0; i < length; i++) this.checkField(kind, i, this.arena[offset + 1 + i]);
      cursor += length + 1;
    }
    if (cursor !== this.used || this.used > this.arena.length || this.arena.length > this.maxWords)
      throw Error('invalid heap boundary');
  }
}
