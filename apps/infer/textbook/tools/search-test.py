# tools/search-test.py: the search's numbering agrees with the page, known queries find their section, and results land.
import os, sys
from playwright.sync_api import sync_playwright
url = 'file://' + os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dist', 'index.html'))
GOLD = {'tail latency': '1.3', 'overhead': '1.4', 'percentil': '1.3', 'fusion': '1.5', 'cache': '1.6', 'vector instruction': '1.6', 'makePlan': '2.2', 'topological order': '2.4', 'why align weights': '2.5', 'varint': '2.7',
        'broadcasting': '3.3', 'reference interpreter': '3.4', '"order of additions"': '3.5', 'absolute tolerance': '3.5', 'shape inference': '3.6', 'random networks': '3.7', 'verify': '3.8',
        'constant folding': '4.3', 'phase ordering': '4.8', 'residual connection': '4.2', 'divergence': '5.3', 'barrier': '5.5', 'coalesced': '5.4', 'registers': '6.5', 'strength reduction': '6.7', 'epilogue': '7.3', 'cycle in a graph': '7.4',
        'roofline': '8.3', 'clock cycle': '8.2', 'packing': '8.5', 'recipe': '8.6', 'im2col': '9.3', 'channels last': '9.5', 'timing cache': '10.5', 'dynamic programming': '11.3', 'calibration': '12.3', 'dequantize': '12.2', 'requantization': '13.1', 'widening': '13.4', 'arena': '14.3', 'lifetime': '14.2', 'overwriting the input': '14.6', 'engine file header': '15.3', 'refit weights': '15.4', 'captured graph': '16.5', 'happens-before': '16.7', 'batching window': '16.2', 'latency limit': '16.3', 'attention': '17.2', 'softmax': '17.2', 'named dimension': '17.4', 'open index': '17.5', 'fallback': '18.1', 'decomposition': '18.2', 'partitioning': '18.3', 'plugin': '18.6', 'graph capture': '18.9', 'guard': '18.9', 'temperature': '19.1', 'kv cache': '19.2', 'prefill': '19.4', 'continuous batching': '19.7', 'pages': '19.8', 'weight-only quantization': '19.6', 'bisection': '20.3', 'regression test': '20.6', 'suspects': '20.5', 'fair comparison': '20.7'}
bad = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); pg.on('pageerror', lambda e: bad.append(str(e)))
    pg.goto(url + '#ch1'); pg.wait_for_timeout(300)
    for q, want in GOLD.items():
        r = pg.evaluate('q => bookSearch(q).slice(0, 6)', q); got = [(x['section'] or '').split(' ')[0] for x in r]
        print(f"{q:26} {' '.join(got):28} {'definition' if r and r[0]['definition'] else ''}")
        if want not in got[:6]: bad.append(f'{q}: wanted {want}, got {got}')
    pg.keyboard.press('/'); pg.keyboard.type('alignment'); pg.wait_for_timeout(200); pg.screenshot(path='/tmp/shots/search.png'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    at = pg.evaluate("(() => { const h = document.querySelector('.hit'); const r = h && h.getBoundingClientRect(); return h && { text: h.textContent.slice(0, 80), y: r.top, hash: location.hash }; })()"); print(at); pg.screenshot(path='/tmp/shots/landed.png')
    if not at or at['hash'][:4] != '#ch2' or not 0 < at['y'] < 900: bad.append(f'landing: {at}')
    pg.goto(url + '#chX'); pg.wait_for_timeout(400); pg.screenshot(path='/tmp/shots/index.png'); n = pg.evaluate("document.querySelectorAll('.ixcols a[href^=\"#ch\"]').length"); dead = pg.evaluate("[...document.querySelectorAll('.ixcols a[href^=\"#ch\"]')].map(a => a.getAttribute('href')).filter(h => { const m = h.match(/^#ch(\\w+?)-(.*)$/); const c = JSON.parse(document.getElementById('book').textContent).chapters.find(c => String(c.n) === m[1]); return !c || !c.html.includes('id=\"' + m[2] + '\"'); })")
    print(n, 'index links,', len(dead), 'dead'); bad += dead
    pg.click('.ixt >> nth=0'); pg.wait_for_timeout(300); print(pg.evaluate('location.hash'))
    # the phone
    ph = b.new_page(viewport={'width': 390, 'height': 844}); ph.goto(url + '#ch2'); ph.wait_for_timeout(300); ph.click('.srchbtn'); ph.keyboard.type('overhead'); ph.wait_for_timeout(200); ph.screenshot(path='/tmp/shots/search-390.png')
    if ph.evaluate('document.documentElement.scrollWidth') > 390: bad.append('phone: too wide')
    b.close()
print('\n'.join(bad) or 'search: ok'); sys.exit(1 if bad else 0)
