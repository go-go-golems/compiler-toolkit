import { isString, text } from './array-text.ts';
import type { MethodTable } from './generics.ts';
import { ConditionClasses } from './condition-classes.ts';
import { stopAt, type Debugger } from './debugger.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault, LispFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import { Output } from './output.ts';
import { installTracing } from './tracing.ts';
import type { Streams } from './streams.ts';
import { list, unpack } from './list.ts';
import { Restarts } from './restarts.ts';
import type { World } from './world.ts';

export type Prompt = (message: string) => string | undefined;

/** A condition describes a situation. It does not itself select an exit.
 * Invoke handlers while all Lisp frames and all protected cleanups are live. */
export class Conditions {
  private readonly world: World;
  private readonly machine: Machine;
  private prepared?: ReturnType<World['retain']>;
  readonly classes: ConditionClasses;
  private readonly restarts: Restarts;
  private readonly handlers: Word;
  private readonly hook: Word;
  private readonly breaks: Word;
  private readonly evaluate: (source: string) => Word[];
  readonly output: Output;
  debug?: Debugger;
  prompt?: Prompt;

  constructor(world: World, machine: Machine, macros: MacroRuntime, evaluate: (source: string) => Word[], io: Streams, methods: MethodTable,
    slotNames: (obj: Word) => Word[]) {
    this.world = world;
    this.machine = machine;
    this.evaluate = evaluate;
    const { heap: h, nil } = world;
    this.classes = new ConditionClasses(world, machine, macros, methods);
    this.output = new Output(world, machine, macros, (value, stream) => {
      if (world.types.of(value) === world.cl('RESTART')) io.write(stream, this.restarts.report(value));
      else if (world.types.matches(value, world.cl('CONDITION')))
        this.report(io, value, stream);
      else return false;
      return true;
    }, io, methods, slotNames);
    this.restarts = new Restarts(world, machine, this.output);
    installTracing(macros, io, word => this.output.show(word), () => {
      if (!this.debug) return;
      return fn => h.scope(keep => {
        if (!this.debug) return;
        const name = machine.functionInfo(fn).name ?? world.cl('LAMBDA');
        const condition = keep(this.simple('SIMPLE-CONDITION', h.string('Step into ~S'), [name]));
        this.pause(condition, 'Enter the function.');
      });
    });
    this.handlers = world.package('CTK').intern('*HANDLERS*');
    this.hook = world.cl('*DEBUGGER-HOOK*');
    this.breaks = world.cl('*BREAK-ON-SIGNALS*');
    for (const name of [this.handlers, this.hook, this.breaks]) {
      world.symbol(name).special = true;
      if (!machine.bound(name)) machine.assign(name, nil);
    }
    for (const op of ['SIGNAL', 'ERROR', 'WARN', 'CERROR'])
      machine.define(op, [op === 'CERROR' ? 2 : 1], args => this.perform(op, args));
    machine.define('CTK:ASSOCIATED-SIGNAL', [3], ([op, group, ...args]) => this.perform(world.symbol(op).name, args, group));
    machine.define('INVOKE-DEBUGGER', 1, ([c]) => {
      if (!world.types.matches(c, world.cl('CONDITION'))) typeFault(world, c, 'CONDITION', 'expected a condition');
      return this.enter(c);
    });
    machine.define('BREAK', [0], ([control, ...args]) => h.scope(keep => {
      const c = keep(this.simple('SIMPLE-CONDITION', control ?? h.string('Break'), args));
      this.pause(c, 'Return from BREAK.');
      return [nil];
    }));
    const ask = (place: Word, current?: Word) => {
      const label = this.output.show(place) + (current === undefined ? '' : ' [' + this.output.show(current) + ']');
      const message = 'New value for ' + label + ': ';
      let source: string | undefined;
      if (this.prompt) source = this.prompt(message);
      else {
        const debug = machine.value(world.cl('*DEBUG-IO*'));
        io.write(debug, message);
        io.finish(debug);
        source = io.line(debug).line;
      }
      if (source === undefined) fault('no input for ' + label, 'CONTROL-ERROR');
      if (current !== undefined && !source.trim()) return [nil, current];
      const value = evaluate(source)[0] ?? nil;
      return current === undefined ? [value] : [world.t, value];
    };
    machine.define('CTK:PROMPT-VALUE', 1, ([place]) => ask(place));
    machine.define('CTK:PROMPT-ASSERT', 2, ([place, current]) => ask(place, current));
    machine.onFault = problem => this.problem(problem);
  }

  /** The final world must already own its classes, including after restore.
   * CTK-CL-019 scripts/02-demand measured 44 charged words through the
   * longest complete callback, restart and debugger paths on both ISAs. */
  prepareStorage() {
    const { world, machine } = this;
    if (world.heap.describe().maxWords === Number.MAX_SAFE_INTEGER) return;
    this.prepared = world.retain(this.classes.allocate(world.cl('STORAGE-CONDITION')));
    const refusal = new LispFault('heap word limit exceeded', 'STORAGE-CONDITION', {});
    machine.storage = { refusal, reservation: world.heap.reservation(44, refusal) };
  }

  close() {
    this.prepared?.release();
    this.prepared = undefined;
    this.machine.storage = undefined;
    this.machine.onFault = undefined;
    this.classes.close();
  }
  private simple(name: string, control: Word, args: Word[]) {
    const { world: w } = this;
    return w.heap.scope(keep => this.classes.make(w.cl(name), [
      w.keyword('FORMAT-CONTROL'), keep(control), w.keyword('FORMAT-ARGUMENTS'), list(w.heap, args),
    ]));
  }
  private condition(op: string, datum: Word, args: Word[]) {
    const { world: w } = this;
    if (isString(w.heap, datum) || w.heap.kind(datum) === 'closure')
      return this.simple(op === 'SIGNAL' ? 'SIMPLE-CONDITION' : op === 'WARN' ? 'SIMPLE-WARNING' : 'SIMPLE-ERROR', datum, args);
    switch (w.heap.kind(datum)) {
      case 'record':
        if (!w.types.matches(datum, w.cl('CONDITION'))) typeFault(w, datum, 'CONDITION', 'expected a condition');
        if (args.length && op !== 'CERROR')
          typeFault(w, list(w.heap, args), 'NULL', 'additional arguments to an existing condition');
        return datum;
      default: return this.classes.make(datum, args);
    }
  }

  private report(io: Streams, condition: Word, stream: Word): void {
    const write = (text: string) => io.write(stream, text);
    const { classes, world: w, output } = this;
    const report = classes.report(condition);
    if (report !== undefined) {
      if (isString(w.heap, report)) write(text(w.heap, report));
      else this.machine.call(report, [condition, stream]);
      return;
    }
    const control = classes.slot(condition, 'FORMAT-CONTROL');
    if (control !== undefined && control !== w.nil)
      return output.emit(stream, control, unpack(w, classes.slot(condition, 'FORMAT-ARGUMENTS') ?? w.nil));
    const kind = w.symbol(w.types.of(condition)).name;
    const name = classes.slot(condition, 'NAME'), datum = classes.slot(condition, 'DATUM');
    if (name !== undefined) write(kind + ' ' + output.show(name));
    else if (datum !== undefined) write(kind + ' ' + output.show(datum) + ', expected ' +
      output.show(classes.slot(condition, 'EXPECTED-TYPE') ?? w.t));
    else write(kind);
  }

  private enter(condition: Word, message?: string): never {
    const { machine, world, hook, output } = this;
    const handler = machine.value(hook);
    if (handler !== world.nil) machine.withBinding(hook, world.nil, () => machine.call(handler, [condition, handler]));
    let description = message;
    const report = () => description ??= output.capture(stream => {
      machine.call(world.cl('PRINC'), [condition, stream]);
    });
    if (this.debug) {
      const trace = machine.framesAtStop(word => output.show(word));
      stopAt(world, condition, trace, this.debug, { restarts: this.restarts, report, evaluate: this.evaluate });
    }
    // No policy selected a nonlocal exit. Dispatch attaches the source range
    // and runs UNWIND-PROTECT without signaling this error a second time.
    throw Error(report());
  }
  private pause(condition: Word, text: string) {
    const { machine, world } = this;
    machine.withBinding(this.hook, world.nil, () =>
      this.restarts.offer(condition, 'CONTINUE', () => text, () => this.enter(condition)));
  }

  private compilation?: { boundary: Word; warnings: boolean; failed: boolean };

  /** Count even a warning handled or muffled by a caller. A nested
   * compilation has its own diagnostic packet and dynamic extent. */
  compiling(body: () => Word): Word[] {
    const outer = this.compilation;
    const status = { boundary: this.machine.value(this.handlers), warnings: false, failed: false };
    this.compilation = status;
    try {
      const { nil, t } = this.world;
      return [body(), status.warnings ? t : nil, status.failed ? t : nil];
    } finally { this.compilation = outer; }
  }

  private signal(condition: Word) {
    const { machine, world, handlers } = this, { heap: h, nil } = world;
    const stop = machine.value(this.breaks);
    if (stop !== nil && world.types.matches(condition, stop))
      machine.withBinding(this.breaks, nil, () => this.pause(condition, 'Continue signaling.'));
    const status = this.compilation;
    let cursor = machine.value(handlers);
    for (;;) {
      // Local handlers prepend groups to the caller's list. Charge the
      // compiler only if the signal reaches that shared tail, even NIL,
      // before any caller can muffle it or take a nonlocal exit.
      if (status && cursor === status.boundary && (world.types.matches(condition, world.cl('WARNING')) ||
          world.types.matches(condition, world.cl('ERROR')))) {
        status.warnings = true;
        if (!world.types.matches(condition, world.cl('STYLE-WARNING'))) status.failed = true;
      }
      if (cursor === nil) break;
      const group = h.get(cursor, 0);
      cursor = h.get(cursor, 1);
      for (const binding of unpack(world, group)) {
        if (!world.types.matches(condition, h.get(binding, 0))) continue;
        // The current cluster and all more recent ones are inactive during
        // a callback. On normal return resume this same cluster in order.
        machine.withBinding(handlers, cursor, () => machine.call(h.get(binding, 1), [condition]));
      }
    }
  }

  private problem(problem: LispFault): never {
    const { world: w } = this;
    return w.heap.scope(keep => {
      const pairs = Object.entries(problem.fields).flatMap(([k, v]) => [w.keyword(k), keep(v)]);
      const condition = problem === this.machine.storage?.refusal
        ? this.prepared!.get() : keep(this.classes.make(w.cl(problem.type), pairs));
      this.signal(condition);
      return this.enter(condition, problem.message);
    });
  }

  private perform(op: string, actual: Word[], group?: Word): Word[] {
    const { world: w, restarts, output } = this;
    const [datum, ...args] = op === 'CERROR' ? actual.slice(1) : actual;
    if (datum === undefined) fault('missing condition for ' + op);
    return w.heap.scope(keep => {
      const c = keep(this.condition(op, datum, args));
      const error = () => { this.signal(c); this.enter(c); };
      const run = () => {
        switch (op) {
          case 'SIGNAL': this.signal(c); break;
          case 'ERROR': error(); break;
          case 'WARN':
            if (!w.types.matches(c, w.cl('WARNING'))) typeFault(w, c, 'WARNING', 'WARN expected a warning');
            restarts.offer(c, 'MUFFLE-WARNING', () => 'Muffle this warning.', () => {
              this.signal(c);
              output.warning(c);
            });
            break;
          case 'CERROR': restarts.offer(c, 'CONTINUE', () => output.format(actual[0], args), error); break;
          default: throw Error('unknown signaling operation');
        }
      };
      if (group === undefined) run();
      else restarts.associate(c, group, run);
      return [w.nil];
    });
  }
}
