"""Summarize the recorded Gate jobs. This reads text only and runs no compiler."""
from collections import defaultdict
from pathlib import Path
import json
import sys

def results(paths):
    for path in paths:
        host = None
        for line in path.read_text().splitlines():
            line = line.partition("| ")[2] if line.startswith("    | ") else line
            if not line.startswith("{"):
                continue
            row = json.loads(line)
            if "arch" in row:
                host = row["arch"]
            if "executed" in row:
                yield host or "local", row


def render(paths):
    observations = defaultdict(dict)
    for host, row in results(paths):
        name = row.pop("name")
        route = row.pop("route")
        observations[name][host + "/" + route] = row
    if not observations:
        raise ValueError("no recorded Scheme program results")
    groups = sorted({key for rows in observations.values() for key in rows})
    print("The recorded runs include " + ", ".join(f"`{s}`" for s in groups) + ".")
    print("Identical observations are grouped. Peak is in bytes. Changes count root slots rewritten to a different word.\n")
    print("| Case | Runs | Result | Collections | Changes | Peak | Static saves / reloads | Dynamic saves / reloads | Dynamic zeros | Transfers |")
    print("|---|---|---|---:|---:|---:|---:|---:|---:|---|")
    for name, by_run in observations.items():
        variants = defaultdict(list)
        for key, row in by_run.items():
            variants[json.dumps(row, sort_keys=True)].append(key)
        for data, runs in variants.items():
            row = json.loads(data)
            coverage = "all" if sorted(runs) == groups else ", ".join(sorted(runs))
            edges = ", ".join(f"{kind} {count}" for kind, count in row["edges"].items() if count)
            emitted, executed = row["emitted"], row["executed"]
            cells = [name, coverage, row["value"], row["collections"], row["moved"], row["peak"],
                     f"{emitted['save']} / {emitted['reload']}", f"{executed['save']} / {executed['reload']}",
                     executed["zero"], edges or "—"]
            print("| " + " | ".join(map(str, cells)) + " |")


if __name__ == "__main__":
    render([Path(arg) for arg in sys.argv[1:]])
