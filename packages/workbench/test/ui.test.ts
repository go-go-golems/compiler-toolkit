// ui.test.ts — the page helpers that need no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetOptions } from '../src/page/ui.ts';

const one = [{ id: 'wasm', title: 'Wasm' }];
const four = [
  { id: 'wasm', title: 'Wasm' },
  { id: 'x64', title: 'x86-64' },
  { id: 'arm64', title: 'AArch64' },
  { id: 'rv32', title: 'RV32' },
];

test('the target menu replaces its placeholder, even for a one-target adapter', () => {
  // the menu starts with one placeholder option (value ''); one target has the same count
  assert.equal(targetOptions([''], one), '<option value="wasm">Wasm</option>');
  assert.equal(targetOptions([''], four)?.match(/<option/g)?.length, 4);
});

test('the target menu is left alone when it already shows the targets, and when there are none', () => {
  assert.equal(targetOptions(['wasm'], one), null);
  assert.equal(targetOptions(['wasm', 'x64', 'arm64', 'rv32'], four), null);
  assert.equal(targetOptions([''], []), null);
});

test('the target menu is rebuilt when the targets change', () => {
  assert.notEqual(targetOptions(['wasm', 'x64', 'arm64', 'rv32'], [...four].reverse()), null);
  assert.notEqual(targetOptions(['wasm'], four), null);
});

test("a target's id and title are escaped", () => {
  assert.equal(targetOptions([''], [{ id: 'a"b', title: '<i>' }]), '<option value="a&quot;b">&lt;i&gt;</option>');
});
