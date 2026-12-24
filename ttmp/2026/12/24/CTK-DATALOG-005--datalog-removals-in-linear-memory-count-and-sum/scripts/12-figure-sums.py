#!/usr/bin/env python3
"""The figure of the vault report on part B. The times are read from sources/11.   python3 12-figure-sums.py OUTPUT_FOLDER"""
import os, re, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
here, to = os.path.dirname(os.path.abspath(__file__)), sys.argv[1]
INK, SOFT, GRID, BLUE, ORANGE = '#191919', '#666666', '#e4e4e4', '#257de0', '#f47230'
for weight in ('Regular', 'SemiBold'):                                    # if it is installed; DejaVu Sans otherwise
  path = f'/usr/share/fonts/opentype/inter/Inter-{weight}.otf'
  if os.path.exists(path): font_manager.fontManager.addfont(path)
plt.rcParams.update({'font.family': ['Inter', 'DejaVu Sans'], 'font.size': 11, 'text.color': INK, 'axes.edgecolor': GRID, 'savefig.facecolor': 'white'})
lines = open(os.path.join(here, '../sources/11-uu-sums.md')).read().splitlines()
def less(name, kind):
  """the last column, in milliseconds"""
  line = next(l for l in lines if re.match(re.escape(name) + ' +' + re.escape(kind) + r' +\|', l)); value, unit = line.split()[-2:]
  return float(value) / (1000 if unit == 'µs' else 1)
names = [('degree, 20000/100000', 'edges at each node'), ('all edges, 100000', 'all edges, one key'), ('two steps, 20000/100000', 'ways of two edges\nfrom each node'), ('reachable, 1000/2000', 'nodes reachable from each,\n1,000 nodes, 2,000 edges')]
kinds = [('database, starting again', 'JavaScript, starting again', ORANGE, 'o', False), ('memory, starting again', 'linear memory, starting again', ORANGE, 's', True), ('database', 'JavaScript, difference', BLUE, 'o', False), ('memory, repairs', 'linear memory, difference', BLUE, 's', True)]
show = lambda t: f'{t:,.0f} ms' if t >= 100 else f'{t:.3g} ms' if t >= 1 else f'{1000 * t:.2g} µs' if t < .1 else f'{1000 * t:.0f} µs'
fig, ax = plt.subplots(figsize=(9, 4.4))
for y, (case, _) in enumerate(reversed(names)):
  before = 0
  for kind, _, color, marker, fill in sorted(kinds, key=lambda k: less(case, k[0])):
    x = less(case, kind); below = x < 3 * before; before = x                # two labels would touch
    ax.plot(x, y, marker, color=color, markersize=9, markerfacecolor=color if fill else 'white', markeredgewidth=2, zorder=2); ax.annotate(show(x), (x, y), xytext=(0, -20 if below else 11), textcoords='offset points', ha='center', fontsize=9.5)
  ax.axhline(y, color=GRID, linewidth=1, zorder=0)
ax.set_xscale('log'); ax.set_xlim(1e-4, 9000); ax.set_ylim(-.5, 3.6); ax.minorticks_off(); ax.set_yticks(range(4), [n[1] for n in reversed(names)]); ax.set_xticks([.001, .01, .1, 1, 10, 100, 1000], ['1 µs', '10 µs', '100 µs', '1 ms', '10 ms', '100 ms', '1 s'])
ax.grid(axis='x', color=GRID, linewidth=1); ax.set_axisbelow(True); ax.tick_params(length=0, colors=SOFT); ax.tick_params(axis='y', colors=INK); ax.set_xlabel('one edge less, median of 40 batches', color=SOFT)
for side in ('top', 'right', 'left', 'bottom'): ax.spines[side].set_visible(False)
handles = [plt.Line2D([], [], marker=m, color=c, markerfacecolor=c if f else 'white', markeredgewidth=2, markersize=8, linestyle='') for _, _, c, m, f in kinds]
fig.legend(handles, [k[1] for k in kinds], loc='upper center', bbox_to_anchor=(.5, 1.0), ncol=4, frameon=False, fontsize=9.5, handletextpad=.2, columnspacing=1.2)
fig.savefig(os.path.join(to, 'ctk-datalog-005-sums.png'), dpi=200, bbox_inches='tight', pad_inches=.15)
