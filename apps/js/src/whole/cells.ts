import type { AnyValue, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Image } from '../image.ts';
import type { TjsIR } from '../tjs.ts';
import type { CellRef } from '../ic/fields.ts';

type V = AnyValue;
type AnyFn = Fn<any>;

/** what a function's compiled code assumes of one map path's maps, per key (CTK-JS-018 §3.2; access.ts makes them) */
export interface ClaimEntry {
  key: string;
  kind: 'own' | 'store' | 'const' | 'absent' | 'add';
  /** own, store, add: the field's handler (FieldHandler's word: offset, properties and Double bits) */
  handler?: number;
  /** const: the function of the program whose closure the prototype holds */
  fn?: string;
}
const CLAIM_KIND = { own: 0, store: 1, const: 2, absent: 3, add: 4 } as const;
const CLAIM_FLAGS = { epoch: 1, writes: 2, double: 4 } as const;
/** a map cell of a function (runtime/ics.rtq): its first word, whether it depends on the epoch, its claim's entries */
export interface Cell extends CellRef {
  entries: ClaimEntry[];
}

/** The program's map cells (CTK-JS-018 §3.3): one per (function, map path) its split accesses use, each with its claim
 * (an image FixedArray), in one image FixedArray (0: none); and each check's and dispatch's set of cells. */
export function mapCells(tjs: ModuleOf<TjsIR>, image: Image, sfiOf: (target: string) => number): { cells: number; cellsOf: Map<AnyFn, Map<string, Cell>>; sets: Map<V, number> } {
  const smi = (n: number): number => n * 2 ** 32;
  const words: number[] = [];
  const cellsOf = new Map<AnyFn, Map<string, Cell>>();
  for (const f of tjs.fns as AnyFn[]) {
    const claims = f.meta.claims as Record<string, ClaimEntry[]> | undefined;
    if (!claims) continue;
    const mine = new Map<string, Cell>();
    for (const [path, entries] of Object.entries(claims)) {
      const epoch = entries.some(x => x.kind === 'const' || x.kind === 'absent' || x.kind === 'add');
      const flags = (epoch ? CLAIM_FLAGS.epoch : 0) | (entries.some(x => x.kind === 'store' || x.kind === 'add') ? CLAIM_FLAGS.writes : 0) | (entries.some(x => x.handler !== undefined && x.handler & 32) ? CLAIM_FLAGS.double : 0);
      const claim = image.fixedArray([smi(flags), ...entries.flatMap(x => [image.string(x.key), smi(CLAIM_KIND[x.kind]), x.kind === 'const' ? sfiOf(x.fn!) : smi(x.handler ?? 0)])]);
      mine.set(path, { index: words.length, epoch, entries });
      words.push(0, 0, claim, ...entries.map(() => 0));
    }
    cellsOf.set(f, mine);
  }
  const sets = new Map<V, number>();
  for (const f of tjs.fns as AnyFn[])
    for (const v of f.values() as V[])
      if (v.kind === 'check_maps' || v.kind === 'map_dispatch') {
        const paths = (v.attrs.paths as string).split(/[;,]/);
        sets.set(v, image.fixedArray(paths.map(p => smi(cellsOf.get(f)!.get(p)!.index))));
      }
  return { cells: words.length ? image.fixedArray(words) : 0, cellsOf, sets };
}
