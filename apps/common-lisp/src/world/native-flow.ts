import { tk } from '@go-go-golems/compiler-toolkit';
import { walkBytecode, type Bytecode, type BytecodePoint, type Instruction } from './bytecode.ts';
import { effect, type NativeFlow, type NativeFunction, type NativePoint } from './native-abi.ts';

type Schedule = ReadonlyMap<number, BytecodePoint>;

function same(a: readonly number[], b: readonly number[]) {
  return a === b || (a.length === b.length && b.every((id, i) => a[i] === id));
}

/** A callback or condition handler can use an enclosing destination. The
 * first protect intercepts a transfer to anything farther out. Its cleanup
 * runs in the pending region and cannot re-enter the same protect. */
function transfers(code: readonly Instruction[], schedule: Schedule, pc: number) {
  const op = code[pc], region = schedule.get(pc)!.region;
  // Publication precedes the service. Even a scope change can fail in the
  // observer, in which case the old control stack determines the cleanup.
  function withFailure(destination?: number) {
    const exits = destination === undefined ? [] : [destination];
    for (let r = region; r; r = r.outer) {
      if (r.op !== 'protect') continue;
      if (r.pc !== destination) exits.push(r.pc);
      break;
    }
    return exits;
  }
  switch (op.op) {
    case 'scope': case 'leave': case 'catch': case 'block': case 'tagbody':
    case 'protect': case 'cleanup': case 'done': return withFailure();
  }
  // A local key is exact only up to the first pending cleanup. Machine.target
  // can already have abandoned older keys. Trying one signals CONTROL-ERROR
  // before unwinding, so a handler may choose any visible destination.
  if (op.op === 'go' || op.op === 'return') {
    let cleanup: number | undefined;
    for (let r = region; r && r.op !== 'pending'; r = r.outer) {
      if (r.op === 'protect') cleanup ??= r.pc;
      const decl = code[r.start];
      if (decl.op === 'block' && op.op === 'return' && decl.id === op.id) return withFailure(cleanup ?? decl.pc);
      if (decl.op === 'tagbody' && op.op === 'go' && decl.id === op.id) return withFailure(cleanup ?? decl.targets[op.index]);
    }
  }
  const targets = new Set<number>();
  for (let r = region; r; r = r.outer) {
    if (r.op === 'pending' || r.op === 'scope') continue;
    for (const to of schedule.get(r.start)!.targets) targets.add(to);
    if (r.op === 'protect') break;
  }
  return [...targets];
}

/** Machine.bind initializes a reserved function cell in place. A captured
 * variable's initial bind allocates a slot even when that slot holds a cell.
 * Later stores through a cell use its handle and never kill that handle. */
function storage(program: Bytecode, op: Instruction) {
  const uses: number[] = [], creates: number[] = [];
  switch (op.op) {
    case 'read': case 'return': case 'go': uses.push(op.id); break;
    case 'closure':
      for (const id of program.functions[op.id].captures) uses.push(id);
      break;
    case 'set':
      if (typeof op.target === 'number') {
        if (program.bindings[op.target].indirect) uses.push(op.target);
        else return { uses, creates, overwrite: op.target };
      }
      break;
    case 'block': case 'tagbody': creates.push(op.id); break;
    case 'reserve': for (const id of op.ids) creates.push(id); break;
    case 'bind': case 'mvBind':
      for (const id of op.ids) {
        const b = program.bindings[id];
        if (b.kind === 'special') continue;
        if (b.kind === 'function' && b.indirect) uses.push(id);
        else creates.push(id);
      }
      break;
  }
  return { uses, creates };
}

function analyze(program: Bytecode, id: number, schedule: Schedule): NativeFunction {
  const fn = program.functions[id];
  const resumes = new Set([0]);
  const slots = new Map<number, readonly number[]>([[0, [...fn.captures]]]);
  const points = new Map<number, Omit<NativePoint, 'live'> & ReturnType<typeof storage>>();
  let edges = 0;

  // Regions are shared by their incoming paths. At a leave, restore the slots
  // from just before the opener. Tagbody alone retains its key on transfer.
  function join(pc: number, active: readonly number[]) {
    const before = slots.get(pc);
    if (!before) slots.set(pc, active);
    else if (!same(before, active)) throw Error('native function ' + id + ': inconsistent slots at ' + pc);
  }
  for (const [pc, state] of schedule) {
    const op = fn.instructions[pc], active = slots.get(pc)!;
    const access = storage(program, op);
    const check = (slot: number) => {
      if (!active.includes(slot)) throw Error('native function ' + id + ' instruction ' + pc + ': inactive slot ' + slot);
    };
    access.uses.forEach(check);
    if (access.overwrite !== undefined) check(access.overwrite);
    const next = op.op === 'leave' ? slots.get(state.region!.start)!
      : access.creates.length ? [...active, ...access.creates] : active;
    const kind = effect(program, op);
    for (const to of state.normal) {
      join(to, next);
      if (kind !== 'direct') resumes.add(to);
    }
    for (const to of state.targets) {
      join(to, op.op === 'tagbody' ? next : active);
      resumes.add(to);
    }
    const nonlocal = kind === 'direct' ? [] : transfers(fn.instructions, schedule, pc);
    edges += state.normal.length + nonlocal.length;
    points.set(pc, { pc, depth: state.depth, normal: state.normal, nonlocal, active, effect: kind, ...access });
  }

  const nodes = [...points.keys()].sort((a, b) => a - b);
  const graph = tk.view.graph({ nodes, entry: 0, succ(pc) {
    const point = points.get(pc)!;
    return [...point.normal, ...point.nonlocal];
  } });
  const live = tk.std.dataflow<number, Set<number>>(graph, {
    ...tk.lattice.sets, dir: 'backward',
    // A destination can also be entered by the machine. Only verified PCs
    // occur in this view. Each edge can propagate each binding once.
    coverage: 'all', max: nodes.length + edges * program.bindings.length,
    transfer(pc, out) {
      const { uses, creates, overwrite } = points.get(pc)!;
      const before = new Set(out);
      for (const slot of creates) before.delete(slot);
      if (overwrite !== undefined) before.delete(overwrite);
      for (const slot of uses) before.add(slot);
      return before;
    },
  });
  const result = new Map<number, NativePoint>();
  for (const pc of nodes) {
    const { uses, creates, overwrite, ...point } = points.get(pc)!;
    const needed = live.in(pc);
    const roots = point.active.filter(slot => needed.has(slot));
    if (roots.length !== needed.size) throw Error('native function ' + id + ': missing live slot at ' + pc);
    result.set(pc, { ...point, live: roots });
  }
  return { id, points: result, resumes: [...resumes].sort((a, b) => a - b) };
}

/** Derive language-level points before deciding on a physical frame layout. */
export function nativeFlow(program: Bytecode): NativeFlow {
  const functions: NativeFunction[] = [];
  walkBytecode(program, (id, schedule) => functions.push(analyze(program, id, schedule)));
  return { program, functions };
}

/** Re-derive from the instructions so a modified graph cannot validate its
 * own depths, successors or liveness. Check one function at a time. */
export function verifyNativeFlow(flow: NativeFlow): void {
  if (flow.functions.length !== flow.program.functions.length) throw Error('native flow: wrong function count');
  walkBytecode(flow.program, (id, schedule) => {
    const fn = flow.functions[id], expected = analyze(flow.program, id, schedule);
    const label = 'native function ' + id;
    if (fn?.id !== id) throw Error(label + ': incorrect function identity');
    if (!same(fn.resumes, expected.resumes)) throw Error(label + ': incorrect resume destinations');
    if (fn.points.size !== expected.points.size) throw Error(label + ': incorrect reachable points');
    for (const [pc, want] of expected.points) {
      const point = fn.points.get(pc), where = label + ' instruction ' + pc;
      if (point?.pc !== pc) throw Error(where + ': missing or misplaced point');
      if (point.depth !== want.depth) throw Error(where + ': incorrect packet depth');
      if (point.effect !== want.effect) throw Error(where + ': incorrect effect');
      for (const field of ['normal', 'nonlocal', 'active', 'live'] as const)
        if (!same(point[field], want[field])) throw Error(where + ': incorrect ' + field + ' map');
    }
  });
}
