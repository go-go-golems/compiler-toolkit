// strings-builtins.test.ts — the string core of runtime/strings.rtq (CTK-JS-003 design-doc/01 §5.2) against the host's
// strings, on mid's interpreter and WebAssembly: concatenation into cons strings and flattening, substrings with
// narrowing, the hash (against classes.ts's, which the image uses), equality, order and internalization. Strings are
// random mixes of one-byte and two-byte code units, of lengths around the cons threshold (13).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fieldOffset, GLOBAL, root, stringHashField } from '../src/index.ts';
import type { HeapView } from '../src/index.ts';
import { imageModule, onInterpreter, onWasm, place } from './image-harness.ts';
import type { Running } from './image-harness.ts';
import { rng } from './rng.ts';

const built = imageModule();
const ALPHABET = ['a', 'b', 'z', '0', '9', ' ', 'é', 'ÿ', 'Ā', '中', '\ud83d', '\ude00'];

function randomString(r: ReturnType<typeof rng>): string {
  const n = r.pick([0, 1, 2, 5, 12, 13, 14, 20, 40]);
  let s = '';
  const wide = r.int(3) === 0;
  for (let i = 0; i < n; i++) s += wide ? r.pick(ALPHABET) : r.pick(ALPHABET.slice(0, 8));
  return s;
}

for (const [engine, make] of [['interpreter', onInterpreter], ['WebAssembly', onWasm]] as const)
  describe(`strings on ${engine}`, () => {
    const run: Running = make(built);
    const str = (s: string) => place(run, (h: HeapView) => h.string(s));
    const read = (t: unknown) => run.heap().readString(t as bigint);
    const r = rng(41);
    const pairs = Array.from({ length: engine === 'interpreter' ? 60 : 300 }, () => [randomString(r), randomString(r)] as const);

    test('StringAdd: the concatenation, a cons string from 13 code units; Flatten and WriteToFlat give it back', () => {
      for (const [a, b] of pairs) {
        const s = run.call('StringAdd', [str(a), str(b)]);
        assert.equal(read(s), a + b);
        assert.equal(read(run.call('Flatten', [s])), a + b);
        // a flattened cons string answers from its flat copy
        assert.equal(read(run.call('Flatten', [s])), a + b);
      }
      // deep ropes: s += c a thousand times, then read and flatten
      let s = str('');
      let want = '';
      for (let i = 0; i < 1000; i++) {
        const c = ALPHABET[i % ALPHABET.length];
        s = run.call('StringAdd', [s, str(c)]) as bigint;
        want += c;
      }
      assert.equal(read(run.call('Flatten', [s])), want);
    });

    test('SubString, StringCharCodeAt: copies with narrowing', () => {
      for (const [a, b] of pairs) {
        const s = run.call('StringAdd', [str(a), str(b)]);
        const all = a + b;
        for (const [from, to] of [[0, all.length], [1, all.length - 1], [0, 3], [all.length >> 1, all.length]]) {
          if (from > to || to > all.length || from < 0) continue;
          const sub = run.call('SubString', [s, from, to]);
          assert.equal(read(sub), all.slice(from, to));
          const narrow = [...all.slice(from, to)].every(c => c.charCodeAt(0) <= 255);
          if (to > from) assert.equal(run.heap().classOf(sub as bigint).includes('OneByte'), narrow, JSON.stringify(all.slice(from, to)));
        }
        for (let i = 0; i < all.length; i += 3) assert.equal(run.call('StringCharCodeAt', [s, i]), all.charCodeAt(i));
      }
    });

    test('the hash field is the one the image computes, the array-index bit included', () => {
      for (const s of [...pairs.map(([a, b]) => a + b), '0', '7', '42', '0042', '4294967294', '4294967295', 'length']) {
        const h = run.call('StringHashField', [str(s)]) as number;
        assert.equal(h >>> 0, stringHashField(s), JSON.stringify(s));
      }
    });

    test('StringEqual and StringCompare: as the host compares', () => {
      for (const [a, b] of [...pairs, ...pairs.map(([a]) => [a, a] as const)]) {
        const x = run.call('StringAdd', [str(a), str('')]);
        const y = str(b);
        assert.equal(run.call('StringEqual', [x, y]), a === b ? 1 : 0, `${JSON.stringify(a)} === ${JSON.stringify(b)}`);
        assert.equal(run.call('StringCompare', [x, y]), a < b ? -1 : a > b ? 1 : 0);
      }
    });

    test("Internalize: one string per contents, the image's own constants included", () => {
      const seen = new Map<string, unknown>();
      for (const [a, b] of pairs) {
        const s = a + b;
        const i = run.call('Internalize', [run.call('StringAdd', [str(a), str(b)])]);
        assert.equal(read(i), s);
        if (seen.has(s)) assert.equal(i, seen.get(s));
        seen.set(s, i);
      }
      // 'length' is in the image (objects.rtq names it): internalizing a copy finds that one
      assert.equal(run.call('Internalize', [str('length')]), BigInt(built.image.string('length')));
      assert.equal(run.call('Internalize', [str('')]), BigInt(root('empty_string')));
      assert.equal(run.global(GLOBAL.pending_exception), BigInt(root('the_hole')));
    });

    test('VerifyString holds for what the builtins make, and finds a broken encoding, cons length or hash field', () => {
      for (const [a, b] of pairs) {
        const s = run.call('StringAdd', [str(a), str(b)]);
        assert.equal(run.call('VerifyString', [s]), 1, JSON.stringify(a + b));
        run.call('StringHashField', [s]);
        assert.equal(run.call('VerifyString', [s]), 1);
        const flat = run.call('Flatten', [s]);
        assert.equal(run.call('VerifyString', [s]), 1);
        assert.equal(run.call('VerifyString', [flat]), 1);
        assert.equal(run.call('VerifyString', [run.call('Internalize', [s])]), 1);
        if ((a + b).length > 2) assert.equal(run.call('VerifyString', [run.call('SubString', [s, 1, (a + b).length - 1])]), 1);
      }
      const dv = run.heap().dv;
      const at = (t: unknown) => run.heap().address(t as bigint);
      // a two-byte string whose code units all fit in a byte
      const wide = str('Āabc');
      dv.setUint16(at(wide) + fieldOffset('SeqTwoByteString', 'chars'), 0x61, true);
      assert.equal(run.call('VerifyString', [wide]), 0);
      // a cons string whose length is not its halves'
      const cons = run.call('StringAdd', [str('abcdefgh'), str('ijklmnop')]);
      assert.equal(run.heap().classOf(cons as bigint), 'ConsOneByteString');
      dv.setInt32(at(cons) + fieldOffset('ConsOneByteString', 'length'), 17, true);
      assert.equal(run.call('VerifyString', [cons]), 0);
      // a hash field the characters do not give
      const hashed = str('hash me');
      run.call('StringHashField', [hashed]);
      dv.setUint32(at(hashed) + fieldOffset('SeqOneByteString', 'hashField'), (stringHashField('hash me') ^ 4) >>> 0, true);
      assert.equal(run.call('VerifyString', [hashed]), 0);
    });

    test('VerifyDictionary holds after additions, growth and deletions, and finds a wrong count or a misplaced key', () => {
      // an object in dictionary mode (`{ __proto__: null }`: `{}` is in fast mode since CTK-JS-004)
      const o = run.call('JSNewObject', [1]);
      const props = () => {
        const p = run.heap().dv.getBigInt64(run.heap().address(o as bigint) + fieldOffset('JSObject', 'properties'), true);
        return p;
      };
      const key = (i: number) => run.call('Internalize', [str(`key${i}`)]);
      for (let i = 0; i < 40; i++) {
        run.call('JSSetNamed', [o, key(i), BigInt(i) << 32n]);
        assert.equal(run.call('VerifyDictionary', [props()]), 1, `after adding key${i}`);
      }
      for (let i = 0; i < 40; i += 3) {
        run.call('JSDelete', [o, key(i), 0]);
        assert.equal(run.call('VerifyDictionary', [props()]), 1, `after deleting key${i}`);
      }
      const d = run.heap().address(props());
      const slot = (k: number) => d + fieldOffset('FixedArray', 'objects') + 8 * k;
      const count = run.heap().dv.getBigInt64(slot(0), true);
      run.heap().dv.setBigInt64(slot(0), count + (1n << 32n), true);
      assert.equal(run.call('VerifyDictionary', [props()]), 0);
      run.heap().dv.setBigInt64(slot(0), count, true);
      // swap two live entries' keys: each is then where a lookup does not find it
      const capacity = Number(run.heap().dv.getBigInt64(slot(2), true) >> 32n);
      const live = Array.from({ length: capacity }, (_, e) => e).filter(e => {
        const k = run.heap().dv.getBigInt64(slot(5 + 3 * e), true);
        return k !== BigInt(root('undefined')) && k !== BigInt(root('the_hole'));
      });
      const [e1, e2] = live;
      const k1 = run.heap().dv.getBigInt64(slot(5 + 3 * e1), true);
      run.heap().dv.setBigInt64(slot(5 + 3 * e1), run.heap().dv.getBigInt64(slot(5 + 3 * e2), true), true);
      run.heap().dv.setBigInt64(slot(5 + 3 * e2), k1, true);
      assert.equal(run.call('VerifyDictionary', [props()]), 0);
    });
  });
