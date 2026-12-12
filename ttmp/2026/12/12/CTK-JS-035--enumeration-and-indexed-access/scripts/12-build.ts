// Run through 13-compare.sh. One process per policy so IR definitions and peak memory are independent.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { buildNative, capture, compileWhole, importProgram, translate } from '@go-go-golems/ctk-js';
import type { WholeOptions } from '@go-go-golems/ctk-js';
import { readProfile } from '../../../../../../apps/js/src/profile.ts';

const [pin, work, variant] = process.argv.slice(2);
const ssrExperiments = (variant === 'base' ? [] : variant.split('+')) as WholeOptions['ssrExperiments'];
const file = pin + '/react-ssr6.js';
const host = buildWasiHost(work + '/native');
const c = capture(file, { timeout: 600000 });
assert.equal(c.stdout, readFileSync(pin + '/react-ssr6.expected', 'utf8'));
const { module } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
const profile = readProfile(readFileSync(pin + '/react-ssr.json', 'utf8'));
const p = compileWhole(module, { profile, ssrEnumeration: 'separate', ssrExperiments });
assert.deepEqual([...p.rejected], []);
const prefix = work + '/' + variant;
const { times } = buildNative(p, prefix + '.so', { dir: work + '/native' });
writeFileSync(prefix + '.so.names.json', JSON.stringify(p.names));
console.log(JSON.stringify({ variant, selected: p.ssrSelections, backendMs: times }));
