// cut.ts — a function that asks, as several functions that never wait.
//
// A function stops in four places: at a question, at a seat that may not be free yet, at a `take` that is only
// certain once earlier rows are decided, and at its turn. The cut ends the function there. What comes after the stop
// becomes a function of its own, which starts with a line of the ledger and finds in it what it still needs:
//
//     yes:                                          … save %i.0, %0 · request %i, summary(%2) then reviews.3 · ret
//       %5 = ask summary(%2)                  →
//       %6 = get reviews.id of %1                   reviews.3(%i):
//       add result [%6, %5]                           %5 = answer %i · %1 = load %i.0 · %6 = get … · keep %i · ret
//
// What a row still needs is what is live at the stop. Constants and columns do not count: they can be read again from
// the row they came from, so a line holds little more than row numbers and answers. Values that are never needed at
// the same time share a slot.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue as V, Block } from '@go-go-golems/compiler-toolkit';
import { assignSlots } from '@go-go-golems/ctk-mid';
import { ARG, tidy, typeOf } from './rows.ts';
import type { List, RowType, RowsFn, RowsModule } from './rows.ts';

type B = Block<any>;
/** Where a function has to stop. */
export const stops = (v: V): boolean =>
  v.kind === 'ask' || v.kind === 'turn' || ((v.kind === 'seat' || (v.kind === 'take' && !v.attrs.on.keys.length)) && v.attrs.on.waits);
/** What is read again instead of being written down. */
const again = (v: V) => v.kind === 'const' || v.kind === 'get';
const isNumber = (t: RowType) => t === 'integer' || t === 'real';

/** What a line of the ledger carries: a slot for each value that a stop has to keep, and for each field of the list. */
function layout(fn: RowsFn, at: readonly V[], end: V | undefined) {
  const parts = (v: V): readonly V[] => (again(v) ? v.args.flatMap(parts) : [v]);
  const live = tk.std.liveness(fn, { uses: v => v.args.flatMap(parts), tracked: v => !again(v) }).across(new Set(at));
  // a field that is a constant or a column has no value to share a slot with, so it stands for itself
  const fields = (end?.args ?? []).map((v: V, i: number): V | number => (again(v) || (end!.args as V[]).indexOf(v) !== i ? i : v));
  const typeAt = (x: V | number) => typeOf(typeof x === 'number' ? end!.args[x] : x);
  const groups: (V | number)[][] = [...live.values(), fields];
  const slot = new Map<V | number, number>(), slots: RowType[] = [];
  for (const numbers of [true, false]) {
    const base = slots.length;
    for (const [x, i] of assignSlots(groups.map(g => g.filter(v => isNumber(typeAt(v)) === numbers)))) {
      slot.set(x, base + i);
      slots[base + i] = numbers ? 'real' : 'row';
    }
  }
  return { live, slot, slots, fields };
}

function split(m: RowsModule, fn: RowsFn): void {
  const at = fn.values().filter(stops) as V[], [end] = fn.values('add') as V[];
  const { live, slot, slots, fields } = layout(fn, at, end);
  const ledger: List = end ? end.attrs.on : { kind: 'list', id: `${fn.name}'`, fields: [], keys: 0 };
  Object.assign(ledger, { slots, at: new Map(ledger.fields.map((f, i) => [f.id, slot.get(fields[i])!])) });
  const pieceOf = new Map(at.map((v, i) => [v, `${fn.name}.${i + 1}`]));
  /** a row that stands for a seat and gets none has something to do only if it has other seats to give back */
  const outOf = (v: V) => (v.kind === 'seat' && (v.edges[1].block as B).values()[0].kind !== 'ret' ? `${pieceOf.get(v)}.out` : undefined);
  const params = fn.params as V[], types: RowType[] = fn.meta.params;

  /** A function with what happens from here to the next stop. From a seat that is with a seat, or else `without`. */
  function piece(name: string, from: V | null, without = false): void {
    const ps: RowType[] = from ? ['line'] : types;
    const f = m.fn(name, ps.map(() => null), (builder, ...args) => {
      const b = builder as AnyBuilder;
      b.fn.meta.params = ps;
      const here = new Map<V, V>(from ? [] : params.map((p, i) => [p, args[i] as V])), blocks = new Map<B, B>(), todo: B[] = [];
      // in the first piece a line is made where the row stops, which is always the end of a block
      const given = from ? (args[0] as V) : null;
      let line = given;
      const use = (v: V): V => {
        const known = here.get(v);
        if (known) return known;
        if (again(v)) return copyOf(v);
        return b.origin(v).load(line!, { slot: slot.get(v)!, type: typeOf(v) });
      };
      /** the same operation here. Its operands come first: they have origins of their own */
      const copyOf = (v: V): V => {
        const args = v.args.map(use);
        return b.origin(v)[v.kind](...args, v.attrs);
      };
      const block = (old: B): B => {
        let k = blocks.get(old);
        if (!k) {
          k = b.block(old.name) as B;
          const made = b.params(k, old.params.length) as V[];
          (old.params as V[]).forEach((p, i) => { ARG.set(made[i], typeOf(p)); here.set(p, made[i]); });
          blocks.set(old, k);
          todo.push(old);
        }
        return k;
      };
      /** the line, with everything in it that is needed later and is not in it yet */
      const note = (values: readonly V[]): V => {
        line ??= b.line({ on: ledger }) as V;
        for (const v of values) if (here.has(v)) b.save(line, here.get(v)!, { slot: slot.get(v)! });
        return line;
      };
      function stop(v: V): void {
        const then = pieceOf.get(v)!, own = (v.kind === 'seat' ? v.own : v.args) as V[], args = own.map(use);
        const l = note(live.get(v)!), { on } = v.attrs;
        b.origin(v);
        if (v.kind === 'ask') b.request(l, ...args, { what: v.attrs.what, then, type: v.attrs.type });
        else if (v.kind === 'seat') b.stand(l, ...args, { on, then, out: outOf(v) });
        else if (v.kind === 'take') b.confirm(l, { on, then });
        else b.wait(l, { nth: v.attrs.nth, then });
        b.ret();
      }
      function copy(values: readonly V[]): void {
        for (const v of values) {
          if (v.kind === 'arg' || again(v)) continue;
          if (stops(v)) return stop(v);
          if (v.kind === 'add') {
            const args = v.args.map(use), l = note([]);
            args.forEach((x: V, i: number) => { const f = fields[i]; if (typeof f === 'number' || here.has(f)) b.origin(v).save(l, x, { slot: slot.get(f)! }); });
            b.keep(l);
            b.ret();
            return;
          }
          if (v.kind === 'ret') { if (line && from) b.origin(v).close(line); return void copyOf(v); }
          if (v.op.terminator) {
            const own = v.own.map(use), edges = v.edges.map((e: { block: B; args: V[] }) => (block(e.block) as any).to(...e.args.map(use)));
            b.origin(v).branch(v.kind, own, edges, v.attrs);
            return;
          }
          const made = copyOf(v);
          if (v.hasResult) here.set(v, made);
        }
      }
      const first = from ? (from.block as unknown as B) : (fn.entry as unknown as B);
      if (from?.kind === 'ask') here.set(from, b.origin(from).answer(line!, { type: typeOf(from) }));
      if (from?.kind === 'take') b.origin(from).take({ on: from.attrs.on });
      if (from?.kind === 'seat') b.jump((block(from.edges[Number(without)].block) as any).to());
      else copy((first.values() as V[]).slice(from ? (first.values() as V[]).indexOf(from) + 1 : 0));
      for (let k = todo.shift(); k; k = todo.shift()) {
        b.at(blocks.get(k)!);
        line = given;
        copy(k.values() as V[]);
      }
    });
    f.meta.params = ps;
    f.meta.ledger = ledger;
    f.meta.after = from ? { stop: without ? 'out' : from.kind, what: from.attrs.what ?? from.attrs.on?.id } : undefined;
  }
  m.remove(fn.name);
  piece(fn.name, null);
  for (const v of at) {
    piece(pieceOf.get(v)!, v);
    if (outOf(v)) piece(outOf(v)!, v, true);
  }
}

export const cut = tk
  .pass('cut')
  .doc({ summary: 'End a function where it would have to wait, and go on in another one.' })
  .module(m => {
    const waiting = (m as unknown as RowsModule).fns.filter(f => (f.values() as V[]).some(stops));
    for (const f of waiting) split(m as unknown as RowsModule, f);
    if (waiting.length) (m as unknown as RowsModule).apply(tidy);
  });
