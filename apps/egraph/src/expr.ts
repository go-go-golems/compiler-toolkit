import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { weightOf } from './classes.ts';
import type { Node, Weight } from './classes.ts';

export const Expr = tk.ir('i32-expr')
  .use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('mul', { args: 2, eval: ([x, y]) => Math.imul(x, y) })
  .op('add', { args: 2, eval: ([x, y]) => (x + y) | 0 })
  .op('twice', { args: 1, eval: ([x]) => Math.imul(x, 2) })
  .op('shift', { args: 1, eval: ([x]) => x << 1 });

export type Program = ModuleOf<typeof Expr>;
export type V = ValueOf<typeof Expr>;
export const result = (m: Program) => m.fn('f').values('ret')[0].arg(0);

/** Use the same prefix notation as the Rust fixtures. Parameters are positional by first occurrence. */
export function parse(source: string): Program {
  const tokens = source.match(/[()]|[^\s()]+/g) ?? [];
  const names = new Map<string, number>();
  for (const [i, t] of tokens.entries()) {
    if (tokens[i - 1] !== '(' && t !== '(' && t !== ')' && !/^-?\d+$/.test(t) && !names.has(t))
      names.set(t, names.size);
  }
  const mod = Expr.module();
  mod.fn('f', [...names.keys()], (b, ...params) => {
    let cursor = 0;
    function read(): V {
      const token = tokens[cursor++];
      if (token === '(') {
        const op = tokens[cursor++];
        if (op !== 'add' && op !== 'mul' && op !== 'twice' && op !== 'shift') throw new Error('unknown operator ' + op);
        const x = read();
        const value = op === 'add' || op === 'mul' ? b[op](x, read()) : b[op](x);
        if (tokens[cursor++] !== ')') throw new Error('expected closing parenthesis');
        return value;
      }
      if (token === undefined || token === ')') throw new Error('expected expression');
      const index = names.get(token);
      if (index !== undefined) return params[index];
      const value = Number(token);
      if ((value | 0) !== value) throw new Error('expected i32');
      return b.const(value | 0);
    }
    b.ret(read());
    if (cursor !== tokens.length) throw new Error('unexpected trailing expression');
  });
  return mod;
}

export function symbolOf(v: V): Pick<Node, 'op' | 'payload'> {
  const op = v.kind;
  if (op !== 'mul' && op !== 'param' && op !== 'const' && op !== 'twice' && op !== 'shift' && op !== 'add')
    throw new Error('unsupported expression ' + op);
  return { op, payload: op === 'param' ? v.attrs.index : op === 'const' ? v.attrs.value : undefined };
}

/** Cost counts syntax nodes, including repeated operands. Operations count materialized computations. */
export function describe(mod: Program, weight: Weight = () => 1) {
  const operations = new Set<V>();
  function visit(v: V): { cost: number; text: string } {
    const local = weightOf(symbolOf(v), weight);
    if (v.kind === 'param') return { cost: local, text: v.name! };
    if (v.kind === 'const') return { cost: local, text: String(v.attrs.value) };
    operations.add(v);
    const args = v.args.map(visit);
    return {
      cost: local + args.reduce((n, a) => n + a.cost, 0),
      text: `(${v.kind} ${args.map(a => a.text).join(' ')})`,
    };
  }
  return { ...visit(result(mod)), operations: operations.size };
}
