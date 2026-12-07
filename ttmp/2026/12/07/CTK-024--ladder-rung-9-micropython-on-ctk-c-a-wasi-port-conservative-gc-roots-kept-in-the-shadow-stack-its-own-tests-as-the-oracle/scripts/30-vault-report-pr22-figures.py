#!/usr/bin/env python3
# 30-vault-report-pr22-figures.py OUTDIR — the figures of the go-go-parc vault report on compiler-toolkit PR #22
# (CTK-023 and CTK-024: ladder rungs 7, 9 and 10). Run as `python3 -I`. Reads the tickets' records; the callgrind
# counts are quoted from CTK-023's diary Step 7 (they exist nowhere else as data).
#
# Light mode, white surface, the dataviz skill's reference palette, slots 1-3 in fixed order (validate_palette.js on
# slots 1-4: all checks pass, contrast WARN -> every bar carries a direct value label). ctk-c is slot 1 in every figure.
import csv
import re
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import FancyArrowPatch, Rectangle  # noqa: E402

HERE = Path(__file__).resolve().parent
TT = HERE.parent.parent  # ttmp/2026/12/07
CTK023 = next(TT.glob("CTK-023--*"))
CTK024 = HERE.parent
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # ctk-c, gcc, clang->wasm32->ours
INK, INK2, INK3 = "#191919", "#666666", "#9c9c9c"
GRID, AXIS, SURF = "#e7e7e7", "#c2c2c2", "#ffffff"
NEUTRAL = "#d9d9d9"

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 10, "text.color": INK, "axes.labelcolor": INK2,
    "axes.edgecolor": AXIS, "xtick.color": INK2, "ytick.color": INK2, "axes.facecolor": SURF,
    "figure.facecolor": SURF, "savefig.facecolor": SURF, "axes.spines.top": False, "axes.spines.right": False,
})


def save(fig, name):
    fig.savefig(OUT / name, dpi=160, bbox_inches="tight")
    plt.close(fig)
    print("wrote", OUT / name)


# ---- 1. timing: ratio to clang -O2 per workload and build --------------------------------------------------------
def read_bench(path):
    rows = {}
    with open(path) as f:
        for r in csv.DictReader(f):
            if r["ok"] == "true" and r["ratio_to_clang"]:
                rows[(r["workload"], r["build"])] = (float(r["ratio_to_clang"]), int(r["median"]) / 1e6)
    return rows


bench = {**read_bench(CTK023 / "various/ctk023-ladder-1.csv"), **read_bench(CTK024 / "various/ctk024-micropython-1.csv")}
workloads = [
    ("chibicc/chibicc", "chibicc (1,000 functions)"),
    ("xz/xzbench", "xz xzbench"),
    ("zstd/zbench", "zstd zbench"),
    ("micropython/micropython", "MicroPython (as tested)"),
    ("micropython/micropython-nothrow", "MicroPython nothrow\n(timing build)"),
]
builds = [("ctkc", "ctk-c", S1), ("gcc", "gcc -O2", S2), ("ours", "clang→wasm32→ours", S3)]
fig, ax = plt.subplots(figsize=(9, 5.2))
h = 0.24
for wi, (w, label) in enumerate(workloads):
    for bi, (b, bl, col) in enumerate(builds):
        y = wi + (bi - 1) * (h + 0.03)
        if (w, b) not in bench:
            ax.text(1.0, y, "  cannot run (setjmp: Wasm exception handling)", va="center", fontsize=8, color=INK2)
            continue
        ratio, ms = bench[(w, b)]
        ax.barh(y, ratio, height=h, color=col, left=0)
        ax.text(ratio * 1.03, y, f"{ratio:.2f}  ({ms:,.0f} ms)", va="center", fontsize=8, color=INK)
ax.axvline(1.0, color=INK3, lw=1, ls="--")
ax.text(1.0, len(workloads) - 0.45, "clang -O2 = 1", fontsize=8, color=INK2, ha="center")
ax.set_xscale("log")
ax.set_xlim(0.5, 14)
ax.set_xticks([0.5, 1, 2, 4, 8])
ax.set_xticklabels(["0.5", "1", "2", "4", "8"])
ax.set_yticks(range(len(workloads)))
ax.set_yticklabels([l for _, l in workloads])
ax.invert_yaxis()
ax.grid(axis="x", color=GRID, lw=0.8)
ax.set_axisbelow(True)
ax.set_xlabel("time relative to clang -O2, log scale (lower is faster); median of 5 rounds on uu's reserved CPU")
ax.legend(handles=[Rectangle((0, 0), 1, 1, color=c) for _, _, c in builds], labels=[l for _, l, _ in builds],
          loc="lower right", frameon=False, fontsize=9)
ax.set_title("Ladder rungs 7, 9 and 10: time per workload against clang -O2", loc="left", fontsize=11)
save(fig, "ctk-pr22-timing.png")

# ---- 2. MicroPython: run-tests.py outcomes and failure classes per build --------------------------------------------
md = (CTK024 / "various/01-oracle-run-tests.md").read_text()
counts = {}
for m in re.finditer(r"^\| (gcc -O2 \(reference\)|ctk-c|ctk-c, a collection per allocation) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|", md, re.M):
    counts[m.group(1)] = tuple(int(x) for x in m.group(2, 3, 4, 5))
classes = {}
for sec in re.split(r"^### Failures: ", md, flags=re.M)[1:]:
    name = sec.split("\n", 1)[0].strip()
    c = {}
    for row in re.finditer(r"^\| (\S+\.py) \| (.+?) \|$", sec, re.M):
        cl = row.group(2)
        key = ("no REPL" if "REPL" in cl else "no memory report with -v" if "memory report" in cl
               else "wasi-libc working directory" if "wasi-libc" in cl else "64-bit build" if "64-bit" in cl
               else "TIMEOUT under the stress" if "TIMEOUT" in cl else cl)
        c[key] = c.get(key, 0) + 1
    classes[name] = c
order = ["gcc -O2 (reference)", "ctk-c", "ctk-c, a collection per allocation"]
labels = ["gcc -O2 (reference)", "ctk-c", "ctk-c, a collection\nbefore every allocation"]
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 3.6), gridspec_kw={"width_ratios": [1.5, 1]})
for i, b in enumerate(order):
    tests, p, f, s = counts[b]
    left = 0
    for v, col, lab in [(p, S1, "pass"), (s, NEUTRAL, "skip"), (f, S2, "fail")]:
        a1.barh(i, v, left=left, color=col, height=0.55, edgecolor=SURF, linewidth=2)
        a1.text(left + v / 2, i, f"{v}", ha="center", va="center", fontsize=9, color=INK if col != S1 else SURF)
        left += v
a1.set_yticks(range(3))
a1.set_yticklabels(labels)
a1.invert_yaxis()
a1.set_xlim(0, 347)
a1.set_xlabel("tests of the release with a .exp (347; one flaky test ignored)")
a1.legend(handles=[Rectangle((0, 0), 1, 1, color=c) for c in (S1, NEUTRAL, S2)], labels=["pass", "skip (feature checks)", "fail"],
          loc="upper center", bbox_to_anchor=(0.5, -0.22), ncol=3, frameon=False, fontsize=9)
a1.set_title("upstream run-tests.py on three builds", loc="left", fontsize=11)
cls = ["no REPL", "no memory report with -v", "wasi-libc working directory", "64-bit build", "TIMEOUT under the stress"]
shades = [INK3, "#bdbdbd", S3, "#f2a600", "#ee7fac"]  # slots 3-5 for the classes, apart from pass/fail
for i, b in enumerate(order):
    left = 0
    for k, col in zip(cls, shades):
        v = classes[b].get(k, 0)
        if not v:
            continue
        a2.barh(i, v, left=left, color=col, height=0.55, edgecolor=SURF, linewidth=2)
        a2.text(left + v / 2, i, str(v), ha="center", va="center", fontsize=9, color=SURF if col == INK3 else INK)
        left += v
a2.set_yticks(range(3))
a2.set_yticklabels([])
a2.invert_yaxis()
a2.set_xlabel("failing tests, by class")
a2.legend(handles=[Rectangle((0, 0), 1, 1, color=c) for c in shades], labels=cls, loc="upper center",
          bbox_to_anchor=(0.5, -0.22), ncol=2, frameon=False, fontsize=8)
a2.set_title("every failure classified", loc="left", fontsize=11)
fig.text(0.01, -0.36, "Without -fgc-roots the stress build crashes in run-tests.py's platform probe (\"cannot detect platform: b'CRASH'\"), "
         "and the harness's 191 stress runs all fail; with it 189 of 191 pass.", fontsize=8.5, color=INK2)
save(fig, "ctk-pr22-micropython-tests.png")

# ---- 3. the GC roots: the shadow stack at a collection --------------------------------------------------------------
fig, ax = plt.subplots(figsize=(10, 6.2))
ax.set_xlim(0, 10)
ax.set_ylim(3.3, 10.6)
ax.axis("off")
x0, w = 0.6, 4.2
frames = [  # (y, height, label, fill, sublabel)
    (9.3, 0.8, "main: records the top, calls main_ (holds no roots)", NEUTRAL, None),
    (7.0, 2.1, None, None, None),  # f, drawn below
    (5.6, 1.2, "g (suspended at a call that may reach gc_collect)", "#eeeeee", "its own slot area, like f's"),
    (4.6, 0.8, "gc_alloc → gc_collect", "#eeeeee", None),
    (3.5, 0.95, "gc_collect: here[16/sizeof(uintptr_t)] = {0}", "#eeeeee", "fills the frame, so no stale word of a deeper frame remains"),
]
for y, hh, lab, fill, sub in frames:
    if lab is None:
        continue
    ax.add_patch(Rectangle((x0, y), w, hh, facecolor=fill, edgecolor=AXIS))
    ax.text(x0 + 0.12, y + hh - 0.3, lab, fontsize=8.5, va="center", color=INK)
    if sub:
        ax.text(x0 + 0.12, y + 0.25, sub, fontsize=7.5, va="center", color=INK2)
# f's frame: the pass's frame (entered first, so above f's own locals), then f's own locals
ax.add_patch(Rectangle((x0, 7.0), w, 2.1, facecolor=SURF, edgecolor=INK2, lw=1.2))
ax.text(x0 + 0.12, 8.85, "f, suspended at a call that may reach gc_collect", fontsize=8.5, color=INK)
ax.add_patch(Rectangle((x0 + 0.2, 7.85), w - 0.4, 0.75, facecolor=S1, edgecolor=SURF, alpha=0.9))
ax.text(x0 + 0.3, 8.38, "slot area (keepGcRoots' own frame, entered first)", fontsize=7.8, color=SURF, va="center")
xx = x0 + 0.3
for lab, words in [("v0 (i64)", 2), ("v1", 1), ("v2", 1), ("0", 1), ("0", 1)]:
    ww = 0.6 * words - 0.05
    ax.add_patch(Rectangle((xx, 7.92), ww, 0.28, facecolor=SURF if lab != "0" else "#d6e6f9", edgecolor=S1))
    ax.text(xx + ww / 2, 8.06, lab, fontsize=7, ha="center", va="center", color=INK)
    xx += 0.6 * words
ax.add_patch(Rectangle((x0 + 0.2, 7.12), w - 0.4, 0.6, facecolor="#eeeeee", edgecolor=AXIS))
ax.text(x0 + 0.3, 7.42, "f's own addressable locals (frame.enter of the source)", fontsize=7.8, color=INK2, va="center")
# the scan's range
ax.add_patch(FancyArrowPatch((x0 + w + 0.35, 3.65), (x0 + w + 0.35, 9.25), arrowstyle="<->", mutation_scale=12, color=INK, lw=1.2))
ax.text(x0 + w + 0.5, 6.4, "the scan:\nevery word from\ngc_collect's frame\nup to the top\nmain recorded", fontsize=8, va="center", color=INK)
ax.text(x0, 10.35, "shadow stack (grows down)", fontsize=9, color=INK2)
# the call site, on the right
rx = 6.9
ax.text(rx, 9.9, "before each call that may reach gc_collect", fontsize=9.5, color=INK)
code = [
    ("i64.store area+0,  v0   (i64s first: aligned)", INK),
    ("i32.store area+8,  v1   (all volatile)", INK),
    ("i32.store area+12, v2", INK),
    ("i32.store area+16, 0    clear what this", S1),
    ("i32.store area+20, 0    call does not use", S1),
    ("call gc_alloc(…)", INK),
]
for i, (t, c) in enumerate(code):
    ax.text(rx, 9.35 - i * 0.42, t, fontsize=8, family="DejaVu Sans Mono", color=c)
notes = [
    "values kept: live after the call, of type ptr, i32 or i64;",
    "not constants, static or frame addresses",
    "calls that may collect: a direct call that reaches",
    "gc_collect in the call graph, every call_indirect,",
    "never an import (WASI)",
    "nothing is reloaded: the collector does not move objects",
    "a word pointing into a block marks the block's head",
    "(gccollect.c: optimized code may hold interior pointers)",
]
for i, t in enumerate(notes):
    ax.text(rx, 5.9 - i * 0.36, t, fontsize=7.8, color=INK2)
ax.set_title("-fgc-roots=gc_collect: where the roots are when a collection runs", loc="left", fontsize=11)
save(fig, "ctk-pr22-gcroots-frame.png")

# ---- 4. what -fgc-roots costs: 7 alternating rounds ------------------------------------------------------------------
txt = (CTK024 / "various/ctk024-gcroots-cost-2.txt").read_text()
vals = {"roots": [], "noroots": []}
for m in re.finditer(r"^(\d+) (roots|noroots) (\d+) ms$", txt, re.M):
    vals[m.group(2)].append((int(m.group(1)), int(m.group(3))))
fig, ax = plt.subplots(figsize=(8, 3.4))
for key, lab, col in [("noroots", "without -fgc-roots", S2), ("roots", "-fgc-roots=gc_collect", S1)]:
    xs = [r for r, _ in vals[key]]
    ys = [v for _, v in vals[key]]
    ax.plot(xs, ys, "o-", color=col, lw=2, ms=8, markeredgecolor=SURF, markeredgewidth=2, label=lab)
    med = sorted(ys)[len(ys) // 2]
    ax.axhline(med, color=col, lw=1, ls=":")
    ax.text(7.25, med + 7, f"median {med} ms", va="bottom", fontsize=8.5, color=INK)
r = sorted(v for _, v in vals["roots"])[3] / sorted(v for _, v in vals["noroots"])[3]
ax.set_xlim(0.6, 8.6)
ax.set_xticks(range(1, 8))
ax.set_xlabel("round (the two builds alternate)")
ax.set_ylabel("wall time, ms")
ax.set_ylim(900, 1150)
ax.grid(axis="y", color=GRID, lw=0.8)
ax.set_axisbelow(True)
ax.legend(frameon=False, loc="center left", fontsize=9)
ax.set_title(f"ctk-c's micropython-nothrow with and without -fgc-roots: +{(r - 1) * 100:.0f} %, identical output",
             loc="left", fontsize=11)
save(fig, "ctk-pr22-gcroots-cost.png")

# ---- 5. zstd under callgrind: where ctk-c's instructions go --------------------------------------------------------
# CTK-023 diary Step 7: `zbench 1024 1` under callgrind (laptop): 1,999,726,344 instructions in ctk-c's build,
# 606,593,439 in clang's; ctk-c's hottest functions as shares of its total.
CTKC, CLANG = 1_999_726_344, 606_593_439
parts = [("ZSTD_RowFindBestMatch", 33.1), ("main (zbench's bitwise CRC)", 9.4), ("ZSTD_count", 7.7),
         ("ZSTD_hashPtrSalted", 4.9), ("ZSTD_row_getMatchMask", 3.7)]
fig, ax = plt.subplots(figsize=(9, 2.9))
left = 0
shades = [S1, INK3, "#5c9ce8", "#8db9ef", "#bcd6f5"]
for (name, pct), col in zip(parts, shades):
    v = CTKC * pct / 100 / 1e6
    ax.barh(1, v, left=left, color=col, height=0.55, edgecolor=SURF, linewidth=2)
    if pct >= 4.5:
        ax.text(left + v / 2, 1, f"{pct}%", ha="center", va="center", fontsize=8, color=SURF if col in (S1, INK3, "#5c9ce8") else INK)
    left += v
rest = CTKC / 1e6 - left
ax.barh(1, rest, left=left, color=NEUTRAL, height=0.55, edgecolor=SURF, linewidth=2)
ax.text(left + rest / 2, 1, "everything else", ha="center", va="center", fontsize=8, color=INK)
ax.text(CTKC / 1e6 + 20, 1, f"{CTKC / 1e6:,.0f} M", va="center", fontsize=9)
ax.barh(0, CLANG / 1e6, color=S2, height=0.55)
ax.text(CLANG / 1e6 + 20, 0, f"{CLANG / 1e6:,.0f} M   (ctk-c runs {CTKC / CLANG:.1f}× as many)", va="center", fontsize=9)
ax.set_yticks([0, 1])
ax.set_yticklabels(["clang", "ctk-c"])
ax.set_xlim(0, 2400)
ax.set_xlabel("instructions executed, millions (callgrind, zbench 1024 1)")
ax.legend(handles=[Rectangle((0, 0), 1, 1, color=c) for c in shades], labels=[n for n, _ in parts], loc="upper center",
          bbox_to_anchor=(0.5, -0.38), ncol=3, frameon=False, fontsize=8)
ax.set_title("zstd: the hot functions clang inlines stay calls in ctk-c's build", loc="left", fontsize=11)
save(fig, "ctk-pr22-zstd-callgrind.png")
