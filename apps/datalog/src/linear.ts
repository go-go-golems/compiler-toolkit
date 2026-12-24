// An open database over a module that `lower` has made (mid.ts).
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Editor } from './batch.ts';
import type { Batch } from './batch.ts';
import { Constants, tooLarge } from './constants.ts';
import type { Changes, Snapshot } from './incremental.ts';
import { MODES, STATE } from './mid.ts';
import { ROW } from './repair.ts';
import type { Area, Lowered } from './mid.ts';
import type { Mode, Repair } from './execute.ts';
import type { Row } from './parser.ts';
import { PATIENCE, endless } from './origins.ts';
import type { Origin } from './origins.ts';
import { noInteger } from './resolve.ts';

export interface LinearOptions {
  /** WebAssembly, or Mid's interpreter. */
  engine?: 'wasm' | 'mid';
  /** Passes to run on the module, none unless given. */
  plan?: MidPlan;
  /** When to give up taking rows out one by one, as a share of computing the group again. See `Options` of the other database. */
  repair?: number;
}
export interface LinearReport {
  readonly version: number;
  /** of all relations */
  readonly rows: number;
  /** of linear memory */
  readonly bytes: number;
  /** In generated code, for what the last batch implies. At the first removal also for the version before it, once more. */
  readonly ms: number;
  /** how often the last batch began again because a relation was full */
  readonly restarts: number;
  /** `dead`: rows that do not hold any more, and still take room */
  readonly relations: readonly { readonly name: string; readonly rows: number; readonly dead: number; readonly room: number }[];
  /** What was done for each group, in a module that can take rows out one by one. The first removal makes one. */
  readonly groups?: readonly LinearWork[];
}
export interface LinearWork { readonly predicates: readonly string[]; readonly mode: Mode | 'none'; readonly repair?: Repair }

interface Instance {
  readonly lowered: Lowered;
  readonly memory: DataView;
  call(name: string, ...words: number[]): number;
  /** an empty one of the same module */
  again(): Instance;
}
/** The rows of a relation in one version: from `base` to `end`, without those that were dead then. */
interface Extent { readonly base: number; readonly end: number; readonly size: number }
/** The last version, or another one on the way to it. */
interface Version {
  readonly instance: Instance;
  /** The rows of each relation before the last batch and after it, both in this instance. */
  readonly before: readonly Extent[];
  readonly now: readonly Extent[];
  /** For each group, how many matches it has, and how many rounds it has seen. */
  readonly kept: readonly (readonly [matches: number, clock: number])[];
  /** False from the moment when a batch begins in the instance. If the batch fails, only the rows of this version are good. */
  clean: boolean;
}
type Told = readonly [name: string, row: Row, number: number];
interface Edit { readonly id: number; readonly words: readonly number[]; readonly present: boolean }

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
/** Does the row belong to the version that ends there? */
const lives = (memory: DataView, { fates }: Area, r: number, end: number) => fates === undefined || word(memory, fates, r) - 1 >>> 0 >= end;
/** The numbers of the rows that belong to a version. */
function* valid(memory: DataView, area: Area, { base, end }: Extent, from = base): Generator<number> {
  for (let r = from; r < end; r++) if (lives(memory, area, r, end)) yield r;
}
/** Before a batch, dead rows are left behind if there are more of them than of the others, and more than this. */
const SPARE = 2 ** 16;

export class LinearDatabase {
  readonly #options: LinearOptions;
  /** as `update` wants it: in 1024ths, and -1 for never */
  readonly #share: number;
  readonly #editor: Editor;
  readonly #constants: Constants;
  #version: Version;
  #report: LinearReport;

  constructor(lowered: Lowered, options: LinearOptions = {}) {
    const { repair = .6 } = options;
    this.#options = options;
    this.#share = repair > 2 ** 20 ? -1 : Math.ceil(1024 * repair);
    this.#editor = new Editor(lowered.relations);
    this.#constants = new Constants(lowered.constants);
    const facts = lowered.facts.map(({ predicate: { id }, row }) => ({ id, words: this.#words(row), present: true }));
    [this.#version, this.#report] = this.#materialize(this.#empty(lowered), 0, facts);
  }
  get report() { return this.#report; }
  /** What a repair relies on: the number of matches of each group, the height of each row in a recursive one, and the matches in each sum. For tests. */
  get past(): readonly { readonly matches: number; readonly heights: readonly Told[]; readonly sums: readonly Told[] }[] {
    const { instance: { lowered: { groups = [], relations }, memory }, now, kept } = this.#version;
    const told = (names: readonly string[], number: (area: Area, r: number) => number) => names.flatMap(name => {
      const area = relations.find(r => r.name === name)!, rows = [...valid(memory, area, now[area.id])];
      return this.#read(memory, area, rows).map((row, k) => [name, row, number(area, rows[k])] as const);
    });
    return groups.map(({ predicates }, g) => ({
      matches: kept[g][0],
      heights: told(predicates, ({ ranks }, r) => ranks === undefined ? r + 1 : word(memory, ranks, r)),
      sums: told(predicates.filter(name => relations.some(r => r.name === name && r.numbers !== undefined)), ({ numbers }, r) => Number(memory.getBigInt64(numbers! + 8 * r, true))),
    }));
  }
  relation(name: string): Snapshot {
    const { area, now, memory } = this.#area(name);
    let rows: readonly Row[] | undefined;                            // rows stay where they are, so this can wait
    return Object.freeze({ name, size: now.size, rows: () => rows ??= this.#read(memory, area, valid(memory, area, now)) });
  }
  changes(name: string): Changes {
    const { area, before, now, memory } = this.#area(name), { links, rows, arity, aggregate } = area, again = new Set<number>();
    const same = (r: number, s: number) => !aggregate || word(memory, rows, arity * r + arity - 1) === word(memory, rows, arity * s + arity - 1);
    const added = [...valid(memory, area, now, Math.max(now.base, before.end))].filter(r => {
      const old = links === undefined ? -1 : word(memory, links, r) - 1;
      if (old < before.base || !lives(memory, area, old, before.end) || !same(r, old)) return true;
      again.add(old);
      return false;
    });
    const removed = area.fates === undefined ? [] : [...valid(memory, area, before)].filter(r => !again.has(r) && !(r >= now.base && lives(memory, area, r, now.end)));
    return Object.freeze({ added: this.#read(memory, area, added), removed: this.#read(memory, area, removed) });
  }
  /** Record the last edit of each fact, then derive what follows. During the callback, queries still see the version before it. */
  apply(edit: (batch: Batch) => void): this {
    const all: Edit[] = [];
    this.#editor.run(edit, ({ id }, row, present) => { all.push({ id, words: this.#words(row), present }); });
    let from = this.#version, edits: readonly Edit[] = all, ms = 0;
    if (all.some(e => !e.present)) {
      const last = new Map(all.map(e => [e.id + ':' + e.words, e]));
      edits = [...last.values()];
      if (!from.instance.lowered.groups) {
        const facts = from.instance.lowered.relations.filter(r => r.input).flatMap(area => this.#rows(from, area).map(words => ({ id: area.id, words, present: true })));
        [from, { ms }] = this.#materialize(this.#empty(from.instance.lowered.repairing()), 0, facts);
      }
    }
    const [version, report] = this.#materialize(from, this.#report.version + 1, edits);
    this.#version = version;
    this.#report = ms ? Object.freeze({ ...report, ms: report.ms + ms }) : report;
    return this;
  }

  #words(row: Row): readonly number[] { return row.map(v => this.#constants.word(v)); }
  #empty(lowered: Lowered): Version {
    const none = lowered.relations.map(() => ({ base: 0, end: 0, size: 0 }));
    return { instance: start(lowered, this.#options), before: none, now: none, kept: lowered.groups?.map(() => [0, 0] as const) ?? [], clean: true };
  }
  #area(name: string) {
    const { id } = this.#editor.lookup(name), { instance: { memory, lowered }, before, now } = this.#version;
    return { area: lowered.relations[id], before: before[id], now: now[id], memory };
  }
  #rows({ instance: { memory }, now }: Version, area: Area): readonly (readonly number[])[] {
    const { id, rows, arity } = area;
    return Array.from(valid(memory, area, now[id]), r => Array.from({ length: arity }, (_, k) => word(memory, rows, arity * r + k)));
  }
  #read(memory: DataView, { arity, rows }: Area, numbers: Iterable<number>): readonly Row[] {
    const row = (r: number) => Object.freeze(Array.from({ length: arity }, (_, k) => this.#constants.value(word(memory, rows, arity * r + k))));
    return Object.freeze(Array.from(numbers, row));
  }
  /** Copy the rows of a version, and what the module keeps for each group, into an empty instance. `begin` makes its indexes. */
  #restore({ instance: { memory, lowered }, now, kept }: Version, next: Instance): Instance {
    const words = (memory: DataView, at: number, count: number) => new Int32Array(memory.buffer, memory.byteOffset + at, count);
    for (const area of next.lowered.relations) {
      const { id, name } = area, old = lowered.relations[id], { base, end, size } = now[id], rows = end - base === size ? undefined : [...valid(memory, old, now[id])];
      const copy = (from: number, to: number, width: number) => {
        const source = words(memory, from, width * end), target = words(next.memory, to, width * size);
        if (rows) rows.forEach((r, k) => target.set(source.subarray(width * r, width * (r + 1)), width * k)); else target.set(source.subarray(width * base));
      };
      copy(old.rows, area.rows, area.arity);
      next.call('restore ' + name, size);
      if (area.ranks !== undefined) copy(old.ranks!, area.ranks, 1);
      if (area.numbers !== undefined) copy(old.numbers!, area.numbers, 2);
    }
    next.lowered.groups?.forEach(({ at }, g) => words(next.memory, at, 2).set(kept[g]));
    return next;
  }
  /** Has a rule failed, and why? The messages are those of the database, where both can fail. */
  #failure({ lowered: { relations }, call }: Instance): Error | undefined {
    const code = relations.some(r => r.aggregate) ? call('fault') : 0;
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
  // The rows of the version `from` stay where they are until the batch is complete, whatever happens to its instance.
  #materialize(from: Version, version: number, edits: readonly Edit[]): [Version, LinearReport] {
    let next = from.instance, before = from.now, restarts = 0, ms = 0;
    const { now: old, clean } = from, batch = edits.map(({ id, words, present }) => [(present ? 'insert ' : 'remove ') + next.lowered.relations[id].name, words] as const);
    const move = (empty: Instance) => { next = this.#restore(from, empty); before = old.map(({ size }) => ({ base: 0, end: size, size })); };
    if (!clean || old.some(({ end, size }) => end - size > Math.max(size, SPARE))) move(next.again());
    from.clean = false;
    for (;;) try {
      next.call('begin', version ? 0 : 1);
      for (const [edit, words] of batch) next.call(edit, ...words);
      const t = performance.now();
      for (let patience = PATIENCE; next.call('update', patience, this.#share); patience *= 2) {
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
    const { lowered: { relations, bytes, groups }, memory } = next, told = (at: number, what: typeof STATE[number]) => memory.getUint32(at + 4 * STATE.indexOf(what), true);
    const now = relations.map(({ name, fates }) => {
      const end = next.call('size of ' + name);
      return fates === undefined ? { base: 0, end, size: end } : { base: next.call('base of ' + name), end, size: next.call('valid of ' + name) };
    });
    const work = groups?.map(({ predicates, at }): LinearWork => {
      const mode = MODES[told(at, 'mode')], tried = mode === 'repair' || mode === 'gave up';
      const [matches, doubts, gone, spent] = (['lost', 'doubts', 'out', 'spent'] as const).map(what => told(at, what)), searches = doubts + gone, done = mode === 'repair';
      return Object.freeze({
        predicates, mode: mode === 'gave up' ? 'rebuild' : !version && mode !== 'none' ? 'initial' : mode,
        ...tried ? { repair: Object.freeze({ matches, searches, searched: spent - ROW * (searches + gone), out: done ? gone : 0, back: done ? told(at, 'back') : 0 }) } : {},
      });
    });
    const report = Object.freeze({
      version, bytes, ms, restarts, rows: now.reduce((sum, { size }) => sum + size, 0),
      relations: Object.freeze(relations.map(({ name, room }, id) => Object.freeze({ name, rows: now[id].size, dead: now[id].end - now[id].size, room }))),
      ...work ? { groups: Object.freeze(work) } : {},
    });
    return [{ instance: next, before, now, kept: groups?.map(({ at }) => [told(at, 'matches'), told(at, 'clock')] as const) ?? [], clean: true }, report];
  }
}

export const open = (lowered: Lowered, options?: LinearOptions) => new LinearDatabase(lowered, options);
