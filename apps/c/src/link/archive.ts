// archive.ts — a C library as a static archive. Its members (translation units) come with an index: the external
// symbols each one defines, and those it uses without defining. A program takes the members it needs as a static
// linker takes an archive's: start from the program's undefined symbols, take the first member that defines each one,
// add that member's own undefined symbols, until nothing more can be found. Then the program and the members it took
// are linked (link.ts) and lowered together, so that whole-program optimization still sees across the boundary.
//
// The rules are wasm-ld's (and any ELF linker's) for archives:
//   - a member is taken only for a symbol that is undefined so far; a definition in the program, strong or weak, or
//     in a member already taken, takes nothing;
//   - a weak reference (a declaration with `__attribute__((weak))` and no definition) takes nothing: it is null unless
//     something else brings a definition;
//   - of several members that define a name, the first in the archive's order is taken.
// A name that no member defines is left for the linker and the lowering to report (or to import: WASI's functions).
//
// Node-free: where the members come from, and how they are cached, is the caller's business (libc/library.ts).

import type { Sym, TExpr, TUnit } from '../sema/tast.ts';
import { walk } from '../lower/lower.ts';
import { wasiMainName } from './link.ts';

/** one member of the archive, as its index records it */
export interface MemberIndex {
  /** the member's source, for messages */
  name: string;
  /** the external symbols it defines, with whether the definition is weak */
  defs: [string, boolean][];
  /** the external symbols it uses and does not define (weak references and the host's functions left out) */
  refs: string[];
}

/** a C library linked with static-archive semantics */
export interface Library {
  /** the members, in the archive's order */
  index: MemberIndex[];
  /** member i after the front end (analyzed units are never modified by linking or lowering: the library keeps them) */
  member(i: number): { unit: TUnit; files: Map<string, string> };
  /** the members every program with `main` links whatever it uses: the start file */
  start: number[];
  /** the macros the program's own units are compiled with, besides __STDC_HOSTED__ */
  defines: Record<string, string>;
  /** the start file calls the program's `main` by WASI's names, `__main_void` or `__main_argc_argv` (link.ts) */
  wasiMain: boolean;
}

/** the symbols a unit defines and uses: what the archive's index records for a member, and what a program needs */
export function unitSymbols(unit: TUnit): { defs: [string, boolean][]; refs: string[] } {
  const defs: [string, boolean][] = [];
  const defined = new Set<string>();
  for (const s of [...unit.funcSyms, ...unit.globals])
    if (s.linkage === 'external' && s.defined && !defined.has(s.name)) {
      defined.add(s.name);
      defs.push([s.name, s.attrs.weak]);
    }
  const refs = new Set<string>();
  const use = (s: Sym) => {
    // (a host function, `import_module`, is no member's to define)
    if (s.linkage === 'external' && !defined.has(s.name) && !(s.attrs.weak && !s.defined) && !s.attrs.importModule) refs.add(s.name);
  };
  const visit = (e: TExpr) => {
    if (e.k === 'var') use(e.sym);
    if (e.k === 'cplx' && e.helper) use(e.helper);
    // a longjmp that finds no active setjmp ends at the entry point, which calls the library's __ctk_longjmp_lost
    if (e.k === 'builtin' && e.name === 'longjmp') refs.add('__ctk_longjmp_lost');
  };
  for (const f of unit.funcs) walk(f.body, visit);
  for (const s of unit.globals) if (s.init) walk(s.init, visit);
  return { defs, refs: [...refs] };
}

/**
 * The members a program needs, in the archive's order: those that define its undefined symbols, transitively, and
 * the start members when it has `main`.
 */
export function selectMembers(lib: Library, units: TUnit[], main: Sym | null): number[] {
  const definer = new Map<string, number>();
  lib.index.forEach((m, i) => {
    for (const [n] of m.defs) if (!definer.has(n)) definer.set(n, i);
  });
  const defined = new Set<string>();
  const taken = new Set<number>();
  const want: string[] = [];
  const take = (i: number) => {
    if (taken.has(i)) return;
    taken.add(i);
    for (const [n] of lib.index[i].defs) defined.add(n);
    want.push(...lib.index[i].refs);
  };
  for (const u of units) {
    const s = unitSymbols(u);
    for (const [n] of s.defs) defined.add(n);
    want.push(...s.refs);
  }
  if (main) {
    if (lib.wasiMain) defined.add(wasiMainName(main));
    for (const i of lib.start) take(i);
  }
  while (want.length) {
    const n = want.pop()!;
    if (defined.has(n)) continue;
    const i = definer.get(n);
    if (i !== undefined) take(i);
  }
  return [...taken].sort((a, b) => a - b);
}
