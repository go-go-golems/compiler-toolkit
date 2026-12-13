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
