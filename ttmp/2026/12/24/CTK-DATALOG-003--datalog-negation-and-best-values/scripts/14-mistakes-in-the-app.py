#!/usr/bin/env python3
"""Planted mistakes in apps/datalog: each is one change in a copy of the app. Do the app's own tests notice it?
From the repository root: 14-mistakes-in-the-app.py [part of a name …]   (JOBS=3 at the same time, REF=HEAD)"""
import os, re, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
ROOT = os.getcwd(); APP = os.path.join(tempfile.mkdtemp(), 'datalog')
# from a commit, so that the working tree can change meanwhile
subprocess.run('git archive "$REF" apps/datalog | tar -x --strip-components=1 -C "$TO"', shell=True, check=True, env={**os.environ, 'REF': os.environ.get('REF', 'HEAD'), 'TO': os.path.dirname(APP)})
MISTAKES = {
  # linear memory: the generated code
  'only the first relation of a group says whether it started again': ('mid.ts', "any(c, predicates.map(q => b['i32.sub'](c.get(base(q)), c.get(was(q)))))", "b['i32.sub'](c.get(base(predicates[0])), c.get(was(predicates[0])))"),
  'a relation with the same rows looks new': ('mid.ts', "c.set(start(t), n);    ", "//"),
  'a group that starts again reads only what is new': ('mid.ts', "for (const d of reads) c.set(start(d), first(c, d));", ""),
  'the marks of the inputs stay moved': ('mid.ts', "reads.forEach((d, k) => c.set(start(d), starts[k]));", ""),
  'a new row in a negated relation is no reason': ('mid.ts', ", ...negated.map(d => b['i32.ne'](c.get(start(d)), c.get(hi(d))))", ""),
  'a lost row in an input is no reason': ('mid.ts', ", ...dependencies.filter(d => losing.has(d.id)).map(d => c.get(lost(d)))", ""),
  'not finds rows from before': ('mid.ts', "c.b['i32.gt_u'](r, first(c, tables[id]))", "c.i(1)"),
  'not finds no row that was there before': ('mid.ts', "c.b['i32.gt_u'](r, first(c, tables[id]))", "c.b['i32.gt_u'](r, c.get(start(tables[id])))"),
  'an old row is known to insert': ('mid.ts', "c.branchOut(b['i32.ge_u'](old, c.get(base(t))), known);", "c.branchOut(b['i32.ge_u'](old, c.i(0)), known);"),
  'a row that is found again leaves no heir': ('mid.ts', "c.store(c.word(t.heirs!, old), c.add(c.get(count(t)), 1));", ""),
  'lost is not cleared': ('mid.ts', "c.set(lost(t), c.i(0));", ""),
  'rules with only negated goals run once': ('mid.ts', "pass('seed');", "pass('seed' as any as 'round');"),
  'the views begin at row 0': ('mid.ts', "const from = view === 'delta' ? c.get(mark(t)) : first(c, t)", "const from = view === 'delta' ? c.get(mark(t)) : c.i(0)"),
  'negated goals without variables are forgotten': ('mid.ts', "test(plan.absent, never);", ""),
  # linear memory: the host
  'changes does not follow the heirs': ('linear.ts', "const heir = word(memory, heirs, r), last", "const heir = 0, last"),
  'dead rows are copied': ('linear.ts', "for (const r of valid(memory, lowered.relations[id], now)) to.set", "for (let r = 0; r < now.size; r++) to.set"),
  'the same room again, whatever is in it': ('linear.ts', "2 * before[id].size > room", "false"),
  'dead rows stay for ever': ('linear.ts', "Math.max(size, SPARE)", "Infinity"),
  'dead rows are left behind before every batch': ('linear.ts', "Math.max(size, SPARE)", "0"),
  # the database
  'database: a change of a negated relation is no reason': ('incremental.ts', " || negated.some(p => added.has(p.id))", ""),
  'database: negated goals without variables are forgotten': ('execute.ts', "if (free(plan.absent)) visit(0);", "visit(0);"),
  # the compiler
  'a group may negate itself': ('components.ts', "if (atom.negated) throw Error", "if (false) throw Error"),
  'a negated relation holds what was asked for': ('demand.ts', "if (a.negated) include(a.predicate, whole);", "if (false) include(a.predicate, whole);"),
  'what a whole relation reads holds what was asked for': ('demand.ts', "include(a.predicate, whole);", "whole.add(a.predicate);"),
  'ask rules test negated goals too early': ('demand.ts', "body.filter(g => !g.negated || g.args.every(x => typeof x !== 'number' || known.has(x)))", "body.slice()"),
  'negated goals are tested behind the last step': ('plan.ts', "typeof x !== 'number' || bound.has(x)));\n", "typeof x !== 'number' || bound.has(x)) && !remaining.length);\n"),
}
# No mistake: the tests have to pass.
VARIANTS = { 'the unchanged app': ('mid.ts', '', '') }
def run(item):
  k, (name, (file, old, new)) = item
  to = os.path.join(ROOT, 'apps', f'.mistake-{os.getpid()}-{k}')
  shutil.rmtree(to, ignore_errors=True); shutil.copytree(APP, to, symlinks=True)
  try:
    path = os.path.join(to, 'src', file); text = open(path).read()
    if old:
      if text.count(old) != 1: return name, f'NOT PLANTED, found {text.count(old)} times'
      open(path, 'w').write(text.replace(old, new))
    try: p = subprocess.run('node --conditions=ctk-source --max-old-space-size=2000 --test --test-concurrency=2 test/*.test.ts', shell=True, cwd=to, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired: return name, 'does not end'
    if p.returncode == 0: return name, 'NOT NOTICED'
    failed = list(dict.fromkeys(re.findall(r'^\s*✖ (.*?) \([\d.]+ms\)$', p.stdout, re.M)))
    # a change that is no valid program shows nothing about the tests
    if re.search('ERR_INVALID_TYPESCRIPT|SyntaxError|ReferenceError|verify-ssa', p.stdout + p.stderr): return name, 'NO VALID PROGRAM ' + '; '.join(failed)
    return name, f'{len(failed)}: ' + '; '.join(failed)
  finally: shutil.rmtree(to, ignore_errors=True)
wanted = [x for x in {**VARIANTS, **MISTAKES}.items() if not sys.argv[1:] or any(a in x[0] for a in sys.argv[1:])]
with ThreadPoolExecutor(int(os.environ.get('JOBS', 3))) as pool:
  for name, what in pool.map(run, enumerate(wanted)): print(f'{name}\n    {what[:300]}', flush=True)
shutil.rmtree(os.path.dirname(APP))
