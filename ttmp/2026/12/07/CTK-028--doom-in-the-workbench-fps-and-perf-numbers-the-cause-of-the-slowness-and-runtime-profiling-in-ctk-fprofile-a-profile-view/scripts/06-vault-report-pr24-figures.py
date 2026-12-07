"""06-vault-report-pr24-figures.py — the figures of the PR #24 vault report, from this ticket's records.

    python3 -I 06-vault-report-pr24-figures.py <out dir>

Every number is copied from a file in ../various/ (named beside it); nothing is simulated.
  ctk-pr24-frame-gap.png     the page before and after Doom moved to the worker (play-*.txt)
  ctk-pr24-profile-cost.png  -fprofile's cost by mode, browser and native (page-profile-cost.txt, native-profile-doom.txt)
  ctk-pr24-hot-spots.png     Doom's hot lines (vr24-timedemo-blocks.txt) and native self time (native-profile-doom.txt)
"""

import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Patch  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
os.makedirs(OUT, exist_ok=True)

BLUE, ORANGE, GRAY = "#257de0", "#f47230", "#9a9a9a"
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
plt.rcParams.update({
    "font.size": 10, "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8,
    "axes.axisbelow": True, "figure.dpi": 150, "savefig.bbox": "tight",
})


def save(fig, name):
    fig.savefig(os.path.join(OUT, name), facecolor="white")
    plt.close(fig)
    print("wrote", name)


# 1. before and after: the longest gap between two frames put on the canvas, and the page thread's time in Doom
fig, (a, b) = plt.subplots(1, 2, figsize=(10, 3.2))
rows = ["title loop, 20 s", "E1M1, 10 s"]
# play-before-title-20s.txt: longest doom_tick 1170.70 ms (no frame is put while it runs: the gap is at least this);
# play-after-title-20s.txt 38.4; play-after-e1m1-10s.txt 43.8. Before, E1M1 had no melt: longest doom_tick 2.10 ms,
# the gap itself was not recorded, so that bar is left out.
gap_before = [1170.7, None]
gap_after = [38.4, 43.8]
# ms per second of the page's thread spent on Doom: before, doom_tick (it contains draw_frame and putImageData):
# 85.7 (title, 20 s) and 33.2 (E1M1); after, putImageData only: 1.7 and 2.8
thr_before = [85.7, 33.2]
thr_after = [1.7, 2.8]
y = [0, 1]
h = 0.36
for ax, before, after, title, unit in [
    (a, gap_before, gap_after, "Longest gap between frames on the canvas", "ms (log scale)"),
    (b, thr_before, thr_after, "Page-thread time spent on Doom", "ms per second"),
]:
    for i, (v0, v1) in enumerate(zip(before, after)):
        if v0 is not None:
            ax.barh(i - h / 2, v0, height=h * 0.92, color=GRAY, label="before (main thread)" if i == 0 else None)
            ax.text(v0, i - h / 2, f" {'≥ ' if ax is a else ''}{v0:g}", va="center", color=INK, fontsize=9)
        else:
            ax.text(1.1 if ax is a else 0.5, i - h / 2, " not recorded (no melt)", va="center", color=INK2, fontsize=8)
        ax.barh(i + h / 2, v1, height=h * 0.92, color=BLUE, label="after (worker)" if i == 0 else None)
        ax.text(v1, i + h / 2, f" {v1:g}", va="center", color=INK, fontsize=9)
    ax.set_yticks(y, rows)
    ax.invert_yaxis()
    ax.set_xlabel(unit)
    ax.set_title(title, fontsize=10, color=INK, loc="left")
    ax.grid(axis="y", visible=False)
a.set_xscale("log")
a.set_xlim(1, 5000)
b.set_xlim(0, 110)
a.legend(loc="lower right", frameon=False, fontsize=8)
fig.suptitle("Doom in the workbench before and after moving to the runner worker (laptop, headless Chromium)",
             fontsize=10, color=INK2, x=0.01, ha="left", y=1.02)
save(fig, "ctk-pr24-frame-gap.png")

# 2. cost of -fprofile by mode, as a ratio to the uninstrumented program (log scale)
modes = ["calls", "blocks", "time"]
# page-profile-cost.txt: the in-page timedemo's loop, ms: none 1299, calls 1331, blocks 1484, time 26227
browser = [1331 / 1299, 1484 / 1299, 26227 / 1299]
# native-profile-doom.txt: ctkc-doom's frames ms, the whole timedemo: plain 5465 (first run); calls 5637,
# blocks 6090, time 8887. The four plain runs: 5465, 5449, 5392, 5710 ms.
native = [5637 / 5465, 6090 / 5465, 8887 / 5465]
plain = [5465, 5449, 5392, 5710]
fig, ax = plt.subplots(figsize=(7.5, 3.6))
x = range(len(modes))
w = 0.36
ax.axhspan(min(plain) / 5465, max(plain) / 5465, color=ORANGE, alpha=0.3, lw=0)
ax.text(-0.42, 7.5, "shaded band at 1×: spread of the four native\nruns without profiling (5392–5710 ms)", fontsize=7.5, color=INK2, va="bottom", ha="left")
for i, m in enumerate(modes):
    ax.bar(i - w / 2, browser[i], width=w * 0.94, color=BLUE, label="browser (worker timedemo loop)" if i == 0 else None)
    ax.bar(i + w / 2, native[i], width=w * 0.94, color=ORANGE, label="native x86-64 (ctkc-doom process)" if i == 0 else None)
    ax.text(i - w / 2, browser[i], f"{browser[i]:.2f}×" if browser[i] < 5 else f"{browser[i]:.1f}×", ha="center", va="bottom", fontsize=8.5, color=INK)
    ax.text(i + w / 2, native[i], f"{native[i]:.2f}×", ha="center", va="bottom", fontsize=8.5, color=INK)
ax.set_yscale("log")
ax.set_ylim(0.8, 40)
ax.set_yticks([1, 2, 5, 10, 20], ["1×", "2×", "5×", "10×", "20×"])
ax.set_xticks(list(x), [f"-fprofile={m}" for m in modes])
ax.set_ylabel("time relative to no profiling")
ax.axhline(1, color=INK2, lw=0.8)
ax.legend(frameon=False, fontsize=8, loc="upper left")
ax.set_title("Cost of -fprofile on Doom's DEMO1 timedemo, 7156 frames (laptop, one run each)", fontsize=10, color=INK, loc="left")
ax.grid(axis="x", visible=False)
save(fig, "ctk-pr24-profile-cost.png")

# 3. Doom's hot spots: lines by share of block work (in-page timedemo, -fprofile=blocks) and native self time
# vr24-timedemo-blocks.txt (the same counts as native-profile-doom.txt's blocks)
lines = [("r_draw.c:139", 24.5), ("r_draw.c:144", 8.0), ("r_draw.c:634", 6.4), ("r_draw.c:141", 5.4),
         ("r_draw.c:628", 3.6), ("r_draw.c:638", 2.7), ("r_draw.c:142", 2.7), ("r_draw.c:629", 1.8),
         ("r_draw.c:125", 1.3), ("r_draw.c:630", 0.9)]
col = {"139", "141", "142", "144", "125"}  # R_DrawColumn's lines; the others (628-638) are R_DrawSpan's
# native-profile-doom.txt, -fprofile=time: self ms of the top functions (8887 ms process)
selfms = [("I_FinishUpdate", 3622.588), ("D_Display", 1087.654), ("R_DrawColumn", 794.359), ("R_DrawPlanes", 331.971),
          ("R_MakeSpans", 331.575), ("R_RenderSegLoop", 320.517), ("R_DrawSpan", 235.860), ("R_DrawMaskedColumn", 232.001),
          ("R_GetColumn", 159.250), ("R_PointOnSide", 103.190)]
fig, (a, b) = plt.subplots(1, 2, figsize=(11, 3.8), gridspec_kw={"wspace": 0.45})
for i, (name, v) in enumerate(lines):
    c = BLUE if name.split(":")[1] in col else ORANGE
    a.barh(i, v, color=c, height=0.8)
    a.text(v, i, f" {v:g}%", va="center", fontsize=8, color=INK)
a.set_yticks(range(len(lines)), [n for n, _ in lines], fontsize=8.5)
a.invert_yaxis()
a.set_xlim(0, 30)
a.set_xlabel("share of block work (count × values), %")
a.set_title("Hottest C lines, -fprofile=blocks", fontsize=10, color=INK, loc="left")
a.legend(handles=[Patch(color=BLUE, label="R_DrawColumn"), Patch(color=ORANGE, label="R_DrawSpan")], frameon=False, fontsize=8, loc="lower right")
a.grid(axis="y", visible=False)
for i, (name, v) in enumerate(selfms):
    host = name in ("I_FinishUpdate", "D_Display")
    b.barh(i, v, color=GRAY if host else BLUE, height=0.8)
    b.text(v, i, f" {v:.0f}", va="center", fontsize=8, color=INK)
b.set_yticks(range(len(selfms)), [n for n, _ in selfms], fontsize=8.5)
b.invert_yaxis()
b.set_xlim(0, 4300)
b.set_xlabel("self time, ms (of an 8887 ms timed run)")
b.set_title("Native self time, -fprofile=time", fontsize=10, color=INK, loc="left")
b.legend(handles=[Patch(color=GRAY, label="host waits: frame present, melt sleeps"), Patch(color=BLUE, label="the renderer")], frameon=False, fontsize=8, loc="lower right")
b.grid(axis="y", visible=False)
save(fig, "ctk-pr24-hot-spots.png")
