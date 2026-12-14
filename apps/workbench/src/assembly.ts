import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { CodeLine } from '@go-go-golems/ctk-workbench';
import { identify } from '@go-go-golems/ctk-workbench/trace';

/** Dense line numbers refer to final assembly, including directives and labels.
 * Record only the IR identity. Unattributed frame and runtime lines stay unlinked. */
export function instructionOrigins(names: readonly string[]) {
  const traced = new Set(names);
  const code: Record<number, CodeLine> = Object.create(null);
  const onInstruction = (line: number, v: AnyValue) => {
    if (traced.has(v.fn.name)) code[line] = { values: [identify(v).id] };
  };
  return { code, onInstruction };
}

/** Symbol names follow module function indices, including imports. */
export function assemblyIndex(text: string, names: string[]): Record<string, number> {
  const index: Record<string, number> = Object.create(null);
  const lines = text.split('\n');
  const sym = new Map<string, string>();
  names.forEach((n, i) => {
    sym.set(`__ctkw_f${i}:`, n);
    sym.set(`f${i}:`, n);
    sym.set(`${n}:`, n);
  });
  lines.forEach((l, k) => {
    const n = sym.get(l.trim());
    if (n && index[n] === undefined) index[n] = k;
  });
  return index;
}
