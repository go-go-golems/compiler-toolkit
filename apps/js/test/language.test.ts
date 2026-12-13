import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModules, ModuleSession, compileSource, translate, HostRuntime, verifyFunction } from '../src/browser.ts';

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

test('linked live cells, lazy import, aliases, re-exports and session isolation', async () => {
  const pkg = compileModules('main.js', {
    'state.js': 'export let n = 0; export function inc(){ n++ }',
    'barrel.js': 'export * from "./state.js"; export * as state from "./state.js"',
    'main.js': `import {n as count, inc, state} from './barrel.js'
      import lib from 'lib'
      export {count, inc, state}
      export default async path => (await import(path)).read(count + lib)
      export function assign() { count = 0 }`,
    'dir/lazy.js': 'hits.push(1); export const read = x => x * 2',
  });
  const hits: number[] = [];
  const make = () => new ModuleSession(structuredClone(pkg), { globals: { hits, TypeError }, libraries: { lib: {default: 3} } }).run();
  const a = make(), b = make();
  a.inc();
  assert.equal(a.count, 1);
  assert.equal(a.state.n, 1);
  assert.equal(b.count, 0);
  assert.throws(() => a.assign(), TypeError);
  assert.equal(hits.length, 0);
  const pending = [a.default('./dir/lazy.js'), a.default('./dir/lazy.js')];
  assert.equal(hits.length, 0, 'import() must return before evaluating the lazy module');
  assert.deepEqual(await Promise.all(pending), [8, 8]);
  assert.equal(hits.length, 1);
  await assert.rejects(a.default('../outside.js'), /outside/);
  assert.equal(pkg.program.functions.get('state.js:src@root')!.file, 'state.js');
});

test('module cycles see hoisted functions and lexical holes, star conflicts fail at link', () => {
  const a = 'import {v} from "./b"; export function f(){return 7}; export const x = v';
  assert.equal(new ModuleSession(compileModules('a', {a, b: 'import {f} from "./a"; export const v = f()'})).run().x, 7);
  assert.throws(() => new ModuleSession(compileModules('a', {a, b: 'import {x} from "./a"; export const v = x'})).run(), ReferenceError);
  assert.throws(() => new ModuleSession(compileModules('a', {
    a: 'import {x} from "./b"', b: 'export * from "./c"; export * from "./d"',
    c: 'export let x = 1', d: 'export let x = 1',
  })), /ambiguous/);
});

test('class receivers distinguish prototype membership, super access and a private brand', () => {
  const result = runtime(`return (() => {
 class Item { #id; constructor(id){ this.#id = id } get label(){return 'row'+this.#id} static owns(o){return #id in o} }
 class Row extends Item { constructor(id){ super(id) } info() {return super.label} }
 const item = new Row(7)
 return [item.info(), item instanceof Item,Item.owns(item), Item.owns(Object.create(Item.prototype))]
})()`).main();
  assert.deepEqual(result, ['row7', true, true, false]);
});

test('computed keys see the uninitialized class name and static initializers see the constructor', () => {
  assert.throws(() => runtime('class C { [C.name]() {} }').main(), ReferenceError);
  assert.throws(() => runtime('const C = {}; return class C { static [C.name] = 1 }').main(), ReferenceError);
  assert.equal(runtime(`
    let read;
    const Result = class C {
      [(read = () => C, 'key')]() { return C }
      static value = read()
    }
    return Result.value === Result && new Result().key() === Result
  `).main(), true);
});

test('class bodies initialize in order and preserve the home object and new target', () => {
  const log: string[] = [];
  class Base {
    constructor() { log.push('base'); }
    set x(_: unknown) { throw Error('setter'); }
    render(this: { x: number }) { return this.x; }
    static identity() { return this; }
  }
  const result = runtime(`
    class Row extends Base {
      static #name = 'row';
      static { log.push(this.#name) }
      #n = 1;
      #add(x) { return x + this.#n }
      x = (log.push('field'), 7);
      constructor() { log.push('before'); super(); this.target = new.target }
      [log.push('key') && 'render']() { return super.render() }
      static identity() { return super.identity() }
      inc() { this.#n++; return this.#add(3) }
    }
    class Leaf extends Row {}
    const r = new Leaf()
    return [r.target === Leaf, r.render.call({x:8}), r.inc(), Leaf.identity() === Leaf,
      r instanceof Base, Object.keys(Row.prototype), Object.keys(r)]
  `, { Base, log, Object }).main();
  assert.deepEqual(result, [true, 8, 5, true, true, [], ['x', 'target']]);
  assert.deepEqual(log, ['key', 'row', 'before', 'base', 'field']);
});

test('class evaluation allocates fresh identities and super can replace the receiver', () => {
  const make = runtime('return () => class { #n; has(x) { return #n in x } }').main() as () => any;
  const A = make(), B = make();
  assert.equal(new A().has(new B()), false);
  assert.throws(() => A(), TypeError);
  assert.throws(() => runtime('class A extends Object {constructor() {this.x = 2; super()}} return new A()').main(), ReferenceError);
  assert.deepEqual(runtime('class A {constructor(){return {n:3}}} class B extends A {x=this.n+1} return new B()').main(), {n:3,x:4});
});

test('for await awaits close, unwraps sync values and leaves async result values intact', async () => {
  const log: unknown[] = [];
  const promised = Promise.resolve(1);
  const source = {
    [Symbol.asyncIterator]() {
      return {
        next: async () => ({ value: promised, done: false }),
        async return() { await 0; log.push('closed'); return { done: true }; },
      };
    },
  };
  await runtime(`
    return (async () => {
      for await (const x of source) { log.push(x); break }
      log.push('after')
      for await (const n of [Promise.resolve(3)]) log.push(n)
    })()
  `, { log, source, Promise }).main();
  assert.deepEqual(log, [promised, 'closed', 'after', 3]);
});

test('async generators serialize overlapping requests and execute cleanup once', async () => {
  const log: string[] = [];
  const it = runtime(`
    return (async function* () {
      log.push('start')
      try {
        yield await Promise.resolve(2)
        yield* [Promise.resolve(4), 6]
      } finally { log.push(await 'cleanup') }
    })()
  `, { log, Promise }).main() as AsyncGenerator;
  const first = it.next();
  assert.deepEqual(log, ['start']);
  assert.deepEqual(await Promise.all([first, it.next(), it.return(Promise.resolve(8)), it.next()]), [
    {value: 2, done: false}, {value: 4, done: false}, {value: 8, done: true}, {value: undefined, done: true},
  ]);
  assert.deepEqual(log, ['start', 'cleanup']);
});

test('async yield rejection enters its handler and a failed request releases the queue', async () => {
  const it = runtime(`return (async function* () {
    try { yield Promise.reject('caught') } catch(e) { yield e }
    throw Error('failed')
  })()`).main() as AsyncGenerator;
  const [a, b, c] = await Promise.allSettled([it.next(), it.next(), it.next()]);
  assert.deepEqual(a, {status: 'fulfilled', value: {value: 'caught', done: false}});
  assert.equal(b.status, 'rejected');
  assert.deepEqual(c, {status: 'fulfilled', value: {value: undefined, done: true}});
});

test('a tagged site preserves raw segments, argument order and per-runtime identity', () => {
  const log: string[] = [];
  const object = {};
  const viewer = {
    get tag() {
      log.push('get');
      return function(this: unknown, parts: TemplateStringsArray, ...args: unknown[]) {
        log.push('call');
        assert.equal(this, viewer);
        return { parts, args };
      };
    },
  };
  const rt = runtime('return [(x) => viewer.tag`a\\n${log.push("first")}${x}`, () => viewer.tag`\\unicode`]', { viewer, log });
  const [a, bad] = rt.main() as Function[];
  const item = a(object);
  assert.deepEqual(log, ['get', 'first', 'call']);
  assert.equal(item.args[1], object);
  assert.equal(item.parts[0], 'a\n');
  assert.equal(item.parts.raw[0], 'a\\n');
  assert.equal(Object.keys(item.parts).includes('raw'), false);
  assert.ok(Object.isFrozen(item.parts) && Object.isFrozen(item.parts.raw));
  assert.equal(item.parts, (rt.main() as Function[])[0]().parts);
  assert.equal(bad().parts[0], undefined);
  assert.equal(bad().parts.raw[0], '\\unicode');
  const other = new HostRuntime(rt.module, { viewer, log });
  assert.notEqual(item.parts, (other.main() as Function[])[0]().parts);
  assert.equal(runtime('const tag = p => p; return tag`a` === tag`a`').main(), false);
});

test('template records survive JSON encoding and malformed lengths fail verification', () => {
  const {program} = compileSource('return (x => x)`\\unicode`');
  const f = program.root;
  f.constants = JSON.parse(JSON.stringify(f.constants));
  assert.equal((new HostRuntime(translate(program).module).main() as string[])[0], undefined);
  const site = f.constants.find(c => c.kind === 'template')!;
  site.raw.pop();
  assert.match(verifyFunction(f).join(), /invalid template segments/);
});

test('an anonymous class gets its binding name and strict methods even in a sloppy script', () => {
  const cls = runtime(`
    const X = class {
      #n = 3
      read(o) { return o?.#n }
      write(o) { o.x = 1 }
      missing() { missingName = 9 }
    }
    return X
  `, {}).main() as any;
  assert.equal(cls.name, 'X');
  const x = new cls();
  assert.equal(x.read(null), undefined);
  assert.equal(x.read(x), 3);
  assert.throws(() => x.write(Object.freeze({})), TypeError);
  assert.throws(() => x.missing(), ReferenceError);
});

test('a pending return crosses finally and iterator close in order, even when cleanup throws', async () => {
  for (const async of [false, true]) {
    const source = `
      return ${async ? 'async' : ''} function first(xs, cleanup) {
        for ${async ? 'await' : ''} (const x of xs) {
          try { return x }
          finally { ${async ? 'await' : ''} cleanup() }
        }
      }
    `;
    const first = runtime(source).main() as Function;
    for (const fail of [false, true]) {
      const invoke = async (fn: Function) => {
        const events: string[] = [];
        const xs = {
          [Symbol.iterator]() { return this; },
          next() { events.push('next'); return { value: 42, done: false }; },
          return() { events.push('close'); return { done: true }; },
        };
        const cleanup = () => {
          events.push('finally');
          if (fail) throw 'cleanup failed';
        };
        try { return { value: await fn(xs, cleanup), events }; }
        catch (error) { return { error, events }; }
      };
      const expected = await invoke(Function(source)());
      assert.deepEqual(expected.events, ['next', 'finally', 'close']);
      assert.deepEqual(await invoke(first), expected);
    }
  }
});
