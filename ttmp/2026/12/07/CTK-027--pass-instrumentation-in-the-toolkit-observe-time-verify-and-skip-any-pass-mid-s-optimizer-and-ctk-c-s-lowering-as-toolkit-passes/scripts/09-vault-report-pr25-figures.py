# 09-vault-report-pr25-figures.py — the PR #25 vault report's two charts, from the records the other scripts write:
#   1. the steps of one compile as an instrument sees them (08's events.json): order of the hooks across, nesting down;
#   2. who the histories of the mid values credit, before and after CTK-027 (01's output on each tree).
# Run with python3 -I (matplotlib):
#   python3 -I 09-vault-report-pr25-figures.py <events.json> <01 output before> <01 output after> <out dir>
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

events, before, after, out = sys.argv[1:5]
out = Path(out)
out.mkdir(parents=True, exist_ok=True)
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
BLUE, GRAY = "#257de0", "#c9c9c9"
plt.rcParams.update({"font.size": 10, "font.family": "DejaVu Sans", "axes.edgecolor": INK2, "text.color": INK,
                     "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2})

# ---- 1. the steps and their nesting
rows = json.load(open(events))["rows"]
fig, ax = plt.subplots(figsize=(16, 4.2), dpi=150)
H = 0.8
for r in rows:
    x0, x1, d = r["seq0"], r["seq1"], r["depth"]
    color = BLUE if r.get("changed") else GRAY
    ax.add_patch(FancyBboxPatch((x0 + 0.08, -d - H / 2), x1 - x0 - 0.16, H, boxstyle="round,pad=0,rounding_size=0.12",
                                fc=color, ec="white", lw=2))
    label = r["name"] + (f" · {r['target']}" if r["target"] and r["target"] != "module" else "")
    if x1 - x0 > 3:
        ax.text((x0 + x1) / 2, -d + H / 2 + 0.08, f"{label}  ({r['kind']}; self {r['self']:.2f} of {r['ms']:.2f} ms)",
                ha="center", va="bottom", fontsize=9, color=INK)
    else:
        ax.text((x0 + x1) / 2, -d, label, ha="center", va="center", rotation=90, fontsize=8,
                color="white" if r.get("changed") else INK)
ax.set_xlim(-0.5, max(r["seq1"] for r in rows) + 0.5)
ax.set_ylim(-1.75, 1.0)
ax.set_yticks([0, -1], ["depth 0", "depth 1\n(inside inline)"])
ax.set_xlabel("order of the before() and after() calls (each step spans from its before to its after)")
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
ax.tick_params(axis="y", length=0)
ax.set_title("ctk-c compiling a 3-line program: every step an instrument sees (blue: changed its target; gray: did not)",
             loc="left", fontsize=11, color=INK)
fig.tight_layout()
fig.savefig(out / "ctk-instr-step-nesting.png")
plt.close(fig)


# ---- 2. provenance before and after
def histogram(path):
    hist = []
    for line in open(path):
        if line.startswith("functions:"):
            break
        n, k = line.rstrip("\n").split("\t")
        hist.append((k, int(n)))
    return hist


hb, ha = histogram(before), histogram(after)
fig, axes = plt.subplots(1, 2, figsize=(12, 3.6), dpi=150, sharex=True)
top = max(n for _, n in hb + ha)
for ax, hist, title in ((axes[0], hb, "before CTK-027 (main at 0f36cec)"), (axes[1], ha, "after CTK-027 (PR #25 at 02b1e7d)")):
    labels = [k for k, _ in hist][::-1]
    vals = [n for _, n in hist][::-1]
    ax.barh(labels, vals, color=BLUE, height=0.55)
    for i, v in enumerate(vals):
        ax.text(v + top * 0.015, i, str(v), va="center", fontsize=10, color=INK)
    ax.set_title(title, loc="left", fontsize=11, color=INK)
    ax.set_xlim(0, top * 1.12)
    ax.grid(axis="x", color=GRID, lw=0.8)
    ax.set_axisbelow(True)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.tick_params(axis="y", length=0)
axes[0].set_xlabel("history entries of the values in main")
axes[1].set_xlabel("history entries of the values in main")
fig.suptitle("Who the provenance of one optimized function credits (scripts/01: a loop ctk-c inlines into main, -O2)",
             x=0.01, ha="left", fontsize=11, color=INK)
fig.tight_layout()
fig.savefig(out / "ctk-instr-provenance-histogram.png")
plt.close(fig)
print("wrote", out / "ctk-instr-step-nesting.png", out / "ctk-instr-provenance-histogram.png")
