import { tk, type AnyValue as Value, type Block, type Edge } from '@go-go-golems/compiler-toolkit';
import { builtins } from './builtins.ts';
import type { Words } from './ir.ts';
import { fail, STACK_LIMIT } from './parse.ts';

type Reference = { kind: 'label' | 'dataoffset' | 'datasize'; target: string };
export type Instruction = {
  at: string;
  name: string;
  opcode: number;
  label?: string;
  immediate?: bigint | Reference;
};

const continuation = Symbol('continuation');
const discarded = Symbol('unused result');
type Slot = Value | typeof continuation | typeof discarded;
type Slots = Slot[]; // Bottom first.
type Frame = { peak: number; calls: { target: string; base: number; at: string }[] };

export function schedule(m: Words): Instruction[] {
  const code: Instruction[] = [], pending = new Set(['main']), frames = new Map<string, Frame>();
  let at = '1:1', stack: Slots, frame: Frame;
  function emit(name: string, opcode: number, fields: Partial<Instruction> = {}) {
    code.push({ at, name, opcode, ...fields });
  }
  function height(n: number) {
    if (n > STACK_LIMIT) fail(at, 'EVM stack exceeds 1024 words');
    frame.peak = Math.max(frame.peak, n);
  }
  function push(immediate: bigint | Reference) {
    const width = typeof immediate !== 'bigint' ? 2 : immediate === 0n ? 0 : Math.ceil(immediate.toString(16).length / 2);
    emit('PUSH' + width, 0x5f + width, { immediate });
  }
  function label(id: string) {
    emit('JUMPDEST', 0x5b, { label: id });
  }
  function jump(target: string, conditional = false) {
    height(stack.length + 1);
    push({ kind: 'label', target });
    emit(conditional ? 'JUMPI' : 'JUMP', conditional ? 0x57 : 0x56);
  }
  function swap(index: number) {
    const top = stack.length - 1, n = top - index;
    if (!n) return;
    if (n > 16) fail(at, 'stack too deep for SWAP' + n + ' (maximum SWAP16)');
    emit('SWAP' + n, 0x8f + n);
    const value: Slot = stack[index];
    stack[index] = stack[top];
    stack[top] = value;
  }

  // Reconcile identities, including aliases on parallel edges. First remove
  // excess occurrences, then duplicate missing ones. Each final exchange fixes
  // one more bottom slot and never reaches back into the fixed prefix.
  function arrange(want: Slots) {
    const need = new Map<Slot, number>();
    for (const slot of want) need.set(slot, (need.get(slot) ?? 0) + 1);
    for (let i = stack.length - 1; i >= 0; i--) {
      const slot = stack[i], count = need.get(slot) ?? 0;
      if (count) need.set(slot, count - 1);
      else {
        swap(i);
        emit('POP', 0x50);
        stack.pop();
      }
    }
    for (const [slot, count] of need) for (let i = 0; i < count; i++) {
      const index = stack.lastIndexOf(slot), n = stack.length - index;
      if (index < 0) fail(at, 'missing stack operand');
      if (n > 16) fail(at, 'stack too deep for DUP' + n + ' (maximum DUP16)');
      emit('DUP' + n, 0x7f + n);
      height(stack.push(slot));
    }
    for (let i = 0; i < want.length - 1; i++) if (stack[i] !== want[i]) {
      swap(stack.lastIndexOf(want[i]));
      swap(i);
    }
  }

  // The caller leaves its own live words under the frame. Callee entry sees
  // reversed arguments followed by a continuation. A return leaves the
  // declared outputs in order and consumes the continuation with JUMP.
  function invoke(v: Value) {
    const { callee, count } = v.attrs;
    pending.add(callee);
    const resume = 'return/' + code.length;
    frame.calls.push({ target: callee, base: stack.length - v.args.length, at });
    push({ kind: 'label', target: resume });
    stack.push(continuation);
    jump(callee);
    label(resume);
    stack.length -= v.args.length + 1;
    if (count === 1) stack.push(v);
    else if (count > 1) {
      const results: Slots = Array(count).fill(discarded);
      for (const pick of v.uses) {
        if (pick.kind !== 'pick' || pick.block !== v.block || results[pick.attrs.slot] !== discarded)
          fail(at, 'expected one local projection per call result');
        results[pick.attrs.slot] = pick;
      }
      stack.push(...results);
    }
  }

  for (const name of pending) {
    const fn = m.fn(name), entry = name === 'main';
    const live = tk.std.liveness(fn);
    const prefix: Slots = entry ? [] : [continuation];
    const incoming = (block: Block<any>, args: Value[]) => [...prefix, ...live.liveIn(block), ...args];
    const target = (block: Block<any>) => block === fn.entry ? name : name + '/' + block.name;
    frame = { peak: 0, calls: [] };
    frames.set(name, frame);

    function edge(e: Edge) {
      arrange(incoming(e.block, e.args));
      jump(target(e.block));
    }
    function branch(v: Value) {
      const edges: Edge[] = v.edges;
      if (v.kind === 'jump') return edge(edges[0]);
      const saved = stack.slice(0, -1); // without the condition or selector
      const stubs = edges.slice(0, -1).map((_, i) => 'edge/' + code.length + '/' + i);
      if (v.kind === 'switch') {
        for (const [i, key] of v.attrs.cases.entries()) {
          height(stack.length + 2);
          emit('DUP1', 0x80);
          push(key);
          emit('EQ', 0x14);
          jump(stubs[i], true);
        }
        emit('POP', 0x50);
      } else jump(stubs[0], true);
      stack = saved.slice();
      edge(edges[edges.length - 1]);
      stubs.forEach((stub, i) => {
        label(stub);
        if (v.kind === 'switch') emit('POP', 0x50);
        stack = saved.slice();
        edge(edges[i]);
      });
    }

    for (const block of tk.std.depthFirst(fn).rpo) {
      stack = block === fn.entry ? [...fn.params].reverse() : incoming(block, block.params);
      if (!entry && block === fn.entry) stack.push(continuation);
      height(stack.length);
      // Count a successor's live-ins as uses at the edge, even if a value
      // crosses this block without appearing as an explicit operand.
      const vs = block.values().filter(v => v.kind !== 'arg' && v.kind !== 'pick');
      at = vs[0].loc?.where ?? fn.name;
      if (!entry || block !== fn.entry) label(target(block));
      const last = new Map<Slot, number>();
      vs.forEach((v, i) => v.args.forEach(a => last.set(a, i)));
      const term = block.terminator!;
      for (const e of term.edges as Edge[]) {
        for (const a of incoming(e.block, e.args)) last.set(a, vs.length);
      }
      for (const [i, v] of vs.entries()) {
        at = v.loc?.where ?? v.origin()[0]?.loc?.where ?? at;
        if (v.kind === 'ret') {
          if (entry) emit('STOP', 0x00);
          else {
            arrange([...v.args, continuation]);
            emit('JUMP', 0x56);
          }
          continue;
        }
        const operands = v.op.terminator ? v.own : v.args;
        const keep = stack.filter(slot => slot === continuation || (last.get(slot) ?? -1) > i);
        arrange([...keep, ...operands.slice().reverse()]);
        if (v.kind === 'jump' || v.kind === 'br' || v.kind === 'switch') {
          branch(v);
        } else if (v.kind === 'invoke') {
          invoke(v);
        } else {
          if (v.kind === 'const') push(v.attrs.value);
          else if (v.kind === 'datasize' || v.kind === 'dataoffset') push({ kind: v.kind, target: v.attrs.path });
          else {
            if (!v.kind.startsWith('evm.')) fail(at, 'cannot emit ' + v.kind);
            const op = v.kind.slice('evm.'.length);
            const builtin = builtins.get(op) ?? fail(at, 'cannot emit ' + v.kind);
            emit(op === 'datacopy' ? 'CODECOPY' : op.toUpperCase(), builtin.opcode);
          }
          stack.length -= operands.length;
          if (v.hasResult) stack.push(v);
        }
        height(stack.length);
      }
    }
  }
  // Accumulate the caller prefix on static call paths. Recursive backedges
  // have a dynamic depth, which remains subject to the VM's stack bound.
  const calls = tk.view.graph({ nodes: [...pending], entry: 'main', succ: n => frames.get(n)!.calls.map(c => c.target) });
  const done = new Set<string>();
  for (const n of tk.std.depthFirst(calls).postorder) {
    const f = frames.get(n)!;
    for (const c of f.calls) {
      if (!done.has(c.target)) continue;
      f.peak = Math.max(f.peak, c.base + frames.get(c.target)!.peak);
      if (f.peak > STACK_LIMIT) fail(c.at, 'call stack exceeds 1024 words');
    }
    done.add(n);
  }
  return code;
}
