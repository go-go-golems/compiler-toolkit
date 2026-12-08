// 45-eh-spec.ts — CTK-032-D: the WebAssembly exception-handling spec suite (the final proposal), on the interpreter
// and the native engine. The data are the spec repository's test/core/exceptions scripts, converted by wabt's
// wast2json (apps/wasm/src/spec/ehdata.ts, both archives pinned by sha256; the conversion adjustments it makes are
// listed in its header comment). `test --base` and `checkpoint` need `--engines interp` for the interpreter's run;
// the native runs are on by default (uu x86-64, bling AArch64).

import type { GateConfig } from '@go-go-golems/ctk-gate';

// the pieces of .gate.d/lib.ts this suite needs, inlined (the ticket's gate/ directory is linked, not relative to it)
const NODE = ['node', '--conditions=ctk-source', '--stack-size=4000'];
const ALL: ('affected' | 'full')[] = ['affected', 'full'];
const at = (min: number) => ({ min });

// the runner's key is the suite word (`eh`); the four scripts' assertions: tag 6, throw 13, throw_ref 22, try_table 57
const EH_SPEC = { eh: at(98) };

/** the eh suite on one way of running the modules */
function eh(name: string, engine: string, flags: string[], arch: string[], jobs = 1) {
  return {
    name: `spec/${name}`,
    what: `the WebAssembly exception-handling spec suite on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', 'eh', ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', 'eh', ...flags, '--list-items'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.3,
    timeout: 10,
    workspaces: ['apps/wasm'],
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['eh-spec'],
    expect: EH_SPEC,
    tiers: ALL,
  } as const;
}

export default (g: GateConfig) => {
  // the suite's data: the spec repository's archive and wabt's, fetched and converted by ehdata.ts
  g.fetch({ name: 'eh-spec', what: "the exception-handling spec suite's test data (apps/wasm/src/spec/ehdata.ts)", argv: ['node', 'apps/wasm/src/spec/ehdata.ts'] });
  g.dataPins(async root => {
    const eh = (await import(`${root}/apps/wasm/src/spec/ehdata.ts`)) as typeof import('../../apps/wasm/src/spec/ehdata.ts');
    return {
      'eh-spec': `${eh.EH_SPEC.spec.sha256}+${eh.EH_SPEC.wabt.archives.x64.sha256}+${eh.EH_SPEC.wabt.archives.arm64.sha256}`,
    };
  });
  g.suite(eh('interp-eh', 'interp', [], ['x64']));
  g.suite(eh('native-eh', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
  // the event table takes `spec/native` exactly; a suite this branch adds joins the take through its own script
  g.event.replace('test', p => ({
    ...p,
    take: [...p.take, { suites: ['spec/native-eh'], when: 'reached', strength: 'required', why: 'the exception-handling spec suite this branch adds, natively' }],
  }));
  g.event.replace('checkpoint', p => ({
    ...p,
    take: [...p.take, { suites: ['spec/native-eh'], when: 'reached', strength: 'required', why: 'the exception-handling spec suite this branch adds, natively' }],
  }));
};
