#!/usr/bin/env python3
"""Planted mistakes in count and sum, in both databases. Does a comparison of random programs notice them, or a directed test?
From the repository root: batch python3 <this file> COMMIT [name …]   (3 at the same time)"""
import os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mistakes import run
E, R, I, C, M, L = 'execute.ts', 'repair.ts', 'incremental.ts', 'components.ts', 'mid.ts', 'linear.ts'
MISTAKES = {
  # the database
  'a lost match adds its value': (E, "sum = by === 1 ? value : -value;", "sum = value;"),
  'a sum of 0 is no row': (E, "if (!sums.has(key)) { table.remove", "if (!sums.has(key) || before + sum === 0n) { if (holder) table.remove"),
  'the numbers of matches stay when a later group fails': (I, "undo.push(() => done.count(sums!, -1)); ", ""),
  'after giving up, the lost matches are taken away from an empty table': (I, "        if (tally) tally = new Tally();\n", ""),
  'after giving up, the old numbers of matches are still there': (I, "        past = begin(component);\n", "        past = { ...begin(component), sums: past.sums };\n"),
  'the new sum does not begin with the old one': (E, "const holder = table.holder(key), before = holder ? holder[holder.length - 1] as bigint : 0n;", "const holder = table.holder(key), before = 0n;"),
  'the lost sum is not told': (E, "{ table.remove(holder!, key); relationOf(lost, id).add(holder!); }", "table.remove(holder!, key);"),
  'only one rule may give a key': (E, "if (so) { so.matches += by; so.sum += sum; }", "if (so) { so.matches += by; if (so.row === row) so.sum += sum; }"),
  'a sum may use itself': (C, "      if (rule.head.predicate.aggregate === 'sum') throw", "      if (rule.head.predicate.aggregate === 'sum' && !atom.predicate.aggregate) throw"),
  # tally
  'memory: a changed sum begins with 0': (M, "c.add64(integer(c, c.load(lastOf(c, t, old))), value));", "value);"),
  'memory: a changed sum forgets its old matches': (M, "c.goto(fresh, r, c.add64(c.get64(numbers, old), by),", "c.goto(fresh, r, by,"),
  'memory: a dead row is changed': (M, "    if (repairs) c.branchOut(dead(c, t, old, c.get(hi(t))), missing);\n    // The sum", "    // The sum"),
  'memory: a row of a computation before is changed': (M, "    c.branchOut(c.less(old, c.get(base(t))), missing);\n    c.branchOut(b['i32.ge_u'](old, c.get(hi(t))), here);", "    c.branchOut(b['i32.ge_u'](old, c.get(hi(t))), here);"),
  'memory: a changed sum does not kill the old one': (M, "    c.store(c.word(t.fates!, old), c.add(c.get(count(t)), 1));\n    c.set(replaced(t), c.add(c.get(replaced(t)), 1));\n    if (repairs) lose(c, t, old);\n    c.goto(fresh, r, c.add64(", "    if (repairs) lose(c, t, old);\n    c.goto(fresh, r, c.add64("),
  'memory: a changed sum is not a lost row': (M, "    if (repairs) lose(c, t, old);\n    c.goto(fresh, r, c.add64(", "    c.goto(fresh, r, c.add64("),
  'memory: the new row has no link': (M, "    c.goto(fresh, r, c.add64(", "    c.goto(fresh, c.i(0), c.add64("),
  'memory: a key that comes back has no link': (M, "c.goto(fresh, b.select(r, c.load(c.word(t.links!, old)), c.less(old, c.get(ended(t)))), by, value);", "c.goto(fresh, c.i(0), by, value);"),
  'memory: the link of a key that comes back leads to a row of this batch': (M, "c.goto(fresh, b.select(r, c.load(c.word(t.links!, old)), c.less(old, c.get(ended(t)))), by, value);", "c.goto(fresh, r, by, value);"),
  # finish
  'memory: a key without a match keeps its row': (M, "      c.branch(b['i64.eqz'](c.get64(t.numbers!, r)), none, some);", "      c.branch(c.i(0), none, some);"),
  'memory: a sum of 0 is no row': (M, "      c.branch(b['i64.eqz'](c.get64(t.numbers!, r)), none, some);", "      c.branch(b['i64.eqz'](c.get64(t.totals!, r)), none, some);"),
  'memory: a dead sum is not counted as dead': (M, "      c.store(c.word(t.fates!, r), next);\n      c.set(replaced(t), c.add(c.get(replaced(t)), 1));\n", "      c.store(c.word(t.fates!, r), next);\n"),
  'memory: nobody looks at the range': (M, "    c.rarely(c.b['i64.ne'](c.b['i64.extend_i32_s'](word), wide), () => fail(c, t, 1, word));\n", ""),
  # both modules
  'memory: a lost match adds its value': (M, "c.b['i64.sub'](c.b['i64.const'](0n), row.at(-1)!), c.b['i64.const'](-1n)", "row.at(-1)!, c.b['i64.const'](-1n)"),
  'memory: a sum adds new rows of a relation that has started again': (M, "...sums ? [isNew(d)] : []", "...[]"),
  'memory: settle is left out after an insertion': (M, "c.branchOut(sums ? c.get(FIRST) : repairs ?", "c.branchOut(repairs ?"),
  'memory: settle counts no row that is the same as before': (M, "b['i32.eqz'](c.call(again.get(id)!, r))", "c.i(1)"),
  'memory: numbers are not copied': (L, "      if (area.numbers !== undefined) copy(old.numbers!, area.numbers, 2);\n", ""),
}
SEEDS = [('41', '50', ['sums', 'not', 'best']), ('42', '40', ['sums', 'not']), ('43', '40', ['sums', 'compare']), ('44', '40', ['sums', 'not', 'compare'])]
commit = sys.argv.pop(1)
run(commit, MISTAKES, ['test/sums.test.ts'], SEEDS)
