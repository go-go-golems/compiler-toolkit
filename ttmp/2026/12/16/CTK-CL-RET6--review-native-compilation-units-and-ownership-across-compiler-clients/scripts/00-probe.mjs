// Read the actual target result without compiling twice.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, Session } from '@go-go-golems/ctk-common-lisp';
const asm = [];
const s = new Session().use(native(nativeWindow));
try {
  tk.instrument({ after(e) {
    if (e.name === 'window.target') {
      assert.equal(typeof e.result.asm, 'string');
      asm.push(e.result.asm);
    }
  } }, () => {
    for (let i = 0; i < 2; i++)
      assert.equal(s.world.heap.integerValue(s.evaluate('(+ 2 3)')[0]), 5n);
  });
  assert.equal(asm.length, 2);
  console.log('probe', asm.map(s => s.length), 'equal', asm[0] === asm[1], s.describe().native);
} finally { s.close(); }
