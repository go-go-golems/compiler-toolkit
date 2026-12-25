#!/usr/bin/env python3
"""The two figures of the vault report on part A. The words are those of sources/07, the times are read from sources/06.
python3 08-figures.py OUTPUT_FOLDER"""
import glob, os, re, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
here, to = os.path.dirname(os.path.abspath(__file__)), sys.argv[1]
INK, SOFT, GRID, BLUE, ORANGE, RED = '#191919', '#666666', '#e4e4e4', '#257de0', '#f47230', '#ec4647'
WASH, DEAD = '#e3effb', '#f0f0f0'
for weight in ('Regular', 'SemiBold'):                                    # if it is installed; DejaVu Sans otherwise
  path = f'/usr/share/fonts/opentype/inter/Inter-{weight}.otf'
  if os.path.exists(path): font_manager.fontManager.addfont(path)
plt.rcParams.update({'font.family': ['Inter', 'DejaVu Sans'], 'font.size': 11, 'text.color': INK, 'axes.edgecolor': GRID, 'savefig.facecolor': 'white'})
def save(fig, name): fig.savefig(os.path.join(to, name), dpi=200, bbox_inches='tight', pad_inches=.15); plt.close(fig)
def read(n): return open(glob.glob(os.path.join(here, f'../sources/{n}-*'))[0]).read()

# 1. the words after the first removal
part = read('07').split('- edge(a,b)')[1].split('- edge(a,c)')[0].splitlines()
rows, fates, links = ([x for x in line[9:].split()] for line in part[2:5]); n = len(rows)
fig, ax = plt.subplots(figsize=(9, 3.1)); ax.axis('off'); ax.set_xlim(-1.5, n - .3); ax.set_ylim(-3.1, 1.75)
for k in range(n):
    out = fates[k] == str(7)
    ax.add_patch(FancyBboxPatch((k - .42, -.32), .84, .64, boxstyle='round,pad=0,rounding_size=.05', facecolor=DEAD if out else WASH, edgecolor='none'))
    ax.text(k, 0, f'({rows[k][0]},{rows[k][1]})' if len(rows[k]) == 2 else 'no row', ha='center', va='center', fontsize=11, color=SOFT if out else INK)
    ax.text(k, .58, str(k), ha='center', va='center', fontsize=9, color=SOFT)
    ax.text(k, -.8, fates[k], ha='center', va='center', fontsize=11, color=RED if out else INK); ax.text(k, -1.35, links[k], ha='center', va='center', fontsize=11, color=BLUE if links[k] != '0' else INK)
for y, label in ((.58, 'number'), (0, 'row'), (-.8, 'fate'), (-1.35, 'link')): ax.text(-1.45, y, label, va='center', fontsize=10, color=SOFT)
ax.plot([5.5, 5.5], [-1.6, .9], color=SOFT, linewidth=1, linestyle=(0, (4, 3)))
ax.text(2.5, 1.35, 'the version before the batch ends here, at 6', ha='left', va='center', fontsize=10); ax.add_patch(FancyArrowPatch((5.2, 1.15), (5.48, .92), arrowstyle='-|>', mutation_scale=10, color=SOFT, linewidth=1))
ax.add_patch(FancyArrowPatch((7, -1.6), (0, -1.6), connectionstyle='arc3,rad=-.16', arrowstyle='-|>', mutation_scale=12, color=BLUE, linewidth=2)); ax.text(3.5, -2.95, 'the link of row 7 leads to row 0, plus 1', ha='center', va='center', fontsize=10)
save(fig, 'ctk-datalog-005-words.png')

# 2. one edge less, in both databases
text = re.split(r'^== ', read('06'), flags=re.M); item = lambda name: next(t for t in text if t.startswith(name + '\n'))
names = [('one goal, 1000/2000', 'paths, one recursive goal,\n1,000 nodes, 2,000 edges'), ('two goals, 200/400', 'paths, two recursive goals,\n200 nodes, 400 edges'), ('odd and even, 400/800', 'paths of odd and even length,\n400 nodes, 800 edges')]
kinds = [('database, starting again', 'JavaScript, starting again', ORANGE, 'o', False), ('memory, starting again', 'linear memory, starting again', ORANGE, 's', True), ('database', 'JavaScript, repair', BLUE, 'o', False), ('memory, repairs', 'linear memory, repair', BLUE, 's', True)]
fig, ax = plt.subplots(figsize=(9, 3.6)); ms = lambda x: f'{x:,.0f} ms' if x >= 100 else f'{x:.2g} ms'
for y, (case, label) in enumerate(reversed(names)):
    lines = item('edges').split('\n' + case + '\n')[1].splitlines()[:5]
    for kind, _, color, marker, fill in kinds:
        x = float(re.search(r'median\s+([\d.]+)', next(l for l in lines if re.match(r'  ' + kind + r'  +first', l)))[1])
        ax.plot(x, y, marker, color=color, markersize=9, markerfacecolor=color if fill else 'white', markeredgewidth=2, zorder=2); ax.annotate(ms(x), (x, y), xytext=(0, 11), textcoords='offset points', ha='center', fontsize=9.5)
    ax.axhline(y, color=GRID, linewidth=1, zorder=0)
ax.set_xscale('log'); ax.set_xlim(.25, 9000); ax.set_ylim(-.5, 2.6); ax.minorticks_off(); ax.set_yticks(range(3), [n[1] for n in reversed(names)]); ax.set_xticks([1, 10, 100, 1000], ['1', '10', '100', '1,000'])
ax.grid(axis='x', color=GRID, linewidth=1); ax.set_axisbelow(True); ax.tick_params(length=0, colors=SOFT); ax.tick_params(axis='y', colors=INK); ax.set_xlabel('milliseconds, median of ten batches', color=SOFT)
for side in ('top', 'right', 'left', 'bottom'): ax.spines[side].set_visible(False)
handles = [plt.Line2D([], [], marker=m, color=c, markerfacecolor=c if f else 'white', markeredgewidth=2, markersize=8, linestyle='') for _, _, c, m, f in kinds]
fig.legend(handles, [k[1] for k in kinds], loc='upper center', bbox_to_anchor=(.5, 1.04), ncol=4, frameon=False, fontsize=9.5, handletextpad=.2, columnspacing=1.2)
save(fig, 'ctk-datalog-005-one-edge-less.png')
