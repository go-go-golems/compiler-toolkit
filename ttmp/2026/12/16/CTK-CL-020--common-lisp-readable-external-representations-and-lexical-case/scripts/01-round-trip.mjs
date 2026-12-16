import assert from 'node:assert/strict';
import { Session, native } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const source = fileURLToPath(new URL('./01-round-trip.lisp', import.meta.url));
const trial = mode => {
  const dir = mkdtempSync(join(tmpdir(), 'cl-020-'));
  let session, files, result = '';
  try {
    if (mode === 'SBCL') {
      result = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
        '--disable-debugger', '--script', source], { cwd: dir, encoding: 'utf8' });
    } else {
      files = nodeFiles(dir);
      session = new Session().files(files);
      if (mode === 'native') session.use(native(nativeWindow));
      session.output(text => { result += text; });
      session.evaluate(readFileSync(source, 'utf8'), '01-round-trip.lisp');
      const calls = session.describe().native.invocations;
      assert.equal(calls > 0, mode === 'native');
      console.log('INVOCATIONS', mode, calls);
    }
    console.log(mode + ' layout file ' + JSON.stringify(readFileSync(join(dir, 'layout.sexp'), 'utf8')));
    console.log(result);
    return result;
  } finally {
    session?.close();
    files?.close();
    rmSync(dir, { recursive: true, force: true });
  }
};

const vm = trial('vm'), generated = trial('native');
assert.equal(vm, generated);
trial('SBCL');
