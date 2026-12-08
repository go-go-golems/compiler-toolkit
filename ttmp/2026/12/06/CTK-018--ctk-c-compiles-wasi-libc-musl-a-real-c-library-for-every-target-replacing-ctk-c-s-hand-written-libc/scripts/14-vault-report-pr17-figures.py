"""Figures for the vault report on PR #17 (CTK-018 wasi-libc + CTK-019 Doom, branch ctk-018/libc-doom).

Usage: python3 -I 14-vault-report-pr17-figures.py CTK018_VARIOUS CTK019_VARIOUS OUT_DIR

CTK018_VARIOUS and CTK019_VARIOUS are the two tickets' various/ directories. The figures read these records:
  - CTK-019 various/p4-measure.log: board session 2 (gcc, ctk-c before and after phase 4a's optimizer, 8-bit frames,
    sync/async panel, 60/80 MHz), one line per timedemo;
  - CTK-018 various/13-p4-wasi-libc.log: the board session on wasi-libc (integration diary Step 5);
  - CTK-019 various/doom-timedemo-1.md and CTK-018 various/13-timing-main-vs-branch.md: Doom's native timedemo on uu,
    and the real-world programs, main 0e7a9fa against the branch;
  - CTK-018 various/libc-build-time-libc-{before,after}.json: build time of hello world and SQLite.
Two sets of numbers exist only in diaries and are constants here, each cited where it is defined: board session 1
(CTK-019 log/01-diary-doom.md, Step 8's table: the XRGB frames the user first saw) and L1's member-check rounds
(CTK-018 log/01-diary-wasi-libc.md, Step 3, "Check progression").

Light mode, white surface, the dataviz skill's reference palette: categorical slots 1-3 (validated with
validate_palette.js: all checks pass, contrast WARN for slots 2 and 3, so every bar carries a direct value label), and
the blue/red diverging pair with a gray midpoint for faster/slower.
"""
import json
import math
import os
import re
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Patch

V18, V19, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # slot 1 ctk-c / game work, slot 2 panel / main, slot 3 gcc
RED = "#ec4647"  # the diverging pair's warm pole (slower)
MID = "#c9c9c9"  # neutral gray midpoint (|change| under 1 %)
INK, INK2, INK3 = "#191919", "#666666", "#9c9c9c"
GRID, AXIS, SURF = "#e7e7e7", "#c2c2c2", "#ffffff"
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


def tidy(ax, grid_axis="x"):
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.grid(axis=grid_axis, color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)


def save(fig, name):
    path = os.path.join(OUT, name)
    fig.savefig(path, dpi=DPI, bbox_inches="tight")
    plt.close(fig)
    print("wrote", path)


# ------------------------------------------------------------------ records
LINE = re.compile(r"^(?:\d\d:\d\d:\d\d (?P<key>\S+): )?(?P<img>\S+) \S+ demo1 lcd (?P<mode>off|on|async): exit 255; "
                  r"timed 2664 gametics in \d+ realtics \((?P<fps>[\d.]+) fps\); #DG frames (?P<frames>\d+) "
                  r"draw_us (?P<draw>\d+) .* lcd_khz (?P<khz>\d+)")


def board_runs(path):
    """one dict per timedemo line: fps, ms per frame, draw ms (time inside draw_frame), game ms (the rest)"""
    runs = []
    for line in open(path):
        m = LINE.match(line.strip())
        if not m:
            continue
        fps = float(m["fps"])
        ms = 1000.0 / fps
        draw = int(m["draw"]) / int(m["frames"]) / 1000.0
        runs.append({"img": m["img"], "mode": m["mode"], "khz": int(m["khz"]), "fps": fps, "ms": ms,
                     "draw": draw, "game": ms - draw})
    if not runs:
        raise SystemExit(f"{path}: no timedemo lines")
    return runs


def pick(runs, img, mode, khz=60000):
    hits = [r for r in runs if r["img"] == img and r["mode"] == mode and r["khz"] == khz]
    if len(hits) != 1:
        raise SystemExit(f"expected one run {img} {mode} {khz}, found {len(hits)}")
    return hits[0]


def md_rows(path):
    """the rows of every markdown table in a file, as lists of stripped cells"""
    return [[c.strip() for c in l.strip().strip("|").split("|")] for l in open(path) if l.startswith("|")]


s2 = board_runs(os.path.join(V19, "p4-measure.log"))
wl = board_runs(os.path.join(V18, "13-p4-wasi-libc.log"))

# Board session 1 (CTK-019 diary Step 8): ctk-c without phase 4a's optimizer, XRGB8888 frames converted by
# doomgeneric's cmap_to_fb inside the module. fps, draw ms (= draw_us / 2688 frames), game ms.
S1_XRGB_SYNC = {"fps": 16.86, "draw": 18.28, "game": 41.0}
S1_XRGB_OFF = {"fps": 24.10, "draw": 0.0, "game": 41.5}

# ------------------------------------------------------------------ figure 1: the board's frame time
rows = [
    ("ctk-c, XRGB frames, sync 60 MHz\n(session 1: what the user saw)", S1_XRGB_SYNC),
    ("ctk-c, XRGB frames, panel off", S1_XRGB_OFF),
    ("ctk-c, 8-bit frames, sync 60 MHz", pick(s2, "doom-noopt", "on")),
    ("ctk-c, 8-bit frames, async 60 MHz", pick(s2, "doom-noopt", "async")),
    ("+ phase 4a optimizer, async 60 MHz", pick(s2, "doom", "async")),
    ("+ wasi-libc, async 60 MHz (PR head)", pick(wl, "doom", "async")),
    ("+ wasi-libc, panel off", pick(wl, "doom", "off")),
    ("gcc -O2 in the firmware, sync 60 MHz", pick(s2, "gcc", "on")),
    ("gcc -O2 in the firmware, panel off", pick(s2, "gcc", "off")),
]
fig, ax = plt.subplots(figsize=(9.2, 5.2))
tidy(ax)
ys = list(range(len(rows)))[::-1]
for y, (label, r) in zip(ys, rows):
    ax.barh(y, r["game"], color=S1, height=0.62, edgecolor=SURF, linewidth=2)
    if r["draw"] > 0.05:
        ax.barh(y, r["draw"], left=r["game"], color=S2, height=0.62, edgecolor=SURF, linewidth=2)
    total = r["game"] + r["draw"]
    ax.text(total + 0.8, y, f"{r['fps']:.1f} fps   ({r['game']:.1f} + {r['draw']:.1f} ms)", va="center",
            fontsize=8.5, color=INK)
ax.set_yticks(ys)
ax.set_yticklabels([l for l, _ in rows], fontsize=8.5)
ax.set_xlim(0, 82)
ax.set_xlabel("milliseconds per frame (freedoom2 DEMO1 timedemo, 2664 tics, ESP32-P4 at 360 MHz)")
ax.axhline(1.5, color=AXIS, linewidth=0.8, linestyle=(0, (3, 3)))
ax.legend(handles=[Patch(color=S1, label="game work (the rest of the frame)"),
                   Patch(color=S2, label="inside draw_frame (convert + SPI wait, or convert only when async)")],
          loc="lower right", frameon=False, fontsize=8.5)
ax.set_title("Doom on the PicoCalc: from 16.9 to 53.9 fps", loc="left", fontsize=12, color=INK)
save(fig, "ctk-doom-p4-frame-time.png")

# ------------------------------------------------------------------ figure 2: ctk-c against gcc and clang
doom_branch = {}
for r in md_rows(os.path.join(V18, "13-timing-main-vs-branch.md")):
    if r[0] == "doom/doom":
        doom_branch[r[1]] = float(r[3].strip("~! "))
before = md_rows(os.path.join(V19, "doom-timedemo-1.md"))
head = before[0]
first = next(r for r in before if r[0] == "doom/doom")
doom_before = dict(zip(head[1:], [float(c) for c in first[1:]]))

fig, (a, b) = plt.subplots(1, 2, figsize=(10.4, 3.9), gridspec_kw={"width_ratios": [1.15, 1]})
tidy(a)
# each ratio is over clang in the same run: the branch's run (13-timing) and CTK-019's run (doom-timedemo-1)
nat = [("gcc -O2", doom_branch["gcc"], doom_branch["clang"], S3),
       ("clang -O2", doom_branch["clang"], doom_branch["clang"], INK3),
       ("clang wasm32 → our backend", doom_branch["ours"], doom_branch["clang"], S2),
       ("ctk-c (PR head)", doom_branch["ctkc"], doom_branch["clang"], S1),
       ("ctk-c before phase 4a,\nold library (CTK-019's run)", doom_before["ctkc"], doom_before["clang"], "#a9c9f0")]
ys = list(range(len(nat)))[::-1]
for y, (lab, v, clang, c) in zip(ys, nat):
    a.barh(y, v, color=c, height=0.6)
    a.text(v + 20, y, f"{v:.0f} ms  ({v / clang:.2f}×)", va="center", fontsize=8.5)
a.set_yticks(ys)
a.set_yticklabels([n[0] for n in nat], fontsize=8.5)
a.set_xlim(0, 2150)
a.set_xlabel("whole process, median of 5 (uu, reserved CPU 15); × = over clang")
a.set_title("x86-64: Doom's timedemo", loc="left", fontsize=11)

tidy(b)
brd = [("gcc -O2 (ESP-IDF gcc 14.2)", pick(s2, "gcc", "off")["game"], S3),
       ("ctk-c, no optimizer", pick(s2, "doom-noopt", "off")["game"], "#a9c9f0"),
       ("ctk-c, phase 4a optimizer", pick(s2, "doom", "off")["game"], S1),
       ("ctk-c, optimizer + wasi-libc", pick(wl, "doom", "off")["game"], S1)]
gcc_ms = brd[0][1]
ys = list(range(len(brd)))[::-1]
for y, (lab, v, c) in zip(ys, brd):
    b.barh(y, v, color=c, height=0.6)
    b.text(v + 0.25, y, f"{v:.2f} ms  ({v / gcc_ms:.2f}×)", va="center", fontsize=8.5)
b.set_yticks(ys)
b.set_yticklabels([n[0] for n in brd], fontsize=8.5)
b.set_xlim(0, 21)
b.set_xlabel("game ms per frame, panel off (ESP32-P4); × = over gcc")
b.set_title("RV32 on the board: game work", loc="left", fontsize=11)
fig.tight_layout(w_pad=3)
save(fig, "ctk-doom-vs-gcc-clang.png")

# ------------------------------------------------------------------ figure 3: L1's rounds and the build's cost
# CTK-018 diary Step 3, "Check progression": 358 of 885 -> 800 (85 refused) -> 815 (70) -> 875 (10) -> 884 (1) ->
# with the exclusions, 884 of 884, 0 refused (2 excluded: the empty __cabi_realloc_wrapper.S and libsetjmp's rt.c).
ROUNDS = [("1", 358, 885), ("2", 800, 885), ("3", 815, 885), ("4", 875, 885), ("5", 884, 885), ("final", 884, 884)]
bt_before = json.load(open(os.path.join(V18, "libc-build-time-libc-before.json")))
bt_after = json.load(open(os.path.join(V18, "libc-build-time-libc-after.json")))


def med(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2]


def sqlite_ms(bt, prog):
    for s in bt["sqlite"]:
        if s.startswith(f"sqlite/{prog}:"):
            return int(re.search(r"(\d+) ms", s).group(1))
    raise SystemExit(f"no {prog} in build-time record")


fig, (a, b) = plt.subplots(1, 2, figsize=(10.4, 3.8), gridspec_kw={"width_ratios": [1, 1.1]})
tidy(a, "y")
xs = range(len(ROUNDS))
refused = [n - ok for _, ok, n in ROUNDS]
a.bar(xs, [ok for _, ok, _ in ROUNDS], color=S1, width=0.62, edgecolor=SURF, linewidth=2)
a.bar(xs, refused, bottom=[ok for _, ok, _ in ROUNDS], color=S2, width=0.62, edgecolor=SURF, linewidth=2)
for x, (_, ok, n) in zip(xs, ROUNDS):
    a.text(x, ok - 18, f"{ok}", ha="center", va="top", fontsize=8, color=SURF)
    a.text(x, n + 10, f"{n - ok}", ha="center", va="bottom", fontsize=8, color=INK)
a.set_xticks(list(xs))
a.set_xticklabels([r[0] for r in ROUNDS])
a.set_ylim(0, 960)
a.set_xlabel("member-check round (L1); each round fixed one group of front-end gaps")
a.set_ylabel("wasi-libc members")
a.legend(handles=[Patch(color=S1, label="compiled by ctk-c (count inside)"),
                  Patch(color=S2, label="refused (count above)")],
         loc="upper center", bbox_to_anchor=(0.5, -0.2), ncol=2, frameon=False, fontsize=8.5)
a.set_title("Every member of wasi-libc compiles", loc="left", fontsize=11)

tidy(b)
cases = [
    ("hello, first compile\nin a process", med([h["firstMs"] for h in bt_before["hello"]]),
     med([h["firstMs"] for h in bt_after["hello"]])),
    ("hello, compiled again", med([h["againMs"] for h in bt_before["hello"]]),
     med([h["againMs"] for h in bt_after["hello"]])),
    ("SQLite sqltest", sqlite_ms(bt_before, "sqltest"), sqlite_ms(bt_after, "sqltest")),
    ("SQLite speedtest1", sqlite_ms(bt_before, "speedtest1"), sqlite_ms(bt_after, "speedtest1")),
]
ys = [i * 1.0 for i in range(len(cases))][::-1]
for y, (lab, bef, aft) in zip(ys, cases):
    b.barh(y + 0.17, bef / 1000, height=0.32, color=S2)
    b.barh(y - 0.17, aft / 1000, height=0.32, color=S1)
    b.text(bef / 1000 + 0.2, y + 0.17, f"{bef / 1000:.2f} s", va="center", fontsize=8)
    b.text(aft / 1000 + 0.2, y - 0.17, f"{aft / 1000:.2f} s", va="center", fontsize=8)
b.set_yticks(ys)
b.set_yticklabels([c[0] for c in cases], fontsize=8.5)
b.set_xlim(0, 19)
b.set_xlabel("build time, seconds (uu, reserved CPU; the index already built)")
b.legend(handles=[Patch(color=S2, label="hand-written library (b6ffacb)"),
                  Patch(color=S1, label="wasi-libc (03b571e)")], loc="upper right", frameon=False, fontsize=8.5)
b.set_title("What linking musl costs at build time", loc="left", fontsize=11)
fig.tight_layout(w_pad=3)
save(fig, "ctk-libc-members-and-build-time.png")

# ------------------------------------------------------------------ figure 4: the programs, main against the branch
chg = []
for r in md_rows(os.path.join(V18, "13-timing-main-vs-branch.md")):
    if len(r) == 5 and r[1] == "ctkc" and r[4].endswith("%"):
        chg.append((r[0].split("/")[-1].replace("coremark-2k-performance", "coremark"), float(r[4].rstrip(" %"))))
if len(chg) != 21:
    raise SystemExit(f"expected 21 ctkc cells with a change, found {len(chg)}")
gm = (math.exp(sum(math.log(1 + c / 100) for _, c in chg) / len(chg)) - 1) * 100
chg.sort(key=lambda t: t[1])
fig, ax = plt.subplots(figsize=(9.2, 5.4))
tidy(ax)
ys = list(range(len(chg)))[::-1]
for y, (n, c) in zip(ys, chg):
    col = MID if abs(c) < 1 else (S1 if c < 0 else RED)
    ax.barh(y, c, color=col, height=0.66)
    ax.text(c + (0.8 if c >= 0 else -0.8), y, f"{c:+.1f} %", va="center", ha="left" if c >= 0 else "right",
            fontsize=8)
ax.set_yticks(ys)
ax.set_yticklabels([n for n, _ in chg], fontsize=8.5)
ax.axvline(0, color=INK2, linewidth=0.8)
ax.axvline(gm, color=INK, linewidth=1, linestyle=(0, (4, 3)))
ax.text(gm - 0.8, len(chg) - 0.4, f"geometric mean {gm:+.2f} %", ha="right", fontsize=8.5, color=INK)
ax.set_xlim(-62, 22)
ax.set_xlabel("change in ctk-c's median time, main 0e7a9fa → PR head (uu, reserved CPU 15, 5 rounds); left is faster")
ax.legend(handles=[Patch(color=S1, label="faster"), Patch(color=MID, label="within 1 %"),
                   Patch(color=RED, label="slower")], loc="upper right", frameon=False, fontsize=8.5)
ax.set_title("ctk-c's 21 real-world programs on wasi-libc", loc="left", fontsize=12)
save(fig, "ctk-libc-programs-change.png")
print(f"geomean ctkc change {gm:+.2f} % over {len(chg)}")
