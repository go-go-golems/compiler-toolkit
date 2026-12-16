// Controlled order experiment. Repeats one entry, so these observations
// cannot be used in the whole-chapter identity ledger.
import assert from 'node:assert/strict';
import { withRegistry } from './02-registry.mjs';

const [selection, ...args] = process.argv.slice(2);
withRegistry(args, ({ s, entries, previous }) => {
  const w = s.world, run = w.package('REGRESSION-TEST').find('DO-TEST');
  let out = '';
  s.output(text => { out += text; });
  function dispatch() {
    const [fn, selected, initial] = s.evaluate(`
      (multiple-value-bind (fn selected) (pprint-dispatch 'a)
        (values fn selected (eq *initial-print-pprint-dispatch* *print-pprint-dispatch*)))`);
    console.log('DISPATCH', JSON.stringify({
      selected: selected !== w.nil, identity: fn === w.cl('IDENTITY'), initial: initial !== w.nil,
    }));
  }
  function observe(name) {
    const symbol = entries.get(name);
    assert(symbol, name);
    out = '';
    const answer = s.call(run, symbol);
    assert.equal(answer.length, 1);
    assert(answer[0] === w.nil || answer[0] === symbol);
    console.log('OBSERVE', JSON.stringify([name, answer[0] === symbol, out]));
    return answer[0] === symbol;
  }
  if (selection === 'suffix') {
    const start = 'FORMAT.A.58';
    const names = [...entries.keys()].filter(name => previous.get(name)?.chapter === 'printer');
    const index = names.indexOf(start);
    assert(index >= 0);
    for (const name of names.slice(index)) {
      console.log('BEFORE', name);
      observe(name);
    }
    console.log('SUFFIX', names.length - index);
    return;
  }
  assert.equal(selection, 'effects');
  dispatch();
  const before = observe('PPRINT-FILL.4');
  const priority = observe('SET-PPRINT-DISPATCH.ERROR.4');
  dispatch();
  const after = observe('PPRINT-FILL.4');
  w.heap.collect();
  w.heap.verify();
  assert.deepEqual({ before, priority, after }, { before: true, priority: true, after: true });
});
