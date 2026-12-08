#!/usr/bin/env python3
# 01-timeline-from-snapshot.py — CTK-036: the jobs of some gate requests, read from gated's state snapshot (read-only).
#
#   ssh manuel@uu.local python3 - SNAPSHOT r1379 r1407 … < 01-timeline-from-snapshot.py
#   e.g. … - /home/manuel/ctk-uu/gated/state/scheduler.json r1379 r1381 r1407 r1421 r1454
#
# Prints, per request: its submission and end; per job it created or attached to: family, cores, needs, memoryHeavy,
# queued/started/ended (UTC), how long it waited and ran, its attempt and timeout, its last `blocked` reason. Then the
# scheduler's history entry for bench/timed and the scheduler log lines that name the requests or their jobs.
# Writes nothing.
import json
import sys
from datetime import datetime, timezone

path, wanted = sys.argv[1], sys.argv[2:]
snap = json.load(open(path))
s = snap["scheduler"]


def unmap(x):
    # the snapshot stores Maps as {"$map": [[k, v], …]} or as [[k, v], …]
    if isinstance(x, dict) and "$map" in x:
        return dict(x["$map"])
    if isinstance(x, list):
        return dict(x)
    return x


reqs = unmap(s["requests"])
jobs = unmap(s["jobs"])


def t(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%H:%M:%S") if ms else "-"


def mins(a, b):
    return f"{(b - a) / 60000:.1f}" if a and b else "-"


print(f"snapshot saved {snap['savedAt']}")
for rid in wanted:
    r = reqs.get(rid)
    if not r:
        print(f"{rid}: not in the snapshot")
        continue
    spec = r["spec"]
    print(f"\n{rid} {spec['requester']} {spec['event']} {spec.get('task', '')}: submitted {t(r.get('submittedAt'))}, "
          f"first start {t(r.get('firstStartAt'))}, ended {t(r.get('endedAt'))}, state {r.get('state')}")
    mine = [j for j in jobs.values() if j.get("createdFor") == rid or any(d.get("request") == rid for d in j.get("dependents", []))]
    mine.sort(key=lambda j: j.get("queuedAt") or 0)
    for j in mine:
        print(f"  {j['id']:>6} {j['family']}{(' ' + j['variant']) if j.get('variant') else ''} @{j['arch']}: "
              f"{len(j['items'])} items, cores {j['cores']}, needs {','.join(j.get('needs', [])) or '-'}"
              f"{', memoryHeavy' if j.get('memoryHeavy') else ''}; queued {t(j.get('queuedAt'))}, started {t(j.get('startedAt'))}"
              f", ended {t(j.get('endedAt'))}; waited {mins(j.get('queuedAt'), j.get('startedAt'))} min, ran "
              f"{mins(j.get('startedAt'), j.get('endedAt'))} min; attempt {j.get('attempt')}, timeout "
              f"{j.get('timeoutMs', 0) / 60000:.0f} min, state {j.get('state')}, fixedMs {j.get('fixedMs')}, perItemMs {j.get('perItemMs')}"
              f"{', stop ' + j['stopReason'] if j.get('stopReason') else ''}"
              f"{'; last blocked: ' + j['blocked'] if j.get('blocked') else ''}")

hist = unmap(s["history"])
for k, v in hist.items():
    if k.startswith("bench/timed") or k.startswith("corpus/torture"):
        print(f"\nhistory {k}: {v}")

# every timed job the snapshot still holds: what the history of bench/timed was learned from
print("\nevery bench/timed job in the snapshot:")
for j in sorted((j for j in jobs.values() if j["family"] == "bench/timed"), key=lambda j: j.get("queuedAt") or 0):
    r = reqs.get(j["createdFor"], {})
    label = (r.get("spec", {}).get("task") or "")
    print(f"  {j['id']:>6} for {j['createdFor']} {label}: queued {t(j.get('queuedAt'))}, started {t(j.get('startedAt'))}, ended "
          f"{t(j.get('endedAt'))}, ran {mins(j.get('startedAt'), j.get('endedAt'))} min, attempt {j.get('attempt')}, "
          f"state {j.get('state')}{', stop ' + j['stopReason'] if j.get('stopReason') else ''}; params {json.dumps(j.get('params', {}).get('argv', ''))[-120:]}")

# how busy uu's 12 gate cores were while each timed job ran: the cores of every other job there (its width, else its
# cores), integrated over the timed job's run; a still-running job counts until the snapshot was saved
saved = datetime.fromisoformat(snap["savedAt"].replace("Z", "+00:00")).timestamp() * 1000
print("\nuu's 12 gate cores while each timed job ran (other jobs' cores x minutes):")
for tj in sorted((j for j in jobs.values() if j["family"] == "bench/timed" and j.get("startedAt")), key=lambda j: j["startedAt"]):
    a, b = tj["startedAt"], tj.get("endedAt") or saved
    used = 0.0
    for j in jobs.values():
        if j.get("host") != "uu" or j["id"] == tj["id"] or not j.get("startedAt"):
            continue
        js, je = j["startedAt"], j.get("endedAt") or saved
        o = max(0, min(b, je) - max(a, js))
        if o:
            used += o / 60000 * (j.get("width") if j.get("width") is not None else j["cores"])
    span = (b - a) / 60000
    print(f"  {tj['id']:>6} {t(a)}-{t(b)} ({span:.1f} min): other jobs used {used:.1f} of {12 * span:.1f} core-minutes "
          f"({100 * used / (12 * span):.0f} %); idle {12 * span - used:.1f}")

ids = set(wanted) | {j["id"] for j in jobs.values() if j.get("createdFor") in wanted}
print("\nscheduler log lines naming them:")
for e in s.get("log", []):
    if not isinstance(e, dict):
        continue
    if any(f"{i} " in e["text"] or e["text"].startswith(f"{i}") for i in ids):
        print(f"  {t(e['at'])} {e['kind']}: {e['text']}")
