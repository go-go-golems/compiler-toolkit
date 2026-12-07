"""Figures for the vault report on CTK-014 (gaps), CTK-015 phase 1 and CTK-016.

Every number below is copied from CTK-014's results on branch ctk-014/gaps (ticket
ttmp/2026/12/06/CTK-014--…): the design doc, various/rw/ctk014-rw-{base,ic}.json, various/rw/rw-ko.md,
various/kernels/ctk014-kernels.md, various/size/size-table.md, various/rv32-gap3.md. Light mode, white surface,
reference palette of the dataviz skill (validated: slots 1-3 pass; contrast WARN -> values are direct-labelled and
the report carries the tables).
"""
import sys
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Rectangle
from matplotlib.lines import Line2D

OUT = sys.argv[1]

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # categorical slots 1-3
INK, INK2 = "#191919", "#666666"
GRID, AXIS = "#e7e7e7", "#c2c2c2"
SURF = "#ffffff"

plt.rcParams.update({
    "font.family": ["Noto Sans", "DejaVu Sans"],
    "font.size": 10,
    "text.color": INK,
    "axes.labelcolor": INK2,
    "xtick.color": INK2,
    "ytick.color": INK,
    "axes.edgecolor": AXIS,
    "figure.facecolor": SURF,
    "axes.facecolor": SURF,
    "savefig.facecolor": SURF,
})
DPI = 200


def style(ax, xgrid=True):
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(AXIS)
    ax.spines["bottom"].set_linewidth(1)
    ax.tick_params(axis="y", length=0)
    ax.tick_params(axis="x", length=0, labelsize=9)
    if xgrid:
        ax.grid(axis="x", color=GRID, linewidth=1, linestyle="-")
    ax.set_axisbelow(True)


def title(fig, t, sub):
    fig.text(0.012, 0.975, t, ha="left", va="top", fontsize=13, fontweight="semibold", color=INK)
    fig.text(0.012, 0.915, sub, ha="left", va="top", fontsize=9.5, color=INK2)


def dot(ax, x, y, c, s=70, z=4):
    # >= 8px marker with a 2px surface ring
    ax.scatter([x], [y], s=s, color=c, edgecolors=SURF, linewidths=2, zorder=z)


def hbar(ax, x0, x1, y, h, color, fig, round_end=True):
    """horizontal bar from x0 (baseline, square) to x1 (data end, 4px rounded); h in data units"""
    ax.add_patch(Rectangle((x0, y - h / 2), x1 - x0, h, color=color, linewidth=0, zorder=3))
    if round_end:
        # a 4px (CSS px, = DPI/96 device px each) radius at the data end, square at the baseline
        r_dev = 4 * DPI / 96
        (ax0, ay0), (ax1, ay1) = ax.transData.transform([(0, 0), (1, 1)])
        rx = r_dev / abs(ax1 - ax0)
        ry = r_dev / abs(ay1 - ay0)
        rx = min(rx, (x1 - x0) / 2)
        # square the bar first, then paint the surface outside the rounded corners
        ax.add_patch(Rectangle((x1 - rx, y - h / 2), rx, h, color=SURF, linewidth=0, zorder=3.1))
        ax.add_patch(FancyBboxPatch((x1 - 2 * rx, y - h / 2), 2 * rx, h,
                                    boxstyle=f"round,pad=0,rounding_size={rx}",
                                    mutation_aspect=ry / rx if rx else 1,
                                    color=color, linewidth=0, zorder=3.2))


# ------------------------------------------------------------------ 1. the three gaps
def fig_three_gaps():
    fig, ax = plt.subplots(figsize=(9.6, 3.9), dpi=DPI)
    fig.subplots_adjust(left=0.38, right=0.97, top=0.78, bottom=0.17)
    rows = [
        ("Gap 1  ctk-c's Wasm / clang's Wasm\nsame x86-64 backend · 8 real programs · time", 1.521, 1.388, "1.388 with inlineCopy"),
        ("Gap 2  clang's Wasm on our backend / clang native\nx86-64 · 8 real programs · time", 1.127, None, None),
        ("Gap 3  clang's Wasm on our RV32 / clang -O2 riscv32\n13 kernels · P4 cycle model · cycles", 0.918, 0.986, "0.986 vs clang tuned\nfor in-order cores"),
    ]
    ys = [2, 1, 0]
    ax.axvline(1.0, color=AXIS, linewidth=1, zorder=1)
    ax.text(1.0, 2.55, "parity", ha="center", va="bottom", fontsize=8.5, color=INK2,
            bbox=dict(facecolor=SURF, edgecolor="none", pad=1.5))
    for (lab, v, alt, altlab), y in zip(rows, ys):
        if alt is not None:
            ax.plot([min(v, alt), max(v, alt)], [y, y], color="#c2c2c2", linewidth=2, zorder=2, solid_capstyle="round")
            dot(ax, alt, y, S2)
            if alt < v:
                ax.text(alt, y - 0.28, altlab, ha="center", va="top", fontsize=8.5, color=INK2,
                        bbox=dict(facecolor=SURF, edgecolor="none", pad=1.5))
            else:
                ax.text(alt + 0.012, y - 0.28, altlab, ha="left", va="top", fontsize=8.5, color=INK2,
                        bbox=dict(facecolor=SURF, edgecolor="none", pad=1.5), zorder=5)
        dot(ax, v, y, S1)
        ax.text(v, y + 0.2, f"{v:.3f}", ha="center", va="bottom", fontsize=9.5, fontweight="semibold", color=INK)
    ax.set_yticks(ys)
    ax.set_yticklabels([r[0] for r in rows], fontsize=9)
    ax.set_ylim(-0.75, 2.75)
    ax.set_xlim(0.85, 1.62)
    ax.set_xlabel("ratio of time or cycles (lower is better for us)", fontsize=9)
    style(ax)
    title(fig, "The three gaps with LLVM", "Geometric means from CTK-014 (uu CPU 15 wall time; the P4 cycle model for RV32)")
    h = [Line2D([], [], marker="o", linestyle="", markersize=8, markerfacecolor=S1, markeredgecolor=SURF, label="measured gap"),
         Line2D([], [], marker="o", linestyle="", markersize=8, markerfacecolor=S2, markeredgecolor=SURF, label="variant (labelled)")]
    fig.legend(handles=h, loc="upper right", bbox_to_anchor=(0.985, 0.985), frameon=False, fontsize=9, ncol=2)
    fig.savefig(f"{OUT}/ctk-gaps-three-gaps.png")
    plt.close(fig)


# ------------------------------------------------------------------ 2. gap 1 per workload, before and after inlineCopy
def fig_gap1_workloads():
    base = {"CoreMark": 1.554, "Lua fib": 1.684, "Lua spectral": 1.934, "Lua tables": 1.459, "Lua strings": 1.383,
            "SQLite speedtest1": 1.286, "QuickJS": 1.730, "zlib": 1.264}
    ic = {"CoreMark": 1.552, "Lua fib": 1.386, "Lua spectral": 1.425, "Lua tables": 1.261, "Lua strings": 1.352,
          "SQLite speedtest1": 1.291, "QuickJS": 1.692, "zlib": 1.207}
    names = sorted(base, key=lambda k: base[k])
    fig, ax = plt.subplots(figsize=(9.2, 4.9), dpi=DPI)
    fig.subplots_adjust(left=0.2, right=0.96, top=0.76, bottom=0.12)
    for y, n in enumerate(names):
        a, b = base[n], ic[n]
        if abs(a - b) < 0.02:
            # barely moved: the two dots would cover each other, so they sit a little apart vertically
            dot(ax, a, y + 0.17, S1)
            dot(ax, b, y - 0.17, S2)
            ax.text(max(a, b) + 0.018, y, f"{a:.3f} → {b:.3f}", ha="left", va="center", fontsize=9, color=INK)
            continue
        ax.plot([min(a, b), max(a, b)], [y, y], color="#c2c2c2", linewidth=2, zorder=2, solid_capstyle="round")
        dot(ax, a, y, S1)
        dot(ax, b, y, S2)
        # label the after value, on the side away from the before dot
        if b <= a:
            ax.text(b - 0.018, y, f"{b:.3f}", ha="right", va="center", fontsize=9, color=INK)
        else:
            ax.text(b + 0.018, y, f"{b:.3f}", ha="left", va="center", fontsize=9, color=INK)
    ax.axvline(1.0, color=AXIS, linewidth=1, zorder=1)
    ax.set_yticks(range(len(names)))
    ax.set_yticklabels(names, fontsize=9.5)
    ax.set_xlim(0.98, 2.0)
    ax.set_ylim(-0.6, len(names) - 0.4)
    ax.set_xlabel("ctk-c's time / clang's Wasm time, both on our x86-64 backend (median of 3, uu CPU 15)", fontsize=9)
    style(ax)
    title(fig, "Gap 1 per program, and what inlining small copies took back",
          "Geomean 1.521 → 1.388. Values labelled: with CTK_C_INLINE_COPY=32 (every output still equal to gcc's)")
    h = [Line2D([], [], marker="o", linestyle="", markersize=8, markerfacecolor=S1, markeredgecolor=SURF, label="ctk-c today"),
         Line2D([], [], marker="o", linestyle="", markersize=8, markerfacecolor=S2, markeredgecolor=SURF, label="with the inlineCopy prototype")]
    fig.legend(handles=h, loc="upper left", bbox_to_anchor=(0.003, 0.885), frameon=False, fontsize=9, ncol=2)
    fig.savefig(f"{OUT}/ctk-gaps-gap1-per-program.png")
    plt.close(fig)


# ------------------------------------------------------------------ 3. dispatch liveness and spills
def fig_dispatch():
    funcs = ["luaV_execute", "sqlite3VdbeExec"]
    panels = [
        ("values live at the opcode loop's head", {"ctk-c": [69, 98], "clang's Wasm": [4, 8]}),
        ("spill values, RV32", {"ctk-c": [806, 2503], "clang's Wasm": [116, 110]}),
        ("reload values, RV32", {"ctk-c": [4410, 9201], "clang's Wasm": [261, 3852]}),
    ]
    fig, axes = plt.subplots(1, 3, figsize=(10.2, 3.5), dpi=DPI, sharey=True)
    fig.subplots_adjust(left=0.13, right=0.975, top=0.72, bottom=0.1, wspace=0.18)
    h = 0.24
    for ax, (pt, data) in zip(axes, panels):
        vmax = max(max(v) for v in data.values())
        ax.set_xlim(0, vmax * 1.32)
        ax.set_ylim(-0.6, 1.6)
        style(ax)
        ax.set_title(pt, fontsize=9.5, color=INK2, loc="left", pad=6)
        for i, f in enumerate(funcs):
            y = len(funcs) - 1 - i
            for j, (series, col) in enumerate((("ctk-c", S1), ("clang's Wasm", S2))):
                v = data[series][i]
                yy = y + (0.17 if j == 0 else -0.17)
                hbar(ax, 0, v, yy, h * 0.95, col, fig)
                ax.text(v + vmax * 0.025, yy, f"{v:,}", ha="left", va="center", fontsize=8.5, color=INK)
        ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda x, p: f"{int(x):,}"))
        ax.tick_params(axis="x", labelsize=8)
    axes[0].set_yticks([1, 0])
    axes[0].set_yticklabels(funcs, fontsize=9.5)
    title(fig, "The goto dispatch merges liveness, and the merged values become spills",
          "ctk-c's basic-block scheme against clang's Wasm, same RV32 backend (CTK-014, 41-size-breakdown.ts, MIR counts)")
    hh = [Rectangle((0, 0), 1, 1, color=S1, label="ctk-c"), Rectangle((0, 0), 1, 1, color=S2, label="clang's Wasm")]
    fig.legend(handles=hh, loc="upper right", bbox_to_anchor=(0.985, 0.985), frameon=False, fontsize=9, ncol=2,
               handlelength=1.0, handleheight=0.8)
    fig.savefig(f"{OUT}/ctk-gaps-dispatch-liveness.png")
    plt.close(fig)


# ------------------------------------------------------------------ 4. sqlite3VdbeExec size on RV32
def fig_size():
    # bytes by class; checks = fast tests + out-of-line slow paths; frame = spill traffic (near + far)
    rows = [
        ("clang -O2 riscv32", [("everything", 39006, "#9c9c9c")]),
        ("clang's Wasm →\nour RV32 backend", [("checks", 63198, S1), ("frame", 8880, S2), ("rest", 132524 - 63198 - 8880, S3)]),
        ("ctk-c's Wasm →\nour RV32 backend", [("checks", 63198 + 18270, S1), ("frame", 8880 + 42930, S2), ("rest", 132524 - 63198 - 8880 + 11304, S3)]),
    ]
    totals = [39006, 132524, 205028]
    fig, ax = plt.subplots(figsize=(9.6, 3.6), dpi=DPI)
    fig.subplots_adjust(left=0.18, right=0.95, top=0.72, bottom=0.14)
    ax.set_xlim(0, 232000)
    ax.set_ylim(-0.6, 2.6)
    style(ax)
    gap = 232000 * 0.0028  # about 2px at this width
    hgt = 0.36
    for i, (lab, segs) in enumerate(rows):
        y = 2 - i
        x = 0
        for k, (name, v, col) in enumerate(segs):
            last = k == len(segs) - 1
            x1 = x + v - (0 if last else gap)
            if last:
                hbar(ax, x, x1, y, hgt, col, fig)
            else:
                ax.add_patch(Rectangle((x, y - hgt / 2), x1 - x, hgt, color=col, linewidth=0, zorder=3))
            if len(segs) > 1 and v > 30000:
                ax.text(x + 2500, y, f"{v / 1000:.1f} KB", ha="left", va="center", fontsize=8.5,
                        color="#ffffff", fontweight="semibold", zorder=5)
            x += v
        ax.text(totals[i] + 3000, y, f"{totals[i]:,} B", ha="left", va="center", fontsize=9.5, fontweight="semibold", color=INK)
    ax.set_yticks([2, 1, 0])
    ax.set_yticklabels([r[0] for r in rows], fontsize=9.5)
    ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda x, p: f"{int(x / 1000)}K"))
    ax.set_xlabel("bytes of RV32 code (RVC on, jump tables included)", fontsize=9)
    title(fig, "sqlite3VdbeExec on RV32: 39 KB → 133 KB → 205 KB",
          "×3.40 from the backend (half of it bounds checks), ×1.55 from ctk-c (59 % of its extra bytes are spill traffic)")
    hh = [Rectangle((0, 0), 1, 1, color=S1, label="bounds checks (fast tests + slow paths)"),
          Rectangle((0, 0), 1, 1, color=S2, label="frame traffic (spills, reloads)"),
          Rectangle((0, 0), 1, 1, color=S3, label="everything else")]
    fig.legend(handles=hh, loc="upper right", bbox_to_anchor=(0.985, 0.86), frameon=False, fontsize=8.5, ncol=3,
               handlelength=1.0, handleheight=0.8)
    fig.savefig(f"{OUT}/ctk-gaps-sqlite-size.png")
    plt.close(fig)


# ------------------------------------------------------------------ 5. what each LLVM pass is worth
def fig_knockouts():
    real = [("inline", 1.088), ("jump threading + CVP", 1.046), ("instcombine", 1.017), ("unroll (all)", 1.011),
            ("all loop passes", 1.009), ("CSE (early-cse, GVN)", 1.002), ("tailcallelim", 1.000), ("SCCP", 1.000),
            ("loop-rotate", 0.998), ("SROA", 0.998), ("LICM", 0.994), ("SimplifyCFG", 0.974)]
    kern = [("inline", 1.224), ("all loop passes", 1.089), ("unroll (all)", 1.068), ("loop-rotate", 1.057),
            ("tailcallelim", 1.054), ("instcombine", 1.013), ("indvars", 1.012), ("jump threading", 0.995)]
    fig, axes = plt.subplots(1, 2, figsize=(10.2, 4.6), dpi=DPI)
    fig.subplots_adjust(left=0.165, right=0.975, top=0.78, bottom=0.12, wspace=0.62)
    for ax, (pt, data) in zip(axes, [
        ("8 real programs · instructions (callgrind)", real),
        ("11 kernels · time (uu CPU 15)", kern),
    ]):
        ys = list(range(len(data)))[::-1]
        ax.axvline(1.0, color=AXIS, linewidth=1, zorder=1)
        for (n, v), y in zip(data, ys):
            ax.plot([1.0, v], [y, y], color="#c2c2c2", linewidth=2, zorder=2, solid_capstyle="round")
            dot(ax, v, y, S1)
            ax.text(v + (0.012 if v >= 1 else -0.012), y, f"{v:.3f}", ha="left" if v >= 1 else "right",
                    va="center", fontsize=8.5, color=INK)
        ax.set_yticks(ys)
        ax.set_yticklabels([n for n, _ in data], fontsize=9)
        ax.set_xlim(0.92, 1.27)
        ax.set_ylim(-0.7, len(data) - 0.3)
        style(ax)
        ax.set_title(pt, fontsize=9.5, color=INK2, loc="left", pad=6)
        ax.set_xlabel("knocked out / full -O2 pipeline", fontsize=8.5)
    title(fig, "What each LLVM -O2 pass is worth to clang's Wasm on our backend",
          "Geomeans; above 1.0 the pass pays. Kernel times leave out sieve and binary_trees (memory-bound; spreads up to 97 %)")
    fig.savefig(f"{OUT}/ctk-gaps-knockouts.png")
    plt.close(fig)


fig_three_gaps()
fig_gap1_workloads()
fig_dispatch()
fig_size()
fig_knockouts()
print("ok")
