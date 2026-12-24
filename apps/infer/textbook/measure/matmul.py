# measure/matmul.py: the same products in PyTorch on one core, for comparison. One short run.
import torch, time, json
torch.set_num_threads(1); r = {}
for n in (64, 256, 512, 1024):
    a, b, y = torch.randn(n, n), torch.randn(n, n), torch.empty(n, n); best = 1e9
    with torch.inference_mode():
        for _ in range(5): torch.mm(a, b, out=y)
        for _ in range(max(5, 200000 // n ** 2)):
            t = time.perf_counter_ns(); torch.mm(a, b, out=y); best = min(best, time.perf_counter_ns() - t)
    r[n] = 2 * n ** 3 / best
print(json.dumps(r))
