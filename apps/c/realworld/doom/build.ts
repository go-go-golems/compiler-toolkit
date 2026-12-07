// build.ts — the playable Doom (CTK-019): doomgeneric's sources as the manifest lists them (program `doom`), with our
// playable platform layer (doomgeneric_ctk.c, the ctk_dg imports) in place of the headless one, compiled by ctk-c
// with the manifest's flags, then written for the hosts that ask for it:
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/build.ts [--out DIR] [wasm] [native] [rv32]
//
//   doom.mid    always: the program in mid (midfile.ts)
//   wasm        doom.wasm, for a browser (web/) and V8
//   native      doom.so, apps/wasm's x86-64 backend, for ctkc-doom (native/)
//   rv32        doom.rv32.bin and doom.rv32.json, apps/wasm's RV32 backend, for the PicoCalc
// DIR defaults to apps/c/out/doom. The sources are fetched by the harness (realworld.ts fetch doom).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadProject, programs, REALWORLD } from '../manifest.ts';
import { fetchProject } from '../fetch.ts';
import { buildCtkc } from '../build.ts';
import { readProgram } from '../../src/midfile.ts';
import { wasmBinary } from '../../src/index.ts';
import { compileNative } from '../../src/native.ts';
import type { MidProgram } from '../../src/lower.ts';

export const DEFAULT_OUT = join(REALWORLD, '..', 'out', 'doom');

export interface DoomBuild {
  mid: string;
  wasm?: string;
  so?: string;
}

/** build the playable Doom into `out`; `targets` from 'wasm', 'native', 'rv32' */
export async function buildDoom(out: string = DEFAULT_OUT, targets: string[] = ['wasm'], log: (s: string) => void = s => process.stderr.write(s + '\n')): Promise<DoomBuild> {
  mkdirSync(out, { recursive: true });
  const p = loadProject('doom');
  for (const l of fetchProject(p, { offline: false }).log) log(`doom: ${l}`);
  const base = programs(p.m).find(x => x.name === 'doom');
  if (!base) throw new Error('doom/manifest.json has no program doom');
  const prog = { ...base, name: 'doom-play', sources: base.sources.map(s => (s === 'ours:doomgeneric_ctk_headless.c' ? 'ours:doomgeneric_ctk.c' : s)) };
  if (!prog.sources.includes('ours:doomgeneric_ctk.c')) throw new Error('doom/manifest.json: the program doom has no ours:doomgeneric_ctk_headless.c to replace');
  const mid = join(out, 'doom.mid');
  const r = buildCtkc(p, prog, mid);
  if (!r.ok) throw new Error(`ctk-c: ${r.class}: ${r.error}`);
  log(`doom: ctk-c ${r.lines} lines in ${Math.round(r.ms)} ms -> ${mid}`);
  const res: DoomBuild = { mid };
  const program = (): MidProgram => readProgram(mid);
  if (targets.includes('wasm')) {
    const t0 = performance.now();
    res.wasm = join(out, 'doom.wasm');
    const bytes = wasmBinary(program());
    writeFileSync(res.wasm, bytes);
    log(`doom: ${res.wasm}, ${bytes.length} bytes, ${Math.round(performance.now() - t0)} ms`);
  }
  if (targets.includes('native')) {
    const t0 = performance.now();
    res.so = join(out, 'doom.so');
    compileNative(program(), res.so);
    log(`doom: ${res.so}, ${Math.round(performance.now() - t0)} ms`);
  }
  if (targets.includes('rv32')) throw new Error('rv32: not yet (D5)');
  return res;
}

if (process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const outAt = argv.indexOf('--out');
  const out = outAt >= 0 ? resolve(argv[outAt + 1]) : DEFAULT_OUT;
  const targets = argv.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
  await buildDoom(out, targets.length ? targets : ['wasm']);
}
