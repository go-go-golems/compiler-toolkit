import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import type { Label } from '@go-go-golems/ctk-mid';
import { integer } from './forms.ts';
import type { Definition, Form, Layout, Scalar } from './forms.ts';

export interface Target {
  index: number;
  arity: number;
}

export const word = (i: number) => ({ offset: i * 8, align: 3 });
export const field = (offset: number) => ({ offset, align: 2 });

/** Every completion reaches a label with one destination token. Its values already occupy out. */
export function lower(
  fn: Definition, targets: Map<string, Target>, layout: Layout,
  b: AnyBuilder, ctx: V, argv: V, out: V,
): void {
  const ctl = new MidControl(b);
  const frame = b['frame.enter']();
  const i32 = (n: number) => b['i32.const'](n);
  const normal = i32(0);
  const join = (name: string) => ctl.label(name, ['i32']);
  const params = new Map(fn.params.map((name, i) => [name, b['i64.load'](argv, word(i))]));
  if (params.size !== fn.params.length) throw Error(fn.name + ': duplicate parameter');
  for (const name of params.keys())
    if (layout.specials.has(name)) throw Error(fn.name + ': parameter is special: ' + name);

  function special(name: string) {
    const offset = layout.specials.get(name);
    if (offset === undefined) throw Error(fn.name + ': unknown special ' + name);
    return { offset, align: 3 };
  }

  function scalar(x: Scalar): V {
    if (typeof x === 'string') return params.get(x) ?? b['i64.load'](ctx, special(x));
    if (typeof x === 'number' || typeof x === 'bigint') return b['i64.const'](integer(x));
    return b[x[0] === '+' ? 'i64.add' : 'i64.sub'](scalar(x[1]), scalar(x[2]));
  }

  function write(area: V, values: V[]) {
    values.forEach((value, i) => b['i64.store'](area, value, word(i + 1)));
    b['i32.store'](area, i32(values.length), field(0));
  }

  // A pending transfer always skips a PROGN tail. A MULTIPLE-VALUE-PROG1 tail also
  // preserves normal values. An UNWIND-PROTECT cleanup runs for both completions.
  function preserve(first: Form, cleanup: Form, always: boolean, area: V, done: Label) {
    const clean = join('cleanup');
    emit(first, area, clean);
    const [saved] = ctl.bind(clean);
    if (!always) ctl.branchOut(saved, done, saved);
    const scratch = b['stack.slot'](frame, { size: layout.resultBytes, align: 8 });
    const resume = join('resume');
    emit(cleanup, scratch, resume);
    const [replacement] = ctl.bind(resume);
    ctl.branchOut(b['i32.eqz'](replacement), done, saved);
    // Only a transfer escaping cleanup replaces the protected count and payload.
    const count = b['i32.load'](scratch, field(0));
    const bytes = b['i32.shl'](b['i32.add'](count, i32(1)), i32(3));
    b['memory.copy'](area, scratch, bytes);
    ctl.goto(done, replacement);
  }

  function emit(form: Form, area: V, done: Label): void {
    switch (form[0]) {
      case 'values':
        write(area, (form.slice(1) as Scalar[]).map(scalar));
        ctl.goto(done, normal);
        return;
      case 'setq': {
        const value = scalar(form[2]);
        b['i64.store'](ctx, value, special(form[1]));
        write(area, [value]);
        ctl.goto(done, normal);
        return;
      }
      case 'call': {
        const [, name, ...args] = form;
        const callee = targets.get(name);
        if (!callee) throw Error(fn.name + ': unknown function ' + name);
        if (args.length !== callee.arity) throw Error(name + ' expects ' + callee.arity + ' arguments');
        const actual = args.length ? b['stack.slot'](frame, { size: 8 * args.length, align: 8 }) : argv;
        args.forEach((arg, i) => b['i64.store'](actual, scalar(arg), word(i)));
        ctl.goto(done, b.call(ctx, actual, area, { func: callee.index, ty: 'i32' }));
        return;
      }
      case 'if': {
        const [, left, right] = form[1];
        const yes = ctl.label('then'), no = ctl.label('else');
        ctl.branch(b['i64.eq'](scalar(left), scalar(right)), yes, no);
        ctl.bind(yes);
        emit(form[2], area, done);
        ctl.bind(no);
        emit(form[3], area, done);
        return;
      }
      case 'let': {
        const [name, initial] = form[1];
        const cell = special(name);
        const old = b['i64.load'](ctx, cell);
        b['i64.store'](ctx, scalar(initial), cell);
        const leave = join('unbind');
        emit(form[2], area, leave);
        const [token] = ctl.bind(leave);
        b['i64.store'](ctx, old, cell);
        ctl.goto(done, token);
        return;
      }
      case 'catch': {
        const cell = field(layout.tags.get(form[1])!);
        const depth = field(layout.depth);
        const previous = b['i32.load'](ctx, cell);
        const outer = b['i32.load'](ctx, depth);
        const mine = b['i32.add'](outer, i32(1));
        b['i32.store'](ctx, mine, depth);
        b['i32.store'](ctx, mine, cell);
        const leave = join('catch');
        emit(form[2], area, leave);
        const [token] = ctl.bind(leave);
        b['i32.store'](ctx, previous, cell);
        b['i32.store'](ctx, outer, depth);
        ctl.goto(done, b.select(normal, token, b['i32.eq'](mine, token)));
        return;
      }
      case 'throw': {
        const send = join('throw');
        emit(form[2], area, send);
        const [token] = ctl.bind(send);
        const target = b['i32.load'](ctx, field(layout.tags.get(form[1])!));
        ctl.goto(done, b.select(token, target, token));
        return;
      }
      case 'progn': {
        const next = join('next');
        emit(form[1], area, next);
        const [token] = ctl.bind(next);
        ctl.branchOut(token, done, token);
        emit(form[2], area, done);
        return;
      }
      case 'multiple-value-prog1':
      case 'unwind-protect':
        preserve(form[1], form[2], form[0] === 'unwind-protect', area, done);
    }
  }
  const done = join('return');
  emit(fn.body, out, done);
  const [token] = ctl.bind(done);
  b['frame.leave'](frame);
  ctl.ret(token);
}
