#!/usr/bin/env python3
"""Which mistakes do the tests of apps/datalog notice? Each is planted in a copy, and test/linear.test.ts runs on it.
From the repository root: python3 <this file> [directory for the copy] [part of a mistake's name]
With ROWS_ALONE=1 the tests compare rows, additions and their order, but not the number of matches."""
import os, re, shutil, signal, subprocess, sys, tempfile

root = os.getcwd()
copy = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
app = os.path.join(copy, 'apps', 'datalog')
mid, linear, constants = 'src/mid.ts', 'src/linear.ts', 'src/constants.ts'
only = sys.argv[2] if len(sys.argv) > 2 else ''
mistakes = [
  ('nothing', mid, '', ''),
  ('an insert variant reads the last round', mid, "phase === 'round' ? lo : start", 'lo'),
  ('a round variant reads the whole batch', mid, "phase === 'round' ? lo : start", 'start'),
  ('begin does not move start', mid, 'c.run(advance[id]); c.set(start(id), c.get(count(id)));', 'c.run(advance[id]);'),
  ('an old view reads the delta too', mid, "c.get(view === 'old' ? mark(t.id) : hi(t.id))", 'c.get(hi(t.id))'),
  ('an old view on a chain is not cut off', mid, "if (index && view === 'old') c.branchOut", 'if (false) c.branchOut'),
  ('input relations do not advance', mid, 'if (input) c.run(advance[id]);', ''),
  ('the insert variants do not run', mid, "pass('insert');", ''),
  ('the indexes miss the first new row', mid, 'c.each(from, to, (r, next)', 'c.each(c.add(from, 1), to, (r, next)'),
  ('restore leaves out the last row', mid, 'c.each(c.i(0), rows, r =>', 'c.each(c.i(1), rows, r =>'),
  ('a relation takes one row too many', mid, "b['i32.ge_u'](n, c.i(t.room))", "b['i32.gt_u'](n, c.i(t.room))"),
  ('resized forgets the other relations', mid, '...Object.fromEntries(relations.map(r => [r.name, r.room])), ...rows', '...rows'),
  ('resized forgets the limit', mid, 'lower(source, { limit, rows:', 'lower(source, { rows:'),
  ('a failed batch leaves its instance in use', linear, 'this.#clean = false;', ''),
  ('no instance is ever clean', linear, 'this.#clean = true;', ''),
  ('rows are copied from the start of memory', linear, 'bytes(this.#instance, this.#lowered.relations[area.id], length)', 'bytes(this.#instance, area, length)'),
  ('the new program is kept before the batch is complete', linear, 'next = this.#restored(lowered);\n      restarts++;', 'next = this.#restored(lowered);\n      this.#lowered = lowered;\n      restarts++;'),
  ('the additions begin at the wrong version', linear, 'this.#before = this.#sizes;', ''),
  ('databases share their constants (the rows stay right: only the table grows for all)', linear, 'this.#constants = new Constants(lowered.constants);', 'this.#constants = ((lowered as any).program.shared ??= new Constants(lowered.constants));'),
  ('an integer and a symbol are the same constant', constants, 'tupleKey([value])', "String(typeof value === 'object' ? value.text : value)"),
]
shutil.copytree(os.path.join(root, 'apps', 'datalog'), app, ignore=shutil.ignore_patterns('node_modules'), dirs_exist_ok=True)
if not os.path.exists(os.path.join(copy, 'node_modules')): os.symlink(os.path.join(root, 'node_modules'), os.path.join(copy, 'node_modules'))
if os.environ.get('ROWS_ALONE'):
    path, line = os.path.join(app, 'test/updates.ts'), "      assert.equal(n, attempts(updated), 'matches of ' + what);\n"
    text = open(path).read()
    assert text.count(line) == 1
    open(path, 'w').write(text.replace(line, ''))
missed = 0
for what, file, old, new in mistakes:
    if only not in what: continue
    path = os.path.join(app, file)
    text = open(os.path.join(root, 'apps', 'datalog', file)).read()
    assert not old or text.count(old) == 1, f'{what}: the text occurs {text.count(old)} times'
    open(path, 'w').write(text.replace(old, new) if old else text)
    # `node --test` runs each file in a child of its own, which outlives a parent that is killed: end the whole group.
    run = subprocess.Popen(['node', '--conditions=ctk-source', '--test', 'test/linear.test.ts'], cwd=app, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    try:
        out = run.communicate(timeout=60)[0]
        failed = list(dict.fromkeys(re.findall(r'^✖ (.*?) \([\d.]+ms\)', out, re.M)))
    except subprocess.TimeoutExpired:
        os.killpg(run.pid, signal.SIGKILL)
        run.communicate()
        failed = ['it does not end']
    open(path, 'w').write(text)
    missed += old != '' and not failed
    print(f'{what}: ' + (f'{len(failed)} failed: ' + '; '.join(f[:60] for f in failed) if failed else 'NOT NOTICED' if old else 'all pass'), flush=True)
print(f'{missed} not noticed')
