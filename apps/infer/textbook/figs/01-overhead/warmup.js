// Figure 1.2: the time of every request from the first one after the process starts.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured');
module.exports = () => {
  const a = P.axes({ x: 62, y: 30, w: 470, h: 190, xr: [1, 5000], yr: [200, 3e6], xt: [1, 10, 100, 1000], yt: [1e3, 1e4, 1e5, 1e6], xl: 'request number', yl: 'time of that request', yf: P.time });
  let s = a.s;
  for (const [k, cls, name] of [['eager', 'ink', 'lib/eager.js'], ['wasm', 'acc', 'Wasm, built ahead']]) {
    const w = M.warm[k]; s += P.poly(w.map(([n, t]) => [a.X(n), a.Y(t)]), cls, 1.3); const last = w[w.length - 1];
    s += S.text(a.X(5000) + 8, a.Y(k === 'eager' ? M.steps.eager : last[1]) + 3, name, k === 'wasm' ? 'acc' : '');
    s += P.dot(a.X(1), a.Y(w[0][1]), k === 'wasm' ? 'f-acc' : 'f-ink') + S.text(a.X(1) + 10, a.Y(w[0][1]) + (k === 'eager' ? -6 : 14), P.time(w[0][1]), k === 'wasm' ? 'acc' : '');
  }
  return S.svg(680, 256, s);
};
