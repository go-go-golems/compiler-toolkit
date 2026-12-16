#!/usr/bin/env node
// harness/run.js — render a sketch headlessly so it can be checked and looked at.
//   node harness/run.js sketches/01-virtual/stepper.js [--t 0,1] [--param k=v …] [--steps 0,10,40] [--out dir]
// Exits non-zero if the sketch throws or a frame is a single flat colour.
require('./book-require.js');
const fs = require('fs'), path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const args = process.argv.slice(2), file = path.resolve(args[0]);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const params = {}; args.forEach((a, i) => { if (a === '--param') { const [k, v] = args[i + 1].split('='); params[k] = v; } });
const mod = require(file), meta = mod.meta || {}, [W, H] = meta.size || [480, 320];
const base = {}; for (const [k, v] of Object.entries(meta.params || {})) base[k] = v && typeof v === 'object' && 'value' in v ? v.value : v;
for (const [k, v] of Object.entries(params)) base[k] = typeof base[k] === 'number' ? +v : typeof base[k] === 'boolean' ? v === 'true' : v;
const out = opt('--out') || path.join(path.dirname(file), '_render'); fs.mkdirSync(out, { recursive: true });
const frames = [];
for (const t of (opt('--t') || '0').split(',').map(Number)) frames.push({ t, p: { ...base } });
if (opt('--steps')) for (const s of opt('--steps').split(',').map(Number)) frames.push({ t: 0, p: { ...base, step: s } });
let bad = 0;
for (const f of frames) {
  const cv = createCanvas(W * 2, H * 2), ctx = cv.getContext('2d'); ctx.scale(2, 2);
  const t0 = performance.now();
  const state = mod.setup ? mod.setup({ w: W, h: H, params: f.p }) : undefined;
  const tl = {}; mod.draw(ctx, { w: W, h: H, t: f.t, frame: 0, dt: 1 / 60, params: f.p, state, mouse: { x: W / 2, y: H / 2, down: false }, tl });
  const ms = performance.now() - t0;
  const d = ctx.getImageData(0, 0, W * 2, H * 2).data; let flat = true; for (let i = 4; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) { flat = false; break; }
  const name = `${path.basename(file, '.js')}-${'step' in f.p && f.p.step >= 0 ? 's' + f.p.step : 't' + f.t}${Object.entries(params).map(([k, v]) => `-${k}${v}`).join('')}.png`;
  fs.writeFileSync(path.join(out, name), cv.toBuffer('image/png'));
  console.log(`${name}  ${ms.toFixed(0)} ms  ${flat ? 'FLAT' : 'ok'}${tl.n != null ? `  timeline ${tl.k}/${tl.n}` : ''}`);
  if (flat) bad++;
}
process.exit(bad ? 1 : 0);
