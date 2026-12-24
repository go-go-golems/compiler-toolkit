// memory.ts — the engine's side of a program's memory: tables on their way in, texts and answers both ways, and the
// ledger as it looks at the moment.
import { ANSWERED, ASKED, CALL, DONE, ENTRY, H, KEPT, LINE, LIST, PASSED, QUEUED, SITE, TABLE, TEXTS, WAITS, encode, isNumber, record } from './layout.ts';
import type { ColumnData, Storage } from './layout.ts';
import type { Compiled } from './mid.ts';
import type { Table, Value } from './model.ts';
import type { RowType } from './rows.ts';
import { SCALARS } from './scalar.ts';

/** Tables as they will lie in memory. The rows of a table are arrays of values in the order of its columns. */
export function store(tables: Iterable<Table>, data: ReadonlyMap<string, readonly (readonly Value[])[]>): Storage {
  const textAt = new Map<string, number>(), columns = new Map<string, ColumnData>();
  let texts = new Uint8Array(1024), end = 0;
  const intern = (text: string): number => {
    let at = textAt.get(text);
    if (at !== undefined) return at;
    // a character takes at most three bytes for each unit of a JavaScript string
    const most = end + 4 + text.length * 3 + 8;
    if (most > texts.length) { const old = texts; texts = new Uint8Array(most * 2); texts.set(old); }
    const { written } = new TextEncoder().encodeInto(text, texts.subarray(end + 4));
    new DataView(texts.buffer).setInt32(end, written, true);
    textAt.set(text, (at = TEXTS + end));
    end = (end + 4 + written + 7) & ~7;
    return at;
  };
  for (const t of tables) {
    const rows = data.get(t.name)!;
    t.columns.forEach(({ name, type }, i) => {
      const cells = isNumber(type) ? new Float64Array(rows.length + 1) : new Int32Array(rows.length + 1);
      cells[0] = isNumber(type) ? NaN : type === 'boolean' ? -1 : 0;
      rows.forEach((row, k) => {
        const v = row[i];
        cells[k + 1] = v === null ? cells[0] : typeof v === 'string' ? intern(v) : Number(v);
      });
      columns.set(`${t.name}.${name}`, { type, data: cells });
    });
  }
  return { texts: texts.slice(0, end), textAt, columns };
}

export interface Exports {
  readonly memory: WebAssembly.Memory;
  step(fuel: number): number;
  reserve(bytes: number): number;
  next_call(): number;
  wanted(call: number): number;
  answered(call: number): void;
  forget(call: number): void;
}

/** What a row does at the moment. */
export interface Line {
  /** its number in the ledger */
  readonly no: number;
  /**
   * `asks`: waits for an answer. `stands`: waits for a seat. `turn`: waits until the rows before it are decided.
   * `passed`: waits until it is certain to be among the first. `ready`: can go on. `kept` and `out`: is done.
   */
  readonly state: 'asks' | 'stands' | 'turn' | 'passed' | 'ready' | 'kept' | 'out';
  /** the function it goes on with */
  readonly then: string;
  /** its last question */
  readonly call?: { readonly fn: string; readonly args: readonly Value[]; readonly answer?: Value };
}

/** One running program and its memory. */
export class Memory {
  readonly code: Compiled;
  readonly storage: Storage;
  readonly run: Exports;
  private view!: DataView;
  private bytes!: Uint8Array;
  /** where texts are that the program has not found in the tables */
  private readonly made = new Map<string, number>();

  /** `saved`: the memory of a run of the same program over the same tables, from the header on */
  constructor(code: Compiled, module: WebAssembly.Module, storage: Storage, saved?: Uint8Array) {
    this.code = code;
    this.storage = storage;
    const text: Record<string, (...args: number[]) => number> = {};
    for (const f of code.texts) {
      const { eval: evaluate } = SCALARS.get(f.what)!;
      text[f.name] = (...args) => this.word(f.gives, evaluate(args.map((x, i) => this.value(f.args[i], x)), f.gives));
    }
    text.join = (first, between) => {
      const all: string[] = [];
      for (let at = first; at; at = this.get(at)) all.push(this.text(this.get(at + 4)));
      return this.intern(all.join(this.text(between)));
    };
    this.run = new WebAssembly.Instance(module, { text }).exports as unknown as Exports;
    this.refresh();
    const { placement } = code;
    this.grow(placement.header + 0x10000);
    this.bytes.set(storage.texts, TEXTS);
    for (const [name, at] of placement.columns) {
      const { data } = storage.columns.get(name)!;
      this.bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), at);
    }
    for (const [text, at] of placement.literals) if (!storage.textAt.has(text)) this.writeText(at, text);
    if (saved) this.restore(saved);
    else this.set(this.header('heap'), code.runtime.heap);
  }
  /** Everything the program knows, as bytes. */
  save(): Uint8Array { return this.copy(this.code.placement.header, this.get(this.header('heap'))); }
  /** What those bytes are, the largest part first. */
  parts(): { readonly what: string; readonly count: number; readonly bytes: number }[] {
    const parts = this.code.lists.map(l => { const count = this.get(l.words + LIST.count); return { what: l.ledger ? 'lines of the ledger' : 'rows written down', count, bytes: count * l.size }; });
    const calls = { what: 'questions and answers', count: 0, bytes: 0 }, texts = { what: 'texts that were not in a table', count: 0, bytes: 0 };
    for (let c = this.get(this.header('calls') + TABLE.first); c; c = this.get(c + ENTRY.after)) {
      calls.count++;
      calls.bytes += record(this.code.slow[this.get(c + CALL.fn)].args, CALL.args).size;
    }
    for (let at = this.get(this.header('texts')); at; at = this.get(at)) {
      texts.count++;
      texts.bytes += (8 + this.get(at + 4) + 7) & ~7;
    }
    const all = [...parts, calls, texts].filter(p => p.count), rest = this.get(this.header('heap')) - this.code.placement.header - all.reduce((n, p) => n + p.bytes, 0);
    return [...all.sort((a, b) => b.bytes - a.bytes), { what: 'counters and hash tables', count: 1, bytes: rest }];
  }
  private restore(saved: Uint8Array): void {
    this.paste(this.code.placement.header, saved);
    for (let at = this.get(this.header('texts')); at; at = this.get(at)) this.made.set(this.text(at + 4), at + 4);
    // calls that were out are made again, in the order in which they were first wanted
    let last = 0;
    this.set(this.header('ask'), 0);
    for (let c = this.get(this.header('calls') + TABLE.first); c; c = this.get(c + ENTRY.after)) {
      const state = this.get(c + CALL.state);
      if (state !== ASKED && state !== QUEUED) continue;
      this.set(c + CALL.state, QUEUED);
      this.set(c + CALL.link, 0);
      this.set(last ? last + CALL.link : this.header('ask'), c);
      last = c;
    }
    this.set(this.header('askEnd'), last);
  }

  // ---------------------------------------------------------------- words, texts, values
  private refresh(): void {
    if (this.view?.buffer === this.run.memory.buffer) return;
    this.view = new DataView(this.run.memory.buffer);
    this.bytes = new Uint8Array(this.run.memory.buffer);
  }
  grow(bytes: number): void {
    const missing = Math.ceil((bytes - this.run.memory.buffer.byteLength) / 65536);
    if (missing > 0) this.run.memory.grow(missing);
    this.refresh();
  }
  header = (word: keyof typeof H): number => this.code.runtime.h[word];
  get(at: number): number { this.refresh(); return this.view.getInt32(at, true); }
  set(at: number, x: number): void { this.refresh(); this.view.setInt32(at, x, true); }
  getReal(at: number): number { this.refresh(); return this.view.getFloat64(at, true); }
  /** a copy of a part of memory */
  copy(from: number, to: number): Uint8Array { this.refresh(); return this.bytes.slice(from, to); }
  paste(at: number, bytes: Uint8Array): void { this.grow(at + bytes.length); this.bytes.set(bytes, at); }

  text(at: number): string {
    const n = this.get(at);
    return new TextDecoder().decode(this.bytes.subarray(at + 4, at + 4 + n));
  }
  private writeText(at: number, text: string): void {
    const bytes = encode(text);
    this.set(at, bytes.length);
    this.bytes.set(bytes, at + 4);
  }
  /** The address of a text. Equal texts have one address, and new ones are linked so that they are found again. */
  intern(text: string): number {
    const known = this.storage.textAt.get(text) ?? this.code.placement.literals.get(text) ?? this.made.get(text);
    if (known !== undefined) return known;
    const at = this.run.reserve((8 + encode(text).length + 7) & ~7);
    this.set(at, this.get(this.header('texts')));
    this.set(this.header('texts'), at);
    this.writeText(at + 4, text);
    this.made.set(text, at + 4);
    return at + 4;
  }
  value(type: RowType, x: number): Value {
    if (type === 'text') return x ? this.text(x) : null;
    if (type === 'boolean') return x < 0 ? null : x === 1;
    return Number.isNaN(x) ? null : x + 0;
  }
  /** a value as the program has it */
  private word(type: RowType, v: Value): number {
    return v === null ? (isNumber(type) ? NaN : type === 'boolean' ? -1 : 0) : typeof v === 'string' ? this.intern(v) : Number(v);
  }
  read(type: RowType, at: number): Value { return this.value(type, isNumber(type) ? this.getReal(at) : this.get(at)); }
  write(type: RowType, at: number, v: Value): void {
    const x = this.word(type, v);
    this.refresh();
    if (isNumber(type)) this.view.setFloat64(at, x, true);
    else this.view.setInt32(at, x, true);
  }

  // ---------------------------------------------------------------- calls and rows
  call(at: number): { readonly fn: string; readonly args: Value[] } {
    const f = this.code.slow[this.get(at + CALL.fn)], fields = record(f.args, CALL.args).at;
    return { fn: f.name, args: f.args.map((t, i) => this.read(t, at + fields[i])) };
  }
  answer(at: number, v: Value): void {
    this.write(this.code.slow[this.get(at + CALL.fn)].gives, at + CALL.value, v);
    this.run.answered(at);
  }
  /** The rows of the result that are complete, in order. */
  rows(): Value[][] {
    const out: Value[][] = [];
    for (let at = this.get(this.code.result.words + LIST.first); at; at = this.get(at)) if (this.isKept(at)) out.push(this.row(at));
    return out;
  }
  private isKept = (at: number): boolean => !this.code.result.ledger || (this.get(at + LINE.state) & KEPT) !== 0;
  private row = (at: number): Value[] => this.code.result.fields.map(f => this.read(f.type, at + f.at));
  /** Gives the rows of the result one by one. Nothing if the next one is not decided yet, or if there is none. */
  cursor(): { next(): Value[] | undefined } {
    const { words, ledger } = this.code.result;
    let last = 0;
    return {
      next: () => {
        for (;;) {
          const at = last ? this.get(last) : this.get(words + LIST.first);
          if (!at || (ledger && !(this.get(at + LINE.state) & DONE))) return;
          last = at;
          if (this.isKept(at)) return this.row(at);
        }
      },
    };
  }
  /** The ledger of the loop that runs, or that ran last. */
  lines(): Line[] {
    const ledger = this.get(this.header('ledger')), out: Line[] = [];
    if (!ledger) return out;
    for (let at = this.get(ledger + LIST.first); at; at = this.get(at)) {
      const state = this.get(at + LINE.state), site = this.code.sites[state & SITE], call = this.get(at + LINE.call);
      const answered = call !== 0 && this.get(call + CALL.state) === ANSWERED;
      out.push({
        no: out.length + 1, then: site.name,
        state: state & DONE ? (state & KEPT ? 'kept' : 'out') : state & WAITS ? 'turn' : state & PASSED ? 'passed' : site.stop === 'seat' ? 'stands' : answered ? 'ready' : 'asks',
        call: call ? { ...this.call(call), ...(answered ? { answer: this.read(this.code.slow[this.get(call + CALL.fn)].gives, call + CALL.value) } : {}) } : undefined,
      });
    }
    return out;
  }
}
