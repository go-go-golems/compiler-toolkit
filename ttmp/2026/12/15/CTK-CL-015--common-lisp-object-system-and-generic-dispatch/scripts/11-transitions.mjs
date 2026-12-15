import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

// CLHS 4.3.6 and 7.2.1. Distinguish storage, boundness, and a bound NIL.
// Each program also mutates X after the transition. A newly allocated peer
// must see the write iff storage belongs to the class.
const programs = [];
for (const operation of ['redefine', 'change']) {
  for (const before of ['absent', 'instance', 'class']) {
    for (const state of before === 'absent' ? ['absent'] : ['unbound', 'nil', 'value']) {
      for (const after of ['absent', 'instance', 'class']) {
        const tag = [operation, before, state, after].join('-');
        const original = tag + '-original';
        const target = operation === 'change' ? tag + '-target' : original;
        const oldSlot = before === 'absent' ? '' : '(x :allocation :' + before + ')';
        const newSlot = after === 'absent' ? '' : '(x :allocation :' + after + ' :initform :fresh)';
        const instance = '*' + tag + '*';
        const setup = [
          '(defclass ' + original + ' () (' + oldSlot + '))',
          "(defparameter " + instance + " (make-instance '" + original + '))',
        ];
        if (state === 'value' || state === 'nil')
          setup.push("(setf (slot-value " + instance + " 'x) " + (state === 'nil' ? 'nil' : ':old') + ')');
        setup.push('(defclass ' + target + ' () (' + newSlot + '))');
        if (operation === 'change') setup.push("(change-class " + instance + " '" + target + ')');
        const observe = `(let* ((o ${instance})
            (sibling (allocate-instance (class-of o)))
            (initial (cond ((not (slot-exists-p o 'x)) :absent)
                           ((not (slot-boundp o 'x)) :unbound)
                           (t (slot-value o 'x)))))
          (when (slot-exists-p o 'x) (setf (slot-value o 'x) :observed))
          (list initial (when (and (slot-exists-p sibling 'x) (slot-boundp sibling 'x))
                          (slot-value sibling 'x))))`;
        const retained = after === 'instance' && before !== 'absent' ||
          operation === 'redefine' && after === 'class' && before === 'class';
        const initial = after === 'absent' ? ':ABSENT' : !retained ? ':FRESH'
          : state === 'value' ? ':OLD' : state === 'nil' ? 'NIL' : ':UNBOUND';
        const expected = '(' + initial + (after === 'class' ? ' :OBSERVED)' : ' NIL)');
        programs.push({ tag, setup, observe, expected });
      }
    }
  }
}

const source = programs.flatMap(({ setup, observe }) => [...setup, '(format t "~s~%" ' + observe + ')']).join('\n');
const [version, ...reference] = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'],
  { input: '(format t "~a~%" (lisp-implementation-version))\n' + source, encoding: 'utf8' }).trimEnd().split('\n');
assert.equal(reference.length, programs.length);
const s = new Session(), show = printer(s.world);
try {
  console.log('CASE\ttransition\tCLHS\tSBCL\tVM');
  const mismatches = [], differences = [];
  for (const [i, { tag, setup, observe, expected }] of programs.entries()) {
    s.evaluate(setup.join('\n'), tag + '.lisp');
    s.world.heap.collect();
    const values = s.evaluate(observe, tag + '.lisp');
    const actual = values.map(word => show.print(word)).join(' ');
    console.log(['CASE', tag, expected, reference[i], actual].join('\t'));
    if (actual !== expected) mismatches.push(tag);
    if (reference[i] !== expected) differences.push(tag);
  }
  console.log('TRANSITIONS', JSON.stringify({ version, count: programs.length, mismatches, differences }));
  assert.deepEqual(mismatches, []);
} finally { s.close(); }
