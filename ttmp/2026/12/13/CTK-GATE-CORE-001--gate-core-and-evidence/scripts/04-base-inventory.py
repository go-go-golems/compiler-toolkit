#!/usr/bin/env python3
"""From the compiler-toolkit root, print the PR-base inventory as Markdown."""
import subprocess


def git(*args, data=None):
    return subprocess.check_output(["git", *args], input=data)


def patches(history):
    diff = git("log", "--no-merges", "--no-ext-diff", "-p", history)
    return dict(line.split() for line in git("patch-id", "--stable", data=diff).decode().splitlines())


base = "16fc40f"
main = "f5dfe78"
other = patches(f"{base}..{main}")
matches = {sha: other[pid] for pid, sha in patches(f"{main}..{base}").items() if pid in other}
entries = git("cherry", "-v", main, base).decode().splitlines()
assert len(entries) == 48 and len(matches) == 19, (len(entries), len(matches))
print("| Original | Patch on main | Commit subject |")
print("|---|---|---|")
for line in entries:
    mark, sha, subject = line.split(" ", 2)
    assert (mark == "-") == (sha in matches)
    ref = matches.get(sha, "")[:7] or "See group below"
    print("| `" + sha[:7] + "` | " + ref + " | " + subject.replace("|", "\\|") + " |")
