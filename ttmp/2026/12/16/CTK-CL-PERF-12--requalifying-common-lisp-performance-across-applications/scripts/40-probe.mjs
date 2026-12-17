// This file runs only from an isolated installation, never in a timed worker.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Heap, Session, World, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { serve } from './50-ctk.mjs';
import { observe } from './01-ledger.mjs';

const local = realpathSync(fileURLToPath(new URL('./apps/common-lisp/src/index.ts', import.meta.url)));
assert.equal(realpathSync(fileURLToPath(import.meta.resolve('@go-go-golems/ctk-common-lisp'))), local);

function packets() {
  const heap = new Heap({verify:true}), session = new Session(new World(heap));
  const m = session.machine;
  try {
    assert.deepEqual(session.evaluate('(+)'),[0n]);
    assert.deepEqual(session.evaluate('(values (+ 1 2) (values 3 4))'),[6n,6n]);
    assert.deepEqual(session.evaluate("(multiple-value-call #'values (values) (values 1 2) 3)"),[2n,4n,6n]);
    assert.deepEqual(session.evaluate("(catch 'exit (+ 2 (throw 'exit (values 3 4))))"),[6n,8n]);

    // The actual argument pair has no binding. A synchronous host call can
    // collect before invoking another Lisp closure, then reread the argument.
    session.evaluate('(defun nested-read (pair) (cons 0 nil) (car pair))');
    const nested = session.world.package('COMMON-LISP-USER').find('NESTED-READ');
    let entered = 0;
    m.install('IDENTITY', args => {
      assert.equal(args.length,1);
      const pair = args[0];
      heap.collect();
      assert.equal(heap.kind(pair),'pair');
      const result = m.call(m.fn(nested),args);
      heap.collect();
      assert.equal(heap.get(pair,0),result[0]);
      entered++;
      return result;
    });
    assert.deepEqual(session.evaluate('(identity (cons 42 nil))'),[84n]);
    assert.deepEqual(session.evaluate("(multiple-value-call #'identity (values (cons 43 nil)))"),[86n]);
    assert.equal(entered,2);
    heap.verify();

    // The verifier protects stack depth, not a singleton shape. Exercise
    // the real step method at both opcodes with isolated synthetic frames.
    const choices = [[],[0n],[2n,4n],[,6n]];
    const cases = [[], ...choices.map(a => [a]), ...choices.flatMap(a => choices.map(b => [a,b]))];
    const invoke = m.invoke;
    let count = 0;
    try {
      for (const op of ['call','mvCall']) for (const input of cases) {
        const stack = [[20n],[22n],...input], prefix = stack[0];
        const before = stack.map(packet => packet.slice());
        const expected = input.flat();
        m.invoke = (fn,args) => {
          assert.equal(fn,22n);
          assert.deepEqual(args,expected);
          args.push(24n);
          assert.deepEqual(stack,before);
          return args;
        };
        m.step({ stack },{ op, count:input.length });
        assert.equal(stack[0],prefix);
        assert.deepEqual(stack,[[20n],[...expected,24n]]);
        ++count;
      }
    } finally { m.invoke = invoke; }
    console.log('PACKETS',count,'reentrant',entered,'resolved','apps/common-lisp/src/index.ts');
  } finally { session.close(); }
}

// This diagnostic positively checks for the known difference in the
// unsnapshotted controls. Only base and snapshot should agree everywhere.
function order(variant) {
  const direct = op => variant === 'all' || variant === (op === 'call' ? 'ordinary' : 'multi');
  const s = new Session(), w = s.world, m = s.machine;
  const result = {};
  try {
    const saved = m.invoke;
    try {
      m.invoke = (_,args) => args;
      for (const op of ['call','mvCall']) {
        const first = [10n], later = [12n], stack = [[0n],first,later,[16n]], events = [];
        Object.defineProperty(first,0,{get(){
          events.push('inner-1');
          stack[2] = [14n];
          return 10n;
        }});
        Object.defineProperty(later,0,{get(){ events.push('inner-2'); return 12n; }});
        Object.defineProperty(stack,3,{configurable:true,get(){ events.push('outer-3'); return [16n]; }});
        m.step({stack},{op,count:3});
        assert.deepEqual(stack,[[10n,direct(op) ? 14n : 12n,16n]]);
        assert.deepEqual(events,direct(op) ? ['inner-1','outer-3'] : ['outer-3','inner-1','inner-2']);
        result[op] = [Number(stack[0][1]), ...events];

        // Bounds are taken per packet. A getter may delete a word
        // before it would be read and append a word outside the bound.
        const words = [2n,4n,6n], changing = [[0n],words];
        Object.defineProperty(words,0,{get(){ delete words[1]; words.push(8n); return 2n; }});
        m.step({stack:changing},{op,count:1});
        assert.deepEqual(changing,[[2n,6n]]);
        if (!direct(op)) {
          const holes = [[0n],,[14n]];
          m.step({stack:holes},{op,count:2});
          assert.deepEqual(holes,[[14n]]);
        }
      }
    } finally { m.invoke = saved; }

    // A trusted host can return sparse accessor-backed words. Confirm
    // the real MULTIPLE-VALUE-CALL reads only the original packet width.
    let reads = 0;
    const capture = w.intern('CAPTURE-PAIR');
    s.platform().install(capture,2,args => args)
      .install(w.intern('HOST-WORDS'),0,() => {
        const values = [2n,,6n];
        Object.defineProperty(values,0,{get(){ reads++; values.push(8n); return 2n; }});
        return values;
      });
    assert.deepEqual(s.evaluate("(multiple-value-call #'capture-pair (host-words))"),[2n,6n]);
    assert.equal(reads,1);
    result.hostReads = reads;

    // Use only the public Backend and Platform APIs here. A generated
    // service publishes three ordinary arrays. The first operand is a
    // getter replacing the next packet as the VM prepares the call.
    let published = 0;
    const target = native(nativeWindow);
    s.use({
      compile(graph,world,linkage) {
        const code = graph.get('bytecode');
        const unit = target.compile(graph,world,linkage);
        return {
          bytes:unit.bytes,
          close(){ unit.close(); },
          resume(id,frame) {
            const request = unit.resume(id,frame);
            const op = code.functions[id].instructions[request.pc];
            if (op.op === 'call' && op.direct === capture) {
              assert.equal(op.count,2);
              const stack = frame.stack, first = stack.length-2;
              assert.deepEqual(stack.slice(first),[[2n],[4n]]);
              Object.defineProperty(stack[first],0,{get(){ stack[first+1]=[6n]; return 2n; }});
              published++;
            }
            return request;
          },
        };
      },
    });
    const actual = s.evaluate('(capture-pair 1 2)');
    assert.equal(published,1);
    assert.deepEqual(actual,[2n,direct('call') ? 6n : 4n]);
    result.backend = actual.map(Number);
    console.log('ORDER',variant,JSON.stringify(result));
  } finally { s.close(); }
}

if (process.argv[2] === 'packets') {
  packets();
  order(process.argv[3]);
}
else {
  assert.deepEqual(process.argv.slice(2),['vm','check']);
  await serve('vm','check',observe);
}
