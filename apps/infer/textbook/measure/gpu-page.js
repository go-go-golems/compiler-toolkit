async () => {
  const req = minirtPlay.loader(), G = req('book:lib/gpu'), W = req('book:lib/wgsl'), { randomTensor } = req('book:lib/netlang'), I = req('book:lib/ir4'), { tensor } = req('book:lib/tensor'), d = await G.open(); if (!d) return { kernels: { none: { ok: false, why: G.reason() } } };
  const worst = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0), out = { adapter: d.label, kernels: {}, times: {} };
  const check = async (name, k, args, want, tol) => { const got = await G.run(d, k, args.map((t) => t.data)), e = worst(want, got); out.kernels[name] = { ok: e <= tol && got.length === want.length, numbers: want.length, worst: e }; };
  const x = randomTensor([1, 10000], 1); await check('relu', W.relu(10000), [x], I.MEANING.relu([x]).data, 0);
  for (const [M, N, wx, wy] of [[64, 64, 8, 8], [37, 101, 64, 1], [37, 101, 4, 16]]) { const a = randomTensor([M, N], 2); await check(`transpose ${M} x ${N}, workgroup ${wx} x ${wy}`, W.transpose(M, N, wx, wy), [a], I.MEANING.transpose([a], { perm: [1, 0] }).data, 0); }
  const s = randomTensor([1, 5000], 3), part = Array.from({ length: 20 }, (_, g) => s.data.slice(g * 256, g * 256 + 256).reduce((p, q) => p + q, 0)); await check('sum of 5,000 in groups of 256', W.sum(5000), [s], part, 1e-4);
  for (const [M, K, N] of [[1, 64, 32], [41, 37, 29], [64, 64, 64]]) { const a = randomTensor([M, K], 4), b = randomTensor([K, N], 5); await check(`matmul ${M} x ${K} x ${N}`, W.matmul(M, K, N), [a, b], I.MEANING.matmul([a, b]).data, 1e-4); }
  // when does submit return, and when is the work done?
  const k = W.matmul(256, 256, 256), p = await G.compile(d, k.code), bs = [G.upload(d, randomTensor([256, 256], 6).data), G.upload(d, randomTensor([256, 256], 7).data), G.upload(d, new Float32Array(65536))], t = []; for (let i = 0; i < 9; i++) t.push(await G.timed(d, () => G.launch(d, p, bs, k.groups))); t.sort((a, b) => a.done - b.done); out.times.matmul256 = t[4];
  { const c = [W.relu(64), W.sum(256), W.matmul(8, 8, 8)].map((q) => q.code), ms = []; for (const q of c) { const a = performance.now(); await G.compile(d, q + `// ${Math.random()}\n`); ms.push(performance.now() - a); } out.times.compile = ms.sort((a, b) => a - b)[1]; }
  out.profile = await G.profile(d); return out;
}
