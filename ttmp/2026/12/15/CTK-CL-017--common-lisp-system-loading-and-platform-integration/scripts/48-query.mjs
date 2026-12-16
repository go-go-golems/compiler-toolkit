import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { sqlite, sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { fixture } from './20-fixture.mjs';

const module = sqlite(process.argv[3]).get('module');
fixture(['sample'], (world, dir, files) => {
  function edit(file, from, to) {
    const name = dir+'/sample/'+file, old = readFileSync(name,'utf8'), stamp = statSync(name);
    assert(old.includes(from));
    writeFileSync(name,old.replace(from,to));
    utimesSync(name, stamp.atime, stamp.mtime);
  }
  edit('sample.asd','(:file "reader")','(:file "reader") (:file "report")');
  copyFileSync(new URL('48-query.lisp',import.meta.url),dir+'/sample/report.lisp');
  const visits = [];
  function attach(session) {
    module.install(session);
    const { world:w } = session;
    session.platform().install(w.intern('OBSERVE-ROW'),0,() => {
      const {openHandles, activeCalls, retainedCallbacks} = session.platform().describe();
      visits.push([openHandles, activeCalls, retainedCallbacks]);
      w.heap.collect();
      w.heap.verify();
      return [w.nil];
    });
  }
  function check(s,run,generation,x,y) {
    const p = printer(s.world);
    const got = run().map(word => p.print(word));
    assert.deepEqual(got,[String(generation), '(("x" 7 '+x+') ("y" 11 '+y+'))']);
    s.platform().assertIdle();
    assert.deepEqual(visits.splice(0),[[1,2,1],[1,2,1]]);
    console.log('report', JSON.stringify({generation,got,invocations:s.describe().native.invocations}));
  }
  let image;
  world(({app,session}) => {
    attach(session);
    session.evaluate(sqliteSource,'sqlite.lisp');
    app.load('sample');
    check(session,() => session.call(session.world.package('SAMPLE').find('REPORT')),1,41,42);
    image = session.image().entry('SAMPLE','REPORT').save();
  });

  renameSync(dir+'/cl-asdf',dir+'/unavailable');
  console.log('ASDF bootstrap unavailable, saved bytes',image.length);
  for (const mode of ['vm','selected']) {
    let app;
    const s = restore(image, fresh => {
      attach(fresh);
      if (mode === 'selected') {
        const backend = native(nativeWindow);
        fresh.use({ compile(graph, ...rest) {
          if (graph.get('core').lambdas[0].body.span.file.startsWith('/sample/'))
            return backend.compile(graph,...rest);
        }});
      }
      app = systems(fresh.readEval(), files).sources('/sample').artifacts('/cache/','ctk-cl-017').resume();
    });
    try {
      assert.deepEqual(visits,[]);
      assert.deepEqual(app.actions().describe(),[]);
      const compiled = [];
      app.observe(e => {
        if (e.outcome === 'done' && e.operation === 'compile-op') compiled.push(e.component);
      });
      check(s, () => s.start(),2,43,44);
      assert.equal(s.describe().native.invocations > 0,mode === 'selected');
      app.load('sample');
      assert.deepEqual(compiled,[]);
      check(s, () => s.start(),3,45,46);
      // Only the final session mutates the shared provider and cache.
      if (mode === 'selected') {
        edit('ops.lisp','place 1)','place 2)');
        app.load('sample');
        assert.deepEqual(compiled,['ops','reader','report']);
        check(s, () => s.start(),4,42,44);
      }
      console.log('integration',process.arch,mode,JSON.stringify(compiled));
    } finally { s.close(); }
  }
});
