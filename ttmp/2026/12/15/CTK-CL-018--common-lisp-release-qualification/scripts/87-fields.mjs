import { Session } from '@go-go-golems/ctk-common-lisp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const source = fileURLToPath(new URL('./87-fields.lisp', import.meta.url));
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', source], { encoding: 'utf8' });
console.log('SBCL\n' + reference);
const s = new Session();
let observed = '';
try {
  s.output(text => { observed += text; });
  s.evaluate(readFileSync(source, 'utf8'), '87-fields.lisp');
  console.log('CTK\n' + observed);
} finally { s.close(); }
