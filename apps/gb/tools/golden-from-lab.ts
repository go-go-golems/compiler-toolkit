// golden-from-lab.ts — the golden tables of tests/golden/, made with the lab's compiler (wesen/2026-12-04--gb-riscv32,
// lab GBRV-011's toolkit compiler, hir/tk/compile.js and hir/tk/encode.js), run read-only from a lab checkout.
//
//   GBRV_LAB=/path/to/lab node tools/golden-from-lab.ts [GAMES]        GAMES: sml,metroid2,sml2 (default all)
//
// For each game it takes the lab's own inputs: the ROM (tools/roms.ts), the training profiles
// ($GBRV_LAB/build/games/GAME/prof/*.txt) and the gb_t layout for RV32 ($GBRV_LAB/build/layout-rv32.json). It makes
// the region records as the lab does (hir/p4/records.js recordsOf, cap 32), compiles every region with the toolkit
// compiler and encodes it alone at BASE with the lab's runtime addresses SYMS, once without compressed instructions
// (norvc) and once with them and relaxation (rvc). It writes tests/golden/GAME.json: hashes of the inputs and, per
// region, [blocks, instructions, records CRC, norvc bytes, norvc CRC, rvc bytes, rvc CRC]. Only counts, sizes and
// hashes: nothing that could rebuild ROM bytes.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type * as Records from '../compiler/frontend/records.ts';
import type * as Discover from '../compiler/frontend/discover.ts';
import type { GbLayout } from '../compiler/frontend/module.ts';
import { readGbLayout } from './inputs.ts';
import { romPath, noRom } from './roms.ts';

// The lab's modules are CommonJS JavaScript (require gives `any`): the functions this tool calls, typed as ours that
// they match (records, discover) or by what the tool reads of them (the toolkit compiler and encoder).
interface LabCompile { compileRegionTk(rom: Uint8Array, rec: Records.RegionRecord, k: number, o: { L: GbLayout; tag: string }): { tm: unknown; fns: unknown } }
interface LabEncode { encodeModuleTk(tm: unknown, fns: unknown, o: { base: number; syms: Record<string, number>; rvc: boolean }): { size: number; bytes: Uint8Array } }
type LabRecords = Pick<typeof Records, 'recordsOf' | 'crc32'>;
type LabDiscover = Pick<typeof Discover, 'emptyProfile' | 'mergeProfile' | 'parseProfile'>;

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const lab = process.env.GBRV_LAB;
if (!lab) {
  console.error('set GBRV_LAB to a checkout of the lab (wesen/2026-12-04--gb-riscv32) with its build/ inputs');
  process.exit(2);
}
const req = createRequire(join(lab, 'package.json'));
const { compileRegionTk }: LabCompile = req('./hir/tk/compile.js');
const { encodeModuleTk }: LabEncode = req('./hir/tk/encode.js');
const { recordsOf, crc32 }: LabRecords = req('./hir/p4/records.js');
const D: LabDiscover = req('./recomp/discover.js');

export const ROMS: Readonly<Record<string, string>> = {
  sml: 'Super Mario Land (World) (Rev 1).gb',
  metroid2: 'Metroid II - Return of Samus (World).gb',
  sml2: 'Super Mario Land 2 - 6 Golden Coins (USA, Europe) (Rev 2).gb',
};
export const BASE = 0x4a000000;
export const SYMS = { gb_read_slow: 0x480946fa, gb_write_slow: 0x48094a00 };
const hex = (x: number) => (x >>> 0).toString(16).padStart(8, '0');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const games = (process.argv[2] ?? 'sml,metroid2,sml2').split(',');
const L = readGbLayout(join(lab, 'build/layout-rv32.json'));
const labRev = execFileSync('git', ['-C', lab, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
mkdirSync(join(repo, 'tests/golden'), { recursive: true });
for (const game of games) {
  const t0 = performance.now();
  const path = romPath(game);
  if (!path) throw new Error(`golden-from-lab: ${noRom(game)}`);
  const rom = new Uint8Array(readFileSync(path));
  const profDir = join(lab, 'build/games', game, 'prof');
  const profFiles = readdirSync(profDir).filter((f) => f.endsWith('.txt')).sort();
  const profile = D.emptyProfile();
  const profHash = createHash('sha256');
  for (const f of profFiles) {
    const text = readFileSync(join(profDir, f), 'utf8');
    profHash.update(`${f}\n${text}`);
    D.mergeProfile(profile, D.parseProfile(text));
  }
  const { regions, blocks } = recordsOf(rom, profile, 32);
  const tag = `${game}_p4`;
  /** [blocks, instructions, records CRC, norvc bytes, norvc CRC, rvc bytes, rvc CRC] */
  type Row = [number, number, string, number, string, number, string];
  const rows = regions.map((rec, k): Row => {
    const r = compileRegionTk(rom, rec, k, { L, tag });
    const a = encodeModuleTk(r.tm, r.fns, { base: BASE, syms: SYMS, rvc: false });
    const b = encodeModuleTk(r.tm, r.fns, { base: BASE, syms: SYMS, rvc: true });
    const insns = rec.reduce((s, x) => s + x[2], 0);
    return [rec.length, insns, hex(crc32(Buffer.from(JSON.stringify(rec)))), a.size, hex(crc32(a.bytes)), b.size, hex(crc32(b.bytes))];
  });
  const out = {
    game,
    rom: { file: ROMS[game], crc32: hex(crc32(rom)), size: rom.length },
    made: { by: 'tools/golden-from-lab.ts', lab: labRev, compiler: 'lab hir/tk (GBRV-011)' }, // (the tables in git name the .mjs, which made them)
    inputs: {
      profiles: profFiles,
      profilesSha256: profHash.digest('hex'),
      layout: L,
      layoutSha256: sha(JSON.stringify(L)),
      cap: 32,
      maxLen: 48,
      blocks: blocks.length,
      regionsSha256: sha(JSON.stringify(regions)),
    },
    encode: { base: hex(BASE), syms: Object.fromEntries(Object.entries(SYMS).map(([k, v]) => [k, hex(v)])) },
    totals: {
      regions: rows.length,
      norvc: rows.reduce((s, r) => s + r[3], 0),
      rvc: rows.reduce((s, r) => s + r[5], 0),
    },
    columns: ['blocks', 'insns', 'recordsCrc32', 'norvcBytes', 'norvcCrc32', 'rvcBytes', 'rvcCrc32'],
    regions: rows,
  };
  const text = JSON.stringify({ ...out, regions: [] }, null, 1).replace(/\[\]\n\}$/, '[\n') + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n}\n';
  writeFileSync(join(repo, 'tests/golden', `${game}.json`), text);
  console.log(`${game}: ${rows.length} regions, ${blocks.length} blocks; norvc ${out.totals.norvc} bytes, rvc ${out.totals.rvc} bytes; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
