// lift.ts — the tape (stack code with structured control) to the `typed` IR (a CFG of statements over value trees),
// built with the toolkit's builder. A port of the workbench's src/typed/lift.ts (`lift`, `inferLocalTypes`,
// `prune`), lifting the front end's tape.
//
// The operand stack holds pending trees (plain objects); a tree becomes IR values when the statement that uses it is
// built, operands first, just before the statement. The stack is materialized into temporaries wherever evaluation
// order could change: before a local it reads is assigned, before memory changes, before a call, around control.
// Every value records its source position (`b.loc`), so its trace ends at the line it came from.

import type { TypedBlock, TypedFn, TypedModule, TypedValue, LocalInfo, Signature } from '../ir.ts';
import { Typed, typeClass } from '../ir.ts';
import { row, F32 as TAPE_F32, I32 as TAPE_I32 } from './tape.ts';
import type { TapeFunction, TapeProgram } from './parser.ts';

type TC = 'i32' | 'f32';

/** a lifting failure (an operation the lifter does not take, a local given values of both classes) */
export class LiftError extends Error {
  declare code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LiftError';
    this.code = code;
  }
}

const BINOPS: Readonly<Record<string, string>> = {
  'i32.add': 'add', 'i32.sub': 'sub', 'i32.mul': 'mul', 'i32.div_s': 'div', 'i32.rem_s': 'rem',
  'i32.div_u': 'divu', 'i32.rem_u': 'remu', 'i32.and': 'and', 'i32.or': 'or', 'i32.xor': 'xor',
  'i32.shl': 'shl', 'i32.shr_s': 'shr', 'i32.shr_u': 'shru', 'i32.eq': 'eq', 'i32.ne': 'ne',
  'i32.lt_s': 'lt', 'i32.gt_s': 'gt', 'i32.le_s': 'le', 'i32.ge_s': 'ge', 'i32.lt_u': 'ltu',
  'i32.ge_u': 'geu', 'i32.gt_u': 'gtu', 'i32.le_u': 'leu',
};
const F32_BINOPS: Readonly<Record<string, string>> = {
  'f32.add': 'fadd', 'f32.sub': 'fsub', 'f32.mul': 'fmul', 'f32.div': 'fdiv', 'f32.min_num': 'fmin',
  'f32.max_num': 'fmax', 'f32.copysign': 'fcopysign', 'f32.eq': 'feq', 'f32.ne': 'fne', 'f32.lt': 'flt',
  'f32.gt': 'fgt', 'f32.le': 'fle', 'f32.ge': 'fge',
};
const F32_UNOPS: Readonly<Record<string, string>> = {
  'f32.neg': 'fneg', 'f32.abs': 'fabs', 'f32.sqrt': 'fsqrt', 'f32.floor': 'ffloor', 'f32.ceil': 'fceil',
  'f32.trunc': 'ftrunc', 'f32.to_i32': 'f2i', 'f32.to_u32': 'f2u', 'i32.reinterpret_f32': 'f2bits',
  'f32.convert_i32_s': 'i2f', 'f32.convert_i32_u': 'u2f', 'f32.reinterpret_i32': 'bits2f',
};
const F32_RESULTS = new Set(['fadd', 'fsub', 'fmul', 'fdiv', 'fmin', 'fmax', 'fcopysign', 'fneg', 'fabs', 'fsqrt',
  'ffloor', 'fceil', 'ftrunc', 'i2f', 'u2f', 'bits2f']);

/** where a source offset is: the file and its line and column, and the text of that line */
export interface Where {
  (offset: number): { file: string; line: number; col: number; text: string };
}

/** Offset -> file, line, column and line text, over the concatenated program and its file map. */
export function positions(source: string, files: { name: string; start: number }[]): Where {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1);
  return (off: number) => {
    let lo = 0,
      hi = starts.length;
    while (lo + 1 < hi) {
      const m = (lo + hi) >> 1;
      if (starts[m] <= off) lo = m;
      else hi = m;
    }
    let file = files[0] ?? { name: 'main.typed', start: 0 };
    for (const f of files) if (f.start <= off) file = f;
    const fileLine = starts.findIndex(s => s >= file.start);
    const end = source.indexOf('\n', starts[lo]);
    return {
      file: file.name,
      line: lo + 1 - (fileLine < 0 ? 0 : fileLine),
      col: off - starts[lo] + 1,
      text: source.slice(starts[lo], end < 0 ? source.length : end).trim(),
    };
  };
}

type TapeOpAt = TapeFunction['operations'][number];

/**
 * The type class of every local of `f`: parameters and named locals as declared; every other local the class of the
 * values its `local.set`s store, found by simulating the operand stack's types until no local changes.
 */
export function inferLocalTypes(f: TapeFunction, signatures: readonly TapeFunction[]): TC[] {
  const n = Math.max(f.localCount, ...f.locals.map(l => l.index + 1));
  const declared: (TC | null)[] = new Array(n).fill(null);
  f.params.forEach((t, i) => (declared[i] = typeClass(t)));
  for (const l of f.locals) declared[l.index] = typeClass(l.type);
  const width = f.results ? f.results.length : 1;
  const blockType = (cell: number): TC | null => (cell === TAPE_F32 ? 'f32' : cell === TAPE_I32 ? 'i32' : null);
  type T = TC | '?';
  let known = declared.slice();
  for (let round = 0; ; round++) {
    const next = declared.slice(),
      conflicts: string[] = [];
    const stack: T[] = [],
      ctl: { height: number; type: TC | null; dead: boolean }[] = [];
    let dead = false;
    const pop = (k = 1) => stack.splice(Math.max(0, stack.length - k), k);
    for (const o of f.operations as TapeOpAt[]) {
      const op = o.op;
      if (op === 'block' || op === 'loop' || op === 'if') {
        if (op === 'if' && !dead) pop();
        ctl.push({ height: stack.length, type: blockType(o.operands[0]), dead });
        continue;
      }
      if (op === 'else') {
        const c = ctl[ctl.length - 1];
        stack.length = c.height;
        dead = c.dead;
        continue;
      }
      if (op === 'end') {
        const c = ctl.pop();
        if (!c) break;
        stack.length = c.height;
        dead = c.dead;
        if (c.type) stack.push(c.type);
        continue;
      }
      if (dead) continue;
      switch (op) {
        case 'local.get':
          stack.push(known[o.operands[0]] ?? '?');
          continue;
        case 'local.set': {
          const L = o.operands[0],
            [t] = pop();
          if (t === '?' || t === undefined) continue;
          if (next[L] === null) next[L] = t;
          else if (next[L] !== t) conflicts.push(`${f.name}: local ${L} is ${next[L]} and is given an ${t} (op ${o.ordinal})`);
          continue;
        }
        case 'call': {
          const callee = signatures[o.operands[0]];
          pop(callee ? callee.params.length : 0);
          if (callee) for (const r of callee.results ?? [callee.result]) stack.push(typeClass(r));
          continue;
        }
        case 'return':
          pop(width);
          dead = true;
          continue;
        case 'br':
        case 'unreachable':
          dead = true;
          continue;
        case 'drop':
          pop();
          continue;
      }
      const r = row(o.opcode);
      if (!r) continue;
      pop(r.pop?.length ?? 0);
      for (const p of r.push) stack.push(p === TAPE_F32 ? 'f32' : 'i32');
    }
    const settled = next.every((t, i) => t === known[i]);
    known = next;
    if (settled || round > n + 2) {
      if (conflicts.length) throw new LiftError('typeConflict', conflicts[0]);
      return known.map(t => t ?? 'i32');
    }
  }
}

/** a pending value: a tree of the operand stack, not yet IR values */
interface Node {
  op: string;
  args: Node[];
  attrs: Record<string, unknown>;
  type: TC;
  at: number | null;
}

/** Lift one function's tape into `mod` (its signature is already in the module's meta). */
export function lift(mod: TypedModule, prog: TapeProgram, f: TapeFunction, where: Where): TypedFn {
  const F = f.name;
  const types = inferLocalTypes(f, prog.functions);
  const named = new Map(f.locals.map(l => [l.index, l]));
  const locals: LocalInfo[] = [];
  const ensureLocal = (i: number) => {
    while (locals.length <= i) {
      const k = locals.length,
        l = named.get(k);
      locals.push(
        l
          ? { name: l.name, type: l.type, param: k < f.params.length, mutable: !!l.mutable }
          : { name: `t${k}`, type: types[k] ?? 'i32', param: k < f.params.length, mutable: true, temp: 'front end' },
      );
    }
  };
  ensureLocal(f.localCount - 1);
  const newTemp = (why: string, type: TC = 'i32') => {
    locals.push({ name: `t${locals.length}`, type, param: false, mutable: true, temp: why });
    return locals.length - 1;
  };
  const sig: Signature = {
    params: f.params.slice(),
    paramNames: f.paramNames.slice(),
    result: f.result,
    ...(f.results ? { results: f.results.slice() } : {}),
    ...(f.arrayBytes ? { arrayBytes: f.arrayBytes } : {}),
  };

  let fn!: TypedFn;
  mod.fn(F, f.paramNames, b => {
    fn = b.fn as TypedFn;
    fn.meta.sig = sig;
    fn.meta.locals = locals;
    const blocks: TypedBlock[] = [b.current as TypedBlock];
    const blockOf = (): TypedBlock => {
      const blk = fn.addBlock(`b${blocks.length}`) as TypedBlock;
      blocks.push(blk);
      return blk;
    };
    let cur = blocks[0];
    const loc = (at: number | null) => {
      if (at === null) b.loc(null);
      else {
        const w = where(at);
        b.loc(`${w.file}:${w.line}:${w.col}`, w.text);
      }
    };
    // a pending tree becomes values, operands first, at the end of the current block
    const emit = (n: Node): TypedValue => {
      const args = n.args.map(emit);
      loc(n.at);
      return (b as any)[n.op](...args, n.attrs) as TypedValue;
    };
    const at = (o: TapeOpAt) => (o.source ? o.source.start : null);
    const node = (op: string, args: Node[], attrs: Record<string, unknown>, o: TapeOpAt, type: TC = 'i32'): Node => ({
      op,
      args,
      attrs,
      type,
      at: at(o),
    });
    const constNode = (value: number, o: TapeOpAt, type: TC = 'i32') =>
      type === 'f32' ? node('fconst', [], { bits: value | 0 }, o, 'f32') : node('const', [], { value: value | 0 }, o);
    const getNode = (L: number, o: TapeOpAt) => {
      ensureLocal(L);
      return node('get', [], { local: L }, o, typeClass(locals[L].type));
    };
    const terminated = () => cur.terminator !== null;
    // a statement: its trees, then itself
    const stmt = (kind: string, trees: Node[], attrs: Record<string, unknown>, o: TapeOpAt) => {
      b.at(cur);
      const args = trees.map(emit);
      loc(at(o));
      (b as any)[kind](...args, ...(Object.keys(attrs).length ? [attrs] : []));
    };
    const jumpTo = (to: TypedBlock, o: TapeOpAt) => {
      if (!terminated()) {
        b.at(cur);
        loc(at(o));
        b.jump(to.to());
      }
    };
    const reads = (n: Node, pred: (x: Node) => boolean): boolean => pred(n) || n.args.some(a => reads(a, pred));
    // values a store or a call could change: loads, calls, checked addresses, the leaves of a multi-result call
    const memoryOrCall = (x: Node) =>
      x.op === 'load' || x.op === 'fload' || x.op === 'load16u' || x.op === 'call' || x.op === 'caddr' || x.op === 'result';
    const stack: Node[] = [],
      ctl: any[] = [];
    const flush = (pred: (n: Node) => boolean, o: TapeOpAt, why: string) => {
      for (let i = 0; i < stack.length; i++) {
        const v = stack[i];
        if (v.op === 'const' || v.op === 'fconst' || (v.op === 'get' && why === 'control') || !pred(v)) continue;
        const t = newTemp(why, v.type);
        stmt('set', [v], { local: t }, o);
        stack[i] = node('get', [], { local: t }, o, v.type);
      }
    };
    const endOf = (c: any): TypedBlock => c.end || (c.end = blockOf());
    const target = (k: number): TypedBlock | null => {
      const c = ctl[ctl.length - 1 - k];
      if (!c) return null;
      return c.kind === 'loop' ? c.head : endOf(c);
    };
    const returned = (o: TapeOpAt): Node => {
      if (f.results) return node('tuple', stack.splice(stack.length - f.results.length, f.results.length), {}, o);
      return stack.length ? stack.pop()! : constNode(0, o, typeClass(f.result));
    };
    const blockResult = (cell: number): TC | null => (cell === 0x7f ? 'i32' : cell === 0x7d ? 'f32' : null);
    const signatures = prog.functions;

    for (const o of f.operations as TapeOpAt[]) {
      const op = o.op;
      if (op === 'i32.const') stack.push(constNode(o.operands[0], o));
      else if (op === 'f32.const') stack.push(constNode(o.operands[0], o, 'f32'));
      else if (op === 'local.get') stack.push(getNode(o.operands[0], o));
      else if (op === 'local.set') {
        const L = o.operands[0];
        ensureLocal(L);
        const v = stack.pop()!;
        flush(n => reads(n, x => x.op === 'get' && x.attrs.local === L), o, `before ${locals[L].name} changes`);
        stmt('set', [v], { local: L }, o);
      } else if (BINOPS[op]) {
        const y = stack.pop()!,
          x = stack.pop()!;
        stack.push(node(BINOPS[op], [x, y], {}, o));
      } else if (F32_BINOPS[op]) {
        const y = stack.pop()!,
          x = stack.pop()!,
          k = F32_BINOPS[op];
        stack.push(node(k, [x, y], {}, o, F32_RESULTS.has(k) ? 'f32' : 'i32'));
      } else if (F32_UNOPS[op]) {
        const k = F32_UNOPS[op];
        stack.push(node(k, [stack.pop()!], {}, o, F32_RESULTS.has(k) ? 'f32' : 'i32'));
      } else if (op === 'i32.eqz') stack.push(node('eqz', [stack.pop()!], {}, o));
      else if (op === 'i32.load' || op === 'i32.load16_u' || op === 'f32.load')
        stack.push(
          node(
            op === 'i32.load16_u' ? 'load16u' : op === 'f32.load' ? 'fload' : 'load',
            [stack.pop()!],
            { offset: o.operands[1] },
            o,
            op === 'f32.load' ? 'f32' : 'i32',
          ),
        );
      else if (op === 'i32.store' || op === 'i32.store16' || op === 'f32.store') {
        const v = stack.pop()!,
          a = stack.pop()!;
        flush(n => reads(n, memoryOrCall), o, 'before memory changes');
        stmt('store', [a, v], { width: op === 'i32.store16' ? 16 : 32, offset: o.operands[1] }, o);
      } else if (op === 'text.checked_address')
        stack.push(node('caddr', [getNode(o.operands[0], o), getNode(o.operands[1], o)], {}, o));
      else if (op === 'array.address') stack.push(node('aaddr', [], { offset: o.operands[0] }, o));
      else if (op === 'array.zero') {
        flush(n => reads(n, memoryOrCall), o, 'before memory changes');
        stmt('zero', [], { offset: o.operands[0], bytes: o.operands[1] }, o);
      } else if (op === 'text.literal_stores') {
        // one 16-bit store per UTF-16 unit from address + 4 (a checked address precedes)
        const text = f.literals?.[o.operands[1]];
        if (text === undefined) throw new LiftError('unsupportedOp', `${F} has no literal ${o.operands[1]}`);
        flush(n => reads(n, memoryOrCall), o, 'before memory changes');
        for (let i = 0; i < text.length; i++)
          stmt('store', [getNode(o.operands[0], o), constNode(text.charCodeAt(i), o)], { width: 16, offset: 4 + 2 * i }, o);
      } else if (op === 'call') {
        const callee = signatures[o.operands[0]];
        const n = callee ? callee.params.length : 0;
        const args = stack.splice(stack.length - n, n);
        flush(x => reads(x, memoryOrCall), o, 'before a call');
        if (callee?.results) {
          // a record result: the call runs as a statement, and its leaves are read from it where they are used
          stmt('eval', [node('call', args, { callee: callee.name }, o)], {}, o);
          callee.results.forEach((t, k) =>
            stack.push(node('result', [], typeClass(t) === 'f32' ? { leaf: k, f32: true } : { leaf: k }, o, typeClass(t))),
          );
        } else {
          const rt = callee ? typeClass(callee.result) : 'i32';
          const t = newTemp('call result', rt);
          stmt('set', [node('call', args, { callee: callee ? callee.name : String(o.operands[0]) }, o, rt)], { local: t }, o);
          stack.push(node('get', [], { local: t }, o, rt));
        }
      } else if (op === 'drop') stack.pop();
      else if (op === 'block') {
        if (blockResult(o.operands[0])) throw new LiftError('unsupportedOp', `${F} has a block with a result`);
        flush(() => true, o, 'control');
        ctl.push({ kind: 'block', end: null, height: stack.length });
      } else if (op === 'loop') {
        if (blockResult(o.operands[0])) throw new LiftError('unsupportedOp', `${F} has a loop with a result`);
        flush(() => true, o, 'control');
        const h = blockOf();
        jumpTo(h, o);
        cur = h;
        ctl.push({ kind: 'loop', head: h, height: stack.length });
      } else if (op === 'if') {
        const c = stack.pop()!;
        flush(() => true, o, 'control');
        const th = blockOf(),
          el = blockOf();
        const resultType = blockResult(o.operands[0]);
        b.at(cur);
        const cond = emit(c);
        loc(at(o));
        b.br(cond, th.to(), el.to());
        cur = th;
        ctl.push({
          kind: 'if',
          elseB: el,
          end: null,
          hasElse: false,
          result: resultType ? newTemp('if result', resultType) : null,
          resultType,
          height: stack.length,
        });
      } else if (op === 'else') {
        const c = ctl[ctl.length - 1];
        if (c.result !== null && stack.length > c.height) stmt('set', [stack.pop()!], { local: c.result }, o);
        jumpTo(endOf(c), o);
        c.hasElse = true;
        cur = c.elseB;
      } else if (op === 'end') {
        const c = ctl.pop();
        if (!c) {
          stmt('ret', [returned(o)], {}, o);
          break;
        }
        if (c.kind === 'loop') continue;
        if (c.kind === 'if') {
          if (c.result !== null && stack.length > c.height) stmt('set', [stack.pop()!], { local: c.result }, o);
          const e = endOf(c);
          jumpTo(e, o);
          if (!c.hasElse) {
            cur = c.elseB;
            jumpTo(e, o);
          }
          cur = e;
          if (c.result !== null) stack.push(node('get', [], { local: c.result }, o, c.resultType));
          continue;
        }
        if (!c.end) continue; // a block nobody branched to
        jumpTo(c.end, o);
        cur = c.end;
      } else if (op === 'br') {
        const to = target(o.operands[0])!;
        b.at(cur);
        loc(at(o));
        b.jump(to.to());
        cur = blockOf();
      } else if (op === 'br_if') {
        const c = stack.pop()!,
          to = target(o.operands[0])!;
        flush(() => true, o, 'control');
        const next = blockOf();
        b.at(cur);
        const cond = emit(c);
        loc(at(o));
        b.br(cond, to.to(), next.to());
        cur = next;
      } else if (op === 'return') {
        stmt('ret', [returned(o)], {}, o);
        cur = blockOf();
      } else if (op === 'unreachable') {
        stmt('trap', [], {}, o);
        cur = blockOf();
      } else throw new LiftError('unsupportedOp', `the front end emitted ${op}, which the lifter does not take`);
    }
    b.loc(null);
  }, { entry: 'b0' });
  prune(fn);
  return fn;
}

/** Remove the blocks the entry cannot reach. */
export function prune(fn: TypedFn): number {
  const reach = new Set<TypedBlock>(),
    work: TypedBlock[] = [fn.entry as TypedBlock];
  while (work.length) {
    const blk = work.pop()!;
    if (reach.has(blk)) continue;
    reach.add(blk);
    work.push(...(blk.succs as TypedBlock[]));
  }
  const gone = fn.blocks.filter(blk => !reach.has(blk as TypedBlock));
  return gone.length ? fn.removeBlocks(gone) : 0;
}
