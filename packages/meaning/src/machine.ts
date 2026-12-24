// machine.ts — interpreters for a machine's code, as Mid programs.
//
// All of them are made from the same two things: the machine's instructions (code.ts), and the meanings. A handler
// reads its fields, computes with the op's meaning on Mid's builder (`onMid`, the same reading `toMid` uses), stores
// the result, and goes to the next instruction. What differs is when an instruction is decoded and how the next
// handler is found:
//
//   decode   'each'    read the packed code at every step
//            'ahead'   `decode` turns the packed code into the wide layout once; the interpreter reads that
//   next     'shared'  back to one switch
//            'own'     a switch at the end of every handler
//            'tail'    every handler is a function, and calls the next one through the table, as a tail call
//            'goto'    direct threading, with `ahead`: the first word of an instruction is its handler's code address
//                      (mid's goto.ts), and every handler ends in a jump to the next one's
//            'tailgoto' the same between functions: the address is that of a handler's function, which is entered by a
//                      tail call with nothing to test
//
// The program exports `run(pc, registers)`, which gives what the code returns, and with `ahead` also
// `decode(from, size, to, map, labels)`, which writes the wide code at `to`; `map` is scratch space as large as the
// code. With `goto`, `run(0, labels)` writes the handlers' addresses there, once, for `decode` to use.

import { COLD, computedGoto, createMid, mid, typedParams } from '@go-go-golems/ctk-mid';
import type { MidProgram, ProgramOptions } from '@go-go-golems/ctk-mid';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import type { Field, Form, Machine } from './code.ts';
import { onMid } from './lower.ts';
import { meaningOf } from './means.ts';
import type { ValType } from './words.ts';

type V = AnyValue;

export interface InterpreterOptions {
  decode?: 'each' | 'ahead';
  next?: 'shared' | 'own' | 'tail' | 'goto' | 'tailgoto';
  /** memory in 64 KiB pages (default 16) */
  pages?: number;
  /**
   * for mid's specializer: `run(code, size, …arguments)` instead, with so many i32 arguments, its registers in a slot
   * of its own frame, and the marks the specializer goes by. A call with a constant `code` and `size` then becomes the
   * code's work (`specializeMid`)
   */
  specialize?: number;
  /** the program to add the functions to; default: a new one */
  into?: ReturnType<typeof mid.program>;
}

const align = (t: ValType): number => (t === 'i64' || t === 'f64' ? 3 : 2);
const isRegister = (f: Field): boolean => f.role === 'to' || f.role === 'from';

/** Mid with computed goto */
export const GotoMid = createMid().use(computedGoto);

/** whether the code has code addresses in it: those interpreters are written in `GotoMid`, and need `ahead` */
export const addressed = (next: InterpreterOptions['next']): boolean => next === 'goto' || next === 'tailgoto';

/** an empty program with a memory, exported as `memory`; `ir`: the Mid it is written in */
export const withMemory = (pages = 16, ir?: ProgramOptions['ir']) =>
  mid.program({ ir, mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });

export function interpreter(machine: Machine, { decode = 'each', next = 'shared', pages, specialize, into: p = withMemory(pages, addressed(next) ? GotoMid : undefined) }: InterpreterOptions = {}): MidProgram {
  const ahead = decode === 'ahead', { forms, slot } = machine;
  if (addressed(next) && !ahead) throw new TypeError(`interpreter: a code address needs a word of its own, so '${next}' goes with decode: 'ahead'`);

  /** one field of the instruction at pc; a register as its offset from the first one */
  const field = (b: AnyBuilder, pc: V, f: Field): V => {
    if (ahead) return b[`${f.type === 'i64' && !isRegister(f) ? 'i64' : 'i32'}.load`](pc, { offset: f.ahead, align: 2 });
    if (!isRegister(f)) return b[`${f.type}.load`](pc, { offset: f.packed, align: 2 });
    return b['i32.shl'](b['i32.load8_u'](pc, { offset: f.packed, align: 0 }), b['i32.const'](slot === 8 ? 3 : 2));
  };
  const opcode = (b: AnyBuilder, pc: V): V => (ahead ? b['i32.load'](pc, { offset: 0, align: 2 }) : b['i32.load8_u'](pc, { offset: 0, align: 0 }));

  /** what one instruction does: `on(pc)` continues at an address, `done(value)` leaves the interpreter */
  function handler(b: AnyBuilder, form: Form, pc: V, registers: V, on: (pc: V) => void, done: (v: V) => void): void {
    const at = (f: Field): V => b['ptr.add'](registers, field(b, pc, f));
    const read = (f: Field): V => b[`${f.type}.load`](at(f), { offset: 0, align: align(f.type) });
    const following = (): V => b['i32.add'](pc, b['i32.const'](ahead ? form.ahead : form.packed));
    const by = (role: Field['role']): Field[] => form.fields.filter(f => f.role === role);
    const [to] = by('to'), from = by('from'), [target] = by('target'), constants = by('attr');
    const jumped = (): V => (ahead ? field(b, pc, target) : b['i32.add'](pc, field(b, pc, target)));
    /** the next instruction, unless a value is zero */
    const branch = (c: V): void => {
      const [yes, no] = [b.block('on'), b.block('over')];
      b.br(c, yes.to(), no.to());
      b.at(yes), on(following());
      b.at(no), on(jumped());
    };
    if (form.op) {
      const o = meaningOf(form.op)!, args = from.map(read);
      const near = constants.filter(f => f.name.startsWith('#')).map(f => field(b, pc, f));
      const attrs: Record<string, V | boolean> = {}, flags: Field[] = [];
      for (const f of constants) {
        if (f.name.startsWith('#')) continue;
        if (form.op.spec.attrs?.[f.name] === 'bool') flags.push(f);
        else attrs[f.name] = field(b, pc, f);
      }
      // A meaning can branch in JavaScript. Generate only the chosen computation on each runtime path,
      // including its traps and continuation, so the other alternative is never evaluated at runtime.
      const emit = (i: number, values: typeof attrs): void => {
        const flag = flags[i];
        if (flag) {
          const yes = b.block('yes'), no = b.block('no');
          b.br(field(b, pc, flag), yes.to(), no.to());
          b.at(yes), emit(i + 1, { ...values, [flag.name]: true });
          b.at(no), emit(i + 1, { ...values, [flag.name]: false });
          return;
        }
        const m = onMid(b), r = o.means(m, [...args, ...near], values) as V | number | bigint;
        const x = typeof r === 'number' || typeof r === 'bigint' ? (m as any)[o.gives].const(r) : r;
        if (form.branch) return branch(x);
        b[`${to.type}.store`](at(to), x, { offset: 0, align: align(to.type) });
        on(following());
      };
      return emit(0, attrs);
    }
    switch (form.name) {
      case 'jump':
        return on(jumped());
      case 'jump/z':
        return branch(read(from[0]));
      case 'jump/is':
        return branch(b['i32.ne'](read(from[0]), field(b, pc, constants[0])));
      case 'ret':
        return done(read(from[0]));
      case 'trap':
        return void b.unreachable();
    }
    b[`${to.type}.store`](at(to), read(from[0]), { offset: 0, align: align(to.type) }); // a move
    on(following());
  }
  const sig = p.typeIndex(['i32', 'i32'], ['i32']); // of a handler that is a function
  const last = (b: AnyBuilder): Block<any> => {
    const now = b.current, none = b.block('none');
    COLD.set(none, true);
    b.at(none).unreachable();
    b.at(now);
    return none;
  };

  if (next === 'tail' || next === 'tailgoto') {
    const go = (b: AnyBuilder, pc: V, registers: V): void => {
      b[next === 'tail' ? 'tail.call_indirect' : 'tail.goto'](pc, registers, opcode(b, pc), { sig, table: 0 });
      b.ret(b['i32.const'](0));
    };
    const handles = forms.map(f => (p.tableIndex(`do ${f.name}`), p.declare(`do ${f.name}`, ['i32', 'i32'], ['i32'])));
    forms.forEach((form, k) => p.define(handles[k], (b, pc, registers) => handler(b, form, pc, b['ptr.fromint'](registers), to => go(b, to, registers), v => b.ret(v))));
    const run = p.declare('run', ['i32', 'i32'], ['i32']);
    p.define(run, (b, pc, registers) => go(b, pc, registers));
    p.exportFunction('run', run);
  } else {
    const own = specialize !== undefined, run = p.declare('run', Array(own ? 2 + specialize : 2).fill('i32'), ['i32']);
    p.define(run, (b, start, second, ...args) => {
      const frame = own && b['frame.enter'](), registers = own ? b['stack.slot'](frame, { size: 256 * slot, align: 8 }) : b['ptr.fromint'](second);
      args.forEach((x, k) => b['i32.store'](b['ptr.add'](registers, b['i32.const'](k * slot)), x, { offset: 0, align: 2 }));
      const none = last(b), blocks = forms.map(f => b.block(f.name)), at = blocks.map(k => typedParams(b, k, ['i32'])[0]);
      const choose = (pc: V): void =>
        void (next === 'goto' ? b.goto(opcode(b, pc), blocks.map((k, i) => [i, k.to(pc)])) : b.switch(opcode(b, pc), blocks.map((k, i) => [i, k.to(pc)]), none.to()));
      let on = choose;
      if (next === 'goto') {
        const [tell, begin] = [b.block('tell'), b.block('begin')];
        b.br(b['i32.eqz'](start), tell.to(), begin.to());
        b.at(tell);
        forms.forEach((_, i) => b['i32.store'](registers, b['goto.label']({ case: i }), { offset: 4 * i, align: 2 }));
        b.ret(b['i32.const'](0));
        b.at(begin);
      }
      if (next === 'shared' || next === 'goto') {
        const step = b.block('step'), [pc] = typedParams(b, step, ['i32']);
        b.jump(step.to(start));
        b.at(step);
        if (own) b['spec.key'](pc), b['spec.const'](start, second);
        choose(pc);
        on = to => void b.jump(step.to(to));
      } else choose(start);
      forms.forEach((form, i) => {
        b.at(blocks[i]);
        handler(b, form, at[i], registers, on, v => {
          if (own) b['frame.leave'](frame);
          b.ret(v);
        });
      });
    });
    p.exportFunction('run', run);
  }

  if (ahead) {
    const decoder = p.declare('decode', ['i32', 'i32', 'i32', 'i32', 'i32'], []);
    p.define(decoder, (b, from, size, to, map, labels) => {
      const c = (n: number): V => b['i32.const'](n), store = (p2: V, x: V, offset = 0) => b['i32.store'](p2, x, { offset, align: 2 });
      /** a loop over the packed code: `each` gets one instruction, where it is and where its wide form goes */
      const walk = (each: (form: Form, at: V, wide: V, entry: V) => void): void => {
        const [head, body, exit] = ['head', 'body', 'exit'].map(n => b.block(n)), [at, wide] = typedParams(b, head, ['i32', 'i32']), none = last(b);
        b.jump(head.to(c(0), to));
        b.at(head).br(b['i32.lt_u'](at, size), body.to(), exit.to());
        b.at(body);
        const blocks = forms.map(f => b.block(f.name));
        b.switch(b['i32.load8_u'](b['i32.add'](from, at), { offset: 0, align: 0 }), blocks.map((k, i) => [i, k.to()]), none.to());
        forms.forEach((form, i) => {
          b.at(blocks[i]);
          each(form, b['i32.add'](from, at), wide, b['i32.add'](map, at));
          b.jump(head.to(b['i32.add'](at, c(form.packed)), b['i32.add'](wide, c(form.ahead))));
        });
        b.at(exit);
      };
      walk((_, __, wide, entry) => store(entry, wide)); // where each instruction goes
      walk((form, at, wide, entry) => {
        const number = c(form.number);
        store(wide, next === 'goto' ? b['i32.load'](labels, { offset: 4 * form.number, align: 2 }) : next === 'tailgoto' ? b['tail.label'](number, { sig, table: 0 }) : number);
        for (const f of form.fields)
          if (isRegister(f)) store(wide, b['i32.shl'](b['i32.load8_u'](at, { offset: f.packed, align: 0 }), c(slot === 8 ? 3 : 2)), f.ahead);
          else if (f.role === 'target') store(wide, b['i32.load'](b['i32.add'](entry, b['i32.load'](at, { offset: f.packed, align: 2 })), { offset: 0, align: 2 }), f.ahead);
          else b[`${f.type}.store`](wide, b[`${f.type}.load`](at, { offset: f.packed, align: 2 }), { offset: f.ahead, align: 2 });
      });
      b.ret();
    });
    p.exportFunction('decode', decoder);
  }
  return p.finish();
}
