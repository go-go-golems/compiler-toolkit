# measure/train-mine.py: the network that "somebody brings" in Chapter 18: noisy pictures, and four operators that the compiler does not have.
#   python3 measure/train-mine.py      → data/mine.onnx, data/mine.json
import json, base64, numpy as np, torch, torch.nn as nn, onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as TP
from sklearn.datasets import load_digits
torch.manual_seed(3); np.random.seed(7); torch.set_num_threads(2)
d = load_digits(); X = (d.data / 16).astype('float32'); y = d.target; order = np.random.permutation(len(X)); X, y = X[order], y[order]; ntest = 360
big = torch.from_numpy(np.repeat(np.repeat(X.reshape(-1, 8, 8), 4, axis=1), 4, axis=2)[:, None]); Y = torch.from_numpy(y); Xtr, Ytr, Xte, Yte = big[ntest:], Y[ntest:], big[:ntest], Y[:ntest]
def noise(x, g):                                      # one pixel in seven becomes black or white
    r = torch.rand(x.shape, generator=g); return torch.where(r < 0.07, torch.zeros(()), torch.where(r > 0.93, torch.ones(()), x))
def median(x): return nn.functional.pad(x, (1, 1, 1, 1)).unfold(2, 3, 1).unfold(3, 3, 1).reshape(*x.shape, 9).median(-1).values
def largest(x, k): return torch.where(x >= x.topk(k, dim=1).values[:, k - 1:k], x, torch.zeros(()))
class Mine(nn.Module):
    def __init__(s):
        super().__init__(); s.c1 = nn.Conv2d(1, 8, 5, padding=2, bias=False); s.n1 = nn.BatchNorm2d(8); s.c2 = nn.Conv2d(8, 16, 3, padding=1, bias=False); s.n2 = nn.BatchNorm2d(16); s.c3 = nn.Conv2d(16, 16, 3, padding=1, bias=False); s.n3 = nn.BatchNorm2d(16); s.c4 = nn.Conv2d(16, 32, 3, padding=1, bias=False); s.n4 = nn.BatchNorm2d(32); s.W = nn.Parameter(torch.randn(32, 10) * 0.2); s.b = nn.Parameter(torch.zeros(10))
    def forward(s, x):
        hs, pool = nn.functional.hardswish, lambda t: nn.functional.max_pool2d(t, 2)
        x = pool(hs(s.n1(s.c1(median(x))))); x = hs(s.n2(s.c2(x))); x = pool(x + largest(s.n3(s.c3(x)), 4)); x = torch.relu(s.n4(s.c4(x))); return x.mean((2, 3)) @ s.W + s.b
m = Mine(); g = torch.Generator().manual_seed(1); epochs = 24; opt = torch.optim.AdamW(m.parameters(), lr=4e-3, weight_decay=1e-3); sched = torch.optim.lr_scheduler.OneCycleLR(opt, 1e-2, epochs * (len(Xtr) // 64 + 1)); tg = torch.Generator().manual_seed(360); Nte = noise(Xte, tg)
for e in range(epochs):
    m.train()
    for i in torch.randperm(len(Xtr)).split(64):
        if len(i) < 8: continue
        opt.zero_grad(); nn.functional.cross_entropy(m(noise(Xtr[i], g)), Ytr[i]).backward(); opt.step(); sched.step() if sched.last_epoch < sched.total_steps - 1 else None
    m.eval()
    with torch.no_grad(): p = m(Nte)
    if e % 6 == 5: print(e, int((p.argmax(1) == Yte).sum()), flush=True)
with torch.no_grad(): out = m(Nte); right = int((out.argmax(1) == Yte).sum())
S = {k: v.numpy() for k, v in m.state_dict().items() if 'num_batches' not in k}; init = [nh.from_array(np.ascontiguousarray(v), k) for k, v in S.items()] + [nh.from_array(np.array([2, 3], dtype='int64'), 'axes')]
n = lambda op, i, o, **a: h.make_node(op, i, [o], name=o, **a); bn = lambda i, x, o: n('BatchNormalization', [x, f'n{i}.weight', f'n{i}.bias', f'n{i}.running_mean', f'n{i}.running_var'], o, epsilon=1e-5); conv = lambda i, x, o, p, k: n('Conv', [x, f'c{i}.weight'], o, pads=[p] * 4, strides=[1, 1], dilations=[1, 1], group=1, kernel_shape=[k, k]); pool = lambda x, o: n('MaxPool', [x], o, kernel_shape=[2, 2], strides=[2, 2])
nodes = [n('MedianFilter', ['picture'], 'clean', domain='my.lab'), conv(1, 'clean', 'a1', 2, 5), bn(1, 'a1', 'a2'), n('HardSwish', ['a2'], 'a3'), pool('a3', 'a4'), conv(2, 'a4', 'b1', 1, 3), bn(2, 'b1', 'b2'), n('HardSwish', ['b2'], 'b3'), conv(3, 'b3', 'd1', 1, 3), bn(3, 'd1', 'd2'), n('KeepLargest', ['d2'], 'd3', domain='my.lab', k=4), n('Add', ['b3', 'd3'], 'd4'), pool('d4', 'd5'), conv(4, 'd5', 'e1', 1, 3), bn(4, 'e1', 'e2'), n('Relu', ['e2'], 'e3'), n('ReduceMean', ['e3', 'axes'], 'e4', keepdims=0), n('MatMul', ['e4', 'W'], 'e5'), n('Add', ['e5', 'b'], 'scores')]
model = h.make_model(h.make_graph(nodes, 'mine', [h.make_tensor_value_info('picture', TP.FLOAT, [1, 1, 32, 32])], [h.make_tensor_value_info('scores', TP.FLOAT, [1, 10])], init), opset_imports=[h.make_opsetid('', 18), h.make_opsetid('my.lab', 1)], ir_version=8, producer_name='pytorch'); onnx.save(model, 'data/mine.onnx')
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode(); K = 60
json.dump({'right': right, 'of': ntest, 'weights': int(sum(v.size for v in S.values())), 'pictures': b64((Nte[:K, 0].numpy() * 255).round().astype('uint8')), 'labels': Yte[:K].tolist(), 'scores': b64(m(torch.from_numpy((Nte[:K].numpy() * 255).round().astype('float32') / 255)).detach().numpy()), 'all': b64((Nte[:, 0].numpy() * 255).round().astype('uint8')), 'allLabels': Yte.tolist()}, open('data/mine.json', 'w')); print('right', right, 'of', ntest, 'weights', sum(v.size for v in S.values()))
