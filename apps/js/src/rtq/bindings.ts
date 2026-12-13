// Assemble JS-specific checking policy and lowering bindings once. The checker only sees declarations and effects.
import type { SourceFile } from './ast.ts';
import { checkWithCatalog } from './check.ts';
import type { Catalog } from './check.ts';
import { EXTERN_MACROS } from './externs.ts';
import { CLASS_MAPS } from './representation.ts';
import { lineage } from './types.ts';

const js = {
  externs: new Map(Object.entries(EXTERN_MACROS)),
  maps: new Map(Object.entries(CLASS_MAPS)),
  assignmentError(cls, field) {
    if (field === 'map' && !lineage(cls).some(k => k.name === 'JSReceiver'))
      return "a map is set by new, not assigned (a JSReceiver's excepted: its map transitions)";
  },
} satisfies Catalog;

export const check = (files: SourceFile[]) => checkWithCatalog(files, js);
export type CheckedRuntime = ReturnType<typeof check>;
