# Breaks one place of the combination at a time, in a copy of the app, and runs test/tables-wait.test.ts there. Each one has to fail.
# python3 -I 02-planted-mistakes.py APP [NUMBER…]
import concurrent.futures, os, re, shutil, subprocess, sys, tempfile
app = os.path.abspath(sys.argv[1])
MISTAKES = [
  ('nothing', []),
  ('the list of the variables keeps the mark', [('tables.ts', "rt.waits ? b['i32.and'](c.load(a), c.i(-4)) : c.load(a)", "c.load(a)")]),
  ('$take wakes nobody', [('compile.ts', "writes(tableLib.take, address(x), build(c, s, y)); c.binds++;", "writes(tableLib.take, address(x), build(c, s, y));")]),
  ('$give wakes nobody', [('compile.ts', "writes(tableLib.give, address(x), build(c, s, y)); c.binds++;", "writes(tableLib.give, address(x), build(c, s, y));")]),
  ('a waiting goal loses the goals of its variables', [('side.ts', "copies(c, bytes, () => {}, rt.waits)", "copies(c, bytes, () => {}, false)")]),
  ('a moved record keeps its old address', [('tables.ts', "c.b.select(c.add(x, c.b['i32.shl'](by, c.i(2))), x, isRecord(c, x, at))", "x")]),
  ('values and frames in one clause', [('library.ts', "'$hand'(W, A, F, R, I) :- '$go_on'(W, A, F),", "'$hand'(W, A, F, R, I) :- '$give'(W, A), '$resume'(F),")]),
  ('no frame for the functions behind woken goals', [('compile.ts', "frame: captures ? frameOfRest(name, words, barrier, symbols) : undefined", "frame: undefined")]),
  ('the body of a stored clause is a plain frame', [('capture.ts', "'$run_clause/5 1.0@2': [KIND.goal, 'Body'], '$run_clause/5 2.0@2': [KIND.goal, 'Body'],", "")]),
  ('conditions of an answer are dropped', [('link.ts', "waits ? body : body.filter", "false ? body : body.filter")]),
  ('decided conditions count', [('library.ts', "'$settled'(V, T) :- '$frozen'(V, G),", "'$settled'(V, T) :- term_variables(V, K), '$held'(K, H, []), ( H = [_|_] -> G = H ; G = true ),")]),
  ('shift/1 wakes nobody', [('compile.ts', "c.branchOut(c.get(G.woken), due);\n        cold.push(() => { c.bind(due); jump(c, preds.get('$wake/1')!.func, ...lead(c.get(G.h)), c.call(waitLib.woken)); });", "cold.push(() => { c.bind(due); jump(c, preds.get('$wake/1')!.func, ...lead(c.get(G.h)), c.call(waitLib.woken)); });")]),
]
if sys.argv[2:]: MISTAKES = [MISTAKES[int(i)] for i in sys.argv[2:]]
def one(m):
    name, edits = m
    d = tempfile.mkdtemp(prefix='planted-', dir=app)
    try:
        for x in ('src', 'test'): shutil.copytree(os.path.join(app, x), os.path.join(d, x))
        for f in ('package.json', 'tsconfig.json'): shutil.copy(os.path.join(app, f), d)
        for f, a, b in edits:
            p = os.path.join(d, 'src', f); s = open(p).read()
            if s.count(a) != 1: return name, f'the text to replace is there {s.count(a)} times in {f}', False
            open(p, 'w').write(s.replace(a, b))
        r = subprocess.run(['node', '--conditions=ctk-source', '--stack-size=4000', '--test', 'test/tables-wait.test.ts'], cwd=d, capture_output=True, text=True, timeout=110)
        failed = sorted(set(re.findall(r'^✖ (.*?) \(\d', r.stdout, re.M)))
        why = re.search(r'^\s+(\w*Error[^\n]*)', r.stdout, re.M)
        return name, (f'{len(failed)} fail: ' + '; '.join(x[:50] for x in failed) + (' | ' + why.group(1)[:110] if why else '')) if failed else 'all pass', bool(failed) == bool(edits)
    except subprocess.TimeoutExpired: return name, 'does not end', bool(edits)
    finally: shutil.rmtree(d)
with concurrent.futures.ThreadPoolExecutor(5) as ex: out = list(ex.map(one, MISTAKES))
for name, what, ok in out: print('ok   ' if ok else 'WRONG', name, '->', what)
