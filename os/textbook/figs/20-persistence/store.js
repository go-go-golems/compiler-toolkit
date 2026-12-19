// Figure 20.1 — OS-11's single-level store. Top: what one node holds while it runs, inside the persistence boundary
// (dashed), and what lies outside it. Bottom: the records the store holds after the boot checkpoint and the
// checkpoint at tick 10 of the office run, read from the store's log, with their sizes on disk.
const S = require('../_svg.js');
const { office } = require('book:lib/os11');
module.exports = () => {
  const w = office({ every: 10 }).run({ until: 11 });   // the end of tick 10: the moment of epoch 1
  const R = w.nodes.A.store.records(), L = w.nodes.A.store.log;
  let b = '';
  // the running node
  b += S.rect(12, 20, 470, 150, '', 'fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="5 3"');
  b += S.text(22, 36, 'inside the store: everything the kernel runs', 'lbl mut');
  const procs = ['count', 'producer', 'consumer'];
  procs.forEach((name, i) => {
    const x = 26 + i * 150, p = w.nodes.A.proc(name);
    b += S.rect(x, 46, 136, 70, 'f-paper');
    b += S.text(x + 8, 62, name, 'b');
    b += S.text(x + 8, 78, `machine: pc, stack, locals`, 'mut', 'start', 'font-size="9.5"');
    b += S.text(x + 8, 92, `steps so far ${p.machine.counters.steps}`, 'mut', 'start', 'font-size="9.5"');
    b += S.rect(x + 8, 98, 120, 12, 'f-fill');
    b += S.text(x + 12, 107.5, p.machine.memory.length ? `linear memory, ${p.machine.memory.length / 1024} blocks` : 'no linear memory', 'mut', 'start', 'font-size="9"');
  });
  b += S.rect(26, 126, 286, 32, 'f-fill2') + S.text(34, 146, 'kernel: channel producer → consumer, its queue, the tick', '', 'start', 'font-size="10"');
  b += S.rect(322, 126, 136, 32, 'f-fill2') + S.text(330, 146, 'code, by content hash', '', 'start', 'font-size="10"');
  // outside
  b += S.text(500, 36, 'outside: not in any checkpoint', 'lbl mut');
  for (const [i, t] of ['the screen (what the user saw)', 'the wall clock', 'other machines and their links'].entries()) b += S.rect(500, 46 + i * 38, 168, 30, 'f-paper', 'stroke="currentColor" stroke-width="0.8" stroke-dasharray="2 2"') + S.text(510, 65 + i * 38, t, '', 'start', 'font-size="10"');
  // the log, one row per checkpoint
  const y0 = 214;
  b += S.text(12, y0 - 12, 'the store: an append-only log of records, one row per checkpoint (size on disk in bytes)', 'lbl mut');
  b += S.arrow(500, 170, 500, y0 - 4, 'ink', 1) + S.text(506, 188, 'checkpoint: write, then commit', 'mut');
  const H = 46, W0 = 72;
  const rows = {}; R.forEach((r, i) => { const e = r.type === 'code' ? 0 : r.epoch; (rows[e] ||= []).push([r, L[i].length]); });
  Object.entries(rows).forEach(([e, list], j) => {
    const y = y0 + j * (H + 10);
    b += S.text(12, y + 27, `epoch ${e}`, 'b');
    list.forEach(([r, n], k) => {
      const x = 66 + k * (W0 + 2), hot = r.type === 'commit';
      b += S.rect(x, y, W0, H, hot ? 'f-sel acc' : r.type === 'block' ? 'f-fill2' : 'f-fill', hot ? 'stroke-width="1"' : '');
      b += S.text(x + 5, y + 14, r.type, hot ? 'acc b' : 'b', 'start', 'font-size="9.5"');
      b += S.text(x + 5, y + 27, r.type === 'proc' ? r.name : r.type === 'block' ? `${r.proc} #${r.i}` : r.type === 'code' ? 'a module' : r.type === 'kernel' ? (r.tick < 0 ? 'before tick 0' : `tick ${r.tick}`) : 'it counts', hot ? 'acc' : '', 'start', 'font-size="9.5"');
      b += S.text(x + 5, y + 40, `${n} B`, hot ? 'acc' : 'mut', 'start', 'font-size="9"');
    });
  });
  const yb = y0 + Object.keys(rows).length * (H + 10) + 8;
  b += S.text(12, yb, 'Epoch 0 is the boot image: no block of memory differs from zero yet. Epoch 1 writes only the two blocks that changed.', 'mut');
  return S.svg(680, yb + 8, b);
};
if (require.main === module) process.stdout.write(module.exports());
