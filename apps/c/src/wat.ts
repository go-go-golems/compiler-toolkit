// wat.ts — a module as text, in the folded-free style of the text format (one instruction per line, indented by block
// depth), for reading (--wat) and, with each instruction's C position beside it, for following code back to its
// source (--trace). Not meant to be parsed back.

import type { WasmModule } from '@go-go-golems/ctk-mid';
import { instrText } from '@go-go-golems/ctk-wasm';
import type { EmittedFunc } from '@go-go-golems/ctk-wasm';

export function funcText(m: WasmModule, index: number, f: EmittedFunc, trace: boolean): string {
  const nImp = m.imports.length;
  const code = m.codes[index - nImp];
  const t = m.types[code.type];
  const out: string[] = [];
  out.push(
    `(func $${f.name} (;${index};) ${t.params.map((p, k) => `(param $${k} ${p})`).join(' ')}${t.results.length ? ` (result ${t.results.join(' ')})` : ''}`,
  );
  if (code.locals.length) out.push(`  (local ${code.locals.join(' ')})`);
  let depth = 1;
  let lastLoc = '';
  f.body.forEach((ins, k) => {
    if (ins.op === 'end' || ins.op === 'else') depth--;
    let line = '  '.repeat(depth) + instrText(ins);
    if (trace) {
      const l = f.locs[k];
      const where = l ? `${l.where}${l.text ? '  ' + l.text : ''}` : '';
      if (where && where !== lastLoc) line = line.padEnd(48) + ' ;; ' + where;
      if (where) lastLoc = where;
    }
    out.push(line);
    if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'else') depth++;
  });
  out.push(')');
  return out.join('\n');
}

export function moduleText(m: WasmModule, funcs: EmittedFunc[], trace = false): string {
  const out: string[] = ['(module'];
  m.types.forEach((t, i) => out.push(`  (type (;${i};) (func (param ${t.params.join(' ')}) (result ${t.results.join(' ')})))`));
  m.imports.forEach(im => out.push(`  (import "${im.module}" "${im.name}" (func (type ${(im.desc as { type: number }).type})))`));
  for (const t of m.tables) out.push(`  (table ${t.limits.min} ${t.limits.max ?? ''} funcref)`);
  for (const mm of m.mems) out.push(`  (memory ${mm.limits.min})`);
  m.globals.forEach((g, i) => out.push(`  (global (;${i};) ${g.type.mutable ? `(mut ${g.type.type})` : g.type.type} (${g.init.map(instrText).join(' ')}))`));
  for (const e of m.exports) out.push(`  (export "${e.name}" (${e.kind} ${e.index}))`);
  for (const e of m.elems) out.push(`  (elem (${e.offset!.map(instrText).join(' ')}) func ${e.init.map(x => x[0].x).join(' ')})`);
  for (const d of m.datas) out.push(`  (data (${d.offset!.map(instrText).join(' ')}) "${[...d.bytes].map(b => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : '\\' + b.toString(16).padStart(2, '0'))).join('')}")`);
  funcs.forEach((f, k) => out.push(funcText(m, m.imports.length + k, f, trace).replace(/^/gm, '  ')));
  out.push(')');
  return out.join('\n');
}
