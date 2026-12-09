(() => {
  const out = [];
  for (const vr of a.variants()) {
    const v = a.variant(vr.variant);
    for (const n of v.functions()) {
      const f = v.function(n);
      for (const r of q.run(f.sites().where(s => s.slot >= 0 && !/^JumpLoop/.test(s.text)).select("key", "slot", "text", "feedback"), { maxRows: 5000 }).rows)
        out.push({ kernel: vr.variant, fn: f.id, ...r });
    }
  }
  return out;
})()
