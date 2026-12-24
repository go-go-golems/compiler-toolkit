// How often does a random program show the design mistake of diary Step 5? The mistake is planted in a copy of the app:
// call/1, once/1 and \+/1 are expanded when the program is compiled even if their argument has a variable in the place of
// a goal. The copy also gets the first version of the generator, before it had goals that aim at the mistake.
//   node --conditions=ctk-source --stack-size=4000 16-what-a-generator-shows.ts first|today SEED COUNT
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [version = 'first', seed = '91', count = '100'] = process.argv.slice(2), app = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), copy = `${app}planted-${process.pid}/`;
process.on('exit', () => rmSync(copy, { recursive: true, force: true }));
for (const dir of ['src', 'test']) cpSync(app + dir, copy + dir, { recursive: true });
const change = (file: string, changes: [string, string][]) => {
  let s = readFileSync(copy + file, 'utf8');
  for (const [from, to] of changes) { if (s.split(from).length !== 2) throw Error(`${file}: ${from}`); s = s.replace(from, () => to); }
  writeFileSync(copy + file, s);
};
change('src/clauses.ts', [["const closed = (t: Term): boolean => t.type !== 'var' && (OPEN.has(keyOf(t)) ? args(t).every(closed) : isBody(t));", "const closed = (t: Term): boolean => t.type !== 'var' && isBody(t);"]]);
if (version === 'first') change('test/random.ts', [
  ["const own = () => next() < .4 ? `${next() < .4 ? '!' : g()}, ${g()}` : g();", 'const own = g;'],
  ['if (d && x < .685) return', 'if (d && x < .69) return'],
  [/^    if \(d && x < \.70\).*\n/m.exec(readFileSync(copy + 'test/random.ts', 'utf8'))![0], ''],
]);
const { sources, numbers, expected, found, written } = await import(copy + 'test/random.ts'), { readProgram } = await import(copy + 'src/index.ts'), { load, hasCycle, text } = await import(copy + 'test/reference.ts');
const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');

/** the machine of the textbook's Chapter 9, with which the first 2,000 programs were compared */
function chapter9({ source, goal }: { source: string; goal: string }, vars: string): string[] | undefined {
  const out: string[] = [];
  try {
    const { machine, vars: all } = load(source, `${goal}, R = r(${vars})`), r = all.filter((v: any) => v.name === 'R');
    while (out.length < 30 && machine.next()) { const values = machine.values(r); if (values.some(hasCycle)) return; out.push(text(values)); }
  } catch (e: any) { if (!e.term) return; out.push('error ' + text([e.term])); }
  return out;
}
const program = sources(numbers(+seed)), n = { compared: 0, system: 0, chapter9: 0, references: 0 }, first = { system: -1, chapter9: -1 };
for (let i = 0; i < +count; i++) {
  const p = program(), read = { clauses: readProgram(p.source).clauses, goals: readProgram(`q :- ${p.goal}.`).clauses[0].body };
  const five = expected(read), nine = chapter9(p, p.goal.slice(3, -1)), got = found(read, 'mid', {}, false);
  if (typeof five === 'string' || typeof got === 'string' || !nine) continue;
  n.compared++;
  if (same(five) !== same(nine)) n.references++;
  for (const [which, want] of [['system', five], ['chapter9', nine]] as const) if (same(got) !== same(want)) { n[which]++; if (first[which] < 0) first[which] = i; }
}
console.log(`${version} generator, seed ${seed}: ${n.compared} of ${count} programs compared. With the mistake, ${n.system} differ from the complete system (the first is number ${first.system}), ${n.chapter9} from the machine of Chapter 9 (the first is number ${first.chapter9}). The two references differ on ${n.references}.`);
