// layout.js — where a module's globals go in the address space selection sees: writable globals (regions state, ram,
// io) from STATE_BASE, read-only ones from the next 4 KB boundary after them, each aligned to its element (at least 4
// bytes). From the lab's hir/asm.js. The region modules have no globals, so for them the layout is empty; selection
// still asks for it.
//
//   layout({ globals }) -> { at: Map(name -> address), sec: Map(name -> 'state' | 'ro'), state, ro, stateBase,
//                            stateEnd, roBase, roEnd, end }
import * as IR from '../hir/ir.ts';

const WRITABLE = new Set(['state', 'ram', 'io']);
const STATE_BASE = 0x100000;

/** where a module's globals are: each one's address and section, the sections' bounds */
export type DataLayout = ReturnType<typeof layout>;

export function layout(m: { globals: IR.Global[] }) {
  const at = new Map<string, number>();
  const sec = new Map<string, 'state' | 'ro'>();
  const place = (gs: IR.Global[], base: number) => {
    let p = base;
    for (const g of gs) {
      const al = Math.max(IR.TYPES[g.type], 4);
      p = (p + al - 1) & ~(al - 1);
      at.set(g.name, p);
      p += IR.sizeOf(g);
    }
    return p;
  };
  const state = m.globals.filter((g) => WRITABLE.has(g.region));
  const ro = m.globals.filter((g) => !WRITABLE.has(g.region));
  const stateEnd = place(state, STATE_BASE);
  const roBase = ((stateEnd + 0xfff) & ~0xfff) + 0x1000;
  const roEnd = place(ro, roBase);
  for (const g of state) sec.set(g.name, 'state');
  for (const g of ro) sec.set(g.name, 'ro');
  return { at, sec, state, ro, stateBase: STATE_BASE, stateEnd, roBase, roEnd, end: roEnd };
}
