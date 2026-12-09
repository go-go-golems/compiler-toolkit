// Step 1: the importer. Its oracle is node's own text: every instruction we decode from the bytes must print as V8
// printed it. A capture also holds the listings of node's internal functions that were compiled during the run, which
// are a free corpus: several thousand instructions the importer has to read without one mismatch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BYTECODES, V8_VERSION, checkVersion, decodeAll, importFunction, importProgram, parseConstant, parseListing, printInstr, programListing, VersionError } from '../src/index.ts';
import { NO_CAPTURE, PROGRAMS, captured, fixture } from './corpus.ts';

test('the bytecode table is V8 12.4.254.21\'s: 203 bytecodes, the ones a listing shows at their bytes', () => {
  assert.equal(V8_VERSION, '12.4.254.21');
  assert.equal(BYTECODES.length, 203);
  for (const [byte, name] of [[0x0b, 'Ldar'], [0x0c, 'LdaZero'], [0x3b, 'Add'], [0x71, 'TestLessThan'], [0x8e, 'JumpLoop'], [0xae, 'Return'], [0xc9, 'Star0']] as const) assert.equal(BYTECODES[byte][0], name);
});

test('another V8 is refused', () => {
  assert.throws(() => checkVersion('13.6.233.10-node.5'), VersionError);
  checkVersion('12.4.254.21-node.57');
});

/** every instruction of every function of a listing: decoded from its bytes, it prints as V8 printed it */
function roundTrip(listing: string): { functions: number; instructions: number } {
  const { functions } = parseListing(listing);
  let instructions = 0;
  for (const f of functions) {
    const decoded = decodeAll(f.instrs.flatMap(i => i.bytes));
    assert.equal(decoded.length, f.instrs.length, f.name);
    decoded.forEach((d, k) => {
      const want = f.instrs[k].text.replace(/ \(0x[0-9a-f]+ @ \d+\)$/, '').replace(/ \{.*\}$/, '');
      // ids V8 prints by name (runtime functions, intrinsics, native context slots): compare the bytecode's name only
      const byName = d.types.some(t => t === 'IntrinsicId' || t === 'RuntimeId' || t === 'NativeContextIndex');
      if (byName) assert.equal(printInstr(d).split(' ')[0], want.split(' ')[0]);
      else assert.equal(printInstr(d), want, `${f.name} @${d.offset}`);
      assert.equal(d.offset, f.instrs[k].offset);
      instructions++;
    });
  }
  return { functions: functions.length, instructions };
}

for (const program of PROGRAMS) {
  test(`${program}: its listing decodes and prints back to V8's text`, () => {
    assert.ok(roundTrip(fixture(program).listing).instructions > 10);
  });
  // a capture also holds node's internal functions that were compiled during the run: about a hundred more listings
  test(`${program}: so does every listing of a fresh capture, and the committed listing is current`, { skip: NO_CAPTURE }, () => {
    const c = captured(program);
    const { functions, instructions } = roundTrip(c.listing);
    assert.ok(functions >= 2 && instructions > 100, `${functions} functions, ${instructions} instructions`);
    // node's own functions pass the import's checks too (verify.ts): handler tables, switches, prefixed jumps
    for (const raw of parseListing(c.listing).functions) importFunction(raw, raw.name || 'anonymous');
    // addresses differ per run; a two-byte string's characters over 0xff print per the C library (glibc's isprint of
    // a value over 255 reads past its table: uu's 2.35 prints U+672C as \x672c, the laptop's 2.39 as its low byte), so
    // only its length is compared (source.ts recovers its value from the program's text)
    const stable = (text: string) => text.replace(/^#.*\n/, '').replace(/0x[0-9a-f]+/g, '0x').replace(/<String\[(\d+)\]: u#.*$/gm, '<String[$1]: u#…>');
    assert.equal(stable(programListing(c.listing)), stable(fixture(program).listing), 'run `npm run corpus`');
    assert.equal(c.stdout, fixture(program).stdout, 'run `npm run corpus`');
  });
}

test('sum.js: the program is the marked function and what it reaches', () => {
  const p = importProgram(fixture('sum.js').listing);
  assert.deepEqual([...p.functions.values()].map(f => f.id), ['main', 'sum']);
  const sum = [...p.functions.values()][1];
  assert.equal(sum.parameterCount, 2);
  assert.equal(sum.registerCount, 3);
  assert.deepEqual(sum.instrs.map(printInstr), ['LdaZero', 'Star0', 'LdaZero', 'Star1', 'Ldar a0', 'TestLessThan r1, [0]', 'JumpIfFalse [20]', 'Ldar r1', 'Add r0, [1]', 'Mov r0, r2', 'Star0', 'Ldar r1', 'Inc [2]', 'Star1', 'JumpLoop [21], [0], [3]', 'Ldar r0', 'Return']);
});

test('constants: what the text gives exactly and what it does not', () => {
  assert.deepEqual(parseConstant('0x017b3358e9d9 <String[3]: #log>'), { kind: 'string', value: 'log' });
  assert.deepEqual(parseConstant('0x1 <HeapNumber 2147483648.0>'), { kind: 'number', value: 2147483648 });
  assert.deepEqual(parseConstant('0x297d039bc251 <SharedFunctionInfo fib>'), { kind: 'function', address: '0x297d039bc251', name: 'fib' });
  assert.equal(parseConstant('0x1 <HeapNumber 0.333333>').kind, 'inexact');
  assert.equal(parseConstant('0x1 <ArrayBoilerplateDescription PACKED_SMI_ELEMENTS, 0x2 <FixedArray[3]>>').kind, 'inexact');
});

test('one-byte strings are decoded exactly from the escapes V8 prints, two-byte strings are not', () => {
  // the escapes of String::PrintUC16, as strings.listing shows them
  const exact: [string, string][] = [
    ['<String[3]: #a\\x00b>', 'a\0b'],
    ['<String[1]: #\\x09>', '\t'],
    ['<String[8]: #one\\r\\ntwo>', 'one\r\ntwo'],
    ['<String[3]: #a\\\\b>', 'a\\b'],
    ['<String[10]: #caf\\xe9 cr\\xe8me>', 'caf\u00e9 cr\u00e8me'],
    ['<String[0]: #>', ''],
  ];
  for (const [text, value] of exact) assert.deepEqual(parseConstant(`0x1 ${text}`), { kind: 'string', value }, text);
  const inexact: [string, RegExp][] = [
    // a length that does not match: V8 cuts a string over 1024 characters short
    ['<String[2000]: #...<truncated>>', /cut short/],
    // forms V8 does not print: a printable character, a newline or a backslash escaped by its code, a lone backslash,
    // a three-digit escape, an unescaped character outside printable ASCII
    ['<String[1]: #\\x41>', /not understood/],
    ['<String[1]: #\\x0a>', /not understood/],
    ['<String[1]: #\\x5c>', /not understood/],
    ['<String[1]: #\\q>', /not understood/],
    ['<String[2]: #\\x7>', /not understood/],
    ['<String[1]: #\u00e9>', /not understood/],
    // a two-byte string: `\x2713 ` is ✓ and a space, but `\x2713` alone could be two characters
    ['<String[2]: u#\\x2713x>', /two-byte/],
  ];
  for (const [text, what] of inexact) {
    const c = parseConstant(`0x1 ${text}`);
    assert.equal(c.kind, 'inexact', text);
    assert.match(c.kind === 'inexact' ? c.what : '', what, text);
  }
});
