// The C-named symbol aliases of native output (CTK-028, x64/module.ts nameSymbols): a name gets an alias unless the
// module defines it anyway (a C entry point, the init symbol) or it is not an assembler identifier.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameSymbols } from '../src/x64/module.ts';
import type { WasmModule } from '@go-go-golems/ctk-mid';

const mod = (names: [number, string][], exports: string[] = []) =>
  ({ names: new Map(names), exports: exports.map((name, index) => ({ name, kind: 'func', index })) }) as unknown as WasmModule;
const aliasOf = (f: ReturnType<typeof nameSymbols>, i: number) => f(i).pre.find(l => l.includes('.set'))?.split(/\s+/)[2]?.replace(/,$/, '');

test('a function gets its C name as an alias, once', () => {
  const f = nameSymbols(mod([[0, 'R_DrawColumn'], [1, 'R_DrawColumn'], [2, 'bad name'], [3, '__ctkw_x']]), false, '@function');
  assert.equal(aliasOf(f, 0), 'R_DrawColumn');
  assert.equal(aliasOf(f, 1), undefined, 'a duplicate');
  assert.equal(aliasOf(f, 2), undefined, 'not an identifier');
  assert.equal(aliasOf(f, 3), undefined, "the backend's own prefix");
});

test('no alias for a name the module defines anyway: a C entry point, the init symbol (PR #24)', () => {
  const f = nameSymbols(mod([[0, 'main'], [1, 'ctk_init'], [2, 'helper']], ['main']), true, '@function', ['ctk_init', undefined]);
  assert.equal(aliasOf(f, 0), undefined, 'main is a C export');
  assert.equal(aliasOf(f, 1), undefined, 'ctk_init is the init symbol: it would be defined twice');
  assert.equal(aliasOf(f, 2), 'helper');
});
