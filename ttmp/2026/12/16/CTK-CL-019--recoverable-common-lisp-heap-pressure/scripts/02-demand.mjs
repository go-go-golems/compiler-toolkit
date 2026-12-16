import assert from 'node:assert/strict';
import { backends, charged, emit, withSession } from './session.mjs';

// The stand-in for the emergency record is prepared before dispatch. The
// preflight error follows the normal constructor and supplies its own report.
const paths = [
  ['exact', 'ordinary'],
  ...['exact', 'parent', 'restart', 'callback', 'debug'].flatMap(mode =>
    ['prepared', 'preflight'].map(source => [mode, source])),
  ['decline', 'preflight'],
];

for (const backend of backends) for (const stress of [false, true]) {
  withSession(backend, { stress }, ({ heap, s, world, load, call, display }) => {
    const rows = [];
    let points, stops = 0;
    const mark = name => {
      const current = heap.collect();
      heap.verify();
      points.push([name, charged(current), current.usedWords]);
    };
    s.platform().install(world.intern('STAMP'), 1, ([name]) => {
      mark(world.symbol(name).name);
      return [world.nil];
    }).install(world.intern('THROUGH-HOST'), 1, ([fn], context) => {
      const invoke = context.callback(fn, () => []);
      assert.equal(invoke(), 1);
      // The selected exit is still suspended at the host boundary.
      mark('PENDING');
      return [world.nil];
    });
    load('02-demand.lisp');
    s.debug(stop => {
      stops++;
      const description = stop.describe();
      assert.equal(description.type, 'STORAGE-CONDITION');
      const choice = description.restarts.find(x => x.name === 'USE-SMALL');
      mark('DEBUGGER');
      if (choice) stop.restarts().get(choice.id).invoke(world.keyword('HOST'));
    });
    let writes = 0;
    for (const [mode, source] of paths) {
      const before = s.describe().native.invocations;
      const savedStops = stops;
      points = [];
      const run = () => call('DEMAND', world.keyword(mode.toUpperCase()), world.keyword(source.toUpperCase()));
      const decline = mode === 'decline', normal = source === 'ordinary';
      const debuggerVisit = mode === 'debug' || decline;
      let words;
      if (decline) assert.throws(run, /hash table exceeds bucket storage limit/);
      else words = run();
      const end = heap.describe();
      const invocations = s.describe().native.invocations - before;
      assert.equal(invocations > 0, backend === 'native');
      assert.equal(stops - savedStops, Number(debuggerVisit));
      const expected = ['BEGIN'];
      if (!normal) expected.push('HANDLER', 'DETAIL');
      if (mode === 'callback') expected.push('PENDING');
      if (debuggerVisit) expected.push('DEBUGGER');
      expected.push('CLEANUP');
      if (!normal && !decline) expected.push('SELECTED', 'RESULT');
      assert.deepEqual(points.map(p => p[0]), expected);
      const first = points[0][1], total = charged(end) - first;
      const marks = points.map(([name, charge, live]) => [name, charge - first, live]);
      assert.equal(total >= marks.at(-1)[1], true);
      rows.push({ mode, source, total, marks, invocations });
      if (normal) assert.deepEqual(display(words), [':COMPLETED']);
      else if (!decline) {
        const value = mode === 'debug' ? ':HOST' :
          mode === 'exact' || mode === 'parent' ? 'STORAGE-CONDITION' : '(STORAGE-CONDITION :INNER)';
        assert.deepEqual(display(words), ['((:SAVED) ' + value + ' (:INNER :CLEANUP) :OUTER)', ':OUTER']);
      }
      assert.deepEqual(display(call('SNAPSHOT')), [':OUTER', String(++writes), '(:INNER :CLEANUP)']);
      s.platform().assertIdle();
    }
    const peak = Math.max(...rows.map(row => row.total));
    for (const row of rows) emit('DEMAND', { backend, stress, ...row });
    emit('BOUND', { backend, stress, peak, paths: rows.length, stops, heap: heap.collect() });
  });
}
