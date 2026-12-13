// std/asm.ts — assembly text from a machine IR's templates ({d} the value's register, {0} {1} its arguments', {t0}
// {t1} its branch targets, {name} an attribute). Every line keeps the value it came from, so a line can be traced.

import { TkError, print } from '../diag.ts';
import { traceOf, trace } from '../value.ts';
import type { Module } from '../function.ts';
import type { Value } from '../value.ts';
import type { Trace } from '../types.ts';

/** a value of a machine IR (tk.frag.machine gives it .reg) */
type MValue = Value<any> & { readonly reg: string };

function fill(t: string, v: MValue): string {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (k === 'd') return v.reg;
    if (/^\d+$/.test(k)) return (v.arg(Number(k)) as MValue).reg;
    if (/^t\d+$/.test(k)) return `.${v.targets![Number(k.slice(1))].name}`;
    if (k in v.attrs) return String(v.attrs[k]);
    throw new TkError(
      `asm template '${t}' of ${v.kind}: no {${k}} (it has {d}, {0}…, {t0}…, and the attrs ${Object.keys(v.attrs).join(', ') || 'none'})`,
    );
  });
}

/** one line of an assembly listing, with the value it came from */
export interface AsmLine {
  text: string;
  value: Value<any> | null;
}
/** an assembly listing */
export interface Asm {
  lines: AsmLine[];
  /** line n (1-based) with its value; .trace() follows it back to the source */
  line(n: number): AsmLine & { trace(): Trace };
  /** the 1-based number of the first line that matches, 0 if none */
  find(re: RegExp): number;
  toString(): string;
  print(): Asm;
}

export function asm(mod: Module<any>): Asm {
  if (!mod.ir.machine) throw new TypeError(`asm(…) needs a machine IR (.use(tk.frag.machine)); ${mod.ir.name} is not one`);
  const lines: AsmLine[] = [];
  for (const f of mod.fns) {
    lines.push({ text: `${f.name}:`, value: null });
    for (const b of f.blocks) {
      lines.push({ text: `.${b.name}:`, value: null });
      for (const v of b.values() as MValue[]) {
        if (v.kind === 'phi') {
          lines.push({
            text: `  # ${v.reg} = phi ${v.args.map((a, i) => `${v.incomingBlocks![i].name}: ${(a as MValue).reg}`).join(', ')}`,
            value: v,
          });
          continue;
        }
        const tpl = v.spec.asm ?? v.ir.machine!.asm[v.kind];
        if (tpl === undefined) throw new TkError(`${v.ir.name} op '${v.kind}' has no asm template: give it { asm: '…' }`);
        for (const t of ([] as string[]).concat(tpl)) lines.push({ text: `  ${fill(t, v)}`, value: v });
      }
    }
  }
  const text = lines.map(l => l.text).join('\n');
  return {
    lines,
    line(n) {
      const l = lines[n - 1];
      if (!l) throw new RangeError(`asm has ${lines.length} lines: line(${n}) does not exist`);
      return {
        ...l,
        trace: () =>
          traceOf([
            { ir: 'asm', text: `${String(n).padStart(3)}  ${l.text.trim()}`, how: '' },
            ...(l.value ? trace(l.value).rows : []),
          ]),
      };
    },
    find: re => lines.findIndex(l => re.test(l.text)) + 1,
    toString: () => text,
    print() {
      print(text);
      return this;
    },
  };
}
