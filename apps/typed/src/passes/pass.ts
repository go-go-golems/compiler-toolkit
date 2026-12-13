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

import type { Pass, RuleSet } from '@go-go-golems/compiler-toolkit';

export type TypedPass = Pass;

/** Each function's parent is the module for this invocation. Pass definitions
 * never keep the current module or a changed flag between runs. */
export function fnPass<A extends Record<string, any> = {}>(
  name: string,
  about: string,
  body: (f: TypedFn, mod: TypedModule, analyses: A) => boolean,
  needs?: { [K in keyof A]: unknown },
): TypedPass {
  const p = tk.pass(name).doc({ summary: about });
  if (needs) p.needs(needs as Record<string, any>);
  return p.run((f, analyses) => body(f as TypedFn, f.module as TypedModule, analyses as A));
}

export function modulePass(name: string, about: string, body: (mod: TypedModule) => boolean): TypedPass {
  return tk.pass(name).doc({ summary: about }).module(m => body(m as TypedModule));
}

/** The sweep is part of the Typed rewrite's contract. */
export function rulesPass(name: string, about: string, ...sets: RuleSet[]): TypedPass {
  const rewrite = tk.pass(name + '.rules').rules(...sets);
  return tk.pass(name).doc({ summary: about }).module(m => {
    m.apply(rewrite);
    for (const f of m.fns) sweep(f as TypedFn);
  });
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
