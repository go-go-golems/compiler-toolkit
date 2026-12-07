// check.ts — the compiler against the golden tables: the synthetic program, then every region of every game, machine code with and without
// compressed instructions, size and CRC equal to tests/golden/GAME.json (made with the lab's compiler,
// tools/golden-from-lab.ts). Needs the ROMs (tools/roms.ts; a game without its ROM is skipped) and the training
// profiles (tools/train.sh GAME, run when they are missing).
//
// A diagnostic, not a gate: a compiler or toolkit change may change the machine code (the monorepo's AGENTS.md, "Gates");
// what it must keep is behaviour (npm test, make cpu-test, npm run image-check, tools/gbrv.py compare on the board).
//
//   npm run golden -- [GAMES] [SEL] [--require-roms] GAMES: sml,metroid2,sml2 (default all); SEL: all | a-b | k,k,...
// Exit 1 on any difference; the first differences are printed.
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordsOf, crc32 } from '../../compiler/frontend/records.ts';
import { compileRegion } from '../../compiler/compile.ts';
import { encode } from '../../compiler/rv32/encode.ts';
import { checkedGame, checkArgs, readGolden } from '../../tools/inputs.ts';
import { syntheticRows } from '../compiler/synthetic.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hex = (x: number) => (x >>> 0).toString(16).padStart(8, '0');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const [gamesArg = 'sml,metroid2,sml2', sel = 'all'] = checkArgs;
let bad = 0;
// the synthetic program (tests/compiler/synthetic.ts; no ROM needed), its machine code as of the import from the lab:
// per region [blocks, instructions, norvc bytes, norvc CRC, rvc bytes, rvc CRC]. It was a gate in tests/compiler until
// PR #19's review; now it is part of this diagnostic.
const SYNTHETIC = [
  [21, 269, 3880, '13ca4e8b', 3136, '1b4acdfa'],
  [1, 1, 60, '30069845', 52, '91f30873'],
];
{
  const { rows } = syntheticRows();
  const same = JSON.stringify(rows) === JSON.stringify(SYNTHETIC);
  if (!same) (bad++, console.log(`DIFF synthetic: ${JSON.stringify(rows)} pinned ${JSON.stringify(SYNTHETIC)}`));
  console.log(`synthetic: ${rows.length} regions, ${same ? 0 : 'some'} differ`);
}
for (const game of gamesArg.split(',')) {
  const gold = readGolden(join(repo, 'tests/golden', `${game}.json`));
  const inputs = checkedGame(repo, game, 'golden');
  if (!inputs) continue;
  const { rom, profile } = inputs;
  if (hex(crc32(rom)) !== gold.rom.crc32) throw new Error(`${game}: ROM CRC ${hex(crc32(rom))}, the table has ${gold.rom.crc32}`);
  const { regions } = recordsOf(rom, profile, gold.inputs.cap);
  const recOk = sha(JSON.stringify(regions)) === gold.inputs.regionsSha256;
  let list = [...regions.keys()];
  if (/^\d+-\d+$/.test(sel)) {
    const [a, b] = sel.split('-').map(Number);
    list = list.filter((k) => k >= a && k <= b);
  } else if (sel !== 'all') list = sel.split(',').map(Number);
  const base = parseInt(gold.encode.base, 16);
  const syms = Object.fromEntries(Object.entries(gold.encode.syms).map(([k, v]) => [k, parseInt(v, 16)]));
  const t0 = performance.now();
  let diffs = 0;
  for (const k of list) {
    const rec = regions[k];
    const r = compileRegion(rom, rec, k, { L: gold.inputs.layout, tag: `${game}_p4` });
    const a = encode(r.tm, r.fns, { base, syms, rvc: false });
    const b = encode(r.tm, r.fns, { base, syms, rvc: true });
    const row = [rec.length, rec.reduce((s, x) => s + x[2], 0), hex(crc32(new TextEncoder().encode(JSON.stringify(rec)))), a.size, hex(crc32(a.bytes)), b.size, hex(crc32(b.bytes))];
    if (JSON.stringify(row) !== JSON.stringify(gold.regions[k])) {
      diffs++;
      if (bad++ < 8) console.log(`DIFF ${game} r${k}: ${JSON.stringify(row)} golden ${JSON.stringify(gold.regions[k])}`);
    }
  }
  console.log(`${game}: records ${recOk ? 'equal' : 'DIFFER'}; ${list.length} regions, ${diffs} differ; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  if (!recOk) bad++;
}
process.exit(bad ? 1 : 0);
