"""Figures for the vault report on PR #21 (CTK-026, the ctk compiler workbench; branch ctk-026/workbench).

Usage: python3 -I 06-vault-report-pr21-figures.py WORKBENCH_HTML FEASIBILITY_LOG OUT_DIR

WORKBENCH_HTML is a built apps/workbench/dist/workbench.html (npm run build -w apps/workbench -- --full, at 99e6a05);
FEASIBILITY_LOG is this ticket's various/feasibility-1.log. Everything is measured from those two files:

  ctk-pr21-page-size.png   what the 6 MB page is made of: each part's bytes in the HTML (base64 of gzip -9 for the
                           blobs, as is for the inline script and style), labelled with its size before packing; the
                           blobs are decoded and gunzipped here to measure that size;
  ctk-pr21-feasibility.png phase 1's compile time inside a Chromium worker, by stage group, for Doom and SQLite.

The numbers are also printed as tables on stdout. Light mode, white surface, the dataviz skill's reference palette
(slot 1 alone for the single-series chart; slots 1-4, adjacent order, for the stacked one; validate_palette.js passes
them on the adjacent pairlist; contrast WARN for slots 2-4, so every segment carries a direct label).
"""
import base64
import gzip
import os
import re
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Patch

HTML, LOG, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)

S = ["#257de0", "#f47230", "#00b894", "#f2a600"]
INK, INK2, INK3 = "#191919", "#666666", "#9c9c9c"
GRID, AXIS, SURF = "#e7e7e7", "#c2c2c2", "#ffffff"
DPI = 200
plt.rcParams.update({
    "font.family": ["Noto Sans", "DejaVu Sans"], "font.size": 10, "text.color": INK, "axes.labelcolor": INK2,
    "xtick.color": INK2, "ytick.color": INK, "axes.edgecolor": AXIS, "figure.facecolor": SURF,
    "axes.facecolor": SURF, "savefig.facecolor": SURF,
})
KIB = 1024.0

# ------------------------------------------------------------------ figure 1: the page's parts
html = open(HTML, "rb").read().decode("utf-8")
total = len(html.encode("utf-8"))
NAMES = {
    "files-sqlite": "SQLite sources (amalgamation, shell, speedtest1, REPL, VFS)",
    "libc": "C library (wasi-libc members, headers, index)",
    "files-doom": "Doom sources (doomgeneric, platform layer)",
    "worker": "compiler worker (ctk-c, toolkit, mid, Wasm backend)",
    "native": "native backends (x86-64, AArch64, RV32; lazy)",
    "runner": "runner worker (WASI host)",
    "index": "project index",
}
parts = []  # (label, bytes in page, raw bytes)
for m in re.finditer(r'<script type="application/octet-stream" id="blob-([^"]+)">([A-Za-z0-9+/=]*)</script>', html):
    bid, b64 = m.group(1), m.group(2)
    raw = len(gzip.decompress(base64.b64decode(b64)))
    parts.append((NAMES.get(bid, bid), len(b64), raw))
scripts = re.findall(r"<script>(.*?)</script>", html, flags=re.S)
page_js = sum(len(s.encode("utf-8")) for s in scripts)
parts.append(("page script (shell, views, runners; inline)", page_js, page_js))
css = re.search(r"<style>(.*?)</style>", html, flags=re.S).group(1)
parts.append(("stylesheet (inline)", len(css.encode("utf-8")), len(css.encode("utf-8"))))
rest = total - sum(p[1] for p in parts)
parts.append(("markup, CSP, tags", rest, rest))
parts.sort(key=lambda p: p[1])

print(f"workbench.html: {total} bytes = {total / KIB:.0f} KiB")
print(f"{'part':58} {'raw KiB':>9} {'in page KiB':>12} {'share':>6}")
for label, page, raw in reversed(parts):
    print(f"{label:58} {raw / KIB:9.0f} {page / KIB:12.0f} {100 * page / total:5.1f}%")
assert abs(sum(p[1] for p in parts) - total) == 0, "the parts do not add up to the file"

fig, ax = plt.subplots(figsize=(9.6, 4.6), dpi=DPI)
ys = range(len(parts))
vals = [p[1] / KIB for p in parts]
ax.barh(list(ys), vals, height=0.62, color=S[0], zorder=2)
ax.set_yticks(list(ys), [p[0] for p in parts], fontsize=9)
xmax = max(vals) * 1.42
ax.set_xlim(0, xmax)
for y, (label, page, raw) in zip(ys, parts):
    txt = f"{page / KIB:,.0f} KiB" + (f"  (raw {raw / KIB:,.0f} KiB)" if raw != page else "")
    ax.text(page / KIB + xmax * 0.008, y, txt, va="center", fontsize=8.5, color=INK2)
ax.set_xlabel("KiB in workbench.html (blobs: base64 of gzip -9)")
ax.grid(axis="x", color=GRID, zorder=0)
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
ax.tick_params(axis="y", length=0)
ax.set_title(f"workbench.html is {total / KIB:,.0f} KiB: what is inside it", loc="left", fontsize=11, color=INK)
fig.tight_layout()
fig.savefig(os.path.join(OUT, "ctk-pr21-page-size.png"))
plt.close(fig)

# ------------------------------------------------------------------ figure 2: phase 1, by stage group
log = open(LOG, encoding="utf-8").read()
GROUPS = ["front", "link", "lower", "mid"]
GLABEL = {"front": "front end (preprocess, parse, analyze)", "link": "link (library members)", "lower": "lower to mid",
          "mid": "mid's optimizer, dead functions"}
rows = []
for name in ("doom", "sqlite"):
    sec = re.search(rf"== {name} \(wall (\d+) ms.*?\n(.*?)(?=\n== |\Z)", log, flags=re.S).group(2)
    comp = int(re.search(r"compile (\d+) ms \(in worker (\d+)\)", sec).group(2))
    wasm = int(re.search(r"wasm (\d+) ms (\d+) B", sec).group(1))
    lines = int(re.search(r'"lines":(\d+)', sec).group(1))
    by = dict((g, int(v)) for g, v in re.findall(r"(front|link|lower|mid) (\d+)", re.search(r"by group: (.*)", sec).group(1)))
    rss = re.search(r"renderer peak RSS: (.*)", sec).group(1)
    rows.append((name, comp, wasm, lines, by, rss))
    print(f"{name}: in worker {comp} ms, wasm {wasm} ms, {lines} lines, by group {by}, sum {sum(by.values())}, rss {rss}")

fig, ax = plt.subplots(figsize=(9.6, 3.3), dpi=DPI)
TITLES = {"doom": "Doom", "sqlite": "SQLite"}
for i, (name, comp, wasm, lines, by, rss) in enumerate(rows):
    left = 0.0
    for k, g in enumerate(GROUPS):
        w = by[g] / 1000
        ax.barh(i, w, left=left, height=0.56, color=S[k], edgecolor=SURF, linewidth=2, zorder=2)
        if w > 0.5:
            ax.text(left + w / 2, i, f"{by[g] / 1000:.1f} s", ha="center", va="center", fontsize=8.5,
                    color="#0b0b0b" if k == 3 else "#ffffff")
        left += w
    ax.text(comp / 1000 + 0.12, i, f"compile {comp / 1000:.1f} s in the worker; then Wasm {wasm / 1000:.1f} s",
            va="center", fontsize=8.5, color=INK2)
ax.set_yticks(range(len(rows)), [f"{TITLES[r[0]]}\n{r[3]:,} lines" for r in rows])
ax.invert_yaxis()
ax.set_xlim(0, 14.5)
ax.set_xlabel("seconds (headless Chromium 158, one Worker, laptop; stage times exclude the tracer's printing)")
ax.grid(axis="x", color=GRID, zorder=0)
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
ax.tick_params(axis="y", length=0)
ax.legend(handles=[Patch(color=S[k], label=GLABEL[g]) for k, g in enumerate(GROUPS)], loc="lower left", fontsize=8,
          frameon=False, ncol=4, bbox_to_anchor=(0, 1.0), borderaxespad=0.2, handlelength=1.2)
ax.set_title("Phase 1: ctk-c compiling in a browser worker, by stage group", loc="left", fontsize=11, color=INK, pad=26)
fig.tight_layout()
fig.savefig(os.path.join(OUT, "ctk-pr21-feasibility.png"))
plt.close(fig)
print("wrote", OUT)
