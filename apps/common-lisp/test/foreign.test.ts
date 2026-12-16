import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap, native, printer, restore, Session, World } from '../src/index.ts';
import { bindings, callback, handle, type Scalar } from '@go-go-golems/ctk-common-lisp/node-foreign';

function sample() {
  const counter = handle('counter', 'RELEASE', 'dispose_counter');
  const lib = bindings('CTK-PROBE')
    .source(`
      typedef struct { uint64_t initial; } counter;
      static int32_t live;
      static counter *new_counter(uint64_t n) {
        counter *p = malloc(sizeof(*p));
        if (p) { live++; p->initial = n; }
        return p;
      }
      static counter *visit_and_return(int (*visit)(void *), void *ctx) {
        counter *p = new_counter(0);
        if (p) visit(ctx);
        return p;
      }
      static void dispose_counter(counter *p) { live--; free(p); }
      static int32_t count_live(void) { return live; }
      static uint64_t get_counter(counter *p) { return p->initial; }
      static uint64_t visit(counter *p, const uint8_t *data, size_t count,
                            int (*f)(void *, uint64_t, uint8_t), void *ctx) {
        uint64_t total = p->initial;
        for (size_t i = 0; i < count; i++) {
          total += data[i];
          if (f(ctx, total, data[i])) break;
        }
        return total;
      }
      static int64_t sum(int64_t initial, const uint8_t *data, size_t count, const char **error) {
        for (size_t i = 0; i < count; i++) {
          if (initial > INT64_MAX - data[i]) { *error = "overflow in sum"; return 0; }
          initial += data[i];
        }
        return initial;
      }
      static uint64_t byte_length(const char *s) { return strlen(s); }
    `)
    .bind('LIVE', 'count_live', f => f.returns('i32'))
    .bind('RESERVE', 'new_counter', f => f.takes('u64').returns(counter))
    .bind('NEW-AND-VISIT', 'visit_and_return', f => f.takes(callback()).returns(counter))
    .bind('VALUE', 'get_counter', f => f.takes(counter).returns('u64'))
    .bind('VISIT', 'visit', f => f.takes(counter, 'bytes', callback('u64', 'u8')).returns('u64'))
    .bind('SUM', 'sum', f => f.takes('i64', 'bytes').returns('i64').errors())
    .bind('BYTE-LENGTH', 'byte_length', f => f.takes('text').returns('u64'));
  for (const bits of [8, 16, 32, 64] as const) for (const prefix of ['i','u'] as const) {
    const type: Scalar = `${prefix}${bits}`;
    const c = (prefix === 'i' ? 'int' : 'uint') + bits + '_t';
    lib.source(`static ${c} echo_${type}(${c} value) { return value; }`)
      .bind(type.toUpperCase(), 'echo_' + type, f => f.takes(type).returns(type));
  }
  return lib;
}

const stress = () => new World(new Heap({ verify: true, stress: true }));
const module = sample().plan().get('module');

test('foreign declaration inspection is passive, documented and independent of compilation', () => {
  const lib = bindings('EXAMPLE').source('static uint32_t test(uint32_t x) { return x; }')
    .bind('ECHO', 'test', f => f.takes('u32').returns('u32')
      .doc(({ params }) => ({ summary: 'Calls ' + params.symbol })));
  const plan = lib.plan();
  assert.equal(lib.functions().get('ECHO').help().summary, 'Calls test');
  const description = lib.functions().describe();
  description[0].inputs.length = 0;
  assert.deepEqual(lib.describe().functions[0].inputs, ['u32']);
  lib.functions().get('ECHO').takes('bytes');
  assert.equal(plan.get('abi').bindings[0].inputs.length, 1);
  assert.match(plan.get('c'), /_Generic\(&test, uint32_t \(\*\)\(uint32_t\)/);
  assert.throws(() => lib.bind('ECHO', 'test', () => {}), /duplicate/);
  assert.throws(() => lib.bind('INJECT', 'invalid()', () => {}), /C identifier/);
  assert.throws(() => lib.bind('NEW', 'new_item', f => f.returns(handle('item', 'ECHO', 'dispose')))
    .plan().get('abi'), /duplicate/);
  if (false) {
    // @ts-expect-error byte pointers require an input lifetime
    lib.functions().get('ECHO').returns('bytes');
    // @ts-expect-error callback fields cannot borrow a Lisp-owned handle
    callback(handle('counter', 'FREE', 'free_counter'));
  }
});

test('all fixed-width signed and unsigned boundaries are checked in the generated C wrapper', () => {
  const s = new Session(stress()), w = s.world, h = w.heap;
  try {
    module.install(s);
    for (const bits of [8n, 16n, 32n, 64n]) for (const prefix of ['i','u']) {
      const low = prefix === 'i' ? -(1n << (bits - 1n)) : 0n;
      const high = low + (1n << bits) - 1n;
      const name = 'ctk-probe:' + prefix + bits;
      const packet = s.evaluate(`(values (${name} ${low}) (${name} ${high})
        (handler-case (${name} ${low-1n}) (error () :low))
        (handler-case (${name} ${high+1n}) (error () :high)))`);
      assert.deepEqual(packet.slice(0, 2).map(x => h.integerValue(x)), [low, high]);
      assert.deepEqual(packet.slice(2), [w.keyword('LOW'), w.keyword('HIGH')]);
    }
    const run = (src: string) => s.evaluate(src).map(x => printer(w).print(x));
    assert.deepEqual(run(`(values (ctk-probe:sum -258 #(0 1 254 255))
                                   (ctk-probe:sum -2 #())
                                   (ctk-probe:byte-length "水🙂")
                                   (ctk-probe:byte-length ""))`), ['252','-2','7','0']);
    assert.deepEqual(run(`(values
      (handler-case (ctk-probe:sum 9223372036854775807 #(1)) (error () :overflow))
      (handler-case (ctk-probe:sum 0 #(256)) (type-error () :octet))
      (handler-case (ctk-probe:sum 0 #(1 -1)) (type-error () :negative))
      (handler-case (ctk-probe:sum 0 #2A((1))) (type-error () :rank))
      (handler-case (ctk-probe:byte-length (string (code-char 0))) (error () :nul)))`),
      [':OVERFLOW',':OCTET',':NEGATIVE',':RANK',':NUL']);
    for (const vector of ['#(256)', '#(-1)', '#(water)', '"water"', '#2A((1))']) {
      assert.deepEqual(run(`(handler-case (ctk-probe:sum 0 ${vector})
        (type-error (e) (typep (type-error-datum e) (type-error-expected-type e))))`), ['NIL'], vector);
    }
    h.verify();
  } finally { s.close(); }
});

for (const mode of ['vm', 'native']) test('C callbacks operate on bounded copies and leased resources in ' + mode, () => {
  const s = new Session(stress());
  try {
    if (mode === 'native') s.use(native(nativeWindow));
    module.install(s);
    const show = printer(s.world);
    const run = (src: string) => s.evaluate(src).map(x => show.print(x));
    for (const type of ['T', '(UNSIGNED-BYTE 8)']) {
      assert.deepEqual(run(`(let* ((h (ctk-probe:reserve 5))
                              (v (make-array 5 :element-type '${type} :initial-contents '(99 1 2 255 7)))
                              (view (make-array 4 :element-type '${type} :displaced-to v
                                                 :displaced-index-offset 1 :fill-pointer 3))
                              (seen nil))
      (unwind-protect
          (values (ctk-probe:visit h view
                    (lambda (sum byte)
                      (setf (aref v 2) 100)
                      (push (list sum byte (ctk-probe:value h)) seen)
                      (= byte 2)))
                  (reverse seen) (ctk-probe:sum -1 view) (array-element-type view))
        (ctk-probe:release h)))`), ['8','((6 1 5) (8 2 5))','355',type]);
    }
    assert.deepEqual(run(`(let ((h (ctk-probe:reserve 7)))
      (unwind-protect
          (catch 'done
            (ctk-probe:visit h #(2 3) (lambda (x y)
              (handler-case (ctk-probe:release h)
                (error () (throw 'done (values (list x y) (ctk-probe:live))))))))
        (ctk-probe:release h)))`), ['(9 2)','1']);
    // The constructor returns an owned handle to a caller that has already
    // exited through its callback. Inspect C's own live count before any GC.
    assert.deepEqual(run("(catch 'escape (ctk-probe:new-and-visit (lambda () (throw 'escape 12))))"), ['12']);
    assert.deepEqual(run('(ctk-probe:live)'), ['0']);
    assert.deepEqual(run('(handler-case (ctk-probe:value 42) (error () :invalid))'), [':INVALID']);
    s.platform().assertIdle();
    assert.equal(s.platform().describe().retainedCallbacks, 0);
    if (mode === 'native') assert(s.describe().native.invocations > 0);
    s.world.heap.verify();
  } finally { s.close(); }
});

test('an image rejects a different ABI even when the Lisp name and arity match', () => {
  const s = new Session();
  const signed = bindings('CTK-IDENTITY').source('static int64_t echo(int64_t n) { return n; }')
    .bind('ECHO', 'echo', b => b.takes('i64').returns('i64')).plan().get('module');
  const unsigned = bindings('CTK-IDENTITY').source('static uint64_t echo(uint64_t n) { return n; }')
    .bind('ECHO', 'echo', b => b.takes('u64').returns('u64')).plan().get('module');
  let bytes: Uint8Array;
  try {
    signed.install(s);
    s.evaluate("(defvar *identity* #'ctk-identity:echo)");
    bytes = s.image().save();
  } finally { s.close(); }
  assert.throws(() => restore(bytes, fresh => unsigned.install(fresh)), /incompatible image binding/);
  const fresh = restore(bytes, target => signed.install(target));
  try {
    assert.deepEqual(fresh.evaluate('(funcall *identity* -1)'), [fresh.world.heap.integer(-1n)]);
  } finally { fresh.close(); }
});
