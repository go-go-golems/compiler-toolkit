import assert from 'node:assert/strict';
import { compile } from '@go-go-golems/ctk-scheme';
import { cases } from '../../../../../../apps/scheme/test/chibi/cases.ts';
import { survey } from '../../../../../../apps/scheme/test/chibi/survey.ts';

const app = compile('(call/cc (lambda (k) (k 42)))');
console.log('procedures', app.core.procedures.length);
assert.equal(app.run(), 42);
const failures = [];
for (const item of cases().filter(c => /^(339|340|342|1662|166[6-9]|1760|1779|1781|1789|18[1-9][0-9]|19[0-5][0-9]|2008|2013|2201|223[9]|224[0-4])\./.test(c.id))) {
  const result = survey(item);
  console.log(item.id, result);
  if (result.status !== 'pass') failures.push(item.id);
}
assert.deepEqual(failures, []);
