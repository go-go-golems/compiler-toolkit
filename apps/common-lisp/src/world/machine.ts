import { EntryPlan, InstallPlan, programKey, type Backend, type Deployment, type Executable, type FormGraph, type FormStages, type Linkage, type Request } from './backend.ts';
import { fromCore, type Bytecode, type Code, type Instruction } from './bytecode.ts';
import { effect } from './native-abi.ts';
import type { Context, CoreProgram } from './core.ts';
import type { Heap, Word } from './heap.ts';
import type { Arity } from './primitives.ts';
import { eql } from './equality.ts';
import { checked, primitives } from './primitives.ts';
import { list, unpack } from './list.ts';
import { LispFault, fault, typeFault } from './faults.ts';
import { parseKeywords } from './keywords.ts';
import type { World } from './world.ts';

type Packet = Word[];

function flattenArguments(packets: Packet[]): Word[] {
  const args: Word[] = [];
  for (let i = 0; i < packets.length; i++) {
    if (!(i in packets)) continue;
    const packet = packets[i];
    for (let j = 0, n = packet.length; j < n; j++)
      if (j in packet) args.push(packet[j]);
  }
  return args;
}
type OnReturn = (values: Packet) => void;
type Call = { fn: Word; args: Word[] };
type Primitive = (args: Word[]) => Packet | Call;
type Destination =
  | { kind: 'block' | 'catch'; key: Word; pc: number; context: Context }
  | { kind: 'tagbody'; key: Word; targets: number[] };
type Transfer =
  | { destination: Control; packet: Packet; index?: number }
  | { host: () => never }
  | { error: Error };
// A nonlocal exit through a synchronous host callback must leave the host
// before it can resume dispatch in the suspended bytecode caller.
class Crossing {
  readonly transfer: Transfer;
  constructor(transfer: Transfer) { this.transfer = transfer; }
}

/** Explicit roots needed between a host callback catching a transfer and
 * the enclosing primitive handing it back to the ordinary unwinder. */
export function transferRoots(cause: unknown): Word[] {
  if (cause instanceof Crossing && 'packet' in cause.transfer) return cause.transfer.packet;
  return cause instanceof LispFault ? Object.values(cause.fields) : [];
}

type Control = {
  depth: number;
  locals: number;
  dynamic: number;
  abandoned?: boolean;
} & (Destination
  | { kind: 'scope' }
  | { kind: 'protect'; pc: number }
  | { kind: 'pending'; saved: Packet | Transfer });

type Frame = {
  // A callee may activate the caller's pool. Resume each frame in the
  // mode it entered, even when returning through a protected region.
  executable?: Executable;
  id: number;
  code: Code;
  program: Bytecode;
  pool: Word;
  pc: number;
  args: Map<number, Word>;
  stack: Packet[];
  slots: Map<number, Word>;
  locals: number[];
  dynamic: number;
  controls: Control[];
  reports?: OnReturn[];
};

function* roots(f: Frame): Iterable<Word> {
  yield f.pool;
  yield* f.args.values();
  yield* f.slots.values();
  for (const packet of f.stack) yield* packet;
  for (const record of f.controls) {
    if ('key' in record) yield record.key;
    if (record.kind === 'pending') {
      const { saved } = record;
      if (Array.isArray(saved)) yield* saved;
      else if ('packet' in saved) yield* saved.packet;
    }
  }
}

function deliver(f: Frame, packet: Packet, context: Context) {
  if (context === 'all') f.stack.push(packet);
  else if (context === 'one') f.stack.push([packet[0] ?? 1n]);
}

/** Names are host metadata. They remain observable in live code even when
 * that code has no literal reference to a particular uninterned name. */
function* names(program: Bytecode): Iterable<Word> {
  for (const binding of program.bindings) yield binding.name;
  for (const code of program.functions) {
    if (code.name !== undefined) yield code.name;
    if (code.keys) for (const param of code.keys) yield param.keyword;
    for (const op of code.instructions) {
      if ('name' in op) yield op.name;
      if (op.op === 'call' && op.direct !== undefined) yield op.direct;
      if (op.op === 'set' && typeof op.target === 'bigint') yield op.target;
    }
  }
}

type Unit = {
  bytecodeOnly: boolean;
  core: CoreProgram;
  program: Bytecode;
  pending?: ReturnType<EntryPlan['pending']>;
  image?: { owners: number };
  executable?: Executable;
};

export type HostCode = { code: Word; procedure?: Word };

/** A code pool is a traced vector. Its handle identifies non-traced host metadata. */
export class Machine {
  readonly world: World;
  private readonly programs = new Map<Word, Unit>();
  private readonly installed = new Map<Word, Word>();
  private readonly native = {
    linked: 0, released: 0, bytes: 0, liveBytes: 0,
    stackRuns: 0, stackCalls: 0, stackPeak: 0, stackFull: 0, stackPublished: 0,
    stackServices: 0, stackPeers: 0, stackRedirects: 0, stackScans: 0, stackResumes: 0, stackFaults: 0,
    entries: 0, regions: 0, invocations: 0, steps: 0, fast: 0, misses: 0, kernelHits: 0, kernelMisses: 0,
    wordsIn: 0, wordsOut: 0, requests: {} as Partial<Record<Instruction['op'], number>>,
  };
  private readonly leaves = new Map<Word, { allocates: boolean; invoke(args: Word[]): Packet }>();
  private readonly host: ((args: Word[], self: Word) => Packet | Call)[] = [];
  // Only explicitly named operations can be reconnected in a saved image.
  private readonly registrations = new Map<string, HostCode>();
  private collections = 0;
  private readonly frames: Frame[] = [];
  private readonly dynamic: { name: Word; value?: Word }[] = [];
  private exitSerial = 0n;
  private executed = 0;
  private depth = 0;
  private calls = 0;
  private cells = 0;
  private floor = 0;
  private running = false;
  onFault?: (problem: LispFault) => never;
  storage?: { condition: Word; refusal: LispFault; reservation: ReturnType<Heap['reservation']> };
  private recoveryExit?: Transfer;
  /** Selection is passive. The native identity check can ask whether a
   * function requires observation without reporting a call to that function. */
  observeCall?: (fn: Word) => ((args: Word[]) => OnReturn | undefined) | undefined;

  constructor(world: World) {
    this.world = world;
    const install = (name: string, procedure: Primitive) => this.install(name, procedure);
    const builtins = primitives(world, this);
    for (const [name, procedure] of builtins) {
      const leaf = name === 'CONS' ? 'allocate' :
        name === 'CAR' || name === 'CDR' || name === 'NTH' ? 'read' : undefined;
      this.registerHost(name.startsWith('SETF:') ? world.setter(world.cl(name.slice(5))) : name, procedure, leaf);
    }
    install('FUNCALL', ([fn, ...args]) => {
      if (fn === undefined) fault('FUNCALL requires a function');
      return { fn, args };
    });
    install('APPLY', ([fn, ...args]) => {
      if (!args.length) fault('APPLY requires a function and argument list');
      return { fn, args: args.slice(0, -1).concat(unpack(world, args[args.length - 1])) };
    });
  }

  /** Bootstrap a procedure in the same machine as Lisp functions. */
  install(name: string | Word, procedure: Primitive, platform?: Arity, abi?: string) {
    const { world } = this;
    const symbol = typeof name === 'bigint' ? name : name.startsWith('CTK:')
      ? world.package('CTK').intern(name.slice(4)) : world.cl(name);
    const binding = world.symbol(symbol);
    const accessor = binding.accessor;
    const key = accessor === undefined ? binding : world.symbol(accessor);
    const signature = typeof platform === 'number' ? [platform, platform] :
      platform && [platform[0], platform[1] ?? null];
    const value = this.procedure(procedure, key.home &&
      JSON.stringify([key.home.name, key.name, accessor !== undefined, signature, ...(abi === undefined ? [] : [abi])]));
    world.symbol(symbol).function.set(value);
    // A platform override of a primitive must fail the backend's original
    // identity guard. Keep the trusted kernel identity for that comparison.
    if (platform === undefined) this.installed.set(symbol, value);
    return value;
  }

  // Only a checked procedure that cannot call Lisp, mutate existing data
  // or redirect control may opt in. Bind the exact installed identity.
  private registerHost(name: string | Word, invoke: (args: Word[]) => Packet, leaf?: 'read' | 'allocate') {
    const target = this.install(name, invoke);
    if (leaf) this.leaves.set(target, { allocates: leaf === 'allocate', invoke });
    return target;
  }

  /** @internal Include allocations on error paths when declaring a leaf. */
  define(name: string, arity: Arity, procedure: (args: Word[]) => Word[], leaf?: 'read' | 'allocate') {
    return this.registerHost(name, checked(name, arity, procedure), leaf);
  }

  procedure(procedure: Primitive, name?: string) {
    const { heap } = this.world;
    const code = heap.integer(BigInt(-this.host.push(procedure)));
    const fn = heap.allocate('closure', [code]);
    if (name) this.registrations.set(name, { code, procedure: fn });
    return fn;
  }

  /** Register code once. Each instance keeps its captured word in a
   * traced closure slot and can be reclaimed independently of that code. */
  binder(body: (capture: Word, args: Word[]) => Packet | Call, name?: string) {
    const { heap } = this.world;
    const id = -this.host.push((args, self) => body(heap.get(self, 1), args));
    const code = heap.integer(BigInt(id));
    if (name) this.registrations.set(name, { code });
    return (value: Word) => heap.allocate('closure', [code, value]);
  }

  /** @internal The returned map is a weak index. A code module keeps its own Lisp roots. */
  hostCode(): ReadonlyMap<string, HostCode> { return this.registrations; }

  private definition(fn: Word) {
    const { heap } = this.world;
    if (heap.kind(fn) !== 'closure') typeFault(this.world, fn, 'FUNCTION', 'expected a function');
    const id = Number(heap.integerValue(heap.get(fn, 0)));
    if (id < 0) return;
    const unit = this.programs.get(heap.get(fn, 1));
    if (unit) return { id, unit };
  }

  /** Borrow a verified function and its shared literal pool while fn is rooted. */
  functionCode(fn: Word) {
    const definition = this.definition(fn);
    if (!definition) return;
    const { id, unit: { program } } = definition;
    return { code: program.functions[id], program };
  }

  /** Retain descriptive information, without keeping a second copy of the
   * source form or the lexical environment. Captures reside in the closure. */
  functionInfo(fn: Word) {
    const code = this.functionCode(fn)?.code;
    if (code) return { name: code.name, closes: code.captures.length !== 0 };
    for (const [name, original] of this.installed) if (original === fn) return { name, closes: false };
    return { name: undefined, closes: true };
  }

  // Overrides belong to a particular closure, including a superseded
  // global definition. Like the pool index, this map is weak in its key.
  private readonly docs = new Map<Word, string | null>();
  documentation(fn: Word, value?: string | null) {
    if (value !== undefined) this.docs.set(fn, value);
    if (this.docs.has(fn)) return this.docs.get(fn);
    if (this.world.heap.kind(fn) === 'closure') return this.functionCode(fn)?.code.doc;
  }

  private release(key: Word, { executable, image }: Unit) {
    this.programs.delete(key);
    if (!executable) return;
    executable.close();
    if (!image || --image.owners === 0) {
      this.native.released++;
      this.native.liveBytes -= executable.bytes;
    }
  }
  private prune() {
    const { heap } = this.world;
    const { collections } = heap.describe();
    if (this.collections === collections) return;
    this.collections = collections;
    for (const fn of this.docs.keys()) if (!heap.alive(fn)) this.docs.delete(fn);
    for (const [key, unit] of this.programs) if (!heap.alive(key)) this.release(key, unit);
  }
  close() {
    this.docs.clear();
    for (const [key, unit] of this.programs) this.release(key, unit);
  }
  describe() {
    this.prune();
    return { native: { ...this.native, requests: { ...this.native.requests } },
      programs: this.programs.size, instructions: this.executed, calls: this.calls,
      maximumDepth: this.depth, cells: this.cells, primitives: this.host.length };
  }
  private *roots() {
    for (const frame of this.frames) yield* roots(frame);
    for (const entry of this.dynamic) {
      yield entry.name;
      if (entry.value !== undefined) yield entry.value;
    }
  }
  /** Detach only printable values. Keep binding identities for shadowed names. */
  framesAtStop(show: (word: Word) => string) {
    const { world } = this;
    return this.frames.slice().reverse().map(frame => {
      const { code, program, pc, slots } = frame;
      const { span } = code.instructions[pc - 1];
      const name = code.name === undefined ? code === program.functions[0] ? '<toplevel>' : '<lambda>'
        : world.symbol(code.name).name;
      const locals = Array.from(slots, ([id, raw]) => {
        const b = program.bindings[id];
        if (b.kind === 'exit') return;
        const value = b.indirect ? world.heap.get(raw, 0) : raw;
        return { id, name: world.symbol(b.name).name, kind: b.kind, value: show(value) };
      }).filter(item => item !== undefined);
      const args = Array.from(frame.args, ([id, word]) =>
        ({ id, name: world.symbol(program.bindings[id].name).name, value: show(word) }));
      return { name, pc: pc - 1, ...span, args, locals };
    });
  }

  private binding(name: Word) {
    for (let i = this.dynamic.length - 1; i >= 0; i--)
      if (this.dynamic[i].name === name) return this.dynamic[i];
  }
  value(name: Word) {
    const entry = this.binding(name);
    const sym = this.world.symbol(name);
    if (!entry && sym.value.bound) return sym.value.get();
    if (entry?.value !== undefined) return entry.value;
    fault('unbound variable ' + sym.name, 'UNBOUND-VARIABLE', { NAME: name });
  }
  fn(name: Word) {
    const sym = this.world.symbol(name);
    if (!sym.function.bound) {
      const key = sym.accessor === undefined ? name : list(this.world.heap, [this.world.cl('SETF'), sym.accessor]);
      fault('unbound function ' + sym.name, 'UNDEFINED-FUNCTION', { NAME: key });
    }
    return sym.function.get();
  }

  /** Temporarily change a special while a host service calls Lisp. */
  withBinding<T>(name: Word, value: Word, body: () => T): T {
    const depth = this.dynamic.length;
    const entry: { name: Word; value?: Word } = { name, value };
    this.dynamic.push(entry);
    // A file binding also spans the reads and relocations between calls to drive.
    const release = this.running ? undefined : this.world.heap.roots(() =>
      entry.value === undefined ? [name] : [name, entry.value]);
    try { return body(); }
    finally { this.dynamic.length = depth; release?.(); }
  }

  /** An escaping host continuation crosses Lisp frames by the same path as
   * RETURN-FROM. A protective cleanup may supersede the pending transfer. */
  withEscape(body: (exit: () => never) => void) {
    const depth = this.frames.length;
    const exit = (): never => {
      for (let i = depth; i < this.frames.length; i++)
        for (const record of this.frames[i].controls) if ('key' in record) record.abandoned = true;
      throw new Crossing({ host: exit });
    };
    try { body(exit); }
    catch (cause) {
      if (!(cause instanceof Crossing && 'host' in cause.transfer && cause.transfer.host === exit)) throw cause;
    }
  }

  bound(name: Word) {
    const entry = this.binding(name);
    return entry ? entry.value !== undefined : this.world.symbol(name).value.bound;
  }
  assign(name: Word, value?: Word) {
    const entry = this.binding(name);
    if (entry) entry.value = value;
    else if (value === undefined) this.world.symbol(name).value.clear();
    else this.world.symbol(name).value.set(value);
  }

  /** Suppliedness is distinct from NIL. Defaults execute in the callee. */
  private arguments(code: Code, actual: Word[]) {
    const supplied = new Map<number, Word>();
    let i = 0;
    if (actual.length < code.required.length) fault('too few arguments');
    for (const id of code.required) supplied.set(id, actual[i++]);
    for (const id of code.optional) if (i < actual.length) supplied.set(id, actual[i++]);
    if (code.keys) {
      const pairs = parseKeywords(this.world, actual, i, code.keys.map(k => k.keyword), code.allowOtherKeys);
      for (const { keyword, id } of code.keys) {
        if (pairs.has(keyword)) supplied.set(id, pairs.get(keyword)!);
      }
    } else if (code.rest === undefined && i < actual.length) fault('too many arguments');
    if (code.rest !== undefined) {
      const start = code.required.length + code.optional.length;
      supplied.set(code.rest, list(this.world.heap, actual.slice(start)));
    }
    return supplied;
  }

  /** Report only an actual return. During reentrant stream output its
   * packet has not yet reached the receiving frame. */
  private report(reports: OnReturn[], values: Packet) {
    const release = this.world.heap.roots(() => values);
    try { for (let i = reports.length - 1; i >= 0; i--) reports[i](values); }
    finally { release(); }
  }

  /** FUNCALL and APPLY redirect this loop without borrowing host stack space. */
  private invoke(fn: Word, args: Word[]): Packet | undefined {
    const { heap } = this.world;
    let release: (() => void) | undefined, reports: OnReturn[] | undefined;
    try {
      for (;;) {
        if (heap.kind(fn) === 'symbol') fn = this.fn(fn);
        if (heap.kind(fn) !== 'closure') typeFault(this.world, fn, 'FUNCTION', 'expected a function');
        const id = Number(heap.integerValue(heap.get(fn, 0)));
        this.calls++;
        const enter = this.observeCall?.(fn);
        if (enter) {
          // The observer can call Lisp or rebind a name before the callee
          // owns a frame. Keep the chosen closure and arguments live.
          release ??= heap.roots(() => [fn, ...args]);
          const report = enter(args);
          if (report) (reports ??= []).push(report);
        }
        if (id < 0) {
          const value = this.host[-1 - id](args, fn);
          if (Array.isArray(value)) {
            if (reports) this.report(reports, value);
            return value;
          }
          fn = value.fn;
          args = value.args;
          // A computed continuation may introduce a fresh function and new
          // arguments absent from the caller's packets. Protect the current
          // redirect through binding &REST or allocating in a host callback.
          release ??= heap.roots(() => [fn, ...args]);
          continue;
        }
        const pool = heap.get(fn, 1);
        const unit = this.programs.get(pool);
        if (!unit) throw Error('unknown code pool');
        const { program } = unit;
        const code = program.functions[id];
        const slots = new Map<number, Word>();
        code.captures.forEach((slot, i) => slots.set(slot, heap.get(fn, i + 2)));
        const supplied = this.arguments(code, args);
        const frame: Frame = { executable: unit.executable, id, code, program, pool, pc: 0, stack: [], args: supplied, slots, locals: [],
          dynamic: this.dynamic.length, controls: [], reports };
        this.frames.push(frame);
        this.depth = Math.max(this.frames.length, this.depth);
        if (unit.pending) {
          this.activate(unit, id);
          frame.executable = unit.executable;
        }
        return undefined;
      }
    } finally { release?.(); }
  }

  private slot(f: Frame, id: number, value: Word) {
    f.slots.set(id, value);
    f.locals.push(id);
  }
  private cell(value: Word) {
    this.cells++;
    return this.world.heap.allocate('cell', [value]);
  }
  private bind(f: Frame, id: number, value: Word) {
    const b = f.program.bindings[id];
    if (b.kind === 'special') this.dynamic.push({ name: b.name, value });
    else if (b.kind === 'function' && b.indirect) this.world.heap.set(f.slots.get(id)!, 0, value);
    else this.slot(f, id, b.indirect ? this.cell(value) : value);
  }
  private enter(f: Frame, entry: Destination | { kind: 'scope' } | { kind: 'protect'; pc: number }) {
    f.controls.push({ depth: f.stack.length, locals: f.locals.length, dynamic: this.dynamic.length, ...entry });
  }
  private restore(f: Frame, entry: Control) {
    this.dynamic.length = entry.dynamic;
    while (f.locals.length > entry.locals) f.slots.delete(f.locals.pop()!);
  }

  // A failed search signals CONTROL-ERROR with every recovery exit still active.
  private target(kind: Destination['kind'], key: Word): Control {
    const abandoned: Control[] = [];
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const { controls } = this.frames[i];
      for (let j = controls.length - 1; j >= 0; j--) {
        const c = controls[j];
        if (!('key' in c) || c.abandoned) continue;
        if (c.kind === kind && (kind === 'catch' ? eql(this.world.heap, key, c.key) : c.key === key)) {
          // Once the transfer starts, intervening destinations are already
          // inactive during cleanup even if another transfer supersedes it.
          for (const control of abandoned) control.abandoned = true;
          return c;
        }
        abandoned.push(c);
      }
    }
    fault(kind === 'catch' ? 'unmatched throw' : 'inactive lexical exit', 'CONTROL-ERROR');
  }

  private unwind(transfer: Transfer) {
    while (this.frames.length > this.floor) {
      const f = this.frames[this.frames.length - 1];
      while (f.controls.length) {
        const record = f.controls.pop()!;
        f.stack.length = record.depth;
        if ('destination' in transfer && record === transfer.destination) {
          // An unrelated exit in a handler or protected cleanup must not
          // close the allowance while the selected packet is still pending.
          if (transfer === this.recoveryExit) {
            this.recoveryExit = undefined;
            this.storage!.reservation.delivered();
          }
          if (record.kind === 'tagbody') {
            f.controls.push(record);
            f.pc = record.targets[transfer.index!];
            return;
          }
          if (record.kind === 'block' || record.kind === 'catch') {
            this.restore(f, record);
            deliver(f, transfer.packet, record.context);
            f.pc = record.pc;
            return;
          }
        }
        this.restore(f, record);
        if (record.kind === 'protect') {
          f.controls.push({ ...record, kind: 'pending', saved: transfer });
          f.pc = record.pc;
          return;
        }
      }
      this.dynamic.length = f.dynamic;
      this.frames.pop();
    }
    if ('error' in transfer) throw transfer.error;
    if (this.floor || 'host' in transfer) throw new Crossing(transfer);
    throw Error('lost transfer destination');
  }

  private step(f: Frame, op: Instruction): Packet | undefined {
    const { world } = this;
    const { heap, nil, t } = world;
    const { stack, slots } = f;
    switch (op.op) {
      case 'literal': stack.push([heap.get(f.pool, op.index)]); break;
      case 'read': {
        const value = slots.get(op.id)!;
        stack.push([f.program.bindings[op.id].indirect ? heap.get(value, 0) : value]);
        break;
      }
      case 'global': stack.push([this.value(op.name)]); break;
      case 'function': stack.push([this.fn(op.name)]); break;
      case 'set': {
        const value = stack[stack.length - 1][0];
        if (typeof op.target === 'bigint') this.assign(op.target, value);
        else if (f.program.bindings[op.target].indirect) heap.set(slots.get(op.target)!, 0, value);
        else slots.set(op.target, value);
        break;
      }
      case 'closure': {
        const fields = [heap.integer(BigInt(op.id)), f.pool];
        for (const id of f.program.functions[op.id].captures) fields.push(slots.get(id)!);
        stack.push([heap.allocate('closure', fields)]);
        break;
      }
      case 'defun':
        world.symbol(op.name).macro.clear();
        world.symbol(op.name).function.set(stack.pop()![0]);
        stack.push([op.name]);
        break;
      case 'specialDef':
        world.symbol(op.name).special = true;
        if (op.init) this.assign(op.name, stack.pop()![0]);
        stack.push([op.name]);
        break;
      case 'ifBound': if (this.bound(op.name)) f.pc = op.pc; break;
      case 'jump': f.pc = op.pc; break;
      case 'branch': if (stack.pop()![0] === nil) f.pc = op.pc; break;
      case 'values': {
        const values = stack.splice(stack.length - op.count).map(x => x[0]);
        stack.push(values);
        break;
      }
      case 'call': case 'mvCall': {
        const start = stack.length - op.count - 1;
        const fn = stack[start][0];
        const args = flattenArguments(stack.slice(start + 1));
        // Keep packets in the caller while parameters or primitive results allocate.
        const result = this.invoke(fn, args);
        stack.length = start;
        if (result) stack.push(result);
        break;
      }
      case 'one': stack.push([stack.pop()![0] ?? nil]); break;
      case 'drop': stack.pop(); break;
      case 'done': {
        const packet = stack.pop()!;
        this.dynamic.length = f.dynamic;
        if (f.reports) this.report(f.reports, packet);
        this.frames.pop();
        if (this.frames.length === this.floor) return packet;
        this.frames[this.frames.length - 1].stack.push(packet);
        break;
      }
      case 'argument':
        if (f.args.has(op.id)) {
          stack.push([f.args.get(op.id)!]);
          if (op.pc !== undefined) f.pc = op.pc;
        }
        break;
      case 'supplied': stack.push([f.args.has(op.id) ? t : nil]); break;
      case 'scope': this.enter(f, { kind: 'scope' }); break;
      case 'leave': this.restore(f, f.controls.pop()!); break;
      case 'reserve':
        for (const id of op.ids) this.slot(f, id, this.cell(nil));
        break;
      case 'bind': {
        const start = stack.length - op.ids.length;
        op.ids.forEach((id, i) => this.bind(f, id, stack[start + i][0]));
        stack.length = start;
        break;
      }
      case 'progv': {
        const values = unpack(world, stack.pop()![0]);
        const names = unpack(world, stack.pop()![0]);
        names.forEach((name, i) => {
          if (heap.kind(name) !== 'symbol') typeFault(world, name, 'SYMBOL', 'PROGV expected a symbol');
          this.dynamic.push({ name, value: values[i] });
        });
        break;
      }
      case 'mvBind': {
        const packet = stack[stack.length - 1];
        op.ids.forEach((id, i) => this.bind(f, id, packet[i] ?? nil));
        stack.pop();
        break;
      }
      case 'block': case 'tagbody': {
        const key = heap.integer(++this.exitSerial);
        this.enter(f, op.op === 'block' ? { kind: 'block', key, pc: op.pc, context: op.context }
          : { kind: 'tagbody', key, targets: op.targets });
        this.slot(f, op.id, key);
        break;
      }
      case 'catch':
        this.enter(f, { kind: 'catch', key: stack.pop()![0], pc: op.pc, context: op.context });
        break;
      case 'go':
        this.unwind({ destination: this.target('tagbody', slots.get(op.id)!), index: op.index, packet: [] });
        break;
      case 'return':
        this.unwind({ destination: this.target('block', slots.get(op.id)!), packet: stack.pop()! });
        break;
      case 'throw': {
        const packet = stack.pop()!;
        this.unwind({ destination: this.target('catch', stack.pop()![0]), packet });
        break;
      }
      case 'protect': this.enter(f, { kind: 'protect', pc: op.pc }); break;
      case 'cleanup': {
        const record = f.controls.pop()!;
        f.controls.push({ ...record, kind: 'pending', saved: stack.pop()! });
        break;
      }
      case 'resume': {
        const record = f.controls.pop()!;
        if (record.kind !== 'pending') throw Error('missing protected result');
        if (Array.isArray(record.saved)) stack.push(record.saved);
        else this.unwind(record.saved);
        break;
      }
    }
  }

  private readonly linkage: Linkage = {
    resolve: name => {
      // A primitive's lane always means the installed primitive, even if
      // someone has replaced that name with a Lisp definition.
      if (this.installed.has(name)) return;
      const target = this.world.symbol(name).function.reference;
      if (target === undefined || this.world.heap.kind(target) !== 'closure') return;
      const def = this.definition(target);
      if (def) return { target, id: def.id, core: def.unit.core, program: def.unit.program,
        bytecodeOnly: def.unit.bytecodeOnly };
    },
    binding: name => {
      const dynamic = this.binding(name);
      // An unbound dynamic shadows a global. A deferred global's getter
      // can allocate, so only an already resident reference is admissible.
      return dynamic ? dynamic.value : this.world.symbol(name).value.reference;
    },
    service: target => this.leaves.get(target),
    entry: target => {
      if (this.world.heap.kind(target) !== 'closure' || this.observeCall?.(target)) return;
      const def = this.definition(target);
      if (!def || def.unit.pending || !def.unit.executable?.substitutable) return;
      return { id: def.id, executable: def.unit.executable };
    },
    matches: (name, current, expected) => {
      if (expected === undefined) return this.installed.get(name) === current && !this.observeCall?.(current);
      // Compare first. An old target is just a number and may already be dead.
      if (current !== expected || this.observeCall?.(current)) return false;
      const unit = this.definition(current)?.unit;
      return !!unit && !unit.pending && (!unit.executable || !!unit.executable.substitutable);
    },
  };

  /** @internal A snapshot copies the live program roots and function documentation.
   * The descriptor references the graph's existing Core, never a source reader or a linker. */
  definitions() {
    if (this.running || this.dynamic.length) throw Error('cannot save an active machine');
    this.prune();
    const pools = Array.from(this.programs, ([pool, unit]) => ({ pool, core: unit.core }));
    return { pools, docs: this.docs, exits: String(this.exitSerial) };
  }

  /** @internal Exit identities captured by a closure must never match a future block. */
  recover(docs: ReadonlyMap<Word, string | null>, exits: string) {
    for (const [fn, doc] of docs) this.docs.set(fn, doc);
    this.exitSerial = BigInt(exits);
  }

  // The published frame owns the pool, arguments and captures during
  // callbacks. Reentrant calls to a deciding pool stay in the VM.
  private activate(unit: Unit, id: number) {
    const pending = unit.pending!;
    unit.pending = undefined;
    try {
      const { select, backend, program } = pending;
      let target: Backend;
      if (!select && typeof backend !== 'function') target = backend;
      else {
        const entry = { ...unit.core.lambdas[id].body.span, program, id, calls: ++pending.calls };
        if (select && !select(entry)) {
          unit.pending = pending;
          return;
        }
        target = typeof backend === 'function' ? backend(entry) : backend;
      }
      // Install the already checked inputs. Retaining a source graph would
      // keep the reader and expansion state reachable through a cold pool.
      const graph = fromCore(unit.core).set('core', unit.core).set('bytecode', unit.program);
      this.link(unit, graph, target);
    } catch (cause) {
      unit.pending = pending;
      throw cause;
    }
  }

  private link<N extends FormStages>(unit: Unit, graph: FormGraph<N>, backend: Backend) {
    const executable = backend.compile(graph, this.world, this.linkage);
    if (!executable) return;
    unit.executable = executable;
    this.account(executable.bytes);
  }

  private account(bytes: number) {
    this.native.linked++;
    this.native.bytes += bytes;
    this.native.liveBytes += bytes;
  }

  private register<N extends FormStages>(pool: Word, graph: FormGraph<N>, backend?: Deployment, key?: string) {
    const program = graph.get('bytecode'), { heap } = this.world;
    if (heap.kind(pool) !== 'vector' || heap.length(pool) !== program.literals.length)
      throw Error('invalid program pool');
    const unit: Unit = { program, core: graph.get('core'), bytecodeOnly: !backend };
    heap.attach(pool, () => names(program));
    this.programs.set(pool, unit);
    if (backend instanceof EntryPlan) unit.pending = backend.pending(key);
    return unit;
  }

  /** @internal A verified image already owns all roots and closures. Make
   * forward references visible before linking, without running initializers. */
  installPools<N extends FormStages>(pools: ReadonlyMap<Word, FormGraph<N>>, backend?: Deployment, identity?: string) {
    let ordinal = 0;
    for (const [pool, graph] of pools) {
      const key = identity !== undefined && backend instanceof EntryPlan ? programKey(identity, ordinal++) : undefined;
      this.register(pool, graph, backend, key);
    }
    if (backend instanceof InstallPlan) {
      backend.install(pools, this.world, this.linkage, (owners, targets) => {
        const image = { owners: owners.length };
        owners.forEach((pool, i) => {
          const unit = this.programs.get(pool)!;
          unit.executable = targets[i];
          unit.image = image;
        });
        this.account(targets[0].bytes);
      }, identity);
    } else if (backend && !(backend instanceof EntryPlan)) {
      for (const [pool, graph] of pools) this.link(this.programs.get(pool)!, graph, backend);
    }
  }

  run<N extends FormStages>(graph: FormGraph<N>, backend?: Deployment): Word[] {
    const program = graph.get('bytecode');
    const { heap } = this.world;
    return this.drive(() => {
      const pool = heap.allocate('vector', program.literals);
      const unit = this.register(pool, graph, backend);
      // Publish the initializer frame before any user-provided linker runs.
      this.invoke(heap.allocate('closure', [0n, pool]), []);
      if (backend && !(backend instanceof EntryPlan)) {
        this.link(unit, graph, backend);
        this.frames[this.frames.length - 1].executable = unit.executable;
      }
      return undefined;
    });
  }

  /** A synchronous host operation may apply a Lisp closure. Both share all
   * live dynamic bindings, explicit control destinations and heap roots. */
  call(fn: Word, args: Word[]) {
    const detach = this.world.heap.roots(() => [fn, ...args]);
    try {
      return this.drive(() => this.invoke(fn, args));
    } finally {
      detach();
    }
  }

  /** An ordinary fault can exhaust the arena while preparing its condition.
   * Hand off to the prepared record once. A failure during that delivery
   * unwinds normally, without another attempt at reporting pressure. */
  private dispatchFault(cause: unknown): unknown {
    const { onFault, storage } = this;
    if (!onFault || !(cause instanceof LispFault)) return cause;
    if (!storage || cause !== storage.refusal) {
      try { return onFault(cause); }
      catch (exit) {
        if (!storage || exit !== storage.refusal) return exit;
      }
    }
    try { return onFault(storage.refusal); }
    catch (exit) {
      if (exit instanceof Crossing) this.recoveryExit = exit.transfer;
      return exit;
    }
  }

  /** Adopt a suspended segment. No call is replayed. All frames become
   * collector roots before allocating any observable block identities. */
  private adopt(root: Frame, chain: NonNullable<Request['chain']>) {
    const { frames, calls, peak, full } = chain;
    const { heap } = this.world;
    const base = this.frames.length - 1;
    const dynamic = this.dynamic.length;
    let f = root;
    for (const [i, state] of frames.entries()) {
      const { target, args, slots, stack, pc } = state;
      if (i) {
        const def = target === undefined ? undefined : this.definition(target);
        if (!def || target === undefined) throw Error('missing native call target');
        const { id, unit: { program, executable } } = def;
        const code = program.functions[id];
        const supplied = new Map(code.required.map((slot, j) => [slot, args[j]]));
        f = { executable, id, code, program, pool: heap.get(target, 1), pc, stack, args: supplied,
          slots, locals: [], dynamic, controls: [] };
        this.frames.push(f);
      } else {
        f.stack = stack;
        f.slots = slots;
      }
      f.pc = pc + Number(i + 1 < frames.length);
      // Capture bindings predate this activation. A lexical LEAVE may
      // remove local bindings but can never consume a capture.
      f.locals = [...slots.keys()].slice(f.code.captures.length);
    }
    for (const [i, state] of frames.entries()) {
      const frame = this.frames[base + i];
      for (const { start, depth, locals } of state.controls) {
        const op = frame.code.instructions[start];
        if (op.op === 'scope') frame.controls.push({ kind: 'scope', depth, locals, dynamic });
        else if (op.op === 'block') {
          const key = heap.integer(++this.exitSerial);
          frame.slots.set(op.id, key);
          frame.controls.push({ kind: 'block', key, depth, locals, dynamic, pc: op.pc, context: op.context });
        } else throw Error('unexpected native control region');
      }
    }
    this.calls += calls + chain.services + chain.redirects;
    this.depth = Math.max(this.depth, base + peak);
    const stats = this.native;
    stats.stackRuns++;
    stats.stackCalls += calls;
    stats.stackServices += chain.services;
    stats.stackPeers += chain.peers;
    stats.stackRedirects += chain.redirects;
    stats.stackResumes += chain.invocations - 1 - chain.peers;
    stats.stackScans += chain.scans;
    stats.stackPeak = Math.max(stats.stackPeak, peak);
    stats.stackFull += Number(full);
    stats.stackPublished += frames.length;
    return f;
  }

  private drive(start: () => Packet | undefined): Packet {
    const floor = this.frames.length, dynamic = this.dynamic.length;
    const previous = this.floor, outer = this.running;
    if (!outer) this.storage?.reservation.enter();
    const restoreTypes = this.world.types.enter(this);
    const release = outer ? undefined : this.world.heap.roots(() => this.roots());
    this.floor = floor;
    this.running = true;
    try {
      let direct: Packet | undefined;
      try { direct = start(); }
      catch (cause) { throw this.dispatchFault(cause); }
      if (direct !== undefined) return direct;
      for (;;) {
        let frame = this.frames[this.frames.length - 1];
        const { executable } = frame;
        const entry = frame.pc;
        let op = frame.code.instructions[entry];
        try {
          if (executable) {
            const request = executable.resume(frame.id, frame);
            const completion = request.chain?.completed;
            if (request.chain) {
              // A primitive can fail or collect with a result still outside
              // the operand stack. Adoption may itself allocate block keys.
              const keep = completion && this.world.heap.roots(() =>
                'values' in completion ? completion.values : transferRoots(completion.fault));
              try { frame = this.adopt(frame, request.chain); }
              finally { keep?.(); }
            }
            const service = frame.code.instructions[request.pc];
            if (!service || effect(frame.program, service) === 'direct') throw Error('expected native service point');
            op = service;
            frame.pc = request.pc + 1;
            const stats = this.native;
            if (entry === 0) stats.entries++;
            stats.regions++;
            stats.invocations += request.chain?.invocations ?? Number(request.invoked);
            stats.steps += request.steps;
            stats.fast += request.fast;
            stats.misses += request.misses;
            stats.wordsIn += request.wordsIn;
            stats.wordsOut += request.wordsOut;
            if (request.kernel === 1) stats.kernelHits++;
            if (request.kernel === -1) stats.kernelMisses++;
            if (completion) {
              if (op.op !== 'call') throw Error('expected completed native call');
              if ('fault' in completion) {
                stats.stackFaults++;
                throw completion.fault;
              }
              frame.stack.length -= op.count + 1;
              frame.stack.push(completion.values);
              continue;
            }
            stats.requests[op.op] = (stats.requests[op.op] ?? 0) + 1;
            // A callback may collect or enter Lisp. The activation and its
            // service PC have already been published and own all live words.
            executable.observe?.({ ...request, ...op.span, entry, id: frame.id, op: op.op });
          } else {
            frame.pc++;
            this.executed++;
          }
          const result = this.step(frame, op);
          if (result) return result;
        } catch (cause) {
          if (this.frames.length === floor) throw cause;
          cause = this.dispatchFault(cause);
          if (cause instanceof Crossing) {
            this.unwind(cause.transfer);
            continue;
          }
          const message = cause instanceof Error ? cause.message : String(cause);
          this.unwind({ error: Error(op.span.file + ':' + op.span.start + ': ' + message, { cause }) });
        }
      }
    } finally {
      restoreTypes();
      release?.();
      this.frames.length = floor;
      this.dynamic.length = dynamic;
      this.floor = previous;
      this.running = outer;
      if (!outer) {
        this.storage?.reservation.leave();
        this.recoveryExit = undefined;
        this.prune();
      }
    }
  }
}
