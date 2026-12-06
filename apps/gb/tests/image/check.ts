// check.mjs — the image loader on the games: each game's image (from its training profiles, as `gbrv image` makes it)
// placed by the C loader at three bases equals every region encoded directly there, and its block tables point every
// block at its region. Needs the ROMs (roms/) and the profiles (tools/train.sh GAME).
//
//   node tests/image/check.mjs [GAMES]        default sml,metroid2,sml2; exit 1 on any problem
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as D from '../../compiler/frontend/discover.ts';
import { recordsOf } from '../../compiler/frontend/records.ts';
import { buildTool, checkImage, repo, BASES } from './lib.ts';
import { readGames, readGbLayout } from '../../tools/inputs.ts';

const games = readGames(join(repo, 'games.json'));
const L = readGbLayout(join(repo, 'compiler', 'gb-layout-rv32.json'));
buildTool();
let bad = 0;
for (const game of (process.argv[2] || 'sml,metroid2,sml2').split(',')) {
  const t0 = performance.now();
  const rom = new Uint8Array(readFileSync(join(repo, 'roms', games[game].rom)));
  const profDir = join(repo, 'build/games', game, 'prof');
  const profile = D.emptyProfile();
  for (const f of readdirSync(profDir).filter((f) => f.endsWith('.txt')).sort())
    D.mergeProfile(profile, D.parseProfile(readFileSync(join(profDir, f), 'utf8')));
  const { regions } = recordsOf(rom, profile, 32);
  const { stats, problems } = checkImage({ rom, regions, L, game });
  for (const p of problems.slice(0, 8)) console.log(`PROBLEM ${game}: ${p}`);
  bad += problems.length;
  console.log(`${game}: ${stats.regions} regions, ${stats.blocks} blocks, code ${stats.code} bytes, image ${stats.size} bytes, relocations ${JSON.stringify(stats.relocs)}; placed at ${BASES.map((b) => b.toString(16)).join(', ')}: ${problems.length} problems; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
process.exit(bad ? 1 : 0);
