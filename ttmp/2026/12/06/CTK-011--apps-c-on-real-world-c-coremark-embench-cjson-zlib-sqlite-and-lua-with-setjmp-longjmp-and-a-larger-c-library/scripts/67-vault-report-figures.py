"""Figures for the CTK-011 vault report. Every number below is copied from a CTK-011 diary (02 Step 9, 05 Step 9,
06 Step 11) or recomputed from the timings JSON of diary 02 Step 9 (timings.json, extracted from the diary)."""
import json
import math
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FixedLocator, FixedFormatter, NullLocator
from matplotlib import font_manager
for _f in ("Inter-Regular.otf", "Inter-Medium.otf", "Inter-SemiBold.otf"):
    font_manager.fontManager.addfont(f"/usr/share/fonts/opentype/inter/{_f}")

OUT = sys.argv[1]

SURFACE = "#ffffff"
INK = "#191919"
INK2 = "#666666"
GRID = "#e7e7e7"
AXIS = "#c2c2c2"
S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # categorical slots 1-3 (validated light)

plt.rcParams.update({
    "font.family": "Inter",
    "font.size": 10,
    "axes.edgecolor": AXIS,
    "axes.labelcolor": INK2,
    "xtick.color": INK2,
    "ytick.color": INK,
    "axes.facecolor": SURFACE,
    "figure.facecolor": SURFACE,
})


def gm(xs):
    return math.exp(sum(math.log(x) for x in xs) / len(xs))


# ---------------------------------------------------------------- data
# (label, clang -O2 / gcc, clang->wasm32 / gcc, ctk-c / gcc); diary 02 Step 9, 05 Step 9, 06 Step 11
workloads = [
    ("CoreMark (100,000 iterations)", 1.23, 1.29, 2.00),
    ("Embench-IoT, geomean of 19*", 0.88, 1.02, 1.71),
    ("zlib, zbench 8 MiB × 5", 1.01, 1.27, 1.41),
    ("SQLite speedtest1 --size 50", 1.02, 1.22, 1.58),
    ("Lua fib(35)**", 1.05, 1.29, 2.36),
    ("Lua spectral(600)**", 1.19, 1.43, 2.63),
    ("Lua tables(400000)**", 0.95, 0.88, 1.22),
    ("Lua strings(200000)**", 0.99, 1.02, 1.36),
    ("QuickJS, toolkit test bundles", 0.98, 1.28, 2.22),
    ("QuickJS microbench, geomean of 67", 1.01, 1.70, 2.96),
]

# ctk-c / clang->wasm32 on the same backend and C library (Lua: lua-nothrow through both compilers)
gap = [
    ("CoreMark", 6892.1 / 4428.4),
    ("Embench-IoT, geomean of 17", None),  # filled below from timings.json
    ("zlib zbench", 2260.5 / 2035.1),
    ("SQLite speedtest1", 3.1985 / 2.4607),
    ("Lua fib(35), nothrow", 1.5727 / 0.9031),
    ("Lua spectral(600), nothrow", 2.0398 / 1.0258),
    ("Lua tables, nothrow", 1.2466 / 0.9140),
    ("Lua strings, nothrow", 0.5287 / 0.3952),
    ("QuickJS toolkit bundles", 4281 / 2463),
    ("QuickJS microbench, geomean", 1.74),
]

t = json.load(open("timings.json"))
by = {}
for r in t:
    by.setdefault((r["project"], r["program"]), {})[r["build"]] = r["median"]
emb = []
for (proj, prog), b in by.items():
    if proj != "embench":
        continue
    g = b["gcc"]
    emb.append((prog, b["ctk-c"] / g, b["clang-wasm"] / g if b["clang-wasm"] else None,
                b["ctk-c"] / b["clang-wasm"] if b["clang-wasm"] else None))
gap[1] = ("Embench-IoT, geomean of 17", gm([e[3] for e in emb if e[3]]))


def log_axis(ax, lo, hi, ticks):
    ax.set_xscale("log")
    ax.set_xlim(lo, hi)
    ax.xaxis.set_major_locator(FixedLocator(ticks))
    ax.xaxis.set_major_formatter(FixedFormatter([f"{v:g}×" for v in ticks]))
    ax.xaxis.set_minor_locator(NullLocator())
    ax.grid(axis="x", color=GRID, linewidth=1)
    ax.set_axisbelow(True)
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.tick_params(axis="y", length=0)
    ax.tick_params(axis="x", length=0)


# ---------------------------------------------------------------- figure 1: the ladder's timings
fig, ax = plt.subplots(figsize=(9.0, 5.4), dpi=200)
n = len(workloads)
ys = list(range(n))[::-1]
log_axis(ax, 0.8, 3.6, [0.8, 1, 1.25, 1.5, 2, 2.5, 3])
ax.axvline(1.0, color=INK2, linewidth=1)
for y, (_, cl, cw, ck) in zip(ys, workloads):
    ax.plot([min(cl, cw, ck), max(cl, cw, ck)], [y, y], color=GRID, linewidth=2, zorder=1, solid_capstyle="round")
series = [
    ("clang -O2, native", 1, S3, "s"),
    ("clang → wasm32 -O2, on our x86-64 backend", 2, S2, "D"),
    ("ctk-c -O1 → wasm32, on our x86-64 backend", 3, S1, "o"),
]
for name, k, color, marker in series:
    ax.scatter([w[k] for w in workloads], ys, s=58, color=color, marker=marker, edgecolors=SURFACE, linewidths=2,
               zorder=3, label=name)
for y, w in zip(ys, workloads):
    ax.text(w[3] * 1.035, y, f"{w[3]:.2f}", va="center", ha="left", fontsize=9, color=INK)
ax.set_yticks(ys)
ax.set_yticklabels([w[0] for w in workloads])
ax.set_xlabel("median run time ÷ gcc -O2's median (log scale; left of 1× is faster than gcc)")
ax.text(0.985, n - 0.45, "gcc -O2 = 1×", ha="right", va="bottom", fontsize=8.5, color=INK2)
ax.set_ylim(-0.7, n - 0.1)
leg = ax.legend(loc="upper center", bbox_to_anchor=(0.36, 1.13), ncol=3, frameon=False, fontsize=8.6,
                handletextpad=0.3, columnspacing=1.2)
fig.text(0.01, 0.015,
         "uu.local (Ryzen 9 3950X), one reserved core (CPU 15), medians of 5 runs (CoreMark, Embench, zlib) or 3 runs.  "
         "* clang → wasm32: 17 of 19 (two do not link).\n"
         "** clang → wasm32 for Lua is lua-nothrow (a Lua error aborts; no setjmp); ctk-c is Lua with its setjmp. "
         "Sources: CTK-011 diaries 02 Step 9, 05 Step 9, 06 Step 11.",
         fontsize=7.4, color=INK2, ha="left", va="bottom")
fig.subplots_adjust(left=0.31, right=0.97, top=0.88, bottom=0.17)
fig.savefig(f"{OUT}/ctk-c-realworld-time-vs-gcc.png")
plt.close(fig)

# ---------------------------------------------------------------- figure 2: the producer gap
fig, ax = plt.subplots(figsize=(9.0, 4.6), dpi=200)
g2 = sorted(gap, key=lambda r: r[1])
ys = list(range(len(g2)))
ax.set_xlim(0, 2.25)
ax.grid(axis="x", color=GRID, linewidth=1)
ax.set_axisbelow(True)
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
ax.tick_params(axis="both", length=0)
ax.barh(ys, [r[1] for r in g2], height=0.55, color=S1, zorder=2)
ax.axvline(1.0, color=INK2, linewidth=1, zorder=3)
for y, (_, v) in zip(ys, g2):
    ax.text(v + 0.03, y, f"{v:.2f}×", va="center", ha="left", fontsize=9, color=INK)
ax.set_yticks(ys)
ax.set_yticklabels([r[0] for r in g2])
ax.set_xticks([0, 0.5, 1, 1.5, 2])
ax.set_xticklabels(["0", "0.5×", "1×", "1.5×", "2×"])
ax.set_xlabel("ctk-c's run time ÷ clang → wasm32's (same x86-64 backend, WASI host and C library)")
fig.text(0.01, 0.015,
         "Ratios of the medians in CTK-011 diaries 02 Step 9, 05 Step 9 and 06 Step 11. Lua: lua-nothrow through both compilers.\n"
         "The Embench geomean (the 17 that both link) is recomputed from diary 02's timings JSON.",
         fontsize=7.4, color=INK2, ha="left", va="bottom")
fig.subplots_adjust(left=0.25, right=0.97, top=0.96, bottom=0.22)
fig.savefig(f"{OUT}/ctk-c-realworld-producer-gap.png")
plt.close(fig)

# ---------------------------------------------------------------- figure 3: Embench per benchmark
fig, ax = plt.subplots(figsize=(8.0, 6.0), dpi=200)
e2 = sorted(emb, key=lambda r: r[1])
ys = list(range(len(e2)))
log_axis(ax, 0.5, 8.5, [0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8])
ax.axvline(1.0, color=INK2, linewidth=1)
for y, (_, ck, cw, _r) in zip(ys, e2):
    if cw:
        ax.plot([min(ck, cw), max(ck, cw)], [y, y], color=GRID, linewidth=2, zorder=1, solid_capstyle="round")
ax.scatter([r[2] for r in e2 if r[2]], [y for y, r in zip(ys, e2) if r[2]], s=58, color=S2, marker="D",
           edgecolors=SURFACE, linewidths=2, zorder=3, label="clang → wasm32 -O2 (aha-mont64 and cubic do not link)")
ax.scatter([r[1] for r in e2], ys, s=58, color=S1, marker="o", edgecolors=SURFACE, linewidths=2, zorder=3,
           label="ctk-c -O1 → wasm32")
for y, r in zip(ys, e2):
    if r[1] > 2.0:
        ax.text(r[1] * 1.05, y, f"{r[1]:.2f}", va="center", ha="left", fontsize=9, color=INK)
ax.set_yticks(ys)
ax.set_yticklabels([r[0] for r in e2])
ax.set_ylim(-0.7, len(e2) - 0.3)
ax.set_xlabel("median run time ÷ gcc -O2's (log scale), both wasm32 modules on apps/wasm's x86-64 backend")
ax.legend(loc="lower right", frameon=False, fontsize=8.6)
fig.text(0.01, 0.012, "Embench-IoT 1.0 at CPU_MHZ=2000, uu.local CPU 15, medians of 5. Source: CTK-011 diary 02 Step 9 (timings JSON).",
         fontsize=7.4, color=INK2, ha="left", va="bottom")
fig.subplots_adjust(left=0.2, right=0.97, top=0.97, bottom=0.11)
fig.savefig(f"{OUT}/ctk-c-realworld-embench.png")
plt.close(fig)

print("gap:", [(r[0], round(r[1], 3)) for r in gap])
