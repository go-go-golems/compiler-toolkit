// Walkthrough 7.1 — copy-on-write fork, from a real run of `forker` on the Paging kernel (lib/mmu-07.js trace with
// snapshots). Each frame shows the page tables of parent and child (pages 0 to 3), the frames they point to with
// their reference counts and the byte at the start of each, and the bytes the kernel has copied.
const S = require('../_svg.js');
const T = require('book:lib/mmu-07'), Q = require('book:lib/programs-07'), M = require('book:lib/mem7');
module.exports = () => {
  const r = T.trace(Q.forker, { snapshots: true }), k = r.k, acc = r.accesses;
  const firstChildWrite = acc.findIndex((a) => a.pid === 2 && a.kind === 'w'), parentWrite = acc.findIndex((a, i) => a.pid === 1 && a.kind === 'w' && i >= r.forks[0].at);
  // a snapshot does not carry memory: the letter in each frame is read from the end state, except where it changed
  const letterAt = (f, when) => { if (when.changed && when.changed[f]) return when.changed[f]; return String.fromCharCode(k.phys[f * 65536]) || '?'; };
  const draw = (snap, { mark = {}, note, changed = {}, child = true }) => {
    let b = '';
    const tab = (x, pid, title) => {
      b += S.text(x, 18, title, 'lbl mut');
      const pr = snap.procs.find((p) => p.pid === pid);
      for (let v = 0; v < 4; v++) {
        const y = 28 + v * 30, e = pr ? pr.ptes[v] : 0, on = mark[`${pid}:${v}`];
        b += S.rect(x, y, 150, 24, on ? 'f-sel acc' : 'f-paper', on ? 'stroke-width="1"' : '');
        const fl = e & M.PTE.PRESENT ? `frame ${e >>> 16}, ${e & M.PTE.WRITABLE ? 'writable' : e & M.PTE.COW ? 'read-only, COW' : 'read-only'}` : 'not present';
        b += S.text(x + 6, y + 16, `page ${v}`, on ? 'acc' : 'mut', 'start', 'font-size="9.5"') + S.text(x + 144, y + 16, fl, on ? 'acc' : '', 'end', 'font-size="9.5"');
      }
    };
    tab(16, 1, 'parent: page table');
    if (child) tab(514, 2, 'child: page table');
    // frames 1 to 6
    b += S.text(250, 18, 'frames, with reference counts', 'lbl mut');
    for (let f = 1; f <= 6; f++) {
      const y = 28 + (f - 1) * 20, refs = snap.refs[f], on = mark[`f${f}`];
      if (!refs) { b += S.rect(250, y, 170, 16, 'f-paper', 'stroke-dasharray="2 2" stroke="currentColor" stroke-width="0.5"') + S.text(258, y + 12, `frame ${f}: free`, 'mut', 'start', 'font-size="9.5"'); continue; }
      b += S.rect(250, y, 170, 16, on ? 'f-sel acc' : 'f-fill2', on ? 'stroke-width="1"' : '');
      b += S.text(258, y + 12, `frame ${f}: '${letterAt(f, { changed })}'`, on ? 'acc' : '', 'start', S.mono + ' font-size="9.5"') + S.text(414, y + 12, `refs ${refs}`, on ? 'acc' : 'mut', 'end', 'font-size="9.5"');
    }
    // arrows from table entries to frames
    for (const pr of snap.procs) for (let v = 0; v < 4; v++) {
      const e = pr.ptes[v]; if (!(e & M.PTE.PRESENT) || (pr.pid === 2 && !child)) continue;
      const f = e >>> 16, y1 = 40 + v * 30, y2 = 36 + (f - 1) * 20, on = mark[`${pr.pid}:${v}`];
      b += pr.pid === 1 ? S.line(166, y1, 248, y2, on ? 'acc' : 'mut', on ? 1.4 : 0.8) : S.line(512, y1, 422, y2, on ? 'acc' : 'mut', on ? 1.4 : 0.8);
    }
    b += S.text(16, 160, `bytes copied so far: ${snap.stats.bytesCopied.toLocaleString('en-US')}`, 'b') + S.text(220, 160, `frames in use: ${snap.stats.framesUsed}`, 'mut');
    if (note) b += S.text(16, 178, note, 'mut', 'start', 'font-size="9.5"');
    return S.svg(680, 186, b);
  };
  const before = r.tables[r.forks[0].at - 1], fork = r.forks[0].after, pw = r.tables[parentWrite], cw = r.tables[firstChildWrite];
  const pf = pw.procs[0].ptes[3] >>> 16, cf = cw.procs[1].ptes[2] >>> 16;
  return {
    title: 'Copy-on-write fork: one copy instead of four',
    frames: [
      { svg: draw(before, { child: false, changed: { 3: 'C', 4: 'D' }, note: 'the parent has written A, B, C and D at the start of its four pages: four page faults, four zeroed frames' }),
        caption: `The parent has written one letter at the start of each of its four pages. Each first write found the page not present and faulted, and the kernel gave it a zeroed frame, frames 1 to 4. Nothing has been copied. Next: \`call $fork\`.` },
      { svg: draw(fork, { mark: { '1:0': 1, '1:1': 1, '1:2': 1, '1:3': 1, '2:0': 1, '2:1': 1, '2:2': 1, '2:3': 1 }, changed: { 3: 'C', 4: 'D' }, note: 'fork copied the page table, 1 KiB, and no page: every entry is now read-only, marked copy-on-write, in both tables' }),
        caption: 'The kernel forks. The child gets a copy of the page table, and every present entry in both tables loses its writable flag and gains the copy-on-write flag. Each frame now has two references. The fork copied 1 KiB of table and no page at all. The kernel also empties both processes\' TLBs, because the tables changed.' },
      { svg: draw(pw, { mark: { '1:3': 1, [`f${pf}`]: 1 }, changed: { 3: 'C', [pf]: 'y' }, note: `the parent's write to page 3 faulted: frame 4 had 2 references, so the kernel copied it to frame ${pf}` }),
        caption: `The parent continues first and writes \`y\` to page 3. Its entry is read-only, so the translation function calls \`os.fault\` with kind 1. The entry is marked copy-on-write and frame 4 has two references, so the kernel copies frame 4 to a new frame, ${pf}, points the parent's entry at it, writable, and drops frame 4's count to 1: 65,536 bytes copied.` },
      { svg: draw(r.exits[0].after, { mark: { '1:0': 1, '1:1': 1, '1:2': 1, '1:3': 1, f1: 1, f2: 1, f3: 1 }, changed: { 3: 'C' }, note: `the parent ended: its entries are cleared, frame ${pf} is free, frames 1 to 3 drop to one reference` }),
        caption: `The parent reads its four pages, prints \`ABCy\` and ends. The kernel gives back its references: its four entries are cleared, frame ${pf}, its own copy, returns to the free list, and frames 1 to 3 drop to one reference each. Frame 4 already had one, the child's. The child has not run since the fork.` },
      { svg: draw(cw, { mark: { '2:2': 1, f3: 1 }, changed: { 3: 'x' }, note: 'the child\'s write to page 2 faulted too, but frame 3 had one reference left: no copy, only the writable flag' }),
        caption: `The child resumes from the fork, with 0 as its result, and writes \`x\` to page 2. The entry is copy-on-write, so the write faults, but frame 3 now has a single reference, the child's own: the kernel only sets the writable flag. Nothing is copied. The child prints \`ABxD\`.` },
      { svg: draw(r.tables[r.tables.length - 1], { note: `in all: ${k.stats.bytesCopied.toLocaleString('en-US')} bytes copied, at most ${k.stats.peakFrames} frames in use; an eager fork copies all four pages, 262,144 bytes, and needs 8 frames` }),
        caption: `The child's last read. In all one page was copied, 65,536 bytes, against the 262,144 an eager fork copies before either process runs again, and at most ${k.stats.peakFrames} frames were in use at once instead of 8. A page is copied only when it is written while someone else still shares it.` },
    ],
  };
};
if (require.main === module) { const w = module.exports(); console.log(w.frames.map((f) => f.caption).join('\n')); }
