// Count exact emitted units. The map deliberately retains strings only
// during this experiment. No cached value is used to execute a request.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { census } from './01-observe.mjs';
import { fixture } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-fixture.mjs';

const source = readFileSync(new URL('../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp',import.meta.url),'utf8');
const compiler = new Session();
const file = compiler.compile(source,'40-program.lisp');
compiler.close();
for (const scenario of ['single','overlap','successive','eval']) {
  const {backend,emit} = census(scenario);
  const sessions = [];
  try {
    for (let i = 0; i < (scenario === 'single' || scenario === 'eval' ? 1 : 2); i++) {
      const s = new Session().use(backend);
      sessions.push(s);
      const check = (form,answer) => assert.equal(s.world.heap.integerValue(s.evaluate(form)[0]),BigInt(answer));
      if (scenario === 'eval') {
        // Two complete traversals of the four-bit domain. One constant
        // expression and one distinct source per value within each traversal.
        for (let j = 0; j < 2; j++) for (let n = 0; n < 16; n++) {
          check('(+ 2 3)',5);
          check('(+ '+n+' 1)',n+1);
        }
      } else {
        s.load(file);
        s.use();
        check('(numeric-batch 2)',6);
        check('(parser-batch 2)',97);
        check('(counter-batch 2)',11);
        check('(visitor-batch 2)',33);
        check('(wide-batch 2)',1);
        check('(escaped-batch 2)',1);
        check('(bytes-batch 2)',509);
        check('(defaults-batch 2)',8);
      }
      if (scenario === 'successive') sessions.pop().close();
    }
  } finally { for (const s of sessions) s.close(); }
  emit();
}
if (process.argv[3] !== 'small') {
  const {backend,emit} = census('asdf');
  fixture(['sample'], world => world(({app,session,show}) => {
    session.use(backend);
    app.load('sample');
    assert.deepEqual(show('(values (sample:next) (sample:next))'),['41','42']);
  }));
  emit();
}
