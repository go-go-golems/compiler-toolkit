"""Figures for the vault report on CTK-017, tools/gate (PR #15, ctk-017/gate at 9a2c5cb).

    python3 05-vault-report-figures.py GATE_WORKTREE OUT_DIR

GATE_WORKTREE is a checkout of ctk-017/gate whose tools/gate/out/runs/ holds the run records named below (they are
local and ignored by git: the laptop of the agent that ran them). The script reads each run record (jobs, host wall
times, records) and each job's log header (`#gate in DIR; <ISO time>`: the job's start). It asks node for the suites'
declared widths and minutes and for the scheduler's own estimate (tools/gate/schedule.ts `simulate`), so those come
from the code at the checked-out commit. Two numbers are not in any run record: the old scripts' wall times, from
CTK-017's diary (Step 5: gates.sh on uu 792 s; Step 4: the bling suite 227 s), marked OLD below.

Light mode, white surface, the dataviz skill's reference palette, categorical slots 1-4 (validated:
`validate_palette.js "#257de0,#f47230,#00b894,#f2a600" --mode light` -> ALL CHECKS PASS, contrast WARN for slots 2-4:
values are direct-labelled and the report carries the tables).
"""
import json
import os
import re
import subprocess
import sys
from datetime import datetime

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import FancyBboxPatch, Patch, Rectangle

GATE, OUT = sys.argv[1], sys.argv[2]
RUNS = os.path.join(GATE, "tools/gate/out/runs")

# the runs (diary step in brackets)
QUIET = "gate-20261207-015731-68dd"    # full, uu quiet, 12 CPUs = one thread per core (Step 7): 10 min 10 s
LOAD24 = "gate-20261207-014249-f545"   # full, 6-core slot, phase 3's gates.sh beside it, load 24 (Step 5): 12 min 22 s
LOAD30 = "gate-20261207-025053-be73"   # full, whole cores, load about 30; one failing verdict (Step 9): 13 min 44 s
MERGED = "gate-20261207-035922-df98"   # full, the merged tree, whole cores, load 20-27 (Step 11): 14 min 40 s
LADDER = "gate-20261207-021449-bf23"   # --suites realworld on uu (Step 8): 35 min 13 s, 28 records, 335 passed

OLD = {"uu": 792.0, "bling": 227.0}    # seconds: the old scripts on main's tree (diary Steps 5 and 4)
TARGET = 7.0                           # the design's goal for a full run, minutes (design doc §4.6)

S1, S2, S3, S4 = "#257de0", "#f47230", "#00b894", "#f2a600"
INK, INK2 = "#191919", "#666666"
GRID, AXIS, SURF = "#e7e7e7", "#c2c2c2", "#ffffff"
NEUTRAL = "#8c8c8c"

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


def run(rid):
    with open(os.path.join(RUNS, rid + ".json")) as f:
        return json.load(f)


def job_starts(r):
    """(host, suite) -> start in seconds since the run started, from each log's `#gate in …; <ISO>` line"""
    t0 = datetime.fromisoformat(r["started"].replace("Z", "+00:00"))
    out = {}
    for j in r["jobs"]:
        log = os.path.join(RUNS, r["id"], j["host"], "logs", os.path.basename(j["log"]))
        with open(log, errors="replace") as fh:
            for i, line in enumerate(fh):
                if i > 4:
                    break
                m = re.search(r"; (\d{4}-\d\d-\d\dT[\d:.]+Z)$", line.strip())
                if m:
                    t = datetime.fromisoformat(m.group(1).replace("Z", "+00:00"))
                    out[(j["host"], j["suite"])] = (t - t0).total_seconds()
    return out


def node_facts():
    """the suites' declared widths and minutes, and simulate()'s makespan for the full tier, from the code"""
    js = r"""
const wt = process.argv[1];
const { simulate } = await import(`${wt}/tools/gate/schedule.ts`);
const { SUITES } = await import(`${wt}/tools/gate/suites.ts`);
const full = SUITES.filter(s => s.tiers.includes('full') && !s.optIn);
const est = {};
for (const [h, arch, budget] of [['uu', 'x64', 12], ['bling', 'arm64', 4]]) {
  const jobs = full.filter(s => s.arch.includes(arch));
  const plan = simulate(jobs, budget);
  est[h] = { coreMin: jobs.reduce((n, s) => n + Math.min(budget, s.jobs) * s.minutes, 0), makespan: Math.max(...plan.map(p => p.end)), budget };
}
console.log(JSON.stringify({ width: Object.fromEntries(SUITES.map(s => [s.name, s.jobs])), est }));
"""
    p = subprocess.run(["node", "--input-type=module", "-e", js, GATE], capture_output=True, text=True, check=True)
    return json.loads(p.stdout)


FACTS = node_facts()
WIDTH = FACTS["width"]


def style(ax, xgrid=True):
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(AXIS)
    ax.tick_params(axis="y", length=0)
    ax.tick_params(axis="x", length=0, labelsize=9)
    if xgrid:
        ax.grid(axis="x", color=GRID, linewidth=1, linestyle="-")
    ax.set_axisbelow(True)


def title(fig, t, sub, y=0.975):
    fig.text(0.012, y, t, ha="left", va="top", fontsize=13, fontweight="semibold", color=INK)
    fig.text(0.012, y - 0.055, sub, ha="left", va="top", fontsize=9.5, color=INK2)


def bar(ax, x0, x1, y, h, color, rounded=True):
    """a horizontal bar, square at x0, a 4px rounded end at x1 (when it is wide enough)"""
    ax.add_patch(Rectangle((x0, y - h / 2), x1 - x0, h, color=color, linewidth=0, zorder=3))
    if not rounded:
        return
    r_dev = 4 * DPI / 96
    (ax0, ay0), (ax1, ay1) = ax.transData.transform([(0, 0), (1, 1)])
    rx = min(r_dev / abs(ax1 - ax0), (x1 - x0) / 2)
    ry = r_dev / abs(ay1 - ay0)
    if rx <= 0:
        return
    ax.add_patch(Rectangle((x1 - rx, y - h / 2), rx, h, color=SURF, linewidth=0, zorder=3.1))
    ax.add_patch(FancyBboxPatch((x1 - 2 * rx, y - h / 2), 2 * rx, h, boxstyle=f"round,pad=0,rounding_size={rx}",
                                mutation_aspect=ry / rx, color=color, linewidth=0, zorder=3.2))


def mmss(sec):
    m, s = divmod(round(sec), 60)
    return f"{m} min {s:02d} s"


def host_ms(r, h):
    return next(x["ms"] for x in r["hosts"] if x["host"] == h) / 1000


# ------------------------------------------------------------------ 1. wall time of a full check, old against new
def fig_wall_times():
    rows = [
        ("Old scripts on main's tree (618c13f)", "gates.sh on uu, then bling's suite: two commands", None),
        ("tools/gate, uu quiet", "12 CPUs, one thread per core (run …68dd)", QUIET),
        ("tools/gate, uu load 24", "a 6-core slot, phase 3's gates.sh beside it (…f545)", LOAD24),
        ("tools/gate, uu load about 30", "whole cores per job; one failing verdict (…be73)", LOAD30),
        ("tools/gate, the merged tree, load 20 to 27", "whole cores per job; PR #15's evidence (…df98)", MERGED),
    ]
    fig, ax = plt.subplots(figsize=(10.5, 5.2), dpi=DPI)
    fig.subplots_adjust(left=0.30, right=0.97, top=0.80, bottom=0.12)
    h = 0.30
    for i, (name, sub, rid) in enumerate(rows):
        y = len(rows) - 1 - i
        if rid is None:
            uu, bl = OLD["uu"] / 60, OLD["bling"] / 60
            bar(ax, 0, uu, y + 0.17, h, S1)
            bar(ax, uu, uu + bl, y - 0.17, h, S2)
            ax.text(uu + 0.15, y + 0.17, mmss(OLD["uu"]), va="center", fontsize=9, color=INK, fontweight="semibold")
            ax.text(uu + bl + 0.15, y - 0.17, f"+ {mmss(OLD['bling'])} = {mmss(OLD['uu'] + OLD['bling'])}",
                    va="center", fontsize=8.5, color=INK2)
        else:
            r = run(rid)
            uu, bl = host_ms(r, "uu") / 60, host_ms(r, "bling") / 60
            bar(ax, 0, uu, y + 0.17, h, S1)
            bar(ax, 0, bl, y - 0.17, h, S2)
            ax.text(uu + 0.15, y + 0.17, mmss(r["ms"] / 1000), va="center", fontsize=9, color=INK, fontweight="semibold")
            ax.text(bl + 0.15, y - 0.17, mmss(host_ms(r, "bling")), va="center", fontsize=8.5, color=INK2)
        ax.text(-0.012, y + 0.12, name, transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=9.5, color=INK)
        ax.text(-0.012, y - 0.20, sub, transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=8, color=INK2)
    bound = FACTS["est"]["uu"]["coreMin"] / 12
    for x, lab, ha in ((TARGET, f"the design's goal: {TARGET:.0f} min ", "right"), (bound, f" declared work ÷ 12 cores: {bound:.1f} min", "left")):
        ax.axvline(x, color=INK2, linewidth=1, zorder=2)
        ax.text(x, len(rows) - 0.45, lab, ha=ha, va="bottom", fontsize=8, color=INK2)
    ax.set_ylim(-0.6, len(rows) - 0.25)
    ax.set_xlim(0, 23)
    ax.set_yticks([])
    ax.set_xlabel("minutes of wall time")
    style(ax)
    title(fig, "A full check: the old scripts against tools/gate",
          "uu (x86-64) and bling (AArch64). The old scripts were two commands; the gate drives both hosts at once, so its wall time is uu's.")
    fig.legend(handles=[Patch(color=S1, label="uu"), Patch(color=S2, label="bling")], loc="upper right",
               bbox_to_anchor=(0.97, 0.90), ncol=2, frameon=False, fontsize=9)
    fig.savefig(os.path.join(OUT, "ctk-gate-wall-times.png"))
    plt.close(fig)


# ------------------------------------------------------------------ 2. the merged tree's run, job by job
KIND = {"test": (S1, "npm test"), "spec": (S2, "spec suites"), "corpus": (S3, "C corpora"), "bench": (S4, "bench check")}


def kind(suite):
    return suite.split("/")[0]


def fig_merged_run():
    r = run(MERGED)
    st = job_starts(r)
    jobs = {h: sorted([j for j in r["jobs"] if j["host"] == h], key=lambda j: (st[(h, j["suite"])], j["suite"])) for h in ("uu", "bling")}
    fig = plt.figure(figsize=(10.5, 9.6), dpi=DPI)
    gs = fig.add_gridspec(3, 1, height_ratios=[1.3, 22, 4], hspace=0.16, left=0.25, right=0.97, top=0.86, bottom=0.06)
    occ, axu, axb = fig.add_subplot(gs[0]), fig.add_subplot(gs[1]), fig.add_subplot(gs[2])
    xmax = r["ms"] / 60000 + 0.3
    for ax, h in ((axu, "uu"), (axb, "bling")):
        js = jobs[h]
        for i, j in enumerate(js):
            y = len(js) - 1 - i
            s0 = st[(h, j["suite"])] / 60
            bar(ax, s0, s0 + j["ms"] / 60000, y, 0.62, KIND[kind(j["suite"])][0])
            ax.text(-0.008, y, f"{j['suite']}  ·  {WIDTH[j['suite']]}", transform=ax.get_yaxis_transform(),
                    ha="right", va="center", fontsize=8, color=INK)
        ax.set_ylim(-0.7, len(js) - 0.3)
        ax.set_xlim(0, xmax)
        ax.set_yticks([])
        style(ax)
        ax.text(0.0, len(js) - 0.1, f"{h}: {len(js)} jobs, {host_ms(r, h) / 60:.1f} min", fontsize=9, color=INK2, va="bottom")
    axb.set_xlabel("minutes since the run started")
    axu.tick_params(axis="x", labelbottom=False)
    # cores held on uu: each job's declared width, from its start to its end, sampled every 3 s (a job's successor
    # starts within a second of its end: unsampled, those gaps draw as spikes)
    spans = [(st[("uu", j["suite"])], st[("uu", j["suite"])] + j["ms"] / 1000, WIDTH[j["suite"]]) for j in jobs["uu"]]
    xs = [t / 60 for t in range(0, int(r["ms"] / 1000) + 3, 3)]
    ys = [sum(w for a, b, w in spans if a <= x * 60 < b) for x in xs]
    occ.fill_between(xs, ys, step="post", color=S1, alpha=0.25, linewidth=0)
    occ.step(xs, ys, where="post", color=S1, linewidth=1.5)
    occ.axhline(12, color=INK2, linewidth=1)
    occ.set_xlim(0, xmax)
    occ.set_ylim(0, 14)
    occ.set_yticks([0, 12])
    occ.tick_params(axis="y", labelsize=8)
    occ.set_xticks([])
    for s in ("top", "right", "bottom"):
        occ.spines[s].set_visible(False)
    occ.spines["left"].set_color(AXIS)
    occ.text(-0.008, 6, "uu cores held (of 12)", transform=occ.get_yaxis_transform(), ha="right", va="center", fontsize=8, color=INK2)
    title(fig, "PR #15's full run on the merged tree, job by job (run …df98)",
          "Each bar is one job; the number after its name is its width in cores. Longest first, then backfilled (EASY). 14 min 40 s.",
          y=0.985)
    fig.legend(handles=[Patch(color=c, label=l) for c, l in KIND.values()], loc="upper left", bbox_to_anchor=(0.005, 0.915),
               ncol=4, frameon=False, fontsize=9)
    fig.savefig(os.path.join(OUT, "ctk-gate-merged-run.png"))
    plt.close(fig)


# ------------------------------------------------------------------ 3. work against wall time on uu
def fig_bound_vs_wall():
    est = FACTS["est"]["uu"]
    rows = [("the suites' declared minutes", "estimates in suites.ts", est["coreMin"], est["coreMin"] / 12, est["makespan"], "simulated")]
    for rid, name, sub in ((QUIET, "uu quiet", "…68dd, one thread per core"), (LOAD24, "uu load 24", "…f545, a 6-core slot"),
                           (LOAD30, "uu load about 30", "…be73, whole cores"), (MERGED, "uu load 20 to 27", "…df98, whole cores, merged tree")):
        r = run(rid)
        cm = sum(min(12, WIDTH[j["suite"]]) * j["ms"] / 60000 for j in r["jobs"] if j["host"] == "uu")
        rows.append((name, sub, cm, cm / 12, host_ms(r, "uu") / 60, "measured"))
    fig, ax = plt.subplots(figsize=(10.5, 4.6), dpi=DPI)
    fig.subplots_adjust(left=0.27, right=0.97, top=0.76, bottom=0.14)
    for i, (name, sub, cm, lo, wall, what) in enumerate(rows):
        y = len(rows) - 1 - i
        ax.plot([lo, wall], [y, y], color=AXIS, linewidth=2, zorder=2)
        ax.scatter([lo], [y], s=70, color=S1, edgecolors=SURF, linewidths=2, zorder=4)
        ax.scatter([wall], [y], s=70, color=S2, edgecolors=SURF, linewidths=2, zorder=4, marker="D" if what == "simulated" else "o")
        ax.text(wall + 0.15, y, f"{lo:.2f} → {wall:.2f} {'simulated' if what == 'simulated' else 'wall'}", va="center", fontsize=8.5, color=INK)
        ax.text(wall + 0.15, y - 0.28, f"({cm:.1f} width-minutes)", va="center", fontsize=8, color=INK2)
        ax.text(-0.012, y + 0.13, name, transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=9.5, color=INK)
        ax.text(-0.012, y - 0.20, sub, transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=8, color=INK2)
    ax.axvline(TARGET, color=INK2, linewidth=1, zorder=1)
    ax.text(TARGET, len(rows) - 0.45, f"the design's goal: {TARGET:.0f} min", ha="center", va="bottom", fontsize=8, color=INK2)
    ax.set_xlim(5, 17.5)
    ax.set_ylim(-0.6, len(rows) - 0.3)
    ax.set_yticks([])
    ax.set_xlabel("minutes on uu")
    style(ax)
    title(fig, "uu's wall time follows its work, not the packing",
          "Each job's wall time × its declared width, summed, ÷ the budget of 12: no schedule can beat that. Every run ends within 0.9 min of it.")
    fig.legend(handles=[Line2D([], [], marker="o", color=S1, linestyle="", markersize=8, label="work ÷ 12 (the bound)"),
                        Line2D([], [], marker="o", color=S2, linestyle="", markersize=8, label="uu's wall time (◆ simulated)")],
               loc="upper right", bbox_to_anchor=(0.97, 0.86), ncol=2, frameon=False, fontsize=9)
    fig.savefig(os.path.join(OUT, "ctk-gate-bound-vs-wall.png"))
    plt.close(fig)


# ------------------------------------------------------------------ 4. the real-world ladder as data
LADDER_ORDER = ["coremark", "embench", "cjson", "zlib", "sqlite", "lua", "quickjs"]   # the ladder's rungs (CTK-011)
ENGINES = [("interp", S1), ("native", S2), ("rv32emu", S3), ("ref", S4)]


def fig_ladder():
    r = run(LADDER)
    rec = {x["key"]: x for x in r["records"]}
    mins = {j["suite"].split("/")[1]: j["ms"] / 60000 for j in r["jobs"]}
    total = sum(x["passed"] for x in r["records"])
    fig, (axl, axr) = plt.subplots(1, 2, figsize=(10.5, 4.8), dpi=DPI, gridspec_kw={"width_ratios": [1.6, 1], "wspace": 0.08})
    fig.subplots_adjust(left=0.10, right=0.97, top=0.78, bottom=0.13)
    gap = 0.12
    for i, p in enumerate(LADDER_ORDER):
        y = len(LADDER_ORDER) - 1 - i
        x = 0.0
        for k, (e, c) in enumerate(ENGINES):
            n = rec[f"realworld/{p}/{e}"]["passed"]
            bar(axl, x, x + n - (gap if k < 3 else 0), y, 0.6, c, rounded=(k == 3))
            x += n
        axl.text(x + 0.8, y, str(int(x)), va="center", fontsize=9, color=INK)
        axl.text(-0.01, y, p, transform=axl.get_yaxis_transform(), ha="right", va="center", fontsize=9.5, color=INK)
        bar(axr, 0, mins[p], y, 0.6, NEUTRAL)
        axr.text(mins[p] + 0.5, y, f"{mins[p]:.1f}", va="center", fontsize=9, color=INK)
    for ax in (axl, axr):
        ax.set_yticks([])
        ax.set_ylim(-0.6, len(LADDER_ORDER) - 0.4)
        style(ax)
    axl.set_xlim(0, 98)
    axr.set_xlim(0, 39)
    axl.set_xlabel("passing runs, by engine (the four records of a project)")
    axr.set_xlabel("the project's job, minutes on uu (4 cores)")
    title(fig, f"The real-world ladder as data: {len(r['records'])} records, {total} passing runs",
          f"One suite per project, opt-in (--with realworld). Run …bf23 on uu beside other agents' gates: {mmss(r['ms'] / 1000)}.")
    fig.legend(handles=[Patch(color=c, label=e) for e, c in ENGINES], loc="upper left", bbox_to_anchor=(0.10, 0.87),
               ncol=4, frameon=False, fontsize=9)
    fig.savefig(os.path.join(OUT, "ctk-gate-realworld-ladder.png"))
    plt.close(fig)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    fig_wall_times()
    fig_merged_run()
    fig_bound_vs_wall()
    fig_ladder()
    print(json.dumps(FACTS["est"]))
