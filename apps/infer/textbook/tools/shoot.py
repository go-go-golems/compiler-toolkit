# tools/shoot.py: open the built page as a reader will, click everything, and report what goes wrong.
#   python3 tools/shoot.py [chapter …]      screenshots in /tmp/shots
# The page is served with the content policy of a hosted page (inline scripts and Wasm, no workers from blob: addresses).
import sys, os, threading, functools, http.server, json
from playwright.sync_api import sync_playwright
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dist'); os.makedirs('/tmp/shots', exist_ok=True)
CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:"
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(s): s.send_header('Content-Security-Policy', CSP); super().end_headers()
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{srv.server_port}/index.html'
book = json.load(open(os.path.join(root, 'book.json'))); chs = sys.argv[1:] or [str(c['n']) for c in book['chapters']]
problems = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for w, h, scheme in ((1440, 900, 'light'), (1440, 900, 'dark'), (390, 844, 'light')):
        pg = b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=1.5, color_scheme=scheme); where = ['']
        pg.on('pageerror', lambda e: problems.append(f'{w} {scheme} {where[0]}: {e}'))
        pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and problems.append(f'{w} {scheme} {where[0]}: console {m.text}'))
        for ch in chs:
            where[0] = f'ch{ch}'; pg.goto(f'{url}#ch{ch}'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/shots/{w}-{scheme}-ch{ch}.png')
            if pg.evaluate('document.documentElement.scrollWidth') > w: problems.append(f'{w} ch{ch}: page wider than the screen')
            wide = pg.evaluate("""() => [...document.querySelectorAll('#doc .doc > *')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible').map(e => e.tagName + ' ' + e.textContent.slice(0, 40))""")
            if wide: problems.append(f'{w} ch{ch}: overflowing {wide[:3]}')
            if scheme == 'light':
                n = pg.evaluate("document.querySelectorAll('#doc a[data-lab]').length")
                for i in range(n):
                    href = pg.evaluate(f"document.querySelectorAll('#doc a[data-lab]')[{i}].dataset.lab"); where[0] = f'ch{ch} {href}'
                    pg.evaluate(f"document.querySelectorAll('#doc a[data-lab]')[{i}].click()"); pg.wait_for_timeout(120)
                    if 'lab:sketch' in href:
                        bad = pg.evaluate("(document.querySelector('#bench .bad') || {}).textContent"); 
                        if bad: problems.append(f'{w} {href}: {bad}')
                        if w > 1000: pg.locator('#benchpane').screenshot(path=f"/tmp/shots/bench-ch{ch}-{i}.png")
                    if 'lab:play' in href:
                        if not pg.evaluate("!document.getElementById('pg').hidden && !!document.querySelector('#pg h1')"): problems.append(f'{w} {href}: no playground opened')
                        pg.evaluate("document.querySelector('#pg .pg-head button').click()"); pg.wait_for_timeout(250)
                    if 'lab:book' in href: pg.goto(f'{url}#ch{ch}'); pg.wait_for_timeout(200)
                for f in pg.query_selector_all('#doc figure.walk'):
                    for _ in range(3):
                        nx = f.query_selector('[data-w=next]')
                        if nx.is_enabled(): nx.evaluate('e => e.click()')
        if w < 760: pg.evaluate("document.querySelector('.benchbtn').click()"); pg.wait_for_timeout(400); pg.screenshot(path='/tmp/shots/390-bench.png')
        pg.close()
    b.close()
print('\n'.join(dict.fromkeys(problems)) or 'no problems'); print(len(set(problems)), 'problems'); sys.exit(1 if problems else 0)
