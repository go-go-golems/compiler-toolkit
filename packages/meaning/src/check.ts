// check.ts — the checks: rewrite rules, lowerings, passes, and the ops themselves.
//
// Each check makes pairs of programs that should do the same, compares them (compare.ts), and reports by name. The
// first two make their own small programs (fill.ts); a pass is checked on the programs it is given.

import { Fn, IR, Module } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Applicable, Lowering, Op, Pattern, Rule, RuleSet } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import type { MidType } from '@go-go-golems/ctk-mid';
import { compare, random, sample } from './compare.ts';
import type { Code, CompareOptions, Comparison } from './compare.ts';
import { NoValues, choicesFor, fillings } from './fill.ts';
import type { FillOptions, FillPlan, Filling } from './fill.ts';
import { onMid } from './lower.ts';
import { isDerived, meaningOf, onNumbers, takesAt } from './means.ts';
import type { Meant } from './means.ts';
import { isFact } from './mid.ts';
import { between, has } from './range.ts';
import { onRanges } from './ranges.ts';
import type { Seen } from './ranges.ts';
import { Report } from './report.ts';
import type { Example, Result } from './report.ts';
import { onTerms, widthOf } from './symbolic.ts';
import { Terms, evaluate, under } from './term.ts';
import { settle } from './words.ts';
import type { Carried, ValType } from './words.ts';

export interface CheckOptions extends CompareOptions, FillOptions {}

/** what a check was called with is what it takes */
function takes(ok: unknown, call: string, what: string): void {
  if (!ok) throw new TypeError(`${call}: ${what}`);
}

// ------------------------------------------------------------------ small programs
/** a program that a pattern matches: a function that returns it, or the expression itself in an IR without blocks */
interface Program {
  code: Code;
  root: AnyValue;
  bound: Record<string, unknown>;
  names: string[];
}
function programOf(ir: IR<any>, filling: Filling): Program {
  const names = filling.params.map(p => p.name);
  if (!ir.hasBlocks) {
    // an expression has no parameters of its own: values of the built-in op `param` stand for them
    const b = ir.builder() as any, params = names.map((_, index) => b._make(ir.ops().get('param'), [{ index }]) as AnyValue);
    const made = filling.build(b, params);
    return { ...made, code: made.root, names };
  }
  let made!: ReturnType<Filling['build']>;
  const code = ir.module().fn('f', names, (b, ...params) => {
    made = filling.build(b as never, params as AnyValue[]);
    (b as any).ret(made.root);
  });
  return { ...made, code, names };
}

/** two programs that should do the same */
interface Pair {
  before: Code;
  after: Code;
  names: string[];
}

/** the value a small program returns, written as one expression; a program with branches as the toolkit prints it */
function textOf(code: Code, names: string[]): string {
  const text = (v: AnyValue): string => {
    if (v.kind === 'param') return names[v.attrs.index];
    const at = v.attrs as Record<string, unknown>, keys = v.op.attrNames.filter(k => at[k] !== undefined);
    const attrs = v.op.attrNames.length === 1 ? keys.map(k => String(at[k])) : keys.map(k => `${k}=${String(at[k])}`);
    if (!v.args.length && keys.length === 1 && /const|^li$/.test(v.kind)) return attrs[0];
    return `${v.kind}(${[...v.args.map(text), ...attrs].join(', ')})`;
  };
  if (!(code instanceof Fn)) return text(code);
  const [ret] = (code.values() as AnyValue[]).filter(v => v.kind === 'ret');
  return code.blocks.length === 1 && ret?.args.length === 1 ? text(ret.args[0]) : String(code);
}
const inputsText = (names: string[], xs: Carried[]): string => names.map((n, i) => `${n} = ${xs[i]}`).join(', ');
const exampleOf = (before: Code, after: Code, names: string[], c: Comparison & { verdict: 'different' }): Example => ({
  before: textOf(before, names),
  after: textOf(after, names),
  input: inputsText(names, c.inputs),
  gives: [c.before, c.after],
});

/** how large the numbers in a program are */
function weightOf(code: Code): number {
  const fn = code instanceof Fn ? code : code.fn!;
  return (fn.values() as AnyValue[]).reduce((n, v) => n + 1 + sizeOf(Object.values(v.attrs)), 0);
}
const sizeOf = (xs: unknown[]): number =>
  xs.reduce((n: number, x) => n + 1 + (typeof x === 'number' || typeof x === 'bigint' ? Math.log2(1 + Math.abs(Number(x))) : 0), 0);

/** collects comparisons under one name */
class Tally {
  declare readonly name: string;
  cases = 0;
  different = 0;
  example?: Example;
  private weight = Infinity;
  private open?: string;
  constructor(name: string) {
    this.name = name;
  }
  add(c: Comparison, { before, after, names }: Pair): void {
    this.cases++;
    if (c.verdict === 'different') {
      this.different++;
      // the example with the smallest constants is the easiest to read
      const weight = weightOf(before);
      if (weight >= this.weight) return;
      this.weight = weight;
      this.example = exampleOf(before, after, names, c);
    }
    if (c.verdict === 'unknown') this.open ??= `${c.reason} (${textOf(before, names)})`;
  }
  result(none: string): Result {
    const { name, cases, different, example, open } = this;
    if (different) return { name, verdict: 'different', cases, different, example };
    if (open || !cases) return { name, verdict: 'unknown', cases, different, reason: open ?? none };
    return { name, verdict: 'equal', cases, different };
  }
}

/** compare the pairs made from the programs a pattern matches; `pair` gives null for a program it does not apply to */
function trial(name: string, ir: IR<any>, pattern: Pattern, options: CheckOptions & FillPlan, pair: (p: Filling) => Pair | null): Result {
  const tally = new Tally(name), { cases = 400 } = options, programs = fillings(ir, pattern, options);
  for (let next = programs.next(); !next.done && tally.cases < cases; ) {
    const two = pair(next.value);
    if (two) tally.add(compare(two.before, two.after, { conflicts: 20_000, ms: 2_000, ...options }), two);
    next = programs.next(!!two);
  }
  return tally.result('no program was found that it applies to');
}

const open = (name: string, reason: string, cases = 0): Result => ({ name, verdict: 'unknown', cases, different: 0, reason });
const failed = (name: string, e: unknown): Result =>
  e instanceof NoValues
    ? open(name, e.message)
    : { name, verdict: 'different', cases: 1, different: 1, reason: `it throws: ${(e as Error)?.message ?? e}` };

// ------------------------------------------------------------------ rules
/**
 * Check every rule of a set: whether what it puts in place gives the same result as what it matched, for every value
 * of its variables. Its constants, and what its lambdas look at, are tried from lists (`cases` programs for each rule).
 */
export function checkRules(set: RuleSet<any>, options: CheckOptions = {}): Report {
  takes('rules' in Object(set), 'checkRules(rules, options)', 'rules is a rule set, made with tk.rules');
  return new Report(set.name, set.rules().map(rule => checkRule(set.ir, rule, options)));
}
function checkRule(ir: IR<any>, rule: Rule, options: CheckOptions): Result {
  const { name, pattern, when, to } = rule;
  if (!pattern || !to) return open(name, 'it has no pattern or no replacement');
  try {
    return trial(name, ir, pattern, options, filling => {
      const { root, bound, code, names } = programOf(ir, filling);
      if (when && !when(bound, root)) return null;
      const b = ir.hasBlocks ? root.fn!.builder(root as never) : builderOf(root), next = to(bound, b as never, root);
      if (!next || next === root) return null;
      if (ir.hasBlocks) root.replaceWith(next as never); // as the driver does: what the pattern matched inside stays
      return { before: programOf(ir, filling).code, after: ir.hasBlocks ? code : (next as AnyValue), names };
    });
  } catch (e) {
    return failed(name, e);
  }
}
/** a builder that adds to the expression a value belongs to */
function builderOf(root: AnyValue): unknown {
  let b: unknown;
  root.replaceWith((x: unknown) => ((b = x), root) as never);
  return b;
}

// ------------------------------------------------------------------ lowerings
/**
 * Check every case of a lowering: whether what it builds gives what the op means, for all arguments. The target is Mid,
 * or any other IR whose ops have meanings. A case may look at its arguments (an immediate for a constant), so other ops
 * stand for them too, once their own cases are right.
 */
export function checkLowering(lowering: Lowering<any, any>, options: CheckOptions = {}): Report {
  takes('cases' in Object(lowering), 'checkLowering(lowering, options)', 'lowering is one made with tk.lower');
  const { from } = lowering, kinds = [...lowering.cases.keys()].filter(k => !from.ops().get(k).terminator && k !== 'phi' && k !== 'arg');
  const check = (kind: string, more: CheckOptions & FillPlan): Result => {
    if (!meaningOf(from.ops().get(kind))) return open(kind, 'it has no meaning to compare its case with');
    try {
      return trial(kind, from, { op: kind, args: null }, { ...options, ...more }, filling => {
        const { code, names } = programOf(from, filling);
        return { before: code, after: lowering.run((code as Fn<any>).module!).fns[0], names };
      });
    } catch (e) {
      return failed(kind, e);
    }
  };
  const alone = new Map(kinds.map(k => [k, check(k, { stands: () => false, cases: Math.min(options.cases ?? 400, 100) })]));
  const right = (op: Op) => alone.get(op.name)?.verdict === 'equal';
  return new Report(lowering.name, kinds.map(k => (right(from.ops().get(k)) ? check(k, { stands: right }) : alone.get(k)!)));
}

// ------------------------------------------------------------------ passes
/** apply a pass to a copy of a module and compare every function with what it was */
export function checkPass(pass: Applicable, mod: Module<any>, options: CompareOptions = {}): Report {
  takes(mod instanceof Module, 'checkPass(pass, mod, options)', 'mod is a module with functions to try the pass on');
  const after = mod.clone().apply(pass), left = new Map(after.fns.map(f => [f.name, f]));
  return new Report(
    pass.name || 'the pass',
    mod.fns.map((fn): Result => {
      const { name } = fn, to = left.get(name);
      if (!to) return open(name, 'the pass removed it', 1);
      const c = compare(fn, to, options);
      if (c.verdict === 'equal') return { name, verdict: 'equal', cases: 1, different: 0 };
      if (c.verdict === 'unknown') return open(name, c.reason, 1);
      const names = (fn.params as AnyValue[]).map(p => p.name ?? p.ref);
      return { name, verdict: 'different', cases: 1, different: 1, example: exampleOf(fn, to, names, c) };
    }),
  );
}

// ------------------------------------------------------------------ ops
/**
 * Check the ops of an IR on numbers: that an `eval` written by hand gives what the meaning gives, and that the meaning
 * gives the same however it is read (a meaning that looks at its values, as with `if (x)`, does not). `cases` is the
 * number of inputs for each op.
 */
export function checkOps(ir: IR<any>, options: CheckOptions = {}): Report {
  takes(ir instanceof IR, 'checkOps(IR, options)', 'IR is one made with tk.ir');
  const results: Result[] = [];
  for (const op of ir.ops()) {
    const o = meaningOf(op);
    if (!o || op.terminator) continue;
    try {
      results.push(checkOp(op, o, options));
    } catch (e) {
      results.push(failed(op.name, e));
    }
  }
  return new Report(ir.name, results);
}

const TRAP = 'a trap';
function checkOp(op: Op, o: Meant, options: CheckOptions): Result {
  const { cases = 500 } = options, count = op.args === '*' ? 2 : op.args, pick = random(3);
  const types = Array.from({ length: count }, (_, k): ValType => takesAt(o, k) ?? 'i32');
  const lists = op.attrNames.filter(name => !isFact(op, name)).map((name): [string, readonly unknown[]] => {
    const list = choicesFor(op, name, options);
    if (!list) throw new NoValues(op, name);
    return [name, list];
  });
  const names = types.map((_, k) => 'xyzuvw'[k] ?? `x${k}`);
  const rounds = lists.length ? 25 : 1;
  let done = 0, different = 0, traps = false, best = Infinity, wrong: Pick<Result, 'reason' | 'example'> | undefined;
  for (let k = 0; k < rounds; k++) {
    const attrs = Object.fromEntries(lists.map(([name, list]) => [name, list[k ? pick(list.length) : 0]]));
    if (!o.valid(attrs)) continue;
    const readings = readingsOf(op, o, types, attrs);
    for (let n = 0; n < cases / rounds; n++) {
      const xs = types.map(t => sample(t, pick)), means = outcome(() => onNumbers(o, xs, attrs));
      traps ||= means === TRAP;
      done++;
      for (const [who, read] of readings) {
        const other = read(xs, means);
        if (other === undefined || other === means) continue;
        different++;
        const weight = sizeOf([...xs, ...Object.values(attrs)]);
        if (weight < best) {
          const call = `${op.name}(${[...names, ...lists.map(([name]) => `${name}=${String(attrs[name])}`)].join(', ')})`;
          const input = inputsText(names, xs), by: Example['by'] = ['its meaning', who];
          best = weight;
          wrong = { reason: `its meaning on numbers and ${who} disagree`, example: { before: call, after: call, input, gives: [means, other], by } };
        }
        break;
      }
    }
  }
  if (wrong) return { name: op.name, verdict: 'different', cases: done, different, ...wrong };
  if (!done) return open(op.name, 'none of the attribute values tried is valid');
  if (traps && !op.spec.effect) return open(op.name, `it can trap and has no effect: 'trap', so dce may erase it with its trap`, done);
  return { name: op.name, verdict: 'equal', cases: done, different: 0 };
}
/** what a computation on numbers gives, as text; undefined for an error that is not a trap */
function outcome(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    if ((e as Error)?.constructor?.name === 'Trap') return TRAP;
    throw e;
  }
}

type Reading = [who: string, read: (xs: Carried[], means: string) => string | undefined];
/** the other ways to get an op's result: its own `eval`, and the meaning read as a term, as a range and as Mid code */
function readingsOf(op: Op, o: Meant, types: ValType[], attrs: Record<string, unknown>): Reading[] {
  const out: Reading[] = [], text = (n: bigint) => String(settle(o.gives, widthOf(o.gives) === 64 ? n : Number(n)));
  if (op.spec.eval && !isDerived(op))
    out.push(['its eval', xs => {
      try {
        return String(op.spec.eval!(xs, attrs as never, {}));
      } catch (e) {
        return (e as Error)?.constructor?.name === 'Trap' ? TRAP : undefined; // it may need a context
      }
    }]);

  const T = new Terms(), here = { when: T.yes, trapped: T.no }, inputs = types.map((t, i) => T.input(widthOf(t), `x${i}`));
  const got = o.means(onTerms(T, here), inputs, attrs);
  const term = typeof got === 'object' ? got : T.const(widthOf(o.gives), BigInt(settle(o.gives, got)));
  const all = under([term, here.trapped]);
  if (all.every(t => t.op !== 'input' || inputs.includes(t)))
    out.push(['its term', xs => {
      const at = evaluate(all, t => BigInt.asUintN(t.width, BigInt(xs[inputs.indexOf(t)])));
      return at.get(here.trapped) ? TRAP : text(at.get(term)!);
    }]);

  out.push(['its range', (xs, means) => {
    if (means === TRAP) return undefined;
    // a range around each argument: the result must be inside the range that comes out
    const args = xs.map((x, i): Seen => {
      const w = widthOf(types[i]), s = BigInt.asIntN(w, BigInt(x)), half = 1n << BigInt(w - 1), spread = BigInt(i % 2 ? 3 : 1000);
      const least = s - spread < -half ? -half : s - spread, most = s + spread >= half ? half - 1n : s + spread;
      const range = s < 0n ? between(w, least, s) : between(w, 0n, most);
      return { type: types[i], range, root: {}, plus: 0n, fixed: false, yes: [], no: [] };
    });
    const r = o.means(onRanges(), args, attrs);
    if (typeof r !== 'object' || o.gives[0] === 'f') return undefined;
    return has(r.range, BigInt(means)) ? means : `${r.range.smin}..${r.range.smax}, without it`;
  }]);

  const p = mid.program(), f = p.declare('f', types as MidType[], [o.gives]);
  p.define(f, (b, ...args) => {
    const m = onMid(b, types), r = o.means(m, args, attrs);
    b.ret(typeof r === 'object' ? r : (m as any)[o.gives].const(r));
  });
  const { ir } = p.finish();
  out.push(['its Mid code', xs => {
    try {
      return String(ir.run('f', xs));
    } catch {
      return TRAP;
    }
  }]);
  return out;
}
