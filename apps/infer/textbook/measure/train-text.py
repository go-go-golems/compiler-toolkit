# measure/train-text.py: train the book's third network, which continues text, on the prose of this book.
#   python3 measure/train-text.py [steps]      → /tmp/text.pt, data/text-train.json
# Characters in, scores for the next character out. Two blocks, width 64, four heads, at most 128 characters.
import re, sys, json, math, glob, time, numpy as np, torch, torch.nn as nn
torch.manual_seed(5); np.random.seed(5); torch.set_num_threads(2)
CHARS = " \nabcdefghijklmnopqrstuvwxyz0123456789.,:;-()'?+=/"
def prose():
    out = []
    for f in sorted(glob.glob('chapters/0*.md') + glob.glob('chapters/1[0-3]*.md')):
        s = open(f).read(); s = re.sub(r'```.*?```', '', s, flags=re.S); s = re.sub(r'<!--.*?-->', '', s, flags=re.S); s = re.sub(r'\{\{.*?\}\}', '7', s)
        s = re.sub(r'^\|.*$', '', s, flags=re.M); s = re.sub(r'\]\([^)]*\)', '', s); s = s.lower().replace('’', "'").replace('µ', 'u').replace('×', 'x').replace('–', '-').replace('−', '-')
        s = ''.join(c for c in s if c in CHARS); s = re.sub(r' +', ' ', s); s = re.sub(r' ?\n\s*', '\n', s); out.append(s)
    return out
parts = prose(); held = parts[-1]; train = ''.join(parts[:-1]); ids = lambda s: torch.tensor([CHARS.index(c) for c in s])
A, B = ids(train), ids(held); V, D, H, N, L = len(CHARS), 64, 4, 128, 2; print('characters', len(A), 'held out', len(B), 'alphabet', V, flush=True)
class Block(nn.Module):
    def __init__(s): super().__init__(); s.n1 = nn.LayerNorm(D); s.n2 = nn.LayerNorm(D); s.q = nn.Linear(D, D, bias=False); s.k = nn.Linear(D, D, bias=False); s.v = nn.Linear(D, D, bias=False); s.o = nn.Linear(D, D, bias=False); s.f = nn.Linear(D, 4 * D); s.g = nn.Linear(4 * D, D)
    def forward(s, x):
        b, t, _ = x.shape; h = s.n1(x); q, k, v = (m(h).reshape(b, t, H, D // H).transpose(1, 2) for m in (s.q, s.k, s.v))
        a = (q @ k.transpose(2, 3) / math.sqrt(D // H)).masked_fill(torch.ones(t, t, dtype=torch.bool).triu(1), -1e9).softmax(-1)
        x = x + s.o((a @ v).transpose(1, 2).reshape(b, t, D)); return x + s.g(torch.relu(s.f(s.n2(x))))
class Text(nn.Module):
    def __init__(s): super().__init__(); s.w = nn.Embedding(V, D); s.p = nn.Embedding(N, D); s.b = nn.ModuleList(Block() for _ in range(L)); s.n = nn.LayerNorm(D); s.out = nn.Linear(D, V, bias=False)
    def forward(s, i):
        x = s.w(i) + s.p(torch.arange(i.shape[1]))
        for b in s.b: x = b(x)
        return s.out(s.n(x))
def judge(m):
    with torch.no_grad():
        n = (len(B) - 1) // N; x = B[:n * N].reshape(n, N); y = B[1:n * N + 1].reshape(n, N); p = torch.cat([m(c) for c in x.split(32)]); return nn.functional.cross_entropy(p.reshape(-1, V), y.reshape(-1)).item(), (p.argmax(-1) == y).float().mean().item()
if __name__ == '__main__':
    steps = int(sys.argv[1]) if len(sys.argv) > 1 else 6000; m = Text(); print('weights', sum(p.numel() for p in m.parameters()), flush=True)
    opt = torch.optim.AdamW(m.parameters(), lr=3e-3, weight_decay=0.03, betas=(0.9, 0.98)); sched = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, steps, pct_start=0.05); best = 9; t0 = time.time()
    for i in range(steps):
        at = torch.randint(len(A) - N - 1, (32,)); x = torch.stack([A[k:k + N] for k in at]); y = torch.stack([A[k + 1:k + N + 1] for k in at]); loss = nn.functional.cross_entropy(m(x).reshape(-1, V), y.reshape(-1)); opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(), 1); opt.step(); sched.step()
        if i % 500 == 499:
            e, r = judge(m); print(i + 1, round(loss.item(), 3), 'held out', round(e, 3), round(100 * r, 1), '%', int(time.time() - t0), 's', flush=True)
            if e < best: best = e; torch.save(m.state_dict(), '/tmp/text.pt'); json.dump({'chars': CHARS, 'loss': e, 'right': r, 'steps': i + 1, 'train': len(A), 'held': len(B)}, open('data/text-train.json', 'w'))
