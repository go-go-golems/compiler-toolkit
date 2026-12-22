# tools/play-test.py: open every playground as a reader will, use its controls, and report what goes wrong.
#   python3 tools/play-test.py [id …]      screenshots in /tmp/shots/play-*.png
import sys, os, threading, functools, http.server, json
from playwright.sync_api import sync_playwright
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dist'); os.makedirs('/tmp/shots', exist_ok=True)
CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:"
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(s): s.send_header('Content-Security-Policy', CSP); super().end_headers()
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=root)); threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{srv.server_port}/index.html'; ids = [k[5:] for k in json.load(open(os.path.join(root, 'book.json')))['plays']]; ids = [i for i in ids if not sys.argv[1:] or i in sys.argv[1:]]; bad = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    for w, h, scheme in ((1440, 1000, 'light'), (1440, 1000, 'dark'), (390, 844, 'light')):
        pg = b.new_page(viewport={'width': w, 'height': h}, color_scheme=scheme); at = ['']
        pg.on('pageerror', lambda e: bad.append(f'{w} {scheme} {at[0]}: {e}')); pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and bad.append(f'{w} {scheme} {at[0]}: console {m.text}'))
        pg.goto(url + '#ch2')
        for i in ids:
            at[0] = i; pg.evaluate(f"location.hash = 'play-{i}'"); pg.wait_for_timeout(1500 if i in ('fuzz', 'race', 'kernel', 'compiler') else 500); pg.screenshot(path=f'/tmp/shots/play-{i}-{w}-{scheme}.png', full_page=False)
            over = pg.evaluate("(() => { const p = document.getElementById('pg'); return p.scrollWidth - p.clientWidth; })()")
            if pg.evaluate("!!document.querySelector('#pg .pg-verdict.bad, #pg p.bad')"): bad.append(f'{w} {i}: opens with an error: ' + pg.evaluate("document.querySelector('#pg .pg-verdict.bad, #pg p.bad').textContent"))
            if over > 0: bad.append(f'{w} {i}: {over} px too wide')
            if w == 1440 and scheme == 'light':        # every option of every select, both ends of every slider, every button
                for q in pg.evaluate("[...document.querySelectorAll('#pg .pg-body select')].map((s, i) => [i, [...s.options].map(o => o.value)])"):
                    for v in q[1]:
                        at[0] = f'{i} select {q[0]} = {v}'
                        pg.evaluate("([i, v]) => { const s = document.querySelectorAll('#pg .pg-body select')[i]; if (s) { s.value = v; s.dispatchEvent(new Event('change')); } }", [q[0], v]); pg.wait_for_timeout(2500 if i == 'race' and q[0] == 0 else 120)
                        if i in ('race', 'scratch') and pg.evaluate("!!document.querySelector('#pg .pg-verdict.bad, #pg p.bad')"): bad.append(at[0] + ': an error')
                for k in range(pg.evaluate("document.querySelectorAll('#pg .pg-body input[type=range]').length")):
                    for end in ('min', 'max'):
                        at[0] = f'{i} slider {k} {end}'; pg.evaluate("([k, e]) => { const s = document.querySelectorAll('#pg .pg-body input[type=range]')[k]; if (s) { s.value = s[e]; s.dispatchEvent(new Event('input')); } }", [k, end]); pg.wait_for_timeout(60)
                pg.wait_for_timeout(1200); pg.evaluate("[...document.querySelectorAll('#pg .pg-head button')].at(-1).click()"); pg.wait_for_timeout(700)
                for k in range(min(60, pg.evaluate("document.querySelectorAll('#pg .pg-body button').length"))):
                    at[0] = f"{i} button {pg.evaluate('k => document.querySelectorAll(`#pg .pg-body button`)[k]?.textContent', k)}"; pg.evaluate("k => { const x = document.querySelectorAll('#pg .pg-body button')[k]; if (x && !/save|own file/i.test(x.textContent)) x.click(); }", k); pg.wait_for_timeout(80)
                    if i not in pg.evaluate('location.hash'): pg.evaluate(f"location.hash = 'play-{i}'"); pg.wait_for_timeout(400)
                pg.wait_for_timeout(1500); pg.evaluate("[...document.querySelectorAll('#pg .pg-head button')].at(-1).click()")
        at[0] = 'back'; pg.evaluate("location.hash = 'ch2'"); pg.wait_for_timeout(300)
        if pg.evaluate("!document.getElementById('pg').hidden"): bad.append('the page stays open'); pg.close()
    b.close()
print('\n'.join(dict.fromkeys(bad)) or f'{len(ids)} playgrounds: ok'); sys.exit(1 if bad else 0)
