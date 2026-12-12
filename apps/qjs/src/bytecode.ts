// bytecode.ts — QuickJS's bytecode as apps/qjs reads it (CTK-JS-020 design-doc/01 §2.4, §6.1): the opcode table
// parsed from QuickJS's own quickjs-opcode.h, the functions the program's --dump mode prints (c/ctk-qjs-dump.c), a
// linear decoder and disassembler, and the walk of compute_stack_size (quickjs.c:35636) replicated: the stack depth and
// the enclosing catch position at every pc, checked against the stack_size QuickJS computed, and the leaders.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** one opcode of quickjs-opcode.h: `DEF(id, size, n_pop, n_push, fmt)`; `code` is its value in the final bytecode */
export interface OpInfo {
  name: string;
  code: number;
  size: number;
  nPop: number;
  nPush: number;
  fmt: string;
}

/** the opcodes of the final bytecode: the `DEF` lines in order (the short opcodes included: SHORT_OPCODES is 1 in
 * quickjs.c), the temporary `def` ones left out (they share values with the short opcodes and never reach the final
 * bytecode) */
export function parseOpcodes(header: string): OpInfo[] {
  const ops: OpInfo[] = [];
  for (const m of header.matchAll(/^DEF\(\s*(\w+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\w+)\s*\)/gm))
    ops.push({ name: m[1], code: ops.length, size: Number(m[2]), nPop: Number(m[3]), nPush: Number(m[4]), fmt: m[5] });
  return ops;
}

const tables = new Map<string, OpInfo[]>();
/** the opcode table of the QuickJS source tree `src` (cached) */
export function opcodeTable(src: string): OpInfo[] {
  let t = tables.get(src);
  if (!t) tables.set(src, (t = parseOpcodes(readFileSync(join(src, 'quickjs-opcode.h'), 'utf8'))));
  return t;
}

/** one function as the program's --dump mode prints it: the header fields the interpreter reads, the bytecode (hex) */
export interface DumpedFunction {
  id: number;
  /** the function whose constant pool holds it; -1 for the top level */
  parent: number;
  name: string;
  func_kind: number;
  js_mode: number;
  arg_count: number;
  var_count: number;
  defined_arg_count: number;
  stack_size: number;
  var_ref_count: number;
  closure_var_count: number;
  cpool_count: number;
  byte_code_len: number;
  /** per argument, then per local: 1 when a closure captures it */
  captured: number[];
  code: string;
}

/** the functions of a dump (one JSON object per line) */
export function parseDump(text: string): DumpedFunction[] {
  return text
    .split('\n')
    .filter(l => l.startsWith('{'))
    .map(l => JSON.parse(l) as DumpedFunction);
}

/** the bytecode of a dumped function */
export function codeOf(fn: DumpedFunction): Uint8Array {
  const b = new Uint8Array(fn.code.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(fn.code.slice(2 * i, 2 * i + 2), 16);
  return b;
}

const u16 = (c: Uint8Array, p: number) => c[p] | (c[p + 1] << 8);
const i16 = (c: Uint8Array, p: number) => (u16(c, p) << 16) >> 16;
const i32 = (c: Uint8Array, p: number) => c[p] | (c[p + 1] << 8) | (c[p + 2] << 16) | (c[p + 3] << 24);
const i8 = (c: Uint8Array, p: number) => (c[p] << 24) >> 24;

/** one instruction: its pc, opcode and operands as the format reads them; `target` for a jump, `label` operands */
export interface Insn {
  pc: number;
  op: OpInfo;
  /** the operands, in the format's order (atoms as their numbers in this runtime) */
  args: number[];
  /** the pc a jump or a catch names */
  target?: number;
}

/** the operands of the instruction at `pc` by its format (quickjs.c's dump_byte_code reads them the same way) */
function operands(c: Uint8Array, pc: number, op: OpInfo): { args: number[]; target?: number } {
  const p = pc + 1;
  switch (op.fmt) {
    case 'u8':
    case 'loc8':
    case 'const8':
      return { args: [c[p]] };
    case 'i8':
      return { args: [i8(c, p)] };
    case 'label8':
      return { args: [], target: p + i8(c, p) };
    case 'u16':
    case 'npop':
    case 'loc':
    case 'arg':
    case 'var_ref':
      return { args: [u16(c, p)] };
    case 'i16':
      return { args: [i16(c, p)] };
    case 'label16':
      return { args: [], target: p + i16(c, p) };
    case 'npop_u16':
      return { args: [u16(c, p), u16(c, p + 2)] };
    case 'u32':
    case 'i32':
    case 'const':
    case 'atom':
      return { args: [op.fmt === 'u32' || op.fmt === 'atom' ? i32(c, p) >>> 0 : i32(c, p)] };
    case 'label':
      return { args: [], target: p + i32(c, p) };
    case 'atom_u8':
      return { args: [i32(c, p) >>> 0, c[p + 4]] };
    case 'atom_u16':
      return { args: [i32(c, p) >>> 0, u16(c, p + 4)] };
    case 'atom_label_u8':
      return { args: [i32(c, p) >>> 0, c[p + 8]], target: p + 4 + i32(c, p + 4) };
    case 'atom_label_u16':
      return { args: [i32(c, p) >>> 0, u16(c, p + 8)], target: p + 4 + i32(c, p + 4) };
    case 'label_u16':
      return { args: [u16(c, p + 4)], target: p + i32(c, p) };
    default:
      return { args: [] };
  }
}

/** the instructions in order (the bytecode decodes linearly: each opcode's size is its whole length) */
export function decode(code: Uint8Array, ops: OpInfo[]): Insn[] {
  const out: Insn[] = [];
  for (let pc = 0; pc < code.length; ) {
    const op = ops[code[pc]];
    if (!op || op.code === 0) throw new Error(`invalid opcode ${code[pc]} at pc ${pc}`);
    if (pc + op.size > code.length) throw new Error(`${op.name} at pc ${pc} runs past the end (${code.length})`);
    out.push({ pc, op, ...operands(code, pc, op) });
    pc += op.size;
  }
  return out;
}

/** what the walk finds: per pc the stack depth on entry and the enclosing catch position (-1: none), both -1/-2 where
 * the walk does not reach; the deepest stack; the leaders (pcs that start a basic block) */
export interface Walk {
  depth: Int32Array;
  catchPos: Int32Array;
  maxDepth: number;
  leaders: number[];
}

/**
 * compute_stack_size (quickjs.c:35636-35835) replicated: a walk from pc 0 that records each reached pc's stack depth
 * and catch position, refuses a second arrival with a different one (ss_check), and follows each opcode's successors
 * as that function does. QuickJS stores the deepest stack it saw as the function's stack_size, so `maxDepth` must equal
 * the dumped stack_size.
 */
export function walk(code: Uint8Array, ops: OpInfo[]): Walk {
  const n = code.length;
  const depth = new Int32Array(n).fill(-1);
  const catchPos = new Int32Array(n).fill(-2);
  const leaders = new Set<number>([0]);
  const work: number[] = [];
  let maxDepth = 0;
  const op = (name: string): number => {
    const o = ops.find(x => x.name === name);
    if (!o) throw new Error(`no opcode ${name}`);
    return o.code;
  };
  const OP = Object.fromEntries(
    ['call0', 'catch', 'for_of_start', 'for_await_of_start', 'drop', 'nip', 'nip1', 'iterator_close', 'nip_catch'].map(k => [k, op(k)]),
  );
  const ends = new Set(['tail_call', 'tail_call_method', 'return', 'return_undef', 'return_async', 'throw', 'throw_error', 'ret'].map(op));
  const check = (pos: number, d: number, c: number, from: number): void => {
    if (pos < 0 || pos >= n) throw new Error(`pc ${from}: a successor ${pos} out of the bytecode (${n})`);
    if (d > maxDepth) maxDepth = d;
    if (depth[pos] >= 0) {
      if (depth[pos] !== d) throw new Error(`inconsistent stack size at pc ${pos}: ${depth[pos]} and ${d} (from pc ${from})`);
      if (catchPos[pos] !== c) throw new Error(`inconsistent catch position at pc ${pos}: ${catchPos[pos]} and ${c} (from pc ${from})`);
      return;
    }
    depth[pos] = d;
    catchPos[pos] = c;
    work.push(pos);
  };
  check(0, 0, -1, -1);
  while (work.length) {
    const pos = work.pop()!;
    let stack = depth[pos];
    let c = catchPos[pos];
    const o = ops[code[pos]];
    if (!o || o.code === 0) throw new Error(`invalid opcode ${code[pos]} at pc ${pos}`);
    let next = pos + o.size;
    let nPop = o.nPop;
    if (o.fmt === 'npop' || o.fmt === 'npop_u16') nPop += u16(code, pos + 1);
    else if (o.fmt === 'npopx') nPop += o.code - OP.call0;
    if (stack < nPop) throw new Error(`stack underflow at pc ${pos} (${o.name})`);
    stack += o.nPush - nPop;
    if (stack > maxDepth) maxDepth = stack;
    const branch = (target: number, d: number): void => {
      leaders.add(target);
      check(target, d, c, pos);
    };
    if (ends.has(o.code)) {
      if (next < n) leaders.add(next);
      continue;
    }
    switch (o.name) {
      case 'goto':
        next = pos + 1 + i32(code, pos + 1);
        leaders.add(next);
        if (pos + o.size < n) leaders.add(pos + o.size);
        break;
      case 'goto16':
        next = pos + 1 + i16(code, pos + 1);
        leaders.add(next);
        if (pos + o.size < n) leaders.add(pos + o.size);
        break;
      case 'goto8':
        next = pos + 1 + i8(code, pos + 1);
        leaders.add(next);
        if (pos + o.size < n) leaders.add(pos + o.size);
        break;
      case 'if_true8':
      case 'if_false8':
        branch(pos + 1 + i8(code, pos + 1), stack);
        leaders.add(next);
        break;
      case 'if_true':
      case 'if_false':
        branch(pos + 1 + i32(code, pos + 1), stack);
        leaders.add(next);
        break;
      case 'gosub':
        branch(pos + 1 + i32(code, pos + 1), stack + 1);
        leaders.add(next);
        break;
      case 'with_get_var':
      case 'with_delete_var':
        branch(pos + 5 + i32(code, pos + 5), stack + 1);
        leaders.add(next);
        break;
      case 'with_make_ref':
      case 'with_get_ref':
        branch(pos + 5 + i32(code, pos + 5), stack + 2);
        leaders.add(next);
        break;
      case 'with_put_var':
        branch(pos + 5 + i32(code, pos + 5), stack - 1);
        leaders.add(next);
        break;
      case 'catch':
        branch(pos + 1 + i32(code, pos + 1), stack);
        c = pos;
        break;
      case 'for_of_start':
      case 'for_await_of_start':
        c = pos;
        break;
      case 'drop':
      case 'nip':
      case 'nip1':
      case 'iterator_close': {
        const level = o.name === 'drop' ? stack : o.name === 'iterator_close' ? stack + 2 : stack - 1;
        // the catch offset is on the marker's own slot for catch, one above it for for_of_start (quickjs.c's note)
        if (c >= 0) {
          let l = depth[c];
          if (code[c] !== OP.catch) l++;
          if (level === l) c = catchPos[c];
        }
        break;
      }
      case 'nip_catch':
        if (c < 0) throw new Error(`nip_catch without a catch at pc ${pos}`);
        stack = depth[c];
        if (code[c] !== OP.catch) stack++;
        stack++;
        c = catchPos[c];
        break;
    }
    check(next, stack, c, pos);
  }
  return { depth, catchPos, maxDepth, leaders: [...leaders].filter(p => p < n && depth[p] >= 0).sort((a, b) => a - b) };
}

/** a function's instructions with their depth and catch position, its leaders marked (the `bytecode` command) */
export function disassemble(fn: DumpedFunction, ops: OpInfo[]): string {
  const code = codeOf(fn);
  const w = walk(code, ops);
  const lead = new Set(w.leaders);
  const lines = [
    `function ${fn.name || '<anonymous>'} (#${fn.id}${fn.parent >= 0 ? `, in #${fn.parent}` : ''}): ${fn.arg_count} args, ${fn.var_count} locals, stack ${fn.stack_size} (walk: ${w.maxDepth}), ${fn.var_ref_count} captured, ${fn.closure_var_count} closure vars, kind ${fn.func_kind}, ${code.length} bytes`,
    '     pc  depth catch  instruction',
  ];
  for (const i of decode(code, ops)) {
    const d = w.depth[i.pc];
    const ops2 = [...i.args.map(String), ...(i.target !== undefined ? [`->${i.target}`] : [])].join(' ');
    lines.push(`${lead.has(i.pc) ? '>' : ' '}${String(i.pc).padStart(6)} ${d < 0 ? '    -' : String(d).padStart(5)} ${w.catchPos[i.pc] < -1 ? '    -' : String(w.catchPos[i.pc]).padStart(5)}  ${i.op.name}${ops2 ? ' ' + ops2 : ''}`);
  }
  return lines.join('\n');
}

/** the walk on every function of a dump: the functions whose walk fails or disagrees with QuickJS's stack_size */
export function checkWalks(fns: DumpedFunction[], ops: OpInfo[]): { fn: DumpedFunction; error: string }[] {
  const bad: { fn: DumpedFunction; error: string }[] = [];
  for (const fn of fns) {
    try {
      const w = walk(codeOf(fn), ops);
      if (w.maxDepth !== fn.stack_size) bad.push({ fn, error: `walk's deepest stack ${w.maxDepth}, stack_size ${fn.stack_size}` });
    } catch (e) {
      bad.push({ fn, error: (e as Error).message });
    }
  }
  return bad;
}
