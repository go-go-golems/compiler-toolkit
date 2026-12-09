// doom.test.ts — CTK-019's playable Doom on its native host (ctkc-doom: apps/wasm's native WASI host with the ctk_dg imports
// on SDL2), with SDL's dummy video driver: no window. Skipped unless the harness fetched Doom (realworld.ts fetch doom),
// SDL2's pkg-config is there and a C compiler is. The rung's frame hashes are realworld.ts's business (doom/manifest.json);
// this checks the playable module and its host: a timedemo runs to Doom's own result, and scripted keys move the player.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '../realworld/manifest.ts';
import { buildDoom } from '../realworld/doom/build.ts';
import { doomRoot } from '../realworld/doom/play.ts';

const have = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
const fetched = (() => {
  try {
    return existsSync(join(loadProject('doom').extract, '1', 'freedoom-0.13.0', 'freedoom2.wad'));
  } catch {
    return false;
  }
})();
const skip = !fetched ? 'Doom is not fetched (realworld.ts fetch doom)' : !have('pkg-config', ['--exists', 'sdl2']) ? 'no SDL2' : !have('cc', ['--version']) ? 'no cc' : false;

test('ctkc-doom: a timedemo to its end, and keys that move, turn and fire (SDL dummy driver)', { skip }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-doom-'));
  try {
    const b = await buildDoom(join(tmp, 'out'), ['native'], () => {});
    const root = doomRoot(join(tmp, 'root'));
    const run = (args: string[], env: Record<string, string>) =>
      spawnSync(b.host!, ['--dir', root, b.so!, 'doom', '-nogui', ...args], { env: { ...process.env, SDL_VIDEODRIVER: 'dummy', ...env }, encoding: 'latin1', timeout: 120000 });
    // freedoom2's DEMO1: the same tics as the gcc reference, a frame for each and the screen wipes' (2703 with the
    // headless layer's clock; the wipes' frames follow the real clock here, so fewer when the machine is busy)
    const td = run(['-iwad', 'freedoom2.wad', '-timedemo', 'demo1'], { CTKC_DOOM_STATS: '1' });
    assert.equal(td.status, 255, td.stderr);
    assert.match(td.stderr, /^timed 2664 gametics in \d+ realtics/m);
    const frames = Number(/^ctkc-doom: frames (\d+) /m.exec(td.stderr)?.[1]);
    assert.ok(frames > 2664 && frames <= 2703, `frames ${frames}`);
    // E1M1: forward, left, fire, then the menu and the window closed
    const script = '20:state 20:+up 55:-up 60:state 60:+left 75:-left 80:state 80:+fire 90:-fire 140:state 140:+esc 141:-esc 150:quit';
    const k = run(['-iwad', 'freedoom1.wad', '-warp', '1', '1', '-skill', '3'], { CTKC_DOOM_SCRIPT: script });
    assert.equal(k.status, 0, k.stderr);
    const states = [...k.stderr.matchAll(/^ctkc-doom: state frame \d+ gametic (\d+) gamestate (\d+) x (-?\d+) y (-?\d+) angle (\d+) health (\d+) ammo (\d+)$/gm)].map(m => m.slice(1).map(Number));
    assert.equal(states.length, 4, k.stderr);
    const [s0, s1, s2, s3] = states.map(([tic, gs, x, y, angle, health, ammo]) => ({ tic, gs, x, y, angle, health, ammo }));
    assert.equal(s0.gs, 0); // GS_LEVEL
    assert.equal(s0.health, 100);
    assert.ok(s1.x !== s0.x || s1.y !== s0.y, 'ArrowUp moves the player');
    assert.equal(s1.angle, s0.angle);
    assert.notEqual(s2.angle, s1.angle, 'ArrowLeft turns');
    assert.ok(s3.ammo < s2.ammo, `Ctrl fires (${s2.ammo} -> ${s3.ammo})`);
    assert.ok(s3.tic > s0.tic);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
