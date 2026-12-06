// 65-frames.ts — the machine stack frames of wasm modules on apps/wasm's two backends, the largest first: RV32
// (compileRv32Image as apps/c's rv32emu engine runs it, every optimization on; the frame size from its emitter) and
// x86-64 (compileWasm as the native engine runs it; the frame read from the prologue it emits: the return address, the
// pushed registers and `sub rsp, N`). Names come from the module's name section. A JavaScript call in QuickJS nests
// JS_CallInternal once per level, so its frame is most of what a level of recursion costs on the machine stack (the
// RV32 emulator's 1 MiB, the P4's 256 KiB, x86-64's 8 MiB main thread), apart from the shadow stack that QuickJS's
// own check measures. CTK-011 rung 8 (quickjs): the measured target for the backends' stack-slot work.
//   node --conditions=ctk-source --stack-size=4000 scripts/65-frames.ts [--top N] [--json OUT] [--name SUBSTR]… LABEL=MODULE.wasm…
import { readFileSync, writeFileSync } from 'node:fs';
import { compileWasm, decode } from '@go-go-golems/ctk-wasm';
import { compileRv32Image } from '@go-go-golems/ctk-wasm/rv32';

const args = process.argv.slice(2);
let top = 20;
let jsonOut = '';
const want: string[] = [];
const mods: [string, string][] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--top') top = Number(args[++i]);
  else if (a === '--json') jsonOut = args[++i];
  else if (a === '--name') want.push(args[++i]);
  else if (a.includes('=')) mods.push(a.split('=', 2) as [string, string]);
  else throw new Error(`usage: 65-frames.ts [--top N] [--json OUT] [--name SUBSTR]… LABEL=MODULE.wasm…`);
}

interface Frame { index: number; name: string; bytes: number }

/** x86-64: the frame of each `__ctkw_fN:` from the prologue that follows it */
function x64Frames(asm: string, nameOf: (i: number) => string): Frame[] {
  const lines = asm.split('\n');
  const out: Frame[] = [];
  for (let k = 0; k < lines.length; k++) {
    const m = /^__ctkw_f(\d+):$/.exec(lines[k]);
    if (!m) continue;
    let pushes = 0, sub = 0, j = k + 1;
    for (; j < lines.length && /^\s+push /.test(lines[j]); j++) pushes++;
    const s = /^\s+sub rsp, (\d+)$/.exec(lines[j] ?? '');
    if (s) sub = Number(s[1]);
    const index = Number(m[1]);
    out.push({ index, name: nameOf(index), bytes: 8 + 8 * pushes + sub });
  }
  return out;
}

const result: Record<string, Record<string, { functions: number; meanBytes: number; top: Frame[]; named: Frame[] }>> = {};
for (const [label, path] of mods) {
  const bytes = readFileSync(path);
  const m = decode(bytes);
  const nIF = m.imports.filter(i => i.desc.kind === 'func').length;
  const nameOf = (i: number) => m.names.get(i) ?? `f${i}`;
  const rv = compileRv32Image(bytes).stats.map((s, j) => ({ index: nIF + j, name: nameOf(nIF + j), bytes: s.frame }));
  const x64 = x64Frames(compileWasm(bytes).asm, nameOf);
  result[label] = {};
  for (const [backend, frames] of [['rv32', rv], ['x86-64', x64]] as const) {
    const sorted = [...frames].sort((a, b) => b.bytes - a.bytes);
    result[label][backend] = {
      functions: frames.length,
      meanBytes: Math.round(frames.reduce((a, f) => a + f.bytes, 0) / frames.length),
      top: sorted.slice(0, top),
      named: frames.filter(f => want.some(w => f.name === w)),
    };
  }
}

// Markdown: per backend, the top N of every module side by side
for (const backend of ['rv32', 'x86-64']) {
  const labels = Object.keys(result);
  console.log(`\n### ${backend}: the ${top} largest frames (bytes)\n`);
  console.log(`| # | ${labels.map(l => `${l} | bytes`).join(' | ')} |`);
  console.log(`|---|${labels.map(() => '---|---:').join('|')}|`);
  for (let r = 0; r < top; r++) console.log(`| ${r + 1} | ${labels.map(l => { const f = result[l][backend].top[r]; return f ? `${f.name} | ${f.bytes}` : ' | '; }).join(' | ')} |`);
  console.log(`\n${labels.map(l => `${l}: ${result[l][backend].functions} functions, mean frame ${result[l][backend].meanBytes} B`).join('; ')}`);
  for (const w of want) console.log(`${w}: ${labels.map(l => `${l} ${result[l][backend].named.filter(f => f.name === w).map(f => f.bytes).join('/') || '-'} B`).join(', ')}`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(result, null, 1) + '\n');
