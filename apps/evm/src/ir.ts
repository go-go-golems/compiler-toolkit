import { tk, type AnyBuilder, type AnyValue, type ValueOf, type Block, type BuilderOfIR, type ModuleOf } from '@go-go-golems/compiler-toolkit';
import { builtins, word, type OpcodeDefs } from './builtins.ts';
import { fail, type Block as Statements, type Expr, type FunctionDecl, type Token } from './parse.ts';
import type { Checked, ObjectTree } from './check.ts';

// Namespace op names because ORIGIN would shadow Builder.origin.
// Derive builder arities from the same definitions used by the checker.
const cancun = tk.fragment('Cancun').define<OpcodeDefs>(dialect => {
  for (const [name, op] of builtins) {
    const kind = 'evm.' + name;
    const evaluate = op.evaluate;
    dialect.op(kind, {
      args: op.args, result: !!op.results, terminator: op.halt,
      effect: evaluate ? undefined : 'evm',
      eval: evaluate && (args => evaluate(...args)),
    });
    dialect.ops().get(kind).doc({ summary: name + ' (Cancun 0x' + op.opcode.toString(16).padStart(2, '0') + '), ' +
        op.args + ' inputs, ' + op.results + ' outputs. ' +
        (evaluate ? 'Pure word calculation.' : op.halt ? 'Ends the invocation.' : 'Keep in execution order.') });
  }
});

export const ir = tk.ir('Yul words')
  .use(tk.frag.edges, cancun)
  .op('const', { attrs: { value: 'any' }, eval: (_, { value }) => value })
  .op('dataoffset', { attrs: { path: 'str' } })
  .op('datasize', { attrs: { path: 'str' } })
  .op('invoke', { args: '*', effect: 'call', attrs: { callee: 'str', count: 'int' }, result: a => a.count > 0 })
  .op('pick', { args: 1, attrs: { slot: 'int' } })
  .doc({ summary: 'Unsigned 256-bit words and Yul control flow with block arguments.' });

ir.ops().get('invoke').doc({ summary: 'Internal call with a continuation and a result tuple in declaration order.' });
ir.ops().get('pick').doc({ summary: 'Project a word from a multi-result call.' });
ir.ops().get('const').doc({ summary: 'One word, represented by a BigInt in [0, 2^256).' });
for (const kind of ['dataoffset', 'datasize']) ir.ops().get(kind).doc({ summary: 'Object-relative ' + kind + ' relocation.' });

export type Words = ModuleOf<typeof ir>;
type Target = Block<any>;
type Loop = { post: Target; exit: Target };

export function mapObjects<A, B>(tree: ObjectTree<A>, f: (code: A) => B): ObjectTree<B> {
  return { ...tree, code: f(tree.code), parts: tree.parts.map(p => 'bytes' in p ? p : mapObjects(p, f)) };
}

function lowerFunction(c: Checked, b: BuilderOfIR<typeof ir>, params: AnyValue[], fn?: FunctionDecl) {
  b.fn.meta.results = fn?.results.length ?? 0;
  const ssa = tk.std.ssaBuilder(b, {
    parameter: (b, block) => b.params(block, 1)[0],
    initial: b => b.const(0n),
  });
  const fresh = () => ssa.adopt(b.block());
  const read = (t: Token) => ssa.readVar(c.variables.get(t)!, b.current);
  const write = (t: Token, v: AnyValue) => ssa.writeVar(c.variables.get(t)!, b.current, v);
  const locate = (t: Token) => b.loc(t.at, t.text);
  fn?.args.forEach((t, i) => write(t, params[i]));

  function expr(e: Expr): ValueOf<typeof ir>[] {
    const t = e.token;
    locate(t);
    if (e.kind === 'read') return [read(t)];
    if (c.words.has(t)) return [b.const(c.words.get(t)!)];
    if (c.references.has(t)) {
      const path = c.references.get(t)!;
      return [t.text === 'datasize' ? b.datasize(path) : b.dataoffset(path)];
    }
    if (e.kind !== 'call') fail(t.at, 'unresolved expression');
    // Evaluate right to left. Keep the operand vector in the callee's order.
    const args: ValueOf<typeof ir>[] = [];
    for (let i = e.args.length - 1; i >= 0; i--) args[i] = expr(e.args[i])[0];
    locate(t);
    const callee = c.calls.get(t);
    if (callee) {
      const count = c.functions.get(callee)!.results.length;
      const result = b.invoke(...args, { callee, count });
      if (count === 1) return [result];
      return Array.from({ length: count }, (_, slot) => b.pick(result, slot));
    }
    const result = (b as AnyBuilder)['evm.' + t.text](...args);
    return builtins.get(t.text)!.results ? [result] : [];
  }

  function jump(to: Target) {
    if (b.current.terminator) return;
    b.jump(to.to());
    ssa.edgesOut();
  }
  function enter(block: Target) {
    ssa.seal(block);
    b.at(block);
    if (!block.preds.length) b.trap();
  }
  function finish() {
    if (!b.current.terminator) b.ret(...(fn?.results.map(read) ?? []));
  }
  function statements(body: Statements, loop?: Loop) {
    for (const s of body) {
      if (b.current.terminator) break;
      locate(s.token);
      switch (s.kind) {
        case 'function': break; // Each declaration has its own toolkit function.
        case 'block': statements(s.body, loop); break;
        case 'expr': expr(s.value); break;
        case 'let':
        case 'assign': {
          const values = s.value ? expr(s.value) : s.targets.map(() => b.const(0n));
          s.targets.forEach((t, i) => write(t, values[i]));
          break;
        }
        case 'continue': jump(loop!.post); break;
        case 'break': jump(loop!.exit); break;
        case 'leave': finish(); break;
        case 'if': {
          const yes = fresh(), join = fresh();
          const [condition] = expr(s.condition);
          locate(s.token).br(condition, yes.to(), join.to());
          ssa.edgesOut();
          enter(yes);
          statements(s.body, loop);
          jump(join);
          enter(join);
          break;
        }
        case 'switch': {
          const [selector] = expr(s.value);
          const arms = s.cases.map(fresh), fallback = fresh(), join = fresh();
          locate(s.token).switch(selector, s.cases.map((cse, i) => [c.words.get(cse.key)!, arms[i].to()]), fallback.to());
          ssa.edgesOut();
          arms.forEach((arm, i) => {
            enter(arm);
            statements(s.cases[i].body, loop);
            jump(join);
          });
          enter(fallback);
          statements(s.otherwise ?? [], loop);
          jump(join);
          enter(join);
          break;
        }
        case 'for': {
          statements(s.init);
          if (b.current.terminator) break;
          const head = fresh(), body = fresh(), post = fresh(), exit = fresh();
          jump(head);
          b.at(head); // Reads here may need values from the as yet unbuilt post block.
          const [condition] = expr(s.condition);
          locate(s.token).br(condition, body.to(), exit.to());
          ssa.edgesOut();
          enter(body);
          statements(s.body, { post, exit });
          jump(post);
          enter(post);
          statements(s.post);
          jump(head);
          ssa.seal(head);
          enter(exit);
          break;
        }
      }
    }
  }
  statements(fn?.body ?? c.body);
  finish();
}

export function verify(m: Words): Words {
  m.apply(tk.std.verifySSA);
  for (const f of m.fns) for (const v of f.values()) {
    const at = v.loc?.where ?? f.name;
    if (v.is('const') && (typeof v.value !== 'bigint' || v.value !== word(v.value)))
      fail(at, 'constant must be an unsigned 256-bit word');
    if (v.is('invoke')) {
      const callee = m.fn(v.callee);
      if (callee.params.length !== v.args.length || callee.meta.results !== v.count || callee.name === 'main')
        fail(at, 'call signature mismatch for ' + v.callee);
    }
    if (v.is('pick')) {
      const call = v.arg(0);
      if (!call.is('invoke') || call.count < 2 || v.slot < 0 || v.slot >= call.count)
        fail(at, 'invalid result projection');
    }
    if (v.is('ret') && v.args.length !== f.meta.results) fail(at, 'wrong result count in ' + f.name);
    for (const edge of v.edges)
      if (edge.args.length !== edge.block.params.length) fail(at, 'wrong number of block arguments');
  }
  return m;
}

export function lower(c: Checked): Words {
  const m = ir.module();
  m.fn('main', [], b => lowerFunction(c, b, []));
  for (const [key, fn] of c.functions)
    m.fn(key, fn.args.map(t => t.text), (b, ...params) => lowerFunction(c, b, params, fn));
  return verify(m);
}
