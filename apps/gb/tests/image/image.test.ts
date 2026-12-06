// The image writer and the C loader on the synthetic program (tests/compiler/synthetic.mjs): placement at three bases
// equal to direct encoding, and every refusal the loader is meant to make. Needs a host C compiler (make image-tool).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../../compiler/frontend/discover.ts';
import { recordsOf, crc32 } from '../../compiler/frontend/records.ts';
import { abiString, compilerSources } from '../../compiler/image.ts';
import { syntheticRom } from '../compiler/synthetic.ts';
import { buildTool, checkImage, tool, OUT } from './lib.ts';
import { readGbLayout } from '../../tools/inputs.ts';

const L = readGbLayout(fileURLToPath(new URL('../../compiler/gb-layout-rv32.json', import.meta.url)));
const rom = syntheticRom();
let built: ReturnType<typeof checkImage>;

before(() => {
  buildTool();
  built = checkImage({ rom, regions: recordsOf(rom, D.emptyProfile(), 32).regions, L, game: 'synthetic' });
});

// compilerId() names the compiler in every image's info: a hash of its sources, so every file of compiler/ is in it
// (it once took only .js and .json files, and the TypeScript port dropped files from it one by one)
test('the compiler id hashes every file of the compiler', () => {
  const dir = fileURLToPath(new URL('../../compiler/', import.meta.url));
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f)).filter((f) => statSync(f).isFile());
  assert.deepEqual([...compilerSources()].sort(), files.sort());
});

test('the loader places the image as the encoder would at each base', () => {
  assert.deepEqual(built.problems, []);
  assert.equal(built.stats.regions, 2);
  // every kind of relocation occurs: calls of the runtime, a jump table's lui/%lo pair, its words
  assert.deepEqual(Object.values(built.stats.relocs).map((n) => n > 0), [true, true, true, true]);
});

test('without compressed instructions too', () => {
  const r = checkImage({ rom, regions: recordsOf(rom, D.emptyProfile(), 32).regions, L, game: 'synthetic', rvc: false });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(Object.values(r.stats.relocs).map((n) => n > 0), [true, true, true, true]);
});

// a copy of the image with `edit` applied and the CRC made right again (unless crc: false)
type Edit = (b: Uint8Array, dv: DataView) => void;
function variant(name: string, edit: Edit, { crc = true }: { crc?: boolean } = {}) {
  const b = new Uint8Array(readFileSync(built.file));
  const dv = new DataView(b.buffer);
  edit(b, dv);
  if (crc) dv.setUint32(20, crc32(b.subarray(24)), true);
  const f = join(OUT, `synthetic-${name}.gbimg`);
  writeFileSync(f, b);
  return f;
}
const refusal = (f: string, ...args: (string | number)[]) => {
  const r = tool('check', f, ...args);
  assert.equal(r.ok, false, `accepted: ${f}`);
  return r.out;
};

test('the loader accepts the image for its ABI and ROM', () => {
  const abi = join(OUT, 'abi-rv32.txt');
  writeFileSync(abi, abiString(L));
  const r = tool('check', built.file, '--abi', abi, '--rom', crc32(rom).toString(16), rom.length / 0x4000);
  assert.deepEqual(r, { ok: true, out: 'ok' });
});

test('the loader refuses damaged, foreign and malformed images', () => {
  const v = (n: string, e: Edit, o?: { crc?: boolean }) => variant(n, e, o);
  const dv0 = new DataView(new Uint8Array(readFileSync(built.file)).buffer); // a copy: readFileSync may share a pool
  const code = dv0.getUint32(52, true);
  const relocs = dv0.getUint32(76, true);
  const blocks = dv0.getUint32(68, true);
  assert.match(refusal(v('crc', (b) => (b[code + 1] ^= 1), { crc: false })), /CRC does not match/);
  const short = join(OUT, 'synthetic-truncated.gbimg');
  writeFileSync(short, readFileSync(built.file).subarray(0, 200));
  assert.match(refusal(short), /file size differs/);
  assert.match(refusal(v('version', (b, dv) => dv.setUint32(8, 2, true))), /another format version/);
  assert.match(refusal(v('reloc', (b, dv) => dv.setUint32(relocs, dv.getUint32(relocs, true) + 2, true))), /relocation/);
  assert.match(refusal(v('order', (b, dv) => {
    const a = b.slice(blocks, blocks + 12);
    b.copyWithin(blocks, blocks + 12, blocks + 24);
    b.set(a, blocks + 12);
  })), /blocks out of order/);
  const other = join(OUT, 'abi-other.txt');
  writeFileSync(other, abiString({ ...L, cyc: L.cyc + 4 }));
  assert.equal(refusal(built.file, '--abi', other), `compiled for another runtime: the image has 'cyc=${L.cyc}', this runtime 'cyc=${L.cyc + 4}'`);
  assert.match(refusal(built.file, '--rom', '12345678', 2), /another ROM/);
});
