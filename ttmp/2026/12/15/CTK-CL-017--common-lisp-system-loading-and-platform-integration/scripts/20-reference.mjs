import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Use the archive's unmodified build_asdf recipe on the SBCL side.
export function reference(dir, scriptName) {
  const source = file => readFileSync(join(dir, 'cl-asdf', file), 'utf8');
  const script = source('make-asdf.sh');
  const parts = ['header_lisp','driver_lisp','defsystem_lisp'].flatMap(key =>
    script.match(new RegExp('^'+key+'="([^"]+)"','m'))[1].split(' '));
  writeFileSync(join(dir, 'asdf.lisp'), parts.map(source).join(''));
  writeFileSync(join(dir, 'check.lisp'), readFileSync(new URL(scriptName, import.meta.url)));
  return execFileSync('sbcl', ['--noinform', '--no-sysinit','--no-userinit','--disable-debugger',
    '--script','check.lisp'], { cwd: dir, encoding:'utf8' });
}
