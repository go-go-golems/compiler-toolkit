// This module is copied to a directory outside both producer and release.
// Its only module search path is a link to this installation.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { bindings } from '@go-go-golems/ctk-common-lisp/node-foreign';
import { sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const root = realpathSync(process.argv[2]);
const names = [
  'ctk-common-lisp','ctk-common-lisp/node-files','ctk-common-lisp/node-foreign',
  'ctk-common-lisp/node-sqlite','ctk-common-lisp/systems','ctk-run/window',
  'ctk-run','ctk-mid','ctk-backend','compiler-toolkit','rv32',
];
const paths = {};
for (const short of names) {
  const name = '@go-go-golems/'+short;
  const file = realpathSync(fileURLToPath(import.meta.resolve(name)));
  const path = relative(root,file);
  assert.match(path,/^(apps|packages)\/[a-z0-9-]+\/src\/.*\.ts$/);
  assert.equal(resolve(root,path),file);
  assert(Object.keys(await import(name)).length);
  paths[name] = path;
}
console.log('imports',JSON.stringify(paths));
assert.match(sqliteSource,/with-database/);

const s = new Session();
try {
  const render = session => {
    const p = printer(session.world);
    return words => words.map(word => p.print(word));
  };
  const show = render(s);
  assert.deepEqual(show(s.evaluate('(values 17 nil)')),['17','NIL']);
  s.use(native(nativeWindow));
  s.evaluate('(defun next (n) (1+ n))');
  const next = s.world.package('COMMON-LISP-USER').find('NEXT');
  const before = s.describe().native.invocations;
  assert.deepEqual(show(s.call(next,s.world.heap.integer(41n))),['42']);
  const entries = s.describe().native.invocations-before;
  assert(entries > 0);
  const bytes = s.image().entry('COMMON-LISP-USER','NEXT').save();
  const resumed = restore(bytes);
  try {
    assert.deepEqual(render(resumed)(resumed.start(resumed.world.heap.integer(41n))),['42']);
  } finally { resumed.close(); }

  const library = bindings('PROBE')
    .source('static int64_t negate(int64_t n) { return -n; }')
    .bind('NEGATE','negate',f=>f.takes('i64').returns('i64'))
    .plan();
  library.get('module').install(s);
  assert.deepEqual(show(s.evaluate('(probe:negate #x101010101010101)')),['-72340172838076673']);
  s.platform().assertIdle();
  console.log('consumer',process.version,process.arch,'Node-API',process.versions.napi,
    'VM (17 NIL) NEXT 42 native entries',entries,'restored 42 C -72340172838076673');
} finally { s.close(); }
