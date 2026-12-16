import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
import { specialOperator } from '../../../../../../apps/common-lisp/src/world/compiler-symbols.ts';
import { standardNames } from '../../../../../../apps/common-lisp/src/world/names.ts';

const source = readFileSync(new URL('./01-roles.lisp', import.meta.url), 'utf8');
const output = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'],
  { input: source, encoding: 'utf8' });
const roles = new Map();
for (const line of output.trim().split('\n')) {
  const [tag, name, ...cells] = line.split(' ');
  if (tag === 'ROLE') roles.set(name, new Set(cells));
  else console.log(line);
}
assert.deepEqual([...roles.keys()].sort(), standardNames.slice().sort());
assert.match(output, /^COMPILE \(1 T \(\(1\)\)\)$/m);
assert.match(output, /^DO \(2 1\)$/m);
assert.match(output, /^DO\* \(2 2\)$/m);
assert.match(output, /^LOOP \(\(\(0 \. 3\) \(2 \. 5\)\) 12\)$/m);
const declarations = new Set('DYNAMIC-EXTENT FTYPE IGNORABLE IGNORE INLINE NOTINLINE OPTIMIZE SPECIAL TYPE DECLARATION'.split(' '));
const types = new Set('COMPILED-FUNCTION BIT FIXNUM BIGNUM KEYWORD MOD SIGNED-BYTE UNSIGNED-BYTE BASE-CHAR EXTENDED-CHAR STANDARD-CHAR SHORT-FLOAT LONG-FLOAT BOOLEAN SIMPLE-VECTOR SIMPLE-BIT-VECTOR SIMPLE-STRING SIMPLE-BASE-STRING SIMPLE-ARRAY BASE-STRING NIL ATOM SATISFIES AND OR NOT MEMBER EQL VALUES INTEGER RATIO'.split(' '));
const session = new Session(), w = session.world, show = printer(w);
try {
  const counts = {}, missing = {};
  for (const name of standardNames) {
    const word = w.cl(name), symbol = w.symbol(word);
    const actual = new Set();
    if (specialOperator(w, word)) actual.add('SPECIAL');
    if (symbol.function.bound) actual.add('FUNCTION');
    if (symbol.macro.bound) actual.add('MACRO');
    if (symbol.value.bound) actual.add(symbol.value.constant ? 'CONSTANT' : 'VARIABLE');
    if (w.symbol(w.setter(word)).function.bound) actual.add('SETTER');
    if (symbol.setfExpander.bound) actual.add('PLACE');
    const expected = roles.get(name);
    if (name.startsWith('&')) expected.add('LAMBDA-KEYWORD');
    if (['CALL-NEXT-METHOD','NEXT-METHOD-P'].includes(name)) expected.add('LOCAL-FUNCTION');
    if (['COMPILATION-SPEED','DEBUG','SAFETY','SPEED','SPACE'].includes(name)) expected.add('OPTIMIZATION');
    if (name === 'DECLARE') expected.add('DECLARATION-FORM');
    if (declarations.has(name)) expected.add('DECLARATION');
    if (types.has(name) || expected.has('CLASS')) expected.add('TYPE');
    for (const role of expected) {
      const observed = ['SPECIAL','FUNCTION','MACRO','SETTER','VARIABLE','CONSTANT'].includes(role);
      const verdict = !observed ? 'catalog' : actual.has(role) ? 'bound' : 'absent';
      const k = role + '/' + verdict;
      counts[k] = (counts[k] || 0) + 1;
      if (verdict === 'absent') (missing[role] ??= []).push(name);
      console.log(['CELL', name, role, verdict, [...actual].sort().join(',') || '-'].join('\t'));
    }
    if (!expected.size) console.log(['CELL', name, 'SYMBOL', 'catalog', [...actual].sort().join(',') || '-'].join('\t'));
  }
  console.log('ROLES', JSON.stringify(counts));
  for (const [kind, names] of Object.entries(missing)) console.log('ABSENT', kind, names.join(' '));
  for (const query of [
    "(values (fboundp 'and) (not (null (macro-function 'and))) (and 1 2))",
    "(values (fboundp 'loop) (not (null (macro-function 'loop))) (special-operator-p 'load-time-value))",
    "(values (fboundp 'compile) (fboundp 'ldiff) (fboundp 'tree-equal))",
  ]) console.log('PROBE', query, JSON.stringify(session.evaluate(query).map(x => show.print(x))));
} finally { session.close(); }
