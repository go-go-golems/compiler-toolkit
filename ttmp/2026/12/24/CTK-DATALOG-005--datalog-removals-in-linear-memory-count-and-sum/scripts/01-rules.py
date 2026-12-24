#!/usr/bin/env python3
"""Copies of the source of apps/datalog with one rule each for giving up a repair, in ./rules (not committed).
From the repository root: python3 <this file> COMMIT   (the app before this ticket: 047842b). `certain` is apps/datalog as it is."""
import os, re, shutil, subprocess, sys
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rules'); shutil.rmtree(here, ignore_errors=True)
for v in ('now', 'queued', 'share', 'height'):
    os.makedirs(f'{here}/{v}')
    subprocess.run(f'git archive {sys.argv[1]} apps/datalog/src | tar -x --strip-components=3 -C {here}/{v}', shell=True, check=True)
shutil.copytree('apps/datalog/src', f'{here}/certain')
def edit(names, file, pairs):
    for v in names:
        path = f'{here}/{v}/{file}'; s = open(path).read()
        for a, b in pairs:
            assert s.count(a) == 1, (v, file, s.count(a), a)
            s = s.replace(a, b)
        open(path, 'w').write(s)
# One running total. A row in the queue will be searched for in any case, so its search is counted when it gets there.
edit(['queued', 'share', 'height'], 'repair.ts', [
    ("  const budget = () => limit / HERE - ROW * (searches + gone.length);", "  const most = limit / HERE;\n  let spent = 0;"),
    ("const slots: Value[] = [], most = budget();", "const slots: Value[] = [];"),
    ("if (work.visited >= most) return true;\n          work.visited++;", "if (spent++ >= most) return true;\n          work.visited++;"),
    ("  function wait(held: Held) {\n    known.add(held.row);", "  function wait(held: Held) {\n    known.add(held.row);\n    if (first.length <= 0 || held.height && !first.some(x => x.row === held.row)) spent += ROW;"),
    ("const start = (held: Omit<Held, 'height'>) => { known.add(held.row);", "const start = (held: Omit<Held, 'height'>) => { spent += ROW; known.add(held.row);"),
    ("gone.push(held); out.add(held.row);", "gone.push(held); spent += ROW; out.add(held.row);"),
])
for v in ('queued', 'share', 'height'):
    path = f'{here}/{v}/repair.ts'; s = open(path).read()
    s = s.replace("work.visited >= budget()", "spent >= most")
    s = s.replace("    if (first.length <= 0 || held.height && !first.some(x => x.row === held.row)) spent += ROW;\n", "    if (draining) spent += ROW;\n").replace("  while (heap.size) {", "  draining = true;\n  while (heap.size) {").replace("  let spent = 0;", "  let spent = 0, draining = false;")
    open(path, 'w').write(s)
# While the lost facts are followed: so many rows were read for this share of them.
edit(['share', 'height'], 'repair.ts', [
    ("  let spent = 0, draining = false;", "  let spent = 0, draining = false, followedRows = 0, lostRows = 0;"),
    ("if (spent++ >= most) return true;", "if (!draining && !pc && steps[0].view === 'delta' && spent > most / 16 && spent + work.visited * (lostRows / Math.max(1, followedRows) - 1) > most) spent = most;\n          if (!draining && !pc) followedRows++;\n          if (spent++ >= most) return true;"),
    ("  for (const plan of variants) if (plan.phase === 'insert' && removed", "  for (const plan of variants) if (plan.phase === 'insert') lostRows += removed.get(plan.pivot!.predicate.id)?.size ?? 0;\n  for (const plan of negated) lostRows += added.get(plan.pivot!.predicate.id)?.size ?? 0;\n  for (const plan of variants) if (plan.phase === 'insert' && removed"),
])
# While rows are taken out from the lowest height up: all rows below this height are decided.
edit(['height'], 'repair.ts', [
    ("while (order[round][k] <= at) round++; at++; heights.set(row, round + 1); }\n    top = Math.max(top, order.length);", "while (order[round][k] <= at) round++; at++; heights.set(row, order[round].reduce((a, b) => a + b)); }\n    top = order.length ? order.at(-1)!.reduce((a, b) => a + b) : 0;"),
    ("ranks: () => Map<Row, number> | undefined, limit: number)", "ranks: () => Map<Row, number> | undefined, limit: number, top: () => number)"),
    ("  draining = true;", "  draining = true;\n  const before = spent;"),
    ("    waiting.delete(height);\n", "    waiting.delete(height);\n    if (heights && spent - before > most / 16 && before + (spent - before) * top() / height > most) return result();\n"),
])
edit(['height'], 'incremental.ts', [("change, ranks, again * this.#repair)", "change, ranks, again * this.#repair, () => past.top)")])
edit(['height'], 'execute.ts', [("if (past) past.top++;", "if (past) past.top += [...next.values()].reduce((n, rows) => n + rows.size, 0);")])
