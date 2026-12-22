// tools/try-sketches.js: open every sketch with every value a reader can give it, click all over it, and report what throws
// or draws something that is not a number. Run after changing a sketch or a library.
process.env.BOOK_ROOT = require('path').join(__dirname, '..'); require('../../../../os/textbook/harness/book-require.js');
const fs = require('fs'), path = require('path'), { createCanvas } = require('@napi-rs/canvas');
const root = path.join(__dirname, '..', 'sketches'), only = process.argv.slice(2); let bad = 0, runs = 0; const seed = (() => { let s = 1; return () => (s = (s * 48271) % 2147483647) / 2147483647; })();
for (const dir of fs.readdirSync(root)) for (const f of fs.readdirSync(path.join(root, dir)).filter((x) => x.endsWith('.js'))) {
  const id = `${dir}/${f.slice(0, -3)}`; if (only.length && !only.some((o) => id.includes(o))) continue;
  const m = require(path.join(root, dir, f)), [w, h] = m.meta.size, spec = m.meta.params, base = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, v.value])), cases = [{}]; let slow = 0;
  for (const [k, s] of Object.entries(spec)) for (const v of s.options || (typeof s.value === 'boolean' ? [true, false] : [s.min, s.max, (s.min + s.max) / 2])) cases.push({ [k]: s.step === 1 ? Math.round(v) : v });
  for (let i = 0; i < 25; i++) cases.push(Object.fromEntries(Object.entries(spec).map(([k, s]) => { const o = s.options || (typeof s.value === 'boolean' ? [true, false] : null); const v = o ? o[Math.floor(seed() * o.length)] : s.min + Math.round(seed() * (s.max - s.min) / (s.step || 1)) * (s.step || 1); return [k, v]; })));
  const cv = createCanvas(w, h), real = cv.getContext('2d'), odd = new Set();
  const ctx = new Proxy(real, { get: (t, k) => { const v = t[k]; if (typeof v !== 'function') return v; return (...a) => { if (['fillRect', 'strokeRect', 'moveTo', 'lineTo', 'arc', 'fillText'].includes(k) && a.some((x) => typeof x === 'number' && !Number.isFinite(x))) odd.add(k); if (k === 'fillText' && /NaN|undefined|Infinity/.test(a[0]) && !m.meta.nan) odd.add(`text "${a[0]}"`); return v.apply(t, a); }; }, set: (t, k, v) => { t[k] = v; return true; } });
  for (const c of cases) {
    const params = { ...base, ...c }, mouse = { x: -1e4, y: -1e4, down: false };
    try {
      const t0 = performance.now(), state = m.setup ? m.setup({ w, h, params }) : undefined, env = { w, h, t: seed() * 30, params, state, mouse, tl: {} }; m.draw(ctx, env); slow = Math.max(slow, performance.now() - t0); runs++;
      for (let i = 0; i < 12; i++) { mouse.x = seed() * w; mouse.y = seed() * h; for (const type of ['down', 'move', 'up']) { mouse.down = type !== 'up'; if (m.pointer) m.pointer({ w, h, t: 0, params, state, mouse }, type); } m.draw(ctx, { ...env, tl: {} }); }
    } catch (e) { bad++; console.log(`${id} ${JSON.stringify(c)}: ${String(e.stack).split('\n').slice(0, 2).join(' ')}`); break; }
    if (odd.size) { bad++; console.log(`${id} ${JSON.stringify(c)}: draws ${[...odd]}`); break; }
  }
  if (slow > 400) console.log(`${id}: ${slow.toFixed(0)} ms for one change`);
}
console.log(`${runs} settings, ${bad} problems`); process.exit(bad ? 1 : 0);
