# perfbench.py — the timed workload of ctk-c's MicroPython (CTK-024): the release's tests/perf_bench benchmarks, run one
# after another in one process, each as upstream's run-perfbench.py runs it (its bm_params entry for N, M chosen as
# benchrun.py chooses it, bm_setup, run, result), printing each benchmark's name and result (not its time: the harness
# times the whole process), R times over. Usage: micropython perfbench.py DIR N M R [NAME…]
import sys

BENCHES = ("bm_chaos", "bm_fannkuch", "bm_fft", "bm_float", "bm_hexiom", "bm_nqueens", "bm_pidigits",
           "bm_wordcount", "core_locals", "core_qstr", "core_str", "core_yield_from", "misc_aes", "misc_mandel",
           "misc_pystone", "misc_raytrace")


def run(path, N, M):
    g = {"__name__": "bench"}
    with open(path) as f:
        exec(f.read(), g)
    cur, param = (0, 0), None
    for nm, p in g["bm_params"].items():
        if 10 * nm[0] <= 12 * N and nm[1] <= M and nm > cur:
            cur, param = nm, p
    if param is None:
        return "SKIP"
    go, result = g["bm_setup"](param)
    go()
    norm, out = result()
    return "%s %s" % (norm, out)


d, N, M, R = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
for name in sys.argv[5:] or BENCHES:
    out = set(run(d + "/" + name + ".py", N, M) for _ in range(R))
    print(name, *out)
