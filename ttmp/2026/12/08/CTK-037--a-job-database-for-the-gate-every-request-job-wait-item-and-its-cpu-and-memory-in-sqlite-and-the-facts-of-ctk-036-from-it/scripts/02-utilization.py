#!/usr/bin/env python3
"""02-utilization.py — the cores given against the CPU used, from the live record (CTK-037 §9.6).

    npm run gate -- db pull gate.db
    python3 -I 02-utilization.py gate.db [SINCE_ISO]     (default: since the first sampled job)

Units. A slot is what the scheduler gives: on uu a core with its SMT sibling (2 hardware threads), on bling one CPU.
`threads given` = slots × threads per slot. CPU used is the job's process tree's CPU time over its run (hardware
threads kept busy on average); `use` = used / threads given. The host figures are /proc/stat's busy threads over the
gate's CPUs (24 on uu, 4 on bling) in 10-s samples.
"""
import sqlite3
import sys
from collections import defaultdict
from datetime import datetime, timezone

db = sqlite3.connect(sys.argv[1])
TPS = {'uu': 2, 'bling': 1}  # hardware threads per slot
first = db.execute("SELECT min(started_at) FROM jobs WHERE cpu_ms IS NOT NULL").fetchone()[0]
since = int(datetime.fromisoformat(sys.argv[2]).timestamp() * 1000) if len(sys.argv) > 2 else first
MIN = 60000.0


def table(cols, rows):
    out = ['| ' + ' | '.join(cols) + ' |', '|' + '|'.join('---' for _ in cols) + '|']
    for r in rows:
        out.append('| ' + ' | '.join('' if v is None else (f'{v:.2f}' if isinstance(v, float) else str(v)) for v in r) + ' |')
    return '\n'.join(out)


jobs = db.execute("""SELECT id, family, host, given, started_at, ended_at, cpu_ms, peak_rss_kb, peak_procs, run_ms, own_ms
                     FROM job_times WHERE started_at >= ? AND ended_at IS NOT NULL AND run_ms > 0""", (since,)).fetchall()
sampled = [j for j in jobs if j[6] is not None]
print(f"# Cores given against CPU used\n\nSince {datetime.fromtimestamp(since / 1000, timezone.utc):%Y-%m-%d %H:%M} UTC: "
      f"{len(jobs)} jobs ended, {len(sampled)} with CPU samples (a job shorter than about a second has none).\n")

# ---------------------------------------------------------------- per host
print("## By host\n")
rows = []
for h in ('uu', 'bling'):
    hj = [j for j in sampled if j[2] == h]
    if not hj:
        continue
    given_thread_min = sum(j[9] * j[3] * TPS[h] for j in hj) / MIN
    used_min = sum(j[6] for j in hj) / MIN
    rows.append((h, len(hj), round(sum(j[9] for j in hj) / MIN, 1), round(sum(j[9] * j[3] for j in hj) / MIN, 1), round(given_thread_min, 1), round(used_min, 1), f"{100 * used_min / given_thread_min:.0f} %"))
print(table(['host', 'jobs', 'run min', 'slot-min given', 'thread-min given', 'CPU-min used', 'used / given threads'], rows))
print()

# ---------------------------------------------------------------- per family
print("## By family (sampled jobs)\n")
fam = defaultdict(list)
for j in sampled:
    fam[(j[1], j[2])].append(j)
rows = []
for (f, h), js in sorted(fam.items(), key=lambda kv: -sum(j[9] * j[3] for j in kv[1])):
    run = sum(j[9] for j in js)
    used = sum(j[6] for j in js)
    g = js[0][3]
    rows.append((f, h, len(js), g, g * TPS[h], round(run / MIN, 1), round(used / run, 2), f"{100 * used / (run * g * TPS[h]):.0f} %",
                 round(max(j[7] or 0 for j in js) / 1024), max(j[8] or 0 for j in js)))
print(table(['family', 'host', 'jobs', 'slots', 'threads', 'run min', 'threads used (mean)', 'use', 'peak MiB', 'peak procs'], rows))
print()

# ---------------------------------------------------------------- the host's CPUs: given against busy
print("## The hosts' gate CPUs: slots given against threads busy (/proc/stat), by 10 minutes\n")
rows = db.execute("""SELECT (at / 600000) * 600000 AS t, host, round(avg(allotted), 1), max(slots), round(avg(busy_gate), 1), max(gate_cpus),
                            round(avg(busy - busy_gate), 1), round(avg(load1), 1), count(*)
                     FROM host_samples WHERE at >= ? AND busy IS NOT NULL GROUP BY t, host ORDER BY t, host""", (since,)).fetchall()
out = []
for t, h, given, slots, busy, threads, outside, load, n in rows:
    out.append((datetime.fromtimestamp(t / 1000, timezone.utc).strftime('%H:%M'), h, given, slots,
                f"{100 * given / slots:.0f} %" if slots else None, busy, threads, f"{100 * busy / threads:.0f} %" if threads else None, outside, load, n))
print(table(['UTC', 'host', 'slots given', 'slots', 'given', 'threads busy', 'threads', 'busy', 'busy outside the gate', 'load1', 'samples'], out))
print()

# ---------------------------------------------------------------- the jobs' CPU against the host's: what no job accounts for
print("## What the jobs account for of the gate CPUs' busy time\n")
hs = db.execute("SELECT host, at, busy_gate FROM host_samples WHERE at >= ? AND busy IS NOT NULL ORDER BY host, at", (since,)).fetchall()
samples = defaultdict(list)
for j, at, cpu in db.execute("SELECT s.job, s.at, s.cpu_ms FROM job_samples s JOIN jobs j ON j.server = s.server AND j.id = s.job WHERE j.started_at >= ? ORDER BY s.job, s.at", (since,)):
    samples[j].append((at, cpu))
host_of = {j[0]: j[2] for j in jobs}
rows = []
for h in ('uu', 'bling'):
    pts = [(at, b) for hh, at, b in hs if hh == h]
    host_busy = sum(b * 10 for _, b in pts) / 60  # thread-minutes over the samples' 10-s intervals
    if not pts:
        continue
    lo, hi = pts[0][0] - 10_000, pts[-1][0]
    jobs_cpu = 0.0
    for jid, ss in samples.items():
        if host_of.get(jid) != h:
            continue
        prev = None
        for at, cpu in ss:
            if prev and lo <= at <= hi:
                jobs_cpu += cpu - prev
            prev = cpu
    rows.append((h, round(host_busy, 1), round(jobs_cpu / MIN, 1), f"{100 * jobs_cpu / MIN / host_busy:.0f} %" if host_busy else None))
print(table(['host', "gate CPUs' busy thread-min", "jobs' sampled CPU-min", 'accounted'], rows))
