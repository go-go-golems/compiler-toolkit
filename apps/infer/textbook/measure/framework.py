# measure/framework.py: what PyTorch and ONNX Runtime take on the digit network and on single operators, one thread.
#   python3 measure/framework.py   → data/framework.json   (about two minutes; run it on an idle machine)
import json, time, base64, platform, gc, numpy as np, torch, onnxruntime as ort, onnx
from onnx import numpy_helper
torch.set_num_threads(1); torch.set_num_interop_threads(1); gc.disable()
D = json.load(open('data/digits.json')); px = np.frombuffer(base64.b64decode(D['pixels']), 'uint8').reshape(-1, 64)
X = (px / 16).astype('float32')
W = {t.name: numpy_helper.to_array(t).copy() for t in onnx.load('data/digits.onnx').graph.initializer}
W1, b1, W2, b2 = (torch.from_numpy(W[k]) for k in ('W1', 'b1', 'W2', 'b2'))
now = time.perf_counter_ns
q = lambda a, p: float(np.sort(a)[max(0, int(np.ceil(p * len(a))) - 1)])     # nearest-rank percentile, as in the book
def net(x): return torch.relu(x @ W1 + b1) @ W2 + b2

def series(f, xs, n, warm):
    first = []
    for i in range(warm): t = now(); f(xs[i % len(xs)]); first.append(now() - t)
    a = np.empty(n)
    for i in range(n): x = xs[i % len(xs)]; t = now(); f(x); a[i] = now() - t
    return first, a
out = {'cpu': next(l.split(':')[1].strip() for l in open('/proc/cpuinfo') if l.startswith('model name')), 'python': platform.python_version(),
       'torch': torch.__version__, 'onnxruntime': ort.__version__, 'threads': 1, 'unit': 'ns'}
clock = np.array([-(now() - now()) for _ in range(20000)]); out['clock'] = float(np.median(clock))
with torch.inference_mode():
    x0 = torch.from_numpy(X[:1].copy()); t = now(); net(x0); out['torch_first'] = now() - t
    tx = [torch.from_numpy(X[i:i+1].copy()) for i in range(len(X))]
    first, a = min((series(net, tx, 20000, 2000) for _ in range(9)), key=lambda r: np.median(r[1]))
    out['torch_net'] = {'n': len(a), 'median': q(a, .5), 'p90': q(a, .9), 'p99': q(a, .99), 'p999': q(a, .999), 'max': float(a.max()), 'mean': float(a.mean()), 'first': first[:200]}
    lo, hi = np.floor(np.log2(a.min()) * 8) / 8, 20
    # operator by operator: the median of each call on its own
    x = tx[0]; h0 = x @ W1; h1 = h0 + b1; h2 = torch.relu(h1); o0 = h2 @ W2
    ops = {'matmul 1x64 · 64x32': lambda _: x @ W1, 'add 32': lambda _: h0 + b1, 'relu 32': lambda _: torch.relu(h1), 'matmul 1x32 · 32x10': lambda _: h2 @ W2, 'add 10': lambda _: o0 + b2}
    out['torch_ops'] = {k: 1e18 for k in ops}
    for _ in range(9):
        for k, f in ops.items(): out['torch_ops'][k] = min(out['torch_ops'][k], q(series(f, [0], 4000, 200)[1], .5))
    # one operator, growing size: t(n) for n additions
    pairs = {2 ** e: (torch.rand(2 ** e), torch.rand(2 ** e)) for e in range(0, 21)}; sweep = {n: 1e18 for n in pairs}
    for _ in range(25):                      # rounds over all sizes: a slow second of the machine hits one round of each
        for n, (u, v) in pairs.items(): sweep[n] = min(sweep[n], q(series(lambda _: u + v, [0], max(20, min(1000, int(8e6 / (1500 + n * .5)))), 20)[1], .5))
    out['torch_add_sweep'] = [[n, t] for n, t in sweep.items()]
    xb = {B: torch.from_numpy(X[:B].copy()) for B in (1, 2, 4, 8, 16, 32, 64, 128, 256)}; t = {B: 1e18 for B in xb}
    for _ in range(40):
        for B, x in xb.items(): t[B] = min(t[B], q(series(net, [x], 500, 50)[1], .5))
    out['torch_batch'] = [[B, v] for B, v in t.items()]
so = ort.SessionOptions(); so.intra_op_num_threads = 1; so.inter_op_num_threads = 1; so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
sess = ort.InferenceSession('data/digits.onnx', so, providers=['CPUExecutionProvider'])
nx = [{'image': X[i:i+1].copy()} for i in range(len(X))]
first, a = min((series(lambda f: sess.run(None, f), nx, 20000, 2000) for _ in range(9)), key=lambda r: np.median(r[1]))
out['ort_net'] = {'n': len(a), 'median': q(a, .5), 'p90': q(a, .9), 'p99': q(a, .99), 'p999': q(a, .999), 'max': float(a.max()), 'mean': float(a.mean()), 'first': first[:200]}
sess2 = ort.InferenceSession('data/digits.onnx', so, providers=['CPUExecutionProvider']); t = now(); sess2.run(None, nx[0]); out['ort_first'] = now() - t
ref = np.concatenate([sess.run(None, f)[0] for f in nx])
out['ort_scores'] = base64.b64encode(ref.astype('float32').tobytes()).decode()
tor = np.frombuffer(base64.b64decode(D['scores']), 'float32').reshape(-1, 10)
out['ort_vs_torch_max'] = float(np.abs(ref - tor).max())
json.dump(out, open('data/framework.json', 'w'))
for k, v in out.items(): print(k, v if len(str(v)) < 900 else str(v)[:900])
