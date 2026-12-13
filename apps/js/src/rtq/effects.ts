import { RtqError } from './ast.ts';
import type { Checker } from './check.ts';

/** the throws effect, to a fixed point over the calls */
export function effects(checker: Checker): void {
  const throws = checker.out.throws;
  for (const c of checker.out.callables.values()) if (c.kind === 'extern' && (c.transitioning || checker.catalog.externs.get(c.name)?.throws)) throws.add(c.name);
  for (let changed = true; changed; ) {
    changed = false;
    for (const [caller, callees] of checker.calls)
      if (!throws.has(caller) && [...callees].some(x => throws.has(x))) {
        throws.add(caller);
        changed = true;
      }
  }
}

/** a macro is copied into its callers: a cycle of macro calls would never end */
export function recursion(checker: Checker): void {
  const state = new Map<string, 'open' | 'done'>();
  const visit = (name: string, path: string[]): void => {
    if (state.get(name) === 'done') return;
    state.set(name, 'open');
    for (const [callee, pos] of checker.macroCalls.get(name) ?? []) {
      if (state.get(callee) === 'open') {
        const cycle = [...path.slice(path.indexOf(callee)), name, callee];
        throw new RtqError(pos, `${callee} calls itself (${cycle.join(' → ')}): a macro is copied into each caller, so it cannot recurse (make one of them a builtin)`);
      }
      visit(callee, [...path, name]);
    }
    state.set(name, 'done');
  };
  for (const name of checker.macroCalls.keys()) visit(name, []);
}
