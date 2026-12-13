// Profile lookup used during compilation. Recording needs the host interpreter and Node proxy detection.
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from './ir.ts';
import type { FunctionProfile, Profile, SlotFeedback, SlotKind } from './profile.ts';

export const SLOT_KINDS: Record<string, SlotKind> = {
  lt: 'compare', gt: 'compare', le: 'compare', ge: 'compare', eq: 'compare', strict_eq: 'compare',
  inc: 'unary', dec: 'unary', neg: 'unary', bitnot: 'unary', to_numeric: 'unary', to_number: 'unary',
  to_boolean: 'test', typeof: 'test', not: 'test',
  call: 'call', call_spread: 'call', construct: 'construct', construct_spread: 'construct',
  get_named: 'load', set_named: 'store', define_own: 'define', get_keyed: 'keyed-load', set_keyed: 'keyed-store', define_own_keyed: 'keyed-store',
  global_get: 'global-load', global_set: 'global-store',
};
for (const op of ['add', 'sub', 'mul', 'div', 'mod', 'exp', 'bitor', 'bitxor', 'bitand', 'shl', 'sar', 'shr']) SLOT_KINDS[op] = 'binary';

// ---------------------------------------------------------------- reading a profile for a compile
/** a profile matched with a program's functions (§4.5: stale entries are reported, not used) */
export interface ProfileMatch {
  profile: Profile;
  /** each IR function's entry, by its apps/js name */
  of: Map<string, FunctionProfile>;
  /** the program's functions without an entry: never run in training, or changed since */
  unprofiled: string[];
  /** entries that match no function of the program: stale, or of another program */
  unused: string[];
}

/** Find each function's entry in a profile by its key (fn.meta.key, set by translate). */
export function matchProfile(module: ModuleOf<IgnIR>, profile: Profile): ProfileMatch {
  const of = new Map<string, FunctionProfile>();
  const used = new Set<string>();
  const unprofiled: string[] = [];
  for (const f of module.fns) {
    const key = (f.meta.key as string | undefined) ?? f.name;
    const fp = profile.functions[key];
    if (fp) {
      of.set(f.name, fp);
      used.add(key);
    } else unprofiled.push(f.name);
  }
  return { profile, of, unprofiled, unused: Object.keys(profile.functions).filter(k => !used.has(k)) };
}

/** the feedback a profile has for an ign value: by its slot, or for a test without one by its bytecode offset */
export function feedbackOf(fp: FunctionProfile | undefined, v: { kind: string; attrs: Record<string, unknown>; loc?: { where: string } | null }): SlotFeedback | undefined {
  if (!fp) return undefined;
  if (SLOT_KINDS[v.kind] === 'test') {
    const at = v.loc?.where.split('@').pop();
    const s = at === undefined ? undefined : fp.sites?.[at];
    return s?.op === v.kind ? s : undefined;
  }
  const slot = v.attrs['slot'];
  return typeof slot === 'number' && v.kind !== 'ctx_get' && v.kind !== 'ctx_set' ? fp.slots[String(slot)] : undefined;
}
