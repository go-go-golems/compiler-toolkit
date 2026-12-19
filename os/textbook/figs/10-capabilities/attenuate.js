// Figure 10.3 — attenuation on OS-5, from a real run of P.attenuate: a key with read, write and dup rights is copied
// with dup(read + dup), and that copy with dup(all rights); then a one-byte write is tried through each key. The
// rights of a copy are the intersection of what was asked and what the original holds.
const S = require('../_svg.js');
const P = require('book:lib/programs-10');
const { names } = require('book:lib/os5');
module.exports = () => {
  const k = P.bootAttenuate(); k.run();
  const p = k.procs[0], res = P.results(k, 'p', 5), keys = p.handles;
  const asked = ['', 'read+dup', 'all'], writes = [res[2], res[3], res[4]];
  let b = S.text(16, 18, 'three keys to /tmp/log in one process', 'lbl mut');
  keys.forEach((e, i) => {
    const x = 16 + i * 226, y = 36;
    b += S.rect(x, y, 180, 56, i ? 'f-paper' : 'f-fill');
    b += S.text(x + 10, y + 18, `key ${i}`, 'b') + S.text(x + 10, y + 36, names(e.rights), '', 'start', S.mono);
    b += S.text(x + 10, y + 50, i ? `dup(key ${i - 1}, ${asked[i]})` : 'given at spawn', 'mut', 'start', 'font-size="10"');
    if (i) b += S.arrow(x - 44, y + 28, x - 4, y + 28, 'ink', 1.2);
    const ok = writes[i] >= 0;
    b += S.text(x + 10, y + 82, `write → ${ok ? writes[i] + ' byte' : writes[i] === -13 ? '−13 EACCES' : writes[i]}`, ok ? '' : 'acc', 'start', S.mono);
  });
  b += S.text(16, 150, `asking for all rights in the second dup returned read+dup: a copy can drop rights, never add them`, 'acc');
  b += S.text(16, 168, `the file afterwards: ${JSON.stringify(k.text('/tmp/log'))}, one byte, written through key 0`, 'mut');
  return S.svg(680, 180, b);
};
if (require.main === module) process.stdout.write(module.exports());
