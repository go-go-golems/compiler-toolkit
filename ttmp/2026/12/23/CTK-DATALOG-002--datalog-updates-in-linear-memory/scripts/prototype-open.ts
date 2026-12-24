// The host's half of the prototype: an open database over the generated module, as the design guide describes it.
import type { Value } from '@go-go-golems/ctk-datalog';
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { start } from './prototype.ts';
import type { Lowered } from './prototype.ts';
import { now } from './workloads.ts';

type Instance = ReturnType<typeof start>;
export type Fact = readonly [name: string, ...row: Value[]];
export class LinearDatabase {
  #lowered: Lowered; #instance: Instance; #before: number[]; #size: number[];
  readonly #options: { engine?: string; plan?: MidPlan };
  readonly log: string[] = [];
  ms = 0;
  constructor(lowered: Lowered, options: { engine?: string; plan?: MidPlan } = {}) {
    this.#lowered = lowered; this.#options = options;
    this.#instance = start(lowered, options);
    this.#before = this.#size = lowered.names.map(() => 0);
    this.#run(lowered.facts);
  }
  insert(...facts: Fact[]) { this.#run(facts.map(([name, ...row]) => ({ name, row: row.map(this.#lowered.number) }))); return this; }
  size(name: string) { return this.#size[this.#lowered.names.indexOf(name)]; }
  layout() { return this.#lowered.tables.map(t => [this.#lowered.names[t.id], t.room, t.rows] as const); }
  room(name: string) { return this.#lowered.room[name]; }
  rows(name: string) { return this.#lowered.rows(this.#instance.memory(), name, this.size(name)); }
  added(name: string) { return this.rows(name).slice(this.#before[this.#lowered.names.indexOf(name)]); }
  #sizes() { return this.#lowered.names.map(name => this.#instance.call('size of ' + name)); }
  #run(facts: readonly { name: string; row: number[] }[]) {
    for (;;) {
      const { call } = this.#instance;
      try {
        call('begin');
        for (const { name, row } of facts) call('insert ' + name, ...row);
        const t = now(); call('update'); this.ms = now() - t;
        break;
      } catch (e) {
        const n = this.#sizes(), { names, room } = this.#lowered, full = names.filter((name, id) => n[id] === room[name]);
        if (!full.length) throw e;
        this.#grow(full);
      }
    }
    this.#before = this.#size;
    this.#size = this.#sizes();
  }
  /** a new instance with twice the room for these relations, and with the rows of the last complete version */
  #grow(full: readonly string[]) {
    const t0 = now(), old = this.#instance.memory(), from = this.#lowered, { room } = from;
    this.#lowered = from.resized({ ...room, ...Object.fromEntries(full.map(name => [name, 2 * room[name]])) });
    const t1 = now(), next = start(this.#lowered, this.#options), t2 = now();
    let copied = 0;
    const bytes = (view: DataView, at: number, length: number) => new Uint8Array(view.buffer, at, length);
    from.tables.forEach(({ rows, arity, id }) => {
      const length = 4 * arity * this.#size[id];
      bytes(next.memory(), this.#lowered.tables[id].rows, length).set(bytes(old, rows, length));
      next.call('restore ' + from.names[id], this.#size[id]);
      copied += this.#size[id];
    });
    this.#instance = next;
    this.log.push(`${full.map(name => `${name} ${room[name]} -> ${2 * room[name]}`).join(', ')}: lower ${(t1 - t0).toFixed(1)} ms, build ${(t2 - t1).toFixed(1)} ms, copy ${copied} rows ${(now() - t2).toFixed(1)} ms`);
  }
}
