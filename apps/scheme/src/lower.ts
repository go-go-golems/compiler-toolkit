import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram, MidType } from '@go-go-golems/ctk-mid';
import type { Binding, Core, Expr } from './core.ts';

type Env = Map<Binding, V>;
const FALSE = 2n, TRUE = 6n, WORD = 8;
const word = (index: number) => ({ offset: index * WORD, align: 3 });
const code = { offset: 0, align: 2 }, arity = { offset: 4, align: 2 };

export function decode(value: bigint): number | boolean {
  if (value === FALSE || value === TRUE) return value === TRUE;
  if ((value & 3n) === 0n) return Number(value >> 2n);
  throw Error('expected an integer or Boolean result');
}

// This closed-program arena starts at an aligned nonzero address. Its lifetime
// is one call of main. Grow by the number of additional Wasm pages required.
function allocator(b: AnyBuilder, size: V) {
  const c = new MidControl(b);
  const trap = c.label('tooLarge'), grow = c.label('grow'), done = c.label('ready');
  const i = (n: number) => b['i32.const'](n);
  const base = b['global.get']({ global: 0, ty: 'i32' });
  const end = b['i32.add'](base, size);
  c.branchOut(b['i32.lt_u'](end, base), trap);
  const pages = b['memory.size']();
  const need = b['i32.add'](i(1), b['i32.shr_u'](b['i32.sub'](end, i(1)), i(16)));
  c.branch(b['i32.gt_u'](need, pages), grow, done);
  c.bind(grow);
  const old = b['memory.grow'](b['i32.sub'](need, pages));
  c.branch(b['i32.eq'](old, i(-1)), trap, done);
  c.bind(trap);
  b.unreachable();
  c.bind(done);
  b['global.set'](end, { global: 0 });
  c.ret(base);
}

export function lower(core: Core): MidProgram {
  const p = mid.program({
    mems: [{ limits: { min: 1 } }],
    globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: WORD }] }],
  });
  const width = core.procedures.reduce((n, fn) => Math.max(n, fn.params.length), 0);
  const signature: MidType[] = ['i64', 'i32', ...Array<MidType>(width).fill('i64')];
  const alloc = p.declare('alloc', ['i32'], ['i32']);
  const dispatch = p.declare('apply', signature, ['i64']);
  const main = p.declare('main', [], ['i64']);
  p.exportFunction('main', main);
  p.define(alloc, allocator);

  function build(b: AnyBuilder, incoming?: V[]) {
    const c = new MidControl(b);
    const loop = incoming && c.label('dispatch', signature);
    const i = (n: number): V => b['i32.const'](n);
    const w = (n: bigint): V => b['i64.const'](n);
    const ptr = (v: V): V => b['i32.wrap_i64'](v);
    const wide = (v: V): V => b['i64.extend_i32_u'](v);
    const reserve = (n: number): V => b.call(i(n * WORD), { func: alloc, ty: 'i32' });
    let trap: Label | undefined;
    const failure = () => trap ??= c.label('invalid');
    const require = (test: V) => c.branchOut(b['i32.eqz'](test), failure());
    const boolean = (test: V): V => b.select(w(TRUE), w(FALSE), test);
    const truth = (v: V): V => b['i64.ne'](v, w(FALSE));
    const tag = (v: V): V => b['i64.and'](v, w(3n));

    function primitive(name: string, args: V[]) {
      if (name === 'not') return boolean(b['i64.eq'](args[0], w(FALSE)));
      const [a, z] = args.map(v => {
        require(b['i64.eqz'](tag(v)));
        return b['i64.shr_s'](v, w(2n));
      });
      if (name === 'zero?') return boolean(b['i64.eqz'](a));
      const op = new Map([['=', 'eq'], ['<', 'lt_s'], ['<=', 'le_s'], ['>', 'gt_s'], ['>=', 'ge_s']]).get(name);
      if (op) return boolean(b['i64.' + op](a, z));
      // A product of signed i32 operands is exact in i64. Narrow only after checking.
      const result = b[name === '+' ? 'i64.add' : name === '-' ? 'i64.sub' : 'i64.mul'](a, z);
      require(b['i64.eq'](result, b['i64.extend_i32_s'](ptr(result))));
      return b['i64.shl'](result, w(2n));
    }

    function install(env: Env, binding: Binding, value: V) {
      if (!binding.cell) env.set(binding, value);
      else {
        const cell = reserve(1);
        b['i64.store'](cell, value, word(0));
        env.set(binding, wide(cell));
      }
    }

    // A continuation is either local fallthrough, a join block or the procedure's
    // return. Only the last case permits rewriting an application to a loop edge.
    const value = (e: Expr, env: Env): V => emit(e, env)!;
    function emit(e: Expr, env: Env, dest?: Label | 'return'): V | undefined {
      b.loc(e.at);
      let result: V;
      switch (e.kind) {
        case 'literal':
          result = w(typeof e.value === 'boolean' ? (e.value ? TRUE : FALSE) : BigInt(e.value) << 2n);
          break;
        case 'get': {
          const slot = env.get(e.binding)!;
          result = e.binding.cell ? b['i64.load'](ptr(slot), word(0)) : slot;
          break;
        }
        case 'set': {
          const rhs = value(e.value, env);
          b.loc(e.at);
          b['i64.store'](ptr(env.get(e.binding)!), rhs, word(0));
          result = w(FALSE);
          break;
        }
        case 'let': {
          const inner = new Map(env);
          if (e.recursive)
            for (const init of e.inits) install(inner, init.binding, w(FALSE));
          for (const { binding, value: rhs } of e.inits) {
            const initial = value(rhs, inner);
            b.loc(binding.at);
            if (e.recursive) b['i64.store'](ptr(inner.get(binding)!), initial, word(0));
            else install(inner, binding, initial);
          }
          return emit(e.body, inner, dest);
        }
        case 'begin':
          for (let j = 0; j < e.items.length - 1; j++) value(e.items[j], env);
          return emit(e.items[e.items.length - 1], env, dest);
        case 'if': {
          const yes = c.label('then'), no = c.label('else');
          const join = dest ?? c.label('result', ['i64']);
          const test = value(e.test, env);
          b.loc(e.at);
          c.branch(truth(test), yes, no);
          c.bind(yes);
          emit(e.yes, env, join);
          c.bind(no);
          emit(e.no, env, join);
          return dest || join === 'return' ? undefined : c.bind(join)[0];
        }
        case 'lambda': {
          const fn = core.procedures[e.code], ref = reserve(1 + fn.free.size);
          b['i32.store'](ref, i(fn.id), code);
          b['i32.store'](ref, i(fn.params.length), arity);
          let field = 1;
          for (const capture of fn.free) b['i64.store'](ref, env.get(capture)!, word(field++));
          result = b['i64.or'](wide(ref), w(1n));
          break;
        }
        case 'primitive': {
          const args = e.args.map(a => value(a, env));
          b.loc(e.at);
          result = primitive(e.name, args);
          break;
        }
        case 'call': {
          const fn = value(e.operator, env);
          const args = e.args.map(a => value(a, env));
          b.loc(e.at);
          if (args.length > width) throw Error(e.at + ': no procedure accepts ' + args.length + ' arguments');
          const argc = i(args.length);
          while (args.length < width) args.push(w(0n));
          if (dest === 'return' && loop) {
            c.goto(loop, fn, argc, ...args);
            return;
          }
          result = b.call(fn, argc, ...args, { func: dispatch, ty: 'i64' });
          break;
        }
      }
      if (dest === 'return') c.ret(result);
      else if (dest) c.goto(dest, result);
      else return result;
    }

    if (incoming && loop) {
      c.goto(loop, ...incoming);
      const [self, argc, ...args] = c.bind(loop);
      require(b['i64.eq'](tag(self), w(1n)));
      const ref = b['i32.sub'](ptr(self), i(1));
      require(b['i32.eq'](argc, b['i32.load'](ref, arity)));
      const labels = core.procedures.map(fn => c.label('proc' + fn.id + '_'));
      b.switch(b['i32.load'](ref, code), labels.map((l, k) => [k, l.block.to()]), failure().block.to());
      for (const fn of core.procedures) {
        c.bind(labels[fn.id]);
        b.loc(fn.at);
        const env: Env = new Map();
        let field = 1;
        for (const capture of fn.free) env.set(capture, b['i64.load'](ref, word(field++)));
        fn.params.forEach((binding, j) => install(env, binding, args[j]));
        emit(fn.body, env, 'return');
      }
    } else {
      b['global.set'](i(WORD), { global: 0 });
      emit(core.main, new Map(), 'return');
    }
    if (trap) {
      c.bind(trap);
      b.unreachable();
    }
  }
  p.define(dispatch, (b, ...args) => build(b, args));
  p.define(main, b => build(b));
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}
