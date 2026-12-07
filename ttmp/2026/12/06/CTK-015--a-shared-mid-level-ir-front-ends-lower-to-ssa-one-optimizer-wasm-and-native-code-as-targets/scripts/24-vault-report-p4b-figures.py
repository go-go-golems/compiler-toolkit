"""Figures for the vault report on CTK-015 phase 4b (PR #18, branch ctk-015/p4b-backend).

Usage: python3 -I 24-vault-report-p4b-figures.py VARIOUS_DIR OUT_DIR

VARIOUS_DIR is this ticket's various/ (on ctk-docs/coordinator after the merge of ctk-015/p4b-backend). The timing
figures read the records: mid4b-timing/p4b-k5.csv (kernels, final tree 28efdc4 against the base 0e7a9fa in the same
run), p4b-k1.csv (one tree per commit of the diary's Step 2), p4b-k4.csv (the lea experiment), p4b-p2.csv (programs,
final tree) against mid4-timing/mid4-p5.csv (phase 4a's programs), and p4b-board-doom.txt (Doom on the PicoCalc; game
ms per frame = 1000 / fps). The RV32 function figure carries its numbers as constants, because they exist only in the
diary (log/08, Step 4's table: script 22's --stats and gcc's .s files, in /tmp on the agent's machine).

Light mode, white surface, the dataviz skill's reference palette, slots 1-3 (validated with validate_palette.js:
all checks pass; contrast WARN for slots 2 and 3 -> values are labelled directly and the report carries the tables).
"""
import csv
import math
import os
import re
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import FancyBboxPatch, Rectangle

VARIOUS, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # categorical slots 1-3: this PR, the base / gcc, the no-promotion image
INK, INK2, INK3 = "#191919", "#666666", "#9c9c9c"
GRID, AXIS = "#e7e7e7", "#c2c2c2"
SURF = "#ffffff"
DPI = 200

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


# ------------------------------------------------------------------ records
def ratios(path, build):
    """workload -> ratio_to_clang of one build, from a tools/bench CSV"""
    out = {}
    with open(os.path.join(VARIOUS, path), newline="") as f:
        for row in csv.DictReader(f):
            if row["build"] == build and row["engine"] == "host":
                out[row["workload"]] = float(row["ratio_to_clang"])
    if not out:
        raise SystemExit(f"{path}: no rows for build {build}")
    return out


def geomean(xs):
    xs = list(xs)
    return math.exp(sum(math.log(x) for x in xs) / len(xs))


def short(w):
    return w.split("/")[-1].replace("coremark-2k-performance", "coremark").replace("-combined", "")


def board_fps():
    """image -> fps, from p4b-board-doom.txt"""
    out = {}
    for line in open(os.path.join(VARIOUS, "mid4b-timing/p4b-board-doom.txt")):
        m = re.match(r"^(\S+) .*\(([\d.]+) fps\)", line)
        if m:
            out[m.group(1)] = float(m.group(2))
    if set(out) != {"doom", "doom-base", "doom-nopromote", "gcc"}:
        raise SystemExit(f"p4b-board-doom.txt: images {sorted(out)}")
    return out


# ------------------------------------------------------------------ helpers
def style(ax, grid="x"):
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(AXIS)
    ax.tick_params(axis="y", length=0)
    ax.tick_params(axis="x", length=0, labelsize=9)
    if grid:
        ax.grid(axis=grid, color=GRID, linewidth=1)
    ax.set_axisbelow(True)


def title(fig, t, sub, y=0.975):
    fig.text(0.012, y, t, ha="left", va="top", fontsize=13, fontweight="semibold", color=INK)
    fig.text(0.012, y - 0.06 * (6.0 / fig.get_figheight()), sub, ha="left", va="top", fontsize=9.5, color=INK2)


def dot(ax, x, y, c, s=64, z=4, hollow=False):
    if hollow:
        ax.scatter([x], [y], s=s, facecolors="none", edgecolors=c, linewidths=2, zorder=z)
    else:
        ax.scatter([x], [y], s=s, color=c, edgecolors=SURF, linewidths=2, zorder=z)


def hbar(ax, x0, x1, y, h, color):
    """horizontal bar from the baseline x0 (square) to x1 (4px rounded data end)"""
    ax.add_patch(Rectangle((x0, y - h / 2), x1 - x0, h, color=color, linewidth=0, zorder=3))
    r_dev = 4 * DPI / 96
    (ax0, ay0), (ax1, ay1) = ax.transData.transform([(0, 0), (1, 1)])
    rx = min(r_dev / abs(ax1 - ax0), (x1 - x0) / 2)
    ry = r_dev / abs(ay1 - ay0)
    ax.add_patch(Rectangle((x1 - rx, y - h / 2), rx, h, color=SURF, linewidth=0, zorder=3.1))
    ax.add_patch(FancyBboxPatch((x1 - 2 * rx, y - h / 2), 2 * rx, h, boxstyle=f"round,pad=0,rounding_size={rx}",
                                mutation_aspect=ry / rx if rx else 1, color=color, linewidth=0, zorder=3.2))


def legend(ax, items, loc="lower right", **kw):
    """items: (label, color, hollow)"""
    handles = [Line2D([], [], marker="o", linestyle="none", markersize=9 if h else 8, markerfacecolor="none" if h else c,
                      markeredgecolor=c if h else SURF, markeredgewidth=2 if h else 1.5, label=l) for l, c, h in items]
    ax.legend(handles=handles, loc=loc, frameon=False, fontsize=9, labelcolor=INK, handletextpad=0.3, **kw)


def dumbbell(ax, names, before, after, lo, hi, label_after=True):
    """one row per name, top to bottom: a gray segment from before (hollow, slot 2) to after (filled, slot 1)"""
    n = len(names)
    for i, w in enumerate(names):
        y = n - 1 - i
        b, a = before[w], after[w]
        ax.plot([b, a], [y, y], color=AXIS, linewidth=2, zorder=2, solid_capstyle="round")
        dot(ax, b, y, S2, hollow=True)
        dot(ax, a, y, S1)
        if label_after:
            right = a >= b
            ax.text(a + (0.025 if right else -0.025) * (hi - lo), y, f"{a:.2f}", va="center",
                    ha="left" if right else "right", fontsize=8.5, color=INK)
    ax.axvline(1.0, color=INK3, linewidth=1, linestyle=(0, (3, 3)), zorder=1)
    ax.set_yticks(range(n))
    ax.set_yticklabels(list(reversed(names)))
    ax.set_ylim(-0.7, n - 0.3)
    ax.set_xlim(lo, hi)


# ------------------------------------------------------------------ 1. the kernels, same run
def fig_kernels():
    run = "mid4b-timing/p4b-k5.csv"
    c, cb, o, ob = (ratios(run, b) for b in ("ctkc", "ctkc-base", "ours", "ours-base"))
    fig, axes = plt.subplots(1, 2, figsize=(11, 6.4), sharey=False)
    fig.subplots_adjust(left=0.11, right=0.985, top=0.80, bottom=0.10, wspace=0.42)
    for ax, now, base, head in ((axes[0], c, cb, "ctk-c (C → mid → x86-64)"),
                                (axes[1], o, ob, "clang's wasm32 modules through our backend")):
        names = sorted(now, key=lambda w: -now[w])
        rows = [short(w) for w in names] + ["geometric mean"]
        now2 = {short(w): now[w] for w in names}
        base2 = {short(w): base[w] for w in names}
        now2["geometric mean"], base2["geometric mean"] = geomean(now.values()), geomean(base.values())
        dumbbell(ax, rows, base2, now2, 0.55, 1.75)
        ax.get_yticklabels()[0].set_fontweight("semibold")
        ax.axhline(0.5, color=GRID, linewidth=1)
        style(ax)
        ax.set_xlabel("time / clang -O2 (lower is faster)")
        ax.set_title(head, loc="left", fontsize=10.5, color=INK, pad=8)
    legend(axes[1], [("main 0e7a9fa (the base, same run)", S2, True), ("this PR, 28efdc4", S1, False)],
           loc="lower right", bbox_to_anchor=(1.0, 1.07), ncol=2)
    title(fig, "The 13 kernels: ctk-c 1.160 → 1.120, our backend 1.130 → 1.114",
          "uu, Ryzen 9 3950X, reserved CPU 15 at 3795-3797 MHz, 3 rounds; base and PR in one run (p4b-k5)")
    fig.savefig(os.path.join(OUT, "ctk-p4b-kernels.png"), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 2. the programs
def fig_programs():
    before, after = ratios("mid4-timing/mid4-p5.csv", "ctkc"), ratios("mid4b-timing/p4b-p2.csv", "ctkc")
    if set(before) != set(after):
        raise SystemExit("programs: workloads differ")
    names = sorted(after, key=lambda w: -after[w])
    rows = [short(w) for w in names] + ["geometric mean"]
    a = {short(w): after[w] for w in names}
    b = {short(w): before[w] for w in names}
    a["geometric mean"], b["geometric mean"] = geomean(after.values()), geomean(before.values())
    fig, ax = plt.subplots(figsize=(9, 7.6))
    fig.subplots_adjust(left=0.19, right=0.97, top=0.86, bottom=0.08)
    dumbbell(ax, rows, b, a, 0.25, 4.2)
    ax.get_yticklabels()[0].set_fontweight("semibold")
    ax.axhline(0.5, color=GRID, linewidth=1)
    style(ax)
    ax.set_xlabel("time / clang -O2 (lower is faster)")
    legend(ax, [("phase 4a, e3ab251 (mid4-p5)", S2, True), ("phase 4b, 28efdc4 (p4b-p2)", S1, False)])
    title(fig, f"21 real-world programs: {b['geometric mean']:.3f} → {a['geometric mean']:.3f} times clang",
          "uu, CPU 15, 2 rounds each; two runs on two days' trees (no same-run base for the programs)")
    fig.savefig(os.path.join(OUT, "ctk-p4b-programs.png"), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 3. per commit, and the lea experiment
def fig_variants():
    k1 = "mid4b-timing/p4b-k1.csv"
    steps = [("base\n0e7a9fa", "ctkc-base"), ("+ loop\nalignment\n8a3213f", "ctkc-v1"), ("+ cmp\n+ cmov\n6ce63cb", "ctkc-v2"),
             ("+ carried\nstep\na1fc5c0", "ctkc-v3"), ("+ select rule,\nframe slots\n9727981", "ctkc-v4")]
    g = [geomean(ratios(k1, b).values()) for _, b in steps]
    ours = [geomean(ratios(k1, b).values()) for b in ("ours-base", "ours-v2")]
    fig = plt.figure(figsize=(12, 6.2))
    gs = fig.add_gridspec(3, 2, width_ratios=[1.2, 1], left=0.06, right=0.985, top=0.80, bottom=0.17, wspace=0.42,
                          hspace=0.55)
    ax = fig.add_subplot(gs[:, 0])
    xs = list(range(len(steps)))
    ax.plot(xs, g, color=S1, linewidth=2, zorder=3)
    for x, y in zip(xs, g):
        dot(ax, x, y, S1)
        ax.text(x, y + 0.004, f"{y:.3f}", ha="center", va="bottom", fontsize=9, color=INK)
    for x, y in zip([0, 2], ours):
        dot(ax, x, y, S2, hollow=True)
        ax.text(x, y - 0.005, f"{y:.3f}", ha="center", va="top", fontsize=9, color=INK)
    ax.set_xticks(xs)
    ax.set_xticklabels([s for s, _ in steps], fontsize=8.5)
    ax.set_ylim(1.08, 1.18)
    ax.set_xlim(-0.4, len(steps) - 0.6)
    style(ax, grid="y")
    ax.set_ylabel("kernels' geometric mean / clang")
    ax.set_title("p4b-k1: one tree per commit of Step 2", loc="left", fontsize=10.5, color=INK, pad=8)
    legend(ax, [("ctk-c", S1, False), ("our backend (only base and 6ce63cb built)", S2, True)], loc="lower left")

    k4 = "mid4b-timing/p4b-k4.csv"
    trees = [("base 0e7a9fa", "ctkc-base", INK3), ("9727981", "ctkc-v4", INK3), ("27ea738", "ctkc-v5", INK3),
             ("72b826c without f7f1635", "ctkc-nolea", S1), ("72b826c (with f7f1635)", "ctkc", S2)]
    kernels = ["kernel/jacobi2d", "kernel/matmul", "kernel/sieve"]
    r = {b: ratios(k4, b) for _, b, _ in trees}
    for ki, k in enumerate(kernels):
        ax = fig.add_subplot(gs[ki, 1])
        ax.set_xlim(1.0, 1.75)
        ax.set_ylim(-0.6, len(trees) - 0.4)
        for ti, (_, b, c) in enumerate(trees):
            y = len(trees) - 1 - ti
            hbar(ax, 1.0, r[b][k], y, 0.62, c)
            ax.text(r[b][k] + 0.01, y, f"{r[b][k]:.2f}", va="center", fontsize=8, color=INK)
        ax.set_yticks(range(len(trees)))
        ax.set_yticklabels([t for t, _, _ in reversed(trees)], fontsize=7.5)
        style(ax)
        ax.set_title(short(k), loc="left", fontsize=9.5, color=INK, pad=3)
        if ki < len(kernels) - 1:
            ax.set_xticklabels([])
        else:
            ax.set_xlabel("time / clang -O2 (bars start at 1.0)")
    fig.text(0.53, 0.86, "p4b-k4: the shared-shift lea change (f7f1635), reverted in 28efdc4", fontsize=10.5, color=INK)
    title(fig, "What each change bought on the kernels, and the one that was reverted",
          "uu, CPU 15, 3 rounds each; every tree in a panel timed in the same run")
    fig.savefig(os.path.join(OUT, "ctk-p4b-variants.png"), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 4. Doom on the board
def fig_board():
    fps = board_fps()
    rows = [("before this PR\n(libc-doom e952f1d)", "doom-base", S2), ("phase 4b without\nscalar promotion", "doom-nopromote", S3),
            ("phase 4b\n(3b54c20)", "doom", S1), ("gcc -O2\n(ESP-IDF 14.2)", "gcc", INK2)]
    ms = {k: 1000 / fps[k] for _, k, _ in rows}
    fig, ax = plt.subplots(figsize=(9, 4.2))
    fig.subplots_adjust(left=0.22, right=0.96, top=0.76, bottom=0.14)
    ax.set_xlim(0, 21)
    n = len(rows)
    ax.set_ylim(-0.6, n - 0.4)
    for i, (_, k, c) in enumerate(rows):
        y = n - 1 - i
        hbar(ax, 0, ms[k], y, 0.56, c)
        ax.text(ms[k] + 0.2, y, f"{ms[k]:.2f} ms  ({fps[k]:.2f} fps, {ms[k] / ms['gcc']:.2f}× gcc)", va="center",
                fontsize=9, color=INK)
    ax.set_yticks(range(n))
    ax.set_yticklabels([l for l, _, _ in reversed(rows)], fontsize=9)
    style(ax)
    ax.set_xlabel("game ms per frame (1000 / fps)")
    title(fig, "Doom on the PicoCalc: 15.02 → 12.47 ms a frame, against gcc's 9.57",
          "ESP32-P4 at 360 MHz, freedoom2 DEMO1 -timedemo, 2664 gametics, panel off (p4b-board-doom.txt)")
    fig.savefig(os.path.join(OUT, "ctk-p4b-doom-board.png"), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 5. RV32 functions against gcc
def fig_rv32():
    # log/08 Step 4's table: static instructions per function, whole function (cold paths included).
    # columns: gcc -O2, libc-doom e952f1d's compiler, + promotion (Step 4's last state; 3b54c20 later took
    # R_StoreWallRange to 1910, per its commit message)
    T = [("R_DrawColumn", 65, 225, 200), ("R_DrawSpan", 83, 240, 210), ("R_RenderSegLoop", 302, 1657, 1322),
         ("R_StoreWallRange", 678, 2321, 1954), ("R_MapPlane", 145, 414, 400), ("R_DrawMaskedColumn", 89, 396, 289),
         ("R_PointToAngle", 113, 235, 233)]
    names = [t[0] for t in T]
    before = {t[0]: t[2] / t[1] for t in T}
    after = {t[0]: t[3] / t[1] for t in T}
    fig, ax = plt.subplots(figsize=(9, 4.8))
    fig.subplots_adjust(left=0.22, right=0.97, top=0.78, bottom=0.13)
    n = len(names)
    for i, w in enumerate(names):
        y = n - 1 - i
        b, a = before[w], after[w]
        ax.plot([b, a], [y, y], color=AXIS, linewidth=2, zorder=2, solid_capstyle="round")
        dot(ax, b, y, S2, hollow=True)
        dot(ax, a, y, S1)
        t = T[i]
        ax.text(b + 0.08, y, f"{t[2]} → {t[3]}  (gcc {t[1]})", va="center", fontsize=8.5, color=INK)
    ax.axvline(1.0, color=INK3, linewidth=1, linestyle=(0, (3, 3)), zorder=1)
    ax.set_yticks(range(n))
    ax.set_yticklabels(list(reversed(names)))
    ax.set_ylim(-0.7, n - 0.3)
    ax.set_xlim(0.8, 7.2)
    style(ax)
    ax.set_xlabel("static RV32 instructions / riscv32-esp-elf-gcc -O2's")
    legend(ax, [("before this PR (libc-doom e952f1d)", S2, True), ("phase 4b, with promotion", S1, False)],
           loc="lower right")
    title(fig, "Doom's renderer on RV32: 2-5 times gcc's instructions, less than before",
          "whole functions, cold paths included (log/08 Step 4; script 22 --stats and gcc -O2 -S)")
    fig.savefig(os.path.join(OUT, "ctk-p4b-rv32-functions.png"), dpi=DPI)
    plt.close(fig)


fig_kernels()
fig_programs()
fig_variants()
fig_board()
fig_rv32()
print("wrote", sorted(f for f in os.listdir(OUT) if f.startswith("ctk-p4b-")))
