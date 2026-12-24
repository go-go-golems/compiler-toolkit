// Every way an image can be wrong is refused before anything runs, and the refusal says where.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ImageError, Process, decode, encode, planStops, web } from '../src/index.ts';
import { sum } from '../examples/programs.ts';
import { LOG, answer, cases } from './guests.ts';

const wc = cases.find(c => c.name === 'wc')!;
/** wc stopped at a request under two functions: it is printing a number */
const stopped = (() => {
  const { serve, output } = wc.world();
  const p = Process.start(wc.guest, web, '_start');
  while (!output.join('').endsWith('1')) answer(p, serve);
  return p;
})();
const good = stopped.image();
const text = new TextDecoder().decode(good);
const parse = () => JSON.parse(text);

test('wc prints what Chapter 18 says', () => {
  assert.equal(wc.expected.output.join(''), '........\n12 244\n');
  assert.equal(LOG.length, 244);
});

test('an image is the frames, the request and the changed memory', () => {
  const x = parse();
  assert.deepEqual(x.frames.map((f: unknown[]) => (f[0] as string).split('#')[0]), ['f5', 'f4']);
  assert.deepEqual([x.entry, x.args], ['_start', ['2'.charCodeAt(0)]]);
  assert.ok(good.length < 600, `${good.length} bytes`);
  const s = decode(wc.guest, good);
  assert.deepEqual(encode(wc.guest, s), good);
  assert.equal(new TextDecoder().decode(s.memory.subarray(0, 17)), '/home/ada/log.txt');
});

type Image = ReturnType<typeof parse>;
const wrong: [string, (x: Image) => unknown, RegExp][] = [
  ['another format', x => void (x.format = 'courier/0'), /format: not courier\/1/],
  ['another program', x => void (x.program = planStops(sum()).describe().program), /program: another program/],
  ['an entry the program lacks', x => void (x.entry = 'main'), /entry: not an export/],
  ['no request number', x => void (x.n = 0), /n: not the number of a request/],
  ['no frames', x => void (x.frames = []), /frames: no unfinished call/],
  ['a site the program lacks', x => void (x.frames[1][0] = 'f4#9'), /frames\[1\]: not a site/],
  ['a missing value', x => void x.frames[1].pop(), /frames\[1\] f4#0: 0 values, the program has 1/],
  ['a value too many', x => void x.frames[0].push(1), /frames\[0\] f5#\d: \d values, the program has \d/],
  ['a value of another type', x => void (x.frames[1][1] = '5'), /frames\[1\] f4#0\[0\]: not the 32 bits/],
  ['a value out of range', x => void (x.frames[1][1] = 2 ** 31), /frames\[1\] f4#0\[0\]: not the 32 bits/],
  ['a caller that waits with nothing inside', x => void x.frames.pop(), /frames\[0\]: f5#\d waits for a call, and nothing is inside it/],
  ['a request with something inside', x => void x.frames.splice(0, 1, ['f4#0', 1]), /frames\[0\]: f4#0 cannot run inside the entry _start/],
  ['a callee its caller does not call', x => void x.frames.splice(1, 0, x.frames[0]), /frames\[1\]: f5#\d cannot run inside f5#\d/],
  ['too few arguments', x => void (x.args = []), /args: 0 values, the program has 1/],
  ['a global too many', x => void x.globals.push(0), /globals: 1 values, the program has 0/],
  ['malformed byte encoding', x => void x.memory.push([0, '***']), /invalid base64/],
  ['memory beyond the end', x => void (x.memory[0][0] = 65536), /memory\[0\]: outside the memory/],
  ['memory off its words', x => void (x.memory[0][0] = 3), /memory\[0\]: not an aligned offset/],
  ['memory that did not change', x => void x.memory.push([65528, 'AAAAAAAAAAA=']), /text: not written the way an image is/],
  ['a field nobody reads', x => void (x.more = 1), /text: not written the way an image is/],
];
for (const [what, change, message] of wrong) test(`refused: ${what}`, () => {
  const x = parse();
  change(x);
  const bytes = new TextEncoder().encode(JSON.stringify(x));
  assert.throws(() => Process.thaw(wc.guest, () => assert.fail('an engine was started'), bytes), (e: Error) => e instanceof ImageError && message.test(e.message) || assert.fail(e.message));
});

test('refused: bytes that are not an image, and one field given twice', () => {
  const at = (bytes: Uint8Array) => { try { decode(wc.guest, bytes); } catch (e) { return (e as ImageError).at; } };
  assert.equal(at(good.subarray(0, 40)), 'text');
  assert.equal(at(Uint8Array.of(0xff, 0xfe)), 'text');
  assert.equal(at(new TextEncoder().encode('null')), 'text');
  assert.equal(at(new TextEncoder().encode(text.replace('"n":', '"n":1,"n":'))), 'text');
  assert.throws(() => decode(wc.guest, good, 100), /size: \d+ bytes, at most 100/);
});

test('a well-formed image that never happened is accepted, and continues from what it says', () => {
  // _start waits for the number of lines to be printed, and keeps the number of bytes
  const x = parse();
  assert.equal(x.frames[0][1], 244);
  x.frames[0][1] = 110;
  const { serve, output } = wc.world();
  const p = Process.thaw(wc.guest, web, new TextEncoder().encode(JSON.stringify(x)));
  while (p.request) answer(p, serve);
  assert.equal(output.join(''), '2 110\n');
});
