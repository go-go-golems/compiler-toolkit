#!/usr/bin/env python3
"""The three figures of the vault report. The rows are those of sources/10-example.txt and 21-one-origin.txt, the times
those of 19-new-features-on-uu.txt, which is read here.   python3 22-figures.py OUTPUT_FOLDER"""
import os, re, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch, Rectangle
here, to = os.path.dirname(os.path.abspath(__file__)), sys.argv[1]
INK, SOFT, GRID, BLUE, ORANGE, RED = '#191919', '#666666', '#e4e4e4', '#257de0', '#f47230', '#ec4647'
WASH, DEAD = '#e3effb', '#f0f0f0'
for weight in ('Regular', 'SemiBold'):                                    # if it is installed; DejaVu Sans otherwise
  path = f'/usr/share/fonts/opentype/inter/Inter-{weight}.otf'
  if os.path.exists(path): font_manager.fontManager.addfont(path)
plt.rcParams.update({'font.family': ['Inter', 'DejaVu Sans'], 'font.size': 11, 'text.color': INK, 'axes.edgecolor': GRID, 'savefig.facecolor': 'white'})
def save(fig, name): fig.savefig(os.path.join(to, name), dpi=200, bbox_inches='tight', pad_inches=.15); plt.close(fig)
def arrow(ax, a, b, color=SOFT, bend=0., style='-', width=1.5, shrink=0): ax.add_patch(FancyArrowPatch(a, b, connectionstyle=f'arc3,rad={bend}', arrowstyle='-|>', mutation_scale=11, color=color, linestyle=style, linewidth=width, shrinkA=shrink, shrinkB=shrink))

# 1. rows, heirs and base of two relations after edge(a,d,1)
fig, ax = plt.subplots(figsize=(9, 4.4)); ax.axis('off'); ax.set_xlim(-1.75, 8.35); ax.set_ylim(-1.35, 3.95)
def strip(y, name, cells, heirs, dead, new):
    ax.text(-.25, y + .3, name, ha='right', va='center', fontsize=12, weight='semibold')
    for k, text in enumerate(cells):
        ax.add_patch(Rectangle((k + .03, y), .94, .6, facecolor=DEAD if k in dead else WASH, edgecolor='none'))
        ax.text(k + .5, y + .3, text, ha='center', va='center', color=SOFT if k in dead else INK, weight='semibold' if k in new else 'normal')
        ax.text(k + .5, y - .2, str(k), ha='center', va='center', fontsize=9, color=SOFT)
    for a, b in heirs.items(): arrow(ax, (a + .5, y + .64), (b + .5, y + .64), bend=-.32)
def mark(y, x, text, ha='center'):
    ax.plot([x, x], [y - .42, y + .7], color=INK, linewidth=1.5)
    ax.text(x, y - .62, text, ha=ha, va='center', fontsize=10)
strip(2.75, 'dist', ['a 0', 'c 1', 'b 7', 'd 8', 'b 3', 'd 4', 'd 1'], {2: 4, 3: 5, 5: 6}, {2, 3, 5}, {6})
mark(2.75, 0, 'base 0'); mark(2.75, 6, 'start 6'); mark(2.75, 7, 'n 7')
strip(.35, 'reach', ['d', 'b', 'c', 'a', 'd', 'b', 'c', 'a'], {0: 4, 1: 5, 2: 6, 3: 7}, {0, 1, 2, 3}, set())
mark(.35, 0, 'was 0'); mark(.35, 4, 'base 4'); mark(.35, 8, 'start 8 = n')
ax.add_patch(Rectangle((-.0, -1.2), .3, .2, facecolor=WASH)); ax.text(.4, -1.1, 'row of this version', va='center', fontsize=10)
ax.add_patch(Rectangle((2.6, -1.2), .3, .2, facecolor=DEAD)); ax.text(3., -1.1, 'dead row', va='center', fontsize=10)
arrow(ax, (4.4, -1.1), (5., -1.1)); ax.text(5.1, -1.1, 'heir: the row that took its place', va='center', fontsize=10)
save(fig, 'ctk-datalog-003-rows-and-heirs.png')

# 2. where the values of k and n come from
fig, ax = plt.subplots(figsize=(9, 3.9)); ax.axis('off'); ax.set_xlim(-.6, 9.2); ax.set_ylim(-.75, 3.75)
for x, text in ((0, 'round 61'), (2.6, 'round 62'), (5.6, 'round 63'), (8.5, 'round 64')): ax.text(x, 3.5, text, ha='center', color=SOFT)
at = {}
def row(x, y, text, gone=False):
    at[text] = (x, y)
    ax.add_patch(FancyBboxPatch((x - .48, y - .24), .96, .48, boxstyle='round,pad=0,rounding_size=.06', facecolor=DEAD if gone else WASH, edgecolor='none'))
    ax.text(x, y, text, ha='center', va='center', color=SOFT if gone else INK, fontsize=12)
row(0, 1.6, 'l61 0'); row(2.6, 2.6, 'k 10'); row(2.6, .6, 'o 1'); row(5.6, 2.6, 'n 11', True); row(5.6, .6, 'n 2'); row(8.5, .6, 'k 3')
def link(a, b, text='', color=BLUE, style='-', bend=0., dy=.2, dx=0.):
    (x, y), (u, v) = at[a], at[b]; arrow(ax, (x + .52 * (1 if u > x else -1), y), (u - .52 * (1 if u > x else -1), v), color, bend, style, 2)
    if text: ax.text((x + u) / 2 + dx, (y + v) / 2 + dy, text, ha='center', fontsize=10, color=SOFT)
link('l61 0', 'k 10', '+ 10', dx=-.25); link('l61 0', 'o 1', '+ 1', dx=-.25, dy=-.42); link('k 10', 'n 11', '+ 1'); link('o 1', 'n 2', '+ 1'); link('n 2', 'k 3', '+ 1')
arrow(ax, (5.6, 2.3), (5.6, .9), SOFT, width=1.5); ax.text(5.75, 1.6, 'n 2 is written over n 11\nin the same row', va='center', fontsize=10, color=SOFT)
arrow(ax, (3.02, 2.3), (5.1, .84), RED, 0, (0, (5, 3)), 2); ax.text(3.05, 1.35, 'the origin that\nstayed behind', ha='center', va='center', fontsize=10, color=INK)
ax.plot([0., .6], [-.55, -.55], color=BLUE, linewidth=2); ax.text(.72, -.55, 'the value is made from this row', va='center', fontsize=10)
ax.plot([4.3, 4.9], [-.55, -.55], color=RED, linewidth=2, linestyle=(0, (5, 3))); ax.text(5.02, -.55, 'what memory said without the fix', va='center', fontsize=10)
save(fig, 'ctk-datalog-003-one-origin.png')

# 3. what dead rows cost a rule that reads the whole relation
text = open(os.path.join(here, '../sources/19-new-features-on-uu.txt')).read()
def series(title): return [(int(a), float(b)) for a, b in re.findall(r'^\s+(\d+)\s+\d+\s+\S+\s+[\d.]+\s+([\d.]+)$', text[text.index(title):].split('\n  17 new' if 'more' in title else '\nmore than')[0], re.M)]
never, above = series('dead rows stay until'), series('more than 65536')
assert len(never) == len(above) == 8, (never, above)
fig, ax = plt.subplots(figsize=(9, 4.2))
for data, color, name, dy in ((never, ORANGE, 'dead rows stay', 0), (above, BLUE, 'left behind above 65,536', 0)):
    xs, ys = zip(*[(x, y) for x, y in data if x]); ax.plot(xs, ys, color=color, linewidth=2, solid_capstyle='round', solid_joinstyle='round')
    ax.plot(xs, ys, 'o', color=color, markersize=8, markeredgecolor='white', markeredgewidth=2, clip_on=False)
    ax.annotate(f'{name}\n{ys[-1]:,.0f} µs', (xs[-1], ys[-1]), xytext=(10, 0), textcoords='offset points', va='center')
ax.set_xscale('log'); ax.set_yscale('log'); ax.set_xlim(1, 1100); ax.set_ylim(3, 1100)
ax.set_xticks([1, 10, 100, 1000], ['1', '10', '100', '1,000']); ax.set_yticks([10, 100, 1000], ['10', '100', '1,000']); ax.minorticks_off()
ax.grid(axis='y', color=GRID, linewidth=1); ax.set_axisbelow(True); ax.tick_params(length=0, colors=SOFT)
for side in ('top', 'right', 'left'): ax.spines[side].set_visible(False)
ax.set_xlabel('batches so far, each with about 1,000 better values', color=SOFT); ax.set_title('Reading a relation with 1,001 valid rows, in microseconds', loc='left', fontsize=12, weight='semibold', pad=12)
save(fig, 'ctk-datalog-003-dead-rows.png')
