import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSource, translate, HostRuntime, verifyFunction } from '../src/browser.ts';

function runtime(source: string, globals: object = globalThis) {
  const { program, refused } = compileSource(source);
  assert.deepEqual(refused.map(r => r.error.message), []);
  const { module, skipped } = translate(program);
  assert.deepEqual(skipped.map(s => s.error.message), []);
  return new HostRuntime(module, globals);
}

test('await preserves registers, contexts and independent activations', async () => {
  const log: number[] = [];
  const rt = runtime(`
    return async function work(input, ...more) {
      let value = this.x;
      const read = () => value;
      log.push(value);
      for (let i = 0; i < 2; i++) value += await input;
      return read() + more[0] + arguments.length;
    }
  `, { log });
  const trace: string[] = [];
  rt.onAsync = e => trace.push(e.id + ':' + e.phase);
  const f = rt.main() as Function;
  const a = f.call({ x: 2 }, 3, 5);
  const b = f.call({ x: 4 }, Promise.resolve(2), 1);
  assert.deepEqual(log, [2, 4]);
  assert.equal(rt.currentAsync(), undefined);
  assert.deepEqual(await Promise.all([a, b]), [15, 11]);
  assert.deepEqual(trace.filter(s => s.startsWith('1:')), ['1:enter', '1:suspend', '1:resume', '1:suspend', '1:resume', '1:leave']);
  assert.throws(() => Reflect.construct(f, []), TypeError);
});

test('rejection re-enters catch, finally can suspend and return adopts a promise', async () => {
  const log: string[] = [];
  const result = runtime(`
    return (async () => {
      try { await Promise.reject('bad') }
      catch (e) { log.push(e); return Promise.resolve(7) }
      finally { log.push(await 'exit') }
    })()
  `, { log, Promise }).main();
  assert.equal(await result, 7);
  assert.deepEqual(log, ['bad', 'exit']);
  await assert.rejects(runtime('return (async () => { throw Error("early") })()').main() as Promise<unknown>, /early/);
});

test('the verifier checks paired suspension sites with source offsets', () => {
  const src = 'async function f() { return await 1 }';
  const f = [...compileSource(src).program.functions.values()].find(f => f.resumeKind)!;
  const suspend = f.instrs.find(i => i.name === 'SuspendGenerator')!;
  assert.equal(f.positions.get(suspend.offset), src.indexOf('await'));
  suspend.operands[3]++;
  assert.match(verifyFunction(f).join(), /invalid suspension site/);
});

test('generator parameters run at call, body at next, returns unwind through a yielding finally', () => {
  const log: string[] = [];
  const f = runtime(`
    return function* notes(x = log.push("param")) {
      log.push("body");
      try { yield x; yield* [2,3] }
      catch (e) { yield e }
      finally { yield "cleanup" }
    }
  `, { log }).main() as () => Generator;
  const a = f(), b = f();
  assert.deepEqual(log, ['param', 'param']);
  assert.deepEqual(a.next(7), {value: 1, done: false});
  assert.equal(a.next().value, 2);
  assert.deepEqual(a.return(9), {value: 'cleanup', done: false});
  assert.deepEqual(a.next(), {value: 9, done: true});
  assert.equal(b.next().value, 2);
  assert.equal(b.throw(5).value, 5);
  assert.deepEqual([...b], ['cleanup']);
  assert.throws(() => b.throw(Error('late')), /late/);
});

test('yield* forwards sent values and a missing throw closes the iterator', () => {
  const iter = runtime(`
    function* sub() { return 1 + (yield 4) }
    return (function* () { yield yield* sub(); try { yield* [9] } catch (e) { return e instanceof TypeError } })()
  `).main() as Generator;
  assert.equal(iter.next().value, 4);
  assert.equal(iter.next(7).value, 8);
  assert.equal(iter.next().value, 9);
  assert.deepEqual(iter.throw(0), {value: true, done: true});
});
