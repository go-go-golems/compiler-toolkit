// 36-suites-realworld.ts — the real-world ladder (apps/c/realworld): pinned releases of real C projects built by ctk-c,
// one suite per project's manifest and engine, natively and round-tripped through Wasm.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, C_CORE, COMPILER_RT, NODE, WASI_LIBC } from '#gate/lib.ts';

/** per project: its minutes on uu per engine (the harness runs at most 4 of a project's runs at once; native: the
 * build and the runs; interp and rv32emu: their runs' total; both from CTK-015 phase 3's last ladder on uu,
 * 2026-12-07), and the counts it must keep, per engine (`ref` is the reference build, which runs with the native suite;
 * since CTK-032 it includes the programs whose clang 18 build lowers setjmp to legacy Wasm exception handling). The
 * counts are CTK-011's last runs', the references of Lua, xz and MicroPython CTK-032's.
 * A project without an entry runs with the defaults and no minimum. */
const REALWORLD: Record<string, { minutes?: Record<string, number>; expect?: Record<string, number>; timeout?: number }> = {
  cjson: { minutes: { native: 0.4, interp: 1, rv32emu: 1 }, expect: { interp: 22, native: 22, rv32emu: 22, ref: 22 } },
  // CoreMark (-fwrapv-pointer) and Embench (-fwrapv; huffbench also -fwrapv-pointer) compiled as their authors intend,
  // so the interpreter, which checks C's facts, runs them all (CTK-015 phase 3)
  coremark: { minutes: { native: 0.2, interp: 0.2, rv32emu: 0.3 }, expect: { interp: 5, native: 5, rv32emu: 5, ref: 5 } },
  // ref 19 since CTK-018: the reference links compiler-rt's builtins, so aha-mont64 and cubic (__multi3) build
  // CTK-019: the eight Freedoom timedemos, each judged by gcc's frame digest; the reference runs one more (the 300-frame
  // run for the slow engines, which ours runs only on interp and rv32emu); since CTK-018 on wasi-libc
  doom: { minutes: { native: 1 }, expect: { native: 8, ref: 9 } },
  embench: { minutes: { native: 0.2, interp: 0.6, rv32emu: 0.5 }, expect: { interp: 19, native: 19, rv32emu: 19, ref: 19 } },
  lua: { minutes: { native: 0.6, interp: 28, rv32emu: 11 }, expect: { interp: 33, native: 8, rv32emu: 33, ref: 35 } },
  // CTK-024: the release's .exp tests the gcc build passes (197, and hello) as built, and (190, and hello) with a
  // collection before every allocation (micropython-gcstress, -fgc-roots' stress test); 2 of each fail (wasi-libc's
  // working directory). The reference (clang 18, its setjmp as legacy Wasm EH, CTK-032) runs all three programs: 386 of
  // 391 pass; the 2 working-directory cases of each fail as for ctk-c, and gcstress's extmod/vfs_fat_finaliser
  // (manifest notes)
  micropython: { minutes: { native: 8 }, expect: { native: 387, ref: 386 } },
  quickjs: { minutes: { native: 0.4, interp: 15, rv32emu: 20 }, expect: { interp: 8, native: 8, rv32emu: 8, ref: 8 } },
  sqlite: { minutes: { native: 1, interp: 6, rv32emu: 7 }, expect: { interp: 3, native: 4, rv32emu: 4, ref: 5 } },
  zlib: { minutes: { native: 0.4, interp: 1.2, rv32emu: 0.6 }, expect: { interp: 6, native: 7, rv32emu: 6, ref: 7 } },
  // CTK-023 (native only so far): zstd's round trips, CLI and tests; xz's round trips, test files and 16 tuktest
  // programs (their reference since CTK-032: tuktest's setjmp is clang's legacy Wasm EH); chibicc's assembler text for
  // its tests, its sources, -E and a workload
  chibicc: { minutes: { native: 1 }, expect: { native: 52, ref: 52 } },
  // xz's round-trip suite compiles liblzma 19 times through the structurizer (lzma_decode alone about 40 s natively):
  // 14 min on a busy uu (gate affected, 5f9895c), over 20 under a full gate beside Csmith; hence its own timeout
  xz: { minutes: { native: 12 }, expect: { native: 20, ref: 20 }, timeout: 45 },
  zstd: { minutes: { native: 7 }, expect: { native: 14, ref: 14 } },
};

/** projects whose builds use much memory (CTK-029 design §6.4: not beside a timed run): each program is compiled whole */
const MEMORY_HEAVY: Record<string, string> = {
  xz: 'liblzma compiled whole into each of 19 programs',
  micropython: 'the MicroPython interpreter compiled whole, several programs at once',
};

/** apps/c/realworld: pinned releases of real C projects built by ctk-c; one suite per project and engine
 * (`realworld/<project>/<engine>`, from apps/c/realworld/<name>/manifest.json). The native suite also runs the reference
 * build; the interpreter's and the emulator's run only when asked for (60-inputs.ts), being the ladder's slow part (35
 * minutes on uu, against about 3 for the native suites). Its failing runs are its known gaps; the pass counts are the
 * gate. */
const realworld = (dir: string, roundtrip: boolean) => (name: string): Suite[] => {
  const m = JSON.parse(readFileSync(join(dir, name, 'manifest.json'), 'utf8')) as { name: string; version: string; patches?: string[] };
  // the extraction's name, as apps/c/realworld/manifest.ts's loadProject makes it: with patches, their hash in it
  let extraction = `${m.name}-${m.version}`;
  if (m.patches?.length) {
    const h = createHash('sha256');
    for (const x of m.patches) h.update(readFileSync(join(dir, name, x.slice(5)))).update('\0');
    extraction += `-patched-${h.digest('hex').slice(0, 12)}`;
  }
  const r = REALWORLD[name] ?? {};
  const group = roundtrip ? 'realworld-rt' : 'realworld';
  return (['native', 'interp', 'rv32emu'] as const).map(engine => {
    const keys = engine === 'native' ? ['native', 'ref'] : [engine];
    return {
      name: `${group}/${name}/${engine}`,
      what: `ctk-c on ${m.name} ${m.version}: its programs${roundtrip ? ' emitted as Wasm (mid → Wasm, the structurizer)' : ''} on ${engine}${engine === 'native' ? ', and the reference build' : ''}`,
      engine,
      prefix: group,
      cwd: 'apps/c',
      argv: [...NODE, 'realworld/realworld.ts', 'all', name, '--engines', engine, ...(engine === 'native' ? [] : ['--no-reference']), '--jobs', '{jobs}', '--offline', ...(roundtrip ? ['--roundtrip'] : []), '--work', '{work}'],
      list: [...NODE, 'realworld/realworld.ts', 'all', name, '--engines', engine, ...(engine === 'native' ? [] : ['--no-reference']), '--list-items'],
      report: 'records',
      arch: ['x64'],
      jobs: engine === 'native' ? 2 : 4,
      minutes: r.minutes?.[engine] ?? (engine === 'native' ? 1 : 10),
      timeout: r.timeout ?? (engine === 'native' ? 20 : 150),
      workspaces: ['apps/c'],
      // ctk-c, the harness, this project's directory and the projects' shared sources (realworld/wasi, `ours:../wasi/…`):
      // not the other projects'
      inputs: { own: [...C_CORE, 'realworld/*.ts', 'realworld/wasi/**', `realworld/${name}/**`], tools: engine === 'native' ? ['node', 'cc', 'clang'] : ['node'] },
      data: [extraction, WASI_LIBC, ...(engine === 'native' ? [COMPILER_RT] : [])],
      expect: Object.fromEntries(Object.entries(r.expect ?? {}).filter(([k]) => keys.includes(k)).map(([k, n]) => [`${name}/${k}`, at(n)])),
      failuresAllowed: "the ladder's failing runs are its known gaps (apps/c/realworld's report lists them by class): the pass counts are the gate",
      ...(MEMORY_HEAVY[name] ? { memoryHeavy: MEMORY_HEAVY[name] } : {}),
      tiers: ALL,
    };
  });
};
export default (g: GateConfig) => {
  const dir = join(g.root, 'apps/c/realworld');
  const projects = readdirSync(dir)
    .filter(d => existsSync(join(dir, d, 'manifest.json')))
    .sort();
  // `realworld-rt/<project>/<engine>`: the same with ctk-c's programs emitted as Wasm and run from that (realworld.ts
  // --roundtrip, CTK-015 phase 2), the same counts
  for (const s of [...projects.flatMap(realworld(dir, false)), ...projects.flatMap(realworld(dir, true))]) g.suite(s);
};
