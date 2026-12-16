import { Documented } from '@go-go-golems/compiler-toolkit';
import { clocks, delay, machineType, softwareType } from '../host.ts';
import { type Clock, installCalendar } from './calendar.ts';
import { fault } from './faults.ts';
import { HostCalls, type HostFunction } from './host-call.ts';
import type { Word } from './heap.ts';
import { checked, type Arity } from './primitives.ts';
import { unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { spelling } from './package-macros.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

const defaults = {
  'MACHINE-TYPE': machineType, 'MACHINE-INSTANCE': undefined, 'MACHINE-VERSION': undefined,
  'SOFTWARE-TYPE': softwareType, 'SOFTWARE-VERSION': undefined,
  'LONG-SITE-NAME': undefined, 'SHORT-SITE-NAME': undefined,
};
export type HostField = keyof typeof defaults;
export type ModulePaths = (name: string) => string | readonly string[] | undefined;
type Identity = Record<HostField, string | undefined>;
type Settings = { identity: Identity; moduleLookup: boolean; dribble: boolean } & ReturnType<HostCalls['describe']>;

/** Per-session capabilities. Only execution reads provider callbacks. */
export class Platform extends Documented<Settings> {
  declare private readonly calls: HostCalls;
  declare private readonly streams: Streams;
  declare private readonly world: World;
  private transcript?: { file: Word; release: () => void };
  declare private readonly machine: Machine;
  private readonly identity: Identity = { ...defaults };
  private locate?: ModulePaths;
  private readonly times = { ...clocks };
  private sleep = delay;

  constructor(io: Streams, loadModule?: (name: string) => boolean) {
    super();
    const { world: w, machine: m } = io;
    this.calls = new HostCalls(w, m);
    this.streams = io;
    this.world = w;
    this.machine = m;
    const { heap: h, nil } = w;
    this.doc({ summary: 'Set host identity, clock and module providers, and install named host operations.' });
    m.define('LISP-IMPLEMENTATION-TYPE', 0, () => [h.string('CTK')]);
    m.define('LISP-IMPLEMENTATION-VERSION', 0, () => [h.string('0.1.0')]);
    for (const name of Object.keys(defaults) as HostField[]) {
      m.define(name, 0, () => {
        const value = this.identity[name];
        return [value === undefined ? nil : h.string(value)];
      });
    }

    installCalendar(w, m, kind => this.times[kind](), us => this.sleep(us));
    m.define('DRIBBLE', [0, 1], ([path]) => {
      this.stopTranscript();
      if (path !== undefined) {
        const [file] = m.call(w.cl('OPEN'), [path, w.keyword('DIRECTION'), w.keyword('OUTPUT'),
          w.keyword('IF-EXISTS'), w.keyword('APPEND'), w.keyword('IF-DOES-NOT-EXIST'), w.keyword('CREATE')]);
        this.transcript = { file, release: h.roots(() => [file]) };
        io.record = text => io.write(file, text);
      }
      return [nil];
    });
    const modules = w.cl('*MODULES*');
    w.symbol(modules).special = true;
    if (!m.bound(modules)) m.assign(modules, nil);
    const provided = (key: string) => unpack(w, m.value(modules)).some(x => spelling(w, x) === key);
    m.define('PROVIDE', 1, ([x]) => {
      const key = spelling(w, x);
      if (!provided(key)) m.assign(modules, h.cons(h.string(key), m.value(modules)));
      return [nil];
    });
    m.define('REQUIRE', [1, 2], ([x, paths = nil]) => {
      const key = spelling(w, x);
      if (provided(key)) return [nil];
      if (paths === nil) {
        if (loadModule?.(key)) return [nil];
        const located = this.locate?.(key);
        if (!located?.length) fault('no module paths for ' + key, 'ERROR');
        for (const path of typeof located === 'string' ? [located] : located)
          m.call(w.cl('LOAD'), [h.string(path)]);
      } else {
        const files = h.kind(paths) === 'pair' ? unpack(w, paths) : [paths];
        // A previous LOAD may alter the list originally passed to REQUIRE.
        const release = h.roots(() => files);
        try { for (const file of files) m.call(w.cl('LOAD'), [file]); }
        finally { release(); }
      }
      return [nil];
    });
  }

  /** Record an interaction outside the Lisp stream system, e.g. a REPL input line. */
  record(text: string) { this.streams.record?.(text); }

  private stopTranscript() {
    if (!this.transcript) return;
    const { file, release } = this.transcript;
    this.streams.record = this.transcript = undefined;
    try { this.streams.close(file); }
    finally { release(); }
  }

  /** Run disposers deferred by heap collection. */
  reap() { this.calls.reap(); }

  assertIdle() {
    this.calls.assertIdle();
    if (this.transcript) throw Error('DRIBBLE transcript is open');
  }

  close() {
    try { this.calls.close(); }
    finally { this.stopTranscript(); }
  }

  /** Install trusted synchronous host code in this machine's function namespace. */
  install(symbol: Word, arity: Arity, procedure: HostFunction, abi?: string): this {
    const w = this.world, fn = w.symbol(symbol);
    if (!w.symbol(fn.accessor ?? symbol).home) throw Error('host function needs an interned name');
    this.machine.install(symbol, checked(fn.name, arity, args => this.calls.invoke(args, procedure)), arity, abi);
    return this;
  }

  /** Each function is read only by its corresponding time operation. All units are microseconds. */
  clock(kind: Clock, read: () => bigint): this { this.times[kind] = read; return this; }
  delay(wait: (microseconds: bigint) => void): this { this.sleep = wait; return this; }
  identify(field: HostField, value?: string): this { this.identity[field] = value; return this; }
  modules(locate?: ModulePaths): this { this.locate = locate; return this; }
  protected settings() { return this.describe(); }
  describe(): Settings {
    return { identity: { ...this.identity }, moduleLookup: !!this.locate, dribble: !!this.transcript, ...this.calls.describe() };
  }
}
