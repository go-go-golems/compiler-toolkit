// Break apps/sqlite on purpose, one place at a time, and see what notices.
//
//   node ttmp/2026/12/23/CTK-SQLITE-001--programs-for-sqlites-virtual-machine/scripts/break-on-purpose.mjs [number]...
//
// Run it from the repository root, on a copy or a clean tree: it edits the sources and puts them back. For every change it
// runs random programs first and then the workspace's tests. A change that both miss is either harmless, or a test is
// missing.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = 'apps/sqlite';
const node = (...args) => ({ args: ['--conditions=ctk-source', '--stack-size=4000', ...args] });
const RULES = { name: 'random rules', ...node('test/fuzz.ts', 'rules', '300', '21') };
const SQL = { name: 'random SQL', ...node('test/fuzz.ts', 'sql', '500', '21') };
const TESTS = { name: 'tests', ...node('--test', 'test/ir.test.ts', 'test/sqlite.test.ts') };

const changes = [
  ['an insert reuses a failed search although another way leads to it', 'src/assemble.ts', '      if (b.preds.length !== 1) return false;\n', ''],
  ['parallel moves are done one after another', 'src/assemble.ts', "if (!moves.some(([x]) => !x.is('const') && written.has(registers.of(x))))", 'if (true)'],
  ['values that are needed together share a register', 'src/assemble.ts', '      if ([...a].some(v => [...b].some(w => clashes.get(v)?.has(w)))) continue;\n', ''],
  ['whole numbers in a REAL column come out as integers', 'src/assemble.ts', "?.affinity === 'E'", "?.affinity === 'X'"],
  ['indexes with a condition or another collation are used', 'src/database.ts', 'i.plain && leads(i.path)', 'leads(i.path)'],
  ['rows of a shared agenda all have the first predicate\'s tag', 'src/lower.ts', 'b.const({ value: BigInt(tag) })', 'b.const({ value: 0n })'],
  ['a variable that occurs twice in an atom is not compared', 'src/lower.ts', 'if (x === undefined || mine.has(column)) return;', 'if (x === undefined || mine.has(column) || true) return;'],
  ['only the first predicate of a component is kept for lookups', 'src/lower.ts', 'for (const key of growing.of(p)) {\n          const index', 'for (const key of i ? [] : growing.of(p)) {\n          const index'],
  ['a row meets itself twice', 'src/lower.ts', "if (view === 'old' && taken?.predicate === p)", 'if (false)'],
  ['SeekRowid does not convert its key', 'src/lift.ts', "[typed(read(p3), 'D')]", '[read(p3)]'],
  ['NULL is equal to NULL in =', 'src/lift.ts', 'if (!(o.p5 & 0x80))', 'if (false)'],
  ['Once is ignored', 'src/lift.ts', "if (known.has('once' + pc) || ops[next].op === 'Blob')", "if (ops[next].op === 'Blob')"],
  ['a NULL test is dropped where NULL can be', 'src/passes.ts', 'known.get(x)?.mayBeNull === false', 'true'],
  ['conversions that matter are dropped', 'src/passes.ts', 'known.get(v.args[0])!.kinds.every(k => ALREADY[v.to]?.has(k))', 'true'],
  ['a queue is read in place although it starts again', 'src/passes.ts', 'if (opens.some(v => depthOf(f, v))) continue;', ''],
  ['any lookup counts as a lookup of one key', 'src/lookup.ts', '  return mine.every(v =>', '  return true || mine.every(v =>'],
  ['sets keep rows that are added twice', 'src/storage.ts', 'const guarded = (rows ?? chained) !== null &&', 'const guarded = false && (rows ?? chained) !== null &&'],
  ['sets are compiled although they start again in a loop', 'src/storage.ts', "if (on(c, 'open').some(v => loops.depthOf(v.block!))) refuse", 'if (false) refuse'],
  ['a set that is read in order is compiled', 'src/storage.ts', "    if (read && !anyOrder) refuse('a set that is read in order');\n", ''],
  ['a set lends a list\'s array although the list gets other rows', 'src/storage.ts', "lists.size === 1 && l && on(l, 'insert').length === inserts.length", 'l'],
  ['a lookup compares only the first column of its key', 'src/compile.ts', 'if (!rest.length) {', 'if (true) {'],
  ['sets of bits keep their first size', 'src/compile.ts', 'if (choice.most !== Infinity) {', 'if (false) {'],
  ['a row is appended without room for it', 'src/compile.ts', 'code.equal(at, code.load(this.#relation, 8)),', 'code.equal(code.n(1), code.n(0)),'],
  ['an integer and an equal real are not reported', 'c/ctk-sqlite.c', 'known->eSubtype = 1;', ';'],
  ['added columns have no default', 'c/ctk-sqlite.c', '    if (o->op == OP_Column && tables[o->p1]) ctkDefault(v, tables[o->p1], o->p2);\n', ''],
  ['a statement does not check the schema', 'c/ctk-sqlite.c', '  sqlite3CodeVerifySchema(s, 0);\n', ''],
  ['a match may ask for another key', 'src/lookup.ts', '  return matches.find(', '  return undefined && matches.find('],
];

const only = process.argv.slice(2).map(Number);
const totals = { 'noticed by random programs': 0, 'noticed by a test only': 0, 'not noticed': 0 };
for (const [i, [what, file, from, to]] of changes.entries()) {
  if (only.length && !only.includes(i)) continue;
  const path = join(APP, file);
  const source = readFileSync(path, 'utf8');
  if (source.split(from).length !== 2) throw Error(`${i}: ${file} has ${source.split(from).length - 1} places for it`);
  writeFileSync(path, source.replace(from, () => to));
  try {
    const noticed = [];
    for (const { name, args } of [RULES, SQL, TESTS]) {
      const { status, error, stdout, stderr } = spawnSync(process.execPath, args, {
        cwd: APP,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        timeout: 400_000, // a program with a mistake may never end
        killSignal: 'SIGKILL',
      });
      if (status === 0) continue;
      const said = error
        ? 'it did not end'
        : name === 'tests'
          ? stdout.match(/^not ok .*$/gm)?.join('; ')
          : stderr.trim().split('\n')[0];
      noticed.push(`${name}: ${(said ?? 'it did not run').slice(0, 220)}`);
    }
    const random = noticed.some(x => x.startsWith('random'));
    totals[random ? 'noticed by random programs' : noticed.length ? 'noticed by a test only' : 'not noticed']++;
    console.log(`${String(i).padStart(2)}  ${what}\n    ${noticed.join('\n    ') || 'NOT NOTICED'}`);
  } finally {
    writeFileSync(path, source);
  }
}
console.table(totals);
