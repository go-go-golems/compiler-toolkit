// Compare exact products, flags and observed handlers for the same source
// on both implementations. The table marks the policy differences from
// guide sections 4–6, including the difference between WARN and SIGNAL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';

const source = readFileSync(new URL('01-conditions.lisp', import.meta.url), 'utf8');
const sbcl = process.argv.includes('--sbcl');

function expected(product) {
  const result = (flags = 'NIL NIL', events = 'NIL') => `(:RETURN ${product} ${flags} ${events})`;
  const ordinary = sbcl ? 'NIL NIL' : 'T T';
  const style = sbcl ? 'NIL NIL' : 'T NIL';
  const malformed = sbcl ? result('T T') : '(:CONDITION :PROGRAM-ERROR NIL)';
  return {
    clean: result(),
    'caught-error': result(),
    'caught-type': result(),
    'caught-warning': result(),
    declined: result(ordinary, '(:WARNING)'),
    style: result(style, '(:STYLE)'),
    warning: result(ordinary, '(:WARNING)'),
    'audible-style': result('T NIL', '(:STYLE)'),
    'audible-warning': result('T T', '(:WARNING)'),
    'silent-signal': sbcl ? '(:CONDITION :ERROR (:STYLE))' : result('T NIL', '(:STYLE)'),
    'plain-signal': result(),
    child: result('NIL NIL', `(:WARNING (:INNER ${ordinary}))`),
    'nested-caught': result('NIL NIL', '((:INNER NIL NIL))'),
    declaration: malformed,
    broken: malformed,
    repaired: result(),
  };
}

function reference(dir, rows) {
  const body = rows.map(({ key, expr }) => '(format t "~&ROW ' + key + ' ~s~%" ' + expr + ')').join('\n');
  writeFileSync(join(dir, 'probe.lisp'), source + '\n(setq *print-pretty* nil)\n' + body);
  const out = execFileSync('sbcl', ['--noinform','--no-sysinit','--no-userinit','--disable-debugger','--non-interactive','--eval','(load "probe.lisp")'],
    { cwd: dir, env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir, LC_ALL: 'C.UTF-8' },
      stdio: ['ignore','pipe','inherit'], encoding: 'utf8' });
  return out.split('\n').filter(line => line.startsWith('ROW '));
}

function measure(dir, rows) {
  const provider = nodeFiles(dir);
  const session = new Session().files(provider);
  const print = printer(session.world);
  try {
    session.evaluate(source, '01-conditions.lisp');
    return rows.map(({ key, expr }) => 'ROW ' + key + ' ' + print.print(session.evaluate(expr)[0]));
  } finally { session.close(); provider.close(); }
}

const dir = mkdtempSync(join(tmpdir(), 'ctk-diag-'));
try {
  const rows = [];
  for (const kind of ['compile','file']) {
    for (const [probe, packet] of Object.entries(expected(kind === 'file' ? ':FILE' : ':FUNCTION'))) {
      const file = probe + '.lisp';
      if (kind === 'file') writeFileSync(join(dir, file),
        '(in-package #:cl-user)\n(defun measured () (inspect-expansion :' + probe + '))\n');
      const key = kind + '/' + probe;
      const expr = `(diagnostic-packet :${kind} :${probe} "${file}")`;
      rows.push({ key, expr, packet });
    }
  }
  const actual = (sbcl ? reference : measure)(dir, rows);
  for (const line of actual) console.log(line);
  assert.deepEqual(actual, rows.map(({ key, packet }) => 'ROW ' + key + ' ' + packet));
} finally { rmSync(dir, { recursive: true }); }
