// build.ts — the playable Doom (CTK-019): doomgeneric's sources as the manifest lists them (program `doom`), with our
// playable platform layer (doomgeneric_ctk.c, the ctk_dg imports) in place of the headless one, compiled by ctk-c
// with the manifest's flags, then written for the hosts that ask for it:
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/build.ts [--out DIR] [wasm] [native] [rv32]
//
//   doom.mid    always: the program in mid (midfile.ts)
//   wasm        doom.wasm, for a browser (web/) and V8
//   native      doom.so, ctk-backend's x86-64 backend, and ctkc-doom: apps/wasm's native WASI host with native/ctk_dg_sdl.c
//               (SDL2: the one program here that links it); play.ts runs them
//   rv32        doom.rv32.bin and doom.rv32.json, ctk-backend's RV32 backend, for the PicoCalc
// DIR defaults to apps/c/out/doom. The sources are fetched by the harness (realworld.ts fetch doom).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRuntime, NATIVE_SRC } from '@go-go-golems/ctk-wasm/native';
import { loadProject, programs, REALWORLD } from '../manifest.ts';
import { fetchProject } from '../fetch.ts';
import { buildCtkc } from '../build.ts';
import { readProgram } from '../../src/run/midfile.ts';
import { wasmBinary } from '../../src/index.ts';
import { compileNative, NATIVE_OUT, WASI_HOST_SRC } from '@go-go-golems/ctk-wasm/run/native';
import type { MidProgram } from '@go-go-golems/ctk-wasm';

export const DEFAULT_OUT = join(REALWORLD, '..', 'out', 'doom');

export interface DoomBuild {
  mid: string;
  wasm?: string;
  so?: string;
  /** the SDL2 host (native) */
  host?: string;
}

const SDL_SRC = join(dirname(fileURLToPath(import.meta.url)), 'native', 'ctk_dg_sdl.c');

/** ctkc-doom in `dir` (with the runtime, libctkwasm.so), rebuilt when its sources change; needs SDL2's pkg-config */
export function buildSdlHost(dir: string = NATIVE_OUT): string {
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const out = join(dir, 'ctkc-doom');
  const ins = [WASI_HOST_SRC, SDL_SRC, join(NATIVE_SRC, 'runtime.h'), join(dir, 'libctkwasm.so')];
  if (existsSync(out) && ins.every(i => statSync(i).mtimeMs <= statSync(out).mtimeMs)) return out;
  const sdl = execFileSync('pkg-config', ['--cflags', '--libs', 'sdl2'], { encoding: 'utf8' }).trim().split(/\s+/);
  const tmp = `${out}.${process.pid}.tmp`;
  execFileSync(process.env['CC'] || 'cc', ['-O2', '-g', '-Wall', `-I${NATIVE_SRC}`, '-o', tmp, WASI_HOST_SRC, SDL_SRC, ...sdl, `-L${dir}`, '-lctkwasm', '-ldl', `-Wl,-rpath,${dir}`], { stdio: 'inherit' });
  renameSync(tmp, out);
  return out;
}

/** build the playable Doom into `out`; `targets` from 'wasm', 'native', 'rv32' */
export async function buildDoom(out: string = DEFAULT_OUT, targets: string[] = ['wasm'], log: (s: string) => void = s => process.stderr.write(s + '\n')): Promise<DoomBuild> {
  mkdirSync(out, { recursive: true });
  const p = loadProject('doom');
  for (const l of fetchProject(p, { offline: false }).log) log(`doom: ${l}`);
  const base = programs(p.m).find(x => x.name === 'doom');
  if (!base) throw new Error('doom/manifest.json has no program doom');
  // CMAP256: i_video.c hands over Doom's 8-bit frame and palette (doomgeneric_ctk.c's set_palette and draw_frame)
  const prog = {
    ...base,
    name: 'doom-play',
    defines: { ...(base.defines ?? {}), CMAP256: '1' },
    sources: base.sources.map(s => (s === 'ours:doomgeneric_ctk_headless.c' ? 'ours:doomgeneric_ctk.c' : s)),
  };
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
    // the host first: it builds the runtime (libctkwasm.so) that doom.so links with (a fresh checkout has none)
    res.host = buildSdlHost();
    compileNative(program(), res.so);
    log(`doom: ${res.so} and ${res.host}, ${Math.round(performance.now() - t0)} ms`);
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
