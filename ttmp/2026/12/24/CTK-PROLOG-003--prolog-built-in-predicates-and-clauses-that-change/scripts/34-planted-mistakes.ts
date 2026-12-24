// Each part of the store on which the answers or the memory depend is left out or done in the wrong order, one at a time, in a copy of
// the app. How many random programs show it, and which of the app's own tests fail?
//   node --conditions=ctk-source --stack-size=4000 34-planted-mistakes.ts [COUNT] [PART/PARTS] [NAME]
// A mistake can make a program run forever. A random program that says nothing for 10 seconds is stopped, and counts as one that shows
// the mistake; after three of them the rest of the kind is left out: `5 of 9`. A test is stopped after three times what it takes without
// a mistake, and five seconds.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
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
  ['freeing: it waits for the newest call instead of the oldest', [['store.ts', "      reads(jump, step);\n      c.goto(next, jump);\n      c.bind(step);\n      reads(before, out);\n", "      c.goto(step);\n      c.bind(step);\n      c.goto(out);\n"], ['store.ts', "const next = c.label('next', ['i32']), step = c.label('step'), jump = c.load(x, READER.jump), before", "const next = c.label('next', ['i32']), step = c.label('step'), before"]]],
  ['freeing: the far link is taken without a look', [['store.ts', '      reads(jump, step);\n', '      c.need(jump, step);\n']]],
  ['freeing: a call that began at the change after the clause was added does not count', [['store.ts', "c.need(b['i64.ge_u'](long(c, x, READER.now), born), no);", "c.need(b['i64.gt_u'](long(c, x, READER.now), born), no);"]]],
  ['freeing: a reader is over as soon as it is the newest choice point', [['store.ts', "c.branch(c.b['i32.gt_u'](choice, c.get(G.b)), over, below);", "c.branch(c.b['i32.ge_u'](choice, c.get(G.b)), over, below);"]]],
  ['freeing: only the address of the choice point is compared', [['store.ts', '      c.branchOut(c.eq(c.load(choice), c.load(last, READER.alt)), out);\n      c.goto(over);\n', '      c.goto(out);\n']]],
  ['freeing: a call that goes on leaves the newer readers', [['store.ts', '        c.branchOut(c.eq(last, reader), out);\n', '        c.goto(out);\n        c.bind(c.label(\'never\'));\n']]],
  ['freeing: `first` stays at a removed clause', [['store.ts', "c.need(x, out); c.branchOut(b['i64.eq'](long(c, x, REC.died), never(c)), out); return", "c.goto(out); c.bind(c.label('never')); return"]]],
  // room
  ['room: nobody asks for room in the heap for the copy', [['compile.ts', '        ask(c, s.h, c.load(r0, REC.bytes), full);\n', '']]],
  ['room: a full store keeps the side area', [['store.ts', "    c.setWord(at.side, start);\n    const quick", "    const quick"]]],
  ['room: a full store is found after the predicate has changed', [['store.ts', "    c.call(f.settle);\n    const slow", "    c.call(f.settle);\n    c.store(c.call(f.proc, c.deref(head)), c.i(1), PROC.kind);\n    const slow"]]],
  ['room: free neighbours stay apart', [['store.ts', "    c.branchOut(isUsed(c, z), left, x, n);\n", "    c.branchOut(c.i(1), left, x, n);\n"]]],
  ['room: only a larger class is looked at', [['store.ts', '    c.branchOut(fits(first), take, first);\n', ''], ['store.ts', "c.loop('block', [first], ([x], out) => { c.need(x, out); c.branchOut(fits(x), take, x);", "c.loop('block', [first], ([x], out) => { c.goto(out); c.bind(c.label('never'));"]]],
  // the beginning
  ['start: the predicates keep what the last run knew', [['compile.ts', "    images.forEach((bytes, i) => {\n", "    images.slice(0, 1).forEach((bytes, i) => {\n"]]],
];
/** the app's tests whose programs are fixed */
const TESTS = ['a stored body', 'a call sees', 'no clause is kept', 'a loop that changes', 'a full store', 'a large clause', 'a program that changes no'];
const root = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), [count = '25', part = '0/1', only = ''] = process.argv.slice(2), KINDS = [['plain', +count], ['stress', Math.ceil(+count / 2)]] as const;
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3], +process.argv[4]);
else {
  const [k, parts] = part.split('/').map(Number);
  let copy = '';
  const end = () => { if (copy) rmSync(copy, { recursive: true, force: true }); };
  process.on('exit', end);
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
  if (!k) console.log(`| Left out or changed | Random programs of ${count} that show it | of ${KINDS[1][1]}, with a collection at every call | Tests that fail |\n|---|---:|---:|---|`);
  for (const [name, changes] of MISTAKES) for (const [file, from] of changes) { const n = readFileSync(`${root}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }
  const normal = TESTS.map(t => { const start = performance.now(); if (!passes(root, t, 120000)) throw Error(`${t} fails without a mistake`); return performance.now() - start; });
  for (const [i, [name, changes]] of MISTAKES.entries()) {
    if (i % parts !== k || !name.includes(only)) continue;
    copy = `${root}planted-${process.pid}-${i}/`;
    for (const dir of ['src', 'test', 'bench']) cpSync(root + dir, copy + dir, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const row: string[] = [];
    for (const [kind, n] of KINDS) {
      const shown: number[] = [];
      let next = 0;
      for (let runs = 0; next < n && runs < 3; runs++) next = await run(copy, kind, next, n, shown);
      row.push(next < n ? `${shown.length} of ${next}` : String(shown.length));
    }
    const failed = TESTS.filter((t, k) => !passes(copy, t, Math.ceil(3 * normal[k] + 5000)));
    row.push(failed.join(', ') || 'none');
    end(); copy = '';
    console.log(`| ${name} | ${row.join(' | ')} |`);
  }
}

/** without `--test`, which would start a process of its own that goes on when this one is stopped */
function passes(app: string, pattern: string, timeout: number): boolean {
  return spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--test-name-pattern=' + pattern, `${app}test/store.test.ts`], { timeout, killSignal: 'SIGKILL', stdio: 'ignore', env: { ...process.env, NODE_TEST_CONTEXT: undefined, TK_CHECKS: '0' } }).status === 0;
}

/** Run the programs from `next` on in a process of their own. The result is the first one that has not run. */
function run(copy: string, kind: string, next: number, n: number, shown: number[]): Promise<number> {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), kind, String(next), String(n)], { env: { ...process.env, PLANTED: copy }, stdio: ['ignore', 'pipe', 'ignore'] });
    const stop = () => child.kill('SIGKILL');
    let timer = setTimeout(stop, 30000), text = '';
    child.stdout.on('data', d => { clearTimeout(timer); timer = setTimeout(stop, 10000); text += d; });
    child.on('close', () => {
      clearTimeout(timer);
      for (const line of text.split('\n').slice(0, -1)) { const [i, bad] = line.split(' ').map(Number); if (bad) shown.push(i); next = i + 1; }
      if (next < n) shown.push(next++);                   // it was stopped, or the process ended in the middle
      done(next);
    });
  });
}

/** Print for each program from `from` to `to` whether it shows the mistake. The seeds are the numbers of the programs. */
async function one(copy: string, kind: string, from: number, to: number) {
  const { compareChanges } = await import(copy + 'test/random.ts');
  for (let i = from; i < to; i++) {
    let bad = false;
    try { compareChanges('mid', 508 + i, 1, kind === 'stress' ? { collect: 'stress' } : {}); } catch { bad = true; }
    console.log(`${i} ${+bad}`);
  }
}
