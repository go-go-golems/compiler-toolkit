import assert from 'node:assert/strict';
import { collect } from './30-observe.mjs';

const { compiler } = await import('@go-go-golems/ctk-scheme');
const { tk } = await import('@go-go-golems/compiler-toolkit');
const { native, Session } = await import('@go-go-golems/ctk-common-lisp');
const { nativeWindow } = await import('@go-go-golems/ctk-run/window');

const { batches } = collect(() => compiler('(define (f n) (+ n (if (= n 0) 0 (f (- n 1))))) (f 4)').get('checked'));
assert(batches.length > 0);
for (const { fn, groups, assignment } of batches) {
  for (const group of groups) for (const v of group) assert(assignment.has(v));
  console.log('Scheme', fn, groups.length, assignment.size);
}
const session = new Session();
const functions = [];
try {
  const link = (p, words) => {
    assert.deepEqual(words, functions.map(fn => fn.layout.words));
    return nativeWindow(p, words);
  };
  const [result] = tk.instrument({ after(e) {
    if (e.kind === 'stage' && e.name === 'sites') functions.push(...e.result.functions);
  } }, () => session.use(native(link)).evaluate('(let ((a 1)) (list (let ((b a)) b) (let ((c 42)) c)))'));
  assert(functions.length && result !== session.world.nil);
  for (const { id, points, layout } of functions)
    console.log('Lisp', id, points.size, layout.locals.size, new Set([...points.values()].map(p => p.active)).size);
} finally { session.close(); }
