import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, compileNanopass, decode } from '../src/index.ts';

const stress = (source: string, heapBytes?: number) =>
  compile(source, '<stress>', undefined, { stress: true, heapBytes });

for (const build of [compile, compileNanopass]) test(build.name + ' reuses space and releases all shadow frames on tail allocation and reentry', () => {
  // A pair costs 24 bytes including its tracing header. Use the same trip
  // count as 06-growth, and keep just one pair at each back edge.
  const trips = 4096, heapBytes = 512;
  const app = build(`(let loop ((n ${trips}) (last #f))
    (if (= n 0) (car last) (loop (- n 1) (cons n '()))))`, '<pressure>', undefined,
    { heapBytes, rootBytes: 1024 });
  const vm = app.instantiate();
  for (let run = 0; run < 2; run++) {
    assert.equal(decode(vm.invoke('main', [])[0] as bigint), 1);
    const read = (name: string) => vm.invoke('__' + name, [])[0] as number;
    const collections = read('collections'), reclaimed = read('reclaimed'), copied = read('copied');
    const bytes = vm.mem0().dv.byteLength;
    console.log({ trips, heapBytes, collections, reclaimed, copied, bytes });
    assert.ok(collections > 1);
    assert.ok(reclaimed >= trips * 24 - heapBytes);
    assert.ok(copied >= 24 && copied <= heapBytes);
    assert.equal(bytes, 65536); // image, roots and both spaces fit one Wasm page
  }
});

test('collection preserves a suspended caller, shared mutable cells, siblings and cycles', () => {
  const app = stress(`(define (make x)
      (cons (lambda () (set! x (+ x 1))) (lambda () x)))
    (define (call f) (f))
    (let* ((garbage (list 0 1 2)) (fs (make 40))
           (ring (cons fs '())) (v (vector ring ring)))
      (set-cdr! ring v)
      (call (car fs))
      (call (car (car (vector-ref v 0))))
      (and (eq? v (cdr (vector-ref v 1)))
           (eq? fs (car (vector-ref v 0)))
           (= 42 (call (cdr fs)))))`);
  assert.equal(app.run(), true);
});

test('the weak intern chain retains live spellings and excludes discarded ones', () => {
  const app = stress(`(let* ((s (string-append "sche" "me")) (k (string->symbol s)))
    (let loop ((n 256))
      (if (= n 0)
          (and (eq? k (string->symbol (string-append "sche" "me")))
               (string=? s (symbol->string k)))
          (begin (string-append "unused" (number->string n)) (loop (- n 1))))))`, 4096); // 256 distinct spellings alone exceed this bound
  assert.equal(app.run(), true);
});

test('ports retain their state across moves and host-constructed cycles survive', () => {
  const app = stress(`(let* ((discard (list 1 2)) (out (open-output-string))
      (in (open-input-string "#0=#(42 #0#) 7")) (v (read in)))
    (define (relay x) (write x out) (read in))
    (let ((n (relay (vector-ref v 0))))
      (and (eq? v (vector-ref v 1)) (= n 7) (string=? "42" (get-output-string out)))))`);
  assert.equal(app.run(), true);
});

test('fixed cells and an escaped continuation remain rooted during full stress', () => {
  const app = stress(`(define state (cons 40 '()))
    (define resume #f)
    (let ((x (call/cc (lambda (k) (set! resume k) 0))))
      (if (= x 0) (resume 2) (+ (car state) x)))`);
  assert.equal(app.run(), 42);
});

test('a live graph exceeding the configured heap traps without overwriting roots', () => {
  assert.throws(() => compile('(make-vector 128 0)', '<full>', undefined, { heapBytes: 512 }).run(), /unreachable/);
  assert.throws(() => compile('1', '<unaligned>', undefined, { heapBytes: 9 }), /word-aligned/);
});
