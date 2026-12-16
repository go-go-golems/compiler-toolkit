import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const tests = ['apps/common-lisp/test/compiler-interface.test.ts', 'apps/common-lisp/test/systems.test.ts', 'apps/common-lisp/test/files.test.ts', 'apps/common-lisp/test/expansion.test.ts'];
  const check = NODE.join(' ') + ' --test ' + tests.join(' ');
  g.suite({
    name: 'cl/asdf-interface', what: 'Standard compilation units and compiler interface',
    cwd: '.', argv: ['bash', '-ec', check + ' && TK_CHECKS=1 ' + check], report: 'exit',
    arch: ['x64','arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid','packages/run','packages/backend'],
    inputs: { paths: tests, tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/asdf-interface'], when: 'reached', strength: 'required',
    why: 'Check WITH-COMPILATION-UNIT and nested COMPILE behavior' });
  function suite(entry: string, script: string, what: string, args: string[] = [], reference = false) {
    const name = 'cl/asdf-' + entry;
    const argv = [...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, ...args];
    const workspaces = ['apps/common-lisp','packages/toolkit','packages/mid'];
    const paths = [...new Set([scripts + '20-*', scripts + script.slice(0, 2) + '-*', scripts + 'sample/*'])];
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: reference ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...argv],
      arch: reference ? ['x64'] : ['x64','arm64'], jobs: 1, minutes: 2, timeout: 20, fetch: [data], workspaces,
      inputs: { paths, tools: reference ? NATIVE_TOOLS : ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  suite('resume', '24-resume', 'Restore a live ASDF system and invalidate same-date source and ASD edits');
  suite('edges', '22-edges', 'Compare ASDF graph invalidation to direct expansion-provider reuse');
  suite('sample', '21-sample', 'Exercise ASDF discovery, compilation, repeated loads and content-sensitive edits');
  suite('alexandria', '23-libraries', 'Compile Alexandria and run upstream RT in both test modes', ['alexandria']);
  suite('cl-ppcre', '23-libraries', 'Compile CL-PPCRE and check the scanner and capture packets', ['cl-ppcre']);
  suite('reference', '23-reference', 'Compare ASDF pathnames and both upstream test operations on SBCL', [], true);
  suite('boot', '20-port', 'Observe real ASDF method dispatch in an isolated source registry');
};
