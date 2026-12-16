// The SQLite data pin belongs to Gate. The ticket's runner compiles one addon
// and passes it here so ordinary npm tests require only the Node headers.
import assert from 'node:assert/strict';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import type { NativeModule } from '@go-go-golems/ctk-common-lisp/node-foreign';
import { sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';
import { Heap, native, printer, restore, Session, World } from '../src/index.ts';

function check(s: Session) {
  const show = printer(s.world);
  return (form: string, ...values: string[]) => {
    const actual = s.evaluate(form, 'sqlite-test.lisp').map(x => show.print(x));
    assert.deepEqual(actual, values, form + '\n' + JSON.stringify(actual));
  };
}

export function verifyQueries(addon: NativeModule, compiled: boolean) {
  const h = new Heap({ stress: true, verify: true }), s = new Session(new World(h));
  const run = check(s), host = s.platform(), counts: number[][] = [];
  try {
    if (compiled) s.use(native(nativeWindow));
    addon.install(s);
    host.install(s.world.intern('COLLECT-ROW'), 0, () => {
      const { openHandles, activeCalls, retainedCallbacks } = host.describe();
      counts.push([openHandles, activeCalls, retainedCallbacks]);
      h.collect();
      h.verify();
      return [s.world.nil];
    });
    s.evaluate(sqliteSource, 'sqlite.lisp');
    run(`(defparameter *db* (ctk-sqlite:open-database))
         (ctk-sqlite:exec *db* "create table items(id integer primary key, label text);
           insert into items values(1,'水🙂'),(2,''),(3,null);
           begin; insert into items values(4,'rolled back'); rollback")`, ':COMPLETE');
    assert.equal(host.describe().openHandles, 1);
    run(`(let ((rows nil))
           (values (ctk-sqlite:exec *db* "select id,label from items order by id"
                     (lambda (row names) (collect-row) (push (list row names) rows) nil))
                   (nreverse rows)))`, ':COMPLETE',
      '((#("1" "水🙂") #("id" "label")) (#("2" "") #("id" "label")) (#("3" NIL) #("id" "label")))');
    assert.deepEqual(counts.splice(0), [[1,2,1],[1,2,1],[1,2,1]]);
    run(`(let ((count 0))
           (values (ctk-sqlite:exec *db* "select * from items; delete from items"
                     (lambda (row names) (incf count) t)) count))`, ':STOPPED', '1');
    run(`(let ((answer nil))
           (ctk-sqlite:exec *db* "select count(*) as n from items"
             (lambda (row names)
               (collect-row)
               (ctk-sqlite:exec *db* "select sqlite_version() as version"
                 (lambda (nested columns) (collect-row) (setf answer (list row nested columns)) nil))
               nil)) answer)`, '(#("3") #("3.54.1") #("version"))');
    assert.deepEqual(counts.splice(0), [[1,2,1],[1,3,2]]);
    run(`(handler-case
           (ctk-sqlite:exec *db* "select 1" (lambda (row names) (ctk-sqlite:close-database *db*)))
           (error () :in-use))`, ':IN-USE');
    run(`(handler-case
           (ctk-sqlite:exec *db* "select 1" (lambda (row names) (error "row failed")))
           (error () :callback-error))`, ':CALLBACK-ERROR');
    run(`(handler-case (ctk-sqlite:exec *db* "insert into items values(1,'duplicate')")
           (error () :constraint))`, ':CONSTRAINT');
    for (const sql of ["attach ':memory:' as another", "vacuum into ':memory:'", 'pragma temp_store=FILE']) {
      run(`(handler-case (ctk-sqlite:exec *db* "${sql}") (error () :denied))`, ':DENIED');
    }
    run(`(ctk-sqlite:exec *db* "select 1")`, ':COMPLETE');
    assert.equal(host.describe().activeCalls, 0);
    assert.equal(host.describe().retainedCallbacks, 0);
    run(`(defparameter *cleanups* 0)
         (catch 'done
           (unwind-protect
               (ctk-sqlite:exec *db* "select id, label from items order by id"
                 (lambda (row names)
                   (ctk-sqlite:exec *db* "select count(*) as n from items"
                     (lambda (inner labels)
                       (collect-row)
                       (throw 'done (values (list row names) (list inner labels)))))))
             (collect-row)
             (ctk-sqlite:close-database *db*)
             (incf *cleanups*)))`, '(#("1" "水🙂") #("id" "label"))', '(#("3") #("n"))');
    assert.deepEqual(counts.splice(0), [[1,3,2],[1,1,0]]);
    run('*cleanups*', '1');
    host.assertIdle();
    run('(handler-case (ctk-sqlite:exec *db* "select 1") (error () :closed))', ':CLOSED');
    run(`(block exit
           (ctk-sqlite:with-database (db)
             (ctk-sqlite:exec db "select 42"
               (lambda (row names) (return-from exit (aref row 0))))))`, '"42"');
    run(`(ctk-sqlite:with-database (db)
           (ctk-sqlite:exec db "create table ok(id integer)")
           (setf db nil) (values 8 9))`, '8', '9');
    host.assertIdle();
    assert.equal(host.describe().retainedCallbacks, 0);
    assert.equal(host.describe().openHandles, 0);
    if (compiled) assert(s.describe().native.invocations > 0);
    h.verify();
  } finally { s.close(); }
}

export function verifyImages(addon: NativeModule) {
  const old = new Session();
  let bytes: Uint8Array;
  try {
    addon.install(old);
    old.evaluate(sqliteSource, 'sqlite.lisp');
    old.evaluate('(defparameter *old* (ctk-sqlite:open-database))');
    assert.throws(() => old.image().save(), /foreign handle is open/);
    old.evaluate('(ctk-sqlite:close-database *old*)');
    bytes = old.image().save();
  } finally { old.close(); }
  assert.throws(() => restore(bytes), /missing or incompatible image binding/);
  const s = restore(bytes, fresh => addon.install(fresh));
  try {
    check(s)(`(ctk-sqlite:with-database (db)
               (values (handler-case (ctk-sqlite:exec *old* "select 0") (error () :closed))
                       (handler-case (ctk-sqlite:close-database *old*) (error () :closed))
                       (ctk-sqlite:exec db "select 1")))`,
      ':CLOSED', ':CLOSED', ':COMPLETE');
    s.platform().assertIdle();
    s.evaluate('(setf *old* (ctk-sqlite:open-database)) nil');
    assert.equal(s.platform().describe().openHandles, 1);
  } finally { s.close(); }
  assert.equal(s.platform().describe().openHandles, 0);
}
