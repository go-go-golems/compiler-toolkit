// inputs.ts — the repository's inputs, read and checked: games.json, a gb_t layout (compiler/gb-layout-rv32.json,
// the lab's build/layout-rv32.json), the golden tables (tests/golden/GAME.json, written by tools/golden-from-lab.ts),
// and a game's ROM (from the ROM directory, tools/roms.ts) and training profiles (readGame; checkedGame for the checks on
// the games, which skip a game without its ROM). Each JSON reader parses to `unknown` and checks the fields the tests
// and tools read; a file that lacks one is an error that names the file and the field.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as D from '../compiler/frontend/discover.ts';
import { asGbLayout } from '../compiler/frontend/module.ts';
import type { GbLayout } from '../compiler/frontend/module.ts';
import { romPath, noRom } from './roms.ts';

/** a game of games.json: its title, its ROM's file name in the ROM directory (tools/roms.ts), the start keys the training runs press */
export interface Game { title: string; rom: string; start?: string }
/** what the tests read of a golden table */
export interface GoldenTable {
  rom: { file: string; crc32: string; size: number };
  inputs: { layout: GbLayout; cap: number; regionsSha256: string };
  encode: { base: string; syms: Record<string, string> };
  /** per region: [blocks, instructions, records CRC, norvc bytes, norvc CRC, rvc bytes, rvc CRC] */
  regions: unknown[][];
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** x.k, checked by `ok`; `what` names the file and the path to x */
function field<T>(x: unknown, k: string, ok: (v: unknown) => v is T, want: string, what: string): T {
  const v = isObject(x) ? x[k] : undefined;
  if (!ok(v)) throw new Error(`${what}: ${k} is ${JSON.stringify(v)}, not ${want}`);
  return v;
}
const isString = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number';

export function readGames(file: string): Record<string, Game> {
  const x = readJson(file);
  if (!isObject(x)) throw new Error(`${file}: not an object of games`);
  for (const [key, g] of Object.entries(x)) {
    field(g, 'title', isString, 'a string', `${file}: ${key}`);
    field(g, 'rom', isString, 'a string', `${file}: ${key}`);
  }
  return x as Record<string, Game>;
}

export const readGbLayout = (file: string): GbLayout => asGbLayout(readJson(file), file);

/** a game's inputs: its ROM (the ROM directory's file of its games.json name, or the file `rom`), its training
 *  profiles merged (build/games/GAME/prof/*.txt in name order, or those in the directory `profiles`), its title */
export function readGame(repo: string, game: string, { rom, profiles }: { rom?: string; profiles?: string } = {}) {
  const games = readGames(join(repo, 'games.json'));
  if (!games[game] && !rom) throw new Error(`no game '${game}' in games.json (gbrv: or give --rom)`);
  const path = rom || romPath(game);
  if (!path) throw new Error(noRom(game));
  const bytes = new Uint8Array(readFileSync(path));
  const profDir = profiles || join(repo, 'build/games', game, 'prof');
  const files = existsSync(profDir) ? readdirSync(profDir).filter((f) => f.endsWith('.txt')).sort() : [];
  if (!files.length) throw new Error(`no profiles in ${profDir}: run tools/train.sh ${game}`);
  const profile = D.emptyProfile();
  for (const f of files) D.mergeProfile(profile, D.parseProfile(readFileSync(join(profDir, f), 'utf8')));
  return { rom: bytes, profile, title: games[game]?.title ?? game, nprof: files.length };
}

/** the command line of a check on the games, without --require-roms */
export const checkArgs = process.argv.slice(2).filter((a) => a !== '--require-roms');

/** readGame for a check on the games (tests/golden, tests/image): GAME is trained first when it has no profiles
 *  (tools/train.sh); without its ROM the check skips it, saying why (null), or, with --require-roms (the gate's), fails */
export function checkedGame(repo: string, game: string, what: string) {
  if (!romPath(game)) {
    if (process.argv.includes('--require-roms')) throw new Error(`${what} ${game}: ${noRom(game)} (--require-roms)`);
    console.log(`${what} ${game}: SKIP: ${noRom(game)}`);
    return null;
  }
  const profDir = join(repo, 'build/games', game, 'prof');
  if (!existsSync(profDir) || !readdirSync(profDir).some((f) => f.endsWith('.txt')))
    execFileSync(join(repo, 'tools', 'train.sh'), [game], { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] });
  return readGame(repo, game);
}

export function readGolden(file: string): GoldenTable {
  const x = readJson(file);
  for (const k of ['rom', 'inputs', 'encode']) field(x, k, isObject, 'an object', file);
  const t = x as GoldenTable;
  field(t.rom, 'crc32', isString, 'a string', `${file}: rom`);
  asGbLayout(t.inputs.layout, `${file}: inputs.layout`);
  field(t.inputs, 'cap', isNumber, 'a number', `${file}: inputs`);
  field(t.inputs, 'regionsSha256', isString, 'a string', `${file}: inputs`);
  field(t.encode, 'base', isString, 'a string', `${file}: encode`);
  const syms = field(t.encode, 'syms', isObject, 'an object', `${file}: encode`);
  for (const k of Object.keys(syms)) field(syms, k, isString, 'a hex string', `${file}: encode.syms`);
  field(x, 'regions', (v): v is unknown[][] => Array.isArray(v) && v.every(Array.isArray), 'a list of rows', file);
  return t;
}
