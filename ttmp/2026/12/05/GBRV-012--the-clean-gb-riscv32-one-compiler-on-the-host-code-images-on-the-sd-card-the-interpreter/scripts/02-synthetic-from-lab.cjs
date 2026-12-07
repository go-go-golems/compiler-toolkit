// 02-synthetic-from-lab.cjs — tests/compiler/synthetic.mjs's program compiled by the LAB's compiler (hir/tk), so the rows
// pinned in tests/compiler/compile.test.mjs have an oracle other than this repository's own compiler.
//   GBRV_LAB=<lab checkout at 714a976> node ttmp/.../scripts/02-synthetic-from-lab.cjs
const path = require('path');
const fs = require('fs');
const LAB = process.env.GBRV_LAB;
if (!LAB) throw new Error('set GBRV_LAB to a lab checkout');
const D = require(path.join(LAB, 'recomp/discover.js'));
const { recordsOf, crc32 } = require(path.join(LAB, 'hir/p4/records.js'));
const { compileRegionTk } = require(path.join(LAB, 'hir/tk/compile.js'));
const { encodeModuleTk } = require(path.join(LAB, 'hir/tk/encode.js'));
const rom = new Uint8Array(0x8000);
rom.set([0x00, 0xc3, 0x50, 0x01], 0x100);
rom.set([0x3e, 0x10, 0x47, 0x05, 0x20, 0xfd], 0x150);
rom.set([0xea, 0x00, 0xc0, 0xcd, 0x60, 0x01, 0xc3, 0x50, 0x01], 0x156);
rom.set([0x21, 0x00, 0xc1, 0x7e, 0x3c, 0x77, 0xc9], 0x160);
const gold = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../../../tests/golden/sml.json'), 'utf8'));
const base = parseInt(gold.encode.base, 16);
const syms = Object.fromEntries(Object.entries(gold.encode.syms).map(([k, v]) => [k, parseInt(v, 16)]));
const hex = (x) => (x >>> 0).toString(16).padStart(8, '0');
const { regions } = recordsOf(rom, D.emptyProfile(), 32);
const rows = regions.map((rec, k) => {
  const r = compileRegionTk(rom, rec, k, { L: gold.inputs.layout, tag: 'synth' });
  const a = encodeModuleTk(r.tm, r.fns, { base, syms, rvc: false });
  const b = encodeModuleTk(r.tm, r.fns, { base, syms, rvc: true });
  return [rec.length, rec.reduce((s, x) => s + x[2], 0), a.size, hex(crc32(a.bytes)), b.size, hex(crc32(b.bytes))];
});
console.log(JSON.stringify({ regions, rows }));
