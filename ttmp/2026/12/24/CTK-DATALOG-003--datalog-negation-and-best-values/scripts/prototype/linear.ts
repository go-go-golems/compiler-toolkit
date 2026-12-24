// An open database over a module that `lower` has made (mid.ts).
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Editor } from './batch.ts';
import type { Insertions } from './batch.ts';
import { Constants, LEAST, MOST } from './constants.ts';
import { endless, PATIENCE } from './execute.ts';
import type { Changes, Snapshot } from './incremental.ts';
import type { Area, Lowered } from './mid.ts';
import type { Row } from './parser.ts';
import type { Fact } from './resolve.ts';

export interface LinearOptions {
  /** WebAssembly, or Mid's interpreter. */
  engine?: 'wasm' | 'mid';
  /** Passes to run on the module, none unless given. */
  plan?: MidPlan;
}
export interface LinearReport {
  readonly version: number;
  /** of all relations */
  readonly rows: number;
  /** of linear memory */
  readonly bytes: number;
  /** in generated code, for what the last batch implies */
  readonly ms: number;
  /** how often the last batch began again because a relation was full */
  readonly restarts: number;
  /** `dead`: rows that no longer hold, and still take room */
  readonly relations: readonly { readonly name: string; readonly rows: number; readonly dead: number; readonly room: number }[];
}

interface Instance { readonly memory: DataView; call(name: string, ...words: number[]): number }
/** The rows of a relation in one version: those from `base` to `end` that had no heir then. */
interface Extent { readonly base: number; readonly end: number; readonly size: number }

const word = (memory: DataView, base: number, k: number) => memory.getInt32(base + 4 * k, true);
/** The numbers of the valid rows. An heir that came later does not count. */
function* valid(memory: DataView, { heirs }: Area, { base, end }: Extent, from = base) {
  for (let r = from; r < end; r++) {
    const heir = heirs === undefined ? 0 : word(memory, heirs, r);
    if (heir === 0 || heir > end) yield r;
  }
}

/** So many dead rows are always allowed. More than this, and more than the valid ones, are left behind before the next batch. */
const SPARE = 2 ** 16;

/** A function that makes instances. The module is encoded once. */
function builder(lowered: Lowered, { engine = 'wasm', plan }: LinearOptions): () => Instance {
  const program = { ...lowered.program, ir: lowered.program.ir.clone() };
  plan?.run(program.ir, {} as never);
  if (engine === 'mid') {
    return () => {
      const vm = instantiate(program);
      return { memory: vm.mem0().dv, call: (name, ...words) => vm.invoke(name, words)[0] as number };
    };
  }
  const bytes = wasmBinary(program);
  return () => {
    const { exports } = instantiateWeb(bytes) as { exports: any };
    return { memory: new DataView(exports.memory.buffer), call: (name, ...words) => exports[name](...words) };
  };
}

export class LinearDatabase {
  readonly #options: LinearOptions;
  readonly #editor: Editor;
  readonly #constants: Constants;
  #lowered: Lowered;
  #build: () => Instance;
  #instance: Instance;
  // false while a batch runs, and after one that failed: then only the rows of the last version are good
  #clean = true;
  // where the rows of each relation were before the last batch, and where they are now, in the same instance
  #before: readonly Extent[];
  #now: readonly Extent[];
  #report: LinearReport;

  constructor(lowered: Lowered, options: LinearOptions = {}) {
    this.#options = options;
    this.#editor = new Editor(lowered.relations);
    this.#constants = new Constants(lowered.constants);
    this.#lowered = lowered;
    this.#build = builder(lowered, options);
    this.#instance = this.#build();
    this.#before = this.#now = lowered.relations.map(() => ({ base: 0, end: 0, size: 0 }));
    this.#report = this.#materialize(0, lowered.facts);
  }
  get report() { return this.#report; }
  relation(name: string): Snapshot {
    const { id } = this.#editor.lookup(name), extent = this.#now[id], area = this.#lowered.relations[id], { memory } = this.#instance;
    let rows: readonly Row[] | undefined;                            // rows stay where they are, so this can wait
    return Object.freeze({ name, size: extent.size, rows: () => rows ??= this.#read(memory, area, valid(memory, area, extent)) });
  }
  changes(name: string): Changes {
    const { id } = this.#editor.lookup(name), { memory } = this.#instance, area = this.#lowered.relations[id], before = this.#before[id], now = this.#now[id];
    const { heirs, arity, rows } = area, kept = new Set<number>(), removed: number[] = [];
    if (heirs !== undefined) for (const r of valid(memory, area, before)) {
      let s = r;
      for (let heir; (heir = word(memory, heirs, s)) && heir <= now.end;) s = heir - 1;
      const last = (r: number) => word(memory, rows, arity * r + arity - 1);
      if (s >= now.base && last(r) === last(s)) kept.add(s); else removed.push(r);
    }
    const added = [...valid(memory, area, now, Math.max(now.base, before.end))].filter(r => !kept.has(r));
    return Object.freeze({ added: this.#read(memory, area, added), removed: this.#read(memory, area, removed) });
  }
  /** SPARE, and another number in the measurements. */
  spare = SPARE;
  /** Record insertions, then derive what follows from them. During the callback, queries still see the version before it. */
  apply(edit: (batch: Insertions) => void): this {
    const facts: Fact[] = [];
    this.#editor.run(edit, (predicate, row, present) => {
      if (!present) throw Error(`cannot remove from ${predicate.name}: relations in linear memory only grow`);
      facts.push({ predicate, row });
    });
    this.#report = this.#materialize(this.#report.version + 1, facts);
    return this;
  }

  #read(memory: DataView, { arity, rows }: Area, numbers: Iterable<number>): readonly Row[] {
    return Object.freeze(Array.from(numbers, r => Object.freeze(Array.from({ length: arity }, (_, k) => this.#constants.value(word(memory, rows, arity * r + k))))));
  }
  /** A new instance with the valid rows of the last version, and nothing else. `begin` makes its indexes. */
  #restored(lowered: Lowered, build: () => Instance): Instance {
    const next = build(), bytes = ({ memory }: Instance, { rows }: Area, length: number) => new Uint8Array(memory.buffer, memory.byteOffset + rows, length);
    for (const area of lowered.relations) {
      const { base, end, size } = this.#now[area.id], old = this.#lowered.relations[area.id], width = 4 * area.arity;
      const from = bytes(this.#instance, old, width * end), to = bytes(next, area, width * size);
      if (end - base === size) to.set(from.subarray(width * base));
      else { let k = 0; for (const r of valid(this.#instance.memory, old, this.#now[area.id])) to.set(from.subarray(width * r, width * (r + 1)), width * k++); }
      next.call('restore ' + area.name, size);
    }
    return next;
  }
  /** Why the generated code has stopped, if a rule says so. The messages are those of the database (execute.ts). */
  #fault(lowered: Lowered, instance: Instance): Error | undefined {
    const code = instance.call('fault');
    if (!code) return;
    const { head: { predicate: { id, name, best } } } = lowered.rules[(code >> 1) - 1], value = this.#constants.value(instance.call('word'));
    // A sum that has grown without end says so, if it got too large before `update` has paused.
    if (code & 1) return this.#endless(lowered, instance, lowered.groups.findIndex(g => g.includes(id)) + 1) ?? Error(`${name}: a sum is too large for linear memory, which computes with integers from ${LEAST} to ${MOST}`);
    if (typeof value === 'bigint') return Error(`${name}: ${value} is too large for linear memory, which computes with integers from ${LEAST} to ${MOST}`);
    return Error(`${name}: ${best} needs integers, and ${typeof value === 'object' ? JSON.stringify(value.text) : value} is none`);
  }
  /** Follow the origins of a row of the last round. If its value was made from an earlier value of its own key, more rounds never end. */
  #endless(lowered: Lowered, { memory, call }: Instance, group: number): Error | undefined {
    const area = (address: number) => lowered.relations.find(a => address >= a.rows && address < a.rows + 4 * a.arity * a.room)!;
    for (const { name, rows, arity, origins } of lowered.groups[group - 1].map(id => lowered.relations[id])) {
      const size = call('size of ' + name), seen = new Map<string, number>(), line: { name: string; row: Row }[] = [];
      for (let at = size && origins ? rows + 4 * arity * (size - 1) : 0; at;) {
        const { name, arity, rows, origins } = area(at), r = (at - rows) / (4 * arity), row = this.#read(memory, area(at), [r])[0];
        const key = name + ' ' + Array.from({ length: arity - 1 }, (_, k) => word(memory, rows, arity * r + k)), first = seen.get(key);
        if (first !== undefined) return endless(area(at).best!, line.slice(first).reverse());
        seen.set(key, line.push({ name, row }) - 1);
        at = word(memory, origins!, r);
      }
    }
  }
  // The rows of the last version stay where they are until the batch is complete, whatever happens to the instance.
  #materialize(version: number, facts: readonly Fact[]): LinearReport {
    const batch = facts.map(({ predicate, row }) => ['insert ' + predicate.name, row.map(v => this.#constants.word(v))] as const);
    const stay = this.#clean && !this.#now.some(({ end, size }) => end - size > size + this.spare);
    let lowered = this.#lowered, build = this.#build, next = stay ? this.#instance : this.#restored(lowered, build), before = stay ? this.#now : packed(this.#now), restarts = 0, ms = 0;
    let endless: Error | undefined;
    this.#clean = false;
    for (;;) try {
      next.call('begin', version ? 0 : 1);
      for (const [insert, words] of batch) next.call(insert, ...words);
      const t = performance.now();
      for (let patience = PATIENCE, group; (group = next.call('update', patience)); patience *= 2) {
        endless = this.#endless(lowered, next, group);
        if (endless) throw endless;
      }
      ms = performance.now() - t;
      break;
    } catch (error) {
      const why = endless ?? this.#fault(lowered, next), full = lowered.relations.filter(r => next.call('size of ' + r.name) === r.room);
      if (why) throw why;
      if (!full.length) throw error;
      // Leave the dead rows behind. A relation also gets more room, unless that alone frees half of it.
      const more = full.filter(({ id, room }) => before[id].end === before[id].size || 2 * before[id].size > room);
      if (more.length) { lowered = lowered.resized(Object.fromEntries(more.map(r => [r.name, 2 * r.room]))); build = builder(lowered, this.#options); }
      next = this.#restored(lowered, build);
      before = packed(this.#now);
      restarts++;
    }
    this.#lowered = lowered;
    this.#build = build;
    this.#instance = next;
    this.#clean = true;
    this.#before = before;
    this.#now = lowered.relations.map(({ name, heirs }) => {
      const end = next.call('size of ' + name), base = heirs === undefined ? 0 : next.call('base of ' + name), replaced = heirs === undefined ? 0 : next.call('replaced of ' + name);
      return { base, end, size: end - base - replaced };
    });
    return Object.freeze({
      version, bytes: lowered.bytes, ms, restarts, rows: this.#now.reduce((sum, { size }) => sum + size, 0),
      relations: Object.freeze(lowered.relations.map(({ name, room }, id) => Object.freeze({ name, rows: this.#now[id].size, dead: this.#now[id].end - this.#now[id].size, room }))),
    });
  }
}
/** Where the rows are after `#restored`. */
const packed = (extents: readonly Extent[]) => extents.map(({ size }): Extent => ({ base: 0, end: size, size }));

export const open = (lowered: Lowered, options?: LinearOptions) => new LinearDatabase(lowered, options);
