import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile as image, withAssembly } from '@go-go-golems/ctk-halide';
import { compile as query, either, eq, v, run } from '@go-go-golems/ctk-minikanren';
import { evm } from '@go-go-golems/ctk-evm';
import { hm } from '@go-go-golems/ctk-hm';
import { datalog } from '@go-go-golems/ctk-datalog';
import { match } from '@go-go-golems/ctk-match';

const counts = g => Object.fromEntries(g.stages().map(s => [s.name, s.runs]));
function audit(g, target, expected) {
  g.stages().describe();
  assert(g.stages().every(s => s.runs === 0));
  const value = g.get(target);
  const cold = counts(g);
  assert.equal(g.get(target), value);
  assert.deepEqual(counts(g), cold);
  return (before = cold) => {
    g.get(target);
    const changes = Object.entries(counts(g)).filter(([name,n]) => n !== before[name]);
    for (const [name,n] of changes) assert.equal(n, before[name] + 1);
    const names = changes.map(([name]) => name);
    assert.deepEqual(names, expected);
    console.log(g.name, target, 'cold', cold, 'rebuilt', names);
  };
}

const shape = {width:3, height:3};
const pixels = Uint8Array.from({length:25}, (_,i) => i+1);
const filter = g => g.get('direct')(pixels).output;
const h = withAssembly(image(shape));
const afterSchedule = audit(h, 'direct', ['plan','direct']);
const original = filter(h);
h.set('schedule', {kind:'root'});
afterSchedule();
const fresh = withAssembly(image(shape, {kind:'root'}));
assert.deepEqual(filter(h), original);
assert.deepEqual(filter(h), filter(fresh));
for (const [g, order] of [[h,['x64','a64']], [fresh,['a64','x64']]]) {
  const mid = g.get('mid').ir;
  const before = String(mid);
  for (const target of order) {
    assert(g.get(target).length);
    assert.equal(String(mid), before);
    assert.deepEqual(filter(g), original);
  }
}
console.log('halide pixels', [...original]);

const q = {names:['q'], body:either(eq(v('q'),'red'),eq(v('q'),'blue'))};
const k = query(q);
const afterLimit = audit(k,'specialized',[]);
const answers = (g,limit) => run(g.get('specialized'),{limit}).answers;
const first = answers(k,1);
const both = answers(k,2);
assert.equal(both.length,2);
assert.deepEqual(first,both.slice(0,1));
assert.deepEqual(both,answers(query(q),2));
assert.deepEqual(both,run(k.get('checked'),{limit:2}).answers);
afterLimit();

const block = '{ mstore(0, add(40, 2)) return(0, 32) }';
const e = evm.compiler(block);
const afterFold = audit(e,'listing',['optimized','stack','layout','listing']);
const raw = String(e.get('ir').code);
const add = g => g.get('listing').includes('ADD ');
assert(!add(e));
const trial = evm.standard.derive('trial').use(p=>p.steps().get('fold').disable());
e.set('plan',trial);
afterFold();
assert(add(e));
assert.equal(add(e),add(evm.compiler(block,trial)));
assert.equal(String(e.get('ir').code),raw);
assert(!add(evm.compiler(block)));

const id = () => hm.compiler('fun x -> x');
const f = id().set('entry',hm.arrow(hm.int,hm.int));
const afterType = audit(f,'closures',['instances','closures']);
const old = f.get('closures');
const bool = g => g.set('entry', hm.arrow(hm.bool,hm.bool));
bool(f);
afterType();
assert.equal(hm.run(old,{args:[41]}),41);
assert.equal(hm.run(f.get('closures'),{args:[true]}),hm.run(bool(id()).get('closures'),{args:[true]}));

const paths = () => datalog.compiler('edge(a,b). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).');
const d = paths();
const afterJoin = audit(d,'program',['plans','program']);
const open = g => datalog.open(g.get('program'));
const a = open(d), b = open(d);
const rows = db => db.relation('path').rows();
a.apply(batch=>batch.insert('edge','b','c'));
assert.equal(rows(a).length,3);
assert.equal(rows(b).length,1);
const source = g => g.set('strategy',datalog.strategies.source);
source(d);
afterJoin();
assert.deepEqual(rows(open(d)),rows(open(source(paths()))));
assert.equal(rows(a).length,3);

const classify = () => match.compiler(match.cases('classify').inputs(match.bool,match.bool)
  .row('A',p=>[p.true(),p.true()]).row('B',p=>[p.any(),p.true()]).row('C',p=>[p.any(),p.false()]));
const m = classify();
const afterChoice = audit(m,'decision',['decision']);
const coverage = m.get('coverage');
const beforeChoice = counts(m);
const check = g => [false,true].flatMap(x => [false,true].map(y =>
  g.get('decision').run([x,y],{A:()=>1,B:()=>2,C:()=>3}).value));
const values = check(m);
const choose = g => g.set('strategy',match.strategies.discriminating);
choose(m);
assert.equal(m.get('coverage'),coverage);
assert.equal(m.runs('coverage'),1);
assert.deepEqual(check(m),values);
assert.deepEqual(check(m),check(choose(classify())));
afterChoice(beforeChoice);

// Regression separate from the six apps. Compare a replacement with a fresh declaration.
const make = n => tk.graph('replacement').node('x',()=>n).node('y',['x'],x=>x+1);
const graph = make(1);
const handle = graph.stages().get('x');
assert.equal(graph.get('y'),2);
graph.node('x',()=>9);
assert.equal(graph.get('y'),10);
assert.equal(handle,graph.stages().get('x'));
console.log('replacement', {producer:graph.get('x'), consumer:graph.get('y'),
  fresh:make(9).get('y'), sameHandle:handle === graph.stages().get('x')});
