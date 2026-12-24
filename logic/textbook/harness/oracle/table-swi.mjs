// The rows of Prolog.TABLE in SWI-Prolog: node table-swi.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import SWIPL from 'swipl-wasm';

createRequire(import.meta.url)('../load.js')(5);
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
let same = 0;
for (const [i, row] of Prolog.TABLE.entries()) {
  let printed = '';
  const print = (s) => { printed += s + '\n'; };
  const swi = await SWIPL({ arguments: ['-q', '-f', 'none', '--traditional'], print, printErr: print });          // a new system for each row
  const ask = (q) => { const a = swi.prolog.query(q).once(); if (a.error) throw Error(a.message + printed); return a; };
  swi.FS.writeFile('/table.pl', read('table.pl'));
  ask("consult('/table.pl'), set_prolog_flag(user:double_quotes, chars)");
  let program = row.program || '';
  if (/:- module\(/.test(program)) {                      // one text with several modules: a file for each
    let main = '';
    for (const part of program.split(/(?=:- module\()/)) {
      const m = /^:- module\((\w+)/.exec(part);
      if (m && m[1] !== 'user') swi.FS.writeFile(`/${m[1]}.pl`, part); else main += part.replace(/^:- module\(user.*\n?/, '');
    }
    swi.FS.writeFile('/main.pl', main.replace(/use_module\((\w+)\)/g, "use_module('/$1.pl')"));
    ask("set_prolog_flag(double_quotes, chars), load_files(user:'/main.pl', [silent(true)])");
    program = '';
  }
  swi.FS.writeFile('/program.txt', program);
  swi.FS.writeFile('/goal.txt', row.goal);
  const { O } = ask("read_file_to_string('/program.txt', P, []), read_file_to_string('/goal.txt', G, []), driver:row(P, G, O)"), got = String(O?.v ?? O);
  if (got === row.expect) same++;
  else console.log(`${i} [${row.group}] ${JSON.stringify((row.program || '').slice(0, 60))} ?- ${row.goal}\n   book ${row.expect}\n   SWI  ${got}`);
}
console.log(`SWI-Prolog agrees on ${same} of ${Prolog.TABLE.length} rows`);
