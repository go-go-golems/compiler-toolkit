import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { resolve } from './resolve.ts';
import { integer, layout } from './forms.ts';
import type { Source } from './forms.ts';
import { field, lower, word } from './lower.ts';
import type { Target } from './lower.ts';

export type { Definition, Form, Integer, Scalar, Source, Tag } from './forms.ts';

export interface Observation {
  values: bigint[];
  specials: Record<string, bigint>;
}

export interface Compilation {
  program: MidProgram;
  /** Interpret the exported run function's flat results using the program's closed layout. */
  decode(results: readonly unknown[]): Observation;
}

/** Compile the resolved integer and control subset. Each run starts with the declared special bindings. */
export function compile(source: Source): Compilation {
  const plan = layout(source);
  // A single Wasm page for the bounded shadow stack. No static data or heap in this profile.
  const p = mid.program({
    mems: [{ limits: { min: 1 } }],
    globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 65536 }] }],
  });
  const targets = new Map<string, Target>();
  for (const fn of source.functions) {
    if (targets.has(fn.name)) throw Error('duplicate function ' + fn.name);
    const index = p.declare('cl$' + fn.name, ['ptr', 'ptr', 'ptr'], ['i32']);
    targets.set(fn.name, { index, arity: fn.params.length });
  }
  const entry = targets.get(source.entry);
  if (!entry) throw Error('unknown entry ' + source.entry);
  for (const fn of source.functions) {
    p.define(targets.get(fn.name)!.index, (b, ctx, argv, out) => lower(fn, targets, plan, b, ctx, argv, out));
  }

  // Only the host observation boundary has a fixed vector. Internal calls return one destination.
  const run = p.declare('run', Array(entry.arity).fill('i64'),
    ['i32', ...Array(plan.capacity + plan.specials.size).fill('i64')]);
  p.exportFunction('run', run);
  p.define(run, (b, ...args) => {
    const fp = b['frame.enter']();
    const slot = (size: number) => b['stack.slot'](fp, { size, align: 8 });
    const ctx = slot(plan.contextBytes);
    const out = slot(plan.resultBytes);
    const argv = args.length ? slot(8 * args.length) : out;
    const zero = b['i32.const'](0);
    b['i32.store'](ctx, zero, field(plan.depth));
    for (const offset of plan.tags.values()) b['i32.store'](ctx, zero, field(offset));
    for (const [name, offset] of plan.specials) {
      b['i64.store'](ctx, b['i64.const'](integer(source.specials[name])), { offset, align: 3 });
    }
    args.forEach((x, i) => b['i64.store'](argv, x, word(i)));
    b.call(ctx, argv, out, { func: entry.index, ty: 'i32' });
    const count = b['i32.load'](out, field(0));
    const payload = Array.from({ length: plan.capacity }, (_, i) =>
      b.select(b['i64.load'](out, word(i + 1)), b['i64.const'](0n), b['i32.gt_u'](count, b['i32.const'](i))));
    const cells = [...plan.specials.values()].map(offset => b['i64.load'](ctx, { offset, align: 3 }));
    b['frame.leave'](fp);
    b.ret(count, ...payload, ...cells);
  });
  const program = p.finish();
  program.ir.meta.stackPointer = 0;
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return {
    program,
    decode(results) {
      const values = results.slice(1, 1 + Number(results[0])) as bigint[];
      const specials = Object.fromEntries([...plan.specials.keys()].map((name, i) =>
        [name, results[1 + plan.capacity + i] as bigint]));
      return { values, specials };
    },
  };
}

export type { Atom } from './atoms.ts';

/** Compile a source module or one expression. Host arguments are signed 63-bit integers. */
export function compileSource(text: string, options: { file?: string; entry?: string } = {}) {
  const { source, atoms } = resolve(text, options.file ?? '<input>', (options.entry ?? 'main').toUpperCase());
  const { program, decode } = compile(source);
  return {
    program,
    encode: (...args: bigint[]) => args.map(n => atoms.integer(n)),
    decode(results: readonly unknown[]) {
      const observation = decode(results);
      return {
        values: observation.values.map(n => atoms.decode(n)),
        specials: Object.fromEntries(Object.entries(observation.specials).map(([name, n]) => [name, atoms.decode(n)])),
      };
    },
  };
}
