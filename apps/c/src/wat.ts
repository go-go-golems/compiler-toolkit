// wat.ts — a module as text, in the folded-free style of the text format (one instruction per line, indented by block
// depth), for reading (--wat) and, with each instruction's C position beside it, for following code back to its
// source (--trace). Not meant to be parsed back.

import type { Instr, WasmModule } from '@go-go-golems/ctk-wasm';
import type { EmittedFunc } from './emit.ts';

const f32 = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0];
const f64 = (bits: bigint) => new Float64Array(new BigUint64Array([bits]).buffer)[0];

export function instrText(i: Instr): string {
  const parts = [i.op];
  if (i.bt !== undefined && i.bt !== null) parts.push(typeof i.bt === 'number' ? `(type ${i.bt})` : `(result ${i.bt})`);
  if (i.op === 'br_table') parts.push(...i.labels!.map(String), String(i.x));
  else if (i.op === 'call_indirect') parts.push(`(type ${i.x})`);
  else if (i.x !== undefined) parts.push(String(i.x));
  if (i.offset) parts.push(`offset=${i.offset}`);
  if (i.align !== undefined && i.op.includes('load') || i.op.includes('store')) parts.push(`align=${1 << (i.align ?? 0)}`);
  if (i.value !== undefined) {
    if (i.op === 'f32.const') parts.push(String(f32(i.value as number)));
    else if (i.op === 'f64.const') parts.push(String(f64(i.value as bigint)));
    else parts.push(String(i.value));
  }
  return parts.join(' ');
}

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
