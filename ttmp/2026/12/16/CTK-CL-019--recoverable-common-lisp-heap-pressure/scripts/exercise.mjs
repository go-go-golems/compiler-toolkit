import assert from 'node:assert/strict';
import { charged } from './session.mjs';

// Both the original demand measurement and the constrained run use these same
// Lisp forms, continuation packets, debugger actions and observation points.
export function exercise({ heap, s, world, load, call, display }, backend, paths, collect = true) {
  const { recoveryWords, heap: { maxWords } } = s.describe();
  const rows = [];
  let points, stops = 0, owner, room;
  const mark = name => {
    if (name === 'BEGIN' && recoveryWords) {
      const target = maxWords - recoveryWords - room;
      const pad = target - heap.collect().usedWords;
      assert.ok(pad > 0);
      owner = world.retain(heap.filled('vector', pad - 1, world.nil));
      assert.equal(heap.collect().usedWords, target);
    }
    const current = collect ? heap.collect() : heap.describe();
    heap.verify();
    assert.ok(current.usedWords <= current.capacityWords && current.capacityWords <= maxWords);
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
    if (recoveryWords) assert.equal(stop.report(), 'heap word limit exceeded');
    const choice = description.restarts.find(x => x.name === 'USE-SMALL');
    mark('DEBUGGER');
    if (choice) stop.restarts().get(choice.id).invoke(world.keyword('HOST'));
  });
  let writes = 0;
  for (const [mode, source] of paths) {
    const before = s.describe().native.invocations;
    const savedStops = stops;
    points = [];
    room = source === 'rest' ? 3 : 0; // the first of two pairs must fit
    const run = () => call('DEMAND', world.keyword(mode.toUpperCase()), world.keyword(source.toUpperCase()));
    const decline = mode === 'decline', normal = source === 'ordinary';
    const debuggerVisit = mode === 'debug' || decline;
    let words;
    try {
      if (decline) assert.throws(run, recoveryWords ? /heap word limit exceeded/ : /hash table exceeds bucket storage limit/);
      else words = run();
    } finally { owner?.release(); owner = undefined; }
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
    assert.ok(total >= marks.at(-1)[1]);
    if (recoveryWords) {
      assert.equal(marks[0][2], maxWords - recoveryWords - room);
      // No hidden allocations on the path to the first handler. This also
      // proves the partial rest list was started before its caller recovered.
      assert.equal(marks[1][1], room);
      assert.ok(total - room <= recoveryWords);
    }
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
  return { rows, summary: { peak, paths: rows.length, stops, recoveryWords, heap: heap.collect() } };
}
