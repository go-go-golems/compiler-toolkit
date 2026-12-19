// Figure 7.5 — one translation by the software MMU, from a real run of `sparse` on the Paging kernel: the virtual
// address 0xFF0010 splits into a page number and an offset; the page number selects an entry of the process's page
// table in frame 0; the entry's high half is the frame; frame and offset make the physical address. The table is drawn
// as it was at that access, from the snapshot the trace records.
const S = require('../_svg.js');
const T = require('book:lib/mmu-07'), Q = require('book:lib/programs-07'), M = require('book:lib/mem7');
const hex = (v, n = 6) => '0x' + (v >>> 0).toString(16).padStart(n, '0');
module.exports = () => {
  // the table as it was at the access (the run's snapshot), not after the process ended and the kernel cleared it
  const r = T.trace(Q.sparse, { snapshots: true }), i = r.accesses.findIndex((x) => x.kind === 'r' && x.va === 0xff0010), a = r.accesses[i], k = r.k, p = k.procs[0];
  const ptes = r.tables[i].procs[0].ptes, pte = (v) => ptes[v];
  const fault = k.events.find((x) => x.kind === 1 && x.va === a.va);          // the store's page fault that filled entry 255
  const vpn = a.va >>> 16, off = a.va & 0xffff, e = pte(vpn), frame = e >>> 16;
  let b = S.text(16, 16, 'the load of sparse at the virtual address ' + hex(a.va), 'lbl mut');
  // the virtual address, as two fields
  b += S.text(16, 44, 'virtual address', 'mut');
  b += S.rect(110, 30, 90, 22, 'f-sel acc', 'stroke-width="1"') + S.text(155, 45, `page ${vpn}`, 'acc', 'middle', S.mono);
  b += S.rect(200, 30, 110, 22, 'f-fill2') + S.text(255, 45, `offset ${hex(off, 4)}`, '', 'middle', S.mono);
  b += S.text(155, 66, 'bits 16–23', 'mut', 'middle', 'font-size="9.5"') + S.text(255, 66, 'bits 0–15', 'mut', 'middle', 'font-size="9.5"');
  // the page table: entries 0, 1, …, 255 of process 1, in frame 0 at address pt
  const tx = 110, ty = 96, rows = [0, 1, 2, null, 254, 255];
  b += S.text(16, ty + 40, 'page table', 'mut') + S.text(16, ty + 54, `in frame 0,`, 'mut', 'start', 'font-size="9.5"') + S.text(16, ty + 66, `at ${hex(p.pt, 4)}`, 'mut', 'start', 'font-size="9.5"');
  b += S.text(16, ty + 8, '', 'mut');
  rows.forEach((v, i) => {
    const y = ty + i * 20;
    if (v === null) { b += S.text(tx + 100, y + 14, `⋮  (${254 - 3} entries, all 0: not present)`, 'mut', 'middle'); return; }
    const ev = pte(v), on = v === vpn;
    b += S.rect(tx, y, 200, 20, on ? 'f-sel acc' : 'f-paper', on ? 'stroke-width="1"' : '');
    b += S.text(tx + 6, y + 14, String(v), on ? 'acc' : 'mut', 'start', S.mono) + S.text(tx + 40, y + 14, hex(ev, 8), on ? 'acc' : '', 'start', S.mono);
    b += S.text(tx + 194, y + 14, ev & M.PTE.PRESENT ? `frame ${ev >>> 16}, ${ev & M.PTE.WRITABLE ? 'writable' : 'read-only'}` : 'not present', on ? 'acc' : 'mut', 'end', 'font-size="9.5"');
  });
  b += S.path(`M155 52 V78 H96 V${ty + 5 * 20 + 10} H${tx - 2}`, 'acc', 1.2, 'fill="none" marker-end="url(#ara)"');
  // physical memory: frames 0, 1, 2
  const fx = 420, fy = 40;
  b += S.text(fx, fy - 6, 'physical memory: frames of 65,536 bytes', 'mut');
  [[0, 'page tables'], [1, 'page 0 of sparse'], [2, 'page 255 of sparse']].forEach(([f, s], i) => {
    const y = fy + i * 44, on = f === frame;
    b += S.rect(fx, y, 240, 38, on ? 'f-sel acc' : 'f-fill', on ? 'stroke-width="1"' : '');
    b += S.text(fx + 8, y + 16, `frame ${f}: ${hex(f * 65536)} to ${hex(f * 65536 + 65535)}`, on ? 'acc' : '', 'start', S.mono + ' font-size="9.5"');
    b += S.text(fx + 8, y + 31, s, 'mut', 'start', 'font-size="9.5"');
  });
  b += S.path(`M${tx + 200} ${ty + 5 * 20 + 10} C ${fx - 40} ${ty + 5 * 20 + 10}, ${fx - 50} ${fy + 2 * 44 + 19}, ${fx} ${fy + 2 * 44 + 19}`, 'acc', 1.2, 'fill="none" marker-end="url(#ara)"');
  // the result
  const pa = a.pa;
  b += S.text(fx, fy + 3 * 44 + 22, 'physical address', 'mut');
  b += S.rect(fx, fy + 3 * 44 + 30, 240, 24, 'f-sel acc', 'stroke-width="1"') + S.text(fx + 120, fy + 3 * 44 + 46, `${hex(frame << 16)} | ${hex(off, 4)} = ${hex(pa)}`, 'acc', 'middle', S.mono);
  b += S.text(tx, ty + 6 * 20 + 14, `before the store's page fault: ${hex(fault.before, 8)}`, 'mut', 'start', 'font-size="9.5"');
  b += S.text(16, ty + 6 * 20 + 36, `With the MMU, sparse uses 2 frames and 1 KiB of page table. Without it, its linear memory must be 256 pages,`, 'mut');
  b += S.text(16, ty + 6 * 20 + 51, `${(256 * 65536).toLocaleString('en-US')} bytes, for the address ${hex(a.va)} to exist.`, 'mut');
  return S.svg(680, ty + 6 * 20 + 62, b);
};
if (require.main === module) process.stdout.write(module.exports());
