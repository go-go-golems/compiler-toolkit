// lower.ts — a plan to the rows IR. Operators that handle one row at a time end up inside each other in one function:
// the scan calls what the filter does with the row, which calls what the question does with it, and so on up to the
// place where rows have to be written down. A new loop starts there, over what was written down.
//
// Rows are written down as row numbers and answers. A column of a table is read where it is used, so a text that only
// the last five rows need is read for five rows.
//
// One rule keeps the result independent of the order of the answers. While a row asks, others may overtake it. Before
// anything that depends on the order, such as a distinct, a limit or a sum of REAL numbers, it waits for its turn
// (`inOrder`). Where one row becomes several that ask again, a new loop starts instead (`settle`).
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { and, canBeNull, isNull, not, owner, reads } from './expr.ts';
import type { Expr, SortKey, SqlType } from './model.ts';
import { outputOf, queryOf, rootOf } from './plan.ts';
import type { JoinKey, Keyed, PlanModule, PlanValue, Seats } from './plan.ts';
import { ARG, rows, tidy, typeOf } from './rows.ts';
import type { Field, Groups, List, RowType, RowsModule, SeatRows, Source, TableRows } from './rows.ts';

/** What is known about the row at hand: values by column id, and rows by their owner's id with a `#`. */
interface Env {
  readonly vals: ReadonlyMap<string, V>;
  /** the seats the row holds, in the order it got them */
  readonly seats: readonly { readonly on: SeatRows; readonly key: readonly V[] }[];
  /** it has asked since it was last its turn, so other rows may have overtaken it */
  readonly asked: boolean;
  /** how often it has waited for its turn in this loop */
  readonly turns: number;
}
type Next = (env: Env) => void;
interface Step {
  kind: 'each' | 'index' | 'sort' | 'open';
  /** the operator it comes from */
  of?: PlanValue;
  on?: Source | null;
  run?: string;
  until?: SeatRows[];
  /** a row asks before it is known to be needed */
  asks?: boolean;
  guess?: boolean;
  desc?: boolean[];
  /** everything it does is thrown away by a LIMIT 0 */
  never?: boolean;
}

/** The columns each operator has to provide for the ones above it. */
function demand(root: PlanValue, out: readonly Expr[]): Map<PlanValue, ReadonlySet<string>> {
  const need = new Map<PlanValue, ReadonlySet<string>>();
  (function visit(v: PlanValue, above: ReadonlySet<string>): void {
    need.set(v, above);
    const a = v.attrs, below = new Set(above);
    const read = (...es: readonly (Expr | undefined)[]) => { for (const e of es) if (e) reads(e, below); };
    switch (v.kind) {
      case 'filter': read(a.where); break;
      case 'ask': below.delete(a.as); read(a.call, a.when); break;
      case 'join': read(a.where, ...a.keys.flatMap((k: JoinKey) => [k.left, k.right])); break;
      case 'group': below.clear(); read(...a.keys.map((k: Keyed) => k.expr), ...a.aggs.map((x: { arg?: Expr }) => x.arg)); break;
      case 'distinct': for (const k of a.keys) below.delete(k.id); read(...a.keys.map((k: Keyed) => k.expr)); break;
      case 'take': for (const k of a.seats.keys) below.delete(k.id); break;
      case 'seats': read(...a.seats.keys.map((k: Keyed) => k.expr)); break;
      case 'sort': read(...a.keys.map((k: SortKey) => k.expr)); break;
      case 'limit': read(...(a.ties ?? [])); break;
    }
    const right = v.is('join') ? new Set<string>(a.gives) : null, [first, second] = v.args as unknown as PlanValue[];
    if (first) visit(first, right ? new Set([...below].filter(id => !right.has(id))) : below);
    if (second) visit(second, new Set([...below].filter(id => right!.has(id) && id !== a.mark)));
  })(root, out.reduce((s, e) => reads(e, s), new Set<string>()));
  return need;
}

export function lower(planned: PlanModule): RowsModule {
  const fn = queryOf(planned), out = outputOf(fn).map(o => o.expr), root = rootOf(fn);
  const need = demand(root, out), nullable = new Set<string>(fn.meta.nullable);
  const mod = rows.module(), steps: Step[] = [];
  /** what a column id's first part names */
  const owners = new Map<string, TableRows | Groups>();
  const names = new Map<string, number>();
  let b: AnyBuilder, loop: Step;

  const name = (base: string) => {
    const n = (names.get(base) ?? 0) + 1;
    names.set(base, n);
    return n > 1 || base === 'main' ? `${base}_${n}` : base;
  };
  let lists = 0;
  const list = (): List => ({ kind: 'list', id: `list${++lists}`, fields: [], keys: 0 });
  /** what is built next belongs to this operator, and to its place in the text */
  let place: string | null = null;
  const at = (v: PlanValue): void => {
    place = v.loc?.where ?? null;
    b.origin(v).loc(place);
  };
  /** a value that belongs to an expression, which has a place of its own */
  function from(e: Expr, make: () => V): V {
    if (e.at) b.loc(`${e.at.start}:${e.at.end}`);
    const v = make();
    b.loc(place);
    return v;
  }
  const ends = (v: PlanValue) => v.args[0] as PlanValue;

  // ---------------------------------------------------------------- one row
  function value(env: Env, e: Expr): V {
    if (e.kind === 'lit') return from(e, () => b.const({ value: e.value, type: e.type }));
    if (e.kind === 'col') {
      const known = env.vals.get(e.id);
      if (known) return known;
      const o = owner(e.id), row = env.vals.get(`${o}#`);
      if (!row) throw new Error(`lower: ${e.id} is not at hand`);
      const on = owners.get(o)!;
      return from(e, () => b.get(row, { on, at: on.kind === 'table' ? e.id.slice(o.length + 1) : e.id, type: e.type }));
    }
    const args = e.args.map(a => value(env, a));
    return from(e, () => b.calc(...args, { what: e.fn, type: e.type }));
  }
  function branch(c: V, yes: () => void, no: () => void): void {
    const here = b, then = b.block('yes'), otherwise = b.block('no');
    b.br(c, then.to(), otherwise.to()).at(otherwise);
    no();
    b = here;
    b.at(then);
    yes();
  }
  /** The row is out. */
  function drop(env: Env): void {
    for (const { on, key } of env.seats) b.leave(...key, { on });
    b.ret();
  }
  /** What has to be written down of a row so that these columns can be had later. */
  function fieldsFor(env: Env, ids: Iterable<string>): Field[] {
    const all = new Map<string, Field>();
    for (const id of ids) {
      const key = env.vals.has(id) ? id : `${owner(id)}#`, v = env.vals.get(key);
      if (!v) throw new Error(`lower: ${id} is not at hand`);
      all.set(key, { id: key, type: typeOf(v) });
    }
    return [...all.values()];
  }
  const write = (env: Env, l: List, fields: readonly Field[], before: readonly V[] = []) => {
    b.add(...before, ...fields.map(f => env.vals.get(f.id)!), { on: l });
    b.ret();
  };
  const readBack = (l: List, row: V, fields = l.fields.slice(l.keys)) =>
    fields.map(f => [f.id, b.get(row, { on: l, at: f.id, type: f.type })] as const);

  /** A function for each row of `on`, as the next loop of the program. */
  function open(on: Source | null, body: (row: V | null) => void, of?: PlanValue): void {
    const run = name(on ? on.id : 'once'), step: Step = { kind: 'each', of, on, run };
    steps.push(step);
    define(run, on ? ['row'] : [], ([row]) => {
      const outer = loop;
      loop = step;
      body(row ?? null);
      loop = outer;
    });
  }
  function define(run: string, params: readonly RowType[], body: (args: V[]) => void): void {
    const outer = b;
    const f = mod.fn(run, params.map(() => null), (builder, ...args) => {
      b = builder as AnyBuilder;
      b.fn.meta.params = params;
      body(args as V[]);
    });
    f.meta.params = params;
    b = outer;
  }
  const start = (vals: Iterable<readonly [string, V]>): Env => ({ vals: new Map(vals), seats: [], asked: false, turns: 0 });
  /**
   * Write the row down and go on in a loop of its own. The loop that ends here has asked for all its rows by then,
   * even if a LIMIT further up needs few of them.
   */
  function settle(env: Env, ids: ReadonlySet<string>, next: Next): void {
    mod.meta.eager = true;
    const l = list(), fields = fieldsFor(env, ids);
    l.fields = fields;
    write(env, l, fields);
    open(l, row => next(start(readBack(l, row!))));
  }
  /** Rows come in their order from here on. */
  function inOrder(env: Env, next: Next): void {
    if (!env.asked) return next(env);
    b.turn({ nth: env.turns + 1 });
    next({ ...env, asked: false, turns: env.turns + 1 });
  }

  // ---------------------------------------------------------------- operators
  let limits = 0;
  const counter = (count: number): SeatRows => ({ kind: 'seats', id: `n${++limits}`, count, keys: [], waits: false });
  /** The rows after the first `skip`. */
  function after(env: Env, skip: number, next: Next): void {
    if (!skip) return next(env);
    inOrder(env, now => branch(b.past({ on: counter(skip), count: skip }), () => next(now), () => drop(now)));
  }

  function produce(v: PlanValue, next: Next): void {
    const a = v.attrs;
    switch (v.kind) {
      case 'once': return open(null, () => next(start([])));
      case 'scan': {
        const on: TableRows = { kind: 'table', id: a.alias, table: a.table };
        owners.set(a.alias, on);
        return open(on, row => next(start([[`${a.alias}#`, row!]])), v);
      }
      case 'filter':
        return produce(ends(v), env => { at(v); branch(value(env, a.where), () => next(env), () => drop(env)); });
      case 'ask':
        return produce(ends(v), env => {
          at(v);
          const { fn: what, args, type } = a.call as { fn: string; args: Expr[]; type: SqlType };
          if (!env.seats.some(s => !s.on.keys.length)) loop.asks = true;
          const gives = (answer: V) => next({ ...env, vals: new Map([...env.vals, [a.as, answer]]), asked: true });
          const conditions = [...(a.when ? [a.when as Expr] : []), ...args.filter(x => canBeNull(x, nullable)).map(x => not(isNull(x)))];
          const ask = () => b.ask(...args.map(x => value(env, x)), { what, type });
          if (!conditions.length) return gives(ask());
          const done = b.block('answered'), [answer] = b.params(done, 1);
          ARG.set(answer, type);
          branch(value(env, and(...conditions)), () => b.jump(done.to(ask())), () => b.jump(done.to(b.const({ value: null, type }))));
          b.at(done);
          gives(answer);
        });
      case 'seats': // handed out in the order of the rows, so a row that has asked before has to wait for its turn
        return produce(ends(v), env0 => inOrder(env0, env => {
          at(v);
          const s = a.seats as Seats, key = s.keys.map(k => value(env, k.expr));
          const on: SeatRows = { kind: 'seats', id: s.id, count: s.count, keys: s.keys.map((k, i) => ({ id: k.id, type: typeOf(key[i]) })), waits: true };
          const yes = b.block('seated'), no = b.block('full');
          b.branch('seat', key, [yes.to(), no.to()], { on }).at(no);
          // without a key the loop is over, and nobody needs the other seats of this row any more
          if (key.length) drop(env);
          else b.ret();
          b.at(yes);
          next({ ...env, seats: [...env.seats, { on, key }] });
        }));
      case 'take':
        return produce(ends(v), env => {
          at(v);
          const s = a.seats as Seats, held = env.seats.find(x => x.on.id === s.id)!, { on, key } = held;
          b.take(...key, { on });
          if (!s.keys.length) (loop.until ??= []).push(on);
          const taken = { ...env, seats: env.seats.filter(x => x !== held), vals: new Map([...env.vals, ...s.keys.map((k, i) => [k.id, key[i]] as const)]) };
          after(taken, a.skip, next);
        });
      case 'limit': {
        const below = steps.length;
        return produce(ends(v), env0 => inOrder(env0, env => {
          at(v);
          if (!a.count) for (const s of steps.slice(below)) s.never = true;
          const count: number = a.count + a.skip;
          if (count >= Number.MAX_SAFE_INTEGER) return after(env, a.skip, next);
          const on = counter(count);
          (loop.until ??= []).push(on);
          loop.guess ||= loop.asks;
          if (a.ties) {
            on.keys = (a.ties as Expr[]).map((e, i) => ({ id: `${on.id}.${i}`, type: e.type }));
            return branch(b.near(...(a.ties as Expr[]).map(e => value(env, e)), { on }), () => next(env), () => drop(env));
          }
          const yes = b.block('seated'), no = b.block('full');
          b.branch('seat', [], [yes.to(), no.to()], { on }).at(no);
          drop(env);
          b.at(yes);
          b.take({ on });
          after(env, a.skip, next);
        }));
      }
      case 'distinct':
        return produce(ends(v), env0 => inOrder(env0, env => {
          at(v);
          const keys = a.keys as Keyed[], vals = keys.map(k => value(env, k.expr));
          const on: Groups = { kind: 'groups', id: keys[0].id.split('.')[0], keys: keys.map((k, i) => ({ id: k.id, type: typeOf(vals[i]) })), aggs: [] };
          steps.splice(steps.indexOf(loop), 0, { kind: 'open', of: v, on });
          branch(b.fresh(...vals, { on }), () => next({ ...env, vals: new Map([...env.vals, ...keys.map((k, i) => [k.id, vals[i]] as const)]) }), () => drop(env));
        }));
      case 'group': {
        const keys = a.keys as Keyed[], id = [...keys, ...a.aggs][0].id.split('.')[0];
        const on: Groups = { kind: 'groups', id, keys: keys.map(k => ({ id: k.id, type: k.expr.type })), aggs: a.aggs };
        owners.set(id, on);
        produce(ends(v), env0 => inOrder(env0, env => {
          at(v);
          steps.splice(steps.indexOf(loop), 0, { kind: 'open', of: v, on });
          const g = b.group(...keys.map(k => value(env, k.expr)), { on });
          for (const [i, x] of on.aggs.entries()) {
            const given = x.arg ? [value(env, x.arg)] : [];
            if (!x.distinct) { b.update(g, ...given, { on, agg: i }); continue; }
            // count(DISTINCT x): a value counts the first time its group sees it
            const seen: Groups = { kind: 'groups', id: `${id}.seen${i}`, keys: [{ id: 'group', type: 'row' }, { id: 'value', type: typeOf(given[0]) }], aggs: [] };
            steps.splice(steps.indexOf(loop), 0, { kind: 'open', of: v, on: seen });
            const go = b.block('counted'), first = b.block('first');
            b.br(b.fresh(g, given[0], { on: seen }), first.to(), go.to()).at(first);
            b.update(g, given[0], { on, agg: i });
            b.jump(go.to()).at(go);
          }
          b.ret();
        }));
        return open(on, row => next(start([[`${id}#`, row!]])), v);
      }
      case 'sort': {
        const keys = a.keys as SortKey[], l = list();
        l.keys = keys.length;
        produce(ends(v), env => {
          at(v);
          const vals = keys.map(k => value(env, k.expr)), fields = fieldsFor(env, need.get(v)!);
          l.fields = [...vals.map((x, i): Field => ({ id: `${l.id}.${i}`, type: typeOf(x) })), ...fields];
          write(env, l, fields, vals);
        });
        steps.push({ kind: 'sort', of: v, on: l, desc: keys.map(k => k.desc) });
        return open(l, row => next(start(readBack(l, row!))), v);
      }
      case 'join': return join(v, next);
      default: throw new Error(`lower: no case for ${v.kind}`);
    }
  }

  /** Whether something above an operator asks. */
  const asksAbove = (v: PlanValue): boolean => (v.uses as unknown as PlanValue[]).some(u => u.is('ask') || asksAbove(u));

  /** The right side goes into a list that can be searched by the join's key. The rows of the left side look into it. */
  function join(v: PlanValue, next: Next): void {
    const a = v.attrs, keys = a.keys as JoinKey[], isLeft = a.how === 'left', where = a.where as Expr | undefined;
    const [left, right] = v.args as unknown as PlanValue[], l = list();
    const gives = new Set(a.gives as string[]), wanted = [...need.get(v)!, ...(where ? reads(where) : [])].filter(id => gives.has(id));
    l.keys = keys.length;
    produce(right, env0 => {
      at(v);
      const env = a.mark ? { ...env0, vals: new Map([...env0.vals, [a.mark, b.const({ value: true, type: 'boolean' })]]) } : env0;
      const vals = keys.map(k => value(env, k.right)), fields = fieldsFor(env, wanted);
      l.fields = [...vals.map((x, i): Field => ({ id: `${l.id}.${i}`, type: typeOf(x) })), ...fields];
      write(env, l, fields, vals);
    });
    if (keys.length) steps.push({ kind: 'index', of: v, on: l });
    const one = a.single && keys.length > 0 && !where, asksAgain = asksAbove(v), below = new Set([...need.get(v)!, ...(where ? reads(where) : []), ...keys.flatMap(k => [...reads(k.left)])].filter(id => !gives.has(id)));
    // rows that become several and then ask again start a new loop: a line in the ledger stands for one row
    const before = (env: Env, f: Next) => (one ? f(env) : (env.asked || env.turns) && asksAgain ? settle(env, below, f) : inOrder(env, f));
    produce(left, env0 => before(env0, env => {
      at(v);
      const key = keys.map(k => value(env, k.left));
      const both = (row: V, from: Env): Env => ({ ...from, vals: new Map([...from.vals, ...readBack(l, row)]) });
      if (one) {
        const row = b.find(...key, { on: l });
        if (isLeft) return next(both(row, env));
        return branch(row, () => next(both(row, env)), () => drop(env));
      }
      // Several rows can match. Each match is a row of its own from here on, with its own function.
      const hand = fieldsFor(env, [...need.get(v)!, ...(where ? reads(where) : [])].filter(id => !gives.has(id)));
      const params: RowType[] = [...hand.map(f => f.type), 'row'], given = hand.map(f => env.vals.get(f.id)!);
      const again = (args: V[]): Env => both(args[hand.length], start(hand.map((f, i) => [f.id, args[i]] as const)));
      const run = name(`${loop.run}_${l.id}`), test = where && isLeft ? `${run}_on` : undefined;
      b.each(...key, ...given, { on: l, run, keys: key.length, left: isLeft || undefined, where: test });
      b.ret();
      if (test) define(test, params, args => { at(v); b.ret(value(again(args), where!)); });
      define(run, params, args => { at(v); next(again(args)); });
    }));
  }

  const result: List = { kind: 'list', id: 'result', fields: out.map((e, i) => ({ id: `out${i}`, type: e.type })), keys: 0 };
  produce(root, env => {
    place = null;
    b.loc(null);
    b.add(...out.map(e => value(env, e)), { on: result });
    b.ret();
  });
  mod.fn('main', [], builder => {
    b = builder as AnyBuilder;
    for (const { kind, of, on, run, until, guess, desc } of steps.filter(s => !s.never)) {
      if (of) at(of);
      else b.loc(null);
      if (kind === 'each') b.each({ on: on ?? undefined, run: run!, until, guess });
      else if (kind === 'sort') b.sort({ on, desc });
      else b[kind]({ on });
    }
    b.loc(null).ret();
  }).meta.params = [];
  // functions that nothing calls: those below a LIMIT 0, or for the matches of a row that never comes
  const used = new Set<string>(['main']);
  for (const name of used) for (const v of mod.fn(name).values('each') as unknown as V[]) for (const f of [v.attrs.run, v.attrs.where]) if (f) used.add(f);
  for (const f of [...mod.fns]) if (!used.has(f.name)) mod.remove(f.name);
  Object.assign(mod.meta, { result, names: outputOf(fn).map(o => o.name) });
  return mod.apply(tidy);
}
