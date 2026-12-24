// Each part of the store on which the answers or the memory depend is left out or done in the wrong order, one at a time, in a copy of
// the app. Which random program is the first one that shows it, and which of the app's own tests fail?
//   node --conditions=ctk-source --stack-size=4000 34-planted-mistakes.ts [COUNT] [PART/PARTS] [NAME,…]
// If none of COUNT programs shows the mistake, a quarter of them runs again with a collection at every call, where the store also
// overwrites what it gives back. A mistake can make a program run forever. A program that says nothing for 10 seconds counts as one that
// shows it. A test is stopped after three times what it takes without a mistake, and five seconds.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const OPEN = `'$open'(T), '$fetch'(R, G, Body), '$goal'(Body, B).`;
const MISTAKES: [string, Change[]][] = [
  ['nothing is wrong', []],
  // the two rules of order
  ['order: `$erase` calls `settle` before it looks at `died`', [['store.ts', "    c.branchOut(b['i64.ne'](long(c, r, REC.died), never(c)), done);\n", "    c.call(f.settle);\n    c.branchOut(b['i64.ne'](long(c, r, REC.died), never(c)), done);\n"]]],
  ['order: `$next` looks for N when the clause has run', [['library.ts', "'$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).\n'$stored'(G) :- '$changes'", "'$run_clause'(1, R, T, G, B).\n'$stored'(G) :- '$changes'"],
    ['library.ts', `'$run_clause'(_, R, T, G, B) :- ${OPEN}\n'$run_clause'(R, _, T, G, B) :- '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).`, `'$run_clause'(_, R, _, G, B) :- '$fetch'(R, G, Body), '$goal'(Body, B).\n'$run_clause'(_, R, T, G, B) :- '$next'(R, T, G, N), N > 0, '$run_clause'(N, N, T, G, B).`]]],
  ['order: `$open` runs after `$fetch`', [['library.ts', OPEN, `'$fetch'(R, G, Body), '$open'(T), '$goal'(Body, B).`]]],
  ['order: `$open` runs only when the call comes back', [['library.ts', `'$run_clause'(_, R, T, G, B) :- ${OPEN}\n'$run_clause'(R, _, T, G, B) :- `, `'$run_clause'(_, R, _, G, B) :- '$fetch'(R, G, Body), '$goal'(Body, B).\n'$run_clause'(R, _, T, G, B) :- '$open'(T), `]]],
  // what a call sees
  ['view: a call sees what was added after it began', [['store.ts', "now = long(c, reader, READER.now);\n    const [r]", "now = long(c, c.i(NOW), 0);\n    const [r]"]]],
  ['view: a call sees the change after it', [['store.ts', "b['i64.le_u'](long(c, r, REC.born), now)", "b['i64.le_u'](long(c, r, REC.born), b['i64.add'](now, b['i64.const'](1n)))"]]],
  ['view: a call does not see what is removed while it runs', [['store.ts', "b['i64.lt_u'](now, long(c, r, REC.died))", "b['i64.eq'](never(c), long(c, r, REC.died))"]]],
  ['view: `asserta/1` puts a clause behind the first one', [['store.ts', "c.branch(b['i32.or'](atEnd, b['i32.eqz'](first)), end, front);", "void atEnd; c.branch(c.i(1), end, front);"]]],
  ['view: the kind of a variable in a clause is compared', [['store.ts', "b['i32.or'](b['i32.or'](b['i32.eqz'](key), b['i32.eqz'](other)), c.eq(key, other))", "b['i32.or'](b['i32.eqz'](key), c.eq(key, other))"]]],
  // when a clause is given back
  ['freeing: at once, whoever reads', [['store.ts', "    reads(newest, now);\n", "    c.branchOut(c.i(1), now);\n"]]],
  ['freeing: it waits for the newest call instead of the oldest', [['store.ts', '      reads(before, out);\n', '      c.branchOut(c.i(1), out);\n'], ['store.ts', '      reads(jump, step);\n', '      c.branchOut(c.i(1), step);\n']]],
  ['freeing: the far link is taken without a look', [['store.ts', '      reads(jump, step);\n', '      c.need(jump, step);\n']]],
  ['freeing: a call that began at the change after the clause was added does not count', [['store.ts', "c.need(b['i64.ge_u'](long(c, x, READER.now), born), no);", "c.need(b['i64.gt_u'](long(c, x, READER.now), born), no);"]]],
  ['freeing: a reader is over as soon as it is the newest choice point', [['store.ts', "c.branch(c.b['i32.gt_u'](choice, c.get(G.b)), over, below);", "c.branch(c.b['i32.ge_u'](choice, c.get(G.b)), over, below);"]]],
  ['freeing: only the address of the choice point is compared', [['store.ts', '      c.branchOut(c.eq(c.load(choice), c.load(last, READER.alt)), out);\n      c.goto(over);\n', '      c.goto(out);\n']]],
  ['freeing: a call that goes on leaves the newer readers', [['store.ts', '        c.branchOut(c.eq(last, reader), out);\n', '        c.branchOut(c.i(1), out);\n']]],
  ['freeing: `first` stays at a removed clause', [['store.ts', "c.need(x, out); c.branchOut(b['i64.eq'](long(c, x, REC.died), never(c)), out); return", "c.branchOut(c.i(1), out); return"]]],
  // room
  ['room: nobody asks for room in the heap for the copy', [['compile.ts', '        ask(c, s.h, c.load(r0, REC.bytes), full);\n', '']]],
  ['room: a full store keeps the side area', [['store.ts', "    c.setWord(at.side, start);\n    const quick", "    const quick"]]],
  ['room: a full store is found after the predicate has changed', [['store.ts', "    c.call(f.settle);\n    const slow", "    c.call(f.settle);\n    c.store(c.call(f.proc, c.deref(head)), c.i(1), PROC.kind);\n    const slow"]]],
  ['room: free neighbours stay apart', [['store.ts', "    c.branchOut(isUsed(c, z), left, x, n);\n", "    c.branchOut(c.i(1), left, x, n);\n"]]],
  ['room: only a larger class is looked at', [['store.ts', '    c.branchOut(fits(first), take, first);\n', ''], ['store.ts', "c.loop('block', [first], ([x], out) => { c.need(x, out); c.branchOut(fits(x), take, x);", "c.loop('block', [first], ([x], out) => { c.branchOut(c.i(1), out);"]]],
  // the beginning
  ['start: the predicates keep what the last run knew', [['compile.ts', "    images.forEach((bytes, i) => {\n", "    images.slice(0, 1).forEach((bytes, i) => {\n"]]],
];
/** the app's tests whose programs are fixed */
const TESTS = ['a stored body', 'a call sees', 'no clause is kept', 'a loop that changes', 'a full store', 'a large clause', 'a program that changes no'];
const root = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), [count = '200', part = '0/1', only = ''] = process.argv.slice(2);
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3]);
else {
  const [k, parts] = part.split('/').map(Number);
  let copy = '';
  const end = () => { if (copy) rmSync(copy, { recursive: true, force: true }); };
  process.on('exit', end);
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
  if (!k) console.log(`| Left out or changed | The first of ${count} random programs that shows it | Tests that fail |\n|---|---|---|`);
  for (const [name, changes] of MISTAKES) for (const [file, from] of changes) { const n = readFileSync(`${root}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }
  const normal: number[] = [];
  for (const t of TESTS) { const start = performance.now(); if (!await passes(root, t, 120000)) throw Error(`${t} fails without a mistake`); normal.push(performance.now() - start); }
  for (const [i, [name, changes]] of MISTAKES.entries()) {
    if (i % parts !== k || !only.split(',').some(x => name.includes(x))) continue;
    copy = `${root}planted-${process.pid}-${i}/`;
    for (const dir of ['src', 'test', 'bench']) cpSync(root + dir, copy + dir, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const { prolog } = await import(copy + 'src/index.ts');
    if (prolog.open(':- dynamic(p/1).\np(1).', { engine: 'mid', plan: false }).query('assertz(p(2)), p(X)').all().length !== 2) throw Error(name);          // it has to compile, and a simple goal has to work
    let shown = '';
    for (const [kind, n] of [['plain', +count], ['stress', +count >> 2]] as const) if (!shown) { const i = await run(copy, kind, n); if (i < n) shown = `${i + 1}${kind === 'plain' ? '' : ', with collections'}`; }
    const failed: string[] = [];
    for (const [k, t] of TESTS.entries()) if (!await passes(copy, t, Math.ceil(3 * normal[k] + 5000))) failed.push(t);
    end(); copy = '';
    console.log(`| ${name} | ${shown || 'none'} | ${failed.join(', ') || 'none'} |`);
  }
}

/** Run node, and give up when it says nothing for so long. */
function node(args: string[], silence: number, env: object, line: (text: string) => void = () => {}): Promise<boolean> {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }), stop = () => child.kill('SIGKILL');
    let timer = setTimeout(stop, silence);
    process.once('exit', stop);
    child.stdout.on('data', d => { if (line.length) { clearTimeout(timer); timer = setTimeout(stop, 10000); } line(String(d)); });
    child.on('close', code => { clearTimeout(timer); process.off('exit', stop); done(code === 0); });
  });
}
/** without `--test`, which would start a process of its own that goes on when this one is stopped */
function passes(app: string, pattern: string, timeout: number): Promise<boolean> { return node(['--test-name-pattern=' + pattern, `${app}test/store.test.ts`], timeout, { NODE_TEST_CONTEXT: undefined, TK_CHECKS: '0' }); }
/** the number of the first random program that shows a mistake, or n */
async function run(copy: string, kind: string, n: number): Promise<number> {
  let text = '';
  await node([fileURLToPath(import.meta.url), kind, String(n)], 30000, { PLANTED: copy }, d => { text += d; });
  const lines = text.split('\n').slice(0, -1), bad = lines.findIndex(l => l.endsWith(' 1'));
  return bad < 0 ? lines.length : bad;
}

/** Print for each program whether it shows the mistake, up to the first one that does. The seeds are the numbers of the programs. */
async function one(copy: string, kind: string, n: number) {
  const { compareChanges } = await import(copy + 'test/random.ts');
  for (let i = 0, bad = false; i < n && !bad; i++) {
    try { compareChanges('mid', 508 + i, 1, kind === 'stress' ? { collect: 'stress' } : {}); } catch { bad = true; }
    console.log(`${i} ${+bad}`);
  }
}
