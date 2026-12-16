import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session } from '@go-go-golems/ctk-common-lisp';

const root = process.argv[2];
const pkgs = JSON.parse(readFileSync(new URL('01-systems.json',import.meta.url)));
for (const name of Object.keys(pkgs)) {
  const files = readdirSync(join(root,name));
  console.log(name,files.filter(n=>n.endsWith('.asd') || /licen[cs]e|copying/i.test(n)));
}
for (const file of ['cl-asdf/uiop/package.lisp','cl-alexandria/alexandria-1/package.lisp','cl-ppcre/packages.lisp']) {
  const s = new Session();
  try {
    const text = readFileSync(join(root,file),'utf8');
    try {
      s.evaluate(text,file);
      console.log('evaluated',file);
    } catch (err) { console.log(file, String(err).slice(0,750)); }
  } finally { s.close(); }
}
