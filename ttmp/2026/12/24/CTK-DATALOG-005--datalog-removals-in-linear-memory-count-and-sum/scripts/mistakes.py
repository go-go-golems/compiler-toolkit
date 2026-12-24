"""The runner for planted mistakes (04-mistakes.py). Each mistake goes into its own copy of the app, taken from a commit: the tree can change
while this runs. The copy without a mistake runs first. It has to pass, and its time gives the limit for the others."""
import os, re, shutil, signal, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
ROOT, APP = os.getcwd(), 'apps/datalog'
def node(cwd, limit, *args):
    """Exit code, output and errors, or None after `limit` seconds. `node --test` has children, so the whole group is stopped."""
    p = subprocess.Popen(['node', '--conditions=ctk-source', *args], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
    try: out, err = p.communicate(timeout=limit); return p.returncode, out, err
    except BaseException as e:
        os.killpg(p.pid, signal.SIGKILL); p.communicate()
        if isinstance(e, subprocess.TimeoutExpired): return None
        raise
def run(commit, mistakes, tests, seeds, workers=3):
    signal.signal(signal.SIGTERM, lambda *_: os._exit(1) if stop() else None)
    folder = tempfile.mkdtemp(prefix='ctk-datalog-005-')
    def stop():
        subprocess.run(['pkill', '-KILL', '-f', folder]); shutil.rmtree(folder, ignore_errors=True); return True
    def attempt(plant, limit):
        root = tempfile.mkdtemp(dir=folder); app = f'{root}/{APP}'
        try:
            subprocess.run(f'git archive {commit} {APP} | tar -x -C {root}', shell=True, check=True, cwd=ROOT)
            for link in ('packages', 'node_modules', 'logic'): os.symlink(f'{ROOT}/{link}', f'{root}/{link}')
            if plant:
                file, old, new = plant; path = f'{app}/src/{file}'; text = open(path).read()
                if text.count(old) != 1: return f'NOT PLANTED: {text.count(old)} places'
                open(path, 'w').write(text.replace(old, new))
            open(f'{app}/run.ts', 'w').write(f"import {{ compare, maintain }} from '{app}/test/updates.ts'; const [seed, n, ...f] = process.argv.slice(2); (f.includes('compare') ? compare : maintain)(+seed, +n, Object.fromEntries(f.map(x => [x, true])));")
            said = []
            for args, what in [(['--test', *tests], 'directed'), *((['run.ts', seed, n, *features], 'random ' + (' '.join(features) or 'plain')) for seed, n, features in seeds)]:
                r = node(app, limit, *args)
                if r is None: return ' '.join([*said, f'{what}: does not end in {limit:.0f} s'])
                if not r[0]: continue
                if what == 'directed': said.append('directed: ' + ' | '.join(dict.fromkeys(l[2:60] for l in r[1].splitlines() if re.match('✖ (?!failing)', l)))); continue
                why = next((l for l in r[2].splitlines() if re.search('Error|remembers|has height|has the sums|snapshot', l)), '?')
                return ' '.join([*said, f'{what}: {why[:110]}'])
            return ' '.join(said) or 'NOT NOTICED'
        finally: shutil.rmtree(root, ignore_errors=True)
    try:
        with ThreadPoolExecutor(workers) as pool:
            # as many at a time as later, so that the times can be compared
            start = time.time(); same = list(pool.map(lambda _: attempt(None, 1200), range(workers))); took = time.time() - start
            print(f'{commit}, {" ".join(tests)}. Without a mistake: {", ".join(dict.fromkeys(same))}, {took:.0f} s', flush=True)
            if set(same) != {'NOT NOTICED'}: sys.exit('the app fails without a mistake')
            names = sys.argv[1:] or list(mistakes)
            for name, said in zip(names, pool.map(lambda n: attempt(mistakes[n], 4 * took), names)): print(f'{name:76} {said}', flush=True)
    finally: shutil.rmtree(folder, ignore_errors=True)
