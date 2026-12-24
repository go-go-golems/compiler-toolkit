// An open database over a module that `lower` has made (mid.ts).
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { Editor } from './batch.ts';
import type { Insertions } from './batch.ts';
import { Constants } from './constants.ts';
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
  readonly relations: readonly { readonly name: string; readonly rows: number; readonly added: number; readonly room: number }[];
}

interface Instance { readonly memory: DataView; call(name: string, ...words: number[]): number }

function start(lowered: Lowered, { engine = 'wasm', plan }: LinearOptions): Instance {
  const program = { ...lowered.program, ir: lowered.program.ir.clone() };
  plan?.run(program.ir, {} as never);
  if (engine === 'mid') {
    const vm = instantiate(program);
    return { memory: vm.mem0().dv, call: (name, ...words) => vm.invoke(name, words)[0] as number };
  }
  const { exports } = instantiateWeb(wasmBinary(program)) as { exports: any };
  return { memory: new DataView(exports.memory.buffer), call: (name, ...words) => exports[name](...words) };
}

export class LinearDatabase {
  readonly #options: LinearOptions;
  readonly #editor: Editor;
  readonly #constants: Constants;
  #lowered: Lowered;
  #instance: Instance;
  // the rows of each relation before the last batch and after it
  #before: readonly number[];
  #sizes: readonly number[];
  #report: LinearReport;

  constructor(lowered: Lowered, options: LinearOptions = {}) {
    this.#options = options;
    this.#editor = new Editor(lowered.relations);
    this.#constants = new Constants(lowered.constants);
    this.#lowered = lowered;
    this.#instance = start(lowered, options);
    this.#before = this.#sizes = lowered.relations.map(() => 0);
    this.#report = this.#materialize(0, lowered.facts);
  }
  get report() { return this.#report; }
  relation(name: string): Snapshot {
    const { id } = this.#editor.lookup(name), size = this.#sizes[id], area = this.#lowered.relations[id], { memory } = this.#instance;
    let rows: readonly Row[] | undefined;                            // rows are only added, so these stay what they are
    return Object.freeze({ name, size, rows: () => rows ??= this.#read(memory, area, 0, size) });
  }
  changes(name: string): Changes {
    const { id } = this.#editor.lookup(name);
    return Object.freeze({ added: this.#read(this.#instance.memory, this.#lowered.relations[id], this.#before[id], this.#sizes[id]), removed: Object.freeze([]) });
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

  #read(memory: DataView, { arity, rows }: Area, from: number, to: number): readonly Row[] {
    return Object.freeze(Array.from({ length: to - from }, (_, r) => Object.freeze(
      Array.from({ length: arity }, (_, k) => this.#constants.value(memory.getInt32(rows + 4 * (arity * (from + r) + k), true))))));
  }
  #materialize(version: number, facts: readonly Fact[]): LinearReport {
    const { call } = this.#instance, { relations, bytes } = this.#lowered;
    call('begin');
    for (const { predicate, row } of facts) call('insert ' + predicate.name, ...row.map(v => this.#constants.word(v)));
    const t = performance.now();
    call('update');
    const ms = performance.now() - t;
    this.#before = this.#sizes;
    this.#sizes = relations.map(r => call('size of ' + r.name));
    return Object.freeze({
      version, bytes, ms, rows: this.#sizes.reduce((sum, n) => sum + n, 0),
      relations: Object.freeze(relations.map(({ name, room }, id) => Object.freeze({ name, rows: this.#sizes[id], added: this.#sizes[id] - this.#before[id], room }))),
    });
  }
}

export const open = (lowered: Lowered, options?: LinearOptions) => new LinearDatabase(lowered, options);
