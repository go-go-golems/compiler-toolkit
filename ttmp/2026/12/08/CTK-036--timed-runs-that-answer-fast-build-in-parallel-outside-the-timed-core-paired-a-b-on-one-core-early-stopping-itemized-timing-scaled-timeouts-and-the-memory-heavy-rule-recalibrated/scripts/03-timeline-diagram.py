#!/usr/bin/env python3
# 03-timeline-diagram.py — CTK-036: the ASCII timeline of the guide's §6.2, two minutes per character from 19:00 UTC.
#
#   python3 -I 03-timeline-diagram.py
#
# The phase boundaries are the ones the guide's §6.3 table lists (from uu's server log, the job logs' timed.sh lines,
# the results files' `started`, and gated's saved state). Times marked est. are estimates: the stopped attempts' logs
# have no timestamps between timed.sh's `before:` line and the stop, so their rebuild is taken as long as j1420's.

T0 = 19 * 60  # minutes since midnight of the diagram's origin
STEP = 2      # minutes per character


def m(hms: str) -> float:
    h, mi, s = (int(x) for x in hms.split(':'))
    return h * 60 + mi + s / 60


def col(hms: str) -> int:
    return int((m(hms) - T0) // STEP)


def bar(segs, end_mark=''):
    """segs: [(from, to, char)], drawn left to right; end_mark appended after the last segment"""
    line = [' '] * 80
    for a, b, c in segs:
        for i in range(col(a), max(col(a) + 1, col(b))):
            line[i] = c
    last = col(segs[-1][1])
    s = ''.join(line).rstrip()
    if end_mark:
        s = s.ljust(last) + end_mark
    return s


rows = [
    ('r1379 j1380', [('19:05:12', '19:11:25', 'B'), ('19:11:25', '19:17:20', 'R'), ('19:17:20', '19:25:12', 'M')], 'X'),
    ('      j1420', [('19:25:12', '19:31:13', 'B'), ('19:31:13', '19:37:07', 'R'), ('19:37:07', '20:01:42', 'M')], 'F'),
    ('r1381 j1382', [('19:05:16', '19:35:26', '.')], 'C'),
    ('r1407 other', [('19:21:59', '19:31:41', 'o')], ''),
    ('      j1413', [('19:21:59', '20:01:42', '.'), ('20:01:42', '20:03:39', 'T')], ''),
    ('r1421 (pr) ', [('20:03:55', '20:18:03', 'p')], ''),
    ('r1454 j1455', [('20:18:12', '20:24:35', 'B'), ('20:24:35', '20:30:30', 'R'), ('20:30:30', '20:38:12', 'M')], 'X'),
    ('      j1456', [('20:38:12', '20:44:08', 'B'), ('20:44:08', 'J1456_R', 'R'), ('J1456_R', 'J1456_E', 'M')], 'F'),
]

import sys
if len(sys.argv) == 3:  # j1456's rebuild end and its end, once known: 03-timeline-diagram.py HH:MM:SS HH:MM:SS
    rows[-1] = (rows[-1][0], [('20:38:12', '20:44:08', 'B'), ('20:44:08', sys.argv[1], 'R'), (sys.argv[1], sys.argv[2], 'M')], 'F')
else:
    rows = rows[:-1]

axis = ''.join(f'{h:02d}:{mm:02d}'.ljust(10) for h, mm in [(19, 0), (19, 20), (19, 40), (20, 0), (20, 20), (20, 40), (21, 0), (21, 20)])
ticks = ''.join('|'.ljust(10) for _ in range(8))
print('UTC          ' + axis)
print('             ' + ticks)
for name, segs, mark in rows:
    print(f'{name}  ' + bar(segs, mark))
