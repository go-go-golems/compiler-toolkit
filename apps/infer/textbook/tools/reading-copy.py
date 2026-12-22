# tools/reading-copy.py OUT: the chapters as a reviewer reads them: markdown without SVG or markers, and each figure, walkthrough
# frame and linked sketch as a PNG from the built page.
import sys, os, re, json
from playwright.sync_api import sync_playwright
out = sys.argv[1]; root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); os.makedirs(out + '/figures', exist_ok=True)
slugs = [f[:-3] for f in sorted(os.listdir(root + '/chapters')) if f.endswith('.md')]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=2)
    for n, slug in enumerate(slugs):
        pg.goto('file://' + os.path.abspath(root) + f'/dist/index.html#ch{n}'); pg.wait_for_timeout(400)
        md = open(f'{root}/chapters/{slug}.md').read()
        figs = pg.query_selector_all('#doc figure.fig:not(.walk)'); names = re.findall(r'^<!-- fig:([\w/-]+) -->', md, re.M)
        for k, f in enumerate(figs): f.scroll_into_view_if_needed(); f.screenshot(path=f'{out}/figures/fig-{n}.{k+1}.png')
        for w, f in enumerate(pg.query_selector_all('#doc figure.walk')):
            for i in range(len(f.query_selector_all('.walk-frame'))): f.query_selector(f'[data-w=go][data-i="{i}"]').evaluate('e => e.click()'); f.scroll_into_view_if_needed(); f.screenshot(path=f'{out}/figures/walkthrough-{n}.{w+1}-frame{i+1}.png')
        links = pg.evaluate("[...document.querySelectorAll('#doc a[data-lab]')].map(a => a.dataset.lab)"); s = 0
        for i, l in enumerate(links):
            if 'lab:sketch' in l:
                s += 1; pg.evaluate(f"document.querySelectorAll('#doc a[data-lab]')[{i}].click()"); pg.wait_for_timeout(900); pg.locator('#benchpane').screenshot(path=f'{out}/figures/sketch-{n}.{s}.png')
        k = [0]
        def fig(m): k[0] += 1; return f'[Figure image: figures/fig-{n}.{k[0]}.png]\n'
        md = re.sub(r'^<!-- fig:[\w/-]+ -->\n```svg\n.*?\n```\n', fig, md, flags=re.S | re.M)
        md = re.sub(r'^<!-- walk:[\w/-]+ -->', f'[Walkthrough images, one per frame: figures/walkthrough-{n}.1-frame*.png]', md, flags=re.M)
        md = re.sub(r'^<!-- code:([\w./#-]+) -->\n', '', md, flags=re.M)
        j = [0]
        def sk(m): j[0] += 1; return f'{m.group(1)} [opens sketch; picture: figures/sketch-{n}.{j[0]}.png]'
        md = re.sub(r'\[([^\]]+)\]\(lab:sketch[^)]*\)', sk, md); md = re.sub(r'\[([^\]]+)\]\(lab:(?:demo|book)[^)]*\)', r'\1', md)
        open(f'{out}/{slug}.md', 'w').write(md)
    b.close()
print(sorted(os.listdir(out)), len(os.listdir(out + '/figures')))
