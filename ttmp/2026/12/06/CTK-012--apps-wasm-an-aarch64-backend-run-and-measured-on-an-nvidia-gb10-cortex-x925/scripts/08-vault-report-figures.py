# Figures for the CTK-012 vault report, computed from the ticket's result files (smallest median per cell over the two
# runs of a measurement, as scripts/06-combine-runs.ts does).
#   python3 figures.py RESULTS_DIR OUT_DIR
import json
import math
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import NullFormatter

res, out = sys.argv[1], sys.argv[2]

SURFACE = "#ffffff"
INK = "#191919"
INK2 = "#666666"
GRID = "#e7e7e7"
AXIS = "#c2c2c2"
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
GRAY = "#9c9c9c"

plt.rcParams.update({
    "font.family": "sans-serif",
    "font.sans-serif": ["DejaVu Sans"],
    "font.size": 10,
    "axes.edgecolor": AXIS,
    "axes.labelcolor": INK2,
    "xtick.color": INK2,
    "ytick.color": INK,
    "axes.facecolor": SURFACE,
    "figure.facecolor": SURFACE,
})


def load(f):
    with open(f"{res}/{f}") as fh:
        return json.load(fh)


def combine(files):
    runs = [load(f) for f in files]
    names = [b["name"] for b in runs[0]["benchmarks"]]
    def best(n, e):
        return min(next(b for b in r["benchmarks"] if b["name"] == n)["engines"][e]["median_ns"] for r in runs)
    return names, best


def gm(xs):
    return math.exp(sum(math.log(x) for x in xs) / len(xs))


final_names, final = combine(["s6-run1.json", "s6-run2.json"])
first_names, first = combine(["a1-run1.json", "base-run1.json"])
assert final_names == first_names
names = final_names


def ratio(best, n, e, base="native"):
    return best(n, e) / best(n, base)


def style(ax):
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(AXIS)
    ax.tick_params(axis="y", length=0)
    ax.tick_params(axis="x", colors=INK2)
    ax.grid(axis="x", color=GRID, linewidth=1, linestyle="-")
    ax.set_axisbelow(True)


# ---------------------------------------------------------------- 1. per benchmark, ratios to clang -O2 (final runs)
series = [("ours", "ours (our AArch64 backend)", BLUE, "o"),
          ("native-novec", "clang -O2 without vectorization", ORANGE, "s"),
          ("wazero-compiler", "wazero v1.9.0, arm64 compiler", AQUA, "D")]
rows = names + ["geometric mean"]
fig, ax = plt.subplots(figsize=(8.4, 7.0), dpi=160)
style(ax)
ys = list(range(len(rows)))[::-1]
DODGE = {"ours": 0.28, "native-novec": 0.0, "wazero-compiler": -0.28}
for key, label, color, marker in series:
    vals = [ratio(final, n, key) for n in names]
    vals.append(gm(vals))
    ax.scatter(vals, [y + DODGE[key] for y in ys], s=64, color=color, marker=marker, edgecolors=SURFACE, linewidths=2, zorder=3, label=label)
ax.axvline(1.0, color=INK2, linewidth=1, zorder=2)
ax.set_xscale("log")
ticks = [0.75, 1, 1.5, 2, 3, 5, 8]
ax.set_xticks(ticks)
ax.set_xticklabels([f"{t:g}" for t in ticks])
ax.set_xlim(0.7, 10)
ax.xaxis.set_minor_formatter(NullFormatter())
ax.set_yticks(ys)
ax.set_yticklabels(rows)
for lab in ax.get_yticklabels():
    if lab.get_text() == "geometric mean":
        lab.set_fontweight("bold")
ax.axhline(0.5, color=GRID, linewidth=1)
# selective labels: the geometric means only
for key, _, _, _ in series:
    vals = [ratio(final, n, key) for n in names]
    g = gm(vals)
    ax.annotate(f"{g:.2f}", (g, DODGE[key]), xytext=(9, 0), textcoords="offset points", va="center", fontsize=9, color=INK)
ax.set_xlabel("time relative to clang -O2 = 1 (log scale; lower is faster)")
fig.text(0.015, 0.975, "Thirteen benchmarks on one Cortex-X925 core of an NVIDIA GB10", color=INK, fontsize=12, ha="left", va="top")
fig.text(0.015, 0.94, "Median of 9 calls, smallest of 2 runs per cell; scalar Wasm modules; every checksum equals clang's",
         color=INK2, fontsize=9, ha="left", va="top")
fig.legend(*ax.get_legend_handles_labels(), loc="upper left", bbox_to_anchor=(0.01, 0.915), ncol=3, frameon=False, fontsize=9,
           labelcolor=INK, handletextpad=0.3, columnspacing=1.2)
fig.tight_layout(rect=(0, 0, 1, 0.87))
fig.savefig(f"{out}/ctk-a64-ratios-vs-clang.png")
plt.close(fig)

# ---------------------------------------------------------------- 2. before and after the addressing work (ours)
fig, ax = plt.subplots(figsize=(8.4, 6.0), dpi=160)
style(ax)
before = [ratio(first, n, "ours") for n in names]
after = [ratio(final, n, "ours") for n in names]
before.append(gm(before))
after.append(gm(after))
for y, b, a in zip(ys, before, after):
    ax.plot([b, a], [y, y], color=AXIS, linewidth=2, zorder=2, solid_capstyle="round")
ax.scatter(before, ys, s=64, color=GRAY, marker="o", edgecolors=SURFACE, linewidths=2, zorder=3,
           label="first measurement (A1 and A4 code, before 7240ab4)")
ax.scatter(after, ys, s=64, color=BLUE, marker="o", edgecolors=SURFACE, linewidths=2, zorder=4,
           label="after kbase addressing, hoisting, bic/ror (7240ab4)")
ax.axvline(1.0, color=INK2, linewidth=1, zorder=1)
ax.set_xscale("log")
ticks = [0.75, 1, 1.25, 1.5, 2, 2.5, 3.5]
ax.set_xticks(ticks)
ax.set_xticklabels([f"{t:g}" for t in ticks])
ax.set_xlim(0.7, 3.7)
ax.xaxis.set_minor_formatter(NullFormatter())
ax.set_yticks(ys)
ax.set_yticklabels(rows)
for lab in ax.get_yticklabels():
    if lab.get_text() == "geometric mean":
        lab.set_fontweight("bold")
ax.axhline(0.5, color=GRID, linewidth=1)
# labels where the change is large: the end values of jacobi2d, crc32 and the geometric mean
for n in ("jacobi2d", "crc32", "matmul", "geometric mean"):
    i = rows.index(n)
    y = ys[i]
    ax.annotate(f"{before[i]:.2f}", (before[i], y), xytext=(8, 0), textcoords="offset points", va="center", fontsize=9, color=INK2)
    ax.annotate(f"{after[i]:.2f}", (after[i], y), xytext=(-8, 0), textcoords="offset points", va="center", ha="right", fontsize=9, color=INK)
ax.set_xlabel("ours: time relative to clang -O2 (log scale; lower is faster)")
fig.text(0.015, 0.975, "What moving displacements and constants out of loops bought", color=INK, fontsize=12, ha="left", va="top")
fig.text(0.015, 0.94, "Each point combines 2 runs (smallest median per cell); where only a blue dot shows, the two coincide",
         color=INK2, fontsize=9, ha="left", va="top")
fig.legend(*ax.get_legend_handles_labels(), loc="upper left", bbox_to_anchor=(0.01, 0.915), ncol=2, frameon=False, fontsize=9,
           labelcolor=INK, handletextpad=0.3, columnspacing=1.2)
fig.tight_layout(rect=(0, 0, 1, 0.87))
fig.savefig(f"{out}/ctk-a64-before-after-addressing.png")
plt.close(fig)

# ---------------------------------------------------------------- 3. geometric means of every build (final runs)
builds = [
    ("gcc", "gcc -O2", False),
    ("native-novec", "clang -O2, no vectorization", False),
    ("ours", "ours", True),
    ("ours-checked", "ours, explicit bounds checks", True),
    ("ours+simd", "ours, -msimd128 modules (NEON)", True),
    ("ours-checked+simd", "ours, checked, -msimd128", True),
    ("wazero-compiler+simd", "wazero, -msimd128 modules", False),
    ("wazero-compiler", "wazero", False),
]
vals = [gm([ratio(final, n, k) for n in names]) for k, _, _ in builds]
fig, ax = plt.subplots(figsize=(8.4, 4.4), dpi=160)
style(ax)
ys3 = list(range(len(builds)))[::-1]
for y, v, (k, label, ours) in zip(ys3, vals, builds):
    ax.barh(y, v, height=0.42, color=BLUE if ours else GRAY, zorder=3)
    ax.annotate(f"{v:.2f}", (v, y), xytext=(5, 0), textcoords="offset points", va="center", fontsize=9, color=INK)
ax.axvline(1.0, color=INK2, linewidth=1, zorder=4)
ax.text(1.0, len(builds) - 0.45, "clang -O2 = 1", color=INK2, ha="center", va="bottom", fontsize=9)
ax.set_yticks(ys3)
ax.set_yticklabels([b[1] for b in builds])
ax.set_xlim(0, 2.4)
ax.set_xlabel("geometric mean over 13 benchmarks, time relative to clang -O2 (lower is faster)")
fig.text(0.015, 0.975, "Every build on the GB10, one number each", color=INK, fontsize=12, ha="left", va="top")
fig.text(0.015, 0.915, "Blue: our backend; gray: references. Final runs s6-run1 and s6-run2 combined",
         color=INK2, fontsize=9, ha="left", va="top")
fig.tight_layout(rect=(0, 0, 1, 0.88))
fig.savefig(f"{out}/ctk-a64-geomeans.png")
plt.close(fig)

for (k, label, _), v in zip(builds, vals):
    print(f"{label}: {v:.3f}")
print("before gm", f"{before[-1]:.3f}", "after gm", f"{after[-1]:.3f}")
