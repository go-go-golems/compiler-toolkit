// The same macro and measured Lisp forms run in CTK and SBCL. Only the
// outer observer catches a host exception so the following case can run.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';

const source = readFileSync(new URL('01-conditions.lisp', import.meta.url), 'utf8');
const probes = ['clean','caught-error','caught-type','caught-warning','declined','style','warning',
  'audible-style','audible-warning','silent-signal','plain-signal','child','nested-caught','declaration','broken','repaired'];

function inTree(body) {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-diag-'));
  try {
    const rows = [];
    for (const kind of ['compile','file']) {
      for (const probe of probes) {
        const file = probe + '.lisp';
        if (kind === 'file') writeFileSync(join(dir, file),
          '(in-package #:cl-user)\n(defun measured () (inspect-expansion :' + probe + '))\n');
        rows.push([kind + '/' + probe, '(diagnostic-packet :' + kind + ' :' + probe + ' "' + file + '")']);
      }
    }
    body(dir, rows);
  } finally { rmSync(dir, {recursive: true}); }
}

if (process.argv.includes('--sbcl')) inTree((dir, rows) => {
  const body = rows.map(([key, expr]) => '(format t "~&ROW ' + key + ' ~s~%" ' + expr + ')').join('\n');
  writeFileSync(join(dir, 'probe.lisp'), source + '\n(setq *print-pretty* nil)\n' + body);
  execFileSync('sbcl', ['--noinform','--no-sysinit','--no-userinit','--disable-debugger','--non-interactive','--eval','(load "probe.lisp")'],
    { cwd: dir, env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir, LC_ALL: 'C.UTF-8' },
      stdio: ['ignore','inherit','inherit'] });
});
else inTree((dir, rows) => {
  const provider = nodeFiles(dir);
  const session = new Session().files(provider);
  const print = printer(session.world);
  try {
    session.evaluate(source, '01-conditions.lisp');
    for (const [key, expr] of rows) {
      try { console.log('ROW', key, print.print(session.evaluate(expr)[0])); }
      catch (e) { console.log('ROW', key, 'HOST-ERROR', e.message); }
    }
  } finally { session.close(); provider.close(); }
});
