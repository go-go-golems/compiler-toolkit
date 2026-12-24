#!/usr/bin/env python3
"""The three figures of the vault report. The rows are those of sources/10-example.txt, the times are read from
sources/06 (shares up to 0.4, and the sums) and 07 (0.5, 0.6, before and after).   python3 15-figures.py OUTPUT_FOLDER"""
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
def plain(ax, axis):
    ax.grid(axis=axis, color=GRID, linewidth=1); ax.set_axisbelow(True); ax.tick_params(length=0, colors=SOFT)
    for side in ('top', 'right', 'left', 'bottom') if axis == 'x' else ('top', 'right', 'left'): ax.spines[side].set_visible(False)
def source(n): return open(glob.glob(os.path.join(here, f'../sources/{n}-*.md'))[0]).read()
def item(text, name): return re.split(r'^== ', text[text.index(f'== {name}\n') + 3:], flags=re.M)[0]

# 1. heights and matches of the example
fig, ax = plt.subplots(figsize=(9, 3.7)); ax.axis('off'); ax.set_xlim(-.7, 9.6); ax.set_ylim(-1.75, 2.45)
rows = ['(a,b)', '(b,c)', '(c,b)', '(a,c)', '(b,b)', '(c,c)']; X = lambda k: k * 1.75
for k, text in enumerate(rows):
    ax.add_patch(FancyBboxPatch((X(k) - .5, -.25), 1, .5, boxstyle='round,pad=0,rounding_size=.06', facecolor=WASH, edgecolor='none'))
    ax.text(X(k), 0, text, ha='center', va='center', fontsize=12); ax.text(X(k), -.45, f'height {k + 1}', ha='center', va='center', fontsize=9, color=SOFT)
def match(a, b, color, bend, label, y, style='-', dx=0.):
    down = bend > 0
    ax.add_patch(FancyArrowPatch((X(a), .28 if not down else -.62), (X(b), .28 if not down else -.62), connectionstyle=f'arc3,rad={bend}', arrowstyle='-|>', mutation_scale=12, color=color, linewidth=2, linestyle=style))
    ax.text((X(a) + X(b)) / 2 + dx, y, label, ha='center', va='center', fontsize=10, color=INK)
match(0, 3, BLUE, -.32, 'with edge(b,c)', 1.5); match(1, 4, BLUE, -.32, 'with edge(c,b)', 1.5); match(2, 5, BLUE, -.32, 'with edge(b,c)', 1.5)
ax.add_patch(FancyArrowPatch((X(3), -.62), (X(0), -.62), connectionstyle='arc3,rad=-.22', arrowstyle='-|>', mutation_scale=12, color=RED, linewidth=2, linestyle=(0, (5, 3))))
ax.text(X(1.5), -1.4, 'with edge(c,b)', ha='center', va='center', fontsize=10)
ax.plot([-.5, 0], [2.3, 2.3], color=BLUE, linewidth=2); ax.text(.12, 2.3, 'gives the row at its end, from a lower one', va='center', fontsize=10)
ax.plot([4.9, 5.4], [2.3, 2.3], color=RED, linewidth=2, linestyle=(0, (5, 3))); ax.text(5.52, 2.3, 'from a higher one: does not count', va='center', fontsize=10)
save(fig, 'ctk-datalog-004-heights.png')

# 2. the same batches before and after
text = item(source('07'), 'three-ways'); number = r'([\d.]+) ms'
names = [('an edge less, linear, 1000', 'one edge less, 663,000 paths'), ('an edge less, pairs', 'one edge less, two recursive goals'), ('a weighted edge less, all pairs', 'one weighted edge less, all distances'),
         ('a weighted edge less in the same', 'one weighted edge less, from one node'), ('an edge less in the same', 'one edge less, and pairs without a path'), ('a closed node more', 'one node closed'), ('open them again', 'one node opened')]
data = []
for start, label in names:
    m = re.search('^' + re.escape(start) + r'.*\n  before ' + number + r'.*?now ' + number, text, re.M); data.append((label, float(m[1]), float(m[2])))
again, times = re.search(r'^random 300/600, half\s+linear\s+([\d.]+) ms.*\s([\d.]+)\*/[\d.]+\*\s*$', item(source('07'), 'fallback'), re.M).groups()
data.append(('half of all edges less, 300 nodes', float(again), float(again) * float(times)))
fig, ax = plt.subplots(figsize=(9, 4.4)); ms = lambda x: f'{x:,.0f} ms' if x >= 100 else f'{x:.3g} ms'
for y, (label, before, now) in enumerate(reversed(data)):
    ax.plot([now, before], [y, y], color=GRID, linewidth=3, zorder=1)
    ax.plot(before, y, 'o', color=ORANGE, markersize=9, zorder=2); ax.plot(now, y, 'o', color=BLUE, markersize=9, zorder=2)
    for x in (before, now): ax.annotate(ms(x), (x, y), xytext=(9 if x == max(before, now) else -9, 0), textcoords='offset points', va='center', ha='left' if x == max(before, now) else 'right', fontsize=10)
ax.set_xscale('log'); ax.set_xlim(.025, 16000); ax.set_ylim(-.6, len(data) - .1); ax.minorticks_off(); ax.set_yticks(range(len(data)), [d[0] for d in reversed(data)]); ax.set_xticks([.1, 1, 10, 100, 1000], ['0.1', '1', '10', '100', '1,000'])
plain(ax, 'x'); ax.tick_params(axis='y', colors=INK); ax.set_xlabel('milliseconds, medians of 10 to 30 batches', color=SOFT)
fig.text(.13, .93, 'Time of a batch', fontsize=12, weight='semibold')
for x, color, label in ((.4, ORANGE, 'group computed again'), (.63, BLUE, 'repair, or a repair that gives up')): fig.text(x, .93, '●', color=color, fontsize=11); fig.text(x + .02, .93, label, fontsize=10)
save(fig, 'ctk-datalog-004-before-and-after.png')

# 3. which share: what a repair that gives up costs, and what giving up early costs
old, new, sums = item(source('06'), 'fallback'), item(source('07'), 'fallback'), item(source('06'), 'share')
def given_up(name):
    pick = lambda text: [float(a) for a in re.findall(r'([\d.]+)\*/', re.search('^' + re.escape(name) + r'.*$', text, re.M)[0])]
    ys = pick(old) + pick(new); assert len(ys) == 5, (name, ys); return ys
shares = [0, .1, .2, .3, .4, .6, 1]; total = [0.] * 7
for line in re.findall(r'^\S.*?((?:\s+[\d.]+ \(\d+\)){8})\s*$', sums, re.M):
    for k, x in enumerate(re.findall(r'([\d.]+) \(', line)[:7]): total[k] += float(x) / 1000
print('sums', [round(t, 1) for t in total])
fig, (left, right) = plt.subplots(1, 2, figsize=(9, 3.9), gridspec_kw={'wspace': .42})
left.plot(shares, total, color=BLUE, linewidth=2); left.plot(shares, total, 'o', color=BLUE, markersize=8, markeredgecolor='white', markeredgewidth=2)
left.set_ylim(0, 48); left.set_xlim(-.03, 1.05); left.set_title('25 small batches in nine programs, seconds', loc='left', fontsize=11, weight='semibold', pad=12)
for x, y in zip(shares, total):
    if x in (0, .4, .6, 1): left.annotate(f'{y:.1f}', (x, y), xytext=(6, 7), textcoords='offset points', fontsize=10)
cases = [('ring of 80, one edge', 'ring, two goals', ORANGE), ('chain of 120, the middle edge', 'chain, two goals', INK), ('chain of 400, the middle edge', 'chain, one goal', BLUE)]
for name, label, color in cases:
    ys = given_up(name); print(name, ys)
    right.plot([.2, .3, .4, .5, .6], ys, color=color, linewidth=2); right.plot([.2, .3, .4, .5, .6], ys, 'o', color=color, markersize=8, markeredgecolor='white', markeredgewidth=2)
    right.annotate(label, (.6, ys[-1]), xytext=(9, 0), textcoords='offset points', va='center', fontsize=10)
right.set_ylim(0, 3); right.set_xlim(.17, .62); right.set_title('One batch that gives up, × starting again', loc='left', fontsize=11, weight='semibold', pad=12)
for ax in (left, right): plain(ax, 'y'); ax.set_xlabel('limit, as a share of starting again', color=SOFT)
save(fig, 'ctk-datalog-004-which-limit.png')
