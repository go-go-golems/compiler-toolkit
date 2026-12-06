#!/usr/bin/env node
// gbrv.mjs — the host side of gb-riscv32: from a ROM and its training profiles to a code image for the SD card.
//
//   gbrv records GAME                      the regions discovery and grouping make (counts)
//   gbrv image GAME [--norvc] [--out FILE] [--sd MOUNT]
//                                          compile every region into a code image: build/games/GAME/GAME.gbimg, or
//                                          FILE; with --sd, also MOUNT/gbrv/<rom crc32>/images/GAME.gbimg, where the
//                                          firmware looks for it (and game.txt beside it, the title, if missing)
//   gbrv inspect FILE                      an image's header, info and tables, and whether its ABI is this
//                                          repository's runtime's (compiler/gb-layout-rv32.json)
// GAME is a key of games.json (its ROM in roms/, its profiles in build/games/GAME/prof from tools/train.sh); --rom
// PATH and --profiles DIR override them.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../compiler/frontend/discover.ts';
import { recordsOf, crc32 } from '../compiler/frontend/records.ts';
import { buildImage, readImage, abiString } from '../compiler/image.ts';
import { readGames, readGbLayout } from './inputs.ts';

/** the options: --norvc (true), --rom, --profiles, --out, --sd (a path each) */
interface Opts { norvc?: boolean; rom?: string; profiles?: string; out?: string; sd?: string; [k: string]: string | boolean | undefined }

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const hex8 = (x: number) => (x >>> 0).toString(16).padStart(8, '0');

function parse(argv: string[]) {
  const pos: string[] = [];
  const opt: Opts = {};
  for (let i = 0; i < argv.length; i++)
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      opt[k] = k === 'norvc' ? true : argv[++i];
    } else pos.push(argv[i]);
  return { pos, opt };
}

function gameInputs(game: string, opt: Opts) {
  const games = readGames(join(repo, 'games.json'));
  if (!games[game] && !opt.rom) throw new Error(`gbrv: no game '${game}' in games.json (or give --rom)`);
  const rom = new Uint8Array(readFileSync(opt.rom || join(repo, 'roms', games[game].rom)));
  const profDir = opt.profiles || join(repo, 'build/games', game, 'prof');
  if (!existsSync(profDir)) throw new Error(`gbrv: no profiles in ${profDir}: run tools/train.sh ${game}`);
  const profile = D.emptyProfile();
  const files = readdirSync(profDir).filter((f) => f.endsWith('.txt')).sort();
  if (!files.length) throw new Error(`gbrv: no profiles in ${profDir}: run tools/train.sh ${game}`);
  for (const f of files) D.mergeProfile(profile, D.parseProfile(readFileSync(join(profDir, f), 'utf8')));
  return { rom, profile, title: games[game]?.title ?? game, nprof: files.length };
}

const layout = () => readGbLayout(join(repo, 'compiler', 'gb-layout-rv32.json'));

const commands: Record<string, (args: string[], opt: Opts) => void> = {
  records([game], opt) {
    const { rom, profile, nprof } = gameInputs(game, opt);
    const { regions, blocks } = recordsOf(rom, profile, 32);
    const insns = regions.flat().reduce((s, b) => s + b[2], 0);
    console.log(`${game}: ROM crc32 ${hex8(crc32(rom))}, ${rom.length / 0x4000} banks; ${nprof} profiles; ${blocks.length} blocks in ${regions.length} regions, ${insns} instructions`);
  },

  image([game], opt) {
    const { rom, profile, title } = gameInputs(game, opt);
    const { regions } = recordsOf(rom, profile, 32);
    const t0 = performance.now();
    let last = 0;
    const { bytes, stats } = buildImage({
      rom,
      regions,
      L: layout(),
      game,
      rvc: !opt.norvc,
      onRegion: (k) => {
        const now = performance.now();
        if (process.stderr.isTTY && now - last > 500) {
          process.stderr.write(`\r[gbrv image ${game}] region ${k + 1}/${regions.length}`);
          last = now;
        }
      },
    });
    if (process.stderr.isTTY) process.stderr.write('\r\x1b[K');
    const out = opt.out || join(repo, 'build/games', game, `${game}.gbimg`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, bytes);
    const where = [relative(process.cwd(), out)];
    if (opt.sd) {
      const dir = join(opt.sd, 'gbrv', hex8(crc32(rom)));
      mkdirSync(join(dir, 'images'), { recursive: true });
      writeFileSync(join(dir, 'images', `${game}.gbimg`), bytes);
      if (!existsSync(join(dir, 'game.txt'))) writeFileSync(join(dir, 'game.txt'), `${title}\n`);
      where.push(join(dir, 'images', `${game}.gbimg`));
    }
    console.log(
      `${game}: ${stats.regions} regions, ${stats.blocks} blocks, ${stats.code} bytes of code (${opt.norvc ? 'RV32IM' : 'with RVC'}), ` +
        `relocations ${Object.entries(stats.relocs).map(([k, n]) => `${k} ${n}`).join(', ')}; image ${stats.size} bytes ` +
        `in ${((performance.now() - t0) / 1000).toFixed(1)} s -> ${where.join(', ')}`,
    );
  },

  inspect([file]) {
    const im = readImage(new Uint8Array(readFileSync(file)));
    const abi = abiString(layout());
    console.log(`${file}: ${im.magic.replace(/\0/g, '')} version ${im.version}, ${im.size} bytes, crc32 ${hex8(im.crc32)}`);
    console.log(`  ROM crc32 ${hex8(im.romCrc32)}, ${im.nbanks} banks; ${im.rvc ? 'with RVC' : 'RV32IM'}`);
    console.log(`  info: ${im.info}`);
    console.log(`  ABI: ${im.abi === abi ? "this repository's runtime" : 'NOT this repository\'s runtime'} (crc32 ${hex8(crc32(new TextEncoder().encode(im.abi)))})`);
    const kinds: Record<string, number> = {};
    for (const r of im.relocs) kinds[r.kind!] = (kinds[r.kind!] || 0) + 1; // (an unknown kind number: 'undefined', as before)
    console.log(`  code ${im.code.length} bytes in ${im.regions.length} regions; ${im.blocks.length} blocks; relocations ${JSON.stringify(kinds)}`);
    const perBank: Record<number, number> = {};
    for (const b of im.blocks) perBank[b.bank] = (perBank[b.bank] || 0) + 1;
    console.log(`  blocks per bank: ${Object.entries(perBank).map(([b, n]) => `${b}:${n}`).join(' ')}`);
  },
};

const { pos, opt } = parse(process.argv.slice(2));
const [cmd, ...args] = pos;
if (!commands[cmd] || !args.length) {
  console.error('usage: gbrv records GAME | gbrv image GAME [--norvc] [--out FILE] [--sd MOUNT] | gbrv inspect FILE');
  process.exit(2);
}
commands[cmd](args, opt);
