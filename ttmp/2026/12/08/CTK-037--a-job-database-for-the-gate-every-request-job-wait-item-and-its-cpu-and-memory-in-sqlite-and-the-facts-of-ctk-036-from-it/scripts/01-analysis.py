#!/usr/bin/env python3
"""01-analysis.py — the numbers of CTK-037 §9 from a job database (tools/gate/src/db.ts).

    python3 -I 01-analysis.py GATE.DB [SERVER]       (SERVER default: the server with the most jobs)

The database comes from `node tools/gate/src/db.ts import --db GATE.DB --state STATE --jobs JOBS` over the copy of
gated's state taken on uu on 2026-12-08 (~/ctk-uu/gate-history/20261208T2123Z), or from `npm run gate -- db pull`.
It prints Markdown: each section names the question, then the table. Nothing here is estimated: every figure is a
query over recorded times, cores and item lines.
"""
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

db = sqlite3.connect(sys.argv[1])
server = sys.argv[2] if len(sys.argv) > 2 else db.execute("SELECT server FROM jobs GROUP BY server ORDER BY count(*) DESC LIMIT 1").fetchone()[0]
MIN = 60000.0


def utc(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime('%H:%M:%S') if ms else '-'


def table(cols, rows):
    out = ['| ' + ' | '.join(cols) + ' |', '|' + '|'.join('---' for _ in cols) + '|']
    for r in rows:
        out.append('| ' + ' | '.join('' if v is None else (f'{v:.1f}' if isinstance(v, float) else str(v)) for v in r) + ' |')
    return '\n'.join(out)


def q(sql, *a):
    return db.execute(sql, a).fetchall()


jobs = q("""SELECT id, host, queued_at, started_at, ended_at, given, last_block_kind, last_block_why, family, needs,
                   created_for, own_ms, est_ms, run_ms, wait_ms, items
            FROM job_times WHERE server = ? AND started_at IS NOT NULL AND ended_at IS NOT NULL""", server)
J = {j[0]: j for j in jobs}
CAP = {'uu': 12, 'bling': 4}
span = (min(j[2] for j in jobs), max(j[4] for j in jobs))
print(f"# Job database analysis: server {server}\n")
print(f"{len(jobs)} jobs that ran, from {datetime.fromtimestamp(span[0] / 1000, timezone.utc):%Y-%m-%d %H:%M} to "
      f"{datetime.fromtimestamp(span[1] / 1000, timezone.utc):%Y-%m-%d %H:%M} UTC.\n")


def others_given(host, a, b, me):
    """core-minutes of the host's other jobs between a and b"""
    return sum(max(0, min(j[4], b) - max(j[3], a)) * j[5] for j in jobs if j[1] == host and j[0] != me) / MIN


# ---------------------------------------------------------------- 1. the timed runs (CTK-036 §6–7)
print("## 1. The timed runs of 2026-12-08 (CTK-036 §6.3, §6.4, §7)\n")
timed = [j for j in jobs if j[9] and '"timing"' in j[9]]
rows = []
for j in timed:
    dur = (j[4] - j[3]) / MIN
    other = others_given(j[1], j[3], j[4], j[0])
    rows.append((j[0], j[10], utc(j[3]), utc(j[4]), round(dur, 2), round(other, 1), round(CAP[j[1]] * dur, 1), round(100 * other / (CAP[j[1]] * dur), 1) if dur else None))
print(table(['job', 'request', 'started', 'ended', 'min', "other jobs' core-min", 'gate core-min', 'used %'], rows))
idle = sum(r[6] - r[5] for r in rows if r[4] > 5)
print(f"\nGate core-minutes not given to any job while the four long timed jobs ran: **{idle:.0f}**.\n")
for rid in ('r1379', 'r1381', 'r1454'):
    r = q("SELECT submitted_at, finished_at, state, verdict FROM requests WHERE server = ? AND id = ?", server, rid)
    if r:
        s, f, st, v = r[0]
        print(f"- {rid}: submitted {utc(s)}, ended {utc(f)}, {(f - s) / MIN:.1f} min, {st}, verdict {v}")
r1, r2 = q("SELECT submitted_at FROM requests WHERE server = ? AND id = 'r1379'", server), q("SELECT finished_at FROM requests WHERE server = ? AND id = 'r1454'", server)
if r1 and r2:
    print(f"- from the first submission to both numbers: {(r2[0][0] - r1[0][0]) / MIN:.1f} min")
print()

# ---------------------------------------------------------------- 2. what waited for timed runs
print("## 2. Jobs that waited for a timed run (the memory-heavy rule, CTK-036 F8)\n")
qw = [j for j in jobs if j[6] == 'quiet']
rows = [(j[0], j[8], j[10], round(j[14] / MIN, 1), round(j[13] / MIN, 1), (j[7] or '')[:60]) for j in sorted(qw, key=lambda j: -j[14])]
print(table(['job', 'family', 'request', 'waited min', 'ran min', 'why'], rows))
print(f"\n{len(qw)} jobs, {sum(j[14] for j in qw) / MIN:.0f} queue-minutes, for {sum(j[13] for j in qw) / MIN:.0f} minutes of running.\n")
# the requests whose last job was one of them
for j in qw:
    r = q("SELECT id, submitted_at, finished_at FROM requests WHERE server = ? AND id = ?", server, j[10])
    others = [x for x in jobs if x[10] == j[10] and x[0] != j[0]]
    if r and others and r[0][2]:
        last_other = max(x[4] for x in others)
        if j[4] > last_other:
            print(f"- {j[10]} ({j[8]} last): its other jobs had ended at {utc(last_other)}; it ended at {utc(r[0][2])}: "
                  f"the rule delayed its verdict {(r[0][2] - last_other) / MIN:.1f} min")
print()

# ---------------------------------------------------------------- 3. the queue: was uu full while jobs waited?
print("## 3. While jobs waited for uu, how many of its cores were given out?\n")
M = 60000
by = Counter()
minutes = 0
free_core_min = 0
waiting_cores = Counter()
for t in range(span[0] - span[0] % M, span[1], M):
    q_ = [j for j in jobs if j[1] == 'uu' and j[2] <= t < j[3]]
    if not q_:
        continue
    minutes += 1
    g = sum(j[5] for j in jobs if j[1] == 'uu' and j[3] <= t < j[4])
    tm = any(j[9] and '"timing"' in j[9] and j[3] <= t < j[4] for j in jobs if j[1] == 'uu')
    by[(min(g, 12), tm)] += 1
    free_core_min += max(0, 12 - g)
    waiting_cores[min(j[5] for j in q_)] += 1
rows = [(g, 'yes' if tm else '', n) for (g, tm), n in sorted(by.items())]
print(table(['cores given', 'a timed run held uu', 'minutes'], rows))
print(f"\n{minutes} minutes had jobs queued for uu; in them, {free_core_min} core-minutes were not given to any job "
      f"({100 * free_core_min / (12 * minutes):.1f} % of uu's gate cores). The smallest waiting job needed: "
      + ', '.join(f"{c} cores in {n} minutes" for c, n in sorted(waiting_cores.items())) + ".\n")

# queue time against run time, per host
rows = []
for h in ('uu', 'bling'):
    hj = [j for j in jobs if j[1] == h]
    rows.append((h, len(hj), round(sum(j[14] for j in hj) / MIN), round(sum(j[13] for j in hj) / MIN), round(sum(j[13] * j[5] for j in hj) / MIN)))
print(table(['host', 'jobs', 'queue min', 'run min', 'given core-min'], rows))
print()

# ---------------------------------------------------------------- 4. parallelism inside jobs: item time over own time
print("## 4. Inside a job: how much of its run its items account for (a proxy for the cores it used)\n")
print("`items/own` is the sum of the job's item times (`items.ms`) over its own run time (`own_ms`): about 1 means one "
      "item at a time all along; about `given` means its cores were kept busy. Only families whose runners time their "
      "items; item times are the runner's, not CPU.\n")
item_ms = dict(q("SELECT job, sum(ms) FROM items WHERE server = ? GROUP BY job", server))
fam = defaultdict(list)
for j in jobs:
    if j[11] and j[11] > 5000 and item_ms.get(j[0]):
        fam[(j[8], j[1], j[5])].append((item_ms[j[0]] / j[11], j[13]))
rows = []
for (f, h, g), xs in sorted(fam.items(), key=lambda kv: -sum(x[1] for x in kv[1]))[:20]:
    rows.append((f, h, g, len(xs), round(sum(x[1] for x in xs) / MIN), round(sum(x[0] for x in xs) / len(xs), 2)))
print(table(['family', 'host', 'given', 'jobs', 'run min', 'items/own (mean)'], rows))
print()

# ---------------------------------------------------------------- 5. preparation
print("## 5. Preparing a job: its run minus its own work (tree, node_modules, the enforcement copy)\n")
rows = q("""SELECT family, host, count(*), round(sum(prep_ms) / 60000.0, 1), round(sum(run_ms) / 60000.0, 1),
                   round(100.0 * sum(prep_ms) / sum(run_ms), 1), round(avg(prep_ms) / 1000.0, 1)
            FROM job_times WHERE server = ? AND prep_ms IS NOT NULL AND run_ms > 0
            GROUP BY family, host ORDER BY sum(prep_ms) DESC LIMIT 12""", server)
print(table(['family', 'host', 'jobs', 'prep min', 'run min', 'prep %', 'mean prep s'], rows))
tot = q("SELECT round(sum(prep_ms) / 60000.0), round(sum(run_ms) / 60000.0) FROM job_times WHERE server = ? AND prep_ms IS NOT NULL", server)[0]
print(f"\nIn all: {tot[0]} of {tot[1]} job-minutes ({100 * tot[0] / tot[1]:.1f} %) were preparation.\n")

# ---------------------------------------------------------------- 6. estimates
print("## 6. The scheduler's estimates against the runs (CTK-036 F4, for every family)\n")
rows = q("""SELECT family, host, count(*), round(avg(est_ms) / 1000.0, 1), round(avg(run_ms) / 1000.0, 1),
                   round(avg(CAST(run_ms AS REAL) / est_ms), 2), round(min(CAST(run_ms AS REAL) / est_ms), 2), round(max(CAST(run_ms AS REAL) / est_ms), 2)
            FROM job_times WHERE server = ? AND est_ms > 0 AND run_ms > 0 GROUP BY family, host HAVING count(*) >= 5
            ORDER BY abs(ln(avg(CAST(run_ms AS REAL) / est_ms))) * sum(run_ms) DESC LIMIT 15""", server)
print(table(['family', 'host', 'jobs', 'est s', 'run s', 'run/est mean', 'min', 'max'], rows))
print()

# ---------------------------------------------------------------- 7. requests: waiting or running at the end?
print("## 7. Requests: when the last job ended, had it been waiting or running?\n")
rows = []
for ev in ('test', 'checkpoint', 'pr'):
    rs = q("SELECT id, submitted_at, finished_at FROM requests WHERE server = ? AND event = ? AND state = 'done' AND finished_at IS NOT NULL", server, ev)
    lw = lr = took = 0.0
    n = 0
    for rid, s, f in rs:
        mine = [J[x[0]] for x in q("SELECT job FROM job_requests WHERE server = ? AND request = ?", server, rid) if x[0] in J]
        if not mine:
            continue
        last = max(mine, key=lambda j: j[4])
        lw += last[14]
        lr += last[13]
        took += f - s
        n += 1
    if n:
        rows.append((ev, n, round(took / n / MIN, 1), round(lw / n / MIN, 1), round(lr / n / MIN, 1)))
print(table(['event', 'requests', 'mean took min', "its last job's mean wait", "its last job's mean run"], rows))
