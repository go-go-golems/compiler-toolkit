// Compile one file through the existing CL-016 deployment interfaces.
// The reference uses unbounded integers and a trace of the branch decisions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Heap, World, Session, native, printer } from '@go-go-golems/ctk-common-lisp';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { web } from '../../../../../../apps/common-lisp/test/native-web.ts';

const edge = 1n << 62n, root = 1n << 31n;
const fits = x => -edge <= x && x < edge;
const around = n => [n-1n, n, n+1n];
const inputs = [...around(-edge), ...around(-root), -2n,-1n,0n,1n,2n, ...around(root), ...around(edge-1n)];
// An array records every intermediate computed in the Lisp body. Its
// final member is the new X. A promotion can disappear before publication.
const operations = [
  ['add', '(+ x y)', (x,y) => [x+y]],
  ['sub', '(- x y)', (x,y) => [x-y]],
  ['mul', '(* x y)', (x,y) => [x*y]],
  ['cancel', '(+ x y (- y))', (x,y) => [-y,x+y,x]],
  ['zero', '(* x y 0)', (x,y) => [x*y,0n]],
  ['subtract', '(- x y x)', (x,y) => [x-y,-y]],
  ['negate', '(- x)', x => [-x]],
  ['step', '(if (<= x y) (1+ x) (1- x))', (x,y) => [x<=y ? x+1n : x-1n]],
  ['select', '(if (and (< x y 1) (> 1 y x)) (* x y) (- x y))',
    (x,y) => [x<y && y<1n ? x*y : x-y]],
  ['chain', '(if (and (>= x y 0) (/= x y) (not (zerop y))) (- x) (if (= x y 0) 1 y))',
    (x,y) => [x>y && y>0n ? -x : x===0n && y===0n ? 1n : y]],
];
const source = operations.map(([name,body]) => `
(defun edges-${name} (n x y)
  (let ((path 0))
    (dotimes (i n (values x path))
      (setq path (+ path path (if (< x y) 1 2))
            x ${body}))))`).join('\n');
const cases = [];
for (const [name,,step] of operations) for (const n of [0,1,2]) for (const a of inputs) for (const b of inputs) {
  let x = a, path = 0n, hit = true;
  for (let i=0; i<n; i++) {
    const values = step(x,b);
    path = 2n*path + (x<b ? 1n : 2n);
    hit &&= fits(x) && fits(b) && values.every(fits);
    x = values[values.length-1];
  }
  cases.push({name,n,a,b,hit,packet:[String(x),String(path)]});
}
console.log('MATRIX', JSON.stringify({cases:cases.length, values:inputs.length, operators:operations.length,
  sha256:createHash('sha256').update(source).digest('hex')}));
if (process.argv.includes('--sbcl')) {
  const input = source + '\n' + operations.map(([name]) => `
(dolist (n '(0 1 2))
  (dolist (x '(${inputs.join(' ')}))
    (dolist (y '(${inputs.join(' ')}))
      (multiple-value-bind (answer path) (edges-${name} n x y)
        (format t "~D ~D~%" answer path)))))`).join('\n');
  const rows = execFileSync('sbcl',['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'],
    { input,encoding:'utf8' }).trim().split('\n');
  assert.equal(rows.length,cases.length);
  for (const [i,row] of rows.entries()) assert.deepEqual(row.split(' '),cases[i].packet);
  console.log('SBCL',rows.length);
} else {
  const compiler = new Session();
  let file;
  try { file = compiler.compile(source,'05-edges.lisp'); }
  finally { compiler.close(); }
  for (const [name,link,plan] of [
    ['vm'], ['ordinary',nativeWindow,mid.standard], ['native',nativeWindow,mid.standard],
    ['web',web,mid.baseline],
  ]) {
    const heap = new Heap({verify:true}), world = new World(heap), s = new Session(world);
    const p = printer(world), guarded = name === 'native' || name === 'web';
    const counts = new Map();
    const attempts = [];
    try {
      if (link) s.use(native(link).plan(plan).specialize(c=>guarded || c.kind!=='loop')
        .observe(e=>{ if (e.kernel) attempts.push(e.kernel); }));
      s.load(file);
      s.use();
      for (const c of cases) {
        const label = name+' '+c.name+' '+c.n+' '+c.a+' '+c.b;
        const fn = world.intern('EDGES-'+c.name.toUpperCase());
        attempts.length = 0;
        const got = heap.scope(keep => {
          const args = [BigInt(c.n), c.a, c.b].map(v=>keep(heap.integer(v)));
          return s.call(fn,...args).map(w=>p.print(w));
        });
        assert.deepEqual(got,c.packet,label+' packet');
        assert.deepEqual(attempts,guarded ? [c.hit ? 1 : -1] : [],label+' guard');
        if (!counts.has(c.name)) counts.set(c.name,{hits:0,misses:0,ordinary:0});
        counts.get(c.name)[guarded ? c.hit ? 'hits' : 'misses' : 'ordinary']++;
      }
      const {native:stats} = s.describe();
      assert.equal(stats.invocations>0, Boolean(link));
      heap.collect();
      heap.verify();
      console.log('ENGINE',JSON.stringify({name, counts:Object.fromEntries(counts), invocations:stats.invocations}));
    } finally { s.close(); }
  }
}
