import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import type { Restarts } from './restarts.ts';
import type { World } from './world.ts';

type Trace = ReturnType<Machine['framesAtStop']>;
type State = {
  restarts: Restarts;
  evaluate: (text: string) => Word[];
  report: () => string;
  keep: (word: Word) => Word;
};
export type Debugger = (stop: DebugStop) => void;

export class DebugFrame extends Documented {
  readonly id: string;
  private readonly frame: Trace[number];
  constructor(id: string, frame: Trace[number]) {
    super();
    this.id = id;
    this.frame = frame;
    this.doc({ summary: 'One suspended function, its call arguments and current lexical values.' });
  }
  describe() {
    const { args, locals, ...site } = this.frame;
    return { id: this.id, ...site, args: args.map(x => ({ ...x })), locals: locals.map(x => ({ ...x })) };
  }
}

export class DebugRestart extends Documented {
  readonly name: string;
  readonly id: string;
  private readonly state: () => State;
  private readonly restart: Word;
  constructor(id: string, name: string, restart: Word, state: () => State) {
    super();
    this.name = name;
    this.id = id;
    this.state = state;
    this.restart = restart;
    this.doc({ summary: 'Report or invoke one restart by identity while stopped.' });
  }
  describe() { return { id: this.id, name: this.name }; }
  report() { return this.state().restarts.report(this.restart); }
  private run(args?: Word[]) {
    const { restarts, keep } = this.state();
    return restarts.invoke(this.restart, args).map(keep);
  }
  invoke(...args: Word[]) { return this.run(args); }
  interactive() { return this.run(); }
}

/** A stop owns borrowed words only while its callback is active. Its detached
 * descriptions remain useful after unwinding, even after the session closes. */
export class DebugStop extends Documented {
  readonly type: string;
  private readonly state: () => State;
  private readonly trace: Collection<string, DebugFrame>;
  private readonly actions: Collection<string, DebugRestart>;

  constructor(type: string, trace: Trace, names: [string, Word][], state: () => State) {
    super();
    this.type = type;
    this.state = state;
    this.trace = new Collection('unknown frame', trace.map((f, i) => new DebugFrame(String(i), f)), f => f.id);
    this.actions = new Collection('unknown restart', names.map(([n, r], i) =>
      new DebugRestart(String(i), n, r, state)), r => r.id);
    this.doc({ summary: 'Inspect frames and applicable restarts or evaluate Lisp before unwinding.' });
  }
  describe() { return { type: this.type, frames: this.trace.describe(), restarts: this.actions.describe() }; }
  frames() { return this.trace; }
  restarts() { return this.actions; }
  report() { return this.state().report(); }
  evaluate(source: string) {
    const { evaluate, keep } = this.state();
    return evaluate(source).map(keep);
  }
}

export function stopAt(world: World, condition: Word, trace: Trace, callback: Debugger, access: Omit<State, 'keep'>) {
  world.heap.scope(keep => {
    const { restarts } = access;
    const names: [string, Word][] = [];
    for (const r of restarts.active(condition)) names.push([world.symbol(restarts.name(r)).name, keep(r)]);
    let live: State | undefined = { ...access, keep };
    const type = world.symbol(world.types.of(condition)).name;
    try {
      callback(new DebugStop(type, trace, names, () => {
        if (!live) throw Error('debugger stop has expired');
        return live;
      }));
    } finally { live = undefined; }
  });
}
