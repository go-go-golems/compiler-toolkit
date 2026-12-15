import { Documented } from '@go-go-golems/compiler-toolkit';

/** One signed i64 in a running Lisp world. Heap handles are identities, never byte addresses. */
export type Word = bigint;
export type HeapOptions = { initialWords?: number; maxWords?: number; stress?: boolean; verify?: boolean };
export type HeapStats = {
  objects: number; usedWords: number; capacityWords: number; maxWords: number;
  allocations: number; collections: number; reclaimedWords: number; movedWords: number;
};
type Mutable = 'pair' | 'vector' | 'record' | 'closure' | 'cell' | 'weak';
type Kind = Mutable | 'string' | 'bit-vector';
export type WordKind = Kind | 'fixnum' | 'symbol' | 'character';
type Entry = { offset: number; kind: Kind; length: number };

// A live object occupies [handle, ...payload]. Only the suffix beginning at firstStrong is traced.
type Layout = { length?: number; firstStrong?: number };
const layouts: Record<Kind, Layout> = {
  pair: { length: 2, firstStrong: 0 }, cell: { length: 1, firstStrong: 0 },
  vector: { firstStrong: 0 }, record: { firstStrong: 0 }, closure: { firstStrong: 1 },
  weak: { length: 1 }, string: {}, 'bit-vector': {},
};
const tag = (kind: Kind) => kind === 'pair' ? 3n : kind === 'string' ? 7n : 15n;
const isHandle = (w: Word) => (w & 3n) === 3n && (w & 15n) !== 11n;
const scalar = (c: number) => c >= 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff);
let serial = 0n; // shared by heaps, so one world's object can't alias another world's

export class Heap extends Documented<HeapStats> {
  private arena: BigInt64Array;
  private readonly table = new Map<Word, Entry>();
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

  private checkLength(kind: Kind, length: number) {
    const layout = layouts[kind];
    if ((layout.length !== undefined && layout.length !== length) || length < (layout.firstStrong ?? 0))
      throw Error('invalid ' + kind + ' length');
  }
  private checkField(kind: Kind, index: number, w: Word) {
    const type = this.kind(w);
    if (kind === 'closure' && index === 0 && type !== 'fixnum') throw Error('expected a fixnum code identifier');
    if (kind === 'string' && type !== 'character') throw Error('expected a character');
    if (kind === 'bit-vector' && w !== 0n && w !== 2n) throw Error('expected a bit');
  }

  private index(entry: Entry, i: number): number {
    if (!Number.isInteger(i) || i < 0 || i >= entry.length) throw Error('field index out of bounds');
    return entry.offset + 1 + i;
  }
  length(w: Word): number { return this.entry(w).length; }
  get(w: Word, i: number): Word { return this.arena[this.index(this.entry(w), i)]; }
  set(w: Word, i: number, value: Word): this {
    const entry = this.entry(w);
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

  private make(kind: Kind, fields: readonly Word[]): Word {
    const size = fields.length + 1;
    if (this.stress || this.used + size > this.arena.length) {
      // The weak referent must survive construction, even though the resulting field won't mark it.
      this.compact(layouts[kind].firstStrong !== undefined || kind === 'weak' ? fields : []);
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
    this.arena.set(fields, this.used + 1);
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
    if (this.checking) this.verify();
    const live = new Set<Word>();
    const mark = (w: Word) => {
      if (isHandle(w)) live.add(w);
    };
    for (const source of this.sources) for (const w of source()) mark(w);
    for (const w of argumentsInFlight) mark(w);

    // Set iteration visits handles appended during the scan, each exactly once.
    for (const w of live) {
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
        if (isHandle(target) && !live.has(target)) this.arena[offset + 1] = 1n;
      }
      if (offset !== write) {
        this.arena.copyWithin(write, offset, offset + length + 1);
        entry.offset = write;
        this.moved += length + 1;
      }
      write += length + 1;
    }
    this.reclaimed += this.used - write;
    this.used = write;
    this.collections++;
    if (this.checking) this.verify();
  }

  verify(): void {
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
