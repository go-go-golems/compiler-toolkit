import type { FunctionProfile, Kind, MapPath, Profile, Receiver, SlotFeedback } from './profile.ts';

/** A deliberately wrong profile (CTK-JS-014's tests of guarded code): p with every slot that has operand or result kinds
 * saying it saw only `kinds`, and ran (a count of at least one), and every function hot. With ['smi'] every value a
 * profile can narrow becomes an int32, with ['heapnumber'] a double; with `seed`, each slot takes smi, heapnumber,
 * both, or its own kinds, chosen by the seed. The guards then fail wherever the run disagrees, and each bailout must
 * keep node's output. */
export function adversarialProfile(p: Profile, kinds: Kind[] | { seed: number }): Profile {
  let h = Array.isArray(kinds) ? 0 : kinds.seed >>> 0;
  const pick = (own: Kind[] | undefined): Kind[] | undefined => {
    if (Array.isArray(kinds)) return kinds;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) + 0x9e3779b9;
    h >>>= 0;
    const choices: (Kind[] | undefined)[] = [['smi'], ['heapnumber'], ['smi', 'heapnumber'], own];
    return choices[h % 4];
  };
  const slot = (s: SlotFeedback): SlotFeedback => {
    if (!s.operands && !s.results) return s;
    const out: SlotFeedback = { ...s, count: Math.max(1, s.count) };
    if (s.operands) out.operands = pick(s.operands);
    if (s.results) out.results = pick(s.results);
    return out;
  };
  const functions: Record<string, FunctionProfile> = {};
  for (const [k, fp] of Object.entries(p.functions)) {
    const slots: Record<string, SlotFeedback> = {};
    for (const [n, s] of Object.entries(fp.slots)) slots[n] = slot(s);
    functions[k] = { ...fp, invocations: Math.max(fp.invocations, 1000), slots };
  }
  return { ...p, functions };
}

/** A profile whose receivers are wrong (CTK-JS-018 §5.6): each map's `made`, and each load's or store's receivers' maps,
 * holders and constants, changed by a seed (another map of the profile, `own` for a prototype holder and back, another
 * function of the profile as a constant). Compiled code then checks and splits accesses on maps the run does not have, and
 * each failed check must keep node's output. */
export function wrongMaps(p: Profile, seed: number): Profile {
  let h = seed >>> 0;
  const next = (n: number): number => {
    h = (Math.imul(h ^ (h >>> 16), 0x45d9f3b) + 0x9e3779b9) >>> 0;
    return n ? h % n : 0;
  };
  const ids = Object.keys(p.maps);
  const fns = Object.keys(p.functions);
  const mades = [...new Set(Object.values(p.maps).map(m => m.made).filter(x => x !== undefined))] as string[];
  const maps: Record<string, MapPath> = {};
  for (const [id, m] of Object.entries(p.maps)) {
    const c = next(3);
    const made = c === 0 ? undefined : c === 1 ? (mades[next(mades.length)] ?? 'literal:0') : m.made;
    const { made: _, ...rest } = m;
    maps[id] = made === undefined ? rest : { ...rest, made };
  }
  const receiver = (r: Receiver): Receiver => {
    if (r.map === undefined) return r;
    const out: Receiver = { ...r };
    if (next(2) && ids.length) out.map = ids[next(ids.length)]!;
    const c = next(4);
    if (c === 0) out.holder = r.holder === 'own' ? 'prototype' : 'own';
    if (c === 1 && fns.length) out.constant = { fn: fns[next(fns.length)]! };
    if (c === 2) delete out.constant;
    return out;
  };
  const functions: Record<string, FunctionProfile> = {};
  for (const [k, fp] of Object.entries(p.functions)) {
    const slots: Record<string, SlotFeedback> = {};
    for (const [n, s] of Object.entries(fp.slots)) slots[n] = s.receivers && (s.kind === 'load' || s.kind === 'store') ? { ...s, receivers: s.receivers.map(receiver) } : s;
    functions[k] = { ...fp, slots };
  }
  return { ...p, maps, functions };
}
