import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  // Each child drops its runtime and selected IR before the next lesson.
  // Twice took 14 s through task/pipeline. Budget the same per non-module lesson.
  const nativeExamples = `
    import { gatherJS } from './build/js-projects.ts';
    import { decodeCapture } from './src/js/decode.ts';
    import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
    import { join } from 'node:path';
    import { tmpdir } from 'node:os';
    import { execFileSync } from 'node:child_process';
    for (const { spec } of gatherJS()) {
      if (spec.compile.options.mode === 'modules') continue;
      const dir = mkdtempSync(join(tmpdir(), 'lesson-'));
      try {
        const file = join(dir, 'output.json');
        execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'build/capture.ts', ':' + spec.id, file, '--train']);
        const capture = decodeCapture(readFileSync(file, 'utf8'));
        const index = capture.assembly.index[spec.focus.fn];
        if (!capture.assembly.symbols[index]) throw Error(spec.id + ' has no body for ' + spec.focus.fn);
        console.log('RV32', spec.id, capture.assembly.symbols[index].name);
      } catch (e) {
        console.error(spec.id, e.message);
        process.exitCode = 1;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  `;
  g.suite({
    name: 'task/native-examples', what: 'Capture each single-file lesson with a profile on RV32',
    cwd: 'apps/workbench', argv: [...NODE, '--input-type=module', '-e', nativeExamples],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 5, timeout: 30,
    workspaces: ['apps/workbench'], expect: {ok:at(1)}, tiers: ALL,
  });
  g.join('test', {suites:['task/native-examples'],when:'reached',strength:'required',why:'Exercise the standalone lesson capture command'});
  g.suite({
    name: 'task/examples', what: 'Run the curriculum against the linked Ign host',
    cwd: 'apps/workbench', argv: [...NODE, '--test', 'test/examples.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { 'checks-off': at(20) }, tiers: ALL,
  });
  g.join('test', {suites:['task/examples'],when:'reached',strength:'required',why:'Run every guided example'});
  g.suite({
    name: 'task/pipeline', what: 'Trace Twice through the JS compiler and native output',
    cwd: 'apps/workbench', argv: [...NODE, '--test', 'test/pipeline.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { 'checks-off': at(2) }, tiers: ALL,
  });
  g.suite({
    name: 'task/listing', what: 'Capture the JS IR and assembly layout in Chromium',
    cwd: '.', argv: [...NODE, 'ttmp/2026/12/13/CTK-WB-002--javascript-pipeline-inspection-through-native-assembly/scripts/listing.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/workbench'], expect: { ok: at(1) }, tiers: ALL,
    inputs: { unenforced: 'Local Chromium, built HTML file and screenshot output' },
  });
  g.join('test', {suites:['task/listing'],when:'reached',strength:'required',why:'Inspect the built page'});
  g.join('test', {suites:['task/pipeline'],when:'reached',strength:'required',why:'JS workbench capture and import'});
};
