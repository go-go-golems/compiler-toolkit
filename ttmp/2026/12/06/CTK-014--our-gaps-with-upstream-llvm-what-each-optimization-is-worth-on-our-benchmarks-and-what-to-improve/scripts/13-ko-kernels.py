#!/usr/bin/env python3
# 13-ko-kernels.py — LLVM -O2 pass knockouts on apps/wasm's 13 benchmark kernels (CTK-014), counted, not timed.
# Each knockout pipeline (11-ko-pipeline.py) builds every kernel twice through 10-ko-cc.py: wasm32 (then apps/wasm's
# x86-64 backend: engine "ours") and native x86-64 (engine "native", the bench's own flags). Two more builds:
# "clang" (plain clang-18 -O2, to check that the "base" pipeline reproduces it) and "ctkc" (ctk-c's module, ours only).
# Every build runs once under callgrind (15-count-driver.c, --toggle-collect=ctk014_region), at a tenth of the benchmark's n: the count is
# the instructions executed in one call of bench_run (Ir), deterministic, so it needs no reserved core. The checksum of every
# run must equal clang's at the same n (the correctness gate: LLVM's passes preserve semantics, so a difference would
# be a bug in our backend or in the knockout).
# Run on uu in a synced worktree (17-uu.sh), from the repository root:
#   python3 -I SCRIPTS/13-ko-kernels.py build WORK [--variants a,b] [--only fib,sieve]
#   python3 -I SCRIPTS/13-ko-kernels.py count WORK [--variants …] [--only …]     → WORK/counts.json
#   python3 -I SCRIPTS/13-ko-kernels.py report WORK                               → Markdown on stdout, WORK/ko.json
# JOBS (default 8) parallel jobs; VALGRIND (default ~/ctk-uu/bin/valgrind); CLANG (default clang-18).
import concurrent.futures as cf, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '../../../../../..'))
BENCH = os.path.join(REPO, 'apps/wasm/bench')
CLANG = os.environ.get('CLANG', 'clang-18')
LLD = os.environ.get('RUST_LLD', '/usr/lib/llvm-18/bin/lld')
VALGRIND = os.environ.get('VALGRIND', os.path.expanduser('~/ctk-uu/bin/valgrind'))
JOBS = int(os.environ.get('JOBS', '8'))
NODE = ['node', '--conditions=ctk-source', '--stack-size=4000']
KERNELS = {  # name: (n, result) from apps/wasm/bench/benchmarks.ts
    'fib': (1000, 'i32'), 'sieve': (32, 'i32'), 'matmul': (140, 'i32'), 'nbody': (11_000_000, 'i32'),
    'mandelbrot': (96, 'i32'), 'fannkuch': (30, 'i32'), 'sha256': (7500, 'i32'), 'chacha20': (22_000, 'i32'),
    'crc32': (17_000, 'i32'), 'quicksort': (34, 'i32'), 'xorshift64': (200_000_000, 'i64'), 'jacobi2d': (2250, 'i32'),
    'binary_trees': (10, 'i32'),
}
def n_count(name): return max(1, round(KERNELS[name][0] / 10))
WARN = ['-Wall', '-Wextra', '-Werror']
WASM_CFLAGS = ['--target=wasm32', '-O2', '-nostdlib']
NATIVE_CFLAGS = ['-O2', '-fPIC', '-shared', '-nostdlib', '-fno-math-errno', '-Wl,-z,defs']

def sh(cmd, env=None):
    r = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(' '.join(cmd) + '\n' + r.stdout[-2000:] + r.stderr[-2000:])
    return r.stdout

def args():
    a = sys.argv[1:]
    def opt(k):
        if k in a:
            i = a.index(k); v = a[i + 1]; del a[i:i + 2]; return v
    variants, only = opt('--variants'), opt('--only')
    return a, (variants.split(',') if variants else None), (only.split(',') if only else list(KERNELS))

def all_variants(work):
    return sorted(f[:-4] for f in os.listdir(os.path.join(work, 'pipes')) if f.endswith('.txt'))

def build_one(work, v, b):
    src = os.path.join(BENCH, 'src', b + '.c')
    d = os.path.join(work, v)
    os.makedirs(os.path.join(d, 'wasm'), exist_ok=True); os.makedirs(os.path.join(d, 'native'), exist_ok=True)
    if v.startswith('ctkc'):  # ctkc, ctkc-gotoall (every function in ctk-c's basic-block scheme), ctkc-ic (inlineCopy)
        wasm = os.path.join(d, 'wasm', b + '.wasm')
        env = dict(os.environ, CTK_C_INLINE_COPY='32') if v == 'ctkc-ic' else None
        sh(NODE + [os.path.join(HERE, '14-wasm-so.ts'), 'ctkc', src, wasm] + (['--goto-all'] if v == 'ctkc-gotoall' else []), env)
        return
    env = dict(os.environ)
    if v == 'clang':
        cc = [CLANG]
    else:
        cc = ['python3', '-I', os.path.join(HERE, '10-ko-cc.py')]
        env['KO_PIPELINE_FILE'] = os.path.join(work, 'pipes', v + '.txt'); env['KO_CLANG'] = CLANG
    obj = os.path.join(d, 'wasm', b + '.o')
    sh(cc + WASM_CFLAGS + WARN + ['-c', src, '-o', obj], env)
    sh([LLD, '-flavor', 'wasm', '--no-entry', '--export=bench_run', '-o', os.path.join(d, 'wasm', b + '.wasm'), obj])
    sh(cc + NATIVE_CFLAGS + WARN + [src, '-o', os.path.join(d, 'native', b + '.so')], env)

def build(work, variants, only):
    os.makedirs(work, exist_ok=True)
    sh(['python3', '-I', os.path.join(HERE, '11-ko-pipeline.py'), 'write', os.path.join(work, 'pipes')])
    sh([CLANG, '-O1', '-fno-optimize-sibling-calls', '-o', os.path.join(work, 'count-driver'), os.path.join(HERE, '15-count-driver.c'), '-ldl'])
    variants = variants or (['clang', 'ctkc'] + all_variants(work))
    jobs = [(v, b) for v in variants for b in only]
    with cf.ThreadPoolExecutor(JOBS) as ex:
        for (v, b), f in zip(jobs, [ex.submit(build_one, work, v, b) for v, b in jobs]):
            try: f.result()
            except Exception as e: print(f'build {v}/{b} FAILED: {str(e)[:600]}', flush=True)
    # our backend, JOBS node processes
    pairs = [(os.path.join(work, v, 'wasm', b + '.wasm'), os.path.join(work, v, 'ours', b + '.so')) for v, b in jobs]
    pairs = [p for p in pairs if os.path.exists(p[0])]
    lists = []
    for k in range(JOBS):
        part = pairs[k::JOBS]
        if not part: continue
        f = os.path.join(work, f'so-{k}.tsv'); open(f, 'w').write(''.join(f'{a}\t{b}\n' for a, b in part)); lists.append(f)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        for f, r in zip(lists, ex.map(lambda f: subprocess.run(NODE + [os.path.join(HERE, '14-wasm-so.ts'), 'so', f], capture_output=True, text=True), lists)):
            if r.returncode: print(f'ours {f}: {r.stderr[-1500:]}', flush=True)
    print(f'built {len(jobs)} (variant, kernel) pairs', flush=True)

def count_one(work, v, eng, b):
    so = os.path.join(work, v, eng, b + '.so')
    if not os.path.exists(so): return None
    out = os.path.join(work, v, eng, b + '.cg')
    n, res = n_count(b), KERNELS[b][1]
    r = subprocess.run([VALGRIND, '--tool=callgrind', '--toggle-collect=ctk014_region', f'--callgrind-out-file={out}',
                        os.path.join(work, 'count-driver'), so, str(n), res],
                       capture_output=True, text=True)
    if r.returncode:
        return {'error': r.stderr[-800:]}
    j = json.loads(r.stdout.strip().splitlines()[-1])
    m = re.search(r'^(?:summary|totals): (\d+)', open(out).read(), re.M)
    return {'ir': int(m.group(1)), 'checksum': j['checksum'], 'n': n}

def count(work, variants, only):
    variants = variants or (['clang', 'ctkc'] + all_variants(work))
    path = os.path.join(work, 'counts.json')
    counts = json.load(open(path)) if os.path.exists(path) else {}
    jobs = [(v, e, b) for v in variants for e in ('ours', 'native') for b in only if not (v.startswith('ctkc') and e == 'native')]
    with cf.ThreadPoolExecutor(JOBS) as ex:
        for (v, e, b), r in zip(jobs, ex.map(lambda j: count_one(work, *j), jobs)):
            if r is None: continue
            counts.setdefault(b, {}).setdefault(v, {})[e] = r
            if 'error' in r: print(f'count {v}/{e}/{b} FAILED: {r["error"]}', flush=True)
    json.dump(counts, open(path, 'w'), indent=1, sort_keys=True)
    print(f'counted {len(jobs)} runs into {path}', flush=True)

def report(work):
    counts = json.load(open(os.path.join(work, 'counts.json')))
    benches = [b for b in KERNELS if b in counts]
    variants = sorted({v for b in benches for v in counts[b]} - {'clang', 'base', 'ctkc', 'ctkc-gotoall', 'ctkc-ic'})
    bad = []
    for b in benches:
        ref = counts[b].get('clang', {}).get('native', {}).get('checksum')
        for v, es in counts[b].items():
            for e, r in es.items():
                if 'error' in r or r.get('checksum') != ref: bad.append(f'{b}/{v}/{e}: {r.get("checksum", r.get("error", "")[:80])} != {ref}')
    out = {'what': 'Ir inside bench_run (callgrind) at n/10; ratio = knockout / base', 'checksumMismatches': bad, 'kernels': {}}
    lines = ['# Knockouts on the kernels: instructions relative to the full -O2 pipeline (callgrind Ir in bench_run, n/10)', '']
    if bad: lines += ['**Checksum mismatches:** ' + '; '.join(bad), '']
    for e in ('ours', 'native'):
        lines += [f'## engine {e}', '', '| knockout | ' + ' | '.join(benches) + ' | geomean |', '|---|' + '---:|' * (len(benches) + 1)]
        rows = []
        for v in ['clang'] + (['ctkc', 'ctkc-ic', 'ctkc-gotoall'] if e == 'ours' else []) + variants:
            rs = []
            for b in benches:
                base = counts[b].get('base', {}).get(e, {}).get('ir'); x = counts[b].get(v, {}).get(e, {}).get('ir')
                rs.append(x / base if base and x else None)
                out['kernels'].setdefault(b, {}).setdefault(v, {})[e] = {'ir': x, 'ratio': rs[-1]}
            ok = [r for r in rs if r]
            import math
            g = math.exp(sum(math.log(r) for r in ok) / len(ok)) if ok else None
            rows.append((g or 0, v, rs, g))
        for _, v, rs, g in sorted(rows, key=lambda r: -r[0]) if True else rows:
            lines.append(f'| {v} | ' + ' | '.join(f'{r:.3f}' if r else '–' for r in rs) + f' | **{g:.3f}** |' if g else f'| {v} | – |')
        lines.append('')
    json.dump(out, open(os.path.join(work, 'ko.json'), 'w'), indent=1)
    print('\n'.join(lines))

if __name__ == '__main__':
    a, variants, only = args()
    cmd, work = a[0], os.path.abspath(a[1])
    {'build': lambda: build(work, variants, only), 'count': lambda: count(work, variants, only), 'report': lambda: report(work)}[cmd]()
