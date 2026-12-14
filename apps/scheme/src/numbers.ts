import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { ATOMIC } from './heap.ts';
import { math } from './math.ts';
import { FALSE, REAL, TRUE, WORD, word } from './values.ts';

const comparisons = new Map([['=', 'eq'], ['<', 'lt'], ['<=', 'le'], ['>', 'gt'], ['>=', 'ge']]);
const binary = new Map([['+', 'add'], ['-', 'sub'], ['*', 'mul'], ['/', 'div'], ['min', 'min'], ['max', 'max']]);
const rounding = new Map([['floor', 'floor'], ['ceiling', 'ceil'], ['round', 'nearest'], ['truncate', 'trunc']]);

export function box(b: AnyBuilder, alloc: number, v: V) {
  const address = b.call(b['i32.const'](WORD), b['i32.const'](ATOMIC), { func: alloc, ty: 'i32' });
  b['f64.store'](address, v, word(0));
  return b['i64.or'](b['i64.extend_i32_u'](address), b['i64.const'](REAL));
}

// Emit a helper only for an operator the module actually uses. Each direct
// invocation and its procedure wrapper therefore share one numeric policy.
export function numbers(p: ProgramBuilder, alloc: number) {
  const needed = new Map<string, number>();

  function primitive(b: AnyBuilder, name: string, args: V[]): V {
    const w = (n: bigint) => b['i64.const'](n);
    const call = (...operands: V[]): V => {
      const id = p.declare('number_' + name, operands.map(() => 'i64'), ['i64']);
      needed.set(name, id);
      return b.call(...operands, { func: id, ty: 'i64' });
    };
    if (name === 'zero?') return primitive(b, '=', [args[0], w(0n)]);
    if (comparisons.has(name)) {
      let ok = b['i32.const'](1);
      for (let j = 1; j < args.length; j++)
        ok = b['i32.and'](ok, b['i64.eq'](call(args[j - 1], args[j]), w(TRUE)));
      return b.select(w(TRUE), w(FALSE), ok);
    }
    if (binary.has(name)) {
      if (!args.length) return w(name === '+' ? 0n : 4n);
      if (args.length === 1) {
        if (name === '-' || name === '/') return call(w(name === '-' ? 0n : 4n), args[0]);
        return args[0];
      }
      return args.reduce((x, y) => call(x, y));
    }
    return call(...args);
  }

  function operation(name: string, b: AnyBuilder, x: V, y?: V) {
    const c = new MidControl(b);
    const w = (n: bigint) => b['i64.const'](n);
    const bool = (test: V) => b.select(w(TRUE), w(FALSE), test);
    const exact = (v: V) => b['i64.eqz'](b['i64.and'](v, w(3n)));
    const real = (v: V) => b['i64.eq'](b['i64.and'](v, w(7n)), w(REAL));
    const unbox = (v: V) => b['f64.load'](b['i32.wrap_i64'](b['i64.sub'](v, w(REAL))), word(0));
    const integer = (v: V) => b['i64.shr_s'](v, w(2n));

    if (name === 'exact?' || name === 'inexact?') {
      c.ret(bool(name === 'exact?' ? exact(x) : real(x)));
      return;
    }
    if (name === 'integer?') {
      const test = c.label('real');
      c.branchOut(real(x), test);
      c.ret(bool(exact(x)));
      c.bind(test);
      const z = unbox(x);
      c.ret(bool(b['i32.and'](b['f64.eq'](z, b['f64.trunc'](z)),
        b['f64.eq'](b['f64.sub'](z, z), b['f64.const'](0n)))));
      return;
    }
    if (name === 'eqv?') {
      const test = c.label('reals');
      c.branchOut(b['i32.and'](real(x), real(y!)), test);
      c.ret(bool(b['i64.eq'](x, y)));
      c.bind(test);
      c.ret(bool(b['f64.eq'](unbox(x), unbox(y!))));
      return;
    }

    const invalid = c.label('invalid');
    const require = (test: V) => c.branchOut(b['i32.eqz'](test), invalid);
    function checked(v: V) {
      // Products of two signed 32-bit inputs are exact in i64.
      const fits = b['i64.eq'](v, b['i64.extend_i32_s'](b['i32.wrap_i64'](v)));
      c.ret(b.select(b['i64.shl'](v, w(2n)), w(FALSE), fits));
    }
    function asReal(v: V): V {
      const join = c.label('double', ['f64']);
      c.branchOut(exact(v), join, b['f64.convert_i64_s'](integer(v)));
      require(real(v));
      c.goto(join, unbox(v));
      return c.bind(join)[0];
    }

    const op = comparisons.get(name);
    if (name === 'quotient' || name === 'remainder' || name === 'modulo') {
      const mixed = c.label('mixed');
      c.branchOut(b['i32.eqz'](b['i32.and'](exact(x), exact(y!))), mixed);
      const a = integer(x), d = integer(y!);
      if (name === 'quotient') checked(b['i64.div_s'](a, d));
      else {
        let r = b['i64.rem_s'](a, d);
        if (name === 'modulo') {
          // Unlike remainder, a nonzero modulo has the divisor's sign.
          const different = b['i64.lt_s'](b['i64.xor'](r, d), w(0n));
          const adjust = b['i32.and'](different, b['i64.ne'](r, w(0n)));
          r = b.select(b['i64.add'](r, d), r, adjust);
        }
        checked(r);
      }
      c.bind(mixed);
      const u = asReal(x), v = asReal(y!);
      const q = b[name === 'modulo' ? 'f64.floor' : 'f64.trunc'](b['f64.div'](u, v));
      c.ret(box(b, alloc, name === 'quotient' ? q : b['f64.sub'](u, b['f64.mul'](q, v))));
    } else if (name.startsWith('%') && math.has(name.slice(1))) {
      const args = y ? [asReal(x), asReal(y)] : [asReal(x)];
      c.ret(box(b, alloc, b.call(...args, { func: p.index(name.slice(1)), ty: 'f64' })));
    } else if (name === '%digit-int') {
      checked(b['i64.extend_i32_s'](b['i32.trunc_f64_s'](asReal(x))));
    } else if (name === 'inexact') {
      c.ret(box(b, alloc, asReal(x)));
    } else if (!y) {
      if (name !== 'sqrt') {
        const convert = c.label('convert');
        c.branchOut(real(x), convert);
        require(exact(x));
        c.ret(x);
        c.bind(convert);
      }
      const f = name === 'sqrt' ? 'sqrt' : rounding.get(name);
      if (!f) throw Error('unknown unary number procedure ' + name);
      c.ret(box(b, alloc, b['f64.' + f](asReal(x))));
    } else {
      const mixed = c.label('mixed');
      c.branchOut(b['i32.eqz'](b['i32.and'](exact(x), exact(y))), mixed);
      if (op) c.ret(bool(b['i64.' + op + (op === 'eq' ? '' : '_s')](x, y)));
      else if (name === 'max' || name === 'min') c.ret(b.select(x, y, b[name === 'max' ? 'i64.gt_s' : 'i64.lt_s'](x, y)));
      else {
        const a = integer(x), d = integer(y);
        if (name === '/') {
          const integral = c.label('integral');
          c.branchOut(b['i64.eqz'](b['i64.rem_s'](a, d)), integral);
          c.ret(w(FALSE));
          c.bind(integral);
          checked(b['i64.div_s'](a, d));
        } else checked(b['i64.' + binary.get(name)](a, d));
      }
      c.bind(mixed);
      const a = asReal(x), d = asReal(y);
      if (op) c.ret(bool(b['f64.' + op](a, d)));
      else c.ret(box(b, alloc, b['f64.' + binary.get(name)](a, d)));
    }
    c.bind(invalid);
    b.unreachable();
  }

  return {
    primitive,
    define() {
      for (const [name, id] of needed) p.define(id, (b, x, y) => operation(name, b, x, y));
    },
  };
}
