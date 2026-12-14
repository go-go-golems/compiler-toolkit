import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { f64bits, mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram, MidType } from '@go-go-golems/ctk-mid';
import { planCalls } from './calls.ts';
import type { Binding, Core, Expr, Procedure } from './core.ts';
import { concatenate, textImage } from './text.ts';
import { characterImage, characterPrimitive } from './characters.ts';
import { vectorPrimitive } from './vectors.ts';
import { services } from './host.ts';
import { math } from './math.ts';
import { box, numbers } from './numbers.ts';
import { BYTES, CHARACTER, CLOSURE, EMPTY, FALSE, PAIR, REAL, MUTABLE_STRING, STRING, SYMBOL, TRUE, WORD, word, wrappers } from './values.ts';

type Env = Map<Binding, V>;
const code = { offset: 0, align: 2 };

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
  // The interpreter copies the old buffer on grow. Doubling bounds the
  // cumulative copied bytes by the size of the final arena. Fall back to
  // the required size if a host refuses the speculative capacity.
  const exact = b['i32.sub'](need, pages);
  const extra = b.select(pages, exact, b['i32.gt_u'](pages, exact));
  const old = b['memory.grow'](extra);
  c.branchOut(b['i32.ne'](old, i(-1)), done);
  c.branch(b['i32.eq'](b['memory.grow'](exact), i(-1)), trap, done);
  c.bind(trap);
  b.unreachable();
  c.bind(done);
  b['global.set'](end, { global: 0 });
  c.ret(base);
}

export function lower(core: Core): MidProgram {
  const { targets, boxed, free, omitted } = planCalls(core);
  const image = textImage(core.texts);
  const unicode = characterImage(core.usedPrimitives, image.end);
  const roots = new Map<Binding, number>();
  let start = unicode.end;
  if (core.usedPrimitives.has('%capture') && core.main.kind === 'let' && core.main.recursive) {
    for (const { binding } of core.main.inits) {
      if (omitted.has(binding)) continue;
      roots.set(binding, start);
      start += WORD;
    }
  }
  const p = mid.program({
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    mems: [{ limits: { min: Math.ceil(start / 65536) } }],
    globals: [start, image.head].map(value =>
      ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] })),
  });
  p.datas.push({ at: 0, bytes: image.bytes });
  if (unicode.bytes.length) p.datas.push({ at: image.end, bytes: unicode.bytes });
  const width = [...boxed].reduce((n, fn) => Math.max(n, fn.params.length), 0);
  // Boxed functions share a table signature. Only arguments beyond
  // the largest fixed prefix need a list when the arity is known statically.
  const signature: MidType[] = ['i64', 'i32', 'i64', ...Array<MidType>(width).fill('i64')];
  for (const [name, op] of math)
    if (core.usedPrimitives.has('%' + name)) p.importFunction('math', name, Array(op.length).fill('f64'), ['f64']);
  const imports = new Map<string, number>();
  for (const [name, op] of services)
    if (core.usedPrimitives.has(name))
      imports.set(name, p.importFunction('scheme', name, Array(op.length - 1).fill('i64'), ['i64']));
  const alloc = p.declare('alloc', ['i32'], ['i32']);
  const sig = p.typeIndex(signature, ['i64']);
  const entries = core.procedures.map(fn => {
    const name = 'proc' + fn.id;
    const captures = [...free.get(fn)!];
    const params = boxed.has(fn) ? signature : Array<MidType>(captures.length + fn.params.length).fill('i64');
    const func = p.declare(name, params, ['i64']);
    const slot = boxed.has(fn) ? p.tableIndex(name) : undefined;
    return { func, params, captures, slot };
  });
  const main = p.declare('main', [], ['i64']);
  p.exportFunction('main', main);
  p.define(alloc, allocator);
  const numeric = numbers(p, alloc);
  let append: number | undefined;

  if (imports.size) {
    p.exportFunction('__allocate', alloc);
    append = p.declare('text_append', ['i32', 'i32'], ['i32']);
    const intern = p.declare('__intern', ['i32'], ['i32']);
    p.exportFunction('__intern', intern);
    p.define(intern, (b, x) => new MidControl(b).ret(
      b.call(x, b['i32.const'](image.addresses[0]), { func: append!, ty: 'i32' })));
  }

  function build(b: AnyBuilder, caller?: Procedure, incoming: V[] = []) {
    const c = new MidControl(b);
    const loop = caller && c.label('entry', entries[caller.id].params);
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
    const tagged = (x: V, mask: bigint, tag: bigint): V => b['i64.eq'](b['i64.and'](x, w(mask)), w(tag));
    const symbol = (x: V): V =>
      b['i32.and'](b['i64.gt_s'](x, w(EMPTY)), tagged(x, 7n, SYMBOL));
    function pair(a: V, d: V) {
      const address = reserve(2);
      b['i64.store'](address, a, word(0));
      b['i64.store'](address, d, word(1));
      return b['i64.or'](wide(address), w(PAIR));
    }
    // A mutable string is a private cell containing an immutable interned
    // spelling. Copies can share that spelling until either cell changes.
    function spelling(v: V) {
      require(tagged(v, 7n, STRING));
      const done = c.label('spelling', ['i64']);
      c.branchOut(b['i64.lt_u'](v, w(MUTABLE_STRING)), done, v);
      c.goto(done, b['i64.load'](b['i32.sub'](ptr(v), i(Number(STRING))), word(0)));
      return c.bind(done)[0];
    }
    function mutable(address: V) {
      const cell = reserve(1);
      b['i64.store'](cell, b['i64.or'](wide(address), w(STRING)), word(0));
      return b['i64.or'](wide(cell), w(MUTABLE_STRING));
    }
    function intern(a: V, z: V) {
      append ??= p.declare('text_append', ['i32', 'i32'], ['i32']);
      return b.call(a, z, { func: append, ty: 'i32' });
    }
    function primitive(name: string, args: V[]) {
      const imported = imports.get(name);
      if (imported !== undefined) return b.call(...args, { func: imported, ty: 'i64' });
      if (name.startsWith('%small-')) name = name.slice(7);
      const [x, y] = args;
      switch (name) {
        case 'not': return boolean(b['i64.eq'](x, w(FALSE)));
        case 'list': return args.reduceRight((rest, item) => pair(item, rest), w(EMPTY));
        case 'cons': return pair(x, y);
        case 'car': case 'cdr': case 'set-car!': case 'set-cdr!': {
          require(tagged(x, 7n, PAIR));
          const address = b['i32.sub'](ptr(x), i(Number(PAIR)));
          const field = word(name.includes('cdr') ? 1 : 0);
          if (name.startsWith('set-')) {
            b['i64.store'](address, y, field);
            return w(FALSE);
          }
          return b['i64.load'](address, field);
        }
        case '%string=?': return boolean(b['i64.eq'](spelling(x), spelling(y)));
        case 'eq?': return boolean(b['i64.eq'](x, y));
        case 'null?': return boolean(b['i64.eq'](x, w(EMPTY)));
        case 'pair?': return boolean(tagged(x, 7n, PAIR));
        case 'symbol?': return boolean(symbol(x));
        case 'string?': return boolean(tagged(x, 7n, STRING));
        case 'symbol->string':
          require(symbol(x));
          return b['i64.add'](x, w(STRING - SYMBOL));
        case 'string->symbol':
          return b['i64.sub'](spelling(x), w(STRING - SYMBOL));
        case 'string-append': {
          const addresses = args.map(arg => b['i32.sub'](ptr(spelling(arg)), i(Number(STRING))));
          return mutable(addresses.length ? addresses.reduce(intern) : i(image.addresses[0]));
        }
        case '%string-assign!': {
          require(b['i64.eq'](b['i64.and'](x, w(~0xfffffff8n)), w(MUTABLE_STRING)));
          const address = b['i32.sub'](ptr(x), i(Number(STRING)));
          b['i64.store'](address, spelling(y), word(0));
          return w(FALSE);
        }
        case '%string-bytes': {
          const address = b['i32.sub'](ptr(spelling(x)), i(Number(STRING)));
          const n = b['i32.load'](address, { offset: 4, align: 2 });
          const count = b['i64.shl'](wide(n), w(2n));
          const bytes = vectorPrimitive(b, alloc, require, '%bytevector', [count]);
          const payload = b['i32.add'](ptr(bytes), i(WORD - Number(TRUE)));
          b['memory.copy'](payload, b['i32.add'](address, i(WORD)), n);
          return bytes;
        }
        case '%string-from-bytes': {
          require(b['i64.eq'](b['i64.and'](x, w(~0xfffffff8n)), w(BYTES | TRUE)));
          const base = b['i32.sub'](ptr(x), i(Number(TRUE)));
          // A bytevector has its count at +0 and unused padding at +4.
          // Supply the text length there for the shared intern operation.
          const n = b['i32.load'](base, { offset: 0, align: 2 });
          b['i32.store'](base, n, { offset: 4, align: 2 });
          return mutable(intern(base, i(image.addresses[0])));
        }
        case 'number?': return boolean(b['i32.or'](tagged(x, 3n, 0n), tagged(x, 7n, REAL)));
        case 'boolean?': return boolean(b['i32.or'](b['i64.eq'](x, w(FALSE)), b['i64.eq'](x, w(TRUE))));
        case 'procedure?': return boolean(tagged(x, 7n, CLOSURE));
        case '%unhandled': require(i(0)); return w(FALSE);
      }
      for (const [type, kind] of wrappers) {
        const tag = kind | TRUE;
        if (name === '%' + type) {
          const cell = reserve(1);
          b['i64.store'](cell, x, word(0));
          return b['i64.or'](wide(cell), w(tag));
        }
        if (name === '%' + type + '?') return boolean(tagged(x, ~0xfffffff8n, tag));
        if (name === '%' + type + '-data') {
          require(tagged(x, ~0xfffffff8n, tag));
          return b['i64.load'](b['i32.sub'](ptr(x), i(Number(TRUE))), word(0));
        }
      }
      if (name.startsWith('%full-') || name.startsWith('char') || name === 'integer->char' || name === 'digit-value')
        return characterPrimitive(b, require, name, x, unicode.tables.get(name), y);
      if (name.includes('vector')) return vectorPrimitive(b, alloc, require, name, args);
      return numeric.primitive(b, name, args);
    }

    function install(env: Env, binding: Binding, value: V) {
      if (!binding.cell) env.set(binding, value);
      else {
        const cell = roots.has(binding) ? i(roots.get(binding)!) : reserve(1);
        b['i64.store'](cell, value, word(0));
        env.set(binding, wide(cell));
      }
    }

    function address(env: Env, binding: Binding) {
      const fixed = roots.get(binding);
      return fixed === undefined ? ptr(env.get(binding)!) : i(fixed);
    }

    // A continuation is either local fallthrough, a join block or the procedure's
    // return. Only the last case permits rewriting an application to a loop edge.
    const value = (e: Expr, env: Env): V => emit(e, env)!;
    function emit(e: Expr, env: Env, dest?: Label | 'return'): V | undefined {
      b.loc(e.at);
      let result: V;
      switch (e.kind) {
        case 'constant':
          if (e.tag === 'real') result = box(b, alloc, b['f64.const'](f64bits(e.value)));
          else if (e.tag === 'character') result = w(CHARACTER | TRUE | (BigInt(e.value) << 3n));
          else if (e.tag === 'empty') result = w(EMPTY);
          else result = w((e.tag === 'symbol' ? SYMBOL : STRING) + BigInt(image.addresses[e.value]));
          break;
        case 'literal':
          result = w(typeof e.value === 'boolean' ? (e.value ? TRUE : FALSE) : BigInt(e.value) << 2n);
          break;
        case 'get': {
          result = e.binding.cell ? b['i64.load'](address(env, e.binding), word(0)) : env.get(e.binding)!;
          break;
        }
        case 'set': {
          const rhs = value(e.value, env);
          b.loc(e.at);
          b['i64.store'](address(env, e.binding), rhs, word(0));
          result = w(FALSE);
          break;
        }
        case 'let': {
          const inner = new Map(env);
          if (e.recursive)
            for (const init of e.inits) if (!omitted.has(init.binding)) install(inner, init.binding, w(FALSE));
          for (const { binding, value: rhs } of e.inits) {
            if (omitted.has(binding)) continue;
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
          const { captures, slot } = entries[e.code];
          const ref = reserve(1 + captures.length);
          b['i32.store'](ref, i(slot!), code);
          let field = 1;
          for (const capture of captures) b['i64.store'](ref, env.get(capture)!, word(field++));
          result = b['i64.or'](wide(ref), w(CLOSURE));
          break;
        }
        case 'primitive': {
          const args = e.args.map(a => value(a, env));
          b.loc(e.at);
          result = primitive(e.name, args);
          break;
        }
        case 'call': {
          const target = targets.get(e);
          const entry = target && entries[target.id];
          const lifted = entry && entry.slot === undefined;
          const spread = !!e.spread;
          const fn = lifted ? undefined : value(e.operator, env);
          const args = e.args.map(a => value(a, env));
          b.loc(e.at);
          function invoke(tailPosition: boolean): V | undefined {
            let actual: V[];
            if (entry && lifted) actual = [...entry.captures.map(x => env.get(x)!), ...args];
            else {
              if (!target) require(tagged(fn!, 7n, CLOSURE));
              actual = pack(fn!, args, spread);
            }
            if (entry) {
              if (!tailPosition) return b.call(...actual, { func: entry.func, ty: 'i64' });
              if (target === caller) {
                c.goto(loop!, ...actual);
                return;
              }
              b['tail.call'](...actual, { func: entry.func });
            } else {
              // A closed program with no procedure values can only trap here.
              if (!p.table.length) {
                require(i(0));
                return w(FALSE);
              }
              const index = b['i32.load'](b['i32.sub'](ptr(fn!), i(1)), code);
              if (!tailPosition) return b['call_indirect'](...actual, index, { sig, table: 0, ty: 'i64' });
              b['tail.call_indirect'](...actual, index, { sig, table: 0 });
            }
            c.ret(w(0n)); // Mid tail transfers require a separate block terminator.
          }

          // Avoid dispatching to the numeric library for two machine
          // numbers. Reuse the evaluated operands if promotion is needed.
          if (e.small) {
            const slow = c.label('promote'), done = c.label('numeric', ['i64']);
            for (const arg of args) {
              const small = b['i32.or'](tagged(arg, 3n, 0n), tagged(arg, 7n, REAL));
              c.branchOut(b['i32.eqz'](small), slow);
            }
            const fast = numeric.primitive(b, e.small, args);
            if (['+', '-', '*', '/'].includes(e.small))
              c.branchOut(b['i64.eq'](fast, w(FALSE)), slow);
            c.goto(done, fast);
            c.bind(slow);
            c.goto(done, invoke(false)!);
            result = c.bind(done)[0];
            break;
          }
          const transferred = invoke(dest === 'return' && !!caller);
          if (!transferred) return;
          result = transferred;
          break;
        }
      }
      if (dest === 'return') c.ret(result);
      else if (dest) c.goto(dest, result);
      else return result;
    }

    function pack(fn: V, args: V[], spread: boolean) {
      let tail = spread ? args.pop()! : w(EMPTY);
      while (args.length > width) tail = pair(args.pop()!, tail);
      let argc = i(args.length);
      while (args.length < width) {
        if (!spread) { args.push(w(0n)); continue; }
        // A dynamic argument list can stop before the widest procedure.
        // Pass zero padding, but retain its actual prefix length.
        const next = c.label('spread', ['i64', 'i64', 'i32']);
        c.branchOut(b['i64.eq'](tail, w(EMPTY)), next, w(0n), tail, argc);
        require(tagged(tail, 7n, PAIR));
        const address = b['i32.sub'](ptr(tail), i(Number(PAIR)));
        c.goto(next, b['i64.load'](address, word(0)), b['i64.load'](address, word(1)), i(args.length + 1));
        const [arg, more, count] = c.bind(next);
        args.push(arg);
        tail = more;
        argc = count;
      }
      return [fn, argc, tail, ...args];
    }

    if (caller && loop) {
      const fn = caller;
      const { captures, slot } = entries[fn.id];
      c.goto(loop, ...incoming);
      const params = c.bind(loop);
      const env: Env = new Map();
      b.loc(fn.at);
      if (slot === undefined) {
        captures.forEach((x, j) => env.set(x, params[j]));
        fn.params.forEach((x, j) => install(env, x, params[captures.length + j]));
      } else {
        const [self, argc, tail, ...args] = params;
        const ref = b['i32.sub'](ptr(self), i(1));
        if (fn.rest) {
          require(b['i32.ge_u'](argc, i(fn.params.length)));
          let rest = tail;
          for (let j = args.length - 1; j >= fn.params.length; j--) {
            const next = c.label('rest', ['i64']);
            c.branchOut(b['i32.le_u'](argc, i(j)), next, rest);
            c.goto(next, pair(args[j], rest));
            rest = c.bind(next)[0];
          }
          install(env, fn.rest, rest);
        } else {
          require(b['i32.eq'](argc, i(fn.params.length)));
          require(b['i64.eq'](tail, w(EMPTY)));
        }
        let field = 1;
        for (const capture of captures) env.set(capture, b['i64.load'](ref, word(field++)));
        fn.params.forEach((binding, j) => install(env, binding, args[j]));
      }
      emit(fn.body, env, 'return');
    } else {
      b['global.set'](i(start), { global: 0 });
      b['global.set'](i(image.head), { global: 1 });
      emit(core.main, new Map(), 'return');
    }
    if (trap) {
      c.bind(trap);
      b.unreachable();
    }
  }
  for (const fn of core.procedures) p.define(entries[fn.id].func, (b, ...args) => build(b, fn, args));
  p.define(main, b => build(b));
  if (append !== undefined) p.define(append, (b, x, y) => concatenate(b, alloc, x, y));
  numeric.define();
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}
