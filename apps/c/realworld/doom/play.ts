// play.ts — play ctk-c's Doom natively (CTK-019 D4): builds doom.so and ctkc-doom (build.ts) unless --no-build, puts
// the WADs in apps/c/out/doom/root (hard links to the harness's extraction, or copies), and runs
//   ctkc-doom --dir apps/c/out/doom/root apps/c/out/doom/doom.so doom -iwad IWAD [ARG…]
// in a window. Doom's config file (default.cfg) is kept in that directory.
//
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/play.ts [--no-build] [--iwad freedoom2.wad] [DOOM ARG…]
//
// e.g. `play.ts -warp 1 1 -skill 3`, `play.ts --iwad freedoom2.wad`, `play.ts -timedemo demo1` (prints Doom's fps).

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadProject } from '../manifest.ts';
import { buildDoom, buildSdlHost, DEFAULT_OUT } from './build.ts';

/** the run directory with both WADs in it (hard links when the file system allows, else copies) */
export function doomRoot(root: string = join(DEFAULT_OUT, 'root')): string {
  const wads = join(loadProject('doom').extract, '1', 'freedoom-0.13.0');
  mkdirSync(root, { recursive: true });
  for (const w of ['freedoom1.wad', 'freedoom2.wad']) {
    const to = join(root, w);
    if (existsSync(to)) continue;
    try {
      linkSync(join(wads, w), to);
    } catch {
      copyFileSync(join(wads, w), to);
    }
  }
  return root;
}

if (process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const noBuild = argv.includes('--no-build');
  const at = argv.indexOf('--iwad');
  const iwad = at >= 0 ? argv[at + 1] : 'freedoom1.wad';
  const rest = argv.filter((a, i) => a !== '--no-build' && (at < 0 || (i !== at && i !== at + 1)));
  const so = join(DEFAULT_OUT, 'doom.so');
  const host = noBuild && existsSync(so) ? buildSdlHost() : (await buildDoom(DEFAULT_OUT, ['native'])).host!;
  const r = spawnSync(host, ['--dir', doomRoot(), so, 'doom', '-iwad', iwad, ...rest], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
