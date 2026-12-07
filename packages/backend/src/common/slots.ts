// common/slots.ts — spill slots coalesced after register allocation, like registers are: two slots share one when
// their contents are never live at once, preferring the slots of a copy through memory, `r = reload a; spill r → b`.
// That copy is what passes a spilled argument to a spilled block parameter (regalloc.ts, spillParam): the back edge
// of a loop copies the argument's slot into the parameter's. With one slot the copy stores the value it just read, and
// it is removed, with the reload when nothing else reads it. (A reload left only as an edge argument of a spilled
// parameter, which lives in its slot and is not read, is not read from a register at all: emitters skip it, see
// regalloc.ts's `registerReads`.)
//
// A slot is live where a later reload may read it before a store to it (a backward dataflow over the blocks; spill
// stores, reload reads). Two slots interfere when one is stored while the other is live, except for the copy's source
// at the copy (Chaitin's rule for moves). Target-independent: the caller names its spill and reload ops (each with
// a `slot` attribute; the spill's operand is the stored value).

import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;
type AnyBlock = Block<any>;

export interface SlotOps {
  spill: string;
  reload: string;
}

export interface SlotCoalescing {
  /** slots after coalescing (numbered from 0) */
  slots: number;
  /** copies removed (a store, and its reload when it had no other use) */
  copies: number;
}

/** Coalesce the spill slots of an allocated function (0 … slots - 1), renumber them, and remove the copies made redundant. */
export function coalesceSlots(fn: Fn<any>, slots: number, ops: SlotOps = { spill: 'spill', reload: 'reload' }): SlotCoalescing {
  if (slots < 2) return { slots, copies: 0 };
  const blocks = fn.blocks as AnyBlock[];
  const succs = (b: AnyBlock): AnyBlock[] => ((b.terminator as V | null)?.targets as AnyBlock[] | null) ?? [];
  const isSpill = (v: V) => v.kind === ops.spill;
  const isReload = (v: V) => v.kind === ops.reload;

  // liveness: gen = read before any store in the block, kill = stored in the block
  const gen = new Map<AnyBlock, Set<number>>(),
    kill = new Map<AnyBlock, Set<number>>();
  for (const b of blocks) {
    const g = new Set<number>(),
      k = new Set<number>();
    for (const v of b.values() as V[]) {
      if (isReload(v) && !k.has(v.attrs.slot)) g.add(v.attrs.slot);
      if (isSpill(v)) k.add(v.attrs.slot);
    }
    gen.set(b, g);
    kill.set(b, k);
  }
  const liveIn = new Map<AnyBlock, Set<number>>(blocks.map(b => [b, new Set(gen.get(b))]));
  const liveOut = (b: AnyBlock): Set<number> => {
    const s = new Set<number>();
    for (const c of succs(b)) for (const x of liveIn.get(c)!) s.add(x);
    return s;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of [...blocks].reverse()) {
      const s = liveIn.get(b)!;
      for (const x of liveOut(b))
        if (!kill.get(b)!.has(x) && !s.has(x)) {
          s.add(x);
          changed = true;
        }
    }
  }

  // interference, and the copies through memory with their loop depth
  const interferes = Array.from({ length: slots }, () => new Set<number>());
  const copies: { a: number; b: number; w: number }[] = [];
  const loops = tk.std.loops(fn);
  /** the slot a store copies from: its value's reload in this block, with no store to that slot in between */
  const copySource = (st: V, vals: V[]): number => {
    const r = st.args[0] as V;
    if (!isReload(r) || r.block !== st.block) return -1;
    const between = vals.slice(vals.indexOf(r) + 1, vals.indexOf(st));
    return between.some(x => isSpill(x) && x.attrs.slot === r.attrs.slot) ? -1 : (r.attrs.slot as number);
  };
  for (const blk of blocks) {
    const live = liveOut(blk);
    const vals = blk.values() as V[];
    for (const v of [...vals].reverse()) {
      if (isSpill(v)) {
        const s = v.attrs.slot as number;
        const src = copySource(v, vals);
        for (const t of live)
          if (t !== s && t !== src) {
            interferes[s].add(t);
            interferes[t].add(s);
          }
        live.delete(s);
        if (src >= 0 && src !== s) copies.push({ a: src, b: s, w: 10 ** Math.min(loops.depthOf(blk), 6) });
      } else if (isReload(v)) live.add(v.attrs.slot);
    }
  }

  // merge copies, heaviest first, when no member of one class interferes with a member of the other
  const parent = Array.from({ length: slots }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const members = Array.from({ length: slots }, (_, i) => [i]);
  copies.sort((x, y) => y.w - x.w);
  for (const { a, b } of copies) {
    const ra = find(a),
      rb = find(b);
    if (ra === rb || members[ra].some(x => members[rb].some(y => interferes[x].has(y)))) continue;
    parent[rb] = ra;
    members[ra].push(...members[rb]);
    members[rb] = [];
  }
  const number = new Map<number, number>();
  for (let s = 0; s < slots; s++) if (!number.has(find(s))) number.set(find(s), number.size);
  if (number.size === slots) return { slots, copies: 0 };
  for (const v of fn.values() as V[]) if (isSpill(v) || isReload(v)) v.setAttr('slot', number.get(find(v.attrs.slot))!);

  // a store of what was just read from the same slot, with no store to it in between, changes nothing
  let removed = 0;
  for (const blk of blocks) {
    const vals = blk.values() as V[];
    for (const st of vals) {
      if (!isSpill(st) || copySource(st, vals) !== st.attrs.slot) continue;
      const r = st.args[0] as V;
      st.erase();
      if (!r.uses.length) r.erase();
      removed++;
    }
  }
  return { slots: number.size, copies: removed };
}
