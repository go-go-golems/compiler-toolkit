import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { compiler, decode } from '../src/index.ts';
import { PAIR, WORD } from '../src/values.ts';

// Only one branch of relay calls another procedure after allocating a pair.
// Keep p and its alias live in the caller through both returns. Reading only
// printed output could accept two independent pairs with the same contents.
const graph = compiler(`(define (touch p) (set-car! p 42) (cons p '()))
  (define (relay p move)
    (let ((dead (cons 0 '())))
      (if move (touch p) (cons p '()))))
  (let* ((discard (list 1 2 3)) (p (cons 41 '())) (both (cons p p))
         (before (relay (car both) #f)) (after (relay (cdr both) #t)))
    (and (eq? p (car before)) (eq? p (car after))
         (eq? (car both) (cdr both))
         (cons (car before) after)))`, { heap: { stress: true, heapBytes: 4096, rootBytes: 1024 } });

function check(word: bigint, memory: DataView) {
  assert.equal(decode(word, memory), '((42) (42))');
  const head = Number(word - PAIR);
  const next = Number(memory.getBigInt64(head + WORD, true) - PAIR);
  assert.equal(memory.getBigInt64(head, true), memory.getBigInt64(next, true));
}

for (const route of ['direct', 'checked'] as const) {
  test(route + ' forwards a shared pair through nested calls on WebAssembly and native re-entry', () => {
    const app = graph.get(route);
    const { exports } = instantiateWeb(app.wasm());
    const vm = nativeInstance(app.program);
    try {
      const { min, max } = app.program.module.mems[0]!.limits;
      assert.equal(min, max); // the bounded heap and copy buffer fit in this prefix
      for (let run = 0; run < 2; run++) {
        const result = (exports.main as () => bigint)();
        check(result, new DataView((exports.memory as { buffer: ArrayBuffer }).buffer));
        const [word] = vm.invoke('main', [], { params: [], results: ['i64'] });
        check(word, vm.snapshot(0, min * PAGE));
        const [collections] = vm.invoke('__collections', [], { params: [], results: ['i32'] });
        assert.equal(collections, (exports.__collections as () => number)());
        assert.ok(collections > 0);
      }
    } finally { vm.close(); }
  });
}
