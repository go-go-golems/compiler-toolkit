// Is a lookup a loop over the rows of one key? In a B-tree, `seek` goes to a place in the sorted rows and `next` goes
// on from there, past the key's rows, until `match` says stop.
//
//   every `match` asks for the key that the cursor was sent to. SQLite needs this: it only looks whether the row comes
//   after the key, which is the same question as long as no row before the key can be there
//
//   every `seek` and every `next` goes straight to a `match`, and to the same place as that `match` when there is no
//   row. Compiled code needs this too: it has the rows of one key together and nothing after them
import type { AnyValue, BlockOf, Edge, Fn } from '@go-go-golems/compiler-toolkit';
import type { Cursor, vdbe } from './vdbe.ts';

type Block = BlockOf<typeof vdbe>;
/** For each column of a key, the values that are known to be equal to it. */
type Key = readonly ReadonlySet<AnyValue>[];

export function looksUpOneKey(f: Fn<any>, c: Cursor): boolean {
  const mine = (f.values() as AnyValue[]).filter(v => v.attrs.on === c);
  return mine.every(v => (v.kind !== 'seek' && v.kind !== 'next') || goesToMatch(v)) && !strayMatch(f, c);

  function goesToMatch(v: AnyValue): boolean {
    const [yes, no] = v.edges as Edge<any>[];
    const block = yes.block as Block;
    const match = block.terminator as AnyValue;
    if (
      match.kind !== 'match' ||
      match.on !== c ||
      (block.values() as AnyValue[]).some(x => x !== match && x.attrs.on === c)
    )
      return false;
    const [, stop] = match.edges as Edge<any>[];
    const passed = (x: AnyValue) => yes.args[block.params.indexOf(x as never)] ?? x;
    return stop.block === no.block && stop.args.every((x, i) => passed(x) === no.args[i]);
  }
}

/** A `match` that asks for another key than the one its cursor was sent to. */
export function strayMatch(f: Fn<any>, c: Cursor): AnyValue | undefined {
  const matches = (f.values('match') as AnyValue[]).filter(v => v.on === c);
  if (!matches.length) return undefined;
  const sentTo = keys();
  return matches.find(({ block, own }) => {
    const key = sentTo.get(block as Block);
    return key && (key.length !== own.length || !own.every((x: AnyValue, i: number) => key[i].has(x)));
  });

  /**
   * The cursor's key where each block ends that can be reached. It can travel through block parameters, and a loop gives
   * it a new value.
   */
  function keys(): ReadonlyMap<Block, Key> {
    const starts = new Map<Block, Key>();
    const ends = new Map<Block, Key>();
    const work: Block[] = [f.entry as Block];
    const none: Key = [];
    starts.set(f.entry as Block, none);
    while (work.length) {
      const block = work.pop()!;
      const t = block.terminator as AnyValue;
      const defined = new Set((block.values() as AnyValue[]).filter(x => x.kind !== 'arg'));
      const key = starts.get(block)!.map(names => new Set([...names].filter(x => !defined.has(x))));
      ends.set(block, key);
      (t.edges as Edge<any>[]).forEach((e, way) => {
        const to = e.block as Block;
        const params = to.params as AnyValue[];
        const after: Key =
          t.attrs.on !== c
            ? key
            : way
              ? none
              : t.kind === 'seek'
                ? t.own.map((x: AnyValue) => new Set([x]))
                : t.kind === 'next' || t.kind === 'match'
                  ? key
                  : none;
        const arriving = after.map(
          names =>
            new Set([
              ...[...names].filter(x => !params.includes(x)),
              ...params.filter((_, i) => names.has(e.args[i] as AnyValue)),
            ]),
        );
        const before = starts.get(to);
        const both = !before
          ? arriving
          : before.length !== arriving.length
            ? none
            : before.map((names, i) => new Set([...names].filter(x => arriving[i].has(x))));
        if (before && both.length === before.length && both.every((names, i) => names.size === before[i].size)) return;
        starts.set(to, both);
        work.push(to);
      });
    }
    return ends;
  }
}
