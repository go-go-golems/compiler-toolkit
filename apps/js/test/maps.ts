// maps.ts (test helper) — CTK-JS-018's adversarial programs (test/fixtures/maps/, design-doc/01 §11): compiled code that checks
// maps, reads fields at constant offsets, keeps facts about objects (maps.ts) and dispatches on maps meets objects that
// change under it. Each program is compiled with the profile of a training variant that makes no change (its main
// differs; the hot functions are the same bytecode, so the profile's keys find them), and with a profile whose receivers
// are wrong (wrongMaps) and guards failing by a seed under the collector's stress mode; each prints node's output. Output
// is compared, never code. CTK_JS_WHOLE_ENGINES chooses the engines (default native; wasm alone under TK_CHECKS). The
// programs are split between maps-1.test.ts and maps-2.test.ts, which the gate runs side by side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, translate, wrongMaps } from '../src/index.ts';
import type { Profile, WholeEngine, WholeOptions } from '../src/index.ts';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'maps');
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const ENGINES = process.env['CTK_JS_WHOLE_ENGINES']?.split(',') as WholeEngine[] | undefined;
const engines: WholeEngine[] = ENGINES ?? (CHECKS || NO_NATIVE ? ['wasm'] : ['native']);
export const PROGRAMS = readdirSync(DIR).filter(f => f.endsWith('.js') && !f.endsWith('.train.js')).map(f => f.slice(0, -3)).sort();

const read = (name: string) => {
  const at = join(DIR, name);
  return { module: translate(importProgram(readFileSync(`${at}.listing`, 'utf8'), readFileSync(`${at}.js`, 'utf8'))).module, stdout: readFileSync(`${at}.stdout`, 'utf8') };
};

export const mapsTests = (programs: string[]): void => {
for (const name of programs)
  test(`${name}.js: node's output with a training run that made no change, and with wrong maps (${engines.join(', ')})`, () => {
    const run = read(name);
    const train = read(`${name}.train`);
    const trained = recordProfile(train.module, { write: () => {}, label: `${name}.train` });
    const variants: [string, WholeOptions][] = [
      ['trained without the change', { profile: trained }],
      ['wrong maps, guards failing by a seed, collecting every 7th allocation', { profile: wrongMaps(trained as Profile, 18), bailouts: { seed: 5 }, gc: { interval: 7 } }],
    ];
    for (const [what, options] of variants) {
      const p = compileWhole(run.module, options);
      assert.deepEqual([...p.rejected], [], `${what}: every function compiles`);
      if (CHECKS) {
        p.ir.apply(tk.std.verifySSA);
        p.ir.apply(verifyMid);
      }
      for (const e of engines) {
        const r = runWhole(p, e);
        assert.equal(r.stdout, run.stdout, `${what}, ${e}: standard output`);
        assert.equal(r.code, 0, `${what}, ${e}: exit status`);
      }
    }
  });
};
