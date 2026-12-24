// The rows of Prolog.TABLE in Trealla Prolog: node table-trealla.mjs
// Its answers come as text, with what the goal wrote in front, so the comparison ignores the names of variables.
import { createRequire } from 'node:module';
import { load, Prolog } from 'trealla';

createRequire(import.meta.url)('../load.js')(5);
const { TABLE } = globalThis.Prolog;
await load();
const norm = (s) => { const m = new Map(); return s.replace(/'(?:[^'\\]|\\.)*'|\b[A-Z_][A-Za-z0-9_]*(?! = )(?![A-Za-z0-9_( ]* = )/g, (t) => t[0] === "'" ? t : (m.has(t) || m.set(t, 'v' + (m.size + 1)), m.get(t))); };
const kind = (t) => { const m = /^error\((.*),[^,]*(?:\([^()]*\))?[^,()]*\)$/s.exec(t); return m ? m[1].replace(/^syntax_error\(.*$/s, 'syntax_error') : t; };
let same = 0, asked = 0;
for (const [i, r] of TABLE.entries()) {
  if (r.group === 'modules') continue;                    // its rows have several modules in one text
  asked++;
  const pl = new Prolog({ quiet: true });
  let got = '', out = '';
  try {
    await pl.consultText(':- set_prolog_flag(double_quotes, chars).\n:- use_module(library(lists)).\n' + (r.program || ''));
    const answers = []; let end = '';
    for await (const a of pl.query(r.goal.replace(/\s*$/, '') + ' .', { format: 'prolog' })) {
      let t = String(a).trim();
      // the text form puts what the goal wrote in front of the answer
      const m = /^([\s\S]*?)((?:true|false|[A-Z_]\w* = [\s\S]*|error\([\s\S]*|Error:[\s\S]*|throw\([\s\S]*)\.?|)$/.exec(t);
      out += m[1]; t = m[2].replace(/\.$/, '');
      if (/^Error: syntax/.test(t)) { end = 'error syntax_error'; break; }
      if (/^error\(/.test(t)) { end = 'error ' + kind(t); break; }
      if (t === 'false' || t === '') { if (t === '' && out) answers.push('yes'); break; }
      answers.push(t === 'true' ? 'yes' : t);
      if (answers.length === 6) { end = '...'; break; }
    }
    got = [...(out ? ['writes ' + out] : []), ...(answers.length ? [answers.join(' ; ')] : []), ...(end ? [end] : answers.length ? [] : ['no'])].join(' ; ');
  } catch (e) { got = 'THROW ' + String(e.message ?? e).slice(0, 160); }
  if (norm(got) === norm(r.expect)) same++;
  else console.log(`${i} [${r.group}] ${JSON.stringify((r.program || '').slice(0, 60))} ?- ${r.goal}\n   book    ${r.expect}\n   Trealla ${got}`);
}
console.log(`Trealla agrees on ${same} of ${asked} rows`);
process.exit(0);
