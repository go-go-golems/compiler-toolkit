import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

// The first SBCL trace remains in sources/. Compare generalized booleans at
// their use sites, and compare the portable condition class of closed reads.
export function compare(forms, reference) {
  const session = new Session();
  try {
    const p = printer(session.world);
    for (const [i, form] of forms.entries()) {
      const [result] = session.evaluate('(multiple-value-list ' + form + ')');
      const actual = p.print(result);
      assert.equal(actual, reference[i], form);
      console.log(JSON.stringify({ form, reference: reference[i], actual }));
    }
  } finally { session.close(); }
}
