// games.mjs — the inputs of the checks on the games (tests/golden, tests/image): a game's ROM (tools/roms.mjs: never in
// git) and its training profiles (build/games/GAME/prof, made by tools/train.sh when missing). Without the ROMs the
// checks skip, saying why; with --require-roms (the gate's), a missing ROM is an error.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../compiler/frontend/discover.js';
import { romPath, noRom } from '../tools/roms.mjs';

export const app = join(dirname(fileURLToPath(import.meta.url)), '..');

/** the command line without --require-roms */
export const args = process.argv.slice(2).filter((a) => a !== '--require-roms');
const requireRoms = process.argv.includes('--require-roms');

/** { rom, profile } for GAME, training it first when it has no profiles; null (after a skip line) without its ROM */
export function gameInputs(game, what) {
  const path = romPath(game);
  if (!path) {
    if (requireRoms) throw new Error(`${what} ${game}: ${noRom(game)} (--require-roms)`);
    console.log(`${what} ${game}: SKIP: ${noRom(game)}`);
    return null;
  }
  const profDir = join(app, 'build/games', game, 'prof');
  if (!existsSync(profDir) || !readdirSync(profDir).some((f) => f.endsWith('.txt')))
    execFileSync(join(app, 'tools', 'train.sh'), [game], { cwd: app, stdio: ['ignore', 'inherit', 'inherit'] });
  const profile = D.emptyProfile();
  for (const f of readdirSync(profDir).filter((f) => f.endsWith('.txt')).sort())
    D.mergeProfile(profile, D.parseProfile(readFileSync(join(profDir, f), 'utf8')));
  return { rom: new Uint8Array(readFileSync(path)), profile };
}
