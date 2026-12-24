// An open database over a module that `lower` has made (mid.ts).
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Editor } from './batch.ts';
import type { Insertions } from './batch.ts';
import { Constants, tooLarge } from './constants.ts';
import type { Changes, Snapshot } from './incremental.ts';
import type { Area, Lowered } from './mid.ts';
import type { Row } from './parser.ts';
import { PATIENCE, endless } from './origins.ts';
import type { Origin } from './origins.ts';
import { noInteger } from './resolve.ts';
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
  /** `dead`: rows that do not hold any more, and still take room */
  readonly relations: readonly { readonly name: string; readonly rows: number; readonly dead: number; readonly room: number }[];
}

interface Instance {
  readonly lowered: Lowered;
  readonly memory: DataView;
  call(name: string, ...words: number[]): number;
  /** an empty one of the same module */
  again(): Instance;
}
/** The rows of a relation in one version: from `base` to `end`, without those that had an heir then. */
interface Extent { readonly base: number; readonly end: number; readonly size: number }

function start(lowered: Lowered, { engine = 'wasm', plan }: LinearOptions): Instance {
  const program = plan ? { ...lowered.program, ir: lowered.program.ir.clone() } : lowered.program;
  plan?.run(program.ir, {} as never);
  const bytes = engine === 'mid' ? undefined : wasmBinary(program);
  function again(): Instance {
    if (!bytes) {
      const vm = instantiate(program);
      return { lowered, again, memory: vm.mem0().dv, call: (name, ...words) => vm.invoke(name, words)[0] as number };
    }
    const { exports } = instantiateWeb(bytes) as { exports: any };
    return { lowered, again, memory: new DataView(exports.memory.buffer), call: (name, ...words) => exports[name](...words) };
  }
  return again();
}
const word = (memory: DataView, base: number, k: number) => memory.getInt32(base + 4 * k, true);
/** The numbers of the rows that belong to a version. An heir that came later does not count. */
function* valid(memory: DataView, { heirs }: Area, { base, end }: Extent, from = base): Generator<number> {
  for (let r = from; r < end; r++) {
    const heir = heirs === undefined ? 0 : word(memory, heirs, r);
    if (heir === 0 || heir > end) yield r;
  }
}
/** Before a batch, dead rows are left behind if there are more of them than of the others, and more than this. */
const SPARE = 2 ** 16;

export class LinearDatabase {
  readonly #options: LinearOptions;
  readonly #editor: Editor;
  readonly #constants: Constants;
  #instance: Instance;
  // false while a batch runs, and after one that failed: then only the rows of the last version are good
  #clean = true;
  // the rows of each relation before the last batch and after it, both in this instance
  #before: readonly Extent[];
  #now: readonly Extent[];
  #report: LinearReport;

  constructor(lowered: Lowered, options: LinearOptions = {}) {
    this.#options = options;
    this.#editor = new Editor(lowered.relations);
    this.#constants = new Constants(lowered.constants);
    this.#instance = start(lowered, options);
    this.#before = this.#now = lowered.relations.map(() => ({ base: 0, end: 0, size: 0 }));
    this.#report = this.#materialize(0, lowered.facts);
  }
  get report() { return this.#report; }
  relation(name: string): Snapshot {
    const { area, now, memory } = this.#area(name);
    let rows: readonly Row[] | undefined;                            // rows stay where they are, so this can wait
    return Object.freeze({ name, size: now.size, rows: () => rows ??= this.#read(memory, area, valid(memory, area, now)) });
  }
  changes(name: string): Changes {
    const { area, before, now, memory } = this.#area(name), { heirs, rows, arity } = area, kept = new Set<number>(), removed: number[] = [];
    // The last heir of a row has the same columns, but for a best value.
    const value = (r: number) => word(memory, rows, arity * r + arity - 1);
    if (heirs !== undefined) for (const r of valid(memory, area, before)) {
      let last = r;
      for (let heir; (heir = word(memory, heirs, last)) && heir <= now.end;) last = heir - 1;
      if (last >= now.base && value(last) === value(r)) kept.add(last); else removed.push(r);
    }
    const added = [...valid(memory, area, now, Math.max(now.base, before.end))].filter(r => !kept.has(r));
    return Object.freeze({ added: this.#read(memory, area, added), removed: this.#read(memory, area, removed) });
  }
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

  #area(name: string) {
    const { id } = this.#editor.lookup(name), { memory, lowered } = this.#instance;
    return { area: lowered.relations[id], before: this.#before[id], now: this.#now[id], memory };
  }
  #read(memory: DataView, { arity, rows }: Area, numbers: Iterable<number>): readonly Row[] {
    const row = (r: number) => Object.freeze(Array.from({ length: arity }, (_, k) => this.#constants.value(word(memory, rows, arity * r + k))));
    return Object.freeze(Array.from(numbers, row));
  }
  /** Copy the rows of the last version, and nothing else, into an empty instance. `begin` makes its indexes. */
  #restore(next: Instance): Instance {
    const { memory, lowered } = this.#instance, words = (memory: DataView, { rows, arity }: Area, count: number) => new Int32Array(memory.buffer, memory.byteOffset + rows, arity * count);
    for (const area of next.lowered.relations) {
      const { id, arity, name } = area, now = this.#now[id], from = words(memory, lowered.relations[id], now.end), to = words(next.memory, area, now.size);
      if (now.end - now.base === now.size) to.set(from.subarray(arity * now.base));
      else { let k = 0; for (const r of valid(memory, lowered.relations[id], now)) to.set(from.subarray(arity * r, arity * (r + 1)), arity * k++); }
      next.call('restore ' + name, now.size);
    }
    return next;
  }
  /** Has a rule failed, and why? The messages are those of the database, where both can fail. */
  #failure({ lowered: { relations }, call }: Instance): Error | undefined {
    const code = relations.some(r => r.best) ? call('fault') : 0;
    if (!code) return;
    const relation = relations[(code >> 1) - 1], value = this.#constants.value(call('word'));
    if (code & 1) return tooLarge(relation.name, 'a sum');
    return typeof value === 'bigint' ? tooLarge(relation.name, value) : noInteger(relation, value);
  }
  /** Look for an endless line behind the newest row of each relation whose values improve each other. */
  #endless({ lowered: { relations }, memory, call }: Instance): Error | undefined {
    const line = function* (this: LinearDatabase, at: number): Generator<Pick<Origin, 'predicate' | 'row'>> {
      while (at) {
        const area = relations.find(({ rows, arity, room }) => at >= rows && at < rows + 4 * arity * room)!, r = (at - area.rows) / (4 * area.arity);
        yield { predicate: area, row: this.#read(memory, area, [r])[0] };
        at = word(memory, area.origins!, r);
      }
    };
    for (const { name, rows, arity, origins } of relations) {
      const size = origins === undefined ? 0 : call('size of ' + name), error = size && endless(line.call(this, rows + 4 * arity * (size - 1)));
      if (error) return error;
    }
  }
  // The rows of the last version stay where they are until the batch is complete, whatever happens to the instance.
  #materialize(version: number, facts: readonly Fact[]): LinearReport {
    const batch = facts.map(({ predicate, row }) => ['insert ' + predicate.name, row.map(v => this.#constants.word(v))] as const);
    let next = this.#instance, before = this.#now, restarts = 0, ms = 0;
    const move = (empty: Instance) => { next = this.#restore(empty); before = this.#now.map(({ size }) => ({ base: 0, end: size, size })); };
    if (!this.#clean || this.#now.some(({ end, size }) => end - size > Math.max(size, SPARE))) move(next.again());
    this.#clean = false;
    for (;;) try {
      next.call('begin', version ? 0 : 1);
      for (const [insert, words] of batch) next.call(insert, ...words);
      const t = performance.now();
      for (let patience = PATIENCE; next.call('update', patience); patience *= 2) {
        const error = this.#endless(next);
        if (error) throw error;
      }
      ms = performance.now() - t;
      break;
    } catch (error) {
      const failure = this.#failure(next);                           // a sum may be too large because its line is endless
      if (failure) throw this.#endless(next) ?? failure;
      const { lowered } = next, full = lowered.relations.filter(r => next.call('size of ' + r.name) === r.room);
      if (!full.length) throw error;
      // Without its dead rows a relation may fit. If it had none, or few, it gets twice the room.
      const tight = full.filter(({ id, room }) => before[id].end === before[id].size || 2 * before[id].size > room);
      move(tight.length ? start(lowered.resized(Object.fromEntries(tight.map(r => [r.name, 2 * r.room]))), this.#options) : next.again());
      restarts++;
    }
    const { lowered: { relations, bytes } } = next;
    this.#instance = next;
    this.#clean = true;
    this.#before = before;
    this.#now = relations.map(({ name, heirs }) => {
      const end = next.call('size of ' + name);
      return heirs === undefined ? { base: 0, end, size: end } : { base: next.call('base of ' + name), end, size: next.call('valid of ' + name) };
    });
    return Object.freeze({
      version, bytes, ms, restarts, rows: this.#now.reduce((sum, { size }) => sum + size, 0),
      relations: Object.freeze(relations.map(({ name, room }, id) => Object.freeze({ name, rows: this.#now[id].size, dead: this.#now[id].end - this.#now[id].size, room }))),
    });
  }
}

export const open = (lowered: Lowered, options?: LinearOptions) => new LinearDatabase(lowered, options);
