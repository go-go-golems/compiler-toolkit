// rules.ts — rewrite rules as values. A rule is a pattern over an IR's ops, an optional condition and a builder
// lambda; a rule set is an ordered list of rules that can be filtered and combined. Drivers (the greedy one here, an
// equality-saturation one later) take rule sets; the rules do not know how they are driven.
//
// Pattern syntax: op(p, …) matches an op and its arguments; a bare name binds any value (the same name twice must be
// the same value; _ matches anything); `const 0` matches an op whose single attribute is 0; `const c` binds it to c;
// `x@p` matches p and binds the value it matched to x (as `s@select(j@join(E, F))`).

import { Collection } from './collection.ts';
import { Documented } from './docs.ts';
import { TkError, strict, didYouMean, describe } from './diag.ts';
import { IR } from './ir.ts';
import { Value } from './value.ts';
import { makeBuilder } from './cursor.ts';
import type { Fn } from './function.ts';
import { withBy } from './context.ts';
import type { BuilderOf, Shape, Val } from './types.ts';

function tokenize(text: string): string[] {
  const out: string[] = [];
  const re = /\s*(-?0x[0-9a-fA-F]+|-?\d+|[A-Za-z_][\w.]*|[(),@])/y;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while (re.lastIndex < text.length) {
    const at = re.lastIndex;
    if (!(m = re.exec(text))) {
      if (/^\s*$/.test(text.slice(at))) break;
      throw new TkError(`pattern '${text}': cannot read '${text.slice(at).trim()}'`);
    }
    out.push(m[1]);
  }
  return out;
}

/**
 * a parsed pattern: an op with its argument patterns (null: any arguments), an attribute test and the name its value is
 * bound to (`as`, from `x@op(…)`), or a variable
 */
export type Pattern =
  | { op: string; args: Pattern[] | null; attr?: { lit: number } | { bind: string }; as?: string; var?: undefined }
  | { var: string; op?: undefined; args?: undefined; attr?: undefined; as?: undefined };

/** parse a pattern against an IR: { op, args?, attr? } | { var } */
export function parsePattern(text: string, ir: IR<any>): Pattern {
  const t = tokenize(text);
  let i = 0;
  const fail = (msg: string): never => {
    throw new TkError(`pattern '${text}': ${msg}`);
  };
  const isNum = (s: string) => /^-?(0x[0-9a-fA-F]+|\d+)$/.test(s);
  const opOf = (name: string) => {
    if (!ir.ops().has(name)) fail(`${ir.name} has no op '${name}'${didYouMean(name, ir.complete().map(op => op.name))}`);
    return ir.ops().get(name);
  };
  const one = (): Pattern => {
    const w = t[i++];
    if (w === undefined) fail('it ends too early');
    if (t[i] === '@') {
      // `x@p`: the value p matches is bound to x
      if (ir.ops().has(w) || isNum(w) || w === '_') fail(`'${w}@…' binds a name: '${w}' is not one`);
      i++;
      const p = one();
      if (!p.op) return fail(`'${w}@…' needs an op pattern after the @`);
      if (p.as) fail(`'${w}@${p.as}@…' binds two names to one value`);
      return { ...p, as: w };
    }
    if (t[i] === '(') {
      const op = opOf(w);
      i++;
      const args: Pattern[] = [];
      if (t[i] !== ')')
        for (;;) {
          args.push(one());
          if (t[i] === ',') {
            i++;
            continue;
          }
          break;
        }
      if (t[i++] !== ')') fail(`expected ')' after the arguments of ${w}`);
      if (op.args !== '*' && args.length !== op.args) fail(`${w} takes ${op.args} args, the pattern gives ${args.length}`);
      return { op: w, args };
    }
    const next = t[i];
    if (next !== undefined && next !== ',' && next !== ')') {
      // `name attr`: an op with one attribute, matched against a literal or bound to a name
      const op = opOf(w);
      if (op.attrNames.length !== 1) fail(`${w} has ${op.attrNames.length} attrs; 'op x' patterns need exactly one`);
      i++;
      return {
        op: w,
        args: op.args === 0 ? [] : null,
        attr: isNum(next) ? { lit: Number(next) } : { bind: next },
      };
    }
    if (isNum(w)) fail(`a number (${w}) needs an op before it, as in 'const ${w}'`);
    if (ir.ops().has(w)) return { op: w, args: null };
    return { var: w };
  };
  const p = one();
  if (i !== t.length) fail(`unexpected '${t[i]}'`);
  return p;
}

function vars(p: Pattern, out: Set<string> = new Set()): Set<string> {
  if (p.var && p.var !== '_') out.add(p.var);
  if (p.as) out.add(p.as);
  if (p.attr && 'bind' in p.attr) out.add(p.attr.bind);
  for (const a of p.args ?? []) vars(a, out);
  return out;
}

type Env = Map<string, unknown>;

/**
 * Search for bindings that make the pattern match and that `accept` takes. The arguments of a commutative op are tried in
 * both orders; whatever follows (the rest of the pattern, then `accept`) decides which order holds.
 */
function search(p: Pattern, v: Value<any>, env: Env, accept: (env: Env) => Env | null): Env | null {
  if (p.var) {
    if (p.var === '_') return accept(env);
    if (env.has(p.var)) return env.get(p.var) === v ? accept(env) : null;
    return accept(new Map(env).set(p.var, v));
  }
  if (v.kind !== p.op) return null;
  if (p.as) {
    if (env.has(p.as)) {
      if (env.get(p.as) !== v) return null;
    } else env = new Map(env).set(p.as, v);
  }
  if (p.attr) {
    const a = v.attrs[v.op.attrNames[0]];
    if ('lit' in p.attr) {
      if (a !== p.attr.lit) return null;
    } else if (env.has(p.attr.bind)) {
      if (env.get(p.attr.bind) !== a) return null;
    } else env = new Map(env).set(p.attr.bind, a);
  }
  const ps = p.args;
  if (!ps) return accept(env);
  if (ps.length !== v.args.length) return null;
  const inOrder = (args: readonly Value<any>[]): Env | null => {
    const rest = (k: number, e: Env): Env | null => (k === ps.length ? accept(e) : search(ps[k], args[k], e, f => rest(k + 1, f)));
    return rest(0, env);
  };
  const out = inOrder(v.args);
  if (out || !v.spec.commutative || ps.length !== 2 || v.args[0] === v.args[1]) return out;
  return inOrder([v.args[1], v.args[0]]);
}

/** match a parsed pattern at a value; returns a Map of bindings, or null. `accept` can turn a match down, so that another is looked for */
export function match(p: Pattern, v: Value<any>, env: Env = new Map(), accept: (env: Env) => boolean = () => true): Env | null {
  if (p.op && v.kind !== p.op) return null;
  return search(p, v, env, e => (accept(e) ? e : null));
}

/**
 * What a rule's lambdas receive: the pattern's variables, each bound to a value (`x`, and `s` of `s@select(x)`) or to
 * an attribute (`c` of `const c`). Patterns are strings, so the types cannot tell which: narrow with v.is(…) where it
 * matters.
 */
export type Bindings = { readonly [name: string]: any };

/** one rule of a set */
export interface Rule<S extends Shape = any> extends Documented {
  describe(): { name: string; text: string | null };
  name: string;
  text: string | null;
  pattern: Pattern | null;
  vars: Set<string>;
  when: ((b: Bindings, matched: Val<S>) => unknown) | null;
  to: ((b: Bindings, builder: BuilderOf<S>, matched: Val<S>) => Value<S> | null | undefined | void) | null;
}

/** the bindings a rule's lambdas see: a proxy that names the pattern's variables when a lambda asks for another */
function bindingsOf(rule: Rule, env: Map<string, unknown>): Bindings {
  const o = Object.fromEntries(env);
  return new Proxy(o, {
    get(t, k) {
      if (typeof k === 'symbol' || k in t) return t[k as string];
      throw new TkError(
        `rule ${rule.name}: no binding '${k}'${didYouMean(k, [...rule.vars])} (the pattern binds: ${[...rule.vars].join(', ') || 'nothing'})`,
      );
    },
    has(t, k) {
      return k in t;
    },
  });
}

export class RuleSet<S extends Shape = any> extends Documented {
  declare name: string;
  declare ir: IR<S>;
  declare list: Rule<S>[];
  declare _cur: Rule<S> | null;
  constructor(name: string, ir: IR<S>, list: Rule<S>[] = []) {
    super();
    if (!(ir instanceof IR))
      throw new TypeError(`tk.rules('${name}', IR): the second argument is the IR the patterns use, got ${describe(ir)}`);
    this.name = name;
    this.ir = ir;
    this.list = list;
    this._cur = null;
    return strict(this, t => `rule set ${t.name}`);
  }
  /** start a rule; .match(), .when() and .to() complete it */
  rule(name: string): this {
    if (this.list.some(r => r.name === name)) throw new TypeError(`rule set ${this.name} already has a rule '${name}'`);
    this._cur = Object.assign(new Documented(), {
      name, text: null, pattern: null, vars: new Set<string>(), when: null, to: null,
      describe() { return { name: this.name, text: this.text }; },
    });
    this.list.push(this._cur);
    return this;
  }
  rules(): Collection<string, Rule<S>> {
    // Combined sets can repeat a name. Resolve the first in execution order.
    return new Collection(`rule set ${this.name} has no rule`, this.list.slice(), r => r.name);
  }
  match(text: string): this {
    const r = this._need('match');
    r.text = text;
    r.pattern = parsePattern(text, this.ir);
    if (!r.pattern.op) throw new TkError(`rule ${r.name}: the pattern '${text}' must start with an op`);
    r.vars = vars(r.pattern);
    return this;
  }
  /** a condition on the bindings and the matched value: the rule fires only where it holds */
  when(f: (b: Bindings, matched: Val<S>) => unknown): this {
    this._need('when').when = f;
    return this;
  }
  /**
   * the replacement: a value (an existing one, or one made with the builder), or nothing to leave the value; the
   * third argument is the matched value, whose attributes a pattern binds only for an op with exactly one
   */
  to(f: (b: Bindings, builder: BuilderOf<S>, matched: Val<S>) => Value<S> | null | undefined | void): this {
    const r = this._need('to');
    if (typeof f !== 'function')
      throw new TypeError(`rule ${r.name}: .to(…) takes (bindings, builder) => value, got ${describe(f)}`);
    r.to = f;
    return this;
  }
  /** a new set without some rules */
  without(...names: string[]): RuleSet<S> {
    for (const n of names)
      if (!this.list.some(r => r.name === n))
        throw new TypeError(
          `rule set ${this.name} has no rule '${n}'${didYouMean(
            n,
            this.list.map(r => r.name),
          )}`,
        );
    return new RuleSet(
      `${this.name}-without`,
      this.ir,
      this.list.filter(r => !names.includes(r.name)),
    );
  }
  /** a new set with the rules of other sets added */
  with(...sets: RuleSet<S>[]): RuleSet<S> {
    return new RuleSet(`${this.name}+`, this.ir, [...this.list, ...sets.flatMap(s => s.list)]);
  }
  get names(): string[] {
    return this.list.map(r => r.name);
  }
  _need(what: string): Rule<S> {
    if (!this._cur) throw new TypeError(`rule set ${this.name}: .${what}(…) needs a .rule(name) first`);
    return this._cur;
  }
}

/** try a rule at a value; returns the value to put in its place, or null */
export function fire<S extends Shape>(rule: Rule<S>, v: Value<S>, by: string): Val<S> | null {
  if (!rule.pattern || !rule.to) throw new TkError(`rule ${rule.name} is incomplete: it needs .match(…) and .to(…)`);
  const when = rule.when;
  const env = match(rule.pattern, v, undefined, when ? e => !!when(bindingsOf(rule, e), v as Val<S>) : undefined);
  if (!env) return null;
  const b = bindingsOf(rule, env);
  const out: unknown = withBy(by, () =>
    rule.to!(b, makeBuilder(v.ir, v.fn, v.block, { before: v, origin: [v], by }) as BuilderOf<S>, v as Val<S>),
  );
  if (out === undefined || out === null || out === v) return null;
  if (!(out instanceof Value)) throw new TypeError(`rule ${rule.name}: .to(…) returned ${describe(out)}, not a value`);
  return out as Val<S>;
}

/**
 * apply rule sets greedily, at every value, until none fires. Rules that undo each other would never end, so the number of
 * firings has a limit; it grows with the function, because a netlist has tens of thousands of values and each may fire.
 */
export function rewriteGreedy(
  fn: Fn<any>,
  sets: RuleSet<any>[],
  passName: string,
  max = Math.max(10_000, 20 * fn.values().length),
): number {
  const rules = sets.flatMap(s => s.list);
  let fired = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of fn.values()) {
      if (v.erased) continue;
      for (const r of rules) {
        const by = `${passName}: ${r.name}`;
        const out = fire(r, v, by);
        if (!out) continue;
        withBy(by, () => v.replaceWith(out));
        changed = true;
        if (++fired > max)
          throw new TkError(
            `${passName}: the rules fired ${max} times in ${fn.name} (the last was ${r.name}): they may not terminate`,
          );
        break;
      }
    }
  }
  return fired;
}
