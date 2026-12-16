// Figure 14.3 — state transfer at the swap of the quiescent run: version 1's snapshot (the input), version 2's memory
// after meter1to2, and what version 2 would read in version 1's bytes. All three read from the run (lib/liveupdate14.js).
const S = require('../_svg.js');
const { runMeter } = require('book:lib/liveupdate14');
function data() {
  const k = runMeter({}), u = k.updates[0];
  const raw = runMeter({ state: 'raw' }).updates[0];
  return { tick: u.swapped, old: u.snapshot.memory.slice(0, 12), nu: u.after.slice(0, 12), raw: raw.after.slice(0, 12), copied: u.copied, rawCopied: raw.copied };
}
module.exports = () => {
  const d = data(), cw = 24, X0 = 150;
  const word = (bytes, i) => new DataView(Uint8Array.from(bytes.slice(4 * i, 4 * i + 4)).buffer).getInt32(0, true);
  let b = '';
  const row = (y, title, sub, bytes, names, hot = -1) => {
    let s = S.text(16, y + 14, title, 'b') + S.text(16, y + 28, sub, 'mut');
    bytes.forEach((v, i) => { const w = Math.floor(i / 4); s += S.rect(X0 + i * cw + w * 10, y, cw, 20, w === hot ? 'f-sel acc' : names[w] ? 'f-fill2' : 'f-fill', w === hot ? 'stroke-width="1"' : '') + S.text(X0 + i * cw + w * 10 + cw / 2, y + 14, v.toString(16).padStart(2, '0'), w === hot ? 'acc' : '', 'middle', S.mono); });
    names.forEach((n, w) => { if (!n) return; const x = X0 + w * (4 * cw + 10); s += S.text(x + 2 * cw, y + 36, `${n} @${4 * w} = ${word(bytes, w)}`, w === hot ? 'acc' : '', 'middle'); });
    return s;
  };
  b += S.text(X0, 14, 'bytes 0–11 of linear memory, four to a word', 'lbl mut');
  b += row(26, 'version 1', `snapshot, tick ${d.tick}`, d.old, ['count', 'total', null]);
  b += row(126, 'version 2', 'after meter1to2', d.nu, ['count', 'peak', 'total']);
  b += row(226, 'version 2', 'given the old bytes', d.raw, ['count', 'peak', 'total'], 1);
  // arrows of the transfer, from the input words to the output words
  const cx = (w) => X0 + w * (4 * cw + 10) + 2 * cw;
  b += S.arrow(cx(0), 66, cx(0), 124, 'ink', 1.2) + S.text(cx(0) + 6, 98, 'copied', 'mut');
  b += S.arrow(cx(1), 66, cx(2) - 6, 124, 'ink', 1.2) + S.text(cx(1) + 52, 92, 'moved 4 → 8', 'mut');
  b += S.text(cx(1) - 8, 112, '0', 'b', 'end') + S.arrow(cx(1) - 4, 108, cx(1), 124, 'ink', 1.2);
  b += S.text(470, 46, `meter1to2 copies ${d.copied} bytes:`, 'mut') + S.text(470, 60, 'reads 2 words, writes 3', 'mut');
  b += S.text(470, 246, `a raw copy moves ${d.rawCopied.toLocaleString('en-US')} bytes`, 'mut') + S.text(470, 260, 'and misreads the total as the peak', 'acc');
  return S.svg(680, 280, b);
};
module.exports.data = data;
