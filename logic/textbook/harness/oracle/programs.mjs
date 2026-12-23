// Random programs on the book's compiled machine and in SWI-Prolog: node programs.mjs 300 0
// The same answers, in the same order, and the same error at the end. Arguments: programs of each kind, first seed.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import SWIPL from 'swipl-wasm';

createRequire(import.meta.url)('../load.js')(9);
const [count = 300, seed = 0] = process.argv.slice(2).map(Number), { cmp, con } = L;
const all = [], canonical = (t) => Prolog.canonical(t, { name: () => '_' });
let kind = '', endless = 0;

/** The generators of the checks call this for every program that they make. */
function both(clauses, goals, vars) {
  const answers = [];
  let end = '';
  try {
    const m = new Index.Machine(clauses, goals, { heap: 60000, stack: 20000, limit: 300000 });
    while (answers.length < 25 && m.next()) {
      const values = m.values(vars);
      if (values.some((v) => L.hasCycle(v))) { end = 'cycle'; break; }
      answers.push(canonical(cmp('a', ...values)));
    }
    if (answers.length === 25) end = 'more';
  } catch (x) {
    if (!(x instanceof Control.Ball)) { endless++; return; }          // out of steps or space; SWI-Prolog can hang on such a program
    end = 'error ' + canonical(x.term);
  }
  const names = new Map(), name = (v) => { if (!names.has(v)) names.set(v, 'V' + names.size); return names.get(v); };
  const text = (t) => { names.clear(); return Prolog.canonical(t, { name }); };
  const body = (goals) => goals.length ? goals.reduceRight((rest, g) => cmp(',', g, rest)) : con('true');
  all.push({ kind, answers, end, clauses: clauses.map((c) => text(cmp(':-', c.head, body(c.body)))), goal: text(cmp('q', body(goals), cmp('a', ...vars))) });
}
// A check runs when it is loaded, so its generators are taken out of the text of the file.
function generator(file, name) {
  const source = readFileSync(new URL('../../checks/' + file, import.meta.url), 'utf8'), start = source.indexOf(`function ${name}(`);
  let depth = 0, i = source.indexOf('{', source.indexOf(')', start));
  for (;; i++) { if (source[i] === '{') depth++; if (source[i] === '}' && --depth === 0) break; }
  return Function('L', 'con', 'cmp', 'mkvar', 'C', 'I', 'both', 'all', 'tally', `return ${source.slice(start, i + 1)}`)(L, con, cmp, L.mkvar, Control, Index, both, { same: 0 }, { changes: 0, freed: 0 });
}
kind = 'control'; generator('08.js', 'wild')(5 + seed, count, {});
kind = 'layers'; generator('08.js', 'layered')(3 + seed, count, {}); generator('09.js', 'layered')(3 + seed, count, {});
kind = 'changing'; generator('09.js', 'changing')(1 + seed, count, {});

const say = (s) => console.log('SWI-Prolog:', s);
const swi = await SWIPL({ arguments: ['-q', '--traditional', '--stack-limit=512m'], print: say, printErr: say });
const ask = (q) => { const a = swi.prolog.query(q).once(); if (a.error || !a.success) throw Error(q + ': ' + a.message); };
swi.FS.writeFile('/programs.pl', readFileSync(new URL('programs.pl', import.meta.url), 'utf8'));
ask("consult('/programs.pl'), set_prolog_flag(occurs_check, error)");
swi.FS.writeFile('/in.pl', all.map((o, i) => `t(${i}, [${o.clauses.map((c) => `(${c})`).join(', ')}], ${o.goal}).`).join('\n') + '\n');
ask("fuzz:go('/in.pl', '/out.txt')");

const lines = swi.FS.readFile('/out.txt', { encoding: 'utf8' }).split('\n'), tally = {}, plain = (s) => s.replace(/\s+/g, '').replace(/_\d*/g, '_');
for (let k = 0, shown = 0; k < lines.length - 1;) {
  const o = all[+lines[k++]], end = lines[k++], n = +lines[k++], got = lines.slice(k, k += n);
  const gaveUp = [o.end, end].some((e) => /^(limit|cycle)/.test(e)), m = Math.min(got.length, o.answers.length);
  const prefix = got.slice(0, m).map(plain).join('\n') === o.answers.slice(0, m).map(plain).join('\n');
  const mine = o.end.startsWith('error') ? plain(o.end.slice(6)) : '', theirs = plain((/^(?:error|ball)\((.*)\)$/s.exec(end)?.[1] ?? '').replace(/^'(.*)'$/s, '$1').replace(/\\'/g, "'"));
  const same = prefix && (gaveUp || got.length === o.answers.length && (mine ? theirs && mine.includes(theirs) : !theirs));
  const key = `${o.kind}: ${same ? 'same' : 'DIFFERENT'}${gaveUp ? ' until one side gave up' : ''}`;
  tally[key] = (tally[key] || 0) + 1;
  if (!same && shown++ < 4) console.log(`--- ${o.kind}\n${o.clauses.join('\n')}\n?- ${o.goal}\nbook ${o.answers.slice(0, 8).join(' ')} (${o.answers.length}) ${o.end}\nSWI  ${got.slice(0, 8).join(' ')} (${got.length}) ${end}`);
}
console.log(`${all.length} programs, and ${endless} endless ones left out`, tally);
