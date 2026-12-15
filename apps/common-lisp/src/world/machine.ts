import type { Bytecode, Code, Instruction } from './bytecode.ts';
import type { Binding, Context } from './core.ts';
import type { Word } from './heap.ts';
import { eql, list, primitives, unpack } from './primitives.ts';
import type { World } from './world.ts';

type Packet = Word[];
type Call = { fn: Word; args: Word[] };
type Primitive = (args: Word[]) => Packet | Call;
type Destination =
  | { kind: 'block' | 'catch'; key: Word; pc: number; context: Context }
  | { kind: 'tagbody'; key: Word; targets: number[] };
type Transfer =
  | { destination: Control; packet: Packet; index?: number }
  | { error: Error };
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
};

function boxed(binding: Binding) {
  return binding.kind === 'function' || (binding.captured && binding.assigned);
}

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

/** A code pool is a traced vector. Its handle identifies non-traced host metadata. */
export class Machine {
  private readonly world: World;
  private readonly programs = new Map<Word, Bytecode>();
  private readonly host: Primitive[] = [];
  private collections = 0;
  private readonly frames: Frame[] = [];
  private readonly dynamic: { name: Word; value: Word }[] = [];
  private exitSerial = 0n;
  private executed = 0;
  private depth = 0;
  private calls = 0;
  private cells = 0;

  constructor(world: World) {
    this.world = world;
    const { heap, nil, t } = world;
    const install = (name: string, procedure: Primitive) => {
      const id = -this.host.push(procedure);
      world.symbol(world.cl(name)).function.set(heap.allocate('closure', [heap.integer(BigInt(id))]));
    };
    for (const [name, procedure] of primitives(world)) install(name, procedure);
    install('FUNCALL', ([fn, ...args]) => {
      if (fn === undefined) throw Error('FUNCALL requires a function');
      return { fn, args };
    });
    install('APPLY', ([fn, ...args]) => {
      if (!args.length) throw Error('APPLY requires a function and argument list');
      return { fn, args: args.slice(0, -1).concat(unpack(heap, args[args.length - 1])) };
    });
    install('SYMBOL-VALUE', args => {
      if (args.length !== 1) throw Error('SYMBOL-VALUE requires a symbol');
      return [this.value(args[0])];
    });
    install('BOUNDP', args => {
      if (args.length !== 1) throw Error('BOUNDP requires a symbol');
      return [this.bound(args[0]) ? t : nil];
    });
  }

  private prune() {
    const { heap } = this.world;
    const { collections } = heap.describe();
    if (this.collections === collections) return;
    this.collections = collections;
    for (const key of this.programs.keys()) if (!heap.alive(key)) this.programs.delete(key);
  }
  describe() {
    this.prune();
    return { programs: this.programs.size, instructions: this.executed, calls: this.calls,
      maximumDepth: this.depth, cells: this.cells, primitives: this.host.length };
  }
  private *roots() {
    for (const frame of this.frames) yield* roots(frame);
    for (const entry of this.dynamic) yield entry.value;
  }
  private binding(name: Word) {
    for (let i = this.dynamic.length - 1; i >= 0; i--)
      if (this.dynamic[i].name === name) return this.dynamic[i];
  }
  private value(name: Word) { return this.binding(name)?.value ?? this.world.symbol(name).value.get(); }
  private bound(name: Word) { return !!this.binding(name) || this.world.symbol(name).value.bound; }
  private assign(name: Word, value: Word) {
    const entry = this.binding(name);
    if (entry) entry.value = value;
    else this.world.symbol(name).value.set(value);
  }

  /** Suppliedness is distinct from the value NIL. Defaults execute as bytecode. */
  private arguments(code: Code, actual: Word[]) {
    const supplied = new Map<number, Word>();
    let i = 0;
    if (actual.length < code.required.length) throw Error('too few arguments');
    for (const id of code.required) supplied.set(id, actual[i++]);
    for (const id of code.optional) if (i < actual.length) supplied.set(id, actual[i++]);
    if (code.keys) {
      if ((actual.length - i) % 2) throw Error('odd number of keyword arguments');
      const pairs = new Map<Word, Word>();
      for (; i < actual.length; i += 2) if (!pairs.has(actual[i])) pairs.set(actual[i], actual[i + 1]);
      const allow = this.world.keyword('ALLOW-OTHER-KEYS');
      const permit = code.allowOtherKeys || (pairs.get(allow) ?? this.world.nil) !== this.world.nil;
      for (const { keyword, id } of code.keys) {
        if (pairs.has(keyword)) supplied.set(id, pairs.get(keyword)!);
      }
      if (!permit) for (const key of pairs.keys()) {
        if (key !== allow && !code.keys.some(k => k.keyword === key)) throw Error('unknown keyword argument');
      }
    } else if (code.rest === undefined && i < actual.length) throw Error('too many arguments');
    if (code.rest !== undefined) {
      const start = code.required.length + code.optional.length;
      supplied.set(code.rest, list(this.world.heap, actual.slice(start)));
    }
    return supplied;
  }

  /** FUNCALL and APPLY redirect this loop without borrowing host stack space. */
  private invoke(fn: Word, args: Word[]): Packet | undefined {
    const { heap } = this.world;
    for (;;) {
      if (heap.kind(fn) === 'symbol') fn = this.world.symbol(fn).function.get();
      if (heap.kind(fn) !== 'closure') throw Error('expected a function');
      const id = Number(heap.integerValue(heap.get(fn, 0)));
      this.calls++;
      if (id < 0) {
        const value = this.host[-1 - id](args);
        if (Array.isArray(value)) return value;
        fn = value.fn;
        args = value.args;
        continue;
      }
      const pool = heap.get(fn, 1);
      const program = this.programs.get(pool);
      if (!program) throw Error('unknown code pool');
      const code = program.functions[id];
      const slots = new Map<number, Word>();
      code.captures.forEach((slot, i) => slots.set(slot, heap.get(fn, i + 2)));
      const supplied = this.arguments(code, args);
      this.frames.push({ code, program, pool, pc: 0, stack: [], args: supplied, slots, locals: [],
        dynamic: this.dynamic.length, controls: [] });
      this.depth = Math.max(this.frames.length, this.depth);
      return undefined;
    }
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
    else if (b.kind === 'function' && f.slots.has(id)) this.world.heap.set(f.slots.get(id)!, 0, value);
    else this.slot(f, id, boxed(b) ? this.cell(value) : value);
  }
  private enter(f: Frame, entry: Destination | { kind: 'scope' } | { kind: 'protect'; pc: number }) {
    f.controls.push({ depth: f.stack.length, locals: f.locals.length, dynamic: this.dynamic.length, ...entry });
  }
  private restore(f: Frame, entry: Control) {
    this.dynamic.length = entry.dynamic;
    while (f.locals.length > entry.locals) f.slots.delete(f.locals.pop()!);
  }

  // Abandon intervening destinations at initiation, before the first cleanup.
  private target(kind: Destination['kind'], key: Word): Control {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const { controls } = this.frames[i];
      for (let j = controls.length - 1; j >= 0; j--) {
        const c = controls[j];
        if (!('key' in c) || c.abandoned) continue;
        if (c.kind === kind && (kind === 'catch' ? eql(this.world.heap, key, c.key) : c.key === key)) return c;
        c.abandoned = true;
      }
    }
    throw Error(kind === 'catch' ? 'unmatched throw' : 'inactive lexical exit');
  }

  private unwind(transfer: Transfer) {
    while (this.frames.length) {
      const f = this.frames[this.frames.length - 1];
      while (f.controls.length) {
        const record = f.controls.pop()!;
        f.stack.length = record.depth;
        if ('destination' in transfer && record === transfer.destination) {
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
        stack.push([boxed(f.program.bindings[op.id]) ? heap.get(value, 0) : value]);
        break;
      }
      case 'global': stack.push([this.value(op.name)]); break;
      case 'function': stack.push([world.symbol(op.name).function.get()]); break;
      case 'set': {
        const value = stack[stack.length - 1][0];
        if (typeof op.target === 'bigint') this.assign(op.target, value);
        else if (boxed(f.program.bindings[op.target])) heap.set(slots.get(op.target)!, 0, value);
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
        const args = stack.slice(start + 1).flat();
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
        this.frames.pop();
        if (!this.frames.length) return packet;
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

  run(program: Bytecode): Word[] {
    const { heap } = this.world;
    const release = heap.roots(() => this.roots());
    try {
      const pool = heap.allocate('vector', program.literals);
      this.programs.set(pool, program);
      const entry = heap.allocate('closure', [0n, pool]);
      this.invoke(entry, []);
      for (;;) {
        const frame = this.frames[this.frames.length - 1];
        const op = frame.code.instructions[frame.pc++];
        this.executed++;
        try {
          const result = this.step(frame, op);
          if (result) return result;
        } catch (cause) {
          if (!this.frames.length) throw cause;
          const message = cause instanceof Error ? cause.message : String(cause);
          this.unwind({ error: Error(op.span.file + ':' + op.span.start + ': ' + message, { cause }) });
        }
      }
    } finally {
      release();
      this.frames.length = this.dynamic.length = 0;
      this.prune();
    }
  }
}
