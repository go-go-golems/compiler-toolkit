# tools/reading-copy.py OUT: the chapters as a reviewer reads them: markdown without SVG or markers, and each figure, walkthrough
# frame and linked sketch as a PNG from the built page.   python3 tools/reading-copy.py OUT [first chapter with pictures]
import sys, os, re, json, subprocess
from playwright.sync_api import sync_playwright
out = sys.argv[1]; root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); os.makedirs(out + '/figures', exist_ok=True)
first = int(sys.argv[2]) if len(sys.argv) > 2 else 0; slugs = [f[:-3] for f in sorted(os.listdir(root + '/chapters')) if f.endswith('.md')]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=2)
    for n, slug in enumerate(slugs):
        pg.goto('file://' + os.path.abspath(root) + f'/dist/index.html#ch{n}'); pg.wait_for_timeout(400)
        md = open(f'{root}/chapters/{slug}.md').read(); print(slug, flush=True)
        figs = pg.query_selector_all('#doc figure.fig:not(.walk)') if n >= first else []; names = re.findall(r'^<!-- fig:([\w/-]+) -->', md, re.M)
        for k, f in enumerate(figs): f.scroll_into_view_if_needed(); f.screenshot(path=f'{out}/figures/fig-{n}.{k+1}.png')
        for w, f in enumerate(pg.query_selector_all('#doc figure.walk') if n >= first else []):
            for i in range(len(f.query_selector_all('.walk-frame'))): f.query_selector(f'[data-w=go][data-i="{i}"]').evaluate('e => e.click()'); f.scroll_into_view_if_needed(); f.screenshot(path=f'{out}/figures/walkthrough-{n}.{w+1}-frame{i+1}.png')
        links = pg.evaluate("[...document.querySelectorAll('#doc a[data-lab]')].filter(a => !a.closest('.more-play')).map(a => a.dataset.lab)") if n >= first else []; s = 0
        for i, l in enumerate(links):
            if 'lab:sketch' in l:
                s += 1; pg.evaluate(f"document.querySelectorAll('#doc a[data-lab]')[{i}].click()"); pg.wait_for_timeout(900); pg.locator('#benchpane').screenshot(path=f'{out}/figures/sketch-{n}.{s}.png', animations='disabled', timeout=20000)
        md = subprocess.run(['node', '-e', "const { fill } = require('./tools/fill.js'); process.stdout.write(fill(require('fs').readFileSync(0, 'utf8')))"], input=md, capture_output=True, text=True, check=True, cwd=root).stdout; k = [0]
        def fig(m): k[0] += 1; return f'[Figure image: figures/fig-{n}.{k[0]}.png]\n'
        md = re.sub(r'^<!-- fig:[\w/-]+ -->\n```svg\n.*?\n```\n', fig, md, flags=re.S | re.M)
        wk = [0]
        def walk(m): wk[0] += 1; return f'[Walkthrough images, one per frame: figures/walkthrough-{n}.{wk[0]}-frame*.png]'
        md = re.sub(r'^<!-- walk:[\w/-]+ -->', walk, md, flags=re.M)
        md = re.sub(r'^<!-- code:([\w./#-]+) -->\n', '', md, flags=re.M)
        j = [0]
        def sk(m): j[0] += 1; return f'{m.group(1)} [opens sketch; picture: figures/sketch-{n}.{j[0]}.png]'
        md = re.sub(r'\[([^\]]+)\]\(lab:sketch[^)]*\)', sk, md); md = re.sub(r'\[([^\]]+)\]\(lab:play[^)]*\)', r'\1 [opens a playground]', md); md = re.sub(r'\[([^\]]+)\]\(lab:(?:demo|book)[^)]*\)', r'\1', md)
        open(f'{out}/{slug}.md', 'w').write(md)
    b.close()
print(sorted(os.listdir(out)), len(os.listdir(out + '/figures')))
