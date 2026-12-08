# 13-classify.py — the oracle's counts and every failure's class, from upstream run-tests.py's logs of the gcc build
# (the reference) and of other builds (the ctk-c builds), as a Markdown report on stdout.
#
#   python3 -I 13-classify.py GCC_LOG NAME=LOG…
#
# A failure is one of: a missing port feature (it fails on gcc too; the class says which), a known platform difference
# (wasi-libc, listed below with why), or "unexplained" (a ctk-c bug until shown otherwise: the report flags it).
import re
import sys

KNOWN = {
    "extmod/vfs_posix_enoent.py": "wasi-libc: the working directory is a string; getcwd() does not fail when it was removed",
    "extmod/vfs_posix_paths.py": "wasi-libc: chdir('dir/..') keeps the '..' in the working directory",
    "stress/recursive_iternext.py": "TIMEOUT under a collection per allocation (run-tests.py's limit): slow, not wrong",
    "micropython/extreme_exc.py": "TIMEOUT under a collection per allocation (it fills the heap): run alone it takes 46 s and its output equals the .exp",
}
# gcc's own failures that the wasm32 builds pass, and why
GCC_ONLY = {
    "basics/memoryview_slice_size.py": "64-bit: on x86-64 slicing a memoryview past 2**56 gives no OverflowError in this port's configuration (the wasm32 builds take the test's 32-bit branch and pass)",
    "basics/weakref_callback_exception.py": "the conservative scan of the native stack and registers finds a stale pointer to the object, "
    "which then outlives gc.collect() and its weakref callback does not run; ctk-c's scan sees only the values -fgc-roots stored",
}


def parse(path):
    res = {"pass": set(), "fail": set(), "skip": set(), "flaky": set()}
    with open(path) as f:
        for line in f:
            m = re.match(r"^(pass|FAIL|skip|SKIP|fail)\s+(\S+\.py)", line)
            if m:
                k = m.group(1).lower()
                res[k].add(m.group(2))
            m = re.match(r"^\d+ tests had known-flaky failures \(ignored\): (\S+\.py)", line)
            if m:
                res["flaky"].add(m.group(1))
            m = re.match(r"^\d+ tests (failed|skipped): (.*)$", line)
            if m:
                res["fail" if m.group(1) == "failed" else "skip"].update(t for t in m.group(2).split() if t.endswith(".py"))
    res["fail"] -= res["flaky"]
    return res


def port_class(t):
    if t.startswith("cmdline/repl_"):
        return "missing port feature: a REPL (the port has none: a WASI command has no terminal)"
    if t.startswith("cmdline/cmd_showbc") or t == "cmdline/cmd_verbose.py":
        return "missing port feature: with -v the unix port prints a memory report at exit (mp_micropython_mem_info); ours does not"
    if t.startswith("cmdline/"):
        return "missing port feature: the unix port's command line"
    return "fails on the gcc build too: the port's configuration"


gcc = parse(sys.argv[1])
total = len(gcc["pass"] | gcc["fail"] | gcc["skip"] | gcc["flaky"])
print(f"| build | tests | pass | fail | skip | flaky (ignored) |\n|---|---|---|---|---|---|")
builds = [("gcc -O2 (reference)", gcc)]
for arg in sys.argv[2:]:
    name, path = arg.split("=", 1)
    builds.append((name, parse(path)))
for name, r in builds:
    n = len(r["pass"] | r["fail"] | r["skip"] | r["flaky"])
    print(f"| {name} | {n} | {len(r['pass'])} | {len(r['fail'])} | {len(r['skip'])} | {len(r['flaky'])} |")
unexplained = 0
for name, r in builds:
    print(f"\n### Failures: {name}\n\n| test | class |\n|---|---|")
    for t in sorted(r["fail"]):
        if t in KNOWN:
            c = KNOWN[t]
        elif t in GCC_ONLY:
            c = "gcc's build only: " + GCC_ONLY[t]
        elif t in gcc["fail"] or t in gcc["flaky"]:
            c = port_class(t)
        else:
            c = "UNEXPLAINED (passes on gcc)"
            unexplained += 1
        print(f"| {t} | {c} |")
    only = sorted(gcc["fail"] - r["fail"] - r["skip"]) if r is not gcc else []
    for t in only:
        print(f"\nPassing here, failing on gcc: {t}: {GCC_ONLY.get(t, 'UNEXPLAINED')}")
print("\n### Skipped (run-tests.py's feature checks: what the port does not have)\n")
dirs = {}
for t in sorted(gcc["skip"]):
    dirs.setdefault(t.split("/")[0], []).append(t.split("/")[1][:-3])
for d, ts in sorted(dirs.items()):
    print(f"- {d} ({len(ts)}): {', '.join(ts)}")
print(f"\nunexplained failures: {unexplained}")
