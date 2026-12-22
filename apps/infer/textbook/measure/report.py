# measure/report.py: the four networks of the book in PyTorch (as it is, and compiled) and in ONNX Runtime, one thread.
#   python3 measure/report.py      → data/report-frameworks.json (about three minutes). Times in µs, as measured, without the factor of data/gauge.json
import json, base64, time, re, warnings, numpy as np, torch, torch.nn as nn, onnx, onnxruntime as ort
from onnx import numpy_helper as nh
warnings.filterwarnings('ignore'); torch.set_num_threads(1); torch.set_num_interop_threads(1); ort.set_default_logger_severity(4)
now = time.perf_counter
def take(path, start, end): s = open(path).read(); return s[s.index(start):s.index(end)]
env = {'nn': nn, 'torch': torch, 'np': np}; exec(take('measure/train-pictures.py', 'class Block', 'def shifted'), env); Pictures = env['Pictures']
env2 = {'nn': nn, 'torch': torch, 'np': np}; exec(take('measure/train-mine.py', 'def median', 'm = Mine()'), env2); Mine = env2['Mine']
env3 = {'nn': nn, 'torch': torch, 'np': np, 'math': __import__('math'), 'CHARS': json.load(open('data/text-train.json'))['chars'], 'V': 50, 'D': 64, 'H': 4, 'N': 128, 'L': 2}; exec(take('measure/train-text.py', 'class Block', 'def judge'), env3); Text = env3['Text']
class Digits(nn.Module):
    def __init__(s): super().__init__(); s.W1 = nn.Parameter(torch.zeros(64, 32)); s.b1 = nn.Parameter(torch.zeros(32)); s.W2 = nn.Parameter(torch.zeros(32, 10)); s.b2 = nn.Parameter(torch.zeros(10))
    def forward(s, x): return torch.relu(x @ s.W1 + s.b1) @ s.W2 + s.b2
def filled(m, path): w = {t.name: torch.from_numpy(nh.to_array(t).copy()) for t in onnx.load(path).graph.initializer}; m.load_state_dict(w, strict=False); return m.eval()
D = json.load(open('data/digits.json')); px = np.frombuffer(base64.b64decode(D['pixels']), 'uint8').reshape(-1, 64); X = (px / 16).astype('float32'); Y = np.array(D['labels']); J = json.load(open('data/mine.json')); N = np.frombuffer(base64.b64decode(J['all']), 'uint8').reshape(-1, 1, 32, 32).astype('float32') / 255
big = np.repeat(np.repeat(X.reshape(-1, 8, 8), 4, axis=1), 4, axis=2)[..., None]; held = json.load(open('data/text.json')); text = filled(Text(), 'data/digits.onnx'); text.load_state_dict(torch.load('data/text.pt')); ids = torch.randint(0, 50, (1, 128)); torch.onnx.export(text, (ids,), '/tmp/text.onnx', dynamo=False, input_names=['ids'], output_names=['scores'], opset_version=17)
NETS = {'digits': (filled(Digits(), 'data/digits.onnx'), torch.from_numpy(X[:1]), 'data/digits.onnx', X, Y), 'pictures': (filled(Pictures(), 'data/pictures.onnx'), torch.from_numpy(big[:1]), 'data/pictures.onnx', big, Y), 'mine': (filled(Mine(), 'data/mine.onnx'), torch.from_numpy(N[:1]), 'data/mine.onnx', N, np.array(J['allLabels'])), 'text': (text, ids, '/tmp/text.onnx', None, None)}
def quickest(f, seconds=4):                         # the best median of short pieces, and what a client sees over the whole time
    for _ in range(30): f()
    n = max(5, int(0.02 / max(1e-6, min((lambda t: (f(), now() - t)[1])(now()) for _ in range(5))))); best, all_ = 1e9, []; end = now() + seconds
    while now() < end:
        a = np.empty(n)
        for i in range(n): t = now(); f(); a[i] = now() - t
        best = min(best, float(np.median(a))); all_.append(a)
    a = np.sort(np.concatenate(all_)); return {'us': best * 1e6, 'p50': float(a[len(a) // 2]) * 1e6, 'p99': float(a[int(0.99 * len(a))]) * 1e6}
out = {'torch': torch.__version__, 'ort': ort.__version__, 'nets': {}}
right = lambda f, X, Y: int(sum(int(np.argmax(f(X[i:i + 1])) == Y[i]) for i in range(len(Y))))
with torch.inference_mode():
    for name, (m, x, path, X_, Y_) in NETS.items():
        r = out['nets'][name] = {}; r['eager'] = quickest(lambda: m(x)); r['eager']['right'] = None if X_ is None else right(lambda q: m(torch.from_numpy(q)).numpy(), X_, Y_)
        try:
            t = now(); c = torch.compile(m); c(x); built = now() - t; r['compiled'] = {**quickest(lambda: c(x)), 'build': built, 'right': None if X_ is None else right(lambda q: c(torch.from_numpy(q)).numpy(), X_, Y_)}
        except Exception as e: r['compiled'] = {'error': str(e).split('\n')[0][:200]}
        try:
            o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.inter_op_num_threads = 1; t = now(); s = ort.InferenceSession(path, o, providers=['CPUExecutionProvider']); built = now() - t; key = s.get_inputs()[0].name; xn = x.numpy(); r['ort'] = {**quickest(lambda: s.run(None, {key: xn})), 'build': built, 'right': None if X_ is None else right(lambda q: s.run(None, {key: q})[0], X_, Y_)}
        except Exception as e: r['ort'] = {'error': str(e).split('\n')[0][:200]}
        print(name, json.dumps(r), flush=True)
json.dump(out, open('data/report-frameworks.json', 'w'))
