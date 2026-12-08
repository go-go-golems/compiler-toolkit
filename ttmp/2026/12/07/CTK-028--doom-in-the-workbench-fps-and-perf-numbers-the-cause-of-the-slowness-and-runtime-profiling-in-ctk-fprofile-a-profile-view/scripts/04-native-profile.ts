// 04-native-profile.ts — CTK-028: -fprofile on the native path, with Doom: the playable program (doomgeneric_ctk.c,
// CMAP256, the manifest's flags) compiled by ctk-c with profiling, by ctk-backend's x86-64 backend to a shared object,
// run by ctkc-doom (the native WASI host with SDL2; SDL's dummy video driver) on a timedemo; the host writes the
// counters (--profile-out), this script reads them (mid's readProfile) and prints the profile. Without --mode, the
// program without profiling, for the baseline time.
//
//   node --conditions=ctk-source --stack-size=4000 scripts/04-native-profile.ts [--mode calls|blocks|time] [--demo demo1] [--iwad freedoom1.wad] [--out DIR] [--json FILE]
//
// Laptop: rough numbers.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { hosted } from '../../../../../../apps/c/libc/library.ts';
import { compileNative } from '../../../../../../apps/c/src/run/native.ts';
import { expandSources, loadProject, programs } from '../../../../../../apps/c/realworld/manifest.ts';
import { flags, sharedOptions } from '../../../../../../apps/c/realworld/build.ts';
import { buildSdlHost } from '../../../../../../apps/c/realworld/doom/build.ts';
import { doomRoot } from '../../../../../../apps/c/realworld/doom/play.ts';
import { profileText, readProfile } from '@go-go-golems/ctk-mid';
import type { ProfileMode } from '@go-go-golems/ctk-mid';

const argv = process.argv.slice(2);
const opt = (name: string, d?: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : d);
const mode = opt('--mode') as ProfileMode | undefined;
const out = resolve(opt('--out', '/tmp/ctk028-doom')!);
mkdirSync(out, { recursive: true });

const p = loadProject('doom');
const base = programs(p.m).find(x => x.name === 'doom')!;
const prog = { ...base, defines: { ...(base.defines ?? {}), CMAP256: '1' }, sources: base.sources.map(s => (s === 'ours:doomgeneric_ctk_headless.c' ? 'ours:doomgeneric_ctk.c' : s)) };
const { include, defines, shared } = flags(p, prog);
const t0 = performance.now();
const r = compileProgram(
  expandSources(p, prog.sources).map(f => ({ path: f, text: decodeSource(readFileSync(f)) })),
  { ...hosted(include), defines, stackSize: prog.stackSize, ...sharedOptions(shared), profile: mode },
);
const so = join(out, `doom-native-${mode ?? 'plain'}.so`);
const host = buildSdlHost();
compileNative(r.program, so);
console.log(`compiled ${mode ?? 'without profiling'} in ${Math.round(performance.now() - t0)} ms -> ${so}`);
const bin = join(out, `doom-native-${mode}.bin`);
const layout = r.program.profile;
const t1 = performance.now();
const run = spawnSync(host, [...(layout ? ['--profile-out', bin, String(layout.base), String(layout.bytes)] : []), '--dir', doomRoot(), so, 'doom', '-iwad', opt('--iwad', 'freedoom1.wad')!, '-timedemo', opt('--demo', 'demo1')!, '-nogui'], {
  encoding: 'latin1',
  env: { ...process.env, SDL_VIDEODRIVER: 'dummy', CTKC_DOOM_STATS: '1' },
});
const ms = performance.now() - t1;
const lines = (run.stdout + run.stderr).split('\n').filter(l => /timed|ctkc-doom:/.test(l));
console.log(`exit ${run.status}, ${Math.round(ms)} ms in all; ${lines.join('; ')}`);
if (layout) {
  const prof = readProfile(layout, new Uint8Array(readFileSync(bin)));
  process.stdout.write(profileText(prof, 25));
  const json = opt('--json');
  if (json) writeFileSync(json, JSON.stringify(prof) + '\n');
}
