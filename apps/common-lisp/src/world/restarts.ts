import { isString, text } from './array-text.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import type { Output } from './output.ts';
import { list, unpack } from './list.ts';
import type { World } from './world.ts';

const NAME = 1, FUNCTION = 2, REPORT = 3, INTERACTIVE = 4, TEST = 5;

/** The Lisp special contains a stack of groups, newest first. Each group is
 * in source order. Keep associations separate so one restart can participate
 * in several dynamically nested associations without mutating the restart. */
export class Restarts {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly groups: Word;
  private readonly associations: Word;
  private readonly output: Output;
  private readonly exits = new Map<Word, { invoke: () => never; report: () => string }>();

  constructor(world: World, machine: Machine, output: Output) {
    this.world = world;
    this.machine = machine;
    this.output = output;
    const { heap: h, nil } = world;
    this.groups = world.package('CTK').intern('*RESTARTS*');
    this.associations = world.package('CTK').intern('*ASSOCIATIONS*');
    for (const symbol of [this.groups, this.associations]) {
      world.symbol(symbol).special = true;
      machine.assign(symbol, nil);
    }
    machine.define('CTK:MAKE-RESTART', 5, fields => [this.make(fields)]);
    machine.define('RESTART-NAME', 1, ([r]) => [this.name(r)]);
    machine.define('COMPUTE-RESTARTS', [0, 1], ([c]) => [list(h, [...this.active(c)])]);
    machine.define('FIND-RESTART', [1, 2], ([key, c]) => [this.find(key, c)]);
    machine.define('INVOKE-RESTART', [1], ([key, ...args]) => this.invoke(this.find(key), args));
    machine.define('INVOKE-RESTART-INTERACTIVELY', 1, ([key]) => this.invoke(this.find(key)));
    for (const op of ['ABORT', 'CONTINUE', 'MUFFLE-WARNING', 'USE-VALUE', 'STORE-VALUE']) {
      const count = op.endsWith('-VALUE') ? 1 : 0;
      machine.define(op, [count, count + 1], args => {
        const restart = this.find(world.cl(op), args[count]);
        if (restart !== nil) this.invoke(restart, args.slice(0, count));
        if (op === 'ABORT' || op === 'MUFFLE-WARNING') fault('no transfer to ' + op, 'CONTROL-ERROR');
        return [nil];
      });
    }
  }

  private make(fields: Word[]) {
    return this.world.heap.allocate('record', [this.world.cl('RESTART'), ...fields]);
  }
  name(restart: Word) {
    const { world } = this;
    if (world.types.of(restart) !== world.cl('RESTART')) typeFault(world, restart, 'RESTART', 'expected a restart');
    return world.heap.get(restart, NAME);
  }
  report(restart: Word): string {
    const { world, machine, output } = this, h = world.heap;
    const exit = this.exits.get(restart);
    if (exit) return exit.report();
    const report = h.get(restart, REPORT);
    if (report === world.nil) return output.show(this.name(restart));
    if (isString(h, report)) return text(h, report);
    return output.capture(stream => { machine.call(report, [stream]); });
  }

  associate<T>(condition: Word, group: Word, body: () => T): T {
    const { machine, associations } = this, h = this.world.heap;
    const stack = h.cons(h.cons(condition, group), machine.value(associations));
    return machine.withBinding(associations, stack, body);
  }

  /** Host-offered restarts have exactly the dynamic lifetime of the operation.
   * Do not add a permanent host procedure for each WARN or CERROR. */
  offer(condition: Word, name: string, report: () => string, body: () => void) {
    const { machine, world, groups } = this, { heap: h, nil } = world;
    machine.withEscape(invoke => {
      const restart = this.make([world.cl(name), nil, nil, nil, nil]);
      const group = h.cons(restart, nil);
      const stack = h.cons(group, machine.value(groups));
      this.exits.set(restart, { invoke, report });
      try { machine.withBinding(groups, stack, () => this.associate(condition, group, body)); }
      finally { this.exits.delete(restart); }
    });
  }

  *active(condition = this.world.nil, key?: Word): IterableIterator<Word> {
    const { machine, world } = this, { heap: h, nil } = world;
    const associated = new Map<Word, boolean>();
    if (condition !== nil) {
      for (const pair of unpack(world, machine.value(this.associations))) {
        const match = h.get(pair, 0) === condition;
        for (const r of unpack(world, h.get(pair, 1))) associated.set(r, match || !!associated.get(r));
      }
    }
    for (const group of unpack(world, machine.value(this.groups))) {
      for (const r of unpack(world, group)) {
        if (key !== undefined && key !== r && (key === nil || key !== this.name(r))) continue;
        if (associated.get(r) === false) continue;
        const test = h.get(r, TEST);
        if (test !== nil && (machine.call(test, [condition])[0] ?? nil) === nil) continue;
        yield r;
      }
    }
  }
  private find(key: Word, condition = this.world.nil) {
    for (const restart of this.active(condition, key)) return restart;
    return this.world.nil;
  }
  /** With no argument packet request one from the interactive function. */
  invoke(restart: Word, args?: Word[]): Word[] {
    const { machine, world } = this, { heap: h, nil } = world;
    if (restart === nil) fault('no active restart', 'CONTROL-ERROR');
    const builtin = this.exits.get(restart);
    if (builtin) builtin.invoke();
    if (args === undefined) {
      const interactive = h.get(restart, INTERACTIVE);
      args = interactive === nil ? [] : unpack(world, machine.call(interactive, [])[0] ?? nil);
    }
    return machine.call(h.get(restart, FUNCTION), args);
  }
}
