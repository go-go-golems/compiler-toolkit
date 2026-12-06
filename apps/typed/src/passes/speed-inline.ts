// speed-inline.ts — inlining (the workbench's src/typed/inline.ts, IRWB-003 E3), a whole-program pass used by `speed`.
//
// A call at the root of a statement is replaced by a copy of the callee's body. The callee's locals become new locals
// of the caller (its parameters are set to the arguments, and the locals it reads before writing are set to 0, as a
// fresh frame holds them); the values after the call move to a continuation block; each `ret e` of the copy becomes,
// by the call's statement:
//
//   set x = call g(…)    set x = e; jump C
//   eval call g(…)       eval e (when e is not pure); jump C — or, for a record result, set r_j = e_j for each leaf;
//                        jump C, and the caller's reads of this call's leaves (`result j`) read r_j
//   ret call g(…)        ret e
//
// Callee bodies come from a clone of the module taken before the pass, so one application inlines one level of calls
// (`speed` applies it twice). A callee is inlined when it is small (`maxSize` statements) or has one call site in the
// program (`maxSingle`), and the caller stays under `maxCaller` statements. Callees in a call-graph cycle and callees
// with a frame array (arrayBytes, `zero`, `aaddr`) are never inlined, as in the workbench; so a caller's arrayBytes
// never changes. The workbench's provenance records (`because`, notes) are left out.

import { tk } from '@go-go-golems/compiler-toolkit';
import { isPure, isStmt, metaOf, stmtsOf, treeOf, type LocalInfo, type TypedBlock, type TypedFn, type TypedModule, type TypedValue } from '../ir.ts';
import { liveness } from './analyses.ts';
import { modulePass, type TypedPass } from './pass.ts';

export interface InlineParams {
  /** a callee this small is inlined at every call site */
  maxSize: number;
  /** a callee with one call site in the program is inlined when it is at most this large */
  maxSingle: number;
  /** no caller grows past this many statements */
  maxCaller: number;
}
export const INLINE_DEFAULTS: Readonly<InlineParams> = Object.freeze({ maxSize: 16, maxSingle: 200, maxCaller: 3000 });

const sizeOf = (f: TypedFn) => (f.blocks as TypedBlock[]).reduce((n, b) => n + stmtsOf(b).length, 0);
const hasResults = (f: TypedFn) => !!metaOf(f).sig.results;

/** the call at the root of a `set`, `eval` or `ret`, or null */
export function callOf(s: TypedValue): TypedValue | null {
  if (s.kind !== 'set' && s.kind !== 'eval' && s.kind !== 'ret') return null;
  const v = s.args[0] as TypedValue | undefined;
  return v && v.kind === 'call' ? v : null;
}
const has = (s: TypedValue, kind: string) => s.args.some(t => !isStmt(t as TypedValue) && treeOf(t as TypedValue).some(v => v.kind === kind));
const readsResult = (s: TypedValue) => has(s, 'result');
const isRecordCall = (s: TypedValue, mod: TypedModule) => {
  const c = callOf(s);
  if (!c || s.kind !== 'eval') return false;
  const g = mod.fn(c.attrs.callee) as TypedFn | undefined;
  return !!g && hasResults(g);
};

/** whether every leaf read in `f` follows a record call in its own block, with no other call between */
function leavesStayPut(f: TypedFn): boolean {
  const mod = f.module as TypedModule;
  for (const b of f.blocks as TypedBlock[]) {
    let open = false;
    for (const s of stmtsOf(b)) {
      if (readsResult(s) && !open) return false;
      if (callOf(s)) open = isRecordCall(s, mod);
      else if (has(s, 'call')) open = false;
    }
  }
  return true;
}

/** the functions in a cycle of the call graph (direct recursion included) */
function cyclic(mod: TypedModule): Set<string> {
  const names = mod.fns.map(f => f.name);
  const callees = new Map<string, string[]>();
  for (const f of mod.fns) {
    const cs = new Set<string>();
    for (const v of f.values()) if (v.kind === 'call' && mod.fn(v.attrs.callee)) cs.add(v.attrs.callee);
    callees.set(f.name, [...cs]);
  }
  const out = new Set<string>();
  for (const comp of tk.std.scc({ nodes: names, succ: (n: string) => callees.get(n) ?? [] }) as string[][])
    if (comp.length > 1 || callees.get(comp[0])!.includes(comp[0])) for (const n of comp) out.add(n);
  return out;
}

/** why a callee can never be inlined, or null */
function refuseCallee(g: TypedFn, cycles: Set<string>): string | null {
  if (cycles.has(g.name)) return 'in a call-graph cycle';
  if (metaOf(g).sig.arrayBytes) return 'has a frame array';
  if (!leavesStayPut(g)) return 'reads a record leaf away from its call';
  for (const b of g.blocks as TypedBlock[])
    for (const s of stmtsOf(b)) {
      if (s.kind === 'zero') return 'zeroes a frame array';
      if (s.kind === 'ret') {
        const t = !!s.args[0] && (s.args[0] as TypedValue).kind === 'tuple';
        if (hasResults(g) !== t) return 'returns a value that is not its declared result';
      }
      if (has(s, 'aaddr')) return 'addresses a frame array';
    }
  return null;
}

/** a fresh local of `f` (its name made unique among the locals), returning its index */
function newLocal(f: TypedFn, name: string, type: string, temp: string): number {
  const locals = metaOf(f).locals;
  let n = name,
    k = 1;
  while (locals.some(l => l.name === n)) n = `${name}.${k++}`;
  const info: LocalInfo = { name: n, type, param: false, mutable: true, temp, madeBy: 'inline' };
  locals.push(info);
  return locals.length - 1;
}

/** the position of the first value of a tree in its block */
const firstOf = (v: TypedValue): TypedValue => {
  const vs = (v.block as TypedBlock).values() as TypedValue[];
  const tree = new Set(treeOf(v));
  return vs.find(x => tree.has(x))!;
};

interface Site {
  f: TypedFn;
  B: TypedBlock;
  s: TypedValue;
  call: TypedValue;
  g: TypedFn;
}

/** replace the call of `site` by a copy of the callee's body (g is from the clone); returns the continuation, if any */
function inlineSite({ f, B, s, call, g }: Site): TypedBlock | null {
  const gm = metaOf(g);
  // 1. the callee's locals, and one local per leaf of a record result
  const local = gm.locals.map(l => newLocal(f, `${g.name}_${l.name}`, l.type, `inlined from ${g.name}`));
  const leaves =
    s.kind === 'eval' && gm.sig.results
      ? gm.sig.results.map((t, j) => newLocal(f, `${g.name}_r${j}`, t, `leaf ${j} of the inlined ${g.name}`))
      : null;

  // 2. the continuation: the values after the call's statement (their trees and statements, the terminator last)
  let C: TypedBlock | null = null;
  const vs = B.values() as TypedValue[];
  const after = vs.slice(vs.indexOf(s) + 1);
  if (s.kind !== 'ret') {
    C = f.addBlock(`${B.name}_after_${g.name}`, { after: B }) as TypedBlock;
    for (const v of after) v.moveTo(C as any);
  } else if (after.length) throw new Error('inline: values after a ret');

  // 3. enter: the arguments into the parameters (each set right after its argument's tree), the locals read before
  //    written to 0, then a jump to the copy of the callee's entry
  const args = call.args as TypedValue[];
  args.forEach((a, i) => {
    const at = i + 1 < args.length ? firstOf(args[i + 1]) : call;
    (f.builder(at as any) as any).set(a, { local: local[i] });
  });
  const live = (g.get(liveness as any) as any).in(g.entry) as ReadonlySet<number>;
  const b = f.builder(call as any) as any;
  for (const i of [...live].sort((x, y) => x - y)) {
    if (gm.locals[i].param) continue;
    b.set(gm.locals[i].type === 'f32' ? b.fconst({ bits: 0 }) : b.const({ value: 0 }), { local: local[i] });
  }
  f.eraseAll([s, call] as any);

  // 4. copy the blocks, renaming locals and blocks; they follow B in the callee's order, then comes C
  const blockMap = new Map<TypedBlock, TypedBlock>();
  let prev: TypedBlock = B;
  for (const gb of g.blocks as TypedBlock[]) {
    const nb = (C ? f.addBlock(`${g.name}_${gb.name}`, { before: C }) : f.addBlock(`${g.name}_${gb.name}`, { after: prev })) as TypedBlock;
    blockMap.set(gb, nb);
    prev = nb;
  }
  (f.builder(B as any) as any).jump(blockMap.get(g.entry as TypedBlock)!.to());
  for (const gb of g.blocks as TypedBlock[]) {
    const nb = f.builder(blockMap.get(gb)! as any) as any;
    const map = new Map<TypedValue, TypedValue>();
    const m = (x: TypedValue) => {
      const y = map.get(x);
      if (!y) throw new Error(`inline: ${g.name}: ${x.ref} is used before it is copied`);
      return y;
    };
    const to = (t: TypedBlock) => blockMap.get(t)!.to();
    for (const v of gb.values() as TypedValue[]) {
      const k = v.kind;
      if (k === 'param' || k === 'arg') continue;
      if (!isStmt(v)) {
        const attrs = k === 'get' ? { local: local[v.attrs.local] } : { ...v.attrs };
        map.set(v, nb[k](...(v.args as TypedValue[]).map(m), attrs));
        continue;
      }
      switch (k) {
        case 'set':
          nb.set(m(v.args[0] as TypedValue), { local: local[v.attrs.local] });
          break;
        case 'store':
          nb.store(m(v.args[0] as TypedValue), m(v.args[1] as TypedValue), { width: v.attrs.width, offset: v.attrs.offset });
          break;
        case 'eval':
          nb.eval(m(v.args[0] as TypedValue));
          break;
        case 'jump':
          nb.jump(to(v.targets![0] as TypedBlock));
          break;
        case 'br':
          nb.br(m(v.args[0] as TypedValue), to(v.targets![0] as TypedBlock), to(v.targets![1] as TypedBlock));
          break;
        case 'trap':
          nb.trap();
          break;
        case 'ret': {
          const e = v.args[0] as TypedValue | undefined;
          if (s.kind === 'ret') {
            if (e) nb.ret(m(e));
            else nb.ret();
            break;
          }
          if (e) {
            const x = m(e);
            if (leaves) {
              // set r_j = e_j, each leaf in order; the tuple itself is not needed
              (x.args as TypedValue[]).forEach((a, j) => {
                const at = j + 1 < x.args.length ? firstOf(x.args[j + 1] as TypedValue) : x;
                (f.builder(at as any) as any).set(a, { local: leaves[j] });
              });
              x.erase();
            } else if (s.kind === 'set') nb.set(x, { local: s.attrs.local });
            else if (!isPure(x)) nb.eval(x);
            else f.eraseAll(treeOf(x) as any);
          }
          nb.jump(C!.to());
          break;
        }
        default:
          throw new Error(`inline: ${g.name} has a statement "${k}"`);
      }
    }
  }

  // 5. the caller's reads of this call's record leaves read the new locals, up to the next record call
  if (leaves && C) {
    const mod = f.module as TypedModule;
    for (const st of stmtsOf(C)) {
      for (const t of st.args as TypedValue[])
        if (!isStmt(t))
          for (const v of treeOf(t)) if (v.kind === 'result') v.replaceWith((bb: any) => bb.get({ local: leaves[v.attrs.leaf] }));
      if (isRecordCall(st, mod)) break;
    }
  }
  return C;
}

/** inline the sites of one caller that the limits and the rules allow, in block and statement order */
function inlineCaller(f: TypedFn, src: TypedModule, ok: (g: string) => boolean, sites: ReadonlyMap<string, number>, limits: InlineParams): number {
  if (!leavesStayPut(f)) return 0;
  const mod = f.module as TypedModule;
  let size = sizeOf(f),
    done = 0;
  const work = (f.blocks as TypedBlock[]).slice();
  while (work.length) {
    const B = work.shift()!;
    const ss = stmtsOf(B);
    for (let k = 0; k < ss.length; k++) {
      const s = ss[k];
      const call = callOf(s);
      if (!call) continue;
      const name = call.attrs.callee as string;
      if (name === f.name || !ok(name)) continue;
      const g = src.fn(name) as TypedFn;
      const multi = hasResults(g);
      if (multi !== (s.kind === 'eval')) continue;
      const n = sizeOf(g);
      if (!(n <= limits.maxSize || (sites.get(name) === 1 && n <= limits.maxSingle))) continue;
      if (size + n > limits.maxCaller) continue;
      if (metaOf(g).locals.filter(l => l.param).length !== call.args.length) continue;
      // the result-leaf rule: reads after a call that is not a record call belong to an earlier call
      if (!multi) {
        let blocked = false;
        for (const t of ss.slice(k + 1)) {
          if (readsResult(t)) blocked = true;
          if (blocked || isRecordCall(t, mod)) break;
        }
        if (blocked) continue;
      }
      const C = inlineSite({ f, B, s, call, g });
      size += n;
      done++;
      if (C) work.unshift(C); // the continuation holds the rest of B, which may have more calls
      break;
    }
  }
  return done;
}

export function makeInline(params: Partial<InlineParams> = {}): TypedPass {
  const limits = { ...INLINE_DEFAULTS, ...params };
  return modulePass('inline', 'inlining: a call at the root of a statement is replaced by a copy of the callee', mod => {
    const src = mod.clone() as TypedModule;
    const cycles = cyclic(src);
    const sites = new Map<string, number>();
    for (const f of src.fns) for (const v of f.values()) if (v.kind === 'call') sites.set(v.attrs.callee, (sites.get(v.attrs.callee) ?? 0) + 1);
    const refused = new Map<string, string | null>();
    const ok = (name: string) => {
      const g = src.fn(name) as TypedFn | undefined;
      if (!g) return false;
      if (!refused.has(name)) refused.set(name, refuseCallee(g, cycles));
      return refused.get(name) === null;
    };
    let changed = false;
    for (const f of mod.fns as TypedFn[]) if (inlineCaller(f, src, ok, sites, limits)) changed = true;
    return changed;
  });
}
