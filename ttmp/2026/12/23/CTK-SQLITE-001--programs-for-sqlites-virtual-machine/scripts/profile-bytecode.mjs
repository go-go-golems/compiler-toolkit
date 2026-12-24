// Where does SQLite's interpreter spend its time in the bytecode for `reach`?
//
//   node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/profile-bytecode.mjs [seconds]
//
// Run it from the repository root. The table holds the calls between the functions of the SQLite that answers, as in
// apps/sqlite/examples/calls.ts. A sample every 200 microseconds, sorted by the name of the running function.
import { Session } from 'node:inspector/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const from = createRequire(pathToFileURL('apps/sqlite/package.json'));
const load = name => import(pathToFileURL(from.resolve(name)));
const { buildSQLite, openDatabase } = await load('@go-go-golems/ctk-sqlite/build');
const { rules } = await load('@go-go-golems/ctk-sqlite');
const { decode } = await load('@go-go-golems/ctk-wasm');

const db = openDatabase({ log: console.log });
const module = decode(buildSQLite());
const imports = module.imports.filter(i => i.desc.kind === 'func').length;
const used = new Set();
const names = new Map([...module.names].map(([i, name]) => [i, used.has(name) ? name + '#' + i : (used.add(name), name)]));
const calls = module.codes.flatMap(({ body }, i) =>
  [...new Set(body.filter(o => o.op === 'call').map(o => o.x))].map(to => [names.get(i + imports), names.get(to)]),
);
db.exec(`CREATE TABLE call(caller TEXT, callee TEXT, PRIMARY KEY(caller, callee)) WITHOUT ROWID;
  INSERT INTO call VALUES ${calls.map(([a, b]) => `('${a}', '${b}')`).join()}`);
const statement = db.prepare(
  rules(db, 'reach(X, Y) :- call(X, Y). reach(X, Z) :- reach(X, Y), call(Y, Z).').get('bytecode'),
);

const GROUPS = [
  ['comparing rows', /RecordCompare|MemCompare|memcmp|strcmp|FindCompare|binCollFunc|CompareString|RecordUnpack/],
  ['the interpreter itself', /^sqlite3VdbeExec$/],
  ['memory', /malloc|^free$|Malloc|Free|memcpy|memmove|memset|Realloc|realloc/],
  ['B-trees', /[Bb]tree|^(?:moveTo|cellSize|ptrmap|insertCell|dropCell|balance|allocate|freeSpace|fillInCell|page|defragment|get(?:AndInit|Overflow)?Page|sqlite3Pager|pcache|rebuildPage|copyNode|cachedCell|computeCell|editPage|saveAll|clearCell)/],
];
const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.setSamplingInterval', { interval: 200 });
await session.post('Profiler.start');
const end = performance.now() + 1000 * Number(process.argv[2] ?? 6);
let runs = 0;
let rows = 0;
do rows = statement.drain().rows;
while (runs++, performance.now() < end);
const { profile } = await session.post('Profiler.stop');

const own = new Map();
const node = new Map(profile.nodes.map(n => [n.id, n.callFrame.functionName || '(no name)']));
profile.samples.forEach((id, i) => {
  const name = node.get(id);
  // `post` is the profiler itself, and names in parentheses are V8's
  if (name !== 'post' && name[0] !== '(') own.set(name, (own.get(name) ?? 0) + profile.timeDeltas[i]);
});
const total = [...own.values()].reduce((a, b) => a + b, 0);
const share = {};
for (const [name, time] of own) {
  const group = GROUPS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'everything else';
  share[group] = (share[group] ?? 0) + time / total;
}
console.log(`${runs} runs, ${rows} rows each, ${profile.samples.length} samples, Node ${process.version}`);
for (const [group, x] of Object.entries(share).sort((a, b) => b[1] - a[1])) console.log((100 * x).toFixed(1).padStart(6) + '%  ' + group);
console.log('\nthe largest functions');
for (const [name, time] of [...own].sort((a, b) => b[1] - a[1]).slice(0, 25))
  console.log(
    ((100 * time) / total).toFixed(1).padStart(6) + '%  ' + name.padEnd(36) + (GROUPS.find(([, p]) => p.test(name))?.[0] ?? 'everything else'),
  );
