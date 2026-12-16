import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, printer, Session } from '@go-go-golems/ctk-common-lisp';

const names = ['package.lisp','ops.lisp','reader.lisp'];
const read = (name, step) => {
  const s = readFileSync(new URL('sample/'+name, import.meta.url),'utf8');
  return name === 'ops.lisp' ? s.replace('place 1)', 'place '+step+')') : s;
};
function reference(step, expected) {
  const cwd = mkdtempSync('/tmp/cl17-sample-');
  try {
    mkdirSync(cwd+'/cache');
    for (const f of [...names, 'sample.asd']) writeFileSync(cwd+'/'+f,read(f,step));
    const out = execFileSync('sbcl',['--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script',
      fileURLToPath(new URL('00-asdf.lisp', import.meta.url))], { cwd, encoding:'utf8' });
    console.log(out);
    assert(out.includes('SAMPLE '+expected.join(' ')));
  } finally { rmSync(cwd,{recursive:true}); }
}

function build(step) {
  const b = new Session();
  try {
    return names.map(n => {
      const unit = b.compile(read(n,step),n);
      b.load(unit);
      console.log(n,unit.describe());
      return unit;
    });
  } finally { b.close(); }
}

function run(units,engine,expected) {
  const s = new Session();
  try {
    if (engine === 'native') s.use(native(nativeWindow));
    for (const u of units) s.load(u);
    s.use();
    const p = printer(s.world);
    const result = s.evaluate('(values (sample:next) (sample:next))').map(w=>p.print(w));
    console.log(engine, result, s.describe().native.invocations);
    assert.deepEqual(result,expected);
  } finally { s.close(); }
}

for (const [step,expected] of [[1,['41','42']],[2,['42','44']]]) {
  if (process.argv.includes('--sbcl')) reference(step,expected);
  else {
    const units = build(step);
    for (const engine of ['vm','native']) run(units, engine, expected);
    if (step === 1) run(units, 'vm', expected);
    else {
      const stale = build(1);
      run([units[0],units[1],stale[2]], 'vm', ['41','42']);
    }
  }
}
if (!process.argv.includes('--sbcl')) {
  const s = new Session();
  const p = printer(s.world);
  try {
    console.log('capabilities', s.evaluate("(values (fboundp 'compile-file) (fboundp 'load) (find-package :asdf) (find-package :uiop))").map(x=>p.print(x)));
    try { s.evaluate(read('sample.asd',1)); }
    catch (err) { console.log('ASD direct',String(err)); }
  } finally { s.close(); }
}
