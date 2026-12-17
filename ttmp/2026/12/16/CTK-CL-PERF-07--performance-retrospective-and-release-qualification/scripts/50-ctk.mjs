// One private PERF-01 image per process. PING intentionally uses the same
// readline, per-response collection check, write and newline as REPORT.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { native, onEntry, onInstall, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

export const application = e => e.file.startsWith('/event-report/');

export function deploy(session, mode, selected, select = application) {
  if (mode === 'entry') session.use(onEntry(native(nativeWindow)).when(e => e.id !== 0 && select(e)));
  if (mode === 'group') session.use(onInstall(native(nativeWindow)).when(select)
    .groupBy(e => { selected.push(e.file); return e.file; }));
}

export async function serve(mode, trial, configure = deploy, open = restore) {
  let observe;
  assert(['vm','entry','group'].includes(mode));
  const files = nodeFiles(process.cwd());
  const selected = [];
  const s = open(readFileSync('app.core'), session => {
    const app = systems(session.readEval(), files).sources('/cl-alexandria', '/cl-ppcre', '/event-report')
      .artifacts('/cache/', 'ctk-cl-017');
    observe = configure(session, mode, selected);
    app.resume();
  });
  const output = text => process.stdout.write(text + '\n');
  const display = printer(s.world);
  const report = () => display.print(s.start()[0]);
  const collections = () => s.world.heap.describe().collections;
  try {
    const installed = s.describe().native.linked;
    const cached = report();
    const groups = [...new Set(selected)];
    output('READY ' + JSON.stringify({version:process.version, installed, groups, selected:selected.length}));
    let prior = collections(), index = 0, marks = [];
    for await (const op of createInterface({input:process.stdin})) {
      if (op === 'END') break;
      if (op === 'STATS') {
        const {native, heap, programs, instructions, calls, maximumDepth, cells} = s.describe();
        const cpu = trial === 'measure' ? process.cpuUsage() : undefined;
        output('STATS ' + JSON.stringify({native, heap, programs, instructions, calls, maximumDepth,
          cells, memory:process.memoryUsage(), cpu, marks, profile:observe?.()}));
        prior = heap.collections;
        index = 0;
        marks = [];
        continue;
      }
      assert(op === 'REPORT' || op === 'PING');
      const answer = op === 'PING' ? cached : report();
      const current = collections();
      if (current !== prior) marks.push(index);
      prior = current;
      ++index;
      output(answer);
    }
  } finally {
    s.close();
    files.close();
    const { linked, released, liveBytes } = s.describe().native;
    output('END ' + JSON.stringify({linked, released, liveBytes}));
  }
}

if (import.meta.main) await serve(...process.argv.slice(2));
