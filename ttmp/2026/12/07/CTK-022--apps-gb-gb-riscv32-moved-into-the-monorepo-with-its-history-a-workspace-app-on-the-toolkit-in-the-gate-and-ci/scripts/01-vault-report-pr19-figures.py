"""Figures for the vault report on PR #19 (CTK-021 packages/backend, CTK-022 apps/gb; branch ctk-022/gb-app).

Usage: python3 -I 01-vault-report-pr19-figures.py REPO BASE_RUN.json HEAD_RUN.json OUT_DIR

REPO is a checkout that has the PR's commits (the gb-app worktree, or ctk-docs/coordinator after merging
ctk-022/gb-app). BASE_RUN.json is the full gate on PR #18's head (p4b worktree, tools/gate/out/runs/
p4b-20261207-140804-eb9c.json, HEAD cb3e97d); HEAD_RUN.json the full gate on PR #19's head (gb-app worktree,
tools/gate/out/runs/gb-app-20261207-152238-6607.json, HEAD ce2e1ee). Everything is read from git or the run records:

  ctk-pr19-packages.png  the workspace dependency graph (package.json "@go-go-golems/*" dependencies) at 8bd378d,
                         the base, and at 5399e8d, the PR head;
  ctk-pr19-history.png   the commits of the PR as lanes: gb-riscv32's main and its PR #1 as rewritten under apps/gb,
                         CTK-021's branch, CTK-022's first-parent chain, and the two main commits they start from or
                         merge; x is the longest path from a root within the commits shown, not time;
  ctk-pr19-gate.png      per (host, suite), the change in passed results between the two full gates.

Light mode, white surface, the dataviz skill's reference palette, slots 1-2 (validate_palette.js: all checks pass;
contrast WARN, so values are labelled directly and the report carries tables).
"""
import json
import os
import subprocess
import sys
from collections import defaultdict

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

REPO, BASE_RUN, HEAD_RUN, OUT = sys.argv[1:5]
os.makedirs(OUT, exist_ok=True)

BASE, HEAD = "8bd378d", "5399e8d"           # the PR's base (PR #18's head, on main) and head
GB_MAIN, GB_TS = "506e996", "b0459f0"        # gb-riscv32 main 1e32fdf and gbrv-013 e9f6bd5, rewritten
MERGE_021 = "ce2e1ee"                        # the merge of ctk-021/backend-package into ctk-022/gb-app

S1, S2 = "#257de0", "#f47230"
INK, INK2, INK3 = "#191919", "#666666", "#9c9c9c"
GRID, AXIS, SURF = "#e7e7e7", "#c2c2c2", "#ffffff"
DPI = 200
plt.rcParams.update({
    "font.family": ["Noto Sans", "DejaVu Sans"], "font.size": 10, "text.color": INK, "axes.labelcolor": INK2,
    "xtick.color": INK2, "ytick.color": INK, "axes.edgecolor": AXIS, "figure.facecolor": SURF,
    "axes.facecolor": SURF, "savefig.facecolor": SURF,
})


def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], check=True, capture_output=True, text=True).stdout


# ------------------------------------------------------------------ figure 1: the workspace graph
WS = ["packages/toolkit", "packages/rv32", "packages/mid", "packages/backend", "apps/wasm", "apps/gb", "apps/c",
      "tools/bench"]
POS = {  # layered by hand: dependencies below their users
    "packages/toolkit": (1.0, 0.0), "packages/rv32": (3.4, 0.0), "packages/mid": (1.6, 1.0),
    "packages/backend": (3.0, 2.0), "apps/wasm": (1.4, 3.0), "apps/gb": (-0.4, 2.0), "apps/c": (3.0, 4.0),
    "tools/bench": (1.0, 5.0),
}


def deps(rev):
    """workspace -> the workspaces it names in dependencies or devDependencies, at rev"""
    names, raw = {}, {}
    for ws in WS:
        try:
            pj = json.loads(git("show", f"{rev}:{ws}/package.json"))
        except subprocess.CalledProcessError:
            continue
        names[pj["name"]] = ws
        raw[ws] = {**pj.get("dependencies", {}), **pj.get("devDependencies", {})}
    return {ws: {names[d] for d in ds if d in names} for ws, ds in raw.items()}


before, after = deps(BASE), deps(HEAD)
eb = {(a, b) for a, ds in before.items() for b in ds}
ea = {(a, b) for a, ds in after.items() for b in ds}
fig, axes = plt.subplots(1, 2, figsize=(12, 6.2))
for ax, graph, edges, title in ((axes[0], before, eb, f"before ({BASE}, PR #18's head)"),
                                (axes[1], after, ea, f"after ({HEAD}, PR #19's head)")):
    ax.set_xlim(-1.5, 4.6)
    ax.set_ylim(-0.6, 5.6)
    ax.axis("off")
    ax.set_title(title, loc="left", fontsize=11, color=INK)
    for a, b in sorted(edges):
        (x0, y0), (x1, y1) = POS[a], POS[b]
        if graph is before and (a, b) not in ea:
            color, style, lw, z = S2, (0, (4, 3)), 1.6, 3  # removed by the PR
        elif graph is after and (a, b) not in eb:
            color, style, lw, z = S1, "solid", 1.8, 3  # added by the PR
        else:
            color, style, lw, z = INK3, "solid", 1.0, 2
        ax.add_patch(FancyArrowPatch((x0, y0 - 0.2), (x1, y1 + 0.2), arrowstyle="-|>", mutation_scale=10,
                                     color=color, lw=lw, linestyle=style, zorder=z, shrinkA=2, shrinkB=2))
    for ws in graph:
        x, y = POS[ws]
        new = graph is after and ws not in before
        ax.add_patch(FancyBboxPatch((x - 0.62, y - 0.2), 1.24, 0.4, boxstyle="round,pad=0.02,rounding_size=0.06",
                                    fc=SURF, ec=S1 if new else AXIS, lw=2.0 if new else 1.0, zorder=4))
        ax.text(x, y, ws, ha="center", va="center", fontsize=9, color=INK, zorder=5,
                fontweight="bold" if new else "normal")
fig.legend(handles=[Line2D([], [], color=INK3, lw=1.0, label="dependency in both trees"),
                    Line2D([], [], color=S2, lw=1.6, ls=(0, (4, 3)), label="removed by the PR"),
                    Line2D([], [], color=S1, lw=1.8, label="added by the PR (new workspaces in bold)")],
           loc="lower center", ncol=3, frameon=False, fontsize=9)
fig.text(0.01, 0.955, "Workspace dependencies (package.json), an arrow from a user to what it depends on",
         fontsize=12, color=INK)
fig.text(0.01, 0.925, "apps/query, apps/tensor and apps/typed depend on packages/toolkit only, in both trees; "
         "tools/gate depends on no workspace", fontsize=8.5, color=INK2)
fig.subplots_adjust(left=0.02, right=0.99, top=0.88, bottom=0.08, wspace=0.05)
fig.savefig(os.path.join(OUT, "ctk-pr19-packages.png"), dpi=DPI)
plt.close(fig)
print("removed edges:", sorted(eb - ea))
print("added edges:", sorted(ea - eb))


# ------------------------------------------------------------------ figure 2: the history as lanes
def revs(*args):
    return git("rev-list", *args).split()


lanes = [  # (label, commits oldest first)
    ("gb-riscv32 main, rewritten under apps/gb", revs("--reverse", GB_MAIN)),
    ("gb-riscv32 PR #1 (GBRV-013, TypeScript), rewritten", revs("--reverse", GB_TS, "^" + GB_MAIN)),
    ("main (base, and PR #18's merge)", [git("rev-parse", BASE).strip(), git("rev-parse", MERGE_021 + "^1^2").strip()]),
    ("ctk-021/backend-package", revs("--reverse", MERGE_021 + "^2", "^" + BASE)),
    ("ctk-022/gb-app (first parent: the PR)", revs("--reverse", "--first-parent", f"{BASE}..{HEAD}")),
]
lane_of = {c: i for i, (_, cs) in enumerate(lanes) for c in cs}
parents = {}
for line in git("log", "--format=%H %P", "--all").splitlines():
    h, *ps = line.split()
    if h in lane_of:
        parents[h] = [p for p in ps if p in lane_of]
x = {}


def col(c):
    if c not in x:
        x[c] = 1 + max((col(p) for p in parents[c]), default=-1)
    return x[c]


for c in lane_of:
    col(c)
# side branches as late as possible: CTK-021's commits and PR #18's merge just before the commit that merges them
children = defaultdict(list)
for c, ps in parents.items():
    for p in ps:
        children[p].append(c)
for i in (3, 2):
    for c in reversed(lanes[i][1]):
        if children[c] and c != lanes[2][1][0]:
            x[c] = min(x[k] for k in children[c]) - 1
short = {c: git("rev-parse", "--short=7", c).strip() for c in lane_of}
Y = {0: 4, 1: 3, 2: 0, 3: 1, 4: 2}
fig, ax = plt.subplots(figsize=(13, 4.8))
for c, ps in parents.items():
    for p in ps:
        merged = len(ps) > 1 and p == ps[1]  # the second parent: the branch a merge brings in
        ax.plot([x[p], x[c]], [Y[lane_of[p]], Y[lane_of[c]]], color=S1 if merged else AXIS,
                lw=1.6 if merged else 1.0, zorder=1)
for i, (label, cs) in enumerate(lanes):
    ax.scatter([x[c] for c in cs], [Y[i]] * len(cs), s=36, color=S2 if i in (0, 1) else S1 if i == 4 else INK2,
               edgecolor=SURF, linewidth=1.5, zorder=3)
    ax.text(-0.8, Y[i], f"{label}: {len(cs)}", ha="right", va="center", fontsize=9, color=INK)
merges = sorted((c for c, ps in parents.items() if len(ps) > 1), key=lambda c: x[c])
for n, c in enumerate(merges):
    what = {0: "gb-riscv32 main", 1: "GBRV-013", 2: "main (PR #18)", 3: "CTK-021"}[lane_of[parents[c][1]]]
    up, last = n % 2 == 1, n == len(merges) - 1
    ax.annotate(f"{short[c]} merges {what}", (x[c], Y[lane_of[c]]), xytext=(4 if last else -4, 14 if up else -14),
                textcoords="offset points", ha="left" if last else "right", va="bottom" if up else "top",
                fontsize=8, color=INK2)
head = lanes[4][1][-1]
ax.annotate(f"{short[head]} (head)", (x[head], Y[4]), xytext=(6, -14), textcoords="offset points", ha="left",
            va="top", fontsize=8, color=INK2)
for c, lab in ((lanes[2][1][0], f"{short[lanes[2][1][0]]} (base)"),
               (lanes[0][1][-1], f"{short[lanes[0][1][-1]]} (gb-riscv32 1e32fdf)"),
               (lanes[1][1][-1], f"{short[lanes[1][1][-1]]} (gbrv-013 e9f6bd5)")):
    ax.annotate(lab, (x[c], Y[lane_of[c]]), xytext=(0, 9), textcoords="offset points", ha="center", fontsize=8,
                color=INK2)
m18 = lanes[2][1][1]
ax.annotate(f"{short[m18]} (PR #18's merge)", (x[m18], Y[2]), xytext=(-8, 0), textcoords="offset points", ha="right",
            va="center", fontsize=8, color=INK2, bbox={"fc": SURF, "ec": "none", "pad": 1})
ax.set_xlim(-0.5, max(x.values()) + 7)
ax.set_ylim(-0.6, 4.6)
ax.axis("off")
n_pr = len(revs(HEAD, "^" + MERGE_021 + "^1^2"))  # the PR's commits: not on main once PR #18 merged
ax.set_title(f"PR #19's {n_pr} commits as lanes (x: longest path from a root within the commits shown, not time)",
             loc="left", fontsize=11, color=INK, x=-0.32)
fig.subplots_adjust(left=0.27, right=0.99, top=0.88, bottom=0.04)
fig.savefig(os.path.join(OUT, "ctk-pr19-history.png"), dpi=DPI)
plt.close(fig)
for i, (label, cs) in enumerate(lanes):
    print(f"lane {label}: {len(cs)}")


# ------------------------------------------------------------------ figure 3: the gates' passed results
def passed(path):
    d = json.load(open(path))
    t = defaultdict(int)
    for r in d["records"]:
        t[(r["host"], r["suite"])] += r["passed"]
    return d, t


db, tb = passed(BASE_RUN)
dh, th = passed(HEAD_RUN)
why = {
    ("uu", "test/packages/mid"): "PR #18's review fix 9b89800 (before the base)",
    ("uu", "test/apps/wasm"): "10 tests moved to packages/backend, x 2 checks modes",
    ("bling", "test/apps/wasm"): "the same 10 tests, x 2 modes; packages/backend runs on uu only",
    ("uu", "test/packages/backend"): "the new workspace: 10 tests x 2 modes",
    ("uu", "test/apps/gb"): "11 tests x 2 modes",
    ("uu", "gb/cpu-test"): "make cpu-test (1,462,272 SM83 vectors)",
    ("uu", "gb/pie-test"): "make pie-test",
    ("uu", "gb/image-check"): "three games' images at three bases",
}
rows = sorted((k for k in set(tb) | set(th) if tb.get(k, 0) != th.get(k, 0)), key=lambda k: th.get(k, 0) - tb.get(k, 0))
fig, ax = plt.subplots(figsize=(11, 4.4))
for i, k in enumerate(rows):
    d = th.get(k, 0) - tb.get(k, 0)
    ax.barh(i, d, height=0.6, color=S1 if d > 0 else S2, zorder=2)
    ax.text(d + (0.6 if d > 0 else -0.6), i, f"{d:+d}", va="center", ha="left" if d > 0 else "right", fontsize=9,
            color=INK)
    ax.text(27, i, why.get(k, ""), va="center", fontsize=8.5, color=INK2)
ax.set_yticks(range(len(rows)), [f"{h}  {s}" for h, s in rows])
ax.axvline(0, color=AXIS, lw=1)
ax.set_xlim(-26, 26)
ax.grid(axis="x", color=GRID, lw=0.8, zorder=0)
ax.tick_params(length=0)
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
nb, nh = sum(tb.values()), sum(th.values())
ax.set_title(f"Passed results per suite, full gate on PR #18 ({db['tree']['head']}: {len(db['jobs'])} jobs, {nb:,}) "
             f"against PR #19 ({dh['tree']['head']}: {len(dh['jobs'])} jobs, {nh:,}); net {nh - nb:+d}",
             loc="left", fontsize=10.5, color=INK)
ax.set_xlabel("change in passed results (only suites that changed)")
fig.subplots_adjust(left=0.2, right=0.62, top=0.88, bottom=0.14)
fig.savefig(os.path.join(OUT, "ctk-pr19-gate.png"), dpi=DPI)
plt.close(fig)
print(f"gate: base {db['tree']['head']} {nb} head {dh['tree']['head']} {nh}")
for k in rows:
    print(" ", k, tb.get(k, 0), "->", th.get(k, 0))
