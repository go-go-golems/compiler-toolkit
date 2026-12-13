import { parse } from 'acorn';
import type { Expression, Node, Statement } from 'acorn';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';

const MAX_WEIGHT = 0xffff_ffff; // sched_ext_entity.weight is u32
const MAX_SLICE = 20_000_000; // SCX_SLICE_DFL on the supported kernel
const comparisons = new Map([
  ['<', 'i32.lt_u'], ['<=', 'i32.le_u'], ['>', 'i32.gt_u'], ['>=', 'i32.ge_u'],
  ['===', 'i32.eq'], ['!==', 'i32.ne'],
]);
interface NumberValue { value: V; lo: number; hi: number }

/** Compile a pure JS slice function. No user code runs in the compiler. */
export function compilePolicy(source: string, file = 'policy.js'): MidProgram {
  function fail(node: Node, message: string): never {
    const { line, column } = node.loc!.start;
    throw new Error(`${file}:${line}:${column + 1}: ${message}`);
  }
  const ast = parse(source, { ecmaVersion: 2022, locations: true, sourceType: 'module' });
  const fn = ast.body[0];
  if (ast.body.length !== 1 || fn.type !== 'FunctionDeclaration' || fn.id?.name !== 'sliceNs' ||
      fn.async || fn.generator || fn.params.length !== 1 || fn.params[0].type !== 'Identifier')
    fail(ast, 'expected one function sliceNs(weight) with one named parameter');
  const param = fn.params[0].name;
  const program = mid.program();
  const index = program.declare('sliceNs', ['i32'], ['i32']);
  program.exportFunction('sliceNs', index);
  program.define(index, (b, weight) => {
    const names = new Map<string, NumberValue>([[param, { value: weight, lo: 0, hi: MAX_WEIGHT }]]);
    function test(e: Expression): V {
      if (e.type !== 'BinaryExpression' || e.left.type === 'PrivateIdentifier') fail(e, 'expected a numeric comparison');
      const op = comparisons.get(e.operator);
      if (!op) fail(e, `unsupported comparison ${e.operator}`);
      return b[op](number(e.left).value, number(e.right).value);
    }
    function number(e: Expression): NumberValue {
      if (e.type === 'Identifier') return names.get(e.name) ?? fail(e, `unknown numeric name ${e.name}`);
      if (e.type === 'Literal') {
        const n = e.value;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_WEIGHT)
          fail(e, 'expected an unsigned 32-bit integer');
        return { value: b['i32.const'](n | 0), lo: n, hi: n };
      }
      if (e.type === 'ConditionalExpression') {
        const cond = test(e.test);
        const yes = number(e.consequent), no = number(e.alternate);
        return { value: b.select(yes.value, no.value, cond), lo: Math.min(yes.lo, no.lo), hi: Math.max(yes.hi, no.hi) };
      }
      return fail(e, `unsupported numeric expression ${e.type}`);
    }
    function result(stmt: Statement): V {
      if (stmt.type !== 'ReturnStatement' || !stmt.argument) fail(stmt, 'expected a return with a time slice');
      const x = number(stmt.argument);
      if (x.lo < 1 || x.hi > MAX_SLICE) fail(stmt.argument, `slice must be provably in 1..${MAX_SLICE} ns`);
      return x.value;
    }
    const body = fn.body.body;
    const guards: { when: V; slice: V }[] = [];
    if (!body.length) fail(fn.body, 'missing final return');
    for (const stmt of body.slice(0, -1)) {
      if (!guards.length && stmt.type === 'VariableDeclaration' && stmt.kind === 'const' && stmt.declarations.length === 1) {
        const { id, init } = stmt.declarations[0];
        if (id.type !== 'Identifier' || !init) fail(stmt, 'expected const name = expression');
        names.set(id.name, number(init));
      } else if (stmt.type === 'IfStatement' && !stmt.alternate) {
        const arm = stmt.consequent;
        if (arm.type === 'BlockStatement' && arm.body.length !== 1) fail(arm, 'expected a single guarded return');
        guards.push({ when: test(stmt.test), slice: result(arm.type === 'BlockStatement' ? arm.body[0] : arm) });
      } else fail(stmt, 'expected a const declaration or guarded return');
    }
    let slice = result(body[body.length - 1]);
    for (const g of guards.reverse()) slice = b.select(g.slice, slice, g.when);
    b.ret(slice);
  });
  const out = program.finish();
  out.ir.apply(tk.std.verifySSA);
  out.ir.apply(verifyMid);
  return out;
}
