// Would the tests see a mistake in the subtle parts of the built-in predicates? Each one is planted in a copy of the app, alone,
// and the tests that belong to the part run on the copy, with TK_CHECKS=1.
//   node scripts/04-planted-mistakes.mjs [a part of a name, or several with | between them]
// The copy lies in a temporary folder, which is removed at the end and also when the script is stopped. Two mistakes at a time.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../../../', import.meta.url)), app = join(root, 'apps/prolog');
/** what is wrong; file, text, other text; the name of the tests in builtins.test.ts */
const MISTAKES = [
  ['nothing', [], 'terms and their parts|atoms and numbers|a name that is made|room|the order of terms|a million'],
  ['room: copy_term/2 does not ask for room', [['library.ts', "'$push'(T, S), '$ask'(S), '$copied'(C, S)", "'$push'(T, S), '$copied'(C, S)"]], 'terms and their parts|room'],
  ['room: term_variables/2 does not ask for room', [['library.ts', "'$free'(N, T), '$room'(N), '$listed'", "'$free'(N, T), '$listed'"]], 'terms and their parts|room'],
  ['room: a walk through two terms does not see the trail', [['walk.ts', 'const top = c.add(sp1, -12);\n    apart(c, top, full);\n', "const top = c.add(sp1, -12);\n    c.branchOut(c.b['i32.lt_u'](top, c.i(8)), full);\n"]], 'a million|room'],
  ['room: a walk through one term does not see the trail', [['walk.ts', 'const top = c.add(sp1, -8);\n    apart(c, top, full);\n', "const top = c.add(sp1, -8);\n    c.branchOut(c.b['i32.lt_u'](top, c.i(8)), full);\n"]], 'a million|room'],
  ['symbols: a new text is in no bucket', [['names.ts', '    c.store(bucket, text);\n', '']], 'atoms and numbers|a name that is made'],
  ['symbols: a new functor is not in the chain of its name', [['names.ts', '    c.store(first, r, SYM.next);\n', '']], 'terms and their parts|a name that is made'],
  ['symbols: the names of the program are in no bucket', [['names.ts', 'c.bind(first); c.call(f.index); c.goto(have);', 'c.bind(first); c.goto(have);']], 'atoms and numbers|a name that is made'],
  ['symbols: no room is kept for names that exist', [['names.ts', 'const SPARE = 4096;', 'const SPARE = 0;']], 'room'],
  ['symbols: a new row has no function', [['names.ts', 'c.store(r, c.i(none()), SYM.slot); c.store(r, cell, SYM.name);', 'c.store(r, cell, SYM.name);']], 'a name that is made'],
  ['order: names before the number of arguments', [['walk.ts', "c.branch(c.eq(n, m), names, arities);", 'c.branch(c.eq(n, n), names, arities);']], 'the order of terms'],
  ['order: a list is smaller than every structure', [['walk.ts', 'c.bind(left); c.goto(functors, c.i(DOT), c.load(y, -STR));', 'c.bind(left); c.ret(c.i(-1));']], 'the order of terms'],
  ['variables: they keep the marks', [['walk.ts', "    const n = b['i32.shr_u'](b['i32.sub'](c.get(G.tr), mark), c.i(2));\n    c.call(rt.undo, mark);", "    const n = b['i32.shr_u'](b['i32.sub'](c.get(G.tr), mark), c.i(2));"]], 'terms and their parts'],
];
const only = process.argv[2] ?? '', temp = mkdtempSync(join(tmpdir(), 'planted-')), children = new Set();
const clean = () => { for (const child of children) child.kill('SIGKILL'); rmSync(temp, { recursive: true, force: true }); };
process.on('exit', clean);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));

const todo = MISTAKES.filter(([name]) => RegExp(only).test(name)).entries();
console.log('| Planted | Tests | that fail | s |\n|---|---:|---|---:|');
await Promise.all([0, 1].map(async () => {
  for (const [i, [name, changes, pattern]] of todo) {
    const copy = join(temp, String(i)), start = performance.now();
    mkdirSync(join(copy, 'apps'), { recursive: true });
    for (const dir of ['node_modules', 'packages', 'logic']) symlinkSync(join(root, dir), join(copy, dir));
    cpSync(app, join(copy, 'apps/prolog'), { recursive: true, filter: path => !path.includes('node_modules') });
    for (const [file, from, to] of changes) {
      const path = join(copy, 'apps/prolog/src', file), s = readFileSync(path, 'utf8');
      if (s.split(from).length !== 2) throw Error(`${name}: ${s.split(from).length - 1} times in ${file}`);
      writeFileSync(path, s.replace(from, () => to));
    }
    const { code, out } = await run(['--conditions=ctk-source', '--stack-size=4000', '--test', '--test-isolation=none', '--test-reporter=tap', `--test-name-pattern=${pattern}`, 'test/builtins.test.ts'], join(copy, 'apps/prolog'));
    const failed = [...out.matchAll(/^ *not ok \d+ - (?!test\/|\/)(.*)$/gm)].map(m => m[1]), tests = out.match(/^# tests (\d+)/m)?.[1], why = out.match(/^ *error: (?:\|-\n *)?(.*)$/m)?.[1];
    console.log(`| ${name} | ${tests} | ${failed.join('; ') || (code ? `status ${code}` : 'none')}${why ? `: \`${why.slice(0, 110)}\`` : ''} | ${((performance.now() - start) / 1000).toFixed(0)} |`);
    rmSync(copy, { recursive: true, force: true });
  }
}));

function run(args, cwd) {
  return new Promise(done => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, TK_CHECKS: '1', NODE_TEST_CONTEXT: undefined }, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    const timer = setTimeout(() => child.kill('SIGKILL'), 300_000);
    let out = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d; });
    child.on('close', (code, signal) => { clearTimeout(timer); children.delete(child); done({ code: code ?? signal, out }); });
  });
}
