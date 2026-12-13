import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluate } from '../../../../../../apps/typed/src/eval.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, IR, BuilderOfIR, ValueOf } from '@go-go-golems/compiler-toolkit';
import { Tjs, check, parse } from '@go-go-golems/ctk-js';
import { compiler } from '../../../../../../apps/typed/src/compiler.ts';
import { readProject } from '../../../../../../apps/typed/src/project.ts';
import { help } from './04-help.mjs';

// Actual TJS -> a small observable target. Keep calling conventions and JS policy in the closure.
function lowering(events: unknown[]) {
  const to = tk.ir('observation').use(tk.frag.edges)
    .op('plus', {args:2, eval: ([x,y]) => (x+y)|0})
    .op('miss', {args:1, attrs:{key:'str'}, effect:'call', eval: ([obj], {key}) => obj[key]})
    .op('save', {args:1, attrs:{pc:'int'}, eval: ([x], {pc}) => ({pc, values:[x]})})
    .op('guard', {args:2, effect:'deopt', eval: ([x,frame]) => {
      if (Number.isInteger(x) && (x|0) === x && !Object.is(x,-0)) return x;
      events.push(frame);
      throw frame;
    }});
  type V = ValueOf<typeof to>;
  type Case = (v: AnyValue, b: BuilderOfIR<typeof to>, args: V[]) => V;
  const cases: Record<'int32_add' | 'named_load' | 'frame_state' | 'untag_int32', Case> = {
    int32_add: (_, b, [x,y]) => b.plus(x,y),
    named_load: (v, b, [o]) => b.miss(o, v.attrs.key),
    frame_state: (v, b, [x]) => b.save(x, v.attrs.offset),
    untag_int32: (_, b, [x,s]) => b.guard(x,s),
  };
  // Whole-program operations come from dynamically registered fragments in Tjs.
  const shared = tk.lower(Tjs as IR<any>,to);
  for (const [k,handler] of Object.entries(cases)) shared.op(k,handler);
  function local(m: ReturnType<typeof Tjs.module>) {
    const out = to.module();
    const f = m.fns[0]!;
    out.fn('read', ['o'], (b,o) => {
      const map = new Map<AnyValue,V>([[f.params[0]!,o]]);
      for (const v of f.entry.values()) {
        const args = v.args.map(a => map.get(a)!);
        b.origin(v);
        if (v.kind === 'ret') b.ret(args[0]!);
        else map.set(v,cases[v.kind as keyof typeof cases](v,b,args));
      }
    });
    return out;
  }
  return {shared,local};
}

test('a miss before the guard is observed once and a thrown getter bypasses the resume path', () => {
  const m = (Tjs as IR<any>).module();
  const f = m.fn('read',['o'],(b,o) => {
    b.loc('read.js:1','const x = o.x; return x+x');
    const x = b.named_load(o,{key:'x',entries:1,inline:1,kinds:1,length:''});
    const state = b.frame_state(x,{func:'read',offset:1,mode:'after'});
    const n = b.untag_int32(x,state);
    b.ret(b.int32_add(n,n));
  });
  const events: unknown[] = [];
  const {shared,local} = lowering(events);
  for (const target of [local(m),shared.run(m)]) {
    for (const v of target.fns[0]!.entry.values()) {
      assert.equal(v.origin()[0]?.loc?.where, 'read.js:1');
    }
    const thrown = new Error('getter');
    function read(x: unknown) {
      let count = 0;
      try {
        return target.run('read',[{get x(){ count++; if (x===thrown) throw thrown; return x; }}]);
      } finally { assert.equal(count,1); }
    }
    assert.equal(read(21),42);
    assert.throws(() => read(thrown), e => e === thrown);
    assert.deepEqual(events,[]);
    assert.throws(() => read(2.5), e => e === events[0]);
    assert.deepEqual(events.splice(0),[{pc:1,values:[2.5]}]);
  }
  const edge = Tjs.module();
  edge.fn('read',['o'],(b,o) => {
    const resume = b.block('resume');
    const [r] = b.params(resume,1);
    b.jump(resume.to(o)).at(resume).ret(r!);
  });
  assert.throws(() => shared.run(edge), /no case for tjs op 'jump'/);
  console.log('origins', [...f.entry.values()].map(v => v.kind), 'automatic edge transfer unavailable');
});

test('Typed keeps r0 through a pipeline edit', () => {
  const g = compiler(readProject('apps/typed/corpus/gcd'));
  const r0 = g.get('r0');
  for (const pipeline of ['r0','O2']) {
    if (pipeline !== 'r0') g.set('pipeline',pipeline);
    g.get('listing');
    assert.equal(evaluate(g.get('optimized').module, 'gcd', [1071,462], new Uint8Array()).result, 21);
    assert.equal(g.get('r0'), r0);
    console.log(pipeline, JSON.stringify(Object.fromEntries((['project','pipeline','r0','optimized','rv32','machine','image','listing'] as const).map(n => [n,g.runs(n)]))));
  }
  assert.equal(g.runs('r0'),1);
  assert.equal(g.runs('optimized'),2);
});

test('browser reach and worker-safe static and computed help', async () => {
  const bundle = (entry:string) => buildSync({entryPoints:[entry], bundle:true, platform:'browser',
    write:false, metafile:true, conditions:['ctk-source'], logLevel:'silent'});
  const result = bundle('@go-go-golems/ctk-js/browser');
  console.log('browser', result.outputFiles![0]!.contents.length, Object.keys(result.metafile!.inputs).length);
  assert.throws(() => bundle('apps/js/src/whole.ts'), (e:any) => {
    const messages = [...new Set(e.errors.map((x:any) => x.text))];
    console.log('whole',JSON.stringify(messages));
    return messages.some(m => String(m).includes('node:'));
  });
  const cli = fileURLToPath(new URL('./04-help.mjs', import.meta.url));
  const original = JSON.parse(execFileSync(process.execPath, ['--conditions=ctk-source',cli], {encoding:'utf8'}));
  assert.deepEqual(original, help());
  assert.equal(original[0].arity,2);
  const limit = original[1].value - 1;
  const worker = new Worker(new URL('./04-help.mjs',import.meta.url),{workerData:{limit}});
  const [records] = await once(worker,'message');
  assert.deepEqual(records, JSON.parse(JSON.stringify(help({limit}))));
  assert.notEqual(original[1].summary, records[1].summary);
  console.log(JSON.stringify(records));
});

test('RTQ checks an explicit mapped Cons and Pair, and requires the map', () => {
  const term = (map:string) => `
    @abstract class HeapObject { map: Map; }
    class Map extends HeapObject {}
    type Term = HeapObject | Smi;
    class Cons extends HeapObject { head: Term; tail: Term; }
    class Pair extends HeapObject { a: Term; b: Term; }
    builtin Keep(t: Term, saved: Term, fresh: Term, p: Map, c: Map): Pair {
      const pair: Pair = new Pair{${map} a: saved, b: t};
      const cell: Cons = new Cons{map: c, head: fresh, tail: t};
      return new Pair{map: p, a: pair, b: cell};
    }`;
  const compile = (s:string) => check([parse('keep.rtq',s)]);
  compile(term('map: p,'));
  assert.throws(() => compile(term('')), /new Pair: .*map/);
  assert.throws(() => compile(term('map: p,').replace('HeapObject | Smi','HeapObject | Atom')), /unknown type Atom/);
});
