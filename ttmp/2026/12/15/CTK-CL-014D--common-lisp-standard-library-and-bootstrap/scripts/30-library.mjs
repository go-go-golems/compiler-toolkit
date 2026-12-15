import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { printer } from '@go-go-golems/ctk-common-lisp';
import { KernelSession } from '../../../../../../apps/common-lisp/src/world/session.ts';
import '../../../../../../apps/common-lisp/test/library-lists.test.ts';
import '../../../../../../apps/common-lisp/test/places.test.ts';
import '../../../../../../apps/common-lisp/test/pattern.test.ts';

// Exercise original sources via ordinary compile and fresh-world linking.
const compiler = new KernelSession();
const units = [];
for (const [file, text] of [['package', '(defpackage #:ctk.library (:use #:cl))'],
  ...['lists', 'trees'].map(name => [name, readFileSync('apps/common-lisp/lib/' + name + '.lisp', 'utf8')])]) {
  const unit = compiler.compile(text, file + '.lisp');
  console.log('COMPILED', JSON.stringify(unit.describe()));
  compiler.load(unit);
  units.push(unit);
}
compiler.close();
compiler.world.heap.collect();

const forms = [];
// Cross the empty, singleton and head/interior/tail cases with all cut boundaries.
for (const list of ['nil', '(a)', '(a . z)', '(a b c)', '(a b c . z)']) {
  for (const n of [0, 1, 2, 3, 4, 2n ** 100n]) {
    forms.push(`(values (last '${list} ${n}) (butlast '${list} ${n}) (nbutlast (copy-list '${list}) ${n}))`);
  }
  forms.push(`(values (tailp 'z '${list}) (tailp nil '${list}) (ldiff '${list} 'z) (ldiff '${list} 'u))`);
}
forms.push(
  "(revappend '(1 2 3) :z)",
  "(nreconc (list 1 2 3) '(4 . z))",
  "(copy-alist '(nil (1 2 3) ((a) . 2)))",
  "(let ((x (pairlis '(a b) '(1 2) '((c . 3))))) (values (assoc 'a x) (assoc 'b x) (cddr x)))",
  "(tree-equal '(a . b) '(a . b) :test (constantly nil))",
  "(tree-equal '(1 . 3) '(2 . 4) :test-not #'>=)",
);
for (const n of ['', 'n']) forms.push(
  `(${n}subst 4 2 (list* 1 2 3) :test (lambda (x y) (and (realp y) (< x y))))`,
  `(${n}subst :x '(2 . 3) (list* 1 2 3) :test 'equal)`,
  `(${n}subst-if :x #'numberp (list* 1 'a 2))`,
  `(${n}subst-if-not nil #'consp (list* 1 2 3))`,
  `(${n}sublis '((1 . x) (5 . y) (10 . z)) (list 0 3 8 20)
     :test (lambda (x y) (and (realp x) (< x y))))`,
  `(${n}sublis '((1 . nil) (1 . second) (2 . a)) (list 0 1 2)
     :key (lambda (x) (if (numberp x) (1+ x) x)) :key #'identity)`,
);
// Include every binary tree through two levels, the smallest grammar that
// exercises both left and right nested rewrites. NIL also tests a matched
// leaf whose replacement has to be distinguished from a failed match.
const leaves = ['nil', '1', '2'];
const pairs = nodes => nodes.flatMap(x => nodes.map(y => '(' + x + ' . ' + y + ')'));
for (const tree of [...leaves, ...pairs([...leaves, ...pairs(leaves)])]) {
  forms.push(`(let ((tree '${tree}))
    (values (subst nil 1 tree)
            (nsubst 2 nil (copy-tree tree))
            (subst-if 1 #'null tree)
            (nsublis '((nil . 2) (2 . 1)) (copy-tree tree))
            (sublis '(((1 . 2) . :hit) (2 . nil)) tree :test #'equal)
            tree))`);
}
for (const side of ['', 'left-', 'right-']) for (const bag of ['nil', '"🚀"', "'(#\\A #\\B)"]) {
  forms.push(`(string-${side}trim ${bag} "🚀AB🚀A🚀")`);
}
forms.push(
  "(ecase nil (nil :never) ((nil) (values :ok 2)))",
  "(ecase 'otherwise (otherwise :ok))",
  `(let ((v (vector :bad)) (count 0))
     (values (handler-bind ((type-error (lambda (c) (store-value :ok c))))
               (ccase (aref v (progn (incf count) 0)) (:ok :done)))
             (aref v 0) count))`,
);
const expected = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'], {
  input: '(setq *print-pretty* nil)\n' + forms.map(c => '(print (multiple-value-list ' + c + '))').join('\n'),
  encoding: 'utf8',
}).trim().split('\n').map(s => s.trim());
assert.equal(expected.length, forms.length);
const s = new KernelSession();
try {
  for (const u of units) s.load(u);
  const display = printer(s.world);
  for (const [index, form] of forms.entries()) {
    const packet = s.evaluate(form).map(x => display.print(x));
    assert.equal('(' + packet.join(' ') + ')', expected[index], form);
  }
  console.log('MATCHED', forms.length);
} finally { s.close(); }
