# measure/train-pictures.py: train the book's second network and write it out.
#   python3 measure/train-pictures.py      → data/pictures.onnx, data/pictures.json (PyTorch's scores)
# A small convolutional network with a residual connection in each of two blocks. Its input is the digit pictures of
# train.py, enlarged: every pixel becomes 4 × 4 pixels, so a picture is 32 × 32. It is written the way such code often is,
# from parts that disagree about where the channels go, and exported without the exporter's own clean-up.
import json, base64, sys, numpy as np, torch, torch.nn as nn
from sklearn.datasets import load_digits
torch.manual_seed(11); np.random.seed(7); torch.set_num_threads(2)
d = load_digits(); X = (d.data / 16).astype('float32'); y = d.target
order = np.random.permutation(len(X)); X, y = X[order], y[order]; ntest = 360     # the same split as train.py
big = np.repeat(np.repeat(X.reshape(-1, 8, 8), 4, axis=1), 4, axis=2)[..., None]   # [N, 32, 32, 1], channel last
Xtr, ytr, Xte, yte = map(torch.from_numpy, (big[ntest:], y[ntest:], big[:ntest], y[:ntest]))

class Block(nn.Module):                                   # channels first
    def __init__(s, c):
        super().__init__(); s.c1 = nn.Conv2d(c, c, 3, padding=1, bias=False); s.n1 = nn.BatchNorm2d(c); s.c2 = nn.Conv2d(c, c, 3, padding=1, bias=False); s.n2 = nn.BatchNorm2d(c)
    def forward(s, x): return torch.relu(x + s.n2(s.c2(torch.relu(s.n1(s.c1(x))))))
class Mix(nn.Module):                                     # one matrix product over the channels, written channels last
    def __init__(s, a, b): super().__init__(); s.W = nn.Parameter(torch.randn(a, b) * (2 / a) ** 0.5); s.b = nn.Parameter(torch.zeros(b))
    def forward(s, x): return (x.permute(0, 2, 3, 1) @ s.W + s.b).permute(0, 3, 1, 2)
class Pictures(nn.Module):
    def __init__(s):
        super().__init__()
        s.register_buffer('mean', torch.tensor(0.3)); s.register_buffer('std', torch.tensor(0.38))
        s.c1 = nn.Conv2d(1, 8, 5, padding=2, bias=False); s.n1 = nn.BatchNorm2d(8); s.a = Block(8)
        s.c2 = nn.Conv2d(8, 16, 3, stride=2, padding=1, bias=False); s.n2 = nn.BatchNorm2d(16); s.b = Block(16)
        s.m1 = Mix(16, 32); s.m2 = Mix(32, 32); s.W = nn.Parameter(torch.randn(32, 10) * 0.2); s.v = nn.Parameter(torch.zeros(10)); s.t = nn.Parameter(torch.tensor(0.5))
    def forward(s, x):
        x = ((x - s.mean) / s.std).permute(0, 3, 1, 2)
        x = s.a(torch.relu(s.n1(s.c1(x)))); x = s.b(torch.relu(s.n2(s.c2(x))))
        x = torch.relu(s.m2(torch.relu(s.m1(x))))
        return (x.mean((2, 3)) @ s.W + s.v) * torch.exp(s.t)

def shifted(x, r=4):                                      # move each picture by up to r pixels
    out = torch.zeros_like(x); dy, dx = np.random.randint(-r, r + 1, 2)
    a, b = slice(max(0, dy), 32 + min(0, dy)), slice(max(0, dx), 32 + min(0, dx)); c, e = slice(max(0, -dy), 32 + min(0, -dy)), slice(max(0, -dx), 32 + min(0, -dx)); out[:, a, b] = x[:, c, e]; return out
m = Pictures(); epochs = int(sys.argv[1]) if len(sys.argv) > 1 else 40; opt = torch.optim.AdamW(m.parameters(), lr=4e-3, weight_decay=1e-3); sched = torch.optim.lr_scheduler.OneCycleLR(opt, 1e-2, epochs * 23)
for epoch in range(epochs):
    m.train()
    for i in torch.randperm(len(Xtr)).split(64):
        if len(i) < 8: continue
        opt.zero_grad(); nn.functional.cross_entropy(m(shifted(Xtr[i])), ytr[i]).backward(); opt.step(); sched.step() if sched.last_epoch < sched.total_steps - 1 else None
    m.eval()
    with torch.no_grad(): p = m(Xte)
    if epoch % 5 == 4 or epoch == epochs - 1: print(epoch, (p.argmax(1) == yte).sum().item())
with torch.no_grad(): out = m(Xte); right = int((out.argmax(1) == yte).sum())
print('right', right, 'of', ntest, 'weights', sum(p.numel() for p in m.parameters()))
import warnings; warnings.filterwarnings('ignore')
torch.onnx.export(m, (torch.zeros(1, 32, 32, 1),), 'data/pictures.onnx', input_names=['picture'], output_names=['scores'], opset_version=18, dynamo=False, do_constant_folding=False, training=torch.onnx.TrainingMode.PRESERVE)
import onnx; g = onnx.load('data/pictures.onnx'); onnx.checker.check_model(g)
for n in g.graph.node: print(n.op_type, list(n.input), '->', list(n.output), {a.name: onnx.helper.get_attribute_value(a) for a in n.attribute})
print([(t.name, list(t.dims), t.data_type) for t in g.graph.initializer])
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
json.dump({'torch': torch.__version__, 'correct': right, 'scores': b64(out.numpy())}, open('data/pictures.json', 'w')); torch.save(m.state_dict(), '/tmp/pictures.pt')
