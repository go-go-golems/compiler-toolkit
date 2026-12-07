"""Figures for the vault report on CTK-015 phases 2, 3 and 4a (the pull request of ctk-015/p4a-passes).

Usage: python3 -I 20-vault-report-mid-figures.py VARIOUS_DIR OUT_DIR

VARIOUS_DIR is this ticket's various/ on the branch ctk-015/p4a-passes (the records are there, not on the docs
branch). The timing figures read the records themselves: mid3-final-timing/*.csv (phase 3), mid4-timing/*.csv (phase
4a's runs), mid4-baselines/mid4-main-programs.csv (main's programs), mid4-experiments/sieve-layout.md (the layout
experiment). The RV32 function figure carries its numbers as constants, because they exist only in phase 3's diary
(log/04, Steps 7 and 12: script 15's output on uu and locally); each is cited where it is defined.

Light mode, white surface, the dataviz skill's reference palette, slots 1-3 (validated: all checks pass; contrast WARN
for slots 2 and 3 -> values are labelled directly and the report carries the tables). A fourth entity (clang's Wasm
through our backend) is a gray reference line, not a fourth hue.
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

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # categorical slots 1-3: this PR, main, phase 3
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


def md_medians(path):
    """the first '| workload | …' table of a tools/bench .md: {column: {workload: value}}"""
    rows = [l for l in open(os.path.join(VARIOUS, path)) if l.startswith("|")]
    head = [c.strip() for c in rows[0].strip("|\n").split("|")]
    table = {h: {} for h in head[1:]}
    for l in rows[2:]:
        cells = [c.strip() for c in l.strip("|\n").split("|")]
        if cells[0] == "workload" or cells[0].startswith("**"):
            break
        for h, c in zip(head[1:], cells[1:]):
            table[h][cells[0]] = float(re.sub(r"[~!]", "", c))
    return table


def short(w):
    return w.split("/")[-1].replace("coremark-2k-performance", "coremark").replace("-combined", "")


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


# ------------------------------------------------------------------ 1. the geometric means across the PR
def fig_geomeans():
    kruns = [  # (label, record, commit)
        ("phase 3\n843edd1", "mid3-final-timing/mid3-final-kernels.csv"),
        ("inline, simplify,\ngvn, licm, tre\nccfc3e7", "mid4-timing/mid4-k1.csv"),
        ("GVN stack-\npointer fix\n4fc1303", "mid4-timing/mid4-k2.csv"),
        ("GVN by alias,\nstatic offsets\nb78acc7", "mid4-timing/mid4-k3.csv"),
        ("copy\nexpansion\n7fae091", "mid4-timing/mid4-k4.csv"),
        ("dead functions\n(final)\ne3ab251", "mid4-timing/mid4-k6.csv"),
    ]
    k = {b: [geomean(ratios(p, b).values()) for _, p in kruns] for b in ("ctkc", "ctkc-main", "ours")}
    pruns = [
        ("phase 3\n2150868", "mid3-final-timing/mid3-final-programs.csv"),
        ("sr, inliner\norder fix\n1f2ac98", "mid4-timing/mid4-p1.csv"),
        ("dead functions\n(final)\ne3ab251", "mid4-timing/mid4-p5.csv"),
    ]
    p = [geomean(ratios(path, "ctkc").values()) for _, path in pruns]
    pmain = geomean(ratios("mid4-baselines/mid4-main-programs.csv", "ctkc").values())

    fig, (a1, a2) = plt.subplots(1, 2, figsize=(13.5, 5.6), gridspec_kw={"width_ratios": [2.5, 1.15], "wspace": 0.28})
    fig.subplots_adjust(left=0.06, right=0.97, top=0.80, bottom=0.2)
    title(fig, "ctk-c's time over clang -O2 native, geometric means, through the pull request",
          "uu, reserved CPU 15; lower is faster. Left: 13 kernels, each run with main's ctk-c and clang's Wasm in the same run. "
          "Right: 21 real-world programs (CoreMark, Embench, zbench).")
    xs = list(range(len(kruns)))
    style(a1, grid="y")
    a1.plot(xs, k["ours"], color=INK3, linewidth=2, linestyle=(0, (4, 3)), zorder=2)
    a1.plot(xs, k["ctkc-main"], color=S2, linewidth=2, zorder=3)
    a1.plot(xs, k["ctkc"], color=S1, linewidth=2, zorder=3)
    for x in xs:
        dot(a1, x, k["ctkc-main"][x], S2)
        dot(a1, x, k["ctkc"][x], S1, z=5)
    a1.annotate(f"{k['ctkc'][0]:.3f}", (0, k["ctkc"][0]), xytext=(10, 0), textcoords="offset points", va="center", fontsize=9, color=INK)
    end = xs[-1]
    a1.text(end + 0.18, k["ctkc"][-1] + 0.028, f"{k['ctkc'][-1]:.3f}  ctk-c on mid (this PR)", va="center", fontsize=9, color=INK, fontweight="semibold")
    a1.text(end + 0.18, k["ctkc-main"][-1] - 0.010, f"{k['ctkc-main'][-1]:.3f}  main's ctk-c, same run", va="center", fontsize=9, color=INK2)
    a1.text(end + 0.18, k["ours"][-1] - 0.012, f"{k['ours'][-1]:.3f}  clang's Wasm on our backend, same run", va="center", fontsize=9, color=INK2)
    a1.set_xticks(xs)
    a1.set_xticklabels([l for l, _ in kruns], fontsize=8.5, color=INK2)
    a1.set_xlim(-0.3, len(xs) + 1.25)
    a1.set_ylim(1.0, 1.7)
    a1.set_title("13 kernels", loc="left", fontsize=11, color=INK, pad=8)

    style(a2, grid="y")
    pxs = list(range(len(pruns)))
    a2.axhline(pmain, color=S2, linewidth=2, linestyle=(0, (4, 3)), zorder=2)
    a2.text(pxs[-1] + 0.25, pmain + 0.03, f"main's ctk-c {pmain:.3f}\n(separate run, 6ebc821)", color=INK2, fontsize=8.5, ha="right", va="bottom")
    a2.plot(pxs, p, color=S1, linewidth=2, zorder=3)
    for x in pxs:
        dot(a2, x, p[x], S1, z=5)
        a2.annotate(f"{p[x]:.3f}", (x, p[x]), xytext=(9, 4), textcoords="offset points", fontsize=9, color=INK)
    a2.set_xticks(pxs)
    a2.set_xticklabels([l for l, _ in pruns], fontsize=8.5, color=INK2)
    a2.set_xlim(-0.3, len(pxs) - 0.4)
    a2.set_ylim(1.0, 2.2)
    a2.set_title("21 real-world programs", loc="left", fontsize=11, color=INK, pad=8)
    fig.savefig(os.path.join(OUT, "ctk-mid-geomeans.png"), dpi=DPI)
    plt.close(fig)
    return k, p, pmain


# ------------------------------------------------------------------ 2./3. per workload: phase 3, main, this PR
def fig_dots(name, ttl, sub, phase3, main, pr, xmax, ticks):
    ws = sorted(pr, key=lambda w: pr[w] / main[w])  # the PR's largest gains over main first
    n = len(ws)
    fig, ax = plt.subplots(figsize=(9.5, 1.15 + 0.34 * n))
    fig.subplots_adjust(left=0.17, right=0.97, top=1 - 1.05 / (1.15 + 0.34 * n), bottom=0.5 / (1.15 + 0.34 * n))
    title(fig, ttl, sub, y=1 - 0.1 / (1.15 + 0.34 * n))
    style(ax)
    ax.set_xscale("log")
    for i, w in enumerate(ws):
        y = n - 1 - i
        lo, hi = min(phase3[w], main[w], pr[w]), max(phase3[w], main[w], pr[w])
        ax.plot([lo, hi], [y, y], color=GRID, linewidth=2, zorder=1)
        dot(ax, phase3[w], y, S3, s=48)
        dot(ax, pr[w], y, S1, s=48, z=5)
        dot(ax, main[w], y, S2, s=120, z=6, hollow=True)
        ax.text(xmax * 0.97, y, f"{pr[w]:.2f}  /  {main[w]:.2f}", ha="right", va="center", fontsize=8.5, color=INK2)
    ax.axvline(1.0, color=AXIS, linewidth=1, zorder=0)
    ax.set_yticks(range(n))
    ax.set_yticklabels([short(w) for w in reversed(ws)], fontsize=9)
    ax.set_xlim(0.5, xmax)
    ax.set_xticks(ticks)
    ax.set_xticklabels([f"{t:g}" for t in ticks])
    ax.minorticks_off()
    ax.set_ylim(-0.7, n - 0.3)
    ax.text(xmax * 0.97, n - 0.2, "this PR / main", ha="right", va="bottom", fontsize=8.5, color=INK2)
    ax.set_xlabel("time relative to clang -O2 native (log scale; lower is faster)", fontsize=9)
    legend(ax, [("this PR (e3ab251)", S1, False), ("main's ctk-c (ring)", S2, True), ("phase 3, no optimizer", S3, False)],
           loc="upper left", bbox_to_anchor=(0.0, 1.0 + 0.55 / n), ncol=3)
    fig.savefig(os.path.join(OUT, name), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 4. RV32 functions
# phase 3 diary (log/04): Step 7 (main 618c13f built on uu: luaV_execute bytes 81900, spill 806, reload 4411;
# sqlite3VdbeExec 200228, 2506, 9195; the clang reference's sqlite3VdbeExec 129780, 110, 3852) and Step 12
# (sqlite3VdbeExec on the branch at db09b12: 76480, 280, 2006, unchanged by 843edd1; luaV_execute after 843edd1,
# measured locally: 28444, 56, 174; clang's luaV_execute from lua-nothrow: 41812, 116, 261).
RV32 = {
    "luaV_execute": {"main": (81900, 806, 4411), "PR": (28444, 56, 174), "clang": (41812, 116, 261)},
    "sqlite3VdbeExec": {"main": (200228, 2506, 9195), "PR": (76480, 280, 2006), "clang": (129780, 110, 3852)},
}


def fig_rv32():
    builds = [("main's ctk-c (tree code generator)", "main", S2), ("ctk-c on mid (phase 3)", "PR", S1),
              ("clang -O2 → Wasm → our backend", "clang", INK3)]
    fig, axes = plt.subplots(1, 3, figsize=(13, 4.4), gridspec_kw={"wspace": 0.55})
    fig.subplots_adjust(left=0.115, right=0.975, top=0.72, bottom=0.12)
    title(fig, "Two interpreter loops on RV32: code bytes, spill values and reload values",
          "Our RV32 backend's machine IR (CTK-015 script 15). Main's ctk-c compiled each goto function as one dispatch loop; "
          "phase 3 lowers goto to CFG edges.")
    measures = [("code bytes", 0), ("spill values", 1), ("reload values", 2)]
    fns = list(RV32)
    for ax, (label, idx) in zip(axes, measures):
        style(ax)
        top = max(RV32[f][b][idx] for f in fns for _, b, _ in builds)
        ax.set_xlim(0, top * 1.32)
        ys = []
        for fi, f in enumerate(fns):
            for bi, (_, b, c) in enumerate(builds):
                y = (len(fns) - 1 - fi) * 4 + (2 - bi)
                ys.append(y)
                v = RV32[f][b][idx]
                hbar(ax, 0, v, y, 0.8, c)
                ax.text(v + top * 0.02, y, f"{v:,}", va="center", fontsize=8.5, color=INK)
        ax.set_ylim(-0.8, 7.6)
        ax.set_yticks([5, 1] if ax is axes[0] else [])
        if ax is axes[0]:
            ax.set_yticklabels(fns, fontsize=9.5)
        ax.set_title(label, loc="left", fontsize=11, color=INK, pad=6)
        ax.set_xticks([])
        ax.spines["bottom"].set_visible(False)
    handles = [Rectangle((0, 0), 1, 1, color=c) for _, _, c in builds]
    fig.legend(handles, [l for l, _, _ in builds], loc="upper left", bbox_to_anchor=(0.11, 0.84), ncol=3, frameon=False, fontsize=9)
    fig.savefig(os.path.join(OUT, "ctk-mid-rv32-functions.png"), dpi=DPI)
    plt.close(fig)


# ------------------------------------------------------------------ 5. sieve: the same code at two addresses
def fig_sieve():
    t = md_medians("mid4-experiments/sieve-layout.md")
    ms = {c: t[c]["kernel/sieve"] for c in ("clang", "main", "mine", "reord")}
    rows = [("clang -O2 native", ms["clang"], INK3),
            ("main's ctk-c", ms["main"], S2),
            ("this branch before e3ab251:\nmix32 (inlined, unused) first", ms["mine"], S1),
            ("the same assembly,\nthe kernel moved first", ms["reord"], S1)]
    fig, ax = plt.subplots(figsize=(9.5, 3.5))
    fig.subplots_adjust(left=0.27, right=0.96, top=0.72, bottom=0.1)
    title(fig, "sieve: the same instructions at a different address",
          f"uu, reserved CPU 15, median of 3 rounds (various/mid4-experiments/sieve-layout.md); "
          f"{ms['mine']:.0f} / {ms['reord']:.0f} ms = {ms['mine'] / ms['reord']:.2f}×.")
    style(ax)
    ax.set_xlim(0, max(ms.values()) * 1.18)
    for i, (l, v, c) in enumerate(rows):
        y = len(rows) - 1 - i
        hbar(ax, 0, v, y, 0.62, c)
        ax.text(v + 8, y, f"{v:.0f} ms", va="center", fontsize=9, color=INK)
    ax.set_yticks(range(len(rows)))
    ax.set_yticklabels([l for l, _, _ in reversed(rows)], fontsize=9)
    ax.set_xticks([])
    ax.spines["bottom"].set_visible(False)
    ax.set_ylim(-0.6, len(rows) - 0.4)
    fig.savefig(os.path.join(OUT, "ctk-mid-sieve-layout.png"), dpi=DPI)
    plt.close(fig)
    return ms


if __name__ == "__main__":
    k, p, pmain = fig_geomeans()
    kp3 = ratios("mid3-final-timing/mid3-final-kernels.csv", "ctkc")
    kmain = ratios("mid4-timing/mid4-k6.csv", "ctkc-main")
    kpr = ratios("mid4-timing/mid4-k6.csv", "ctkc")
    fig_dots("ctk-mid-kernels.png", "13 kernels: ctk-c on mid against main's ctk-c",
             "uu, reserved CPU 15; main's ctk-c in the same run (mid4-k6); phase 3 from mid3-final-kernels. "
             "Sorted by this PR over main.", kp3, kmain, kpr, 8.0, [0.5, 1, 1.5, 2, 3, 5])
    pp3 = ratios("mid3-final-timing/mid3-final-programs.csv", "ctkc")
    pmainw = ratios("mid4-baselines/mid4-main-programs.csv", "ctkc")
    ppr = ratios("mid4-timing/mid4-p5.csv", "ctkc")
    fig_dots("ctk-mid-programs.png", "21 real-world programs: ctk-c on mid against main's ctk-c",
             "uu, reserved CPU 15; this PR mid4-p5 (e3ab251), main mid4-main-programs (6ebc821), phase 3 mid3-final-programs. "
             "Sorted by this PR over main.", pp3, pmainw, ppr, 22.0, [0.5, 1, 1.5, 2, 3, 5, 10])
    fig_rv32()
    ms = fig_sieve()
    # the numbers the report quotes, recomputed from the records
    print("kernels geomean ctkc", [f"{x:.3f}" for x in k["ctkc"]])
    print("kernels geomean ctkc-main", [f"{x:.3f}" for x in k["ctkc-main"]])
    print("kernels geomean ours", [f"{x:.3f}" for x in k["ours"]])
    print("programs geomean ctkc", [f"{x:.3f}" for x in p], "main", f"{pmain:.3f}")
    print("sieve ms", ms, "mine/reord", f"{ms['mine'] / ms['reord']:.3f}", "mine/main", f"{ms['mine'] / ms['main']:.3f}")
    worse = [(w, ppr[w] / pmainw[w]) for w in ppr if ppr[w] / pmainw[w] > 1.0]
    print("programs behind main:", [(short(w), f"{r:.3f}") for w, r in sorted(worse, key=lambda x: -x[1])])
    kworse = [(w, kpr[w] / kmain[w]) for w in kpr if kpr[w] / kmain[w] > 1.0]
    print("kernels behind main:", [(short(w), f"{r:.3f}") for w, r in sorted(kworse, key=lambda x: -x[1])])
