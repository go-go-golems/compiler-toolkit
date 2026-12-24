# work/renumber.py SLUG ORDER: put the numbered sections of a chapter in another order, and repair every reference in the book.
#   python3 work/renumber.py 16-streams 7,8,9,1,2,3,4,5,6     the old numbers in their new order; sections not named stay behind them
# Also: python3 work/renumber.py SLUG figures     only number figures and walkthroughs again in the order of the text
import re, sys, glob
slug, order = sys.argv[1], sys.argv[2]; n = str(int(slug[:2])); path = f'chapters/{slug}.md'; t = open(path).read()
files = glob.glob('chapters/*.md') + glob.glob('play/*.js') + glob.glob('sketches/*/*.js') + glob.glob('checks/*.js') + glob.glob(f'figs/{slug}/*.js') + [f for f in glob.glob('lib/*.js') if 'bundle' not in f and 'measured' not in f and f not in ('lib/text.js', 'lib/mine.js', 'lib/pictures.js', 'lib/digits.js')] + ['tools/search-test.py']
sub = {}
if order != 'figures':
    head = t[:re.search(rf'^## {n}\.1 ', t, re.M).start()]; parts = re.split(rf'^(?=## )', t[len(head):], flags=re.M); num = lambda p: (m := re.match(rf'## {n}\.(\d+) ', p)) and int(m[1])
    named = {num(p): p for p in parts if num(p)}; rest = [p for p in parts if not num(p)]; new = [int(k) for k in order.split(',')]; new += [k for k in sorted(named) if k not in new]
    sub = {k: i + 1 for i, k in enumerate(new)}; out = head + ''.join(re.sub(rf'^## {n}\.\d+ ', f'## {n}.{sub[k]} ', named[k]) for k in new) + ''.join(rest); open(path, 'w').write(out)
t = open(path).read(); figs = {}
for kind in ('Figure', 'Walkthrough'):
    for i, m in enumerate(re.finditer(rf'^\*\*{kind} {n}\.(\d+)\.\*\*', t, re.M)):
        figs[(kind, int(m[1]))] = i if kind == 'Figure' else i + 1
changed = 0
for f in dict.fromkeys(files):
    s = o = open(f).read()
    if sub:
        s = re.sub(rf'§{n}\.(\d+)(?!\d)', lambda m: f'§{n}.{sub.get(int(m[1]), int(m[1]))}', s)
        if f == 'tools/search-test.py': s = re.sub(rf"'{n}\.(\d+)'", lambda m: f"'{n}.{sub.get(int(m[1]), int(m[1]))}'", s)
    s = re.sub(rf'(Figures?|Walkthrough) {n}\.(\d+)(?!\d)', lambda m: f'{m[1]} {n}.{figs.get((m[1].rstrip("s"), int(m[2])), m[2])}', s)
    if s != o: open(f, 'w').write(s); changed += 1
print(slug, 'sections', sub, 'figures', {f'{k[0][0]}{k[1]}': v for k, v in figs.items() if k[1] != v}, 'files', changed)
