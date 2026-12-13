import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkWithCatalog } from '../src/rtq/check.ts';
import { check } from '../src/rtq/bindings.ts';
import { classShapes } from '../src/rtq/gc.ts';
import { parse } from '../src/rtq/syntax.ts';
import { TAGGINGS } from '../src/rtq/representation.ts';
import { layout } from '../src/rtq/types.ts';

const policy = { maps: new Map<string, number>(), assignmentError: () => undefined };

test('checking and transitive effects use only the supplied extern declarations', () => {
  const files = [parse('probe.rtq', `extern macro Read(int32): int32;
    macro Inner(x: int32): int32 { return Read(x); }
    builtin Outer(x: int32): int32 { return Inner(x); }`)];
  for (const throws of [true, false]) {
    const checked = checkWithCatalog(files, { ...policy, externs: new Map([['Read', { throws }]]) });
    assert.equal(checked.throws.has('Outer'), throws);
  }
  assert.throws(() => check(files), /probe.rtq:1:1: extern macro Read has no binding/);
  assert.throws(() => check([parse('bad.rtq', 'extern macro constructor(int32): int32;')]), /has no binding/);
});

test('names shared across programs do not share layouts or collector shapes', () => {
  const classes = (extra: string) => check([parse('box.rtq', `class Box { ${extra} item: Smi; next: Smi; }`)]).classes;
  const a = classes('');
  const b = classes('prefix: int64;');
  for (const tagging of [TAGGINGS.i32, TAGGINGS.i64]) {
    for (const [defs, offset] of [[a, 0], [b, 8], [a, 0]] as const) {
      const cls = defs.get('Box')!;
      assert.equal(layout(cls, tagging).offsets.get('next'), offset + tagging.fieldSize);
      assert.deepEqual(classShapes({ classes: defs, tagging })[0].tagged, [offset, offset + tagging.fieldSize]);
    }
  }
});
