#!/usr/bin/env python3
"""05-board-sound-compare.py GAME [FRAMES] [EVERY] [MODE] — the board's sound against the host's (GBRV-012 phase 8).

Runs the same seeded input as tools/gbrv.py compare on the board with `sound hash on` (core 0's unit, snd0.c, prints
"#SND frame hash cumulative-hash samples" every EVERY frames) and on the host's interpreter with --sound-hash (every
frame), and compares the hash of each printed frame's samples, the hash of all samples so far, and the sample count.
Run from the repository root with python3 -I, holding the board lease; needs build/host/gbrv-host and roms/.
"""
import json, os, subprocess, sys

sys.path.insert(0, os.path.join(os.getcwd(), 'tools'))  # -I leaves the script's directory out of sys.path
import gbrv  # noqa: E402

game = sys.argv[1]
frames = int(sys.argv[2]) if len(sys.argv) > 2 else 3000
every = int(sys.argv[3]) if len(sys.argv) > 3 else 100
mode = sys.argv[4] if len(sys.argv) > 4 else 'compiled'
keys, monkey = gbrv.START[game], '77:500'
host = subprocess.run(['build/host/gbrv-host', gbrv.ROMS[game], '--frames', str(frames), '--keys', keys, '--monkey', monkey,
                       '--hash-every', '0', '--sound-hash'], capture_output=True, text=True, check=True)
want = {}
for line in host.stdout.splitlines():
    if line.startswith('{"sframe"'):
        r = json.loads(line)
        want[r['sframe']] = (r['shash'], r['scum'], r['n'])
s = gbrv.open_port()
gbrv.command(s, f'game {game}', echo=False)
gbrv.command(s, f'mode {mode}', echo=False)
gbrv.command(s, 'sound hash on', echo=False)
lines = gbrv.command(s, f'run {frames} {keys} {monkey} {every}', timeout=600, echo=False)
gbrv.command(s, 'sound hash off', echo=False)
got = {}
for line in lines:
    if line.startswith('#SND '):
        _, f, h, c, n = line.split()
        got[int(f)] = (h, c, int(n))
frames_cmp = sorted(got)
bad = [f for f in frames_cmp if want.get(f) != got[f]]
print(f'{game} {mode} sound: {len(frames_cmp)} frames compared (of {frames // every} printed), {len(bad)} differ'
      + (f' (first at frame {bad[0]}: board {got[bad[0]]} host {want.get(bad[0])})' if bad else ''))
sys.exit(1 if bad or not frames_cmp else 0)
