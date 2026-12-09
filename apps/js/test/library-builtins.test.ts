// library-builtins.test.ts — CTK-JS-011's string kernels against the host, on WebAssembly, without compiling a program
// (tools/gate/docs/playbook-feature-tests.md §2.1): QuoteJSONString (json.rtq) against JSON.stringify of a string,
// URIEncode and URIDecode (uri.rtq) against encodeURIComponent, encodeURI and their decoders. Strings are random mixes
// of the characters each escapes or keeps: controls, quotes, the reserved and unreserved sets, two-byte, astral and lone
// surrogate code units. The seed is CTK_JS_RTQ_SEED's (printed in each test's name).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GLOBAL } from '../src/index.ts';
import type { HeapView } from '../src/index.ts';
import { imageModule, onWasm, place } from './image-harness.ts';
import { rng } from './rng.ts';
import type { Rng } from './rng.ts';

const SEED = Number(process.env['CTK_JS_RTQ_SEED'] ?? 20261209);
const N = 2000;

const JSON_ALPHABET = ['a', 'Z', '0', ' ', '"', '\\', '/', '\b', '\f', '\n', '\r', '\t', '\u0000', '\u001f', '\u007f', 'é', 'Ā', '中', ' ', '😀', '\ud800', '\udfff'];
// well-formed text only: a lone surrogate is encode's URIError, which is a corpus program's (uri.js), not a kernel's
const URI_ALPHABET = ['a', 'Z', '0', '-', '_', '.', '!', '~', '*', "'", '(', ')', ';', '/', '?', ':', '@', '&', '=', '+', '$', ',', '#', ' ', '%', '"', 'é', 'ÿ', 'Ā', '中', '😀', '\u0000', '\u007f'];

function randomText(r: Rng, alphabet: readonly string[]): string {
  const n = r.pick([0, 1, 2, 5, 12, 13, 20, 40]);
  let s = '';
  for (let i = 0; i < n; i++) s += r.pick(alphabet);
  return s;
}

describe('the library kernels on WebAssembly', () => {
  const run = onWasm(imageModule());
  const str = (s: string) => place(run, (h: HeapView) => h.string(s));
  const read = (t: unknown) => run.heap().readString(t as bigint);
  // the harness has no collector: each case's strings are dropped by moving the allocation pointer back
  const top = run.global(GLOBAL.top);
  const fresh = () => run.setGlobal(GLOBAL.top, top);

  test(`QuoteJSONString is JSON.stringify of a string (seed ${SEED})`, () => {
    const r = rng(SEED);
    for (let i = 0; i < N; i++) {
      fresh();
      const s = randomText(r, JSON_ALPHABET);
      assert.equal(read(run.call('QuoteJSONString', [str(s)])), JSON.stringify(s), JSON.stringify(s));
    }
  });

  test(`URIEncode is encodeURIComponent and encodeURI; URIDecode gives the text back, reserved escapes kept by decodeURI (seed ${SEED})`, () => {
    const r = rng(SEED + 1);
    for (let i = 0; i < N; i++) {
      fresh();
      const s = randomText(r, URI_ALPHABET);
      const component = encodeURIComponent(s);
      assert.equal(read(run.call('URIEncode', [str(s), 1])), component, JSON.stringify(s));
      assert.equal(read(run.call('URIEncode', [str(s), 0])), encodeURI(s), JSON.stringify(s));
      assert.equal(read(run.call('URIDecode', [str(component), 1])), decodeURIComponent(component), component);
      // decodeURI of the component form: escapes of ; / ? : @ & = + $ , # stay as they are
      assert.equal(read(run.call('URIDecode', [str(component), 0])), decodeURI(component), component);
      // lower-case hex digits decode alike
      const lower = component.replace(/%[0-9A-F]{2}/g, x => x.toLowerCase());
      assert.equal(read(run.call('URIDecode', [str(lower), 1])), decodeURIComponent(lower), lower);
    }
  });
});
