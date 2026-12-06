// 45-pie-board-fixture.ts — CTK-009 S4: packages/rv32's test fixture of board results (test/fixtures/pie-board.json)
// from the records of 40-pie-probe.ts: the first case of each sem record (two per instruction variant: cases 0 and
// 18 of the 36) and every mem record, so the unit tests replay measured PIE behaviour without the board.
//
//   node 45-pie-board-fixture.ts OUT.json SEM.jsonl MEM.jsonl...
import { readFileSync, writeFileSync } from 'node:fs';

const [out, sem, ...mems] = process.argv.slice(2);
const read = (f: string) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);
const semRows: unknown[] = [];
for (const r of read(sem!)) {
  if (r.trapped) throw new Error(`${r.name}: trapped`);
  semRows.push([r.name, r.pre ?? '', r.op, r.input.slice(0, 160), r.output.slice(0, 192)]);
}
const memRows: unknown[] = [];
for (const f of mems)
  for (const r of read(f)) {
    if (r.trapped) throw new Error(`${r.name}: trapped`);
    memRows.push([r.op, r.offset, r.x, r.pat ?? 0x40, r.q0in, r.q1in, r.q0, r.q1, r.q2, r.regDelta, r.sarBytes, r.buffer]);
  }
const doc = {
  source: 'CTK-009 S4, board session 1 (2026-12-06), ESP32-P4 v1.3: records of scripts/40-pie-probe.ts sem and mem',
  sem: 'name, pre, op, input (q0-q3, a2-a5: 80 bytes), output (q0-q3, a2-a5, SAR, SAR_BYTES, CFG, FFT_BIT_WIDTH: 96 bytes)',
  mem: 'op, offset, a3, pattern, q0 in, q1 in, q0, q1, q2, a2 delta, SAR_BYTES, buffer (64 bytes of pattern + i at a 16-aligned base, a2 = base + offset)',
  semRows,
  memRows,
};
writeFileSync(out!, JSON.stringify(doc).replace(/\],\[/g, '],\n[') + '\n');
console.log(`${semRows.length} sem cases, ${memRows.length} mem probes`);
