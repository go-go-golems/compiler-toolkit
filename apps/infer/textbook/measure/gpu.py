# measure/gpu.py: run the book's GPU kernels in Chromium on its software adapter, and compare them with the definitions
#   python3 measure/gpu.py       → data/gpu.json
# The adapter (SwiftShader) is a program for the processor. Its results count; its times say nothing about a GPU.
import sys, os, json
T = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../tools/play-test.py'); exec(open(T).read().split("with sync_playwright()")[0].replace('__file__', repr(T)))
JS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gpu-page.js')).read()
with sync_playwright() as p:
    b = p.chromium.launch(args=['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan']); pg = b.new_page(); pg.on('console', lambda m: print('page:', m.text)); pg.goto(url + '#ch1'); pg.wait_for_timeout(300)
    r = pg.evaluate(JS); r['browser'] = b.version; b.close()
json.dump(r, open(os.path.join(root, '../data/gpu.json'), 'w')); print(json.dumps(r, indent=1))
sys.exit(0 if all(k['ok'] for k in r['kernels'].values()) else 1)
