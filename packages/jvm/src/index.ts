import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { arity, binaryOps, comparisons, ConstantWriter, writeClass } from './classfile.ts';
import { Code } from './code.ts';

const binary = new Map(Array.from(binaryOps, ([op, kind]) => [kind, op]));
const compare = new Map(Array.from(comparisons, ([op, kind]) => [kind, op]));
interface Signature { name: string; descriptor: string; isPublic: boolean }
interface Edge { block: Block; args: V[] }

function lower(fn: Fn, pool: ConstantWriter, owner: string, methods: Map<number, Signature>) {
  const c = new Code(pool);
  const slots = new Map<V, number>();
  const labels = new Map(fn.blocks.map(b => [b, {}]));
  const allocate = (v: V) => {
    if (v.type !== 'i32') throw new Error('expected only i32 values in ' + fn.name + ', got ' + v.type);
    slots.set(v, slots.size);
  };
  for (const v of fn.params) allocate(v);
  for (const b of fn.blocks) {
    for (const p of b.params) allocate(p);
    for (const v of b.values() as V[]) {
      if (v.kind !== 'arg' && !v.op.terminator && v.kind !== 'i32.const') allocate(v);
    }
  }
  // Uniform int local types at all reachable targets. Every definition dominates
  // its uses, so no initial value can be observed by a verified Mid program.
  for (let i = fn.params.length; i < slots.size; i++) {
    c.constant(0);
    c.local(i, false);
  }
  const load = (v: V) => {
    if (v.kind === 'i32.const') c.constant(v.attrs.value);
    else c.local(slots.get(v)!, true);
  };
  const edge = (e: Edge) => {
    // Perform simultaneous assignment even if loop-carried arguments swap places.
    for (const v of e.args) load(v);
    for (let i = e.args.length - 1; i >= 0; i--) c.local(slots.get(e.block.params[i])!, false);
    c.jump(labels.get(e.block)!);
  };
  for (const b of fn.blocks) {
    // A branch to entry skips the initialization prologue and needs a stack map.
    if (b !== fn.entry || b.preds.length) c.mark(labels.get(b)!);
    for (const v of b.values() as V[]) {
      switch (v.kind) {
        case 'arg': case 'i32.const': continue;
        case 'jump': edge(v.edges[0]); continue;
        case 'br':
          load(v.arg(0));
          c.choose(0x9a, 1, () => edge(v.edges[0]), () => edge(v.edges[1]), 0);
          continue;
        case 'ret':
          load(v.arg(0));
          c.op(0xac, -1);
          continue;
        case 'select':
          load(v.arg(2));
          c.choose(0x9a, 1, () => load(v.arg(0)), () => load(v.arg(1)), 1);
          break;
        case 'call': {
          const callee = methods.get(v.attrs.func);
          if (!callee || v.attrs.eh) throw new Error('expected direct scalar JVM call');
          for (const a of v.args) load(a);
          c.call(pool.method(owner, callee.name, callee.descriptor), v.args.length);
          break;
        }
        case 'i32.eqz':
          load(v.arg(0));
          c.choose(0x99, 1, () => c.constant(1), () => c.constant(0), 1);
          break;
        default: {
          const op = binary.get(v.kind), cond = compare.get(v.kind);
          if (!op && !cond) throw new Error('unsupported JVM operation ' + v.kind + ' in ' + fn.name);
          load(v.arg(0));
          load(v.arg(1));
          if (op) c.op(op, -1);
          else c.choose(cond!, 2, () => c.constant(1), () => c.constant(0), 1);
        }
      }
      c.local(slots.get(v)!, false);
    }
  }
  return c.finish(slots.size);
}

/** Emit a Java 21 class from a closed scalar Mid program. Each function has at
 * most one public export. Helpers without an export become private static methods. */
export function compileJvmMid(program: MidProgram, className: string): Uint8Array {
  const { module: m, ir } = program;
  if (m.imports.length || m.start !== null || m.globals.length || m.mems.length || m.tables.length || m.tags.length)
    throw new Error('expected a closed scalar Mid module');
  ir.apply(tk.std.verifySSA);
  ir.apply(verifyMid);
  const exports = new Map<number, string>();
  for (const ex of m.exports) {
    if (ex.kind !== 'func' || exports.has(ex.index)) throw new Error('expected at most one export per JVM function');
    exports.set(ex.index, ex.name);
  }
  const names = new Set<string>(), methods = new Map<number, Signature>();
  for (const f of ir.fns) {
    const index = f.meta.index, name = exports.get(index) ?? f.name;
    if (names.has(name)) throw new Error('duplicate JVM method name ' + name);
    names.add(name);
    if (f.meta.params.some((t: string) => t !== 'i32') || f.meta.results.join(',') !== 'i32')
      throw new Error('expected i32 arguments and one i32 result in ' + f.name);
    const descriptor = '(' + 'I'.repeat(f.params.length) + ')I';
    arity(descriptor);
    methods.set(index, { name, descriptor, isPublic: exports.has(index) });
  }
  if (methods.size !== m.funcs.length) throw new Error('all JVM functions must be defined');
  const pool = new ConstantWriter();
  return writeClass(className, pool, ir.fns.map(f => ({
    ...methods.get(f.meta.index)!, ...lower(f, pool, className, methods),
  })));
}
