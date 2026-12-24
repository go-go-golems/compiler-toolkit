// Each part on which a waiting goal depends is left out or done wrong, one at a time, in a copy of the app. Which of the app's own
// tests with fixed programs fail, and which random program is the first one that shows it?
//   node --conditions=ctk-source --stack-size=4000 04-planted-mistakes.ts [GROUPS] [PART/PARTS] [NAME,…]
// The app comes from a commit (COMMIT, by default HEAD), once, at the start. First it runs without a mistake, and if anything fails
// then, nothing else is run. A mistake can make a program run forever, so there are time limits. What is stopped runs again at once
// without the mistake, and the stop counts only if that takes less than a third of the limit. Otherwise the limit is raised, and it is
// tried again. `*`: noticed because it was stopped. A mistake that does not compile or not pass the verifier is reported as that.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const MISTAKES: [string, Change[]][] = [
  // the moment
  ['moment: what `$unify` binds is not counted', [['machine.ts', 'if (f === this.rt.unify) this.binds++; ', '']]],
  ['moment: no test behind a head', [['compile.ts', 'if (waits && c.binds !== before) wake(c, s, r, 0, 0, full);', 'void before;']]],
  ['moment: no test at the end of a clause', [['compile.ts', 'if (waits && c.binds !== before && wake(', 'if (waits && c.binds !== before && j + 1 < chunk.length && wake(']]],
  ['moment: a function that goes on does not test the heap at its end', [['compile.ts', 'if ((k > 0 || s.resumed) && s.h !== h0)', 'if (k > 0 && s.h !== h0)']]],
  ['moment: `$undo` leaves the register', [['wait.ts', "      c.set(G.tr, mark);\n      c.set(G.woken, c.i(0));\n", "      c.set(G.tr, mark);\n"]]],
  // the trail
  ['trail: a value is noted only for an old variable', [['machine.ts', "this.branch(this.eq(was, r), plain, goals);", "this.branch(this.b['i32.or'](this.eq(was, r), this.b['i32.ge_u'](r, this.get(G.hb))), plain, goals);"]]],
  ['trail: a value is noted without its mark', [['machine.ts', 'this.store(tr, this.add(r, GOT));', 'this.store(tr, r);']]],
  ['trail: a goal that is added is not noted', [['wait.ts', "c.bind(old); push(c, c.add(v, GOALS + ADDED)); c.goto(done);", "c.bind(old); c.goto(done);"]]],
  ['trail: going back leaves the next record', [['wait.ts', "c.store(r, own(c, r)); c.store(r, c.i(NIL), NEXT);", "c.store(r, own(c, r));"]]],
  ['trail: `term_variables/2` notes a variable with goals like a plain one', [['walk.ts', "rt.waits ? c.add(v, b['i32.ne'](c.load(v), v)) : v", 'v']]],
  // two variables
  ['two variables: the younger one refers to the older one, whatever they have', [['walk.ts', 'left = rt.waits ? b.select(younger, plain(x), c.eq(plain(x), plain(y))) : younger;', 'left = younger; void plain;']]],
  // the collector
  ['collector: the goals behind a variable are not marked', [['collect.ts', 'c.branch(waiting.isOwn(c, v), goals,', 'c.branch(c.i(0), goals,']]],
  ['collector: the record of an entry that stays is not marked', [['collect.ts', 'waiting?.stays(c, entry, r, x => c.call(f.mark, x)); ', '']]],
  ['collector: an entry for an added goal that goes is not carried out', [['collect.ts', 'if (waiting) waiting.back(c, entry); else c.store(r, r);', "if (waiting) { const skip = c.label('skip'), go = c.label('go'); c.branch(c.eq(c.tag(entry), 2), skip, go); c.bind(go); waiting.back(c, entry); c.goto(skip); c.bind(skip); } else c.store(r, r);"]]],
  ['collector: the mark of an entry is lost when it moves', [['collect.ts', 'waiting ? c.add(c.call(f.forward, r), c.tag(r)) : c.call(f.forward, r)', "c.call(f.forward, b['i32.and'](r, c.i(-4)))"]]],
  // the library
  ['library: `dif/2` waits only for the first variable', [['library.ts', "'$also'(T, G) :- var(T), !, '$wait'(T, G).\n", '']]],
  ['library: a goal on two variables does not say that it has run', [['library.ts', "'$due'('$dif'(D, X, Y)) :- D = done, '$dif'(X, Y).", "'$due'('$dif'(_, X, Y)) :- '$dif'(X, Y)."]]],
  ['library: `retract/1` does not ask whether the clause is still there', [['compile.ts', "if (waits) c.need(c.call(store.still,", "if (!waits) c.need(c.call(store.still,"]]],
  ['library: `retract/1` finds a clause at the same address, but not its age', [['store.ts', "c.branch(b['i32.or'](b['i32.lt_u'](born[1], then[1]), b['i32.and'](c.eq(born[1], then[1]), b['i32.le_u'](born[0], then[0]))), same, gone);", 'void born; c.branch(c.i(1), same, gone);']]],
];
type Result = 'right' | 'wrong' | 'stopped';
const [groups = '20', part = '0/1', only = ''] = process.argv.slice(2);
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3], +process.argv[4]);
else {
  const app = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), git = (...args: string[]) => execFileSync('git', ['-C', app, ...args], { encoding: 'utf8' }).trim();
  const commit = git('rev-parse', '--short', process.env['COMMIT'] ?? 'HEAD'), folder = mkdtempSync(app + 'planted-') + '/', clean = folder + 'clean/', self = folder + 'run.ts';       // inside the workspace, where its packages are found
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
  mkdirSync(clean);
  execFileSync('bash', ['-c', 'git -C "$1" archive "$2:apps/prolog" src test bench | tar -x -C "$3"', 'bash', git('rev-parse', '--show-toplevel'), commit, clean]);
  cpSync(fileURLToPath(import.meta.url), self);
  const chosen = MISTAKES.filter(([name]) => only.split(',').some(x => name.includes(x)));
  for (const [name, changes] of chosen) for (const [file, from] of changes) { const n = readFileSync(`${clean}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }

  /** the tests with fixed programs: the names of those that fail */
  const tests = async (dir: string, limit: number) => {
    let text = '';
    const result = await node(['--test-skip-pattern=random programs', `${dir}test/wait.test.ts`], limit, { NODE_TEST_CONTEXT: undefined, TK_CHECKS: '0' }, d => { text += d; });
    return { result, failed: [...new Set([...text.matchAll(/^✖ (.*?) \([\d.]+ms\)$/gm)].map(m => m[1]))] };
  };
  const group = async (dir: string, i: number, limit: number) => ({ result: await node([self, 'one', String(i), String(i + 1)], limit, { PLANTED: dir }), failed: [] as string[] });
  const [k, parts] = part.split('/').map(Number), start = performance.now();
  const without = await tests(clean, 600000), base = performance.now() - start;
  if (without.result !== 'right') throw Error(`without a mistake these fail: ${without.failed.join(', ')}`);
  if (await node([self, 'one', '0', groups], 600000, { PLANTED: clean }) !== 'right') throw Error('a random program fails without a mistake');
  const each = (performance.now() - start - base) / +groups;
  if (!k) console.log(`apps/prolog at ${commit}\n\n| Left out or changed | Tests that fail | The first of ${groups} groups of ten random programs that shows it |\n|---|---|---|`);
  console.error(`${commit} without a mistake: everything is right; the tests took ${(base / 1000).toFixed(0)} s, a group ${(each / 1000).toFixed(1)} s`);

  for (const [i, [name, changes]] of chosen.entries()) {
    if (i % parts !== k) continue;
    const copy = `${folder}${i}/`;
    cpSync(clean, copy, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const judge = async (run: (dir: string, limit: number) => Promise<{ result: Result; failed: string[] }>, base: number): Promise<{ bad: boolean; stopped: boolean; failed: string[] }> => {
      for (let limit = 5 * base + 5000; ;) {
        const { result, failed } = await run(copy, limit);
        if (result !== 'stopped') return { bad: result === 'wrong', stopped: false, failed };
        const start = performance.now();
        if ((await run(clean, 600000)).result !== 'right') throw Error(`${name}: the app without a mistake fails`);
        const now = performance.now() - start;
        if (3 * now < limit) return { bad: true, stopped: true, failed };
        limit = 5 * now;
      }
    };
    if (await node([self, 'compiles', '0', '0'], 60000, { PLANTED: copy }) !== 'right') console.log(`| ${name} | it does not compile | |`);
    else {
      const { stopped, failed } = await judge(tests, base);
      let shown = 'none';
      for (let n = 0; n < +groups && shown === 'none';) {
        let text = '';
        const all = await node([self, 'one', String(n), groups], (groups.length + +groups) * 5 * each + 10000, { PLANTED: copy }, d => { text += d; });
        if (all === 'right') break;
        n += text.split('\n').filter(l => l === 'right').length;
        const g = await judge((dir, limit) => group(dir, n, limit), each + 1000);
        if (g.bad) shown = `${n + 1}${g.stopped ? '*' : ''}`; else n++;
      }
      console.log(`| ${name} | ${[...failed, ...stopped ? ['*'] : []].join('; ') || 'none'} | ${shown} |`);
    }
    rmSync(copy, { recursive: true, force: true });
  }
}

function node(args: string[], limit: number, env: object, text: (d: string) => void = () => {}): Promise<Result> {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
    let stopped = false;
    const stop = () => { stopped = true; child.kill('SIGKILL'); }, timer = setTimeout(stop, limit);
    process.once('exit', stop);
    child.stdout.on('data', d => text(String(d)));
    child.on('close', code => { clearTimeout(timer); process.off('exit', stop); done(stopped ? 'stopped' : code === 0 ? 'right' : 'wrong'); });
  });
}
/** Say for each group that it is right, up to the first one that shows the mistake. The seeds are the numbers of the groups. */
async function one(copy: string, kind: string, from: number, to: number) {
  if (kind === 'compiles') { const { prolog } = await import(copy + 'src/index.ts'); prolog.open(':- dynamic(p/1).\np(1).').compile('dif(X, 1), freeze(X, Y = 1), ( retract(p(X)) ; X = 2 ), when(ground(Y), true)'); return; }
  const { compareWaiting } = await import(copy + 'test/waiting.ts');
  for (let i = from; i < to; i++) {
    try { compareWaiting('mid', 7000 + i, 10); } catch { process.exit(1); }
    console.log('right');
  }
}
