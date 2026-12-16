// A C conversion could silently truncate the result. The generated prototype
// check must stop the build before installing any module.
import assert from 'node:assert/strict';
import { bindings } from '@go-go-golems/ctk-common-lisp/node-foreign';

const plan = bindings('DRIFT').source('static uint64_t wrong(int8_t n) { return (uint64_t)n; }')
  .bind('WRONG', 'wrong', f => f.takes('i8').returns('u32')).plan();
console.log(plan.get('c').split('\n').find(line => line.startsWith('_Static_assert')));
assert.throws(() => plan.get('module'), /Command failed/);
console.log('Expected refusal before loading the mismatched binding.');
