# tools/gpu-test.py: the parts of the book that use the reader's GPU, in Chromium with its software adapter
import sys, os
T = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'play-test.py'); exec(open(T).read().split("with sync_playwright()")[0].replace('__file__', repr(T))); bad = []
with sync_playwright() as p:
    b = p.chromium.launch(args=['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan']); pg = b.new_page(viewport={'width': 1440, 'height': 1000}); at = ['']
    pg.on('pageerror', lambda e: bad.append(f'{at[0]}: {e}')); pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and bad.append(f'{at[0]}: console {m.text}'))
    pg.goto(url + '#ch5'); pg.wait_for_timeout(400); pg.evaluate("""[...document.querySelectorAll('#doc a[data-lab]')].find(a => /mygpu/.test(a.dataset.lab)).click()"""); pg.wait_for_timeout(12000); pg.locator('#benchpane').screenshot(path='/tmp/shots/gpu-mygpu.png')
    pg.evaluate("location.hash = 'play-gpu'"); pg.wait_for_timeout(600); choose = lambda i, v: pg.evaluate("([i, v]) => { const s = document.querySelectorAll('#pg .pg-body select')[i]; s.value = v; s.dispatchEvent(new Event('change')); }", [i, v]); verdict = lambda: pg.evaluate("document.querySelector('#pg .pg-verdict').textContent")
    choose(0, 'your GPU'); pg.wait_for_timeout(1500)
    for op in ('relu', 'transpose', 'sum', 'matmul'):
        at[0] = op; choose(1, op); pg.wait_for_timeout(300)
        for _ in range(100):
            if 'Running' not in verdict(): break
            pg.wait_for_timeout(300)
        print(op, '|', verdict()); 
        if not verdict().startswith('Right'): bad.append(op + ': ' + verdict())
    choose(2, 'tiles in the workgroup’s memory'); pg.wait_for_timeout(600)
    for _ in range(100):
        if 'Running' not in verdict(): break
        pg.wait_for_timeout(300)
    print('tiles |', verdict()); pg.screenshot(path='/tmp/shots/gpu-play.png'); b.close()
print('\n'.join(dict.fromkeys(bad)) or 'gpu: ok'); sys.exit(1 if bad else 0)
