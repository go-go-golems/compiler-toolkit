import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, native, restore } from '@go-go-golems/ctk-common-lisp';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [mode,root,revision] = process.argv.slice(3);
const files = nodeFiles(root), image = join(root,'client.image');
const sequence = ['macros','logic'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function edit(file,text) {
  const stat = statSync(file);
  writeFileSync(file,text);
  utimesSync(file,stat.atime,stat.mtime);
  assert.equal(Math.floor(statSync(file).mtimeMs/1000),Math.floor(stat.mtimeMs/1000));
}
let app;
function install(s) {
  const target = native(nativeWindow);
  // Compile only the trusted application natively. ASDF executes on the VM.
  s.use({ compile(graph,...args) {
    const file = graph.get('core').lambdas[0].body.span.file;
    if (file.startsWith('/sample/')) return target.compile(graph,...args);
  }});
  app = systems(s.readEval(),files).sources('/sample').artifacts('/cache/',revision);
  if (mode === 'restore') app.resume();
}

const s = mode === 'restore' ? restore(readFileSync(image),install) : new Session();
if (mode !== 'restore') install(s);
function next(entry=false) {
  const n = s.describe().native.invocations;
  const words = entry ? s.start() : s.call(s.world.package('CLIENT').find('NEXT'));
  const entries = s.describe().native.invocations-n;
  assert(entries>0);
  assert.equal(words.length,1);
  const value = Number(s.world.heap.integerValue(words[0]));
  console.log(entry ? 'start' : 'call',value,'native entries',entries);
  return value;
}
function load(label,compile,load,expected) {
  const events = [];
  app.observe(e => events.push(e));
  app.load('client');
  const done = op => events.filter(e=>e.operation===op && e.outcome==='done').map(e=>e.component);
  console.log(label,'compiled',JSON.stringify(done('compile-op')),'loaded',JSON.stringify(done('load-op')));
  assert.deepEqual(done('compile-op'),compile);
  assert.deepEqual(done('load-op'),load);
  const pair = [next(),next()];
  assert.deepEqual(pair,expected);
  assert.equal(s.world.heap.text(s.evaluate('(asdf:asdf-version)')[0]),'3.3.7.3');
  return events.find(e=>e.operation==='compile-op' && e.component==='logic' && e.outcome==='done');
}

try {
  console.log('installed',process.version,process.arch,'ASDF 3.3.7.3',JSON.stringify(app.describe()));
  if (mode === 'cold') {
    load(mode,sequence,sequence,[41,42]);
    load('same session',[],[],[43,44]);
    const bytes = s.image().entry('CLIENT','NEXT').save();
    writeFileSync(image,bytes);
    console.log('saved',bytes.length,sha(bytes));
  } else if (mode === 'restore') {
    console.log('restored',sha(readFileSync(image)));
    assert.equal(next(true),45);
    load('resumed load',[],[],[46,47]);
  } else if (mode === 'warm') {
    load('new session',[],sequence,[41,42]);
    const file = join(root,'sample/macros.lisp');
    const old = readFileSync(file,'utf8');
    const updated = old.replace('place 1)','place 2)');
    assert.notEqual(updated,old);
    edit(file,updated);
    const action = load('provider edit',sequence,sequence,[42,44]);
    console.log('dependent inputs',JSON.stringify(action.inputs));
    for (const name of ['macros.lisp','provider.asd','logic.lisp','client.asd'])
      assert(action.inputs.some(([path])=>path==='/sample/'+name),name);
    edit(join(root,action.output),'truncated');
    load('repair client',['logic'],['logic'],[42,44]);
  } else {
    assert.equal(mode,'clean');
    load('clean rebuild',sequence,sequence,[42,44]);
  }
} finally { s.close(); files.close(); }
