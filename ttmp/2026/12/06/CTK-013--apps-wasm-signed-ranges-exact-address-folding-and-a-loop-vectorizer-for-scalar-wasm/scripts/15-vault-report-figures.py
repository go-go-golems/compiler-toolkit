"""Figures for the vault report on compiler-toolkit's SIMD work (CTK-009, CTK-012's NEON, CTK-013).

Every number below is copied from a source named next to it; nothing is computed except plotting positions.
"""
import sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

OUT = sys.argv[1]

# reference palette (dataviz references/palette.md), light mode
SURFACE = "#ffffff"
INK = "#191919"
INK2 = "#666666"
GRID = "#e7e7e7"
AXIS = "#c2c2c2"
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
BLUE_LIGHT, BLUE_DARK = "#84b9f3", "#1b64be"
GRAY_MARK = "#9c9c9c"

for f in ["Inter", "Noto Sans", "DejaVu Sans"]:
    if any(f == x.name for x in font_manager.fontManager.ttflist):
        plt.rcParams["font.family"] = f
        break
plt.rcParams.update({
    "font.size": 9, "axes.edgecolor": AXIS, "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK,
    "axes.titlesize": 10, "axes.titleweight": "bold", "axes.titlecolor": INK, "figure.facecolor": SURFACE,
    "axes.facecolor": SURFACE, "savefig.facecolor": SURFACE,
})


def style(ax, xlabel):
    ax.grid(axis="x", color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    for s in ["top", "right", "left"]:
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(AXIS)
    ax.tick_params(axis="y", length=0)
    ax.set_xlabel(xlabel, color=INK2)


def native_line(ax, label=True):
    ax.axvline(1.0, color=INK2, linewidth=1.0, zorder=1)


# ---------------------------------------------------------------- figure 1: geomeans per machine
# sources: CTK-009 log/01-diary.md Step 6 (recomputed with scripts/51-combine-simd.ts on the three committed runs);
# CTK-013 various/timing/uu-median-without-binary_trees.md; CTK-012 log/02-diary-aarch64-backend.md Step 6 (recomputed
# with scripts/06-combine-runs.ts on s6-run1/2).
panels = [
    ("x86-64, i7-1165G7 laptop (CTK-009; 3 runs, 13 benchmarks)", [
        ("clang -O2 without its vectorizer", 1.136, "ref"),
        ("ours, clang's scalar modules", 1.149, "base"),
        ("ours, clang's -msimd128 modules", 1.077, "new"),
        ("ours checked, scalar modules", 1.213, "base"),
        ("ours checked, -msimd128 modules", 1.139, "new"),
    ]),
    ("x86-64, Ryzen 9 3950X, uu (CTK-013; 3 runs, 12 benchmarks)", [
        ("clang -O2 without its vectorizer", 1.169, "ref"),
        ("base, clang's scalar modules", 1.221, "base"),
        ("V1 signed ranges, scalar modules", 1.218, "base"),
        ("V2 vectorizer, scalar modules", 1.150, "new"),
        ("V1, clang's -msimd128 modules", 1.156, "new"),
        ("ctk-c's modules, V1", 1.317, "base"),
        ("ctk-c's modules, V2 vectorizer", 1.198, "new"),
    ]),
    ("AArch64, GB10 Cortex-X925 (CTK-012; 2 runs, 13 benchmarks)", [
        ("clang -O2 without its vectorizer", 1.20, "ref"),
        ("ours, clang's scalar modules", 1.15, "base"),
        ("ours, clang's -msimd128 modules", 1.15, "new"),
        ("ours checked, scalar modules", 1.17, "base"),
        ("ours checked, -msimd128 modules", 1.18, "new"),
    ]),
]
heights = [len(p[1]) for p in panels]
fig, axes = plt.subplots(len(panels), 1, figsize=(7.4, 1.0 + 0.32 * sum(heights) + 0.55 * len(panels)),
                         gridspec_kw={"height_ratios": heights}, sharex=True)
colors = {"ref": GRAY_MARK, "base": BLUE_LIGHT, "new": BLUE_DARK}
for ax, (title, rows) in zip(axes, panels):
    dec = 2 if "AArch64" in title else 3
    ys = list(range(len(rows)))[::-1]
    for y, (name, v, kind) in zip(ys, rows):
        ax.plot([1.0, v], [y, y], color=GRID, linewidth=2, zorder=1, solid_capstyle="round")
        ax.scatter([v], [y], s=64, color=colors[kind], edgecolor=SURFACE, linewidth=2, zorder=3,
                   marker="D" if kind == "ref" else "o")
        ax.text(v + 0.006, y, f"{v:.{dec}f}", va="center", ha="left", color=INK, fontsize=8.5)
    ax.set_yticks(ys)
    ax.set_yticklabels([r[0] for r in rows])
    ax.set_ylim(-0.7, len(rows) - 0.3)
    ax.set_title(title, loc="left", pad=6)
    native_line(ax)
    style(ax, "")
axes[-1].set_xlim(0.98, 1.36)
axes[-1].set_xlabel("geometric mean of time relative to native clang -O2 (1.0 = native; lower is faster)", color=INK2)
handles = [
    plt.Line2D([], [], marker="D", color="none", markerfacecolor=GRAY_MARK, markeredgecolor=GRAY_MARK, markersize=7, label="native reference"),
    plt.Line2D([], [], marker="o", color="none", markerfacecolor=BLUE_LIGHT, markeredgecolor=BLUE_LIGHT, markersize=8, label="before"),
    plt.Line2D([], [], marker="o", color="none", markerfacecolor=BLUE_DARK, markeredgecolor=BLUE_DARK, markersize=8, label="with SIMD or the vectorizer"),
]
fig.legend(handles=handles, loc="upper left", ncol=3, frameon=False, fontsize=8.5, bbox_to_anchor=(0.0, 0.982))
fig.suptitle("Our compiled Wasm against native clang -O2, three machines", x=0.01, ha="left", fontsize=11, fontweight="bold", y=0.995)
fig.tight_layout(rect=(0, 0, 1, 0.955))
fig.savefig(f"{OUT}/ctk-simd-geomeans.png", dpi=200)
plt.close(fig)

# ---------------------------------------------------------------- figure 2: scalar vs -msimd128 modules per benchmark
# sources: as above (CTK-009 combined table, columns ours and ours+simd; CTK-012 s6 table, columns ours and ours+simd)
bench = ["fib", "sieve", "matmul", "nbody", "mandelbrot", "fannkuch", "sha256", "chacha20", "crc32", "quicksort",
         "xorshift64", "jacobi2d", "binary_trees"]
x64_s = [1.11, 1.16, 1.64, 1.17, 1.02, 0.94, 1.17, 1.30, 1.00, 1.05, 0.92, 2.10, 0.84]
x64_v = [1.11, 1.06, 0.92, 1.01, 1.01, 0.94, 1.22, 1.48, 1.00, 1.03, 0.93, 1.70, 0.85]
a64_s = [0.91, 1.29, 2.18, 1.29, 0.99, 0.97, 1.22, 1.04, 1.00, 1.03, 1.00, 1.75, 0.85]
a64_v = [0.91, 1.08, 1.09, 1.11, 0.99, 1.03, 1.28, 3.03, 1.00, 1.04, 1.00, 1.40, 0.85]
order = sorted(range(len(bench)), key=lambda i: x64_v[i] / x64_s[i])
fig, axes = plt.subplots(1, 2, figsize=(7.6, 4.6), sharey=True)
import math
for ax, (title, s, v) in zip(axes, [("x86-64, i7-1165G7 (CTK-009)", x64_s, x64_v), ("AArch64, Cortex-X925 (CTK-012)", a64_s, a64_v)]):
    ys = list(range(len(order)))[::-1]
    for y, i in zip(ys, order):
        ax.plot([s[i], v[i]], [y, y], color=BLUE_LIGHT, linewidth=2, zorder=2, solid_capstyle="round")
        ax.scatter([s[i]], [y], s=56, color=BLUE_LIGHT, edgecolor=SURFACE, linewidth=2, zorder=3)
        ax.scatter([v[i]], [y], s=56, color=BLUE_DARK, edgecolor=SURFACE, linewidth=2, zorder=4)
        if abs(v[i] - s[i]) >= 0.15:
            ax.text(v[i] * (0.955 if v[i] < s[i] else 1.035), y + 0.0, f"{v[i]:.2f}", va="center",
                    ha="right" if v[i] < s[i] else "left", color=INK, fontsize=8)
    ax.set_xscale("log")
    ax.set_xticks([0.75, 1, 1.5, 2, 3])
    ax.set_xticklabels(["0.75", "1", "1.5", "2", "3"])
    ax.minorticks_off()
    ax.set_xlim(0.62, 3.6)
    ax.set_yticks(ys)
    ax.set_yticklabels([bench[i] for i in order])
    ax.set_title(title, loc="left", pad=6)
    native_line(ax)
    style(ax, "time relative to native clang -O2 (log scale)")
handles = [
    plt.Line2D([], [], marker="o", color="none", markerfacecolor=BLUE_LIGHT, markeredgecolor=BLUE_LIGHT, markersize=8, label="clang's scalar module"),
    plt.Line2D([], [], marker="o", color="none", markerfacecolor=BLUE_DARK, markeredgecolor=BLUE_DARK, markersize=8, label="clang's -msimd128 module"),
]
fig.legend(handles=handles, loc="upper left", ncol=2, frameon=False, fontsize=8.5, bbox_to_anchor=(0.0, 0.955))
fig.suptitle("Our backend on clang's scalar and SIMD modules, per benchmark", x=0.01, ha="left", fontsize=11, fontweight="bold", y=0.995)
fig.tight_layout(rect=(0, 0, 1, 0.90))
fig.savefig(f"{OUT}/ctk-simd-per-benchmark.png", dpi=200)
plt.close(fig)

# ---------------------------------------------------------------- figure 3: the vectorizer, V2 / V1 per benchmark (uu)
# source: CTK-013 various/timing/uu-median-without-binary_trees.md, columns v2 / v1 and ctkc-v2 / ctkc-v1
b3 = ["fib", "sieve", "matmul", "nbody", "mandelbrot", "fannkuch", "sha256", "chacha20", "crc32", "quicksort", "xorshift64", "jacobi2d"]
clang = [0.999, 1.001, 0.706, 1.000, 1.000, 1.001, 0.964, 0.972, 1.000, 1.000, 1.000, 0.751]
ctkc = [0.994, 0.959, 0.517, 0.999, 1.000, 1.006, 1.000, 0.955, 1.000, 1.000, 1.000, 0.676]
o3 = sorted(range(len(b3)), key=lambda i: min(clang[i], ctkc[i]))[::-1]
fig, ax = plt.subplots(figsize=(7.0, 4.2))
ys = list(range(len(o3)))
for y, i in zip(ys, o3):
    ax.plot([min(clang[i], ctkc[i], 1.0), 1.0], [y, y], color=GRID, linewidth=2, zorder=1)
    ax.scatter([clang[i]], [y + 0.12], s=56, color=BLUE, edgecolor=SURFACE, linewidth=2, zorder=3, marker="o")
    ax.scatter([ctkc[i]], [y - 0.12], s=56, color=ORANGE, edgecolor=SURFACE, linewidth=2, zorder=3, marker="s")
    for val, dy in [(clang[i], 0.12), (ctkc[i], -0.12)]:
        if val < 0.94:
            ax.text(val - 0.012, y + dy, f"{val:.3f}", va="center", ha="right", color=INK, fontsize=8)
ax.set_yticks(ys)
ax.set_yticklabels([b3[i] for i in o3])
ax.set_xlim(0.44, 1.05)
native_line(ax)
style(ax, "time with the vectorizer (V2) over time without it (V1); below 1 is faster")
ax.text(1.003, len(o3) - 0.45, "no change", color=INK2, fontsize=8, ha="left", va="center")
handles = [
    plt.Line2D([], [], marker="o", color="none", markerfacecolor=BLUE, markeredgecolor=BLUE, markersize=8, label="clang's scalar modules (gm 0.943)"),
    plt.Line2D([], [], marker="s", color="none", markerfacecolor=ORANGE, markeredgecolor=ORANGE, markersize=8, label="ctk-c's modules (gm 0.909)"),
]
ax.legend(handles=handles, loc="lower left", frameon=False, fontsize=8.5)
ax.set_title("The loop vectorizer on x86-64 (uu, Ryzen 9 3950X; smallest median of 3 runs)", loc="left", pad=8)
fig.tight_layout()
fig.savefig(f"{OUT}/ctk-simd-vectorizer-uu.png", dpi=200)
plt.close(fig)

# ---------------------------------------------------------------- figure 4: PIE on the P4, the estimate behind the decision
# source: CTK-009 reference/02-pie-on-the-esp32-p4-semantics-and-costs-measured.md §8 table (scripts/44-pie-estimate.ts)
b4 = ["matmul", "sieve", "jacobi2d", "nbody", "fannkuch", "sha256", "chacha20", "crc32", "quicksort"]
split = [0.988, 1.005, 1.008, 0.996, 1.068, 1.161, 0.996, 1.000, 0.969]
A = [0.988, 0.974, 1.015, 0.996, 1.050, 1.058, 0.880, 0.997, 0.966]
U = [0.981, 0.966, 1.001, 0.995, 1.013, 1.037, 0.591, 0.997, 0.960]
o4 = sorted(range(len(b4)), key=lambda i: U[i])[::-1]
fig, ax = plt.subplots(figsize=(7.0, 4.0))
ys = list(range(len(o4)))
series = [("S3's split, measured on the model (gm 1.020)", split, BLUE, "o", 0.18),
          ("PIE for integer v128, estimate A (gm 0.990)", A, ORANGE, "s", 0.0),
          ("unreachable bound U (gm 0.938)", U, AQUA, "D", -0.18)]
for y, i in zip(ys, o4):
    lo = min(split[i], A[i], U[i]); hi = max(split[i], A[i], U[i])
    ax.plot([lo, hi], [y, y], color=GRID, linewidth=2, zorder=1)
    for name, vals, c, m, dy in series:
        ax.scatter([vals[i]], [y + dy], s=48, color=c, edgecolor=SURFACE, linewidth=1.5, zorder=3, marker=m)
ax.text(0.591 + 0.012, ys[o4.index(6)] - 0.18, "0.591", va="center", ha="left", color=INK, fontsize=8)
ax.text(0.880 - 0.012, ys[o4.index(6)], "0.880", va="center", ha="right", color=INK, fontsize=8)
ax.text(1.161 + 0.012, ys[o4.index(5)] + 0.18, "1.161", va="center", ha="left", color=INK, fontsize=8)
ax.set_yticks(ys)
ax.set_yticklabels([b4[i] for i in o4])
ax.set_xlim(0.55, 1.22)
native_line(ax)
style(ax, "P4 cycle model: cycles of the -msimd128 build over the scalar build (below 1 is faster)")
ax.legend(handles=[plt.Line2D([], [], marker=m, color="none", markerfacecolor=c, markeredgecolor=c, markersize=7, label=n) for n, _, c, m, _ in series],
          loc="lower left", frameon=False, fontsize=8.5)
ax.set_title("SIMD on the ESP32-P4: the split, and what PIE could have bought", loc="left", pad=8)
fig.tight_layout()
fig.savefig(f"{OUT}/ctk-simd-pie-estimate.png", dpi=200)
plt.close(fig)
print("ok")
