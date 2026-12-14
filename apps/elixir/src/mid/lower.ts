import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { keepGcRoots, optimizeMid, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidStrategy, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { compile } from '../compiler.ts';
import type { Source } from '../ast.ts';
import { Emit, define, term } from './emit.ts';
import { heap } from './heap.ts';
import type { HeapOptions } from './heap.ts';
import { Atoms, CLOSURE, CONS, EMPTY, TUPLE, failure, header, rootStack } from './layout.ts';
import { integer, integers } from './integers.ts';
import { equality } from './equal.ts';

type ExProgram = ReturnType<typeof compile>;

function tail(c: Emit, name: string, args: V[]) {
  c.b['tail.call'](...args, { func: c.p.index(name) });
  c.ret(c.i(0)); // Mid has a separate exit terminator.
}

function dispatch(p: ProgramBuilder, lifted: ExProgram['lifted'], arity: number) {
  define(p, '$apply' + arity, 1 + arity, (c, f, ...args) => {
    const b = c.b, bad = c.i(failure('BadFunctionError'));
    c.returnIf(b['i32.ne'](c.tag(f), c.i(1)), bad);
    const addr = c.ptr(f);
    c.returnIf(b['i32.ne'](c.kind(c.load(addr)), c.i(CLOSURE)), bad);
    const code = c.load(addr, 1);
    for (const [id, { rows, names }] of lifted) {
      if (rows[0].patterns.length !== arity) continue;
      const next = c.label('next');
      c.branchOut(b['i32.ne'](code, c.i(p.index(id))), next);
      tail(c, id, [...names.map((_, i) => c.field(f, i + 1)), ...args]);
      c.bind(next);
    }
    c.ret(c.i(failure('BadArityError')));
  });
}

// Only eliminate constructors whose complete use list we understand. An
// edge argument, return, equality comparison or escaping call keeps the object.
function local(v: V) {
  switch (v.kind) {
    case 'tuple': return v.uses.every((u: V) =>
      u.kind === 'is_tuple' && u.attrs.size === v.args.length ||
      u.kind === 'item' && u.attrs.field < v.args.length);
    case 'cons': return v.uses.every((u: V) => ['is_cons', 'head', 'tail'].includes(u.kind));
    case 'closure': return v.uses.every((u: V) => u.kind === 'apply' && u.arg(0) === v &&
      u.args.length === v.attrs.arity + 1 && !u.args.slice(1).includes(v));
    default: return false;
  }
}

function body(c: Emit, f: Fn<any>, params: V[], atoms: Atoms, scalar: Set<V>) {
  const b = c.b;
  const blocks = tk.std.depthFirst(f).rpo as Block[];
  const start = new Map<Block, Block>();
  const out = new Map<V, V>();
  f.params.forEach((x, i) => out.set(x, term(params[i])));
  for (const block of blocks) {
    const dest = block === f.entry ? b.current : b.block('ex_' + block.name);
    start.set(block, dest);
    const ps = typedParams(b, dest, block.params.map(() => 'i32'));
    block.params.forEach((x, i) => out.set(x, term(ps[i])));
  }
  const of = (x: V) => {
    const r = out.get(x);
    if (!r) throw Error(`${f.name}: no Mid definition for ${x.ref} (${x.kind})`);
    return r;
  };
  const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
  blocksLoop: for (const block of blocks) {
    b.at(start.get(block)!);
    const values = block.values() as V[];
    for (const [i, v] of values.entries()) {
      if (v.kind === 'arg' || v.kind === 'param') continue;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      if (scalar.has(v)) continue;
      const source = v.own[0] as V;
      const folded = scalar.has(source);
      if (folded && v.kind !== 'apply') {
        const field = v.kind === 'item' ? v.attrs.field : Number(v.kind === 'tail');
        out.set(v, v.kind === 'is_tuple' || v.kind === 'is_cons' ? c.i(1) : of(source.arg(field)));
        continue;
      }
      const xs = (folded ? [...source.args, ...v.own.slice(1)] : v.own).map(of);
      const [x, y] = xs;
      const a = v.attrs;
      let result: V;
      switch (v.kind) {
        case 'integer': result = integer(c, BigInt(a.digits)); break;
        case 'atom': result = c.i(atoms.intern(a.text)); break;
        case 'empty': result = c.i(EMPTY); break;
        case 'tuple': result = c.alloc(TUPLE, xs); break;
        case 'cons': result = c.alloc(CONS, xs); break;
        case 'is_atom': result = b['i32.eq'](c.tag(x), c.i(2)); break;
        case 'is_integer': result = c.call('$integer', x); break;
        case 'is_tuple': result = c.call('$shape', x, c.i(header(TUPLE, a.size))); break;
        case 'is_cons': result = c.call('$shape', x, c.i(header(CONS, 2))); break;
        case 'head': result = c.field(x, 0); break;
        case 'tail': result = c.field(x, 1); break;
        case 'item': result = c.field(x, a.field); break;
        case 'equal': result = c.call('$equal', x, y); break;
        case 'boolean_atom':
          result = b.select(c.i(atoms.intern('true')), c.i(atoms.intern('false')), x);
          break;
        case 'closure': result = c.alloc(CLOSURE, [c.i(c.p.index(a.callee)), ...xs]); break;
        case 'add': case 'sub': case 'call': case 'apply': {
          const name = folded ? source.attrs.callee : v.kind === 'call' ? a.callee : v.kind === 'apply' ? '$apply' + (xs.length - 1) : '$' + v.kind;
          const next = values[i + 1];
          if (next?.kind === 'ret' && next.arg(0) === v) {
            tail(c, name, xs);
            continue blocksLoop;
          }
          result = term(c.call(name, ...xs));
          // A failed call must bypass subsequent expressions and match rows.
          const special = b['i32.eq'](c.tag(result), c.i(EMPTY));
          c.returnIf(b['i32.and'](special, b['i32.ne'](result, c.i(EMPTY))), result);
          break;
        }
        case 'fail': result = c.i(failure(a.category)); break;
        case 'jump': b.jump(edge(v.edges[0])); continue;
        case 'br': b.br(x, edge(v.edges[0]), edge(v.edges[1])); continue;
        case 'ret': c.ret(x); continue;
        default: throw Error('cannot lower Ex operation ' + v.kind);
      }
      out.set(v, result);
    }
  }
}

export interface LowerOptions extends HeapOptions {
  /** Disable to measure the same graph without local allocation elimination. */
  specialize?: boolean;
  /** Optional passes run on an owned Mid program after precise root insertion. */
  midStrategy?: MidStrategy;
}

function replacements(ex: ExProgram, specialize: boolean) {
  const scalar = new Set<V>();
  if (specialize)
    for (const f of ex.module.fns) for (const v of f.values()) if (local(v)) scalar.add(v);
  return scalar;
}

/** Compile normalized clauses once. Inspect and execute Ex without building a runtime. */
export function compiler(source: Source, options: LowerOptions = {}) {
  const { specialize = true, midStrategy = 'standard', ...policy } = options;
  const g = tk.graph('elixir')
    .doc({ summary: 'Execute sequential Elixir on Ex or lower it to a moving-heap Mid program.' })
    .node('source', () => source)
    .node('ex', ['source'], compile)
    .node('specialize', () => specialize)
    .node('replacements', ['ex', 'specialize'], replacements)
    .node('heap', () => policy)
    .node('midStrategy', (): MidStrategy => midStrategy)
    .node('mid', ['ex', 'replacements', 'heap', 'midStrategy'], emit);
  g.stages().get('source').doc({ summary: 'Normalized clauses with source locations from the Elixir parser.' });
  g.stages().get('ex').output('Executable Ex').doc(({ fn }) => ({
    summary: 'Compile ordered decisions, public exports and lifted closures into executable Ex.',
    detail: fn === undefined ? 'Select a function to compare its decision graph and Ex blocks.' : 'View decisions and Ex for ' + fn + '.',
  }));
  g.stages().get('specialize').doc({ summary: 'Allow elimination of local tuple, cons and closure allocations.' });
  g.stages().get('replacements').doc({ summary: 'Find constructors whose uses can all be replaced without skipping operands.' });
  g.stages().get('heap').doc({ summary: 'Semispace size in bytes and collection stress policy.' });
  g.stages().get('midStrategy').doc({ summary: 'Select the optional Mid passes applied after root insertion.' });
  g.stages().get('mid').output('Elixir Mid').doc({ summary: 'Emit the runtime, lower procedures and verify a fresh program for Mid, Wasm or native sessions.' });
  return g;
}

export function lower(source: Source, options: LowerOptions = {}) {
  return compiler(source, options).get('mid');
}

function emit(ex: ExProgram, scalar: Set<V>, policy: HeapOptions, strategy: MidStrategy) {
  const { exported } = ex;
  const atoms = new Atoms(), p = heap(policy);
  integers(p);
  equality(p);
  define(p, '$shape', 2, (c, x, h) => {
    c.returnIf(c.b['i32.ne'](c.tag(x), c.i(1)), c.i(0));
    c.ret(c.b['i32.eq'](c.load(c.ptr(x)), h));
  });
  const arities = new Set<number>();
  for (const f of ex.module.fns) {
    p.declare(f.name, f.params.map(() => 'i32'), ['i32']);
    for (const v of f.values()) if (v.kind === 'apply' && !scalar.has(v.arg(0))) arities.add(v.args.length - 1);
  }
  for (const arity of arities) dispatch(p, ex.lifted, arity);
  for (const f of ex.module.fns) {
    p.define(p.index(f.name), (b, ...args) => body(new Emit(b, p), f, args, atoms, scalar));
  }
  for (const name of exported) p.exportFunction(name, p.index(name));
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  const roots = keepGcRoots(program.ir, { mode: 'precise', rootStack, collectors: ['$alloc'] });
  program.ir.apply(verifyMid);
  optimizeMid(program.ir, {}, strategy);
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  return { ex, program, atoms, roots, exported, eliminated: scalar.size };
}

export type Lowered = ReturnType<typeof lower>;
