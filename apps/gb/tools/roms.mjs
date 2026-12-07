// roms.mjs — where the games' ROMs are. They are never in git (copyrighted): each machine keeps them outside the
// repository, in the first of
//   $GB_ROMS                              a directory of your own
//   $CTK_THIRD_PARTY/gb-roms              the third-party directory of the monorepo's hosts (uu: ~/ctk-uu/_third_party)
//   <repository>/../_third_party/gb-roms  the default third-party directory, beside the checkout (as apps/c's)
// that exists, each ROM named as in games.json. ROMs are untrusted input: they are read, never run from.
//
//   node tools/roms.mjs dir       the directory (exit 1, with the places looked at, when there is none)
//   node tools/roms.mjs GAME      the path of GAME's ROM (exit 1 when it is missing)
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
export const games = JSON.parse(readFileSync(join(app, 'games.json'), 'utf8'));

/** the places looked at, in order */
export function romDirs() {
  const dirs = [];
  if (process.env.GB_ROMS) dirs.push(resolve(process.env.GB_ROMS));
  if (process.env.CTK_THIRD_PARTY) dirs.push(join(resolve(process.env.CTK_THIRD_PARTY), 'gb-roms'));
  dirs.push(resolve(app, '..', '..', '..', '_third_party', 'gb-roms'));
  return dirs;
}

/** the ROM directory, or null */
export function romDir() {
  return romDirs().find((d) => existsSync(d)) ?? null;
}

/** GAME's ROM path, or null when there is no ROM directory or the ROM is not in it */
export function romPath(game) {
  if (!games[game]) throw new Error(`gb: no game '${game}' in games.json`);
  const d = romDir();
  const p = d && join(d, games[game].rom);
  return p && existsSync(p) ? p : null;
}

/** why there is no ROM for GAME, one line for a skip message */
export function noRom(game) {
  const d = romDir();
  return d
    ? `no ROM for ${game} ('${games[game].rom}') in ${d}`
    : `no ROM directory (set GB_ROMS, or put the ROMs in $CTK_THIRD_PARTY/gb-roms; looked at ${romDirs().join(', ')})`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what] = process.argv.slice(2);
  if (what === 'dir') {
    const d = romDir();
    if (!d) {
      console.error(`gb: ${noRom()}`);
      process.exit(1);
    }
    console.log(d);
  } else if (what) {
    const p = romPath(what);
    if (!p) {
      console.error(`gb: ${noRom(what)}`);
      process.exit(1);
    }
    console.log(p);
  } else {
    console.error('usage: node tools/roms.mjs dir|GAME');
    process.exit(2);
  }
}
