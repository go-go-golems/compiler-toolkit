#!/usr/bin/env python3
"""Planted mistakes in apps/datalog: each is one change in a copy of the app. Do its tests notice it, the random programs
and the directed ones?
From the repository root: 14-mistakes-in-the-app.py [part of a name …]   (JOBS=3 at the same time, REF=HEAD)"""
import glob, os, re, shutil, signal, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))      # so that a run that is stopped takes its copies away, too
ROOT = os.getcwd(); APP = os.path.join(tempfile.mkdtemp(), 'datalog')
# from a commit, so that the working tree can change meanwhile
subprocess.run('git archive "$REF" apps/datalog | tar -x --strip-components=1 -C "$TO"', shell=True, check=True, env={**os.environ, 'REF': os.environ.get('REF', 'HEAD'), 'TO': os.path.dirname(APP)})
DEAD = "if (t.best) c.branchOut(b['i32.lt_u'](c.add(c.load(c.word(t.heirs!, r)), -1), c.get(hi(t))), skip);"
MISTAKES = {
  # linear memory: groups that start again
  'only the first relation of a group says whether it started again': ('mid.ts', "any(c, predicates.map(q => b['i32.sub'](c.get(base(q)), c.get(was(q)))))", "b['i32.sub'](c.get(base(predicates[0])), c.get(was(predicates[0])))"),
  'a relation with the same rows looks new': ('mid.ts', "c.set(start(t), c.get(count(t)));                              // the same rows", "// the same rows"),
  'a relation that has only gained rows looks as before': ('mid.ts', "c.branchOut(b['i32.ne'](valid(c, t), c.get(size(t))), more);", ""),
  'a group that starts again reads only what is new': ('mid.ts', "for (const d of reads) c.set(start(d), first(c, d));", ""),
  'the marks of the inputs stay moved': ('mid.ts', "reads.forEach((d, k) => c.set(start(d), starts[k]));", ""),
  'a new row in a negated relation is no reason': ('mid.ts', ", ...negated.map(d => b['i32.ne'](c.get(start(d)), c.get(hi(d))))", ""),
  'a lost row in an input is no reason': ('mid.ts', ", ...dependencies.filter(d => losing.has(d.id)).map(d => c.get(lost(d)))", ""),
  'not finds rows from before': ('mid.ts', "c.ret(b['i32.gt_u'](r, first(c, t)));", "c.ret(c.i(1));"),
  'not finds no row that was there before': ('mid.ts', "c.ret(b['i32.gt_u'](r, first(c, t)));", "c.ret(b['i32.gt_u'](r, c.get(start(t))));"),
  'an old row is known to insert': ('mid.ts', "c.branchOut(b['i32.lt_u'](old, c.get(base(t))), behind);", "c.branchOut(c.i(0), behind);"),
  'a row that is found again leaves no heir': ('mid.ts', "c.store(c.word(t.heirs!, old), c.add(c.get(count(t)), 1));", ""),
  'lost is not cleared': ('mid.ts', "c.set(lost(t), c.i(0));", ""),
  'rules with only negated goals run in the first evaluation only': ('mid.ts', "        pass('seed');\n", "        { const no = c.label('no'); c.branchOut(b['i32.eqz'](c.get(FIRST)), no); pass('seed'); c.goto(no); c.bind(no); }\n"),
  'the views begin at row 0': ('mid.ts', "const from = view === 'delta' ? c.get(mark(t)) : first(c, t)", "const from = view === 'delta' ? c.get(mark(t)) : c.i(0)"),
  'negated goals without variables are forgotten': ('mid.ts', "test(plan.absent, never);", ""),
  # linear memory: best values
  'dead rows are read': ('mid.ts', DEAD, ""),
  'a row is dead as soon as it has an heir': ('mid.ts', DEAD, "if (t.best) c.branchOut(c.load(c.word(t.heirs!, r)), skip);"),
  'the old view keeps rows that the delta replaced': ('mid.ts', DEAD, DEAD.replace("c.get(hi(t))", "to")),
  'a visible row is improved in place': ('mid.ts', "c.branchOut(b['i32.lt_u'](old, c.get(hi(t))), seen);", "c.branchOut(b['i32.lt_u'](old, c.get(lo(t))), seen);"),
  'an equal value is better': ('mid.ts', "'i32.ge_s' : 'i32.le_s'", "'i32.gt_s' : 'i32.lt_s'"),
  'values are compared without a sign': ('mid.ts', "'i32.ge_s' : 'i32.le_s'", "'i32.ge_u' : 'i32.le_u'"),
  'a replaced row is not counted': ('mid.ts', "c.set(replaced(t), c.add(c.get(replaced(t)), 1));", ""),
  'replaced rows are still counted after a new start': ('mid.ts', "if (q.best) c.set(replaced(q), c.i(0));", ""),
  'a replaced row does not count as lost': ('mid.ts', "c.set(lost(t), b['i32.or'](c.get(lost(t)), b['i32.lt_u'](old, c.get(start(t)))));", ""),
  'every replaced row counts as lost': ('mid.ts', "c.set(lost(t), b['i32.or'](c.get(lost(t)), b['i32.lt_u'](old, c.get(start(t)))));", "c.set(lost(t), c.i(1));"),
  'not looks only for the key of a best value': ('mid.ts', "if (t.best) c.branchOut(b['i32.ne'](c.load(bestOf(c, t, c.add(r, -1))), xs[t.arity - 1]), absent);", ""),
  'settle does not compare best values': ('mid.ts', "c.branchOut(b['i32.ne'](c.load(bestOf(c, t, r)), c.load(bestOf(c, t, s))), gone);", ""),
  'settle takes the first heir for the last': ('mid.ts', "c.branchOut(b['i32.eqz'](then), last);", "c.branchOut(c.i(1), last);"),
  'settle asks rows that were dead before': ('mid.ts', "c.branchOut(b['i32.le_u'](to, begin), next);               // it was dead", "// it was dead"),
  'a sum wraps around': ('mid.ts', "c.rarely(b['i64.ne'](b['i64.extend_i32_s'](word), wide), () => fail(1, word));", ""),
  'the word of a symbol is added': ('mid.ts', "if (typeof x === 'number' && !integers.has(x)) c.rarely(", "if (typeof x === 'number' && false) c.rarely("),
  'no origin if the value of the pivot is ignored': ('mid.ts', "passed.reduceRight((other, { row, recent }) => b.select(row, other, recent), c.i(0));", "c.i(0);"),
  'a better value in place keeps the first origin': ('mid.ts', "if (t.origins) c.store(c.word(t.origins, old), args[t.arity]);\n", "\n"),
  'an old row as the origin': ('mid.ts', "b.select(row, other, recent)", "row"),
  'after a pause, the group begins again': ('mid.ts', "c.branchOut(b['i32.eq'](paused, c.i(g + 1)), round!);", ""),
  'after a pause, the groups before it run again': ('mid.ts', "if (later) c.branchOut(b['i32.gt_u'](paused, c.i(g + 1)), finished);", ""),
  # linear memory: the host
  'a later heir makes a row of a snapshot dead': ('linear.ts', "if (heir === 0 || heir > end) yield r;", "if (heir === 0) yield r;"),
  'changes does not follow the heirs': ('linear.ts', "for (let heir; (heir = word(memory, heirs, last)) && heir <= now.end;) last = heir - 1;", ""),
  'changes follows one heir': ('linear.ts', "for (let heir; (heir = word(memory, heirs, last)) && heir <= now.end;) last = heir - 1;", "{ const heir = word(memory, heirs, last); if (heir && heir <= now.end) last = heir - 1; }"),
  'changes forgets that values differ': ('linear.ts', "last >= now.base && value(last) === value(r)", "last >= now.base"),
  'dead rows are copied': ('linear.ts', "for (const r of valid(memory, lowered.relations[id], now)) to.set", "for (let r = now.base; r < now.base + now.size; r++) to.set"),
  'the same room again, whatever is in it': ('linear.ts', "2 * before[id].size > room", "false"),
  'dead rows stay for ever': ('linear.ts', "Math.max(size, SPARE)", "Infinity"),
  'dead rows are left behind before every batch': ('linear.ts', "Math.max(size, SPARE)", "0"),
  'an endless line that ends in a sum that is too large': ('linear.ts', "throw this.#endless(next) ?? failure;", "throw failure;"),
  # the database
  'database: a change of a negated relation is no reason': ('incremental.ts', " || negated.some(p => added.has(p.id))", ""),
  'database: negated goals without variables are forgotten': ('execute.ts', "if (free(plan.absent)) visit(0);", "visit(0);"),
  'database: not asks for this row or a better one': ('execute.ts', "!current[a.predicate.id].has(", "!current[a.predicate.id].covers("),
  'database: a replaced row is not lost': ('execute.ts', "if (holder && !all.has(holder, key)) relationOf(lost, id).add(holder);", ""),
  'database: a row that was new in this batch is lost': ('execute.ts', "if (holder && !all.has(holder, key))", "if (holder)"),
  'database: no origin if the value of the pivot is ignored': ('execute.ts', "plan.passes[k] === plan.pivot || delta.get(plan.passes[k].predicate.id)?.has(r))", "plan.passes[k] === plan.pivot)"),
  'database: replaced rows are not passed on': ('incremental.ts', "else if (lost.has(id)) removed.set(id, lost.get(id)!);", ""),
  'database: a failed batch leaves its rows': ('incremental.ts', "while (undo.length) undo.pop()!();", ""),
  'database: a failed batch leaves an empty group': ('incremental.ts', "undo.push(() => { tables[id] = table; });", ""),
  'database: a failed batch leaves its inputs': ('incremental.ts', "restore(new Map(added), new Map(removed));", ""),
  'database: a failed batch leaves what a group has found': ('incremental.ts', "if (!rebuild) restore(found, lost);", ""),
  'database: an equal value is better': ('relation.ts', "last(row) < last(found) : last(row) > last(found)", "last(row) <= last(found) : last(row) >= last(found)"),
  'database: a row with another value for the same key is this row': ('relation.ts', "found && this.best && last(found) !== last(row) ? undefined : found", "found"),
  'database: a replaced row stays in the indexes': ('relation.ts', "if (holder) this.remove(holder, key);", ""),
  'both: the same key once more is no circle if the relation has another name': ('origins.ts', "const rest = row.slice(0, -1), key = name + ' ' + tupleKey(rest)", "const rest = row.slice(0, -1), key = tupleKey(rest)"),
  # the compiler
  'a group may negate itself': ('components.ts', "if (atom.negated) throw Error", "if (false) throw Error"),
  'one exact value may be asked for while it changes': ('components.ts', "if (typeof value !== 'number') return refuse('asks for one exact value');", "if (typeof value !== 'number') return;"),
  'a changing value may find other rows': ('components.ts', "refuse('uses the value to find other rows');", ";"),
  'a changing value may be kept': ('components.ts', "if (head.args.includes(value)) refuse('keeps the value');", ""),
  'the max of a min that changes': ('components.ts', "if (sum?.of.includes(value) && head.predicate.best !== best)", "if (false)"),
  'a group that only passes values on improves them': ('components.ts', "rule.sum.of.length > 1 && ", ""),
  'a group with another integer in its sums does not improve': ('components.ts', "rule.sum.of.length > 1 && ", "rule.sum.of.length > 2 && "),
  'a negated relation holds what was asked for': ('demand.ts', "if (a.negated) include(a.predicate, whole);", "if (false) include(a.predicate, whole);"),
  'what a negated relation reads holds what was asked for': ('demand.ts', "if (a.negated) include(a.predicate, whole);", "if (a.negated) whole.add(a.predicate);"),
  'the best value of what was asked for': ('demand.ts', "if (p.best) include(p, whole);", ""),
  'negated goals are tested behind the last step': ('plan.ts', "typeof x !== 'number' || bound.has(x)));\n", "typeof x !== 'number' || bound.has(x)) && !remaining.length);\n"),
  'integers with 32 bits': ('constants.ts', "LEAST = -(2n ** 30n), MOST = 2n ** 30n - 1n", "LEAST = -(2n ** 31n), MOST = 2n ** 31n - 1n"),
}
# No mistake: the tests have to pass.
VARIANTS = { 'the unchanged app': ('mid.ts', '', '') }
RANDOM, KINDS = 'random|the same with', {'random programs': '--test-name-pattern=', 'directed tests': '--test-skip-pattern='}
def finish(command, cwd):
  # A mistake can make a test endless. `node --test` runs each file in a process of its own, so the time limit is for the group.
  p = subprocess.Popen(command, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
  try: out, err = p.communicate(timeout=400)
  except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.communicate(); raise
  return subprocess.CompletedProcess(command, p.returncode, out, err)
def run(item):
  k, (name, (file, old, new)) = item
  to = os.path.join(ROOT, 'apps', f'.mistake-{os.getpid()}-{k}')
  shutil.rmtree(to, ignore_errors=True); shutil.copytree(APP, to, symlinks=True)
  try:
    path = os.path.join(to, 'src', file); text = open(path).read()
    if old:
      if text.count(old) != 1: return name, f'NOT PLANTED, found {text.count(old)} times'
      open(path, 'w').write(text.replace(old, new))
    said = []
    for kind, which in KINDS.items():
      try: p = finish(['node', '--conditions=ctk-source', '--max-old-space-size=2000', '--test', '--test-concurrency=2', which + RANDOM, *sorted(glob.glob(os.path.join(to, 'test/*.test.ts')))], to)
      except subprocess.TimeoutExpired: said.append(f'{kind}: does not end'); continue
      failed = list(dict.fromkeys(re.findall(r'^\s*✖ (.*?) \([\d.]+ms\)$', p.stdout, re.M)))
      # a change that is no valid program shows nothing about the tests
      if re.search('ERR_INVALID_TYPESCRIPT|SyntaxError|ReferenceError|verify-ssa', p.stdout + p.stderr): return name, 'NO VALID PROGRAM ' + '; '.join(failed)
      said.append(f'{kind}: ' + ('; '.join(f[:60] for f in failed) if p.returncode else '-'))
    return name, ('NOT NOTICED ' if all(x.endswith(': -') for x in said) else '') + ' | '.join(said)
  finally: shutil.rmtree(to, ignore_errors=True)
wanted = [x for x in {**VARIANTS, **MISTAKES}.items() if not sys.argv[1:] or any(a in x[0] for a in sys.argv[1:])]
with ThreadPoolExecutor(int(os.environ.get('JOBS', 3))) as pool:
  for name, what in pool.map(run, enumerate(wanted)): print(f'{name}\n    {what[:420]}', flush=True)
shutil.rmtree(os.path.dirname(APP))
