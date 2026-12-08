// check.ts — the image loader on the games: each game's image (from its training profiles, as `gbrv image` makes it)
// placed by the C loader at three bases equals every region encoded directly there, and its block tables point every
// block at its region. Needs the ROMs (tools/roms.ts; a game without its ROM is skipped) and the profiles (tools/train.sh
// GAME, run when they are missing).
//
//   npm run image-check -- [GAMES] [--require-roms]  default sml,metroid2,sml2; exit 1 on any problem
import { join } from 'node:path';
import { recordsOf } from '../../compiler/frontend/records.ts';
import { buildTool, checkImage, repo, BASES } from './lib.ts';
import { checkedGame, checkArgs, readGbLayout } from '../../tools/inputs.ts';

const L = readGbLayout(join(repo, 'compiler', 'gb-layout-rv32.json'));
buildTool();
let bad = 0;
for (const game of (checkArgs[0] || 'sml,metroid2,sml2').split(',')) {
  const t0 = performance.now();
  const inputs = checkedGame(repo, game, 'image-check');
  if (!inputs) continue;
  const { rom, profile } = inputs;
  const { regions } = recordsOf(rom, profile, 32);
  const { stats, problems } = checkImage({ rom, regions, L, game });
  for (const p of problems.slice(0, 8)) console.log(`PROBLEM ${game}: ${p}`);
  bad += problems.length;
  console.log(`${game}: ${stats.regions} regions, ${stats.blocks} blocks, code ${stats.code} bytes, image ${stats.size} bytes, relocations ${JSON.stringify(stats.relocs)}; placed at ${BASES.map((b) => b.toString(16)).join(', ')}: ${problems.length} problems; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
process.exit(bad ? 1 : 0);
