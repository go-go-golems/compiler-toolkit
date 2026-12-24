#!/usr/bin/env python3
"""Planted mistakes in the app, where the argument is subtle: heights, the limit, undo. Which of its tests fail?
From the repository root: batch python3 <this file>   (3 at the same time)"""
import os, re, shutil, signal, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
ROOT, APP = os.getcwd(), 'apps/datalog'
R, E, I, C = 'repair.ts', 'execute.ts', 'incremental.ts', 'components.ts'
MISTAKES = {
  'a row may stand on a row of the same height': (R, "heights!.get(r)! >= height", "heights!.get(r)! > height"),
  'a row may stand on any row': (R, "height < Infinity && heights!.get(r)! >= height", "false"),
  'new rows get the height of the round before': (E, "past?.heights?.set(row, past.top)", "past?.heights?.set(row, past.top - 1)"),
  'several relations are numbered one after another': (R, "heights.set(row, round + 1)", "heights.set(row, at)"),
  'two relations with a best value use the order': (I, "predicates.some(p => p.best) ? undefined : []", "[]"),
  'a group that ignores its own best value is repaired': (C, "repairable = false;", ";"),
  'goals behind the pivot do not see removed rows': (R, "{ from: [tables[id], removed.get(id)!], except: fresh.get(id) }", "kept(id)"),
  'rows that are out are still read in front of the pivot': (R, "except: view === 'old' ? out : followed", "except: followed"),
  'a goal in front of a negated pivot is not tested in the old version': (E, "&& !wasThere(a, row)", ""),
  'lost matches are not taken off': (I, "- (mode === 'repair' ? repair!.matches : 0)", ""),
  'no limit': (R, "limit / HERE", "Infinity"),
  'the limit comes too early': (R, "limit / HERE", "limit / HERE / 4"),
  'the inputs are not counted in the limit': (I, "read.reduce((sum, { id }) => sum + this.#tables[id].size, past.matches + ROW * size)", "past.matches + ROW * size"),
  'a failed batch that improved a row leaves the order': (I, "was.order = undefined;", "0;"),
  'a failed batch leaves its rounds': (I, "was.order.length = rounds;", "0;"),
  'a failed batch leaves the heights of its rows': (I, "was.heights?.delete(row)", "0"),
  'heights are thrown away before the batch has succeeded': (I, "if (past.heights) leave.push(() => {", "if (past.heights) (f => f())(() => {"),
  'a failed batch does not put rows back': (I, "        restore(found, lost);\n        past", "        past"),
}
def plant(name):
    file, old, new = MISTAKES[name]
    root = tempfile.mkdtemp(dir=folder)
    os.mkdir(f'{root}/apps')
    shutil.copytree(f'{ROOT}/{APP}', f'{root}/{APP}', ignore=shutil.ignore_patterns('node_modules', 'dist'))
    for link in ('packages', 'node_modules', 'logic'): os.symlink(f'{ROOT}/{link}', f'{root}/{link}')
    path = f'{root}/{APP}/src/{file}'; text = open(path).read()
    if text.count(old) != 1: return name, f'NOT PLANTED: {text.count(old)} places'
    open(path, 'w').write(text.replace(old, new))
    try: out = subprocess.run(['node', '--conditions=ctk-source', '--test', 'test/repair.test.ts', 'test/incremental.test.ts'], cwd=f'{root}/{APP}', capture_output=True, text=True, timeout=200).stdout
    except subprocess.TimeoutExpired: return name, 'noticed: it does not end'
    finally: shutil.rmtree(root)
    failed = list(dict.fromkeys(l[2:42] for l in out.splitlines() if re.match('✖ (?!failing)', l)))
    return name, f'noticed by {len(failed)}: ' + ' | '.join(failed) if failed else 'NOT NOTICED' if 'ℹ fail 0' in out else 'THE TESTS DID NOT RUN'
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
with tempfile.TemporaryDirectory(prefix='ctk-datalog-004-') as folder, ThreadPoolExecutor(3) as pool:
    for name, said in pool.map(plant, sys.argv[1:] or MISTAKES): print(f'{name:70} {said}', flush=True)
