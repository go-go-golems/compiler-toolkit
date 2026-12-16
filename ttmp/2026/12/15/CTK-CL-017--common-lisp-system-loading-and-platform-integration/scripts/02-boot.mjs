import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const base = join(process.argv[2],'cl-asdf');
const text = file => readFileSync(join(base,file),'utf8');
const script = text('make-asdf.sh');
const parts = ['header_lisp','driver_lisp','defsystem_lisp'].flatMap(key =>
  script.match(new RegExp('^'+key+'="([^"]+)"','m'))[1].split(' '));
const source = parts.map(text).join('');
const s = new Session().readEval();
try {
  console.log('Sources',parts.length,'code units',source.length,'first',parts[0],'last',parts.at(-1));
  const print = printer(s.world);
  console.log('features',print.print(s.evaluate('*features*')[0]));
  let last = '';
  s.observe(e=>{ last = e.operator; });
  try {
    s.evaluate(source,'asdf.lisp');
    console.log('ASDF',print.print(s.evaluate('(asdf:asdf-version)')[0]));
  } catch(err) {
    console.log('before boot',String(err).slice(0,700),'last expansion',last);
    console.log(err.stack?.split('\n').slice(0,6).join('\n').slice(0,900));
  }
} finally { s.close(); }
