import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './20-fixture.mjs';

const roots = ['cl-alexandria','cl-ppcre','trivial-gray-streams','flexi-streams'];
fixture(roots, (_, dir) => {
  const source = file => readFileSync(join(dir, 'cl-asdf', file), 'utf8');
  const script = source('make-asdf.sh');
  const parts = ['header_lisp','driver_lisp','defsystem_lisp'].flatMap(key =>
    script.match(new RegExp('^'+key+'="([^"]+)"','m'))[1].split(' '));
  writeFileSync(join(dir, 'asdf.lisp'), parts.map(source).join(''));
  const read = file => readFileSync(new URL(file, import.meta.url));
  writeFileSync(join(dir, 'check.lisp'), read('23-reference.lisp'));
  const output = execFileSync('sbcl', ['--noinform', '--no-sysinit','--no-userinit','--disable-debugger',
    '--script','check.lisp'], { cwd: dir, encoding:'utf8' });
  console.log(output);
  assert.ok(output.includes('DIRECTORY "more/file.txt" "inside/"'));
  assert.match(output, /ASDF 3\.3\.7\.3/);
  assert.ok(output.includes('ALEXANDRIA (3 4 5 6) (A B C D E) 7/3'));
  assert.equal(output.match(/Doing 251 pending tests of 251 tests total\./g)?.length, 2);
  assert.equal(output.match(/No tests failed\./g)?.length, 2);
  assert.ok(output.includes('CL-PPCRE (2 6 #(2 5) #(5 6)) ("aaa" #("aaa" NIL)) (0 2 NIL)'));
  assert.match(output, /All tests passed/);
  assert.ok(output.includes('INPUT perltestdata forms 1629 skipped (636 638 662 790 1439) remaining 1624'));
  assert.ok(output.includes('INPUT simple forms 80 skipped NIL remaining 80'));
});
