// Figure 7.3 — a page table with one level and with three. Left: the book's software MMU (§7.7): a 24-bit address
// is an 8-bit page number and a 16-bit offset, and one table of 256 four-byte entries maps the pages of `sparse`.
// Right: RISC-V's Sv39: a 39-bit address is three 9-bit indices and a 12-bit offset into a 4,096-byte hardware page;
// a tree of 512-entry tables maps two pages far apart. The table counts and sizes are computed from the addresses.
const S = require('../_svg.js');
const hex = (v, n) => '0x' + v.toString(16).padStart(n, '0');
// Sv39: the tables a set of virtual addresses needs, one root, one table per distinct prefix below it
function sv39(vas) {
  const idx = (va) => [Math.floor(va / 2 ** 30) % 512, Math.floor(va / 2 ** 21) % 512, Math.floor(va / 2 ** 12) % 512];
  const l1 = new Set(vas.map((v) => idx(v)[0])), l0 = new Set(vas.map((v) => idx(v).slice(0, 2).join('/')));
  return { idx, tables: 1 + l1.size + l0.size, bytes: (1 + l1.size + l0.size) * 4096, flat: 2 ** 27 * 8 };
}
const VAS = [0x1000, 2 ** 39 - 0x1000];
module.exports = () => {
  let b = '';
  // left: one level
  b += S.text(16, 16, 'one level: this chapter’s table (§7.7)', 'lbl mut');
  b += S.rect(16, 28, 70, 20, 'f-sel acc', 'stroke-width="1"') + S.text(51, 42, 'page: 8', 'acc', 'middle', 'font-size="9.5"');
  b += S.rect(86, 28, 120, 20, 'f-fill2') + S.text(146, 42, 'offset: 16 bits', '', 'middle', 'font-size="9.5"');
  b += S.text(96, 62, 'a 24-bit virtual address', 'mut', 'start', 'font-size="9.5"');
  const rows = [[0, 'frame 1'], [1, ''], [null, ''], [254, ''], [255, 'frame 2']];
  rows.forEach(([v, f], i) => {
    const y = 76 + i * 18;
    if (v === null) { b += S.text(110, y + 13, '⋮', 'mut', 'middle'); return; }
    b += S.rect(60, y, 120, 18, f ? 'f-paper' : 'f-fill', '') + S.text(66, y + 13, String(v), 'mut', 'start', 'font-size="9.5"') + S.text(174, y + 13, f || 'not present', f ? '' : 'mut', 'end', 'font-size="9.5"');
    if (f) b += S.arrow(180, y + 9, 228, y + 9, 'ink', 1);
  });
  b += S.text(232, 89, 'frame 1', '', 'start', 'font-size="9.5"') + S.text(232, 161, 'frame 2', '', 'start', 'font-size="9.5"');
  b += S.path(`M30 48 V${76 + 4 * 18 + 9} H58`, 'acc', 1, 'fill="none" marker-end="url(#ara)"');
  b += S.text(16, 184, '256 entries of 4 bytes: one table of 1 KiB,', 'mut', 'start', 'font-size="9.5"') + S.text(16, 197, 'whatever pages the process uses', 'mut', 'start', 'font-size="9.5"');
  // right: Sv39
  const t = sv39(VAS), x0 = 330;
  b += S.text(x0, 16, 'three levels: RISC-V Sv39', 'lbl mut');
  const fields = [['L2: 9', 60], ['L1: 9', 60], ['L0: 9', 60], ['offset: 12 bits', 96]];
  let fx = x0; fields.forEach(([s, w], i) => { b += S.rect(fx, 28, w, 20, i < 3 ? 'f-sel acc' : 'f-fill2', i < 3 ? 'stroke-width="1"' : '') + S.text(fx + w / 2, 42, s, i < 3 ? 'acc' : '', 'middle', 'font-size="9.5"'); fx += w; });
  b += S.text(x0, 62, 'a 39-bit virtual address; the tree is walked by L2, then L1, then L0', 'mut', 'start', 'font-size="9.5"');
  // the tree for the two addresses
  const box = (x, y, s, sub) => S.rect(x, y, 86, 30, 'f-paper') + S.text(x + 43, y + 13, s, '', 'middle', 'font-size="9.5"') + S.text(x + 43, y + 25, sub, 'mut', 'middle', 'font-size="8.5"');
  const [a, c] = VAS.map((v) => t.idx(v));
  b += box(x0, 100, 'root', '512 entries');
  b += box(x0 + 120, 76, 'level 1', `from root[${a[0]}]`) + box(x0 + 120, 136, 'level 1', `from root[${c[0]}]`);
  b += box(x0 + 240, 76, 'level 0', `[${a[1]}] → page`) + box(x0 + 240, 136, 'level 0', `[${c[1]}] → page`);
  b += S.arrow(x0 + 86, 110, x0 + 120, 92, 'ink', 1) + S.arrow(x0 + 86, 120, x0 + 120, 150, 'ink', 1);
  b += S.arrow(x0 + 206, 91, x0 + 240, 91, 'ink', 1) + S.arrow(x0 + 206, 151, x0 + 240, 151, 'ink', 1);
  b += S.text(x0, 184, `two pages far apart, ${hex(VAS[0], 10)} and ${hex(VAS[1], 10)}: ${t.tables} tables of 4,096 bytes,`, 'mut', 'start', 'font-size="9.5"');
  b += S.text(x0, 197, `${(t.bytes / 1024).toFixed(0)} KiB, where one flat table of 2^27 entries of 8 bytes would be ${t.flat / 2 ** 30} GiB`, 'acc', 'start', 'font-size="9.5"');
  return S.svg(680, 206, b);
};
module.exports.sv39 = sv39; module.exports.VAS = VAS;
if (require.main === module) process.stdout.write(module.exports());
