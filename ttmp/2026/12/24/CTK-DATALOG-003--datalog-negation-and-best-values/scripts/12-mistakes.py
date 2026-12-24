#!/usr/bin/env python3
"""Planted mistakes: each is one change in a copy of the prototype. Which script notices it?
From the repository root: 12-mistakes.py [name …]   (3 at the same time, about 10 minutes)"""
import os, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
CHECKS = [('10-directed.ts', []), ('02-random.ts', ['1', '80']), ('08-endless-random.ts', ['1', '150'])]
DEAD = "if (t.best) c.branchOut(b['i32.lt_u'](c.add(c.load(c.word(t.heirs!, r)), -1), top), skip);"
MISTAKES = {
  # linear memory: the generated code
  'only the first relation of a group says whether it started again': ('mid.ts', "predicates.map(({ id }) => b['i32.sub'](c.get(base(id)), c.get(was(id)))).reduce((x, y) => b['i32.or'](x, y))), no);", "b['i32.sub'](c.get(base(predicates[0].id)), c.get(was(predicates[0].id)))), no);"),
  'no origin if the value of the pivot is ignored': ('mid.ts', "passed.reduceRight((other, { row, fresh }) => b.select(row, other, fresh), c.i(0));", "c.i(0);"),
  'an old row as the origin': ('mid.ts', "b.select(row, other, fresh)", "row"),
  'a replaced row is not counted': ('mid.ts', "c.set(replaced(t.id), c.add(c.get(replaced(t.id)), 1));", ""),
  'a replaced row does not count as lost': ('mid.ts', "c.set(lost(t.id), b['i32.or'](c.get(lost(t.id)), b['i32.lt_u'](old, c.get(start(t.id)))));", ""),
  'dead rows are read': ('mid.ts', DEAD, ""),
  'a row is dead as soon as it has an heir': ('mid.ts', DEAD, "if (t.best) c.branchOut(c.load(c.word(t.heirs!, r)), skip);"),
  'the old view keeps rows that the delta replaced': ('mid.ts', "const top = t.best && view === 'old' ? c.get(hi(t.id)) : to;", "const top = to;"),
  'a visible row is improved in place': ('mid.ts', "c.branch(b['i32.ge_u'](old, c.get(hi(t.id))), unseen, seen);", "c.branch(b['i32.ge_u'](old, c.get(lo(t.id))), unseen, seen);"),
  'settle does not compare best values': ('mid.ts', "c.branchOut(b['i32.ne'](at(r), at(s)), gone);", ""),
  'settle takes the first heir for the last': ('mid.ts', "        c.goto(follow, c.add(then, -1));\n        c.seal(follow);", "        c.goto(last);\n        c.seal(follow);"),
  'settle counts rows that were dead before': ('mid.ts', "c.branchOut(b['i32.le_u'](to, begin), next, found);", "c.branchOut(b['i32.le_u'](to, begin), next, c.add(found, 1));"),
  'a relation with the same rows looks new': ('mid.ts', "c.set(start(id), c.get(count(id)));                            // the same", "// the same"),
  'a group that starts again reads only what is new': ('mid.ts', "for (const d of plain) c.set(start(d.id), first(c, d));", ""),
  'the marks of the inputs stay moved': ('mid.ts', "plain.forEach((d, k) => c.set(start(d.id), marks[k]));", ""),
  'a new row in a negated relation is no reason': ('mid.ts', "...negated.map(d => b['i32.ne'](c.get(start(d.id)), c.get(hi(d.id)))),", "c.i(0),"),
  'a lost row in an input is no reason': ('mid.ts', "...dependencies.filter(d => losing.has(d.id)).map(d => c.get(lost(d.id))),", "c.i(0),"),
  'not finds rows from before': ('mid.ts', "valid = b['i32.ge_u'](old, first(c, t));", "valid = c.i(1);"),
  'not looks only for the key of a best value': ('mid.ts', "c.ret(t.best ? b['i32.and'](valid, b['i32.eq'](c.load(c.column(c.row(t, old), t.arity - 1)), xs[t.arity - 1])) : valid);", "c.ret(valid);"),
  'an old row is known to insert': ('mid.ts', "c.branch(b['i32.lt_u'](old, c.get(base(t.id))), heir, valid);", "c.branch(c.i(0), heir, valid);"),
  'a row that is found again leaves no heir': ('mid.ts', "      c.store(c.word(t.heirs!, old), c.add(n, 1));\n", ""),
  'lost is not cleared': ('mid.ts', "c.set(was(id), c.get(base(id))); c.set(lost(id), c.i(0)); }", "c.set(was(id), c.get(base(id))); }"),
  'a sum wraps around': ('mid.ts', "c.branch(b['i64.eq'](b['i64.extend_i32_s'](word), wide), good, large);", "c.branch(c.i(1), good, large);"),
  'the word of a symbol is added': ('mid.ts', "c.branch(b['i32.and'](read(x), c.i(1)), yes, no);", "c.branch(c.i(1), yes, no);"),
  'rules with only negated goals run once': ('mid.ts', "pass('seed', anew);", "pass('seed', c.i(0));"),
  # linear memory: the host
  'a later heir makes a row of a snapshot dead': ('linear.ts', "if (heir === 0 || heir > end) yield r;", "if (heir === 0) yield r;"),
  'changes does not follow the heirs': ('linear.ts', "for (let heir; (heir = word(memory, heirs, s)) && heir <= now.end;) s = heir - 1;", ""),
  'changes forgets that values differ': ('linear.ts', "if (s >= now.base && last(r) === last(s)) kept.add(s);", "if (s >= now.base) kept.add(s);"),
  'dead rows are copied': ('linear.ts', "for (const r of valid(this.#instance.memory, old, this.#now[area.id])) to.set", "for (let r = base; r < base + size; r++) to.set"),
  # the database
  'database: a replaced row is not lost': ('execute.ts', "if (holder && !added.get(id)?.has(holder)) relationOf(lost, id).add(holder);", ""),
  'database: a row that was new in this batch is lost': ('execute.ts', "if (holder && !added.get(id)?.has(holder))", "if (holder)"),
  'database: no origin if the value of the pivot is ignored': ('execute.ts', "plan.passes[k] === plan.pivot || delta.get(plan.passes[k].predicate.id)?.has(r))", "plan.passes[k] === plan.pivot)"),
  'database: a change of a negated relation is no reason': ('incremental.ts', " || negated.some(p => added.has(p.id))", ""),
  'database: replaced rows are not passed on': ('incremental.ts', "if (!old && lost.has(id)) removed.set(id, lost.get(id)!);", ""),
  'database: a failed batch leaves its rows': ('incremental.ts', "while (undo.length) undo.pop()!();", ""),
  'database: a failed batch leaves an empty group': ('incremental.ts', "undo.push(() => { tables[id] = table; });", ""),
  'an equal value is better': ('relation.ts', "x >= y : x <= y", "x > y : x < y"),
  # the compiler
  'one exact value may be asked for while it changes': ('components.ts', "if (typeof value !== 'number') return refuse('asks for one exact value');", "if (typeof value !== 'number') return;"),
  'a changing value may find other rows': ('components.ts', "refuse('uses the value to find other rows');", ";"),
  'a changing value may be kept': ('components.ts', "if (head.args.includes(value)) refuse('keeps the value');", ""),
  'the max of a min that changes': ('components.ts', "if (sum?.of.includes(value) && head.predicate.best !== best)", "if (false)"),
  'a group may negate itself': ('components.ts', "if (atom.negated) throw Error", "if (false) throw Error"),
  'the best value of what was asked for': ('demand.ts', "if (p.best) under(p, whole);", ""),
  'a negated relation holds what was asked for': ('demand.ts', "if (a.negated) under(a.predicate, whole);", ";"),
  'integers with 32 bits': ('constants.ts', "LEAST = -(2n ** 30n), MOST = 2n ** 30n - 1n", "LEAST = -(2n ** 31n), MOST = 2n ** 31n - 1n"),
}
# These are no mistakes. The checks have to pass.
VARIANTS = {
  'the unchanged prototype': ('mid.ts', '', ''),
  'the check for circles after 2 rounds': ('execute.ts', 'PATIENCE = 64', 'PATIENCE = 2'),
}
def run(item):
  k, (name, (file, old, new)) = item
  to = os.path.join(HERE, '..', f'.mistake-{k}')
  shutil.rmtree(to, ignore_errors=True); shutil.copytree(HERE, to)
  try:
    path = os.path.join(to, 'prototype', file); text = open(path).read()
    if old:
      if text.count(old) != 1: return name, f'NOT PLANTED, found {text.count(old)} times'
      open(path, 'w').write(text.replace(old, new))
    for script, args in CHECKS:
      try: p = subprocess.run(['node', '--conditions=ctk-source', '--max-old-space-size=2000', os.path.join(to, script), *args], capture_output=True, text=True, timeout=150)
      except subprocess.TimeoutExpired: return name, f'{script}: does not end'
      if p.returncode:
        lines = [l for l in p.stderr.split('\n') if 'Error' in l and not l.startswith('    at')]
        return name, f'{script}: {(lines or p.stderr.split(chr(10)))[0][:110]}'
    return name, 'NOT NOTICED'
  finally: shutil.rmtree(to, ignore_errors=True)
chosen = {**VARIANTS, **MISTAKES}
if sys.argv[1:]: chosen = {k: v for k, v in chosen.items() if any(a in k for a in sys.argv[1:])}
with ThreadPoolExecutor(3) as pool:
  for name, result in pool.map(run, enumerate(chosen.items())): print(f'{name}\n    {result}', flush=True)
