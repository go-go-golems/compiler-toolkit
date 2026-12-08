// 95-eh-spec.ts — CTK-032-C: the WebAssembly exception-handling spec scripts (tag, throw, throw_ref, try_table) on the
// engines this branch implements them on. This is a ticket's own gate file (CTK-032-C), linked into the worktree with
// `npm run gate -- link ttmp/2026/12/08/CTK-032-C--*/gate`; it is not part of .gate.d/ yet.
//
// The data: apps/wasm/src/spec/data.ts's EH_DATA, wazero v1.12.0's copy of wabt's wast2json output for the four
// scripts (pinned by the archive's sha256), extracted under the spec data's root as `eh/` by the *same* `spec` fetch —
// a data name of its own would be a `data:` need no host has until something fetched it, and the scheduler probes that
// before the fetch runs (friction log, 03:40). So this suite names `spec` and pins it as both archives' sha256s, and the
// scripts are not in the v1/v2 directories (those are the 1.0 spec and the 2.0 draft: no exception handling).

import type { Arch, GateConfig, Suite, Take } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '../../../../../../.gate.d/lib.ts';
import { EH_DATA, SPEC_DATA } from '../../../../../../apps/wasm/src/spec/data.ts';

/** what every engine passes today: 8 + 13 + 15 + 56 of the scripts' 100 commands, 2 text-format modules skipped,
 * 8 unsupported (one module of try_table.wast uses typed function references, a proposal the engine does not have) */
const PASSED = 92;

function ehSuite(name: string, engine: string, flags: string[], arch: Arch[], min: number, jobs = 1): Suite {
  return {
    name,
    what: `the exception-handling scripts (tag, throw, throw_ref, try_table) on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', 'eh', ...flags, '--work', '{work}'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.5,
    timeout: 15,
    workspaces: ['apps/wasm'],
    // as 20-suites-wasm.ts: the runner imports p4/host/serial.ts through src/spec/rv32board.ts even when it is not
    // asked for the board, so it is part of the suite's inputs
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['spec'],
    expect: { eh: at(min) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  // the `spec` fetch (02-data.ts) gets the exception-handling scripts as well, so its pin is both archives. A later
  // provider wins on a name (config-api.md §8.2).
  g.dataPins(() => ({ spec: `${SPEC_DATA.sha256}+${EH_DATA.sha256}` }));
  g.suite(ehSuite('spec/eh-interp', 'eh', [], ['x64'], PASSED));
  // the native engines: x86-64 on uu, AArch64 on bling (`--native` is the machine's own backend)
  g.suite(ehSuite('spec/eh-native', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], PASSED, 2));
  g.suite(ehSuite('spec/eh-native-checked', 'native', ['--native', '--checked', '--jobs', '{jobs}'], ['x64', 'arm64'], PASSED, 2));
  // this is an agent's ticket file, loaded after 90-events.ts: `test` and `checkpoint` take the new suite when apps/wasm
  // changed (its workspace). The coordinator moves these lines into 90-events.ts (or 20-suites-wasm.ts's takes) when
  // the branch lands, so that the repository's own policy runs it.
  const own: Take = {
    suites: ['spec/eh-interp', 'spec/eh-native', 'spec/eh-native-checked'],
    when: 'own',
    strength: 'required',
    why: 'the exception-handling scripts of the changed front end',
  };
  g.event.replace('test', e => ({ ...e, take: [...e.take, own] }));
  g.event.replace('checkpoint', e => ({ ...e, take: [...e.take, own] }));
  // the native engines: not implemented on this branch (the backends select no eh op yet), so the suites are declared
  // but the records would be "unsupported". Left out until the native backends land.
};
