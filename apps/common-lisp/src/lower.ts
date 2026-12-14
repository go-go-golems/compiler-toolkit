import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import type { Label } from '@go-go-golems/ctk-mid';
import { NIL } from './atoms.ts';
import { emitText } from './text.ts';
import { inspect } from './cons.ts';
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
  fn: Definition, targets: Map<string, Target>, layout: Layout, cons: number | undefined, image: { table: number; start: number },
  b: AnyBuilder, ctx: V, argv: V, out: V,
): void {
  const ctl = new MidControl(b);
  const frame = b['frame.enter']();
  const i32 = (n: number) => b['i32.const'](n);
  const normal = i32(0);
  const join = (name: string) => ctl.label(name, ['i32']);
  type Cell = { base: V; field: ReturnType<typeof word> };
  let locals = new Map<string, Cell>();
  fn.params.forEach((name, i) => {
    if (locals.has(name)) throw Error(fn.name + ': duplicate parameter');
    if (layout.specials.has(name)) throw Error(fn.name + ': parameter is special: ' + name);
    // Every call site owns its argument area. Mutating a parameter cannot alias a caller's lexical.
    locals.set(name, { base: argv, field: word(i) });
  });

  function location(name: string): Cell {
    const local = locals.get(name);
    if (local) return local;
    const offset = layout.specials.get(name);
    if (offset === undefined) throw Error(fn.name + ': unbound variable ' + name);
    return { base: ctx, field: { offset, align: 3 } };
  }
  const read = (cell: Cell) => b['i64.load'](cell.base, cell.field);
  const store = (cell: Cell, value: V) => b['i64.store'](cell.base, value, cell.field);

  function scalar(x: Scalar): V {
    if (typeof x === 'string') return read(location(x));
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

  // The producer has finished before any binding becomes visible. Lexical
  // scope is a compile-time map. Dynamic scope needs a runtime restoration edge.
  function bindings(names: readonly string[], values: V[], body: Form, area: V, done: Label) {
    const outer = locals;
    locals = new Map(outer);
    const saved = new Map<Cell, V>();
    if (new Set(names).size !== names.length) throw Error(fn.name + ': duplicate binding');
    names.forEach((name, i) => {
      if (layout.specials.has(name)) {
        const cell = location(name);
        saved.set(cell, read(cell));
        store(cell, values[i]);
      } else {
        const slot = b['stack.slot'](frame, { size: 8, align: 8 });
        locals.set(name, { base: slot, field: word(0) });
        b['i64.store'](slot, values[i], word(0));
      }
    });
    const leave = saved.size ? join('unbind') : done;
    emit(body, area, leave);
    locals = outer;
    if (saved.size) {
      const [token] = ctl.bind(leave);
      for (const [cell, old] of saved) store(cell, old);
      ctl.goto(done, token);
    }
  }

  function emit(form: Form, area: V, done: Label): void {
    switch (form[0]) {
      case 'values':
        write(area, (form.slice(1) as Scalar[]).map(scalar));
        ctl.goto(done, normal);
        return;
      case 'multiple-value-list': {
        const complete = join('collect');
        emit(form[1], area, complete);
        const [token] = ctl.bind(complete);
        ctl.branchOut(token, done, token);
        const count = b['i32.load'](area, field(0));
        let tail = b['i64.const'](NIL);
        // Each candidate slot is at a fixed frame offset. Skip absent slots
        // before loading them and leave the input intact until the last cons.
        for (let i = layout.capacity - 1; i >= 0; i--) {
          const next = ctl.label('tail', ['i64']);
          ctl.branchOut(b['i32.le_u'](count, i32(i)), next, tail);
          const x = b['i64.load'](area, word(i + 1));
          ctl.goto(next, b.call(ctx, x, tail, { func: cons!, ty: 'i64' }));
          [tail] = ctl.bind(next);
        }
        write(area, [tail]);
        ctl.goto(done, normal);
        return;
      }
      case 'text': {
        const [, op, ...args] = form;
        write(area, [emitText(b, op, args.map(scalar), ctx, layout.heap, image)]);
        ctl.goto(done, normal);
        return;
      }
      case 'cons':
        write(area, [b.call(ctx, scalar(form[1]), scalar(form[2]), { func: cons!, ty: 'i64' })]);
        ctl.goto(done, normal);
        return;
      case 'car': case 'cdr': case 'consp': case 'integerp': case 'symbolp':
        write(area, [inspect(b, form[0], scalar(form[1]))]);
        ctl.goto(done, normal);
        return;
      case 'setq': {
        const value = scalar(form[2]);
        store(location(form[1]), value);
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
        bindings([name], [scalar(initial)], form[2], area, done);
        return;
      }
      case 'bind': {
        const [, names, producer, body, missing] = form;
        const complete = join('bind');
        emit(producer, area, complete);
        const [token] = ctl.bind(complete);
        ctl.branchOut(token, done, token);
        const count = b['i32.load'](area, field(0));
        const empty = scalar(missing);
        const values = names.map((_, i) => i >= layout.capacity ? empty :
          b.select(b['i64.load'](area, word(i + 1)), empty, b['i32.gt_u'](count, i32(i))));
        bindings(names, values, body, area, done);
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
