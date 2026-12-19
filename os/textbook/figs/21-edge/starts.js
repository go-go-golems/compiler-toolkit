// Figure 21.1 — one request for ada (body "hello") served three ways by OS-12: cold, from the snapshot, warm.
// Bars are steps to scale (init in red); the right column is bytes copied into the new instance.
const S = require('../_svg.js');
const P = require('book:lib/programs-21'), { OS12 } = require('book:lib/os12');
function measure() {
  const one = (start, n) => { const os = new OS12({ start, keepAlive: 100000, reset: true }); os.deploy('ada', { src: P.crc, burst: 1e6, cap: 1e6 }); for (let k = 0; k < n; k++) os.submit({ at: k * 100000, tenant: 'ada', input: 'hello' }); return os.run().requests[n - 1]; };
  return { cold: one('cold', 1), snapshot: one('snapshot', 1), warm: one('snapshot', 2) };
}
module.exports = () => {
  const M = measure(), rows = [['cold', M.cold, 'new instance from the module, then init'], ['snapshot', M.snapshot, 'new instance from the pre-initialized module'], ['warm', M.warm, 'an idle instance kept from the last request']];
  const x0 = 120, W = 400, sc = W / M.cold.steps, bx = 600;
  let b = S.text(x0, 18, 'steps before the response (to scale)', 'lbl mut') + S.text(bx, 18, 'bytes copied', 'lbl mut');
  rows.forEach(([name, r, what], i) => {
    const y = 34 + i * 62, f = (n) => n.toLocaleString('en-US');
    b += S.text(16, y + 15, name, 'b');
    const wi = r.initSteps * sc, wh = Math.max(1.5, (r.steps - r.initSteps) * sc);
    if (wi) b += S.rect(x0, y, wi, 22, 'f-acc', 'stroke="none"');
    b += S.rect(x0 + wi, y, wh, 22, 'f-ink', 'stroke="none"');
    b += S.text(r.initSteps ? x0 + wi + wh + 6 : x0 + wh + 6, y + 15, r.initSteps ? f(r.steps) : `${f(r.steps)} steps`, r.initSteps ? 'b' : 'b');
    b += S.text(x0, y + 37, r.initSteps ? `init ${f(r.initSteps)} (red) + handle ${f(r.steps - r.initSteps)}; ${r.crossings} crossings` : `handle only; ${r.crossings} crossings`, r.initSteps ? 'acc' : 'mut');
    b += S.text(x0, y + 51, what, 'mut');
    b += S.text(bx + 50, y + 15, f(r.bytes), 'b', 'end');
  });
  return S.svg(680, 34 + 3 * 62, b);
};
module.exports.measure = measure;
if (require.main === module) process.stdout.write(module.exports());
