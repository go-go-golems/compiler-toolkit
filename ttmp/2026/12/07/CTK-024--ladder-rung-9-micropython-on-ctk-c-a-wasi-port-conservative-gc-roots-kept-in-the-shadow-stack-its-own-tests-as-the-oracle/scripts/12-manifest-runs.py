# 12-manifest-runs.py — the runs of apps/c/realworld/micropython/manifest.json: one per test of the release's tests/
# that ships a .exp file and that the gcc-built port passes as the harness judges it (stdout alone equal to the .exp,
# exit 0), run in the test's directory.
#
#   python3 -I 12-manifest-runs.py TESTS_DIR GCC_MICROPYTHON RUN_TESTS_LOG MANIFEST
#
# RUN_TESTS_LOG is upstream run-tests.py's output for the gcc build (scripts/13-oracle.sh); its "pass" lines are the
# candidates. Left out: the tests run-tests.py judges specially (cmdline/, its regex-output list), and tests whose
# stdout alone differs from the .exp (they print the expected text on stderr; run-tests.py merges the two). The
# harness copies the test's directory into the run's tree and runs `micropython /tests/<dir>/<name>.py` with
# PWD=/tests/<dir> (the port changes to it, main.c).
import json
import os
import subprocess
import sys

tests, gcc, log, manifest = sys.argv[1:5]
REGEX = {"micropython/meminfo.py", "basics/bytes_compare3.py", "basics/builtin_help.py",
         "basics/weakref_callback_exception.py", "misc/sys_settrace_cov.py"}
passed = []
with open(log) as f:
    for line in f:
        parts = line.split()
        if len(parts) >= 2 and parts[0] == "pass":
            passed.append(parts[1])
runs, left = [], []
for t in sorted(set(passed)):
    if t.startswith("cmdline/") or t in REGEX:
        left.append((t, "judged specially by run-tests.py"))
        continue
    path = os.path.join(tests, t)
    with open(path + ".exp", "rb") as f:
        exp = f.read()
    r = subprocess.run([gcc, path], cwd=os.path.dirname(path), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       stdin=subprocess.DEVNULL, timeout=60)
    if r.returncode != 0 or r.stdout.replace(b"\r\n", b"\n") != exp:
        left.append((t, "stdout alone differs from the .exp (gcc build)"))
        continue
    d = os.path.dirname(t)
    runs.append({
        "name": t[:-3].replace("/", "_"),
        "args": ["/tests/" + t],
        "env": ["PWD=/tests/" + d],
        "files": [{"from": "tests/" + d, "to": "tests/" + d}],
        "check": {"exit": 0, "stdoutFile": "tests/" + t + ".exp"},
    })
with open(manifest) as f:
    m = json.load(f)
ours = lambda r: r["name"].startswith(("basics_", "micropython_", "misc_", "extmod_", "float_", "import_", "io_",
                                         "stress_", "unicode_"))
# the program as built for the tests, and the same with a collection before every allocation (MPY_GC_STRESS, the
# GC-roots stress test: the design doc §3.5), which runs every test but stress/ (minutes each under a collection per
# allocation)
plain = m["programs"][0]
plain["runs"] = [r for r in plain["runs"] if not ours(r)] + runs
stress = dict(plain, name="micropython-gcstress", defines={"MPY_GC_STRESS": "1"})
stress.pop("workload", None)  # timed as built, not under the stress
# (and micropython/extreme_exc.py, which fills the heap: 46 s under a collection per allocation)
stress["runs"] = [r for r in plain["runs"] if not r["name"].startswith("stress_") and r["name"] != "micropython_extreme_exc"]
m["programs"] = [plain, stress] + [q for q in m["programs"] if q["name"] not in ("micropython", "micropython-gcstress")]  # others (micropython-nothrow) kept
with open(manifest, "w") as f:
    json.dump(m, f, indent=1)
    f.write("\n")
print(f"{len(runs)} runs from {len(passed)} passing tests; left out:")
for t, why in left:
    print(f"  {t}: {why}")
