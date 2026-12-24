# measure/train.py: train the book's running example and write it out.
#   python3 measure/train.py      → data/digits.onnx, data/digits.json (test images, labels, PyTorch's scores)
# The network is 64 → 32 → 10 on scikit-learn's 8×8 handwritten digits (1,797 images, UCI "Optical Recognition of
# Handwritten Digits"). It is written with explicit matmul, + and relu so that the exported graph has those five nodes.
import json, base64, numpy as np, torch
from sklearn.datasets import load_digits
torch.manual_seed(7); np.random.seed(7); torch.set_num_threads(1)
d = load_digits(); X = (d.data / 16).astype('float32'); y = d.target
order = np.random.permutation(len(X)); X, y = X[order], y[order]
ntest = 360
Xtr, ytr, Xte, yte = map(torch.from_numpy, (X[ntest:], y[ntest:], X[:ntest], y[:ntest]))

class Digits(torch.nn.Module):
    def __init__(s):
        super().__init__()
        s.W1 = torch.nn.Parameter(torch.randn(64, 32) * 0.15); s.b1 = torch.nn.Parameter(torch.zeros(32))
        s.W2 = torch.nn.Parameter(torch.randn(32, 10) * 0.2);  s.b2 = torch.nn.Parameter(torch.zeros(10))
    def forward(s, x):
        h = torch.relu(x @ s.W1 + s.b1)
        return h @ s.W2 + s.b2

m = Digits(); opt = torch.optim.Adam(m.parameters(), lr=3e-3, weight_decay=1e-4)
for epoch in range(120):
    for i in torch.randperm(len(Xtr)).split(64):
        opt.zero_grad(); torch.nn.functional.cross_entropy(m(Xtr[i]), ytr[i]).backward(); opt.step()
m.eval()
# Weights that only ever see a blank pixel decay towards zero and end as subnormal numbers (about 1e-39), which some
# processors multiply slowly. They contribute nothing, so write them as exact zeros.
with torch.no_grad():
    for p in m.parameters(): p[p.abs() < 1e-30] = 0
with torch.no_grad(): out = m(Xte)
acc = (out.argmax(1) == yte).float().mean().item()
print('test accuracy', acc, (out.argmax(1) == yte).sum().item(), 'of', ntest)
torch.onnx.export(m, (torch.zeros(1, 64),), 'data/digits.onnx', input_names=['image'], output_names=['scores'], opset_version=18, dynamo=False)
import onnx
g = onnx.load('data/digits.onnx'); onnx.checker.check_model(g)
print(onnx.printer.to_text(g)[:1500])
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
json.dump({'source': 'scikit-learn load_digits (UCI Optical Recognition of Handwritten Digits), pixels 0..16',
           'n': ntest, 'pixels': b64((Xte.numpy() * 16).astype('uint8')), 'labels': yte.tolist(),
           'torch': torch.__version__, 'scores': b64(out.numpy()), 'correct': int((out.argmax(1) == yte).sum())}, open('data/digits.json', 'w'))
torch.save(m.state_dict(), '/tmp/digits.pt')
