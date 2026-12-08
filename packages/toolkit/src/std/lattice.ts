// std/lattice.ts — lattices to spread into a dataflow problem.

/** sets under union: bottom is the empty set */
export const sets = {
  bottom: (): Set<any> => new Set(),
  join: (a: Set<any>, b: Set<any>): Set<any> => {
    const u = new Set(a);
    for (const x of b) u.add(x);
    return u;
  },
  equal: (a: Set<any>, b: Set<any>): boolean => a.size === b.size && [...a].every(x => b.has(x)),
};

/** a flat lattice of constants: undefined (nothing yet) < a value < TOP (not a constant) */
export const TOP: unique symbol = Symbol('top');
export const constants = {
  bottom: (): Map<any, any> => new Map(),
  join: (a: Map<any, any>, b: Map<any, any>): Map<any, any> => {
    const m = new Map(a);
    for (const [k, v] of b) m.set(k, !m.has(k) || m.get(k) === v ? v : TOP);
    return m;
  },
  equal: (a: Map<any, any>, b: Map<any, any>): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v),
};
