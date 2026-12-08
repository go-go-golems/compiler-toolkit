// 20-suites-wasm.ts — the WebAssembly spec suites, v1 (the 1.0 spec) and v2 (the 2.0 draft), on each way of running
// the modules apps/wasm has, and the exception-handling proposal's scripts (eh: final and legacy form, CTK-032) on the
// engines that implement it (the interpreter and the native backends; not RV32, not the round trip).

import type { Arch, GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

/** eh: 205 of its 214 assertions; the other 9 are text-format modules, which test a text parser we do not have */
const SPEC = { v1: at(18830), v2: at(52811), eh: at(205) };

/** apps/wasm's spec runner, one way of running the modules (`name`) on one engine; `eh` adds the exception-handling
 * scripts and their fetch */
function spec(name: string, engine: string, flags: string[], arch: Arch[], jobs = 1, eh = false): Suite {
  const suites = eh ? ['v1', 'v2', 'eh'] : [];
  return {
    name: `spec/${name}`,
    what: `the WebAssembly spec suites v1 and v2${eh ? ' and the exception-handling scripts' : ''} on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...suites, ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', ...suites, ...flags, '--list-items'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.6,
    timeout: 20,
    workspaces: ['apps/wasm'],
    // the runner and the compiler it drives (and the P4 board's host side, which the runner imports for --rv32-board),
    // not apps/wasm's tests, benchmarks or P4 firmware
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: eh ? ['spec', 'eh-spec'] : ['spec'],
    expect: eh ? SPEC : { v1: SPEC.v1, v2: SPEC.v2 },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  g.suite(spec('interp', 'interp', [], ['x64'], 1, true));
  // --native is the machine's own backend: x86-64 on uu, AArch64 on bling
  g.suite(spec('native', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2, true));
  g.suite(spec('native-checked', 'native', ['--native', '--checked', '--jobs', '{jobs}'], ['x64', 'arm64'], 2, true));
  // through RV32's legalization, run by the interpreter
  g.suite(spec('rv32', 'interp', ['--rv32'], ['x64']));
  g.suite(spec('rv32-emu', 'rv32emu', ['--rv32-emu'], ['x64']));
  // every module round-tripped through mid first (Wasm → mid → Wasm: apps/wasm's structurizer, CTK-015 phase 2)
  g.suite(spec('rt-interp', 'interp', ['--roundtrip'], ['x64']));
  g.suite(spec('rt-native', 'native', ['--native', '--roundtrip', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
  g.suite(spec('rt-rv32-emu', 'rv32emu', ['--rv32-emu', '--roundtrip'], ['x64']));
};
