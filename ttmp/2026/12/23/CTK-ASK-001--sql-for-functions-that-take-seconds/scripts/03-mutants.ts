// 03-mutants.ts — do the tests notice when something is wrong? Each entry breaks one line of a copy of apps/ask, and
// the copy's tests have to fail:
//
//   cd apps/ask && node ../../ttmp/2026/12/23/CTK-ASK-001--sql-for-functions-that-take-seconds/scripts/03-mutants.ts [words]
//
// With words, only those whose description has them.
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..'), 'apps/ask'), copy = join(app, 'mutant.tmp');
const MUTANTS: [what: string, file: string, from: string, to: string][] = [
  ['a seat that is given back is not handed on', 'runtime.ts', "    c.bump(seat, -1, SEAT.live);\n    this.offer(c, seat, work, room);\n    c.set(this.h.check, 1);", "    c.bump(seat, -1, SEAT.live);\n    c.set(this.h.check, 1);"],
  ['a row that gets no seat keeps those of other limits', 'lower.ts', 'if (key.length) drop(env);\n          else b.ret();', 'b.ret();'],
  ['a distinct above a limit gives its seats to whoever is first to know its answer', 'lower.ts', "has to wait for its turn\n        return produce(ends(v), env0 => inOrder(env0, env => {", "has to wait for its turn\n        return produce(ends(v), env0 => ((e: Env, f: Next) => f(e))(env0, env => {"],
  ['no row waits for its turn', 'lower.ts', 'if (!env.asked) return next(env);', 'if (env) return next(env);'],
  ['seats are taken back when a query looks less far ahead', 'mid.ts', 'ahead = h.most): X', 'ahead = h.ahead): X'],
  ['a row that waits at one limit is let through by another', 'runtime.ts', 'c.eq(c.and(state, PASSED | SITE), PASSED | site)', 'c.ne(c.and(state, PASSED), 0)'],
  ['a row that passed ahead of time counts at once', 'mid.ts', "return c.if(c.get(h.most), () => {", "return c.if(c.value(0, 'i32'), () => {"],
  ['a row can be certain before free seats are handed on', 'mid.ts', "      did(rt.ready(c));\n", "      did(rt.ready(c));\n      for (const s of stops.filter(s => s.kind === 'confirm')) did(rt.sure(c, seatOf(s.attrs.on).kind, Math.min(s.attrs.on.count, 0x7fffffff), site.get(s.attrs.then)!));\n"],
  ['seats of the second kind are handed out first', 'mid.ts', 'for (const s of kinds) did(rt.grant(', 'for (const s of [...kinds].reverse()) did(rt.grant('],
  ['the engine waits for calls that nobody wants', 'engine.ts', "return word('unanswered') < before;", 'return false;'],
  ['every call counts as wanted', 'runtime.ts', "        c.if(c.not(c.and(c.load(l.v, LINE.state), DONE)), () => c.ret(c.value(1, 'i32')));\n        l.v = c.load(l.v, LINE.link);", "        c.if(c.value(1, 'i32'), () => c.ret(c.value(1, 'i32')));\n        l.v = c.load(l.v, LINE.link);"],
  ['functions are asked about NULL', 'lower.ts', 'args.filter(x => canBeNull(x, nullable))', 'args.filter(x => !canBeNull(x, nullable) && !x)'],
  ['calls that were out are not made again after a query was saved', 'memory.ts', 'if (state !== ASKED && state !== QUEUED) continue;', 'if (state !== QUEUED) continue;'],
  ['the first value that a row needs later is not written down', 'cut.ts', 'for (const v of values) if (here.has(v)) b.save(', 'for (const v of values.slice(1)) if (here.has(v)) b.save('],
  ['the sort does not keep the order of equal rows', 'runtime.ts', "if (i === xs.length - 1) c.ret(c.op('i32.gt_s', o, 0));", "if (i === xs.length - 1) c.ret(c.op('i32.ge_s', o, 0));"],
  ['ties forget the rows that OFFSET passes over', 'late.ts', '{ count: l.count + l.skip, skip: 0, ties:', '{ count: l.count, skip: 0, ties:'],
  ['a distinct hands out seats before a row knows its key', 'late.ts', "if (!first?.canFail || keys.some(k => [...reads(k.expr)].some(id => !known!.has(id)))) continue;", 'if (!first?.canFail || !known) continue;'],
  ['a group for 0 and one for -0', 'runtime.ts', "c.op('f64.add', x, 0), NaN, 'f64'", "x, NaN, 'f64'"],
  ['MAX over a slow condition takes the first row that passes in the order of the table', 'late.ts', "desc: a.fn === 'max'", 'desc: false'],
  ['a condition that can be NULL ends an OR', 'bind.ts', "return mayBeNull(e) ? call('coalesce', [open, TRUE], 'boolean', e.at) : open;", 'return open;'],
];
const chosen = MUTANTS.filter(([what]) => what.includes(process.argv[2] ?? ''));
let missed = 0;
for (const [what, file, from, to] of chosen) {
  rmSync(copy, { recursive: true, force: true });
  for (const d of ['src', 'test', 'examples']) cpSync(join(app, d), join(copy, d), { recursive: true });
  const path = join(copy, 'src', file), source = readFileSync(path, 'utf8');
  if (source.split(from).length !== 2) throw new Error(`${file} has not exactly one "${from}"`);
  writeFileSync(path, source.replace(from, () => to));
  let by = '';
  // in one process, so that a copy that runs for ever can be stopped
  for (const t of ['engine', 'sql', 'stages']) {
    const { status, stdout } = spawnSync(process.execPath, ['--conditions=ctk-source', '--test-reporter=tap', join(copy, `test/${t}.test.ts`)], { encoding: 'utf8', timeout: 180_000, killSignal: 'SIGKILL' });
    if (status !== 0) { by = `${t}: ${/^not ok \d+ - (.*)$/m.exec(stdout)?.[1] ?? 'it does not end'}`; break; }
  }
  if (!by) missed++;
  console.log(`${by ? 'noticed' : 'MISSED '}  ${what}${by ? `\n         ${by}` : ''}`);
}
rmSync(copy, { recursive: true, force: true });
console.log(`${chosen.length - missed} of ${chosen.length} noticed`);
if (missed) process.exitCode = 1;
