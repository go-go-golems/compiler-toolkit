#!/usr/bin/env python3
"""Do the coordinator's own checks notice a mistake? Before the big round of tests, mistakes are planted one at a time in a copy of the app,
and the scripts 07 and 10 to 13 run on it. The app comes from a commit. It runs without a mistake first: it has to be right, and its time gives
the limit for the others. A program that crashes or does not end is listed as such, and is not proof that the check compares anything.
From the repository root: batch python3 -I <this file> [07,10,11,11js,12,13] [PART_OF_A_NAME]   (two at the same time)"""
import os, re, shutil, signal, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
ROOT, HERE = os.getcwd(), os.path.dirname(os.path.abspath(__file__))
PROLOG, DATALOG = ('prolog', os.environ.get('PROLOG', 'd7435f6')), ('datalog', os.environ.get('DATALOG', '845da9e'))
COLLECT = [
  ('collector: the environments of choice points are not marked', 'collect.ts', "      c.call(f.markFrames, c.load(x, CHOICE.cp), c.load(x, CHOICE.e));\n", ''),
  ('collector: the arguments in choice points are not marked', 'collect.ts', "      lives(c, x, record, a => { c.call(f.mark, c.load(a)); });\n", ''),
  ('collector: a dropped entry does not reset its variable', 'collect.ts', 'c.bind(reset); c.store(r, r); c.goto(drop);', 'c.bind(reset); c.goto(drop);'),
  ('collector: HB stays', 'collect.ts', '    c.set(G.hb, c.load(newest, CHOICE.h));\n', ''),
  ('catch: the newest one counts, even if it has been left', 'side.ts', 'c.branchOut(c.eq(cp, catcher.slot), here);', "void cp; c.goto(here); c.bind(c.label('never'));"),
  ('catch: its choice point goes although the goal has other answers', 'compile.ts', 'c.branch(c.eq(c.get(G.b), frame), last, done);', 'c.branch(c.i(1), last, done);'),
  ('catch: the term stays thrown', 'compile.ts', "        if (caught) c.setWord(at.error, c.i(0));\n", ''),
  ('copy: a term that stands twice in it is copied twice', 'side.ts', '      c.store(from, to);\n', ''),
  ('arithmetic: a sum that needs more than 32 bits', 'arithmetic.ts', "range: corners((x, y) => x + y)", "range: () => [0, 0]"),
]
FINDALL = [
  ('findall: an error that is caught inside takes the answers', 'compile.ts', 'caught ? c.load(at0, FINDALL.end) : at0', 'caught ? c.add(at0, FINDALL.size) : at0'),
  ('findall: after an error, the one around counts', 'compile.ts', 'c.setWord(at.findall, caught ? at0 : c.load(at0, FINDALL.around));', 'c.setWord(at.findall, c.load(at0, FINDALL.around));'),
  ('findall: the end of the answers is not noted', 'side.ts', '    c.store(s, c.word(at.side), FINDALL.end);\n', ''),
]
BUILTINS = [
  ('order: names before the number of arguments', 'walk.ts', 'c.branch(c.eq(n, m), names, arities);', 'c.branch(c.i(1), names, arities);'),
  ('arithmetic: a sum that needs more than 32 bits', 'arithmetic.ts', "range: corners((x, y) => x + y)", "range: () => [0, 0]"),
  ('order: a list is smaller than every structure', 'walk.ts', 'c.bind(left); c.goto(functors, c.i(DOT), c.load(y, -STR));', 'c.bind(left); c.ret(c.i(-1));'),
  ('sort: elements with equal keys change places', 'library.ts', "'$keep'(=, <).", "'$keep'(=, >)."),
  ('sort: equal elements stay', 'library.ts', "'$rank'(one, A, B, O) :- '$order'(O, A, B).", "'$rank'(one, A, B, O) :- '$order'(P, A, B), '$keep'(P, O)."),
  ('variables keep their marks', 'walk.ts', "    c.call(rt.undo, mark);\n    c.ret(b.select(nil", "    c.ret(b.select(nil"),
  ('names: a new text is in no bucket', 'names.ts', '    c.store(bucket, text);\n', ''),
  ('names: a new functor is not in the chain of its name', 'names.ts', '    c.store(first, r, SYM.next);\n', ''),
  ('univ: the arguments come in the other order', 'library.ts', "'$arguments'(J, T, [X|L], R).", "'$arguments'(J, T, L, R0), R = [X|R0]."),
]
REMOVALS = [
  ('a dead row is not missing', 'mid.ts', "      if (repairs) c.branchOut(dead(c, t, old, c.get(hi(t))), missing);\n", ""),
  ('a row may stand on one of the same height', 'mid.ts', "b['i32.ge_u'](height(c, q, r), below)", "b['i32.gt_u'](height(c, q, r), below)"),
  ('a lost match: negated goals in front of the pivot are only tested before', 'mid.ts', "absent: a => inFront(a) ? 3 : 2,", "absent: () => 2,"),
  ('a better value is not a lost row', 'mid.ts', "          c.bind(before);\n          lose(c, t, old);", "          c.bind(before);"),
  ('settle: rows that came back are lost', 'mid.ts', "          c.goto(back);\n          c.bind(gone);", "          c.goto(gone);\n          c.bind(gone);"),
  ('settle: the best value is not compared', 'mid.ts', "          if (t.aggregate) c.branchOut(b['i32.ne'](c.load(lastOf(c, t, at)), c.load(lastOf(c, t, o))), gone);\n", ""),
  ('ranks are not copied', 'linear.ts', "      if (area.ranks !== undefined) copy(old.ranks!, area.ranks, 1);\n", ""),
]
REMOVALS_JS = [
  ('a row may stand on a row of the same height', 'repair.ts', "heights!.get(r)! >= height", "heights!.get(r)! > height"),
  ('new rows get the height of the round before', 'execute.ts', "past.heights?.set(row, past.top);", "past.heights?.set(row, past.top - 1);"),
  ('goals behind the pivot do not see removed rows', 'repair.ts', "{ from: [tables[id], removed.get(id)!], except: fresh.get(id) }", "kept(id)"),
]
SUMS = [
  ('memory: a lost match: negated goals in front of the pivot are only tested before', 'mid.ts', "absent: a => inFront(a) ? 3 : 2,", "absent: () => 2,"),
  ('a lost match adds its value', 'execute.ts', "sum = by === 1 ? value : -value;", "sum = value;"),
  ('the numbers of matches stay when a later group fails', 'incremental.ts', "undo.push(() => done.count(sums!, -1)); ", ""),
  ('after giving up, the lost matches are taken away from an empty table', 'incremental.ts', "        if (tally) tally = new Tally();\n", ""),
  ('memory: a changed sum begins with 0', 'mid.ts', "c.add64(integer(c, c.load(lastOf(c, t, old))), value));", "value);"),
  ('memory: a key without a match keeps its row', 'mid.ts', "      c.branch(b['i64.eqz'](c.get64(t.numbers!, r)), none, some);", "      c.branch(c.i(0), none, some);"),
  ('memory: a sum of 0 is no row', 'mid.ts', "      c.branch(b['i64.eqz'](c.get64(t.numbers!, r)), none, some);", "      c.branch(b['i64.eqz'](c.get64(t.totals!, r)), none, some);"),
  ('memory: numbers are not copied', 'linear.ts', "      if (area.numbers !== undefined) copy(old.numbers!, area.numbers, 2);\n", ""),
]
CHECKS = {
  '07': (PROLOG, '07-iso-errors-and-long-runs.mjs', ['{root}', 'wasm'], COLLECT),
  '10': (PROLOG, '10-catch-in-findall.mjs', ['{root}'], FINDALL),
  '12': (PROLOG, '12-builtins-beside-javascript.mjs', ['{root}', '5', '30', 'wasm'], BUILTINS),
  '11': (DATALOG, '11-larger-graphs-with-removals.mjs', ['{src}', '5', '25', 'linear'], REMOVALS),
  '11js': (DATALOG, '11-larger-graphs-with-removals.mjs', ['{src}', '5', '25'], REMOVALS_JS),
  '13': (DATALOG, '13-sums-beside-javascript.mjs', ['{src}', '5', '25'], SUMS),
}
WRONG = re.compile(r'DIFFERS.*|.* is wrong|.*and should be.*|^(?:.*: )?[1-9]\d* differences|.*"wrong":[1-9].*|^\s+got .*|round \d+ on .*', re.M)
folder = tempfile.mkdtemp(prefix='ctk-logic-002-')
def attempt(check, mistake, limit):
    (app, commit), script, args, _ = CHECKS[check]
    root = tempfile.mkdtemp(dir=folder); src = f'{root}/apps/{app}/src'
    try:
        subprocess.run(f'git archive {commit} apps/{app} | tar -x -C {root}', shell=True, check=True, cwd=ROOT)
        for link in ('packages', 'node_modules', 'logic'): os.symlink(f'{ROOT}/{link}', f'{root}/{link}')
        if mistake:
            _, file, *changes = mistake; text = open(f'{src}/{file}').read()
            for old, new in zip(changes[::2], changes[1::2]):
                if text.count(old) != 1: return 'NOT PLANTED', f'{text.count(old)} times: {old[:80]}', 0
                text = text.replace(old, new)
            open(f'{src}/{file}', 'w').write(text)
        start = time.time()
        p = subprocess.Popen(['node', '--conditions=ctk-source', '--stack-size=4000', f'{HERE}/{script}', *[a.format(root=root, src=src) for a in args]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
        try: out, _ = p.communicate(timeout=limit)
        except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); out = p.communicate()[0]; p.returncode = None
        took = time.time() - start; found = WRONG.search(out)
        if found and re.search('verif|verify-ssa|SyntaxError', found[0]): return 'DOES NOT COMPILE', found[0].strip()[:150], took      # that proves nothing
        if found: return 'noticed', found[0].strip()[:150], took
        if p.returncode is None: return 'does not end', f'in {limit:.0f} s', took
        if p.returncode: return 'CRASHED', next((l.strip() for l in out.splitlines() if 'Error' in l), out[-150:])[:150], took
        return 'right', out.strip().splitlines()[-1][:150], took
    finally: shutil.rmtree(root, ignore_errors=True)
try:
    with ThreadPoolExecutor(2) as pool:
        names = sys.argv[1].split(',') if sys.argv[1:] else list(CHECKS); only = sys.argv[2] if sys.argv[2:] else ''
        clean = dict(zip(names, pool.map(lambda n: attempt(n, None, 900), names)))
        for n, (said, why, took) in clean.items(): print(f'{n:5} without a mistake: {said}, {took:.0f} s. {why}', flush=True)
        jobs = [(n, m) for n in names if clean[n][0] == 'right' for m in CHECKS[n][3] if re.search(only, m[0])]
        for (n, m), (said, why, took) in zip(jobs, pool.map(lambda j: attempt(j[0], j[1], 4 * clean[j[0]][2] + 10), jobs)): print(f'{n:5} {m[0]:74} {"NOT NOTICED" if said == "right" else said}, {took:.0f} s. {why}', flush=True)
finally: shutil.rmtree(folder, ignore_errors=True)
