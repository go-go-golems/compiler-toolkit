// One fresh process per deployment. Python supplies a private copy of a
// checked ASDF tree, including its artifact cache and the producer's image.
import assert from 'node:assert/strict';
import { readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { Session, native, onEntry, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [mode, trial] = process.argv.slice(2);
const measure = trial === 'measure';
const now = () => measure ? process.hrtime.bigint() : 0n;
const cpu = () => {
  if (!measure) return 0;
  const { user, system } = process.cpuUsage();
  return user + system;
};
const files = nodeFiles(process.cwd());
const application = e => e.id !== 0 && e.file.startsWith('/event-report/');
const actions = [];
let app, session;
function setup(s) {
  app = systems(s.readEval(), files).sources('/cl-alexandria', '/cl-ppcre', '/event-report')
    .artifacts('/cache/', 'ctk-cl-017')
    .observe(e => {
      if (e.operation === 'compile-op' && e.outcome === 'done') actions.push(e.input);
    });
  if (mode === 'application') s.use(onEntry(native(nativeWindow)).when(application));
  if (mode !== 'build') app.resume();
}
const phases = [];
function phase(name, run) {
  const begin = now(), start = cpu();
  const result = run();
  const cpu_us = cpu() - start, wall_us = Number(now() - begin) / 1000;
  const {native: target, heap, programs, instructions} = session.describe();
  const {rss, heapUsed, external, arrayBuffers} = process.memoryUsage();
  phases.push({
    phase:name, wall_us, cpu_us, result, compiled:actions.splice(0), programs,
    instructions, target, heap, rss, heapUsed, external, arrayBuffers,
    peakKiB:process.resourceUsage().maxRSS,
  });
}

const entry = `(in-package :cl-user)
(defun perf-report ()
  (multiple-value-list
   (with-open-file (input "/event-report/events.txt")
     (event-report:summarize input))))`;
const offsets = `(with-open-file (input "/event-report/events.txt")
  (loop for line = (read-line input nil)
        while line
        collect (multiple-value-bind (first end starts ends)
                    (cl-ppcre:scan event-report::*scanner* line)
                  (when first (list first end (coerce starts 'list) (coerce ends 'list))))))`;
try {
  if (mode === 'build') {
    phase('bootstrap', () => {
      session = new Session();
      setup(session);
      app.boot();
    });
    for (const name of ['cold', 'features', 'warm'])
      phase(name, () => { app.load('event-report'); });
    phase('save', () => {
      session.evaluate(entry, '/event-report/perf-report.lisp');
      const bytes = session.image().entry('CL-USER', 'PERF-REPORT').save();
      writeFileSync('app.core', bytes);
      return bytes.length;
    });
  } else {
    assert.ok(['vm', 'application'].includes(mode));
    phase('restore', () => { session = restore(readFileSync('app.core'), setup); });
    const print = printer(session.world);
    const report = () => print.print(session.start()[0]);
    phase('first', report);
    console.log('FIRST-REPORT');
    phase('repeat', report);
    phase('scan', () => print.print(session.evaluate(offsets)[0]));
    phase('edit', () => {
      // Restore the timestamp to force content-based dependency checks.
      const path = 'event-report/rules.lisp', stat = statSync(path);
      const text = readFileSync(path, 'utf8');
      const changed = text.replace('milliseconds 400', 'milliseconds 200');
      assert.notEqual(changed, text);
      writeFileSync(path, changed);
      utimesSync(path, stat.atime, stat.mtime);
      app.load('event-report');
    });
    phase('edited', report);
    phase('warm', () => { app.load('event-report'); });
    phase('again', report);
  }
  phase('close', () => { session.close(); });
  console.log('OBSERVATIONS ' + JSON.stringify({version:process.version, phases}));
} finally {
  session?.close();
  files.close();
}
