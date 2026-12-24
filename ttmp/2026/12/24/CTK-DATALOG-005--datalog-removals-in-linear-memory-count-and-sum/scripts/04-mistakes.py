#!/usr/bin/env python3
"""Planted mistakes in the repairs of linear memory. Does a comparison of random programs notice them, or a directed test?
From the repository root: batch python3 <this file> [name …]   (3 at the same time)"""
import os, re, shutil, signal, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
ROOT, APP = os.getcwd(), 'apps/datalog'
M, L = 'mid.ts', 'linear.ts'
MISTAKES = {
  # fate, link, slot
  'a row that is out is also gone from the version before': (M, "    c.store(c.word(t.fates!, r), c.add(end, 1));", "    c.store(c.word(t.fates!, r), end);"),
  'a row that goes out does not move the start of the new rows': (M, "for (const mark of [count, hi, start])", "for (const mark of [count, hi])"),
  'the row number that is used up is not dead': (M, "    c.store(c.word(t.fates!, end), next);\n", ""),
  'a dead row is not missing': (M, "      if (repairs) c.branchOut(dead(c, t, old, c.get(hi(t))), missing);\n", ""),
  'a link leads to a row of the same batch': (M, "b.select(r, c.load(c.word(t.links, old)), c.less(old, c.get(ended(t))))", "r"),
  'a better value is not a lost row': (M, "          c.bind(before);\n          lose(c, t, old);", "          c.bind(before);"),
  # views
  'kept: rows that came back are new': (M, "    c.branchOut(c.b['i32.eqz'](c.call(again.get(t.id)!, r)), skip);\n", "    c.goto(skip);\n    c.bind(c.label('dead'));\n"),
  'new: rows that came back are among them': (M, "but: repairs && t.links ?", "but: false ?"),
  'again: the best value is not compared': (M, "c.ret(t.best ? b['i32.eq'](c.load(bestOf(c, t, r)), c.load(bestOf(c, t, old))) : c.i(1));", "c.ret(c.i(1));"),
  'again: the old row can have been dead': (M, "    c.branchOut(dead(c, t, old, c.get(ended(t))), no);\n    c.ret(t.best", "    c.ret(t.best"),
  'there: before is now': (M, "c.ret(b['i32.or'](now, b['i32.shl'](before, c.i(1))));", "c.ret(b['i32.mul'](now, c.i(3)));"),
  'behind the pivot, lost rows are not read': (M, "inFront(atom) ? kept(c, t) : before(c, t)", "kept(c, t)"),
  'in front of the pivot, lost rows are read': (M, "inFront(atom) ? kept(c, t) : before(c, t)", "before(c, t)"),
  'a lost row stands in a match only once': (M, "return !round || view === 'old' ? all :", "return true ? all :"),
  'a lost match: negated goals in front of the pivot are only tested before': (M, "absent: a => inFront(a) ? 3 : 2,", "absent: () => 2,"),
  'a lost match: negated goals behind the pivot are tested now': (M, "absent: a => inFront(a) ? 3 : 2,", "absent: () => 3,"),
  'a new match: negated goals in front of the pivot are only tested now': (M, "absent: a => exact && a.occurrence < plan.pivot!.occurrence ? 3 : 1,", "absent: () => 1,"),
  'allowed: negated goals in front of the pivot are only tested now': (M, "absent: a => inFront(a) ? 3 : 1,", "absent: () => 1,"),
  'allowed: goals in front of the pivot read new rows': (M, "inFront(atom) && !isInside(plan, atom) ? kept(c, t) : now(c, t),", "now(c, t),"),
  # heights and the queue
  'a row may stand on one of the same height': (M, "b['i32.ge_u'](height(c, q, r), below)", "b['i32.gt_u'](height(c, q, r), below)"),
  'a row may stand on any row': (M, "but: (r, skip) => c.branchOut(b['i32.ge_u'](height(c, q, r), below), skip)", "but: undefined"),
  'the rank is that of the round before': (M, "c.add(told(c, groupOf[t.id].g, 'clock'), 1)", "told(c, groupOf[t.id].g, 'clock')"),
  'the counter of rounds stands still': (M, " if (repairs) more(c, g, 'clock'); };", " };"),
  'a row is queued for each match it loses': (M, "      c.branchOut(b['i32.eq'](c.load(fate), mark), no);\n", ""),
  'the mark is the same in every batch': (M, "c.set(DOUBT, c.b['i32.or'](c.add(c.get(DOUBT), 1), c.i(MARK)));", "c.set(DOUBT, c.i(MARK));"),
  'the queue returns any row': (M, "    c.branchOut(b['i64.le_u'](y, x), out, i);\n", "    c.branchOut(c.i(1), out, i);\n"),
  'the queue looks at one child': (M, "b['i32.and'](c.less(right, n), b['i64.lt_u'](b['i64.load'](at(c, right), wide), b['i64.load'](at(c, left), wide)))", "c.i(0)"),
  'the queue keeps rows of a repair that gave up': (M, "    c.set(WAITING, c.i(0));\n    const outside", "    const outside"),
  'the first match that gives a key back is enough': (M, "c.goto(on, t.best ? c.i(0) : made);", "c.goto(on, made);"),
  'a row that is in doubt is not compared in its best value': (M, "      if (t.best) c.branchOut(b['i32.ne'](c.load(bestOf(c, t, old)), xs[t.arity - 1]), no);\n", ""),
  'lost matches are not counted': (M, "        more(c, g, 'matches', -1);\n", ""),
  # starting again, settle
  'a restart keeps the number of matches': (M, "        if (repairs) tell(c, g, 'matches', c.i(0));\n", ""),
  'a restart reads the version before': (M, "if (repairs) c.set(was(d), c.i(-1));", ""),
  'a restart leaves rows that a repair has put back': (M, "repairs ? [base, start, hi] : [base]", "[base, start]"),
  'settle: rows that came back are lost': (M, "          c.goto(back);\n          c.bind(gone);", "          c.goto(gone);\n          c.bind(gone);"),
  'settle: the best value is not compared': (M, "          if (t.best) c.branchOut(b['i32.ne'](c.load(bestOf(c, t, at)), c.load(bestOf(c, t, o))), gone);\n", ""),
  'settle: the row that came back can be dead': (M, "          c.branchOut(dead(c, t, at, c.get(hi(t))), gone);\n", ""),
  'settle: any row with these columns counts': (M, "          c.branchOut(b['i32.ne'](c.load(c.word(t.links!, at)), c.add(o, 1)), gone);\n", ""),
  'settle: after a restart, only listed rows are looked at': (M, "        c.branch(anew, all, listed);", "        c.branch(c.i(0), all, listed);"),
  # the host
  'ranks are not copied': (L, "      if (area.ranks !== undefined) copy(old.ranks!, area.ranks, 1);\n", ""),
  'matches and the counter of rounds are not copied': (L, "    next.lowered.groups?.forEach(({ at }, g) => words(next.memory, at, 2).set(kept[g]));\n", ""),
  'insertions come before removals': (L, "Number(a.present) - Number(b.present)", "Number(b.present) - Number(a.present)"),
  'every edit of a fact counts': (L, "edits = [...last.values()]", "edits = [...all]"),
  'changes: the best value is not compared': (L, "const same = (r: number, s: number) => !best ||", "const same = (r: number, s: number) => true ||"),
  'a failed batch leaves its instance in use': (L, "    from.clean = false;\n", ""),
  'after the switch the old instance is thrown away at once': (L, "      if (!from.instance.lowered.groups) {", "      if (!from.instance.lowered.groups) { this.#version = { ...from, before: from.now };"),
}
SEEDS = [('6', '80', ['not', 'best']), ('4', '64', ['not']), ('5', '48', ['best']), ('3', '32', [])]
def copy(to):
    shutil.copytree(f'{ROOT}/{APP}', to, ignore=shutil.ignore_patterns('node_modules', 'dist'))
def plant(name):
    file, old, new = MISTAKES[name]
    root = tempfile.mkdtemp(dir=folder)
    os.mkdir(f'{root}/apps')
    shutil.copytree(f'{folder}/app', f'{root}/{APP}')
    for link in ('packages', 'node_modules', 'logic'): os.symlink(f'{ROOT}/{link}', f'{root}/{link}')
    path = f'{root}/{APP}/src/{file}'; text = open(path).read()
    if text.count(old) != 1: return name, f'NOT PLANTED: {text.count(old)} places'
    open(path, 'w').write(text.replace(old, new))
    code = f"import {{ maintain }} from '{root}/{APP}/test/updates.ts'; const [seed, n, ...f] = process.argv.slice(2); maintain(+seed, +n, Object.fromEntries(f.map(x => [x, true])));"
    open(f'{root}/{APP}/run.ts', 'w').write(code)
    try:
        directed = subprocess.run(['node', '--conditions=ctk-source', '--test', 'test/removals.test.ts'], cwd=f'{root}/{APP}', capture_output=True, text=True, timeout=200).stdout if os.path.exists(f'{ROOT}/{APP}/test/removals.test.ts') else ''
        failed = [l[2:60] for l in directed.splitlines() if re.match('✖ (?!failing)', l)]
        said = [f'directed: {" | ".join(dict.fromkeys(failed))}'] if failed else []
        for seed, n, features in SEEDS:
            r = subprocess.run(['node', '--conditions=ctk-source', 'run.ts', seed, n, *features], cwd=f'{root}/{APP}', capture_output=True, text=True, timeout=200)
            if r.returncode:
                why = next((l for l in r.stderr.splitlines() if re.search('Error|remembers|has height|snapshot', l)), '?')
                return name, ' '.join(said) + f' random {" ".join(features) or "plain"}: {why[:110]}'
        return name, ' '.join(said) or 'NOT NOTICED'
    except subprocess.TimeoutExpired: return name, 'noticed: it does not end'
    finally: shutil.rmtree(root)
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
with tempfile.TemporaryDirectory(prefix='ctk-datalog-005-') as folder, ThreadPoolExecutor(3) as pool:
    copy(f'{folder}/app')                                             # the tree can change while this runs
    for name, said in pool.map(plant, sys.argv[1:] or MISTAKES): print(f'{name:76} {said}', flush=True)
