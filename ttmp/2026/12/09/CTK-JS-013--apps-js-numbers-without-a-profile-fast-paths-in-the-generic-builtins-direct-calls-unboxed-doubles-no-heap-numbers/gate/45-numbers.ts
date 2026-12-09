// 45-numbers.ts — CTK-JS-013's tier 1 (tools/gate/docs/playbook-feature-tests.md §4.3), linked as
// .gate.d/45-numbers.local.ts for the life of the branch: the number builtins against the host, the static types, the
// compiled code of the kernels, and the programs that prove the integration whole on Wasm and native code (both checks
// modes; under TK_CHECKS whole.test.ts runs Wasm alone). Unlinked before the checkpoint (§4.6).
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const FILES = ['test/numbers-builtins.test.ts', 'test/numbers-types.test.ts', 'test/numbers-code.test.ts', 'test/generic-builtins.test.ts', 'test/whole.test.ts'];
// checks off: the programs of design §4 whole on Wasm (native code at the checkpoint); checks on: three of them, since a
// whole program compiled under TK_CHECKS costs several times as much (r3099: 6:08 wall with all 14 on both modes)
const PROGRAMS = 'numbers,doubles,mixed,coercions,overflow,bailouts,bits,numtext,closures,trycatch,fib,gcd,logic,nested';
const CHECKED = 'numbers,doubles,trycatch';
const run = `${NODE.join(' ')} --test --test-concurrency=$CTK_TEST_JOBS ${FILES.join(' ')}`;

export default (g: GateConfig) => {
  g.suite({
    name: 'js/numbers',
    what: "CTK-JS-013's tier 1: the number builtins against node, the static types, the kernels' compiled code, and the number programs whole on Wasm and native",
    cwd: 'apps/js',
    argv: ['bash', '-c', `CTK_JS_WHOLE_PROGRAMS=${PROGRAMS} ${run}; r=$?; TK_CHECKS=1 CTK_JS_WHOLE_PROGRAMS=${CHECKED} ${run} || exit 1; exit $r`],
    report: 'node-test',
    env: { CTK_JS_WHOLE_ENGINES: 'wasm', CTK_TEST_JOBS: '{jobs}' },
    arch: ['x64', 'arm64'],
    jobs: 4,
    minutes: 4,
    timeout: 15,
    workspaces: ['apps/js'],
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'test/**', 'corpus/**'], tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(33), 'checks-on': at(22) },
    tiers: ALL,
  });
  g.join('test', { suites: ['js/numbers'], when: 'reached', strength: 'required', why: 'CTK-JS-013 tier 1' });
};
