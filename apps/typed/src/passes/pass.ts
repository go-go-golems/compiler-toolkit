// pass.ts — how a Typed optimization is written: a toolkit pass (tk.pass) with a name, a description and a body that
// says whether it changed the program. `fnPass` runs a body on each function (`.run`), `modulePass` once on the module
// (`.module`: inlining, specialization, dead-function elimination), `rulesPass` drives tk.rules sets and sweeps the
// trees the rewrites left (tk.std.dce on values that are not statements).
//
// The invariants every pass keeps (`checkTrees` checks them): a value that is not a statement has exactly one use,
// in its own block, after it; a block's values are statement trees (operands first) each followed by its statement,
// and a terminator last.

import { tk } from '@go-go-golems/compiler-toolkit';
import { isStmt, sweep, type TypedFn, type TypedModule, type TypedValue } from '../ir.ts';

export interface TypedPass {
  readonly name: string;
  readonly about: string;
  /** run the pass on `mod` (in place); whether it changed anything */
  apply(mod: TypedModule): boolean;
}

const revision = (mod: TypedModule) => mod.fns.reduce((n, f) => n + f.revision, 0) + mod.fns.length * 1e9;

export function fnPass(name: string, about: string, body: (f: TypedFn, mod: TypedModule) => boolean): TypedPass {
  let mod!: TypedModule;
  let changed = false;
  const p = tk
    .pass(name)
    .about(about)
    .run((f: any) => {
      if (body(f as TypedFn, mod)) changed = true;
    });
  return {
    name,
    about,
    apply(m) {
      mod = m;
      changed = false;
      m.apply(p as any);
      return changed;
    },
  };
}

export function modulePass(name: string, about: string, body: (mod: TypedModule) => boolean): TypedPass {
  let changed = false;
  const p = tk
    .pass(name)
    .about(about)
    .module((m: any) => {
      changed = body(m as TypedModule);
    });
  return {
    name,
    about,
    apply(m) {
      changed = false;
      m.apply(p as any);
      return changed;
    },
  };
}

/** a pass of rewrite rules (tk.rules sets), driven until none fires, then the replaced trees swept */
export function rulesPass(name: string, about: string, ...sets: unknown[]): TypedPass {
  const p = (tk.pass(name).about(about) as any).rules(...sets);
  return {
    name,
    about,
    apply(m) {
      const before = revision(m);
      m.apply(p);
      for (const f of m.fns) sweep(f as TypedFn);
      return revision(m) !== before;
    },
  };
}

/** the tree invariants: a list of problems (empty when they hold) */
export function checkTrees(mod: TypedModule): string[] {
  const out: string[] = [];
  for (const f of mod.fns) {
    for (const b of f.blocks) {
      const vs = b.values() as TypedValue[];
      vs.forEach((v, i) => {
        if (v.kind === 'param' || v.kind === 'arg') return;
        if (isStmt(v)) {
          if (['jump', 'br', 'ret', 'trap'].includes(v.kind) !== (i === vs.length - 1))
            out.push(`${f.name}/${b.name}: ${v.ref} (${v.kind}) is ${i === vs.length - 1 ? 'last but not a terminator' : 'a terminator before the end'}`);
          return;
        }
        if (v.uses.length !== 1) out.push(`${f.name}/${b.name}: ${v.ref} (${v.kind}) has ${v.uses.length} uses`);
        else {
          const u = v.uses[0] as TypedValue;
          if (u.block !== b || vs.indexOf(u) < i) out.push(`${f.name}/${b.name}: ${v.ref} (${v.kind}) is used by ${u.ref} before it or elsewhere`);
        }
      });
    }
  }
  return out;
}
