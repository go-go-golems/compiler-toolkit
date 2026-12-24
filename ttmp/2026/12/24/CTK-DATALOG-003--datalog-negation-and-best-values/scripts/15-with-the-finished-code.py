#!/usr/bin/env python3
"""The measurements and comparisons of step 1 with apps/datalog/src in the place of the prototype.
From the repository root: 15-with-the-finished-code.py [script …]   Without a script: the example and all timings.
Only 11-unchanged.ts needs the repository's history, for the app before this ticket.
Those with timings should run on a quiet machine: 03-start-again.ts 04-best-values.ts 05-dead-rows.ts 06-endless.ts 13-variants.ts"""
import glob, os, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
# beside `scripts`, because the scripts import apps/datalog/test/random.ts by a relative path
to = tempfile.mkdtemp(prefix='.finished-', dir=os.path.dirname(HERE))
# Three scripts name internals: the order of the marks, two lines of mid.ts, and a field for another number of dead rows.
CHANGES = {
  '09-example.ts': [("'base', 'was', 'replaced', 'lost'", "'base', 'replaced', 'was', 'size', 'lost'"), ('8 * id + k', '9 * id + k')],
  '13-variants.ts': [
    ('for (const { id } of predicates) tables[id].origins =', 'for (const { id, best } of predicates) if (best) tables[id].origins ='),
    ("c.branch(b['i32.ge_u'](old, c.get(hi(t.id))), unseen, seen);", "c.branchOut(b['i32.lt_u'](old, c.get(hi(t))), seen);"),
    ('c.branch(c.i(0), unseen, seen);', 'c.branchOut(c.i(1), seen);')],
  # beside the app before this ticket's code
  '11-unchanged.ts': [("'../../../../../../apps/datalog/src/index.ts'", "'./before/src/index.ts'"), ("'../../../../../../apps/datalog/src/mid.ts'", "'./before/src/mid.ts'"),
    ("'../../../../../../apps/datalog/test/random.ts'", "'./before/test/random.ts'"), ('(n >> 3) * 4 + (n & 7)', 'Math.floor(n / 9) * 4 + n % 9')],
  'prototype/linear.ts': [('Math.max(size, SPARE)', 'Math.max(size, (this as any).spare ?? SPARE)')],
}
try:
  for f in glob.glob(HERE + '/*.ts'): shutil.copy(f, to)
  shutil.copytree('apps/datalog/src', to + '/prototype')
  if '11-unchanged.ts' in sys.argv: subprocess.run(f'mkdir "{to}/before" && git archive 83f14b6 apps/datalog | tar -x --strip-components=2 -C "{to}/before"', shell=True, check=True)
  for file, pairs in CHANGES.items():
    text = open(f'{to}/{file}').read()
    for old, new in pairs:
      if text.count(old) != 1: sys.exit(f'not found in {file}: {old}')
      text = text.replace(old, new)
    open(f'{to}/{file}', 'w').write(text)
  for script in sys.argv[1:] or ['09-example.ts', '03-start-again.ts', '04-best-values.ts', '05-dead-rows.ts', '06-endless.ts', '13-variants.ts']:
    print('==', script, flush=True)
    subprocess.run(['node', '--conditions=ctk-source', f'{to}/{script}'], check=True)
finally: shutil.rmtree(to)
