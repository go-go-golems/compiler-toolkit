#!/usr/bin/env python3
"""Planted mistakes: each is one change in a copy of the prototype. What do 12-directed.ts and 02-random.ts say about it?
From the repository root: python3 <this file> [name …]   (3 at the same time, about 4 minutes)"""
import collections, os, re, shutil, signal, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
HERE, ROOT = os.path.dirname(os.path.abspath(__file__)), os.getcwd()
R, E, I, P, C = 'repair.ts', 'execute.ts', 'incremental.ts', 'plan.ts', 'components.ts'
MISTAKES = {
  # which matches are lost
  'follow: goals after the pivot do not see removed rows': (R, "{ from: [tables[id], removed.get(id)!], except: fresh.get(id) }", "kept(id)"),
  'follow: goals before the pivot see removed rows too': (R, "return before(atom) || !removed.has(id) ? kept(id)", "return !removed.has(id) ? kept(id)"),
  'follow: new rows of this batch count as old ones': (R, "except: fresh.get(id) });", "except: undefined });"),
  'follow: rows that are out are still read before the pivot': (R, "except: view === 'old' ? out : followed", "except: followed"),
  'follow: rows followed before are read again': (R, "except: view === 'old' ? out : followed", "except: view === 'old' ? out : undefined"),
  'follow: a negated goal is tested in the new version': (R, "isAbsent: (a, row) => !wasThere(a.predicate.id, row) && !(before(a) && tables[a.predicate.id].has(row)),", "isAbsent: (a, row) => !tables[a.predicate.id].has(row),"),
  'follow: a negated goal before the pivot is not tested again': (R, " && !(before(a) && tables[a.predicate.id].has(row))", ""),
  'follow: new rows of a negated relation lose nothing': (R, "for (const plan of negated) if", "for (const plan of negated) if (false) if"),
  # which rows stay
  'stays: a row may stand on a row of the same height': (R, "heights!.get(r)! >= height", "heights!.get(r)! > height"),
  'stays: a row may stand on any row': (R, "height < Infinity && heights!.get(r)! >= height", "false"),
  'stays: rows that are out count': (R, "out.has(r) || height", "height"),
  'stays: another value is enough': (R, "yes = !best || last(row) === last(held.row)", "yes = true"),
  'stays: only the first rule is asked': (R, "found })) return;\n    }", "found })) return;\n      return;\n    }"),
  'lower rows are looked at too': (R, "if (at > height) wait", "wait"),
  'a row of the next height is not looked at': (R, "if (at > height) wait", "if (at > height + 1) wait"),
  'the highest rows first': (R, "xs[up = (i - 1) >> 1] > x", "xs[up = (i - 1) >> 1] < x"),
  # which rows come back
  'back: no search': (R, "if (row) back.push", "if (false) back.push"),
  'back: the first value instead of the best': (R, "return !best;", "return true;"),
  'back: the worst value': (R, "best === 'min' ? last(made) < last(row) : last(made) > last(row)", "best === 'min' ? last(made) > last(row) : last(made) < last(row)"),
  'back: rows get in without a round of their own': (E, "for (const { id, row, key } of back)", "for (const { id, row, key } of back.slice(1))"),
  # heights
  'heights: all rows of a table have the same': (R, "heights.set(row, ++top)", "heights.set(row, 1)"),
  'heights: a group of several relations is numbered one after another': (R, "heights.set(row, round + 1)", "heights.set(row, at)"),
  'heights: new rows get the height of the round before': (E, "past?.heights?.set(row, past.top)", "past?.heights?.set(row, past.top - 1)"),
  'heights: the clock starts again with each batch': (E, "let origins: Map", "if (past) past.top = 0;\n  let origins: Map"),
  'heights: kept for rows that are gone': (I, "if (past.heights) leave.push", "if (false) leave.push"),
  'heights: thrown away before the batch has succeeded': (I, "if (past.heights) leave.push(() => {", "if (past.heights) (f => f())(() => {"),
  'heights: a failed batch leaves those of its rows': (I, "was.heights?.delete(row)", "0"),
  'heights: a failed batch that improved a row leaves the order': (I, "was.order = undefined;", "0;"),
  'heights: a failed batch leaves its rounds': (I, "was.order.length = rounds;", "0;"),
  'heights: a group with two relations and a best value uses the order': (I, "predicates.some(p => p.best) ? undefined : []", "[]"),
  'heights: a replaced row of the same batch keeps its height': (E, "else past?.heights?.delete(holder);", ""),
  # groups that must start again
  'a group that ignores its own best value is repaired': (C, "repairable = false;", ";"),
  # the count of matches
  'matches: lost ones are not taken off': (I, "- (mode === 'repair' ? repair!.matches : 0)", ""),
  'matches: a failed batch keeps the count': (I, "        this.#past[i] = was;\n", "        this.#past[i] = { ...was, matches: past.matches };\n"),
  'insert: a goal after a negated pivot sees the old version': (E, "a.occurrence < plan.pivot.occurrence && !!dropped", "a.occurrence > plan.pivot.occurrence && !!dropped"),
  'insert: a negated goal before the pivot is tested in the new version only': (E, "&& !wasThere(a, row)", ""),
  'insert: lost rows of a negated relation add nothing': (E, "if (dropped) for (const variant", "if (false) for (const variant"),
  # around the repair
  'a repair gives up after it has changed the tables': (I, "mode = tried?.gone ? 'repair' : 'rebuild';", "mode = tried?.gone && tried.gone.length < 3 ? 'repair' : 'rebuild';"),
  'a failed batch does not put the rows back': (I, "    restore(found, lost);\n        past", "    past"),
  'changes: rows that came back are reported': (I, "mode === 'repair' ? difference(lost.get(id) ?? empty, tables[id]) : lost.get(id)", "lost.get(id)"),
  'changes: rows that came back are new': (I, "mode === 'repair' ? difference(found.get(id) ?? empty, lost.get(id) ?? empty) : found.get(id)", "found.get(id)"),
  'a new row in a negated relation is no loss': (I, " || negated.some(p => added.has(p.id))", ""),
  # these only cost time
  'cost: never give up': (R, "limit / HERE", "Infinity"),
  'cost: a budget that ends after one row': (R, "limit / HERE", "(limit < Infinity ? 1 : Infinity)"),
}
def plant(name):
    file, old, new = MISTAKES[name]
    root = tempfile.mkdtemp(prefix='ctk-mistake-', dir=work.name)
    scripts = f'{root}/ttmp/2026/12/24/x/scripts'
    shutil.copytree(HERE, scripts, ignore=shutil.ignore_patterns('__pycache__'))
    for link in ('apps', 'packages', 'node_modules', 'ttmp/2026/12/23'): os.symlink(f'{ROOT}/{link}', f'{root}/{link}')
    path = f'{scripts}/prototype/{file}'; text = open(path).read()
    if text.count(old) != 1: return name, f'NOT PLANTED: {text.count(old)} places'
    open(path, 'w').write(text.replace(old, new))
    try:
        run = lambda *args: subprocess.run(['node', '--conditions=ctk-source', f'{scripts}/{args[0]}', *args[1:]], capture_output=True, text=True, timeout=120)
        directed = run('12-directed.ts').stdout.count('WRONG'); out = run('02-random.ts', '1', PROGRAMS)
    except subprocess.TimeoutExpired: return name, 'noticed: it does not end'
    finally: shutil.rmtree(root)
    kinds = collections.Counter(re.sub(r'\d+', 'N', re.sub(r'( of|,|:) .*', '', l[6:])) for l in out.stdout.splitlines() if l.startswith('WRONG'))
    if kinds: return name, f'noticed: ' + ', '.join(kinds) + f'; {out.stdout.splitlines()[-1].split(", ")[-1]}, directed {directed}'
    if out.returncode == 0: return name, f'noticed: directed {directed}' if directed else 'NOT NOTICED'
    return name, ('noticed: ' + next((l for l in out.stderr.splitlines() if 'Error' in l), '?')[:110])
PROGRAMS = os.environ.get('PROGRAMS', '100')
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
with tempfile.TemporaryDirectory(prefix='ctk-datalog-004-') as folder:
    work = type('', (), {'name': folder})
    with ThreadPoolExecutor(3) as pool:
        for name, said in pool.map(plant, sys.argv[1:] or MISTAKES): print(f'{name:75} {said}', flush=True)
