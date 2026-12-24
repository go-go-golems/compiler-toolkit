# python3 work/figs-page.py OUT.png CHAPTER [first last]   the figures of a chapter as the page shows them, on one sheet
import sys, os
from playwright.sync_api import sync_playwright
from PIL import Image
out, ch = sys.argv[1], sys.argv[2]; a, b = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, 99); ims = []
with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get('CHROMIUM') or '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'); pg = br.new_page(viewport={'width': 1440, 'height': 1000}); pg.goto('file://' + os.path.abspath('dist/index.html') + f'#ch{ch}'); pg.wait_for_timeout(500)
    for i, f in enumerate(pg.query_selector_all('#doc figure')[a:b]): n = f'/tmp/fp-{i}.png'; f.scroll_into_view_if_needed(); f.screenshot(path=n); ims.append(Image.open(n).convert('RGB'))
    br.close()
w = max(i.width for i in ims); o = Image.new('RGB', (w, sum(i.height + 12 for i in ims)), '#999'); y = 0
for i in ims: o.paste(i, (0, y)); y += i.height + 12
o.save(out); print(o.size, len(ims))
