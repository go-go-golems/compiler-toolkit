// Datalog plans (apps/datalog) as loops over cursors.
//
// A recursive component keeps a list of the rows it has found, the agenda. Each row is taken once and joined with every
// row taken before it. What that derives goes to the end of the list, unless it is known already. Two rows that fit
// together therefore meet exactly once, when the later one is taken.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, BlockOf } from '@go-go-golems/compiler-toolkit';
import { datalog } from '@go-go-golems/ctk-datalog';
import type {
  BoundAtom,
  Component,
  JoinStep,
  Operand,
  Plan,
  Predicate,
  Program as Rules,
  Rule,
} from '@go-go-golems/ctk-datalog';
import { mainOf, metaOf, vdbe } from './vdbe.ts';
import type { Cursor, ListCursor, Path, Program, Scalar, SetCursor, TableCursor, V } from './vdbe.ts';

type Block = BlockOf<typeof vdbe>;

/** The new row leads every join. After it comes the atom with the most bound columns. */
export const agendaFirst = datalog
  .strategy('agenda first', c => (c.view === 'delta' ? Infinity : c.key.length))
  .doc({ summary: 'Start from the newly derived row, then prefer the most bound columns.' });

/** How to read a relation of `arity` columns when the columns of `key` are known. */
export type Access = (relation: string, key: readonly number[], arity: number) => Path;
export interface LowerOptions {
  /** The predicate to answer. The default is the last rule's. */
  readonly goal?: string;
  /**
   * How the database can be read. Without it, every relation is a sorted table (model.ts) and gets an index when
   * needed.
   */
  readonly access?: Access;
  /** Leave the answer in a set (`metaOf(f).answer` is its number) and hand out no rows. */
  readonly keep?: boolean;
}

export const identity = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
/** All columns, those of the key first. */
export const keyFirst = (key: readonly number[], n: number): number[] => [
  ...key,
  ...identity(n).filter(i => !key.includes(i)),
];
const leads = (key: readonly number[], order: readonly number[]) => key.every(k => order.indexOf(k) < key.length);
const scan: Access = (table, _, arity) => ({ table, order: identity(arity), sorted: false });

/** The text or number a Datalog constant stands for. SQLite has no symbols: `a` and "a" are the same text to it. */
export const scalarOf = (x: Exclude<Operand, number>): Scalar => (typeof x === 'object' ? x.text : x);

/** Keys by predicate, each once: with which columns bound a relation is looked up. */
class Keys {
  readonly #keys = new Map<Predicate, (readonly number[])[]>();
  want(p: Predicate, key: readonly number[]): void {
    const known = this.of(p);
    if (!known.some(k => k.join() === key.join())) this.#keys.set(p, [...known, key]);
  }
  of(p: Predicate): readonly (readonly number[])[] {
    return this.#keys.get(p) ?? [];
  }
}

/** Why these rules cannot be compiled here. apps/datalog has more kinds of rules than this app. */
export function notPositive({ bound }: Rules): string | undefined {
  const only = 'apps/sqlite compiles positive rules only, and ';
  for (const { head, body } of bound.rules) {
    const absent = body.find(a => a.negated);
    if (absent) return only + `a rule for ${head.predicate.name} negates ${absent.predicate.name}`;
    const { name, aggregate } = head.predicate;
    if (aggregate) return only + `${name} has the ${aggregate} of its last column`;
  }
}

export function lower(rules: Rules, options: LowerOptions = {}): Program {
  const { bound, plans } = rules;
  const refused = notPositive(rules);
  if (refused) throw Error(refused);
  const goal = options.goal ?? bound.rules.at(-1)?.head.predicate.name;
  const target = bound.rules.find(r => r.head.predicate.name === goal)?.head.predicate;
  if (!target) throw Error('no rule for ' + goal);
  if (bound.facts.length)
    throw Error('facts belong in the database, not in the rules: ' + bound.facts[0].predicate.name);
  const access = options.access ?? scan;

  // A derived relation is looked up by other components once it is complete, and by its own while it grows.
  const later = new Keys();
  const growing = new Keys();
  for (const { component, variants } of plans)
    for (const { phase, steps } of variants)
      for (const { atom, key, view } of steps)
        if (phase !== 'insert' && view !== 'delta' && !atom.predicate.input)
          (component.predicates.includes(atom.predicate) ? growing : later).want(atom.predicate, key);

  const cursors: Cursor[] = [];
  const add = <C extends Cursor>(c: Omit<C, 'id'>): C => {
    const made = { ...c, id: cursors.length } as C;
    cursors.push(made);
    return made;
  };
  const set = (name: string, order: readonly number[], shares?: SetCursor) =>
    add<SetCursor>({ kind: 'set', name, order, shares });
  const list = (name: string, shares?: ListCursor) => add<ListCursor>({ kind: 'list', name, order: [], shares });
  const table = (name: string, path: Path) => add<TableCursor>({ kind: 'table', name, ...path });

  const module = vdbe.module();
  module.fn('main', [], b => {
    const known = new Map<Predicate, SetCursor>(); // every row found, each once
    const indexes = new Map<string, SetCursor>(); // copies of relations, sorted by another key
    const indexName = (p: Predicate, key: readonly number[]) =>
      p.name + (key.length ? '_by_' + key.join('_') : '_seen');
    let serial = 0;
    const block = (name: string): Block => b.block(name + (serial++ || '')) as Block;
    const from = (rule: Rule, atom?: BoundAtom) => b.loc('r' + rule.id + '.' + (atom ? atom.occurrence : 'head'));

    /** Add every row of one cursor's relation to a set, with the set's column order. */
    function copy(source: Cursor, to: SetCursor, then: Block): void {
      const loop = block('copy');
      b.branch('rewind', [], [loop.to(), then.to()], { on: source }).at(loop);
      b.insert(b.record(...to.order.map(i => b.column({ on: source, at: source.order.indexOf(i) }))), {
        on: to,
        once: true,
      });
      b.branch('next', [], [loop.to(), then.to()], { on: source }).at(then);
    }

    /** A cursor of its own for one step of one join. `prepare` receives what has to run before the join. */
    function cursorFor(
      p: Predicate,
      key: readonly number[],
      own: boolean,
      prepare: (() => void)[],
    ): TableCursor | SetCursor {
      if (!p.input) {
        const complete = known.get(p)!;
        const base = !own && leads(key, complete.order) ? complete : indexes.get(indexName(p, key))!;
        return set(base.name, base.order, base);
      }
      const path = access(p.name, key, p.arity);
      if (!key.length || (path.sorted && leads(key, path.order))) return table(p.name, path);
      // The database has no index for this key. SQLite would build one for the statement, and so do we.
      const name = indexName(p, key);
      const made = indexes.get(name);
      if (made) return set(name, made.order, made);
      const source = table(p.name, path);
      const index = set(name, keyFirst(key, p.arity));
      indexes.set(name, index);
      prepare.push(() => copy(source, index, block('ready')));
      return index;
    }

    interface Agenda {
      readonly reader: ListCursor;
      readonly writer: ListCursor;
      readonly tags: ReadonlyMap<Predicate, number>;
    }
    interface Join {
      readonly rule: Rule;
      readonly steps: readonly JoinStep[];
      readonly component: Component;
      readonly agenda?: Agenda;
      /** Values of the rule's variables, as far as they are bound. */
      readonly slots: Map<number, V>;
      /** The row that leads this join. */
      readonly taken?: { readonly predicate: Predicate; readonly row: readonly V[] };
      readonly prepare: (() => void)[];
    }
    const read = (slots: ReadonlyMap<number, V>, x: Operand): V =>
      typeof x === 'number' ? slots.get(x)! : (b.const({ value: scalarOf(x) }) as V);

    /** The rule's head is derived: keep the row if it is new. */
    function derive({ rule, slots, agenda }: Join, back: Block): void {
      from(rule);
      const p = rule.head.predicate;
      const all = known.get(p)!;
      const row = rule.head.args.map(x => read(slots, x));
      const fresh = block('new');
      const key = all.order.map(i => row[i]);
      b.branch('has', key, [back.to(), fresh.to()], { on: all }).at(fresh);
      const packed = b.record(...key);
      b.insert(packed, { on: all });
      const tag = agenda?.tags.get(p);
      if (agenda && tag !== undefined) {
        // One predicate alone needs no tag, and if its set has the columns in order, the same record serves both.
        const alone = agenda.tags.size === 1;
        const plain = all.order.every((c, i) => c === i);
        b.insert(alone && plain ? packed : b.record(...(alone ? [] : [b.const({ value: BigInt(tag) })]), ...row), {
          on: agenda.writer,
        });
      }
      b.jump(back.to());
    }

    /** Steps k and later, inside the loops of the earlier ones. `back` continues the innermost of those. */
    function visit(join: Join, k: number, back: Block): void {
      const step = join.steps[k];
      if (!step) {
        derive(join, back);
        return;
      }
      const { atom, key, writes, view } = step;
      const p = atom.predicate;
      const { slots, taken } = join;
      from(join.rule, atom);
      const on = cursorFor(p, key, join.component.predicates.includes(p), join.prepare);
      const body = block(p.name);
      const bound = on.order.slice(0, key.length).map(i => read(slots, atom.args[i]));
      let more = back;
      if (key.length === p.arity) b.branch('has', bound, [body.to(), back.to()], { on });
      else {
        more = block('next');
        const test = key.length ? block('while') : body;
        if (key.length) {
          b.branch('seek', bound, [test.to(), back.to()], { on }).at(test);
          b.branch('match', bound, [body.to(), back.to()], { on });
        } else b.branch('rewind', [], [body.to(), back.to()], { on });
        b.at(more).branch('next', [], [test.to(), back.to()], { on });
      }
      b.at(body);
      const mine = new Map<number, V>(); // this row's values by column
      on.order.forEach((column, at) => {
        const x = atom.args[column]; // an index can hold more than the relation's columns, such as the rowid
        if (x === undefined) return;
        if (writes[column]) slots.set(x as number, b.column({ on, at }) as V);
        if (writes[column] || key.includes(column)) mine.set(column, read(slots, x));
      });
      on.order.forEach((column, at) => {
        // a variable that occurs twice in this atom
        const x = atom.args[column];
        if (x === undefined || mine.has(column)) return;
        const value = b.column({ on, at }) as V;
        const agrees = block('same');
        mine.set(column, value);
        b.branch('same', [value, read(slots, x)], [agrees.to(), more.to()]).at(agrees);
      });
      if (view === 'old' && taken?.predicate === p) {
        // every row taken before this one: leave out the row itself
        const other = block('older');
        taken.row.forEach((x, column) => {
          const last = column + 1 === p.arity;
          const equal = last ? more : block('equal');
          b.branch('same', [mine.get(column)!, x], [equal.to(), other.to()]);
          if (!last) b.at(equal);
        });
        b.at(other);
      }
      visit(join, k + 1, more);
    }

    /** A rule without recursion runs once, over complete relations. */
    function seed(plan: Plan, component: Component, agenda?: Agenda): void {
      const before = b.current as Block;
      const inside = block('rule');
      const then = block('then');
      const prepare: (() => void)[] = [];
      b.at(inside);
      visit({ rule: plan.rule, steps: plan.steps, component, agenda, slots: new Map(), prepare }, 0, then);
      b.at(before);
      for (const run of prepare) run();
      b.jump(inside.to()).at(then);
    }

    /** Take the agenda's rows one after another, and join each in every place where the recursion can use it. */
    function drain(rounds: readonly Plan[], component: Component, agenda: Agenda): void {
      const before = b.current as Block;
      const loop = block('take');
      const more = block('more');
      const then = block('then');
      const prepare: (() => void)[] = [];
      const first = rounds[0];
      const pivots = [...agenda.tags.keys()];
      const tagged = pivots.length > 1;
      const reader = agenda.reader;
      from(first.rule, first.pivot).at(loop);
      const tag = tagged ? (b.column({ on: reader, at: 0 }) as V) : null;
      pivots.forEach((p, i) => {
        const mine = rounds.filter(v => v.pivot!.predicate === p);
        from(mine[0].rule, mine[0].pivot);
        const other = i + 1 < pivots.length ? block('case') : null;
        if (tag && other) {
          const here = block(p.name);
          b.branch('same', [tag, b.const({ value: BigInt(i) }) as V], [here.to(), other.to()]).at(here);
        }
        const row = identity(p.arity).map(c => b.column({ on: reader, at: c + (tagged ? 1 : 0) }) as V);
        // From now on this row counts as taken. The agenda holds each row once, so it is new to these sets.
        for (const key of growing.of(p)) {
          const index = indexes.get(indexName(p, key))!;
          b.insert(b.record(...index.order.map(c => row[c])), { on: index, once: true });
        }
        mine.forEach((plan, j) => {
          const {
            rule,
            pivot,
            steps: [lead, ...steps],
          } = plan;
          const after = j + 1 < mine.length ? block('then') : more;
          if (lead.view !== 'delta')
            throw Error('the plan does not start with the new row: use the strategy agendaFirst');
          from(rule, pivot);
          const slots = new Map<number, V>();
          lead.atom.args.forEach((x, c) => {
            if (lead.writes[c]) {
              slots.set(x as number, row[c]);
              return;
            }
            const agrees = block('same');
            b.branch('same', [row[c], read(slots, x)], [agrees.to(), after.to()]).at(agrees);
          });
          visit({ rule, steps, component, agenda, slots, taken: { predicate: p, row }, prepare }, 0, after);
          if (after !== more) b.at(after);
        });
        if (other) b.at(other);
      });
      from(first.rule, first.pivot).at(more).branch('next', [], [loop.to(), then.to()], { on: reader });
      b.at(before);
      for (const run of prepare) run();
      from(first.rule, first.pivot).branch('rewind', [], [loop.to(), then.to()], { on: reader }).at(then);
    }

    const entry = b.current as Block;
    const start = block('start');
    b.at(start);
    for (const { component, variants } of plans) {
      for (const p of component.predicates) {
        const useful = later.of(p).find(k => k.length && k.length < p.arity) ?? [];
        known.set(p, set(p.name, keyFirst(useful, p.arity)));
      }
      const rounds = variants.filter(v => v.phase === 'round');
      let agenda: Agenda | undefined;
      if (rounds.length) {
        const pivots = [...new Set(rounds.map(v => v.pivot!.predicate))];
        const reader = list('agenda');
        agenda = { reader, writer: list('agenda', reader), tags: new Map(pivots.map((p, i) => [p, i])) };
        for (const p of pivots)
          for (const key of growing.of(p))
            indexes.set(indexName(p, key), set(indexName(p, key), keyFirst(key, p.arity)));
      }
      for (const v of variants) if (v.phase === 'seed') seed(v, component, agenda);
      if (agenda) drain(rounds, component, agenda);
      b.loc(null);
      // Indexes that later components need and the set's own order does not give.
      for (const p of component.predicates)
        for (const key of later.of(p))
          if (!leads(key, known.get(p)!.order)) {
            const index = set(indexName(p, key), keyFirst(key, p.arity));
            indexes.set(index.name, index);
            copy(known.get(p)!, index, block('ready'));
          }
    }

    b.loc('goal');
    const answer = known.get(target)!;
    if (options.keep) metaOf(b.fn).answer = answer.id;
    else {
      const each = block('answer');
      const end = block('end');
      b.branch('rewind', [], [each.to(), end.to()], { on: answer }).at(each);
      b.row(...identity(target.arity).map(i => b.column({ on: answer, at: answer.order.indexOf(i) })));
      b.branch('next', [], [each.to(), end.to()], { on: answer }).at(end);
    }
    b.ret();
    b.loc(null).at(entry);
    for (const c of cursors) b.open({ on: c });
    b.jump(start.to());
  });

  // A column is called after the variable the first rule has there.
  const { head, variables } = bound.rules.find(r => r.head.predicate === target)!;
  const columns = head.args.map((x, i) => (typeof x === 'number' ? variables[x] : 'c' + i));
  Object.assign(metaOf(mainOf(module)), { columns, anyOrder: true });
  return module;
}

/** A column is a read, so dce keeps it. One that nobody uses can go. */
export const dropColumns = tk
  .pass('drop unused columns')
  .doc({ summary: 'Erase columns that are read and never used.' })
  .run(f => {
    for (const v of [...f.values()] as AnyValue[]) if (v.is('column') && !v.uses.length) v.erase();
  });
