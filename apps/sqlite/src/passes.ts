// Passes over a program that lift.ts read. SQLite writes its bytecode in one go, from left to right, and cannot take
// back an operation when it later turns out not to be needed. With the whole program in view, a pass can.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, BlockOf, Edge, Fn } from '@go-go-golems/compiler-toolkit';
import { allCursors, NOTHING, owner, vdbe } from './vdbe.ts';
import type { ListCursor, TableCursor } from './vdbe.ts';
import { dropColumns } from './lower.ts';

const depthOf = (f: Fn<any>, v: AnyValue) => f.get(tk.std.loops).depthOf(v.block!);
const at = (v: AnyValue) => v.loc?.where ?? null;
/** A builder that puts operations before `v`, as if they came from the same place in the source. */
const before = (f: Fn<any>, v: AnyValue, from = v): AnyBuilder => f.builder(v.block!).before(v).loc(at(from)!);

export const openOnce = tk
  .pass('open tables once')
  .doc({ summary: 'SQLite opens a table where a loop first uses it, each time round. Open it before the loops.' })
  .run(f => {
    for (const v of [...f.values('open')] as AnyValue[])
      if (v.on.kind === 'table' && v.block !== f.entry) v.moveTo(f.entry);
  });

/**
 * What a value can be: NULL or not, and the kinds it comes from. 'as D' is what a column that prefers integers holds.
 */
interface Origin {
  readonly mayBeNull: boolean;
  readonly kinds: readonly string[];
}
const NEVER: Origin = { mayBeNull: false, kinds: [] };

/** Values only move, so what a value can be is a walk back to where it comes from, through sets, lists and edges. */
const origins = tk.analysis('origins', f => {
  const known = new Map<AnyValue, Origin>();
  const inserts = [...f.values('insert')] as AnyValue[];
  const into = new Map<object, Edge<any>[]>();
  for (const b of f.blocks)
    for (const e of b.terminator?.edges ?? []) into.set(e.block!, [...(into.get(e.block!) ?? []), e]);
  const all = (values: readonly AnyValue[]): Origin => ({
    mayBeNull: values.some(v => known.get(v)?.mayBeNull),
    kinds: [...new Set(values.flatMap(v => known.get(v)?.kinds ?? []))].sort(),
  });
  function origin(v: AnyValue): Origin {
    switch (v.kind) {
      case 'const':
        return v.value === null || v.value === NOTHING
          ? { mayBeNull: true, kinds: [] }
          : { mayBeNull: false, kinds: [typeof v.value === 'string' ? 'text' : 'integer'] };
      case 'add':
        return { mayBeNull: false, kinds: ['integer'] };
      case 'convert': {
        const x = all([v.args[0]]);
        return { ...x, kinds: x.kinds.length ? ['as ' + v.to] : [] };
      }
      case 'column': {
        const c = owner(v.on);
        if (c.kind !== 'table') return all(inserts.filter(i => owner(i.on) === c).map(i => i.args[0].args[v.at]));
        const column = c.order[v.at];
        const known = (c as TableCursor).columns?.[column];
        return column < 0
          ? { mayBeNull: false, kinds: ['integer'] }
          : { mayBeNull: !known?.notNull, kinds: ['as ' + (known?.affinity ?? 'A')] };
      }
      case 'arg':
        return all((into.get(v.block!) ?? []).map(e => e.args[v.block!.params.indexOf(v)] as AnyValue));
      default:
        return { mayBeNull: true, kinds: ['as A'] };
    }
  }
  const values = (f.values() as AnyValue[]).filter(v => v.hasResult && !v.is('record'));
  for (const v of values) known.set(v, NEVER);
  for (let changed = true; changed;) {
    changed = false;
    for (const v of values) {
      const before = known.get(v)!;
      const after = origin(v);
      if (before.mayBeNull === after.mayBeNull && before.kinds.join() === after.kinds.join()) continue;
      known.set(v, after);
      changed = true;
    }
  }
  return known as ReadonlyMap<AnyValue, Origin>;
});

/** What is left as it is by a conversion to each type. */
const ALREADY: Record<string, ReadonlySet<string>> = {
  B: new Set(['text', 'as B']),
  C: new Set(['integer', 'as C', 'as D']),
  D: new Set(['integer', 'as C', 'as D']),
  E: new Set(['as E']),
};
export const dropChecks = tk
  .pass('drop checks')
  .doc({ summary: 'Drop conversions to the type a value already has, and tests for NULL where there is none.' })
  .run(f => {
    const known = f.get(origins);
    const all = (kind: string) => f.values(kind as 'convert') as AnyValue[];
    const conversions = all('convert').filter(v => known.get(v.args[0])!.kinds.every(k => ALREADY[v.to]?.has(k)));
    const tests = all('same').filter(
      ({ own: [x, y] }) => y.kind === 'const' && y.value === null && known.get(x)?.mayBeNull === false,
    );
    for (const v of conversions) {
      v.replaceUses(v.args[0]);
      v.erase();
    }
    for (const v of tests) {
      const block = v.block!;
      const no = v.edges[1];
      const from = at(v);
      v.erase();
      f.builder(block)
        .loc(from!)
        .jump(no.block.to(...no.args));
    }
  });

export const readInPlace = tk
  .pass('read the queue in place')
  .doc({
    summary: 'A list that is only emptied from the front keeps its rows. One cursor reads on while another adds.',
  })
  .run(f => {
    const cursors = [...f.get(allCursors)];
    for (const c of [...cursors]) {
      if (c.kind !== 'list' || c.shares) continue;
      const on = (kind: string) => (f.values(kind as 'open') as AnyValue[]).filter(v => v.on === c);
      const drops = on('drop');
      const heads = on('rewind');
      const opens = on('open');
      if (heads.length !== 1 || !drops.length || on('next').length) continue;
      if (opens.some(v => depthOf(f, v))) continue; // it starts empty again each time round an outer loop
      const [head] = heads;
      const [some, none] = head.edges;
      const dominators = f.get(tk.std.dominators);
      const block = head.block!;
      if (!drops.every(v => dominators.dominates(some.block, v.block!))) continue;
      const from = at(head);
      head.erase();
      f.builder(block)
        .loc(from!)
        .branch('take', [], [some.block.to(...some.args), none.block.to(...none.args)], { on: c });
      for (const v of drops) v.erase();
      const writer: ListCursor = { id: cursors.at(-1)!.id + 1, name: c.name, kind: 'list', order: c.order, shares: c };
      cursors.push(writer);
      for (const v of opens) {
        const b = before(f, v);
        b.open({ on: c });
        b.open({ on: writer });
        v.erase();
      }
      for (const v of on('insert')) {
        before(f, v).insert(v.args[0], { on: writer });
        v.erase();
      }
    }
  });

export const packLate = tk
  .pass('pack rows late')
  .doc({ summary: 'Build a record on the way where it is used, not before the question whether it is needed.' })
  .run(f => {
    for (const v of [...f.values('record')] as AnyValue[]) {
      const [block, ...more] = new Set(v.uses.map((u: AnyValue) => u.block));
      if (!block || more.length || block === v.block) continue;
      const use = block.values().find((u: AnyValue) => v.uses.includes(u)) as AnyValue;
      v.replaceWith(before(f, use, v).record(...v.args));
    }
  });

type Block = BlockOf<typeof vdbe>;
export const joinBlocks = tk
  .pass('join blocks')
  .doc({
    summary:
      'Follow jumps that only jump on, drop what is never reached, and make one block of two that always run together.',
  })
  .run(f => {
    const jumpOf = (b: Block) => {
      const t: AnyValue | null = b.terminator;
      return t && t.kind === 'jump' ? (t.edges[0] as Edge<any>) : null;
    };
    function past(b: Block): Block {
      const seen = new Set<Block>();
      for (
        let e = jumpOf(b);
        e && !seen.has(b) && b.values().length === 1 && !b.params.length && !e.args.length;
        e = jumpOf(b)
      ) {
        seen.add(b);
        b = e.block as Block;
      }
      return b;
    }
    for (const b of f.blocks as Block[])
      b.terminator?.edges.forEach((e, i) => {
        const to = past(e.block as Block);
        if (to !== e.block) b.terminator!.setEdge(i, to.to());
      });
    const live = new Set(tk.std.depthFirst(f as Fn<any>).rpo as Block[]);
    f.removeBlocks([...(f.blocks as Block[])].filter(b => !live.has(b)) as never);
    for (const b of live) {
      for (
        let next = jumpOf(b)?.block as Block | undefined;
        next && next !== b && !next.params.length && next.preds.length === 1;
        next = jumpOf(b)?.block as Block | undefined
      ) {
        b.terminator!.erase();
        for (const v of [...next.values()]) v.moveTo(b);
        live.delete(next);
        f.removeBlocks([next] as never);
      }
    }
  });

/** The default for rules, whose IR is written without detours. */
export const tidy = tk
  .pipeline('tidy', vdbe)
  .use(dropColumns, joinBlocks)
  .doc({ summary: 'Drop columns that nobody uses, and join blocks.' });
/** The default for a lifted program. Derive another with `improve.derive(name)`. */
export const improve = tk
  .pipeline('improve', vdbe)
  .use(openOnce, dropChecks, readInPlace, packLate, dropColumns, tk.std.dce, joinBlocks)
  .doc({ summary: 'Undo what SQLite repeats because it writes its bytecode in one go.' });
