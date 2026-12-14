import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { planCalls } from '../src/calls.ts';
import { compile, compileNanopass, decode } from '../src/index.ts';

test('the generated branch and its fresh labels agree on Mid, Wasm and native on re-entry', () => {
  const file = new URL('../examples/13-compiler.scm', import.meta.url);
  const app = compile(readFileSync(file, 'utf8'), file.pathname);
  checkReentry(app);
});

function checkReentry(app: ReturnType<typeof compile>) {
  assert.equal(app.run(), true);
  const web = instantiateWeb(app.wasm());
  const main = web.exports.main as () => bigint;
  assert.equal(decode(main()), true);
  assert.equal(decode(main()), true);

  // Scheme exports a tagged i64. The native spec host returns its raw bits.
  const dir = mkdtempSync(join(tmpdir(), 'ctk-scheme-'));
  try {
    const host = buildHost(dir), so = join(dir, 'compiler.so');
    compileNative(app.program, so, dir);
    const call = 'invoke 0 x' + Buffer.from('main').toString('hex') + '\n';
    const input = 'instantiate 0 ' + so + '\n' + call + call;
    const lines = execFileSync(host, [], { input, encoding: 'utf8' }).trim().split('\n');
    assert.equal(lines.shift(), 'ok');
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.match(line, /^ok [0-9a-f]+$/);
      assert.equal(decode(BigInt.asIntN(64, BigInt('0x' + line.slice(3)))), true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('Nanopass preserves a lifted recursive operator while freezing a mutable one on all engines', () => {
  const app = compileNanopass(`
    (let ((f (lambda (x) (+ x 1))))
      (let ((saved (f (begin (set! f (lambda (x) 0)) 41))))
        (let count-down ((n saved))
          (if (= n 0) (and (= saved 42) (= (f 41) 0)) (count-down (- n 1))))))`);
  const lifted = [...planCalls(app.core).omitted];
  assert.ok(lifted.some(binding => binding.name === 'count-down'));
  checkReentry(app);
});

test('nested callers survive deep mutual, self and indirect tail transfers on all engines', () => {
  checkReentry(compile(`
    (define (left n) (if (= n 0) 11 (right (- n 1))))
    (define (right n) (if (= n 0) 12 (left (- n 1))))
    (define (walk f n) (if (= n 0) 10 (f f (- n 1))))
    (define (swap n a b) (if (= n 0) a (swap (- n 1) b a)))
    (= (+ (left 65537) (walk walk 65537) (swap 65537 1 20)) 42)`));
});

test('Unicode lookups and indexed storage use the same layout on Mid and Wasm', () => {
  const build = compile(String.raw`(let ((v (vector (char-upcase #\λ) (digit-value #\x0664))))
    (and (char=? (vector-ref v 0) #\Λ)
         (= 4 (vector-ref v 1))
         (char-alphabetic? #\x10400)
         (char=? #\Σ (char-upcase #\ς))
         (char-ci=? #\σ #\Σ #\ς)
         (= 255 (bytevector-u8-ref #u8(0 #xff) 1))))`);
  assert.equal(build.run(), true);
  const vm = instantiateWeb(build.wasm());
  assert.equal(decode((vm.exports.main as () => bigint)()), true);
  assert.throws(() => compile(String.raw`#\xd800`), /Unicode scalar/);
  assert.throws(() => compile('(integer->char 55296)').run(), /unreachable/);
  assert.equal(compile(String.raw`(char->integer #\))`).run(), 41);
  assert.equal(compile(String.raw`(char->integer #\;)`).run(), 59);
});

test('transcendental imports preserve signed zero and optional arguments on Mid and Wasm', () => {
  const app = compile(`(and (= (log 8 2) 3.0) (< (atan -0.0 -1) -3.0)
    (> (atan 0.0 -1) 3.0) (= (atan 0.0) (sin 0)) (= (exp 0) (cos 0)))`);
  assert.equal(app.run(), true);
  const vm = instantiateWeb(app.wasm(), { math: Math });
  assert.equal(decode((vm.exports.main as () => bigint)()), true);
});

test('rational division and large powers are freestanding on Wasm', () => {
  const app = compile('(list (/ 2 6) (expt 2 -70) (+ 1 3/2))');
  const vm = instantiateWeb(app.wasm());
  const result = (vm.exports.main as () => bigint)();
  const actual = decode(result, new DataView((vm.exports.memory as { buffer: ArrayBuffer }).buffer));
  assert.equal(actual, '(1/3 1/1180591620717411303424 5/2)');
  assert.equal(app.run(), actual);
});

test('copying through cyclic vectors, closures and atomic payloads on all engines', () => {
  checkReentry(compile(String.raw`(define (relay f) (f))
    (let* ((p (cons 40 #f)) (v (vector p #u8(1 2 3 4) 2.0 #\x10400))
           (f (lambda () (+ (car (vector-ref v 0)) (vector-ref v 2)))))
      (set-cdr! p v)
      (let loop ((n 64) (x #f))
        (if (= n 0)
            (and (eq? (cdr x) v) (= (relay f) 42.0)
                 (eq? p (vector-ref (cdr p) 0))
                 (= (bytevector-u8-ref (vector-ref v 1) 3) 4)
                 (= (char->integer (vector-ref v 3)) #x10400))
            (loop (- n 1) (cons n v)))))`, '<engines>', undefined, { heapBytes: 4096, stress: true }));
});
